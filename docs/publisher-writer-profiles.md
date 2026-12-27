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

## Follow-up patches (existing large files, not in this PR)

1. **worker/worker.js** — mirror the series fields exactly:
   `ALTER TABLE published_books/book_overrides ADD COLUMN publisher TEXT`
   + `publisher_en TEXT` in `ensureAdminTables`; validate in
   `validateBookJson`; store in publish INSERT + admin update;
   return in `extrasPayload`/`managerBook`/`applyOverride`.
   Until then, dynamic books get publisher from the backfill map.
2. **search.json** — add `"publisher": {{ book.publisher | jsonify }}`
   and `"publisher_en": {{ book.publisher_en | jsonify }}`.
3. **_layouts/book.html** — under the writer line, link publisher:
   `প্রকাশক: <a href="/publishers/<slugify publisher_en>/">…</a>`
   (fallback `/profile/?type=publisher&slug=…&name=…`), and point
   the writer fallback link at `/profile/?type=writer&…`.
4. **authors.html / generated author pages** — include
   profiles-dynamic.js + `#ob-profile-books[data-kind=writer]` so
   writer pages also update live on add/remove.
5. **scripts/sync-dynamic-catalogue.py** — fold `publisher`/
   `publisher_en` into `_books/*.md`, then run generate-profiles.py.
