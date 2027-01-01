import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Cross-origin isolation gives performance.now() microsecond resolution.
const server = {
  port: 5492,
  strictPort: true,
  host: "127.0.0.1",
  headers: {
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "require-corp",
  },
};

export default defineConfig({
  root: here("."),
  resolve: { dedupe: ["three"] },
  server: { ...server, fs: { allow: [here("../..")] } },
  preview: server,
  build: {
    outDir: here("../../.tmp/universe-benchmark/dist"),
    emptyOutDir: true,
    assetsInlineLimit: 0,
    target: "es2022",
    rollupOptions: {
      output: {
        // three's universeTopology lives in a React module. Its code is a
        // harness artefact here, so it gets its own chunk and is not counted.
        // Name every shared part, or rollup folds it into the adapter chunk
        // and each arm's transferred code can no longer be told apart.
        manualChunks(id) {
          if (/node_modules[\\/]three[\\/]/.test(id)) return "three";
          if (/apps[\\/]web[\\/]src[\\/]universe[\\/]/.test(id))
            return "engine";
          if (
            /vite[\\/]preload-helper|graph-layout|sphere-material|family-tokens/.test(
              id,
            )
          )
            return "shared";
          if (
            /node_modules[\\/]|commonjsHelpers|UniverseScene|ExploreLabels|useSphereDrag|explore-label-layout|explore-placement/.test(
              id,
            ) &&
            !id.includes("@fontsource")
          )
            return "product-adapter";
        },
      },
    },
  },
});
