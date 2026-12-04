# Brief t2-assets: asset pipeline and loader (download size, loading progress)

Wave 2. You work in your own git worktree `/home/claude/wt/t2-assets` on branch `t2-assets`, in parallel with `t3-render` and `t4-release`. Port 8782.

Your goal: cut what the game downloads from about 11 MB to at most 3.3 MB of assets for the full texture set and at most 1.3 MB for the half-size set used on phones, with no visible loss on the High tier, and make the loading bar tell the truth.

## A. Shared context and rules (the same text is in every brief)

### A1. What this is
"Marbles" is a realistic first-person 3D marble game that runs in the browser: three.js r160, plain ES modules, a deterministic pure-JS physics module, synthesized Web Audio, no framework. The owner will ship it as a standalone static website on their own domain (an ordinary static host, not inside any other app). Today it works but has never run on a real GPU or phone, downloads about 11 MB plus the 3D engine from a public CDN, and has no quality setting or performance readout. This effort fixes that and packages a self-contained release. No new gameplay.

The work is split into five engineering tasks in three waves, then an independent QA pass. A Director wrote the plan (`/home/claude/marbles_src/PLAN.md`) and reviews every report. Read PLAN.md sections 1 and 2 before you start. If this brief and PLAN.md disagree, this brief wins for your task; say so in your report.

| Wave | Task | Works in | Ports |
|---|---|---|---|
| 1 | `t1-foundation`: quality tiers, diagnostics readout, module seams, test and measurement tooling | main checkout, branch `master` | 8781 |
| 2 | `t2-assets`: asset pipeline and loader (download size, loading progress) | own git worktree | 8782 |
| 2 | `t3-render`: cheaper rendering per quality tier | own git worktree | 8783 |
| 2 | `t4-release`: bundling, self-hosting, release folder and zip | own git worktree | 8784, 8786 |
| 3 | `t5-compat`: integration, cross-browser, failure screen, final release | main checkout, branch `master` | 8785, 8787 |
| 4 | `qa`: independent test of the finished release | reads only; writes only its report | 8790, 8791 |

### A2. Environment facts
- Repository: `/home/claude/marbles_src` (git, branch `master`). Git-ignored: `shared/three` (the three.js r160 npm package), `site/`, `dist/`, `shots/`, `src_before_merge/`.
- Tools: Node 22, npm/npx (esbuild is installable from npm), Python 3 with Pillow (WebP encode and decode work), numpy, scipy, opencv, Playwright with Chromium. `zip` and `gzip` exist. There are no `cwebp`, `toktx`, `basisu` or `brotli` binaries.
- Network from the shell: the npm registry, GitHub and dl.polyhaven.org work. Assume every other host is blocked.
- There is no GPU. Chromium runs on software GL and must be launched with `["--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"]`. A visible 3D frame costs a large fraction of a second here. Never measure, report or imply real frame rates from this machine. Performance is judged only by proxies that can be measured here: draw calls and triangles per frame from `renderer.info`, scene passes per frame, shadow-map size, texture count and estimated GPU memory, JS time per frame with the scene hidden, bytes downloaded, and load timings on a throttled connection.
- The test harness (`tools/ux/harness.py`) drives the game on a virtual clock (`__step(n)`) through the debug object `window.__d`, which exists only when the page URL ends in `#dbg`. Setting `__d.scene.visible=false` makes frames nearly free; scripts do that except when they need a picture.
- The suites are slow under software GL. Start long runs with a generous timeout or in the background and poll; do not conclude a suite hangs before 15 minutes.

### A3. Rules for every task
1. **File ownership.** Your brief lists the files you own and the files you may only read. Do not create, edit, move or delete anything else in the repository. If you believe another task's file needs a change, do not make it: describe the exact change under "Requests to other tasks" in your report.
2. **Physics is frozen.** `src/physics.js` and `tests/*.mjs` are read-only for everyone. `sh tests/run_all.sh` must print `ALL HEADLESS TESTS PASSED` with those files unchanged. Quality settings must never change game outcomes: nothing a tier switches on or off may feed the physics, the rack layout, the marble styles or the order of random numbers used by game logic. Keep module boundaries clean: no module imports `main.js`; `physics.js` imports nothing; new behaviour goes into the module that owns it. (A later phase adds multiplayer and powers, designed in `/home/claude/design/`; read-only, do not implement.)
3. **Look and gameplay must not regress.** The High tier must look like the game does today. Lower tiers may look simpler but must stay coherent and realistic (no missing objects, no flicker, no popping during play).
4. **Interface text.** Inter only, weights 400 and 500 only, sentence case, no serif, no emoji. This applies to every new label, message and readout.
5. **No third-party origins at run time.** Nothing you add may load from a CDN or any other host.
6. **Ports.** Use only the ports assigned to your task. Port 8770 is reserved; do not start, stop or reuse anything on it. Stop your servers when you finish.
7. **Tests are not to be weakened.** If a check fails, fix the cause. If behaviour changed on purpose and a check must change with it, change only that check, and list it in your report with the old and new assertion and the reason.
8. **Git.** Commit only files you own, by explicit path (`git add <paths>`, never `git add -A` or `git add .`). Use `git -c user.name=<task-id> -c user.email=<task-id>@local commit -m "<task-id>: <what changed>"`. Small commits are fine. Never rewrite history, never force anything.
9. **Work alone.** Do not start other agents. Do not ask questions back: decide, and record the decision under "Assumptions and decisions" in your report.
10. **Honesty.** Report what you measured and how. State plainly what you could not verify. Do not describe something as tested if you only reasoned about it.

### A4. How to build, serve and test (state after wave 1)
Wave 1 creates this mechanism; from wave 2 on it is how everyone works. `<root>` is your checkout (the main checkout or your worktree).

```sh
cd <root> && python3 build.py                      # dev test build into <root>/site (unminified, three.js from shared/three)
(cd <root>/site && python3 -m http.server <port> >/dev/null 2>&1 &)
export MARBLES_URL=http://localhost:<port>/         # every suite reads this; without it they default to the reserved 8770
sh tests/run_all.sh                                 # headless physics (no browser)
python3 tests/browser_realtime.py
python3 tools/ux/t_flow.py 1280 720 && python3 tools/ux/t_flow.py 390 844
python3 tools/ux/t_real.py && python3 tools/ux/t_misc.py && python3 tools/ux/t_vis.py
python3 tools/qa/q_games.py && python3 tools/qa/q_edge.py && python3 tools/qa/q_text.py && python3 tools/qa/q_perf.py
python3 tools/qa/q_quality.py                       # tiers, auto governor, readout (added in wave 1)
python3 tools/perf/measure.py --out perf/<name>.json   # proxies per tier and viewport (added in wave 1)
python3 tools/perf/shots.py --out perf/shots/<name>    # canonical pictures per tier; tools/perf/compare.py diffs two sets
```
Useful URL switches (added in wave 1): `?q=low|medium|high|auto` forces a quality mode for that page load without storing it; `?stats=1` opens the performance readout; `#dbg` exposes `window.__d` and skips the start card unless `?intro` is present.

Worktrees (wave 2 tasks only), so that parallel tasks never see each other's half-finished files:
```sh
git -C /home/claude/marbles_src worktree add /home/claude/wt/<task-id> -b <task-id> master
# ... work and commit inside /home/claude/wt/<task-id> ...
git -C /home/claude/marbles_src merge --no-ff <task-id> -m "merge <task-id>"   # when done; retry after a few seconds if git reports a lock
```
`build.py` links `shared/three` from the main checkout when the worktree has none. If `git worktree add` fails, use `git clone /home/claude/marbles_src /home/claude/wt/<task-id>` with a branch of the same name, push the branch back and merge it the same way. Because ownership is exclusive, the merge must be conflict-free; if it is not, stop and report rather than resolving by hand. Do not edit files in `/home/claude/marbles_src` directly during wave 2.

### A5. What to report back (your final message)
1. Summary: what you changed, in a few lines.
2. Files created, changed, moved and deleted, and the commit hashes (and merge commit for wave 2).
3. Acceptance criteria from this brief, one line each: met or not met, with the measured value and the command that produced it.
4. Measurements before and after (tables), stating viewport, tier and method.
5. Tests run with their final pass/fail lines; any check you changed (rule 7).
6. Assumptions and decisions.
7. Known issues and anything not verified.
8. Requests to other tasks (exact file and change), if any.


## B. Your task

### B1. State you will find (after wave 1)
- `src/assets.js` is the only module that knows asset files. It exports `loadAll({texSet, onProgress})` and returns `A` with: `dirtD, dirtN, dirtA, grassD, grassN, grassA, skinD, skinN, skinR` (`THREE.Texture`), `sky` (equirectangular HDR `THREE.DataTexture`, half-float, linear), `hand` (`{count, position, normal, uv, skinIndex, skinWeight, index, joints, bones}` as typed arrays and plain objects), and `info` (`{texSet, files, gpuBytes}`). `src/main.js` consumes exactly this and is not yours. Read the wave-1 report excerpt appended to this brief, or `src/assets.js` itself, for the exact signatures.
- `shared/assets/manifest.json` (format version 1, written by `tools/assets/make_manifest.py`) lists the files per texture set (`full`, `half`) with byte sizes, dimensions and a content hash `v`; today both sets point at the same original files.
- Current files in `shared/assets/` (10.7 MB): `dirt_diff.jpg` 2048² 1.36 MB, `dirt_nor.jpg` 2048² 1.43 MB, `dirt_arm.jpg` 1024² 0.10 MB, `grass_diff.jpg` 2048² 1.32 MB, `grass_nor.jpg` 1024² 0.48 MB, `grass_arm.jpg` 1024² 0.25 MB, `skin_diff.jpg`, `skin_nor.jpg`, `skin_rough.jpg` 2048² about 0.2 MB each, `sky_m.png` 3.9 MB + `sky_e.png` 0.25 MB (a 2048x1024 HDR sky stored losslessly as RGBE mantissa and exponent), `hand.json` 0.94 MB (base64 arrays: 8,956 vertices, 16,840 triangles, 21 bones, 26 joints).
- How the ground shader uses the maps (in `main.js`, read only): the `arm` maps supply ambient occlusion from the red channel and roughness from the green channel; the blue channel is unused. Ground textures repeat every 207 scene units with maximum anisotropy on High.
- Possible original sources: `/tmp/ph/` (Poly Haven downloads, including `sky_2k.hdr`, `sky_1k.hdr` and several ground texture sets), `/tmp/tools/build_hand.py`, `/tmp/tools/build_skin.py`. They may have vanished; dl.polyhaven.org is reachable if you want cleaner originals. The shipped `sky_m.png` + `sky_e.png` pair is itself a lossless source for the sky.

### B2. Files
You own: `src/assets.js`, `shared/assets/**`, `assets_src/**` (new: pipeline inputs), `tools/assets/**`, `tools/qa/q_load.py` (new), `perf/t2*.json` and `perf/shots/t2/**` (new).
Read only: everything else, in particular `src/main.js`, `src/quality.js`, `src/diag.js`, `src/head.html`, `build.py`, `tools/ux/**`, `tools/perf/**`, the other `tools/qa/*.py`.

### B3. Decisions already taken by the Director
- **Textures are lossy WebP**, not KTX2/Basis. Reasons: every browser that has WebGL 2 decodes WebP natively (Safari since 14, and WebGL 2 needs Safari 15), Pillow encodes it here, and it needs no transcoder download (the Basis transcoder alone is about 0.5 MB of JS and WebAssembly), whereas no Basis encoder is installed and Basis normal maps need the larger UASTC mode. The cost is that WebP is decompressed to plain RGBA in GPU memory; that is handled by the half-size set on phones. Do not add KTX2.
- **Two texture sets.** `full` for desktop-class devices on Medium and High; `half` (each texture at half the linear size of its `full` version, the sky at 1024x512) for phones and for Low everywhere. The page loads exactly one set.
- **The sky is stored as a smooth base image plus a gain map**, replacing the 4.1 MB RGBE pair: a lossy WebP base holding the colour divided by a per-pixel gain, plus a small single-channel map holding log2 of that gain (lossless PNG or lossless WebP, low resolution and blurred so the base stays smooth; it only needs to be large where the sun and bright clouds are). Decode to the same half-float equirectangular texture as today: `hdr = base_linear * 2^(gain * k)`. Lossy compression of the existing mantissa image is not acceptable (it breaks at exponent boundaries). If you cannot meet the sky criteria below with a gain map, the fallback is a lossy WebP backdrop at full size plus a lossless RGBE pair at 512x256 for lighting, combined in the loader; say which you shipped and why.
- **The hand mesh becomes a quantised binary file** (`hand.bin` plus a small JSON header, or one file with a header), decoded in `assets.js` into the same typed arrays.

### B4. Work
1. **Sources.** Put the pipeline inputs in `assets_src/` (committed, never shipped): use cleaner originals if you can match them to the shipped images, otherwise move the shipped JPG/PNG/JSON files there with `git mv`. Record where each came from in `assets_src/SOURCES.md` (asset name, origin, licence), because `t4-release` writes the credits from it.
2. **Pipeline.** `python3 tools/assets/build_assets.py` regenerates everything under `shared/assets/` deterministically from `assets_src/` and rewrites `manifest.json` (keep format version 1; you may add fields, and a new sky `format` value). Suggested layout: `shared/assets/full/*.webp`, `shared/assets/half/*.webp`, `shared/assets/sky_*`, `shared/assets/hand.bin`. Choose resolution and quality per texture from evidence, not habit: compare candidates at the real play camera (the canonical pictures from `tools/perf/shots.py`), and keep the smallest that passes. Things worth trying: normal maps at higher quality with sharp chroma conversion, or at half size where the difference is invisible; zeroing the unused blue channel of the `arm` maps; skin maps at 1024² (the hands cover a small part of the screen and the maps are procedural).
3. **Hand mesh.** Quantise positions to 16 bits within the bounding box, normals to 8 or 16 bits (octahedral is fine), texture coordinates to 16 bits, skin indices to 8 bits, skin weights to 8 bits and renormalise so each vertex sums to 1, indices to 16 bits (8,956 vertices fit). Keep vertex order and topology identical. Joints and bone names stay in the header.
4. **Loader.** Streamed, honest progress: the bar position is bytes received divided by the manifest's total for the chosen set, updated as chunks arrive (`fetch` with a body reader, turning the bytes into a blob for the image decode), monotonic, reaching 100% only when every file is in; then the `"prepare"` phase. Fetch files in parallel. On a failed file retry once, then reject with an error that `main.js` already turns into the existing "Could not load the game files" message. Load only the chosen set. Keep decode work off the critical path where cheap (for example decode the sky while other files are still downloading) and report the main-thread time of the sky decode. `A.info.gpuBytes` and `A.info.files` must be correct for the readout.
5. **Checks.** `python3 tools/assets/check_assets.py` verifies from the manifest and the files: the byte budgets below, dimensions, the sky and normal-map error metrics, the hand-mesh round trip. `tools/qa/q_load.py` (Playwright, uses the harness) verifies in the page: exactly the files of the chosen set are requested for `?q=low`, `?q=medium` (desktop and phone viewport) and `?q=high`, with no request to another origin and no 404; under a throttled connection (Chrome DevTools Protocol `Network.emulateNetworkConditions`, 4 Mbit/s down, 100 ms latency, cache disabled) the bar is sampled at least 20 times and never moves backwards, never differs from the true fraction of bytes received by more than 0.10, and is not at 100% before the last byte; a file that fails twice produces the existing error message.

### B5. Acceptance criteria
1. Bytes on disk, from `check_assets.py`: full set at most 3.3 MB in total (textures at most 2.4 MB, sky at most 600 KB, hand at most 320 KB); half set at most 1.3 MB in total (textures at most 0.8 MB, sky at most 200 KB, the same hand file). Targets to aim for: 3.0 MB and 1.1 MB.
2. Estimated GPU memory of the loaded textures (`A.info.gpuBytes`, wave-1 formula): full at most 130 MB, half at most 45 MB (baseline is about 167 MB).
3. Sky versus the original HDR at the same resolution: total energy (solid-angle-weighted sum of luminance) within 2%; the mean relative luminance error after the game's tone mapping (ACES at exposure 0.74) at most 2% and no visible banding in the sky gradient; the sun's peak within 15% or a stated, justified clamp. The orientation is unchanged (the sun direction in `main.js` is fixed to the photo).
4. Normal maps versus their source at the same resolution: mean angular error at most 2 degrees, 99th percentile at most 8 degrees.
5. Hand mesh: maximum position error at most 0.05 mm at real scale (state the unit conversion), weights sum to 1, identical index buffer; the hand close-up picture is within tolerance.
6. Pictures: `tools/perf/shots.py` for High on desktop versus `perf/shots/t1/` (same tier): mean absolute difference at most 2.0 and 99th percentile at most 16 per picture. For the half set on the phone viewport, provide a contact sheet against the full set and state where the difference is visible.
7. `q_load.py` passes. Every suite in section A4 passes against your build on 8782, including `q_quality.py`, with `MARBLES_BLOCK_EXTERNAL=1` not introducing new failures attributable to assets.
8. `src/main.js` is untouched by your branch (`git diff --stat master...t2-assets -- src/main.js` is empty). `perf/t2.json` from `measure.py` shows draw calls and triangles unchanged from `perf/t1.json` and texture memory within criterion 2.
9. Sky decode main-thread time for the full set, measured here with the scene hidden: reported; at most 150 ms, or an explanation.

### B6. Risks to manage
- Lossy WebP shifts colour slightly and smears fine normal detail; the dirt close to the camera is the sensitive case. Judge on the aim-view and close-up pictures, not on file metrics alone.
- Browser image decoding may apply colour management or premultiplication when you read pixels back through a canvas; the sky decode must give the same numbers in Chromium, Firefox and Safari. Avoid embedded colour profiles and alpha channels in the sky files, and note the method so `t5-compat` can review it.
- `flipY`, colour-space flags and wrap modes are set partly in the loader and partly in `main.js` today. Do not change who sets what; adapt inside `assets.js`.
- Repetition artefacts on the ground get more visible if you soften the texture; anisotropic filtering hides less on the half set.

### B7. In your report, additionally
A table per file (source resolution and bytes, shipped resolution, quality setting and bytes for each set), the sky encoding parameters and error metrics, the totals against budget, and the contact sheets' paths.


---

## Appendix (added by the dispatcher after wave 1): read /home/claude/marbles_src/briefs/t1-interfaces.md before starting. It gives the exact module signatures, manifest format, tool commands, baseline numbers and what t1 left unverified.
