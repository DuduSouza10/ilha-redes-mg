import { defineConfig } from "vite";

// Interface do instalador (janela própria, separada da ilha).
export default defineConfig({
  root: __dirname,
  clearScreen: false,
  server: { port: 1430, strictPort: true },
  build: { target: "es2021", outDir: "dist", emptyOutDir: true },
});
