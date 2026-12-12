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
  "fav.addedCurrent": ["已收藏 ✓", "Starred ✓"],
  "fav.emptyFavorites": ["暂无收藏。", "No favorites yet."],
  "fav.emptyRecent": ["暂无最近记录。", "No recent folders."],
  "fav.remove": ["取消收藏", "Remove favorite"],
  "fav.toastAdded": ["已添加到收藏", "Added to favorites"],
  "fav.toastRemoved": ["已取消收藏", "Removed from favorites"],
  "recent.remove": ["移除记录", "Remove recent"],
  "recent.clear": ["清空", "Clear"],
  "recent.clearedToast": ["已清空最近访问", "Cleared recent folders"],

  "drawer.aria": ["外观设置", "Appearance settings"],
  "drawer.title": ["外观与体验", "Appearance"],
  "drawer.close": ["关闭", "Close"],
  "drawer.platform": ["界面风格", "Interface style"],
  "drawer.platformHint": ["自动匹配设备风格。", "Matches device style."],
  "drawer.auto": ["自动", "Auto"],
  "drawer.colorMode": ["色彩模式", "Color mode"],
  "drawer.system": ["跟随系统", "System"],
  "drawer.light": ["浅色", "Light"],
  "drawer.dark": ["深色", "Dark"],
  "drawer.currentThemePrefix": ["当前外观：", "Active: "],
  "drawer.backdrop": ["背景氛围", "Ambient backdrop"],
  "drawer.backdropHint": ["光影衬托半透明层次。", "Soft light under glass."],
  "drawer.backdropAurora": ["极光", "Aurora"],
  "drawer.backdropMesh": ["柔雾", "Mesh"],
  "drawer.backdropPaper": ["暖纸", "Paper"],
  "drawer.backdropClean": ["纯色", "Clean"],
  "drawer.density": ["列表密度", "List density"],
  "drawer.comfortable": ["舒适", "Comfortable"],
  "drawer.compact": ["紧凑", "Compact"],
  "drawer.gestures": ["手势操作", "Touch gestures"],
  "drawer.gesturesHint": ["下拉刷新 · 左缘右滑返回", "Pull refresh · Swipe back"],
  "drawer.customDisabled": ["站点已锁定默认外观。", "Appearance locked by admin."],
  "drawer.reset": ["恢复默认外观", "Reset to defaults"],

  "pwa.standaloneTitle": ["已在应用模式 ✓", "App mode active ✓"],
  "pwa.standaloneDesc": ["独立窗口，已适配安全区。", "Standalone with safe areas."],
  "pwa.installTitle": ["安装为应用", "Install as app"],
  "pwa.installDesc": ["独立窗口与主屏图标。", "Standalone & home icon."],
  "pwa.installBtn": ["安装应用", "Install app"],
  "pwa.iosTitle": ["添加到主屏幕", "Add to Home Screen"],
  "pwa.iosStep1": ["点 Safari「分享」", 'Tap "Share" in Safari'],
  "pwa.iosStep2": ["选「添加到主屏幕」", 'Tap "Add to Home Screen"'],
  "pwa.iosStep3": ["确认添加", "Confirm to add"],
  "pwa.iosOtherTitle": ["在 Safari 中安装", "Install via Safari"],
  "pwa.iosOtherDesc": ["请在 Safari 中添加到主屏幕。", "Add to Home Screen in Safari."],
  "pwa.httpDesc": ["需 HTTPS 才能安装。", "HTTPS required to install."],
  "pwa.browserHint": ["从浏览器菜单安装。", "Install via browser menu."],
  "pwa.httpsHint": ["推荐 HTTPS 访问。", "Best over HTTPS."],
  "pwa.updateReady": ["新版本就绪，请刷新", "Update ready — refresh"],
  "pwa.installedToast": ["已安装为应用", "Installed as app"],

  "sidebar.aria": ["目录侧栏", "Directory sidebar"],
  "sidebar.quick": ["快捷入口", "Quick access"],
  "sidebar.root": ["根目录", "Home"],
  "sidebar.dirs": ["目录", "Folders"],
  "sidebar.empty": ["暂无子目录", "No subfolders"],
  "sidebar.loading": ["加载中…", "Loading…"],
  "sidebar.retry": ["加载失败，点此重试", "Load failed — retry"],
  "sidebar.collapse": ["折叠侧栏", "Collapse sidebar"],
  "sidebar.expand": ["展开侧栏", "Expand sidebar"],
  "sidebar.resize": ["调整侧栏宽度", "Resize sidebar"],
  "sidebar.refresh": ["刷新", "Refresh"],
  "sidebar.expandFolder": ["展开", "Expand"],
  "sidebar.collapseFolder": ["折叠", "Collapse"],

  "shortcuts.aria": ["快捷键速查", "Keyboard shortcuts"],
  "shortcuts.title": ["快捷键", "Shortcuts"],
  "shortcuts.search": ["打开搜索", "Open search"],
  "shortcuts.parent": ["上级目录", "Parent folder"],
  "shortcuts.sidebar": ["切换侧栏", "Toggle sidebar"],
  "shortcuts.appearance": ["外观设置", "Appearance"],
  "shortcuts.help": ["快捷键速查", "Shortcuts help"],
  "shortcuts.refresh": ["刷新目录", "Refresh folder"],
  "shortcuts.close": ["关闭面板", "Close panel"],

  "lb.aria": ["图片预览", "Image preview"],
  "lb.prev": ["上一张", "Previous image"],
  "lb.next": ["下一张", "Next image"],
  "lb.zoom": ["放大图片", "Zoom in"],
  "lb.zoomOut": ["还原大小", "Reset zoom"],
  "lb.rotate": ["旋转 90°", "Rotate 90°"],
  "lb.download": ["下载原图", "Download original"],
  "lb.openNative": ["查看详情页", "Open file details"],
  "lb.close": ["关闭预览", "Close preview"],
  "lb.failed": ["加载失败，请看详情页。", "Load failed. Open details."],
  "lb.swipeHint": ["下滑关闭 · 切图 · 双击缩放", "Swipe down · Swipe · Zoom"],
} as const satisfies Record<string, readonly [string, string]>;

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
  return resolveLang() === "zh" ? `前 ${shown} / ${total} 项` : `First ${shown} of ${total}`;
}
