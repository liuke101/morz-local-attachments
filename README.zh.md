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
3. 选择本目录，然后在插件列表中启用 **本地图片 Plus**（安装后默认已启用）。

最低核心版本：Morz `0.3.21+`。

## 功能

- 下载笔记中引用的远程图片、音频、视频、PDF、压缩包等媒体，并把链接改写为本地附件。
- 支持 Markdown 图片、带链接的图片、wiki 远程嵌入 `![[https://...]]`、原始 HTML `<img src="...">`、`data:` Base64 URL 和 YAML frontmatter 中的图片值。
- 提取正文中的内联 `<svg>...</svg>` 块为 `.svg` 附件并嵌入。
- 可选“将 HTML 转换为 Markdown”：通过 `ctx.markdown.toMarkdown` 逐行转换 HTML 后再处理附件。
- 可选下载时压缩 PNG 为 JPEG/WebP，使用宿主 `ctx.images.compress`，失败时回退 Canvas。
- 可选处理已有本地 PNG 嵌入图片：压缩并按文件名模板重命名、去重后改写链接。
- 按内容去重：相同内容复用同一个附件路径。
- 文件名模板支持 `${md5}`、`${md5:N}`、`${originalname}`、`${notename}`、`${date}`、`${unique}`。
- 支持 URL 排除正则、扩展名排除、未知类型下载、最小文件大小过滤；frontmatter 的 `source` 会作为重试下载时的 Referer 回退。
- 在确认后清理当前笔记专属附件文件夹或指定工作区文件夹中的孤立附件，默认移到回收站。
- 可选随笔记重命名/移动附件文件夹，以及在删除笔记时把专属附件文件夹移到回收站。
- 文件树插件菜单：**本地化此笔记的附件**。
- 编辑器右键菜单的 **插件** 子菜单：**下载此媒体文件**，只下载点击位置附近的远程媒体链接。

所有用户可见文案均通过 `ctx.i18n.t` 和 manifest 的 `nameI18n` / `descriptionI18n` 提供中英双语。设置通过 `ctx.settings.defineSchema` 交由宿主生成分组表单，修改即时保存。

## 命令

| 命令 | 说明 |
| --- | --- |
| 本地化当前笔记的附件 | 按当前设置处理活动笔记。 |
| 本地化所有笔记的附件 | 确认后处理所有匹配的 Markdown 笔记（以及列在附件中且启用的 `.canvas` 文件）。 |
| 下载光标处的远程媒体链接 | 只下载光标所在位置或附近的远程媒体链接。 |
| 移除当前笔记附件文件夹中的孤立附件 | 清理当前笔记专属附件文件夹中未被引用的文件。 |
| 移除指定文件夹中的孤立附件… | 输入工作区文件夹路径，扫描所有笔记和画布后确认移除未引用文件。 |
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
| 使用 Markdown 链接而非 wiki 嵌入 | 关 | 生成 `![alt](<路径>)` 而非 `![[路径]]`。 |
| 压缩下载的 PNG 图片 | 关 | 按压缩类型和质量重新编码下载的 PNG。 |
| 压缩并重命名本地 PNG 附件 | 关 | 处理笔记时压缩工作区已有 PNG 嵌入并用文件名模板重命名。 |
| 压缩类型 | JPEG | `image/jpeg` 或 `image/webp`。 |
| 图片质量 | `80` | 10 到 100，映射到宿主 `ctx.images.compress` 的 0.4 到 0.98。 |
| 保存新附件的文件夹 | 工作区指定文件夹 | `inFolderBelow` 或 `nextToNoteS`。 |
| 媒体文件夹 | `_resources/${notename}` | 支持 `${notename}`、`${date}`、`${unique}`。 |
| 文件名模板 | `${md5}_MD5` | 变量：`${md5}`、`${md5:N}`、`${originalname}`、`${notename}`、`${date}`、`${unique}`。 |
| 链接中路径的写法 | 完整路径 | `fullDirPath`、`onlyRelative` 或 `baseFileName`。 |
| 日期格式 | `YYYY MM DD` | Moment 风格标记：`YYYY`、`YY`、`MMMM`、`MMM`、`MM`、`M`、`DD`、`D`、`Do`、`dddd`、`ddd`、`HH`、`H`、`hh`、`h`、`mm`、`m`、`ss`、`s`、`A`、`a`。 |
| 包含的文件类型 | `md|canvas` | 用竖线分隔的扩展名。 |
| 排除的文件夹 | 空 | 每行一个工作区文件夹路径；自动处理会跳过。 |
| URL 排除正则表达式 | 空 | 每行一个不区分大小写的正则；匹配的 URL 保持不变。 |
| 排除的扩展名 | `cnt|php|htm|html` | 不下载的扩展名，用竖线分隔。 |
| 下载未知文件类型 | 关 | 以 `.unknown` 扩展名保存无法识别类型的文件。 |
| 每个附件的下载尝试次数 | `2` | 在 URL 来源域和 frontmatter `source` 之间轮换 Referer，并额外尝试一次无头请求。 |
| 文件大小下限（KB） | `0` | 跳过更小的文件；0 表示不限制。 |
| 彻底删除文件 | 关 | 永久删除孤立文件而不是移到回收站。 |
| 随笔记移动或重命名媒体文件夹 | 关 | 仅当“笔记旁指定文件夹”、文件夹含 `${notename}` 且链接为相对路径时生效。 |
| 调试日志 | 关 | 在控制台输出诊断信息。 |

`${md5}` 使用内置纯 JS MD5 对内容头部、中部、尾部样本计算哈希，与原插件的采样方式一致；判断已有文件是否可复用时仍会做完整字节比较。

## 与原 Obsidian 插件的差异

Morz 原生 SDK 不提供 Node/Electron、任意磁盘路径访问、宿主附件文件夹配置或 Obsidian 的粘贴钩子，因此重写做了以下取舍：

- `file:///...` 链接会被跳过，因为原生插件无法读取任意本地磁盘路径；支持远程 `http(s)` 和 `data:` URL。
- 移除了“复制 Obsidian 设置”附件文件夹模式与“不创建 Obsidian 附件文件夹”。默认在 `inFolderBelow` 模式的 `_resources/${notename}` 保存；可按需选择 `nextToNoteS`。
- SDK 不暴露宿主的全局“使用 Markdown 链接”配置。默认生成 wiki 嵌入；需要 `![alt](<路径>)` 时打开“使用 Markdown 链接而非 wiki 嵌入”。
- 右键菜单使用 `ctx.ui.menu`，因此位于编辑器右键的“插件”子菜单中，不再改写全局菜单原型。
- 自动处理改为响应 `ctx.active.onChange`（用户编辑）、`ctx.vault` 创建/修改事件与防抖队列，不再使用粘贴钩子和轮询队列。
- 省略了 Obsidian 专属的“禁用额外命令”、“处理所有新附件”（从 Obsidian 默认附件文件夹搬移）和“不创建 Obsidian 附件文件夹”。
- “压缩并重命名本地 PNG 附件”和“随笔记移动或重命名媒体文件夹”默认关闭（原插件默认开启），避免安装后意外修改文件。
- 部分宿主会把笔记重命名报告为“删除旧文件 + 创建新文件”，删除时也会通过 `.trash/` 中转。插件会配对这两种事件并忽略隐藏的 `.trash` 路径：重命名时移动附件文件夹并更新链接，真正删除时延迟约 0.9 秒后将专属附件文件夹移到回收站。
- 网页版/PWA 的下载走浏览器 `fetch`，目标服务器需要允许 CORS；桌面端宿主代理不受 CORS 限制。manifest 的 `network` 声明了 `http://*` 和 `https://*`。

## 验证

行为测试使用 mock `ctx`，通过 Node 运行：

```bash
node --test tests/plugin.test.cjs
```

官方 Morz 插件校验器：

```bash
node scripts/validate-plugin.mjs .
```

插件也已在 https://app.morz.app 浏览器中实测：从本地文件夹安装、中文 manifest/设置表单、命令面板、状态栏入口、编辑器右键菜单、手动与自动处理、远程图片与 SVG 下载、data URL、内联 SVG 提取、HTML `<img>` 改写、frontmatter 改写、失败提示、孤立附件确认清理、笔记重命名/文件夹移动、笔记删除/文件夹回收站以及选区转换命令。

## 致谢与许可

Morz 原生移植：liuke101。

原 Obsidian 插件：[Local Images Plus](https://github.com/Sergei-Korneev/obsidian-local-images-plus)，作者 Sergei Korneev，基于 niekcandaele 与 aleksey-rezvov 的早期工作。

MIT 许可，详见 `LICENSE`。