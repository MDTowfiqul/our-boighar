-- Series profile fields (2026-12-25): package book.json series /
-- series_en / series_order stored on published_books (and book_overrides
-- for admin edits) so /api/catalogue/dynamic feeds the static series
-- pages at sync time. ensureAdminTables() in worker.js also applies
-- these idempotently at runtime; this file is the record for manual runs.
ALTER TABLE published_books ADD COLUMN series TEXT;
ALTER TABLE published_books ADD COLUMN series_en TEXT;
ALTER TABLE published_books ADD COLUMN series_order INTEGER;
ALTER TABLE book_overrides ADD COLUMN series TEXT;
ALTER TABLE book_overrides ADD COLUMN series_en TEXT;
ALTER TABLE book_overrides ADD COLUMN series_order INTEGER;
