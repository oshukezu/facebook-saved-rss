#!/usr/bin/env python3
"""Check whether saved non-Facebook links still work, and refresh their previews.

Usage:
  check_links.py check <bookmarks.json> <results.json>   # network pass, writes results only
  check_links.py apply <bookmarks.json> <results.json>   # merge results into (a fresh) bookmarks.json

Split in two so a CI job can check against one checkout, then pull the latest
bookmarks.json (the GUI or a Facebook sync may have written meanwhile) and apply.

Facebook URLs are skipped: they need a logged-in session (facebook-cli), and
facebook.com answers anonymous requests with a login page whether or not the
post still exists.

link_status:
  ok      - page answered 2xx/3xx
  dead    - 404 / 410, or the host no longer resolves / refuses connections
  unknown - anything else (403/429 bot blocks, 5xx, timeouts): not shown as dead,
            because many sites block automated requests while the page is fine
"""
import html, json, re, socket, sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0 Safari/537.36")


def is_facebook(url):
    host = (urlparse(url).hostname or "").lower()
    return host == "facebook.com" or host.endswith(".facebook.com") or host == "fb.watch"


def og_preview(raw):
    def meta(prop):
        m = re.search(r'<meta[^>]+(?:property|name)=["\']' + prop + r'["\'][^>]+content=["\']([^"\']*)', raw, re.I) or \
            re.search(r'<meta[^>]+content=["\']([^"\']*)["\'][^>]+(?:property|name)=["\']' + prop + r'["\']', raw, re.I)
        return html.unescape(m.group(1)).strip() if m else ""
    text = meta("og:description") or meta("description")
    image = meta("og:image")
    return {"text": text[:1500], "image": image} if (text or image) else None


def check(it):
    url = it["url"]
    out = {"id": it["id"], "link_checked_at": datetime.now(timezone.utc).isoformat()}
    try:
        with urlopen(Request(url, headers={"User-Agent": UA, "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8"}),
                     timeout=15) as r:
            out["link_http"] = r.status
            out["link_status"] = "ok"
            ctype = r.headers.get("Content-Type", "")
            if "html" in ctype:
                pv = og_preview(r.read(400000).decode("utf-8", "ignore"))
                if pv:
                    out["preview"] = pv
    except HTTPError as e:
        out["link_http"] = e.code
        out["link_status"] = "dead" if e.code in (404, 410) else "unknown"
    except URLError as e:
        reason = e.reason
        dead = isinstance(reason, socket.gaierror) or isinstance(reason, ConnectionRefusedError)
        out["link_status"] = "dead" if dead else "unknown"
        out["link_error"] = str(reason)[:200]
    except Exception as e:  # timeouts, TLS errors, odd servers
        out["link_status"] = "unknown"
        out["link_error"] = str(e)[:200]
    return out


def cmd_check(bm_path, res_path):
    items = json.load(open(bm_path))["items"]
    todo = [it for it in items if it.get("url", "").startswith("http") and not is_facebook(it["url"])
            and it.get("status") != "deleted"]
    with ThreadPoolExecutor(max_workers=8) as ex:
        results = list(ex.map(check, todo))
    json.dump(results, open(res_path, "w"), ensure_ascii=False, indent=1)
    counts = {}
    for r in results:
        counts[r["link_status"]] = counts.get(r["link_status"], 0) + 1
    print(json.dumps({"checked": len(results), **counts}))


def cmd_apply(bm_path, res_path):
    data = json.load(open(bm_path))
    by_id = {it["id"]: it for it in data["items"]}
    changed = 0
    for r in json.load(open(res_path)):
        it = by_id.get(r["id"])
        if not it:
            continue
        before = json.dumps(it, sort_keys=True)
        for k in ("link_status", "link_checked_at", "link_http", "link_error"):
            it.pop(k, None)
            if k in r:
                it[k] = r[k]
        if r.get("preview"):
            pv = dict(it.get("preview") or {})
            pv["text"] = r["preview"]["text"] or pv.get("text", "")
            pv["image"] = r["preview"]["image"] or pv.get("image", "")
            pv.setdefault("author", "")
            it["preview"] = pv
            it.pop("preview_attempted_at", None)
        changed += json.dumps(it, sort_keys=True) != before
    json.dump(data, open(bm_path, "w"), ensure_ascii=False, indent=1)
    print(json.dumps({"updated": changed}))


if __name__ == "__main__":
    if len(sys.argv) != 4 or sys.argv[1] not in ("check", "apply"):
        sys.exit(__doc__)
    (cmd_check if sys.argv[1] == "check" else cmd_apply)(sys.argv[2], sys.argv[3])
