# Shipped CSP receipt

Date: 2026-11-09. Base: origin/main b0d67e2 (canonical UI, PR #5) merged into the PR branch
(merge 4381a15), plus the commit that adds this receipt and the Remember/Explore steps.
Wrangler: 4.158.0 (`wrangler pages dev`, workerd). Chromium via the cached Playwright build,
launched with the same software-WebGL flags as `playwright.canonical.config.ts`.
Command: `npm run test:browser:csp` (needs local Postgres and `.env`; the fixture memory
mode is not used, so `MEMORY_MODE=disabled`).

## Passing run

```
Running 1 test using 1 worker

Explore render path: webgl-canvas
  ok 1 [desktop] › tests\browser\csp.spec.ts:29:1 › shipped CSP is applied and the production build runs under it (18.1s)

  1 passed (32.0s)
```

The production web build (including the lazy three.js Explore chunk and bundled fonts) is
served by Pages' own header handling, so the document and `/assets/*.js` carry the headers
parsed from `apps/web/public/_headers`. Capture, list, detail, Export (download event),
Remember (question and answer), Explore (the WebGL `canvas` rendered, not the list fallback,
then 20 animation frames) and reload ran with zero `securitypolicyviolation` events, zero
CSP console messages and zero page errors. The new UI did not violate the shipped policy.

## Mutation checks (temporary edits to `_headers`, restored byte-for-byte afterwards)

1. `script-src 'self'` -> `'none'` (re-run on the new UI): FAILED as intended. Violation:
   `script-src-elem http://localhost:5173/assets/index-cgMGCh2N.js`; the app never rendered.
2. `connect-src 'self'` -> `'none'` (earlier base e015e87): FAILED as intended, before the
   reload: `connect-src http://localhost:5173/api/session`.
3. Observation, not a policy change: `img-src 'self' data:` -> `img-src 'self'` still PASSED
   on the new UI, so nothing exercised here uses a `data:` image.

## Not covered

The live Cloudflare origin, scripts Cloudflare may inject there (Web Analytics, Rocket Loader,
Zaraz, etc.), and non-Chromium browsers. Only the desktop viewport ran. Memory mode was
disabled, so Explore drew the source-capture projection, not fixture memory nodes and edges;
WebGL context loss and the mobile layout were not exercised. The wrangler emulation also adds
`Access-Control-Allow-Origin: *` and `x-server-env: dev`, which are not in `_headers`.
