# Arm B: Houdini + Python

**Status: UNVERIFIED. Houdini is not installed on the reference machine. No script here has run inside Houdini, and no Houdini placement, `.hip`, timing or visual result exists.**

## What it does

`run.py` runs preflight, then for each topology `.muv` starts `build_universe.py` under `hython`, which writes an editable SOP network (`.hip`), a placement (position, Bezier control per link, drift per note) under a `.placement.muv.pending` name, and the generation time. Only after `validate.py` accepts it does `run.py` rename it to `.placement.muv`, so running the builder directly never produces one. Any failure exits nonzero, deletes that topology's pending, placement and generation files, and produces no substitute output. One note is one point and one persisted link is one two-point primitive; nothing else is created.

`status.json` records `{status, topologies: {<stem>: {status, placement_sha256, topology_sha256, houdini_version, licence, generation_ms, reason}}}`, computed from the promoted bytes. It covers only the topologies of the latest run, so pass all scales in one command. This gate prevents accidents, not deliberate forgery: anyone who can write these files can fake them.

| File                        | Role                                                                        |
| --------------------------- | --------------------------------------------------------------------------- |
| `muv.py`                    | MUV1 reader/writer matching `../contract.ts`                                |
| `preflight.py`              | Finds Houdini, licence category, GPU, RAM                                   |
| `build_universe.py`, `vex/` | Network, cook, export                                                       |
| `validate.py`               | Counts, finiteness, bounds, drift, scale, cluster separation, size, SHA-256 |
| `run.py`                    | One command for all of the above                                            |
| `fake_hython.py`            | Test double only; runs no Houdini                                           |

## Prerequisites

Python 3.12 with numpy and pytest; git; Node plus the repository's `node_modules` for the cross-language tests; and, for generation only, an already installed and licensed Houdini whose `hython` has numpy. Nothing here downloads, installs, activates or buys anything.

## Commands (from the repository root)

```
npx tsx tests/universe-benchmark/export-topology.ts
python tests/universe-benchmark/houdini/preflight.py
# --out defaults to .tmp/universe-benchmark/houdini, where the benchmark harness looks.
python tests/universe-benchmark/houdini/run.py .tmp/universe-benchmark/topology/1000.muv .tmp/universe-benchmark/topology/10000.muv .tmp/universe-benchmark/topology/100000.muv --out .tmp/universe-benchmark/houdini
python tests/universe-benchmark/houdini/validate.py <topology.muv> <placement.muv>
python -m pytest -q tests/universe-benchmark/houdini
```

Options: `--out` (default `.tmp/universe-benchmark/houdini`, gitignored; any other folder is not seen by the harness), `--seed` (default: topology seed), `--scale N` (fail unless the topology has N notes; use with a single topology), `--timeout` seconds per topology. Exit codes of `run.py`: 0 ok, 1 generation or validation failed, 2 preflight failed.

## Licensing position

- Only `Commercial` and `Indie` are marked eligible for commercial use. `Apprentice`, `ApprenticeHD`, `Education` and any unrecognised category are stamped `noncommercial` in the placement `meta.licence`, and every file written by the builder must then be gitignored or the run refuses. Never ship, commit or publish noncommercial output. The stamp does not grant any right.
- SideFX lists `.hip` for Commercial, `.hiplc` for Indie and `.hipnc` for Education and Apprentice. Indie has income and funding limits; whether you qualify is yours to check.
- Importing `hou` checks out an installed licence (Houdini Batch first, then FX). Preflight does this headless, only when a `hython` already exists, once per preflight for each install it tries until one answers; each topology's generation is a further `hython` process that checks one out again.

## Editing the network

Open the saved `.hip`, go to `/obj/memory_universe`. `CONTROLS` holds `spread`, `attraction`, `bundling`, `curl`, `seed`, `iterations`. The chain is `TOPOLOGY` (File SOP) > `SEED_CLUSTERS` > `SCATTER_COMMUNITIES` > `RELAX_LINKS` > `DRIFT_CURL` > `BUNDLE_LINKS` > `OUT`. Wrangle code is copied from `vex/*.vfl` at build time, so edits made in the `.hip` are not written back; change the `.vfl` files to keep them. `TOPOLOGY` points at an absolute `.input.bgeo.sc` path beside the `.hip`. Exporting a hand-edited `.hip` is not automated.

## Verified and not verified

Tested without Houdini: MUV1 round trip and byte equality with `contract.ts`, reading the shared topology exporter, malformed-file rejection, licence classification, gitignore refusal, cleanup after crash, timeout, stale files and failed validation (a **fake** hython child process), preflight reporting Houdini missing, `run.py` failing closed, validator fault detection (synthetic fixtures), a static check of VEX attribute and parameter references, and builder call structure against a **fake** `hou` (a `MagicMock`; it does not show that Houdini accepts any call).

Not verified:

- Anything inside Houdini: VEX compilation, node and parameter internal names (`file`, `attribwrangle` `class`/`snippet`, menu tokens `point`/`primitive`/`detail`), the `null` node flags, `hou.attribType`, `setGlobalAttribValue` and `addAttrib` on a free-standing `hou.Geometry`, `setParmTemplateGroup`, `str()` of the licence enum.
- Registry key layout used to find installs.
- Whether an unlicensed `hython` fails cleanly rather than opening a licence prompt, and whether Apprentice can read and write the `.bgeo.sc` input.
- Determinism for a seed (designed so, never executed), generation time at 1K/10K/100K (the VEX relaxation is single threaded), visual quality, and whether default parameters pass the validator's separation thresholds.

## Sources

- https://www.sidefx.com/docs/houdini/hom/hou/licenseCategory.html
- https://www.sidefx.com/docs/houdini/hom/hou/licenseCategoryType.html
- https://www.sidefx.com/Support/licensing/
- https://www.sidefx.com/docs/houdini/hom/commandline.html
- https://www.sidefx.com/docs/houdini/hom/hou/Node.html
- https://www.sidefx.com/docs/houdini/hom/hou/OpNode.html
- https://www.sidefx.com/docs/houdini/hom/hou/Geometry.html
- https://www.sidefx.com/docs/houdini/hom/hou/Face.html
- https://www.sidefx.com/docs/houdini/hom/hou/hipFile.html
- https://www.sidefx.com/docs/houdini/hom/hou/FloatParmTemplate.html
- https://www.sidefx.com/docs/houdini/nodes/sop/attribwrangle.html
- https://www.sidefx.com/docs/houdini/nodes/sop/file.html
- https://www.sidefx.com/docs/houdini/vex/functions/curlnoise.html
- https://www.sidefx.com/docs/houdini/vex/functions/rand.html
- https://www.sidefx.com/docs/houdini/vex/functions/primpoint.html
- https://www.sidefx.com/docs/houdini/vex/functions/nprimitives.html
- https://www.sidefx.com/docs/houdini/vex/functions/setpointattrib.html
