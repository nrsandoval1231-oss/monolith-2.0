// Test-only front door for tests/browser/csp.spec.ts. Cloudflare Pages cannot
// proxy /api to a local port, so this forwards /api/* to the local API and
// everything else to `wrangler pages dev` (which applies apps/web/dist/_headers
// with the real Pages header handling). Responses are passed through byte for
// byte so the browser sees exactly the headers Pages sent.
import http from "node:http";
const listen = Number(process.env.CSP_PREVIEW_PORT ?? 5173);
const pages = Number(process.env.CSP_PAGES_PORT ?? 5175);
const api = Number(process.env.API_PORT ?? 8941);
http
  .createServer((req, res) => {
    const port = req.url?.startsWith("/api/") ? api : pages;
    const upstream = http.request(
      {
        host: "127.0.0.1",
        port,
        method: req.method,
        path: req.url,
        headers: req.headers,
      },
      (back) => {
        const raw = back.rawHeaders.filter(
          (_, i, all) =>
            !["connection", "keep-alive"].includes(
              all[i - (i % 2)].toLowerCase(),
            ),
        );
        res.writeHead(back.statusCode ?? 502, raw);
        back.on("error", () => res.destroy());
        back.pipe(res);
      },
    );
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end("Upstream unavailable");
    });
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  })
  .listen(listen, "127.0.0.1", () =>
    console.log(`CSP preview on http://localhost:${listen}`),
  );
