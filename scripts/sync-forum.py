#!/usr/bin/env python3
"""Sync Our Boighar forum threads from the Our Family Telegram group.

Reads new messages via the Bot API (getUpdates + stored offset watermark),
groups them into threads per forum board, and writes forum.json for the
Jekyll site plus a state file (watermark + threads) for the next run.
Auth: the bot token comes ONLY from the TELEGRAM_BOT_TOKEN environment
variable (repo secret at runtime); never hardcoded or written to disk.
Test/backfill (no network): TELEGRAM_BOT_TOKEN=fake-test-token \
python3 scripts/sync-forum.py --updates-file <getUpdates JSON>.
Standard library only.
"""

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone

API_BASE = "https://api.telegram.org"

# Messages carrying one of these fields are Telegram service messages, not
# user posts. The list is explicit so a new service type is noticed rather
# than silently becoming a thread. (The no-text/no-media fallback in
# is_service_message covers future service types not listed here.)
SERVICE_KEYS = set("""
    forum_topic_created forum_topic_edited forum_topic_closed
    forum_topic_reopened general_forum_topic_hidden
    general_forum_topic_unhidden new_chat_member new_chat_members
    left_chat_member new_chat_title new_chat_photo delete_chat_photo
    group_chat_created supergroup_chat_created channel_chat_created
    migrate_to_chat_id migrate_from_chat_id pinned_message
""".split())

# Media-only messages with no caption get these titles, never an empty one.
MEDIA_TITLES = {"photo": "[photo]", "sticker": "[sticker]",
                "document": "[file]", "video": "[file]", "voice": "[file]",
                "video_note": "[file]", "audio": "[file]",
                "animation": "[file]"}

MAX_THREADS = 50
TITLE_LEN = 120
FALLBACK_AUTHOR = "একজন পাঠক"


def fail(message):
    print(f"sync-forum: error: {message}", file=sys.stderr)
    sys.exit(1)


def load_json(path):
    with open(path, "r", encoding="utf-8") as fh:
        return json.load(fh)


def write_atomic(path, data):
    """Write deterministically (sorted keys) via temp file + rename."""
    text = json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(text)
    os.replace(tmp, path)


def api_call(token, method, payload):
    url = f"{API_BASE}/bot{token}/{method}"
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=body,
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return json.load(resp)
    except urllib.error.HTTPError as exc:
        fail(f"Telegram API HTTP {exc.code} on {method}: "
             f"{exc.read().decode('utf-8', 'replace')[:500]}")
    except urllib.error.URLError as exc:
        fail(f"Telegram API network error on {method}: {exc.reason}")
    except (ValueError, OSError) as exc:
        fail(f"Telegram API call {method} failed: {exc}")


def get_updates(token, offset):
    payload = {"timeout": 30, "allowed_updates": ["message", "edited_message"]}
    if offset is not None:
        payload["offset"] = offset
    result = api_call(token, "getUpdates", payload)
    if not result.get("ok"):
        fail(f"getUpdates returned not-ok: {result}")
    return result.get("result", [])


def display_name(sender):
    if not sender:
        return FALLBACK_AUTHOR
    name = " ".join(p for p in ((sender.get("first_name") or "").strip(),
                                (sender.get("last_name") or "").strip()) if p)
    return name or sender.get("username") or FALLBACK_AUTHOR


def thread_title(message):
    """First-message text, or caption, or a media fallback. Never empty."""
    text = (message.get("text") or message.get("caption") or "").strip()
    if text:
        return text[:TITLE_LEN]
    for key, fallback in MEDIA_TITLES.items():
        if key in message:
            return fallback
    return "[file]"


def is_service_message(message):
    if any(key in message for key in SERVICE_KEYS):
        return True
    # When in doubt: a message with no text/caption and no media is not a
    # user post (covers future service types Telegram may add).
    if not (message.get("text") or message.get("caption")):
        return not any(key in message for key in MEDIA_TITLES)
    return False


def is_bot_message(message):
    # Judgement call: skip ANY bot message (from.is_bot), not just our own.
    # Needs no extra getMe call (so --updates-file mode stays offline) and
    # keeps other bots' posts out of the forum too.
    return bool((message.get("from") or {}).get("is_bot"))


def find_thread_for_reply(reply_to, msg_to_thread):
    """Walk the reply chain up until a message we already know is found."""
    seen = set()
    current = reply_to
    while isinstance(current, dict) and current.get("message_id") not in seen:
        seen.add(current.get("message_id"))
        key = msg_to_thread.get(current.get("message_id"))
        if key:
            return key
        current = current.get("reply_to_message")
    return None


def process_message(message, boards_by_topic, threads, msg_to_thread):
    """Route one message into a thread. Returns True if threads changed."""
    if is_service_message(message) or is_bot_message(message):
        return False

    topic_id = message.get("message_thread_id")
    if topic_id is None:
        # Bot API convention: General-topic messages carry no thread id.
        # General is NOT a board and is NOT mirrored — skip, debug only.
        print(f"sync-forum: debug: skipping General-topic message "
              f"{message.get('message_id')} (no message_thread_id; "
              f"General is not mirrored)", file=sys.stderr)
        return False
    board = boards_by_topic.get(topic_id)
    if board is None:
        print(f"sync-forum: warning: unknown topic {topic_id}, skipping "
              f"message {message.get('message_id')}", file=sys.stderr)
        return False

    message_id = message.get("message_id")
    date = int(message.get("date") or 0)
    reply_to = message.get("reply_to_message")
    thread_key = find_thread_for_reply(reply_to, msg_to_thread) \
        if isinstance(reply_to, dict) else None

    if thread_key is None:
        # New thread, keyed <topic_id>-<root message_id>.
        thread_key = f"{topic_id}-{message_id}"
        if thread_key in threads:
            return False  # Already seen (e.g. duplicate delivery).
        threads[thread_key] = {
            "id": thread_key, "board": board["id"],
            "title": thread_title(message),
            "author": display_name(message.get("from")),
            "replies": 0, "last_activity": date,
            "url": f"https://t.me/Our_Family_bd/{message_id}",
            "message_ids": [message_id],
        }
        msg_to_thread[message_id] = thread_key
        return True

    thread = threads.get(thread_key)
    if thread is None or thread["board"] != board["id"]:
        # Replied-to message is known but belongs to another board; treat
        # this as a fresh thread rather than mixing boards.
        return process_message({**message, "reply_to_message": None},
                               boards_by_topic,
                               threads, msg_to_thread)
    thread["replies"] += 1
    thread["last_activity"] = max(thread["last_activity"], date)
    if message_id not in thread["message_ids"]:
        thread["message_ids"].append(message_id)
    msg_to_thread[message_id] = thread_key
    return True


def process_edited(message, threads, msg_to_thread):
    """Best-effort edit handling: only a thread root's title/activity move."""
    message_id = message.get("message_id")
    thread_key = msg_to_thread.get(message_id)
    thread = threads.get(thread_key) if thread_key else None
    if thread is None:
        return False
    root_id = int(thread_key.rsplit("-", 1)[1])
    if message_id != root_id:
        return False  # Edits to replies do not change the thread listing.
    thread["title"] = thread_title(message)
    edit_date = int(message.get("edit_date") or message.get("date") or 0)
    thread["last_activity"] = max(thread["last_activity"], edit_date)
    return True


def build_forum(config, threads):
    # Strip the internal "message_ids" bookkeeping from published records.
    ordered = sorted(
        ({k: t[k] for k in ("id", "board", "title", "author", "replies",
                            "last_activity", "url")} for t in threads.values()),
        key=lambda t: (-t["last_activity"], t["id"]))[:MAX_THREADS]
    # generated_at is derived from the newest activity, not wall-clock time,
    # so identical input always produces byte-identical output.
    # No threads yet: emit null so the page shows "update time unknown"
    # instead of the Unix epoch (1970-01-01). Null is stable across runs,
    # so the daily sync still commits only on real change.
    newest = max((t["last_activity"] for t in ordered), default=0)
    generated = (datetime.fromtimestamp(newest, tz=timezone.utc).isoformat()                 
                 if ordered else None)
    boards_out = [{
        "id": b["id"], "name_bn": b["name_bn"], "name_en": b["name_en"],
        "topic_id": b["topic_id"],
        "url": f"https://t.me/Our_Family_bd/{b['topic_id']}",
        "thread_count": sum(1 for t in threads.values()
                            if t["board"] == b["id"]),
    } for b in config["boards"]]
    return {"generated_at": generated, "boards": boards_out,
            "threads": ordered}


def main(argv=None):
    here = os.path.dirname(os.path.abspath(__file__))
    root = os.path.dirname(here)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", default=os.path.join(here, "forum-config.json"))
    parser.add_argument("--state", default=os.path.join(here, "forum-state.json"))
    parser.add_argument("--output", default=os.path.join(root, "forum.json"))
    parser.add_argument("--updates-file", default=None,
                        help="Read getUpdates JSON from a local file "
                             "instead of the network (tests / backfills).")
    args = parser.parse_args(argv)

    token = os.environ.get("TELEGRAM_BOT_TOKEN")
    if not token:
        fail("TELEGRAM_BOT_TOKEN environment variable is not set")
    try:
        config = load_json(args.config)
    except (OSError, ValueError) as exc:
        fail(f"cannot read config {args.config}: {exc}")

    boards_by_topic = {b["topic_id"]: b for b in config["boards"]}

    state = {"last_update_id": None, "threads": {}}
    if os.path.exists(args.state):
        try:
            state = load_json(args.state)
        except (OSError, ValueError) as exc:
            fail(f"cannot read state {args.state}: {exc}")
    threads = state.get("threads") or {}
    last_update_id = state.get("last_update_id")
    # message_id -> thread key, rebuilt from state so replies in a later
    # run still attach to threads created in earlier runs.
    msg_to_thread = {}
    for key, thread in threads.items():
        for mid in thread.get("message_ids", []):
            msg_to_thread[mid] = key
        if "message_ids" not in thread:
            thread["message_ids"] = [int(key.rsplit("-", 1)[1])]

    if args.updates_file:
        try:
            payload = load_json(args.updates_file)
        except (OSError, ValueError) as exc:
            fail(f"cannot read updates file {args.updates_file}: {exc}")
        updates = payload.get("result", payload) \
            if isinstance(payload, dict) else payload
    else:
        offset = (last_update_id + 1) if last_update_id is not None else None
        updates = get_updates(token, offset)

    changed = False
    for update in updates:
        update_id = update.get("update_id")
        if update_id is not None:
            # Advance the watermark for every update, even skipped ones,
            # so they are never re-processed.
            last_update_id = update_id if last_update_id is None \
                else max(last_update_id, update_id)
        message = update.get("message") or update.get("edited_message")
        if not isinstance(message, dict):
            continue
        if "edited_message" in update:
            changed = process_edited(message, threads, msg_to_thread) or changed
        else:
            changed = process_message(message, boards_by_topic,
                                      threads, msg_to_thread) or changed

    write_atomic(args.state, {"last_update_id": last_update_id,
                              "threads": threads})
    # No-op runs leave forum.json untouched, so a run with no new updates
    # produces byte-identical output.
    if changed or not os.path.exists(args.output):
        write_atomic(args.output, build_forum(config, threads))

    print(f"sync-forum: processed {len(updates)} update(s), "
          f"{len(threads)} thread(s), watermark={last_update_id}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
