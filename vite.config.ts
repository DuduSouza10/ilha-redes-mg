import { defineConfig } from "vite";
import { resolve } from "node:path";

// Duas janelas: a ilha (index.html) e a configuração (setup.html).
export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    target: "es2021",
    outDir: "dist",
    rollupOptions: { input: { ilha: resolve(__dirname, "index.html"), setup: resolve(__dirname, "setup.html") } },
  },
});
