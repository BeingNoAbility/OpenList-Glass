# OpenList-Glass

> 为 [OpenList](https://github.com/OpenListTeam/OpenList) 打造的原生手感自适应 PWA 主题。
> 一个样式表 + 一个脚本，按操作系统自动切换 **Apple HIG / Material 3 / Fluent 2** 三套皮肤，
> 内置 **4 套氛围背景预设**、**中英双语自动切换**、移动端悬浮玻璃底栏 / Bottom Sheet / 手势、
> 桌面端常驻分栏目录树，以及分级解锁的 PWA 安装体验 —— **零前端框架运行时依赖**。

<p align="center">
  <b>~25 KB gzip</b> · MIT · 零运行时依赖 · 无需改动后端 · 67+ 项 Playwright 端到端测试护航
</p>

<p align="center">
  <a href="https://beingnoability.github.io/OpenList-Glass/demo/">在线 Demo</a> · <a href="https://beingnoability.github.io/OpenList-Glass/">配置生成器</a> · <a href="./README_en.md">English</a> · 简体中文
</p>

---

## 快速开始（2 行代码）

进入 OpenList 后台 → **设置 → 站点 → 自定义头部**（`customize_head`），粘贴：

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/openlist-glass@latest/dist/openlist-pwa.min.css">
<script defer src="https://cdn.jsdelivr.net/npm/openlist-glass@latest/dist/openlist-pwa.min.js"></script>
```

保存并刷新即可生效：
- 自动识别访客操作系统并匹配对应皮肤，支持访客在外观抽屉随时切换；
- 自动继承 OpenList 的 `main_color`、站点标题、Logo 与亮暗模式（与 Hope UI 双向同步，绝不分裂）；
- 全部自绘 UI 挂载在与 SolidJS `#root` 同级的 `<div id="ol-pwa-root">` 中，绝不破坏原生 DOM；
- 随时删除这 2 行代码即可无损回退，无需改动 Go 后端或数据库。

> 若需要固定版本防止自动升级，将 `@latest` 替换为具体版本号（例如 `@1.0.0`），或从 [Releases](https://github.com/BeingNoAbility/OpenList-Glass/releases) 下载单文件自托管。

---

## 两种交付形态

| 维度 | **A. 自定义头部注入（推荐）** | **B. `dist_dir` 增强包** |
| :--- | :--- | :--- |
| 安装方式 | 后台「自定义头部」粘贴 2 行代码 | 解压压缩包并配置 OpenList `dist_dir` |
| 首屏闪烁（FOUC） | 极慢网络下可能有一次闪动 | 无 —— 样式在首屏同步加载 |
| `/@manage` 后台 | 保持原版（有意克制） | 轻量统一配色、圆角与字体 |
| `index.html` 元信息 | 运行时自动补齐 | 构建期直接写入 `viewport-fit=cover` |
| 升级方式 | 修改版本号或使用 `@latest` | 重新解压新版压缩包 |

形态 B 可从 Releases 下载 `openlist-pwa-dist-<upstream>.tar.gz`，解压后在 OpenList `config.json` 中将 `dist_dir` 指向该目录。构建脚本会**强校验** Go 后端依赖的 9 个 `index.html` 占位符，确保增强包 100% 兼容上游后端。

---

## 核心特性

### 1. 三套高辨识度 OS 皮肤

| 皮肤 | 默认匹配系统 | 标志性视觉与交互特征 |
| :--- | :--- | :--- |
| **Apple HIG** | iOS / iPadOS / macOS | 76% 通透毛玻璃卡片与顶部高光描边、iOS 大标题面包屑、内缩 0.5px 列表分隔线、移动端 **iOS 18 悬浮胶囊玻璃 Dock** |
| **Material 3** | Android / ChromeOS | 主题色派生 Tonal 表面色阶、24px 容器圆角、药丸形搜索栏、**实心主题色 Squircle FAB**、56px 宽药丸指示器底栏 |
| **Fluent 2** | Windows / Linux / 其他桌面 | Win11 资源管理器表头底条、Mica 轻透侧栏与顶栏、1px 清晰悬停边框、左侧 **3px 主题色强调竖条** |

### 2. 内置氛围背景 + 自定义壁纸与磨砂控制

- **4 套零配置内置氛围背景**：`aurora`（极光雾面，默认）、`mesh`（柔雾光影）、`paper`（暖纸护眼）、`clean`（极简纯色）——纯 CSS 零外链，亮暗双模式自适应，访客可在外观抽屉一键切换。
- **站长级视觉控制**：支持自定义壁纸 `wallpaperUrl`（内置协议白名单与转义防注入）、壁纸遮罩透明度 `wallpaperOpacity`、磨砂玻璃强度 `glassStrength`（`off` / `subtle` / `normal` / `strong`），以及可选的极缓 GPU 呼吸背景动画 `backdropMotion`（自动遵循 `prefers-reduced-motion`）。

### 3. 深度原生交互 & 中英双语

- **自动中英双语（i18n）**：自动跟随 OpenList / 浏览器语言切换简体中文与 English，站长也可通过 `lang: "zh" | "en"` 锁定。
- **移动端体验**：底部 Tab 栏（下滑收起、上滑浮现）、原生 Modal 自动转 Bottom Sheet、48px 触控行高、自动隐藏桌面端 `Ctrl K` 提示、下拉刷新（72px 阻尼阈值）与防误触边缘侧滑返回（避让 iOS Safari 原生手势及弹窗/播放器/编辑器）。
- **桌面端效率**：常驻可拖拽调宽（200–360px）目录树侧栏（懒加载、最近访问、`Ctrl/Cmd+B` 折叠、在 `/@media` 自动让位给原生媒体侧栏）、完整快捷键（`Ctrl/Cmd+K` 搜索、`Alt+←` 上级、`Ctrl/Cmd+,` 外观、`Shift+?` 速查、`R` 刷新、`Esc` 关闭）。

### 4. 分级 PWA 解锁

- **默认免改动（0 后端 / 0 反代）**：自动补齐 `viewport-fit=cover`、`apple-mobile-web-app-*`，实时同步 `<meta name="theme-color">` 与状态栏融合，内置 Manifest 健康体检与跨平台安装引导（Chromium 一键安装 / iOS Safari 图文步骤）。Service Worker 注册前先用 `HEAD` + `Content-Type` 探测，OpenList `noRoute` 返回的 `200 text/html` 绝不触发控制台报错。
- **进阶满血 PWA（3 行反代配置）**：将 `public/optional-pwa/` 下的 `sw.js`、`offline.html`、`manifest.webmanifest` 放入服务器目录并按 `deploy/nginx-pwa.conf` 或 `deploy/caddy-pwa.conf` 配置反代，即可解锁同源离线壳与满血 Manifest（192/512 maskable 图标 + `window-controls-overlay`）。`sw.js` 严格绕过 `/api/*`、`/d/*`、`/p/*`、`/dav/*`、`/s3/*`、所有 `Range` 流媒体请求以及 `/@manage`/`/@login`/`/@s/` 敏感页面，并原生兼容子路径 `base_path`。

---

## 站长配置参考（`window.OPENLIST_PWA_CONFIG`）

在主题 `<script>` 标签**之前**声明（全部字段均可选，省略即用默认值）：

```html
<script>
  window.OPENLIST_PWA_CONFIG = {
    platform: "auto",              // "auto" | "apple" | "material" | "fluent"
    backdrop: "aurora",            // "aurora" | "mesh" | "paper" | "clean"
    backdropMotion: false,         // true = 开启极缓 GPU 呼吸背景动画（遵循系统减弱动态）
    glassStrength: "normal",       // "off" | "subtle" | "normal" | "strong"
    density: "comfortable",        // "comfortable" | "compact"
    lang: "auto",                  // "auto" | "zh" | "en"
    accentColor: "",               // 留空 = 自动继承 OpenList main_color
    wallpaperUrl: "",              // 可选自定义壁纸 URL（仅允许 http(s)/相对路径/data:image）
    wallpaperOpacity: 0.55,        // 壁纸遮罩透明度（0.05 ~ 0.9，越小壁纸越清晰）
    hideFooter: false,             // true = 隐藏底部 "Powered by OpenList"
    enableSwipeBack: true,         // 移动端边缘侧滑返回
    enablePullToRefresh: true,     // 移动端下拉刷新
    desktopSidebarDefaultOpen: true,
    allowUserCustomization: true,  // false = 隐藏访客外观设置，仅保留安装入口
    swUrl: "/sw.js",               // 自定义同源 SW 路径（支持子路径，如 "/pan/sw.js"）
    modules: {
      bottomNav: true,
      appearanceDrawer: true,
      desktopSidebar: true,
      gestures: true,
      shortcuts: true,
      pwa: true,
      mediaCompat: true,
    },
  };
</script>
```

> 也可打开 `docs/index.html`（或部署后的 GitHub Pages）使用**可视化配置生成器**一键生成代码片段。

---

## 常见问题（FAQ）

- **子路径部署（如 `https://example.com/pan`）需要额外配置吗？**
  无需额外配置。主题自动读取 `window.OPENLIST_CONFIG.base_path` 并做严格路径边界剥离；若启用了可选 Service Worker，请将 `swUrl` 设为 `"/pan/sw.js"`，SW 会自动以当前作用域为前缀过滤 `/api/*` 与下载直链。
- **访客如何恢复默认设置？**
  打开外观抽屉点击底部「恢复默认外观」，或在浏览器控制台执行 `localStorage.removeItem("ol_pwa_prefs_v1")`。
- **低配设备觉得毛玻璃略卡怎么办？**
  站长可将 `glassStrength` 设为 `"subtle"` 或 `"off"`，同时保持 `backdropMotion: false`。

---

## 本地开发与测试

需要 Node.js ≥ 20（CI 使用 Node 22）：

```bash
npm ci
npm run fetch:upstream     # 拉取真实 OpenList-Frontend Release dist 到 .upstream-cache/
npm run build              # 构建 dist/openlist-pwa.min.{js,css}
npm run dev:mock           # 启动 http://127.0.0.1:4173（真实上游前端 + Mock API）
npm run typecheck          # TypeScript 严格模式检查
npm run build:dist-overlay # 合成 dist_dir 增强包并校验 9 个 Go 占位符
npm run check:contract     # 体积预算 + 占位符 + 零 innerHTML + SW 安全规则门禁
npm run test:e2e           # Playwright 桌面 + 移动端全量 E2E 测试
```

连真实 OpenList 实例联调：`DEV_PROXY_TARGET=http://localhost:5244 npm run dev:mock`。

---

## 协议

MIT License — 详见 [LICENSE](./LICENSE)。
