#!/usr/bin/env python3
"""Sync admin-published / admin-edited / admin-removed books (Worker/D1)
into the static Jekyll catalogue.

Instant layer (Worker): package publish, admin edit-information
(book_overrides) and admin remove (removed_books) go live immediately on
the book page overlay, extras/quiz/files and /api/catalogue/dynamic.

This script is the periodic static sync. Run it, review `git diff`,
regenerate search/OPDS with the existing scripts, commit via PR:
- published books: write/update _books/<slug>.md (EPUB stays in R2,
  front-matter `file:` points at the Worker file URL);
- edited books (admin information edits): patch the existing
  _books/<slug>.md front-matter + description in place, preserving
  cover/file/format/file_size and any other fields;
- removed_slugs: delete _books/<slug>.md (static page then 404s after
  deploy; static EPUB/cover binaries still need a cleanup PR).
"""
import json, os, re, sys, urllib.request

API = "https://our-boighar-api.towfiqulislam1010.workers.dev"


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
        "author": b.get("author"),
        "translator": b.get("translator"),
        "category": b.get("category") or (cats[0] if cats else None),
        "language": b.get("language") or "bn",
        "language_label": "Bengali" if (b.get("language") or "bn") == "bn" else "English",
        "year": str(b["year"]) if b.get("year") else None,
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
        elif key in ("translator", "year") and not fields.get(key):
            continue
        else:
            out.append(line)
            if key:
                seen.add(key)
    for key, val in fields.items():
        if val and key not in seen:
            out.append(f"{key}: {yaml_str(val)}")
    if cats and "categories" not in seen:
        out.append("categories: [" + ", ".join(yaml_str(c) for c in cats) + "]")
    body = m.group(2)
    if b.get("description"):
        body = "\n" + b["description"].strip() + "\n"
    elif not body.startswith("\n"):
        body = "\n" + body
    return "---\n" + "\n".join(out) + "\n---\n" + body


def main():
    with urllib.request.urlopen(API + "/api/catalogue/dynamic", timeout=30) as r:
        data = json.load(r)
    changed = []
    for b in data.get("books", []):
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
                  f"author: {yaml_str(b.get('author') or '')}"]
            if b.get("translator"):
                fm.append(f"translator: {yaml_str(b['translator'])}")
            fm += [f"creator: {yaml_str(b.get('creator') or 'Our Boighar')}",
                   f"category: {yaml_str(cats[0])}",
                   "categories: [" + ", ".join(yaml_str(c) for c in cats) + "]",
                   f"language: {yaml_str(b.get('language') or 'bn')}",
                   f"language_label: {yaml_str('Bengali' if (b.get('language') or 'bn') == 'bn' else 'English')}",
                   f"cover: {yaml_str(b.get('cover_url') or '')}",
                   f"file: {yaml_str(b.get('full_url') or '')}",
                   'format: "EPUB"']
            if b.get("year"):
                fm.append(f"year: {yaml_str(b['year'])}")
            fm += ["---", "", b.get("description") or b["title"], ""]
            new = "\n".join(fm)
        if old != new:
            open(path, "w", encoding="utf-8").write(new)
            changed.append(("updated" if old else "added", path))
    for slug in data.get("removed_slugs", []):
        path = f"_books/{slug}.md"
        if os.path.exists(path):
            os.remove(path)
            changed.append(("removed", path))
    for kind, path in changed:
        print(kind, path)
    print(f"{len(changed)} change(s). Review git diff, then regenerate search/OPDS "
          "with the existing scripts and open a PR.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
