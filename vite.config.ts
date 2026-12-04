import { defineConfig } from "vite";

/**
 * Vite build configuration for the openlist-pwa theme.
 *
 * Output contract (consumed verbatim by the OpenList backend "custom header" snippet,
 * the dist_dir overlay builder and the CI size gate):
 *   dist/openlist-pwa.min.js   -> IIFE, global `OpenListPWA`, no hash
 *   dist/openlist-pwa.min.css  -> single stylesheet, no hash
 */
export default defineConfig({
  build: {
    target: "es2020",
    outDir: "dist",
    // Keep `npm run build` non-destructive: `dist/` also holds the dist_dir
    // overlay and the release tarball produced by scripts/build-dist-overlay.mjs.
    // Both bundle filenames are fixed (no hash), so stale output cannot linger.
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
        // Guarantee deterministic, hash-free asset names.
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
