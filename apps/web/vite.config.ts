import { defineConfig } from "vite";
export default defineConfig({
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    strictPort: true,
    proxy: { "/api": `http://127.0.0.1:${process.env.API_PORT ?? 8787}` },
  },
  build: { outDir: "dist" },
});
