#!/usr/bin/env python3
"""Merge Facebook saved-items pages into bookmarks.json and regenerate feed.xml.

Usage: sync.py <repo-dir> <raw-page.json> [more pages...]
Raw pages are the JSON output of `facebook-cli saved list`.
Existing titles/statuses (user edits, deletions, Obsidian marks) are preserved;
only genuinely new URLs are added as status=inbox.
Prints {"new": N, "total": M} so the caller knows whether to push.
"""
import json, sys, os
from xml.sax.saxutils import escape
from email.utils import format_datetime
from datetime import datetime, timezone

args = [a for a in sys.argv[1:] if a != "--feed-only"]
feed_only = "--feed-only" in sys.argv
repo = args[0]
raw_files = args[1:]

bm_path = os.path.join(repo, "bookmarks.json")
data = json.load(open(bm_path)) if os.path.exists(bm_path) else {"items": []}
by_url = {it["url"]: it for it in data["items"]}

new = 0
for f in raw_files:
    page = json.load(open(f))
    for it in page.get("data", []):
        url = it.get("permalink") or ""
        if not url or url in by_url:
            continue
        title = (it.get("title") or it.get("description") or url).strip().splitlines()[0][:300]
        saved_at = (it.get("item_saved_at") or {}).get("user_local", "")
        item = {
            "id": "fb-" + str(it.get("savable_id") or it.get("id")),
            "title": title,
            "url": url,
            "type": it.get("type", ""),
            "saved_at": saved_at,
            "collections": [],
            "status": "inbox",
            "updated_at": saved_at,
        }
        by_url[url] = item
        data["items"].append(item)
        new += 1

data["items"].sort(key=lambda x: x.get("saved_at", ""), reverse=True)
data["count"] = len(data["items"])
if not feed_only:
    data["generated_at"] = datetime.now(timezone.utc).isoformat()
    json.dump(data, open(bm_path, "w"), ensure_ascii=False, indent=1)

# Single monitoring feed: newest 50 non-deleted imports, real saved dates.
items = [it for it in data["items"] if it.get("status") != "deleted"][:50]
def rfc822(iso):
    try:
        return format_datetime(datetime.fromisoformat(iso))
    except Exception:
        return format_datetime(datetime.now(timezone.utc))

parts = ['<?xml version="1.0" encoding="UTF-8"?>',
         '<rss version="2.0"><channel>',
         '<title>J.J. Facebook Saver</title>',
         '<link>https://www.facebook.com/saved</link>',
         '<description>Latest Facebook saved items</description>']
for it in items:
    parts.append("<item>"
                 f"<title>{escape(it['title'])}</title>"
                 f"<link>{escape(it['url'])}</link>"
                 f'<guid isPermaLink="false">{escape(it["id"])}</guid>'
                 f"<pubDate>{rfc822(it.get('saved_at',''))}</pubDate>"
                 f"<description>{escape(it.get('type',''))} · saved {escape(it.get('saved_at',''))}</description>"
                 "</item>")
parts.append("</channel></rss>")
open(os.path.join(repo, "feed.xml"), "w").write("\n".join(parts))
print(json.dumps({"new": new, "total": data["count"]}))
