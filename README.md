# Local Attachments

A native Morz SDK plugin that downloads remote media and embedded images into your local workspace, rewrites links to the saved files, and cleans up orphaned attachments.

This is a ground-up rewrite of the Obsidian plugin [Local Images Plus](https://github.com/Sergei-Korneev/obsidian-local-images-plus) for the Morz native SDK (`sdk: 1`). It uses the `ctx.*` API and reads Morz's persisted image preferences because the SDK does not expose them. It ships as `manifest.json` + `main.js` with no build step and has no Obsidian compatibility dependency.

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
3. Select this folder, then enable **Local Attachments** if it is not already enabled.

Requires Morz core `0.3.21+`.

## What it does

- Downloads remote images, audio, video, PDFs, archives, and other media referenced in notes and rewrites the links to local attachments.
- Supports Markdown images, linked images, wiki embeds (`![[https://...]]`), raw HTML `<img src="...">`, `data:` base64 URLs, and YAML frontmatter values.
- Extracts inline `<svg>...</svg>` blocks to `.svg` attachments and embeds them.
- Converts HTML lines to Markdown first (`ctx.markdown.toMarkdown`) when **Convert HTML to Markdown** is enabled.
- Uses Morz's Images and attachments settings for the attachment folder and new file names, including frontmatter folder overrides.
- Saves direct downloads byte for byte. No compression or re-encoding is applied; images fetched through the CORS proxy may be re-encoded by the proxy.
- Reuses an existing attachment when the target name and content match. Name collisions get a numeric suffix.
- Optionally collects attachments referenced from outside a note's attachment folder into that folder during manual localization. **Copy** (default) keeps the originals; **Move** removes them and updates links in other notes that reference them.
- Uses the frontmatter `source` field as a fallback HTTP `Referer` on retries. Supports URL exclude regexps, extension exclusions, unknown type downloads, and minimum file size filters.
- Removes orphaned attachments in the current note's folder, in every note's folder, or in a chosen workspace folder after confirmation. Note folders follow Morz's Images and attachments settings. A file is orphaned when no note or canvas references it. Files move to the trash by default.
- File tree menu: **Localize attachments for this note**.
- Editor context menu under **Plugins**: **Download this media file**, which downloads only the remote media link at the clicked position.

All user-visible text is bilingual English and Chinese through `ctx.i18n.t` and manifest `*I18n`. Settings use `ctx.settings.defineSchema` and the host's grouped settings form.

## Commands

| Command | Description |
| --- | --- |
| Localize attachments for the current note | Process the active note. New files go to the folder resolved from Morz's image settings. |
| Localize attachments for all notes | Confirm, then process every matching Markdown note and `.canvas` file when listed and enabled. |
| Download remote media link at cursor | Download only the remote media link at or near the cursor. |
| Remove orphaned attachments in this note's folder | Remove files in the folder resolved from Morz's Images and attachments settings. A file is an orphan when no note or canvas references it. |
| Remove orphaned attachments in all notes' folders | Resolve the attachment folder of every note from Morz's Images and attachments settings. Remove files that no note or canvas references after confirmation. |
| Remove orphaned attachments in a folder... | Ask for a workspace folder, scan all notes and canvases, then confirm removal of unreferenced files. The input defaults to the active note's folder. |
| Convert selection to URI | Replace the selection with `encObsURI`-encoded text. |
| Convert selection from HTML to Markdown | Convert the selection with `ctx.markdown.toMarkdown` and replace it. |
| Set the first heading as the note name | Rename the active note to its first Markdown heading. |

The status bar ribbon button runs **Localize attachments for the current note**.

Manual note-localizing actions (the commands above, the ribbon button, and the file tree menu) also collect attachments from other folders when **Collect attachments from other folders** is enabled. Automatic processing and **Download remote media link at cursor** never collect external attachments.

## Settings

| Setting | Default | Notes |
| --- | --- | --- |
| Show notifications | on | Notifications on manual and automatic processing. |
| Context menu: download single file | on | Adds **Download this media file** to the Plugins submenu of the editor context menu. |
| Automatic processing | on | Process notes on create, modify, and pasted or typed media links. |
| Automatic processing delay (seconds) | `1` | Debounce interval for automatic processing. |
| Process new notes automatically | on | Process newly created or synced notes. |
| Process Canvas files | on | Also localize media links in `.canvas` files when they appear in the workspace listing. |
| Process images in frontmatter | on | Localize YAML frontmatter embeds, bare media URLs, list URLs, and Markdown images. |
| Collect attachments from other folders | Copy | `off`, `copy` (keep originals), or `move` (remove originals and update links in other notes). Applies to manual note localization only. |
| Convert HTML to Markdown | off | Convert HTML lines before localizing attachments. |
| Preserve link captions and sizes | on | Keep alt text, wiki size suffixes, and Markdown titles. |
| Plain paths in frontmatter | off | Write plain paths in YAML instead of `![[embed]]` values. |
| Save source URL | Do not save | `none`, `link` (`[Source](url)` below), `text` (URL below), or `caption`. |
| Use Markdown links instead of wiki embeds | on | Generate `![alt](path)` instead of `![[path]]`. Angle brackets are added only when the path contains spaces or parentheses. |
| How to write paths in links | Relative path | Absolute path (`fullDirPath`), Relative path (`onlyRelative`), or Filename only (`baseFileName`). |
| Include file types | `md|canvas` | Pipe-separated extensions. |
| Excluded folders | empty | One workspace folder path per line. Skipped by automatic processing. |
| URL exclude regexps | empty | One case-insensitive regexp per line. Matching URLs are left untouched. |
| Excluded extensions | `cnt|php|htm|html` | Pipe-separated extensions never downloaded. |
| Download unknown file types | off | Save unknown content with the `.unknown` extension. |
| Download attempts per attachment | `2` | Rotates between the URL origin and frontmatter `source` as referer, plus one plain GET fallback. |
| Image proxy for blocked downloads | `https://images.weserv.nl/?url={url}` | Retried once when the browser blocks a download through CORS. `{url}` becomes the encoded original URL (or is appended if missing). The default proxy may re-encode images. Leave empty to disable. |
| Minimum file size (KB) | `0` | Skip smaller files. `0` disables the limit. |
| Remove files completely | off | Permanently delete orphaned files instead of moving them to trash. |
| Debug logging | off | Console diagnostics. |

## Folders and file names

Attachment folders and new file names follow Morz's **Images and attachments** settings. Change them in Morz settings, not in this plugin.

Folder mapping:

- `assets` copies to `./assets` beside the note.
- `filename-assets` copies to `./${filename}.assets` beside the note.
- `custom` uses **Image folder**. An empty value falls back to `./assets`.
- `data-uri` falls back to `./assets` because the plugin saves files instead of embedding them.

A folder template starting with `/` or `\` resolves from the workspace root. Other templates resolve from the note folder. Folder templates support `{date}`, `{date:fmt}`, `{time}`, `{time:fmt}`, `{notename}`, and `${filename}`. Date formats support `YYYY`, `YY`, `MM`, `M`, `DD`, `D`, `HH`, `H`, `mm`, `m`, `ss`, `s`, `SSS`, `SS`, and `S`.

Frontmatter folder override:

- The plugin reads `typora-copy-images-to` by default.
- Set **Frontmatter field for image folder** to use another key.
- The value `upload` is ignored and the host folder setting applies.

New file names:

- `keep` (default) keeps the source file stem. Generic names such as `image.png` become `image-YYYYMMDDHHmmss`.
- `date` adds a `YYYY-MM-DD-` prefix. Generic names use `YYYY-MM-DD-HHmmss`.
- `hash` uses the first 4 bytes of the SHA-256 digest as 8 lowercase hex characters.
- `template` uses **Image name template** with `{date}`, `{time}`, `{name}`, `{notename}`, and `{hash}`. Supported date tokens match the folder template.

Source names come from the decoded URL path basename. Data URLs and inline SVG blocks use `image.<ext>`. Invalid file name characters are replaced with `-`. The file extension comes from content detection. An existing file with the same name and identical bytes is reused.

Morz handles attachment folder sync when a note is renamed. This plugin does not move, rename, or trash folders on note rename or delete.

## Collecting external attachments

When **Collect attachments from other folders** is set to `copy` or `move`, localizing a note manually looks for local attachments referenced from outside that note's resolved attachment folder and brings them into the folder.

- **Copy** (default) writes a copy into the attachment folder and keeps the original file. Collected copies are named using Morz's **Images and attachments** **Insert file rename** setting.
- **Move** writes the file into the attachment folder using its original file name, rewrites links in other Markdown notes and `.canvas` files so they point to the new location relative to each note, and then removes the original. If another note that references a moved file is read-only, its matched sources are not removed. Frontmatter links in other notes are scanned in this rewrite pass even when **Process images in frontmatter** is off, so moved files do not break them.
- **Off** disables collection. Automatic processing and single-link downloads never collect.
- Supported references include Markdown images, linked images, wiki embeds and plain wiki links, HTML `<img>`, plain Markdown links, frontmatter embeds and Markdown images (only when **Process images in frontmatter** is on), and `.canvas` file nodes.
- Links keep their original syntax: wiki sizes and aliases, Markdown alt text and titles, HTML attributes, and the outer link of linked images are preserved. Paths follow **How to write paths in links**; Markdown paths containing spaces or parentheses are wrapped in angle brackets.
- Existing files with identical bytes are reused; name collisions get a numeric suffix such as `image (1).png`.
- References already inside the note's attachment folder are left untouched, as are hidden files, notes, canvases, unresolved links, and remote URLs.

## Differences from the Obsidian original

The Morz native SDK does not provide Node/Electron, arbitrary disk access, or Obsidian's paste hook. Morz provides image folder and naming preferences, so the rewrite uses them. The rewrite makes these changes deliberately:

- `file:///...` links are skipped because a native Morz plugin cannot read arbitrary disk paths. Remote `http(s)` and `data:` URLs are supported.
- Plugin-specific folder and naming settings are removed. New attachments follow Morz's Images and attachments settings, including the frontmatter folder field. The `data-uri` insert mode falls back to `./assets` because the plugin saves files.
- The SDK does not expose Morz's image folder or naming preferences. The plugin reads `window.morzApp.prefs`, falls back to `localStorage["morz.preferences"]`, then uses Morz's defaults.
- Obsidian's global "Use Markdown links" config is not exposed by the SDK. The plugin follows Morz's Markdown link style by default and generates `![alt](path)`, adding angle brackets only when the path contains spaces or parentheses. Turn off **Use Markdown links instead of wiki embeds** to switch to wiki embeds (`![[path]]`).
- Context menu integration uses `ctx.ui.menu` and therefore lives in the editor menu's **Plugins** submenu instead of patching a global menu prototype.
- Automatic processing reacts to `ctx.active.onChange` (user edits), `ctx.vault` create and modify events, and debounced processing instead of a paste event and interval queue.
- Obsidian's "Disable additional commands", "Process all new attachments" (moving files out of Obsidian's default attachment folder), and "Do not create Obsidian folder" options are omitted.
- PNG compression and local PNG renaming are removed. Direct downloads are saved byte for byte; proxied images may be re-encoded by the proxy. Morz's own image optimization applies to images inserted in the editor.
- Attachment folder sync on note rename is handled by Morz. The plugin does not track note rename or delete events for folders.
- Web/PWA downloads go through browser `fetch` and therefore require CORS on the target server. When a fetch fails with a network/CORS error and **Image proxy for blocked downloads** is non-empty, the plugin retries once through that URL template. Normal HTTP errors such as 403 do not use the proxy. Leave the setting empty to disable the fallback. The desktop host proxy is not subject to CORS. The manifest declares `http://*` and `https://*` in `network`.

## Verification

Unit and behavior tests use a fake `ctx` and run with Node:

```bash
node --test tests/plugin.test.cjs
```

The official Morz plugin validator:

```bash
node scripts/validate-plugin.mjs .
```

The plugin was also exercised in the browser at https://app.morz.app: installation from a local folder, manifest and schema localization, command palette entries, status bar ribbon, editor context menu contribution, manual and automatic processing, remote image and SVG downloads, data URLs, inline SVG extraction, HTML `<img>` rewriting, frontmatter rewrites, failure reporting, orphan cleanup with confirmation, and selection conversion commands. Host folder and naming resolution is covered by the behavior tests above.

## Credits and license

Morz native port: liuke101.

Original Obsidian plugin: [Local Images Plus](https://github.com/Sergei-Korneev/obsidian-local-images-plus) by Sergei Korneev, based on earlier work by niekcandaele and aleksey-rezvov.

MIT License. See `LICENSE`.