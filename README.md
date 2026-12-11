# OpenList-Glass

> 为 [OpenList](https://github.com/OpenListTeam/OpenList) 打造的原生手感自适应 PWA 主题。
> 一个样式表 + 一个脚本，按操作系统自动切换 **Apple HIG / Material 3 / Fluent 2** 三套皮肤，
> 内置 **4 套氛围背景预设**、**中英双语自动切换**、移动端悬浮玻璃底栏 / Bottom Sheet / 手势、
> 桌面端常驻分栏目录树，以及分级解锁的 PWA 安装体验 —— **零前端框架运行时依赖**。

<p align="center">
  <b>~40 KB gzip</b> · OpenList ≥ 4.2.9 · MIT · 零运行时依赖 · 无需改动后端 · 100+ Playwright E2E + 核心单测护航
</p>

<p align="center">
  <a href="https://beingnoability.github.io/OpenList-Glass/demo/">在线 Demo</a> · <a href="https://beingnoability.github.io/OpenList-Glass/">配置生成器</a> · <a href="./README_en.md">English</a> · 简体中文
</p>

| Desktop · Apple HIG (Light) | Desktop · Fluent 2 (Dark + 外观抽屉) |
| :---: | :---: |
| ![Desktop Apple HIG Light](./docs/screenshots/desktop-apple-light.png) | ![Desktop Fluent 2 Dark](./docs/screenshots/desktop-fluent-dark.png) |

| Mobile · Apple HIG (Dark · 悬浮玻璃 Dock) | Mobile · Material 3 (Light · Tonal + FAB) |
| :---: | :---: |
| <img src="./docs/screenshots/mobile-apple-dark.png" width="280" alt="Mobile Apple HIG Dark" /> | <img src="./docs/screenshots/mobile-material-light.png" width="280" alt="Mobile Material 3 Light" /> |

---

## 快速开始（2 行代码）

适用版本：**OpenList ≥ 4.2.9**（推荐 ≥ 4.2.10）。进入 OpenList 后台 → **设置 → 全局 → 自定义头部**（`customize_head`），粘贴（生产站点推荐锁定具体版本号，例如 `@1.1.0`）：

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/openlist-glass@1.1.0/dist/openlist-pwa.min.css">
<script defer src="https://cdn.jsdelivr.net/npm/openlist-glass@1.1.0/dist/openlist-pwa.min.js"></script>
```

保存并刷新即可生效：
- 自动识别访客操作系统并匹配对应皮肤，支持访客在外观抽屉随时切换（全视口可达：手机底栏 / 桌面与平板右下角统一融合 Dock）；
- 自动继承 OpenList 的 `main_color`、站点标题、Logo 与亮暗模式（与 Hope UI 双向同步，原生按钮切换也不冲突）；
- 全部自绘 UI 挂载在与 SolidJS `#root` 同级的 `<div id="ol-pwa-root">` 中，绝不破坏原生 DOM；
- 随时删除这 2 行代码即可无损回退，无需改动 Go 后端或数据库。

> **国内 / 内网 NAS 自托管（强烈推荐生产使用）**：从 [Releases](https://github.com/BeingNoAbility/OpenList-Glass/releases) 下载 `openlist-pwa.min.css` 与 `openlist-pwa.min.js` 放到反代只读目录（例如 `/opt/openlist/pwa-assets/theme/`），参考 [deploy/nginx-pwa.conf](./deploy/nginx-pwa.conf) 挂载为 `/ol-pwa-assets/`，然后在 [配置生成器](https://beingnoability.github.io/OpenList-Glass/#generator) 选择「自托管 / 本地反代」即可彻底摆脱公网 CDN 波动。
> 若站点接入了 **Cloudflare Rocket Loader**，请为 `<script>` 标签额外添加 `data-cfasync="false"`。

---

## 两种交付形态

| 维度 | **A. 自定义头部注入（推荐）** | **B. `dist_dir` 增强包** |
| :--- | :--- | :--- |
| 安装方式 | 后台「自定义头部」粘贴 2 行代码 | 解压压缩包并配置 OpenList `dist_dir` |
| 首屏闪烁（FOUC） | 可通过生成器勾选 1 行暗色预注入脚本消除 | 构建期内置暗色预注入 + 同源资源版本参数（`?v=`） |
| `/@manage` 后台 | 保持原版（有意克制） | 轻量统一配色圆角（自动隔离快捷键、手势与弹窗样式） |
| `index.html` 元信息 | 运行时自动补齐 | 构建期直接写入 `viewport-fit=cover` |
| 升级方式 | 修改版本号或更新本地 2 个单文件 | **每次升级 OpenList 需同步更换对应版本增强包** |

形态 B 可从 Releases 下载 `openlist-pwa-dist-<upstream>.tar.gz`，解压后在 OpenList `config.json` 中将 `dist_dir` 指向该目录（同时保持 `cdn` 为空 `""`；Docker 用户可将解压目录只读挂载至容器内如 `/opt/openlist/dist:ro` 并在配置中指定该路径）。构建脚本会**强校验** Go 后端依赖的 9 个 `index.html` 占位符，确保增强包 100% 兼容上游后端。

> **形态 B 维护提醒**：配置 `dist_dir` 会覆盖 OpenList 内置前端静态文件。日后升级 OpenList 后端版本时，请同步下载对应上游版本的新 `openlist-pwa-dist-<upstream>.tar.gz`，避免前后端版本错位；若追求零维护负担，优先选择**形态 A（自托管单文件）**。
> **双版本号说明**：npm / jsDelivr 版本号（如 `openlist-glass@1.1.0`）遵循主题自身语义化版本；GitHub Release Tag（如 `v4.2.10-pwa.11`）关联对应的上游 `OpenList-Frontend` 兼容性验证与 `dist_dir` 增强包构建。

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

### 3. 深度原生交互、零卡顿相册灯箱与大目录护航

- **原生相册灯箱（Lightbox）**：全面接管列表 / 网格 / 图像视图点图直接沉浸查看，按需加载单图 + 仅在首图落稳后懒加载相邻 ±1 张，彻底告别大图目录卡顿；支持下滑关闭、双指中点聚焦/滚轮缩放、快捷旋转（`R`）、跨源安全下载原图、点图隐藏工具栏、安卓系统返回键关闭，以及自动读取加密目录密码（`browser-password` Cookie 与 `?pwd=`），并在多选模式、复选框双击模式与 `/@s/` 分享页自动放行。
- **自动中英双语（i18n）**：自动跟随 OpenList / 浏览器语言切换简体中文与 English（其他语言默认兜底英文），站长也可通过 `lang: "zh" | "en"` 锁定。
- **移动端体验**：底部 Tab 栏（下滑收起、切页自动复原、自动探测媒体库入口并避让全局音乐播放条）、原生 Modal 自动转可滚动 Bottom Sheet、主题抽屉支持**真实下拉手势关闭**、48px 触控行高、自动隐藏桌面端 `Ctrl K` 提示、触控设备下拉刷新（72px 阻尼阈值）与**已安装 PWA 独立模式专属**的边缘侧滑返回（普通浏览器下完全避让 Edge/Safari 原生手势）。
- **桌面端效率 & 大目录性能护航**：常驻可拖拽调宽（200–360px）目录树侧栏（优先走轻量 `/api/fs/dirs` 并在 v4.2.9 无插件环境自动直连 API 降级、自动展开当前路径、收藏/最近目录单条移除 + 一键清空、在 `/@media` 自动让位）；桌面与平板（≥769px）右下角提供**统一融合玻璃 Dock**（聚合收藏、外观与 OpenList 原生「更多」工具栏）；大目录（≥120 项）启用 `content-visibility: auto` 并自动降级重磨砂与背景动画；快捷键（`Ctrl/Cmd+K` 搜索、`Alt+←` 上级、`Ctrl/Cmd+B` 侧栏、`Ctrl/Cmd+,` 外观、`Shift+?` 速查、`R` 目录刷新、`Esc` 逐层关闭）在 `/@manage` 自动隔离。

### 4. 分级 PWA 解锁

- **默认免改动（0 后端 / 0 反代）**：自动补齐 `viewport-fit=cover`、`apple-mobile-web-app-*`，实时同步 `<meta name="theme-color">` 与状态栏融合，内置友好双语安装引导（Chromium 一键安装 / iOS Safari 图文步骤 / iOS 第三方浏览器 Safari 指引）。默认关闭 Service Worker 探测（`swUrl: ""`），标准部署下零多余请求、浏览器控制台 100% 干净。
- **进阶满血 PWA（可选反代配置）**：将 `public/optional-pwa/`（或 Release 中的 `optional-pwa-kit.tar.gz`）解压到独立只读目录（如 `/opt/openlist/pwa-assets`，**切勿指向存放 `config.json`/`data.db` 的 `/opt/openlist/data`**），按 [deploy/nginx-pwa.conf](./deploy/nginx-pwa.conf) 或 [deploy/caddy-pwa.conf](./deploy/caddy-pwa.conf) 配置反代，再在 `OPENLIST_PWA_CONFIG` 中显式设置 `swUrl: "/sw.js"`（如需日后彻底停用并清理访客端旧 SW，设为 `swUrl: "unregister"` 即可）。
  - 模板默认**保留 OpenList 动态生成的 `/manifest.json`**（自动继承你的站名、Logo、主色与子路径）；仅当你按自身站点信息编辑好 `manifest.webmanifest` 后，再取消模板中 `/manifest.json` 覆盖段的注释。
  - `sw.js` 严格绕过 `/api/*`、`/d/*`、`/p/*`、`/dav/*`、`/s3/*`、`/cdn-cgi/*`、所有 `Range` 流媒体请求、巨型编辑器/WASM 资产以及 `/@manage`/`/@login`/`/@init`/`/@s/` 敏感路由，保持单 App Shell 有界缓存并原生兼容子路径 `base_path`。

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
    swUrl: "",                     // 默认关闭；配好反代后设为 "/sw.js"（子路径如 "/pan/sw.js"），停用回滚设 "unregister"
    modules: {
      lightbox: true,              // 原生相册灯箱（多选/双击/分享页自动放行）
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

需要 Node.js ≥ 22（CI 使用 Node 24）：

```bash
npm ci
npm run fetch:upstream       # 拉取真实 OpenList-Frontend Release dist 到 .upstream-cache/
npm run test:unit            # 核心逻辑秒级单元测试（Node 原生 node:test）
npm run typecheck            # TypeScript 严格模式检查
npm run build                # 构建 dist/openlist-pwa.min.{js,css}
npm run sync:docs            # 同步 docs/demo/assets 与配置生成器版本/体积数据
npm run dev:mock             # 启动 http://127.0.0.1:4173（真实上游前端 + Mock API）
npm run build:dist-overlay   # 合成 dist_dir 增强包并校验 9 个 Go 占位符
npm run check:contract       # 体积预算 + 占位符 + 零 innerHTML + SW/图标门禁
npm run test:e2e             # Playwright 桌面 + 移动端全量 E2E 测试
npm run capture:screenshots  # 自动重拍 docs/screenshots/ 展示图
```

连真实 OpenList 实例联调：`DEV_PROXY_TARGET=http://localhost:5244 npm run dev:mock`。

---

## 协议

MIT License — 详见 [LICENSE](./LICENSE)。
