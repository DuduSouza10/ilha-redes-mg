import { defineConfig } from "vite";
import { resolve } from "node:path";

// Janelas: a ilha (index.html), a primeira configuração (setup.html), as configurações (ajustes.html), o dock (dock.html) e o Launchpad (launchpad.html).
export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    target: "es2021",
    outDir: "dist",
    rollupOptions: { input: { ilha: resolve(__dirname, "index.html"), setup: resolve(__dirname, "setup.html"), ajustes: resolve(__dirname, "ajustes.html"), dock: resolve(__dirname, "dock.html"), launchpad: resolve(__dirname, "launchpad.html"), anim: resolve(__dirname, "anim.html"), menubar: resolve(__dirname, "menubar.html") } },
  },
});
