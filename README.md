# Local Images Plus

A native Morz SDK plugin that downloads remote media and embedded images into your local workspace, rewrites links to the saved files, and cleans up orphaned attachments.

This is a ground-up rewrite of the Obsidian plugin [Local Images Plus](https://github.com/Sergei-Korneev/obsidian-local-images-plus) for the Morz native SDK (`sdk: 1`). It uses only the `ctx.*` API, ships as `manifest.json` + `main.js` with no build step, and has no Obsidian compatibility dependency.

## Install

The plugin folder contains:

```text
morz-local-attachments/
├── manifest.json
├── main.js
├── icon.svg
├── README.md
└── README.zh.md
```

1. Open **Settings → Plugins** in Morz (desktop or https://app.morz.app).
2. Open the **More plugin actions** menu and choose **Install from a local folder...**.
3. Select this folder, then enable **Local Images Plus** if it is not already enabled.

Requires Morz core `0.3.21+`.

## What it does

- Downloads remote images, audio, video, PDFs, archives, and other media referenced in notes and rewrites the links to local attachments.
- Supports Markdown images, linked images, wiki embeds (`![[https://...]]`), raw HTML `<img src="...">`, `data:` base64 URLs, and YAML frontmatter values.
- Extracts inline `<svg>...</svg>` blocks to `.svg` attachments and embeds them.
- Can convert HTML lines to Markdown first (`ctx.markdown.toMarkdown`) when **Convert HTML to Markdown** is enabled.
- Optional PNG compression to JPEG/WebP on download, using `ctx.images.compress` with a canvas fallback.
- Optional compression and renaming of existing local PNG embeds during note processing.
- Deduplicates attachments by content: identical files reuse the same attachment path.
- Named templates with `${md5}`, `${md5:N}`, `${originalname}`, `${notename}`, `${date}`, and `${unique}`.
- Frontmatter `source` field is used as a fallback HTTP `Referer` on retries; `URL exclude regexps`, extension exclusions, unknown type downloads, and minimum file size filters are supported.
- Removes orphaned attachments in a note-specific folder or a chosen workspace folder after confirmation, using trash by default.
- Moves or renames a note-specific attachment folder when its note is renamed, and moves it to trash when the note is deleted (when **Move or rename the media folder with the note** is enabled).
- File tree menu: **Localize attachments for this note**.
- Editor context menu under **Plugins**: **Download this media file**, which downloads only the remote media link at the clicked position.

All user-visible text is bilingual English and Chinese through `ctx.i18n.t` and manifest `*I18n`. Settings use `ctx.settings.defineSchema` and the host's grouped settings form.

## Commands

| Command | Description |
| --- | --- |
| Localize attachments for the current note | Process the active note using the configured folder. |
| Localize attachments for all notes | Confirm, then process every matching Markdown note (and `.canvas` files when listed and enabled). |
| Download remote media link at cursor | Download only the remote media link at or near the cursor. |
| Remove orphaned attachments in this note's folder | Remove unreferenced files in the current note's per-note attachment folder. |
| Remove orphaned attachments in a folder... | Ask for a workspace folder, scan all notes and canvases, then confirm removal of unreferenced files. |
| Convert selection to URI | Replace the selection with `encObsURI`-encoded text. |
| Convert selection from HTML to Markdown | Convert the selection with `ctx.markdown.toMarkdown` and replace it. |
| Set the first heading as the note name | Rename the active note to its first Markdown heading. |

The status bar ribbon button runs **Localize attachments for the current note**.

## Settings

| Setting | Default | Notes |
| --- | --- | --- |
| Show notifications | on | Notifications on manual and automatic processing. |
| Context menu: download single file | on | Adds **Download this media file** to the Plugins submenu of the editor context menu. |
| Automatic processing | on | Process notes on create, modify, and pasted/typed media links. |
| Automatic processing delay (seconds) | `1` | Debounce interval for automatic processing. |
| Process new notes automatically | on | Process newly created or synced notes. |
| Process Canvas files | on | Also localize media links in `.canvas` files when they appear in the workspace listing. |
| Process images in frontmatter | on | Localize YAML frontmatter embeds, bare media URLs, list URLs, and Markdown images. |
| Convert HTML to Markdown | off | Convert HTML lines before localizing attachments. |
| Preserve link captions and sizes | on | Keep alt text, wiki size suffixes, and Markdown titles. |
| Plain paths in frontmatter | off | Write plain paths in YAML instead of `![[embed]]` values. |
| Save source URL | Do not save | `none`, `link` (`[Source](url)` below), `text` (URL below), or `caption`. |
| Use Markdown links instead of wiki embeds | off | Generate `![alt](<path>)` instead of `![[path]]`. |
| Compress downloaded PNG images | off | Re-encode downloaded PNGs with the selected type and quality. |
| Compress and rename local PNG attachments | off | During processing, compress PNG embeds already in the workspace and rename them with the file name template. |
| Compression type | JPEG | `image/jpeg` or `image/webp`. |
| Image quality | `80` | 10 to 100; mapped to the host `ctx.images.compress` 0.4 to 0.98 range. |
| Folder to save new attachments | In workspace folder | `inFolderBelow` or `nextToNoteS`. |
| Media folder | `_resources/${notename}` | Uses `${notename}`, `${date}`, and `${unique}`. |
| File name template | `${md5}_MD5` | Variables: `${md5}`, `${md5:N}`, `${originalname}`, `${notename}`, `${date}`, `${unique}`. |
| How to write paths in links | Full path | `fullDirPath`, `onlyRelative`, or `baseFileName`. |
| Date format | `YYYY MM DD` | Moment-style tokens: `YYYY`, `YY`, `MMMM`, `MMM`, `MM`, `M`, `DD`, `D`, `Do`, `dddd`, `ddd`, `HH`, `H`, `hh`, `h`, `mm`, `m`, `ss`, `s`, `A`, `a`. |
| Include file types | `md|canvas` | Pipe-separated extensions. |
| Excluded folders | empty | One workspace folder path per line; skipped by automatic processing. |
| URL exclude regexps | empty | One case-insensitive regexp per line; matching URLs are left untouched. |
| Excluded extensions | `cnt|php|htm|html` | Pipe-separated extensions never downloaded. |
| Download unknown file types | off | Save unknown content with the `.unknown` extension. |
| Download attempts per attachment | `2` | Rotates between the URL origin and frontmatter `source` as referer, plus one plain GET fallback. |
| Minimum file size (KB) | `0` | Skip smaller files; `0` disables the limit. |
| Remove files completely | off | Permanently delete orphaned files instead of moving them to trash. |
| Move or rename the media folder with the note | off | Applies when saving next to the note in a `${notename}` folder with relative links. |
| Debug logging | off | Console diagnostics. |

The `md5` template variable hashes head, middle, and tail samples of the content with a local pure-JS MD5 implementation, matching the original plugin's sampling behavior. Full byte comparison is still used when deciding whether an existing file can be reused.

## Differences from the Obsidian original

The Morz native SDK does not provide Node/Electron, arbitrary disk access, host attachment-folder configuration, or Obsidian's paste hook. The rewrite makes these changes deliberately:

- `file:///...` links are skipped because a native Morz plugin cannot read arbitrary disk paths. Remote `http(s)` and `data:` URLs are supported.
- "Copy Obsidian settings" as an attachment folder mode and "Do not create Obsidian folder" were removed. The default is `inFolderBelow` with `_resources/${notename}`; `nextToNoteS` is available for per-note folders.
- Obsidian's global "Use Markdown links" config is not exposed by the SDK. Wiki embeds are generated by default; enable **Use Markdown links instead of wiki embeds** for `![alt](<path>)`.
- Context menu integration uses `ctx.ui.menu` and therefore lives in the editor menu's **Plugins** submenu instead of patching a global menu prototype.
- Automatic processing reacts to `ctx.active.onChange` (user edits), `ctx.vault` create/modify events, and debounced processing instead of a paste event and interval queue.
- Obsidian's "Disable additional commands", "Process all new attachments" (moving files out of Obsidian's default attachment folder), and "Do not create Obsidian folder" options are omitted.
- **Compress and rename local PNG attachments** and **Move or rename the media folder with the note** default to off rather than on, to avoid unexpected file mutations on first install.
- Hosts may report a note rename as delete(old) plus create(new) or move deleted files through `.trash/`. The plugin pairs those events and ignores hidden `.trash` paths, so rename moves folders and updates links while a real delete trashes the per-note attachment folder after a short delay.
- Web/PWA downloads go through browser `fetch` and therefore require CORS on the target server. The desktop host proxy is not subject to CORS. The manifest declares `http://*` and `https://*` in `network`.

## Verification

Unit and behavior tests use a fake `ctx` and run with Node:

```bash
node --test tests/plugin.test.cjs
```

The official Morz plugin validator:

```bash
node scripts/validate-plugin.mjs .
```

The plugin was also exercised in the browser at https://app.morz.app: installation from a local folder, manifest and schema localization, command palette entries, status bar ribbon, editor context menu contribution, manual and automatic processing, remote image and SVG downloads, data URLs, inline SVG extraction, HTML `<img>` rewriting, frontmatter rewrites, failure reporting, orphan cleanup with confirmation, note rename/folder move, note delete/folder trash, and selection conversion commands.

## Credits and license

Morz native port: liuke101.

Original Obsidian plugin: [Local Images Plus](https://github.com/Sergei-Korneev/obsidian-local-images-plus) by Sergei Korneev, based on earlier work by niekcandaele and aleksey-rezvov.

MIT License. See `LICENSE`.