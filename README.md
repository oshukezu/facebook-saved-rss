# Facebook Saved

- `bookmarks.json` — all saved items with title/status (inbox / obsidian / deleted); shared data for the GUI and Obsidian plugin
- `index.html` — lightweight triage GUI (rename, delete, export .md, mark for Obsidian)
- `feed.xml` — single RSS feed of the latest 50 imports, for monitoring new saves

Subscribe: https://raw.githubusercontent.com/oshukezu/facebook-saved-rss/main/feed.xml
- `obsidian-plugin/` — Obsidian plugin: same triage view inside Obsidian, creates notes directly in the vault
- `settings.json` — Facebook account label and sync frequency in minutes (default 60)
- `sync.py` — merges new Facebook saved items into bookmarks.json and regenerates feed.xml
- `check_links.py` — checks non-Facebook links (ok / dead / unknown) and refreshes their OpenGraph previews; writes `link_status` into bookmarks.json
- `.github/workflows/scan-bookmarks.yml` — runs `check_links.py` weekly, from the Actions tab, or from the GUI's 「掃描更新」 button (needs a token with Contents + Actions read/write)
- `.github/workflows/regenerate-feed.yml` — regenerates feed.xml whenever bookmarks.json changes

Facebook posts are not covered by the scan: checking them, refreshing their (expiring) preview images and pulling new saves all need a logged-in `facebook-cli`, i.e. `sync.py` + `backfill_preview.py` run wherever Facebook is signed in.
