-- Our Boighar "My Library" cloud-library migration.
-- Run once in the D1 console (Cloudflare dashboard -> D1 -> our-boighar-db -> Console).
-- Safe to re-run: tables/indexes use IF NOT EXISTS and backfills use INSERT OR IGNORE.
-- The Worker also creates these tables lazily on first My Library use, so this
-- file is the explicit, reviewable record of the same schema change.

CREATE TABLE IF NOT EXISTS user_library (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id TEXT NOT NULL REFERENCES books(id),
  added_at INTEGER NOT NULL,      -- unix ms
  updated_at INTEGER NOT NULL,    -- unix ms
  PRIMARY KEY (user_id, book_id)
);
CREATE INDEX IF NOT EXISTS idx_user_library_user_added ON user_library(user_id, added_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_library_book ON user_library(book_id);

CREATE TABLE IF NOT EXISTS reading_progress (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id TEXT NOT NULL REFERENCES books(id),
  cfi TEXT,                       -- EPUB CFI of the current position
  href TEXT,                      -- spine href / chapter file, when known
  chapter TEXT,                   -- chapter label, when known
  percent REAL NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,    -- unix ms
  PRIMARY KEY (user_id, book_id)
);
CREATE INDEX IF NOT EXISTS idx_reading_progress_user_updated ON reading_progress(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS opds_tokens (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE, -- SHA-256 hex of the personal OPDS token
  token_prefix TEXT NOT NULL,      -- display prefix only, never the token
  created_at INTEGER NOT NULL,     -- unix ms
  last_used_at INTEGER             -- unix ms
);

-- Backfill: books already on shelves belong to the owner's library.
INSERT OR IGNORE INTO user_library (user_id, book_id, added_at, updated_at)
SELECT s.user_id, sb.book_id, sb.added_at, sb.added_at
FROM shelf_books sb
JOIN shelves s ON s.id = sb.shelf_id;

-- Backfill: existing book_status positions seed precise reading progress.
INSERT OR IGNORE INTO reading_progress (user_id, book_id, cfi, href, chapter, percent, updated_at)
SELECT user_id, book_id, cfi, NULL, NULL, percent, updated_at
FROM book_status
WHERE percent > 0 OR cfi IS NOT NULL;
