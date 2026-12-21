-- Our Boighar D1 schema — run once in the D1 console (Cloudflare dashboard → D1 → our-boighar-db → Console).
-- Safe to re-run: all statements use IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,               -- crypto.randomUUID()
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,        -- lowercased
  password_hash TEXT,                -- salt$hash (PBKDF2-SHA256); NULL for Google-only users
  google_id TEXT UNIQUE,             -- Google sub; NULL for email users
  avatar_url TEXT,
  created_at INTEGER NOT NULL,       -- unix ms
  last_seen_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_google ON users(google_id);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,            -- 256-bit random, hex
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY,            -- random, HMAC-signed in the cookie flow
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS books (
  id TEXT PRIMARY KEY,               -- book slug, same as search.json book_id
  title TEXT NOT NULL,
  writer TEXT,
  category TEXT,
  language TEXT
);

CREATE TABLE IF NOT EXISTS shelves (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shelves_user ON shelves(user_id);

CREATE TABLE IF NOT EXISTS shelf_books (
  shelf_id TEXT NOT NULL REFERENCES shelves(id) ON DELETE CASCADE,
  book_id TEXT NOT NULL REFERENCES books(id),
  added_at INTEGER NOT NULL,
  PRIMARY KEY (shelf_id, book_id)
);
CREATE INDEX IF NOT EXISTS idx_shelf_books_book ON shelf_books(book_id);

CREATE TABLE IF NOT EXISTS book_status (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id TEXT NOT NULL REFERENCES books(id),
  status TEXT NOT NULL CHECK (status IN ('reading','want','finished')),
  percent INTEGER NOT NULL DEFAULT 0,
  cfi TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, book_id)
);
CREATE INDEX IF NOT EXISTS idx_status_user ON book_status(user_id);

CREATE TABLE IF NOT EXISTS history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id TEXT REFERENCES books(id),
  event TEXT NOT NULL,               -- started|progress|finished|rated|shelved|unshelved|borrowed|returned|returned_auto|renewed|lend_* (lending library)
  detail TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_history_user ON history(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS loans (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id TEXT NOT NULL REFERENCES books(id),
  borrowed_at INTEGER NOT NULL,      -- unix ms
  due_at INTEGER NOT NULL,           -- unix ms; auto-returned on/after this time
  returned_at INTEGER,               -- unix ms; NULL while active
  renewals INTEGER NOT NULL DEFAULT 0,
  loan_days INTEGER NOT NULL DEFAULT 14,
  auto_returned INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_loans_user_due ON loans(user_id, returned_at, due_at);
CREATE INDEX IF NOT EXISTS idx_loans_book ON loans(book_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_loans_one_active ON loans(user_id, book_id) WHERE returned_at IS NULL;

CREATE TABLE IF NOT EXISTS points (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,              -- started|finished|rated|shelved|streak|fix|like|comment|lend_give(100)|lend_read(50)|lend_create(200)
  points INTEGER NOT NULL,
  book_id TEXT REFERENCES books(id),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_points_user ON points(user_id);
-- one award per (user, reason, book) for book-scoped reasons; enforced in code with a pre-check

CREATE TABLE IF NOT EXISTS fix_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id TEXT NOT NULL REFERENCES books(id),
  field TEXT NOT NULL,               -- title|writer|creator|category|language|cover|file|other
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','fixed','rejected')),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fix_user ON fix_reports(user_id);
CREATE INDEX IF NOT EXISTS idx_fix_status ON fix_reports(status);

CREATE TABLE IF NOT EXISTS support_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  subject TEXT,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limits (
  ip TEXT NOT NULL,
  scope TEXT NOT NULL,               -- 'general' | 'auth'
  window_start INTEGER NOT NULL,     -- unix ms of the window start
  count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (ip, scope, window_start)
);

CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id TEXT REFERENCES books(id),
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  name TEXT,
  text TEXT,
  created_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_comments_book ON comments(book_id, created_at DESC);

CREATE TABLE IF NOT EXISTS likes (
  book_id TEXT REFERENCES books(id),
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER,
  PRIMARY KEY (book_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_likes_book ON likes(book_id);

CREATE TABLE IF NOT EXISTS dislikes (
  book_id TEXT REFERENCES books(id),
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER,
  PRIMARY KEY (book_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_dislikes_book ON dislikes(book_id);

-- Lending library (peer-to-peer single-copy lending). The Worker creates
-- these lazily on first use (ensureLendTables), like loans/comments.
-- Book files + ownership photos live in R2 (binding LEND_R2).
CREATE TABLE IF NOT EXISTS lend_copies (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  creator_id TEXT,                   -- who made the ebook for a request (may differ from owner)
  request_id TEXT,
  book_key TEXT NOT NULL,            -- normalized title|author, groups copies of one book
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  language TEXT,
  category TEXT,
  file_key TEXT,                     -- R2 key of the EPUB
  file_size INTEGER,
  photo_key TEXT,                    -- R2 key of the ownership photo
  phrase TEXT,                       -- phrase written on paper in the photo
  status TEXT NOT NULL,              -- draft|awaiting_photo|pending|approved|rejected|withdrawn|expired
  available_until INTEGER,           -- NULL = indefinite giving
  note TEXT,
  decided_at INTEGER,
  decided_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lend_copies_key ON lend_copies(book_key, status);
CREATE INDEX IF NOT EXISTS idx_lend_copies_owner ON lend_copies(owner_id, status);

CREATE TABLE IF NOT EXISTS lend_loans (
  id TEXT PRIMARY KEY,
  copy_id TEXT NOT NULL,
  book_key TEXT NOT NULL,
  borrower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  borrowed_at INTEGER NOT NULL,
  due_at INTEGER NOT NULL,           -- max 7 days, clamped to the copy's availability
  days INTEGER NOT NULL,
  returned_at INTEGER,
  status TEXT NOT NULL,              -- active|returned|finished|cancelled|withdrawn
  last_read_at INTEGER NOT NULL,     -- reading-activity monitor (warn 2d, cancel 3d)
  warned_at INTEGER,
  progress_pct REAL NOT NULL DEFAULT 0,
  progress_cfi TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lend_loans_copy ON lend_loans(copy_id, returned_at);
CREATE INDEX IF NOT EXISTS idx_lend_loans_borrower ON lend_loans(borrower_id, returned_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_lend_one_active_copy ON lend_loans(copy_id) WHERE returned_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_lend_one_active_borrower ON lend_loans(borrower_id) WHERE returned_at IS NULL;

CREATE TABLE IF NOT EXISTS lend_waitlist (
  id TEXT PRIMARY KEY,
  book_key TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL,              -- waiting|promoted|cancelled
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lend_wait_key ON lend_waitlist(book_key, status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_lend_one_waiting ON lend_waitlist(user_id) WHERE status = 'waiting';

CREATE TABLE IF NOT EXISTS lend_requests (
  id TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  book_key TEXT NOT NULL,
  status TEXT NOT NULL,              -- open|in_progress|fulfilled
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Dedup ledger for lending points (points.book_id stays NULL for lending).
CREATE TABLE IF NOT EXISTS lend_awards (
  user_id TEXT NOT NULL,
  reason TEXT NOT NULL,              -- lend_give|lend_read|lend_create
  ref_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, reason, ref_id)
);

-- My Library (cloud library). Migration: worker/migrations/2026-12-21-my-library.sql.
-- The Worker also creates these lazily on first use.
CREATE TABLE IF NOT EXISTS user_library (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id TEXT NOT NULL REFERENCES books(id),
  added_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, book_id)
);
CREATE INDEX IF NOT EXISTS idx_user_library_user_added ON user_library(user_id, added_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_library_book ON user_library(book_id);

CREATE TABLE IF NOT EXISTS reading_progress (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id TEXT NOT NULL REFERENCES books(id),
  cfi TEXT,
  href TEXT,
  chapter TEXT,
  percent REAL NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, book_id)
);
CREATE INDEX IF NOT EXISTS idx_reading_progress_user_updated ON reading_progress(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS opds_tokens (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  token_prefix TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
