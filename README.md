# OpenList-Glass

> 让你的 [OpenList](https://github.com/OpenListTeam/OpenList) 用起来像手机和电脑上的原生应用一样顺手。
> 只需在后台粘贴 **2 行代码**，无需改动服务器后端：自动根据访客设备切换 **苹果 / 安卓 / Windows** 风格界面，内置流畅相册看图灯箱、手机单手底部导航、电脑左侧目录树与桌面/手机应用安装支持。

<p align="center">
  <b>~48 KB gzip</b> · 适用 OpenList ≥ 4.2.9 · 免改后端 · 2 行代码即装即用 · 删掉即可恢复原样 · MIT
</p>

<p align="center">
  <a href="https://beingnoability.github.io/OpenList-Glass/demo/">在线体验 Demo</a> · <a href="https://beingnoability.github.io/OpenList-Glass/">可视化配置生成器</a> · <a href="#支持与赞助">赞助支持</a> · <a href="./README_en.md">English</a> · 简体中文
</p>

| 电脑端 · 苹果风格（浅色） | 电脑端 · Windows 风格（深色 + 外观面板） |
| :---: | :---: |
| ![Desktop Apple HIG Light](./docs/screenshots/desktop-apple-light.png) | ![Desktop Fluent 2 Dark](./docs/screenshots/desktop-fluent-dark.png) |

| 手机端 · 苹果风格（深色 · 悬浮玻璃底栏） | 手机端 · 安卓风格（浅色 · 柔和圆角） |
| :---: | :---: |
| <img src="./docs/screenshots/mobile-apple-dark.png" width="280" alt="Mobile Apple HIG Dark" /> | <img src="./docs/screenshots/mobile-material-light.png" width="280" alt="Mobile Material 3 Light" /> |

---

## 2 行代码快速安装

适用版本：**OpenList ≥ 4.2.9**（推荐 4.2.10 及以上）。

打开 OpenList 管理后台 → **设置 → 全局 → 自定义头部**，粘贴以下两行并保存（建议保留具体版本号如 `@1.2.0`，日常使用更稳定）：

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/openlist-glass@1.2.0/dist/openlist-pwa.min.css">
<script defer src="https://cdn.jsdelivr.net/npm/openlist-glass@1.2.0/dist/openlist-pwa.min.js"></script>
```

<details>
<summary>（推荐可选）夜间打开不闪白屏 + 更早弹出「安装应用」提示（粘贴在上面 2 行之前）</summary>

```html
<script>(function(){var b=function(e){if(!window.__OPENLIST_PWA_LOADED__){e.preventDefault();window.__OL_PWA_DEFERRED_PROMPT__=e}};addEventListener("beforeinstallprompt",b,{once:true});window.__OL_PWA_CLEAR_BP__=function(){removeEventListener("beforeinstallprompt",b)};try{var p=JSON.parse(localStorage.getItem("ol_pwa_prefs_v1")||"{}"),h=p.colorMode==="light"||p.colorMode==="dark"||p.colorMode==="system",l=localStorage.getItem("hope-ui-color-mode");if(l&&l===localStorage.getItem("ol_pwa_hope_synced"))l="";var m=h?p.colorMode:(l||"system"),d=m==="dark"||(m==="system"&&matchMedia("(prefers-color-scheme:dark)").matches),v=d?"dark":"light",r=document.documentElement;r.dataset.olTheme=v;r.style.colorScheme=v;r.classList.toggle("hope-ui-dark",d);r.classList.toggle("hope-ui-light",!d);localStorage.setItem("hope-ui-color-mode",v);if(m==="system")localStorage.setItem("ol_pwa_hope_synced",v);else localStorage.removeItem("ol_pwa_hope_synced")}catch(e){}})()</script>
```
</details>

刷新网页即可生效：
- **零学习成本**：自动继承你原本设置的站点名称、Logo、主题主色与深浅色模式；
- **随时个性化**：手机点底部「外观」、电脑或平板点右下角工具栏里的调色盘图标，就能随时切换外观风格、背景与列表紧凑度；
- **干净可逆**：完全不改动 OpenList 后端程序与数据库，哪天不想用了，删掉这几行代码刷新一下就能 100% 恢复原貌。

> **国内网络 / 家庭内网 NAS 提速建议**：为了避免公网 CDN 偶尔抽风，推荐从 [Releases 下载页](https://github.com/BeingNoAbility/OpenList-Glass/releases) 下载 `openlist-pwa.min.css` 和 `openlist-pwa.min.js` 两个小文件放到你自己的反向代理目录（参考 [deploy/nginx-pwa.conf](./deploy/nginx-pwa.conf)），再打开 [可视化配置生成器](https://beingnoability.github.io/OpenList-Glass/#generator) 选择「自托管 / 本地反代」，一键复制生成好的代码即可。
> 如果你的域名开启了 Cloudflare 的 **Rocket Loader**，给 `<script>` 加上 `data-cfasync="false"` 即可避免加载被延后。

---

## 用起来有哪些变化？

### 1. 随设备自动匹配三套系统级外观

不用纠结选哪套配色——访客用什么设备打开，界面就自然呈现他最熟悉的系统质感（也可随时手动切换）：

| 外观风格 | 默认匹配设备 | 视觉与手感特点 |
| :--- | :--- | :--- |
| **Apple HIG** | iPhone / iPad / Mac | 通透柔和的毛玻璃卡片、清爽的大标题路径栏、手机端悬浮胶囊底栏 |
| **Material 3** | Android / ChromeOS | 随站点主色自然变化的柔和底色、圆润大卡片、醒目的药丸搜索栏与快捷按钮 |
| **Fluent 2** | Windows / Linux 电脑 | 接近 Win11 文件资源管理器的清爽表头、云母半透顶栏与利落的悬停高亮条 |

同时内置 **4 款免配置氛围背景**（极光雾面、柔雾光影、暖纸护眼、极简纯色），站长也可以换上自己的高清壁纸并自由调节遮罩深浅与毛玻璃强度。

### 2. 点开即看的顺滑相册灯箱

- 在列表、网格或图像视图下点任意照片，直接弹出全屏沉浸看图，不用反复进出详情页；
- 照片再多的文件夹也只按需加载当前浏览的照片，彻底告别多图目录卡顿；
- 手机支持**双指缩放、双击放大、往下轻划关闭、安卓返回键关闭**；电脑支持**滚轮缩放、鼠标拖拽、一键旋转（`R`）与下载原图**；
- 加密文件夹（带访问密码）同样能正常看图；当你勾选多选框批量操作文件或访问公开分享页时，灯箱会自动让位、绝不干扰。

### 3. 手机单手好操作，电脑大屏高效率

- **手机端**：常用功能（返回上级、搜索、收藏与最近访问、外观设置）集中在拇指一触即达的底部悬浮栏，往下滑文件时自动收起不挡视线，听歌时自动避让底部播放条；原本偏小的弹窗自动变成顺手的底部抽屉，支持直接下拉关闭与下拉刷新。把网盘添加到手机主屏幕后，还能使用左边缘侧滑返回。
- **电脑与平板端**：宽屏（≥ 1120 px）左侧常驻**可自由拉宽/收起的目录树、收藏夹与最近访问**，平板等中等视口（769–1119 px）支持呼出式抽屉侧栏与 `Ctrl/Cmd + B` 快捷切换；右下角将「收藏、外观、原生更多工具」整合成清爽的一体化悬浮栏；几百上千个文件的大目录滚动依然轻快，还贴心配备了常用键盘快捷键（在页面按 `Shift + ?` 即可查看快捷键清单）。
- **中英双语自动切换**：自动跟随 OpenList 或浏览器语言显示简体中文或英文，站长也可固定为指定语言。

### 4. 可安装到手机主屏幕与电脑桌面

- **开箱即用**：无需改反代，手机和电脑浏览器就能获得贴心的「安装应用 / 添加到主屏幕」图文引导，顶部状态栏颜色随亮暗模式自动融合。
- **进阶离线秒开（可选）**：如果你使用 Nginx 或 Caddy 反代，可以把 Release 中的 `optional-pwa-kit.tar.gz` 解压到独立的静态目录（如 `/opt/openlist/pwa-assets`，**注意不要放进存放 `config.json` 和数据库的 `data` 目录**），套用 [deploy/nginx-pwa.conf](./deploy/nginx-pwa.conf) 或 [deploy/caddy-pwa.conf](./deploy/caddy-pwa.conf) 后开启 `swUrl: "/sw.js"`，即可获得断网友好提示页与更快的二次打开速度；检测到新版本时提示条支持一键激活刷新。日后想彻底关掉时，在 [配置生成器](https://beingnoability.github.io/OpenList-Glass/#generator) 直接点击「一键回滚 `unregister`」并在反代把 `/sw.js` 改为返回 `410` 即可干干净净下线，不会残留旧版缓存。

---

## 两种安装方式怎么选？

| 对比项 | **方式 A：后台粘贴 2 行代码（推荐大多数用户）** | **方式 B：`dist_dir` 本地增强包** |
| :--- | :--- | :--- |
| 操作难度 | 最省心，后台粘贴保存即生效 | 从 Release 下载压缩包解压，并在 `config.json` 填写 `dist_dir` |
| OpenList 升级时 | **不用管**，升级后端后自动继续生效 | 每次升级 OpenList 时，需同步换上对应版本的增强包 |
| `/@manage` 管理后台 | 保持原版界面不动 | 顺带统一配色与圆角（不影响后台表单与操作） |
| 恢复原版方式 | 后台删掉粘贴的代码，刷新即可 | 将 `config.json` 里的 `"dist_dir"` 改回 `""` 并重启 OpenList |

- **日常推荐方式 A**（搭配本地自托管两个文件，既快又不用操心后续升级）。
- 如果你偏爱**方式 B**，可前往 [Releases](https://github.com/BeingNoAbility/OpenList-Glass/releases) 下载文件名对应你当前 OpenList 前端版本的 `openlist-pwa-dist-<版本号>.tar.gz`（例如 `v4.2.10-pwa.x` Release 对应上游 `v4.2.10`），解压后将 `config.json` 中的 `dist_dir` 指向该目录（Docker 用户可只读挂载如 `/opt/openlist/dist:ro`，本地常规部署请保持 `"cdn": ""`）。

---

## 个性化设置（可选）

**不想手写配置？** 直接打开 **[可视化配置生成器](https://beingnoability.github.io/OpenList-Glass/#generator)**，在网页上点选喜欢的默认风格、壁纸、毛玻璃强度和功能开关，一键复制生成好的代码粘贴到后台即可。

如果你想手动微调，也可以在主题 `<script>` 标签**之前**加上一段配置（所有项目都是可选的，只写你想改的那几项就行）：

```html
<script>
  window.OPENLIST_PWA_CONFIG = {
    platform: "auto",              // 默认外观: "auto"(随设备自动) | "apple" | "material" | "fluent"
    backdrop: "aurora",            // 默认背景: "aurora"(极光) | "mesh"(柔雾) | "paper"(暖纸) | "clean"(纯色)
    backdropMotion: false,         // true = 开启轻微的背景呼吸光效
    glassStrength: "normal",       // 毛玻璃强度: "normal"(标准) | "subtle"(轻柔省电) | "strong"(浓厚) | "off"(关闭)
    density: "comfortable",        // 列表间距: "comfortable"(舒适) | "compact"(紧凑，同屏显示更多文件)
    lang: "auto",                  // 界面语言: "auto"(自动) | "zh" | "en"
    accentColor: "",               // 自定义主色（如 "#0a84ff"），留空则自动使用 OpenList 后台设置的主色
    wallpaperUrl: "",              // 自定义背景壁纸图片链接（可选）
    wallpaperOpacity: 0.55,        // 壁纸遮罩深浅（0.05 ~ 0.9，数值越小壁纸越清晰）
    hideFooter: false,             // true = 隐藏页面底部的页脚文字
    enableSwipeBack: true,         // 安装到手机桌面后，允许左边缘侧滑返回上一级
    enablePullToRefresh: true,     // 手机端允许下拉刷新目录
    desktopSidebarDefaultOpen: true, // 电脑宽屏默认展开左侧目录树
    allowUserCustomization: true,  // false = 锁定站长设好的外观，向访客隐藏自定义选项
    swUrl: "",                     // 进阶离线支持（需配反代），如 "/sw.js" 或子目录 "/pan/sw.js"；填 "unregister" 可一键停用清理
    modules: {
      lightbox: true,              // 相册看图灯箱
      bottomNav: true,             // 手机底部导航栏
      appearanceDrawer: true,      // 外观设置面板
      desktopSidebar: true,        // 电脑左侧目录树侧栏
      gestures: true,              // 手机触控手势
      shortcuts: true,             // 电脑键盘快捷键
      pwa: true,                   // 应用安装引导与状态栏配色融合
      mediaCompat: true,           // 媒体库与音乐播放条避让适配
    },
  };
</script>
```

---

## 常见问题

- **我的 OpenList 装在二级目录（比如 `https://example.com/pan`），需要改什么吗？**
  完全不用，直接粘贴同样的 2 行代码就能自动识别二级目录。只有当你额外配置了反代离线缓存（`swUrl`）时，才需要把路径写成 `"/pan/sw.js"`，它也只会管 `/pan/` 目录，不会影响你同域名下的其他网站。

- **家里人或同事共用一台电脑切换不同账号，收藏夹和最近访问会串在一起吗？**
  不会。收藏夹按稳定账号身份与子路径彼此隔离保存——同一账号会话过期重新登录后仍会保留自己的收藏，不会误删，同时对访客与其他账号完全不可见；最近访问目录则会在退出登录或切换账号时自动清空，保护共用设备隐私。想把调乱的外观改回初始状态，点外观面板最下面的「恢复默认外观」即可。

- **在家里局域网用 `http://192.168.x.x:5244` 访问能正常用吗？**
  三套皮肤、看图灯箱、电脑目录树、手机底部导航栏都能完整正常使用。只是浏览器本身规定只有配好正式 HTTPS 证书的网址才能弹出「安装到桌面/主屏幕」按钮。纯内网环境下建议把 `openlist-pwa.min.css` 和 `openlist-pwa.min.js` 下载到本地使用，断外网也能秒开。

- **旧手机或低配轻薄本觉得毛玻璃效果有点吃力怎么办？**
  访客可在外观面板将「背景氛围」切为 **纯色**（或开启系统的「减弱动态效果」）；站长也可在配置中设置 `glassStrength: "subtle"`（轻柔）或 `glassStrength: "off"`（关闭毛玻璃，且 `backdropMotion` 默认已关闭），流畅度立竿见影。

- **支持哪些浏览器版本？**
  完整视觉体验建议 **Chrome / Edge ≥ 111、Safari / iOS ≥ 16.4、Firefox ≥ 113**；同时已为不支持 `color-mix()`、`dvh` 或 `inert` 的旧版浏览器提供纯色表面、`vh` 高度与折叠侧栏可见性降级回退。

---

<details>
<summary><b>参与开发与本地构建（开发者参考）</b></summary>

环境要求：Node.js ≥ 22（CI 使用 Node 24）。

```bash
npm ci
npm run fetch:upstream       # 下载上游 OpenList-Frontend Release 前端产物以供本地联调
npm run dev:mock             # 启动本地预览 http://127.0.0.1:4173（含模拟网盘数据）
npm run build                # 构建 dist/openlist-pwa.min.{js,css}
npm run sync:docs            # 同步文档、在线 Demo 与配置生成器版本号
npm run build:dist-overlay   # 构建 dist_dir 本地增强包
npm run test:unit            # 运行核心逻辑单元测试
npm run typecheck            # TypeScript 类型检查
npm run check:contract       # 体积与上游兼容性检查
npm run test:e2e             # 运行桌面端与移动端 Chromium 自动化测试
npm run test:e2e:webkit      # 运行 iOS Safari (WebKit) 兼容性测试
```

如需连接本地正在运行的真实 OpenList 实例联调：`DEV_PROXY_TARGET=http://localhost:5244 npm run dev:mock`。

</details>

## 支持与赞助

如果 **OpenList-Glass** 让你的网盘更好用了，欢迎点个 Star，也可以请作者喝杯咖啡，支持项目持续维护与适配新版 OpenList：

- **爱发电（国内推荐）**：[https://afdian.com/a/BeingNoAbility](https://afdian.com/a/BeingNoAbility)
- **Ko-fi（国际支付）**：[https://ko-fi.com/beingnoability](https://ko-fi.com/beingnoability)

## 开源协议

MIT License — 详见 [LICENSE](./LICENSE)。
