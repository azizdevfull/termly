import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Tauri expects a fixed dev port and must not watch its own Rust sources.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
    // The "What's new" page imports these.
    fs: {
      allow: [
        import.meta.dirname,
        path.resolve(import.meta.dirname, "../CHANGELOG.md"),
        path.resolve(import.meta.dirname, "../CHANGELOG.uz.md"),
      ],
    },
  },
});
