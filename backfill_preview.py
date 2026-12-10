#!/usr/bin/env python3
"""Backfill preview {text, author, image} into bookmarks.json.
Post-like items: facebook-cli post read. Link items: fetch page OpenGraph meta."""
import json, subprocess, sys, re, html
from concurrent.futures import ThreadPoolExecutor
from urllib.request import Request, urlopen

path = sys.argv[1]
data = json.load(open(path))

def post_preview(it):
    r = subprocess.run(["/opt/hatch/bin/facebook-cli", "post", "read", "--url", it["url"]],
                       capture_output=True, text=True, timeout=60)
    d = json.loads(r.stdout)
    posts = d.get("posts") or []
    if not posts:
        return None
    p = posts[0]
    return {"text": (p.get("post_caption") or "")[:1500],
            "author": p.get("owner_name") or "",
            "image": p.get("thumbnail_url") or ""}

def link_preview(it):
    req = Request(it["url"], headers={"User-Agent": "Mozilla/5.0"})
    raw = urlopen(req, timeout=10).read(400000).decode("utf-8", "ignore")
    def meta(prop):
        m = re.search(r'<meta[^>]+(?:property|name)=["\']' + prop + r'["\'][^>]+content=["\']([^"\']*)', raw, re.I) or \
            re.search(r'<meta[^>]+content=["\']([^"\']*)["\'][^>]+(?:property|name)=["\']' + prop + r'["\']', raw, re.I)
        return html.unescape(m.group(1)) if m else ""
    text = meta("og:description") or meta("description")
    image = meta("og:image")
    if not text and not image:
        return None
    return {"text": text[:1500], "author": "", "image": image}

def work(it):
    if it.get("preview"):
        return it["id"], None
    att = it.get("preview_attempted_at", "")
    if att:
        from datetime import datetime, timezone, timedelta
        try:
            if datetime.now(timezone.utc) - datetime.fromisoformat(att) < timedelta(days=30):
                return it["id"], None
        except Exception:
            pass
    try:
        pv = link_preview(it) if it["type"] == "link" else post_preview(it)
    except Exception:
        pv = None
    return it["id"], pv

done = 0
with ThreadPoolExecutor(max_workers=6) as ex:
    for _id, pv in ex.map(work, data["items"]):
        for it in data["items"]:
            if it["id"] == _id:
                if pv:
                    it["preview"] = pv
                    done += 1
                elif not it.get("preview"):
                    from datetime import datetime, timezone
                    it["preview_attempted_at"] = datetime.now(timezone.utc).isoformat()
json.dump(data, open(path, "w"), ensure_ascii=False, indent=1)
print(json.dumps({"preview_filled": done, "total": data["count"]}))
