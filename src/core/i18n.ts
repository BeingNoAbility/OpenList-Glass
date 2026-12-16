import { getSiteConfig } from "./config";

export type ResolvedLang = "zh" | "en";

// [zh, en] tuples keep i18n strongly typed and clear for end users.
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
  "fav.emptyFavorites": ["暂无收藏，点击上方按钮可收藏当前目录。", "No favorites yet. Use the button above to star this folder."],
  "fav.emptyRecent": ["暂无最近访问记录。", "No recently visited folders yet."],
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
  "drawer.platformHint": ["自动按当前设备匹配 Apple / Material / Fluent 风格。", "Automatically matches Apple, Material, or Fluent to your device."],
  "drawer.auto": ["自动", "Auto"],
  "drawer.colorMode": ["色彩模式", "Color mode"],
  "drawer.system": ["跟随系统", "System"],
  "drawer.light": ["浅色", "Light"],
  "drawer.dark": ["深色", "Dark"],
  "drawer.currentThemePrefix": ["当前生效：", "Active: "],
  "drawer.backdrop": ["背景氛围", "Ambient backdrop"],
  "drawer.backdropHint": ["柔和光影衬托半透明毛玻璃层次，选「纯色」最省电。", "Soft ambient light behind glass; pick Clean for lowest GPU usage."],
  "drawer.backdropAurora": ["极光", "Aurora"],
  "drawer.backdropMesh": ["柔雾", "Mesh"],
  "drawer.backdropPaper": ["暖纸", "Paper"],
  "drawer.backdropClean": ["纯色", "Clean"],
  "drawer.density": ["列表密度", "List density"],
  "drawer.comfortable": ["舒适", "Comfortable"],
  "drawer.compact": ["紧凑", "Compact"],
  "drawer.gestures": ["触控手势", "Touch gestures"],
  "drawer.gesturesHint": ["顶部下拉刷新 · 独立应用模式下左缘右滑返回", "Pull down to refresh · Edge swipe back in installed app mode"],
  "drawer.customDisabled": ["站点管理员已锁定默认外观设置。", "Appearance customization is locked by the site admin."],
  "drawer.reset": ["恢复默认外观", "Reset to defaults"],

  "pwa.standaloneTitle": ["已在应用模式运行 ✓", "App mode active ✓"],
  "pwa.standaloneDesc": ["独立全屏窗口，已自动适配刘海与底部安全区。", "Running in a standalone window with safe-area insets."],
  "pwa.installTitle": ["安装为桌面 / 手机应用", "Install as app"],
  "pwa.installDesc": ["获得独立窗口启动与主屏幕图标。", "Launch in a dedicated window with a home-screen icon."],
  "pwa.installBtn": ["安装应用", "Install app"],
  "pwa.iosTitle": ["添加到 iPhone / iPad 主屏幕", "Add to Home Screen"],
  "pwa.iosStep1": ["轻点 Safari 底部「分享」按钮", 'Tap the "Share" button in Safari'],
  "pwa.iosStep2": ["向上滑动并选择「添加到主屏幕」", 'Scroll and tap "Add to Home Screen"'],
  "pwa.iosStep3": ["点击右上角「添加」即可完成", 'Tap "Add" in the top-right corner'],
  "pwa.iosOtherTitle": ["请使用 Safari 安装", "Install via Safari"],
  "pwa.iosOtherDesc": ["iOS / iPadOS 需在 Safari 浏览器中添加到主屏幕。", "On iOS/iPadOS, open this site in Safari to add to Home Screen."],
  "pwa.httpDesc": ["当前为 HTTP 连接，浏览器要求 HTTPS 才可安装为应用。", "HTTPS is required by browsers to install web apps."],
  "pwa.browserHint": ["可通过浏览器地址栏或菜单中的「安装应用」添加到桌面。", "Install from your browser address bar or menu."],
  "pwa.httpsHint": ["公网部署建议启用 HTTPS 以获得完整 PWA 体验。", "Use HTTPS for the full installable PWA experience."],
  "pwa.updateReady": ["发现新版本，点击刷新以生效", "Update ready — refresh to apply"],
  "pwa.updateDesc": ["已下载新版离线资源，点击下方按钮立即切换并刷新。", "A newer offline shell is ready. Refresh now to activate it."],
  "pwa.updateAction": ["立即刷新", "Refresh now"],
  "pwa.installedToast": ["已安装为应用", "Installed as app"],

  "refresh.playbackGuard": ["媒体播放中，已跳过整页刷新", "Playback active — skipped full reload"],

  "sidebar.aria": ["目录侧栏", "Directory sidebar"],
  "sidebar.quick": ["快捷入口", "Quick access"],
  "sidebar.root": ["根目录", "Home"],
  "sidebar.dirs": ["目录", "Folders"],
  "sidebar.empty": ["暂无子目录", "No subfolders"],
  "sidebar.loading": ["加载中…", "Loading…"],
  "sidebar.retry": ["加载失败，点此重试", "Load failed — click to retry"],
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
  "lb.failed": ["图片加载失败，可前往原版详情页查看。", "Failed to load image. Open the file detail page instead."],
  "lb.swipeHint": ["下滑关闭 · 左右切图 · 双击放大", "Swipe down to close · Swipe to browse · Double-tap to zoom"],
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
