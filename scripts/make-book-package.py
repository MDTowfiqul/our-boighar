#!/usr/bin/env python3
"""Build and validate Our Boighar book packages (ZIP).

Format spec: docs/book-package.md

Usage:
    make-book-package.py build --book book.json --full full.epub \
        --cover cover.jpg [--summary summary.epub] [--quiz quiz.json] \
        [--chapters chapters.json] --out my-book-package.zip [--force]

    make-book-package.py build --from-dir ./my-book/ --out pkg.zip [--force]

    make-book-package.py validate my-book-package.zip

Exit codes: 0 = valid / built, 1 = validation failed, 2 = usage or I/O error.
Standard library only.
"""

from __future__ import annotations

import argparse
import io
import json
import re
import stat
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree

MB = 1024 * 1024

# Allowlisted package entries, in canonical write order.
ENTRY_ORDER = [
    "book.json",
    "full.epub",
    "summary.epub",
    "quiz.json",
    "chapters.json",
    "cover.jpg",
]
REQUIRED_ENTRIES = {"book.json", "full.epub", "cover.jpg"}
ENTRY_LIMITS = {
    "book.json": 1 * MB,
    "full.epub": 50 * MB,
    "summary.epub": 50 * MB,
    "quiz.json": 5 * MB,
    "chapters.json": 5 * MB,
    "cover.jpg": 10 * MB,
}
ZIP_LIMIT = 60 * MB
TOTAL_UNCOMPRESSED_LIMIT = 130 * MB

SLUG_RE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
LANGUAGE_RE = re.compile(r"^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$")

BOOK_FIELDS = {
    "slug", "title", "title_en", "author", "translator", "creator",
    "category", "categories", "language", "language_label",
    "description", "year", "series", "series_en", "series_order",
    "publisher", "publisher_en", "actions",
}
ACTION_FIELDS = {"replace_slug", "remove_slugs", "cross_links"}
QUESTION_FIELDS = {"q", "options", "answer", "explain", "ref", "refType", "section"}
CHAPTER_FIELDS = {"title", "summary", "key_points", "action"}
REF_TYPES = {"quran", "hadith", "section"}


class ValidationError(Exception):
    """One or more validation problems; `problems` lists them all."""

    def __init__(self, problems):
        if isinstance(problems, str):
            problems = [problems]
        self.problems = problems
        super().__init__("; ".join(problems))


def human(n: int) -> str:
    if n < 1024:
        return f"{n} B"
    if n < MB:
        return f"{n / 1024:.1f} KB"
    return f"{n / MB:.2f} MB"


# ---------------------------------------------------------------------------
# Field helpers (collect problems instead of failing on the first one)
# ---------------------------------------------------------------------------

def check_string(problems, ctx, value, *, required, max_len,
                 allow_newlines=False):
    """Validate an optional/required non-empty string field. Returns value or None."""
    if value is None:
        if required:
            problems.append(f"{ctx}: required field is missing")
        return None
    if not isinstance(value, str):
        problems.append(f"{ctx}: must be a string, got {type(value).__name__}")
        return None
    if not value.strip():
        problems.append(f"{ctx}: must not be empty")
        return None
    if len(value) > max_len:
        problems.append(f"{ctx}: {len(value)} chars exceeds limit {max_len}")
    for ch in value:
        if ord(ch) < 0x20 and not (allow_newlines and ch in "\n\t"):
            problems.append(f"{ctx}: contains control character U+{ord(ch):04X}")
            break
    return value


def check_slug(problems, ctx, value, *, required):
    value = check_string(problems, ctx, value, required=required, max_len=120)
    if value is not None and not SLUG_RE.match(value):
        problems.append(
            f"{ctx}: {value!r} is not a valid slug "
            "(lowercase letters, digits, single hyphens)")
        return None
    return value


def check_string_list(problems, ctx, value, *, max_items, max_len):
    if not isinstance(value, list):
        problems.append(f"{ctx}: must be an array, got {type(value).__name__}")
        return None
    if not 1 <= len(value) <= max_items:
        problems.append(f"{ctx}: must have 1-{max_items} items, got {len(value)}")
    seen = set()
    for i, item in enumerate(value):
        check_string(problems, f"{ctx}[{i}]", item, required=True, max_len=max_len)
        if isinstance(item, str):
            if item in seen:
                problems.append(f"{ctx}: duplicate item {item!r}")
            seen.add(item)
    return value


# ---------------------------------------------------------------------------
# Schema validation: book.json / quiz.json / chapters.json
# ---------------------------------------------------------------------------

def validate_book(data) -> dict:
    problems = []
    if not isinstance(data, dict):
        raise ValidationError("book.json: top level must be a JSON object")
    unknown = sorted(set(data) - BOOK_FIELDS)
    if unknown:
        problems.append(f"book.json: unknown field(s): {', '.join(unknown)}")

    slug = check_slug(problems, "book.json slug", data.get("slug"), required=True)
    check_string(problems, "book.json title", data.get("title"),
                 required=True, max_len=300)
    check_string(problems, "book.json title_en", data.get("title_en"),
                 required=False, max_len=300)
    check_string(problems, "book.json author", data.get("author"),
                 required=True, max_len=300)
    check_string(problems, "book.json translator", data.get("translator"),
                 required=False, max_len=300)
    check_string(problems, "book.json creator", data.get("creator"),
                 required=False, max_len=300)
    category = check_string(problems, "book.json category",
                            data.get("category"), required=True, max_len=120)

    if "categories" in data:
        cats = check_string_list(problems, "book.json categories",
                                 data["categories"], max_items=10, max_len=120)
        if cats is not None and category is not None and category not in cats:
            problems.append(
                f"book.json categories: must contain the primary category "
                f"{category!r}")

    language = check_string(problems, "book.json language",
                            data.get("language"), required=True, max_len=35)
    if language is not None and not LANGUAGE_RE.match(language):
        problems.append(
            f"book.json language: {language!r} is not a valid language code "
            "(e.g. 'bn', 'en', 'ar')")
    check_string(problems, "book.json language_label",
                 data.get("language_label"), required=False, max_len=60)
    check_string(problems, "book.json description", data.get("description"),
                 required=False, max_len=10_000, allow_newlines=True)

    if "year" in data:
        year = data["year"]
        if isinstance(year, bool) or not isinstance(year, int):
            problems.append("book.json year: must be an integer (not a string)")
        elif not 1000 <= year <= 2100:
            problems.append(f"book.json year: {year} outside 1000-2100")

    series = check_string(problems, "book.json series", data.get("series"),
                          required=False, max_len=300)
    check_string(problems, "book.json series_en", data.get("series_en"),
                 required=False, max_len=300)
    if "series_en" in data and not series:
        problems.append("book.json series_en: requires series")
    if "series_order" in data:
        order = data["series_order"]
        if isinstance(order, bool) or not isinstance(order, int):
            problems.append("book.json series_order: must be an integer (not a string)")
        elif not 1 <= order <= 999:
            problems.append(f"book.json series_order: {order} outside 1-999")
        if not series:
            problems.append("book.json series_order: requires series")

    publisher = check_string(problems, "book.json publisher",
                             data.get("publisher"), required=False, max_len=300)
    check_string(problems, "book.json publisher_en",
                 data.get("publisher_en"), required=False, max_len=300)
    if "publisher_en" in data and not publisher:
        problems.append("book.json publisher_en: requires publisher")

    if "actions" in data:
        _validate_actions(problems, data["actions"], slug)

    if problems:
        raise ValidationError(problems)
    return data


def _validate_actions(problems, actions, slug):
    if not isinstance(actions, dict):
        problems.append("book.json actions: must be an object")
        return
    unknown = sorted(set(actions) - ACTION_FIELDS)
    if unknown:
        problems.append(f"book.json actions: unknown key(s): {', '.join(unknown)}")

    replace_slug = None
    if "replace_slug" in actions:
        replace_slug = check_slug(problems, "book.json actions.replace_slug",
                                  actions["replace_slug"], required=True)

    if "remove_slugs" in actions:
        removes = actions["remove_slugs"]
        if not isinstance(removes, list):
            problems.append("book.json actions.remove_slugs: must be an array")
        else:
            if len(removes) > 50:
                problems.append(
                    f"book.json actions.remove_slugs: {len(removes)} items "
                    "exceeds limit 50")
            seen = set()
            for i, item in enumerate(removes):
                s = check_slug(
                    problems, f"book.json actions.remove_slugs[{i}]",
                    item, required=True)
                if s is None:
                    continue
                if s in seen:
                    problems.append(
                        f"book.json actions.remove_slugs: duplicate {s!r}")
                seen.add(s)
                if slug is not None and s == slug:
                    problems.append(
                        "book.json actions.remove_slugs: must not contain "
                        "the book's own slug")
                if replace_slug is not None and s == replace_slug:
                    problems.append(
                        "book.json actions.remove_slugs: must not contain "
                        "replace_slug")

    if "cross_links" in actions:
        links = actions["cross_links"]
        if not isinstance(links, list):
            problems.append("book.json actions.cross_links: must be an array")
        else:
            if len(links) > 20:
                problems.append(
                    f"book.json actions.cross_links: {len(links)} items "
                    "exceeds limit 20")
            seen = set()
            for i, link in enumerate(links):
                ctx = f"book.json actions.cross_links[{i}]"
                if not isinstance(link, dict):
                    problems.append(f"{ctx}: must be an object {{slug, label}}")
                    continue
                extra = sorted(set(link) - {"slug", "label"})
                if extra:
                    problems.append(f"{ctx}: unknown key(s): {', '.join(extra)}")
                s = check_slug(problems, f"{ctx}.slug", link.get("slug"),
                               required=True)
                check_string(problems, f"{ctx}.label", link.get("label"),
                             required=True, max_len=300)
                if s is not None:
                    if s in seen:
                        problems.append(
                            f"book.json actions.cross_links: duplicate slug {s!r}")
                    seen.add(s)
                    if slug is not None and s == slug:
                        problems.append(
                            f"{ctx}.slug: must not link to the book itself")


def validate_quiz(data) -> dict:
    problems = []
    if not isinstance(data, dict):
        raise ValidationError("quiz.json: top level must be a JSON object")
    unknown = sorted(set(data) - {"questions"})
    if unknown:
        problems.append(f"quiz.json: unknown field(s): {', '.join(unknown)}")
    questions = data.get("questions")
    if not isinstance(questions, list):
        problems.append("quiz.json questions: required array is missing")
        raise ValidationError(problems)
    if not 1 <= len(questions) <= 500:
        problems.append(
            f"quiz.json questions: must have 1-500 items, got {len(questions)}")

    for i, q in enumerate(questions):
        ctx = f"quiz.json questions[{i}]"
        if not isinstance(q, dict):
            problems.append(f"{ctx}: must be an object")
            continue
        extra = sorted(set(q) - QUESTION_FIELDS)
        if extra:
            problems.append(f"{ctx}: unknown key(s): {', '.join(extra)}")
        check_string(problems, f"{ctx}.q", q.get("q"),
                     required=True, max_len=2_000)
        options = q.get("options")
        if not isinstance(options, list) or len(options) != 4:
            problems.append(f"{ctx}.options: must be an array of exactly 4")
        else:
            for j, opt in enumerate(options):
                check_string(problems, f"{ctx}.options[{j}]", opt,
                             required=True, max_len=1_000)
            strs = [o for o in options if isinstance(o, str)]
            if len(set(strs)) != len(strs):
                problems.append(f"{ctx}.options: options must be distinct")
        answer = q.get("answer")
        if isinstance(answer, bool) or not isinstance(answer, int):
            problems.append(f"{ctx}.answer: must be an integer index 0-3")
        elif not 0 <= answer <= 3:
            problems.append(f"{ctx}.answer: {answer} outside 0-3")
        check_string(problems, f"{ctx}.explain", q.get("explain"),
                     required=True, max_len=4_000)
        check_string(problems, f"{ctx}.ref", q.get("ref"),
                     required=True, max_len=500)
        if "section" in q:
            check_string(problems, f"{ctx}.section", q.get("section"),
                         required=True, max_len=200)
        if "refType" in q and q["refType"] not in REF_TYPES:
            problems.append(
                f"{ctx}.refType: must be one of quran|hadith|section, "
                f"got {q['refType']!r}")

    if problems:
        raise ValidationError(problems)
    return data


def validate_chapters(data) -> list:
    problems = []
    if not isinstance(data, list):
        raise ValidationError(
            "chapters.json: top level must be a JSON array of chapters")
    if not 1 <= len(data) <= 500:
        problems.append(
            f"chapters.json: must have 1-500 items, got {len(data)}")
    for i, ch in enumerate(data):
        ctx = f"chapters.json [{i}]"
        if not isinstance(ch, dict):
            problems.append(f"{ctx}: must be an object")
            continue
        extra = sorted(set(ch) - CHAPTER_FIELDS)
        if extra:
            problems.append(f"{ctx}: unknown key(s): {', '.join(extra)}")
        check_string(problems, f"{ctx}.title", ch.get("title"),
                     required=True, max_len=500)
        check_string(problems, f"{ctx}.summary", ch.get("summary"),
                     required=False, max_len=10_000, allow_newlines=True)
        if "key_points" in ch:
            check_string_list(problems, f"{ctx}.key_points", ch["key_points"],
                              max_items=50, max_len=2_000)
        check_string(problems, f"{ctx}.action", ch.get("action"),
                     required=False, max_len=4_000, allow_newlines=True)
    if problems:
        raise ValidationError(problems)
    return data


# ---------------------------------------------------------------------------
# Binary entry validation: EPUB container + JPEG cover
# ---------------------------------------------------------------------------

def _unsafe_zip_name(name: str) -> bool:
    return (
        not name
        or name.startswith(("/", "\\", "."))
        or "\\" in name
        or "\x00" in name
        or re.match(r"^[A-Za-z]:", name) is not None
        or any(part in ("", ".", "..") for part in name.split("/"))
    )


def validate_epub(name: str, blob: bytes) -> None:
    problems = []
    try:
        zf = zipfile.ZipFile(io.BytesIO(blob))
    except zipfile.BadZipFile:
        raise ValidationError(f"{name}: not a zip file (EPUB must be a zip)")

    infos = zf.infolist()
    if not infos:
        raise ValidationError(f"{name}: empty zip, not an EPUB")

    names = [info.filename for info in infos]
    if len(set(names)) != len(names):
        dupes = sorted({n for n in names if names.count(n) > 1})
        problems.append(f"{name}: duplicate entries: {', '.join(dupes)}")
    for n in names:
        if _unsafe_zip_name(n.rstrip("/")):
            problems.append(f"{name}: unsafe entry path {n!r}")

    first = infos[0]
    if first.filename != "mimetype":
        problems.append(
            f"{name}: first entry must be 'mimetype', got {first.filename!r}")
    else:
        if first.compress_type != zipfile.ZIP_STORED:
            problems.append(f"{name}: 'mimetype' entry must be stored "
                            "uncompressed")
        try:
            content = zf.read("mimetype")
        except Exception as exc:  # corrupt entry
            problems.append(f"{name}: cannot read 'mimetype' ({exc})")
        else:
            if content != b"application/epub+zip":
                problems.append(
                    f"{name}: 'mimetype' content must be exactly "
                    f"'application/epub+zip', got {content!r}")

    if "META-INF/container.xml" not in names:
        problems.append(f"{name}: missing META-INF/container.xml")
    else:
        try:
            root = ElementTree.fromstring(zf.read("META-INF/container.xml"))
        except Exception as exc:
            problems.append(f"{name}: container.xml is not valid XML ({exc})")
        else:
            rootfiles = [
                el.get("full-path")
                for el in root.iter()
                if el.tag.rsplit("}", 1)[-1] == "rootfile" and el.get("full-path")
            ]
            if not rootfiles:
                problems.append(
                    f"{name}: container.xml names no rootfile (.opf)")
            for rf in rootfiles:
                if rf not in names:
                    problems.append(
                        f"{name}: rootfile {rf!r} named in container.xml "
                        "is missing from the EPUB")

    bad = zf.testzip()
    if bad is not None:
        problems.append(f"{name}: corrupt entry {bad!r} (CRC mismatch)")

    if problems:
        raise ValidationError(problems)


def validate_cover(blob: bytes) -> None:
    if len(blob) < 4 or blob[:3] != b"\xff\xd8\xff":
        raise ValidationError(
            "cover.jpg: not a JPEG (missing FF D8 FF start marker); "
            "convert PNG/WebP covers to JPEG first")
    if blob[-2:] != b"\xff\xd9":
        raise ValidationError(
            "cover.jpg: truncated JPEG (missing FF D9 end marker)")


def parse_json_entry(name: str, blob: bytes):
    try:
        text = blob.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise ValidationError(f"{name}: not valid UTF-8 ({exc})")
    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        raise ValidationError(f"{name}: invalid JSON ({exc})")


def validate_entry(name: str, blob: bytes):
    """Validate one package entry's bytes. Returns parsed JSON or None."""
    limit = ENTRY_LIMITS[name]
    if len(blob) > limit:
        raise ValidationError(
            f"{name}: {human(len(blob))} exceeds limit {human(limit)}")
    if not blob:
        raise ValidationError(f"{name}: file is empty")
    if name == "book.json":
        return validate_book(parse_json_entry(name, blob))
    if name == "quiz.json":
        return validate_quiz(parse_json_entry(name, blob))
    if name == "chapters.json":
        return validate_chapters(parse_json_entry(name, blob))
    if name in ("full.epub", "summary.epub"):
        validate_epub(name, blob)
        return None
    if name == "cover.jpg":
        validate_cover(blob)
        return None
    raise ValidationError(f"{name}: not an allowlisted package entry")


# ---------------------------------------------------------------------------
# Whole-package validation
# ---------------------------------------------------------------------------

def validate_package(path: Path) -> dict:
    """Validate a package zip; return a summary dict. Raises ValidationError."""
    size = path.stat().st_size
    problems = []
    if size > ZIP_LIMIT:
        problems.append(
            f"package: {human(size)} exceeds zip limit {human(ZIP_LIMIT)}")
    try:
        zf = zipfile.ZipFile(path)
    except zipfile.BadZipFile:
        raise ValidationError(f"{path}: not a zip file")

    infos = zf.infolist()
    names = [info.filename for info in infos]

    for info in infos:
        name = info.filename
        # Traversal / shape checks first, for clear errors.
        if name.endswith("/") or "/" in name or "\\" in name:
            problems.append(
                f"entry {name!r}: entries must be plain filenames at the "
                "zip root (no directories, no path traversal)")
            continue
        if name.startswith(".") or ".." in name or "\x00" in name:
            problems.append(f"entry {name!r}: unsafe entry name")
            continue
        if name not in ENTRY_LIMITS:
            problems.append(
                f"entry {name!r}: not allowlisted "
                f"(allowed: {', '.join(ENTRY_ORDER)})")
        mode = info.external_attr >> 16
        if mode and not stat.S_ISREG(mode):
            problems.append(
                f"entry {name!r}: not a regular file "
                "(symlinks/special files are rejected)")
        if info.file_size > ENTRY_LIMITS.get(name, 0) and name in ENTRY_LIMITS:
            problems.append(
                f"entry {name!r}: uncompressed {human(info.file_size)} "
                f"exceeds limit {human(ENTRY_LIMITS[name])}")

    dupes = sorted({n for n in names if names.count(n) > 1})
    if dupes:
        problems.append(f"duplicate entries: {', '.join(dupes)}")
    missing = sorted(REQUIRED_ENTRIES - set(names))
    if missing:
        problems.append(f"missing required entries: {', '.join(missing)}")

    total_uncompressed = sum(info.file_size for info in infos)
    if total_uncompressed > TOTAL_UNCOMPRESSED_LIMIT:
        problems.append(
            f"package: total uncompressed {human(total_uncompressed)} "
            f"exceeds limit {human(TOTAL_UNCOMPRESSED_LIMIT)}")
    if problems:
        raise ValidationError(problems)

    parsed = {}
    entry_sizes = {}
    for name in ENTRY_ORDER:
        if name not in names:
            continue
        # Read with a hard cap so a lying header cannot expand past limits.
        with zf.open(name) as fh:
            blob = fh.read(ENTRY_LIMITS[name] + 1)
        parsed[name] = validate_entry(name, blob)
        entry_sizes[name] = len(blob)

    return {
        "path": str(path),
        "zip_size": size,
        "entries": entry_sizes,
        "book": parsed.get("book.json") or {},
        "quiz_questions": len((parsed.get("quiz.json") or {})
                              .get("questions", [])) or None,
        "chapters": len(parsed["chapters.json"])
                    if parsed.get("chapters.json") is not None else None,
    }


def print_summary(summary: dict, verb: str) -> None:
    book = summary["book"]
    print(f"{verb}: {summary['path']} ({human(summary['zip_size'])})")
    if book:
        print(f"  book: {book.get('title', '?')} [{book.get('slug', '?')}]")
        meta = [book.get(k) for k in ("author", "category", "language")]
        print(f"        {' · '.join(str(m) for m in meta if m)}")
        actions = book.get("actions") or {}
        if actions.get("replace_slug"):
            print(f"        replace_slug: {actions['replace_slug']}")
        if actions.get("remove_slugs"):
            print(f"        remove_slugs: {', '.join(actions['remove_slugs'])}")
        if actions.get("cross_links"):
            links = ", ".join(l["slug"] for l in actions["cross_links"])
            print(f"        cross_links: {links}")
    for name in ENTRY_ORDER:
        if name in summary["entries"]:
            extra = ""
            if name == "quiz.json" and summary["quiz_questions"]:
                extra = f"  ({summary['quiz_questions']} questions)"
            if name == "chapters.json" and summary["chapters"]:
                extra = f"  ({summary['chapters']} chapters)"
            print(f"  {name:<14} {human(summary['entries'][name]):>10}{extra}")
        elif name not in REQUIRED_ENTRIES:
            print(f"  {name:<14} {'—':>10}  (absent, optional)")
    print("  validation: OK")


# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------

def collect_inputs(args) -> dict:
    """Map entry name -> source Path from CLI args / --from-dir."""
    sources = {}
    if args.from_dir:
        base = Path(args.from_dir)
        if not base.is_dir():
            raise ValidationError(f"--from-dir {base}: not a directory")
        for name in ENTRY_ORDER:
            candidate = base / name
            if candidate.is_file():
                sources[name] = candidate
        stray = sorted(
            p.name for p in base.iterdir()
            if p.is_file() and p.name not in ENTRY_LIMITS)
        if stray:
            print(f"warning: ignoring non-package file(s) in {base}: "
                  f"{', '.join(stray)}", file=sys.stderr)
    flag_map = {
        "book.json": args.book,
        "full.epub": args.full,
        "summary.epub": args.summary,
        "quiz.json": args.quiz,
        "chapters.json": args.chapters,
        "cover.jpg": args.cover,
    }
    for name, value in flag_map.items():
        if value:
            sources[name] = Path(value)

    missing = sorted(REQUIRED_ENTRIES - set(sources))
    if missing:
        raise ValidationError(
            f"missing required input(s): {', '.join(missing)} "
            "(use --book/--full/--cover or --from-dir)")
    for name, src in sources.items():
        if not src.is_file():
            raise ValidationError(f"{name}: input file not found: {src}")
    return sources


def cmd_build(args) -> int:
    out = Path(args.out)
    if out.exists() and not args.force:
        print(f"error: {out} already exists (use --force to overwrite)",
              file=sys.stderr)
        return 2
    try:
        sources = collect_inputs(args)
        blobs = {}
        for name in ENTRY_ORDER:
            if name not in sources:
                continue
            blob = sources[name].read_bytes()
            validate_entry(name, blob)  # fail before writing anything
            blobs[name] = blob
    except ValidationError as exc:
        for problem in exc.problems:
            print(f"error: {problem}", file=sys.stderr)
        return 1

    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_name(out.name + ".tmp")
    try:
        with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED,
                             compresslevel=9) as zf:
            for name in ENTRY_ORDER:
                if name not in blobs:
                    continue
                # Fixed timestamp + fixed mode => reproducible bytes.
                info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o100644 << 16
                zf.writestr(info, blobs[name])
        if tmp.stat().st_size > ZIP_LIMIT:
            raise ValidationError(
                f"package: {human(tmp.stat().st_size)} exceeds zip limit "
                f"{human(ZIP_LIMIT)}")
        summary = validate_package(tmp)  # re-validate the finished zip
    except ValidationError as exc:
        tmp.unlink(missing_ok=True)
        for problem in exc.problems:
            print(f"error: {problem}", file=sys.stderr)
        return 1
    tmp.replace(out)
    summary["path"] = str(out)
    print_summary(summary, "built")
    return 0


def cmd_validate(args) -> int:
    path = Path(args.package)
    if not path.is_file():
        print(f"error: not found: {path}", file=sys.stderr)
        return 2
    try:
        summary = validate_package(path)
    except ValidationError as exc:
        for problem in exc.problems:
            print(f"error: {problem}", file=sys.stderr)
        print("validation: FAILED", file=sys.stderr)
        return 1
    print_summary(summary, "package")
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        description="Build and validate Our Boighar book packages "
                    "(see docs/book-package.md).")
    sub = parser.add_subparsers(dest="command", required=True)

    build = sub.add_parser("build", help="build a package zip from inputs")
    build.add_argument("--book", help="book.json input")
    build.add_argument("--full", help="full.epub input (required)")
    build.add_argument("--summary", help="summary.epub input (optional)")
    build.add_argument("--quiz", help="quiz.json input (optional)")
    build.add_argument("--chapters", help="chapters.json input (optional)")
    build.add_argument("--cover", help="cover.jpg input (required)")
    build.add_argument("--from-dir",
                       help="directory holding allowlisted filenames; "
                            "explicit file flags override it")
    build.add_argument("--out", required=True, help="output package .zip")
    build.add_argument("--force", action="store_true",
                       help="overwrite --out if it exists")
    build.set_defaults(func=cmd_build)

    validate = sub.add_parser("validate", help="validate a package zip")
    validate.add_argument("package", help="package .zip to validate")
    validate.set_defaults(func=cmd_validate)

    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
