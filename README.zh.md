# 本地附件

一个 Morz 原生 SDK 插件：把笔记中的远程媒体和内嵌图片下载到本地工作区，自动改写链接，并清理孤立附件。

## 安装

插件目录包含：

```text
morz-local-attachments/
├── manifest.json
├── main.js
├── icon.svg
├── README.md
└── README.zh.md
```

1. 打开 Morz 桌面端或网页版（https://app.morz.app）的 **设置 → 插件**。
2. 打开 **更多插件操作** 菜单，选择 **从本地文件夹安装…**。
3. 选择本目录，然后在插件列表中启用 **本地附件**（安装后默认已启用）。

最低核心版本：Morz `0.3.21+`。

## 功能

- 下载笔记中引用的远程图片、音频、视频、PDF、压缩包等媒体，并把链接改写为本地附件。
- 支持 Markdown 图片、带链接的图片、wiki 远程嵌入 `![[https://...]]`、原始 HTML `<img src="...">`、`data:` Base64 URL 和 YAML frontmatter 中的图片值。
- 提取正文中的内联 `<svg>...</svg>` 块为 `.svg` 附件并嵌入。
- 可选“将 HTML 转换为 Markdown”：通过 `ctx.markdown.toMarkdown` 逐行转换 HTML 后再处理附件。
- 新附件的文件夹和文件名遵循 Morz 的“图片与附件”设置，并支持 frontmatter 图片目录字段覆盖。
- 直连下载内容按原始字节保存，不做压缩或重新编码；通过跨域中转下载的图片可能被中转服务重新编码。
- 目标文件名和内容都相同时复用已有附件。名称冲突时添加数字后缀。
- 支持 URL 排除正则、扩展名排除、未知类型下载、最小文件大小过滤。frontmatter 的 `source` 会作为重试下载时的 Referer 回退。
- 在确认后清理当前笔记的附件文件夹、所有笔记的附件文件夹或指定工作区文件夹中的孤立附件。笔记附件文件夹按 Morz“图片与附件”设置解析。未被任何笔记或画布引用的文件视为孤立附件，默认移到回收站。
- 文件树插件菜单：**本地化此笔记的附件**。
- 编辑器右键菜单的 **插件** 子菜单：**下载此媒体文件**，只下载点击位置附近的远程媒体链接。

所有用户可见文案均通过 `ctx.i18n.t` 和 manifest 的 `nameI18n` / `descriptionI18n` 提供中英双语。设置通过 `ctx.settings.defineSchema` 交由宿主生成分组表单，修改即时保存。

## 命令

| 命令 | 说明 |
| --- | --- |
| 本地化当前笔记的附件 | 处理活动笔记。新文件保存到由 Morz 图片设置解析出的文件夹。 |
| 本地化所有笔记的附件 | 确认后处理所有匹配的 Markdown 笔记，以及列在附件中且启用的 `.canvas` 文件。 |
| 下载光标处的远程媒体链接 | 只下载光标所在位置或附近的远程媒体链接。 |
| 移除当前笔记附件文件夹中的孤立附件 | 清理 Morz“图片与附件”设置解析出的当前笔记附件文件夹。未被任何笔记或画布引用的文件才会被移除。 |
| 移除所有笔记附件文件夹中的孤立附件 | 按 Morz“图片与附件”设置解析每篇笔记的附件文件夹。确认后移除其中未被任何笔记或画布引用的文件。 |
| 移除指定文件夹中的孤立附件… | 输入工作区文件夹路径，扫描所有笔记和画布后确认移除未引用文件。输入框默认填入活动笔记的附件文件夹。 |
| 将选区转换为 URI | 用 `encObsURI` 编码后的文本替换选区。 |
| 将选区从 HTML 转换为 Markdown | 用 `ctx.markdown.toMarkdown` 转换选区并替换。 |
| 将第一个标题设为笔记名称 | 用笔记中的第一个 Markdown 标题重命名当前笔记。 |

状态栏的插件图标按钮等同于 **本地化当前笔记的附件**。

## 设置

| 设置项 | 默认值 | 说明 |
| --- | --- | --- |
| 显示通知 | 开 | 手动和自动处理完成时显示通知。 |
| 右键菜单：下载单个文件 | 开 | 在编辑器右键菜单的“插件”子菜单加入“下载此媒体文件”。 |
| 自动处理 | 开 | 创建、修改或粘贴/输入媒体链接时自动处理笔记。 |
| 自动处理延迟（秒） | `1` | 自动处理的防抖间隔。 |
| 自动处理新建笔记 | 开 | 新建或同步出现的笔记自动处理。 |
| 处理 Canvas 文件 | 开 | 工作区列表中可见 `.canvas` 文件时也本地化其中媒体链接。 |
| 处理 frontmatter 中的图片 | 开 | 处理 YAML frontmatter 的嵌入、裸媒体 URL、列表 URL 和 Markdown 图片。 |
| 将 HTML 转换为 Markdown | 关 | 处理附件前先转换 HTML 行。 |
| 保留链接标题与尺寸 | 开 | 保留替代文本、wiki 尺寸后缀和 Markdown 标题。 |
| frontmatter 中使用纯路径 | 关 | 在 YAML 中写纯路径而不是 `![[嵌入]]`。 |
| 保存来源 URL | 不保存 | `none`、`link`（下方 `[Source](url)`）、`text`（下方 URL）或 `caption`（作为标题）。 |
| 使用 Markdown 链接而非 wiki 嵌入 | 开 | 生成 `![alt](路径)` 而非 `![[路径]]`。仅当路径包含空格或括号时使用尖括号。 |
| 链接中路径的写法 | 相对路径 | 绝对路径（`fullDirPath`）、相对路径（`onlyRelative`）或仅文件名（`baseFileName`）。 |
| 包含的文件类型 | `md|canvas` | 用竖线分隔的扩展名。 |
| 排除的文件夹 | 空 | 每行一个工作区文件夹路径。自动处理会跳过。 |
| URL 排除正则表达式 | 空 | 每行一个不区分大小写的正则。匹配的 URL 保持不变。 |
| 排除的扩展名 | `cnt|php|htm|html` | 不下载的扩展名，用竖线分隔。 |
| 下载未知文件类型 | 关 | 以 `.unknown` 扩展名保存无法识别类型的文件。 |
| 每个附件的下载尝试次数 | `2` | 在 URL 来源域和 frontmatter `source` 之间轮换 Referer，并额外尝试一次无头请求。 |
| 跨域下载中转 | `https://images.weserv.nl/?url={url}` | 浏览器因 CORS 阻止下载时重试一次。`{url}` 会替换为编码后的原始 URL（缺失时附加在末尾）。默认服务可能重新编码图片。留空可禁用。 |
| 文件大小下限（KB） | `0` | 跳过更小的文件。0 表示不限制。 |
| 彻底删除文件 | 关 | 永久删除孤立文件而不是移到回收站。 |
| 调试日志 | 关 | 在控制台输出诊断信息。 |

## 文件夹与文件名

新附件的文件夹和文件名遵循 Morz 的“图片与附件”设置。请在 Morz 设置中修改，本插件不再提供这些选项。

文件夹映射：

- `assets` 保存到笔记旁的 `./assets`。
- `filename-assets` 保存到笔记旁的 `./${filename}.assets`。
- `custom` 使用“图片文件夹”设置。留空时回退到 `./assets`。
- `data-uri` 回退到 `./assets`，因为插件会把文件写入工作区而不是内嵌到文档。

模板以 `/` 或 `\` 开头时从工作区根目录解析。其他模板从笔记所在目录解析。文件夹模板支持 `{date}`、`{date:fmt}`、`{time}`、`{time:fmt}`、`{notename}` 和 `${filename}`。日期格式支持 `YYYY`、`YY`、`MM`、`M`、`DD`、`D`、`HH`、`H`、`mm`、`m`、`ss`、`s`、`SSS`、`SS` 和 `S`。

Frontmatter 文件夹覆盖：

- 插件默认读取 `typora-copy-images-to`。
- 在“图片目录字段”中填写其他字段名后，改用该字段。
- 值为 `upload` 时忽略覆盖，使用宿主文件夹设置。

新文件名：

- `keep`（默认）保留源文件名主干。`image.png` 这类通用名称会变为 `image-YYYYMMDDHHmmss`。
- `date` 添加 `YYYY-MM-DD-` 前缀。通用名称使用 `YYYY-MM-DD-HHmmss`。
- `hash` 使用 SHA-256 摘要前 4 字节，输出 8 位小写十六进制字符。
- `template` 使用“图片命名模板”，支持 `{date}`、`{time}`、`{name}`、`{notename}` 和 `{hash}`。日期标记与文件夹模板一致。

源名称取自解码后的 URL 路径文件名。data URL 和内联 SVG 使用 `image.<ext>`。非法文件名字符会替换为 `-`。文件扩展名由内容检测决定。已有附件名称和字节都相同时直接复用。

笔记重命名时的附件文件夹同步由 Morz 处理。本插件在笔记重命名或删除时不会移动、重命名或回收附件文件夹。

## 与原 Obsidian 插件的差异

Morz 原生 SDK 不提供 Node/Electron、任意磁盘路径访问或 Obsidian 的粘贴钩子。Morz 提供图片文件夹和命名设置，因此重写直接使用宿主设置。重写做了以下取舍：

- `file:///...` 链接会被跳过，因为原生插件无法读取任意本地磁盘路径。支持远程 `http(s)` 和 `data:` URL。
- 移除插件自带的文件夹和命名设置。新附件遵循 Morz 的“图片与附件”设置，包括 frontmatter 图片目录字段。`data-uri` 插入模式回退到 `./assets`，因为插件会把文件写入工作区。
- SDK 不暴露 Morz 的图片文件夹和命名设置。插件读取 `window.morzApp.prefs`，再回退到 `localStorage["morz.preferences"]`，两者都不可用时使用 Morz 默认值。
- SDK 不暴露宿主的全局“使用 Markdown 链接”配置。插件默认沿用 Morz 的 Markdown 链接样式，生成 `![alt](路径)`，仅当路径包含空格或括号时使用尖括号。需要 wiki 嵌入（`![[路径]]`）时关闭“使用 Markdown 链接而非 wiki 嵌入”。
- 右键菜单使用 `ctx.ui.menu`，因此位于编辑器右键的“插件”子菜单中，不再改写全局菜单原型。
- 自动处理改为响应 `ctx.active.onChange`（用户编辑）、`ctx.vault` 创建/修改事件与防抖队列，不再使用粘贴钩子和轮询队列。
- 省略了 Obsidian 专属的“禁用额外命令”、“处理所有新附件”（从 Obsidian 默认附件文件夹搬移）和“不创建 Obsidian 附件文件夹”。
- 移除 PNG 压缩和本地 PNG 重命名。直连下载内容按原始字节保存；经中转下载的图片可能被重新编码。Morz 自带的图片优化适用于在编辑器中插入的图片。
- 笔记重命名时的附件文件夹同步由 Morz 处理。插件不再跟踪笔记重命名或删除事件来移动附件文件夹。
- 网页版/PWA 的下载走浏览器 `fetch`，目标服务器需要允许 CORS。fetch 因网络/CORS 错误失败且“跨域下载中转”非空时，插件会通过该 URL 模板重试一次。403 等普通 HTTP 错误不会触发中转。将设置留空即可禁用回退。桌面端宿主代理不受 CORS 限制。manifest 的 `network` 声明了 `http://*` 和 `https://*`。

## 验证

行为测试使用 mock `ctx`，通过 Node 运行：

```bash
node --test tests/plugin.test.cjs
```

官方 Morz 插件校验器：

```bash
node scripts/validate-plugin.mjs .
```

插件也已在 https://app.morz.app 浏览器中实测：从本地文件夹安装、中文 manifest/设置表单、命令面板、状态栏入口、编辑器右键菜单、手动与自动处理、远程图片与 SVG 下载、data URL、内联 SVG 提取、HTML `<img>` 改写、frontmatter 改写、失败提示、孤立附件确认清理以及选区转换命令。宿主文件夹与命名解析由上述行为测试覆盖。

## 致谢与许可

Morz 原生移植：liuke101。

原 Obsidian 插件：[Local Images Plus](https://github.com/Sergei-Korneev/obsidian-local-images-plus)，作者 Sergei Korneev，基于 niekcandaele 与 aleksey-rezvov 的早期工作。

MIT 许可，详见 `LICENSE`。