import { defineConfig } from "vite";
import { resolve } from "path";

// Determine which entry to build via ENTRY env var
// This allows building each entry as a self-contained IIFE bundle
const entry = process.env.ENTRY || "content";

const entryMap: Record<string, string> = {
  content: resolve(__dirname, "src/content/content.ts"),
  background: resolve(__dirname, "src/background/background.ts"),
  popup: resolve(__dirname, "src/popup/popup.ts"),
};

export default defineConfig({
  build: {
    outDir: "dist",
    emptyOutDir: false, // Don't wipe between builds
    lib: {
      entry: entryMap[entry],
      name: `agentation_${entry}`,
      formats: ["iife"],
      fileName: () => `${entry}.js`,
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
  resolve: {
    alias: {
      "@shared": resolve(__dirname, "src/shared"),
    },
  },
});
