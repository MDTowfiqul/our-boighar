#!/usr/bin/env python3
"""Build the Our Boighar audio index (assets/audio/audio-index.json).

Reads the resource files in ../boighar-audio-resources (INDEX.md first,
then audiobooks-bn.md, nasheed-collection.md, zakir-naik-lectures.md,
ramadan-gift.md, quran-tilawat.md, seerah-playlists.md, and ALL 17 files
in lecture-series/) and writes ONE compact JSON index.

Stdlib only. Re-runnable: regenerates the JSON from the resource files.
Usage: python3 scripts/build-audio-index.py [resources-dir] [output-json]

Rules implemented (Phase 6 build plan / task spec):
- Item ids are "<collection>-<nnn>", sequential per collection, unique
  across the whole file (children included).
- Types: youtube / youtube_playlist / youtube_channel / link / pdf /
  article / download / mega / nolink (see classify_url).
- MEGA folders are stored as {"folder": <id>, "key": <key>} only.
  No folder URL is ever assembled, in the JSON, the script or comments.
- Duplicates across collections are kept as-is; nothing is deduped.
- Lecture-series anchors (hard fail, exit 1):
    series == 96, declared episodes (ilmdrive series) == 639,
    whole-series downloads == 29.
  "Declared episodes" is the sum of the "(K episodes)" counts on the
  13 ilmdrive channel pages only: the 4 Facebook-post channels also
  carry Bengali "(Nটি পর্ব)" counts, but the known 639 anchor is the
  ilmdrive total (the INDEX table's per-channel episode numbers).
  "Whole-series downloads" is the total of downloads[] entries on
  lecture items: the 28 "Full download" entries on the ilmdrive pages
  plus the 1 archive.org ZIP attached inline to Minar Media #23.
  (Note: the Other Audios file header claims 2 whole-series downloads
  but the file contains only 1 "Full download" line; the shortfall is
  reported as a warning, not papered over.)
  Baseera's per-series "Download links" lines are NOT "Full download"
  lines, so their archive/MEGA/AudioMack links are recorded as
  children of the matching series instead of downloads[].
"""

import json
import re
import sys
from collections import Counter
from datetime import datetime
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from zoneinfo import ZoneInfo

SCRIPT_DIR = Path(__file__).resolve().parent
WORKDIR = SCRIPT_DIR.parent
DEFAULT_RESOURCES = Path(__file__).resolve().parents[2] / "boighar-audio-resources"
DEFAULT_OUT = WORKDIR / "assets" / "audio" / "audio-index.json"

EXPECTED_SERIES = 96
EXPECTED_DECLARED_EPISODES = 639  # ilmdrive series only (see docstring)
EXPECTED_DOWNLOADS = 29

BN = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")

URL_RE = re.compile(r"https?://[^\s)>\"]+")
WWW_RE = re.compile(r"www\.[^\s)>\"]+")
MEGA_RE = re.compile(r"folder ID\s+([A-Za-z0-9_-]+),\s*key\s+([A-Za-z0-9_-]+)")
COUNT_BN_RE = re.compile(r"\(([০-৯0-9]+)\s*টি\s*পর্ব[^)]*\)")
COUNT_EN_RE = re.compile(r"\((\d+)\s*episodes?\)")
HEADER_COUNT_RE = re.compile(r"\*\*Count:\*\*\s*(\d+)")

WARNINGS = []
UNPARSED = []


def warn(msg):
    WARNINGS.append(msg)


def unparsed(fname, lineno, text):
    UNPARSED.append(f"{fname}:{lineno}: {text.strip()[:160]}")


def bn_int(s):
    return int(str(s).translate(BN))


def read_lines(path):
    return list(enumerate(path.read_text(encoding="utf-8").splitlines(), 1))


def find_urls(text):
    urls = URL_RE.findall(text)
    if not urls:
        m = WWW_RE.search(text)
        if m:
            urls = ["https://" + m.group(0)]
    return urls


def classify_url(url):
    """Type for a URL. youtube_playlist = any URL carrying a list= param."""
    if not url:
        return "nolink"
    p = urlparse(url)
    host = (p.netloc or "").lower()
    if "list" in parse_qs(p.query):
        return "youtube_playlist"
    if host == "youtu.be":
        # Short playlist links carry the playlist ID as the path
        # (youtu.be/PL...) — a PL id is a playlist, not a video.
        seg = p.path.strip("/").split("/")[0]
        if seg.startswith("PL"):
            return "youtube_playlist"
        return "youtube"
    if host.endswith("youtube.com"):
        if p.path.startswith("/watch"):
            return "youtube"
        return "youtube_channel"
    if url.lower().endswith(".pdf") or "/file/d/" in url:
        return "pdf"
    if "quraneralo.com" in host:
        return "article"
    if "archive.org/compress" in url:
        return "download"
    return "link"


def validate_url(url, where):
    if url is None:
        return
    if any(c.isspace() for c in url):
        warn(f"URL contains whitespace [{where}]: {url}")
    p = urlparse(url)
    if p.scheme not in ("http", "https") or not p.netloc:
        warn(f"URL failed validation [{where}]: {url}")


def clean_title(text):
    text = re.sub(r"\s+", " ", text.strip())
    text = re.sub(r"[\s–—-]+$", "", text)
    text = text.rstrip(":").strip()
    return text


SPEAKER_PREFIXES = (
    "মুফতি", "মুফতী", "মাওলানা", "শায়খ", "শাইখ", "শায়েখ",
    "ড.", "ডা.", "হাফেজ", "হাফিজ", "উস্তাদ",
)


def split_lecture_speaker(text):
    """Split 'title - speaker' for lecture episode bullets.

    Only splits when the final segment (after the last dash) starts
    with a recognised speaker honorific; otherwise the whole text is
    the title and the speaker stays None (never guess names).
    """
    for sep in (" — ", " – "):
        if sep in text:
            head, _, tail = text.rpartition(sep)
            tail = tail.strip()
            if head.strip() and tail and any(
                tail.startswith(p) for p in SPEAKER_PREFIXES
            ):
                return clean_title(head), clean_title(tail)
    return clean_title(text), None


def parse_full_download(line, fname, lineno):
    """One 'Full download ...' line -> list of downloads[] entries."""
    m = re.search(r"Full download\s*\(([^)]*)\)", line)
    label = m.group(1).strip() if m else "Full download"
    entries = []
    if "MEGA folder" in line:
        mm = MEGA_RE.search(line)
        if mm:
            entries.append(
                {"title": label, "type": "mega", "url": None,
                 "mega": {"folder": mm.group(1), "key": mm.group(2)}}
            )
        else:
            warn(f"MEGA folder without folder ID/key [{fname}:{lineno}]")
    for u in find_urls(line):
        if "archive.org" in u:
            entries.append(
                {"title": label, "type": "download", "url": u, "mega": None}
            )
        elif "MEGA folder" not in line:
            warn(f"unexpected URL in Full download line [{fname}:{lineno}]: {u}")
    return entries


def has_bengali(text):
    return any("\u0980" <= c <= "\u09ff" for c in text)


class Builder:
    """Per-collection item factory (sequential <collection>-<nnn> ids)."""

    def __init__(self, coll_id):
        self.coll = coll_id
        self.n = 0

    def item(self, title, speaker=None, lang=None, type="link", url=None,
             mega=None, note=None, count=None, children=None, downloads=None):
        self.n += 1
        validate_url(url, f"{self.coll}-{self.n:03d}")
        d = {"id": f"{self.coll}-{self.n:03d}", "title": title,
             "speaker": speaker, "lang": lang, "type": type, "url": url,
             "mega": mega, "note": note, "count": count}
        if children:
            d["children"] = children
        if downloads:
            d["downloads"] = downloads
        return d


# ---------------------------------------------------------------- audiobooks

def parse_audiobooks(path, fname):
    b = Builder("audiobooks")
    items = []
    section = None
    for lineno, raw in read_lines(path):
        line = raw.strip()
        if line.startswith("## "):
            section = line[3:].strip()
            continue
        if not line or line.startswith("#") or line.startswith("**"):
            continue
        if section == "Books":
            m = re.match(r"^\d+\.\s*(.*)$", line)
            if not m:
                unparsed(fname, lineno, line)
                continue
            body = m.group(1)
            urls = find_urls(body)
            if len(urls) == 2:  # #43: two parts -> ONE item, two children
                title = clean_title(body.split(" — ")[0])
                labels = re.findall(r"([০-৯]+[ময়]* খন্ড)", body)
                children = []
                for i, u in enumerate(urls):
                    suffix = labels[i] if i < len(labels) else f"পর্ব {i + 1}"
                    children.append(b.item(
                        title=f"{title} ({suffix})", lang="bn",
                        type=classify_url(u), url=u))
                items.append(b.item(
                    title=title, lang="bn", type="youtube_playlist",
                    url=None, children=children))
                continue
            if len(urls) != 1:
                unparsed(fname, lineno, line)
                continue
            url = urls[0]
            head = body[:body.find(url)]
            after = body[body.find(url) + len(url):].strip()
            note = None
            if after.startswith("(") and after.endswith(")"):
                note = after[1:-1]
            items.append(b.item(
                title=clean_title(head), lang="bn", type=classify_url(url),
                url=url, note=note))
        elif section == "Untitled videos (need book names)":
            urls = find_urls(line)
            if len(urls) != 1 or not line.startswith("- "):
                unparsed(fname, lineno, line)
                continue
            items.append(b.item(
                title="শিরোনামহীন ভিডিও", lang="bn", type="youtube",
                url=urls[0],
                note="নাম জানা যায়নি — পোস্টে শিরোনাম নেই"))
        # "Issues in the original list" section is prose-only: skipped.
    return items


# ------------------------------------------------------------------- nasheed

NASHEED_GROUPS = {
    1: ("আইনুদ্দিন আল-আজাদ (রাহি) — all gazals",
        "Ainuddin Al-Azad (Rahi) — all gazals"),
    2: ("Telegram channel songs", "Telegram channel songs"),
    3: ("YouTube singles", "YouTube singles"),
    4: ("বাংলা ইসলামি গান", "Bangla Islamic songs"),
    5: ("Nasheeds", "Nasheeds"),
    6: ("জুনায়েদ জামশেদ (রাহি) — playlist",
        "Junaid Jamshed (Rahi) — playlist"),
    7: ("Nasheed playlists", "Nasheed playlists"),
}
AINUDDIN = "আইনুদ্দিন আল-আজাদ"
JUNAID = "জুনায়েদ জামশেদ"


def _nasheed_numbered(body, b, section, fname, lineno):
    """One numbered nasheed line -> item (children for multi-URL lines)."""
    urls = find_urls(body)
    if section == 3 and not urls:
        title = re.sub(r"\s*—\s*\(no link in post\)\s*$", "", body).strip()
        return b.item(title=clean_title(title), lang="bn", type="nolink",
                      url=None, note="লিংক নেই")
    if len(urls) == 2 and section == 5:
        head = body[:body.find(urls[0])]
        # Drop the trailing "— i." label; the child carries "(i)".
        head = re.sub(r"\s*[—–-]\s*i{1,2}\.\s*$", "", head)
        title = clean_title(head)
        if "playlist:" in body:
            suffixes = ["(ভিডিও)", "(প্লেলিস্ট)"]
        else:
            suffixes = ["(i)", "(ii)"]
        children = [b.item(title=f"{title} {s}", lang="bn",
                           type=classify_url(u), url=u)
                    for s, u in zip(suffixes, urls)]
        return b.item(title=title, lang="bn", type=children[0]["type"],
                      url=None, children=children)
    if len(urls) != 1:
        unparsed(fname, lineno, body)
        return None
    url = urls[0]
    title = clean_title(body[:body.find(url)])
    return b.item(title=title, lang="bn", type=classify_url(url), url=url)


def parse_nasheed(path, fname):
    b = Builder("nasheed")
    groups = []
    current = None  # (section_no, items)
    for lineno, raw in read_lines(path):
        line = raw.strip()
        m = re.match(r"^## \[(\d+)\]\s*(.*)$", line)
        if m:
            if current is not None:
                groups.append(current)
            current = (int(m.group(1)), [])
            continue
        if not line or line.startswith("#") or line.startswith("**"):
            continue
        if current is None:
            continue
        sec, items = current
        if sec == 1:
            if line.startswith("- Collection:"):
                urls = find_urls(line)
                if urls:
                    items.append(b.item(
                        title="Collection", speaker=AINUDDIN, lang="bn",
                        type=classify_url(urls[0]), url=urls[0]))
                continue
            if line.startswith("- Favourites"):
                continue
            m = re.match(r"^\d+\.\s*(.*)$", line)
            if m:
                items.append(b.item(
                    title=clean_title(m.group(1)), speaker=AINUDDIN,
                    lang="bn", type="nolink", url=None, note="লিংক নেই"))
                continue
            unparsed(fname, lineno, line)
        elif sec == 2:
            m = re.match(r"^\d+\.\s*(.*)$", line)
            if m:
                it = _nasheed_numbered(m.group(1), b, sec, fname, lineno)
                if it:
                    items.append(it)
                continue
            unparsed(fname, lineno, line)
        elif sec == 3:
            m = re.match(r"^\d+\.\s*(.*)$", line)
            if m:
                it = _nasheed_numbered(m.group(1), b, sec, fname, lineno)
                if it:
                    items.append(it)
                continue
            unparsed(fname, lineno, line)
        elif sec == 4:
            if line.startswith("- Collection:"):
                urls = find_urls(line)
                if urls:
                    items.append(b.item(
                        title="Collection", lang="bn",
                        type=classify_url(urls[0]), url=urls[0]))
                continue
            if line.startswith("- Young artists"):
                names = line.split(":", 1)[1].strip()
                for name in [n.strip() for n in names.split(",") if n.strip()]:
                    items.append(b.item(
                        title=name, lang="bn", type="nolink", url=None,
                        note="লিংক নেই"))
                continue
            unparsed(fname, lineno, line)
        elif sec == 5:
            m = re.match(r"^\d+\.\s*(.*)$", line)
            if m:
                it = _nasheed_numbered(m.group(1), b, sec, fname, lineno)
                if it:
                    items.append(it)
                continue
            unparsed(fname, lineno, line)
        elif sec == 6:
            urls = find_urls(line)
            if len(urls) == 1 and line.startswith("- "):
                items.append(b.item(
                    title="জুনায়েদ জামশেদ (রাহি) — playlist",
                    speaker=JUNAID, lang="bn", type="youtube_playlist",
                    url=urls[0]))
                continue
            unparsed(fname, lineno, line)
        elif sec == 7:
            if not line.startswith("- "):
                unparsed(fname, lineno, line)
                continue
            body = line[2:].strip()
            urls = find_urls(body)
            if not urls:
                unparsed(fname, lineno, line)
                continue
            head = body[:body.find(urls[0])]
            # Drop a trailing ": i." label; the child carries "(i)".
            head = re.sub(r"\s*[:—–-]\s*i{1,2}\.\s*$", "", head)
            head = clean_title(head)
            if head.startswith("Arsha Ansari"):
                speaker = "Arsha Ansari"
            elif head.startswith("Islamic Releases"):
                speaker = "Islamic Releases"
            elif head.endswith(" নাশীদ"):
                speaker = head[:-len(" নাশীদ")].strip()
            elif " অনুদিত" in head:
                speaker = head.split(" অনুদিত")[0].strip()
            else:
                speaker = None
            if len(urls) == 2:  # Arsha Ansari: two playlists
                children = [b.item(title=f"{head} (i)", speaker=speaker,
                                   lang="bn", type=classify_url(urls[0]),
                                   url=urls[0]),
                            b.item(title=f"{head} (ii)", speaker=speaker,
                                   lang="bn", type=classify_url(urls[1]),
                                   url=urls[1])]
                items.append(b.item(
                    title=head, speaker=speaker, lang="bn",
                    type="youtube_playlist", url=None, children=children))
            else:
                items.append(b.item(
                    title=head, speaker=speaker, lang="bn",
                    type=classify_url(urls[0]), url=urls[0]))
    if current is not None:
        groups.append(current)
    out = []
    for sec, items in groups:
        bn, en = NASHEED_GROUPS[sec]
        out.append({"id": f"section-{sec}", "title_bn": bn, "title_en": en,
                    "items": items})
    return out


# ------------------------------------------------------------------ lectures

FB_CHANNELS = [
    ("raindrops-media", "Raindrops Media", "Raindrops Media", False),
    ("baseera", "Baseera Media", "Baseera Media", False),
    ("minar-media", "Minar Media", "Minar Media", False),
    ("risalatul-islam-bd", "Risalatul Islam BD", "Risalatul Islam BD", False),
]
ILM_CHANNELS = [
    ("ummah-network", "Ummah Network", "Ummah Network"),
    ("mubashshireen-media", "Mubashshireen Media", "Mubashshireen Media"),
    ("bangla-islamic-audio-albums", "বাংলা ইসলামিক অডিও",
     "Bangla Islamic Audio Albums"),
    ("ibadah-media", "ইবাদাহ", "Ibadah Media"),
    ("khutbah-tv", "Khutbah TV", "Khutbah TV"),
    ("islam-house", "ইসলাম হাউজ", "Islam House"),
    ("universal-vision", "Universal Vision", "Universal Vision"),
    ("the-muslim-glass", "The Muslim Glass", "The Muslim Glass"),
    ("raiyan-media", "Raiyan Media", "Raiyan Media"),
    ("an-nasihah-audio", "আন-নাসিহা", "An-Nasihah Audio"),
    ("islam-talk-bd", "Islam Talk BD", "Islam Talk BD"),
    ("epics-of-glory", "Epics of Glory", "Epics of Glory"),
    ("other-audios", "Other channels", "Other channels"),
]


def parse_fb_series_item(body, b, fname, lineno, stats):
    """One numbered series line from a Facebook-post channel file."""
    urls = find_urls(body)
    mega = None
    if "MEGA folder" in body and not urls:
        mm = MEGA_RE.search(body)
        if mm:
            mega = {"folder": mm.group(1), "key": mm.group(2)}
            body = body[:mm.start()].strip()
            # Drop the "— MEGA folder" label that precedes the ID/key.
            body = re.sub(r"\s*[—–-]\s*MEGA folder\s*:?\s*$", "", body).strip()
        else:
            warn(f"MEGA folder without folder ID/key [{fname}:{lineno}]")
    count = None
    cm = COUNT_BN_RE.search(body)
    if cm:
        count = bn_int(cm.group(1))
        body = (body[:cm.start()] + body[cm.end():]).strip()
        body = re.sub(r"\s+", " ", body)
    if len(urls) >= 3 or (" | " in body and len(urls) >= 2):
        # Minar #23: YouTube + archive ZIP + two AudioMack links, one line.
        title = clean_title(body.split(" — ")[0])
        downloads = []
        children = []
        for seg in body.split(" | "):
            seg_urls = find_urls(seg)
            if not seg_urls:
                continue
            label = seg.split(":", 1)[0].strip()
            if "archive.org" in seg:
                downloads.append({"title": label, "type": "download",
                                  "url": seg_urls[0], "mega": None})
            elif "YouTube" in seg:
                main_url = seg_urls[0]
                main_type = classify_url(main_url)
            else:
                children.append(b.item(
                    title=clean_title(label), lang="bn",
                    type=classify_url(seg_urls[0]), url=seg_urls[0]))
        stats["series"] += 1
        return b.item(title=title, lang="bn", type=main_type, url=main_url,
                      count=count, children=children or None,
                      downloads=downloads or None)
    if mega is not None:
        title = clean_title(body)
        stats["series"] += 1
        return b.item(title=title, lang="bn", type="mega", url=None,
                      mega=mega, count=count)
    if len(urls) != 1:
        unparsed(fname, lineno, body)
        return None
    url = urls[0]
    head = body[:body.find(url)]
    parts = [p.strip() for p in head.split(" — ") if p.strip()]
    if len(parts) > 1:
        note = parts[-1]
        title = " — ".join(parts[:-1])
    else:
        note = None
        title = parts[0] if parts else ""
    stats["series"] += 1
    return b.item(title=clean_title(title), lang="bn",
                  type=classify_url(url), url=url, note=note, count=count)


def parse_bullet_link(line, b, fname, lineno):
    """'- Label: URL' / '- Label — URL' -> group-level link item."""
    urls = find_urls(line)
    if len(urls) != 1:
        unparsed(fname, lineno, line)
        return None
    url = urls[0]
    body = line.lstrip("- ").strip()
    head = body[:body.find(url)] if url in body else ""
    title = clean_title(head)
    if not title:
        unparsed(fname, lineno, line)
        return None
    return b.item(title=title, lang="bn", type=classify_url(url), url=url)


def parse_baseera_download(line, b, series_by_title, group_items,
                           fname, lineno):
    """'Label: archive — URL | MEGA folder — ... | AudioMack — URL' line."""
    body = line.lstrip("- ").strip()
    label, _, rest = body.partition(": ")
    if not rest:
        unparsed(fname, lineno, line)
        return
    children = []
    for seg in [s.strip() for s in rest.split(" | ")]:
        if seg.startswith("MEGA folder"):
            mm = MEGA_RE.search(seg)
            if mm:
                children.append(b.item(
                    title="MEGA folder", lang="bn", type="mega", url=None,
                    mega={"folder": mm.group(1), "key": mm.group(2)}))
            else:
                warn(f"MEGA folder without folder ID/key [{fname}:{lineno}]")
        elif "archive.org" in seg:
            urls = find_urls(seg)
            if urls:
                children.append(b.item(
                    title="archive.org ZIP", lang="bn", type="download",
                    url=urls[0]))
        else:
            urls = find_urls(seg)
            if urls:
                children.append(b.item(
                    title="AudioMack", lang="bn",
                    type=classify_url(urls[0]), url=urls[0]))
    if label == "Mixed albums (all other series together)":
        group_items.append(b.item(
            title=label, lang="bn", type="link", url=None, children=children))
        return
    target = series_by_title.get(label)
    if target is None:
        unparsed(fname, lineno, line)
        return
    target["children"] = target.get("children", []) + children


def parse_fb_channel(path, fname, stem, title_bn, title_en, b, stats):
    items = []
    series_by_title = {}
    section = None
    header_series = None
    for lineno, raw in read_lines(path):
        line = raw.strip()
        if line.startswith("**Count:**"):
            hm = HEADER_COUNT_RE.search(line)
            if hm:
                header_series = int(hm.group(1))
            continue
        if line.startswith("## "):
            section = line[3:].strip()
            continue
        if not line or line.startswith("#") or line.startswith("**"):
            continue
        series_sections = ("Lecture series", "তাফসির (Tafsir)",
                           "অন্যান্য লেকচার",
                           "রাসূল সাঃ এর জীবনী (Seerah — শায়খ আব্দুল কাইয়ুম)")
        if section in series_sections:
            m = re.match(r"^\d+\.\s*(.*)$", line)
            if not m:
                unparsed(fname, lineno, line)
                continue
            before = stats["series"]
            it = parse_fb_series_item(m.group(1), b, fname, lineno, stats)
            if it is not None:
                items.append(it)
                if stats["series"] > before:
                    series_by_title[it["title"]] = it
            continue
        if section == "Download links (whole series)":
            it = parse_bullet_link(line, b, fname, lineno)
            if it:
                items.append(it)
            continue
        if section == "Download links (per series)":
            parse_baseera_download(line, b, series_by_title, items,
                                   fname, lineno)
            continue
        if section == "Download":
            it = parse_bullet_link(line, b, fname, lineno)
            if it:
                items.append(it)
            continue
        if section == "Channel":
            it = parse_bullet_link(line, b, fname, lineno)
            if it:
                items.append(it)
            continue
        # "Notes" and anything else: prose-only, skipped.
    if stem == "risalatul-islam-bd":
        # Known copy-paste error in the source post: the "all lectures in
        # one place" link points at Minar Media's page, not this channel.
        items.append(b.item(
            title="All lectures in one place", lang="bn", type="link",
            url="https://ilmdrive.com/minar-media",
            note="মূল পোস্টের লিংকটি ভুল — মিনার মিডিয়ার পাতায় যায়"))
    if header_series is not None and header_series != stats.get(
            "last_series_check", header_series):
        pass  # per-file check done by caller via stats snapshot
    return {"id": stem, "title_bn": title_bn, "title_en": title_en,
            "items": items}


def parse_ilmdrive_channel(path, fname, stem, title_bn, title_en, b, stats):
    items = []
    current = None
    header = {}
    for lineno, raw in read_lines(path):
        line = raw.strip()
        if line.startswith("**Count:**"):
            m = re.search(
                r"(\d+)\s+series/albums,\s*(\d+)\s+episode links,\s*(\d+)"
                r"\s+whole-series download links", line)
            if m:
                header = {"series": int(m.group(1)),
                          "episodes": int(m.group(2)),
                          "downloads": int(m.group(3))}
            continue
        if line.startswith("## "):
            m = re.match(r"## \d+\.\s*(.*?)\s*\((\d+)\s*episodes?\)\s*$", line)
            if not m:
                unparsed(fname, lineno, line)
                current = None
                continue
            title, count = m.group(1).strip(), int(m.group(2))
            stats["series"] += 1
            stats["declared_ilmdrive"] += count
            stats["file_series"] += 1
            stats["file_declared"] += count
            current = b.item(title=title, lang="bn", type="link", url=None,
                             count=count)
            items.append(current)
            continue
        if not line or line.startswith("#") or line.startswith("**"):
            continue
        if current is None:
            unparsed(fname, lineno, line)
            continue
        if line.startswith("- "):
            if "Full download" in line:
                entries = parse_full_download(line, fname, lineno)
                stats["dl_entries"] += len(entries)
                stats["file_dl"] += len(entries)
                if entries:
                    current.setdefault("downloads", []).extend(entries)
                continue
            urls = find_urls(line)
            if len(urls) != 1:
                unparsed(fname, lineno, line)
                continue
            url = urls[0]
            head = line[2:line.find(url)] if url in line else ""
            title, speaker = split_lecture_speaker(head)
            child = b.item(title=title, speaker=speaker, lang="bn",
                           type="link", url=url)
            current.setdefault("children", []).append(child)
            continue
        unparsed(fname, lineno, line)
    # Fix up series types now children/downloads are known.
    for it in items:
        if it.get("children"):
            it["type"] = "link"
        elif it.get("downloads"):
            it["type"] = it["downloads"][0]["type"]
        else:
            warn(f"lecture series with no episodes or downloads: "
                 f"{it['title']} [{fname}]")
    if header:
        if header["series"] != stats["file_series"]:
            warn(f"{fname}: header says {header['series']} series, "
                 f"parsed {stats['file_series']}")
        if header["episodes"] != stats["file_declared"]:
            warn(f"{fname}: header says {header['episodes']} episodes, "
                 f"declared {stats['file_declared']}")
        if header["downloads"] != stats["file_dl"]:
            warn(f"{fname}: header says {header['downloads']} whole-series "
                 f"downloads, parsed {stats['file_dl']} Full-download entries")
    return {"id": stem, "title_bn": title_bn, "title_en": title_en,
            "items": items}


def parse_lectures(res_dir):
    b = Builder("lectures")
    stats = {"series": 0, "declared_ilmdrive": 0, "dl_entries": 0}
    groups = []
    for stem, title_bn, title_en, _ilm in FB_CHANNELS:
        fname = f"lecture-series/{stem}.md"
        before = stats["series"]
        groups.append(parse_fb_channel(
            res_dir / "lecture-series" / f"{stem}.md", fname, stem,
            title_bn, title_en, b, stats))
    for stem, title_bn, title_en in ILM_CHANNELS:
        fname = f"lecture-series/{stem}.md"
        stats["file_series"] = 0
        stats["file_declared"] = 0
        stats["file_dl"] = 0
        groups.append(parse_ilmdrive_channel(
            res_dir / "lecture-series" / f"{stem}.md", fname, stem,
            title_bn, title_en, b, stats))
    stats["series_fb"] = None  # (kept simple: series counted globally)
    return groups, stats


# ---------------------------------------------------------------- zakir-naik

def parse_zakir(path, fname):
    b = Builder("zakir-naik")
    items = []
    for lineno, raw in read_lines(path):
        line = raw.strip()
        if not line or line.startswith("#") or line.startswith("**"):
            continue
        m = re.match(r"^\d+\.\s*(.*)$", line)
        if not m:
            unparsed(fname, lineno, line)
            continue
        body = m.group(1)
        urls = find_urls(body)
        if len(urls) != 1:
            unparsed(fname, lineno, line)
            continue
        url = urls[0]
        head = body[:body.find(url)]
        after = body[body.find(url) + len(url):].strip()
        note = None
        if after.startswith("(") and after.endswith(")"):
            note = after[1:-1]
        head = re.sub(r"\s*—\s*playlist:\s*$", "", head.strip())
        items.append(b.item(
            title=clean_title(head), speaker="ডা. জাকির নায়েক", lang="bn",
            type=classify_url(url), url=url, note=note))
    return items


# ------------------------------------------------------------------- ramadan

RAMADAN_GROUPS = [
    ("part-1-videos", "Part 1 — Preparation & motivation (videos)"),
    ("part-1-preparation", "Part 1 — Preparation videos"),
    ("part-1-articles", "Part 1 — Articles"),
    ("part-2-videos", "Part 2 — Fiqh of fasting (videos)"),
    ("part-2-books", "Part 2 — Books (via Bangla Hadith app)"),
    ("part-3-videos", "Part 3 — Staying on worship (videos)"),
    ("part-3-books", "Part 3 — Books"),
    ("part-3-more", "Part 3 — More"),
]
RAMADAN_HEADINGS = {
    "Part 1 — Preparation & motivation (videos)": "part-1-videos",
    "Preparation videos": "part-1-preparation",
    "Articles (quraneralo.com)": "part-1-articles",
    "Videos": None,  # disambiguated by current part
    "Books (via Bangla Hadith app — 'গ্রন্থসমূহ' → 'সিয়াম')": "part-2-books",
    "Books (via https://justpaste.it/ramadan20)": "part-3-books",
    "More": "part-3-more",
}


def parse_ramadan(path, fname):
    b = Builder("ramadan")
    groups = {gid: [] for gid, _ in RAMADAN_GROUPS}
    order = [gid for gid, _ in RAMADAN_GROUPS]
    current_part = None
    current_group = None
    for lineno, raw in read_lines(path):
        line = raw.strip()
        if line.startswith("## Part "):
            current_part = line[3:].split(" — ")[0].strip()  # "Part 1"
            # Videos sit directly under the ## Part heading (before any
            # ### subsection), so default to the part's videos group.
            num = current_part.split()[-1]
            current_group = f"part-{num}-videos"
            continue
        if line.startswith("### "):
            heading = line[4:].strip()
            gid = RAMADAN_HEADINGS.get(heading)
            if gid is None and heading == "Videos":
                gid = ("part-2-videos" if current_part == "Part 2"
                       else "part-3-videos")
            current_group = gid
            continue
        if not line or line.startswith("#") or line.startswith("**"):
            continue
        if current_group is None:
            unparsed(fname, lineno, line)
            continue
        items = groups[current_group]
        body = re.sub(r"^(\d+\.\s*|-\s*)", "", line)
        urls = find_urls(body)
        if line.startswith("- App:"):
            if len(urls) == 1:
                items.append(b.item(
                    title="Bangla Hadith app", lang="en",
                    type=classify_url(urls[0]), url=urls[0]))
            else:
                unparsed(fname, lineno, line)
            continue
        if not urls:
            # Book with no direct link (Part 2 / Part 3 Books sections).
            items.append(b.item(
                title=clean_title(body), lang="bn" if has_bengali(body)
                else "en", type="nolink", url=None,
                note="পোস্টে সরাসরি লিংক নেই"))
            continue
        if len(urls) >= 3:
            # Bayyinah: three playlists in one line -> one item, 3 children.
            years = re.findall(r"(\d{4})\s*—\s*https?://", body)
            title = clean_title(body.split(": 2020")[0]) if years else \
                clean_title(body[:body.find(urls[0])])
            children = []
            for y, u in zip(years, urls):
                children.append(b.item(
                    title=f"{title} ({y})", lang="bn",
                    type=classify_url(u), url=u))
            items.append(b.item(
                title=title, lang="bn", type="youtube_playlist", url=None,
                children=children))
            continue
        url = urls[0]
        head = body[:body.find(url)]
        parts = [p.strip() for p in head.split(" — ") if p.strip()]
        # Last part may be a bare "playlist:" label; drop it.
        if parts and parts[-1].startswith("playlist:"):
            parts = parts[:-1]
        speaker = None
        note = None
        if len(parts) >= 2:
            # Two parts here means title + speaker: the URL itself was
            # the last segment of the line and is already removed.
            title = parts[0]
            middle = " — ".join(parts[1:])
            if middle == "Q&A":
                note = "Q&A"
            else:
                speaker = middle
        elif len(parts) == 1:
            title = parts[0]
        else:
            unparsed(fname, lineno, line)
            continue
        lang = "bn" if has_bengali(title) else "en"
        items.append(b.item(
            title=clean_title(title), speaker=speaker, lang=lang,
            type=classify_url(url), url=url, note=note))
    out = []
    titles = dict(RAMADAN_GROUPS)
    for gid in order:
        out.append({"id": gid, "title_bn": titles[gid],
                    "title_en": titles[gid], "items": groups[gid]})
    return out


# ------------------------------------------------------------------ tilawat

TILAWAT_GROUPS = [
    ("best-sites", "Best sites", "Best sites"),
    ("reciters", "Reciters", "Reciters"),
    ("more-reciters", "More popular reciters", "More popular reciters"),
    ("favourites", "Favourite recitations", "Favourite recitations"),
    ("related", "Related", "Related"),
]
TILAWAT_HEADINGS = {
    "Best sites": "best-sites",
    "Reciters (21)": "reciters",
    "More popular reciters": "more-reciters",
    "Favourite recitations (single videos)": "favourites",
    "Related": "related",
}


def parse_tilawat(path, fname):
    b = Builder("tilawat")
    groups = {gid: [] for gid, _, _ in TILAWAT_GROUPS}
    order = [gid for gid, _, _ in TILAWAT_GROUPS]
    current = None
    for lineno, raw in read_lines(path):
        line = raw.strip()
        if line.startswith("## "):
            current = TILAWAT_HEADINGS.get(line[3:].strip())
            if current is None:
                warn(f"tilawat: unknown section [{fname}:{lineno}]: {line}")
            continue
        if not line or line.startswith("#") or line.startswith("**"):
            continue
        if current is None:
            unparsed(fname, lineno, line)
            continue
        body = re.sub(r"^(\d+\.\s*|-\s*)", "", line)
        urls = find_urls(body)
        if not urls:
            title = re.sub(r"\s*—\s*\(no link in post\)\s*$", "", body).strip()
            groups[current].append(b.item(
                title=clean_title(title), lang="ar", type="nolink",
                url=None, note="লিংক নেই"))
            continue
        if len(urls) != 1:
            unparsed(fname, lineno, line)
            continue
        url = urls[0]
        head = body[:body.find(url)]
        parts = [p.strip() for p in head.split(" — ") if p.strip()]
        if len(parts) >= 2:
            # Two parts means title + speaker: the URL was the last
            # segment of the line and is already removed.
            title, speaker = parts[0], " — ".join(parts[1:])
        elif len(parts) == 1:
            title, speaker = parts[0], None
        else:
            unparsed(fname, lineno, line)
            continue
        groups[current].append(b.item(
            title=clean_title(title), speaker=speaker, lang="ar",
            type=classify_url(url), url=url))
    out = []
    titles = {gid: (bn, en) for gid, bn, en in TILAWAT_GROUPS}
    for gid in order:
        bn, en = titles[gid]
        out.append({"id": gid, "title_bn": bn, "title_en": en,
                    "items": groups[gid]})
    return out


# ------------------------------------------------------------------- seerah

def parse_seerah(path, fname):
    b = Builder("seerah")
    items = []
    for lineno, raw in read_lines(path):
        line = raw.strip()
        if not line or line.startswith("#") or line.startswith("**"):
            continue
        if line.startswith("## "):
            continue
        m = re.match(r"^\d+\.\s*(.*)$", line)
        if m:
            body = m.group(1)
            urls = find_urls(body)
            if len(urls) != 1:
                unparsed(fname, lineno, line)
                continue
            url = urls[0]
            head = body[:body.find(url)].strip()
            head = re.sub(r"\s*[—–-]\s*$", "", head)
            lm = re.search(r"\((বাংলা|ইংরেজি)([^)]*)\)", head)
            lang = None
            note = None
            if lm:
                lang = "bn" if lm.group(1) == "বাংলা" else "en"
                rest = lm.group(2).strip().lstrip(",").strip()
                if rest:
                    note = rest
                head = (head[:lm.start()] + head[lm.end():]).strip()
                head = re.sub(r"\s+", " ", head)
            items.append(b.item(
                title=clean_title(head), lang=lang,
                type=classify_url(url), url=url, note=note))
            continue
        if line.startswith("- "):
            # Anwar al-Awlaki: 41-episode series, no link in the post.
            body = line[2:].strip()
            title = body.split(" — ")[0].strip()
            items.append(b.item(
                title=clean_title(title), lang=None, type="nolink",
                url=None, note="41-episode Seerah series (no link in the post)"))
            continue
        unparsed(fname, lineno, line)
    return items


# --------------------------------------------------------------------- main

COLLECTIONS = [
    ("audiobooks", "ইসলামিক অডিও বুক কালেকশন",
     "Islamic Audiobook Collection", "audiobook", "bn",
     "https://www.facebook.com/groups/963422407394224/permalink/1329521140784347/"),
    ("nasheed", "ইসলামিক গান/নাসিদ কালেকশন",
     "Islamic Nasheed Collection", "nasheed", "bn",
     "https://www.facebook.com/groups/963422407394224/permalink/1315329408870187/"),
    ("lectures", "ইসলামিক লেকচার সিরিজ এর মেগা কালেকশন",
     "Islamic Lecture Series Mega Collection", "lecture", "bn",
     "https://www.facebook.com/groups/963422407394224/permalink/1258588077877654/"),
    ("zakir-naik", "ডা. জাকির নায়েক লেকচার সমগ্র",
     "Dr. Zakir Naik — Complete Lectures", "lecture", "bn",
     "https://www.facebook.com/groups/963422407394224/permalink/1236733533396442/"),
    ("ramadan", "রমাদানের উপহার", "Ramadan Gift", "ramadan", None,
     "https://www.facebook.com/groups/963422407394224/permalink/1421481491588311/"),
    ("tilawat", "কোরআন তিলাওয়াত শুনুন", "Qur'an Recitation", "tilawat", "ar",
     "https://www.facebook.com/groups/963422407394224/permalink/1288820844854377/"),
    ("seerah", "সীরাহ/রাসূল [সাঃ] এর জীবনীর ইউটিউব প্লে-লিস্ট",
     "Seerah Playlists", "seerah", None,
     "https://www.facebook.com/groups/963422407394224/permalink/991916684544796/"),
]


def walk_items(items):
    for it in items:
        yield it
        for ch in it.get("children", []):
            yield ch


def collection_items(coll):
    if "groups" in coll:
        for g in coll["groups"]:
            yield from walk_items(g["items"])
    else:
        yield from walk_items(coll["items"])


def main(argv):
    res_dir = Path(argv[1]) if len(argv) > 1 else DEFAULT_RESOURCES
    out_path = Path(argv[2]) if len(argv) > 2 else DEFAULT_OUT
    if not res_dir.is_dir():
        print(f"resources dir not found: {res_dir}", file=sys.stderr)
        return 2

    collections = []
    lecture_stats = None

    for coll_id, bn, en, kind, lang, source in COLLECTIONS:
        coll = {"id": coll_id, "title_bn": bn, "title_en": en, "kind": kind,
                "lang": lang, "source": source}
        if coll_id == "audiobooks":
            coll["items"] = parse_audiobooks(
                res_dir / "audiobooks-bn.md", "audiobooks-bn.md")
        elif coll_id == "nasheed":
            coll["groups"] = parse_nasheed(
                res_dir / "nasheed-collection.md", "nasheed-collection.md")
        elif coll_id == "lectures":
            groups, lecture_stats = parse_lectures(res_dir)
            coll["groups"] = groups
        elif coll_id == "zakir-naik":
            coll["items"] = parse_zakir(
                res_dir / "zakir-naik-lectures.md", "zakir-naik-lectures.md")
        elif coll_id == "ramadan":
            coll["groups"] = parse_ramadan(
                res_dir / "ramadan-gift.md", "ramadan-gift.md")
        elif coll_id == "tilawat":
            coll["groups"] = parse_tilawat(
                res_dir / "quran-tilawat.md", "quran-tilawat.md")
        elif coll_id == "seerah":
            coll["items"] = parse_seerah(
                res_dir / "seerah-playlists.md", "seerah-playlists.md")
        collections.append(coll)

    data = {"generated": datetime.now(ZoneInfo("Asia/Dhaka")).date().isoformat(),
            "generator": "scripts/build-audio-index.py",
            "collections": collections}

    # ---- integrity: ids unique across the whole file
    seen = Counter(it["id"] for c in collections for it in collection_items(c))
    dupes = [i for i, n in seen.items() if n > 1]
    if dupes:
        print(f"ERROR: duplicate item ids: {dupes}", file=sys.stderr)
        return 1

    # ---- lecture-series anchors (hard fail)
    lecture_coll = next(c for c in collections if c["id"] == "lectures")
    lecture_all = list(collection_items(lecture_coll))
    n_downloads = sum(len(it.get("downloads", [])) for it in lecture_all)
    n_series = lecture_stats["series"]
    n_declared = lecture_stats["declared_ilmdrive"]
    # Declared episodes across ALL lecture series (FB counts included),
    # for the report only; the 639 anchor is ilmdrive-only.
    n_declared_all = sum(
        (it.get("count") or 0) for it in lecture_all)
    errors = []
    if n_series != EXPECTED_SERIES:
        errors.append(f"lecture series: got {n_series}, "
                      f"expected {EXPECTED_SERIES}")
    if n_declared != EXPECTED_DECLARED_EPISODES:
        errors.append(f"declared episodes (ilmdrive): got {n_declared}, "
                      f"expected {EXPECTED_DECLARED_EPISODES}")
    if n_downloads != EXPECTED_DOWNLOADS:
        errors.append(f"whole-series downloads: got {n_downloads}, "
                      f"expected {EXPECTED_DOWNLOADS}")
    if errors:
        for e in errors:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8")

    # ---- per-collection counts summary
    print(f"wrote {out_path} ({out_path.stat().st_size} bytes)")
    print(f"generated: {data['generated']}  "
          f"generator: {data['generator']}")
    print()
    print("per-collection counts (top-level / incl. children):")
    grand_types = Counter()
    grand_top = grand_all = grand_dl = 0
    for coll in collections:
        if "groups" in coll:
            top = sum(len(g["items"]) for g in coll["groups"])
        else:
            top = len(coll["items"])
        all_items = list(collection_items(coll))
        types = Counter(it["type"] for it in all_items)
        n_dl = sum(len(it.get("downloads", [])) for it in all_items)
        grand_types.update(types)
        grand_top += top
        grand_all += len(all_items)
        grand_dl += n_dl
        print(f"  {coll['id']:12s} top={top:3d} all={len(all_items):3d} "
              f"downloads={n_dl:2d}  " +
              " ".join(f"{t}={n}" for t, n in sorted(types.items())))
    print(f"  {'TOTAL':12s} top={grand_top:3d} all={grand_all:3d} "
          f"downloads={grand_dl:2d}  " +
          " ".join(f"{t}={n}" for t, n in sorted(grand_types.items())))
    print()
    print("lecture-series anchors: "
          f"series={n_series} (expected {EXPECTED_SERIES}), "
          f"declared episodes (ilmdrive)={n_declared} "
          f"(expected {EXPECTED_DECLARED_EPISODES}), "
          f"whole-series downloads={n_downloads} "
          f"(expected {EXPECTED_DOWNLOADS})")
    print(f"declared episodes (all lecture series, FB counts included)="
          f"{n_declared_all}")
    n_ep_children = sum(len(it.get("children", [])) for it in lecture_all
                        if it.get("children"))
    print(f"listed lecture episode children in source files: "
          f"{n_ep_children} (vs {n_declared} declared ilmdrive episodes; "
          f"most ilmdrive series list no episode bullets, only a download)")
    if WARNINGS:
        print()
        print(f"warnings ({len(WARNINGS)}):")
        for w in WARNINGS:
            print(f"  - {w}")
    if UNPARSED:
        print()
        print(f"unparsed lines ({len(UNPARSED)}):")
        for u in UNPARSED:
            print(f"  - {u}")
    else:
        print()
        print("unparsed lines: none")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
