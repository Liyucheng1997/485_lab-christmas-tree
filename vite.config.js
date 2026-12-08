import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  // 5131–5230 在这台机器上被系统保留，所以不用 Vite 默认的 5173
  server: { port: Number(process.env.PORT) || 4825, strictPort: false },
  build: { target: "es2022", chunkSizeWarningLimit: 1200 },
});
