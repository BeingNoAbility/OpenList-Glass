import fs from "node:fs";
import path from "node:path";
import { defineConfig, transformWithEsbuild, type Plugin } from "vite";

const BRIDGE_METHODS = [
  "getPlugin",
  "ready",
  "navigate",
  "navigateParent",
  "openSearch",
  "openLocalSettings",
  "openTool",
  "triggerRefresh",
  "listDirs",
  "list",
  "notify",
  "onPathnameChange",
  "isMediaEnabled",
  "probeMediaEnabled",
  "onMediaEnabled",
  "isManagePage",
  "currentPath",
  "parentPath",
] as const;

/**
 * Build-time constant, selector, bridge & i18n compactor:
 * Keeps `t("drawer.platformHint")`, `SELECTORS.hopeModalContent`, `icon("star")`,
 * and `getBridge().navigate()` 100% semantic in TypeScript and Node unit tests
 * while allowing Rollup + esbuild to tree-shake and minify internal tables in the
 * single-file IIFE bundle (~4 KB gzip savings with zero runtime overhead).
 */
function createBundleCompactor(): Plugin {
  let i18nKeys: string[] = [];
  let iconKeys: string[] = [];
  let selectorMap = new Map<string, string>();
  let noGestureJoined = "";

  return {
    name: "ol-pwa-bundle-compactor",
    enforce: "pre",
    buildStart() {
      const root = process.cwd();
      const i18nSrc = fs.readFileSync(path.join(root, "src/core/i18n.ts"), "utf8");
      i18nKeys = [];
      const dictBlock = /const DICT\s*=\s*\{([\s\S]*?)\}\s*as const/.exec(i18nSrc)?.[1] ?? "";
      for (const m of dictBlock.matchAll(/^\s*"([^"]+)"\s*:/gm)) {
        i18nKeys.push(m[1]);
      }

      const iconSrc = fs.readFileSync(path.join(root, "src/core/icons.ts"), "utf8");
      iconKeys = [];
      const iconBlock = /const PATHS\s*=\s*\{([\s\S]*?)\}\s*as const/.exec(iconSrc)?.[1] ?? "";
      for (const m of iconBlock.matchAll(/^\s*(\w+)\s*:/gm)) {
        iconKeys.push(m[1]);
      }

      const selSrc = fs.readFileSync(path.join(root, "src/core/selectors.ts"), "utf8");
      selectorMap = new Map<string, string>();
      const selBlock = /export const SELECTORS\s*=\s*\{([\s\S]*?)\}\s*as const/.exec(selSrc)?.[1] ?? "";
      for (const m of selBlock.matchAll(/^\s*(\w+)\s*:\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')\s*,/gm)) {
        selectorMap.set(m[1], JSON.stringify(JSON.parse(m[2].startsWith("'") ? `"` + m[2].slice(1, -1).replace(/"/g, '\\"') + `"` : m[2]).replace(/\s*,\s*/g, ",").replace(/\s*>\s*/g, ">")));
      }
      const ngBlock = /export const NO_GESTURE_SELECTORS[^=]*=\s*\[([\s\S]*?)\];/.exec(selSrc)?.[1] ?? "";
      const ngItems: string[] = [];
      for (const line of ngBlock.split("\n")) {
        const trimmed = line.trim().replace(/,$/, "");
        if (!trimmed) continue;
        const sm = /^SELECTORS\.(\w+)$/.exec(trimmed);
        if (sm && selectorMap.has(sm[1])) {
          ngItems.push(JSON.parse(selectorMap.get(sm[1])!));
        } else if (trimmed.startsWith('"') || trimmed.startsWith("'")) {
          ngItems.push(trimmed.slice(1, -1));
        }
      }
      noGestureJoined = JSON.stringify(ngItems.join(","));
    },
    transform(code, id) {
      const cleanId = id.split("?")[0].replace(/\\/g, "/");
      if (!cleanId.includes("/src/") || !cleanId.endsWith(".ts")) return null;
      let out = code;

      // 1. Compile i18n DICT to contiguous ZH / EN tables & index t("...") / labelKey: "..."
      if (cleanId.endsWith("/src/core/i18n.ts") && i18nKeys.length > 0) {
        out = out.replace(/const DICT\s*=\s*\{([\s\S]*?)\}\s*as const[^;]*;/, (_full, body: string) => {
          const zh: string[] = [];
          const en: string[] = [];
          for (const m of body.matchAll(/^\s*"[^"]+"\s*:\s*(\[[^\n]+\]),?/gm)) {
            const pair = Function(`"use strict";return (${m[1]});`)() as [string, string];
            zh.push(pair[0]);
            en.push(pair[1]);
          }
          return `const ZH = ${JSON.stringify(zh.join("|"))}.split("|"), EN = ${JSON.stringify(en.join("|"))}.split("|");`;
        });
        out = out
          .replace("export type I18nKey = keyof typeof DICT;", "export type I18nKey = number;")
          .replace(
            "export function t(key: I18nKey): string {\n  return DICT[key][resolveLang() === \"zh\" ? 0 : 1];\n}",
            "export function t(key: number): string {\n  return (resolveLang() === \"zh\" ? ZH : EN)[key];\n}",
          );
      } else if (i18nKeys.length > 0) {
        out = out.replace(/\bt\(\s*"([^"]+)"\s*\)/g, (full, key: string) => {
          const idx = i18nKeys.indexOf(key);
          return idx >= 0 ? `t(${idx})` : full;
        });
        out = out.replace(/\blabelKey:\s*"([^"]+)"/g, (full, key: string) => {
          const idx = i18nKeys.indexOf(key);
          return idx >= 0 ? `labelKey: ${idx}` : full;
        });
      }

      // 2. Inline all SELECTORS.<prop> references & pre-join NO_GESTURE_QUERY
      if (selectorMap.size > 0) {
        out = out.replace(/\bSELECTORS\.(\w+)\b/g, (full, prop: string) => selectorMap.get(prop) ?? full);
      }
      if (cleanId.endsWith("/src/core/selectors.ts") && noGestureJoined) {
        out = out.replace("const NO_GESTURE_QUERY = NO_GESTURE_SELECTORS.join(\",\");", `const NO_GESTURE_QUERY = ${noGestureJoined};`);
      }

      // 3. Compile icon PATHS to dense string tuple & index explicit icon call sites
      if (cleanId.endsWith("/src/core/icons.ts") && iconKeys.length > 0) {
        out = out.replace(/const PATHS\s*=\s*\{([\s\S]*?)\}\s*as const[^;]*;/, (_full, body: string) => {
          const paths: string[] = [];
          for (const m of body.matchAll(/^\s*\w+\s*:\s*("[^"]+"),?/gm)) {
            paths.push(
              m[1]
                .replace(/([MLHVCSQTAZmlhvcsqtaz])\s+/g, "$1")
                .replace(/\s+([MLHVCSQTAZmlhvcsqtaz])/g, "$1"),
            );
          }
          return `const PATHS: readonly string[] = [\n${paths.join(",\n")}\n];`;
        });
        out = out
          .replace("export type IconName = keyof typeof PATHS;", "export type IconName = number;")
          .replace("export function icon(name: IconName): SVGSVGElement {", "export function icon(name: number): SVGSVGElement {");
      } else if (iconKeys.length > 0) {
        const replaceIconLiteral = (expr: string): string =>
          expr.replace(/"([A-Za-z]+)"/g, (lit, name: string) => {
            const idx = iconKeys.indexOf(name);
            return idx >= 0 ? String(idx) : lit;
          });
        out = out
          .replace(/\b(icon|ghostIconBtn|makeBtn)\(\s*("[^"]+"|[^,)]+\?\s*"[^"]+"\s*:\s*"[^"]+")/g, (_m, fn: string, arg: string) => `${fn}(${replaceIconLiteral(arg)}`)
          .replace(/\b(sidebarItem|removableRow)\(([^,]+),\s*"([A-Za-z]+)"/g, (full, fn: string, first: string, name: string) => {
            const idx = iconKeys.indexOf(name);
            return idx >= 0 ? `${fn}(${first}, ${idx}` : full;
          })
          .replace(/\biconName:\s*("[^"]+"|[^,\n}]+\?\s*"[^"]+"\s*:\s*"[^"]+")/g, (_m, arg: string) => `iconName: ${replaceIconLiteral(arg)}`);
      }

      // 4. Direct-bind internal bridge method calls (including multiline chains) so Rollup tree-shakes unused methods
      if (!cleanId.endsWith("/src/core/bridge.ts") && /\bgetBridge\b/.test(out)) {
        const used = new Set<string>();
        out = out.replace(/^\s*const\s+bridge\s*=\s*getBridge\(\);\s*$/gm, "");
        out = out.replace(/\b(?:getBridge\(\)|bridge)\s*\.\s*(\w+)\b/g, (full, method: string) => {
          if ((BRIDGE_METHODS as readonly string[]).includes(method)) {
            used.add(`__b_${method}`);
            return `__b_${method}`;
          }
          return full;
        });
        if (used.size > 0) {
          out = out.replace(
            /import\s*\{([^}]*)\}\s*from\s*("(?:\.\.\/core\/bridge|\.\/bridge)");/,
            (_full, specifiers: string, modPath: string) => {
              const kept = specifiers
                .split(",")
                .map((s) => s.trim())
                .filter((s) => s.length > 0 && s !== "getBridge");
              for (const fn of used) kept.push(fn);
              return `import { ${kept.join(", ")} } from ${modPath};`;
            },
          );
        }
        const stripped = out.replace(/from\s+["'][^"']*bridge["']/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
        if (/\b(?:bridge|getBridge)\b/.test(stripped)) {
          throw new Error(`[ol-pwa-bundle-compactor] Unrewritten bridge identifier in ${cleanId}`);
        }
      }

      return out === code ? null : { code: out, map: null };
    },
    renderChunk(code) {
      const strictRe = /(["'])use strict\1;/;
      if (!strictRe.test(code)) return null;
      const rewritten = code
        .replace(/(?<![.\w$])document\.documentElement\b/g, "__ol_r")
        .replace(/(?<![.\w$])window\.location\b/g, "__ol_l")
        .replace(/(?<![.\w$])window\.requestAnimationFrame\b/g, "__ol_af")
        .replace(/(?<![.\w$])window\.cancelAnimationFrame\b/g, "__ol_cf")
        .replace(/(?<![.\w$])window\.setTimeout\b/g, "__ol_st")
        .replace(/(?<![.\w$])window\.clearTimeout\b/g, "__ol_ct")
        .replace(/(?<![.\w$])Number\.isFinite\b/g, "__ol_nf")
        .replace(/(?<![.\w$])Array\.from\b/g, "__ol_ar")
        .replace(/(?<![.\w$])getComputedStyle\b/g, "__ol_cs")
        .replace(/(?<![.\w$])encodeURIComponent\b/g, "__ol_eu")
        .replace(/(?<![.\w$])decodeURIComponent\b/g, "__ol_du")
        .replace(/(?<![.\w$])document\./g, "__ol_d.")
        .replace(/(?<![.\w$])window\./g, "__ol_w.")
        .replace(/\.appendChild\(/g, ".append(")
        .replace(
          strictRe,
          '"use strict";const __ol_w=window,__ol_d=document,__ol_r=__ol_d.documentElement,__ol_l=__ol_w.location,__ol_af=__ol_w.requestAnimationFrame,__ol_cf=__ol_w.cancelAnimationFrame,__ol_st=__ol_w.setTimeout,__ol_ct=__ol_w.clearTimeout,__ol_nf=Number.isFinite,__ol_ar=Array.from,__ol_cs=__ol_w.getComputedStyle,__ol_eu=encodeURIComponent,__ol_du=decodeURIComponent;',
        );
      return { code: rewritten, map: null };
    },
  };
}

export default defineConfig({
  plugins: [
    createBundleCompactor(),
    {
      name: "ol-pwa-compact-css-vars",
      enforce: "post",
      async generateBundle(_opts, bundle) {
        const root = process.cwd();
        const extRefs = [
          "README.md",
          "README_en.md",
          "docs/index.html",
          "docs/demo/index.html",
          "scripts/build-dist-overlay.mjs",
          "scripts/check-upstream-contract.mjs",
          "tests/unit/core.test.ts",
          ...fs.readdirSync(path.join(root, "tests/e2e")).map((f) => `tests/e2e/${f}`),
        ]
          .map((rel) => fs.readFileSync(path.join(root, rel), "utf8"))
          .join("\n");

        let jsChunk: { code: string } | null = null;
        let cssChunk: { source: string | Uint8Array } | null = null;
        for (const chunk of Object.values(bundle)) {
          if (chunk.type === "chunk" && chunk.fileName.endsWith(".js")) jsChunk = chunk;
          if (chunk.type === "asset" && chunk.fileName.endsWith(".css")) cssChunk = chunk;
        }
        if (jsChunk && cssChunk) {
          let jsCode = jsChunk.code;
          let cssCode = typeof cssChunk.source === "string" ? cssChunk.source : Buffer.from(cssChunk.source).toString("utf8");
          const clsRe = /(?<![-a-z0-9])ol-pwa-[a-z0-9]+(?:--?[a-z0-9]+)*(?![-a-z0-9])/g;
          const extClassTokens = new Set(extRefs.match(clsRe) ?? []);
          const classes = [...new Set([...cssCode.matchAll(clsRe), ...jsCode.matchAll(clsRe)].map((m) => m[0]))]
            .sort((a, b) => b.length - a.length)
            .filter((c) => c !== "ol-pwa-root" && c !== "ol-pwa-active" && !extClassTokens.has(c));
          classes.forEach((cls, idx) => {
            const short = `_o${idx.toString(36)}`;
            const re = new RegExp(`(?<![-a-z0-9])${cls}(?![-a-z0-9])`, "g");
            jsCode = jsCode.replace(re, short);
            cssCode = cssCode.replace(re, short);
          });
          // Also compact internal CSS tokens never referenced in docs, READMEs, scripts, or tests
          const publicVars = new Set([
            "--ol-accent",
            "--ol-accent-raw",
            "--ol-accent-soft",
            "--ol-accent-fg",
            "--ol-accent-rgb",
            "--ol-wallpaper",
            "--ol-wallpaper-opacity",
            "--ol-sidebar-w",
            "--ol-music-bar-offset",
            "--ol-chrome-bg",
          ]);
          const varRe = /(?<![-a-z0-9])--ol-[a-z0-9]+(?:--?[a-z0-9]+)*(?![-a-z0-9])/g;
          const extVarTokens = new Set(extRefs.match(varRe) ?? []);
          const privVars = [...new Set([...cssCode.matchAll(varRe), ...jsCode.matchAll(varRe)].map((m) => m[0]))]
            .sort((a, b) => b.length - a.length)
            .filter((v) => !publicVars.has(v) && !extVarTokens.has(v));
          privVars.forEach((v, idx) => {
            const short = `--_${idx.toString(36)}`;
            const re = new RegExp(`(?<![-a-z0-9])${v}(?![-a-z0-9])`, "g");
            jsCode = jsCode.replace(re, short);
            cssCode = cssCode.replace(re, short);
          });
          jsChunk.code = (await transformWithEsbuild(jsCode, "openlist-pwa.min.js", { minify: true, target: "es2022", legalComments: "none" })).code.trim();
          const minCss = (await transformWithEsbuild(cssCode, "openlist-pwa.min.css", { loader: "css", minify: true, target: "es2022", legalComments: "none" })).code.trim();
          cssChunk.source = minCss
            .replace(/(--[_a-zA-Z0-9-]+):\s+/g, "$1:")
            .replace(/rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([.\d]+)\)/g, "rgb($1 $2 $3/$4)").replace(/,\s+/g, ",").replace(/#([0-9a-fA-F])\1([0-9a-fA-F])\2([0-9a-fA-F])\3\b/g, "#$1$2$3");
        }

      },
    },
  ],
  esbuild: {
    legalComments: "none",
    drop: ["debugger"],
    pure: ["console.info", "console.warn", "console.log", "console.error"],
  },
  build: {
    target: "es2022",
    outDir: "dist",
    emptyOutDir: false,
    cssCodeSplit: false,
    sourcemap: false,
    reportCompressedSize: true,
    minify: "esbuild",
    assetsInlineLimit: 0,
    lib: {
      entry: "src/main.ts",
      name: "OpenListPWA",
      formats: ["iife"],
      fileName: () => "openlist-pwa.min.js",
      cssFileName: "openlist-pwa",
    },
    rollupOptions: {
      output: {
        assetFileNames: (assetInfo) => {
          const name = assetInfo.names?.[0] ?? assetInfo.name ?? "";
          if (name.endsWith(".css")) return "openlist-pwa.min.css";
          return "assets/[name][extname]";
        },
        entryFileNames: "openlist-pwa.min.js",
        inlineDynamicImports: true,
      },
    },
  },
});
