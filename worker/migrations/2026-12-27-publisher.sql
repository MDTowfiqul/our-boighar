-- Publisher profile fields (2026-12-27): package book.json publisher /
-- publisher_en (print publisher) stored on published_books (and
-- book_overrides for admin edits) so /api/catalogue/dynamic feeds the
-- automatic publisher profiles, mirroring series (2026-12-25).
-- ensureAdminTables() in worker.js also applies these idempotently at
-- runtime; this file is the record for manual runs.
ALTER TABLE published_books ADD COLUMN publisher TEXT;
ALTER TABLE published_books ADD COLUMN publisher_en TEXT;
ALTER TABLE book_overrides ADD COLUMN publisher TEXT;
ALTER TABLE book_overrides ADD COLUMN publisher_en TEXT;
