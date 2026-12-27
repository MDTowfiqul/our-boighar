# Our Boighar — Book Package (ZIP) Format

Version: **1**
Status: canonical format for the admin ZIP upload. A package is a single
`.zip` that carries everything needed to publish (or replace) one book:
metadata, the full EPUB, an optional summary EPUB, an optional quiz,
an optional chapter-revision list, and the cover.

Build and validate packages with
[`scripts/make-book-package.py`](../scripts/make-book-package.py).
The admin upload endpoint must apply the same validation rules server-side;
the script is a convenience, not a substitute for server checks.

## 1. Package layout

All entries live at the **root** of the zip. No sub-directories, no nested
folders, no extra files.

| Entry           | Required | Contents                                             |
| --------------- | -------- | ---------------------------------------------------- |
| `book.json`     | yes      | Book metadata + publish actions (see §2)             |
| `full.epub`     | yes      | Full digital edition (EPUB, see §4)                  |
| `cover.jpg`     | yes      | Cover image, JPEG only (see §5)                      |
| `summary.epub`  | no       | Compressed summary edition for time-short readers    |
| `quiz.json`     | no       | Exam/quiz questions for the book (see §3)            |
| `chapters.json` | no       | Summary সূচিপত্র used for quiz revision (see §3.1)   |

Any other entry name is rejected. Entry names are case-sensitive and must
match the table exactly (`Book.json`, `full.EPUB`, `./book.json`,
`book/book.json` are all invalid).

## 2. `book.json`

UTF-8 JSON object. Unknown top-level fields are rejected (typo guard);
new fields require a format-version bump.

```json
{
  "slug": "dr-zakir-naik-lecture-somogro",
  "title": "ডা. জাকির নায়েক লেকচার সমগ্র",
  "title_en": "Dr Zakir Naik Lecture Somogro",
  "author": "ড. জাকির নায়েক",
  "translator": "মাওলানা মুহাম্মদ শাহজাহান খান",
  "creator": "Our Boighar",
  "category": "Dawah",
  "categories": ["Dawah", "Islamic Q&A"],
  "language": "bn",
  "language_label": "Bengali",
  "description": "…",
  "year": 2010,
  "actions": {
    "replace_slug": "dr-zakir-naik-lecture-somogro",
    "remove_slugs": ["quran-o-adhunik-biggyan"],
    "cross_links": [
      { "slug": "islam-objections-bn",
        "label": "ইসলাম সম্পর্কে অমুসলিমদের আপত্তিসমূহের জবাব" }
    ]
  }
}
```

### 2.1 Fields

| Field            | Type              | Required | Rules |
| ---------------- | ----------------- | -------- | ----- |
| `slug`           | string            | yes | `^[a-z0-9]+(-[a-z0-9]+)*$`, ≤ 120 chars. This becomes the book's URL slug / `book_id`. |
| `title`          | string            | yes | Non-empty after trimming, ≤ 300 chars. Display title (usually Bengali). |
| `title_en`       | string            | no  | Non-empty if present, ≤ 300 chars. Roman/English title for search + OPDS. |
| `author`         | string            | yes | Non-empty, ≤ 300 chars. |
| `translator`     | string            | no  | Non-empty if present, ≤ 300 chars. Omit for non-translations; do not use `""` or `null`. |
| `creator`        | string            | no  | Non-empty if present, ≤ 300 chars. EPUB creator credit (e.g. `Our Boighar`). |
| `category`       | string            | yes | Non-empty, ≤ 120 chars. Primary category. |
| `categories`     | array of strings  | no  | 1–10 items, each non-empty ≤ 120 chars, no duplicates. If present it must contain `category`. Defaults to `[category]` when omitted. |
| `language`       | string            | yes | BCP-47-ish code: `^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$` (e.g. `bn`, `en`, `ar`). |
| `language_label` | string            | no  | Non-empty if present, ≤ 60 chars (e.g. `Bengali`). Derived from `language` when omitted. |
| `description`    | string            | no  | Plain text, ≤ 10,000 chars. No HTML/markdown markup is rendered. |
| `year`           | integer           | no  | Publication year of this edition, 1000–2100. JSON number, not a string; omit if unknown. |
| `series`         | string            | no  | Series name in the book's language (e.g. "আল বিদায়া ওয়ান নিহায়া"). Every volume of the same series must use the exact same name; series with 2+ books get a series profile page (`/series/<series_en-slug>/`). |
| `series_en`      | string            | no  | Series name in English; its slugified form is the series profile URL. Requires `series`. |
| `series_order`   | integer           | no  | This book's part/volume number within the series, 1–999. JSON number, not a string. Requires `series`. |
| `publisher`      | string            | no  | Print publisher in the book's language (e.g. "পিস পাবলিকেশন") — not "Our Boighar" (the ebook edition). Every book from the same publisher must use the exact same name; publishers get an automatic profile page (`/publishers/<publisher_en-slug>/`) that updates on add/remove. |
| `publisher_en`   | string            | no  | Publisher name in English; its slugified form is the publisher profile URL. Requires `publisher`. |
| `actions`        | object            | no  | Publish-time side effects, see §2.2. Omit entirely for a plain new book. |

All strings are stored trimmed. Control characters (other than `\n`/`\t`
inside `description`) are rejected.

### 2.2 `actions`

Optional object; unknown keys are rejected. Every action is applied
atomically with the publish — if any referenced slug is invalid, the whole
upload is rejected and nothing changes.

| Key            | Type | Rules / meaning |
| -------------- | ---- | --------------- |
| `replace_slug` | string (slug) | The existing catalogue entry this package replaces. May equal `slug` (in-place re-upload of the same book, the normal case) or differ (rename: old slug is retired and should redirect to `slug`). |
| `remove_slugs` | array of slugs | Other catalogue entries to remove as part of this publish (e.g. a duplicate/merged-away edition). ≤ 50 items, no duplicates, must not contain `slug` or `replace_slug`. |
| `cross_links`  | array of objects | “Related book” links rendered on this book's page. Each item is exactly `{"slug": …, "label": …}`: `slug` is a valid slug ≠ this book's `slug`, `label` is non-empty ≤ 300 chars. ≤ 20 items, no duplicate slugs. |

`actions` may be omitted, or present with any subset of the three keys.
An empty `actions: {}` is valid but pointless.

## 3. `quiz.json` (optional)

UTF-8 JSON object with exactly one key, `questions`:

```json
{
  "questions": [
    {
      "q": "সূরা আনকাবুতের আয়াতে নবী (সা:) সম্পর্কে কী বলা হয়েছে?",
      "options": ["…", "…", "…", "…"],
      "answer": 1,
      "explain": "তিনি এর আগে কোনো কিতাব পড়তেন না…",
      "ref": "সূরা আনকাবুত, ৪৮",
      "refType": "quran",
      "section": "প্রথম অধ্যায়"
    }
  ]
}
```

Rules:

- `questions`: array of 1–500 items.
- Each question is an object with no keys other than
  `q`, `options`, `answer`, `explain`, `ref`, `refType`, `section`.
- `q`: non-empty string, ≤ 2,000 chars.
- `options`: array of **exactly 4** non-empty strings, each ≤ 1,000 chars,
  all distinct within the question.
- `answer`: integer index into `options`, `0`–`3` (not a boolean, not a
  string, not a letter).
- `explain`: non-empty string, ≤ 4,000 chars — why the answer is correct.
- `ref`: non-empty string, ≤ 500 chars — the source reference shown with
  the answer (Quran citation, hadith citation, or book section/chapter
  title). Every answer carries a reference; there are no unreferenced
  questions.
- `section`: optional non-empty string ≤ 200 chars — chapter/topic
  name. The quiz page offers সব প্রশ্ন (full run) plus each named
  section with its question count; a section run asks only that
  section's questions and has its own leaderboard. Questions without
  `section` appear only in the full run. Books with no sections at
  all behave as before (single full quiz).
- `refType`: one of `"quran"`, `"hadith"`, `"section"`. Optional;
  when omitted it defaults to `"section"` (i.e. `ref` names a section of
  the book/summary rather than a scripture citation).

### 3.1 `chapters.json` (optional)

The summary's সূচিপত্র (table of contents) with revision notes, shown
before/alongside the quiz so readers can revise chapter by chapter.
A JSON **array** (not an object) of chapter objects, in reading order:

```json
[
  {
    "title": "পবিত্র কুরআন কি আল্লাহর বাণী",
    "summary": "এই লেকচারের কেন্দ্রীয় প্রশ্ন: …",
    "key_points": ["কুরআন চূড়ান্ত ও স্থায়ী মুজিযা…", "…"],
    "action": "কুরআনের চ্যালেঞ্জ নিজের ভাষায় বলতে অনুশীলন করা।"
  }
]
```

Rules:

- Array of 1–500 items; each item has no keys other than
  `title`, `summary`, `key_points`, `action`.
- `title`: required, non-empty string ≤ 500 chars.
- `summary`: optional string ≤ 10,000 chars (short chapter summary /
  opening excerpt). Omit rather than sending `""`.
- `key_points`: optional array of 1–50 non-empty strings, each
  ≤ 2,000 chars (the chapter's মূল শিক্ষা points).
- `action`: optional string ≤ 4,000 chars (the chapter's আমল /
  implementation point(s), joined into one text if there are several).

A title-only entry (`{"title": "…"}`) is valid.

## 4. EPUB entries (`full.epub`, `summary.epub`)

Each EPUB must be a structurally valid EPUB container:

- It is a zip whose **first entry is `mimetype`**, stored
  **uncompressed** (method `STORED`), with content exactly
  `application/epub+zip` (no trailing newline).
- It contains `META-INF/container.xml` naming a rootfile (`.opf`)
  that exists inside the EPUB.
- No duplicate entry names; no absolute paths, `..` segments, backslashes,
  or drive-letter paths inside the EPUB.
- `full.epub` is the complete edition; `summary.epub` is the compressed
  summary edition. Both follow the same container rules.

Deep content validation (XHTML well-formedness, manifest completeness,
etc.) is out of scope for the package validator — run EPUBCheck during
book production.

## 5. `cover.jpg`

- JPEG only: starts with the JPEG SOI marker (`FF D8 FF`) and ends with
  the EOI marker (`FF D9`). PNG/WebP covers must be converted first.
- Recommended: portrait, roughly 2:3 (e.g. 800×1200), compressed for web.

## 6. Size limits

| Item                    | Limit |
| ----------------------- | ----- |
| Whole package zip       | ≤ 60 MB |
| Each EPUB (`full.epub`, `summary.epub`) | ≤ 50 MB |
| `cover.jpg`             | ≤ 10 MB |
| `book.json`             | ≤ 1 MB |
| `quiz.json`             | ≤ 5 MB |
| `chapters.json`         | ≤ 5 MB |

MB = 1024 × 1024 bytes. Limits apply to the stored (compressed) size in
the package and, for EPUBs, to the EPUB file itself. The validator also
rejects a package whose total uncompressed size exceeds 130 MB
(zip-bomb guard; unreachable under the per-entry limits above unless the
limits are raised later).

## 7. Security rules (server must enforce all of these)

1. **Allowlist only.** Entries must be exactly the names in §1, at the
   zip root. Anything else — extra files, `__MACOSX/…`, `.DS_Store`,
   directory entries — rejects the package.
2. **No path traversal.** Entry names containing `/`, `\`, `..`, a
   leading `.` or `/`, a drive letter, NUL, or non-UTF-8 bytes are
   rejected before anything is extracted. (The allowlist already implies
   this; check traversal first so error messages stay clear.)
3. **No duplicates.** Two entries with the same name reject the package
   (extractor-dependent “last one wins” is never acceptable).
4. **No symlinks / special files.** Entries whose Unix mode marks them
   as symlink, device, FIFO, or socket are rejected; only regular files.
5. **Size limits before extraction.** Enforce §6 from the zip central
   directory before decompressing anything; stream with a hard byte cap
   while decompressing so a lying header cannot expand past the limit.
6. **Never extract to a path derived from entry names.** Read allowlisted
   entries by exact name into memory/temp files with server-chosen names.
7. **Validate content, not extensions.** JSON must parse as UTF-8 JSON
   and pass §2/§3 schema checks; EPUBs must pass §4; the cover must pass
   §5 magic-byte checks.
8. **Atomic publish.** Metadata, files, and `actions` (§2.2) apply
   together or not at all. A failed validation changes nothing.
9. **Admin-only.** Uploading a package is an admin action (the site
   owner's email only); validation is not an authorization substitute.
   The panel itself is served by the Worker only to the owner's session
   (`GET /api/control/panel`); signed-out visitors and other accounts
   receive 404, and no admin markup or upload code exists as a public
   static asset. The static `/admin/` page is a plain sign-in page.

## 8. Building a package

```sh
# From individual files:
python3 scripts/make-book-package.py build \
  --book book.json \
  --full full.epub \
  --summary summary.epub \
  --quiz quiz.json \
  --chapters chapters.json \
  --cover cover.jpg \
  --out my-book-package.zip

# From a directory containing allowlisted filenames:
python3 scripts/make-book-package.py build --from-dir ./my-book/ \
  --out my-book-package.zip

# Validate an existing package (same rules as the server):
python3 scripts/make-book-package.py validate my-book-package.zip
```

`--summary`, `--quiz`, and `--chapters` are optional in `build`;
`--book`, `--full`, and `--cover` are required. The builder validates
everything before writing, refuses to overwrite an existing `--out`
without `--force`, writes entries in the §1 table order with a fixed
timestamp (reproducible bytes for identical inputs), then re-opens and
re-validates the finished zip and prints a summary.
