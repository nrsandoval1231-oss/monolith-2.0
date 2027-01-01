# Arm A look experiments

Synthetic 7-cluster archive, headless Chromium, ANGLE D3D11, RTX 5060. Frame
times are `render()` plus a 1 px `readPixels` (forced GPU completion), median of
120 orbiting frames. "Seen" means judged from screenshots, not measured.

## Techniques

| Technique                                                         | Hypothesis                                                      | Measured or seen                                                               | Verdict                         | Regressions and failures                                                    |
| ----------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------- | --------------------------------------------------------------------------- |
| Lobed layout                                                      | Communities as lobes read as structure                          | Clusters and communities legible at 1K to 100K; 100K layout 41 to 79 ms        | Kept, only layout               | Round 1 ring was near-planar and read as a diagram                          |
| 3D cluster slots, size by population                              | Real depth and irregular spacing read as a universe             | Near clusters large, far ones recede; tests require z span above 0.6 of y span | Kept                            | Soft radius clamp drew a visible shell at 100K; replaced by uniform scaling |
| Filament layout                                                   | Elongated tendrils look organic                                 | Round 1: real tendrils. Round 2 at 1K: clusters collapse into a vertical spine | Removed                         | Weaker composition both rounds                                              |
| Galaxy layout                                                     | Spiral arms give depth                                          | Clusters ran together                                                          | Removed (round 1)               |                                                                             |
| Bundled links                                                     | Shared control points declutter                                 | Slightly calmer than straight at 10K; inter-cluster flow reads as strands      | Kept, default                   | Difference is small                                                         |
| Straight links                                                    | Cheapest and most literal                                       | Nearly as good; more mesh-like at 10K                                          | Kept as option                  |                                                                             |
| Arc links                                                         | Loops add volume                                                | Large loops added clutter                                                      | Removed                         |                                                                             |
| In-shader halo, sRGB blending (round 1 default)                   | Glow without extra passes                                       | 100K 2.7 ms at 1440x900                                                        | Replaced at night               | Night looked like matte beads; 100K like chalk                              |
| Post bloom over sRGB (round 1)                                    | Bloom gives luminance                                           | +79 MB at 1440x900, +316 MB at 2880x1800                                       | Removed                         | First ivory version turned darks black                                      |
| Linear HDR half float, quarter-res bloom, hue-preserving tone map | Additive energy turns density into brightness without white-out | +27.5 MB at 1920x1080, +30.5 MB at 2880x1800; 100K 3.1 ms at 1920x1080         | Kept, night default             | Scene target capped at 2.3M px, so larger buffers are upscaled; no MSAA     |
| Point to sphere blend by projected size                           | Far notes emit, near notes are solid and occlude                | Focus view keeps lit occluding spheres                                         | Kept                            | Very near out-of-focus notes are large soft discs at close zoom             |
| Brightness by link degree                                         | Hubs become beacons                                             | Hubs visible at every size; isolated notes quiet                               | Kept                            | First attempt left non-hubs too dim                                         |
| Energy and link alpha fall with count                             | 100K keeps structure                                            | Communities and inter-cluster filaments read at 100K                           | Kept                            |                                                                             |
| Direct path without HDR, screen-like glints                       | Low tiers still look luminous                                   | 1K and 100K read as light; no extra targets                                    | Kept, fallback when glow is off | Less hierarchy and colour than HDR at 100K                                  |
| Ivory weighted tones                                              | Equal tonal weight across clusters                              | No dominant cluster; visible variety                                           | Kept                            | Intermediate version was uniformly olive; 100K ivory is flatter than night  |
| Portrait turn (aspect below 0.8)                                  | Universe fills a phone                                          | Fills about 90% of width, 66% of height at 390x844                             | Kept                            | Top and bottom margins remain                                               |
| Perspective-aware framing centre                                  | Deep layouts stay centred                                       | Frame no longer sits to one side                                               | Kept                            |                                                                             |
| Transparent HDR composite                                         | Bloom works over the page colour                                | Within 1/255 of the opaque render                                              | Kept                            | Needs an `alpha: true` renderer                                             |

## Round 2 iterations

| Step | Change                                                     | Compared with previous best     | Problems found                               |
| ---- | ---------------------------------------------------------- | ------------------------------- | -------------------------------------------- |
| i1   | HDR path, 3D slots, balanced ivory                         | Large gain at 1K; depth visible | Weak hue, dim non-hubs, 100K fog, shell edge |
| i2   | Energy floor, steeper tone curve, tighter communities      | 100K communities readable       | Ivory too olive; frame not filled            |
| i3   | Ivory hue spread, tighter framing, portrait                | Better balance; portrait fills  | Near mid-size notes flat                     |
| i4   | Framing centre, brighter top hubs, filament retest         | Better centred, clearer beacons | Filament lost                                |
| i5   | Removed losers, quieter minor notes, transparent composite | Cleaner 100K                    | Fallback still matte at night                |
| i6   | Luminous fallback path                                     | Clear gain over matte fallback  | Dimmed notes hard-edged                      |
| i7   | Soft dimmed and blurred notes                              | Calmer focus view               | Near discs at close zoom remain              |

## Review fixes (i8)

Look kept equal to i7 by eye; cluster groups now sit further apart sideways.

| Defect                                                          | Fix                                                                                                            | Measured or seen                                                                                                                                                                                                 |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One added note could swap whole clusters                        | Slots by cluster index, lobes by community label, trees in note order, no re-centring or rescaling by extremes | Worst per-step median 1.17 universe radii before, 0.015 after (20 to 1000 notes). Worst p95 1.76 before; after, 0.03 with fixed communities and 0.23 with label propagation at 20 notes, where communities merge |
| `pick` ignored the drawn size                                   | Shared `emphasis`; a direct hit beats a near miss                                                              | Unit tested                                                                                                                                                                                                      |
| Halos, soft edges and rings vanished against bodies behind      | Solid pass, then soft pass without depth writes                                                                | Ring unbroken and near note veils bodies; +0.2 to 0.3 ms at 100K, 1920x1080                                                                                                                                      |
| Capped displays fell to the last tier; slow devices got no help | Two steps without gain revert and learn the cadence (up to 50 ms); only isolated long frames dropped           | Unit tested                                                                                                                                                                                                      |
| Tier change re-uploaded link buffers                            | One ribbon, shorter draw range                                                                                 | No buffer work on a tier change                                                                                                                                                                                  |
| Two owners of the pixel ratio                                   | `setQuality(tier, base)`; dispose undoes only its own ratio                                                    | Unit tested                                                                                                                                                                                                      |
| Night greens too acid                                           | Sage tones mixed toward ivory and sand                                                                         | Median (g-b)/g of green pixels 0.239 to 0.185; sage token 0.214                                                                                                                                                  |

| Failed attempt in i8                                 | Seen                                                              |
| ---------------------------------------------------- | ----------------------------------------------------------------- |
| Fixed slots with per-note containment at radius 26   | Bright shell at the left edge of 100K                             |
| Fixed slots without enough reach                     | Middle clusters merged into one blob                              |
| Lobe distance independent of size, as wide as before | Large communities strayed to the rim and blurred cluster outlines |

Known limits: positions are stable under appending notes. A note inserted before
others (an older import), or communities merging, still moves notes.

## Composition tuning (i9 to i11)

Only the slot table in `layout.ts` changed. The stable slots of i8 pushed the two
outer clusters apart and crowded the middle.

| Step | Change                                                   | Seen                                                                          | Outcome  |
| ---- | -------------------------------------------------------- | ----------------------------------------------------------------------------- | -------- |
| i9   | Outer slots pulled in, upper and lower slots pushed out  | Failed the test that a landscape universe is wider than tall                  | Rejected |
| i10  | Width restored                                           | Tests pass; top, middle and bottom clusters line up and read as a cross       | Replaced |
| i11  | Top slot moved right, bottom slot left, right slot lower | Cross gone, clusters distinct at 1K, 10K and 100K at night and at 1K in ivory | Kept     |

Judged by eye from stills. The frame times below predate this tuning.

## Frame times, final (100K notes, 137,618 links, 1920x1080)

| Path                  | p50           | p95           |
| --------------------- | ------------- | ------------- |
| Night HDR             | 2.8 to 3.1 ms | 3.1 to 4.4 ms |
| Night direct          | 3.0 ms        | 3.4 ms        |
| Ivory                 | 2.8 ms        | 3.1 to 3.2 ms |
| Night HDR, focus view | 3.4 to 3.5 ms | 3.8 to 3.9 ms |

10K night HDR is 0.8 to 0.9 ms and 1K 1.3 ms. One of three repeat rounds ran
about twice as slow for both the old and new pass structure, which points to
other load on the shared GPU. DPR 2 and phone-sized buffers were last timed at
i7. These are desktop GPU numbers; no phone was measured.

## Night exposure on the 544-note fixture notebook in the app

The 544-note notebook (756 links; 24 notes of degree 0, 48 of degree 2, 472 of
degree 3) blew out. Blown = luma > 215 as a share of luma > 50, chrome cropped.

| view                      | before           | hubness only | final            |
| ------------------------- | ---------------- | ------------ | ---------------- |
| app desktop overview      | 11.8%            | 0.1%         | 0.1%             |
| app mobile overview       | 33.5%            | 3.9%         | 0.6%             |
| synthetic 1K / 10K / 100K | 1.2 / 0.4 / 0.3% |              | 1.3 / 0.4 / 0.3% |

"Final" app figures include stable note keys, which changed the layout (with the
old index draws: 0.1% and 0.4%).

- Cause: `hubness` topped out at max(3, 99.5th percentile), so 87% of the
  notebook counted as a full hub. A hub now needs 8 or more links at the top end
  and to stand out from the median linked note. A flat synthetic notebook went
  from 17.2% to 0.7% blown.
- Bodies are luminous until zoomed close (radius 36 to 90 CSS px). Thresholds of
  14 to 24 px were tried first and left matte beads in the 20-note archive.
- Small canvases get less note and filament light (`canvasRoom`).
- Drawn note radius is capped at 24 CSS px in the shader and in `pick`.
- Not solved: a notebook dominated by 12 very large hubs has a white core
  (3.0% desktop, 4.9% at 390x844). Those notes do stand out, so they stay bright.
- Frame times, 100K at 1920x1080, three alternating rounds, p50 ms before/after:
  night 2.9-3.1 / 2.8, halo 2.9 / 2.9-3.0, ivory 2.7-2.9 / 2.7-2.9, focus
  3.2-3.3 / 3.2. Shared GPU.

## Stable note keys

Per-note draws use `key` (default: index, so unkeyed output is unchanged). With
keys no community takes the cluster middle by label order, and an unlinked note
never takes a community's middle. Movement in universe radii, deleting or
backdating one unlinked note (engine fixture, `tests/universe-layout.test.ts`):

| notes | median      | max   |
| ----- | ----------- | ----- |
| 20    | 0.010-0.019 | 0.031 |
| 544   | 0.000-0.001 | 0.007 |
| 2,500 | 0.000       | 0.003 |

At 20 notes the universe radius itself grows with the count, so every note moves
slightly. A first fixture showed one note moving 0.26: the note removed was the
target of another note's link, so it was not unlinked.

## Round 5: links overpowering notes

### Cluster separation lost by the stable keys

The 544-note notebook has no links inside a kind, so each cluster is one cloud
of unlinked notes. With keys the round 4 rule gave no community the middle,
which pushed every cloud 0.4 to 1.0 cluster radii toward its neighbours. Keys
with the old index labels scored the same as the new output, so labels were not
the cause. Now a community with no internal links takes the middle.

Between-cluster distance over within-cluster spread, 3D (silhouette):

| canvas  | before keys  | round 4      | round 5      |
| ------- | ------------ | ------------ | ------------ |
| desktop | 4.12 (0.419) | 3.66 (0.373) | 3.96 (0.397) |
| mobile  | 4.21 (0.391) | 3.62 (0.271) | 4.04 (0.371) |

Stability is unchanged or slightly better (544: median <= 0.001, max 0.003).

### Link gain

`linkCalm` acts only where links both cover much of the canvas (above the 1K
scene's 0.04) and are long (mean length over 0.07 to 0.14 of the canvas side).
Coverage alone was rejected: i11 10K and 100K cover 10 to 90 times as much with
short links and would have dimmed. i11 1K, 10K and 100K are pixel-identical.

Link light over note light inside the lit area, app overview, reduced motion:

| view                           | round 4      | final       |
| ------------------------------ | ------------ | ----------- |
| night desktop                  | 2.48         | 0.35        |
| night mobile                   | 3.63         | 0.55        |
| ivory desktop                  | 1.30         | 0.29        |
| ivory mobile                   | 1.85         | 0.49        |
| night direct, desktop / mobile | not measured | 0.15 / 0.46 |

Tried:

- Power 0.6 for both themes: night 1.16 / 1.20, not enough.
- Night 1.2, ink 0.9 with floor 0.04: ivory links barely visible on desktop.
- Ink 0.55 with floor 0.1: ivory 0.72 / 1.33.
- A 0.5 lift of all note light: mobile near the blown limit; 0.35 kept.
- Without a separate floor for dimmed links, the preview background nearly
  vanished. Night direct with the ink floor gave 1.21 on mobile.

Minimum per-fragment alpha in a calmed tangle (before the dash gap and the
near-eye fade): night HDR 0.012, night direct 0.028, ivory 0.045; dimmed links
0.6 of these. Other scenes have no floor, as before.

Framing: not changed. Notes already span 87% of the free height on desktop and
84% on mobile. Desktop width is about 61% because the notebook's shape is near
square, so height limits the fit.

Frame times at 100K, three alternating rounds against round 4: night, halo,
ivory and focus p50 within 0.1 ms.

## Final review change: pigment no longer changes brightness

Per-note shading mixed each tone toward ivory or charcoal, so two equally linked
notes of one cluster could differ 1.4 to 1.8 times in emitted light. The mixed
colour is now rescaled to its cluster tone's luminance: hue still varies, and
within a cluster only links make a note brighter. Blown share after the change:
app overview 0.0% desktop and 0.2% mobile, 1K night 1.5%, 100K night 0.3%.

Known limit: deleting or backdating a _linked_ note still moves part of its
community. In synthetic notebooks with links inside clusters, a deletion typically
moved 0.2 to 1% of notes by more than 3 units (worst case 10 to 16%), and a move
to the oldest date 5 to 10% (worst case 14 to 25%), in a universe of radius 21 to
26 units. Unlinked notes do not have this effect.
