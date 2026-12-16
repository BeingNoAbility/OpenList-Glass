import { defineConfig } from "vite";

export default defineConfig({
  esbuild: {
    legalComments: "none",
    drop: ["debugger"],
    pure: ["console.info", "console.warn", "console.log"],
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
