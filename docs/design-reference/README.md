# Approved design references

The owner supplied these original JPEG files on `feat/canonical-monolith-ui` in commit `fd29595a28697351837254a08365945712302ed4`. Each was visually inspected and matches the individually approved reference. Filenames and original bytes are preserved.

| Reference | Original file | Dimensions | SHA-256 |
| --- | --- | --- | --- |
| A — Home desktop/mobile | [6241280E-9E9E-4162-B95B-7A3DD5D064ED.jpeg](6241280E-9E9E-4162-B95B-7A3DD5D064ED.jpeg) | 1280 × 720 | `e001b4c8a01f84d5e02065d96b4cce0abcde3c4a4aba52b22ada1e666773cc1f` |
| B — Remember | [30D96BBF-A451-4ED9-949B-32E4BC083FCA.jpeg](30D96BBF-A451-4ED9-949B-32E4BC083FCA.jpeg) | 1280 × 853 | `795cef5a6261d0a136780a2b6ada1c351e298fc8846919d2805fe91fac46944f` |
| C — Explore, final Living Mind | [E871A4F5-319F-4F31-98FD-57C722E4EDAC.jpeg](E871A4F5-319F-4F31-98FD-57C722E4EDAC.jpeg) | 1280 × 720 | `fbd4adcbe1ade37101e8ca14499823d654b3db077675cc15874597477b3f9fa3` |

These images are design authority, not runtime backgrounds or sample memory data. The rejected six-screen composite is not included.

## Brand-sheet intake

The owner subsequently supplied [Screenshot 2026-11-09 084852.png](<Screenshot 2026-11-09 084852.png>) in commit `a86a82f6892c42c8ffbeef1fc9e18981d8105499`. Directly inspected: 951 × 356 PNG, SHA-256 `905a6203c77f637d40cc40dd5e41a17b5d3f799b0a38a063b46b8b76c435523e`. It confirms the approved metallic M variations, lockups, palette and Sora/Inter typography. Original bytes/name are preserved. This closes the missing brand-sheet-reference gate; it is a screenshot of a sheet, not a standalone transparent mark/lockup export.

No runtime code changed for this intake. The previous 102 automated and 58 browser checks remain historical receipts at runtime `4bf8aed6c0fb119945fef39d28198304a9513ead`; they were not rerun for an image/reference-documentation upload. Full visual, provider, physical-device and operational gates remain open. No merge or deployment occurred.

## Remaining brand asset gap

No standalone metallic M or horizontal wordmark/lockup was included in either upload. The logo visible inside the screenshots is not a separate transparent production asset. Do not reconstruct, generate or silently substitute it.

Upload the approved transparent originals here on the same PR branch as `monolith-mark.svg` / `monolith-mark.png` and `monolith-wordmark.svg` / `monolith-wordmark.png`. The brand sheet is already received; it does not need re-uploading. Preserve the original artwork and transparency; do not rename a JPEG to SVG/PNG. See [canonical UI](../MONOLITH_UI_CANONICAL.md) and [visual acceptance](../MONOLITH_UI_VISUAL_ACCEPTANCE.md).
