import { defineConfig } from "vite";
export default defineConfig({
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    strictPort: true,
    proxy: { "/api": `http://127.0.0.1:${process.env.API_PORT ?? 8787}` },
  },
  // Keep even the tiny font subsets same-origin under font-src 'self'.
  build: { outDir: "dist", assetsInlineLimit: 0 },
});
