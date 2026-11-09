# Shipped CSP receipt

Date: 2026-11-09. Base commit: 1988afb (plus the review-fix commit that adds this file).
Wrangler: 4.158.0 (`wrangler pages dev`, workerd). Chromium via the cached Playwright build.
Command: `npm run test:browser:csp` (needs local Postgres and `.env`).

## Passing run

```
Running 1 test using 1 worker

  ok 1 [desktop] › tests\browser\csp.spec.ts:18:1 › shipped CSP is applied and the production build runs under it (1.9s)

  1 passed (14.9s)
```

The production web build is served by Pages' own header handling, so the document and
`/assets/*.js` carry the headers parsed from `apps/web/public/_headers`. Capture, list,
detail, Export (download event) and reload then ran with zero `securitypolicyviolation`
events, zero CSP console messages and zero page errors.

## Mutation checks (temporary edits to `_headers`, restored byte-for-byte afterwards)

1. `script-src 'self'` -> `script-src 'none'`: FAILED as intended. Violation reported:
   `script-src-elem http://localhost:5173/assets/index-IggQevO3.js`; the app never rendered.
2. `connect-src 'self'` -> `connect-src 'none'`: FAILED as intended. Violation reported
   before the reload: `connect-src http://localhost:5173/api/session`; the app could not load.

## Not covered

The live Cloudflare origin, scripts Cloudflare may inject there (Web Analytics, Rocket Loader,
Zaraz, etc.), and non-Chromium browsers. The wrangler emulation also adds
`Access-Control-Allow-Origin: *` and `x-server-env: dev`, which are not in `_headers`.
