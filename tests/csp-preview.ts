// Test-only loopback server. Exercise the built app with the same policy as
// the Windows runtime, using a disposable development API for synthetic notes.
import { preview } from "vite";
import { personalHeaders } from "../apps/api/src/personal-headers";

await preview({
  root: "apps/web",
  configFile: false,
  preview: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    headers: personalHeaders,
    proxy: { "/api": `http://127.0.0.1:${process.env.API_PORT ?? 8941}` },
  },
});
