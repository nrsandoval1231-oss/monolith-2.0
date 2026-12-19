# Monolith 2.0

## What this is

Monolith is a private personal intelligence system for capturing experiences and recalling grounded connections over time. It helps people think with their own memory and is not a generic chatbot, agent dashboard or project manager.

## Read first

[Product requirements](docs/PRD.md), [architecture](docs/ARCHITECTURE.md) and [decisions](docs/DECISIONS.md).

Use [04 Sage & Clay](docs/BRAND.md) as the sole visual identity across every surface. It supersedes conflicting sprint briefs, old screenshots and legacy assets.

## Product rules

- Preserve owner isolation and keep original captures distinct from model interpretations.
- Ground recall and connections in attributable captures. Keep correction and deletion under the owner’s control.

## Verify

- Run locally with `npm run dev`. Verify with `npm ci && npm run verify`.

## Safety

- Production deploys need the owner's go-ahead.
- Tests never touch production or retained data.
- No secrets, credentials or customer data in Git or logs.
- Paid providers stay within their configured spend caps.
- No destructive data actions or history rewrites without the owner's go-ahead.
