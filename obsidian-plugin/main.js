const { Plugin, ItemView, PluginSettingTab, Setting, Notice, requestUrl } = require("obsidian");

const VIEW_TYPE = "facebook-saver-view";
const DEFAULTS = {
  dataUrl: "https://raw.githubusercontent.com/oshukezu/facebook-saved-rss/main/bookmarks.json",
  folder: "Facebook Saved",
  facebookAccount: "",
  pollMinutes: 60,
  githubToken: "",
  autoCreateMarked: true, // items marked status=obsidian (e.g. from the web GUI) become notes automatically
  importAllNew: false,    // true: every new Facebook save becomes a note without triage
  overlay: {},            // id -> {title?, status?, notePath?} local edits win over remote
  items: [],
  lastSync: ""
};

function sanitize(name) {
  return (name || "bookmark").replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "bookmark";
}
function noteBody(it) {
  const tags = [...new Set([...(it.collections || []), ...(it.tags || [])])].map(c => "  - " + c).join("\n");
  return "---\ntitle: " + JSON.stringify(it.title) +
    "\nsource: " + it.url +
    "\nsaved_at: " + it.saved_at +
    "\ntype: " + (it.type || "") +
    (tags ? "\ntags:\n" + tags : "") +
    "\n---\n\n# " + it.title + "\n\n原文：" + it.url + "\n\n## 筆記\n\n";
}

class FacebookSaverView extends ItemView {
  constructor(leaf, plugin) { super(leaf); this.plugin = plugin; this.filter = "inbox"; this.query = ""; }
  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return "Facebook Saver"; }
  getIcon() { return "bookmark"; }
  async onOpen() { this.render(); }
  render() {
    const el = this.contentEl; el.empty();
    const bar = el.createDiv({ cls: "fbs-toolbar" });
    const search = bar.createEl("input", { type: "search", placeholder: "搜尋標題…" });
    search.value = this.query;
    search.oninput = () => { this.query = search.value; this.renderList(list); };
    for (const [key, label] of [["inbox", "未處理"], ["obsidian", "已存 Obsidian"], ["deleted", "已刪除"], ["all", "全部"]]) {
      const b = bar.createEl("button", { text: label });
      if (this.filter === key) b.addClass("mod-cta");
      b.onclick = () => { this.filter = key; this.render(); };
    }
    const sync = bar.createEl("button", { text: "同步" });
    sync.onclick = async () => { await this.plugin.sync(true); this.render(); };
    const list = el.createDiv();
    this.renderList(list);
  }
  renderList(list) {
    list.empty();
    const q = this.query.trim().toLowerCase();
    const items = this.plugin.merged().filter(it =>
      (this.filter === "all" || it.status === this.filter) &&
      (!q || it.title.toLowerCase().includes(q)));
    if (!items.length) { list.createEl("p", { text: "這個分類目前沒有項目。" }); return; }
    for (const it of items) {
      const div = list.createDiv({ cls: "fbs-item" });
      const input = div.createEl("input", { cls: "fbs-title" });
      input.value = it.title;
      input.title = "直接編輯書籤名，離開欄位即儲存";
      input.onchange = async () => { await this.plugin.setField(it.id, { title: input.value }); };
      div.createDiv({ cls: "fbs-meta", text: [String(it.saved_at || "").slice(0, 10), it.type, (it.collections || []).join("、")].filter(Boolean).join(" · ") });
      const row = div.createDiv({ cls: "fbs-row" });
      const open = row.createEl("a", { text: "開啟原文", href: it.url });
      open.setAttr("target", "_blank");
      if (it.notePath) {
        const go = row.createEl("button", { text: "開啟筆記" });
        go.onclick = () => this.app.workspace.openLinkText(it.notePath, "", false);
      } else {
        const save = row.createEl("button", { text: "存到 Obsidian" });
        save.onclick = async () => { await this.plugin.createNote(it); this.render(); };
      }
      const del = row.createEl("button", { text: it.status === "deleted" ? "還原" : "刪除" });
      del.onclick = async () => {
        await this.plugin.setField(it.id, { status: it.status === "deleted" ? "inbox" : "deleted" });
        this.render();
      };
    }
  }
}

module.exports = class FacebookSaverPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
    this.registerView(VIEW_TYPE, leaf => new FacebookSaverView(leaf, this));
    this.addRibbonIcon("bookmark", "Facebook Saver", () => this.activate());
    this.addCommand({ id: "open", name: "Open Facebook Saver", callback: () => this.activate() });
    this.addCommand({ id: "sync", name: "Sync Facebook saved items now", callback: () => this.sync(true) });
    this.addSettingTab(new SettingTab(this.app, this));
    await this.sync(false);
    const mins = Math.max(15, Number(this.settings.pollMinutes) || 60);
    this.registerInterval(window.setInterval(() => this.sync(false), mins * 60 * 1000));
  }
  async activate() {
    const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0] ||
      this.app.workspace.getRightLeaf(false);
    await leaf.setViewState({ type: VIEW_TYPE, active: true });
    this.app.workspace.revealLeaf(leaf);
  }
  merged() {
    return this.settings.items.map(it => ({ ...it, ...(this.settings.overlay[it.id] || {}) }));
  }
  async save() { await this.saveData(this.settings); }
  async setField(id, patch) {
    this.settings.overlay[id] = { ...(this.settings.overlay[id] || {}), ...patch };
    await this.save();
    this.writeBack();
  }
  async sync(announce) {
    try {
      const res = await requestUrl({ url: this.settings.dataUrl + "?t=" + Date.now() });
      const remote = res.json.items || [];
      const known = new Set(this.settings.items.map(i => i.id));
      const fresh = remote.filter(i => !known.has(i.id));
      this.settings.items = remote;
      this.settings.lastSync = new Date().toISOString();
      await this.save();
      // Auto-create notes: everything new (opt-in), or items marked from the web GUI.
      for (const it of this.merged()) {
        const ov = this.settings.overlay[it.id] || {};
        if (ov.notePath || it.status === "deleted") continue;
        if ((this.settings.importAllNew && fresh.some(f => f.id === it.id)) ||
            (this.settings.autoCreateMarked && it.status === "obsidian")) {
          await this.createNote(it, true);
        }
      }
      if (announce) new Notice("Facebook Saver：共 " + remote.length + " 篇" + (fresh.length ? "，新增 " + fresh.length + " 篇" : ""));
      const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
      if (leaf) leaf.view.render();
    } catch (e) {
      if (announce) new Notice("Facebook Saver 同步失敗：" + e.message);
    }
  }
  async createNote(it, silent) {
    const folder = this.settings.folder.replace(/^\/+|\/+$/g, "");
    if (folder && !this.app.vault.getAbstractFileByPath(folder)) {
      await this.app.vault.createFolder(folder);
    }
    let path = (folder ? folder + "/" : "") + sanitize(it.title) + ".md";
    let n = 2;
    while (this.app.vault.getAbstractFileByPath(path)) {
      path = (folder ? folder + "/" : "") + sanitize(it.title) + " " + (n++) + ".md";
    }
    await this.app.vault.create(path, noteBody(it));
    await this.setField(it.id, { status: "obsidian", notePath: path });
    if (!silent) new Notice("已建立筆記：" + path);
    return path;
  }
  // Optional: push local edits/deletes/marks back to bookmarks.json on GitHub.
  // Needs a fine-grained PAT with Contents read/write on that one repo only.
  async writeBack() {
    const token = this.settings.githubToken.trim();
    if (!token) return;
    const api = "https://api.github.com/repos/oshukezu/facebook-saved-rss/contents/bookmarks.json";
    try {
      const cur = (await requestUrl({ url: api, headers: { Authorization: "Bearer " + token } })).json;
      const remote = JSON.parse(decodeURIComponent(escape(atob(cur.content.replace(/\n/g, "")))));
      remote.items = remote.items.map(it => {
        const ov = { ...(this.settings.overlay[it.id] || {}) };
        delete ov.notePath; // vault-local path stays out of the shared file
        return { ...it, ...ov };
      });
      remote.count = remote.items.length;
      await requestUrl({
        url: api, method: "PUT",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: "Update bookmarks from Obsidian plugin", sha: cur.sha,
          content: btoa(unescape(encodeURIComponent(JSON.stringify(remote, null, 1))))
        })
      });
    } catch (e) { console.warn("Facebook Saver write-back failed", e); }
  }
};

class SettingTab extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    const { containerEl } = this; containerEl.empty();
    const s = this.plugin.settings;
    new Setting(containerEl).setName("Facebook 帳號名稱").setDesc("自己的 Facebook 帳號，僅作標示；資料來源由下方網址決定")
      .addText(t => t.setValue(s.facebookAccount).onChange(async v => { s.facebookAccount = v.trim(); await this.plugin.save(); }));
    new Setting(containerEl).setName("資料網址").setDesc("bookmarks.json 的 raw 網址")
      .addText(t => t.setValue(s.dataUrl).onChange(async v => { s.dataUrl = v.trim(); await this.plugin.save(); }));
    new Setting(containerEl).setName("筆記資料夾").setDesc("存到 Obsidian 時建立筆記的位置")
      .addText(t => t.setValue(s.folder).onChange(async v => { s.folder = v.trim(); await this.plugin.save(); }));
    new Setting(containerEl).setName("同步頻率（分鐘）").setDesc("預設 60，最快 15；檢查 Facebook 新儲存的間隔")
      .addText(t => t.setValue(String(s.pollMinutes)).onChange(async v => { s.pollMinutes = Math.max(15, Number(v) || 60); await this.plugin.save(); }));
    new Setting(containerEl).setName("自動建立已標記的筆記")
      .setDesc("在網頁 GUI 按「存到 Obsidian」的項目，同步時自動在 vault 建立筆記")
      .addToggle(t => t.setValue(s.autoCreateMarked).onChange(async v => { s.autoCreateMarked = v; await this.plugin.save(); }));
    new Setting(containerEl).setName("所有新儲存自動建筆記")
      .setDesc("Facebook 一有新儲存就直接建筆記，不經整理")
      .addToggle(t => t.setValue(s.importAllNew).onChange(async v => { s.importAllNew = v; await this.plugin.save(); }));
    new Setting(containerEl).setName("GitHub token（選填）")
      .setDesc("fine-grained PAT，只給 facebook-saved-rss 的 Contents 讀寫；填了之後編輯/刪除會同步回 bookmarks.json")
      .addText(t => { t.inputEl.type = "password"; t.setValue(s.githubToken).onChange(async v => { s.githubToken = v.trim(); await this.plugin.save(); }); });
  }
}
