#!/usr/bin/env python3
"""Sync admin-published books (Worker/D1) into the static Jekyll catalogue.

The admin panel publishes instantly to R2+D1 (book page buttons, quiz,
leaderboard and /api/catalogue/dynamic go live immediately). This script is
the periodic static sync: it writes/updates _books/<slug>.md for published
books, removes _books/<slug>.md for removed_slugs, and prints what changed.
Run it, review `git diff`, commit via PR. EPUB binaries stay in R2; the
front-matter `file:` points at the Worker file URL so reader/download work.
"""
import json, sys, urllib.request

API = "https://our-boighar-api.towfiqulislam1010.workers.dev"

def main():
    with urllib.request.urlopen(API + "/api/catalogue/dynamic", timeout=30) as r:
        data = json.load(r)
    changed = []
    for b in data.get("books", []):
        slug = b["slug"]
        cats = [b.get("category") or "Dawah"]
        fm = [
            "---",
            f'book_id: "{slug}"',
            f'title: "{b["title"]}"',
            f'title_en: "{b.get("title_en") or b["title"]}"',
            f'author: "{b.get("author") or ""}"',
            f'creator: "{b.get("creator") or "Our Boighar"}"',
            f'category: "{cats[0]}"',
            "categories: [" + ", ".join(f'"{c}"' for c in cats) + "]",
            f'language: "{b.get("language") or "bn"}"',
            f'language_label: "{"Bengali" if (b.get("language") or "bn") == "bn" else "English"}"',
            f'cover: "{b.get("cover_url") or ""}"',
            f'file: "{b.get("full_url") or ""}"',
            'format: "EPUB"',
        ]
        if b.get("year"):
            fm.append(f'year: "{b["year"]}"')
        fm += ["---", "", b.get("description") or b["title"], ""]
        path = f"_books/{slug}.md"
        new = "\n".join(fm)
        try:
            old = open(path, encoding="utf-8").read()
        except FileNotFoundError:
            old = None
        if old != new:
            open(path, "w", encoding="utf-8").write(new)
            changed.append(("updated" if old else "added", path))
    import os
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
