/**
 * Single source of truth for every public type of the theme.
 */

export type PlatformPreset = "auto" | "apple" | "material" | "fluent";
export type ResolvedPlatform = "apple" | "material" | "fluent";
export type ColorModePreference = "system" | "light" | "dark";
export type DensityMode = "comfortable" | "compact";
export type BackdropPreset = "aurora" | "mesh" | "paper" | "clean";
export type GlassStrength = "off" | "subtle" | "normal" | "strong";
export type LangPreference = "auto" | "zh" | "en";

export type ModuleName =
  | "bottomNav"
  | "appearanceDrawer"
  | "desktopSidebar"
  | "gestures"
  | "shortcuts"
  | "pwa"
  | "mediaCompat"
  | "lightbox";

export type RouteKind = "home" | "file" | "media" | "login" | "manage" | "share";

export interface OpenListPwaConfig {
  /** 默认平台风格，默认 "auto" 按 OS 自动识别 */
  platform?: PlatformPreset;
  /** 默认列表密度，默认 "comfortable" */
  density?: DensityMode;
  /** 默认氛围背景预设，默认 "aurora" */
  backdrop?: BackdropPreset;
  /** 是否开启极缓环境光背景呼吸动画（遵循 prefers-reduced-motion），默认 false */
  backdropMotion?: boolean;
  /** 磨砂玻璃强度："off" | "subtle" | "normal" | "strong"，默认 "normal" */
  glassStrength?: GlassStrength;
  /** 界面语言："auto" | "zh" | "en"，默认 "auto" 跟随 OpenList/浏览器语言 */
  lang?: LangPreference;
  /** 强制覆盖 OpenList 主色调（留空则自动读取 window.OPENLIST_CONFIG.main_color） */
  accentColor?: string;
  /** 可选自定义背景壁纸 URL（配合毛玻璃卡片使用） */
  wallpaperUrl?: string;
  /** 自定义壁纸遮罩透明度（0.05 ~ 0.9，默认 0.55，越小壁纸越清晰） */
  wallpaperOpacity?: number;
  /** 是否隐藏原版底部 Powered by 页脚，默认 false */
  hideFooter?: boolean;
  /** 移动端启用边缘侧滑返回，默认 true */
  enableSwipeBack?: boolean;
  /** 移动端启用下拉刷新，默认 true */
  enablePullToRefresh?: boolean;
  /** 桌面端默认展开常驻分栏侧边栏（视口 >= 1120px 时生效），默认 true */
  desktopSidebarDefaultOpen?: boolean;
  /** 是否允许访客端打开外观切换抽屉，默认 true */
  allowUserCustomization?: boolean;
  /** 可选：自定义同源 Service Worker 地址（默认 "" 关闭；设为 "/sw.js" 按需开启，"unregister" 可卸载已注册 SW） */
  swUrl?: string;
  /** 细粒度模块开关，设为 false 可彻底禁用某模块 */
  modules?: Partial<Record<ModuleName, boolean>>;
}

export interface UserPreferences {
  platform: PlatformPreset;
  colorMode: ColorModePreference;
  density: DensityMode;
  backdrop: BackdropPreset;
  gesturesEnabled: boolean;
  desktopSidebarOpen: boolean;
  desktopSidebarWidth: number;
}

export interface ModuleLifecycle {
  readonly id: ModuleName;
  mount(): void;
  unmount(): void;
}

/** Fully resolved site config: defaults + `window.OPENLIST_PWA_CONFIG`. */
export type ResolvedConfig = Required<Omit<OpenListPwaConfig, "modules">> & {
  modules: Record<ModuleName, boolean>;
};

export const DEFAULT_CONFIG: ResolvedConfig = {
  platform: "auto",
  density: "comfortable",
  backdrop: "aurora",
  backdropMotion: false,
  glassStrength: "normal",
  lang: "auto",
  accentColor: "",
  wallpaperUrl: "",
  wallpaperOpacity: 0.55,
  hideFooter: false,
  enableSwipeBack: true,
  enablePullToRefresh: true,
  desktopSidebarDefaultOpen: true,
  allowUserCustomization: true,
  swUrl: "",
  modules: {
    bottomNav: true,
    appearanceDrawer: true,
    desktopSidebar: true,
    gestures: true,
    shortcuts: true,
    pwa: true,
    mediaCompat: true,
    lightbox: true,
  },
};

export const PREFS_STORAGE_KEY = "ol_pwa_prefs_v1";
export const RECENT_DIRS_STORAGE_KEY = "ol_pwa_recent_dirs_v1";

export const DEFAULT_PREFS: UserPreferences = {
  platform: "auto",
  colorMode: "system",
  density: "comfortable",
  backdrop: "aurora",
  gesturesEnabled: true,
  desktopSidebarOpen: true,
  desktopSidebarWidth: 256,
};

export const SIDEBAR_MIN_WIDTH = 200;
export const SIDEBAR_MAX_WIDTH = 360;

export const MODULE_NAMES: readonly ModuleName[] = [
  "bottomNav",
  "appearanceDrawer",
  "desktopSidebar",
  "gestures",
  "shortcuts",
  "pwa",
  "mediaCompat",
  "lightbox",
] as const;
