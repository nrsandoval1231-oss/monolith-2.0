# Local API configuration

`src/env.ts` validates the development API environment. It accepts only
`NODE_ENV=development` or `test`, `AUTH_MODE=development`, an explicit
`DEV_USER_ID`, a PostgreSQL URL and an exact HTTP or HTTPS loopback origin.
The API also checks the request hostname before using the development identity.

The [Windows personal runtime](../../infra/personal/OPERATION.md) uses its own
validated settings and owner authentication in `apps/api/src/personal-server.ts`.
