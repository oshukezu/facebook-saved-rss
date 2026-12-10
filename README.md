# Facebook Saved

- `bookmarks.json` — all saved items with title/status (inbox / obsidian / deleted); shared data for the GUI and Obsidian plugin
- `index.html` — lightweight triage GUI (rename, delete, export .md, mark for Obsidian)
- `feed.xml` — single RSS feed of the latest 50 imports, for monitoring new saves

Subscribe: https://raw.githubusercontent.com/oshukezu/facebook-saved-rss/main/feed.xml
- `obsidian-plugin/` — Obsidian plugin: same triage view inside Obsidian, creates notes directly in the vault
- `settings.json` — Facebook account label and sync frequency in minutes (default 60)
- `sync.py` — merges new Facebook saved items into bookmarks.json and regenerates feed.xml
