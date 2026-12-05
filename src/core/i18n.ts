import { getSiteConfig } from "./config";

export type ResolvedLang = "zh" | "en";

const DICT = {
  // Bottom nav
  "nav.aria": { zh: "主题导航", en: "Theme navigation" },
  "nav.back": { zh: "返回", en: "Back" },
  "nav.files": { zh: "文件", en: "Files" },
  "nav.search": { zh: "搜索", en: "Search" },
  "nav.media": { zh: "媒体库", en: "Media" },
  "nav.tools": { zh: "工具", en: "Tools" },
  "nav.favorites": { zh: "收藏", en: "Favorites" },
  "fav.title": { zh: "收藏与最近", en: "Favorites & Recent" },
  "fav.tabFavorites": { zh: "我的收藏", en: "Favorites" },
  "fav.tabRecent": { zh: "最近访问", en: "Recent" },
  "fav.addCurrent": { zh: "收藏当前位置", en: "Star current folder" },
  "fav.addedCurrent": { zh: "已收藏当前位置 ✓（点击取消）", en: "Starred ✓ (tap to remove)" },
  "fav.emptyFavorites": { zh: "还没有收藏目录，点击上方按钮收藏常用路径。", en: "No favorites yet. Tap above to star this folder." },
  "fav.emptyRecent": { zh: "暂无最近访问记录。", en: "No recent folders yet." },
  "fav.remove": { zh: "取消收藏", en: "Remove favorite" },
  "sidebar.favorites": { zh: "收藏", en: "Favorites" },
  "nav.appearance": { zh: "外观", en: "Style" },

  // Appearance drawer
  "drawer.aria": { zh: "外观设置", en: "Appearance settings" },
  "drawer.title": { zh: "外观与体验", en: "Appearance" },
  "drawer.close": { zh: "关闭", en: "Close" },
  "drawer.platform": { zh: "平台风格", en: "Platform style" },
  "drawer.platformHint": {
    zh: "自动模式会按当前操作系统选择 Apple HIG / Material 3 / Fluent。",
    en: "Auto matches your OS with Apple HIG, Material 3, or Fluent.",
  },
  "drawer.auto": { zh: "自动", en: "Auto" },
  "drawer.colorMode": { zh: "色彩模式", en: "Color mode" },
  "drawer.system": { zh: "跟随系统", en: "System" },
  "drawer.light": { zh: "浅色", en: "Light" },
  "drawer.dark": { zh: "深色", en: "Dark" },
  "drawer.currentThemePrefix": { zh: "当前实际渲染：", en: "Active theme: " },
  "drawer.backdrop": { zh: "背景氛围", en: "Ambient backdrop" },
  "drawer.backdropHint": {
    zh: "零配置内置环境光背景，搭配三套 OS 皮肤呈现毛玻璃/Mica 层次。",
    en: "Built-in ambient backdrops that pair with glass & Mica surfaces.",
  },
  "drawer.backdropAurora": { zh: "极光", en: "Aurora" },
  "drawer.backdropMesh": { zh: "柔雾", en: "Mesh" },
  "drawer.backdropPaper": { zh: "暖纸", en: "Paper" },
  "drawer.backdropClean": { zh: "纯色", en: "Clean" },
  "drawer.density": { zh: "列表密度", en: "List density" },
  "drawer.comfortable": { zh: "舒适", en: "Comfortable" },
  "drawer.compact": { zh: "紧凑", en: "Compact" },
  "drawer.gestures": { zh: "手势增强", en: "Touch gestures" },
  "drawer.gesturesHint": {
    zh: "下拉刷新与 PWA 独立模式侧滑返回；浏览器模式下自动避让系统/Edge 手势。",
    en: "Pull to refresh & standalone PWA swipe back; yields to browser & Edge gestures.",
  },
  "drawer.customDisabled": {
    zh: "站长已关闭访客外观自定义，仅保留应用安装入口。",
    en: "Appearance customization is disabled by the site administrator.",
  },
  "drawer.reset": { zh: "恢复默认外观", en: "Reset to defaults" },

  // PWA install card
  "pwa.standaloneTitle": { zh: "已作为独立应用运行 ✓", en: "Running as installed app ✓" },
  "pwa.standaloneDesc": {
    zh: "当前窗口由 PWA 独立模式打开，状态栏与安全区已自动适配。",
    en: "Opened in standalone PWA mode with status bar and safe areas adapted.",
  },
  "pwa.installTitle": { zh: "安装为应用", en: "Install as app" },
  "pwa.installDesc": {
    zh: "安装后可获得独立窗口、桌面图标与更接近原生的体验。",
    en: "Get a standalone window, home-screen icon, and native-like navigation.",
  },
  "pwa.installBtn": { zh: "安装到桌面 / 主屏幕", en: "Install to device" },
  "pwa.iosTitle": { zh: "添加到主屏幕", en: "Add to Home Screen" },
  "pwa.iosStep1": { zh: "点击 Safari 底部的「分享」按钮", en: 'Tap the "Share" button in Safari' },
  "pwa.iosStep2": { zh: "选择「添加到主屏幕」", en: 'Choose "Add to Home Screen"' },
  "pwa.iosStep3": { zh: "确认后即可全屏打开", en: "Confirm to launch full-screen" },
  "pwa.unavailable": { zh: "当前浏览器暂未提供安装入口。", en: "Install prompt is not available in this browser." },
  "pwa.httpsHint": {
    zh: "提示：使用 HTTPS 访问并在 Chrome / Edge / Safari 中打开可获得安装入口。",
    en: "Tip: Open over HTTPS in Chrome, Edge, or Safari to enable app installation.",
  },
  "pwa.updateReady": { zh: "发现新版本，刷新后生效", en: "New version available — refresh to update" },
  "pwa.installedToast": { zh: "已安装为独立应用", en: "Installed as standalone app" },

  // Desktop sidebar
  "sidebar.aria": { zh: "目录侧栏", en: "Directory sidebar" },
  "sidebar.quick": { zh: "快捷入口", en: "Quick access" },
  "sidebar.root": { zh: "根目录", en: "Home" },
  "sidebar.media": { zh: "媒体库", en: "Media" },
  "sidebar.recent": { zh: "最近访问", en: "Recent" },
  "sidebar.dirs": { zh: "目录", en: "Folders" },
  "sidebar.empty": { zh: "暂无子目录", en: "No subfolders" },
  "sidebar.collapse": { zh: "折叠侧栏", en: "Collapse sidebar" },
  "sidebar.expand": { zh: "展开侧栏", en: "Expand sidebar" },
  "sidebar.resize": { zh: "调整侧栏宽度", en: "Resize sidebar" },
  "sidebar.refresh": { zh: "刷新", en: "Refresh" },
  "sidebar.expandFolder": { zh: "展开", en: "Expand" },
  "sidebar.collapseFolder": { zh: "折叠", en: "Collapse" },

  // Shortcuts dialog
  "shortcuts.aria": { zh: "快捷键速查", en: "Keyboard shortcuts" },
  "shortcuts.title": { zh: "快捷键", en: "Shortcuts" },
  "shortcuts.search": { zh: "打开原生搜索", en: "Open search" },
  "shortcuts.parent": { zh: "返回上级目录", en: "Go to parent folder" },
  "shortcuts.sidebar": { zh: "切换目录侧栏", en: "Toggle sidebar" },
  "shortcuts.appearance": { zh: "打开外观设置", en: "Open appearance settings" },
  "shortcuts.help": { zh: "打开快捷键速查", en: "Toggle shortcuts help" },
  "shortcuts.refresh": { zh: "刷新当前目录", en: "Refresh folder" },
  "shortcuts.close": { zh: "关闭主题弹层", en: "Close theme overlay" },

  // Lightbox
  "lb.aria": { zh: "图片预览", en: "Image preview" },
  "lb.prev": { zh: "上一张", en: "Previous image" },
  "lb.next": { zh: "下一张", en: "Next image" },
  "lb.zoom": { zh: "缩放图片", en: "Toggle zoom" },
  "lb.openNative": { zh: "打开原版页面", en: "Open native preview" },
  "lb.close": { zh: "关闭预览", en: "Close preview" },
  "lb.failed": { zh: "无法直接加载此图片，可在原版页面中查看。", en: "Could not load image directly. Open in native preview instead." },
  "lb.swipeHint": { zh: "下滑关闭 · 左右切图 · 双击缩放", en: "Swipe down to close · Swipe to switch · Double-tap to zoom" },
} as const;

export type I18nKey = keyof typeof DICT;

export function resolveLang(): ResolvedLang {
  const configured = getSiteConfig().lang;
  if (configured === "zh" || configured === "en") return configured;

  const candidates: string[] = [];
  try {
    const olLang = window.localStorage.getItem("lang");
    if (olLang) candidates.push(olLang);
  } catch {
    /* ignore */
  }
  if (document.documentElement.lang) candidates.push(document.documentElement.lang);
  if (navigator.language) candidates.push(navigator.language);

  for (const raw of candidates) {
    const lower = raw.toLowerCase();
    if (lower.startsWith("zh")) return "zh";
    if (lower.startsWith("en")) return "en";
  }
  return "zh";
}

export function t(key: I18nKey): string {
  return DICT[key][resolveLang()];
}

export function formatTruncated(shown: number, total: number): string {
  return resolveLang() === "zh"
    ? `已显示前 ${shown} 项（共 ${total} 个子目录）`
    : `Showing first ${shown} of ${total} folders`;
}
