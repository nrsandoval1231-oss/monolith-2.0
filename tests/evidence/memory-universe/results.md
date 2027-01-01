# Memory universe benchmark

Synthetic data. Values are the median of repeats, with (min-max). The incumbent is a reconstruction of the shipping Explore renderer.
Uncapped frame rates are GPU-synchronised each frame (CPU and GPU do not overlap), so they are conservative.
GPU time covers the render calls only: not the per-frame read-back, multisample resolve or compositing.
In capped rows, vsync jitter straddles 16.7 ms, so read the >25 % column for missed refreshes.
Graph to layout starts from the same prebuilt GraphResponse. For three it times the product adapter and layout, which derive their own communities; frames use the dataset's.
JS heap excludes typed-array backing stores; those show only in renderer memory.
First frame excludes dataset synthesis, the memory mark and loading the product adapter module (UniverseScene with React). Each arm's own chunks, the engine included, are counted.
Heap and renderer growth for three and houdini still include that adapter module.
Contaminated attempts (GPU busy or unreadable after the run) are excluded from every median.
`+MB` is growth after the shared input was built. Texture and render-target sizes are estimates from dimensions.
`*` The nvidia-smi delta is whole-GPU, noisy and not specific to this process.
Arm code excludes three, the harness page and the React loaded only for the product adapter.
`renderer +MB` is process memory and noisy.
Input latency is measured in the uncapped pass only, to GPU completion; display scan-out is excluded.

Environment 1: ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 (0x00002D05) Direct3D11 vs_5_0 ps_5_0, D3D11), driver 610.88, Intel(R) Core(TM) Ultra 5 225F, 32 GB, win32 10.0.26300, Chromium 153.0.8010.12, git 50cf46fd9f9a, build b0882aab43f3.
Run main: 0 dirty files.
Run night: 0 dirty files.
Run adaptive: 0 dirty files.

## Ivory: primary, fixed full quality

### Frames

| arm | nodes | profile | pass | theme/links/glow/s/quality | env | n/expected | FPS | p50 ms | p95 ms | p99 ms | >16.7 % | >25 % | >33.3 % | CPU p50 | GPU p50 (render calls) | GPU p95 (render calls) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| incumbent | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.66 | 16.92 (16.9-16.93) | 17.05 (17.01-17.06) | 40 (39.44-40.61) | 0 | 0 | 0.05 (0.05-0.06) | 0.25 (0.25-0.28) | 1.94 (1.71-1.99) |
| three | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.66 (16.66-16.67) | 16.93 (16.91-16.93) | 17.04 (17.02-17.08) | 39.65 (38.06-41.86) | 0 | 0 | 0.07 (0.07-0.08) | 0.64 (0.32-0.68) | 1.09 (0.99-1.13) |
| houdini | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 2265.42 (2130.53-2273.22) | 0.44 (0.43-0.46) | 0.55 (0.54-0.6) | 0.71 (0.65-0.73) | 0 | 0 | 0 | 0.02 | 0.11 | 0.21 |
| three | 1000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 2085.28 (2031.9-2144.45) | 0.48 (0.46-0.48) | 0.59 (0.59-0.64) | 0.72 (0.69-0.77) | 0 | 0 | 0 | 0.02 | 0.16 | 0.27 (0.27-0.28) |
| houdini | 1000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 60 (60-60.01) | 16.65 (16.64-16.65) | 17.42 (17.25-17.45) | 18.35 (17.71-18.52) | 41.5 (40.42-43.39) | 0 | 0 | 0.3 (0.22-0.38) | 0.24 (0.24-0.25) | 0.87 (0.86-0.87) |
| three | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.65 | 17.42 (17.31-17.54) | 18.25 (17.97-18.51) | 40.49 (40.28-40.97) | 0 | 0 | 0.39 (0.38-0.4) | 0.14 (0.13-0.14) | 0.29 (0.27-0.29) |
| houdini | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1226.01 (1123.5-1271.85) | 0.8 (0.8-0.81) | 1.02 (1.02-1.23) | 1.42 (1.41-1.81) | 0 | 0 | 0 | 0.02 | 0.04 | 0.08 |
| three | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1151.06 (1089.87-1201.15) | 0.81 | 1.13 (1.02-1.24) | 1.63 (1.41-1.95) | 0 | 0 | 0 | 0.03 | 0.06 | 0.12 |
| houdini | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.67 (16.66-16.67) | 16.9 (16.88-16.94) | 17.03 (16.99-17.13) | 40.24 (37.92-42.14) | 0 | 0 | 0.06 (0.05-0.07) | 1.07 (1.06-1.11) | 2.53 (2.48-2.53) |
| three | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.67 | 16.91 (16.89-16.97) | 17.04 (16.99-17.1) | 41.46 (39.44-42.64) | 0 | 0 | 0.07 (0.07-0.09) | 1.38 (1.36-1.57) | 1.96 (1.95-2.27) |
| houdini | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1087.11 (1055.92-1092.72) | 0.62 (0.59-0.66) | 2.07 (2.05-2.09) | 2.28 (2.23-2.33) | 0 | 0 | 0 | 0.02 | 0.3 | 1.69 (1.69-1.7) |
| three | 10000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1228.52 (1203.9-1248.05) | 0.77 (0.74-0.8) | 1.2 (1.16-1.23) | 1.39 (1.37-1.41) | 0 | 0 | 0 | 0.03 (0.02-0.03) | 0.46 (0.45-0.47) | 0.87 (0.86-0.87) |
| houdini | 10000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.65 (16.65-16.66) | 17.45 (17.34-17.5) | 18.33 (17.95-18.44) | 42.15 (40.42-43.19) | 0 | 0 | 0.3 (0.23-0.38) | 0.95 (0.94-0.96) | 1.74 (1.7-1.78) |
| three | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.66 (16.65-16.66) | 17.42 (17.38-17.48) | 18.25 (18.06-18.9) | 42.22 (41.53-43.89) | 0 | 0 | 0.39 (0.38-0.41) | 0.7 (0.69-0.71) | 1.19 (1.19-1.2) |
| houdini | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1126.84 (1082.37-1152.91) | 0.81 (0.81-0.82) | 1.2 (1.2-1.3) | 1.66 (1.59-1.81) | 0 | 0 | 0 | 0.02 | 0.28 | 0.62 (0.61-0.62) |
| three | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1107.78 (980.75-1177.38) | 0.82 (0.81-1) | 1.25 (1.03-1.59) | 1.66 (1.44-2.24) | 0 | 0 | 0 | 0.03 (0.03-0.18) | 0.25 | 0.34 |
| houdini | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 59.83 | 16.68 (16.67-16.68) | 17.74 (17.74-17.77) | 18.38 (18.33-18.46) | 43.28 (43.18-44.63) | 0 | 0 | 0.06 (0.06-0.07) | 7.32 (7.29-7.36) | 17.11 (17.06-17.12) |
| three | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.66 (16.66-16.67) | 16.9 (16.88-16.93) | 17.02 (17-17.05) | 38.47 (36.94-40.83) | 0 | 0 | 0.08 (0.08-0.09) | 2.4 | 3.07 (3.04-3.09) |
| houdini | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 216.72 (216.06-217.65) | 2.4 (2.39-2.44) | 15.07 (15.05-15.18) | 17.88 (17.86-17.91) | 3.54 (3.48-3.66) | 0 | 0 | 0.03 | 2.04 (2.03-2.05) | 14.35 (14.33-14.47) |
| three | 100000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 331.81 (325.94-332.06) | 2.99 (2.98-3.04) | 3.54 (3.52-3.63) | 4.02 (3.97-4.04) | 0 | 0 | 0 | 0.04 | 2.35 | 2.79 |
| houdini | 100000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.65 (16.65-16.66) | 17.36 (17.24-17.56) | 18.26 (18.05-18.77) | 41.67 (39.17-43.89) | 0 (0-0.14) | 0 | 0.37 (0.24-0.38) | 2.69 (2.63-2.71) | 6.25 (6.25-6.26) |
| three | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.66 (16.65-16.66) | 17.47 (17.43-17.58) | 18.4 (18.19-18.55) | 42.5 (41.61-43.75) | 0 | 0 | 0.39 (0.39-0.4) | 1.93 (1.92-1.93) | 2.89 (2.87-2.96) |
| houdini | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 382.16 (374.17-385.43) | 1.81 (1.78-1.83) | 5.88 (5.83-6) | 7.52 (7.42-7.63) | 0 | 0 | 0 | 0.03 (0.03-0.19) | 1.29 (1.28-1.31) | 5.27 (5.25-5.32) |
| three | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 419.34 (410.22-422.39) | 2.61 (2.6-2.61) | 3.02 (3-3.21) | 3.23 (3.2-3.41) | 0 | 0 | 0 | 0.2 (0.19-0.2) | 1.81 (1.8-1.82) | 2.03 |
| houdini | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |

### Workload actually drawn

| arm | nodes | profile | pass | theme/links/glow/s/quality | env | n/expected | buffer w | buffer h | effective MPix | min ratio | mean ratio | below full % | worst tier | min segments | min link density | links drawn % | calls | triangles |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| incumbent | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 1 | 1 | 100 | 3 | 2000 |
| three | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 14 | 1 | 100 | 3 | 46000 |
| houdini | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 1 | 1 | 100 | 3 | 2000 |
| three | 1000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 14 | 1 | 100 | 3 | 46000 |
| houdini | 1000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 1 | 1 | 100 | 3 | 2000 |
| three | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 14 | 1 | 100 | 3 | 46000 |
| houdini | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 1 | 1 | 100 | 3 | 2000 |
| three | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 14 | 1 | 100 | 3 | 46000 |
| houdini | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 1 | 1 | 100 | 3 | 20000 |
| three | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 14 | 1 | 100 | 3 | 460000 |
| houdini | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 1 | 1 | 100 | 3 | 20000 |
| three | 10000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 14 | 1 | 100 | 3 | 460000 |
| houdini | 10000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 1 | 1 | 100 | 3 | 20000 |
| three | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 14 | 1 | 100 | 3 | 460000 |
| houdini | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 1 | 1 | 100 | 3 | 20000 |
| three | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 14 | 1 | 100 | 3 | 460000 |
| houdini | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 1 | 1 | 100 | 3 | 200000 |
| three | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 14 | 1 | 100 | 3 | 4600000 |
| houdini | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 1 | 1 | 100 | 3 | 200000 |
| three | 100000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 14 | 1 | 100 | 3 | 4600000 |
| houdini | 100000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 1 | 1 | 100 | 3 | 200000 |
| three | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 14 | 1 | 100 | 3 | 4600000 |
| houdini | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 1 | 1 | 100 | 3 | 200000 |
| three | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 14 | 1 | 100 | 3 | 4600000 |
| houdini | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |

### Load, memory, size and input

| arm | nodes | profile | pass | theme/links/glow/s/quality | env | n/expected | graph to layout ms | data load ms | first frame ms | generation s | heap +MB | renderer +MB | buffers MB | tex+RT MB (est.) | smi MB* | arm code gz KB | data KB | pick p95 | pick hits | picks | select p50 | select p95 | selects | misses |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| incumbent | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 7.03 (6.76-7.09) | n/a | 151.42 (142.38-157.84) | n/a | 1.39 (1.38-1.39) | -1.42 (-1.53--1.26) | 0.12 | 0 | 136 (134-136) | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 9.52 (9.14-10.94) | n/a | 297.49 (233.07-396.97) | n/a | 1.5 | -1.26 (-1.3--1.25) | 0.13 | 0 | 136 | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 6.71 (6.2-6.85) | n/a | 253.67 (144.41-285.44) | n/a | 1.66 | -1.3 (-1.39--1.27) | 0.12 | 0 | 144 | 5.86 | 0 | 0.06 (0.06-0.08) | 35 | 60 | 5.16 (5.07-5.31) | 6.05 (5.82-6.25) | 40 | 0 |
| three | 1000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 9.06 (8.96-9.28) | n/a | 319.23 (262.19-414.88) | n/a | 1.67 | -1.34 (-1.53--1.29) | 0.13 | 0 | 144 | 19 | 0 | 0.23 (0.2-0.27) | 35 | 60 | 0.6 (0.59-0.72) | 0.96 (0.94-1.02) | 40 | 0 |
| houdini | 1000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 29.81 (28.35-31.99) | n/a | 386.11 (368.06-470.11) | n/a | 1.39 (1.38-1.39) | -1.3 (-1.34--1.24) | 0.12 | 0 | 47 (46-47) | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 39.89 (38.59-46.05) | n/a | 520.89 (472.2-655.91) | n/a | 1.5 | -1.36 (-1.65--1.26) | 0.13 | 0 | 47 (46-47) | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 29.66 (28.98-32.05) | n/a | 421.64 (408.39-484.51) | n/a | 1.68 (1.67-1.68) | -1.34 (-1.45--0.92) | 0.12 | 0 | 48.5 (48-49) | 5.86 | 0 | 0.52 (0.41-0.78) | 37 | 60 | 14.72 (14.61-15.59) | 32.14 (31.25-37.45) | 40 | 0 |
| three | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 39.28 (38.48-41.5) | n/a | 599.88 (504.85-604.99) | n/a | 1.65 (1.64-1.65) | -1.36 (-1.5--1.25) | 0.13 | 0 | 49 (48-50) | 19 | 0 | 0.31 (0.2-0.84) | 38 | 60 | 14.02 (13.3-14.2) | 18.49 (17.31-19.65) | 40 | 0 |
| houdini | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 41.64 (40.14-42.64) | n/a | 255.27 (202-314.96) | n/a | 4.37 | -0.62 (-0.85--0.39) | 1.22 | 0 | 137 | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 55.85 (54.41-57.63) | n/a | 432.14 (345.49-448.04) | n/a | 1.4 (1.39-1.4) | -1.27 (-1.39--0.91) | 1.3 | 0 | 137 (136-145) | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 40.32 (39.82-43.08) | n/a | 214.89 (200.38-286.12) | n/a | 4.66 | 7.85 (2.74-8.71) | 1.22 | 0 | 145 | 5.86 | 0 | 0.4 (0.34-0.44) | 47 | 60 | 12.47 (11.7-14.24) | 14.91 (14.13-16.14) | 40 | 0 |
| three | 10000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 54.15 (49.58-61.59) | n/a | 456.45 (441.02-474.75) | n/a | 1.55 (1.54-1.55) | -0.05 (-1.24-4.33) | 1.3 | 0 | 145 (145-146) | 19 | 0 | 1.08 (0.5-1.26) | 38 | 60 | 1.07 (1.02-1.17) | 1.49 (1.21-1.63) | 40 | 0 |
| houdini | 10000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 205.18 (173.93-257.76) | n/a | 685.86 (650-756.22) | n/a | 4.37 | -0.98 (-1.24--0.14) | 1.22 | 0 | 48 (47-48) | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 211.41 (208.18-230.77) | n/a | 813.27 (736.11-817.23) | n/a | 1.4 (1.39-1.4) | -1.37 (-1.59--1.28) | 1.3 | 0 | 47.5 (47-48) | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 181.23 (171.38-204.07) | n/a | 624.28 (607.05-662.87) | n/a | 4.68 (4.67-4.68) | 6.73 (6.06-11.15) | 1.22 | 0 | 50 | 5.86 | 0 | 1.21 (0.8-1.84) | 49 | 60 | 65.29 (63.95-67.26) | 71.9 (68.96-83.33) | 40 | 0 |
| three | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 216.47 (212.38-261.05) | n/a | 767.38 (720.88-899.72) | n/a | 1.54 (1.54-1.55) | -0.28 (-1.27-0.99) | 1.3 | 0 | 50 (50-51) | 19 | 0 | 1.21 (1.19-2.45) | 39 | 60 | 13.25 (12.73-13.52) | 19.76 (19.63-20.09) | 40 | 0 |
| houdini | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 491.08 (473.48-512.82) | n/a | 877.57 (852.39-934.96) | n/a | 33.75 (33.74-33.75) | 56.68 (55.88-57.24) | 12.21 | 0 | 156 | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 504.63 (497.01-564.95) | n/a | 857.81 (812.06-969.54) | n/a | 0.37 (0.36-0.37) | 24.73 (22.86-26.32) | 13.02 | 0 | 145 | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 512.36 (487.94-529.77) | n/a | 849.2 (796.47-936.56) | n/a | 34.02 (33.99-34.02) | 63.53 (58.66-64.09) | 12.21 | 0 | 156 | 5.86 | 0 | 1.3 (1.19-1.41) | 50 | 60 | 105.95 (105.21-106.85) | 155.36 (138.45-164.21) | 40 | 0 |
| three | 100000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 419.98 (408.52-459.09) | n/a | 781.24 (745.14-857.33) | n/a | 0.46 (0.46-0.49) | 30.36 (23.92-31.88) | 13.02 | 0 | 153 | 19 | 0 | 1.87 (1.79-1.93) | 38 | 60 | 4.87 (4.84-5.01) | 5.25 (5.23-5.44) | 40 | 0 |
| houdini | 100000 | desktop | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 2891.41 (2596.9-2943.42) | n/a | 3958.1 (3659.53-4014.55) | n/a | 33.75 (33.74-33.75) | 56.88 (53.94-59.23) | 12.21 | 0 | 58.5 (58-60) | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 4/4 | 2302.51 (2246.8-2592.11) | n/a | 3110.32 (3029.4-3352.62) | n/a | 0.36 | 23.62 (21.94-25.25) | 13.02 | 0 | 56 (55-56) | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 2745.32 (2562.86-2851.34) | n/a | 3803.18 (3582.56-3963.01) | n/a | 34.04 | 60.62 (59.75-62.63) | 12.21 | 0 | 60.5 (60-61) | 5.86 | 0 | 5.72 (5.09-6.44) | 51 | 60 | 546.92 (544.16-566.37) | 629.75 (592.45-645.77) | 40 | 0 |
| three | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 4/4 | 2264.26 (2178-2360.09) | n/a | 3029.52 (2918.93-3133.31) | n/a | 0.49 | 26.4 (22.52-27.73) | 13.02 | 0 | 58 | 19 | 0 | 10.94 (9.25-11.9) | 40 | 60 | 14.92 (14.11-30.8) | 31.26 (28.91-33.62) | 40 | 0 |
| houdini | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | ivory/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |

## Ivory: secondary, adaptive (workload differs between arms)

### Frames

| arm | nodes | profile | pass | theme/links/glow/s/quality | env | n/expected | FPS | p50 ms | p95 ms | p99 ms | >16.7 % | >25 % | >33.3 % | CPU p50 | GPU p50 (render calls) | GPU p95 (render calls) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| incumbent | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 60 | 16.66 (16.66-16.67) | 16.9 (16.89-16.95) | 17.05 (17.02-17.11) | 40.28 (40.14-40.83) | 0 | 0 | 0.05 | 0.27 (0.21-0.28) | 2.02 (1.94-2.12) |
| three | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 60 | 16.67 (16.66-16.68) | 16.93 (16.88-16.95) | 17.05 (17.04-17.07) | 41.49 (40.69-43.25) | 0 | 0 | 0.07 (0.07-0.09) | 0.69 (0.21-0.98) | 1.07 (0.88-1.23) |
| houdini | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 60 (60-60.01) | 16.66 (16.65-16.66) | 17.46 (17.21-17.66) | 18.39 (17.8-18.46) | 41.6 (39.31-43.75) | 0 | 0 | 0.31 (0.22-0.37) | 0.24 (0.24-0.25) | 0.85 (0.8-0.87) |
| three | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 60 | 16.66 | 17.46 (17.38-17.71) | 18.18 (18.01-18.45) | 41.6 (40.83-43.19) | 0 | 0 | 0.39 (0.38-0.39) | 0.14 (0.13-0.14) | 0.28 (0.27-0.28) |
| houdini | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 60 | 16.67 (16.66-16.67) | 16.93 (16.9-16.95) | 17.05 (17.05-17.09) | 39.89 (39.03-41.67) | 0 | 0 | 0.06 (0.05-0.06) | 1.11 (1.08-1.22) | 2.52 (2.48-2.54) |
| three | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 60 | 16.67 (16.66-16.67) | 16.93 (16.9-16.94) | 17.05 (17.01-17.1) | 40.42 (37.22-42.5) | 0 | 0 | 0.07 | 1.38 (1.34-1.4) | 1.98 (1.95-2.01) |
| houdini | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 60 | 16.65 (16.64-16.66) | 17.48 (17.35-17.5) | 18.24 (18.24-18.45) | 42.22 (40.42-44.86) | 0 | 0 | 0.37 (0.22-0.38) | 0.93 (0.91-0.94) | 1.69 (1.57-1.75) |
| three | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 60 (59.99-60) | 16.66 (16.65-16.67) | 17.4 (17.3-17.48) | 18.22 (17.98-18.35) | 42.01 (40.69-45) | 0 | 0 | 0.39 (0.38-0.39) | 0.68 (0.66-0.7) | 1.18 (1.17-1.19) |
| houdini | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 59.79 (59.75-59.83) | 16.68 (16.67-16.68) | 17.79 (17.76-17.83) | 18.41 (18.3-18.42) | 44.1 (43.59-44.71) | 0 | 0 | 0.06 (0.06-0.07) | 7.32 (7.29-7.34) | 17.1 (17.1-17.13) |
| three | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 60 | 16.66 (16.66-16.67) | 16.92 (16.89-16.93) | 17.04 (16.97-17.08) | 39.65 (37.64-40.69) | 0 | 0 | 0.08 (0.07-0.09) | 2.4 (2.4-2.41) | 3.08 (3.07-3.09) |
| houdini | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 60 | 16.65 (16.65-16.66) | 17.33 (17.23-17.52) | 18.2 (18-18.34) | 41.81 (39.03-42.92) | 0 | 0 | 0.23 (0.23-0.36) | 2.7 (2.54-2.7) | 6.26 (6.25-6.26) |
| three | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 60 | 16.66 | 17.45 (17.32-17.58) | 18.21 (17.97-18.5) | 43.33 (42.22-43.47) | 0 | 0 | 0.4 (0.39-0.4) | 1.93 (1.92-1.94) | 2.84 (2.63-2.89) |
| houdini | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |

### Workload actually drawn

| arm | nodes | profile | pass | theme/links/glow/s/quality | env | n/expected | buffer w | buffer h | effective MPix | min ratio | mean ratio | below full % | worst tier | min segments | min link density | links drawn % | calls | triangles |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| incumbent | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 1 | 1 | 100 | 3 | 2000 |
| three | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 14 | 1 | 100 | 3 | 46000 |
| houdini | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 1 | 1 | 100 | 3 | 2000 |
| three | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 14 | 1 | 100 | 3 | 46000 |
| houdini | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 1 | 1 | 100 | 3 | 20000 |
| three | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 14 | 1 | 100 | 3 | 460000 |
| houdini | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 1 | 1 | 100 | 3 | 20000 |
| three | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 14 | 1 | 100 | 3 | 460000 |
| houdini | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 1 | 1 | 100 | 3 | 200000 |
| three | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 14 | 1 | 100 | 3 | 4600000 |
| houdini | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 1 | 1 | 100 | 3 | 200000 |
| three | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 14 | 1 | 100 | 3 | 4600000 |
| houdini | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |

### Load, memory, size and input

| arm | nodes | profile | pass | theme/links/glow/s/quality | env | n/expected | graph to layout ms | data load ms | first frame ms | generation s | heap +MB | renderer +MB | buffers MB | tex+RT MB (est.) | smi MB* | arm code gz KB | data KB | pick p95 | pick hits | picks | select p50 | select p95 | selects | misses |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| incumbent | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 6.34 (6.22-7.18) | n/a | 261.44 (152.35-273.42) | n/a | 1.39 | -1.39 (-1.61--1.32) | 0.12 | 0 | 135 (135-136) | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 9.36 (9.07-9.73) | n/a | 377.52 (363.09-412.09) | n/a | 1.51 (1.5-1.51) | -1.47 (-1.8--1.23) | 0.13 | 0 | 135.5 (135-144) | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 1000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 29.73 (28.97-30.1) | n/a | 385.48 (378.64-428.48) | n/a | 1.39 | -1.38 (-1.93--1.14) | 0.12 | 0 | 46 | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 37.99 (37.61-41.73) | n/a | 536.56 (510.6-654.54) | n/a | 1.5 | -1.38 (-1.45--1.29) | 0.13 | 0 | 46 | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 1000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 40.05 (34.55-40.39) | n/a | 304.23 (298.54-340.83) | n/a | 4.37 | -1.12 (-1.66--0.2) | 1.22 | 0 | 137 (136-137) | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 54.41 (51.75-57.1) | n/a | 443.38 (302.92-450.41) | n/a | 1.4 (1.39-1.41) | -1.29 (-1.36--1.22) | 1.3 | 0 | 136 (136-137) | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 10000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 174.99 (169.98-195.53) | n/a | 654.66 (608.97-709.72) | n/a | 4.37 | -1.04 (-1.64-1.64) | 1.22 | 0 | 47 (47-49) | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 211.21 (204.77-215.7) | n/a | 708.9 (682.87-783.67) | n/a | 1.4 (1.39-1.4) | -1.32 (-1.38--0.59) | 1.3 | 0 | 47 | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 10000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 503.08 (482.09-513.69) | n/a | 884.96 (781.17-906.62) | n/a | 33.75 | 57.12 (54.45-57.93) | 12.21 | 0 | 155 (155-156) | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 492.26 (450.43-499.48) | n/a | 843.63 (758.63-925.57) | n/a | 0.37 | 23.59 (22.5-24.44) | 13.02 | 0 | 144 (144-145) | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 100000 | desktop | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 2719.34 (2629.66-2762.95) | n/a | 3824.35 (3698.12-3932.09) | n/a | 33.75 | 57.92 (54.69-59.01) | 12.21 | 0 | 58 | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 4/4 | 2305.37 (2199.7-2390.76) | n/a | 3070.93 (2972.09-3235.99) | n/a | 0.37 | 25.83 (24.75-26.16) | 13.02 | 0 | 55 (55-56) | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 100000 | mobile, emulated (not a phone) | capped at vsync | ivory/bundled/bloom/12/adaptive | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |

## Night (the shipped HDR path): primary, fixed full quality

### Frames

| arm | nodes | profile | pass | theme/links/glow/s/quality | env | n/expected | FPS | p50 ms | p95 ms | p99 ms | >16.7 % | >25 % | >33.3 % | CPU p50 | GPU p50 (render calls) | GPU p95 (render calls) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| incumbent | 1000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.66 (16.66-16.67) | 16.94 (16.92-16.96) | 17.12 (17.08-17.16) | 40.83 (40-41.53) | 0 | 0 | 0.05 | 0.27 (0.24-0.27) | 1.95 (1.79-2.02) |
| three | 1000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.66 (16.66-16.67) | 16.92 (16.91-17) | 17.01 (17.01-17.09) | 40.03 (38.8-40.97) | 0 | 0 | 0.1 (0.09-0.1) | 1.43 (1.42-1.43) | 1.57 (1.56-1.57) |
| houdini | 1000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 2303.42 (2204.12-2318.58) | 0.43 (0.43-0.45) | 0.54 (0.53-0.59) | 0.65 (0.63-0.72) | 0 | 0 | 0 | 0.02 | 0.11 | 0.21 |
| three | 1000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 1713.52 (1693.92-1728.15) | 0.57 (0.56-0.58) | 0.73 (0.72-0.75) | 0.84 (0.79-0.85) | 0 | 0 | 0 | 0.05 | 0.25 (0.25-0.26) | 0.38 |
| houdini | 1000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.65 (16.65-16.67) | 17.45 (17.43-17.77) | 18.35 (18.14-18.66) | 43.47 (40.28-45.28) | 0 | 0 | 0.27 (0.22-0.37) | 0.24 | 0.86 (0.84-0.87) |
| three | 1000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.66 | 17.46 (17.31-17.55) | 18.26 (18.09-18.43) | 42.5 (41.39-43.75) | 0 | 0 | 0.59 (0.59-0.6) | 0.2 (0.18-0.21) | 0.36 (0.35-0.38) |
| houdini | 1000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 1223.73 (1200.37-1263.91) | 0.8 | 1.02 (1.01-1.03) | 1.43 (1.41-1.47) | 0 | 0 | 0 | 0.02 | 0.04 | 0.08 |
| three | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 1006.83 (869.03-1015.35) | 1 (1-1.02) | 1.25 (1.22-1.82) | 1.72 (1.63-2.7) | 0 | 0 | 0 | 0.21 (0.21-0.22) | 0.1 | 0.17 |
| houdini | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.66 | 16.92 (16.87-16.95) | 17.06 (16.98-17.17) | 40.28 (38.89-40.75) | 0 | 0 | 0.06 (0.05-0.06) | 1.07 (1.06-1.13) | 2.51 (2.47-2.53) |
| three | 10000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.67 (16.66-16.67) | 16.92 (16.91-16.95) | 17.02 (17.01-17.13) | 41 (39.03-41.81) | 0 | 0 | 0.1 (0.1-0.11) | 0.84 (0.82-0.99) | 1.85 (1.76-2.37) |
| houdini | 10000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 1080.65 (1075.77-1096.78) | 0.64 (0.61-0.66) | 2.06 (2.03-2.07) | 2.23 (2.23-2.24) | 0 | 0 | 0 | 0.02 | 0.3 (0.3-0.31) | 1.7 (1.69-1.7) |
| three | 10000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 1015.97 (1013.1-1017.92) | 0.92 (0.91-0.96) | 1.44 (1.44-1.47) | 1.68 (1.67-1.73) | 0 | 0 | 0 | 0.05 | 0.58 (0.57-0.58) | 1.1 (1.09-1.1) |
| houdini | 10000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.66 | 17.37 (17.16-17.45) | 18.06 (17.73-18.38) | 42.36 (40-42.64) | 0 | 0 | 0.24 (0.22-0.36) | 0.94 (0.67-0.95) | 1.73 (1.59-1.84) |
| three | 10000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.66 (16.65-16.66) | 17.46 (17.41-17.47) | 18.02 (17.93-18.42) | 42.43 (41.67-43.61) | 0 | 0 | 0.59 | 0.74 (0.73-0.79) | 1.09 (1.08-1.1) |
| houdini | 10000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 1159.13 (1076.56-1167.8) | 0.81 (0.81-0.83) | 1.18 (1.09-1.39) | 1.42 (1.41-2.02) | 0 | 0 | 0 | 0.02 | 0.28 (0.26-0.28) | 0.62 |
| three | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 986.27 (970.84-993.59) | 1.01 | 1.24 (1.24-1.41) | 1.71 (1.68-1.82) | 0 | 0 | 0 | 0.21 | 0.28 | 0.44 |
| houdini | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 59.83 (59.75-59.84) | 16.68 | 17.8 (17.71-17.87) | 18.48 (18.43-18.61) | 44.57 (43.65-46.1) | 0 | 0 | 0.06 (0.05-0.06) | 7.3 (7.29-7.33) | 17.1 (17.1-17.12) |
| three | 100000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.66 (16.66-16.67) | 16.9 (16.88-16.92) | 17 (16.99-17.06) | 38.75 (38.19-40.47) | 0 | 0 | 0.11 | 3.07 (3.05-3.08) | 4.38 (4.3-4.39) |
| houdini | 100000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 216.33 (215.36-217.41) | 2.4 (2.39-2.43) | 15.05 (14.94-15.22) | 17.88 (17.84-18.01) | 3.52 (3.49-3.6) | 0 | 0 | 0.03 | 2.04 (2.03-2.05) | 14.35 (14.27-14.46) |
| three | 100000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 279.57 (278.84-280.3) | 3.33 (3.33-3.34) | 4.94 (4.88-5) | 5.61 (5.58-5.7) | 0 | 0 | 0 | 0.07 | 2.66 (2.65-2.66) | 4.12 (4.11-4.12) |
| houdini | 100000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.66 (16.65-16.66) | 17.42 (17.29-17.48) | 18.09 (17.9-18.46) | 42.78 (41.11-43.47) | 0 | 0 | 0.3 (0.22-0.38) | 2.68 (2.67-2.71) | 6.23 (6.22-6.24) |
| three | 100000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 60 | 16.65 (16.64-16.66) | 17.38 (17.23-17.56) | 18.23 (18.07-18.64) | 40.83 (38.89-43.19) | 0 | 0 | 0.6 | 1.85 | 2.94 (2.94-2.95) |
| houdini | 100000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 380.48 (379.01-383.44) | 1.81 (1.8-1.81) | 5.84 (5.83-5.88) | 7.42 (7.41-7.48) | 0 | 0 | 0 | 0.03 (0.03-0.18) | 1.3 (1.29-1.31) | 5.27 (5.27-5.28) |
| three | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 376.52 (375.61-380.01) | 2.79 (2.68-2.8) | 3.22 (3.2-3.23) | 3.52 (3.41-3.7) | 0 | 0 | 0 | 0.31 (0.23-0.38) | 1.79 (1.78-1.79) | 2.08 |
| houdini | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |

### Workload actually drawn

| arm | nodes | profile | pass | theme/links/glow/s/quality | env | n/expected | buffer w | buffer h | effective MPix | min ratio | mean ratio | below full % | worst tier | min segments | min link density | links drawn % | calls | triangles |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| incumbent | 1000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 1 | 1 | 100 | 3 | 2000 |
| three | 1000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 14 | 1 | 100 | 9 | 46006 |
| houdini | 1000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 1 | 1 | 100 | 3 | 2000 |
| three | 1000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 14 | 1 | 100 | 9 | 46006 |
| houdini | 1000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 1 | 1 | 100 | 3 | 2000 |
| three | 1000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 14 | 1 | 100 | 9 | 46006 |
| houdini | 1000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 1 | 1 | 100 | 3 | 2000 |
| three | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 14 | 1 | 100 | 9 | 46006 |
| houdini | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 1 | 1 | 100 | 3 | 20000 |
| three | 10000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 14 | 1 | 100 | 9 | 460006 |
| houdini | 10000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 1 | 1 | 100 | 3 | 20000 |
| three | 10000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 14 | 1 | 100 | 9 | 460006 |
| houdini | 10000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 1 | 1 | 100 | 3 | 20000 |
| three | 10000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 14 | 1 | 100 | 9 | 460006 |
| houdini | 10000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 1 | 1 | 100 | 3 | 20000 |
| three | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 14 | 1 | 100 | 9 | 460006 |
| houdini | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 1 | 1 | 100 | 3 | 200000 |
| three | 100000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 14 | 1 | 100 | 9 | 4600006 |
| houdini | 100000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 1 | 1 | 100 | 3 | 200000 |
| three | 100000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 1920 | 1080 | 2.07 | 1 | 1 | 0 | 0 | 14 | 1 | 100 | 9 | 4600006 |
| houdini | 100000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 1 | 1 | 100 | 3 | 200000 |
| three | 100000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 14 | 1 | 100 | 9 | 4600006 |
| houdini | 100000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 1 | 1 | 100 | 3 | 200000 |
| three | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 526 | 1139 | 0.6 | 1.35 | 1.35 | 0 | 0 | 14 | 1 | 100 | 9 | 4600006 |
| houdini | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |

### Load, memory, size and input

| arm | nodes | profile | pass | theme/links/glow/s/quality | env | n/expected | graph to layout ms | data load ms | first frame ms | generation s | heap +MB | renderer +MB | buffers MB | tex+RT MB (est.) | smi MB* | arm code gz KB | data KB | pick p95 | pick hits | picks | select p50 | select p95 | selects | misses |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| incumbent | 1000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 6.8 (6.03-7.13) | n/a | 257.95 (237.23-276.47) | n/a | 1.39 | -1.38 (-1.63--1.26) | 0.12 | 0 | 136 (136-144) | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 1000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 9.23 (8.82-9.62) | n/a | 393.97 (317.51-417.62) | n/a | 1.71 | -1.37 (-1.65--1.3) | 0.13 | 26.2 | 174 | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 1000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 7.13 (6.69-7.26) | n/a | 152.69 (147.43-170.09) | n/a | 1.67 (1.66-1.68) | -1.07 (-1.29--0.03) | 0.12 | 0 | 144 | 5.86 | 0 | 0.07 (0.06-0.07) | 35 | 60 | 5.39 (5.13-5.94) | 6.33 (6.05-7.18) | 40 | 0 |
| three | 1000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 9.29 (8.02-9.59) | n/a | 404.26 (372.21-415.4) | n/a | 1.93 | -1.25 (-1.52--1.18) | 0.13 | 26.2 | 182 (182-183) | 19 | 0 | 0.21 (0.2-0.23) | 35 | 60 | 0.74 (0.73-0.77) | 1.21 (1.07-1.33) | 40 | 0 |
| houdini | 1000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 29.68 (28.41-29.91) | n/a | 411.74 (344.92-463.34) | n/a | 1.39 | -1.31 (-1.66--1.26) | 0.12 | 0 | 46.5 (46-47) | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 1000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 38.02 (37.5-41.2) | n/a | 643.5 (548.55-677.04) | n/a | 1.71 | -1.55 (-1.72--1.45) | 0.13 | 7.57 | 58 (58-60) | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 1000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 30.42 (29.59-30.77) | n/a | 381.09 (376.66-493.03) | n/a | 1.68 | -1.38 (-1.49--1.25) | 0.12 | 0 | 49 (48-49) | 5.86 | 0 | 0.59 (0.42-0.99) | 37 | 60 | 14.99 (14.6-15.67) | 32.4 (31.42-35.2) | 40 | 0 |
| three | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 39.84 (38.17-47.05) | n/a | 561.45 (543.1-663.25) | n/a | 1.91 (1.89-1.91) | -1.48 (-1.64--1.27) | 0.13 | 7.57 | 60.5 (60-77) | 19 | 0 | 0.52 (0.22-1.2) | 38 | 60 | 13.38 (10.26-13.99) | 18.2 (17.2-18.66) | 40 | 0 |
| houdini | 1000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 34.55 (34.47-35.58) | n/a | 307.07 (284.26-332.41) | n/a | 4.37 | -0.9 (-1.52-0.14) | 1.22 | 0 | 137 (137-145) | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 10000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 52.35 (49.49-55.08) | n/a | 417.54 (313.62-465.69) | n/a | 1.61 (1.6-1.61) | -1.21 (-1.36--1.17) | 1.3 | 26.2 | 175 | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 10000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 40.09 (39.69-41.99) | n/a | 208.94 (199.3-344) | n/a | 4.66 | 6.87 (6.82-10.05) | 1.22 | 0 | 145 | 5.86 | 0 | 0.45 (0.39-0.49) | 47 | 60 | 13.06 (11.27-13.48) | 14.61 (12.71-14.87) | 40 | 0 |
| three | 10000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 55.93 (55.48-59.93) | n/a | 342.06 (319.55-436.4) | n/a | 1.81 | -0.08 (-1.27-9.54) | 1.3 | 26.2 | 184 (184-186) | 19 | 0 | 0.84 (0.8-0.95) | 38 | 60 | 1.12 (1.12-1.19) | 1.48 (1.27-1.52) | 40 | 0 |
| houdini | 10000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 176.41 (170.52-177.86) | n/a | 643.81 (591.22-677.87) | n/a | 4.37 | -1.31 (-1.67--0.42) | 1.22 | 0 | 47.5 (45-48) | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 10000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 216.01 (209.92-217.18) | n/a | 802.63 (753.98-847.66) | n/a | 1.61 (1.6-1.61) | -1.5 (-1.71--1.24) | 1.3 | 7.57 | 58 (58-59) | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 10000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 179.54 (175.05-196.51) | n/a | 634.79 (610.31-725.77) | n/a | 4.67 (4.66-4.68) | 6.83 (4.07-10.27) | 1.22 | 0 | 49.5 (49-51) | 5.86 | 0 | 1 (0.64-1.21) | 49 | 60 | 65.93 (64.69-67.35) | 73.63 (71.11-75.64) | 40 | 0 |
| three | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 208.82 (199.07-217.54) | n/a | 787.24 (760.18-814.04) | n/a | 1.81 (1.8-1.82) | 2.47 (1.73-5.11) | 1.3 | 7.57 | 61 (60-62) | 19 | 0 | 1.2 (1.03-1.2) | 39 | 60 | 13.36 (11.16-13.74) | 19.89 (15.81-20.94) | 40 | 0 |
| houdini | 10000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 534.75 (470.4-553.41) | n/a | 886.89 (824.77-943.27) | n/a | 33.75 | 56.71 (56.21-56.83) | 12.21 | 0 | 156 (156-157) | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 100000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 440.75 (431.27-472.38) | n/a | 914.76 (906.04-922.47) | n/a | 0.58 | 25.06 (23.07-25.87) | 13.02 | 26.2 | 183 (183-184) | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 100000 | desktop | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 514.34 (436.17-545.38) | n/a | 948.34 (832.09-967.24) | n/a | 34.01 (33.99-34.02) | 63.56 (60.69-64.36) | 12.21 | 0 | 156 | 5.86 | 0 | 1.21 (1.2-1.56) | 50 | 60 | 109.06 (108.09-110.12) | 163.27 (147.94-165.74) | 40 | 0 |
| three | 100000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 440.09 (434.05-452.51) | n/a | 810.86 (776.37-937.58) | n/a | 0.72 (0.72-0.74) | 28.07 (24.07-32.5) | 13.02 | 26.2 | 191.5 (191-192) | 19 | 0 | 1.86 (1.8-1.88) | 38 | 60 | 4.62 (4.61-4.68) | 5.05 (4.93-6.27) | 40 | 0 |
| houdini | 100000 | desktop | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 2655.71 (2580.3-2660.38) | n/a | 3765.25 (3700.59-3808.58) | n/a | 33.75 | 56.45 (55.62-57.09) | 12.21 | 0 | 58.5 (58-61) | 5.86 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| three | 100000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 4/4 | 2322.47 (2258.49-2482.64) | n/a | 3122.57 (3094.63-3297.74) | n/a | 0.57 | 25.32 (23.63-27) | 13.02 | 7.57 | 67 (66-76) | 19 | 0 | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| houdini | 100000 | mobile, emulated (not a phone) | capped at vsync | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| incumbent | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 2780.97 (2613.02-3056.66) | n/a | 3904.12 (3689.28-4088.21) | n/a | 34.04 | 60.88 (58.1-63.43) | 12.21 | 0 | 60 (60-61) | 5.86 | 0 | 5.98 (4.87-7.12) | 51 | 60 | 546.03 (534.59-631.3) | 620.1 (606.19-685.09) | 40 | 0 |
| three | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 4/4 | 2301.62 (2197-2392.01) | n/a | 3158.67 (3083.63-3390.59) | n/a | 0.74 (0.72-0.74) | 27.14 (26.03-31.2) | 13.02 | 7.57 | 69 | 19 | 0 | 9.46 (9.08-9.9) | 40 | 60 | 14.45 (14-15.04) | 31.77 (29.62-32.74) | 40 | 0 |
| houdini | 100000 | mobile, emulated (not a phone) | uncapped, GPU-synchronised each frame | night/bundled/bloom/12/0 | 1 | 0/4 | **unverified** | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a | n/a |

## Standard cells not planned

- Ivory: secondary, adaptive (workload differs between arms): 1000 desktop uncapped, 1000 mobile uncapped, 10000 desktop uncapped, 10000 mobile uncapped, 100000 desktop uncapped, 100000 mobile uncapped

## Missing, failed and flagged

- houdini 1000 desktop capped ivory q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\1000.placement.muv
- houdini 1000 desktop capped night q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\1000.placement.muv
- houdini 1000 desktop capped ivory q=adaptive: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\1000.placement.muv
- houdini 1000 desktop uncapped ivory q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\1000.placement.muv
- houdini 1000 desktop uncapped night q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\1000.placement.muv
- houdini 1000 mobile capped ivory q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\1000.placement.muv
- houdini 1000 mobile capped night q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\1000.placement.muv
- houdini 1000 mobile capped ivory q=adaptive: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\1000.placement.muv
- houdini 1000 mobile uncapped ivory q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\1000.placement.muv
- houdini 1000 mobile uncapped night q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\1000.placement.muv
- houdini 10000 desktop capped ivory q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\10000.placement.muv
- houdini 10000 desktop capped night q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\10000.placement.muv
- houdini 10000 desktop capped ivory q=adaptive: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\10000.placement.muv
- houdini 10000 desktop uncapped ivory q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\10000.placement.muv
- houdini 10000 desktop uncapped night q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\10000.placement.muv
- houdini 10000 mobile capped ivory q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\10000.placement.muv
- houdini 10000 mobile capped night q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\10000.placement.muv
- houdini 10000 mobile capped ivory q=adaptive: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\10000.placement.muv
- houdini 10000 mobile uncapped ivory q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\10000.placement.muv
- houdini 10000 mobile uncapped night q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\10000.placement.muv
- houdini 100000 desktop capped ivory q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\100000.placement.muv
- houdini 100000 desktop capped night q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\100000.placement.muv
- houdini 100000 desktop capped ivory q=adaptive: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\100000.placement.muv
- houdini 100000 desktop uncapped ivory q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\100000.placement.muv
- houdini 100000 desktop uncapped night q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\100000.placement.muv
- houdini 100000 mobile capped ivory q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\100000.placement.muv
- houdini 100000 mobile capped night q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\100000.placement.muv
- houdini 100000 mobile capped ivory q=adaptive: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\100000.placement.muv
- houdini 100000 mobile uncapped ivory q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\100000.placement.muv
- houdini 100000 mobile uncapped night q=0: 0/4, no Houdini export found at .\.tmp\universe-benchmark\houdini\100000.placement.muv

