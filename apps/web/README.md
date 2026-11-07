# Web

React/Vite capture-first UI with shared design tokens, native accessible dialogs,
See/Speak/Write, a single question field, and original-source detail.
Development proxies `/api` to loopback port 8787. Production must serve API and
web under one HTTPS origin. `public/_headers` provides Cloudflare Pages security
headers; these are not applied by Vite's development server.

The text composer keeps an owner-scoped local draft. Failed or ambiguous writes
preserve both text and submission key. Retries confirm an existing commit rather
than duplicating it. Saved content is always retrieved from the API/database,
never fabricated from a client cache. See/Speak are explicitly unavailable.
