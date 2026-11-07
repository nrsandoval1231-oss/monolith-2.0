# Builder instructions — Monolith 2.0
Read docs/PRD.md, docs/DECISIONS.md and docs/ARCHITECTURE.md before changes.
Do not replace product intent with a generic chatbot, agent dashboard or project manager.
Keep PRs bounded. Separate working behavior from scaffolding and proposals. No claim of test success without retained evidence. Independently review security, source attribution and data lifecycle. Never merge/deploy without explicit user approval. No unnecessary GitHub Actions. Do not commit credentials, private captures or real personal data.
Before introducing new dependencies, services or documents, justify why existing modules cannot cover the need. Preserve the source/interpretation separation and owner isolation. Prefer a simple execution harness with independent review over agent-role sprawl.
