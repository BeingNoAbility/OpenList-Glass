# OpenList Native-Feel Adaptive PWA 主题（`openlist-pwa`）架构与实施计划书

> **文档定位**：本计划书既是最终架构蓝图，也是面向 **执行模型（`deepseek-v4.1-flash`）的严格施工手册**，并预留了后续由 **Antigravity 接手深度打磨** 的清晰交接边界。
> 所有关于 OpenList 的 DOM 选择器、API 格式、Go 后端占位符与 `OpenListPlugin` 接口均已直接核实自 `OpenListTeam/OpenList` 与 `OpenListTeam/OpenList-Frontend`（`v4.2.10`）最新源码。**执行时严禁凭空猜测或自行篡改已锁定契约。**

---

## 1. 已锁定的核心架构决策

| 决策维度 | 已锁定方案 |
| :--- | :--- |
| **集成与分发双形态** | 主推 **OpenList 后台「自定义头部」1~2 行代码零侵入加载**（单文件 CSS + JS）；CI 同时跟踪上游 `OpenList-Frontend` 自动产出可选 **`dist_dir` 增强包**（消除 FOUC 闪烁、覆盖 `/@manage` 后台、补全 `index.html` 安全区与元信息） |
| **跨平台视觉自适应** | **共用一套语义化 CSS 骨架 + 三套轻量 OS Token 皮肤**：自动识别 OS 切换 `Apple HIG`（iOS/iPadOS/macOS）、`Material 3`（Android/ChromeOS）、`Fluent`（Windows/Linux），并支持访客手动覆盖 |
| **页面覆盖范围** | 全量覆盖前台体验：文件浏览（列表/网格/图库/搜索/目录树）、文件预览外框（保留官方播放器内核）、登录/加密目录/分享页、`/@media` 媒体库；`/@manage` 后台仅在 `dist_dir` 模式下做轻量配色/圆角/字体统一 |
| **原生交互深度** | **深度原生交互**：移动端底部 Tab 栏、Modal 转 Bottom Sheet、动态状态栏颜色融合、外观切换抽屉、智能 PWA 安装引导、**下拉刷新**、**边缘侧滑返回**、**桌面端常驻分栏侧边栏**、**增强快捷键面板** |
| **PWA 分级解锁** | 默认 **免 Service Worker、免改 Go 后端即可全平台安装为独立窗口 App**（补全 `viewport-fit=cover`、动态 `theme-color`、Apple meta、Manifest 健康自检与安装引导）；同时附赠可选 3 行 Nginx / Caddy 反代片段解锁同源安全 SW 离线壳与满血 Manifest（192/512 maskable 图标 + WCO 标题栏融合） |
| **GitHub CI/CD 流水线** | 定时跟踪 `OpenListTeam/OpenList-Frontend` 最新**正式 Release** → 注入主题构建 → **Playwright + Mock API 冒烟熔断门禁** → 全绿自动发布（GitHub Release [注入版 + `dist_dir` 包] / npm [jsDelivr/unpkg CDN] / GitHub Pages 文档与演示站）；失败则熔断不发版并自动建 Issue 附截图与上游 Diff |
| **双层可定制性** | 零配置开箱即用（自动继承 OpenList 原生 `main_color` / 标题 / Logo / 亮暗模式）+ 站长可选 `window.OPENLIST_PWA_CONFIG` 声明式覆盖 + 访客端内置轻量外观抽屉（持久化 `localStorage`） |
| **项目定位与工程栈** | MIT 开源协议、中英双语文档；**零前端框架运行时依赖**（纯 TypeScript + 原生现代 CSS + Vite 打包，产物 gzip 目标 `< 30 KB`）；本地默认使用 `npm`（当前环境 Node `v24.22.3` / npm `11.19.1`） |

---

## 2. 系统总体架构图

```mermaid
flowchart TB
    subgraph Upstream["上游 OpenList 生态"]
        OF["OpenList-Frontend Release (v4.x.y)"]
        OB["OpenList Go 后端 (/api/*, /manifest.json, index.html)"]
    end

    subgraph ThemePkg["openlist-pwa 核心主题引擎 (零依赖 TS + CSS)"]
        Entry["src/main.ts 入口"]
        Core["src/core/*\nconfig / platform / selectors / bridge / route / state"]
        Styles["src/styles/*\nbase-tokens -> layout -> components -> themes(apple/material/fluent)"]
        Modules["src/modules/*\nbottom-nav / appearance-drawer / desktop-sidebar\ngestures / shortcuts / pwa / media-compat"]
    end

    subgraph Outputs["双形态交付产物"]
        Inject["形态 A：单行注入包\nopenlist-pwa.min.css + openlist-pwa.min.js\n(npm / jsDelivr / GitHub Release)"]
        DistOverlay["形态 B：dist_dir 增强包\nopenlist-pwa-dist-vX.Y.Z.tar.gz\n(上游 dist + index.html 极薄注入)"]
        OptPWA["可选满血 PWA 套件\nsw.js + manifest.webmanifest\n+ nginx/caddy 3行配置"]
    end

    subgraph CI["GitHub Actions 自动化闭环"]
        Track["定时巡检上游 Release"] --> BuildOverlay["合成 dist 增强包 + 占位符校验"]
        BuildOverlay --> Gate["Playwright + Mock API\n桌面/移动端契约冒烟测试"]
        Gate -- "通过" --> Publish["自动发 GitHub Release\n+ npm + GitHub Pages"]
        Gate -- "失败 (熔断)" --> Issue["阻断发布并自动建 Issue\n附失败截图与变更报告"]
    end

    OF --> Track
    Entry --> Core
    Entry --> Styles
    Entry --> Modules
    ThemePkg --> Inject
    ThemePkg --> DistOverlay
    ThemePkg --> OptPWA
    Inject -. "后台自定义头部 2行代码" .-> OB
    DistOverlay -. "config.json dist_dir" .-> OB
```

---

## 3. 执行模型必读铁律（Guardrails for `deepseek-v4.1-flash`）

> 以下 **10 条铁律** 是本项目的防炸裂底线，任何里程碑都不得违反：

1. **严禁破坏 SolidJS 管理的 DOM 树**：
   - OpenList 前端由 SolidJS 渲染在 `<div id="root">` 内。**绝对禁止**使用 JS 移动、重排（`appendChild` 搬运）、`innerHTML` 覆盖或删除 `#root` 内部的任何既有节点！
   - 所有新增 UI（底部 Tab 栏、外观抽屉、桌面常驻侧边栏容器、下拉刷新指示器、侧滑指示器、快捷键弹窗、PWA 安装提示条）**必须全部挂载在独立容器 `<div id="ol-pwa-root" data-ol-pwa="true">`** 中，作为 `document.body` 的直接子节点（与 `#root` 同级）。
2. **所有 OpenList DOM 选择器必须集中定义在 `src/core/selectors.ts`**：
   - 严禁在 `src/modules/*.ts` 中硬编码 `.header`、`.obj-box`、`.list-item` 等选择器字符串，必须统一从 `SELECTORS` 常量导入，确保上游变动时只需修改一个文件。
3. **禁止引入任何前端 UI 框架（React / Vue / Solid / Tailwind / jQuery）**：
   - 主题脚本运行在已有 SolidJS 的宿主页内，必须使用 **纯 TypeScript + 原生 DOM API + 原生 CSS 变量** 编写。打包后 `openlist-pwa.min.js` + `openlist-pwa.min.css` 合计 gzip 必须 `< 30 KB`。
4. **所有自定义类名、变量与属性必须严格加前缀，防命名冲突**：
   - CSS 类名统一用 `ol-pwa-*`
   - CSS 自定义变量统一用 `--ol-*`
   - 根节点状态属性统一挂在 `document.documentElement`：`data-ol-platform`、`data-ol-theme`、`data-ol-density`、`data-ol-standalone`、`data-ol-route`、`data-ol-sidebar`、`data-ol-ready="true"`
   - `localStorage` 键名统一用 `ol_pwa_prefs_v1`
5. **严禁自建第二套暗黑模式状态机，必须与 Hope UI 双向同步**：
   - OpenList 通过 `document.documentElement`（及 `body`）上的 `.hope-ui-dark` 类名切换深浅色。
   - 本主题只通过一个 `MutationObserver` 监听 `document.documentElement` 的 `class` 变化同步 `data-ol-theme="dark" | "light"`；用户在本主题外观抽屉点击切换亮暗时，必须通过桥接层同步更新 Hope UI 的 `hope-ui-color-mode` 并切换 `.hope-ui-dark`（或触发原生切换控件），绝不能出现“顶栏黑、列表白”的分裂状态。
6. **严禁破坏 Go 后端 `UpdateIndex()` 依赖的 9 个 `index.html` 占位符**：
   - 制作 `dist_dir` 增强包修改上游 `dist/index.html` 时，必须原封不动保留以下 9 个字面量字符串（见第 4.3 节），并在脚本中做强断言校验，缺一个立即构建失败。
7. **Service Worker 注册前必须先做 `HEAD` + `Content-Type` 探测**：
   - OpenList Go 后端对未知路径（如未配置反代时的 `/sw.js`）会通过 `noRoute` 返回 `200 OK` + `Content-Type: text/html`（即 `index.html`）。
   - 因此**严禁直接无条件调用 `navigator.serviceWorker.register('/sw.js')`**！必须先 `fetch(swUrl, { method: 'HEAD' })`，确认 `res.ok && contentType.includes('javascript')` 后才注册，避免控制台报错。
8. **Service Worker 严禁缓存任何 API、下载直链、鉴权与流媒体 Range 请求**：
   - `/api/*`、`/d/*`、`/p/*`、`/ad/*`、`/ap/*`、`/ae/*`、`/sd/*`、`/sad/*`、`/tc/*`、`/dav/*`、`/s3/*` 及含 `Range` 头的请求必须严格走 Network-Only。
9. **所有脚本必须幂等且可干净销毁**：
   - 初始化入口必须设置 `window.__OPENLIST_PWA_LOADED__` 防重复挂载；每个模块都实现 `ModuleLifecycle { id, mount(), unmount() }` 接口，支持按 `OPENLIST_PWA_CONFIG.modules` 单独禁用。
10. **按里程碑串行推进，每个里程碑必须跑通自检命令后再进入下一个**：
    - 严禁跳步，严禁写完所有代码最后才编译测试。

---

## 4. OpenList v4.2.10 已核实底层契约速查表（直接照抄，不要猜）

### 4.1 已核实 DOM 结构与 CSS 选择器（来自 `OpenList-Frontend` 源码）

| 区域 | 已核实选择器 / 属性 | 说明与注意事项 |
| :--- | :--- | :--- |
| 应用根节点 | `#root` | `display: flex; flex-direction: column; align-items: center;` |
| 顶部导航栏 | `.header`、`.header-left`、`.header-right` | `.header-left` 含媒体侧栏触发器与 Logo；`.header-right` 含搜索入口与布局切换按钮（`aria-label="switch layout"`） |
| 主体容器 | `.body` | 包含顶部 Readme、`.nav`、`.obj-box`、底部 Readme、悬浮侧边栏 |
| 面包屑导航 | `.nav`、`.nav-item`、`.nav-link` | 内部 `.hope-breadcrumb__list` 为 Hope UI 面包屑 |
| 文件列表/预览卡片 | `.obj-box` | 文件夹浏览与单文件预览均渲染在此容器内 |
| 列表视图 | `.list`、`.list-item`、`.list-item.selected` | `.list-item` 同时带 `.viselect-item` 和 `data-index` |
| 网格视图 | `.viselect-container`、`.grid-item`、`.grid-item.selected` | Grid 布局外层是 `.viselect-container` |
| 悬浮工具球（右下角） | `.left-toolbar-box`、`.left-toolbar`、`.left-toolbar-in`、`.toolbar-toggle` | 注意源码类名叫 `left-toolbar-box` 但实际 `pos="fixed" right={margin()} bottom={margin()}` 在右下角！移动端需要上移避开底部 Tab 栏 |
| 多选批量操作条（底部居中） | `.center-toolbar` | 多选文件时出现，移动端同样需要上移避开底部 Tab 栏 |
| 页脚 | `.footer` | 包含 Powered by OpenList 与 登录/管理 链接 |
| Hope UI 弹窗与抽屉 | `.hope-modal__content`、`.hope-modal__overlay`、`.hope-drawer__content`、`.hope-menu__content` | 移动端可将 `.hope-modal__content` 样式化为 Bottom Sheet（底部贴边、顶部大圆角） |
| 深色模式标记 | `html.hope-ui-dark` / `body.hope-ui-dark` | Hope UI 切换深色模式时添加的类名 |
| 排除手势区域 | `.hope-modal__content`, `.hope-drawer__content`, `.monaco-editor`, `.art-video-player`, `.lg-outer`, `[data-ol-no-gesture]` | 下拉刷新与边缘侧滑遇到这些祖先节点时必须立即放弃拦截 |

### 4.2 已核实运行时全局对象与事件总线（来自 `src/utils/plugin_engine.ts` 与 `src/utils/bus.ts`）

`OpenList-Frontend` 启动时**无条件执行 `initPluginEngine()`**，在 `window` 上暴露：
- `window.OPENLIST_CONFIG`: `{ cdn?: string; base_path?: string; api?: string; main_color?: string }`
- `window.OpenListPlugin` (v2.0.0):
  - `bus.emit("to", path: string)` → 触发 SolidJS SPA 无刷新路由跳转！
  - `bus.emit("tool", "search" | "local_settings" | "upload" | "mkdir" | "new_file" | ...)` → 直接唤起 OpenList 原生搜索弹窗、本地设置抽屉、上传弹窗等！
  - `bus.on("pathname", (pathname: string) => void)` → 监听 SPA 路由变化！
  - `fs.list(path, password = "", page = 1, per_page = 0)` → 读取目录数据（可直接用于桌面端常驻侧边栏目录树！）
  - `notify.info / notify.success / notify.error` → 调用原生通知气泡
- **降级要求**：`src/core/bridge.ts` 优先调用 `window.OpenListPlugin`，若在极早期加载阶段尚未挂载，需监听轮询等待最多 `3000ms`（间隔 `50ms`），并保留 DOM / `history` 兜底降级方案。

### 4.3 已核实 Go 后端 `index.html` 9 个关键占位符（来自 `OpenList/server/static/static.go`）

制作 `dist_dir` 增强包时，`dist/index.html` **必须原样保留**以下 9 个字面量：
1. `cdn: undefined`
2. `base_path: undefined`
3. `href="/manifest.json"`
4. `https://res.oplist.org/logo/logo.svg`
5. `https://res.oplist.org/logo/logo.png`
6. `Loading...`
7. `main_color: undefined`
8. `<!-- customize head -->`
9. `<!-- customize body -->`

> **巧妙架构点**：Go 后端生成 `ManageHtml`（`/@manage` 页）时会先读取 `RawIndexHtml` 做基础替换，**之后**才在 `IndexHtml` 上替换 `<!-- customize head -->`。因此，我们在 `dist_dir` 构建脚本里把主题引导段注入到 `</head>` 之前（位于 `<!-- customize head -->` 之外），即可**天然同时覆盖前台与 `/@manage` 后台**，且完全不干扰用户后续自己填写的 `customize_head`！

### 4.4 已核实 Mock API 响应契约（供 `dev/mock-server.mjs` 使用）

所有 `/api/*` 响应统一包裹 `{ code: 200, message: "success", data: ... }`：
- `GET /api/public/settings` → 返回 `Record<string, string>`，至少包含：`site_title: "OpenList PWA Demo"`, `logo: "https://res.oplist.org/logo/logo.svg"`, `favicon: "https://res.oplist.org/logo/logo.svg"`, `main_color: "#1890ff"`, `home_icon: ""`, `share_icon: ""`, `search_index: "database"`, `version: "v4.2.10"`, `home_container: "max_980px"`, `settings_layout: "list"`, `announcement: ""`, `customize_head: ""`, `customize_body: ""`, `allow_indexed: "true"`, `default_page_size: "30"`。
- `GET /api/me` → `{ id: 1, username: "admin", password: "", base_path: "/", role: 2, permission: 65535, sso_id: "", disabled: false, allow_ldap: false }`（`role: 2` 为 ADMIN，`role: 1` 为 GUEST）。
- `POST /api/fs/list`（请求体 `{ path, password, page, per_page, refresh }`）→ `{ content: Obj[], total: number, readme: string, header: string, write: true, write_content_bypass: false, provider: "Local", direct_upload_tools: [] }`。
  - `Obj` 结构：`{ name, size, is_dir, created, modified, sign: "", thumb: "", type }`（`type`: `0=UNKNOWN, 1=FOLDER, 2=VIDEO, 3=AUDIO, 4=TEXT, 5=IMAGE`）。
- `POST /api/fs/get` → `Obj & { raw_url, readme, header, provider: "Local", related: [] }`。
- `POST /api/fs/dirs` → `Obj[]`（仅目录项，供目录树使用）。
- `POST /api/fs/search` → `{ content: SearchNode[], total: number }`（`SearchNode`: `{ parent, name, is_dir, size, path, type }`）。
- `GET /api/public/plugins` → `{ code: 200, message: "success", data: [] }`。
- `GET /api/public/init` → `{ code: 200, message: "success", data: { initialized: true } }`。
- `GET /api/media/status` → `{ code: 200, message: "success", data: { enabled: true, types: ["video", "music", "image", "book"] } }`（并在 Mock 模式下为 `/api/media/*` 列表接口返回几条示例占位数据，保证 `/@media` 可完整渲染）。
- `GET /manifest.json` → 与 Go 后端 `ManifestJSON` 一致的基础 JSON（方便测试 Manifest 自检逻辑）。

---

## 5. 目标仓库目录结构（精确到每个文件）

```text
/home/agent/openlist-pwa/
├── PLAN.md                              # 本计划书副本（施工基准）
├── LICENSE                              # MIT License
├── README.md                            # 英文主文档（快速开始、配置项、PWA 分级部署、开发指南）
├── README.zh-CN.md                      # 中文主文档
├── package.json                         # npm 脚本与开发依赖（零生产运行时依赖）
├── tsconfig.json                        # TypeScript 严格模式配置
├── vite.config.ts                       # 构建单文件 CSS + IIFE JS（openlist-pwa.min.css / .js）
├── playwright.config.ts                 # Playwright 桌面 + 移动端视口测试配置
├── src/
│   ├── main.ts                          # 主题总入口（幂等守卫、按顺序装配核心与模块）
│   ├── types/
│   │   ├── config.ts                    # OpenListPwaConfig / UserPreferences / ModuleName 类型
│   │   └── openlist.ts                  # window.OPENLIST_CONFIG / window.OpenListPlugin 类型声明
│   ├── core/
│   │   ├── config.ts                    # 合并默认配置、window.OPENLIST_PWA_CONFIG 与 localStorage 偏好
│   │   ├── selectors.ts                 # 唯一允许存放 OpenList DOM 选择器的注册表
│   │   ├── platform.ts                  # OS 平台自动探测（apple/material/fluent）+ standalone/touch 探测
│   │   ├── theme-sync.ts                # 同步 Hope UI 亮暗模式 + 动态主色调 + meta theme-color
│   │   ├── route.ts                     # 路由分类器（home/file/media/login/manage/share）与变化订阅
│   │   ├── bridge.ts                    # OpenListPlugin.bus / fs.list / DOM 兜底桥接层
│   │   ├── dom-root.ts                  # 独立挂载根 #ol-pwa-root 与安全 DOM 辅助函数（防 XSS，不用 innerHTML 拼用户数据）
│   │   └── icons.ts                     # 内联轻量 SVG 图标集（零外链图标依赖）
│   ├── modules/
│   │   ├── index.ts                     # 模块生命周期调度器（按配置挂载/卸载）
│   │   ├── bottom-nav.ts                # 移动端原生底部 Tab 栏（首页/返回、搜索、媒体库、外观/安装）
│   │   ├── appearance-drawer.ts         # 访客端外观抽屉（OS 风格、亮暗、密度、手势开关、PWA 安装、恢复默认）
│   │   ├── desktop-sidebar.ts           # 桌面端常驻可折叠/可调宽分栏侧边栏（调用 bridge.listDirs 渲染目录树）
│   │   ├── gestures.ts                  # 移动端下拉刷新 + 边缘侧滑返回（严格防误触状态机）
│   │   ├── shortcuts.ts                 # 桌面端增强快捷键（Cmd/Ctrl+K、Alt+←、? 打开快捷键速查弹窗）
│   │   ├── pwa.ts                       # 安全区 meta 注入、Manifest 自检、beforeinstallprompt、iOS 引导、安全 SW 探测注册
│   │   └── media-compat.ts              # /@media 媒体库与常驻音乐播放器的底部避让及皮肤联动
│   └── styles/
│       ├── index.css                    # 样式总入口（严格导入顺序）
│       ├── tokens.css                   # 语义化基础 CSS 变量（--ol-*）与暗色基础变量
│       ├── themes/
│       │   ├── apple.css                # Apple HIG 皮肤 Token 与微调（毛玻璃、大圆角、柔和阴影）
│       │   ├── material.css             # Material You (M3) 皮肤 Token 与微调（Tonal 表面、胶囊态）
│       │   └── fluent.css               # Fluent 2 皮肤 Token 与微调（Mica 轻透、紧凑边框与悬停反馈）
│       ├── layout.css                   # 响应式安全区、毛玻璃顶栏、面包屑单行滚动、桌面分栏适配、移动底栏留白
│       ├── components.css               # .obj-box / .list-item / .grid-item / 工具球 / 弹窗转 Bottom Sheet / 预览外框 / 登录页 / /@media / /@manage 轻量统一
│       └── ui-shell.css                 # 本主题自绘 UI（#ol-pwa-root 内底栏、抽屉、常驻侧栏、下拉刷新气泡、快捷键弹窗）
├── public/
│   └── optional-pwa/
│       ├── sw.js                        # 进阶可选：安全 Network-First + 离线壳 Service Worker
│       ├── manifest.webmanifest         # 进阶可选：满血 Manifest 模板（含 maskable 图标与 WCO）
│       └── offline.html                 # 断网原生感离线提示页
├── deploy/
│   ├── nginx-pwa.conf                   # 3 行解锁同源 SW + 满血 Manifest 的 Nginx 片段
│   └── caddy-pwa.conf                   # Caddy 对应配置片段
├── dev/
│   ├── mock-server.mjs                  # 本地联调服务器：挂载上游真实前端 + Mock OpenList API + 实时注入主题 + 支持 DEV_PROXY_TARGET
│   └── mock-data.mjs                    # 丰富的演示目录树（文件夹/视频/音频/图片/PDF/Markdown/代码/媒体库）
├── scripts/
│   ├── fetch-upstream.mjs               # 拉取 OpenListTeam/OpenList-Frontend 指定或最新正式 Release dist 到 .upstream-cache/
│   ├── build-dist-overlay.mjs           # 将主题无损注入上游 dist，校验 9 个 Go 占位符，打包 openlist-pwa-dist-vX.Y.Z.tar.gz
│   └── check-upstream-contract.mjs      # 静态契约校验（检查上游版本、占位符与产物大小预算）
├── tests/
│   └── e2e/
│       ├── smoke.spec.ts                # Playwright 核心回归：桌面 1440px + 移动 390px + 亮暗 + 皮肤切换 + 导航/搜索/抽屉/侧栏/PWA meta
│       └── contract.spec.ts             # 上游 DOM 选择器存活率校验（SELECTORS 关键锚点断言）
├── docs/
│   └── index.html                       # GitHub Pages 落地页（特性展示 + 在线「自定义头部」配置片段生成器 + Demo 链接）
└── .github/
    └── workflows/
        ├── ci.yml                       # PR / Push 触发：typecheck + build + contract + Playwright E2E
        ├── track-upstream.yml           # 每 6 小时定时巡检 OpenList-Frontend 新 Release -> 验证 -> 自动打 tag 或失败自动建 Issue
        └── release.yml                  # Tag 触发：发布 GitHub Release（注入包 + dist_dir 压缩包）+ npm publish + 部署 GitHub Pages
```

---

## 6. 核心 TypeScript 接口契约（直接照此实现）

以下类型定义放入 `src/types/config.ts`，作为全仓库唯一真相源：

```ts
export type PlatformPreset = "auto" | "apple" | "material" | "fluent"
export type ResolvedPlatform = "apple" | "material" | "fluent"
export type ColorModePreference = "system" | "light" | "dark"
export type DensityMode = "comfortable" | "compact"

export type ModuleName =
  | "bottomNav"
  | "appearanceDrawer"
  | "desktopSidebar"
  | "gestures"
  | "shortcuts"
  | "pwa"
  | "mediaCompat"

export interface OpenListPwaConfig {
  /** 默认平台风格，默认 "auto" 按 OS 自动识别 */
  platform?: PlatformPreset
  /** 默认列表密度，默认 "comfortable" */
  density?: DensityMode
  /** 强制覆盖 OpenList 主色调（留空则自动读取 window.OPENLIST_CONFIG.main_color） */
  accentColor?: string
  /** 可选自定义背景壁纸 URL（配合毛玻璃卡片使用） */
  wallpaperUrl?: string
  /** 是否隐藏原版底部 Powered by 页脚，默认 false */
  hideFooter?: boolean
  /** 移动端启用边缘侧滑返回，默认 true */
  enableSwipeBack?: boolean
  /** 移动端启用下拉刷新，默认 true */
  enablePullToRefresh?: boolean
  /** 桌面端默认展开常驻分栏侧边栏（视口 >= 1120px 时生效），默认 true */
  desktopSidebarDefaultOpen?: boolean
  /** 是否允许访客端打开外观切换抽屉，默认 true */
  allowUserCustomization?: boolean
  /** 可选：自定义同源 Service Worker 地址（默认 "/sw.js"，仅在 HEAD 探测为 JS 时注册） */
  swUrl?: string
  /** 细粒度模块开关，设为 false 可彻底禁用某模块 */
  modules?: Partial<Record<ModuleName, boolean>>
}

export interface UserPreferences {
  platform: PlatformPreset
  colorMode: ColorModePreference
  density: DensityMode
  gesturesEnabled: boolean
  desktopSidebarOpen: boolean
  desktopSidebarWidth: number // 限制在 200 ~ 360 px
}

export interface ModuleLifecycle {
  readonly id: ModuleName
  mount(): void
  unmount(): void
}
```

---

## 7. 分阶段原子化实施路线图（M0 → M7）

> **给 `deepseek-v4.1-flash` 的工作法则**：每次只聚焦完成**一个里程碑**；完成该里程碑的全部文件后，必须立刻运行本里程碑末尾的**强制自检命令**，全部通过后再推进下一里程碑。

---

### M0：工程脚手架与构建配置

**目标**：建立零运行依赖、严格类型检查、可输出单文件 CSS + IIFE JS 的 Vite 工程。

**需创建文件**：
- `LICENSE`（MIT）
- `.gitignore`（忽略 `node_modules/`, `dist/`, `.upstream-cache/`, `test-results/`, `playwright-report/`）
- `package.json`：
  - `name`: `"openlist-pwa-theme"`
  - `type`: `"module"`
  - `dependencies`: `{}`（**必须为空对象！零运行时依赖**）
  - `devDependencies`: `vite`, `typescript`, `@playwright/test`
  - `scripts`:
    - `"typecheck": "tsc --noEmit"`
    - `"build": "vite build"`
    - `"fetch:upstream": "node scripts/fetch-upstream.mjs"`
    - `"dev:mock": "node dev/mock-server.mjs"`
    - `"build:dist-overlay": "npm run build && node scripts/build-dist-overlay.mjs"`
    - `"check:contract": "node scripts/check-upstream-contract.mjs"`
    - `"test:e2e": "playwright test"`
- `tsconfig.json`：`target: "ES2022"`, `module: "ESNext"`, `moduleResolution: "bundler"`, `strict: true`, `noUnusedLocals: true`, `noImplicitReturns: true`。
- `vite.config.ts`：
  - Library / Single-entry 模式：入口 `src/main.ts`，格式 `["iife"]`，`name: "OpenListPWA"`
  - 固定输出文件名（禁止带 hash，方便站长固定链接引用）：
    - JS：`dist/openlist-pwa.min.js`
    - CSS：`dist/openlist-pwa.min.css`（配置 `cssCodeSplit: false` + `assetFileNames` 保证单一 CSS 文件）
  - 开启 minify（`esbuild`）。
- 临时占位 `src/main.ts` 与 `src/styles/index.css`，确保第一次构建跑通。

**强制自检命令**：
```bash
npm install
npm run typecheck
npm run build
ls -lh dist/openlist-pwa.min.js dist/openlist-pwa.min.css
```
**通过标准**：两个文件均存在、零 TS 错误、零警告。

---

### M1：真实上游前端拉取脚本 + 本地 Mock OpenList 联调服务器

**目标**：不依赖任何外部 OpenList 账号，一条命令即可在本地 `http://127.0.0.1:4173` 启动**真实最新 `OpenList-Frontend` + 完整 Mock API + 实时注入当前主题**，供本地开发与后续 Playwright 测试复用。

**需创建文件**：
- `scripts/fetch-upstream.mjs`：
  - 支持环境变量 `UPSTREAM_VERSION`（默认调用 GitHub API `https://api.github.com/repos/OpenListTeam/OpenList-Frontend/releases/latest` 获取最新正式 Release，如 `v4.2.10`）。
  - 下载 Release 资产中的 `openlist-frontend-dist-v*.tar.gz`，解压到 `.upstream-cache/dist/`，并在 `.upstream-cache/version.json` 记录 `{ tag, fetchedAt, assetName }`。
  - 若本地已缓存同版本且未传 `--force`，则直接跳过下载。
- `dev/mock-data.mjs`：
  - 构造贴近真实日常网盘的目录树：
    - `/` 根目录包含：`Movies/`、`Music/`、`Photos/`、`Documents/`、`Projects/`、`README.md`、`Welcome.txt`
    - 子目录内包含各类型文件（`ObjType`: FOLDER/VIDEO/AUDIO/TEXT/IMAGE），带合理文件大小与修改时间，支持 `/api/fs/list`、`/api/fs/get`、`/api/fs/dirs`、`/api/fs/search` 与 `/api/media/status`（返回 `enabled: true`）及基础媒体列表。
- `dev/mock-server.mjs`：
  - 使用 Node 内置 `http` 模块（零 Express 依赖），默认监听 `PORT=4173`。
  - 启动前检查 `.upstream-cache/dist/index.html` 是否存在，不存在则提示先运行 `npm run fetch:upstream`（或自动调用）。
  - **支持两种模式**：
    - 默认 Mock 模式：所有 `/api/*` 由 `mock-data.mjs` 响应，`/manifest.json` 返回模拟 Go 后端的最小 manifest。
    - 真实后端代理模式：若设置了 `DEV_PROXY_TARGET=http://localhost:5244`，则把 `/api/*`、`/d/*`、`/p/*`、`/manifest.json` 透明转发到真实 OpenList 实例！
  - **静态资源与 HTML 注入**：
    - 提供 `/__ol_pwa__/openlist-pwa.min.css` 和 `/__ol_pwa__/openlist-pwa.min.js`（直接读取 `dist/` 最新构建产物，不加缓存头）。
    - 提供 `.upstream-cache/dist/` 下的 `/assets/*`, `/static/*`, `/images/*`, `/streamer/*`。
    - 所有其他路径（SPA catch-all）返回处理后的 `index.html`：模拟 Go 后端替换那 9 个占位符，并将 `<!-- customize head -->` 替换为引入 `/__ol_pwa__/openlist-pwa.min.css` 与 `/__ol_pwa__/openlist-pwa.min.js`（对 `/@manage` 模拟 Go 行为或通过 `?mode=dist` 模拟 `dist_dir` 增强包）。

**禁止事项**：
- 禁止把 `.upstream-cache/` 提交到 Git。
- 禁止在 Mock Server 里修改 `.upstream-cache/dist/index.html` 原文件（只能在内存里替换后返回）。

**强制自检命令**：
```bash
npm run fetch:upstream
node dev/mock-server.mjs &
SERVER_PID=$!
sleep 2
curl -sf http://127.0.0.1:4173/api/public/settings | grep -q "OpenList PWA Demo"
curl -sf http://127.0.0.1:4173/ | grep -q "openlist-pwa.min.js"
kill $SERVER_PID
```
**通过标准**：成功拉取上游前端，Mock API 返回 `code: 200`，首页 HTML 正确注入主题脚本。

---

### M2：核心底座引擎（`src/types/*` + `src/core/*`）

**目标**：搭好配置管理、OS 探测、选择器注册表、亮暗模式同步、路由状态监听、OpenList 桥接与独立挂载容器。

**需创建文件**：
- `src/types/config.ts`、`src/types/openlist.ts`（严格按第 6 节和第 4.2 节接口实现）
- `src/core/selectors.ts`（集中收录第 4.1 节全部选择器，并导出 `query()`, `queryAll()`, `isInsideNoGesture(target)` 辅助函数）
- `src/core/config.ts`：
  - `getSiteConfig()`：合并默认配置与 `window.OPENLIST_PWA_CONFIG`
  - `getUserPrefs()` / `updateUserPrefs(partial)` / `resetUserPrefs()`：读写 `localStorage["ol_pwa_prefs_v1"]`（带 `try/catch` 防隐身模式抛异常），并提供 `subscribePrefs(listener)` 通知各模块响应
  - `isModuleEnabled(name: ModuleName): boolean`
- `src/core/platform.ts`：
  - `detectOsPlatform(): ResolvedPlatform`：
    - 优先识别 `navigator.userAgentData?.platform` 与 `navigator.userAgent` + `navigator.maxTouchPoints`（注意 iPadOS 13+ UA 伪装为 Macintosh，需结合 `maxTouchPoints > 1` 判定为 Apple 平板）
    - iOS / iPadOS / macOS → `"apple"`
    - Android / ChromeOS → `"material"`
    - Windows / Linux / 其他桌面 → `"fluent"`
  - `isStandalonePwa(): boolean`：检测 `matchMedia("(display-mode: standalone)")` 或 `(navigator as any).standalone === true`
  - `isMobileViewport(): boolean`：`matchMedia("(max-width: 768px)")`
  - `applyPlatformAttributes()`：将 `data-ol-platform`, `data-ol-density`, `data-ol-standalone`, `data-ol-touch` 同步到 `document.documentElement`
- `src/core/theme-sync.ts`：
  - 监听 `document.documentElement`（及 `body`）的 `class` 变化，判断 `.hope-ui-dark` 是否存在 → 写入 `data-ol-theme="dark" | "light"`
  - 自动读取 `config.accentColor || window.OPENLIST_CONFIG?.main_color || "#0a84ff"`，计算并写入 `--ol-accent`、`--ol-accent-soft`、`--ol-accent-fg`
  - **动态同步 `<meta name="theme-color">`**：亮暗模式或皮肤切换后，从计算后的 `--ol-chrome-bg` 读取实色值更新 `<meta name="theme-color">`，实现原生 App 顶部状态栏无缝融合
  - 提供 `setColorMode(mode: ColorModePreference)`：与 Hope UI 的 `hope-ui-color-mode` 本地存储及 DOM 类名同步，并支持 `"system"` 跟随 `prefers-color-scheme`
- `src/core/route.ts`：
  - `classifyRoute(pathname: string)` → `"manage" | "media" | "login" | "share" | "home"`（识别 `/@manage`, `/@media`, `/@login`, `/@s/`, 以及根据 `.obj-box` 内是否处于文件预览态细分为 `"file"`）
  - 订阅 `bridge.onPathnameChange()` + `popstate` + `hashchange` 兜底，更新 `document.documentElement.dataset.olRoute`
- `src/core/bridge.ts`：
  - 封装 `navigate(path)`, `navigateParent()`, `openSearch()`, `openLocalSettings()`, `triggerRefresh()`, `listDirs(path)`, `isMediaEnabled()`, `isManagePage()`
  - 优先调用 `window.OpenListPlugin?.bus` / `window.OpenListPlugin?.fs`，无插件对象时提供安全 DOM/History 降级（例如 `openSearch()` 降级点击 `.header-right` 内搜索按钮；`triggerRefresh()` 降级点击 `[tips="refresh"]` 或派发路由重载）
- `src/core/dom-root.ts` & `src/core/icons.ts`：
  - `getPwaRoot()`：创建或复用 `<div id="ol-pwa-root" data-ol-pwa="true">`
  - `el(tag, attrs, children)`：安全创建 DOM 元素，文本一律用 `textContent`，杜绝 XSS
  - 轻量 SVG 图标集合（首页、返回、搜索、媒体库、外观/调色板、安装、侧栏折叠、刷新、太阳、月亮、键盘、关闭、目录、勾选）

**强制自检命令**：
```bash
npm run typecheck && npm run build
```

---

### M3：语义化 CSS 骨架 + 三套 OS 轻量 Token 皮肤（`src/styles/*`）

**目标**：完成高颜值、无布局抖动、全前台覆盖的现代原生视觉体系，让页面不依赖重度 DOM 改写就已经焕然一新。

**核心设计规范（严格执行，避免廉价感）**：
1. **`src/styles/tokens.css`**：
   - 定义完整语义 Token：
     - 表面层：`--ol-bg`、`--ol-surface`、`--ol-surface-elevated`、`--ol-surface-hover`、`--ol-chrome-bg`
     - 边框与分割线：`--ol-border`、`--ol-border-strong`
     - 文字：`--ol-text`、`--ol-text-muted`
     - 圆角与间距：`--ol-radius-sm`、`--ol-radius-md`、`--ol-radius-lg`、`--ol-radius-sheet`、`--ol-row-py`（随 `data-ol-density="compact"` 自动缩紧）
     - 毛玻璃与动效：`--ol-blur`、`--ol-shadow-card`、`--ol-shadow-float`、`--ol-ease-spring`（`cubic-bezier(0.22, 1, 0.36, 1)`）、`--ol-duration`
     - 安全区与布局尺寸：`--ol-safe-top: env(safe-area-inset-top, 0px)`、`--ol-safe-bottom: env(safe-area-inset-bottom, 0px)`、`--ol-header-h: 56px`、`--ol-tabbar-h: 60px`、`--ol-sidebar-w: 256px`
   - 分别定义 `html[data-ol-theme="light"]` 和 `html[data-ol-theme="dark"]` 的高对比度现代色板（**严禁纯黑 `#000` 配纯白硬边框，深色模式采用分层深灰/深靛灰表面**）。
2. **三套轻量 OS 皮肤（每套只覆写差异 Token 与极少量标志性特征）**：
   - `src/styles/themes/apple.css`（`html[data-ol-platform="apple"]`）：
     - 字体栈：`-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", ...`
     - 强毛玻璃：`--ol-blur: blur(22px) saturate(180%)`
     - 大圆角：`--ol-radius-md: 12px`, `--ol-radius-lg: 18px`, `--ol-radius-sheet: 22px`
     - 半透明悬浮顶栏/底栏 + 细腻描边 + 轻柔扩散阴影
   - `src/styles/themes/material.css`（`html[data-ol-platform="material"]`）：
     - 字体栈：`Roboto, "Noto Sans SC", system-ui, sans-serif`
     - Material 3 Tonal Surface（用 `color-mix(in srgb, var(--ol-accent) 8%, var(--ol-surface))` 生成柔和主题色表面分层，避免强模糊开销）
     - 胶囊形选中指示器（`border-radius: 9999px`）+ 明显的按压态与 FAB 悬浮按钮圆角（`16px`）
   - `src/styles/themes/fluent.css`（`html[data-ol-platform="fluent"]`）：
     - 字体栈：`"Segoe UI Variable", "Segoe UI", "Microsoft YaHei UI", system-ui, sans-serif`
     - 精致紧凑桌面圆角（`--ol-radius-md: 8px`, `--ol-radius-lg: 12px`）、Mica 轻透侧栏、左侧细强调指示条、高信息密度行高与清晰 hover 描边
3. **`src/styles/layout.css`**：
   - `.header`：固定吸顶（`position: sticky; top: 0`）、适配 `padding-top: var(--ol-safe-top)`、毛玻璃背景 + 底部微弱分割线
   - `.nav`：移动端改为**单行横向平滑滚动**（隐藏滚动条，`white-space: nowrap`），防止长路径折行占满半屏！
   - 桌面端当 `html[data-ol-sidebar="open"]` 且视口 `>= 1120px` 且处于 `home` 路由时，为主内容区平滑让出 `padding-left: var(--ol-sidebar-w)`，与桌面常驻侧边栏形成完整双栏 App 布局
   - 移动端（`max-width: 768px`）自动为 `.body` 底部留出 `calc(var(--ol-tabbar-h) + var(--ol-safe-bottom) + 20px)`，并将 `.left-toolbar-box`（右下角悬浮工具球）和 `.center-toolbar`（多选操作条）上移到 Tab 栏上方，绝不互相遮挡！
   - 若站长配置了 `wallpaperUrl`（写入 `--ol-wallpaper`），背景铺满并自动给 `.obj-box` / `.header` 叠加半透明毛玻璃确保文字清晰可读。
4. **`src/styles/components.css`**：
   - `.obj-box`：现代卡片表面、无生硬重阴影、平滑圆角
   - `.list-item`：取消官方悬停放大抖动（原版 `scale(1.01)` 容易模糊文字），改为细腻的瞬态背景高亮 + 平滑过渡 + 移动端增大触控热区（最小高度 `48px`）
   - `.grid-item`：精致卡片边框与缩略图圆角裁剪
   - 移动端（`max-width: 768px`）将 `.hope-modal__content` 改造为 **Bottom Sheet**（底部贴边、顶部 `border-radius: var(--ol-radius-sheet) var(--ol-radius-sheet) 0 0`、底部安全区 padding、滑入动画）
   - 预览页外框（视频/音频/文档/Markdown）、登录页居中毛玻璃卡片、`/@media` 媒体库顶栏与卡片配色联动、`/@manage` 后台（`html[data-ol-route="manage"]`）轻量字体/圆角/主色统一
   - 当配置 `hideFooter: true`（`html[data-ol-hide-footer="true"]`）时隐藏 `.footer`
5. **`src/styles/ui-shell.css`**：
   - 为 `#ol-pwa-root` 下自绘原生组件写完整样式（底栏、外观抽屉、桌面常驻侧栏、下拉刷新圆环、边缘侧滑箭头气泡、快捷键速查弹窗、PWA 安装提示条）。

**强制自检命令**：
```bash
npm run typecheck && npm run build
```

---

### M4：原生 App 交互壳模块（`src/modules/*`）

**目标**：实现高稳定、低耦合的 5 个核心原生交互模块（全部挂载在 `#ol-pwa-root`）。

#### 1. `src/modules/bottom-nav.ts`（移动端底部 Tab 栏）
- 仅在移动端视口（`<= 768px`）且非 `/@manage`、非 `/@login` 页面显示。
- 固定在屏幕底部，适配 `padding-bottom: var(--ol-safe-bottom)`，毛玻璃底色（Apple 风）/ Tonal 胶囊指示器（Material 风）/ 精简顶线（Fluent 风）。
- Tab 项（4~5 个，清晰直觉）：
  1. **返回 / 文件**（在子目录时显示「返回上一级」，点击调用 `bridge.navigateParent()`；在根目录时显示「文件」并高亮）
  2. **搜索**（点击调用 `bridge.openSearch()` 唤起原生搜索弹窗）
  3. **媒体库**（仅当检测到媒体库可用或当前在 `/@media` 时显示，点击跳转 `/@media/video` 或返回 `/`）
  4. **更多 / 工具**（切换展开 OpenList 原生工具菜单或调用 `bridge.openLocalSettings()`）
  5. **外观**（打开本主题 `appearance-drawer`；若有可安装 PWA 提示则带一个小圆点徽标）

#### 2. `src/modules/appearance-drawer.ts`（访客端外观抽屉）
- 桌面端在侧边栏底部及顶栏/边缘提供克制的触发按钮，移动端由底部 Tab 栏「外观」直接唤起；桌面端也可通过快捷键打开。
- 抽屉形态：桌面端右侧滑出毛玻璃面板，移动端底部弹出 Bottom Sheet（带半透明遮罩，支持点遮罩或按 `Esc` 关闭）。
- 内含控件（全部绑定 `config.ts` & `theme-sync.ts` 立即生效并持久化）：
  1. **平台风格分段选择器**：自动 / Apple / Material / Fluent
  2. **色彩模式分段选择器**：跟随系统 / 浅色 / 深色
  3. **列表密度切换**：舒适 / 紧凑
  4. **手势增强开关**：开启/关闭下拉刷新与边缘侧滑
  5. **PWA 安装卡片**：根据 `pwa.ts` 状态动态显示「安装为桌面/手机应用」按钮或 iOS Safari 「分享 → 添加到主屏幕」图文步骤（已处于 `standalone` 模式则显示「已作为独立应用运行 ✓」）
  6. **恢复默认**按钮

#### 3. `src/modules/desktop-sidebar.ts`（桌面端常驻分栏侧边栏）
- 仅在桌面宽屏（`>= 1120px`）且处于前台文件浏览路由（`home` / `file`）生效；如果检测到 OpenList 官方 `MediaSidebar` 已经展开（`/@media` 页面），自动隐藏本侧边栏避免出现双侧栏冲突！
- 固定在左侧 `width: var(--ol-sidebar-w)`，顶部与顶栏对齐，支持：
  - 顶部快捷入口：根目录、最近访问目录（保存在 `localStorage`，最多 5 条）、媒体库入口（若启用）
  - 可展开的目录树：懒加载调用 `bridge.listDirs(path)` 获取子文件夹，点击节点调用 `bridge.navigate(path)`，当前路径高亮显示
  - 底部常驻操作区：折叠侧边栏按钮、打开外观抽屉按钮、PWA 安装入口（若可安装）
  - 右边缘 `4px` 拖拽手柄：支持拖拽调整宽度（`200px ~ 360px`）并持久化到 `desktopSidebarWidth`
  - 折叠后在屏幕左侧留出一个极小的展开按钮，并将 `html[data-ol-sidebar="closed"]` 回收主内容区左侧留白。

#### 4. `src/modules/gestures.ts`（下拉刷新 + 边缘侧滑返回，严格防误触状态机）
- 若 `prefs.gesturesEnabled === false` 或非触控设备，直接跳过绑定。
- `touchstart` 阶段先检查 `isInsideNoGesture(e.target)` 与 `e.touches.length !== 1`，满足任一条件立即放弃本次手势。
- **分支 A：下拉刷新**（仅在 `enablePullToRefresh !== false` 且 `window.scrollY <= 0` 时进入候选）：
  - `touchmove` 判定：`dy > 12` 且 `Math.abs(dy) > Math.abs(dx) * 1.6` 锁定为 pull 状态；
  - 显示顶部居中的阻尼胶囊指示器（位移 `Math.min(dy * 0.45, 96)` px），超过阈值 `72px` 时图标旋转并高亮提示「释放刷新」；
  - `touchend` 超过 `72px` 时触发 `bridge.triggerRefresh()` 并展示 `600ms` 旋转反馈后回弹收起。
- **分支 B：边缘侧滑返回**（仅在 `enableSwipeBack !== false` 且当前不在根目录 `/` 时进入候选）：
  - 起始横坐标热区：
    - 非 standalone 模式（避让 iOS Safari 原生 `0~18px` 返回手势）：`18 <= startX <= 44`
    - standalone PWA 模式：`0 <= startX <= 38`
  - `touchmove` 判定：`dx > 14` 且 `Math.abs(dx) > Math.abs(dy) * 1.8` 锁定为 swipe 状态；
  - 左侧浮现跟随手指阻尼移动的半透明返回箭头气泡；
  - `touchend` 超过阈值 `84px` 时触发 `bridge.navigateParent()`。

#### 5. `src/modules/shortcuts.ts` & `src/modules/media-compat.ts`
- `shortcuts.ts`：
  - 忽略焦点在 `INPUT` / `TEXTAREA` / `SELECT` / `[contenteditable="true"]` / `.monaco-editor` 内的按键！
  - `Alt + ArrowLeft` 或 `Backspace` → `bridge.navigateParent()`
  - `Shift + ?` → 开关「快捷键速查弹窗」（展示搜索 `Cmd/Ctrl+K`、上级目录 `Alt+←`、切换侧边栏 `Cmd/Ctrl+B`、打开外观 `Cmd/Ctrl+,`、刷新 `R`）
  - `Cmd/Ctrl + B` → 切换桌面端常驻侧边栏
  - `Cmd/Ctrl + ,` → 打开/关闭外观抽屉
  - `Escape` → 关闭本主题打开的外观抽屉或快捷键弹窗
- `media-compat.ts`：
  - 监听 `/@media` 路由变化与底部常驻音乐播放器出现，动态设置 CSS 变量 `--ol-music-bar-offset`，确保移动端底栏与音乐播放器不重叠。

**强制自检命令**：
```bash
npm run typecheck && npm run build
```

---

### M5：分级 PWA 增强引擎 + 可选满血反代套件

**目标**：默认零改动即装即用；反代 3 行配置即解锁同源安全 SW 离线壳与满血 Manifest。

**需创建文件**：
- `src/modules/pwa.ts`：
  1. **Viewport 安全区补丁**：检查 `<meta name="viewport">`，若不含 `viewport-fit=cover`，自动追加 `, viewport-fit=cover`。
  2. **Apple PWA Meta 补齐**：确保存在 `apple-mobile-web-app-capable="yes"`、`mobile-web-app-capable="yes"` 与 `apple-mobile-web-app-status-bar-style="black-translucent"`。
  3. **Manifest 健康自检（`auditManifest()`）**：
     - 异步读取 `<link rel="manifest">` 的 JSON 内容；
     - 检查是否满足：HTTPS/localhost、`display` 为 `standalone`/`minimal-ui`/`fullscreen`、`icons` 是否含 SVG (`sizes: "any"`) 或明确 `>=192` 与 `>=512` 图标；
     - 将结果暴露给 `appearance-drawer`。
  4. **安装事件拦截与跨平台引导**：
     - 监听 `beforeinstallprompt` 与 `appinstalled` 事件；
     - 暴露 `canPromptInstall()`, `promptInstall()`, `isIosSafari()`, `isStandalone()`；
     - 在非 standalone 且可安装（或 iOS Safari）时，于外观抽屉内提供一键安装 / 引导卡片（不在首屏强行弹窗打扰用户）。
  5. **安全同源 Service Worker 探测注册**：
     - 读取 `swUrl = config.swUrl || "/sw.js"`；
     - 仅在 `isSecureContext` 且 `"serviceWorker" in navigator` 时，先执行 `fetch(swUrl, { method: "HEAD", cache: "no-store" })`；
     - **仅当 `res.ok` 且响应头 `content-type` 包含 `javascript` 时**才调用 `navigator.serviceWorker.register(swUrl, { scope: "/" })`。
- `public/optional-pwa/sw.js`：
  - `NEVER_CACHE_PREFIXES = ["/api/", "/d/", "/p/", "/ad/", "/ap/", "/ae/", "/sd/", "/sad/", "/tc/", "/dav/", "/s3/"]`
  - 遇到上述路径、非 `GET`、跨域或含 `Range` 头的请求，直接 `return`（走原生网络栈）。
  - `request.mode === "navigate"`：Network-First，网络失败时回退内置离线页 `/ol-pwa-offline.html`。
  - `/assets/`、`/static/`、`/images/`：Stale-While-Revalidate，缓存键带版本号 `ol-pwa-shell-v1`，`activate` 阶段自动清理旧版本缓存。
- `public/optional-pwa/offline.html`：极简美观自适应亮暗的离线提示页（带重新连接按钮）。
- `public/optional-pwa/manifest.webmanifest`：标准满血 Manifest 模板（含 `display_override: ["window-controls-overlay", "standalone"]`、`192x192` / `512x512` `any` + `maskable` 图标占位）。
- `deploy/nginx-pwa.conf` & `deploy/caddy-pwa.conf`：复制即用的反代配置片段。

**强制自检命令**：
```bash
npm run typecheck && npm run build
node --check public/optional-pwa/sw.js
```

---

### M6：`dist_dir` 增强包合成器 + Playwright 自动化契约门禁

**目标**：打通第二种交付形态（`dist_dir` 增强包），并建立能在 CI 里自动拦截上游破坏性改动的 Playwright 回归套件。

**需创建文件**：
- `scripts/build-dist-overlay.mjs`：
  1. 确保 `.upstream-cache/dist/` 和 `dist/openlist-pwa.min.{js,css}` 存在；
  2. 复制上游 `.upstream-cache/dist/` 到 `dist/overlay-dist/`；
  3. 将 `dist/openlist-pwa.min.css` 和 `dist/openlist-pwa.min.js` 拷贝到 `dist/overlay-dist/static/openlist-pwa/`；
  4. 修改 `dist/overlay-dist/index.html`：
     - 升级 `<meta name="viewport">` 追加 `viewport-fit=cover`；
     - 在 `</head>` 之前（位于 `<!-- customize head -->` 之外）注入基于 `window.OPENLIST_CONFIG.cdn || window.OPENLIST_CONFIG.base_path || ""` 同步插 `<link>` 和 `<script>` 的极薄引导段，兼容任意子路径 `base_path`、CDN 与 `/@manage` 页面；
  5. **强校验 9 个 Go 后端占位符**（第 4.3 节列表），缺少任意一个立即 `process.exit(1)`；
  6. 打包输出 `dist/openlist-pwa-dist-<upstreamTag>.tar.gz`。
- `scripts/check-upstream-contract.mjs`：
  - 检查构建产物大小（`openlist-pwa.min.js` + `openlist-pwa.min.css` gzip 合计 `< 35 KB` 告警 / `< 50 KB` 失败）；
  - 检查 `dist/overlay-dist/index.html` 9 个 Go 占位符完好；
  - 检查 `dist/openlist-pwa-dist-*.tar.gz` 压缩包内包含 `index.html`。
- `playwright.config.ts`：
  - 配置 `webServer` 自动启动 `node dev/mock-server.mjs`（端口 `4173`）；
  - 定义 `desktop-chromium`（`1440x900`）和 `mobile-chromium`（`390x844`, `hasTouch: true`, `isMobile: true`）。
- `tests/e2e/contract.spec.ts`：
  - 断言 OpenList 上游关键 DOM 选择器（`.header`, `.body`, `.nav`, `.obj-box`, `.list-item`, `.left-toolbar-box`, `.footer`）全部可见。
- `tests/e2e/smoke.spec.ts`：
  - 初始化断言（`data-ol-ready="true"`、零 `console.error` / `pageerror`、`#ol-pwa-root` 位于 `#root` 之外）；
  - 桌面端断言（常驻侧边栏可见、点击目录无刷新跳转、打开外观抽屉切换 `apple`/`material`/`fluent`、亮暗双向同步与 `<meta name="theme-color">` 更新、无横向溢出）；
  - 移动端断言（底部 Tab 栏可见、打开外观 Bottom Sheet、点击搜索唤起原生搜索弹窗、`viewport-fit=cover` 生效、无横向溢出）；
  - 安全 SW 探测断言（无控制台报错）。

**强制自检命令**：
```bash
npx playwright install chromium
npm run build:dist-overlay
npm run check:contract
npm run test:e2e
```
**通过标准**：全部契约测试与桌面/移动 Playwright 测试 100% 通过。

---

### M7：GitHub Actions 自动化流水线 + 文档与 GitHub Pages 配置生成器

**目标**：建立全自动跟踪 OpenList 上游更新、熔断保护、多渠道发布与用户文档站。

**需创建文件**：
- `.github/workflows/ci.yml`（PR / Push 自动验证）
- `.github/workflows/track-upstream.yml`（每 6 小时巡检上游最新正式 Release → 构建 + Playwright 冒烟测试 → 通过则自动推 Tag `v<upstream>-pwa.1`，失败则熔断并自动建带报告的 Issue 且防重复建单）
- `.github/workflows/release.yml`（Tag 触发：发 GitHub Release 含注入包 + `dist_dir` 压缩包 + 可选反代配置、可选发布 npm 同步 CDN、部署 GitHub Pages 文档站）
- `README.md` & `README.zh-CN.md`（中英双语：2 行代码快速开始、`dist_dir` 指南、完整配置表、可选反代解锁满血 PWA、开发说明）
- `docs/index.html`（单文件落地页 + 在线「自定义头部」可视化配置片段生成器）

**强制自检命令**：
```bash
node -e 'const fs=require("fs"); for(const f of fs.readdirSync(".github/workflows")){console.log(f, fs.readFileSync(".github/workflows/"+f,"utf8").length)}'
npm run typecheck && npm run build:dist-overlay && npm run check:contract && npm run test:e2e
```

---

## 8. 给 `deepseek-v4.1-flash` 的分段执行指引

建议按以下 **3 轮指令** 分段交给 `deepseek-v4.1-flash` 执行：

1. **第 1 轮（M0 + M1 + M2）**：
   > 「请先完整阅读 `/home/agent/openlist-pwa/PLAN.md`，严格遵守第 3 节的 10 条铁律和第 4 节的已核实契约。现在只完成 **M0、M1、M2**，全部文件写完后运行对应的自检命令，确认全部通过后再停下汇报，不要提前做 M3。」
2. **第 2 轮（M3 + M4 + M5）**：
   > 「继续按 `PLAN.md` 完成 **M3、M4、M5**。注意：所有 OpenList 选择器必须从 `src/core/selectors.ts` 引用；新增 UI 全部挂载在 `#ol-pwa-root` 内；手势模块严格按 M4 数值状态机实现；`sw.js` 注册前必须做 `HEAD` + `Content-Type` 探测。完成后跑 `npm run typecheck && npm run build && node --check public/optional-pwa/sw.js` 并汇报产物大小。」
3. **第 3 轮（M6 + M7）**：
   > 「继续按 `PLAN.md` 完成 **M6、M7**，特别注意 `build-dist-overlay.mjs` 必须强校验 9 个 Go 占位符。完成后运行 `npm run build:dist-overlay && npm run check:contract && npm run test:e2e`，确保全部 Playwright 桌面端与移动端测试 100% 通过后汇报结果。」

---

## 9. 后续交接给 Antigravity 的深度打磨清单

当 `deepseek-v4.1-flash` 跑完 M0~M7 并通过所有自动化检查后，交回给 Antigravity 接手时，将重点负责：

1. **架构与安全审计**：复核是否误触 SolidJS DOM、检查内存泄漏（监听器清理）、XSS 防护审计、检查打包后 gzip 体积与 CSS 特异性冗余。
2. **真机与多端视觉精修**：启动内置浏览器实机渲染截屏审查，逐像素微调 Apple HIG（毛玻璃层次与饱和度）、Material 3（Tonal 色阶与胶囊间距）、Fluent（边框对比度与紧凑列表对齐）在亮/暗双模式及 `/@media`、预览页下的质感与微动效。
3. **复杂边界用例硬化**：排查子路径部署（`base_path`）、自定义 `cdn` URL、长文件名/多级面包屑、大目录树加载性能、iOS Safari 独立模式底部安全区与键盘弹起避让、真实 OpenList 实例联调兼容。
4. **CI 流水线与文档最终验收**：审核 GitHub Actions 权限最小化、熔断 Issue 防重复逻辑与 `dist_dir` 压缩包实装验证。

---

## 10. 施工完成记录（M0 → M7 交付验收）

> 本节由执行模型在完成全部里程碑后追加，记录实测结果与两处对计划书的必要修正。

### 10.1 里程碑状态

| 里程碑 | 状态 | 关键产出 |
| :--- | :--- | :--- |
| M0 工程脚手架 | ✅ | `package.json`（`dependencies: {}`）/ `tsconfig.json` 严格模式 / `vite.config.ts`（IIFE + 固定文件名） |
| M1 上游拉取 + Mock 联调 | ✅ | `scripts/fetch-upstream.mjs` 实测拉取 `v4.2.10`；`dev/mock-server.mjs` 托管**真实上游 dist** + Mock API |
| M2 核心底座 | ✅ | `src/types/*`、`src/core/*` 八个模块全部实现 |
| M3 三套 OS 皮肤 | ✅ | `tokens → apple/material/fluent → layout → components → ui-shell` |
| M4 原生交互壳 | ✅ | bottom-nav / appearance-drawer / desktop-sidebar / gestures / shortcuts / media-compat |
| M5 分级 PWA | ✅ | `src/modules/pwa.ts`、`public/optional-pwa/*`、`deploy/{nginx,caddy}-pwa.conf` |
| M6 增强包 + 契约门禁 | ✅ | `build-dist-overlay.mjs`（9 占位符强断言）、`check-upstream-contract.mjs`、Playwright 三套件 |
| M7 CI/CD + 文档 | ✅ | `ci.yml` / `track-upstream.yml` / `release.yml`、中英 README、`docs/index.html` 配置生成器 |

### 10.2 实测验收数据

```
typecheck           0 errors
build               dist/openlist-pwa.min.js  46.8 KB raw / 15.7 KB gzip
                    dist/openlist-pwa.min.css 38.5 KB raw /  6.7 KB gzip
                    合计 22.4 KB gzip  (< 30 KB 目标，< 35 KB 告警线)
build:dist-overlay  9/9 Go 占位符完好，openlist-pwa-dist-v4.2.10.tar.gz (621 entries)
check:contract      OK（体积 / 占位符 / bootstrap / viewport-fit / 压缩包 / SW 规则全部通过）
test:e2e            53 passed, 11 skipped（desktop-chromium 1440×900 + mobile-chromium 390×844）
sw.js               node --check 通过
```

Playwright 覆盖：上游 DOM 契约（8 项锚点 + 网格/列表双布局）、主题引导、三皮肤切换与持久化、
亮暗双向同步与 `theme-color`、密度、抽屉 / 面板 / Bottom Sheet、侧栏拖拽调宽、Ctrl+B、
移动端 Tab 栏避让、原生搜索唤起、无横向溢出、`viewport-fit=cover`、零 console.error、
以及**两种交付形态各自的真实启动验证**。

### 10.3 对计划书的两处修正（均已实测验证）

1. **`vite.config.ts` 的 `emptyOutDir` 必须为 `false`**（计划书未提及）。
   `dist/` 同时存放 `overlay-dist/` 与发布压缩包，而 `npm run build` 会先于
   `build:dist-overlay` 执行；`emptyOutDir: true` 会把上一轮产物连同已发布的
   tarball 一起删掉。两个产物文件名均固定无 hash，不会残留旧文件。

2. **桌面侧边栏需让位于 OpenList 原生媒体库侧栏**（计划书 §M4 只说「检测到
   `MediaSidebar` 已展开时自动隐藏」，但实际实现更复杂）。
   实测发现 `App.tsx` 中 `<MediaSidebar />` **不受路由限制**，只要启用媒体库就会在
   每条路由渲染一个无类名的 `<aside>`，导致出现双栏。最终方案：
   - 文件路由（`home`/`file`）下由主题目录树占用左侧轨道，原生 aside 由
     `layout.css` 折叠；
   - `/@media` 路由下主题侧边栏整体让位（`nativeSidebarHasRail()`）；
   - 选择器集中登记为 `SELECTORS.nativeSidebar`（`#root aside`）。

3. **`--ol-row-py` 的密度覆盖必须提高特异性**。三套皮肤各自声明 `--ol-row-py`，
   与 `html[data-ol-density="compact"]` 同权重且后加载，导致 Material 皮肤下
   紧凑密度失效。已改为 `html[data-ol-platform][data-ol-density="compact"]`。

### 10.4 交接给 Antigravity 的起点

计划书 §9 的四项打磨清单全部适用，另补充实测发现的关注点：
- 真机 iOS Safari 独立模式下的底部安全区与键盘弹起避让（本环境仅 Chromium 模拟）；
- `wallpaperUrl` 与 `/@media` 音乐播放条同时存在时的层级关系；
- 原生 `MediaSidebar` 在 `base_path` 子路径部署下的折叠规则是否仍然精确。

---

## 11. 首席架构师（Antigravity）接手审计与精修记录

> 本节记录按 §9 四项清单与 §10.4 关注点完成的全量代码审计、缺陷修复与验证结果。

### 11.1 已修复缺陷与硬化项（共 19 项）

| 类别 | 模块 / 文件 | 发现问题 | 修复方案 |
| :--- | :--- | :--- | :--- |
| **安全与内存** | `src/main.ts` | `wallpaperUrl` 直接拼入 CSS `url("...")` 存在注入风险；与 `theme-sync.ts` 重复监听 `prefers-color-scheme`；`destroy()` 未清理 `ol-pwa-active` 与 `data-ol-*` | 增加协议白名单校验（`http(s):`/`/`/`./`/`../`/`data:image/`）与引号转义；移除重复监听；`applyLook()` 联动 `syncMetaThemeColor()`；补全 `destroy()` 状态清理 |
| **铁律收口** | `selectors.ts`, `bridge.ts`, `shortcuts.ts`, `media-compat.ts` | 存在 3 处散落硬编码选择器（`[class*='media-sidebar']`、`.monaco-editor`、`#ol-pwa-root`） | 全部收口至 `SELECTORS` 与 `PWA_ROOT_ID` |
| **性能与观察器** | `src/core/theme-sync.ts` | `MutationObserver` 监听 `style` 属性，侧栏拖拽与写 CSS 变量时高频触发 `getComputedStyle()` 重排 | 改为仅监听 `class` 属性（`.hope-ui-dark`） |
| **SPA 路由** | `src/core/route.ts` | `bootObserver` 首次发现 `.obj-box` 后永久断开，切换 `/@media`/`/@manage` 再返回 `/` 时新 `.obj-box` 失联 | 跟踪 `observedBox` 引用并在 `applyRoute()` 与 `#root` 变动时自动重绑 |
| **桥接与子路径** | `src/core/bridge.ts` | `currentPath()` 存在 `/pan` 误截 `/pan2` 风险；`triggerRefresh()` 成功 `bus.emit` 后仍点击 DOM 导致双倍刷新；`isMediaEnabled()` 首屏抢跑永久锁死 `false` | 统一边界安全 `stripBasePath()`；`bus.emit` 成功后立即 `return`；仅在检测到 `true` 时缓存媒体库能力；`listDirs()` 失败返回 `null` 避免误缓存空目录 |
| **交互逻辑** | `src/modules/shortcuts.ts` | Mac / Windows 快捷键显示反转（Mac 显示 `Ctrl`，Windows 显示 `Cmd`） | 修复为 Mac 显示 `⌘`、非 Mac 显示 `Ctrl` |
| **权限配置** | `src/modules/appearance-drawer.ts` | `allowUserCustomization: false` 未隐藏自定义控件与恢复默认按钮 | 真正隐藏外观设置控件与重置按钮，仅保留提示与安装卡片；初始关闭态加 `inert` |
| **子路径兼容** | `src/modules/bottom-nav.ts`, `src/modules/gestures.ts` | 使用含 `base_path` 的 `getCurrentPath()` 判断根目录与侧滑返回，子路径及分享根目录误判；`gestures.ts` 在非触控桌面端仍绑 `{ passive: false }` 且未清理刷新定时器 | 改用 `getCurrentDirPath()` 与 `bridge.parentPath() !== null`；清理 `refreshTimer`；非触控桌面端跳过触摸监听 |
| **侧栏硬化** | `src/modules/desktop-sidebar.ts` | 未剥离 `base_path` 且未解码中文/空格路径导致高亮失效；`pushRecentDir` 缺 `URIError` 防护；安装按钮在 `beforeinstallprompt` 后不刷新；`<span role="button">` 嵌套在 `<button>` 内；大目录无渲染上限 | 统一 `getCurrentDirPath()` + `safeDecode()`；`installBtn` 响应式显隐；拆分为 `.ol-pwa-sidebar-row`（独立 twisty + 节点按钮）并去重 `dblclick`；不缓存 `null` 失败态；单层上限 120 项防卡顿 |
| **媒体兼容** | `src/modules/media-compat.ts` | 全局监听 `body` `style` 变动，非 `/@media` 路由仍持续排队 rAF 且未在 `unmount()` 取消 | 非媒体路由直接短路，rAF 去重并在 `unmount()` 中 `cancelAnimationFrame` |
| **PWA 与 SW** | `src/modules/pwa.ts`, `public/optional-pwa/sw.js` | 子路径下 `scope: "/"` 触发 `SecurityError`；首次安装误报「发现新版本」；`sw.js` 未剥离 `scope` 前缀且缓存敏感路由 HTML | 按 `swUrl` 目录推导 `scope`；仅当 `controller` 存在且新 worker `installed` 时提示更新；`sw.js` 剥离 `registration.scope` 前缀且永不缓存 `/@manage`/`/@login`/`/@s/` |
| **视觉与安全区** | `themes/{apple,material,fluent}.css`, `layout.css`, `components.css`, `ui-shell.css` | 桌面端右侧抽屉被三套皮肤误加顶部 sheet 圆角；`html, body { overflow-x: hidden }` 破坏 `position: sticky`；移动端 `.body` 与 `#root` 双重叠加底栏留白；移动端列表项缺 `48px` 触控高度与 `dvh` 键盘避让 | 限定 sheet 圆角仅作用于 `[data-form="sheet"]`；改用 `overflow-x: clip`；消除移动端双重底部 padding；补齐 `48px` 触控高度与 `dvh` 兜底 |
| **CI/CD 门禁** | `.github/workflows/track-upstream.yml`, `.github/workflows/release.yml` | `track-upstream.yml` 检查 `refs/tags/${TAG}` 永远不存在导致每 6 小时无限推新 tag，且 `upstream_version` 未传给 `UPSTREAM_VERSION`；`release.yml` 权限过大、未锁定 tag 上游版本、无 `NPM_TOKEN` 时必败 | 改为检查 `git tag -l "${TAG}-pwa.*"` 并透传 `UPSTREAM_VERSION`；`release.yml` 收敛至 job 级最小权限、按 tag 锁定上游版本、门控 GitHub Release、无 `NPM_TOKEN` 时优雅跳过 |
| **文档站安全** | `docs/index.html` | 配置生成器直接拼接字符串，含引号或 `</script>` 时破坏代码片段 | 改用 `JSON.stringify(...).replace(/<\//g, "<\\/")` 安全序列化 |

### 11.2 实机截屏视觉审查追加修复（沙箱 Node 22 + Playwright Chromium）

通过沙箱免特权部署 Node `v22.14.0` 与 Playwright Chromium，拉取真实上游 `OpenList-Frontend v4.2.10` 并完成桌面端（1440×900）与移动端（390×844）实机截屏审查，追加定位并修复 3 项视觉与样式特异性问题：
1. **Apple 深色模式 `.obj-box` 白底分裂**：`layout.css` 未强制声明 `.obj-box` 背景色，导致外部切换 `.hope-ui-dark` 时 Hope UI 白色卡片透出。已统一设定 `.obj-box { background-color: var(--ol-surface) !important; color: var(--ol-text); }` 并保留 Material Tonal 与壁纸毛玻璃优先级。
2. **桌面端外观抽屉被右下角悬浮工具球遮挡**：`ui-shell.css` 原将 `html[data-ol-sheet="true"] .left-toolbar-box` 隐藏规则局限在 `@media (max-width: 768px)` 内。已提升至全端生效，桌面抽屉打开时不再被工具球覆盖。
3. **移动端列表触控高度与页脚避让**：为移动端 `.list-item` 增加 `min-height: 48px !important; height: auto !important;` 抵消 Hope UI 原子类限制；为移动端 `.footer` 增加底栏 `margin-bottom` 避让；并新增 `tests/e2e/hardening.spec.ts`（7 项架构回归用例）纳入 E2E 门禁。

### 11.3 完整端到端复测验收数据

```text
Node / npm                    v22.14.0 / 10.9.2
npm run typecheck             0 errors
npm run build                 openlist-pwa.min.js  46.7 KB raw / 15.7 KB gzip
                              openlist-pwa.min.css 38.9 KB raw /  6.6 KB gzip
                              合计 22.3 KB gzip（< 30 KB 目标，< 35 KB 告警线）
npm run build:dist-overlay    v4.2.10，9/9 Go 占位符完好，openlist-pwa-dist-v4.2.10.tar.gz (621 entries)
npm run check:contract        OK（体积 / 占位符 / bootstrap / viewport-fit / 压缩包 / SW 规则全部通过）
npm run test:e2e              64 passed, 14 skipped, 0 failed（desktop-chromium + mobile-chromium，含 contract / smoke / overlay / hardening 4 套件）
```
