#!/usr/bin/env python3
"""Mirror the day's Our Boighar Facebook posts to Telegram (v1).

Runs in GitHub Actions (see daily-posts.yml in this folder). Reads a plan
JSON file produced by poster.py (same shape as `poster.py pick` output:
{"date": ..., "plan": [{slot, kind, caption, cover, ...}]}), then posts
each item to the Our Boighar topic in the Our Family Telegram group.

Env (repo secrets, already set for the new-books announcer — no new
secret needed): TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, TELEGRAM_TOPIC_ID.
Stdlib only. Captions are already Bengali and <= 1000 chars (Telegram
photo-caption limit is 1024).
"""

import json
import os
import sys
import urllib.request

API = "https://api.telegram.org/bot%s/" % os.environ["TELEGRAM_BOT_TOKEN"]


def call(method, payload, files=None):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(API + method, data=data,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        res = json.load(r)
    if not res.get("ok"):
        raise RuntimeError("%s failed: %s" % (method, res))
    return res


def main():
    plan_path = sys.argv[1]
    with open(plan_path, encoding="utf-8") as f:
        plan = json.load(f)["plan"]
    chat_id = os.environ["TELEGRAM_CHAT_ID"]
    topic_id = os.environ.get("TELEGRAM_TOPIC_ID")

    for item in plan:
        base = {"chat_id": chat_id}
        if topic_id:
            base["message_thread_id"] = int(topic_id)
        if item.get("cover"):
            # Download the cover, then send as a photo with the caption.
            req = urllib.request.Request(
                item["cover"], headers={"User-Agent": "OurBoigharPoster/1.0"})
            with urllib.request.urlopen(req, timeout=60) as r:
                photo = r.read()
            boundary = "----boighar boundary"
            body = b""
            for key, val in {**base, "caption": item["caption"]}.items():
                body += ("--%s\r\nContent-Disposition: form-data; "
                         "name=\"%s\"\r\n\r\n%s\r\n" % (boundary, key, val)
                         ).encode("utf-8")
            body += ("--%s\r\nContent-Disposition: form-data; "
                     "name=\"photo\"; filename=\"cover.jpg\"\r\n"
                     "Content-Type: image/jpeg\r\n\r\n"
                     % boundary
                     ).encode("utf-8") + photo + ("\r\n--%s--\r\n" % boundary
                                                  ).encode("utf-8")
            req = urllib.request.Request(
                API + "sendPhoto", data=body,
                headers={"Content-Type": "multipart/form-data; boundary=%s"
                         % boundary})
            with urllib.request.urlopen(req, timeout=60) as r:
                res = json.load(r)
            if not res.get("ok"):
                raise RuntimeError("sendPhoto failed: %s" % res)
            print("sent photo for slot %s" % item["slot"])
        else:
            call("sendMessage", {**base, "text": item["caption"]})
            print("sent text for slot %s" % item["slot"])


if __name__ == "__main__":
    main()
