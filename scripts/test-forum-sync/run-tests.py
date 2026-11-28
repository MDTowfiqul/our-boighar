#!/usr/bin/env python3
"""Tests for scripts/sync-forum.py — no network, no real token.

Runs the sync script against local getUpdates fixtures (via its
--updates-file flag) in a temp dir and checks each required behaviour.
Usage:  python3 scripts/test-forum-sync/run-tests.py
Exit code 0 = all cases PASS.
"""

import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.dirname(HERE)
ROOT = os.path.dirname(SCRIPTS)
SYNC = os.path.join(SCRIPTS, "sync-forum.py")
CONFIG = os.path.join(SCRIPTS, "forum-config.json")
FIX1 = os.path.join(HERE, "fixtures-updates-1.json")
FIX2 = os.path.join(HERE, "fixtures-updates-2.json")

RESULTS = []


def check(name, ok, detail=""):
    RESULTS.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}"
          + (f"  ({detail})" if detail and not ok else ""))


def run_sync(workdir, fixture):
    env = dict(os.environ, TELEGRAM_BOT_TOKEN="fake-test-token")
    proc = subprocess.run(
        [sys.executable, SYNC,
         "--config", CONFIG,
         "--state", os.path.join(workdir, "forum-state.json"),
         "--output", os.path.join(workdir, "forum.json"),
         "--updates-file", fixture],
        capture_output=True, text=True, env=env)
    return proc


def main():
    workdir = tempfile.mkdtemp(prefix="forum-sync-test-")
    print(f"workdir: {workdir}")

    # (i) no crash on any fixture message: run 1 must exit 0.
    proc1 = run_sync(workdir, FIX1)
    check("(i) sync runs without crashing on fixture 1",
          proc1.returncode == 0, proc1.stderr.strip()[-300:])
    if proc1.returncode != 0:
        print(proc1.stdout)
        print(proc1.stderr)
        return finish()

    with open(os.path.join(workdir, "forum.json"), encoding="utf-8") as fh:
        forum = json.load(fh)
    with open(os.path.join(workdir, "forum-state.json"),
              encoding="utf-8") as fh:
        state = json.load(fh)
    threads = {t["id"]: t for t in forum["threads"]}
    boards = {b["id"]: b for b in forum["boards"]}

    # (a) correct thread count per board.
    counts = {"reviews": 2, "requests": 1, "dive": 1, "reports": 1}
    got = {bid: boards[bid]["thread_count"] for bid in counts}
    check("(a) thread count per board (reviews 2, requests 1, "
          "dive 1, reports 1)", got == counts, f"got {got}")
    check("(a2) total threads = 5", len(forum["threads"]) == 5,
          f"got {len(forum['threads'])}")

    # (b) reply counts: 3-message reply chain on the reviews root = 3.
    check("(b) 3-reply chain counts as replies=3",
          threads.get("42-5001", {}).get("replies") == 3,
          f"got {threads.get('42-5001', {}).get('replies')}")
    check("(b2) reply to the photo thread counts as replies=1",
          threads.get("41-5004", {}).get("replies") == 1,
          f"got {threads.get('41-5004', {}).get('replies')}")

    # (c) service messages skipped (no thread from them).
    check("(c) service messages skipped (no thread 43-5007 / 42-5009)",
          "43-5007" not in threads and "42-5009" not in threads)

    # (d) bot message skipped.
    check("(d) bot message skipped (no thread 43-5010)",
          "43-5010" not in threads)

    # (e) media titles.
    check("(e) photo thread title = caption",
          threads.get("41-5004", {}).get("title")
          == "রমজানে আমার পড়ার অভ্যাস যেভাবে বদলাল",
          f"got {threads.get('41-5004', {}).get('title')!r}")
    # (e2) General-topic message (no message_thread_id) is skipped:
    # the captionless sticker in General must NOT become a thread.
    # (The sticker title fallback "[sticker]" is therefore untested by a
    # thread here; the skip behaviour is the valuable case.)
    check("(e2) General message skipped (no thread 1-5005, no general board)",
          "1-5005" not in threads
          and not any(t["board"] == "general" for t in forum["threads"])
          and "general" not in boards)

    # (e3) reports board: topic 39 routes like any other board.
    check("(e3) reports thread present with correct board and title",
          threads.get("39-5013", {}).get("board") == "reports"
          and threads.get("39-5013", {}).get("title")
          == "রিয়াদুস সালেহীন বইয়ের লেখকের নাম ভুল দেওয়া হয়েছে — দয়া করে ঠিক করে দিন",
          f"got {threads.get('39-5013', {})}")

    # (f) watermark advanced to the last update_id (114).
    check("(f) watermark advanced to last update_id 114",
          state.get("last_update_id") == 114,
          f"got {state.get('last_update_id')}")

    # (j) edited root message updates the thread title / last_activity.
    check("(j) edited root updates title and last_activity",
          threads.get("43-5002", {}).get("title")
          == "তাফসীরে ইবনে কাসীর বইটি বইঘরে চাই (আপডেট করা হয়েছে)"
          and threads.get("43-5002", {}).get("last_activity") == 1764300720,
          f"got {threads.get('43-5002', {})}")

    # (h) thread ordering newest last_activity first.
    activity = [t["last_activity"] for t in forum["threads"]]
    check("(h) threads ordered newest last_activity first",
          activity == sorted(activity, reverse=True), f"got {activity}")
    check("(h2) newest thread is the edited requests thread",
          forum["threads"][0]["id"] == "43-5002",
          f"got {forum['threads'][0]['id']}")

    # Rename guard: the old board names must not appear anywhere.
    # সাধারণ আড্ডা must appear in NO output (not as a board name, not at all).
    blob = json.dumps(forum, ensure_ascii=False) + json.dumps(state)
    check("(rename) no old board names (questions/experiences/সাধারণ আড্ডা) "
          "in output",
          "questions" not in blob and "experiences" not in blob
          and "বই নিয়ে প্রশ্ন" not in blob and "পড়ার অভিজ্ঞতা" not in blob
          and "সাধারণ আড্ডা" not in blob and "general" not in boards)
    check("(rename2) reports board renamed to সমস্যার কথা জানান / "
          "Report a Problem",
          boards["reports"]["name_bn"] == "সমস্যার কথা জানান"
          and boards["reports"]["name_en"] == "Report a Problem")
    check("(rename3) no 'Issue/Report a Problem' and no placeholder "
          "topic ids 1001/1002/1003 in output",
          "Issue/Report a Problem" not in blob
          and "1001" not in blob and "1002" not in blob
          and "1003" not in blob)

    # (g) second run with the empty fixture is a byte-identical no-op.
    forum_path = os.path.join(workdir, "forum.json")
    state_path = os.path.join(workdir, "forum-state.json")
    with open(forum_path, "rb") as fh:
        forum_before = fh.read()
    with open(state_path, "rb") as fh:
        state_before = fh.read()
    proc2 = run_sync(workdir, FIX2)
    with open(forum_path, "rb") as fh:
        forum_after = fh.read()
    with open(state_path, "rb") as fh:
        state_after = fh.read()
    check("(g) empty-fixture run exits 0", proc2.returncode == 0,
          proc2.stderr.strip()[-300:])
    check("(g2) forum.json byte-identical after no-op run",
          forum_before == forum_after)
    check("(g3) forum-state.json identical after no-op run",
          state_before == state_after)

    return finish()


def finish():
    failed = [name for name, ok, _ in RESULTS if not ok]
    print(f"\n{len(RESULTS) - len(failed)}/{len(RESULTS)} cases passed")
    if failed:
        print("FAILED:", ", ".join(failed))
        return 1
    print("ALL TESTS PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
