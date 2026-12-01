import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { TanStackRouterVite } from "@tanstack/router-plugin/vite";
import path from "path";
import type { Plugin } from "vite";

/**
 * BlockSuite's light-DOM (ShadowlessElement) components inject their CSS into
 * the document. reference-alias-popup ships bare `input` rules that would
 * restyle every input in the app, so scope them to the component at build time.
 */
function scopeBlockSuiteLeaks(): Plugin {
  const file = /reference-node[\\/]reference-alias-popup\.js$/;
  return {
    name: "scope-blocksuite-leaks",
    enforce: "pre",
    transform(code, id) {
      if (!file.test(id)) return null;
      const scoped = code.replace(/^(\s*)input(\s*\{|::placeholder|:focus)/gm, "$1reference-alias-popup input$2");
      if (scoped === code) this.warn("reference-alias-popup styles changed upstream; review CSS scoping");
      return { code: scoped, map: null };
    },
  };
}

export default defineConfig({
  plugins: [
    scopeBlockSuiteLeaks(),
    TanStackRouterVite({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    tsconfigPaths(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@shared": path.resolve(__dirname, "../shared"),
    },
  },
  server: {
    // Allow the dev server to read ../shared (modules shared with the backend).
    fs: { allow: [path.resolve(__dirname, "..")] },
  },
  build: {
    outDir: "../public/dist",
    // The lazily loaded AFFiNE editor chunk is ~6 MB by design.
    chunkSizeWarningLimit: 7000,
    emptyOutDir: true,
    rollupOptions: {
      output: {
        chunkFileNames: "assets/[name]-[hash]-.js",
        entryFileNames: "assets/[name]-[hash]-.js",
        assetFileNames: "assets/[name]-[hash]-.[ext]",
      },
    },
  },
});
