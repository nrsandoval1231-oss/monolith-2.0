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

Saved detail now includes a separate user interpretation, paginated correction
history and an intentional deletion confirmation. Dirty interpretations warn on
modal exit, hash navigation and browser unload where supported. The saved list
offers a private JSON download. Invalid/failed exports do not start a download.

Deletion invalidates in-flight saved reads and matching drafts across active
same-owner tabs via content-free notifications. Recovered draft keys reconcile
against server tombstones; old keys cannot recreate deleted content. Browser
cleanup cannot erase offline devices, exported files or OS caches; the detailed
policy explains these limits without implying remote erasure.

When processing is explicitly enabled, the existing question field opens a minimal
recall sheet with exact evidence and uncertainty. Source detail adds expandable
unreviewed extraction, connected evidence, processing/history and human reviews.
No chat stream, sidebar, dashboard, graph visualization or configuration screen.
Fixture mode is visibly labeled. Deletion invalidates pending recall responses and
source-intelligence views; historical user correction drafts remain protected.

## Contextual recall timing

Set `VITE_CONTEXTUAL_RECALL_PAUSE_MS` in the environment when starting Vite or
building the app to change the quiet interval. Use a whole number from 300 to
10000 milliseconds. The default is 1500 milliseconds.
The interval is measured from the most recent meaningful input and recall also
waits for the exact revision to be saved. For example, launch local development
with `VITE_CONTEXTUAL_RECALL_PAUSE_MS=2000 npm run dev` from the repository root.
