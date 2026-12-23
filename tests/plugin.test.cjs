/* Behavior tests for the native Morz SDK plugin, driven through a fake ctx. */
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const plugin = require("../main.js");

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPG_SIG = [0xff, 0xd8, 0xff, 0xe0];
const WEBP_SIG = [0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50];

function bytesOf(...parts) {
  const len = parts.reduce((sum, p) => sum + (p instanceof Uint8Array ? p.length : p.length), 0);
  const out = new Uint8Array(len);
  let offset = 0;
  for (const part of parts) {
    const arr = part instanceof Uint8Array ? part : new Uint8Array(part);
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

function png(tag = "image") {
  return bytesOf(PNG_SIG, new TextEncoder().encode(tag + "-png-body"));
}

function jpg(tag = "image") {
  return bytesOf(JPG_SIG, new TextEncoder().encode(tag + "-jpg-body"));
}

function webp(tag = "image") {
  return bytesOf(WEBP_SIG, new TextEncoder().encode(tag + "-webp-body"));
}

function svg(tag = "svg") {
  return new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg"><text>${tag}</text></svg>`);
}

function dataUrl(bytes, mime) {
  return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
}

function normalize(p) {
  return String(p).replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/+|\/+$/g, "");
}

function dirname(p) {
  const n = normalize(p);
  const i = n.lastIndexOf("/");
  return i === -1 ? "" : n.slice(0, i);
}

function basename(p) {
  const n = normalize(p);
  const i = n.lastIndexOf("/");
  return i === -1 ? n : n.slice(i + 1);
}

function extname(p) {
  const b = basename(p);
  const i = b.lastIndexOf(".");
  return i <= 0 ? "" : b.slice(i);
}

function createEnv(options = {}) {
  const files = new Map();
  const dirs = new Set();
  const listeners = { create: [], modify: [], delete: [], rename: [] };
  const trashCalls = [];
  const removeCalls = [];
  const renameCalls = [];
  const requests = [];
  const notices = [];
  const confirms = [];
  const inputs = [];
  const commands = new Map();
  const menus = [];
  const fileTreeMenus = [];
  const ribbons = [];
  const compressCalls = [];
  const i18nIssues = [];
  let schema = null;
  let language = options.language || "en";
  const hasFakeHost = options.hostPrefs !== undefined || options.hostPrefsStorage !== undefined;
  let previousWindowDescriptor = null;
  let fakeWindowInstalled = false;

  function installFakeWindow() {
    if (!hasFakeHost || fakeWindowInstalled) return;
    previousWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window") || null;
    const fakeWindow = {};
    if (options.hostPrefs !== undefined) {
      fakeWindow.morzApp = { prefs: options.hostPrefs };
    }
    if (options.hostPrefsStorage !== undefined) {
      fakeWindow.localStorage = {
        getItem(key) {
          return key === "morz.preferences" ? JSON.stringify(options.hostPrefsStorage) : null;
        },
        setItem() {},
        removeItem() {},
      };
    }
    Object.defineProperty(globalThis, "window", {
      value: fakeWindow,
      configurable: true,
      writable: true,
    });
    fakeWindowInstalled = true;
  }

  function restoreFakeWindow() {
    if (!fakeWindowInstalled) return;
    fakeWindowInstalled = false;
    if (previousWindowDescriptor) {
      Object.defineProperty(globalThis, "window", previousWindowDescriptor);
    } else {
      delete globalThis.window;
    }
    previousWindowDescriptor = null;
  }
  let settingsStore = {
    ...(options.settings || {}),
  };
  const settingsChangeCbs = [];

  for (const [path, value] of Object.entries(options.files || {})) {
    setFile(path, value);
  }

  function setFile(path, value) {
    const clean = normalize(path);
    if (typeof value === "string") {
      files.set(clean, { kind: "text", text: value, mtime: Date.now(), ctime: Date.now(), readonly: false });
    } else if (value instanceof Uint8Array) {
      files.set(clean, { kind: "binary", bytes: value, mtime: Date.now(), ctime: Date.now(), readonly: false });
    } else if (value && typeof value === "object") {
      files.set(clean, { mtime: Date.now(), ctime: Date.now(), readonly: false, ...value });
    }
  }

  function fileInfo(path, entry) {
    return {
      path,
      name: basename(path),
      basename: basename(path).replace(/\.[^.]+$/, ""),
      ext: extname(path).toLowerCase(),
      size: entry.kind === "binary" ? entry.bytes.length : new TextEncoder().encode(entry.text).length,
      mtime: entry.mtime,
      ctime: entry.ctime,
    };
  }

  function readText(path) {
    const key = normalize(path);
    const entry = files.get(key);
    if (!entry) throw new Error("File not found: " + key);
    if (entry.kind !== "text") throw new Error("Not a text file: " + key);
    return entry.text;
  }

  function writeText(path, text) {
    const key = normalize(path);
    const existing = files.get(key);
    files.set(key, {
      kind: "text",
      text: String(text),
      mtime: Date.now(),
      ctime: existing ? existing.ctime : Date.now(),
      readonly: existing ? existing.readonly : false,
    });
  }

  async function waitSettled() {
    for (let i = 0; i < 40; i++) await new Promise((resolve) => setImmediate(resolve));
  }

  const vault = {
    async list() {
      const out = [];
      for (const [path, entry] of files) {
        if (entry.kind === "text" && /\.md$/i.test(path)) out.push(fileInfo(path, entry));
      }
      return out;
    },
    async attachments() {
      const out = [];
      for (const [path, entry] of files) {
        if (/\.md$/i.test(path)) continue;
        out.push(fileInfo(path, entry));
      }
      return out;
    },
    async read(path) {
      return readText(path);
    },
    async write(path, text) {
      writeText(path, text);
    },
    async process(path, fn) {
      const key = normalize(path);
      const current = readText(key);
      const next = await fn(current);
      let finalText = current;
      if (typeof next === "string") {
        writeText(key, next);
        finalText = next;
      }
      return finalText;
    },
    async mkdir(path) {
      dirs.add(normalize(path));
    },
    async uniquePath(folder, name) {
      const base = normalize(name);
      const ext = extname(base);
      const stem = ext ? base.slice(0, -ext.length) : base;
      let idx = 2;
      let candidate = normalize(folder ? folder + "/" + base : base);
      while (files.has(candidate)) {
        candidate = normalize(folder ? folder + "/" + `${stem} ${idx}${ext}` : `${stem} ${idx}${ext}`);
        idx++;
      }
      return candidate;
    },
    async resolveLink(ref, opts = {}) {
      let value = String(ref || "").trim();
      if (!value) return null;
      try {
        value = decodeURI(value);
      } catch (_e) {}
      value = value.split("#")[0].replace(/\\/g, "/");
      const sourceDir = opts.source ? dirname(opts.source) : "";
      const candidates = [normalize(value), normalize(sourceDir ? sourceDir + "/" + value : value)];
      for (const c of candidates) {
        if (files.has(c)) return c;
      }
      const base = basename(value);
      let found = null;
      for (const path of files.keys()) {
        if (basename(path) === base) {
          if (found) return null;
          found = path;
        }
      }
      return found;
    },
    async exists(path) {
      return files.has(normalize(path));
    },
    async stat(path) {
      const key = normalize(path);
      const entry = files.get(key);
      if (!entry) return null;
      const size = entry.kind === "binary" ? entry.bytes.length : new TextEncoder().encode(entry.text).length;
      return { mtime: entry.mtime, size, readonly: Boolean(entry.readonly), locked: false };
    },
    async rename(from, to) {
      const f = normalize(from);
      const t = normalize(to);
      renameCalls.push([f, t]);
      if (files.has(f)) {
        files.set(t, files.get(f));
        files.delete(f);
        return;
      }
      const prefix = f + "/";
      const moved = [];
      for (const path of Array.from(files.keys())) {
        if (path.startsWith(prefix)) moved.push(path);
      }
      if (moved.length === 0) throw new Error("Cannot rename missing path: " + f);
      for (const path of moved) {
        const target = t + "/" + path.slice(prefix.length);
        files.set(target, files.get(path));
        files.delete(path);
      }
    },
    async remove(path) {
      const key = normalize(path);
      removeCalls.push(key);
      if (files.has(key)) {
        files.delete(key);
        return;
      }
      const prefix = key + "/";
      for (const path of Array.from(files.keys())) {
        if (path.startsWith(prefix)) files.delete(path);
      }
    },
    async trash(path) {
      const key = normalize(path);
      trashCalls.push(key);
      if (files.has(key)) {
        files.delete(key);
        return;
      }
      const prefix = key + "/";
      for (const path of Array.from(files.keys())) {
        if (path.startsWith(prefix)) files.delete(path);
      }
    },
    async readBlob(path) {
      const entry = files.get(normalize(path));
      if (!entry) return null;
      if (entry.kind === "binary") return new Blob([entry.bytes], { type: "application/octet-stream" });
      return new Blob([entry.text], { type: "text/plain" });
    },
    async writeBlob(path, blob) {
      const key = normalize(path);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      files.set(key, {
        kind: "binary",
        bytes,
        mime: blob.type || "",
        mtime: Date.now(),
        ctime: Date.now(),
        readonly: false,
      });
      return fileInfo(key, files.get(key));
    },
    on(event, cb) {
      if (!listeners[event]) listeners[event] = [];
      listeners[event].push(cb);
      return () => {
        const idx = listeners[event].indexOf(cb);
        if (idx !== -1) listeners[event].splice(idx, 1);
      };
    },
    invalidateSnapshot() {},
  };

  function emitVault(event, path, oldPath = null) {
    for (const cb of [...(listeners[event] || [])]) cb(path, oldPath);
  }

  const activeState = {
    path: options.activePath || null,
    cursor: 0,
    selection: { from: 0, to: 0, text: "", empty: true },
    changeListeners: [],
  };

  const active = {
    path: () => activeState.path,
    text: () => {
      if (!activeState.path) return "";
      const entry = files.get(normalize(activeState.path));
      return entry && entry.kind === "text" ? entry.text : "";
    },
    setText(text) {
      if (activeState.path) writeText(activeState.path, text);
    },
    cursor: () => ({ line: 0, ch: activeState.cursor, pos: activeState.cursor }),
    selection: () => ({ ...activeState.selection }),
    insert(text) {
      active.replaceRange(activeState.selection.empty ? activeState.cursor : activeState.selection.from, activeState.selection.empty ? activeState.cursor : activeState.selection.to, text);
    },
    replaceSelection(text) {
      const sel = activeState.selection;
      const from = sel.empty ? activeState.cursor : sel.from;
      const to = sel.empty ? activeState.cursor : sel.to;
      active.replaceRange(from, to, text);
    },
    replaceRange(from, to, insert) {
      if (!activeState.path) throw new Error("No active document");
      const current = active.text();
      const updated = current.slice(0, from) + insert + current.slice(to);
      writeText(activeState.path, updated);
      activeState.cursor = from + insert.length;
      activeState.selection = { from: activeState.cursor, to: activeState.cursor, text: "", empty: true };
    },
    headings: () => [],
    scrollTo() {},
    jumpTo() {},
    scrollPos: () => 0,
    scrollProgress: () => 0,
    onScroll: () => () => {},
    onChange(cb) {
      activeState.changeListeners.push(cb);
      return () => {
        const idx = activeState.changeListeners.indexOf(cb);
        if (idx !== -1) activeState.changeListeners.splice(idx, 1);
      };
    },
    version: () => 0,
    applyChanges(changes) {
      if (!activeState.path) return;
      let text = active.text();
      const sorted = [...changes].sort((a, b) => a.from - b.from);
      for (let i = sorted.length - 1; i >= 0; i--) {
        const c = sorted[i];
        text = text.slice(0, c.from) + c.insert + text.slice(c.to);
      }
      writeText(activeState.path, text);
    },
    isDirty: () => false,
    save: async () => ({ ok: true }),
    onSave: () => () => {},
    saveAs: async () => ({ ok: true }),
    isReadOnly: () => {
      if (!activeState.path) return false;
      const entry = files.get(normalize(activeState.path));
      return Boolean(entry && entry.readonly);
    },
    onPathChange: () => () => {},
  };

  function emitActiveChange(changes, source = "user") {
    const text = active.text();
    for (const cb of [...activeState.changeListeners]) {
      cb(text, { changes, version: 1, source, userEvent: "input.paste" });
    }
  }

  const httpHandlers = new Map();
  const http = {
    async request(url, init = {}) {
      requests.push({ url, init });
      const handler = httpHandlers.get(url);
      if (!handler) return { status: 404, headers: {}, body: "", bytes: new Uint8Array(0) };
      const result = typeof handler === "function" ? await handler(init, url) : handler;
      if (result instanceof Uint8Array) {
        return { status: 200, headers: {}, body: "", bytes: result };
      }
      return {
        status: result.status === undefined ? 200 : result.status,
        headers: result.headers || {},
        body: result.body || "",
        bytes: result.bytes,
      };
    },
    async json(url, init) {
      const res = await http.request(url, init);
      return JSON.parse(res.body);
    },
  };

  const timersApi = {
    _debounced: [],
    _timeouts: [],
    _nextTimeoutId: 1,
    setInterval() {
      return 0;
    },
    setTimeout(cb, ms) {
      const id = timersApi._nextTimeoutId++;
      timersApi._timeouts.push({ id, cb, ms, cleared: false });
      return id;
    },
    clear(id) {
      for (const entry of timersApi._timeouts) {
        if (entry.id === id) entry.cleared = true;
      }
    },
    nextTick: async () => {},
    debounce(cb, wait) {
      const entry = { cb, wait, pending: false, cancelled: false };
      timersApi._debounced.push(entry);
      const fn = () => {
        entry.pending = true;
      };
      fn.cancel = () => {
        entry.pending = false;
        entry.cancelled = true;
      };
      return fn;
    },
    throttle(cb) {
      return cb;
    },
  };

  const i18n = {
    language: () => language,
    t(key, translations) {
      if (!translations || typeof translations.en !== "string" || typeof translations.zh !== "string") {
        i18nIssues.push({ key, translations });
      }
      return translations[language] || translations.en;
    },
  };

  const settings = {
    async get() {
      return { ...settingsStore };
    },
    async set(patch) {
      Object.assign(settingsStore, patch);
      for (const cb of settingsChangeCbs) cb();
    },
    onChange(cb) {
      settingsChangeCbs.push(cb);
      return () => {
        const idx = settingsChangeCbs.indexOf(cb);
        if (idx !== -1) settingsChangeCbs.splice(idx, 1);
      };
    },
    defineSchema(fields) {
      schema = fields;
    },
    openForm() {},
  };

  const ui = {
    command(spec) {
      commands.set(spec.id, spec);
      return () => commands.delete(spec.id);
    },
    ribbon(spec) {
      ribbons.push(spec);
      return () => {};
    },
    menu(spec) {
      menus.push(spec);
      return () => {};
    },
    fileTreeMenu(spec) {
      fileTreeMenus.push(spec);
      return () => {};
    },
    notice(message, options) {
      notices.push({ message: String(message), options: options || {} });
    },
    async confirm(options) {
      confirms.push(options);
      return options._result !== undefined ? options._result : true;
    },
    async input(options) {
      inputs.push(options);
      return options._result !== undefined ? options._result : null;
    },
    openPanel() {},
    copy: async () => {},
  };

  const markdown = {
    toMarkdown(html) {
      return String(html)
        .replace(/<img\b[^>]*src=["']?([^"'\s>]+)["']?[^>]*>/gi, (m, src) => {
          const alt = /alt=["']([^"']*)["']/i.exec(m);
          return `![${alt ? alt[1] : ""}](${src})`;
        })
        .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([^<]*)<\/a>/gi, "[$2]($1)")
        .replace(/<(b|strong)>([^<]*)<\/(b|strong)>/gi, "**$2**")
        .replace(/<\/?(p|div)[^>]*>/gi, "")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .trim();
    },
    toMarkdownAsync: async (html) => ({ markdown: markdown.toMarkdown(html), images: [], kind: "article" }),
  };

  const images = {
    async compress(blob, opts) {
      compressCalls.push({ type: blob.type, opts });
      if (opts && opts.type === "image/jpeg") {
        return new Blob([jpg("compressed")], { type: "image/jpeg" });
      }
      if (opts && opts.type === "image/webp") {
        return new Blob([webp("compressed")], { type: "image/webp" });
      }
      return blob;
    },
  };

  const ctx = {
    manifest: { id: "local-attachments", version: "1.0.0" },
    i18n,
    vault,
    active,
    settings,
    http,
    ui,
    timers: timersApi,
    markdown,
    images,
    events: { on: () => () => {}, once: () => () => {}, off() {}, trigger() {} },
    lifecycle: { add: () => () => {}, onUnload: () => () => {}, signal: undefined },
    theme: { variable: () => "", isDark: () => false, onChange: () => () => {} },
    meta: {},
    search: {},
    services: { get: () => undefined, list: () => [], onChange: () => () => {} },
    daily: {},
    workspace: {},
    tabs: {},
    views: {},
    openFile() {},
    onDispose(fn) {
      if (typeof fn === "function") cleanup.push(fn);
    },
  };
  const cleanup = [];

  const env = {
    ctx,
    files,
    dirs,
    trashCalls,
    removeCalls,
    renameCalls,
    requests,
    notices,
    confirms,
    inputs,
    commands,
    menus,
    fileTreeMenus,
    ribbons,
    compressCalls,
    i18nIssues,
    httpHandlers,
    timersApi,
    activeState,
    vault,
    active,
    get schema() {
      return schema;
    },
    get settingsStore() {
      return settingsStore;
    },
    setLanguage(lang) {
      language = lang;
    },
    setFile,
    read(path) {
      return readText(path);
    },
    write(path, text) {
      writeText(path, text);
    },
    exists(path) {
      return files.has(normalize(path));
    },
    setActive(path, cursor = 0) {
      activeState.path = path;
      activeState.cursor = cursor;
    },
    emitVault,
    emitActiveChange,
    waitSettled,
    async flushDebounced() {
      await waitSettled();
      for (const entry of timersApi._debounced) {
        if (entry.pending && !entry.cancelled) {
          entry.pending = false;
          entry.cb();
        }
      }
      await waitSettled();
    },
    async flushTimeouts() {
      const pendingTimeouts = timersApi._timeouts.filter((entry) => !entry.cleared);
      for (const entry of pendingTimeouts) {
        entry.cleared = true;
        entry.cb();
      }
      await waitSettled();
    },
    async runCommand(id) {
      const command = commands.get(id);
      assert.ok(command, "command not registered: " + id);
      await command.run();
      await waitSettled();
    },
    async runCommandAndGet(id) {
      return commands.get(id);
    },
    async activate() {
      installFakeWindow();
      try {
        await plugin.activate(ctx);
      } catch (error) {
        restoreFakeWindow();
        throw error;
      }
      return env;
    },
    deactivate() {
      plugin.deactivate();
      restoreFakeWindow();
    },
  };
  return env;
}

async function withEnv(options, fn) {
  const env = createEnv(options);
  await env.activate();
  try {
    await fn(env);
    assert.deepEqual(env.i18nIssues, [], "all i18n calls must provide en and zh");
  } finally {
    env.deactivate();
  }
}

describe("plugin surface", () => {
  test("registers bilingual commands, ribbon, menus, and schema", async () => {
    await withEnv({}, async (env) => {
      const ids = Array.from(env.commands.keys());
      assert.deepEqual(ids, [
        "localize-current",
        "localize-all",
        "remove-orphans-note-folder",
        "remove-orphans-all-note-folders",
        "remove-orphans-folder",
      ]);
      assert.ok(env.ribbons.length === 1);
      assert.ok(env.menus.length === 1);
      assert.ok(env.fileTreeMenus.length === 1);
      assert.ok(env.schema.length >= 20);
      const keys = env.schema.map((f) => f.key);
      for (const key of [
        "showNotifications",
        "realTimeUpdate",
        "processFrontmatter",
        "useCaptions",
        "saveSourceUrl",
        "pathInTags",
        "includeps",
        "UrlExcludeRegexps",
        "removeOrphansCompl",
        "debug",
      ]) {
        assert.ok(keys.includes(key), "missing schema key " + key);
      }
      for (const key of [
        "PngToJpeg",
        "PngToJpegLocal",
        "ImgCompressionType",
        "JpegQuality",
        "saveAttE",
        "mediaRootDir",
        "FileNameTemplate",
        "DateFormat",
        "removeMediaFolder",
        "convertHtmlToMd",
        "useMarkdownLinkFormat",
        "processCreated",
      ]) {
        assert.ok(!keys.includes(key), "unexpected schema key " + key);
      }
      const linksGroup = env.schema.find((f) => f.key === "useCaptions").group;
      const pathField = env.schema.find((f) => f.key === "pathInTags");
      assert.equal(pathField.group, linksGroup);
      assert.equal(pathField.value, "onlyRelative");
      assert.deepEqual(pathField.options, [
        ["fullDirPath", "Absolute path"],
        ["onlyRelative", "Relative path"],
        ["baseFileName", "Filename only"],
      ]);
      assert.equal(env.schema.find((f) => f.key === "realTimeUpdate").value, false);
      env.setLanguage("zh");
      const env2 = createEnv({ language: "zh" });
      await env2.activate();
      try {
        assert.match(env2.commands.get("localize-current").name, /当前笔记/);
        assert.match(env2.schema[0].label, /显示通知/);
        const zhPathField = env2.schema.find((f) => f.key === "pathInTags");
        assert.equal(zhPathField.value, "onlyRelative");
        assert.deepEqual(zhPathField.options, [
          ["fullDirPath", "绝对路径"],
          ["onlyRelative", "相对路径"],
          ["baseFileName", "仅文件名"],
        ]);
      } finally {
        env2.deactivate();
      }
    });
  });
});

describe("localize current note", () => {
  test("downloads markdown image, wiki remote, frontmatter embed and data URL", async () => {
    const remotePng = png("remote");
    const dataPng = png("inline");
    const note = [
      "---",
      "cover: ![[https://cdn.example.com/cover.png]]",
      "source: https://referer.example.com/article",
      "---",
      "# Title",
      "",
      "![alt text](https://cdn.example.com/pic.png)",
      "![[https://cdn.example.com/wiki.png|300]]",
      `![inline](${dataUrl(dataPng, "image/png")})`,
    ].join("\n");
    await withEnv(
      {
        activePath: "notes/My Note.md",
        files: { "notes/My Note.md": note },
        settings: { showNotifications: true },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/cover.png", remotePng);
        env.httpHandlers.set("https://cdn.example.com/pic.png", remotePng);
        env.httpHandlers.set("https://cdn.example.com/wiki.png", png("wiki"));
        await env.runCommand("localize-current");
        const updated = env.read("notes/My Note.md");
        assert.ok(!updated.includes("https://cdn.example.com"), updated);
        assert.ok(!updated.includes("data:image/png"));
        const files = Array.from(env.files.keys()).filter((p) => p.startsWith("notes/assets/"));
        assert.equal(files.length, 4, "four named images should be stored: " + files.join(","));
        assert.ok(files.every((p) => p.endsWith(".png")));
        assert.ok(files.includes("notes/assets/cover.png"));
        assert.ok(files.includes("notes/assets/pic.png"));
        assert.ok(files.includes("notes/assets/wiki.png"));
        assert.ok(files.some((p) => /^notes\/assets\/image-\d{14}\.png$/.test(p)));
        assert.match(updated, /cover: "!\[\]\(assets\/cover\.png\)"/);
        assert.match(updated, /!\[alt text\]\(assets\/pic\.png\)/);
        assert.match(updated, /!\[\|300\]\(assets\/wiki\.png\)/);
        assert.match(updated, /!\[inline\]\(assets\/image-\d{14}\.png\)/);
        assert.ok(env.requests.some((r) => r.url === "https://cdn.example.com/pic.png"));
        assert.ok(env.requests.every((r) => r.init.method === "GET"));
        assert.ok(env.requests.every((r) => r.init.responseType === "bytes"));
        assert.ok(env.notices.some((n) => /processed/i.test(n.message)));
      }
    );
  });

  test("deduplicates identical remote content and reuses the existing file", async () => {
    const img = png("same");
    const note = "![a](https://a.example.com/pic.png)\n![b](https://b.example.com/pic.png)\n";
    await withEnv({ activePath: "note.md", files: { "note.md": note } }, async (env) => {
      env.httpHandlers.set("https://a.example.com/pic.png", img);
      env.httpHandlers.set("https://b.example.com/pic.png", img);
      await env.runCommand("localize-current");
      const files = Array.from(env.files.keys()).filter((p) => p.startsWith("assets/"));
      assert.equal(files.length, 1, "identical content should share one attachment");
      const updated = env.read("note.md");
      assert.match(updated, /!\[a\]\(assets\/pic\.png\)/);
      assert.match(updated, /!\[b\]\(assets\/pic\.png\)/);
    });
  });

  test("handles linked images and preserves outer source URL when configured", async () => {
    const thumb = jpg("thumb");
    const note = '[![alt](https://cdn.example.com/thumb.jpg)](https://page.example.com/post)';
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": note },
        settings: { saveSourceUrl: "link" },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/thumb.jpg", thumb);
        await env.runCommand("localize-current");
        const updated = env.read("note.md");
        assert.match(updated, /!\[alt\]\(assets\/thumb\.jpg\)/);
        assert.match(updated, /\[Source\]\(https:\/\/page\.example\.com\/post\)/);
        assert.ok(env.requests.every((r) => r.url !== "https://page.example.com/post"));
      }
    );
  });

  test("rewrites markdown link format with a plain path and saves source caption as a title", async () => {
    const img = png("x");
    const note = "![alt](https://cdn.example.com/x.png)";
    await withEnv(
      {
        activePath: "dir/note.md",
        files: { "dir/note.md": note },
        settings: {
          pathInTags: "onlyRelative",
          saveSourceUrl: "caption",
        },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/x.png", img);
        await env.runCommand("localize-current");
        const updated = env.read("dir/note.md");
        assert.match(updated, /!\[alt\]\(assets\/x\.png "https:\/\/cdn\.example\.com\/x\.png"\)/);
      }
    );
  });

  test("defaults to plain Markdown image links without angle brackets", async () => {
    const note = "![alt](https://cdn.example.com/x.png)";
    await withEnv({ activePath: "note.md", files: { "note.md": note } }, async (env) => {
      env.httpHandlers.set("https://cdn.example.com/x.png", png("x"));
      await env.runCommand("localize-current");
      assert.equal(env.read("note.md"), "![alt](assets/x.png)");
    });
  });

  test("wraps saved filenames containing spaces in angle brackets", async () => {
    const note = "![alt](https://cdn.example.com/my%20image.png)";
    await withEnv({ activePath: "note.md", files: { "note.md": note } }, async (env) => {
      env.httpHandlers.set("https://cdn.example.com/my%20image.png", png("space"));
      await env.runCommand("localize-current");
      assert.ok(env.exists("assets/my image.png"));
      assert.equal(env.read("note.md"), "![alt](<assets/my image.png>)");
    });
  });

  test("ignores legacy useMarkdownLinkFormat=false and always emits Markdown links", async () => {
    const note = "![alt](https://cdn.example.com/x.png)";
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": note },
        settings: { useMarkdownLinkFormat: false },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/x.png", png("x"));
        await env.runCommand("localize-current");
        const updated = env.read("note.md");
        assert.equal(updated, "![alt](assets/x.png)");
        assert.ok(!updated.includes("![["));
      }
    );
  });

  test("plain frontmatter paths and list URLs", async () => {
    const img = jpg("cover");
    const note = [
      "---",
      "cover: https://cdn.example.com/cover.jpg",
      "gallery:",
      "  - https://cdn.example.com/cover.jpg",
      "---",
      "body",
    ].join("\n");
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": note },
        settings: { plainFmPaths: true, saveSourceUrl: "none" },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/cover.jpg", img);
        await env.runCommand("localize-current");
        const updated = env.read("note.md");
        const matches = updated.match(/"assets\/cover\.jpg"/g);
        assert.ok(matches && matches.length >= 2, updated);
        assert.ok(!updated.includes("https://cdn.example.com"));
        const stored = Array.from(env.files.keys()).filter((p) => p.startsWith("assets/"));
        assert.equal(stored.length, 1);
      }
    );
  });

  test("respects processFrontmatter=false while still using source referer", async () => {
    const img = png("body");
    const note = [
      "---",
      "cover: https://cdn.example.com/cover.png",
      "source: https://ref.example.com",
      "---",
      "![b](https://cdn.example.com/body.png)",
    ].join("\n");
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": note },
        settings: { processFrontmatter: false },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/body.png", img);
        await env.runCommand("localize-current");
        const updated = env.read("note.md");
        assert.ok(updated.includes("cover: https://cdn.example.com/cover.png"));
        assert.ok(!updated.includes("https://cdn.example.com/body.png"));
        assert.ok(updated.includes("![b](assets/body.png)"));
        const bodyRequest = env.requests.find((r) => r.url.includes("body.png"));
        assert.ok(bodyRequest);
        const referer = bodyRequest.init.headers && bodyRequest.init.headers.Referer;
        assert.equal(referer, "https://cdn.example.com");
      }
    );
  });

  test("retries with frontmatter source referer after initial failures", async () => {
    const img = png("retry");
    let calls = 0;
    const note = [
      "---",
      "source: https://good-ref.example.com/page",
      "---",
      "![a](https://blocked.example.com/a.png)",
    ].join("\n");
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": note },
        settings: { tryCount: 3 },
      },
      async (env) => {
        env.httpHandlers.set("https://blocked.example.com/a.png", (init) => {
          calls++;
          if (init.headers && init.headers.Referer === "https://good-ref.example.com/page") {
            return img;
          }
          return { status: 403, headers: {}, body: "" };
        });
        await env.runCommand("localize-current");
        assert.ok(calls >= 2);
        assert.ok(!env.read("note.md").includes("https://blocked.example.com"));
      }
    );
  });

  test("honors repeated attempts when only one referer exists", async () => {
    const img = png("retry-two");
    let calls = 0;
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": "![a](https://cdn.example.com/a.png)" },
        settings: { tryCount: 2 },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/a.png", () => {
          calls++;
          return calls <= 2 ? { status: 500, headers: {}, body: "" } : img;
        });
        await env.runCommand("localize-current");
        assert.equal(calls, 3);
        assert.ok(!env.read("note.md").includes("https://cdn.example.com"));
      }
    );
  });

  test("leaves notes unchanged when no media links exist", async () => {
    await withEnv({ activePath: "note.md", files: { "note.md": "# plain\n\n[link](https://example.com)" } }, async (env) => {
      await env.runCommand("localize-current");
      assert.equal(env.read("note.md"), "# plain\n\n[link](https://example.com)");
      assert.ok(env.notices.some((n) => /No remote attachments/.test(n.message)));
    });
  });

  test("skips code fences and inline code", async () => {
    const note = "```md\n![x](https://cdn.example.com/x.png)\n```\n\n`![y](https://cdn.example.com/y.png)`\n";
    await withEnv({ activePath: "note.md", files: { "note.md": note } }, async (env) => {
      env.httpHandlers.set("https://cdn.example.com/x.png", png("x"));
      env.httpHandlers.set("https://cdn.example.com/y.png", png("y"));
      await env.runCommand("localize-current");
      assert.equal(env.read("note.md"), note);
      assert.equal(env.requests.length, 0);
    });
  });

  test("reports read-only notes without writing", async () => {
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": { kind: "text", text: "![a](https://x.test/a.png)", readonly: true } },
      },
      async (env) => {
        env.httpHandlers.set("https://x.test/a.png", png("a"));
        await env.runCommand("localize-current");
        assert.equal(env.read("note.md"), "![a](https://x.test/a.png)");
        assert.ok(env.notices.some((n) => n.options.kind === "error"));
      }
    );
  });

  test("drops unsupported file:// links without failing", async () => {
    await withEnv(
      { activePath: "note.md", files: { "note.md": "![a](file:///tmp/a.png)" } },
      async (env) => {
        await env.runCommand("localize-current");
        assert.equal(env.read("note.md"), "![a](file:///tmp/a.png)");
        assert.equal(env.requests.length, 0);
        assert.ok(env.notices.some((n) => /skipped/i.test(n.message)));
      }
    );
  });

  test("falls back to the CORS proxy when a direct fetch throws a TypeError", async () => {
    const remoteUrl = "https://catlikecoding.com/godot/introduction/1-making-a-clock/banner.webp";
    const proxied = webp("proxied");
    const expectedProxyUrl = "https://images.weserv.nl/?url=" + encodeURIComponent(remoteUrl);
    const note = `![](${remoteUrl})`;
    await withEnv(
      {
        activePath: "notes/note.md",
        files: { "notes/note.md": note },
        settings: { showNotifications: true },
      },
      async (env) => {
        env.httpHandlers.set(remoteUrl, () => {
          throw new TypeError("Failed to fetch");
        });
        env.httpHandlers.set(expectedProxyUrl, proxied);
        await env.runCommand("localize-current");

        const updated = env.read("notes/note.md");
        assert.ok(!updated.includes(remoteUrl), updated);
        assert.match(updated, /!\[\]\(assets\/banner\.webp\)/);

        const attachment = env.files.get("notes/assets/banner.webp");
        assert.ok(attachment, "expected notes/assets/banner.webp, got: " + Array.from(env.files.keys()).join(", "));
        assert.deepEqual(Array.from(attachment.bytes), Array.from(proxied));

        const directIndex = env.requests.findIndex((r) => r.url === remoteUrl);
        const proxyIndex = env.requests.findIndex((r) => r.url === expectedProxyUrl);
        assert.ok(directIndex !== -1, "direct request should be attempted first");
        assert.ok(proxyIndex > directIndex, "proxy request should follow the failed direct attempt");
        const proxyRequest = env.requests[proxyIndex];
        assert.equal(proxyRequest.url, expectedProxyUrl);
        assert.equal(proxyRequest.init.method, "GET");
        assert.equal(proxyRequest.init.responseType, "bytes");
        assert.equal(env.requests.filter((r) => r.url === expectedProxyUrl).length, 1);
        assert.ok(env.notices.some((n) => /processed/i.test(n.message)));
      }
    );
  });

  test("does not use the CORS proxy when the corsProxy setting is empty", async () => {
    const remoteUrl = "https://catlikecoding.com/godot/introduction/1-making-a-clock/banner.webp";
    const note = `![](${remoteUrl})`;
    await withEnv(
      {
        activePath: "notes/note.md",
        files: { "notes/note.md": note },
        settings: { corsProxy: "", showNotifications: true },
      },
      async (env) => {
        env.httpHandlers.set(remoteUrl, () => {
          throw new TypeError("Failed to fetch");
        });
        env.httpHandlers.set("https://images.weserv.nl/?url=" + encodeURIComponent(remoteUrl), webp("proxied"));
        await env.runCommand("localize-current");

        assert.equal(env.read("notes/note.md"), note);
        assert.ok(env.requests.length > 0, "direct request should still be attempted");
        assert.ok(
          env.requests.every((r) => r.url === remoteUrl),
          "unexpected request URLs: " + env.requests.map((r) => r.url).join(", ")
        );
        assert.ok(!Array.from(env.files.keys()).some((p) => p.startsWith("notes/assets/")));
        const warning = env.notices.find((n) => n.options.kind === "warning");
        assert.ok(warning, "expected a warning notice: " + JSON.stringify(env.notices));
      }
    );
  });
});

describe("filters and file preservation", () => {
  test("applies URL exclusions, ignored extensions, unknown extensions, and size limit", async () => {
    const note = [
      "![excluded](https://ads.example.com/ad.png)",
      "![ignored](https://cdn.example.com/page.html)",
      "![unknown](https://cdn.example.com/blob)",
      "![small](https://cdn.example.com/tiny.png)",
      "![ok](https://cdn.example.com/ok.png)",
    ].join("\n");
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": note },
        settings: {
          UrlExcludeRegexps: "ads\\.example\\.com",
          ignoredExt: "html",
          filesizeLimit: 1, // KB: tiny.png is 1 KB? round(15/1024)=0 < 1 so skipped
        },
      },
      async (env) => {
        env.httpHandlers.set("https://ads.example.com/ad.png", png("ad"));
        env.httpHandlers.set("https://cdn.example.com/page.html", new TextEncoder().encode("<html></html>"));
        env.httpHandlers.set("https://cdn.example.com/blob", new TextEncoder().encode("not a known file"));
        env.httpHandlers.set("https://cdn.example.com/tiny.png", png("tiny"));
        env.httpHandlers.set("https://cdn.example.com/ok.png", bytesOf(PNG_SIG, new Uint8Array(1200)));
        await env.runCommand("localize-current");
        const updated = env.read("note.md");
        assert.ok(updated.includes("https://ads.example.com/ad.png"));
        assert.ok(updated.includes("https://cdn.example.com/page.html"));
        assert.ok(updated.includes("https://cdn.example.com/blob"));
        assert.ok(updated.includes("https://cdn.example.com/tiny.png"));
        assert.match(updated, /!\[ok\]\(assets\/ok\.png\)/);
        assert.ok(!env.requests.some((r) => r.url.includes("ads.example.com")), "excluded URL must not be fetched");
      }
    );
  });

  test("downloads unknown file types as .unknown when enabled", async () => {
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": "![u](https://cdn.example.com/blob)" },
        settings: { downUnknown: true },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/blob", new TextEncoder().encode("random bytes"));
        await env.runCommand("localize-current");
        assert.match(env.read("note.md"), /\.unknown/);
        assert.ok(env.exists("assets/blob.unknown"));
        const stored = Array.from(env.files.keys()).find((p) => p.endsWith(".unknown"));
        assert.ok(stored);
      }
    );
  });

  test("does not compress or re-encode downloaded PNGs even with old settings", async () => {
    const img = png("web");
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": "![p](https://cdn.example.com/p.png)" },
        settings: {
          PngToJpeg: true,
          PngToJpegLocal: true,
          ImgCompressionType: "image/jpeg",
          JpegQuality: 70,
        },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/p.png", img);
        await env.runCommand("localize-current");
        assert.equal(env.compressCalls.length, 0);
        assert.deepEqual(Array.from(env.files.get("assets/p.png").bytes), Array.from(img));
        assert.match(env.read("note.md"), /!\[p\]\(assets\/p\.png\)/);
      }
    );
  });

  test("leaves existing local PNG embeds untouched", async () => {
    const localPng = png("local");
    const remotePng = png("remote");
    await withEnv(
      {
        activePath: "notes/doc.md",
        files: {
          "notes/doc.md":
            "![[assets/old image.png|200]]\n![alt](assets/old2.png)\n![remote](https://cdn.example.com/r.png)\n",
          "notes/assets/old image.png": localPng,
          "notes/assets/old2.png": localPng,
        },
        settings: {
          PngToJpegLocal: true,
          PngToJpeg: true,
          ImgCompressionType: "image/webp",
          JpegQuality: 60,
          FileNameTemplate: "${notename}_${md5:8}",
        },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/r.png", remotePng);
        await env.runCommand("localize-current");
        const updated = env.read("notes/doc.md");
        assert.equal(env.compressCalls.length, 0);
        assert.equal(env.renameCalls.length, 0);
        assert.equal(env.removeCalls.length, 0);
        assert.ok(env.exists("notes/assets/old image.png"));
        assert.ok(env.exists("notes/assets/old2.png"));
        assert.deepEqual(Array.from(env.files.get("notes/assets/old image.png").bytes), Array.from(localPng));
        assert.deepEqual(Array.from(env.files.get("notes/assets/old2.png").bytes), Array.from(localPng));
        assert.ok(updated.includes("![[assets/old image.png|200]]"));
        assert.ok(updated.includes("![alt](assets/old2.png)"));
        assert.match(updated, /!\[remote\]\(assets\/r\.png\)/);
        assert.ok(env.exists("notes/assets/r.png"));
      }
    );
  });
});

describe("SVG, HTML and canvas", () => {
  test("extracts inline SVG blocks into .svg attachments and embeds them", async () => {
    const note = 'Before\n<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>\nAfter\n```html\n<svg><rect/></svg>\n```\n';
    await withEnv({ activePath: "note.md", files: { "note.md": note } }, async (env) => {
      await env.runCommand("localize-current");
      const updated = env.read("note.md");
      assert.ok(!updated.includes("<circle"));
      assert.match(updated, /!\[\]\(assets\/image-\d{14}\.svg\)/);
      assert.ok(updated.includes("```html\n<svg><rect/></svg>\n```"), "code fence SVG must stay untouched");
      const stored = Array.from(env.files.keys()).find((p) => p.endsWith(".svg"));
      assert.ok(stored && stored.startsWith("assets/"));
      assert.ok(new TextDecoder().decode(env.files.get(stored).bytes).includes("<circle"));
    });
  });

  test("ignores legacy convertHtmlToMd setting and leaves HTML lines untouched", async () => {
    const note = '<p>Hello</p>\n<img src="https://cdn.example.com/a.png" alt="A">\n';
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": note },
        settings: { convertHtmlToMd: true },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/a.png", png("a"));
        await env.runCommand("localize-current");
        const updated = env.read("note.md");
        assert.ok(updated.includes("<p>Hello</p>"));
        assert.ok(updated.includes('<img src="assets/a.png" alt="A">'));
        assert.ok(!updated.includes("![A]"));
      }
    );
  });

  test("rewrites raw HTML img src", async () => {
    const note = '<img src="https://cdn.example.com/a.png" alt="A" width="100">';
    await withEnv({ activePath: "note.md", files: { "note.md": note } }, async (env) => {
      env.httpHandlers.set("https://cdn.example.com/a.png", png("a"));
      await env.runCommand("localize-current");
      const updated = env.read("note.md");
      assert.match(updated, /<img src="assets\/a\.png" alt="A" width="100">/);
    });
  });

  test("localizes canvas bare URLs while keeping valid JSON", async () => {
    const canvas = JSON.stringify({
      nodes: [
        { id: "1", type: "image", url: "https://cdn.example.com/pic.png" },
        { id: "2", type: "text", text: "![[https://cdn.example.com/pic.png|100]]" },
      ],
      edges: [],
    });
    await withEnv(
      {
        files: { "board.canvas": canvas },
        settings: { includeBackground: true },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/pic.png", png("board"));
        await env.runCommand("localize-all");
        const updated = env.read("board.canvas");
        const parsed = JSON.parse(updated);
        assert.equal(parsed.nodes[0].url, "assets/pic.png");
        assert.equal(parsed.nodes[1].text, "![|100](assets/pic.png)");
        assert.ok(!updated.includes("https://cdn.example.com"));
      }
    );
  });
});

describe("localize all", () => {
  test("localizes all notes and skips read-only notes", async () => {
    await withEnv(
      {
        files: {
          "a.md": "![a](https://cdn.example.com/a.png)",
          "sub/b.md": "![b](https://cdn.example.com/b.png)",
          "locked.md": { kind: "text", text: "![l](https://cdn.example.com/l.png)", readonly: true },
          "skip.txt": "![x](https://cdn.example.com/x.png)",
        },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/a.png", png("a"));
        env.httpHandlers.set("https://cdn.example.com/b.png", png("b"));
        env.httpHandlers.set("https://cdn.example.com/l.png", png("l"));
        await env.runCommand("localize-all");
        assert.equal(env.confirms.length, 1);
        assert.match(env.read("a.md"), /!\[a\]\(assets\/a\.png\)/);
        assert.match(env.read("sub/b.md"), /!\[b\]\(assets\/b\.png\)/);
        assert.ok(env.exists("a.md") && env.exists("assets/a.png"));
        assert.ok(env.exists("sub/assets/b.png"));
        assert.equal(env.read("locked.md"), "![l](https://cdn.example.com/l.png)");
        assert.equal(env.read("skip.txt"), "![x](https://cdn.example.com/x.png)");
        assert.ok(env.notices.some((n) => /Processed 2 note\(s\), localized 2/.test(n.message)));
      }
    );
  });

  test("supports multiple notes confirming cancel does nothing", async () => {
    await withEnv(
      {
        files: { "a.md": "![a](https://cdn.example.com/a.png)" },
        settings: {},
      },
      async (env) => {
        env.ctx.ui.confirm = async (options) => {
          env.confirms.push(options);
          return false;
        };
        await env.runCommand("localize-all");
        assert.equal(env.read("a.md"), "![a](https://cdn.example.com/a.png)");
        assert.equal(env.requests.length, 0);
      }
    );
  });
});

describe("Morz Images and attachments settings", () => {
  test("uses default assets folder next to each note", async () => {
    await withEnv(
      {
        files: {
          "note.md": "![a](https://cdn.example.com/pic.png)",
          "notes/My Note.md": "![a](https://cdn.example.com/pic.png)",
          "sub/b.md": "![a](https://cdn.example.com/pic.png)",
        },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/pic.png", png("pic"));
        await env.runCommand("localize-all");
        assert.ok(env.exists("assets/pic.png"));
        assert.ok(env.exists("notes/assets/pic.png"));
        assert.ok(env.exists("sub/assets/pic.png"));
        assert.match(env.read("note.md"), /!\[a\]\(assets\/pic\.png\)/);
        assert.match(env.read("notes/My Note.md"), /!\[a\]\(assets\/pic\.png\)/);
        assert.match(env.read("sub/b.md"), /!\[a\]\(assets\/pic\.png\)/);
      }
    );
  });

  test("handles filename-assets, custom folder tokens, data-uri fallback and workspace root", async () => {
    await withEnv(
      {
        activePath: "notes/My Note.md",
        files: { "notes/My Note.md": "![p](https://cdn.example.com/p.png)" },
        hostPrefs: { imageInsert: "filename-assets" },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/p.png", png("p"));
        await env.runCommand("localize-current");
        assert.ok(env.exists("notes/My Note.assets/p.png"));
        assert.match(env.read("notes/My Note.md"), /!\[p\]\(<My Note\.assets\/p\.png>\)/);
      }
    );
    await withEnv(
      {
        activePath: "notes/My Note.md",
        files: { "notes/My Note.md": "![p](https://cdn.example.com/p.png)" },
        hostPrefs: {
          imageInsert: "custom",
          imageFolder: "img/{notename}/{date:YYYY}",
        },
      },
      async (env) => {
        const year = String(new Date().getFullYear());
        env.httpHandlers.set("https://cdn.example.com/p.png", png("p"));
        await env.runCommand("localize-current");
        const folder = `notes/img/My Note/${year}`;
        assert.ok(env.exists(`${folder}/p.png`));
        assert.ok(env.read("notes/My Note.md").includes(`![p](<img/My Note/${year}/p.png>)`));
      }
    );
    await withEnv(
      {
        activePath: "notes/My Note.md",
        files: { "notes/My Note.md": "![p](https://cdn.example.com/p.png)" },
        hostPrefs: { imageInsert: "data-uri" },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/p.png", png("p"));
        await env.runCommand("localize-current");
        assert.ok(env.exists("notes/assets/p.png"));
        assert.match(env.read("notes/My Note.md"), /!\[p\]\(assets\/p\.png\)/);
      }
    );
    await withEnv(
      {
        activePath: "notes/My Note.md",
        files: { "notes/My Note.md": "![p](https://cdn.example.com/p.png)" },
        hostPrefs: { imageInsert: "custom", imageFolder: "/media/{notename}" },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/p.png", png("p"));
        await env.runCommand("localize-current");
        assert.ok(env.exists("media/My Note/p.png"));
        assert.ok(env.read("notes/My Note.md").includes("![p](<../media/My Note/p.png>)"));
      }
    );
  });

  test("uses frontmatter folder overrides and ignores upload", async () => {
    await withEnv(
      {
        activePath: "notes/post.md",
        files: {
          "notes/post.md":
            "---\ntypora-copy-images-to: ./clips\n---\n![p](https://cdn.example.com/p.png)",
        },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/p.png", png("p"));
        await env.runCommand("localize-current");
        assert.ok(env.exists("notes/clips/p.png"));
        assert.ok(env.read("notes/post.md").includes("![p](clips/p.png)"));
      }
    );
    await withEnv(
      {
        activePath: "notes/post.md",
        files: {
          "notes/post.md": "---\nimg-dir: media\n---\n![p](https://cdn.example.com/p.png)",
        },
        hostPrefs: {
          imageInsert: "custom",
          imageFolder: "fallback",
          imageFrontMatterKey: "img-dir:",
        },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/p.png", png("p"));
        await env.runCommand("localize-current");
        assert.ok(env.exists("notes/media/p.png"));
        assert.ok(env.read("notes/post.md").includes("![p](media/p.png)"));
      }
    );
    await withEnv(
      {
        activePath: "notes/post.md",
        files: {
          "notes/post.md":
            "---\ntypora-copy-images-to: clips\n---\n![p](https://cdn.example.com/p.png)",
        },
        hostPrefs: { imageFrontMatterKey: "bad key" },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/p.png", png("p"));
        await env.runCommand("localize-current");
        assert.ok(env.exists("notes/clips/p.png"));
      }
    );
    await withEnv(
      {
        activePath: "notes/post.md",
        files: {
          "notes/post.md":
            "---\ntypora-copy-images-to: upload\n---\n![p](https://cdn.example.com/p.png)",
        },
        hostPrefs: { imageInsert: "custom", imageFolder: "pics" },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/p.png", png("p"));
        await env.runCommand("localize-current");
        assert.ok(env.exists("notes/pics/p.png"));
        assert.ok(env.read("notes/post.md").includes("![p](pics/p.png)"));
      }
    );
  });

  test("reads preferences from localStorage when morzApp is unavailable", async () => {
    const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, "window");
    const previousWindow = globalThis.window;
    await withEnv(
      {
        activePath: "notes/post.md",
        files: { "notes/post.md": "![p](https://cdn.example.com/p.png)" },
        hostPrefsStorage: { imageInsert: "custom", imageFolder: "stored" },
      },
      async (env) => {
        assert.equal(typeof globalThis.window.morzApp, "undefined");
        env.httpHandlers.set("https://cdn.example.com/p.png", png("p"));
        await env.runCommand("localize-current");
        assert.ok(env.exists("notes/stored/p.png"));
        assert.ok(env.read("notes/post.md").includes("![p](stored/p.png)"));
      }
    );
    assert.equal(Object.prototype.hasOwnProperty.call(globalThis, "window"), hadWindow);
    if (hadWindow) assert.equal(globalThis.window, previousWindow);
    await withEnv(
      {
        activePath: "notes/post.md",
        files: { "notes/post.md": "![p](https://cdn.example.com/p.png)" },
        hostPrefsStorage: { imageInsert: "custom", imageFolder: "stored" },
        hostPrefs: { imageInsert: "assets" },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/p.png", png("p"));
        await env.runCommand("localize-current");
        assert.ok(env.exists("notes/assets/p.png"));
      }
    );
  });

  test("uses host defaults when window is undefined", async () => {
    const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, "window");
    const previousWindow = globalThis.window;
    delete globalThis.window;
    try {
      await withEnv(
        {
          activePath: "notes/My Note.md",
          files: { "notes/My Note.md": "![p](https://cdn.example.com/p.png)" },
        },
        async (env) => {
          env.httpHandlers.set("https://cdn.example.com/p.png", png("p"));
          await env.runCommand("localize-current");
          assert.ok(env.exists("notes/assets/p.png"));
          assert.match(env.read("notes/My Note.md"), /!\[p\]\(assets\/p\.png\)/);
        }
      );
    } finally {
      if (hadWindow) globalThis.window = previousWindow;
    }
  });

  test("keep naming keeps source names and sanitizes invalid characters", async () => {
    await withEnv(
      {
        activePath: "note.md",
        files: {
          "note.md":
            "![p](https://cdn.example.com/a%3Ab.png)\n![g](https://cdn.example.com/image.png)",
        },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/a%3Ab.png", png("colon"));
        env.httpHandlers.set("https://cdn.example.com/image.png", png("generic"));
        await env.runCommand("localize-current");
        const updated = env.read("note.md");
        assert.ok(env.exists("assets/a-b.png"));
        assert.match(updated, /!\[p\]\(assets\/a-b\.png\)/);
        assert.match(updated, /!\[g\]\(assets\/image-\d{14}\.png\)/);
      }
    );
  });

  test("date and hash rename modes", async () => {
    const crypto = require("node:crypto");
    const dataPng = png("inline");
    const img = png("hashed");
    const hash = crypto.createHash("sha256").update(Buffer.from(img)).digest("hex").slice(0, 8);
    await withEnv(
      {
        activePath: "note.md",
        files: {
          "note.md": `![p](https://cdn.example.com/photo.png)\n![g](${dataUrl(dataPng, "image/png")})`,
        },
        hostPrefs: { imageRename: "date" },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/photo.png", png("photo"));
        await env.runCommand("localize-current");
        const updated = env.read("note.md");
        assert.match(updated, /!\[p\]\(assets\/\d{4}-\d{2}-\d{2}-photo\.png\)/);
        assert.match(updated, /!\[g\]\(assets\/\d{4}-\d{2}-\d{2}-\d{6}\.png\)/);
      }
    );
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": "![p](https://cdn.example.com/photo.png)" },
        hostPrefs: { imageRename: "hash" },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/photo.png", img);
        await env.runCommand("localize-current");
        assert.ok(env.exists(`assets/${hash}.png`));
        assert.match(
          env.read("note.md"),
          new RegExp(`!\\[p\\]\\(assets/${hash}\\.png\\)`)
        );
      }
    );
  });

  test("template rename mode expands variables, sanitizes, and falls back", async () => {
    const crypto = require("node:crypto");
    const img = png("templated");
    const hash = crypto.createHash("sha256").update(Buffer.from(img)).digest("hex").slice(0, 8);
    const year = String(new Date().getFullYear());
    await withEnv(
      {
        activePath: "notes/My Note.md",
        files: { "notes/My Note.md": "![p](https://cdn.example.com/pic.png)" },
        hostPrefs: {
          imageRename: "template",
          imageRenameTemplate: "{notename} {name} {date:YYYY} {time:HHmmss} {hash}",
        },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/pic.png", img);
        await env.runCommand("localize-current");
        const stored = Array.from(env.files.keys()).find((p) => p.startsWith("notes/assets/"));
        assert.ok(stored);
        assert.match(
          stored,
          new RegExp(`^notes/assets/My Note pic ${year} \\d{6} ${hash}\\.png$`)
        );
      }
    );
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": "![p](https://cdn.example.com/pic.png)" },
        hostPrefs: {
          imageRename: "template",
          imageRenameTemplate: "..{name}:bad?..",
        },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/pic.png", png("pic"));
        await env.runCommand("localize-current");
        assert.ok(env.exists("assets/pic-bad-.png"));
      }
    );
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": `![g](${dataUrl(png("x"), "image/png")})` },
        hostPrefs: { imageRename: "template", imageRenameTemplate: "..." },
      },
      async (env) => {
        await env.runCommand("localize-current");
        assert.match(env.read("note.md"), /!\[g\]\(assets\/image-\d{6}\.png\)/);
      }
    );
  });
});

describe("editor context menu", () => {
  test("editor menu enabled resolves link at position and downloads only that link", async () => {
    const note = "first ![a](https://cdn.example.com/a.png)\nsecond ![b](https://cdn.example.com/b.png)\n";
    await withEnv({ activePath: "note.md", files: { "note.md": note } }, async (env) => {
      env.httpHandlers.set("https://cdn.example.com/a.png", png("a"));
      env.httpHandlers.set("https://cdn.example.com/b.png", png("b"));
      const menu = env.menus[0];
      const posB = note.indexOf("https://cdn.example.com/b.png");
      assert.equal(menu.enabled(posB), true);
      assert.equal(menu.enabled(note.indexOf("second")), true);
      await menu.run(posB);
      await env.waitSettled();
      const updated = env.read("note.md");
      assert.ok(updated.includes("https://cdn.example.com/a.png"));
      assert.ok(!updated.includes("https://cdn.example.com/b.png"));
      assert.equal(env.requests.length, 1);
      assert.equal(env.requests[0].url, "https://cdn.example.com/b.png");
    });
  });

  test("context menu can be disabled by setting", async () => {
    const note = "![a](https://cdn.example.com/a.png)";
    await withEnv(
      { activePath: "note.md", files: { "note.md": note }, settings: { contextMenuDownload: false } },
      async (env) => {
        assert.equal(env.menus[0].enabled(note.indexOf("https://")), false);
      }
    );
  });
});

describe("orphan cleanup", () => {
  test("removes unreferenced files in a custom per-note folder after confirmation", async () => {
    await withEnv(
      {
        activePath: "notes/doc.md",
        files: {
          "notes/doc.md": "![[notes/img/doc/used.png]]\n![[img/doc/used2.png|100]]\n",
          "notes/img/doc/used.png": png("used"),
          "notes/img/doc/used2.png": png("used2"),
          "notes/img/doc/orphan.png": png("orphan"),
          "notes/img/doc/orphan2.png": png("orphan2"),
        },
        hostPrefs: { imageInsert: "custom", imageFolder: "img/{notename}" },
      },
      async (env) => {
        await env.runCommand("remove-orphans-note-folder");
        assert.equal(env.confirms.length, 1);
        assert.ok(env.trashCalls.includes("notes/img/doc/orphan.png"));
        assert.ok(env.trashCalls.includes("notes/img/doc/orphan2.png"));
        assert.ok(env.exists("notes/img/doc/used.png"));
        assert.ok(env.exists("notes/img/doc/used2.png"));
        assert.ok(!env.exists("notes/img/doc/orphan.png"));
      }
    );
  });

  test("note-folder orphan command uses the folder resolved from Morz image settings across all notes", async () => {
    await withEnv(
      {
        activePath: "notes/doc.md",
        files: {
          "notes/doc.md": "![used](assets/used.png)\n",
          "notes/other.md": "![used](assets/used-by-other.png)\n",
          "notes/assets/used.png": png("used"),
          "notes/assets/used-by-other.png": png("used-by-other"),
          "notes/assets/orphan.png": png("orphan"),
          "notes/assets/orphan2.png": png("orphan2"),
        },
        hostPrefs: { imageInsert: "assets" },
      },
      async (env) => {
        await env.runCommand("remove-orphans-note-folder");
        assert.equal(env.confirms.length, 1);
        assert.match(env.confirms[0].message, /notes\/assets/);
        assert.ok(env.trashCalls.includes("notes/assets/orphan.png"));
        assert.ok(env.trashCalls.includes("notes/assets/orphan2.png"));
        assert.ok(env.exists("notes/assets/used.png"));
        assert.ok(env.exists("notes/assets/used-by-other.png"));
        assert.ok(!env.exists("notes/assets/orphan.png"));
        assert.ok(!env.exists("notes/assets/orphan2.png"));
      }
    );
  });

  test("orphan folder command defaults to the active note's resolved folder", async () => {
    await withEnv(
      {
        activePath: "notes/doc.md",
        files: { "notes/doc.md": "x" },
        hostPrefs: { imageInsert: "custom", imageFolder: "img/{notename}" },
      },
      async (env) => {
        env.ctx.ui.input = async (options) => {
          env.inputs.push(options);
          return null;
        };
        await env.runCommand("remove-orphans-folder");
        assert.equal(env.inputs[0].value, "notes/img/doc");
      }
    );
    await withEnv(
      {
        activePath: "notes/doc.md",
        files: { "notes/doc.md": "x" },
        hostPrefs: { imageInsert: "custom", imageFolder: "/" },
      },
      async (env) => {
        env.ctx.ui.input = async (options) => {
          env.inputs.push(options);
          return null;
        };
        await env.runCommand("remove-orphans-folder");
        assert.equal(env.inputs[0].value, "");
      }
    );
  });

  test("removes orphans in arbitrary folder using references from all notes and canvases", async () => {
    await withEnv(
      {
        files: {
          "a.md": "![x](assets/used.png)\n",
          "b.md": "[[assets/doc.pdf]]\n",
          "board.canvas": JSON.stringify({ nodes: [{ type: "file", file: "assets/card.png" }] }),
          "assets/used.png": png("used"),
          "assets/doc.pdf": new TextEncoder().encode("%PDF-1.4"),
          "assets/card.png": png("card"),
          "assets/orphan.png": png("orphan"),
        },
        settings: { removeOrphansCompl: true },
      },
      async (env) => {
        env.ctx.ui.input = async (options) => {
          env.inputs.push(options);
          assert.equal(options.validate("assets"), null);
          assert.ok(options.validate("   "));
          return "assets";
        };
        await env.runCommand("remove-orphans-folder");
        assert.equal(env.confirms.length, 1);
        assert.ok(env.removeCalls.includes("assets/orphan.png"));
        assert.ok(env.exists("assets/used.png"));
        assert.ok(env.exists("assets/doc.pdf"));
        assert.ok(env.exists("assets/card.png"));
        assert.ok(!env.exists("assets/orphan.png"));
      }
    );
  });

  test("removes orphans across all notes' attachment folders and keeps references", async () => {
    await withEnv(
      {
        files: {
          "notes/one.md": "![keep](assets/keep-one.png)\n![[keep-noext]]\n",
          "notes/board.canvas": JSON.stringify({
            nodes: [{ type: "file", file: "assets/canvas.png" }],
          }),
          "notes/two.md":
            "---\ntypora-copy-images-to: ./clips\n---\n![keep](clips/keep-two.png)\n",
          "other/three.md": "plain note\n",
          "notes/assets/keep-one.png": png("keep-one"),
          "notes/assets/keep-noext.png": png("keep-noext"),
          "notes/assets/canvas.png": png("canvas"),
          "notes/assets/orphan-one.png": png("orphan-one"),
          "notes/clips/keep-two.png": png("keep-two"),
          "notes/clips/orphan-two.png": png("orphan-two"),
          "other/assets/orphan-three.png": png("orphan-three"),
          "unrelated/orphan.png": png("orphan"),
        },
      },
      async (env) => {
        await env.runCommand("remove-orphans-all-note-folders");
        assert.equal(env.confirms.length, 1);
        assert.match(env.confirms[0].message, /3 orphan file/);
        assert.match(env.confirms[0].message, /3 attachment folder/);
        assert.deepEqual(
          [...env.trashCalls].sort(),
          [
            "notes/assets/orphan-one.png",
            "notes/clips/orphan-two.png",
            "other/assets/orphan-three.png",
          ]
        );
        assert.ok(env.exists("notes/assets/keep-one.png"));
        assert.ok(env.exists("notes/assets/keep-noext.png"));
        assert.ok(env.exists("notes/assets/canvas.png"));
        assert.ok(env.exists("notes/clips/keep-two.png"));
        assert.ok(env.exists("unrelated/orphan.png"));
        assert.ok(!env.exists("notes/assets/orphan-one.png"));
        assert.ok(!env.exists("notes/clips/orphan-two.png"));
        assert.ok(!env.exists("other/assets/orphan-three.png"));
      }
    );
  });

  test("uses trash when removing orphans unless permanent removal is enabled", async () => {
    await withEnv(
      {
        files: {
          "a.md": "hello",
          "assets/orphan.png": png("orphan"),
        },
        settings: { removeOrphansCompl: false },
      },
      async (env) => {
        env.ctx.ui.input = async () => "assets";
        await env.runCommand("remove-orphans-folder");
        assert.deepEqual(env.trashCalls, ["assets/orphan.png"]);
        assert.deepEqual(env.removeCalls, []);
      }
    );
  });
});

describe("automatic processing and lifecycle events", () => {
  test("automatic processing is off by default", async () => {
    const remoteNote = "![a](https://cdn.example.com/a.png)";
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": "" },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/a.png", png("a"));
        env.emitActiveChange([{ from: 0, to: 0, insert: remoteNote }], "user");
        env.write("note.md", remoteNote);
        await env.flushDebounced();
        assert.equal(env.requests.length, 0);
        assert.equal(env.read("note.md"), remoteNote);
      }
    );
  });

  test("processes pasted remote link via active onChange debounce", async () => {
    const note = "";
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": note },
        settings: { realTimeUpdate: true, realTimeUpdateInterval: 1 },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/a.png", png("a"));
        env.emitActiveChange([{ from: 0, to: 0, insert: "![a](https://cdn.example.com/a.png)" }], "user");
        env.write("note.md", "![a](https://cdn.example.com/a.png)");
        await env.flushDebounced();
        assert.ok(!env.read("note.md").includes("https://"), env.read("note.md"));
        assert.ok(env.notices.some((n) => /processed/i.test(n.message)));
      }
    );
  });

  test("ignores api-sourced active changes and excludes folders", async () => {
    await withEnv(
      {
        activePath: "Inbox/note.md",
        files: { "Inbox/note.md": "" },
        settings: {
          realTimeUpdate: true,
          ExcludedFoldersList: "Inbox",
        },
      },
      async (env) => {
        env.write("Inbox/note.md", "![a](https://cdn.example.com/a.png)");
        env.emitActiveChange([{ from: 0, to: 0, insert: "![a](https://cdn.example.com/a.png)" }], "user");
        await env.flushDebounced();
        assert.equal(env.requests.length, 0);
      }
    );
  });

  test("processes new note on create with automatic processing enabled", async () => {
    await withEnv(
      {
        files: {},
        settings: { realTimeUpdate: true, processCreated: false },
      },
      async (env) => {
        env.write("new.md", "![a](https://cdn.example.com/a.png)");
        env.httpHandlers.set("https://cdn.example.com/a.png", png("a"));
        env.emitVault("create", "new.md");
        await env.flushDebounced();
        assert.ok(!env.read("new.md").includes("https://"));
      }
    );
  });

  test("processes externally modified notes when automatic processing is on", async () => {
    await withEnv(
      {
        files: { "sync.md": "old" },
        settings: { realTimeUpdate: true },
      },
      async (env) => {
        env.write("sync.md", "![a](https://cdn.example.com/a.png)");
        env.httpHandlers.set("https://cdn.example.com/a.png", png("a"));
        env.emitVault("modify", "sync.md");
        await env.flushDebounced();
        assert.ok(!env.read("sync.md").includes("https://"));
      }
    );
  });

  test("deactivate cancels pending debounce and stops further processing", async () => {
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": "![a](https://cdn.example.com/a.png)" },
        settings: { realTimeUpdate: true },
      },
      async (env) => {
        env.deactivate();
        env.emitActiveChange([{ from: 0, to: 0, insert: "![a](https://cdn.example.com/a.png)" }], "user");
        await env.flushDebounced();
        assert.equal(env.requests.length, 0);
      }
    );
  });

  test("ignores initial-scan create events for notes that existed before activation", async () => {
    const old = Date.now() - 60000;
    await withEnv(
      {
        files: {
          "old.md": {
            kind: "text",
            text: "![a](https://cdn.example.com/a.png)",
            mtime: old,
            ctime: old,
          },
        },
        settings: { realTimeUpdate: true },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/a.png", png("a"));
        env.emitVault("create", "old.md");
        await env.flushDebounced();
        assert.equal(env.requests.length, 0);
        assert.ok(env.read("old.md").includes("https://cdn.example.com/a.png"));
      }
    );
  });

  test("does not auto-process notes rewritten by move mode", async () => {
    const pic = png("move-loop");
    await withEnv(
      {
        activePath: "notes/a.md",
        files: {
          "notes/a.md": "![pic](shared/pic.png)",
          "other/b.md": "![b](../shared/pic.png)",
          "shared/pic.png": pic,
        },
        settings: {
          realTimeUpdate: true,
          realTimeUpdateInterval: 1,
          collectExternalAttachments: "move",
        },
      },
      async (env) => {
        env.emitVault("modify", "notes/a.md");
        await env.flushDebounced();
        assert.ok(env.exists("notes/assets/pic.png"));
        assert.equal(env.read("other/b.md"), "![b](../notes/assets/pic.png)");
        env.emitVault("modify", "other/b.md");
        await env.flushDebounced();
        assert.ok(env.exists("notes/assets/pic.png"));
        assert.ok(!env.exists("other/assets/pic.png"));
        assert.equal(env.read("other/b.md"), "![b](../notes/assets/pic.png)");
        assert.equal(env.requests.length, 0);
      }
    );
  });

  test("respects showNotifications=false for manual commands", async () => {
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": "![a](https://cdn.example.com/a.png)" },
        settings: { showNotifications: false },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/a.png", png("a"));
        await env.runCommand("localize-current");
        assert.ok(!env.read("note.md").includes("https://"));
        assert.equal(env.notices.length, 0);
      }
    );
  });
});

describe("file type detection", () => {
  test("uses content type for URL without extension and detects SVG", async () => {
    await withEnv(
      {
        activePath: "note.md",
        files: {
          "note.md": "![s](https://cdn.example.com/vector)\n![j](https://cdn.example.com/photo)\n",
        },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/vector", svg("vector"));
        env.httpHandlers.set("https://cdn.example.com/photo", jpg("photo"));
        await env.runCommand("localize-current");
        const updated = env.read("note.md");
        assert.match(updated, /!\[s\]\(assets\/vector\.svg\)/);
        assert.match(updated, /!\[j\]\(assets\/photo\.jpg\)/);
      }
    );
  });
});

describe("edge cases", () => {
  test("handles URLs with parentheses and preserves markdown titles", async () => {
    const note = '![wiki](https://en.wikipedia.org/wiki/File:Test_(image).png "A title")';
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": note },
        settings: { useCaptions: true },
      },
      async (env) => {
        env.httpHandlers.set("https://en.wikipedia.org/wiki/File:Test_(image).png", png("wiki"));
        await env.runCommand("localize-current");
        const updated = env.read("note.md");
        assert.match(updated, /!\[wiki\]\(<assets\/File-Test_\(image\)\.png> "A title"\)/);
      }
    );
  });

  test("converts quoted and unquoted frontmatter markdown images to valid YAML", async () => {
    await withEnv(
      {
        activePath: "note.md",
        files: {
          "note.md": [
            "---",
            'cover: "![alt](https://cdn.example.com/a.png)"',
            "hero: ![b](https://cdn.example.com/b.png)",
            "---",
            "body",
          ].join("\n"),
        },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/a.png", png("a"));
        env.httpHandlers.set("https://cdn.example.com/b.png", png("b"));
        await env.runCommand("localize-current");
        const updated = env.read("note.md");
        assert.match(updated, /cover: "!\[alt\]\(assets\/a\.png\)"/);
        assert.match(updated, /hero: "!\[b\]\(assets\/b\.png\)"/);
        assert.ok(!updated.includes("https://"));
        const lines = updated.split("\n");
        assert.ok(lines[1].split('"').length === 3 || lines[1].split('"').length === 1, lines[1]);
        assert.ok(lines[2].split('"').length === 3, lines[2]);
      }
    );
  });

  test("keeps frontmatter values valid YAML when images carry titles", async () => {
    await withEnv(
      {
        activePath: "note.md",
        files: {
          "note.md": [
            "---",
            'cover: ![alt](https://cdn.example.com/a.png "My Title")',
            "hero: https://cdn.example.com/b.png",
            "---",
            "body",
          ].join("\n"),
        },
        settings: { saveSourceUrl: "caption" },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/a.png", png("a"));
        env.httpHandlers.set("https://cdn.example.com/b.png", png("b"));
        await env.runCommand("localize-current");
        const updated = env.read("note.md");
        assert.match(updated, /cover: "!\[alt\]\(assets\/a\.png \\"My Title\\"\)"/);
        assert.ok(updated.includes('hero: "![](assets/b.png)"'), updated);
        assert.ok(!updated.includes("https://cdn.example.com"));
      }
    );
  });

  test("useCaptions=false drops Markdown titles and wiki sizes", async () => {
    await withEnv(
      {
        activePath: "note.md",
        files: {
          "note.md": '![alt](https://cdn.example.com/a.png "Title")\n![[https://cdn.example.com/b.png|300]]',
        },
        settings: { useCaptions: false },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/a.png", png("a"));
        env.httpHandlers.set("https://cdn.example.com/b.png", png("b"));
        await env.runCommand("localize-current");
        const updated = env.read("note.md");
        assert.equal(updated, "![alt](assets/a.png)\n![](assets/b.png)");
      }
    );
  });

  test("concurrent localize commands are serialized without duplicate downloads", async () => {
    await withEnv(
      {
        activePath: "note.md",
        files: { "note.md": "![a](https://cdn.example.com/a.png)" },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/a.png", png("a"));
        await Promise.all([
          env.ctx.ui && env.commands.get("localize-current").run(),
          env.commands.get("localize-current").run(),
        ]);
        await env.waitSettled();
        assert.equal(env.requests.length, 1);
        const stored = Array.from(env.files.keys()).filter((p) => p.startsWith("assets/"));
        assert.equal(stored.length, 1);
        assert.ok(!env.read("note.md").includes("https://"));
      }
    );
  });

  test("baseFileName, fullDirPath, and default relative link modes", async () => {
    await withEnv(
      {
        activePath: "deep/folder/note.md",
        files: {
          "deep/folder/note.md": "![a](https://cdn.example.com/a.png)",
        },
        settings: { pathInTags: "baseFileName" },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/a.png", png("a"));
        await env.runCommand("localize-current");
        assert.match(env.read("deep/folder/note.md"), /!\[a\]\(a\.png\)/);
      }
    );
    await withEnv(
      {
        activePath: "deep/folder/note.md",
        files: {
          "deep/folder/note.md": "![a](https://cdn.example.com/a.png)",
        },
        settings: { pathInTags: "fullDirPath" },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/a.png", png("a"));
        await env.runCommand("localize-current");
        assert.match(env.read("deep/folder/note.md"), /!\[a\]\(deep\/folder\/assets\/a\.png\)/);
      }
    );
    await withEnv(
      {
        activePath: "deep/folder/note.md",
        files: {
          "deep/folder/note.md": "![a](https://cdn.example.com/a.png)",
        },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/a.png", png("a"));
        await env.runCommand("localize-current");
        assert.ok(env.exists("deep/folder/assets/a.png"));
        assert.match(env.read("deep/folder/note.md"), /!\[a\]\(assets\/a\.png\)/);
      }
    );
  });

  test("ignores data-src attributes and translates real src attributes", async () => {
    const note = '<img data-src="https://lazy.example.com/x.png" src="https://cdn.example.com/real.png">';
    await withEnv({ activePath: "note.md", files: { "note.md": note } }, async (env) => {
      env.httpHandlers.set("https://cdn.example.com/real.png", png("real"));
      await env.runCommand("localize-current");
      const updated = env.read("note.md");
      assert.ok(updated.includes('data-src="https://lazy.example.com/x.png"'));
      assert.ok(updated.includes('src="assets/real.png"'));
    });
  });

  test("schema keys cover all normalized defaults", () => {
    const fs = require("node:fs");
    const source = fs.readFileSync(require("node:path").join(__dirname, "..", "main.js"), "utf8");
    const block = source.match(/const DEFAULT_SETTINGS = Object\.freeze\(\{([\s\S]*?)\n\}\);/);
    assert.ok(block);
    const defaults = [...block[1].matchAll(/^\s+(\w+):/gm)].map((m) => m[1]);
    const env = createEnv({});
    return env.activate().then(async () => {
      try {
        const schemaKeys = env.schema.map((f) => f.key);
        for (const key of defaults) {
          assert.ok(schemaKeys.includes(key), "schema missing default key: " + key);
        }
      } finally {
        env.deactivate();
      }
    });
  });
});

describe("collect external attachments", () => {
  test("default copy mode collects external references and preserves link syntax", async () => {
    const pic = png("pic");
    const embed = png("embed");
    const html = png("html");
    const doc = new TextEncoder().encode("%PDF-1.4 doc");
    const wikiAttachment = new TextEncoder().encode("%PDF-1.4 wiki");
    const linked = png("linked");
    const local = png("local");
    const fenced = png("fenced");
    const note = [
      "# A",
      "",
      "![alt](shared/pic.png)",
      "![[shared/embed.png|300]]",
      '<img src="shared/html.png" alt="H" width="50">',
      "[doc](shared/doc.pdf)",
      "See [[shared/note-attachment.pdf|the doc]]",
      "[page](https://example.com/page)",
      "[![linked](shared/thumb2.png)](https://example.com/post)",
      "![inside](assets/local.png)",
      "![missing](shared/missing.png)",
      "`![code](shared/fenced.png)`",
    ].join("\n");
    await withEnv(
      {
        activePath: "notes/a.md",
        files: {
          "notes/a.md": note,
          "notes/assets/local.png": local,
          "shared/pic.png": pic,
          "shared/embed.png": embed,
          "shared/html.png": html,
          "shared/doc.pdf": doc,
          "shared/note-attachment.pdf": wikiAttachment,
          "shared/thumb2.png": linked,
          "shared/fenced.png": fenced,
        },
      },
      async (env) => {
        await env.runCommand("localize-current");
        const updated = env.read("notes/a.md");
        assert.equal(
          updated,
          [
            "# A",
            "",
            "![alt](assets/pic.png)",
            "![[assets/embed.png|300]]",
            '<img src="assets/html.png" alt="H" width="50">',
            "[doc](assets/doc.pdf)",
            "See [[assets/note-attachment.pdf|the doc]]",
            "[page](https://example.com/page)",
            "[![linked](assets/thumb2.png)](https://example.com/post)",
            "![inside](assets/local.png)",
            "![missing](shared/missing.png)",
            "`![code](shared/fenced.png)`",
          ].join("\n")
        );
        const expected = {
          "notes/assets/pic.png": pic,
          "notes/assets/embed.png": embed,
          "notes/assets/html.png": html,
          "notes/assets/doc.pdf": doc,
          "notes/assets/note-attachment.pdf": wikiAttachment,
          "notes/assets/thumb2.png": linked,
        };
        for (const [target, bytes] of Object.entries(expected)) {
          assert.ok(env.exists(target), "missing copied attachment " + target);
          assert.deepEqual(
            Array.from(env.files.get(target).bytes),
            Array.from(bytes),
            "bytes differ for " + target
          );
        }
        assert.deepEqual(
          Array.from(env.files.get("notes/assets/local.png").bytes),
          Array.from(local)
        );
        for (const source of [
          "shared/pic.png",
          "shared/embed.png",
          "shared/html.png",
          "shared/doc.pdf",
          "shared/note-attachment.pdf",
          "shared/thumb2.png",
          "shared/fenced.png",
        ]) {
          assert.ok(env.exists(source), "copy mode must keep source " + source);
        }
        assert.ok(!env.exists("notes/assets/missing.png"));
        assert.ok(!env.exists("notes/assets/fenced.png"));
        assert.equal(env.requests.length, 0);
        assert.equal(env.removeCalls.length, 0);
        assert.ok(env.notices.some((n) => /processed/i.test(n.message)));
      }
    );
  });

  test("move mode carries attachments and rewrites links in other notes", async () => {
    const moved = png("moved");
    await withEnv(
      {
        activePath: "notes/a.md",
        files: {
          "notes/a.md": "![pic](shared/pic.png)",
          "other/b.md": '![b](../shared/pic.png "B title")',
          "other/c.md": "![[shared/pic.png|200]]",
          "other/unrelated.md": "# unrelated\nno attachments here",
          "shared/pic.png": moved,
        },
        settings: { collectExternalAttachments: "move" },
      },
      async (env) => {
        await env.runCommand("localize-current");
        assert.ok(env.exists("notes/assets/pic.png"));
        assert.deepEqual(
          Array.from(env.files.get("notes/assets/pic.png").bytes),
          Array.from(moved)
        );
        assert.ok(!env.exists("shared/pic.png"));
        assert.ok(env.removeCalls.includes("shared/pic.png"));
        assert.equal(env.read("notes/a.md"), "![pic](assets/pic.png)");
        assert.equal(env.read("other/b.md"), '![b](../notes/assets/pic.png "B title")');
        assert.equal(env.read("other/c.md"), "![[../notes/assets/pic.png|200]]");
        assert.equal(env.read("other/unrelated.md"), "# unrelated\nno attachments here");
        assert.equal(env.requests.length, 0);
      }
    );
  });

  test("copy mode names collected attachments using host image rename hash and template", async () => {
    const crypto = require("node:crypto");
    const photo = png("photo");
    const photoHash = crypto.createHash("sha256").update(Buffer.from(photo)).digest("hex").slice(0, 8);
    await withEnv(
      {
        activePath: "notes/a.md",
        files: {
          "notes/a.md": "![photo](shared/photo.png)",
          "shared/photo.png": photo,
        },
        hostPrefs: { imageRename: "hash" },
      },
      async (env) => {
        await env.runCommand("localize-current");
        const target = `notes/assets/${photoHash}.png`;
        assert.ok(env.exists(target), "missing hashed attachment " + target);
        assert.deepEqual(
          Array.from(env.files.get(target).bytes),
          Array.from(photo)
        );
        assert.equal(env.read("notes/a.md"), `![photo](assets/${photoHash}.png)`);
        assert.ok(env.exists("shared/photo.png"), "copy mode must keep source");
        assert.equal(env.removeCalls.length, 0);
      }
    );
    const pic = png("pic");
    const picHash = crypto.createHash("sha256").update(Buffer.from(pic)).digest("hex").slice(0, 8);
    await withEnv(
      {
        activePath: "notes/a.md",
        files: {
          "notes/a.md": "![pic](shared/pic.png)",
          "shared/pic.png": pic,
        },
        hostPrefs: {
          imageRename: "template",
          imageRenameTemplate: "{notename}-{name}-{hash}",
        },
      },
      async (env) => {
        await env.runCommand("localize-current");
        const target = `notes/assets/a-pic-${picHash}.png`;
        assert.ok(env.exists(target), "missing templated attachment " + target);
        assert.deepEqual(
          Array.from(env.files.get(target).bytes),
          Array.from(pic)
        );
        assert.equal(env.read("notes/a.md"), `![pic](assets/a-pic-${picHash}.png)`);
        assert.ok(env.exists("shared/pic.png"), "copy mode must keep source");
        assert.equal(env.removeCalls.length, 0);
      }
    );
  });

  test("move mode keeps original attachment names despite host image rename", async () => {
    const crypto = require("node:crypto");
    const moved = png("moved");
    const movedHash = crypto.createHash("sha256").update(Buffer.from(moved)).digest("hex").slice(0, 8);
    await withEnv(
      {
        activePath: "notes/a.md",
        files: {
          "notes/a.md": "![pic](shared/pic.png)",
          "other/b.md": '![b](../shared/pic.png "B title")',
          "other/c.md": "![[shared/pic.png|200]]",
          "shared/pic.png": moved,
        },
        settings: { collectExternalAttachments: "move" },
        hostPrefs: { imageRename: "hash" },
      },
      async (env) => {
        await env.runCommand("localize-current");
        assert.ok(env.exists("notes/assets/pic.png"));
        assert.ok(!env.exists(`notes/assets/${movedHash}.png`));
        assert.deepEqual(
          Array.from(env.files.get("notes/assets/pic.png").bytes),
          Array.from(moved)
        );
        assert.ok(!env.exists("shared/pic.png"));
        assert.ok(env.removeCalls.includes("shared/pic.png"));
        assert.equal(env.read("notes/a.md"), "![pic](assets/pic.png)");
        assert.equal(env.read("other/b.md"), '![b](../notes/assets/pic.png "B title")');
        assert.equal(env.read("other/c.md"), "![[../notes/assets/pic.png|200]]");
      }
    );
    const templated = png("templated");
    await withEnv(
      {
        activePath: "notes/a.md",
        files: {
          "notes/a.md": "![photo](shared/photo.png)",
          "shared/photo.png": templated,
        },
        settings: { collectExternalAttachments: "move" },
        hostPrefs: {
          imageRename: "template",
          imageRenameTemplate: "{notename}-{name}",
        },
      },
      async (env) => {
        await env.runCommand("localize-current");
        assert.ok(env.exists("notes/assets/photo.png"));
        assert.ok(!env.exists("notes/assets/a-photo.png"));
        assert.ok(!env.exists("shared/photo.png"));
        assert.equal(env.read("notes/a.md"), "![photo](assets/photo.png)");
      }
    );
  });

  test("off mode leaves external references untouched", async () => {
    const note = [
      "![pic](shared/pic.png)",
      "![[shared/embed.png|300]]",
      "[doc](shared/doc.pdf)",
    ].join("\n");
    await withEnv(
      {
        activePath: "notes/a.md",
        files: {
          "notes/a.md": note,
          "shared/pic.png": png("pic"),
          "shared/embed.png": png("embed"),
          "shared/doc.pdf": new TextEncoder().encode("%PDF-1.4 doc"),
        },
        settings: { collectExternalAttachments: "off" },
      },
      async (env) => {
        await env.runCommand("localize-current");
        assert.equal(env.read("notes/a.md"), note);
        assert.ok(!env.exists("notes/assets/pic.png"));
        assert.ok(!env.exists("notes/assets/embed.png"));
        assert.ok(!env.exists("notes/assets/doc.pdf"));
        assert.ok(env.exists("shared/pic.png"));
        assert.equal(env.removeCalls.length, 0);
        assert.equal(env.requests.length, 0);
      }
    );
  });

  test("reuses identical targets and adds a numeric suffix for colliding targets", async () => {
    const same = png("same");
    const oldPhoto = png("old");
    const newPhoto = png("new");
    await withEnv(
      {
        activePath: "notes/a.md",
        files: {
          "notes/a.md": "![same](shared/pic.png)\n![diff](shared/photo.png)",
          "notes/assets/pic.png": same,
          "notes/assets/photo.png": oldPhoto,
          "shared/pic.png": same,
          "shared/photo.png": newPhoto,
        },
      },
      async (env) => {
        await env.runCommand("localize-current");
        assert.equal(
          env.read("notes/a.md"),
          "![same](assets/pic.png)\n![diff](<assets/photo (1).png>)"
        );
        assert.ok(!env.exists("notes/assets/pic (1).png"));
        assert.deepEqual(
          Array.from(env.files.get("notes/assets/pic.png").bytes),
          Array.from(same)
        );
        assert.deepEqual(
          Array.from(env.files.get("notes/assets/photo.png").bytes),
          Array.from(oldPhoto)
        );
        assert.ok(env.exists("notes/assets/photo (1).png"));
        assert.deepEqual(
          Array.from(env.files.get("notes/assets/photo (1).png").bytes),
          Array.from(newPhoto)
        );
        assert.ok(env.exists("shared/pic.png"));
        assert.ok(env.exists("shared/photo.png"));
        assert.equal(env.requests.length, 0);
      }
    );
  });

  test("schema exposes collectExternalAttachments select with bilingual options", async () => {
    await withEnv({}, async (env) => {
      const field = env.schema.find((f) => f.key === "collectExternalAttachments");
      assert.ok(field, "collectExternalAttachments schema field missing");
      assert.equal(field.type, "select");
      assert.equal(field.value, "copy");
      assert.equal(field.group, "Processing");
      assert.equal(
        field.group,
        env.schema.find((f) => f.key === "processFrontmatter").group
      );
      assert.deepEqual(field.options, [
        ["off", "Do not collect"],
        ["copy", "Copy"],
        ["move", "Move"],
      ]);
      assert.match(field.label, /Collect attachments from other folders/i);
      assert.ok(field.help && /copy/i.test(field.help) && /move/i.test(field.help));
      assert.match(field.help, /automatic/i);
    });
    const envZh = createEnv({ language: "zh" });
    await envZh.activate();
    try {
      const field = envZh.schema.find((f) => f.key === "collectExternalAttachments");
      assert.ok(field);
      assert.equal(field.value, "copy");
      assert.equal(field.group, "处理");
      assert.deepEqual(field.options, [
        ["off", "不收集"],
        ["copy", "复制"],
        ["move", "移动"],
      ]);
      assert.match(field.label, /收集其他文件夹中的附件/);
      assert.ok(field.help && field.help.length > 0);
      assert.match(field.help, /自动/);
      assert.deepEqual(envZh.i18nIssues, [], "all i18n calls must provide en and zh");
    } finally {
      envZh.deactivate();
    }
  });

  test("frontmatter local references respect processFrontmatter", async () => {
    const cover = png("cover");
    const hero = png("hero");
    const body = png("body");
    const note = [
      "---",
      'cover: "![[shared/cover.png|200]]"',
      "hero: ![alt](shared/hero.png)",
      "---",
      "![body](shared/body.png)",
    ].join("\n");
    const files = {
      "notes/a.md": note,
      "shared/cover.png": cover,
      "shared/hero.png": hero,
      "shared/body.png": body,
    };
    await withEnv(
      {
        activePath: "notes/a.md",
        files: { ...files },
        settings: { processFrontmatter: true },
      },
      async (env) => {
        await env.runCommand("localize-current");
        assert.ok(env.exists("notes/assets/cover.png"));
        assert.ok(env.exists("notes/assets/hero.png"));
        assert.ok(env.exists("notes/assets/body.png"));
        assert.deepEqual(
          Array.from(env.files.get("notes/assets/cover.png").bytes),
          Array.from(cover)
        );
        assert.deepEqual(
          Array.from(env.files.get("notes/assets/hero.png").bytes),
          Array.from(hero)
        );
        assert.deepEqual(
          Array.from(env.files.get("notes/assets/body.png").bytes),
          Array.from(body)
        );
        const updated = env.read("notes/a.md");
        assert.ok(updated.includes('cover: "![[assets/cover.png|200]]"'), updated);
        assert.ok(updated.includes("hero: ![alt](assets/hero.png)"), updated);
        assert.ok(updated.includes("![body](assets/body.png)"), updated);
        assert.ok(env.exists("shared/cover.png"));
        assert.ok(env.exists("shared/hero.png"));
        assert.ok(env.exists("shared/body.png"));
      }
    );
    await withEnv(
      {
        activePath: "notes/a.md",
        files: { ...files },
        settings: { processFrontmatter: false },
      },
      async (env) => {
        await env.runCommand("localize-current");
        assert.ok(!env.exists("notes/assets/cover.png"));
        assert.ok(!env.exists("notes/assets/hero.png"));
        assert.ok(env.exists("notes/assets/body.png"));
        const updated = env.read("notes/a.md");
        assert.ok(updated.includes('cover: "![[shared/cover.png|200]]"'), updated);
        assert.ok(updated.includes("hero: ![alt](shared/hero.png)"), updated);
        assert.ok(updated.includes("![body](assets/body.png)"), updated);
      }
    );
  });

  test("move mode keeps the source when another note is read-only", async () => {
    const moved = png("readonly-move");
    const readonlyNote = "![r](../shared/pic.png)";
    await withEnv(
      {
        activePath: "notes/a.md",
        files: {
          "notes/a.md": "![pic](shared/pic.png)",
          "other/readonly.md": { kind: "text", text: readonlyNote, readonly: true },
          "shared/pic.png": moved,
        },
        settings: { collectExternalAttachments: "move" },
      },
      async (env) => {
        await env.runCommand("localize-current");
        assert.ok(env.exists("notes/assets/pic.png"));
        assert.deepEqual(
          Array.from(env.files.get("notes/assets/pic.png").bytes),
          Array.from(moved)
        );
        assert.equal(env.read("notes/a.md"), "![pic](assets/pic.png)");
        assert.equal(env.read("other/readonly.md"), readonlyNote);
        assert.ok(env.exists("shared/pic.png"));
        assert.deepEqual(env.removeCalls, []);
      }
    );
  });

  test("automatic processing downloads remote media and collects external attachments", async () => {
    const remote = png("remote");
    const local = png("local");
    await withEnv(
      {
        activePath: "notes/a.md",
        files: {
          "notes/a.md": "![remote](https://cdn.example.com/r.png)\n![local](shared/pic.png)",
          "shared/pic.png": local,
        },
        settings: { realTimeUpdate: true, collectExternalAttachments: "copy" },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/r.png", remote);
        env.emitActiveChange(
          [{ from: 0, to: 0, insert: "![remote](https://cdn.example.com/r.png)" }],
          "user"
        );
        await env.flushDebounced();
        const updated = env.read("notes/a.md");
        assert.equal(
          updated,
          "![remote](assets/r.png)\n![local](assets/pic.png)"
        );
        assert.ok(env.exists("notes/assets/r.png"));
        assert.ok(env.exists("notes/assets/pic.png"));
        assert.deepEqual(
          Array.from(env.files.get("notes/assets/r.png").bytes),
          Array.from(remote)
        );
        assert.deepEqual(
          Array.from(env.files.get("notes/assets/pic.png").bytes),
          Array.from(local)
        );
        assert.ok(env.exists("shared/pic.png"));
        assert.deepEqual(env.removeCalls, []);
        assert.equal(env.requests.length, 1);
      }
    );
  });

  test("automatic processing collects local attachments in notes without remote media", async () => {
    const local = png("local-only");
    await withEnv(
      {
        files: {
          "notes/a.md": "![local](shared/pic.png)",
          "shared/pic.png": local,
        },
        settings: { realTimeUpdate: true, collectExternalAttachments: "copy" },
      },
      async (env) => {
        env.emitVault("modify", "notes/a.md");
        await env.flushDebounced();
        assert.ok(env.exists("notes/assets/pic.png"));
        assert.deepEqual(
          Array.from(env.files.get("notes/assets/pic.png").bytes),
          Array.from(local)
        );
        assert.equal(env.read("notes/a.md"), "![local](assets/pic.png)");
        assert.ok(env.exists("shared/pic.png"));
        assert.equal(env.requests.length, 0);
      }
    );
  });

  test("automatic processing collects pasted local markdown links", async () => {
    const doc = new TextEncoder().encode("%PDF-1.4 doc");
    const pasted = "[doc](shared/doc.pdf)";
    await withEnv(
      {
        activePath: "notes/a.md",
        files: {
          "notes/a.md": "",
          "shared/doc.pdf": doc,
        },
        settings: { realTimeUpdate: true, collectExternalAttachments: "copy" },
      },
      async (env) => {
        env.emitActiveChange([{ from: 0, to: 0, insert: pasted }], "user");
        env.write("notes/a.md", pasted);
        await env.flushDebounced();
        assert.ok(env.exists("notes/assets/doc.pdf"));
        assert.deepEqual(
          Array.from(env.files.get("notes/assets/doc.pdf").bytes),
          Array.from(doc)
        );
        assert.equal(env.read("notes/a.md"), "[doc](assets/doc.pdf)");
        assert.ok(env.exists("shared/doc.pdf"));
        assert.equal(env.requests.length, 0);
      }
    );
  });

  test("automatic processing in move mode moves attachments and rewrites other notes", async () => {
    const pic = png("move-auto");
    await withEnv(
      {
        activePath: "notes/a.md",
        files: {
          "notes/a.md": "![pic](shared/pic.png)",
          "other/b.md": "![b](../shared/pic.png)",
          "shared/pic.png": pic,
        },
        settings: { realTimeUpdate: true, collectExternalAttachments: "move" },
      },
      async (env) => {
        env.emitVault("modify", "notes/a.md");
        await env.flushDebounced();
        assert.ok(env.exists("notes/assets/pic.png"));
        assert.deepEqual(
          Array.from(env.files.get("notes/assets/pic.png").bytes),
          Array.from(pic)
        );
        assert.ok(!env.exists("shared/pic.png"));
        assert.equal(env.read("notes/a.md"), "![pic](assets/pic.png)");
        assert.equal(env.read("other/b.md"), "![b](../notes/assets/pic.png)");
        assert.equal(env.requests.length, 0);
      }
    );
  });

  test("localize-all and file tree menu collect and count attachments", async () => {
    const all = png("all");
    await withEnv(
      {
        files: {
          "notes/a.md": "![a](shared/pic.png)",
          "shared/pic.png": all,
        },
      },
      async (env) => {
        await env.runCommand("localize-all");
        assert.ok(env.exists("notes/assets/pic.png"));
        assert.deepEqual(
          Array.from(env.files.get("notes/assets/pic.png").bytes),
          Array.from(all)
        );
        assert.equal(env.read("notes/a.md"), "![a](assets/pic.png)");
        assert.ok(
          env.notices.some((n) =>
            /Processed 1 note\(s\), localized 1 attachment/.test(n.message)
          ),
          JSON.stringify(env.notices)
        );
      }
    );
    const menuBytes = png("menu");
    await withEnv(
      {
        files: {
          "notes/a.md": "![a](shared/pic.png)",
          "shared/pic.png": menuBytes,
        },
      },
      async (env) => {
        await env.fileTreeMenus[0].run({ kind: "file", path: "notes/a.md" });
        await env.waitSettled();
        assert.ok(env.exists("notes/assets/pic.png"));
        assert.deepEqual(
          Array.from(env.files.get("notes/assets/pic.png").bytes),
          Array.from(menuBytes)
        );
        assert.equal(env.read("notes/a.md"), "![a](assets/pic.png)");
      }
    );
  });

  test("single-target cursor download does not collect other local attachments", async () => {
    const remote = png("remote");
    const note = "![r](https://cdn.example.com/r.png)\n![l](shared/pic.png)";
    await withEnv(
      {
        activePath: "notes/a.md",
        files: {
          "notes/a.md": note,
          "shared/pic.png": png("local"),
        },
      },
      async (env) => {
        env.httpHandlers.set("https://cdn.example.com/r.png", remote);
        const pos = note.indexOf("https://cdn.example.com/r.png");
        const menu = env.menus[0];
        assert.equal(menu.enabled(pos), true);
        await menu.run(pos);
        await env.waitSettled();
        const updated = env.read("notes/a.md");
        assert.match(updated, /!\[r\]\(assets\/r\.png\)/);
        assert.ok(updated.includes("![l](shared/pic.png)"));
        assert.ok(!env.exists("notes/assets/pic.png"));
        assert.ok(env.exists("shared/pic.png"));
      }
    );
  });

  test("move mode keeps frontmatter, canvas and fragment references valid", async () => {
    const pic = png("shared-pic");
    const doc = new TextEncoder().encode("%PDF-1.4 doc");
    await withEnv(
      {
        activePath: "notes/a.md",
        files: {
          "notes/a.md":
            '---\ncover: "![[shared/pic.png]]"\n---\n![pic](shared/pic.png)\n[doc](shared/doc.pdf#page=2)\n',
          "other/b.md":
            '---\ncover: "![c](../shared/pic.png)"\n---\n[doc](../shared/doc.pdf#page=2)\n',
          "other/board.canvas": JSON.stringify({
            nodes: [
              { id: "1", type: "file", file: "../shared/pic.png" },
              { id: "2", type: "file", file: "../shared/doc.pdf" },
            ],
          }),
          "shared/pic.png": pic,
          "shared/doc.pdf": doc,
        },
        settings: {
          collectExternalAttachments: "move",
          processFrontmatter: false,
          processCanvas: false,
        },
      },
      async (env) => {
        await env.runCommand("localize-current");
        assert.ok(env.exists("notes/assets/pic.png"));
        assert.ok(env.exists("notes/assets/doc.pdf"));
        assert.ok(!env.exists("shared/pic.png"));
        assert.ok(!env.exists("shared/doc.pdf"));
        assert.equal(
          env.read("notes/a.md"),
          '---\ncover: "![[assets/pic.png]]"\n---\n![pic](assets/pic.png)\n[doc](assets/doc.pdf#page=2)\n'
        );
        assert.equal(
          env.read("other/b.md"),
          '---\ncover: "![c](../notes/assets/pic.png)"\n---\n[doc](../notes/assets/doc.pdf#page=2)\n'
        );
        const board = JSON.parse(env.read("other/board.canvas"));
        assert.equal(board.nodes[0].file, "../notes/assets/pic.png");
        assert.equal(board.nodes[1].file, "../notes/assets/doc.pdf");
      }
    );
  });

  test("move mode removes the source when a readonly baseFileName link needs no text change", async () => {
    const pic = png("base-name");
    const readonlyNote = "![pic](pic.png)";
    await withEnv(
      {
        activePath: "notes/a.md",
        files: {
          "notes/a.md": "![pic](shared/pic.png)",
          "other/locked.md": { kind: "text", text: readonlyNote, readonly: true },
          "shared/pic.png": pic,
        },
        settings: {
          collectExternalAttachments: "move",
          pathInTags: "baseFileName",
        },
      },
      async (env) => {
        await env.runCommand("localize-current");
        assert.ok(env.exists("notes/assets/pic.png"));
        assert.ok(!env.exists("shared/pic.png"));
        assert.equal(env.read("other/locked.md"), readonlyNote);
        assert.equal(await env.vault.resolveLink("pic.png", { source: "other/locked.md" }), "notes/assets/pic.png");
      }
    );
  });
});

describe("static contract checks", () => {
  test("main.js has no forbidden host internals or module imports", () => {
    const source = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "main.js"), "utf8");
    assert.ok(!/\brequire\s*\(/.test(source));
    assert.ok(!/^\s*import\s/m.test(source));
    assert.ok(!/\bwindow\.app\b/.test(source));
    assert.ok(!/document\.body\.append/.test(source));
    assert.ok(!/\beval\s*\(/.test(source));
    assert.ok(!/new\s+Function\b/.test(source));
    assert.ok(!/\bprocess\.platform\b/.test(source));
    assert.ok(!/\.cm-(editor|content)\b/.test(source));
    assert.ok(!/"obsidian"/.test(source));
  });

  test("manifest declares native SDK, zh copy, permissions and network", () => {
    const manifest = JSON.parse(require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "manifest.json"), "utf8"));
    assert.equal(manifest.sdk, 1);
    assert.equal(manifest.category, "files");
    assert.ok(manifest.nameI18n && manifest.nameI18n.zh);
    assert.ok(manifest.descriptionI18n && manifest.descriptionI18n.zh);
    assert.ok(manifest.permissions.includes("vault:read"));
    assert.ok(manifest.permissions.includes("vault:write"));
    assert.ok(manifest.permissions.includes("http"));
    assert.ok(Array.isArray(manifest.network) && manifest.network.length > 0);
    assert.match(manifest.minAppVersion, /^0\.3\./);
  });
});
