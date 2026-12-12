/**
 * dev/mock-data.mjs
 *
 * Deterministic demo data for the local mock OpenList backend.
 * Zero dependencies, zero network access, zero randomness: every run of the
 * dev server serves exactly the same tree, timestamps and payloads, so
 * Playwright snapshots stay stable.
 *
 * Consumed by dev/mock-server.mjs (never imported by the browser bundle).
 */

/* -------------------------------------------------------------------------- */
/* Settings & users                                                            */
/* -------------------------------------------------------------------------- */

/** Value of `data` for `GET /api/public/settings`. */
export const SETTINGS = {
  site_title: "OpenList PWA Demo",
  logo: "https://res.oplist.org/logo/logo.svg",
  favicon: "https://res.oplist.org/logo/logo.svg",
  main_color: "#1890ff",
  home_icon: "",
  share_icon: "",
  search_index: "database",
  version: "v4.2.10",
  home_container: "max_980px",
  settings_layout: "list",
  announcement: "",
  customize_head: "",
  customize_body: "",
  allow_indexed: "true",
  default_page_size: "30",
  sso_login_enabled: "false",
  allow_user_registration: "false",
  hide_files: "",
  readme_autorender: "true",
  toc: "",
};

/** Value of `data` for `GET /api/me` in the default (admin) mode. */
export const ME = {
  id: 1,
  username: "admin",
  password: "",
  base_path: "/",
  role: 2, // 1 = GUEST, 2 = ADMIN (OpenList `model.Role`)
  permission: 65535,
  sso_id: "",
  disabled: false,
  allow_ldap: false,
  otp: false,
};

/** Value of `data` for `GET /api/me?guest=1` (or with `x-mock-guest: 1`). */
export const GUEST = {
  id: 2,
  username: "guest",
  password: "",
  base_path: "/",
  role: 1,
  permission: 0,
  sso_id: "",
  disabled: false,
  allow_ldap: false,
  otp: false,
};

/* -------------------------------------------------------------------------- */
/* ObjType helpers                                                            */
/* -------------------------------------------------------------------------- */

// OpenList ObjType: 0 = UNKNOWN, 1 = FOLDER, 2 = VIDEO, 3 = AUDIO, 4 = TEXT, 5 = IMAGE.
const VIDEO_EXT = new Set(["mp4", "mkv", "webm", "mov"]);
const AUDIO_EXT = new Set(["mp3", "flac", "wav", "m4a"]);
const TEXT_EXT = new Set([
  "txt", "md", "srt", "json", "ts", "js", "mjs", "css",
  "yml", "yaml", "log", "ini", "conf",
]);
const IMAGE_EXT = new Set(["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp"]);

/**
 * Derive the OpenList ObjType from a file name's extension.
 * @param {string} name
 * @returns {0|2|3|4|5}
 */
export function typeForName(name) {
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  if (VIDEO_EXT.has(ext)) return 2;
  if (AUDIO_EXT.has(ext)) return 3;
  if (TEXT_EXT.has(ext)) return 4;
  if (IMAGE_EXT.has(ext)) return 5;
  return 0;
}

/* -------------------------------------------------------------------------- */
/* Path helpers                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Normalize an OpenList path: leading "/", collapsed slashes, no trailing
 * slash (except for the root "/").
 * @param {unknown} input
 * @returns {string}
 */
export function normalizePath(input) {
  let p = String(input ?? "").trim();
  if (!p.startsWith("/")) p = "/" + p;
  p = p.replace(/\/+/g, "/");
  if (p.length > 1) p = p.replace(/\/+$/, "");
  return p || "/";
}

function baseName(p) {
  const i = p.lastIndexOf("/");
  return i < 0 ? p : p.slice(i + 1);
}

function dirName(p) {
  const i = p.lastIndexOf("/");
  return i <= 0 ? "/" : p.slice(0, i);
}

/* -------------------------------------------------------------------------- */
/* Directory tree                                                             */
/* -------------------------------------------------------------------------- */

// Folders, listed parent-first so the build can validate the hierarchy.
const DIR_SPECS = [
  "/Movies",
  "/Movies/Documentary",
  "/Movies/Subtitles",
  "/Music",
  "/Music/Playlists",
  "/Photos",
  "/Photos/Wallpapers",
  "/Documents",
  "/Projects",
  "/Projects/openlist-pwa",
];

// [path, size] pairs. Files only; folders come from DIR_SPECS above.
const FILE_SPECS = [
  // Root
  ["/README.md", 3_260],
  ["/Welcome.txt", 1_180],

  // Movies
  ["/Movies/Big Buck Bunny.mp4", 158_720_000],
  ["/Movies/Sintel Trailer.mp4", 46_137_000],
  ["/Movies/Documentary/Open Source Stories.mp4", 312_000_000],
  ["/Movies/Subtitles/bbb.srt", 8_192],

  // Music
  ["/Music/Aurora - Runaway.flac", 32_400_000],
  ["/Music/Lofi Beats.mp3", 7_340_000],

  // Photos
  ["/Photos/Sunset.jpg", 3_145_000],
  ["/Photos/Mountains.png", 5_620_000],

  // Documents
  ["/Documents/Manual.pdf", 2_411_000],
  ["/Documents/Notes.md", 6_400],
  ["/Documents/Guide.txt", 18_200],
  ["/Documents/Invoice.docx", 42_000],

  // Projects
  ["/Projects/README.md", 2_100],
  ["/Projects/openlist-pwa/package.json", 1_850],
  ["/Projects/openlist-pwa/index.ts", 4_320],
];

// Deterministic clock: a fixed instant in the demo instance's timezone (+08:00).
const BASE_MS = Date.UTC(2026, 0, 15, 3, 20, 0);
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const TZ_OFFSET_MS = 8 * HOUR_MS; // Asia/Shanghai

/**
 * Format an epoch as an ISO-8601 timestamp carrying an explicit timezone.
 * @param {number} ms
 * @returns {string} e.g. "2026-01-15T11:20:00+08:00"
 */
function isoAt(ms) {
  const d = new Date(ms + TZ_OFFSET_MS);
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+08:00`
  );
}

/** @type {Map<string, { path: string, obj: any }>} */
const ENTRIES = new Map();
let seq = 0;

/**
 * Build one Obj and register it under its absolute path.
 * @param {string} p
 * @param {boolean} isDir
 * @param {number} size
 */
function addEntry(p, isDir, size) {
  const name = p === "/" ? "" : baseName(p);
  const modified = BASE_MS - seq * 7 * HOUR_MS;
  const created = modified - 21 * DAY_MS;
  const obj = {
    name,
    size: isDir ? 0 : size,
    is_dir: isDir,
    created: isoAt(created),
    modified: isoAt(modified),
    sign: "",
    thumb: "",
    type: isDir ? 1 : typeForName(name),
  };
  ENTRIES.set(p, { path: p, obj });
  seq += 1;
}

// Root folder (Obj.name is "" for "/", exactly like the Go backend).
addEntry("/", true, 0);

for (const dir of DIR_SPECS) {
  const parent = dirName(dir);
  if (!ENTRIES.has(parent)) {
    throw new Error(`mock-data: missing parent "${parent}" for folder "${dir}"`);
  }
  addEntry(dir, true, 0);
}

for (const [file, size] of FILE_SPECS) {
  const parent = dirName(file);
  if (!ENTRIES.has(parent)) {
    throw new Error(`mock-data: missing parent "${parent}" for file "${file}"`);
  }
  addEntry(file, false, size);
}

/** All absolute paths known to the demo tree (folders + files), sorted. */
export const PATHS = [...ENTRIES.keys()].sort((a, b) => a.localeCompare(b));

/**
 * Direct children (folders + files) of one folder.
 * @param {string} dirPath
 * @returns {Array<{ path: string, obj: any }>}
 */
function childrenOf(dirPath) {
  const dir = normalizePath(dirPath);
  const prefix = dir === "/" ? "/" : dir + "/";
  const out = [];
  for (const node of ENTRIES.values()) {
    const p = node.path;
    if (p === dir) continue;
    if (!p.startsWith(prefix)) continue;
    // Only direct children: the remainder must not contain another separator.
    if (p.slice(prefix.length).includes("/")) continue;
    out.push(node);
  }
  return out;
}

/** Folders first, then case-insensitive name order (stable for tests). */
function sortObjs(items) {
  return items.sort((a, b) => {
    if (a.is_dir !== b.is_dir) return a.is_dir ? -1 : 1;
    return a.name.localeCompare(b.name, "en", { sensitivity: "base" });
  });
}

/**
 * Apply OpenList pagination semantics: `per_page <= 0` means "no pagination"
 * (return everything), which is what the dev tools and tests use.
 * @param {any[]} items
 * @param {number} page
 * @param {number} per_page
 */
function paginate(items, page, per_page) {
  const total = items.length;
  const pp = Math.max(0, Math.trunc(Number(per_page) || 0));
  if (pp <= 0) return { items, total };
  const p = Math.max(1, Math.trunc(Number(page) || 1));
  const start = (p - 1) * pp;
  return { items: items.slice(start, start + pp), total };
}

/* -------------------------------------------------------------------------- */
/* Public lookup helpers                                                      */
/* -------------------------------------------------------------------------- */

/**
 * List a folder like `POST /api/fs/list`.
 * @param {string} dirPath
 * @param {{ page?: number, per_page?: number }} [opts]
 * @returns {{ content: any[], total: number } | null} `null` when the path does
 *   not exist or is not a folder (the server turns that into the OpenList
 *   `{ code: 500, message: "object not found" }` envelope).
 */
export function listDir(dirPath, { page = 1, per_page = 0 } = {}) {
  const dir = normalizePath(dirPath);
  const node = ENTRIES.get(dir);
  if (!node || !node.obj.is_dir) return null;
  const items = sortObjs(childrenOf(dir).map((child) => ({ ...child.obj })));
  const { items: content, total } = paginate(items, page, per_page);
  return { content, total };
}

/**
 * Look up a single entry (folder or file).
 * @param {string} entryPath
 * @returns {any | null} a copy of the Obj, or `null` when missing.
 */
export function getEntry(entryPath) {
  const node = ENTRIES.get(normalizePath(entryPath));
  return node ? { ...node.obj } : null;
}

/**
 * Folder children only — used by `POST /api/fs/dirs` for the directory tree.
 * @param {string} dirPath
 * @returns {any[]}
 */
export function listDirs(dirPath) {
  const dir = normalizePath(dirPath);
  if (!ENTRIES.get(dir)?.obj.is_dir) return [];
  return sortObjs(
    childrenOf(dir)
      .filter((child) => child.obj.is_dir)
      .map((child) => ({ ...child.obj })),
  );
}

/**
 * Recursive, case-insensitive name search under `parent`, like
 * `POST /api/fs/search`.
 * @param {string} keyword
 * @param {{ parent?: string, page?: number, per_page?: number }} [opts]
 * @returns {{ content: any[], total: number }} SearchNode[]:
 *   `{ parent, name, is_dir, size, path, type }`
 */
export function searchFiles(keyword, { parent = "/", page = 1, per_page = 0 } = {}) {
  const base = normalizePath(parent);
  const needle = String(keyword ?? "").trim().toLowerCase();
  const prefix = base === "/" ? "/" : base + "/";
  const nodes = [];

  for (const node of ENTRIES.values()) {
    const p = node.path;
    if (p === "/" || p === base) continue;
    if (!p.startsWith(prefix)) continue;
    if (needle && !node.obj.name.toLowerCase().includes(needle)) continue;
    nodes.push({
      parent: dirName(p),
      name: node.obj.name,
      is_dir: node.obj.is_dir,
      size: node.obj.size,
      path: p,
      type: node.obj.type,
    });
  }

  nodes.sort((a, b) => a.path.localeCompare(b.path, "en", { sensitivity: "base" }));
  const { items, total } = paginate(nodes, page, per_page);
  return { content: items, total };
}

/* -------------------------------------------------------------------------- */
/* Readme / header banners                                                    */
/* -------------------------------------------------------------------------- */

const READMES = {
  "/": [
    "# Welcome to OpenList PWA Demo",
    "",
    "This instance renders the **real** OpenList-Frontend v4.2.10 build with the",
    "local `openlist-pwa` theme injected by `dev/mock-server.mjs`.",
    "",
    "- Demo folders: `Movies`, `Music`, `Photos`, `Documents`, `Projects`",
    "- Media library: [/@media/video](/@media/video)",
    "- Admin console: [/@manage](/@manage)",
    "",
    "> Mock data only — nothing here talks to a real OpenList instance.",
  ].join("\n"),
  "/Projects": [
    "# Projects",
    "",
    "A small playground mirroring the theme's source tree.",
    "",
    "- `openlist-pwa/package.json` — theme package metadata",
    "- `openlist-pwa/index.ts` — placeholder entry file",
    "",
    "Nothing in this folder is executed by the mock server.",
  ].join("\n"),
};

const HEADERS = {
  "/": "OpenList PWA Demo · mock backend · upstream v4.2.10",
  "/Projects": "Projects · local theme playground",
};

/**
 * Markdown shown under the file list for a folder.
 * @param {string} dirPath
 * @returns {string} short Markdown for "/" and "/Projects", "" elsewhere.
 */
export function readmeFor(dirPath) {
  return READMES[normalizePath(dirPath)] ?? "";
}

/**
 * Plain-text banner shown at the top of a folder.
 * @param {string} dirPath
 * @returns {string} text for "/" and "/Projects", "" elsewhere.
 */
export function headerFor(dirPath) {
  return HEADERS[normalizePath(dirPath)] ?? "";
}

/* -------------------------------------------------------------------------- */
/* Media library                                                              */
/* -------------------------------------------------------------------------- */

/**
 * `GET /api/public/media_status` payload. A fresh object on every call so a
 * careless consumer cannot poison the next response.
 */
export function mediaStatus() {
  return {
    enabled: true,
    types: ["video", "music", "image", "book"],
    emby_enabled: false,
    subsonic_enabled: false,
    emby_base_url: "",
    subsonic_base_url: "",
    strm_path: "",
    strm_on_scan: false,
    strm_same_dir: true,
    thumb_path: "/imgs",
    version: "v4.2.10",
    proxy_cover: false,
  };
}

// [name, size, path] per media type. Paths point into the demo tree where
// possible; `raw_url` stays a "/p/..." path so nothing is actually fetched.
const MEDIA_SPECS = {
  video: [
    ["Big Buck Bunny.mp4", 158_720_000, "/Movies/Big Buck Bunny.mp4"],
    ["Sintel Trailer.mp4", 46_137_000, "/Movies/Sintel Trailer.mp4"],
    ["Open Source Stories.mp4", 312_000_000, "/Movies/Documentary/Open Source Stories.mp4"],
    ["Tears of Steel.mp4", 184_000_000, "/Movies/Tears of Steel.mp4"],
    ["Cosmos Laundromat.mp4", 96_400_000, "/Movies/Cosmos Laundromat.mp4"],
    ["Elephants Dream.mp4", 132_500_000, "/Movies/Elephants Dream.mp4"],
    ["Spring.mp4", 74_800_000, "/Movies/Spring.mp4"],
  ],
  music: [
    ["Aurora - Runaway.flac", 32_400_000, "/Music/Aurora - Runaway.flac"],
    ["Lofi Beats.mp3", 7_340_000, "/Music/Lofi Beats.mp3"],
    ["Midnight City.mp3", 9_120_000, "/Music/Midnight City.mp3"],
    ["Ocean Eyes.flac", 28_600_000, "/Music/Ocean Eyes.flac"],
    ["Paper Planes.mp3", 8_450_000, "/Music/Paper Planes.mp3"],
    ["Nightcall.flac", 31_200_000, "/Music/Nightcall.flac"],
    ["Sunset Drive.mp3", 8_900_000, "/Music/Sunset Drive.mp3"],
    ["Bloom.mp3", 7_800_000, "/Music/Bloom.mp3"],
  ],
  image: [
    ["Sunset.jpg", 3_145_000, "/Photos/Sunset.jpg"],
    ["Mountains.png", 5_620_000, "/Photos/Mountains.png"],
    ["Dunes.jpg", 4_210_000, "/Photos/Wallpapers/Dunes.jpg"],
    ["Aurora Sky.jpg", 3_870_000, "/Photos/Wallpapers/Aurora Sky.jpg"],
    ["Forest Path.jpg", 4_540_000, "/Photos/Wallpapers/Forest Path.jpg"],
    ["City Lights.png", 6_120_000, "/Photos/Wallpapers/City Lights.png"],
    ["Lake Reflection.jpg", 3_960_000, "/Photos/Lake Reflection.jpg"],
  ],
  book: [
    ["Manual.pdf", 2_411_000, "/Documents/Manual.pdf"],
    ["The Little Prince.epub", 1_240_000, "/Documents/The Little Prince.epub"],
    ["Design Systems.pdf", 8_930_000, "/Documents/Design Systems.pdf"],
    ["TypeScript Handbook.pdf", 5_120_000, "/Documents/TypeScript Handbook.pdf"],
    ["Cooking Basics.epub", 2_760_000, "/Documents/Cooking Basics.epub"],
    ["Atlas of the World.pdf", 42_300_000, "/Documents/Atlas of the World.pdf"],
  ],
};

/**
 * Placeholder media library entries, like `GET /api/fs/media/list`.
 * `type` is the media type string ("video" | "music" | "image" | "book").
 * @param {"video"|"music"|"image"|"book"} type
 * @param {{ page?: number, per_page?: number }} [opts]
 * @returns {{ content: any[], total: number }}
 */
export function mediaList(type, { page = 1, per_page = 0 } = {}) {
  const specs = MEDIA_SPECS[type] ?? [];
  const items = specs.map(([name, size, filePath], index) => {
    const modified = BASE_MS - (index + 3) * 11 * HOUR_MS;
    return {
      id: index + 1,
      name,
      type,
      size,
      path: filePath,
      is_dir: false,
      created: isoAt(modified - 30 * DAY_MS),
      modified: isoAt(modified),
      thumb: "",
      raw_url: "/p" + filePath,
    };
  });
  const { items: content, total } = paginate(items, page, per_page);
  return { content, total };
}
