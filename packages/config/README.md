# Config

Runtime environment validation in `src/env.ts`; strict shared TypeScript config
at the repository root. Production requires HTTPS and Access issuer, audience
and an allowed subject. Development identity is rejected in production and for
non-loopback request hosts. The Worker entrypoint pins production/Access mode.
