# Automatic publisher + writer profiles

Towfiqul, 2026-12-27: publication and writer profiles generate and
update automatically after adding or removing a book, like series.

## How it works (this PR)

- `assets/js/profiles-dynamic.js` merges static `search.json` +
  dynamic `/api/catalogue/dynamic` (dynamic wins, `removed_slugs`
  disappear) + `assets/data/publisher-map.json` backfill, then renders
  profile book lists and indexes live. Skeleton first — no stale flash.
- `/publishers/` — publisher index (live counts).
- `/publishers/peace-publication/` — Peace Publication profile.
  Backfill map covers 33 known Peace slugs (23-book queue incl.
  উসূল আত-তাফসীর, ১৫০টি শিক্ষণীয় ঘটনা ×8, অমুসলিমদের আপত্তি,
  যিশু, কুরআন ও আধুনিক বিজ্ঞান) + আল-কুরআনে নারীদের ২৫ সূরা
  under its source imprint নারী প্রকাশনী. Unknown publishers are
  left blank, never invented. `Our Boighar` (ebook edition) never
  gets a publisher profile.
- `/profile/?type=writer&slug=…&name=…` (or `type=publisher`) —
  generic live profile, so a new writer/publisher works the moment
  a book is added, before any static page exists.
- `scripts/generate-profiles.py` — run at static sync (like
  generate-series/authors): writes one skeleton page per publisher
  from `_books` front matter + backfill map, deletes stale ones.

## book.json (from now on)

Add print publisher to every package:

```json
"publisher": "পিস পাবলিকেশন",
"publisher_en": "Peace Publication"
```

`publisher` = printed-book publisher (not "Our Boighar").

## Wired end-to-end (same PR, follow-up commit)

1. **worker/worker.js** — `publisher`/`publisher_en` mirror series:
   columns on `published_books` + `book_overrides`
   (`ensureAdminTables` ALTERs + `worker/migrations/2026-12-27-publisher.sql`),
   `validateBookJson`, publish INSERT, admin update (manager UI inputs
   for publisher + series; absent keys preserve existing values),
   `extrasPayload` / `managerBook` / `applyOverride` / dynamic
   catalogue. Embedded admin panel validates + previews publisher.
2. **search.json** — `publisher`, `publisher_en` (+ `summary_file`,
   `quiz_count`) per book.
3. **_layouts/book.html** — প্রকাশক line + info-table row linked to
   `/publishers/<slug>/` (generic `/profile/` fallback); writer
   fallback links point at `/profile/?type=writer&name=…`.
   `assets/js/book-overlay.js` paints/updates the publisher line live
   from extras or the backfill map.
4. **authors.html + generated author pages** — live via
   profiles-dynamic.js: index counts/new/removed writers update
   immediately; author pages render `#ob-profile-books[data-kind=writer]`
   skeleton-first. `scripts/generate-authors.py` template updated.
5. **scripts/sync-dynamic-catalogue.py** — folds
   `publisher`/`publisher_en` into `_books/*.md`, then runs
   generate-profiles.py + generate-authors.py + generate-series.py.
   `scripts/make-book-package.py` accepts/validates the fields.

## Final-version backfill (2026-12-27)

All 49 final-version books mapped in `assets/data/publisher-map.json`:
পিস পাবলিকেশন 33, ইসলামিক ফাউন্ডেশন বাংলাদেশ 15 (আল-বিদায়া ১–১৪ +
আহমদ দীদাত রচনাবলি, from title-page imprints), নারী প্রকাশনী 1.
`assets/data/writer-map.json` canonicalises writer names for 48/49
(spelling variants merged; দীদাত credited to আহমদ দীদাত, not its
translators). হযরত লোকমান (আঃ) এর উপদেশ author is unknown in the
source, so no writer profile is invented for it. ঈমানের অপরিহার্য পাঠ
is a lending pilot, not published — excluded.
