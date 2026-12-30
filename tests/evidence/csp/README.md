# Shipped CSP receipt

> Historical excerpt. Totals apply to the original run.

Date: 2026-11-09. Base: origin/main b0d67e2 (canonical UI, PR #5) merged into the PR branch
(merge 4381a15), plus the commit that adds this receipt and the Remember/Explore steps.
Local Chromium with software WebGL.
Command: `npm run test:browser:csp` (needs local Postgres and `.env`; the fixture memory
mode is not used, so `MEMORY_MODE=disabled`).

## Passing run

```
Running 1 test using 1 worker

Explore render path: webgl-canvas
  ok 1 [desktop] › tests\browser\csp.spec.ts:29:1 › shipped CSP is applied and the production build runs under it (18.1s)

  1 passed (32.0s)
```

The production web build used the header policy from that revision. Capture, list, detail, Export (download event),
Remember (question and answer), Explore (the WebGL `canvas` rendered, not the list fallback,
then 20 animation frames) and reload ran with zero `securitypolicyviolation` events, zero
CSP console messages and zero page errors. The new UI did not violate the shipped policy.

## Mutation checks (temporary edits to the header policy, restored byte-for-byte afterwards)

1. `script-src 'self'` -> `'none'` (re-run on the new UI): FAILED as intended. Violation:
   `script-src-elem http://localhost:5173/assets/index-cgMGCh2N.js`; the app never rendered.
2. `connect-src 'self'` -> `'none'` (earlier base e015e87): FAILED as intended, before the
   reload: `connect-src http://localhost:5173/api/session`.
3. Observation, not a policy change: `img-src 'self' data:` -> `img-src 'self'` still PASSED
   on the new UI, so nothing exercised here uses a `data:` image.

## Not covered

No physical device, non-Chromium or WebGL loss test was performed in this run.
