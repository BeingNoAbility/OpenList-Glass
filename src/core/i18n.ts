import { getSiteConfig } from "./config";

export type ResolvedLang = "zh" | "en";

// Compact [zh, en] tuples keep the bundle lean while remaining strongly typed.
const DICT = {
  "nav.aria": ["主题导航", "Theme navigation"],
  "nav.back": ["返回", "Back"],
  "nav.files": ["文件", "Files"],
  "nav.search": ["搜索", "Search"],
  "nav.media": ["媒体库", "Media"],
  "nav.favorites": ["收藏", "Favorites"],
  "nav.appearance": ["外观", "Style"],
  "nav.more": ["更多工具", "More tools"],

  "fav.title": ["收藏与最近", "Favorites & Recent"],
  "fav.tabFavorites": ["我的收藏", "Favorites"],
  "fav.tabRecent": ["最近访问", "Recent"],
  "fav.addCurrent": ["收藏当前位置", "Star current folder"],
  "fav.addedCurrent": ["已收藏当前位置 ✓（点击取消）", "Starred ✓ (tap to remove)"],
  "fav.emptyFavorites": ["还没有收藏目录，点击上方按钮即可收藏。", "No favorites yet. Tap above to star this folder."],
  "fav.emptyRecent": ["暂无最近访问记录。", "No recent folders yet."],
  "fav.remove": ["取消收藏", "Remove favorite"],
  "fav.home": ["根目录", "Home"],
  "fav.toastAdded": ["已添加到收藏", "Added to favorites"],
  "fav.toastRemoved": ["已取消收藏", "Removed from favorites"],
  "recent.remove": ["移除记录", "Remove recent"],
  "recent.clear": ["清空", "Clear"],
  "recent.clearedToast": ["已清空最近访问", "Cleared recent folders"],

  "drawer.aria": ["外观设置", "Appearance settings"],
  "drawer.title": ["外观与体验", "Appearance"],
  "drawer.close": ["关闭", "Close"],
  "drawer.platform": ["界面风格", "Interface style"],
  "drawer.platformHint": ["自动模式按设备切换苹果、安卓或 Windows 视觉风格。", "Auto matches your device with Apple, Material, or Fluent styling."],
  "drawer.auto": ["自动", "Auto"],
  "drawer.colorMode": ["色彩模式", "Color mode"],
  "drawer.system": ["跟随系统", "System"],
  "drawer.light": ["浅色", "Light"],
  "drawer.dark": ["深色", "Dark"],
  "drawer.currentThemePrefix": ["当前外观：", "Active: "],
  "drawer.backdrop": ["背景氛围", "Ambient backdrop"],
  "drawer.backdropHint": ["柔和的背景光影，搭配半透明卡片更具层次感。", "Subtle ambient backdrops paired with translucent surfaces."],
  "drawer.backdropAurora": ["极光", "Aurora"],
  "drawer.backdropMesh": ["柔雾", "Mesh"],
  "drawer.backdropPaper": ["暖纸", "Paper"],
  "drawer.backdropClean": ["纯色", "Clean"],
  "drawer.density": ["列表密度", "List density"],
  "drawer.comfortable": ["舒适", "Comfortable"],
  "drawer.compact": ["紧凑", "Compact"],
  "drawer.gestures": ["手势操作", "Touch gestures"],
  "drawer.gesturesHint": ["顶部下拉刷新；安装为应用后支持左边缘右滑返回。", "Pull down to refresh; edge swipe back in app mode."],
  "drawer.customDisabled": ["站点已锁定默认外观，仅保留应用安装入口。", "Appearance customization is locked by the site admin."],
  "drawer.reset": ["恢复默认外观", "Reset to defaults"],

  "pwa.standaloneTitle": ["已作为应用运行 ✓", "Running as installed app ✓"],
  "pwa.standaloneDesc": ["当前窗口已全屏独立运行，状态栏与安全区已适配。", "Running in standalone app mode with safe areas adapted."],
  "pwa.installTitle": ["安装为应用", "Install as app"],
  "pwa.installDesc": ["安装后可获得独立窗口、桌面图标与顺手浏览体验。", "Get a standalone window, app icon, and smooth navigation."],
  "pwa.installBtn": ["安装到桌面 / 主屏幕", "Install to device"],
  "pwa.iosTitle": ["添加到主屏幕", "Add to Home Screen"],
  "pwa.iosStep1": ["点击 Safari 底部的「分享」按钮", 'Tap "Share" in Safari'],
  "pwa.iosStep2": ["选择「添加到主屏幕」", 'Choose "Add to Home Screen"'],
  "pwa.iosStep3": ["确认后即可全屏打开", "Confirm to launch full-screen"],
  "pwa.iosOtherTitle": ["在 Safari 中安装", "Install via Safari"],
  "pwa.iosOtherDesc": ["请使用 iOS Safari 打开本页，再点「分享 → 添加到主屏幕」。", 'Open this page in Safari and tap "Share → Add to Home Screen".'],
  "pwa.httpDesc": ["当前连接未使用 HTTPS，浏览器无法安装应用。", "App installation requires an HTTPS connection."],
  "pwa.browserHint": ["点击浏览器地址栏安装图标，或在菜单中选择「安装应用 / 添加到主屏幕」。", 'Use the address bar install icon or browser menu to install.'],
  "pwa.httpsHint": ["建议使用 HTTPS 并在 Chrome / Edge / Safari 中打开。", "Best experience over HTTPS in Chrome, Edge, or Safari."],
  "pwa.updateReady": ["发现新版本，刷新后生效", "New version ready — refresh to update"],
  "pwa.installedToast": ["已安装为应用", "Installed as app"],

  "sidebar.aria": ["目录侧栏", "Directory sidebar"],
  "sidebar.quick": ["快捷入口", "Quick access"],
  "sidebar.root": ["根目录", "Home"],
  "sidebar.media": ["媒体库", "Media"],
  "sidebar.favorites": ["收藏", "Favorites"],
  "sidebar.recent": ["最近访问", "Recent"],
  "sidebar.dirs": ["目录", "Folders"],
  "sidebar.empty": ["暂无子目录", "No subfolders"],
  "sidebar.loading": ["加载中…", "Loading…"],
  "sidebar.retry": ["加载失败，点击重试", "Failed to load — click to retry"],
  "sidebar.collapse": ["折叠侧栏", "Collapse sidebar"],
  "sidebar.expand": ["展开侧栏", "Expand sidebar"],
  "sidebar.resize": ["调整侧栏宽度", "Resize sidebar"],
  "sidebar.refresh": ["刷新", "Refresh"],
  "sidebar.expandFolder": ["展开", "Expand"],
  "sidebar.collapseFolder": ["折叠", "Collapse"],

  "shortcuts.aria": ["快捷键速查", "Keyboard shortcuts"],
  "shortcuts.title": ["快捷键", "Shortcuts"],
  "shortcuts.search": ["打开搜索", "Open search"],
  "shortcuts.parent": ["返回上级目录", "Go to parent folder"],
  "shortcuts.sidebar": ["切换目录侧栏", "Toggle sidebar"],
  "shortcuts.appearance": ["打开外观设置", "Open appearance settings"],
  "shortcuts.help": ["打开快捷键速查", "Toggle shortcuts help"],
  "shortcuts.refresh": ["刷新当前目录", "Refresh folder"],
  "shortcuts.close": ["关闭弹窗或面板", "Close panel or dialog"],

  "lb.aria": ["图片预览", "Image preview"],
  "lb.prev": ["上一张", "Previous image"],
  "lb.next": ["下一张", "Next image"],
  "lb.zoom": ["放大图片", "Zoom in"],
  "lb.zoomOut": ["还原大小", "Reset zoom"],
  "lb.rotate": ["旋转 90°", "Rotate 90°"],
  "lb.download": ["下载原图", "Download original"],
  "lb.openNative": ["查看详情页", "Open file details"],
  "lb.close": ["关闭预览", "Close preview"],
  "lb.failed": ["无法直接加载此图片，可在详情页中查看。", "Could not load image directly. Open file details instead."],
  "lb.swipeHint": ["下滑关闭 · 左右切图 · 双击缩放 · 点图藏栏", "Swipe down to close · Swipe to switch · Double-tap to zoom"],
} as const satisfies Record<string, readonly [string, string]>;

export type I18nKey = keyof typeof DICT;

export function resolveLang(): ResolvedLang {
  const configured = getSiteConfig().lang;
  if (configured === "zh" || configured === "en") return configured;

  const candidates: string[] = [];
  // Prioritize OpenList's explicit localStorage setting, then browser locale
  // (before documentElement.lang, because OpenList's index.html hardcodes lang="en").
  try {
    const olLang = window.localStorage.getItem("lang");
    if (olLang) candidates.push(olLang);
  } catch {
    /* ignore */
  }
  if (navigator.language) candidates.push(navigator.language);
  if (document.documentElement.lang) candidates.push(document.documentElement.lang);

  for (const raw of candidates) {
    const lower = raw.toLowerCase();
    if (lower.startsWith("zh")) return "zh";
    if (lower.startsWith("en")) return "en";
  }
  return "en";
}

export function t(key: I18nKey): string {
  return DICT[key][resolveLang() === "zh" ? 0 : 1];
}

export function formatTruncated(shown: number, total: number): string {
  return resolveLang() === "zh"
    ? `已显示前 ${shown} 项（共 ${total} 个子目录）`
    : `Showing first ${shown} of ${total} folders`;
}
