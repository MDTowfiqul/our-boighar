#!/usr/bin/env python3
"""Sync admin-published / admin-edited / admin-removed books (Worker/D1)
into the static Jekyll catalogue.

Instant layer (Worker): package publish, admin edit-information
(book_overrides) and admin remove (removed_books) go live immediately on
the book page overlay, extras/quiz/files and /api/catalogue/dynamic.

This script is the periodic static sync. Run it, review `git diff`,
regenerate search/OPDS with the existing scripts, commit via PR:
- published books: write/update _books/<slug>.md (EPUB stays in R2,
  front-matter `file:` points at the Worker file URL; series /
  series_en / series_order, summary_file and quiz_count are carried
  through so series profile pages list every volume uniformly);
- edited books (admin information edits): patch the existing
  _books/<slug>.md front-matter + description in place, preserving
  cover/file/format/file_size and any other fields;
- removed_slugs: delete _books/<slug>.md (static page then 404s after
  deploy; static EPUB/cover binaries still need a cleanup PR).
- _data/final_books.json is rewritten from every published book
  (slug -> quiz_count/has_summary): the book layout renders the
  final-version UI statically from it at build time, so final books
  paint correctly with no fetch and no old->new switch, while old
  editions (absent from the file) keep the old UI. Run this sync
  after each publish batch to fold new final books in;
- publisher / publisher_en are carried through like series, then
  generate-profiles.py + generate-authors.py + generate-series.py run
  so publisher/writer/series profile pages match the catalogue.
"""
import json, os, re, subprocess, sys, urllib.request

API = "https://our-boighar-api.towfiqulislam1010.workers.dev"

# Final packages published without series metadata in book.json: keep their
# series grouping through static syncs until dynamic metadata is corrected.
SERIES_OVERRIDES = {
    "abu-bakar-ra-150-shikkhaniyo-ghatona": 1,
    "umar-ra-somporke-150ti-sikkhonio-ghatona": 2,
    "usman-ra-somporke-150ti-sikkhonio-ghatona": 3,
    "ali-ra-somporke-150ti-sikkhonio-ghatona": 4,
    "khadija-ra-somporke-150ti-sikkhonio-ghatona": 5,
    "ayesha-ra-somporke-150ti-sikkhonio-ghatona": 6,
    "fatema-ra-somporke-150ti-sikkhonio-ghatona": 7,
    "asma-ra-somporke-150ti-sikkhonio-ghatona": 8,
}


# Duplicate old-slug entries folded into the canonical final slug:
# never write them back into the static catalogue.
DUPLICATE_SLUGS = {
    "pobitro-bible-poriciti-o-porjalocona": "pobitro-bible-porichiti-o-porjalochona",
}

AUTHOR_ALIASES = {
    "ড. খন্দকার আব্দুল্লাহ জাহাঙ্গীর": "ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহ.)",
    "ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর": "ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহ.)",
    "ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহঃ)": "ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহ.)",
    "ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রাহিমাহুল্লাহ)": "ড. খোন্দকার আব্দুল্লাহ জাহাঙ্গীর (রহ.)",
    "শাইখ মুহাম্মাদ সালেহ আল-মুনাজ্জিদ": "মুহাম্মাদ সালেহ আল-মুনাজ্জিদ",
    "শাইখ মুহাম্মাদ সালিহ আল-মুনাজ্জিদ": "মুহাম্মাদ সালেহ আল-মুনাজ্জিদ",
    "মুহাম্মাদ সালিহ আল-মুনাজ্জিদ": "মুহাম্মাদ সালেহ আল-মুনাজ্জিদ",
    "মুহাম্মাদ ছালেহ আল-মুনাজ্জিদ": "মুহাম্মাদ সালেহ আল-মুনাজ্জিদ",
    "মুহাম্মাদ সালেহ আল-মুনাজ্জেদ": "মুহাম্মাদ সালেহ আল-মুনাজ্জিদ",
    "মুহাম্মদ বিন সালেহ আল-মুনাজ্জিদ": "মুহাম্মাদ সালেহ আল-মুনাজ্জিদ",
    "মুহাম্মদ বিন সালেহ আল-মুনাজ্জিদ · অনুবাদ: মুহাম্মদ শামাউন আলী": "মুহাম্মাদ সালেহ আল-মুনাজ্জিদ",
    "Salih Al-Munajjid": "মুহাম্মাদ সালেহ আল-মুনাজ্জিদ",
    "Salih al-Munajjid": "মুহাম্মাদ সালেহ আল-মুনাজ্জিদ",
    "Muhammad Salih al-Munajjid": "মুহাম্মাদ সালেহ আল-মুনাজ্জিদ",
    "Muhammad Salih Al-Munajjid": "মুহাম্মাদ সালেহ আল-মুনাজ্জিদ",
    "Sheikh Muhammed Salih Al-Munajjid": "মুহাম্মাদ সালেহ আল-মুনাজ্জিদ",
    "Sheikh Muhammad Salih al-Munajjid": "মুহাম্মাদ সালেহ আল-মুনাজ্জিদ",
    "Sheikh Salih al-Munajjid": "মুহাম্মাদ সালেহ আল-মুনাজ্জিদ",
}


def canonical_author(name):
    return AUTHOR_ALIASES.get(" ".join(str(name or "").split()), name)


def yaml_str(v):
    return '"' + str(v).replace("\\", "\\\\").replace('"', '\\"') + '"'


def patch_existing(path, b):
    text = open(path, encoding="utf-8").read()
    m = re.match(r"^---\n(.*?)\n---\n?(.*)$", text, re.S)
    if not m:
        return None
    cats = b.get("categories") or ([b["category"]] if b.get("category") else [])
    fields = {
        "title": b.get("title"),
        "title_en": b.get("title_en") or b.get("title"),
        "author": canonical_author(b.get("author")),
        "translator": b.get("translator"),
        "category": b.get("category") or (cats[0] if cats else None),
        "language": b.get("language") or "bn",
        "language_label": "Bengali" if (b.get("language") or "bn") == "bn" else "English",
        "year": str(b["year"]) if b.get("year") else None,
        "series": b.get("series"),
        "series_en": b.get("series_en"),
        "publisher": b.get("publisher"),
        "publisher_en": b.get("publisher_en"),
    }
    seen, out = set(), []
    for line in m.group(1).split("\n"):
        km = re.match(r"^([A-Za-z_]+):", line)
        key = km.group(1) if km else None
        if key == "categories" and cats:
            out.append("categories: [" + ", ".join(yaml_str(c) for c in cats) + "]")
            seen.add(key)
        elif key in fields and fields[key]:
            out.append(f"{key}: {yaml_str(fields[key])}")
            seen.add(key)
        elif key in ("translator", "year", "series", "series_en", "publisher", "publisher_en") and not fields.get(key):
            continue
        elif key in ("file", "cover") and b.get("full_url" if key == "file" else "cover_url"):
            out.append(f"{key}: {yaml_str(b['full_url' if key == 'file' else 'cover_url'])}")
            seen.add(key)
        elif key in ("summary_file", "quiz_count"):
            continue  # re-added below from the published edition
        elif key == "series_order":
            if b.get("series_order"):
                out.append(f"series_order: {int(b['series_order'])}")
                seen.add(key)
            continue
        else:
            out.append(line)
            if key:
                seen.add(key)
    for key, val in fields.items():
        if val and key not in seen:
            out.append(f"{key}: {yaml_str(val)}")
    # Admin-published cover/file URLs always win over the static
    # /img/cover-<slug>.jpg convention, even if the old front matter
    # had no cover/file line to patch. cover_url is versioned by
    # publish time, so a re-uploaded package busts every cache.
    if b.get("cover_url") and "cover" not in seen:
        out.append(f"cover: {yaml_str(b['cover_url'])}")
    if b.get("full_url") and "file" not in seen:
        out.append(f"file: {yaml_str(b['full_url'])}")
    if b.get("summary_url"):
        out.append(f"summary_file: {yaml_str(b['summary_url'])}")
    if b.get("quiz_count"):
        out.append(f"quiz_count: {int(b['quiz_count'])}")
    if b.get("series_order") and "series_order" not in seen:
        out.append(f"series_order: {int(b['series_order'])}")
    if cats and "categories" not in seen:
        out.append("categories: [" + ", ".join(yaml_str(c) for c in cats) + "]")
    body = m.group(2)
    if b.get("description"):
        body = "\n" + b["description"].strip() + "\n"
    elif not body.startswith("\n"):
        body = "\n" + body
    return "---\n" + "\n".join(out) + "\n---\n" + body


def main():
    if len(sys.argv) > 1:  # local copy of /api/catalogue/dynamic JSON
        data = json.load(open(sys.argv[1], encoding="utf-8"))
    else:
        with urllib.request.urlopen(API + "/api/catalogue/dynamic", timeout=30) as r:
            data = json.load(r)
    changed = []
    final_books = {
        b["slug"]: {"quiz_count": int(b.get("quiz_count") or 0),
                    "has_summary": bool(b.get("summary_url"))}
        for b in data.get("books", []) if b.get("full_url") and b["slug"] not in DUPLICATE_SLUGS
    }
    fb_path = os.path.join(os.path.dirname(os.path.dirname(
        os.path.abspath(__file__))), "_data", "final_books.json")
    fb_new = json.dumps(final_books, ensure_ascii=False, indent=1,
                        sort_keys=True) + "\n"
    if not os.path.exists(fb_path) or open(fb_path, encoding="utf-8").read() != fb_new:
        os.makedirs(os.path.dirname(fb_path), exist_ok=True)
        open(fb_path, "w", encoding="utf-8").write(fb_new)
        changed.append(("updated", "_data/final_books.json"))
    for b in data.get("books", []):
        if b["slug"] in DUPLICATE_SLUGS:
            continue
        if b["slug"] in SERIES_OVERRIDES and not b.get("series"):
            b = {**b, "series": "১৫০টি শিক্ষণীয় ঘটনা",
                 "series_en": "150 Shikkhaniyo Ghatona",
                 "series_order": SERIES_OVERRIDES[b["slug"]]}
        slug, path = b["slug"], f"_books/{b['slug']}.md"
        old = open(path, encoding="utf-8").read() if os.path.exists(path) else None
        if b.get("edited") and old is not None:
            new = patch_existing(path, b)
            if new is None:
                print("skip (unparseable front matter):", path)
                continue
        elif not b.get("full_url"):
            continue  # edit-only entry, no static page yet
        else:
            cats = b.get("categories") or [b.get("category") or "Dawah"]
            fm = ["---", f"book_id: {yaml_str(slug)}",
                  f"title: {yaml_str(b['title'])}",
                  f"title_en: {yaml_str(b.get('title_en') or b['title'])}",
                  f"author: {yaml_str(canonical_author(b.get('author') or ''))}"]
            if b.get("translator"):
                fm.append(f"translator: {yaml_str(b['translator'])}")
            fm += [f"creator: {yaml_str(b.get('creator') or 'Our Boighar')}",
                   f"category: {yaml_str(cats[0])}",
                   "categories: [" + ", ".join(yaml_str(c) for c in cats) + "]",
                   f"language: {yaml_str(b.get('language') or 'bn')}",
                   f"language_label: {yaml_str('Bengali' if (b.get('language') or 'bn') == 'bn' else 'English')}",
                   f"alphabet: {yaml_str((b['title'] or ' ')[0])}",
                   f"cover: {yaml_str(b.get('cover_url') or '')}",
                   f"file: {yaml_str(b.get('full_url') or '')}",
                   'format: "EPUB"']
            if b.get("full_size"):
                fm.append(f"file_size: {yaml_str('%.2f MB' % (b['full_size'] / 1048576))}")
            if b.get("summary_url"):
                fm.append(f"summary_file: {yaml_str(b['summary_url'])}")
            if b.get("quiz_count"):
                fm.append(f"quiz_count: {int(b['quiz_count'])}")
            if b.get("year"):
                fm.append(f"year: {yaml_str(b['year'])}")
            if b.get("series"):
                fm.append(f"series: {yaml_str(b['series'])}")
                if b.get("series_en"):
                    fm.append(f"series_en: {yaml_str(b['series_en'])}")
                if b.get("series_order"):
                    fm.append(f"series_order: {int(b['series_order'])}")
            if b.get("publisher"):
                fm.append(f"publisher: {yaml_str(b['publisher'])}")
                if b.get("publisher_en"):
                    fm.append(f"publisher_en: {yaml_str(b['publisher_en'])}")
            fm += ["---", "", b.get("description") or b["title"], ""]
            new = "\n".join(fm)
        if old != new:
            open(path, "w", encoding="utf-8").write(new)
            changed.append(("updated" if old else "added", path))
    for slug in list(data.get("removed_slugs", [])) + list(DUPLICATE_SLUGS):
        if slug in DUPLICATE_SLUGS:
            recent = os.path.join(os.path.dirname(fb_path), "recent.yml")
            if os.path.exists(recent):
                lines = open(recent, encoding="utf-8").read().splitlines(True)
                kept = [l for l in lines if l.strip() not in ("- " + slug, slug)]
                if kept != lines:
                    open(recent, "w", encoding="utf-8").write("".join(kept))
                    changed.append(("updated", "_data/recent.yml"))
        path = f"_books/{slug}.md"
        if os.path.exists(path):
            os.remove(path)
            changed.append(("removed", path))
    for kind, path in changed:
        print(kind, path)
    # Profile pages follow the catalogue automatically (like series):
    # regenerate publisher + writer + series skeletons after every sync.
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for gen in ("generate-profiles.py", "generate-authors.py", "generate-series.py"):
        subprocess.run([sys.executable, os.path.join(root, "scripts", gen)],
                       cwd=root, check=True)
    print(f"{len(changed)} change(s). Review git diff, then regenerate search/OPDS "
          "with the existing scripts and open a PR.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
