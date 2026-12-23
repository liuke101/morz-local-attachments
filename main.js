// Local Images Plus - native Morz SDK plugin.
// Single CommonJS file: pure helpers first, then a thin activate(ctx) shell.
// No imports, no Node APIs, no host internals.

const APP_NAME = "Local Images Plus";
const SAMPLE_CHUNK = 15000;
const MAX_COMPARE_BYTES = 100 * 1024 * 1024;
const TIME_DIFF = 500;

const MEDIA_EXTENSIONS =
  "png|jpe?g|gif|webp|svg|avif|bmp|tiff?|ico|pdf|epub|mp3|mp4|m4a|ogg|wav|webm|mov|docx?|xlsx?|pptx?|zip";

const DEFAULT_SETTINGS = Object.freeze({
  showNotifications: true,
  contextMenuDownload: true,
  realTimeUpdate: true,
  realTimeUpdateInterval: 1,
  processCreated: true,
  processFrontmatter: true,
  useCaptions: true,
  plainFmPaths: false,
  saveSourceUrl: "none",
  convertHtmlToMd: false,
  tryCount: 2,
  filesizeLimit: 0,
  ignoredExt: "cnt|php|htm|html",
  downUnknown: false,
  PngToJpeg: false,
  PngToJpegLocal: false,
  ImgCompressionType: "image/jpeg",
  JpegQuality: 80,
  ExcludedFoldersList: "",
  FileNameTemplate: "${md5}_MD5",
  useMarkdownLinkFormat: false,
  pathInTags: "fullDirPath",
  saveAttE: "inFolderBelow",
  mediaRootDir: "_resources/${notename}",
  DateFormat: "YYYY MM DD",
  removeMediaFolder: false,
  removeOrphansCompl: false,
  processCanvas: true,
  includeps: "md|canvas",
  UrlExcludeRegexps: "",
  debug: false,
});

const SAVE_SOURCE_URL_VALUES = ["none", "link", "text", "caption"];
const COMPRESSION_TYPES = ["image/jpeg", "image/webp"];
const PATH_IN_TAGS_VALUES = ["fullDirPath", "onlyRelative", "baseFileName"];
const SAVE_ATT_VALUES = ["inFolderBelow", "nextToNoteS"];

let DEBUG_ENABLED = false;

function debugLog(...args) {
  if (DEBUG_ENABLED) {
    try {
      console.log("[local-images-plus]", ...args);
    } catch (_error) {
      // logging must never break processing
    }
  }
}

function normalizeSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const bool = (key) =>
    typeof src[key] === "boolean" ? src[key] : DEFAULT_SETTINGS[key];
  const int = (key, min, max) => {
    const value = Number(src[key]);
    if (!Number.isFinite(value)) return DEFAULT_SETTINGS[key];
    return Math.min(max, Math.max(min, Math.trunc(value)));
  };
  const str = (key) =>
    typeof src[key] === "string" ? src[key] : DEFAULT_SETTINGS[key];
  const oneOf = (key, allowed) =>
    typeof src[key] === "string" && allowed.indexOf(src[key]) !== -1
      ? src[key]
      : DEFAULT_SETTINGS[key];

  let fileNameTemplate = str("FileNameTemplate");
  if (
    typeof src.FileNameTemplate !== "string" &&
    typeof src.useMD5ForNewAtt === "boolean"
  ) {
    fileNameTemplate = src.useMD5ForNewAtt ? "${md5}_MD5" : "${originalname}";
  }

  let saveAttE = oneOf("saveAttE", SAVE_ATT_VALUES);
  if (src.saveAttE === "obsFolder") saveAttE = "inFolderBelow";

  return {
    showNotifications: bool("showNotifications"),
    contextMenuDownload: bool("contextMenuDownload"),
    realTimeUpdate: bool("realTimeUpdate"),
    realTimeUpdateInterval: int("realTimeUpdateInterval", 1, 3600),
    processCreated: bool("processCreated"),
    processFrontmatter: bool("processFrontmatter"),
    useCaptions: bool("useCaptions"),
    plainFmPaths: bool("plainFmPaths"),
    saveSourceUrl: oneOf("saveSourceUrl", SAVE_SOURCE_URL_VALUES),
    convertHtmlToMd: bool("convertHtmlToMd"),
    tryCount: int("tryCount", 1, 6),
    filesizeLimit: Math.max(0, Number.isFinite(Number(src.filesizeLimit)) ? Math.trunc(Number(src.filesizeLimit)) : DEFAULT_SETTINGS.filesizeLimit),
    ignoredExt: str("ignoredExt"),
    downUnknown: bool("downUnknown"),
    PngToJpeg: bool("PngToJpeg"),
    PngToJpegLocal: bool("PngToJpegLocal"),
    ImgCompressionType: oneOf("ImgCompressionType", COMPRESSION_TYPES),
    JpegQuality: int("JpegQuality", 10, 100),
    ExcludedFoldersList: str("ExcludedFoldersList"),
    FileNameTemplate: fileNameTemplate,
    useMarkdownLinkFormat: bool("useMarkdownLinkFormat"),
    pathInTags: oneOf("pathInTags", PATH_IN_TAGS_VALUES),
    saveAttE,
    mediaRootDir: str("mediaRootDir"),
    DateFormat: str("DateFormat"),
    removeMediaFolder: bool("removeMediaFolder"),
    removeOrphansCompl: bool("removeOrphansCompl"),
    processCanvas: bool("processCanvas"),
    includeps: str("includeps"),
    UrlExcludeRegexps: str("UrlExcludeRegexps"),
    debug: bool("debug"),
  };
}

// ---------------------------------------------------------------------------
// Small text and path helpers (no Node path module)
// ---------------------------------------------------------------------------

function trimAny(str, chars) {
  const value = String(str == null ? "" : str);
  let start = 0;
  let end = value.length;
  while (start < end && chars.indexOf(value[start]) >= 0) start++;
  while (end > start && chars.indexOf(value[end - 1]) >= 0) end--;
  return start > 0 || end < value.length ? value.slice(start, end) : value;
}

function CtagsBrcks(str) {
  return trimAny(str, [")", "(", "]", "[", " "]);
}

function cFileName(name, sep = " ") {
  return String(name == null ? "" : name).replace(
    /(\)|\(|"|'|#|\]|\[|:|\>|\<|\*|\||\/|\\)/g,
    sep
  );
}

function normalizePath(p) {
  return String(p == null ? "" : p).replace(/\\/g, "/");
}

function cleanRelPath(p) {
  const parts = normalizePath(p).split("/");
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part || part === ".") continue;
    if (part === "..") {
      if (out.length > 0) out.pop();
      continue;
    }
    out.push(part);
  }
  return out.join("/");
}

function joinPath(...parts) {
  return cleanRelPath(parts.filter((p) => p !== undefined && p !== null && p !== "").join("/"));
}

function basename(p) {
  const norm = normalizePath(p).replace(/\/+$/, "");
  const idx = norm.lastIndexOf("/");
  return idx === -1 ? norm : norm.slice(idx + 1);
}

function dirname(p) {
  const norm = normalizePath(p).replace(/\/+$/, "");
  const idx = norm.lastIndexOf("/");
  return idx === -1 ? "" : norm.slice(0, idx);
}

function extname(p) {
  const base = basename(p);
  const idx = base.lastIndexOf(".");
  if (idx <= 0) return "";
  return base.slice(idx);
}

function stem(p) {
  const base = basename(p);
  const ext = extname(base);
  return ext ? base.slice(0, base.length - ext.length) : base;
}

function relativePath(fromDir, targetPath) {
  const fromParts = cleanRelPath(fromDir).split("/").filter(Boolean);
  const targetParts = cleanRelPath(targetPath).split("/").filter(Boolean);
  let common = 0;
  while (
    common < fromParts.length &&
    common < targetParts.length &&
    fromParts[common] === targetParts[common]
  ) {
    common++;
  }
  const up = [];
  for (let i = common; i < fromParts.length; i++) up.push("..");
  return up.concat(targetParts.slice(common)).join("/");
}

function encObsURI(value) {
  return String(value == null ? "" : value).replace(
    /[\\\x00\x08\x0B\x0C\x0E-\x1F ]/g,
    (ch) => encodeURIComponent(ch)
  );
}

function trimTags(link) {
  return String(link == null ? "" : link).split(/[#?&\s]+/)[0];
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeRemoteUrl(link) {
  const value = String(link == null ? "" : link).trim();
  try {
    return new URL(value).href;
  } catch (_error) {
    try {
      return decodeURI(value);
    } catch (_error2) {
      return value;
    }
  }
}

function isHttpUrl(link) {
  return /^https?:\/\//i.test(String(link == null ? "" : link).trim());
}

function isDataUrl(link) {
  return /^data:/i.test(String(link == null ? "" : link).trim());
}

function isFileUrl(link) {
  return /^file:/i.test(String(link == null ? "" : link).trim());
}

function isCanvasPath(p) {
  return /\.canvas$/i.test(String(p == null ? "" : p));
}

function isHiddenPath(p) {
  const parts = cleanRelPath(String(p == null ? "" : p)).split("/");
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].startsWith(".")) return true;
  }
  return false;
}

function isMarkdownPath(p) {
  return /\.md$/i.test(String(p == null ? "" : p));
}

function isLikelyUrl(link) {
  const value = String(link == null ? "" : link).trim();
  if (isHttpUrl(value) || isDataUrl(value) || isFileUrl(value)) return true;
  try {
    const parsed = new URL(value);
    return Boolean(parsed);
  } catch (_error) {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Date formatting for ${date} (moment-style tokens without a dependency)
// ---------------------------------------------------------------------------

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const MONTH_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const DAY_NAMES = [
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
];
const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function ordinal(n) {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return n + "th";
  const mod10 = n % 10;
  if (mod10 === 1) return n + "st";
  if (mod10 === 2) return n + "nd";
  if (mod10 === 3) return n + "rd";
  return n + "th";
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function formatDate(date, format) {
  const d = date instanceof Date ? date : new Date();
  const fmt = String(format == null ? "" : format);
  const hours = d.getHours();
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  const tokens = {
    YYYY: String(d.getFullYear()),
    YY: String(d.getFullYear()).slice(-2),
    MMMM: MONTH_NAMES[d.getMonth()],
    MMM: MONTH_SHORT[d.getMonth()],
    MM: pad2(d.getMonth() + 1),
    M: String(d.getMonth() + 1),
    DD: pad2(d.getDate()),
    Do: ordinal(d.getDate()),
    D: String(d.getDate()),
    dddd: DAY_NAMES[d.getDay()],
    ddd: DAY_SHORT[d.getDay()],
    dd: DAY_SHORT[d.getDay()].slice(0, 2),
    d: String(d.getDay()),
    HH: pad2(hours),
    H: String(hours),
    hh: pad2(h12),
    h: String(h12),
    mm: pad2(d.getMinutes()),
    m: String(d.getMinutes()),
    ss: pad2(d.getSeconds()),
    s: String(d.getSeconds()),
    A: hours < 12 ? "AM" : "PM",
    a: hours < 12 ? "am" : "pm",
  };
  return fmt.replace(
    /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|Do|D|dddd|ddd|dd|d|HH|H|hh|h|mm|m|ss|s|A|a/g,
    (match, literal) => (literal !== undefined ? literal : tokens[match])
  );
}

// ---------------------------------------------------------------------------
// MD5 (pure JS) and binary helpers
// ---------------------------------------------------------------------------

const MD5_SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const MD5_K = new Int32Array(64);
for (let i = 0; i < 64; i++) {
  MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
}

function utf8Bytes(str) {
  if (typeof TextEncoder === "function") return new TextEncoder().encode(str);
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code < 0x80) out.push(code);
    else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(out);
}

function md5Bytes(bytes) {
  const len = bytes.length;
  const pad = (64 - ((len + 9) % 64)) % 64;
  const total = len + 9 + pad;
  const buf = new Uint8Array(total);
  buf.set(bytes);
  buf[len] = 0x80;
  const view = new DataView(buf.buffer);
  const bitLo = (len * 8) >>> 0;
  const bitHi = Math.floor((len * 8) / 4294967296) >>> 0;
  view.setUint32(total - 8, bitLo, true);
  view.setUint32(total - 4, bitHi, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let off = 0; off < total; off += 64) {
    const m = new Int32Array(16);
    for (let i = 0; i < 16; i++) m[i] = view.getInt32(off + i * 4, true);
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i++) {
      let f;
      let g;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const sum = (f + a + MD5_K[i] + m[g]) | 0;
      a = d;
      d = c;
      c = b;
      const shift = MD5_SHIFTS[i];
      b = (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0;
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }

  const words = [a0, b0, c0, d0];
  let out = "";
  for (let w = 0; w < words.length; w++) {
    const value = words[w];
    for (let i = 0; i < 4; i++) {
      out += ((value >>> (i * 8)) & 0xff).toString(16).padStart(2, "0");
    }
  }
  return out;
}

function md5String(str) {
  return md5Bytes(utf8Bytes(str));
}

function extractSamples(bytes, chunk = SAMPLE_CHUNK) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const mid = Math.round(data.byteLength / 2);
  return [
    data.slice(0, chunk),
    data.slice(mid, mid + chunk),
    data.slice(Math.max(0, data.byteLength - chunk)),
  ];
}

function md5Signature(samples) {
  try {
    const decoder = new TextDecoder("utf-8");
    const joined = samples.map((sample) => decoder.decode(sample)).join(",");
    return md5String(joined);
  } catch (_error) {
    return null;
  }
}

function bytesToArrayBuffer(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function bytesEqual(a, b) {
  if (!a || !b || a.byteLength !== b.byteLength) return false;
  const ua = a instanceof Uint8Array ? a : new Uint8Array(a);
  const ub = b instanceof Uint8Array ? b : new Uint8Array(b);
  for (let i = 0; i < ua.length; i++) {
    if (ua[i] !== ub[i]) return false;
  }
  return true;
}

function base64ToBytes(data) {
  try {
    const base64 = String(data == null ? "" : data).replace(/\s+/g, "");
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch (_error) {
    return null;
  }
}

function decodeDataUrl(link) {
  const value = String(link == null ? "" : link);
  const comma = value.indexOf(",");
  if (comma < 0) return null;
  const meta = value.slice(5, comma);
  const payload = value.slice(comma + 1);
  const parts = meta.split(";");
  const mime = (parts[0] || "application/octet-stream").trim().toLowerCase();
  const isBase64 = parts.slice(1).some((part) => part.toLowerCase() === "base64");
  let bytes = null;
  if (isBase64) {
    bytes = base64ToBytes(payload);
  } else {
    try {
      const decoded = decodeURIComponent(payload);
      bytes = utf8Bytes(decoded);
    } catch (_error) {
      bytes = null;
    }
  }
  if (!bytes) return null;
  return { bytes, mime };
}

// ---------------------------------------------------------------------------
// File type detection by content signature (replaces file-type + is-svg)
// ---------------------------------------------------------------------------

function asciiAt(bytes, offset, text) {
  if (bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function isSvgBytes(bytes) {
  try {
    const decoder = new TextDecoder("utf-8");
    const head = decoder.decode(bytes.slice(0, 4096)).trimStart();
    const stripped = head
      .replace(/^\uFEFF/, "")
      .replace(/^<\?xml[\s\S]*?\?>\s*/i, "")
      .replace(/^(?:<!--[\s\S]*?-->\s*)*/i, "")
      .replace(/^<!DOCTYPE[^>]*>\s*/i, "");
    return /^<svg[\s>/]/i.test(stripped);
  } catch (_error) {
    return false;
  }
}

function detectExtFromBytes(bytes) {
  if (!bytes || bytes.length === 0) return "unknown";
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (asciiAt(bytes, 0, "GIF87a") || asciiAt(bytes, 0, "GIF89a")) return "gif";
  if (bytes.length >= 12 && asciiAt(bytes, 0, "RIFF") && asciiAt(bytes, 8, "WEBP")) return "webp";
  if (bytes.length >= 12 && asciiAt(bytes, 0, "RIFF") && asciiAt(bytes, 8, "WAVE")) return "wav";
  if (asciiAt(bytes, 0, "BM")) return "bmp";
  if (bytes.length >= 4 && ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) || (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a))) return "tif";
  if (bytes.length >= 4 && bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01 && bytes[3] === 0x00) return "ico";
  if (asciiAt(bytes, 0, "%PDF-")) return "pdf";
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)) return "zip";
  if (bytes.length >= 3 && bytes[0] === 0x1f && bytes[1] === 0x8b && bytes[2] === 0x08) return "gz";
  if (asciiAt(bytes, 0, "OggS")) return "ogg";
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "webm";
  if (bytes.length >= 12 && asciiAt(bytes, 4, "ftyp")) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
    if (brand === "avif" || brand === "avis") return "avif";
    if (brand === "heic" || brand === "heix" || brand === "hevc" || brand === "mif1") return "heic";
    if (brand === "qt  ") return "mov";
    if (brand.startsWith("m4a")) return "m4a";
    return "mp4";
  }
  if (asciiAt(bytes, 0, "ID3")) return "mp3";
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return "mp3";
  const bodyExt = isSvgBytes(bytes) ? "svg" : null;
  if (bodyExt) return bodyExt;
  return "unknown";
}

function extFromMime(mime) {
  const value = String(mime || "").toLowerCase().split(";")[0].trim();
  const map = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/svg+xml": "svg",
    "image/bmp": "bmp",
    "image/tiff": "tif",
    "image/x-icon": "ico",
    "image/vnd.microsoft.icon": "ico",
    "image/avif": "avif",
    "image/heic": "heic",
    "application/pdf": "pdf",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/ogg": "ogg",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
  };
  return map[value] || "";
}

function mimeFromExt(ext) {
  const value = String(ext || "").toLowerCase().replace(/^\./, "");
  const map = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    svg: "image/svg+xml",
    bmp: "image/bmp",
    tif: "image/tiff",
    tiff: "image/tiff",
    ico: "image/x-icon",
    avif: "image/avif",
    heic: "image/heic",
    pdf: "application/pdf",
    epub: "application/epub+zip",
    mp3: "audio/mpeg",
    mp4: "video/mp4",
    m4a: "audio/mp4",
    ogg: "audio/ogg",
    wav: "audio/wav",
    webm: "video/webm",
    mov: "video/quicktime",
    zip: "application/zip",
  };
  return map[value] || "application/octet-stream";
}

function getFileExt(bytes, linkOrName) {
  const hintRaw = String(linkOrName == null ? "" : linkOrName);
  const hintExtMatch = hintRaw.match(/\.([A-Za-z0-9]{1,8})(?:[?#].*)?$/);
  const hintExt = hintExtMatch ? hintExtMatch[1].toLowerCase() : "";
  let detected = detectExtFromBytes(bytes);
  if (detected === "zip") {
    if (["docx", "xlsx", "pptx", "epub", "zip", "odt", "ods", "odp"].indexOf(hintExt) !== -1) {
      detected = hintExt;
    }
  } else if (detected === "mp4") {
    if (["mp4", "m4a", "mov", "avif", "heic", "heif", "3gp"].indexOf(hintExt) !== -1) {
      detected = hintExt;
    }
  } else if (detected === "unknown" && hintExt) {
    detected = hintExt;
  }
  if (detected && detected !== "unknown" && detected.length <= 5) return detected;
  if (hintExt && hintExt.length <= 5) return hintExt;
  return "unknown";
}

// ---------------------------------------------------------------------------
// Name templates and unique file resolution
// ---------------------------------------------------------------------------

const NAME_TEMPLATE_PATTERN = /\$\{(\w+)(?::(\d+))?\}/g;

function renderNameTemplate(template, ctxVars, kind = "file") {
  const values = ctxVars || {};
  let rendered = String(template == null ? "" : template).replace(
    NAME_TEMPLATE_PATTERN,
    (match, name, lenStr) => {
      const value = values[name];
      if (value === undefined || value === null) return match;
      const text = String(value);
      if (lenStr !== undefined) {
        const len = parseInt(lenStr, 10);
        return len > 0 ? text.slice(0, len) : text;
      }
      return text;
    }
  );
  if (kind !== "file") return rendered;

  rendered = cFileName(rendered.replace(/[/\\?]+/g, " "));
  rendered = rendered.replace(/\s+/g, " ").trim();
  if (rendered.length > 200) {
    rendered = rendered.slice(0, 200).replace(/[.\s]+$/, "");
  }
  rendered = rendered.replace(/^[.\s]+/, "").replace(/[.\s]+$/, "");
  if (!rendered) rendered = values.md5 ? String(values.md5) : "";
  if (!rendered) rendered = "image";
  return rendered;
}

// ---------------------------------------------------------------------------
// Replacement tag builder (same rules as the original plugin)
// ---------------------------------------------------------------------------

function buildImageTag(opts) {
  let caption = opts.caption || "";
  let imageTag = "";
  const isFmValue =
    opts.keypart !== undefined && opts.keypart !== null && opts.keypart !== "";

  if (opts.saveSourceUrl === "caption" && opts.sourceUrl) {
    caption = opts.sourceUrl;
  }

  if (isFmValue && opts.plainFmPaths) {
    imageTag = opts.pathWiki;
  } else if (!opts.useMd) {
    if (!opts.useCaptions) {
      caption = "";
    } else if (opts.attSize) {
      caption = "|" + opts.attSize;
    } else {
      if (!caption) caption = opts.anchor || "";
      caption = caption.length ? "|" + caption : "";
    }
    imageTag = `![[${opts.pathWiki}${caption}]]`;
  } else {
    if (!opts.useCaptions || !caption.length) {
      caption = "";
    } else {
      let cap = caption;
      if (!/^(["']).*\1$/.test(cap)) cap = '"' + cap.replace(/"/g, '\\"') + '"';
      caption = " " + cap;
    }
    const mdLink = opts.useMarkdownLinkFormat
      ? `<${opts.pathMdAngle}>`
      : opts.pathMd;
    imageTag = `![${opts.anchor}](${mdLink}${caption})`;
  }

  const bareImageTag = imageTag;

  if (isFmValue) {
    const quote = opts.q1 || opts.q2 || '"';
    imageTag = opts.keypart + quote + imageTag + quote;
  }

  if (!isFmValue && opts.saveSourceUrl && opts.saveSourceUrl !== "none" && opts.sourceUrl) {
    if (opts.saveSourceUrl === "link") {
      imageTag += `\n[Source](${opts.sourceUrl})`;
    } else if (opts.saveSourceUrl === "text") {
      imageTag += `\n${opts.sourceUrl}`;
    }
  }

  return { imageTag, bareImageTag };
}

function getRDir(notePath, settings, fileName) {
  const noteDir = dirname(notePath);
  const base = basename(fileName);
  const normalized = normalizePath(fileName);
  let pathWiki = "";
  let pathMd = "";
  let pathMdAngle = "";

  switch (settings.pathInTags) {
    case "baseFileName":
      pathWiki = pathMd = pathMdAngle = base;
      break;
    case "onlyRelative": {
      const rel = relativePath(noteDir, normalized);
      pathWiki = rel;
      pathMd = encodeURI(rel);
      pathMdAngle = rel;
      break;
    }
    case "fullDirPath":
    default:
      pathWiki = normalized;
      pathMd = encodeURI(normalized);
      pathMdAngle = normalized;
      break;
  }
  return { pathWiki, pathMd, pathMdAngle };
}

function attachmentDirForNote(mediaRootDir, noteName) {
  return String(mediaRootDir || "").replace(/\$\{notename\}/g, noteName);
}

function replaceAttachmentFolderInLinks(content, oldRootDir, newRootDir) {
  if (!oldRootDir || oldRootDir === newRootDir) return content;
  const encodedOld = encodeURI(oldRootDir);
  const encodedNew = encodeURI(newRootDir);
  const replacements = [
    ["[" + oldRootDir, "[" + newRootDir],
    ["](" + encodedOld, "](" + encodedNew],
    ["](<" + encodedOld, "](<" + encodedNew],
    ["](<" + oldRootDir, "](<" + newRootDir],
  ];
  let updated = content;
  for (let i = 0; i < replacements.length; i++) {
    updated = updated.split(replacements[i][0]).join(replacements[i][1]);
  }
  return updated;
}

// ---------------------------------------------------------------------------
// Markdown media scanner (structured parse instead of stacked regexes)
// ---------------------------------------------------------------------------

function parseAttSize(anchor) {
  const value = String(anchor == null ? "" : anchor);
  const whole = value.match(/^([0-9]{2,4})$/);
  if (whole) return whole[1];
  const pipe = value.match(/\|([0-9]{2,4})$/);
  if (pipe) return pipe[1];
  return "";
}

function computeCodeRanges(text) {
  const ranges = [];
  const fenceRe = /^(```+|~~~+)[^\n]*\n[\s\S]*?^[ \t]*\1[ \t]*$/gm;
  let match;
  while ((match = fenceRe.exec(text)) !== null) {
    ranges.push([match.index, match.index + match[0].length]);
    if (match[0].length === 0) fenceRe.lastIndex++;
  }
  const inlineRe = /(`+)([^`\n]*?)\1/g;
  while ((match = inlineRe.exec(text)) !== null) {
    ranges.push([match.index, match.index + match[0].length]);
  }
  if (ranges.length === 0) return ranges;
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (let i = 0; i < ranges.length; i++) {
    const current = ranges[i];
    if (merged.length && current[0] <= merged[merged.length - 1][1]) {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], current[1]);
    } else {
      merged.push([current[0], current[1]]);
    }
  }
  return merged;
}

function findRange(ranges, pos) {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const range = ranges[mid];
    if (pos < range[0]) hi = mid - 1;
    else if (pos >= range[1]) lo = mid + 1;
    else return range;
  }
  return null;
}

function skipRangeAt(ranges, pos) {
  let out = null;
  for (let i = 0; i < ranges.length; i++) {
    if (ranges[i][0] <= pos && pos < ranges[i][1]) {
      out = ranges[i][1];
      break;
    }
    if (ranges[i][0] > pos) break;
  }
  return out;
}

function parseMarkdownDestination(text, startIndex) {
  const len = text.length;
  let i = startIndex;
  while (i < len && (text[i] === " " || text[i] === "\t" || text[i] === "\n" || text[i] === "\r")) i++;
  if (i >= len) return null;
  let dest;
  let destStart;
  let destEnd;
  if (text[i] === "<") {
    destStart = i;
    let j = i + 1;
    while (j < len && text[j] !== ">" && text[j] !== "\n") {
      if (text[j] === "\\" && j + 1 < len) j += 2;
      else j++;
    }
    if (text[j] !== ">") return null;
    dest = text.slice(i + 1, j);
    destEnd = j + 1;
    i = j + 1;
  } else {
    destStart = i;
    let j = i;
    let depth = 0;
    while (j < len) {
      const ch = text[j];
      if (ch === "\\" && j + 1 < len) {
        j += 2;
        continue;
      }
      if (ch === "\n" || ch === "\r") break;
      if (ch === " " || ch === "\t") break;
      if (ch === "(") {
        depth++;
        j++;
        continue;
      }
      if (ch === ")") {
        if (depth === 0) break;
        depth--;
        j++;
        continue;
      }
      j++;
    }
    if (j === i) return null;
    dest = text.slice(i, j);
    destEnd = j;
    i = j;
  }

  let hadSpace = false;
  while (i < len && (text[i] === " " || text[i] === "\t" || text[i] === "\n" || text[i] === "\r")) {
    hadSpace = true;
    i++;
  }
  let title = "";
  if (hadSpace && i < len && (text[i] === '"' || text[i] === "'" || text[i] === "(")) {
    const open = text[i];
    const close = open === "(" ? ")" : open;
    let j = i + 1;
    while (j < len && text[j] !== close) {
      if (text[j] === "\\" && j + 1 < len) j += 2;
      else j++;
    }
    if (j >= len) return null;
    title = text.slice(i + 1, j);
    i = j + 1;
    while (i < len && (text[i] === " " || text[i] === "\t" || text[i] === "\n" || text[i] === "\r")) i++;
  }
  if (text[i] !== ")") return null;
  return { dest, destStart, destEnd, title, close: i };
}

function parseMarkdownImageAt(text, bangIndex) {
  const len = text.length;
  let j = bangIndex + 2;
  let depth = 0;
  while (j < len) {
    const ch = text[j];
    if (ch === "\\" && j + 1 < len) {
      j += 2;
      continue;
    }
    if (ch === "[") depth++;
    else if (ch === "]") {
      if (depth === 0) break;
      depth--;
    } else if (ch === "\n" && depth === 0) {
      return null;
    }
    j++;
  }
  if (text[j] !== "]" || text[j + 1] !== "(") return null;
  const alt = text.slice(bangIndex + 2, j);
  const destInfo = parseMarkdownDestination(text, j + 2);
  if (!destInfo) return null;
  return {
    alt,
    dest: destInfo.dest,
    destStart: destInfo.destStart,
    destEnd: destInfo.destEnd,
    title: destInfo.title,
    start: bangIndex,
    innerEnd: destInfo.close + 1,
  };
}

function classifyProtocol(link) {
  const value = String(link || "").trim();
  if (isDataUrl(value)) return "data:";
  if (isFileUrl(value)) return "file:";
  if (isHttpUrl(value)) return "http:";
  return "local";
}

function scanBodyMedia(text, options = {}) {
  const matches = [];
  const codeRanges = computeCodeRanges(text);
  const len = text.length;
  let i = 0;
  while (i < len) {
    const skipped = skipRangeAt(codeRanges, i);
    if (skipped !== null) {
      i = skipped;
      continue;
    }
    if (text[i] === "!" && text[i + 1] === "[") {
      let backslashes = 0;
      for (let k = i - 1; k >= 0 && text[k] === "\\"; k--) backslashes++;
      if (backslashes % 2 === 1) {
        i += 2;
        continue;
      }
      if (text[i + 2] === "[") {
        const endIdx = text.indexOf("]]", i + 3);
        const newlineIdx = text.indexOf("\n", i + 3);
        if (endIdx !== -1 && (newlineIdx === -1 || endIdx < newlineIdx)) {
          const inner = text.slice(i + 3, endIdx);
          const pipeIdx = inner.indexOf("|");
          const rawTarget = pipeIdx === -1 ? inner : inner.slice(0, pipeIdx);
          const target = rawTarget.trim();
          const targetStart = i + 3;
          const targetEnd = targetStart + rawTarget.length;
          const protocol = classifyProtocol(target);
          matches.push({
            kind: "wiki",
            start: i,
            end: endIdx + 2,
            targetStart,
            targetEnd,
            link: target,
            innerLink: target,
            outerLink: target,
            sourceUrl: target,
            anchor: "",
            caption: "",
            attSize: parseAttSize(inner),
            protocol,
            raw: text.slice(i, endIdx + 2),
            isRemote: protocol === "http:" || protocol === "data:" || protocol === "file:",
          });
          i = endIdx + 2;
          continue;
        }
      } else {
        const inner = parseMarkdownImageAt(text, i);
        if (inner) {
          const nextAfter = text[inner.innerEnd];
          if (i > 0 && text[i - 1] === "[" && text[i - 2] !== "!") {
            const outer = parseMarkdownDestination(text, inner.innerEnd + 2);
            if (nextAfter === "]" && text[inner.innerEnd + 1] === "(" && outer) {
              const start = i - 1;
              const end = outer.close + 1;
              const protocol = classifyProtocol(inner.dest);
              matches.push({
                kind: "md-linked-image",
                start,
                end,
                destStart: inner.destStart,
                destEnd: inner.destEnd,
                link: inner.dest,
                innerLink: inner.dest,
                outerLink: outer.dest,
                sourceUrl: outer.dest || inner.dest,
                anchor: inner.alt,
                caption: inner.title,
                attSize: "",
                protocol,
                raw: text.slice(start, end),
                isRemote: protocol === "http:" || protocol === "data:" || protocol === "file:",
              });
              i = end;
              continue;
            }
          }
          const protocol = classifyProtocol(inner.dest);
          matches.push({
            kind: "md-image",
            start: i,
            end: inner.innerEnd,
            destStart: inner.destStart,
            destEnd: inner.destEnd,
            link: inner.dest,
            innerLink: inner.dest,
            outerLink: inner.dest,
            sourceUrl: inner.dest,
            anchor: inner.alt,
            caption: inner.title,
            attSize: "",
            protocol,
            raw: text.slice(i, inner.innerEnd),
            isRemote: protocol === "http:" || protocol === "data:" || protocol === "file:",
          });
          i = inner.innerEnd;
          continue;
        }
      }
      i += 2;
      continue;
    }
    if (text[i] === "<" && /^<img\b/i.test(text.slice(i, i + 5))) {
      let j = i + 4;
      let quote = "";
      while (j < len) {
        const ch = text[j];
        if (quote) {
          if (ch === quote) quote = "";
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === ">") {
          break;
        }
        j++;
      }
      if (text[j] === ">") {
        const tagEnd = j + 1;
        const tag = text.slice(i, tagEnd);
        const srcMatch = /(?:^|[\s])src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
        if (srcMatch) {
          const value = srcMatch[1] !== undefined ? srcMatch[1] : srcMatch[2] !== undefined ? srcMatch[2] : srcMatch[3];
          if (!value) {
            i += 4;
            continue;
          }
          let rel = srcMatch.index + srcMatch[0].indexOf("=") + 1;
          while (rel < tag.length && /\s/.test(tag[rel])) rel++;
          const quoteChar = tag[rel];
          if (quoteChar === '"' || quoteChar === "'") rel++;
          let exactStart = i + rel;
          if (tag.slice(rel, rel + value.length) !== value) {
            const idx = tag.indexOf(value, srcMatch.index);
            exactStart = i + (idx === -1 ? rel : idx);
          }
          const protocol = classifyProtocol(value);
          matches.push({
            kind: "html-img",
            start: i,
            end: tagEnd,
            destStart: exactStart,
            destEnd: exactStart + value.length,
            link: value,
            innerLink: value,
            outerLink: value,
            sourceUrl: value,
            anchor: "",
            caption: "",
            attSize: "",
            protocol,
            raw: tag,
            isRemote: protocol === "http:" || protocol === "data:" || protocol === "file:",
          });
          i = tagEnd;
          continue;
        }
      }
      i += 4;
      continue;
    }
    i++;
  }
  if (options.onlyRemote) return matches.filter((m) => m.isRemote);
  return matches;
}

function frontmatterEmbedPattern() {
  return new RegExp(
    "^(?<keypart>[ \\t]*(?!(?:source)[ \\t]*:)[^\\s:#'\"][^:\\r\\n]*?[ \\t]*:[ \\t]*)" +
      "(?<q1>['\"]?)!\\[\\[(?<anchor>(?<link>https?:\\/\\/[^\\]\\|]+)(?:\\|[^\\]\\|]*)?)\\]\\](?<q2>['\"]?)",
    "gim"
  );
}

function frontmatterBareUrlPattern(prefix) {
  return new RegExp(
    "^(" +
      prefix +
      ")(?<q1>['\"]?)(?<link>https?:\\/\\/[^\\s'\"]+\\.(?:" +
      MEDIA_EXTENSIONS +
      ")(?:[?#][^\\s'\"]*)?)(?<q2>['\"]?)",
    "gim"
  );
}

function scanFrontmatterMedia(fmPart) {
  const matches = [];
  const used = [];
  const overlaps = (start, end) => used.some((r) => start < r[1] && end > r[0]);
  const add = (m) => {
    if (overlaps(m.start, m.end)) return;
    used.push([m.start, m.end]);
    matches.push(m);
  };

  const embedRe = frontmatterEmbedPattern();
  let m;
  while ((m = embedRe.exec(fmPart)) !== null) {
    const groups = m.groups || {};
    const raw = m[0];
    const link = groups.link || "";
    const linkOffset = raw.indexOf(link);
    const start = m.index;
    const anchor = groups.anchor || "";
    add({
      kind: "fm-embed",
      start,
      end: start + raw.length,
      targetStart: linkOffset === -1 ? start : start + linkOffset,
      targetEnd: linkOffset === -1 ? start + raw.length : start + linkOffset + link.length,
      link,
      innerLink: link,
      outerLink: link,
      sourceUrl: link,
      anchor: "",
      caption: "",
      attSize: parseAttSize(anchor),
      protocol: classifyProtocol(link),
      keypart: groups.keypart || "",
      q1: groups.q1 || "",
      q2: groups.q2 || "",
      raw,
      isRemote: true,
      fmValue: true,
    });
    if (raw.length === 0) embedRe.lastIndex++;
  }

  const bareRe = frontmatterBareUrlPattern(
    "(?<keypart>[ \\t]*(?!(?:source)[ \\t]*:)[^\\s:#'\"][^:\\r\\n]*?[ \\t]*:[ \\t]*)"
  );
  while ((m = bareRe.exec(fmPart)) !== null) {
    const groups = m.groups || {};
    const raw = m[0];
    const link = groups.link || "";
    const start = m.index;
    add({
      kind: "fm-bare-url",
      start,
      end: start + raw.length,
      link,
      innerLink: link,
      outerLink: link,
      sourceUrl: link,
      anchor: "",
      caption: "",
      attSize: "",
      protocol: classifyProtocol(link),
      keypart: groups.keypart || "",
      q1: groups.q1 || "",
      q2: groups.q2 || "",
      raw,
      isRemote: true,
      fmValue: true,
    });
  }

  const listRe = frontmatterBareUrlPattern("(?<keypart>[ \\t]*-[ \\t]+)");
  while ((m = listRe.exec(fmPart)) !== null) {
    const groups = m.groups || {};
    const raw = m[0];
    const link = groups.link || "";
    const start = m.index;
    add({
      kind: "fm-list-url",
      start,
      end: start + raw.length,
      link,
      innerLink: link,
      outerLink: link,
      sourceUrl: link,
      anchor: "",
      caption: "",
      attSize: "",
      protocol: classifyProtocol(link),
      keypart: groups.keypart || "",
      q1: groups.q1 || "",
      q2: groups.q2 || "",
      raw,
      isRemote: true,
      fmValue: true,
    });
  }

  // Markdown image syntax used as a frontmatter value: `cover: ![alt](url)`.
  const inlineMatches = scanBodyMedia(fmPart, { onlyRemote: true }).filter(
    (entry) => entry.kind === "md-image" || entry.kind === "md-linked-image"
  );
  for (let idx = 0; idx < inlineMatches.length; idx++) {
    const entry = inlineMatches[idx];
    const lineStart = fmPart.lastIndexOf("\n", entry.start - 1) + 1;
    const prefix = fmPart.slice(lineStart, entry.start);
    const keyMatch = /^([ \t]*(?!(?:source)[ \t]*:)[^\s:#'"][^:\r\n]*?[ \t]*:[ \t]*)(['"]?)$/i.exec(prefix);
    if (!keyMatch) continue;
    const quoteChar = keyMatch[2] || "";
    if (quoteChar) {
      add({
        ...entry,
        kind: "fm-md-image",
        keypart: "",
        q1: "",
        q2: "",
        fmValue: false,
        isRemote: true,
      });
    } else {
      add({
        ...entry,
        kind: "fm-md-image",
        start: lineStart,
        end: entry.end,
        raw: fmPart.slice(lineStart, entry.end),
        keypart: keyMatch[1],
        q1: "",
        q2: "",
        fmValue: true,
        isRemote: true,
      });
    }
  }

  matches.sort((a, b) => a.start - b.start);
  return matches;
}

function scanCanvasBareUrls(text) {
  const re = new RegExp('"(https?:\\/\\/[^"\\s{}\\[\\]]+\\.(?:' + MEDIA_EXTENSIONS + ')(?:[?#][^"\\s{}\\[\\]]*)?)"', "g");
  const codeRanges = computeCodeRanges(text);
  const matches = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    if (skipRangeAt(codeRanges, m.index) !== null) continue;
    const link = m[1];
    const linkStart = m.index + 1;
    matches.push({
      kind: "canvas-bare-url",
      start: m.index,
      end: m.index + m[0].length,
      destStart: linkStart,
      destEnd: linkStart + link.length,
      link,
      innerLink: link,
      outerLink: link,
      sourceUrl: link,
      anchor: "",
      caption: "",
      attSize: "",
      protocol: classifyProtocol(link),
      raw: m[0],
      isRemote: true,
    });
  }
  return matches;
}

function splitFrontmatter(content) {
  const pattern = /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/;
  const match = String(content).match(pattern);
  if (!match) return ["", String(content)];
  return [String(content).slice(0, match[0].length), String(content).slice(match[0].length)];
}

function getFrontmatterSource(fmPart) {
  if (!fmPart) return "";
  const match = fmPart.match(/^[ \t]*source[ \t]*:[ \t]*(.*)$/im);
  if (!match) return "";
  return match[1].trim().replace(/^['"](.*)['"]$/, "$1").trim();
}

function convertHtmlLines(text, toMarkdown) {
  return String(text)
    .split("\n")
    .map((line) => {
      if (
        /<[a-z][\s\S]*>/i.test(line) &&
        !line.includes("<svg") &&
        !line.includes("</svg>")
      ) {
        try {
          return toMarkdown(line, { article: false });
        } catch (_error) {
          return line;
        }
      }
      return line;
    })
    .join("\n");
}

function extractSvgBlocks(text) {
  const source = String(text);
  const codeRanges = computeCodeRanges(source);
  const svgs = [];
  const re = /<svg[\s\S]*?<\/svg>/gi;
  let out = "";
  let last = 0;
  let match;
  while ((match = re.exec(source)) !== null) {
    if (skipRangeAt(codeRanges, match.index) !== null) continue;
    out += source.slice(last, match.index);
    out += `\x00SVG_PLACEHOLDER_${svgs.length}\x00`;
    svgs.push(match[0]);
    last = match.index + match[0].length;
  }
  if (svgs.length === 0) return { text: source, svgs };
  out += source.slice(last);
  return { text: out, svgs };
}

function applyEdits(text, edits) {
  if (!edits || edits.length === 0) return text;
  const sorted = edits
    .filter((edit) => edit && edit.from >= 0 && edit.to >= edit.from)
    .sort((a, b) => a.from - b.from || a.to - b.to);
  const clean = [];
  let lastEnd = -1;
  for (let i = 0; i < sorted.length; i++) {
    const edit = sorted[i];
    if (edit.from < lastEnd) continue;
    clean.push(edit);
    lastEnd = edit.to;
  }
  let out = text;
  for (let i = clean.length - 1; i >= 0; i--) {
    const edit = clean[i];
    out = out.slice(0, edit.from) + edit.insert + out.slice(edit.to);
  }
  return out;
}

function lineBounds(text, pos) {
  const clamped = Math.max(0, Math.min(text.length, pos));
  const start = text.lastIndexOf("\n", clamped - 1) + 1;
  const endIdx = text.indexOf("\n", clamped);
  const end = endIdx === -1 ? text.length : endIdx;
  return [start, end];
}

function matchTargetsUrl(match, target) {
  if (!match || !target) return false;
  const candidates = [match.link, match.innerLink];
  for (let i = 0; i < candidates.length; i++) {
    if (!candidates[i]) continue;
    if (normalizeRemoteUrl(candidates[i]) === target) return true;
  }
  return false;
}

function findRemoteMediaAt(text, pos, settings) {
  const [fmPart, bodyPart] = splitFrontmatter(text);
  const entries = [];
  if (settings.processFrontmatter && fmPart) {
    const fmMatches = scanFrontmatterMedia(fmPart).filter((m) => m.isRemote);
    for (let i = 0; i < fmMatches.length; i++) entries.push(fmMatches[i]);
  }
  const bodyOffset = fmPart.length;
  const bodyMatches = scanBodyMedia(bodyPart, { onlyRemote: true }).filter(
    (m) => m.kind !== "wiki" || m.isRemote
  );
  for (let i = 0; i < bodyMatches.length; i++) {
    const m = bodyMatches[i];
    entries.push({
      ...m,
      start: m.start + bodyOffset,
      end: m.end + bodyOffset,
      destStart: m.destStart !== undefined ? m.destStart + bodyOffset : undefined,
      destEnd: m.destEnd !== undefined ? m.destEnd + bodyOffset : undefined,
    });
  }
  const filtered = entries.filter((m) => !urlExcluded(m.innerLink || m.link, settings));
  if (filtered.length === 0) return null;
  const clamped = Math.max(0, Math.min(text.length, pos));
  for (let i = 0; i < filtered.length; i++) {
    if (filtered[i].start <= clamped && clamped <= filtered[i].end) return filtered[i];
  }
  const [lineStart, lineEnd] = lineBounds(text, clamped);
  let best = null;
  let bestDistance = Infinity;
  for (let i = 0; i < filtered.length; i++) {
    const m = filtered[i];
    if (m.end < lineStart || m.start > lineEnd) continue;
    const distance = clamped < m.start ? m.start - clamped : clamped > m.end ? clamped - m.end : 0;
    if (distance < bestDistance) {
      best = m;
      bestDistance = distance;
    }
  }
  return best;
}

function urlExcluded(link, settings) {
  const raw = String(settings.UrlExcludeRegexps || "");
  if (!raw.trim()) return false;
  const lines = raw.split(/[\n\r]+/).map((line) => line.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    try {
      if (new RegExp(lines[i], "i").test(link)) return true;
    } catch (_error) {
      debugLog("Bad exclude regexp:", lines[i]);
    }
  }
  return false;
}

function parseIncludedExts(settings) {
  const raw = String(settings.includeps || "");
  return raw
    .split("|")
    .map((part) => part.trim().toLowerCase().replace(/^\./, ""))
    .filter(Boolean);
}

function isIncludedFile(path, settings) {
  const ext = extname(path).replace(/^\./, "").toLowerCase();
  if (!ext) return false;
  return parseIncludedExts(settings).indexOf(ext) !== -1;
}

function isExcludedFolderPath(path, settings) {
  const noteDir = dirname(path);
  const raw = String(settings.ExcludedFoldersList || "");
  if (!raw.trim()) return false;
  const lines = raw.split(/\r?\n|\r/);
  const target = cleanRelPath(noteDir).toLowerCase();
  for (let i = 0; i < lines.length; i++) {
    const entry = cleanRelPath(trimAny(lines[i], [" ", "\t", "|", "/", "\\"])).toLowerCase();
    if (entry && entry === target) return true;
  }
  return false;
}

function parseIgnoredExts(settings) {
  return String(settings.ignoredExt || "")
    .split("|")
    .map((value) => value.trim().toLowerCase().replace(/^\./, ""))
    .filter(Boolean);
}

function collectReferenceTokens() {
  const refs = new Set();
  const add = (raw) => {
    if (!raw) return;
    let value = String(raw).trim().replace(/^<|>$/g, "");
    if (!value) return;
    if (/^(https?:|data:|mailto:|#)/i.test(value)) return;
    value = value.replace(/^app:\/\/local\//i, "").replace(/^app:\/\//i, "");
    try {
      value = decodeURI(value);
    } catch (_error) {
      // keep raw
    }
    value = value.split(/[?#]/)[0].replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
    if (!value) return;
    refs.add(value);
    refs.add(value.toLowerCase());
    const base = basename(value);
    if (base) {
      refs.add(base);
      refs.add(base.toLowerCase());
    }
  };

  const consume = (text) => {
    if (!text) return;
    let m;
    const wikiRe = /!?\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;
    while ((m = wikiRe.exec(text)) !== null) add(m[1]);
    const mdRe = /!?\[[^\]]*\]\(\s*(<[^>\n]*>|[^)\s]+)(?:\s+["'][^"']*["'])?\)/g;
    while ((m = mdRe.exec(text)) !== null) add(m[1]);
    const attrRe = /\b(?:src|href)\s*=\s*["']([^"']+)["']/gi;
    while ((m = attrRe.exec(text)) !== null) add(m[1]);
  };

  return { refs, add, consume };
}

function collectReferencesFromContent(content, isCanvas, fmPart) {
  const collector = collectReferenceTokens();
  collector.consume(content);
  if (fmPart) {
    const fileLike = new RegExp(
      "([A-Za-z0-9_\\-./ ()%]+\\.(?:" + MEDIA_EXTENSIONS + "))",
      "gi"
    );
    let m;
    while ((m = fileLike.exec(fmPart)) !== null) collector.add(m[1]);
  }
  if (isCanvas) {
    const quotedRe = /"([^"\n]+)"/g;
    let qm;
    while ((qm = quotedRe.exec(content)) !== null) collector.add(qm[1]);
    try {
      const data = JSON.parse(content);
      const visit = (node) => {
        if (node === null || node === undefined) return;
        if (typeof node === "string") {
          collector.add(node);
        } else if (Array.isArray(node)) {
          for (let i = 0; i < node.length; i++) visit(node[i]);
        } else if (typeof node === "object") {
          const keys = Object.keys(node);
          for (let i = 0; i < keys.length; i++) visit(node[keys[i]]);
        }
      };
      visit(data);
    } catch (_error) {
      // raw text scan above already collected what it could
    }
  }
  return collector.refs;
}

function isAttachmentReferenced(attachmentPath, refs) {
  const norm = cleanRelPath(attachmentPath);
  const base = basename(norm);
  return (
    refs.has(norm) ||
    refs.has(norm.toLowerCase()) ||
    refs.has(base) ||
    refs.has(base.toLowerCase())
  );
}

// ---------------------------------------------------------------------------
// Media folders, downloads, compression and attachment writing
// ---------------------------------------------------------------------------

const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_10_3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/89.0.4389.82 Safari/537.36";

function randomHex() {
  return Math.random().toString(16).slice(2);
}

function getMediaDir(notePath, settings, unique) {
  const noteName = stem(notePath);
  const date = formatDate(new Date(), settings.DateFormat);
  const vars = { notename: noteName, date, unique: unique || "" };
  const rendered = renderNameTemplate(settings.mediaRootDir || "", vars, "path");
  if (settings.saveAttE === "nextToNoteS") {
    return joinPath(dirname(notePath), rendered);
  }
  return cleanRelPath(rendered);
}

function parseDataMime(link) {
  const value = String(link == null ? "" : link);
  const comma = value.indexOf(",");
  if (comma < 0) return "";
  const meta = value.slice(5, comma);
  return (meta.split(";")[0] || "").trim().toLowerCase();
}

function originalNameFromLink(link) {
  if (isDataUrl(link)) {
    return extFromMime(parseDataMime(link)) || "image";
  }
  let pathname = "";
  try {
    pathname = new URL(link).pathname || "";
  } catch (_error) {
    pathname = String(link).split(/[?#]/)[0];
  }
  try {
    pathname = decodeURI(pathname);
  } catch (_error) {
    // keep raw pathname
  }
  if (!pathname || pathname.endsWith("/")) return "";
  return stem(pathname);
}

async function ensureDir(ctx, dir) {
  if (!dir) return;
  if (typeof ctx.vault.mkdir === "function") {
    try {
      await ctx.vault.mkdir(dir);
    } catch (error) {
      debugLog("mkdir failed:", dir, error);
    }
  }
}

async function writeAttachment(ctx, path, bytes, mime) {
  await ensureDir(ctx, dirname(path));
  const blob = new Blob([bytes], { type: mime || mimeFromExt(extname(path)) });
  await ctx.vault.writeBlob(path, blob);
}

async function resolveUniqueName(ctx, dir, baseName, fileExt, bytes) {
  let ext = fileExt ? (String(fileExt).startsWith(".") ? String(fileExt) : "." + fileExt) : "";
  if (ext && baseName.toLowerCase().endsWith(ext.toLowerCase())) ext = "";
  for (let counter = 0; counter < 10000; counter++) {
    const suffix = counter ? ` (${counter})` : "";
    const candidate = joinPath(dir, baseName + suffix + ext);
    if (!(await ctx.vault.exists(candidate))) {
      return { fileName: candidate, needWrite: true };
    }
    try {
      const stat = await ctx.vault.stat(candidate);
      if (!stat || stat.size !== bytes.byteLength) continue;
      if (bytes.byteLength > MAX_COMPARE_BYTES) {
        return { fileName: candidate, needWrite: false };
      }
      const blob = await ctx.vault.readBlob(candidate);
      if (!blob) continue;
      const existing = new Uint8Array(await blob.arrayBuffer());
      if (bytesEqual(existing, bytes)) {
        return { fileName: candidate, needWrite: false };
      }
    } catch (error) {
      debugLog("Cannot compare existing attachment:", candidate, error);
    }
  }
  throw new Error(`Cannot generate a unique file name: ${baseName}${ext}`);
}

async function downloadMedia(ctx, link, source, settings) {
  const referers = [];
  try {
    const origin = new URL(link).origin;
    if (origin && origin !== "null") referers.push(origin);
  } catch (_error) {
    // no origin available
  }
  const frontmatterSource = String(source || "").trim();
  if (frontmatterSource && referers.indexOf(frontmatterSource) === -1) {
    referers.push(frontmatterSource);
  }

  const attempts = Math.max(1, settings.tryCount);
  const configs = [];
  for (let i = 0; i < attempts; i++) {
    const headers = { "User-Agent": USER_AGENT };
    if (referers.length > 0) {
      headers.Referer = referers[i % referers.length];
    }
    configs.push({ headers });
  }
  // Plain GET fallback: browser fetch strips forbidden headers, but if a host
  // rejects them through CORS preflight this still succeeds.
  configs.push({ headers: null });

  let lastError = "";
  const seen = new Set();
  for (let i = 0; i < configs.length; i++) {
    const config = configs[i];
    const key = config.headers ? JSON.stringify(config.headers) : "plain";
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const init = { method: "GET", responseType: "bytes" };
      if (config.headers) init.headers = config.headers;
      const response = await ctx.http.request(link, init);
      if (!response || response.status < 200 || response.status >= 300) {
        lastError = "HTTP " + (response ? response.status : "?");
        continue;
      }
      if (!response.bytes || response.bytes.byteLength === 0) {
        lastError = "Empty response";
        continue;
      }
      return {
        bytes: response.bytes instanceof Uint8Array ? response.bytes : new Uint8Array(response.bytes),
        error: null,
      };
    } catch (error) {
      lastError = error && error.message ? String(error.message) : String(error);
    }
  }
  return { bytes: null, error: lastError || "Download failed" };
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Cannot load image"));
    img.src = src;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("canvas.toBlob returned null"))),
      type,
      quality
    );
  });
}

async function compressPng(ctx, settings, bytes) {
  const quality = Math.max(0.4, Math.min(0.98, Number(settings.JpegQuality) / 100));
  const targetType =
    settings.ImgCompressionType === "image/webp" ? "image/webp" : "image/jpeg";

  if (ctx.images && typeof ctx.images.compress === "function") {
    try {
      const input = new Blob([bytes], { type: "image/png" });
      const output = await ctx.images.compress(input, {
        type: targetType,
        quality,
      });
      if (output && typeof output.arrayBuffer === "function") {
        const outputBytes = new Uint8Array(await output.arrayBuffer());
        if (outputBytes.length > 0) {
          const type = String(output.type || "").toLowerCase();
          let ext = "";
          if (type === "image/webp") ext = "webp";
          else if (type === "image/jpeg") ext = "jpeg";
          else if (type === "image/png") ext = "png";
          else if (type) ext = extFromMime(type) || "png";
          if (ext) {
            return { bytes: outputBytes, ext, mime: mimeFromExt(ext) };
          }
        }
      }
    } catch (error) {
      debugLog("ctx.images.compress failed:", error);
    }
  }

  if (
    typeof document !== "undefined" &&
    typeof Image !== "undefined" &&
    typeof URL !== "undefined" &&
    typeof URL.createObjectURL === "function"
  ) {
    const sourceUrl = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
    try {
      const image = await loadImageElement(sourceUrl);
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0);
      const blob = await canvasToBlob(canvas, targetType, quality);
      const outputBytes = new Uint8Array(await blob.arrayBuffer());
      if (outputBytes.length === 0) return null;
      const type = String(blob.type || targetType).toLowerCase();
      const ext = type === "image/webp" ? "webp" : type === "image/jpeg" ? "jpeg" : "png";
      return { bytes: outputBytes, ext, mime: mimeFromExt(ext) };
    } catch (error) {
      debugLog("Canvas compression failed:", error);
      return null;
    } finally {
      try {
        URL.revokeObjectURL(sourceUrl);
      } catch (_error) {
        // ignore revoke failure
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Per-note transform planning
// ---------------------------------------------------------------------------

function createResult() {
  return {
    scanned: 0,
    downloaded: 0,
    skipped: 0,
    failed: 0,
    failures: [],
    changed: false,
    htmlConverted: false,
    svgs: 0,
    localCompressed: 0,
    localRenamed: 0,
    readOnly: false,
    writtenPaths: new Set(),
  };
}

function recordFailure(rc, match, message) {
  rc.result.failed++;
  rc.result.failures.push({ link: match.innerLink || match.link, error: String(message || "") });
  debugLog("Failed to localize:", match.innerLink || match.link, message);
}

async function resolveRemoteMatch(rc, match) {
  const link = match.innerLink || match.link;
  if (urlExcluded(link, rc.settings)) {
    rc.result.skipped++;
    return null;
  }
  if (match.protocol === "file:") {
    rc.result.skipped++;
    debugLog("file:// links are not readable by a native Morz plugin:", link);
    return null;
  }
  const cacheKey = match.protocol + "|" + link;
  if (rc.failedCache.has(cacheKey)) {
    recordFailure(rc, match, rc.failedCache.get(cacheKey));
    return null;
  }

  let file = rc.fileCache.get(cacheKey);
  if (!file) {
    let bytes = null;
    let mime = "";
    if (match.protocol === "data:") {
      const decoded = decodeDataUrl(link);
      if (!decoded) {
        const message = "Invalid data URL";
        rc.failedCache.set(cacheKey, message);
        recordFailure(rc, match, message);
        return null;
      }
      bytes = decoded.bytes;
      mime = decoded.mime;
    } else if (match.protocol === "http:") {
      const download = await downloadMedia(rc.ctx, link, rc.source, rc.settings);
      if (!download.bytes) {
        rc.failedCache.set(cacheKey, download.error);
        recordFailure(rc, match, download.error);
        return null;
      }
      bytes = download.bytes;
    } else {
      rc.result.skipped++;
      return null;
    }

    if (!bytes || bytes.byteLength === 0) {
      const message = "Empty file";
      rc.failedCache.set(cacheKey, message);
      recordFailure(rc, match, message);
      return null;
    }
    if (Math.round(bytes.byteLength / 1024) < rc.settings.filesizeLimit) {
      rc.result.skipped++;
      return null;
    }

    const hint =
      match.protocol === "data:"
        ? "data." + (extFromMime(mime) || "bin")
        : link;
    let ext = getFileExt(bytes, hint);
    if (ext === "unknown" && !rc.settings.downUnknown) {
      rc.result.skipped++;
      return null;
    }
    if (parseIgnoredExts(rc.settings).indexOf(ext) !== -1) {
      rc.result.skipped++;
      return null;
    }
    if (ext === "png" && rc.settings.PngToJpeg) {
      const compressed = await compressPng(rc.ctx, rc.settings, bytes);
      if (compressed && compressed.bytes && compressed.bytes.byteLength > 0) {
        bytes = compressed.bytes;
        ext = compressed.ext || "png";
        mime = compressed.mime || mimeFromExt(ext);
      }
    }

    const originalname = originalNameFromLink(link);
    const md5 = md5Signature(extractSamples(bytes));
    const nameCtx = {
      md5,
      originalname,
      notename: rc.noteName,
      date: formatDate(new Date(), rc.settings.DateFormat),
      unique: randomHex(),
    };
    const baseName = renderNameTemplate(rc.settings.FileNameTemplate, nameCtx, "file");
    const resolved = await resolveUniqueName(rc.ctx, rc.mediaDir, baseName, ext, bytes);
    if (resolved.needWrite) {
      await writeAttachment(rc.ctx, resolved.fileName, bytes, mime || mimeFromExt(ext));
    }
    file = { fileName: resolved.fileName, ext };
    rc.fileCache.set(cacheKey, file);
    rc.result.downloaded++;
    rc.result.writtenPaths.add(resolved.fileName);
  }

  const pathInfo = getRDir(rc.notePath, rc.settings, file.fileName);

  if (match.kind === "html-img") {
    const relStart = match.destStart - match.start;
    const relEnd = match.destEnd - match.start;
    let newTag =
      match.raw.slice(0, relStart) + pathInfo.pathMd + match.raw.slice(relEnd);
    if (rc.settings.saveSourceUrl === "link" && match.sourceUrl) {
      newTag += `\n[Source](${match.sourceUrl})`;
    } else if (rc.settings.saveSourceUrl === "text" && match.sourceUrl) {
      newTag += `\n${match.sourceUrl}`;
    }
    return { edit: { from: match.start, to: match.end, insert: newTag } };
  }

  if (match.kind === "canvas-bare-url") {
    return {
      edit: { from: match.destStart, to: match.destEnd, insert: pathInfo.pathWiki },
    };
  }

  const { imageTag } = buildImageTag({
    pathWiki: pathInfo.pathWiki,
    pathMd: pathInfo.pathMd,
    pathMdAngle: pathInfo.pathMdAngle,
    anchor: match.anchor || "",
    caption: match.caption || "",
    attSize: match.attSize || "",
    keypart: match.keypart,
    q1: match.q1,
    q2: match.q2,
    useMd: rc.settings.useMarkdownLinkFormat,
    useCaptions: rc.settings.useCaptions,
    plainFmPaths: rc.settings.plainFmPaths,
    useMarkdownLinkFormat: rc.settings.useMarkdownLinkFormat,
    sourceUrl: match.sourceUrl,
    saveSourceUrl: rc.settings.saveSourceUrl,
  });
  if (imageTag === match.raw) return null;
  return { edit: { from: match.start, to: match.end, insert: imageTag } };
}

async function resolveLocalTargetPath(ctx, notePath, link) {
  const variants = [link];
  try {
    const decoded = decodeURI(link);
    if (decoded !== link) variants.push(decoded);
  } catch (_error) {
    // keep raw
  }
  for (let i = 0; i < variants.length; i++) {
    if (ctx.vault.resolveLink) {
      try {
        const resolved = await ctx.vault.resolveLink(variants[i], { source: notePath });
        if (resolved) return resolved;
      } catch (error) {
        debugLog("resolveLink failed:", variants[i], error);
      }
    }
  }
  for (let i = 0; i < variants.length; i++) {
    const candidate = joinPath(dirname(notePath), variants[i]);
    if (candidate && (await ctx.vault.exists(candidate))) return candidate;
  }
  for (let i = 0; i < variants.length; i++) {
    const candidate = cleanRelPath(variants[i]);
    if (candidate && (await ctx.vault.exists(candidate))) return candidate;
  }
  return null;
}

async function resolveLocalMatch(rc, match) {
  if (!rc.settings.PngToJpegLocal) return null;
  if (
    match.kind !== "wiki" &&
    match.kind !== "md-image" &&
    match.kind !== "html-img"
  ) {
    return null;
  }
  const link = match.link;
  if (!link || isHttpUrl(link) || isDataUrl(link) || isFileUrl(link)) return null;
  const cleanLink = String(link).split("#")[0].trim();
  if (!cleanLink) return null;
  const linkExt = extname(cleanLink).toLowerCase();
  if (linkExt && linkExt !== ".png") return null;

  let pathInfo = null;
  const cachedByLink = rc.localByLink.get(link);
  if (cachedByLink) {
    pathInfo = cachedByLink.pathInfo;
  } else {
    const oldPath = await resolveLocalTargetPath(rc.ctx, rc.notePath, cleanLink);
    if (!oldPath) {
      rc.result.skipped++;
      return null;
    }
    const resolvedExt = extname(oldPath).replace(/^\./, "").toLowerCase();
    if (resolvedExt && resolvedExt !== "png") return null;
    const cachedByPath = rc.localByPath.get(oldPath);
    if (cachedByPath) {
      pathInfo = cachedByPath.pathInfo;
      rc.localByLink.set(link, { pathInfo });
    } else {
      if (rc.result.writtenPaths.has(oldPath)) return null;
      let blob = null;
      try {
        blob = await rc.ctx.vault.readBlob(oldPath);
      } catch (error) {
        debugLog("Cannot read local attachment:", oldPath, error);
      }
      if (!blob) {
        rc.result.skipped++;
        return null;
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const oldExt = getFileExt(bytes, oldPath);
      if (oldExt !== "png") return null;

      let finalBytes = bytes;
      let finalExt = "png";
      let finalMime = "image/png";
      const compressed = await compressPng(rc.ctx, rc.settings, bytes);
      if (compressed && compressed.bytes && compressed.bytes.byteLength > 0) {
        finalBytes = compressed.bytes;
        finalExt = compressed.ext || "png";
        finalMime = compressed.mime || mimeFromExt(finalExt);
      }

      const md5 = md5Signature(extractSamples(finalBytes));
      const nameCtx = {
        md5,
        originalname: stem(basename(oldPath)),
        notename: rc.noteName,
        date: formatDate(new Date(), rc.settings.DateFormat),
        unique: randomHex(),
      };
      const baseName = renderNameTemplate(rc.settings.FileNameTemplate, nameCtx, "file");
      const resolved = await resolveUniqueName(
        rc.ctx,
        rc.mediaDir,
        baseName,
        finalExt,
        finalBytes
      );
      const newPath = resolved.fileName;
      const bytesChanged = finalExt !== "png" || !bytesEqual(finalBytes, bytes);

      if (!resolved.needWrite) {
        if (oldPath !== newPath) {
          try {
            await rc.ctx.vault.remove(oldPath);
          } catch (error) {
            debugLog("Cannot remove duplicate local attachment:", oldPath, error);
          }
        }
      } else if (newPath !== oldPath) {
        if (!bytesChanged) {
          try {
            await ensureDir(rc.ctx, dirname(newPath));
            await rc.ctx.vault.rename(oldPath, newPath);
          } catch (error) {
            await writeAttachment(rc.ctx, newPath, finalBytes, finalMime);
            try {
              await rc.ctx.vault.remove(oldPath);
            } catch (_error) {
              // ignore
            }
          }
        } else {
          await writeAttachment(rc.ctx, newPath, finalBytes, finalMime);
          try {
            await rc.ctx.vault.remove(oldPath);
          } catch (error) {
            debugLog("Cannot remove original local attachment:", oldPath, error);
          }
        }
      }
      if (bytesChanged) rc.result.localCompressed++;
      if (oldPath !== newPath) {
        rc.result.localRenamed++;
        rc.result.writtenPaths.add(newPath);
      } else if (bytesChanged) {
        rc.result.writtenPaths.add(newPath);
      }

      pathInfo = getRDir(rc.notePath, rc.settings, newPath);
      rc.localByLink.set(link, { pathInfo });
      rc.localByPath.set(oldPath, { pathInfo });
      rc.localByPath.set(newPath, { pathInfo });
    }
  }
  if (!pathInfo) return null;

  if (match.kind === "wiki") {
    if (match.raw.slice(match.targetStart - match.start, match.targetEnd - match.start) === pathInfo.pathWiki) {
      return null;
    }
    return {
      edit: { from: match.targetStart, to: match.targetEnd, insert: pathInfo.pathWiki },
    };
  }
  if (match.kind === "md-image") {
    const newDest = rc.settings.useMarkdownLinkFormat
      ? `<${pathInfo.pathMdAngle}>`
      : pathInfo.pathMd;
    if (match.raw.slice(match.destStart - match.start, match.destEnd - match.start) === newDest) {
      return null;
    }
    return { edit: { from: match.destStart, to: match.destEnd, insert: newDest } };
  }
  if (match.kind === "html-img") {
    const relStart = match.destStart - match.start;
    const relEnd = match.destEnd - match.start;
    const newTag =
      match.raw.slice(0, relStart) + pathInfo.pathMd + match.raw.slice(relEnd);
    if (newTag === match.raw) return null;
    return { edit: { from: match.start, to: match.end, insert: newTag } };
  }
  return null;
}

async function externalizeSvgBlocks(rc, bodyPart) {
  const extracted = extractSvgBlocks(bodyPart);
  if (extracted.svgs.length === 0) return { text: bodyPart, changed: false };
  let out = extracted.text;
  for (let i = 0; i < extracted.svgs.length; i++) {
    const svgText = extracted.svgs[i];
    const bytes = utf8Bytes(svgText);
    const md5 = md5Signature(extractSamples(bytes));
    const nameCtx = {
      md5,
      originalname: "svg",
      notename: rc.noteName,
      date: formatDate(new Date(), rc.settings.DateFormat),
      unique: randomHex(),
    };
    const baseName = renderNameTemplate(rc.settings.FileNameTemplate, nameCtx, "file");
    const resolved = await resolveUniqueName(rc.ctx, rc.mediaDir, baseName, "svg", bytes);
    if (resolved.needWrite) {
      await writeAttachment(rc.ctx, resolved.fileName, bytes, "image/svg+xml");
    }
    rc.result.svgs++;
    rc.result.writtenPaths.add(resolved.fileName);
    const pathInfo = getRDir(rc.notePath, rc.settings, resolved.fileName);
    const { imageTag } = buildImageTag({
      pathWiki: pathInfo.pathWiki,
      pathMd: pathInfo.pathMd,
      pathMdAngle: pathInfo.pathMdAngle,
      anchor: "",
      caption: "",
      attSize: "",
      useMd: rc.settings.useMarkdownLinkFormat,
      useCaptions: rc.settings.useCaptions,
      plainFmPaths: false,
      useMarkdownLinkFormat: rc.settings.useMarkdownLinkFormat,
      sourceUrl: "",
      saveSourceUrl: "none",
    });
    out = out.replace(`\x00SVG_PLACEHOLDER_${i}\x00`, imageTag);
  }
  return { text: out, changed: true };
}

async function planNoteTransform(ctx, settings, notePath, content, opts, result) {
  const isCanvas = isCanvasPath(notePath);
  if (!content) return { changed: false, content };
  if (isCanvas && !settings.processCanvas) return { changed: false, content };

  const unique = randomHex();
  const mediaDir = getMediaDir(notePath, settings, unique);
  const noteName = stem(notePath);
  let fmPart = "";
  let bodyPart = content;
  if (!isCanvas) {
    const split = splitFrontmatter(content);
    fmPart = split[0];
    bodyPart = split[1];
  }

  let htmlConverted = false;
  if (
    !isCanvas &&
    !opts.singleTarget &&
    settings.convertHtmlToMd &&
    ctx.markdown &&
    typeof ctx.markdown.toMarkdown === "function"
  ) {
    const converted = convertHtmlLines(bodyPart, (line) =>
      ctx.markdown.toMarkdown(line, { article: false })
    );
    if (converted !== bodyPart) {
      bodyPart = converted;
      htmlConverted = true;
      result.htmlConverted = true;
    }
  }

  const rc = {
    ctx,
    settings,
    notePath,
    noteName,
    mediaDir,
    unique,
    source: isCanvas ? "" : getFrontmatterSource(fmPart),
    result,
    fileCache: new Map(),
    failedCache: new Map(),
    localByLink: new Map(),
    localByPath: new Map(),
  };

  if (!isCanvas && !opts.singleTarget) {
    const svgResult = await externalizeSvgBlocks(rc, bodyPart);
    if (svgResult.changed) bodyPart = svgResult.text;
  }

  if (!isCanvas && settings.processFrontmatter && fmPart) {
    const fmMatches = scanFrontmatterMedia(fmPart);
    const edits = [];
    for (let i = 0; i < fmMatches.length; i++) {
      const match = fmMatches[i];
      if (opts.singleTarget && !matchTargetsUrl(match, opts.singleTarget)) continue;
      result.scanned++;
      const resolved = await resolveRemoteMatch(rc, match);
      if (resolved && resolved.edit) edits.push(resolved.edit);
    }
    if (edits.length > 0) fmPart = applyEdits(fmPart, edits);
  }

  const bodyMatches = scanBodyMedia(bodyPart);
  const bodyEdits = [];
  for (let i = 0; i < bodyMatches.length; i++) {
    const match = bodyMatches[i];
    if (match.isRemote) {
      if (opts.singleTarget && !matchTargetsUrl(match, opts.singleTarget)) continue;
      result.scanned++;
      const resolved = await resolveRemoteMatch(rc, match);
      if (resolved && resolved.edit) bodyEdits.push(resolved.edit);
    } else if (!opts.singleTarget && settings.PngToJpegLocal) {
      const resolved = await resolveLocalMatch(rc, match);
      if (resolved && resolved.edit) bodyEdits.push(resolved.edit);
    }
  }

  if (isCanvas) {
    const bareMatches = scanCanvasBareUrls(bodyPart);
    for (let i = 0; i < bareMatches.length; i++) {
      const match = bareMatches[i];
      if (opts.singleTarget && !matchTargetsUrl(match, opts.singleTarget)) continue;
      result.scanned++;
      const resolved = await resolveRemoteMatch(rc, match);
      if (resolved && resolved.edit) bodyEdits.push(resolved.edit);
    }
  }

  if (bodyEdits.length > 0) bodyPart = applyEdits(bodyPart, bodyEdits);
  const newContent = fmPart + bodyPart;
  return { changed: newContent !== content, content: newContent };
}

// ---------------------------------------------------------------------------
// Activation shell
// ---------------------------------------------------------------------------

let cleanupFns = [];

function mightContainMedia(content, settings) {
  const text = String(content || "");
  if (/https?:\/\//i.test(text)) return true;
  if (/data:[^)\s"'<>]*,/i.test(text)) return true;
  if (settings.convertHtmlToMd && /<img\b/i.test(text)) return true;
  if (/<svg[\s>][\s\S]*?<\/svg>/i.test(text)) return true;
  if (
    settings.PngToJpegLocal &&
    /!\[\[[^\]]+\.png(?:\|[^\]]*)?\]\]|!?\[[^\]]*\]\([^)]+\.png/i.test(text)
  ) {
    return true;
  }
  return false;
}

function buildSettingsSchema(t) {
  const groupInterface = t("settings.group.interface", "Interface", "界面");
  const groupProcessing = t("settings.group.processing", "Processing", "处理");
  const groupLinks = t("settings.group.links", "Links and captions", "链接与标题");
  const groupCompression = t("settings.group.compression", "Image compression", "图片压缩");
  const groupFolders = t("settings.group.folders", "Folders and naming", "文件夹与命名");
  const groupFilters = t("settings.group.filters", "Filters", "过滤");
  const groupOrphans = t("settings.group.orphans", "Orphans and cleanup", "孤立附件与清理");
  const groupAdvanced = t("settings.group.advanced", "Advanced", "高级");

  return [
    {
      key: "showNotifications",
      type: "boolean",
      group: groupInterface,
      label: t("settings.showNotifications.label", "Show notifications", "显示通知"),
      help: t(
        "settings.showNotifications.help",
        "Show a notification when notes are processed.",
        "处理笔记时显示通知。"
      ),
      value: DEFAULT_SETTINGS.showNotifications,
    },
    {
      key: "contextMenuDownload",
      type: "boolean",
      group: groupInterface,
      label: t(
        "settings.contextMenuDownload.label",
        "Context menu: download single file",
        "右键菜单：下载单个文件"
      ),
      help: t(
        "settings.contextMenuDownload.help",
        "Add 'Download this media file' to the editor's plugin context submenu. It downloads only the remote link at the clicked position.",
        "在编辑器右键的插件子菜单中添加“下载此媒体文件”。它只下载点击位置处的远程链接。"
      ),
      value: DEFAULT_SETTINGS.contextMenuDownload,
    },
    {
      key: "realTimeUpdate",
      type: "boolean",
      group: groupProcessing,
      label: t("settings.realTimeUpdate.label", "Automatic processing", "自动处理"),
      help: t(
        "settings.realTimeUpdate.help",
        "Process notes automatically when they are created, edited, or receive pasted media links.",
        "笔记创建、编辑或粘贴媒体链接时自动处理。"
      ),
      value: DEFAULT_SETTINGS.realTimeUpdate,
    },
    {
      key: "realTimeUpdateInterval",
      type: "number",
      min: 1,
      max: 3600,
      group: groupProcessing,
      label: t(
        "settings.realTimeUpdateInterval.label",
        "Automatic processing delay (seconds)",
        "自动处理延迟（秒）"
      ),
      help: t(
        "settings.realTimeUpdateInterval.help",
        "Wait this many seconds after the last edit before processing a note automatically.",
        "最后一次编辑后等待多少秒再自动处理笔记。"
      ),
      value: DEFAULT_SETTINGS.realTimeUpdateInterval,
    },
    {
      key: "processCreated",
      type: "boolean",
      group: groupProcessing,
      label: t(
        "settings.processCreated.label",
        "Process new notes automatically",
        "自动处理新建笔记"
      ),
      help: t(
        "settings.processCreated.help",
        "Process newly created or synced notes as soon as they appear.",
        "新建或同步出现的新笔记会立即处理。"
      ),
      value: DEFAULT_SETTINGS.processCreated,
    },
    {
      key: "processCanvas",
      type: "boolean",
      group: groupProcessing,
      label: t("settings.processCanvas.label", "Process Canvas files", "处理 Canvas 文件"),
      help: t(
        "settings.processCanvas.help",
        "Also localize media links inside .canvas files when present in the workspace.",
        "同时本地化工作区中 .canvas 文件内的媒体链接。"
      ),
      value: DEFAULT_SETTINGS.processCanvas,
    },
    {
      key: "processFrontmatter",
      type: "boolean",
      group: groupProcessing,
      label: t(
        "settings.processFrontmatter.label",
        "Process images in frontmatter",
        "处理 frontmatter 中的图片"
      ),
      help: t(
        "settings.processFrontmatter.help",
        "Download and localize image links in the YAML frontmatter. When off, the frontmatter stays untouched; its 'source' key is still used as a referer for body images.",
        "下载并本地化 YAML frontmatter 中的图片链接。关闭时 frontmatter 保持不变；其 'source' 键仍用作正文图片的 referer。"
      ),
      value: DEFAULT_SETTINGS.processFrontmatter,
    },
    {
      key: "convertHtmlToMd",
      type: "boolean",
      group: groupProcessing,
      label: t("settings.convertHtmlToMd.label", "Convert HTML to Markdown", "将 HTML 转换为 Markdown"),
      help: t(
        "settings.convertHtmlToMd.help",
        "Convert HTML lines to Markdown before processing attachments, then localize them as usual. A notification is shown when conversion occurs.",
        "在处理附件前将含 HTML 的行转换为 Markdown，然后照常本地化。发生转换时会显示通知。"
      ),
      value: DEFAULT_SETTINGS.convertHtmlToMd,
    },
    {
      key: "useCaptions",
      type: "boolean",
      group: groupLinks,
      label: t("settings.useCaptions.label", "Preserve link captions and sizes", "保留链接标题与尺寸"),
      help: t(
        "settings.useCaptions.help",
        "Keep alt text, image size suffixes, and titles when rewriting media links.",
        "改写媒体链接时保留替代文本、图片尺寸后缀和标题。"
      ),
      value: DEFAULT_SETTINGS.useCaptions,
    },
    {
      key: "plainFmPaths",
      type: "boolean",
      group: groupLinks,
      label: t("settings.plainFmPaths.label", "Plain paths in frontmatter", "frontmatter 中使用纯路径"),
      help: t(
        "settings.plainFmPaths.help",
        "Write plain file paths in YAML frontmatter instead of ![[embed]] links. Body links are not affected.",
        "在 YAML frontmatter 中写入纯文件路径而非 ![[嵌入]] 链接。正文链接不受影响。"
      ),
      value: DEFAULT_SETTINGS.plainFmPaths,
    },
    {
      key: "saveSourceUrl",
      type: "select",
      group: groupLinks,
      options: [
        ["none", t("settings.saveSourceUrl.none", "Do not save", "不保存")],
        ["link", t("settings.saveSourceUrl.link", "Link below image", "图片下方链接")],
        ["text", t("settings.saveSourceUrl.text", "Text below image", "图片下方文本")],
        ["caption", t("settings.saveSourceUrl.caption", "As caption", "作为标题")],
      ],
      label: t("settings.saveSourceUrl.label", "Save source URL", "保存来源 URL"),
      help: t(
        "settings.saveSourceUrl.help",
        "Keep the original URL after processing. 'Link below image' adds a [Source](url) line under the tag.",
        "处理后保留原始 URL。“图片下方链接”会在标签下方添加 [Source](url) 行。"
      ),
      value: DEFAULT_SETTINGS.saveSourceUrl,
    },
    {
      key: "useMarkdownLinkFormat",
      type: "boolean",
      group: groupLinks,
      label: t(
        "settings.useMarkdownLinkFormat.label",
        "Use Markdown links instead of wiki embeds",
        "使用 Markdown 链接而非 wiki 嵌入"
      ),
      help: t(
        "settings.useMarkdownLinkFormat.help",
        "Generate ![alt](<path>) with angle brackets instead of ![[path]].",
        "生成带尖括号的 ![alt](<路径>)，而不是 ![[路径]]。"
      ),
      value: DEFAULT_SETTINGS.useMarkdownLinkFormat,
    },
    {
      key: "PngToJpeg",
      type: "boolean",
      group: groupCompression,
      label: t(
        "settings.PngToJpeg.label",
        "Compress downloaded PNG images",
        "压缩下载的 PNG 图片"
      ),
      help: t(
        "settings.PngToJpeg.help",
        "Re-encode downloaded PNG images using the compression type and quality below.",
        "使用下方的压缩类型和质量重新编码下载的 PNG 图片。"
      ),
      value: DEFAULT_SETTINGS.PngToJpeg,
    },
    {
      key: "PngToJpegLocal",
      type: "boolean",
      group: groupCompression,
      label: t(
        "settings.PngToJpegLocal.label",
        "Compress and rename local PNG attachments",
        "压缩并重命名本地 PNG 附件"
      ),
      help: t(
        "settings.PngToJpegLocal.help",
        "During note processing, compress PNG embeds that already live in the workspace and rename them with the file name template.",
        "处理笔记时，压缩已在工作区中的 PNG 嵌入图片，并按文件名模板重命名。"
      ),
      value: DEFAULT_SETTINGS.PngToJpegLocal,
    },
    {
      key: "ImgCompressionType",
      type: "select",
      group: groupCompression,
      options: [
        ["image/jpeg", t("settings.ImgCompressionType.jpeg", "JPEG", "JPEG")],
        ["image/webp", t("settings.ImgCompressionType.webp", "WebP", "WebP")],
      ],
      label: t("settings.ImgCompressionType.label", "Compression type", "压缩类型"),
      help: t(
        "settings.ImgCompressionType.help",
        "Output format for compressed images.",
        "压缩图片的输出格式。"
      ),
      value: DEFAULT_SETTINGS.ImgCompressionType,
    },
    {
      key: "JpegQuality",
      type: "number",
      min: 10,
      max: 100,
      group: groupCompression,
      label: t("settings.JpegQuality.label", "Image quality", "图片质量"),
      help: t(
        "settings.JpegQuality.help",
        "Quality for lossy compression, from 10 to 100.",
        "有损压缩的质量，范围为 10 到 100。"
      ),
      value: DEFAULT_SETTINGS.JpegQuality,
    },
    {
      key: "saveAttE",
      type: "select",
      group: groupFolders,
      options: [
        [
          "inFolderBelow",
          t("settings.saveAttE.inFolderBelow", "In the workspace folder specified below", "在工作区下方的指定文件夹中"),
        ],
        [
          "nextToNoteS",
          t("settings.saveAttE.nextToNoteS", "Next to the note in the folder specified below", "笔记旁指定文件夹中"),
        ],
      ],
      label: t("settings.saveAttE.label", "Folder to save new attachments", "保存新附件的文件夹"),
      help: t(
        "settings.saveAttE.help",
        "Choose where attachments are saved. The folder path below can use ${notename}, ${date}, and ${unique}.",
        "选择附件的保存位置。下方路径可使用 ${notename}、${date} 和 ${unique}。"
      ),
      value: DEFAULT_SETTINGS.saveAttE,
    },
    {
      key: "mediaRootDir",
      type: "text",
      group: groupFolders,
      label: t("settings.mediaRootDir.label", "Media folder", "媒体文件夹"),
      help: t(
        "settings.mediaRootDir.help",
        "Folder for downloaded media. Use ${notename} for the note name and ${date} for the formatted date, e.g. _resources/${notename}.",
        "保存下载媒体的文件夹。可使用 ${notename} 表示笔记名、${date} 表示日期，例如 _resources/${notename}。"
      ),
      placeholder: "_resources/${notename}",
      value: DEFAULT_SETTINGS.mediaRootDir,
    },
    {
      key: "FileNameTemplate",
      type: "text",
      group: groupFolders,
      label: t("settings.FileNameTemplate.label", "File name template", "文件名模板"),
      help: t(
        "settings.FileNameTemplate.help",
        "Template for new attachment names. Variables: ${md5}, ${md5:N}, ${originalname}, ${notename}, ${date}, ${unique}. Default: ${md5}_MD5. Do not include path separators.",
        "新附件名称模板。变量：${md5}、${md5:N}、${originalname}、${notename}、${date}、${unique}。默认：${md5}_MD5。不要包含路径分隔符。"
      ),
      placeholder: "${md5}_MD5",
      value: DEFAULT_SETTINGS.FileNameTemplate,
    },
    {
      key: "pathInTags",
      type: "select",
      group: groupFolders,
      options: [
        ["fullDirPath", t("settings.pathInTags.fullDirPath", "Full path", "完整路径")],
        ["onlyRelative", t("settings.pathInTags.onlyRelative", "Relative to note", "相对于笔记")],
        ["baseFileName", t("settings.pathInTags.baseFileName", "Only filename", "仅文件名")],
      ],
      label: t("settings.pathInTags.label", "How to write paths in links", "链接中路径的写法"),
      help: t(
        "settings.pathInTags.help",
        "Choose whether links contain full workspace paths, paths relative to the note, or only the file name.",
        "选择链接中写入完整工作区路径、相对笔记的路径，还是仅文件名。"
      ),
      value: DEFAULT_SETTINGS.pathInTags,
    },
    {
      key: "DateFormat",
      type: "text",
      group: groupFolders,
      label: t("settings.DateFormat.label", "Date format", "日期格式"),
      help: t(
        "settings.DateFormat.help",
        "Moment-style format for the ${date} variable, e.g. YYYY-MM-DD. Supports YYYY, YY, MMMM, MMM, MM, M, DD, D, Do, dddd, ddd, HH, H, hh, h, mm, m, ss, s, A, a.",
        "${date} 变量的日期格式，例如 YYYY-MM-DD。支持 YYYY、YY、MMMM、MMM、MM、M、DD、D、Do、dddd、ddd、HH、H、hh、h、mm、m、ss、s、A、a。"
      ),
      placeholder: "YYYY MM DD",
      value: DEFAULT_SETTINGS.DateFormat,
    },
    {
      key: "includeps",
      type: "text",
      group: groupFilters,
      label: t("settings.includeps.label", "Include file types", "包含的文件类型"),
      help: t(
        "settings.includeps.help",
        "Pipe-separated extensions to process, e.g. md|canvas.",
        "要处理的扩展名，用竖线分隔，例如 md|canvas。"
      ),
      placeholder: "md|canvas",
      value: DEFAULT_SETTINGS.includeps,
    },
    {
      key: "ExcludedFoldersList",
      type: "textarea",
      rows: 3,
      group: groupFilters,
      label: t("settings.ExcludedFoldersList.label", "Excluded folders", "排除的文件夹"),
      help: t(
        "settings.ExcludedFoldersList.help",
        "One workspace folder path per line. Notes in these folders are skipped by automatic processing.",
        "每行一个工作区文件夹路径。这些文件夹中的笔记不会被自动处理。"
      ),
      placeholder: "Inbox/Web clippings",
      value: DEFAULT_SETTINGS.ExcludedFoldersList,
    },
    {
      key: "UrlExcludeRegexps",
      type: "textarea",
      rows: 3,
      group: groupFilters,
      label: t("settings.UrlExcludeRegexps.label", "URL exclude regexps", "URL 排除正则表达式"),
      help: t(
        "settings.UrlExcludeRegexps.help",
        "One case-insensitive regexp per line. Matching URLs are left untouched.",
        "每行一个不区分大小写的正则表达式。匹配的 URL 保持不变。"
      ),
      placeholder: "^https://example\\.com/.*",
      value: DEFAULT_SETTINGS.UrlExcludeRegexps,
    },
    {
      key: "ignoredExt",
      type: "text",
      group: groupFilters,
      label: t("settings.ignoredExt.label", "Excluded extensions", "排除的扩展名"),
      help: t(
        "settings.ignoredExt.help",
        "Pipe-separated extensions that are never downloaded, e.g. cnt|php|htm|html.",
        "永不下载的扩展名，用竖线分隔，例如 cnt|php|htm|html。"
      ),
      placeholder: "cnt|php|htm|html",
      value: DEFAULT_SETTINGS.ignoredExt,
    },
    {
      key: "downUnknown",
      type: "boolean",
      group: groupFilters,
      label: t("settings.downUnknown.label", "Download unknown file types", "下载未知文件类型"),
      help: t(
        "settings.downUnknown.help",
        "Download files whose type cannot be detected and save them with the .unknown extension.",
        "下载无法识别类型的文件，并以 .unknown 扩展名保存。"
      ),
      value: DEFAULT_SETTINGS.downUnknown,
    },
    {
      key: "tryCount",
      type: "number",
      min: 1,
      max: 6,
      group: groupProcessing,
      label: t(
        "settings.tryCount.label",
        "Download attempts per attachment",
        "每个附件的下载尝试次数"
      ),
      help: t(
        "settings.tryCount.help",
        "Try up to this many times when a download fails, rotating between the origin and frontmatter 'source' as referer.",
        "下载失败时最多尝试这么多次，在来源域与 frontmatter 'source' 之间轮换 referer。"
      ),
      value: DEFAULT_SETTINGS.tryCount,
    },
    {
      key: "filesizeLimit",
      type: "number",
      min: 0,
      group: groupFilters,
      label: t("settings.filesizeLimit.label", "Minimum file size (KB)", "文件大小下限（KB）"),
      help: t(
        "settings.filesizeLimit.help",
        "Skip files smaller than this value in KB. Set 0 for no limit.",
        "跳过小于此值（KB）的文件。设为 0 表示不限制。"
      ),
      value: DEFAULT_SETTINGS.filesizeLimit,
    },
    {
      key: "removeOrphansCompl",
      type: "boolean",
      group: groupOrphans,
      label: t("settings.removeOrphansCompl.label", "Remove files completely", "彻底删除文件"),
      help: t(
        "settings.removeOrphansCompl.help",
        "Delete orphaned files permanently instead of moving them to the trash.",
        "永久删除孤立文件，而不是移至回收站。"
      ),
      value: DEFAULT_SETTINGS.removeOrphansCompl,
    },
    {
      key: "removeMediaFolder",
      type: "boolean",
      group: groupOrphans,
      label: t(
        "settings.removeMediaFolder.label",
        "Move or rename the media folder with the note",
        "随笔记移动或重命名媒体文件夹"
      ),
      help: t(
        "settings.removeMediaFolder.help",
        "When a note is deleted or renamed, move its per-note attachment folder to the trash or rename it. Works when saving next to the note with a ${notename} folder and relative links.",
        "笔记被删除或重命名时，将其专属附件文件夹移至回收站或重命名。仅在“笔记旁指定文件夹”且文件夹包含 ${notename}、链接为相对路径时生效。"
      ),
      value: DEFAULT_SETTINGS.removeMediaFolder,
    },
    {
      key: "debug",
      type: "boolean",
      group: groupAdvanced,
      advanced: true,
      label: t("settings.debug.label", "Debug logging", "调试日志"),
      help: t(
        "settings.debug.help",
        "Write diagnostic messages to the console.",
        "在控制台输出诊断信息。"
      ),
      value: DEFAULT_SETTINGS.debug,
    },
  ];
}

module.exports = {
  async activate(ctx) {
    const t = (key, en, zh) => {
      try {
        return ctx.i18n && typeof ctx.i18n.t === "function"
          ? ctx.i18n.t(key, { en, zh })
          : en;
      } catch (_error) {
        return en;
      }
    };
    const tf = (key, en, zh, vars) => {
      let text = t(key, en, zh);
      if (vars) {
        const keys = Object.keys(vars);
        for (let i = 0; i < keys.length; i++) {
          text = text.split("{" + keys[i] + "}").join(String(vars[keys[i]]));
        }
      }
      return text;
    };

    cleanupFns = [];
    let alive = true;
    let settings = normalizeSettings(null);
    let autoDebounce = null;
    const autoPending = new Set();
    const pendingDeletes = new Map();
    const recentCreates = new Map();
    let queue = Promise.resolve();

    function notice(message, options) {
      try {
        ctx.ui.notice(message, options || {});
      } catch (error) {
        console.warn("[local-images-plus] notice failed:", error);
      }
    }

    function reportError(error) {
      const detail =
        error && error.message ? String(error.message) : String(error == null ? "" : error);
      console.warn("[local-images-plus]", error);
      notice(t("notice.errorPrefix", "Local Images Plus error: ", "本地图片 Plus 出错：") + detail, {
        kind: "error",
      });
    }

    function getActivePath() {
      try {
        const path = ctx.active && typeof ctx.active.path === "function" ? ctx.active.path() : null;
        return typeof path === "string" && path.length > 0 ? path : null;
      } catch (_error) {
        return null;
      }
    }

    function isActiveReadOnly() {
      try {
        return (
          ctx.active &&
          typeof ctx.active.isReadOnly === "function" &&
          ctx.active.isReadOnly() === true
        );
      } catch (_error) {
        return false;
      }
    }

    function enqueue(task) {
      const run = queue.then(task, task);
      queue = run.then(
        () => undefined,
        () => undefined
      );
      return run;
    }

    async function loadSettings() {
      try {
        const raw = await ctx.settings.get();
        settings = normalizeSettings(raw);
      } catch (error) {
        console.warn("[local-images-plus] Failed to load settings:", error);
        settings = normalizeSettings(null);
      }
      DEBUG_ENABLED = settings.debug;
    }

    function setupAutoDebounce() {
      if (autoDebounce && typeof autoDebounce.cancel === "function") {
        try {
          autoDebounce.cancel();
        } catch (_error) {
          // ignore
        }
      }
      const wait = Math.max(1, settings.realTimeUpdateInterval) * 1000;
      autoDebounce = ctx.timers.debounce(() => {
        void flushAuto();
      }, wait);
    }

    function scheduleAuto(path) {
      if (!alive || !path || !settings.realTimeUpdate) return;
      autoPending.add(path);
      if (autoDebounce) autoDebounce();
    }

    async function processNotePath(notePath, opts) {
      return enqueue(async () => {
        const result = createResult();
        if (!alive || !notePath) return result;
        try {
          const stat =
            typeof ctx.vault.stat === "function" ? await ctx.vault.stat(notePath) : null;
          if (stat && stat.readonly) {
            result.readOnly = true;
            return result;
          }
        } catch (error) {
          debugLog("stat failed:", notePath, error);
        }
        let wrote = false;
        await ctx.vault.process(notePath, async (current) => {
          const plan = await planNoteTransform(
            ctx,
            settings,
            notePath,
            current,
            opts || {},
            result
          );
          if (!plan.changed) return null;
          wrote = true;
          return plan.content;
        });
        result.changed = wrote;
        return result;
      });
    }

    function hadWork(result) {
      return (
        result.changed ||
        result.downloaded > 0 ||
        result.svgs > 0 ||
        result.localCompressed > 0 ||
        result.localRenamed > 0 ||
        result.htmlConverted
      );
    }

    function reportResult(result, notePath, manual) {
      if (result.readOnly) {
        if (manual) {
          notice(
            t(
              "notice.readOnly",
              "This document is read-only and cannot be changed.",
              "本文档为只读，无法修改。"
            ),
            { kind: "error" }
          );
        }
        return;
      }
      const worked = hadWork(result);
      if (manual) {
        if (result.failed > 0 && worked) {
          notice(
            tf(
              "notice.someFailed",
              "{n} attachment(s) could not be downloaded. Try adding a referer in frontmatter 'source' field.\n{p}",
              "{n} 个附件无法下载。请尝试在 frontmatter 的 'source' 字段中添加 referer。\n{p}",
              { n: result.failed, p: notePath }
            ),
            { kind: "warning" }
          );
        } else if (result.failed > 0) {
          notice(
            tf(
              "notice.allFailed",
              "Failed to localize {n} attachment(s) in '{p}'.",
              "无法本地化 '{p}' 中的 {n} 个附件。",
              { n: result.failed, p: notePath }
            ),
            { kind: "warning" }
          );
        } else if (worked) {
          notice(
            tf(
              "notice.processed",
              "Attachments for '{p}' were processed.",
              "已处理 '{p}' 的附件。",
              { p: notePath }
            ),
            { kind: "success" }
          );
        } else if (result.scanned === 0) {
          notice(
            t(
              "notice.noneFound",
              "No remote attachments found to localize.",
              "未找到可本地化的远程附件。"
            ),
            { kind: "info" }
          );
        } else if (result.skipped > 0) {
          notice(
            tf(
              "notice.skippedAll",
              "All matched attachments were skipped in '{p}'.",
              "'{p}' 中匹配的附件均已跳过。",
              { p: notePath }
            ),
            { kind: "info" }
          );
        } else {
          notice(
            tf(
              "notice.noChanges",
              "Nothing was changed in '{p}'.",
              "'{p}' 没有需要更改的内容。",
              { p: notePath }
            ),
            { kind: "info" }
          );
        }
        return;
      }

      if (!settings.showNotifications) return;
      if (!worked) return;
      if (result.failed > 0) {
        notice(
          tf(
            "notice.someFailed",
            "{n} attachment(s) could not be downloaded. Try adding a referer in frontmatter 'source' field.\n{p}",
            "{n} 个附件无法下载。请尝试在 frontmatter 的 'source' 字段中添加 referer。\n{p}",
            { n: result.failed, p: notePath }
          ),
          { kind: "warning" }
        );
      } else {
        notice(
          tf(
            "notice.processed",
            "Attachments for '{p}' were processed.",
            "已处理 '{p}' 的附件。",
            { p: notePath }
          ),
          { kind: "success" }
        );
      }
    }

    async function flushAuto() {
      if (!alive) return;
      const paths = Array.from(autoPending);
      autoPending.clear();
      for (let i = 0; i < paths.length; i++) {
        if (!alive) break;
        const path = paths[i];
        try {
          if (!settings.realTimeUpdate) continue;
          if (isHiddenPath(path)) continue;
          if (!isIncludedFile(path, settings)) continue;
          if (isExcludedFolderPath(path, settings)) continue;
          const stat =
            typeof ctx.vault.stat === "function" ? await ctx.vault.stat(path) : null;
          if (!stat || stat.readonly) continue;
          const content = await ctx.vault.read(path);
          if (!mightContainMedia(content, settings)) continue;
          const result = await processNotePath(path, {});
          reportResult(result, path, false);
        } catch (error) {
          console.warn("[local-images-plus] Automatic processing failed:", path, error);
        }
      }
    }

    async function collectAllNotePaths() {
      const paths = [];
      const seen = new Set();
      const list = await ctx.vault.list();
      for (let i = 0; i < list.length; i++) {
        const file = list[i];
        const path = file && file.path;
        if (!path || seen.has(path) || isHiddenPath(path)) continue;
        if (!isMarkdownPath(path)) continue;
        if (!isIncludedFile(path, settings)) continue;
        seen.add(path);
        paths.push(path);
      }
      if (settings.processCanvas && parseIncludedExts(settings).indexOf("canvas") !== -1) {
        try {
          const attachments = await ctx.vault.attachments();
          for (let i = 0; i < attachments.length; i++) {
            const file = attachments[i];
            const path = file && file.path;
            if (!path || seen.has(path)) continue;
            if (!isCanvasPath(path)) continue;
            seen.add(path);
            paths.push(path);
          }
        } catch (error) {
          debugLog("attachments() failed while collecting canvases:", error);
        }
      }
      return paths;
    }

    async function localizeCurrent() {
      try {
        const path = getActivePath();
        if (!path) {
          notice(
            t(
              "notice.openNoteFirst",
              "Open a saved note first.",
              "请先打开一条已保存的笔记。"
            ),
            { kind: "error" }
          );
          return;
        }
        if (isActiveReadOnly()) {
          notice(
            t(
              "notice.readOnly",
              "This document is read-only and cannot be changed.",
              "本文档为只读，无法修改。"
            ),
            { kind: "error" }
          );
          return;
        }
        const result = await processNotePath(path, {});
        reportResult(result, path, true);
      } catch (error) {
        reportError(error);
      }
    }

    async function localizeAll() {
      try {
        const paths = await collectAllNotePaths();
        if (paths.length === 0) {
          notice(
            t("notice.noNotes", "No matching notes found.", "未找到匹配的笔记。"),
            { kind: "info" }
          );
          return;
        }
        const ok = await ctx.ui.confirm({
          title: t("confirm.localizeAll.title", "Localize all notes", "本地化所有笔记"),
          message: tf(
            "confirm.localizeAll.message",
            "Localize attachments for {n} note(s)? This can change many notes at once.",
            "要为 {n} 条笔记本地化附件吗？这会同时修改多条笔记。",
            { n: paths.length }
          ),
          confirmLabel: t("confirm.localizeAll.confirm", "Localize all", "全部本地化"),
          cancelLabel: t("common.cancel", "Cancel", "取消"),
        });
        if (!ok) return;
        if (settings.showNotifications) {
          notice(
            tf(
              "notice.processingAll",
              "Processing {n} note(s)...",
              "正在处理 {n} 条笔记…",
              { n: paths.length }
            ),
            { kind: "info" }
          );
        }
        let changedCount = 0;
        let downloaded = 0;
        let failedAttachments = 0;
        let failedNotes = 0;
        for (let i = 0; i < paths.length; i++) {
          if (!alive) break;
          const path = paths[i];
          try {
            const stat =
              typeof ctx.vault.stat === "function" ? await ctx.vault.stat(path) : null;
            if (stat && stat.readonly) continue;
            const res = await processNotePath(path, {});
            if (hadWork(res)) changedCount++;
            downloaded += res.downloaded;
            failedAttachments += res.failed;
            if (res.failed > 0) failedNotes++;
          } catch (error) {
            console.warn("[local-images-plus] Failed to process note:", path, error);
            failedNotes++;
          }
        }
        const failures = Math.max(failedAttachments, failedNotes);
        if (failures > 0) {
          notice(
            tf(
              "notice.allDoneWithFailures",
              "Processed {notes} note(s), localized {count} attachment(s); {failed} could not be downloaded.",
              "已处理 {notes} 条笔记，本地化 {count} 个附件；{failed} 个无法下载。",
              { notes: changedCount, count: downloaded, failed: failures }
            ),
            { kind: "warning" }
          );
        } else {
          notice(
            tf(
              "notice.allDone",
              "Processed {notes} note(s), localized {count} attachment(s).",
              "已处理 {notes} 条笔记，本地化 {count} 个附件。",
              { notes: changedCount, count: downloaded }
            ),
            { kind: "success" }
          );
        }
      } catch (error) {
        reportError(error);
      }
    }

    async function downloadSingleMatch(path, target) {
      const url = normalizeRemoteUrl(target.innerLink || target.link);
      const result = await processNotePath(path, { singleTarget: url });
      if (result.readOnly) {
        notice(
          t(
            "notice.readOnly",
            "This document is read-only and cannot be changed.",
            "本文档为只读，无法修改。"
          ),
          { kind: "error" }
        );
        return;
      }
      if (result.failed > 0 && !hadWork(result)) {
        const first = result.failures && result.failures[0];
        const detail = first && first.error ? first.error : "";
        notice(
          tf(
            "notice.singleFailed",
            "Single image download failed: {error}",
            "单张图片下载失败：{error}",
            { error: detail || tf("notice.unknownError", "Unknown error", "未知错误", {}) }
          ),
          { kind: "error" }
        );
      } else if (hadWork(result)) {
        if (result.failed > 0) {
          notice(
            tf(
              "notice.someFailed",
              "{n} attachment(s) could not be downloaded. Try adding a referer in frontmatter 'source' field.\n{p}",
              "{n} 个附件无法下载。请尝试在 frontmatter 的 'source' 字段中添加 referer。\n{p}",
              { n: result.failed, p: path }
            ),
            { kind: "warning" }
          );
        } else {
          notice(
            tf(
              "notice.imageDownloaded",
              "Image downloaded and linked in '{p}'.",
              "图片已下载并在 '{p}' 中链接。",
              { p: path }
            ),
            { kind: "success" }
          );
        }
      } else {
        notice(
          tf(
            "notice.remoteNotFound",
            "Remote image not found in '{p}' or it is already local.",
            "在 '{p}' 中未找到远程图片或其已为本地图片。",
            { p: path }
          ),
          { kind: "info" }
        );
      }
    }

    async function localizeAtCursor() {
      try {
        const path = getActivePath();
        if (!path) {
          notice(
            t("notice.openNoteFirst", "Open a saved note first.", "请先打开一条已保存的笔记。"),
            { kind: "error" }
          );
          return;
        }
        if (isActiveReadOnly()) {
          notice(
            t(
              "notice.readOnly",
              "This document is read-only and cannot be changed.",
              "本文档为只读，无法修改。"
            ),
            { kind: "error" }
          );
          return;
        }
        const text = ctx.active.text();
        let pos = 0;
        try {
          pos = ctx.active.cursor().pos;
        } catch (_error) {
          pos = 0;
        }
        const target = findRemoteMediaAt(text, pos, settings);
        if (!target) {
          notice(
            t(
              "notice.noRemoteAtCursor",
              "No remote media link at the cursor.",
              "光标处没有远程媒体链接。"
            ),
            { kind: "info" }
          );
          return;
        }
        await downloadSingleMatch(path, target);
      } catch (error) {
        reportError(error);
      }
    }

    async function folderHasAnyFiles(folder) {
      if (!folder) return false;
      try {
        const list = await ctx.vault.list();
        for (let i = 0; i < list.length; i++) {
          const path = list[i].path;
          if (path === folder || path.startsWith(folder + "/")) return true;
        }
        const attachments = await ctx.vault.attachments();
        for (let i = 0; i < attachments.length; i++) {
          const path = attachments[i].path;
          if (path === folder || path.startsWith(folder + "/")) return true;
        }
      } catch (error) {
        debugLog("folderHasAnyFiles failed:", folder, error);
      }
      return false;
    }

    function containsAttachmentFolderRef(content, rendered) {
      if (!content || !rendered) return false;
      if (content.indexOf(rendered) !== -1) return true;
      try {
        if (content.indexOf(encodeURI(rendered)) !== -1) return true;
      } catch (_error) {
        // ignore encoding failure
      }
      return false;
    }

    function cancelPendingDelete(path) {
      const entry = pendingDeletes.get(path);
      if (!entry) return null;
      pendingDeletes.delete(path);
      try {
        ctx.timers.clear(entry.timerId);
      } catch (_error) {
        // ignore
      }
      return entry;
    }

    async function finalizePendingDelete(oldPath) {
      const entry = pendingDeletes.get(oldPath);
      if (!entry) return;
      pendingDeletes.delete(oldPath);
      try {
        if (await ctx.vault.exists(oldPath)) return;
        if (!(await folderHasAnyFiles(entry.folder))) return;
        if (typeof ctx.vault.trash !== "function") {
          notice(
            t(
              "notice.trashUnavailable",
              "Trash is not available in this host; the attachment folder was kept.",
              "当前宿主不支持回收站，附件文件夹已保留。"
            ),
            { kind: "warning" }
          );
          return;
        }
        await ctx.vault.trash(entry.folder);
        if (settings.showNotifications) {
          notice(
            tf(
              "notice.folderTrashed",
              "Attachment folder {p} was moved to the trash.",
              "附件文件夹 {p} 已移至回收站。",
              { p: entry.folder }
            ),
            { kind: "info" }
          );
        }
      } catch (error) {
        console.warn("[local-images-plus] Failed to remove attachment folder:", error);
        notice(
          tf(
            "notice.folderMoveFailed",
            "Cannot move attachment folder: {error}",
            "无法移动附件文件夹：{error}",
            { error: error && error.message ? error.message : String(error) }
          ),
          { kind: "warning" }
        );
      }
    }

    async function handleVaultDelete(path) {
      try {
        if (!path || isHiddenPath(path)) return;
        if (!settings.removeMediaFolder) return;
        if (settings.saveAttE !== "nextToNoteS") return;
        if (!isMarkdownPath(path) || !isIncludedFile(path, settings)) return;
        if (typeof ctx.vault.exists === "function" && (await ctx.vault.exists(path))) {
          return;
        }
        const template = settings.mediaRootDir || "";
        if (!basename(template).includes("${notename}") || template.includes("${date}")) {
          return;
        }
        const noteName = stem(path);
        const rendered = renderNameTemplate(
          template,
          { notename: noteName, date: "", unique: "" },
          "path"
        );
        const folder = joinPath(dirname(path), rendered);
        if (!folder) return;
        if (!(await folderHasAnyFiles(folder))) return;

        // Hosts may surface a rename as delete(old) + create(new); pair them first.
        const now = Date.now();
        for (const entry of Array.from(recentCreates.entries())) {
          const newPath = entry[0];
          const record = entry[1];
          if (now - record.at > 3000) {
            recentCreates.delete(newPath);
            continue;
          }
          if (containsAttachmentFolderRef(record.content, rendered)) {
            recentCreates.delete(newPath);
            await handleVaultRename(newPath, path);
            return;
          }
        }

        const timerId = ctx.timers.setTimeout(() => {
          void finalizePendingDelete(path);
        }, 900);
        pendingDeletes.set(path, { folder, oldRendered: rendered, timerId });
      } catch (error) {
        console.warn("[local-images-plus] Failed to schedule attachment folder cleanup:", error);
      }
    }

    async function handleVaultCreate(path) {
      try {
        if (!path || isHiddenPath(path)) return;
        if (!settings.removeMediaFolder) return;
        if (!isMarkdownPath(path) || !isIncludedFile(path, settings)) return;
        if (
          settings.saveAttE !== "nextToNoteS" ||
          settings.pathInTags !== "onlyRelative"
        ) {
          return;
        }
        const template = settings.mediaRootDir || "";
        if (!basename(template).includes("${notename}") || template.includes("${date}")) {
          return;
        }
        let content = null;
        try {
          content = await ctx.vault.read(path);
        } catch (_error) {
          return;
        }
        if (content === null) return;

        if (pendingDeletes.size > 0) {
          for (const oldPath of Array.from(pendingDeletes.keys())) {
            const entry = pendingDeletes.get(oldPath);
            if (!entry) continue;
            if (
              typeof ctx.vault.exists === "function" &&
              (await ctx.vault.exists(oldPath))
            ) {
              cancelPendingDelete(oldPath);
              continue;
            }
            if (containsAttachmentFolderRef(content, entry.oldRendered)) {
              cancelPendingDelete(oldPath);
              await handleVaultRename(path, oldPath);
              return;
            }
          }
        }
        const stamp = Date.now();
        recentCreates.set(path, { at: stamp, content });
        ctx.timers.setTimeout(() => {
          const current = recentCreates.get(path);
          if (current && current.at === stamp) recentCreates.delete(path);
        }, 3000);
      } catch (error) {
        debugLog("handleVaultCreate failed:", error);
      }
    }

    async function handleVaultRename(newPath, oldPath) {
      try {
        if (!newPath || !oldPath || isHiddenPath(newPath) || isHiddenPath(oldPath)) {
          return;
        }
        cancelPendingDelete(oldPath);
        if (!settings.removeMediaFolder) return;
        if (settings.saveAttE !== "nextToNoteS" || settings.pathInTags !== "onlyRelative") {
          return;
        }
        if (!isMarkdownPath(newPath) || !isIncludedFile(newPath, settings)) return;
        if (isExcludedFolderPath(newPath, settings)) return;
        const template = settings.mediaRootDir || "";
        if (!basename(template).includes("${notename}") || template.includes("${date}")) {
          return;
        }
        const oldName = stem(oldPath);
        const newName = stem(newPath);
        if (oldName === newName && dirname(oldPath) === dirname(newPath)) return;
        const oldRendered = renderNameTemplate(
          template,
          { notename: oldName, date: "", unique: "" },
          "path"
        );
        const newRendered = renderNameTemplate(
          template,
          { notename: newName, date: "", unique: "" },
          "path"
        );
        const oldFolder = joinPath(dirname(oldPath), oldRendered);
        const newFolder = joinPath(dirname(newPath), newRendered);
        if (!oldFolder || oldFolder === newFolder) return;
        if (!(await folderHasAnyFiles(oldFolder))) return;
        try {
          await ensureDir(ctx, dirname(newFolder));
          await ctx.vault.rename(oldFolder, newFolder);
        } catch (moveError) {
          // Fallback for hosts whose rename() only handles files.
          const movedFiles = [];
          try {
            const attachments = await ctx.vault.attachments();
            for (let i = 0; i < attachments.length; i++) {
              const p = attachments[i].path;
              if (p.startsWith(oldFolder + "/")) {
                movedFiles.push([p, joinPath(newFolder, p.slice(oldFolder.length + 1))]);
              }
            }
          } catch (_error) {
            // ignore listing failure
          }
          if (movedFiles.length === 0) throw moveError;
          for (let i = 0; i < movedFiles.length; i++) {
            await ensureDir(ctx, dirname(movedFiles[i][1]));
            await ctx.vault.rename(movedFiles[i][0], movedFiles[i][1]);
          }
        }
        if (settings.showNotifications) {
          notice(
            tf(
              "notice.folderRenamed",
              "Attachment folder was renamed to {p}",
              "附件文件夹已重命名为 {p}",
              { p: newFolder }
            ),
            { kind: "info" }
          );
        }
        const oldPrefix = cleanRelPath(oldRendered);
        const newPrefix = cleanRelPath(newRendered);
        if (oldPrefix && newPrefix && oldPrefix !== newPrefix) {
          await ctx.vault.process(newPath, (current) => {
            const updated = replaceAttachmentFolderInLinks(current, oldPrefix, newPrefix);
            return updated === current ? null : updated;
          });
        }
      } catch (error) {
        console.warn("[local-images-plus] Failed to move attachment folder:", error);
        notice(
          tf(
            "notice.folderMoveFailed",
            "Cannot move attachment folder: {error}",
            "无法移动附件文件夹：{error}",
            { error: error && error.message ? error.message : String(error) }
          ),
          { kind: "warning" }
        );
      }
    }

    async function deleteOrphanFiles(paths) {
      let trashed = 0;
      let deleted = 0;
      let failed = 0;
      for (let i = 0; i < paths.length; i++) {
        const path = paths[i];
        try {
          if (settings.removeOrphansCompl) {
            await ctx.vault.remove(path);
            deleted++;
          } else if (typeof ctx.vault.trash === "function") {
            await ctx.vault.trash(path);
            trashed++;
          } else {
            failed++;
          }
        } catch (error) {
          failed++;
          console.warn("[local-images-plus] Failed to remove orphan:", path, error);
        }
      }
      return { trashed, deleted, failed };
    }

    function reportOrphanRemoval(removal, total) {
      const removed = removal.trashed + removal.deleted;
      if (removed > 0) {
        const modeText = settings.removeOrphansCompl
          ? t("orphan.modeDeleted", "were deleted permanently.", "已被永久删除。")
          : t("orphan.modeTrashed", "were moved to the trash.", "已移至回收站。");
        notice(
          tf(
            "notice.orphansRemoved",
            "{n} file(s) {mode}",
            "{n} 个文件{mode}",
            { n: removed, mode: modeText }
          ),
          { kind: removal.failed > 0 ? "warning" : "success" }
        );
      }
      if (removal.failed > 0) {
        notice(
          tf(
            "notice.orphansFailed",
            "Could not remove {n} of {total} orphan file(s).",
            "无法移除 {total} 个孤立文件中的 {n} 个。",
            { n: removal.failed, total }
          ),
          { kind: "warning" }
        );
      }
    }

    async function removeOrphansFromNoteFolder() {
      try {
        const path = getActivePath();
        if (!path) {
          notice(
            t(
              "notice.openNoteFirst",
              "Open a saved note first.",
              "请先打开一条已保存的笔记。"
            ),
            { kind: "error" }
          );
          return;
        }
        if (settings.saveAttE !== "nextToNoteS") {
          notice(
            t(
              "notice.orphanNoteSettings",
              "This command requires saving attachments next to the note with a folder name containing ${notename} and no ${date}. Change the folder settings first.",
              "此命令需要启用“笔记旁指定文件夹”保存附件，且文件夹名包含 ${notename}、不含 ${date}。请先更改文件夹设置。"
            ),
            { kind: "warning" }
          );
          return;
        }
        const template = settings.mediaRootDir || "";
        if (!basename(template).endsWith("${notename}") || template.includes("${date}")) {
          notice(
            t(
              "notice.orphanNoteSettings",
              "This command requires saving attachments next to the note with a folder name containing ${notename} and no ${date}. Change the folder settings first.",
              "此命令需要启用“笔记旁指定文件夹”保存附件，且文件夹名包含 ${notename}、不含 ${date}。请先更改文件夹设置。"
            ),
            { kind: "warning" }
          );
          return;
        }
        if (!settings.removeOrphansCompl && typeof ctx.vault.trash !== "function") {
          notice(
            t(
              "notice.trashNotAvailableForOrphans",
              "This host cannot move files to the trash. Enable 'Remove files completely' first.",
              "当前宿主无法将文件移至回收站。请先启用“彻底删除文件”。"
            ),
            { kind: "error" }
          );
          return;
        }
        const noteName = stem(path);
        const rendered = renderNameTemplate(
          template,
          { notename: noteName, date: "", unique: "" },
          "path"
        );
        const folder = joinPath(dirname(path), rendered);
        const attachments = await ctx.vault.attachments();
        const candidates = attachments.filter(
          (file) => dirname(file.path) === folder && file.path !== path
        );
        if (candidates.length === 0) {
          notice(
            tf(
              "notice.folderEmpty",
              "The attachment folder '{p}' does not exist or has no files.",
              "附件文件夹 '{p}' 不存在或没有文件。",
              { p: folder }
            ),
            { kind: "warning" }
          );
          return;
        }
        const content = await ctx.vault.read(path);
        const isCanvas = isCanvasPath(path);
        const fmPart = isCanvas ? "" : splitFrontmatter(content)[0];
        const refs = collectReferencesFromContent(content, isCanvas, fmPart);
        const orphans = candidates.filter(
          (file) => !isAttachmentReferenced(file.path, refs)
        );
        if (orphans.length === 0) {
          notice(
            t("notice.noOrphans", "No orphaned files found!", "未找到孤立附件！"),
            { kind: "info" }
          );
          return;
        }
        const ok = await ctx.ui.confirm({
          title: t("orphan.confirm.title", "Remove orphaned attachments", "移除孤立附件"),
          message: tf(
            "orphan.confirm.messageNote",
            "Remove {n} orphan file(s) from '{p}'?",
            "要从 '{p}' 移除 {n} 个孤立文件吗？",
            { n: orphans.length, p: folder }
          ),
          confirmLabel: t("orphan.confirm.remove", "Remove", "移除"),
          cancelLabel: t("common.cancel", "Cancel", "取消"),
          danger: true,
        });
        if (!ok) return;
        const removal = await deleteOrphanFiles(orphans.map((file) => file.path));
        reportOrphanRemoval(removal, orphans.length);
      } catch (error) {
        reportError(error);
      }
    }

    async function collectAllReferences() {
      const refs = new Set();
      const addFrom = (source) => {
        source.forEach((value) => refs.add(value));
      };
      const list = await ctx.vault.list();
      for (let i = 0; i < list.length; i++) {
        const path = list[i].path;
        if (!isMarkdownPath(path)) continue;
        try {
          const content = await ctx.vault.read(path);
          const fmPart = splitFrontmatter(content)[0];
          addFrom(collectReferencesFromContent(content, false, fmPart));
        } catch (error) {
          debugLog("Cannot scan references in", path, error);
        }
      }
      if (settings.processCanvas) {
        try {
          const attachments = await ctx.vault.attachments();
          for (let i = 0; i < attachments.length; i++) {
            const path = attachments[i].path;
            if (!isCanvasPath(path)) continue;
            try {
              const content = await ctx.vault.read(path);
              addFrom(collectReferencesFromContent(content, true, ""));
            } catch (error) {
              debugLog("Cannot scan references in canvas", path, error);
            }
          }
        } catch (error) {
          debugLog("attachments() failed while scanning canvases:", error);
        }
      }
      return refs;
    }

    async function removeOrphansInFolder() {
      try {
        if (!settings.removeOrphansCompl && typeof ctx.vault.trash !== "function") {
          notice(
            t(
              "notice.trashNotAvailableForOrphans",
              "This host cannot move files to the trash. Enable 'Remove files completely' first.",
              "当前宿主无法将文件移至回收站。请先启用“彻底删除文件”。"
            ),
            { kind: "error" }
          );
          return;
        }
        const configured = String(settings.mediaRootDir || "");
        const defaultFolder = configured.includes("${") ? "" : cleanRelPath(configured);
        const input = await ctx.ui.input({
          title: t(
            "orphan.folder.title",
            "Remove orphaned attachments in a folder",
            "移除指定文件夹中的孤立附件"
          ),
          message: t(
            "orphan.folder.message",
            "Enter a workspace folder path (for example assets). Unreferenced files in it are removed after confirmation.",
            "输入工作区内的文件夹路径（例如 assets）。确认后会移除其中未被引用的文件。"
          ),
          value: defaultFolder,
          placeholder: "assets",
          confirmLabel: t("orphan.folder.scan", "Scan folder", "扫描文件夹"),
          cancelLabel: t("common.cancel", "Cancel", "取消"),
          validate: (value) => {
            const text = String(value == null ? "" : value).trim();
            if (!text) {
              return t(
                "orphan.folder.required",
                "Please enter a folder path.",
                "请输入文件夹路径。"
              );
            }
            if (!cleanRelPath(text)) {
              return t(
                "orphan.folder.invalid",
                "The workspace root cannot be used.",
                "不能使用工作区根目录。"
              );
            }
            return null;
          },
        });
        if (input === null) return;
        const folder = cleanRelPath(input);
        const attachments = await ctx.vault.attachments();
        const candidates = attachments.filter((file) => dirname(file.path) === folder);
        if (candidates.length === 0) {
          notice(
            tf(
              "notice.folderEmpty",
              "The folder '{p}' does not exist or has no files.",
              "文件夹 '{p}' 不存在或没有文件。",
              { p: folder }
            ),
            { kind: "warning" }
          );
          return;
        }
        if (settings.showNotifications) {
          notice(
            t(
              "orphan.searching",
              "Searching for orphaned attachments...",
              "正在搜索孤立附件…"
            ),
            { kind: "info" }
          );
        }
        const refs = await collectAllReferences();
        const orphans = candidates.filter(
          (file) => !isAttachmentReferenced(file.path, refs)
        );
        if (orphans.length === 0) {
          notice(
            t("notice.noOrphans", "No orphaned files found!", "未找到孤立附件！"),
            { kind: "info" }
          );
          return;
        }
        const ok = await ctx.ui.confirm({
          title: t("orphan.confirm.title", "Remove orphaned attachments", "移除孤立附件"),
          message: tf(
            "orphan.confirm.messageFolder",
            "Remove {n} orphan file(s) from '{p}'?\nBe careful with shared attachment folders: files linked from HTML may also be listed.",
            "要从 '{p}' 移除 {n} 个孤立文件吗？\n请谨慎对待共享附件文件夹：通过 HTML 链接的文件也可能被列出。",
            { n: orphans.length, p: folder }
          ),
          confirmLabel: t("orphan.confirm.remove", "Remove", "移除"),
          cancelLabel: t("common.cancel", "Cancel", "取消"),
          danger: true,
        });
        if (!ok) return;
        const removal = await deleteOrphanFiles(orphans.map((file) => file.path));
        reportOrphanRemoval(removal, orphans.length);
      } catch (error) {
        reportError(error);
      }
    }

    async function convertSelectionToURI() {
      try {
        if (isActiveReadOnly()) {
          notice(
            t(
              "notice.readOnly",
              "This document is read-only and cannot be changed.",
              "本文档为只读，无法修改。"
            ),
            { kind: "error" }
          );
          return;
        }
        const selection = ctx.active.selection();
        if (!selection || selection.empty || !selection.text) {
          notice(
            t("notice.selectText", "Select some text first.", "请先选择文本。"),
            { kind: "info" }
          );
          return;
        }
        ctx.active.replaceSelection(encObsURI(selection.text));
      } catch (error) {
        reportError(error);
      }
    }

    async function convertSelectionToMD() {
      try {
        if (isActiveReadOnly()) {
          notice(
            t(
              "notice.readOnly",
              "This document is read-only and cannot be changed.",
              "本文档为只读，无法修改。"
            ),
            { kind: "error" }
          );
          return;
        }
        const selection = ctx.active.selection();
        if (!selection || selection.empty || !selection.text) {
          notice(
            t("notice.selectText", "Select some text first.", "请先选择文本。"),
            { kind: "info" }
          );
          return;
        }
        if (!ctx.markdown || typeof ctx.markdown.toMarkdown !== "function") {
          notice(
            t(
              "notice.htmlToMdUnavailable",
              "HTML to Markdown conversion is not available in this host version.",
              "当前宿主版本不支持 HTML 转 Markdown。"
            ),
            { kind: "error" }
          );
          return;
        }
        const markdown = ctx.markdown.toMarkdown(selection.text, { article: false });
        ctx.active.replaceSelection(markdown);
      } catch (error) {
        reportError(error);
      }
    }

    async function setTitleAsName() {
      try {
        const path = getActivePath();
        if (!path) {
          notice(
            t("notice.openNoteFirst", "Open a saved note first.", "请先打开一条已保存的笔记。"),
            { kind: "error" }
          );
          return;
        }
        if (isActiveReadOnly()) {
          notice(
            t(
              "notice.readOnly",
              "This document is read-only and cannot be changed.",
              "本文档为只读，无法修改。"
            ),
            { kind: "error" }
          );
          return;
        }
        const text = ctx.active.text();
        const match = text.match(/^#{1,6}[ \t]+(.+?)[ \t]*\r?$/m);
        if (!match) {
          notice(
            t("notice.noHeading", "No heading found in this note.", "本文档中没有标题。"),
            { kind: "warning" }
          );
          return;
        }
        let newName = trimAny(match[1], ["#", " "]);
        newName = cFileName(newName)
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 200)
          .replace(/[.\s]+$/, "")
          .trim();
        if (!newName) {
          notice(
            t("notice.emptyHeading", "The first heading is empty.", "第一个标题为空。"),
            { kind: "warning" }
          );
          return;
        }
        const folder = dirname(path);
        const desired = joinPath(folder, newName + ".md");
        if (desired === path) {
          notice(
            t(
              "notice.alreadyNamed",
              "The note already uses this heading as its name.",
              "笔记名称已与此标题一致。"
            ),
            { kind: "info" }
          );
          return;
        }
        let target = desired;
        if (await ctx.vault.exists(target)) {
          if (typeof ctx.vault.uniquePath === "function") {
            target = await ctx.vault.uniquePath(folder, newName + ".md");
          } else {
            let index = 1;
            while (await ctx.vault.exists(target)) {
              target = joinPath(folder, `${newName} (${index}).md`);
              index++;
            }
          }
        }
        await ctx.vault.rename(path, target);
        notice(
          tf("notice.renamed", "The note was renamed to {p}", "笔记已重命名为 {p}", {
            p: target,
          }),
          { kind: "success" }
        );
      } catch (error) {
        reportError(error);
      }
    }

    // -----------------------------------------------------------------------
    // Settings and UI registrations
    // -----------------------------------------------------------------------

    await loadSettings();
    ctx.settings.defineSchema(buildSettingsSchema(t));

    if (typeof ctx.settings.onChange === "function") {
      ctx.settings.onChange(async () => {
        const previousInterval = settings.realTimeUpdateInterval;
        await loadSettings();
        if (!settings.realTimeUpdate) autoPending.clear();
        if (previousInterval !== settings.realTimeUpdateInterval) setupAutoDebounce();
      });
    }

    ctx.ui.command({
      id: "localize-current",
      name: t(
        "command.localizeCurrent",
        "Localize attachments for the current note",
        "本地化当前笔记的附件"
      ),
      run: localizeCurrent,
    });

    ctx.ui.command({
      id: "localize-all",
      name: t(
        "command.localizeAll",
        "Localize attachments for all notes",
        "本地化所有笔记的附件"
      ),
      run: localizeAll,
    });

    ctx.ui.command({
      id: "localize-at-cursor",
      name: t(
        "command.localizeAtCursor",
        "Download remote media link at cursor",
        "下载光标处的远程媒体链接"
      ),
      run: localizeAtCursor,
    });

    ctx.ui.command({
      id: "remove-orphans-note-folder",
      name: t(
        "command.removeOrphansNote",
        "Remove orphaned attachments in this note's folder",
        "移除当前笔记附件文件夹中的孤立附件"
      ),
      run: removeOrphansFromNoteFolder,
    });

    ctx.ui.command({
      id: "remove-orphans-folder",
      name: t(
        "command.removeOrphansFolder",
        "Remove orphaned attachments in a folder...",
        "移除指定文件夹中的孤立附件…"
      ),
      run: removeOrphansInFolder,
    });

    ctx.ui.command({
      id: "convert-selection-to-uri",
      name: t("command.convertSelectionUri", "Convert selection to URI", "将选区转换为 URI"),
      run: convertSelectionToURI,
    });

    ctx.ui.command({
      id: "convert-selection-to-md",
      name: t(
        "command.convertSelectionMd",
        "Convert selection from HTML to Markdown",
        "将选区从 HTML 转换为 Markdown"
      ),
      run: convertSelectionToMD,
    });

    ctx.ui.command({
      id: "set-title-as-name",
      name: t(
        "command.setTitleAsName",
        "Set the first heading as the note name",
        "将第一个标题设为笔记名称"
      ),
      run: setTitleAsName,
    });

    ctx.ui.ribbon({
      title: t(
        "ribbon.localizeCurrent",
        "Localize attachments for the current note",
        "本地化当前笔记的附件"
      ),
      icon: '<path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14"/>',
      onClick: () => {
        void localizeCurrent();
      },
    });

    ctx.ui.menu({
      label: t("menu.downloadThisFile", "Download this media file", "下载此媒体文件"),
      icon: "download",
      when: "editor",
      enabled: (pos) => {
        try {
          if (!settings.contextMenuDownload) return false;
          const position =
            typeof pos === "number"
              ? pos
              : ctx.active && typeof ctx.active.cursor === "function"
                ? ctx.active.cursor().pos
                : 0;
          return Boolean(findRemoteMediaAt(ctx.active.text(), position, settings));
        } catch (_error) {
          return false;
        }
      },
      run: async (pos) => {
        try {
          if (!settings.contextMenuDownload) return;
          const path = getActivePath();
          if (!path) {
            notice(
              t(
                "notice.openNoteFirst",
                "Open a saved note first.",
                "请先打开一条已保存的笔记。"
              ),
              { kind: "error" }
            );
            return;
          }
          if (isActiveReadOnly()) {
            notice(
              t(
                "notice.readOnly",
                "This document is read-only and cannot be changed.",
                "本文档为只读，无法修改。"
              ),
              { kind: "error" }
            );
            return;
          }
          const position =
            typeof pos === "number"
              ? pos
              : ctx.active && typeof ctx.active.cursor === "function"
                ? ctx.active.cursor().pos
                : 0;
          const target = findRemoteMediaAt(ctx.active.text(), position, settings);
          if (!target) {
            notice(
              t(
                "notice.noRemoteAtCursor",
                "No remote media link at the cursor.",
                "光标处没有远程媒体链接。"
              ),
              { kind: "info" }
            );
            return;
          }
          await downloadSingleMatch(path, target);
        } catch (error) {
          reportError(error);
        }
      },
    });

    ctx.ui.fileTreeMenu({
      label: t(
        "fileTree.localize",
        "Localize attachments for this note",
        "本地化此笔记的附件"
      ),
      icon: "download",
      when: "file",
      enabled: (target) => {
        try {
          if (!target || target.kind !== "file" || !target.path) return false;
          if (!isIncludedFile(target.path, settings)) return false;
          if (isCanvasPath(target.path) && !settings.processCanvas) return false;
          return true;
        } catch (_error) {
          return false;
        }
      },
      run: async (target) => {
        try {
          if (!target || !target.path) return;
          const stat =
            typeof ctx.vault.stat === "function" ? await ctx.vault.stat(target.path) : null;
          if (stat && stat.readonly) {
            notice(
              t(
                "notice.readOnly",
                "This document is read-only and cannot be changed.",
                "本文档为只读，无法修改。"
              ),
              { kind: "error" }
            );
            return;
          }
          const result = await processNotePath(target.path, {});
          reportResult(result, target.path, true);
        } catch (error) {
          reportError(error);
        }
      },
    });

    // -----------------------------------------------------------------------
    // Vault events and automatic processing
    // -----------------------------------------------------------------------

    ctx.vault.on("modify", (path) => {
      if (!alive || !settings.realTimeUpdate) return;
      if (!path || isHiddenPath(path)) return;
      if (!isIncludedFile(path, settings)) return;
      if (isExcludedFolderPath(path, settings)) return;
      scheduleAuto(path);
    });

    ctx.vault.on("create", (path) => {
      if (!path || isHiddenPath(path)) return;
      void handleVaultCreate(path);
      if (!alive || !settings.realTimeUpdate || !settings.processCreated) return;
      if (!isIncludedFile(path, settings)) return;
      if (isExcludedFolderPath(path, settings)) return;
      if (!isMarkdownPath(path) && !(settings.processCanvas && isCanvasPath(path))) return;
      scheduleAuto(path);
    });

    ctx.vault.on("delete", (path) => {
      void handleVaultDelete(path);
    });

    ctx.vault.on("rename", (path, oldPath) => {
      if (oldPath) void handleVaultRename(path, oldPath);
    });

    if (ctx.active && typeof ctx.active.onChange === "function") {
      ctx.active.onChange((text, change) => {
        try {
          if (!alive || !settings.realTimeUpdate) return;
          if (!change || change.source !== "user") return;
          const inserted = (change.changes || [])
            .map((item) => (item && item.insert ? String(item.insert) : ""))
            .join("");
          if (!/(https?:\/\/|data:|<img|<svg|!\[|\[\[|<)/i.test(inserted)) return;
          const path = getActivePath();
          if (!path) return;
          if (!isIncludedFile(path, settings)) return;
          if (isExcludedFolderPath(path, settings)) return;
          scheduleAuto(path);
        } catch (error) {
          console.warn("[local-images-plus] Change handler failed:", error);
        }
      });
    }

    setupAutoDebounce();
    cleanupFns.push(() => {
      alive = false;
      autoPending.clear();
      if (autoDebounce && typeof autoDebounce.cancel === "function") {
        try {
          autoDebounce.cancel();
        } catch (_error) {
          // ignore
        }
      }
    });
  },

  deactivate() {
    for (let i = 0; i < cleanupFns.length; i++) {
      try {
        cleanupFns[i]();
      } catch (error) {
        console.warn("[local-images-plus] Cleanup failed:", error);
      }
    }
    cleanupFns = [];
  },
};