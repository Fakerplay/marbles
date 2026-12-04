# Brief t1-foundation: quality tiers, diagnostics readout, module seams, test and measurement tooling

Wave 1. You work alone, directly in `/home/claude/marbles_src` on branch `master`. Port 8781. Nobody else is editing the repository while you work.

Your task has two purposes. First, deliver the owner's first promise: an on-screen performance readout and a Low / Medium / High / Auto graphics setting, so the game can be tested on real devices. Second, cut the seams that let three engineers work in parallel afterwards without touching the same files: the asset loader, the quality settings and the diagnostics move out of `src/main.js` into their own modules, and the test tooling stops assuming one fixed port and path.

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

### B1. State you will find
- `src/main.js` (about 650 dense lines): renderer, world, marbles, effects, skinned hands, input, state machine, camera, loop. It contains a `MOBILE` flag (coarse pointer and short side under 820 px), a hard-wired quality fallback in `frame()` (`qStep`: post-processing off, then pixel ratio 1, then 1024 shadows), post-processing on desktop only (`buildPost`), the asset loader (`FILES`, `loadAll`, the HDR sky decode) and the hand-mesh decoding (`b64arr` in `makeRig`).
- `src/head.html`: CSS, HUD, start card, menu, end cards, loading screen (`#load`, `#loadT`, `#loadB`). `src/audio.js`, `src/physics.js`.
- `build.py`: concatenates `head.html` + an import map + `main.js` into `site/index.html` (local three.js) and `dist/index.html` (CDN), and copies the other `src/*.js` beside them. `site/assets` and `site/three` are hand-made symlinks to `../shared/assets` and `../shared/three`.
- `tools/ux/harness.py` hard-codes `http://localhost:8770/index.html` and `/home/claude/marbles_src/...` paths, and in `patched=True` mode rewrites `site/index.html` by string replacement (`PATCH_FROM` / `PATCH_TO`) to add accessors to `window.__d`. `tools/ux/t_real.py`, `tests/browser_realtime.py` and `tools/qa/q_prod.py` also hard-code URLs. `tools/ux/base.py` and `tools/qa/qa_common.py` hard-code `sys.path` and the `shots/` path.
- Everything currently passes.
- `PLAN.md` and `briefs/` are untracked. Your first commit adds them unchanged: `t1-foundation: add plan and briefs`.

### B2. Files
You own (may create and edit): `src/main.js`, `src/head.html`, `src/quality.js` (new), `src/assets.js` (new), `src/diag.js` (new), `build.py`, `.gitignore`, `shared/assets/manifest.json` (new), `tools/assets/make_manifest.py` (new), `tools/ux/*.py`, `tools/qa/*.py` (including new `q_quality.py`), `tests/browser_realtime.py`, `tools/perf/**` (new), `perf/**` (new: measurements and reference pictures), `PLAN.md` and `briefs/**` (commit only, do not edit).
Read only: `src/physics.js`, `src/audio.js`, `tests/*.mjs`, `tests/run_all.sh`, `shared/assets/*` (the images and `hand.json`), `shared/three/**`, `/home/claude/design/**`.

### B3. Work, in this order

**Step 1. Make the tooling location-independent (before touching game code).**
- Every script under `tools/ux`, `tools/qa` and `tests/browser_realtime.py` takes its base URL from the environment variable `MARBLES_URL` (default `http://localhost:8770/`), and derives repository paths from its own file location instead of `/home/claude/marbles_src`. `q_prod.py` takes `MARBLES_URL` too.
- `harness.open_page` gains: `MARBLES_QUERY` (extra query string appended to every page load, for example `q=high`), and `MARBLES_BLOCK_EXTERNAL=1` (abort every request whose host is not the host of `MARBLES_URL`, and collect the attempted URLs in `pg.blocked` so a suite can fail on them).
- `build.py`: `python3 build.py [--out DIR]` produces a complete, servable dev build from a fresh checkout or worktree: it creates the `assets` link itself and links `three` to `<checkout>/shared/three` if that exists, otherwise to `/home/claude/marbles_src/shared/three`. Keep producing `dist/` as today for now (wave 2 replaces it).
- Prove it: build, serve `site/` on 8781, run the whole existing suite list with `MARBLES_URL=http://localhost:8781/` and confirm it passes exactly as before.

**Step 2. Record the baseline before changing the game.**
- `tools/perf/measure.py --out FILE [--tiers ...]`: for each viewport (1280x720 at device pixel ratio 1; 390x844 at ratio 3 with touch) and, once tiers exist, each tier forced with `?q=`, put the game in the canonical state (new two-player game, `aim` state, hands fully in, fixed seed, virtual clock), set `renderer.info.autoReset=false`, reset, render exactly one real frame with the scene visible, and record: draw calls, triangles, the drawing-buffer size and pixel ratio, shadow-map size, whether post-processing ran, `renderer.info.memory` (geometries, textures), the number of scene passes (see step 5), estimated GPU memory (see step 5) and, with the scene hidden, the JS milliseconds per frame over 600 stepped frames. It must work against today's build using only `__d.renderer`, `__d.scene`, `__d.sun` and `__d.post`, and use the richer `__d.diag.snapshot()` when present. Also record a second state: a full-power shot in flight (marbles moving).
- `tools/perf/shots.py --out DIR [--tiers ...]`: four deterministic pictures per tier with film grain forced to zero: (1) the start-card orbit view with the card hidden, 1280x720; (2) the aim view with both hands, 1280x720; (3) a close-up of the ring and marbles using the `window.__cam` override; (4) the aim view at 390x844. `tools/perf/compare.py A B` prints mean absolute difference and 99th-percentile difference per picture (0-255 scale) and writes side-by-side contact sheets.
- Run both on the untouched game and commit `perf/baseline.json` and `perf/shots/baseline/`. Also record the baseline download: every file requested on a cold load with its byte size, in `perf/baseline_download.json`.

**Step 3. Extract the modules (pure refactor, no behaviour change).**
- `src/assets.js` exports `loadAll({texSet, onProgress})`, returning the object `A` that `main.js` uses today, with these keys and nothing format-specific leaking out:
  - `dirtD, dirtN, dirtA, grassD, grassN, grassA, skinD, skinN, skinR`: `THREE.Texture` (main.js keeps setting wrap, anisotropy and colour space as now);
  - `sky`: the decoded equirectangular HDR `THREE.DataTexture` exactly as built today;
  - `hand`: `{count, position:Float32Array, normal:Float32Array, uv:Float32Array, skinIndex:Uint16Array, skinWeight:Float32Array, index:Uint32Array, joints:{name:[x,y,z]}, bones:[names]}`. The base64 decoding moves out of `makeRig` into the loader; `makeRig` consumes typed arrays;
  - `info`: `{texSet, files:[{key,url,bytes,width,height}], gpuBytes}` for the readout.
- The loader reads `assets/manifest.json`. You define the format and generate the first one with `tools/assets/make_manifest.py` for the existing files: `{version:1, sets:{full:{<key>:{url,bytes,width,height,v}}, half:{...}}, shared:{hand:{...}, sky:{format:"rgbe-split", m:{...}, e:{...}, width, height}}}`. For now `half` points at the same files as `full`. `v` is a short content hash that the loader appends as `?v=` to each URL. `texSet` is `"full"` or `"half"`.
- `onProgress(loadedBytes, totalBytes, phase)` with phases `"download"` and `"prepare"`. For now advance by each file's manifest byte size when that file completes (wave 2 makes it streamed). `main.js` only maps this to the bar width and the text (`Preparing the scene…` in the second phase).
- `src/quality.js` and `src/diag.js` as specified in steps 4 and 5. `main.js` keeps the scene and the game; it must read every tier-dependent value from the live settings object `Q`, never from `MOBILE` directly.
- Add to the `__d` object in `main.js` every accessor that `harness.py` currently patches in (`PATCH_TO`: `captured`, `RING`, `START`, `composer`, `pushK`, `usePost`, `qStep` or its replacement, `grassiness`, `syncMesh`, a setter for `cur`, and the rest), then make `patched=True` a no-op and delete the string patching. The debug object must work identically in any build, including a minified one, so tests can run against the release.
- After this step all suites must still pass and `compare.py` against the baseline pictures must show no meaningful difference (mean absolute difference at most 1.0, 99th percentile at most 8).

**Step 4. Quality settings (`src/quality.js`).**
- Exports: `TIERS` (frozen table), `Q` (the live resolved settings, mutated in place), `initQuality({store, phone, search})`, `setMode(mode)`, `onChange(fn)` (called with the list of changed keys), `governor` (`frame(rawSeconds, now)`, `reset()`), `describe()` (plain object for the readout). It imports nothing from `main.js` and nothing from three.js.
- Mode is one of `auto`, `low`, `medium`, `high`. Precedence at load: `?q=` (not stored) over the stored choice (`localStorage` key `marbles.v1`, field `q`) over `auto`.
- `Q` fields and tier values. Fields marked (wave 2) must exist in the table with these values, but in this task only the behaviour the game already has is implemented; `t3-render` implements the rest. Do not invent other fields.

| Field | Low | Medium | High | Implemented now |
|---|---|---|---|---|
| `pixelRatioCap` | 1.0 | 1.5 | 2.0 | yes |
| `post` (depth of field, bloom, grain, 4x MSAA target) | off | off | on | yes |
| `shadowSize` | 1024 | 2048 | 4096 | yes |
| `shadowSoft` | false | true | true | wave 2 (soft everywhere for now) |
| `grassBlades` | 2500 | 5000 | 9000 | yes (rebuild or `count`) |
| `grassCastsShadow` | false | false | true | yes |
| `glass` | `"envmap"` | `"refract-half"` | `"refract"` | wave 2 (always `"refract"` for now) |
| `sphereSegments` | `[32,20]` | `[40,28]` | `[56,40]` | wave 2 (always `[56,40]` for now) |
| `skinSheen` | false | true | true | wave 2 |
| `anisotropy` | 2 | 4 | max | yes |
| `texSet` | `"half"` | `"half"` on phones, else `"full"` | `"full"` | resolved once at page load; see below |

- Auto: starts at High on desktop-class devices and at Medium on phones (the existing `MOBILE` rule). The governor replaces `qStep`: after a 2.5 s warm-up, and again after the tab becomes visible, it looks at windows of 90 frames, ignoring any frame longer than 0.5 s; when the median frame interval of two consecutive windows exceeds 22 ms it steps one rung down this ladder: High, High without post-processing, Medium, Low, Low at 0.75 pixel ratio. It never steps up within a session. The rung reached is stored and is the starting rung on the next load in Auto; choosing Auto again in the menu clears it and starts from the device default. A manual mode switches the governor off. The governor must be robust to coarse timers (1 ms resolution) and to 120 Hz displays, and deterministic under the virtual clock.
- `texSet` is fixed for the lifetime of the page (resolved from the mode and device at load; the governor never changes it). If the user picks a mode whose texture set differs from the loaded one, everything else applies at once and the menu shows the note `Texture detail changes after a reload` with a `Reload now` button.
- `main.js` gets one `applyQuality(changedKeys)` function that applies changes live without a reload and without leaking GPU objects (dispose replaced render targets, shadow maps and geometries).
- Random numbers: `main.js` has one seeded stream (`rnd`) shared by world decoration and by game-visible choices. Give tier-dependent decoration (grass placement and anything else whose count depends on `Q`) its own seeded stream so that marble styles, orientations and everything else a player or a test can observe are identical in every tier.

**Step 5. Performance readout (`src/diag.js`).**
- A small DOM panel (no canvas, no library), created by `diag.js` itself together with its own scoped `<style>` element, so `head.html` needs no change for it. Inter, weights 400 and 500, tabular numerals, sentence case, readable over the scene, safe-area aware, never covering the HUD chips or the power gauge at 390x844 portrait, 844x390 landscape, 1280x720 and 2560x1440. It updates at most four times a second and costs nothing measurable when closed.
- Opened by `?stats=1`, by a `Performance readout` Off/On control in the menu (stored), and by a key not already used (taken: Escape, P, M, arrows, Space, Enter).
- Shows: frames per second (average over the last second), the slowest frame in the last 5 s in ms, 1% low, JS time per frame in ms (time spent in `frame()` excluding the GPU), mode and current rung (for example `Auto · medium`), drawing-buffer resolution and pixel ratio, draw calls and triangles for the last frame (all passes), scene passes for the last frame split into shadow, depth, refraction and main, shadow-map size, texture count and estimated GPU memory in MB, texture set, WebGL version and the GPU renderer string where the browser gives one, and how many times the governor stepped down. Derive passes from the live renderer and scene state (did the shadow map render this frame, is any visible material transmissive, did the depth-of-field pass run), not from the tier table. Estimated GPU memory: sum over textures of width x height x bytes per pixel x 4/3 when mipmapped, plus the shadow map and render targets you allocate; write the formula in a comment and in your report.
- A `Copy report` button puts a plain-text block (all of the above plus user agent, viewport, device pixel ratio and the last 10 s of frame-time percentiles) on the clipboard, with a selectable-text fallback when the clipboard API is unavailable. This is what the owner will send back from real devices.
- `diag.snapshot()` returns the same data as an object; expose `diag` and the quality module as `__d.diag` and `__d.q`.

**Step 6. Menu.** In `head.html` and `main.js`: a `Graphics` row with a segmented control `Auto`, `Low`, `Medium`, `High` (same component and styling as the existing sound and sensitivity controls), the `Performance readout` Off/On row, and the reload note. They must fit the menu card at 390x844, 844x390 and 1280x720 without scrolling the page or overflowing the card; adjust the existing small-height media queries if needed. Changing the mode while a shot is paused must not disturb the shot.

**Step 7. Tests.** New `tools/qa/q_quality.py`: each mode applies live and the readout reflects it; values in `Q` match the table; `?q=` overrides without being stored; the stored choice survives a reload; the governor steps down the ladder when frames are stepped at 40 ms and does not step at 16.7 ms or 8.3 ms; a manual mode stops it; ten round trips through all modes leave `renderer.info.memory` (geometries, textures) and `renderer.info.programs.length` no higher than after the first round trip; marble styles and positions after a fixed scripted shot are identical in all three tiers; the readout opens by all three routes, stays inside the viewport at the four sizes above, overlaps no HUD element, and its text obeys the interface rules (reuse the checks in `q_text.py`); `Copy report` produces the block; no console errors or warnings. Extend `q_text.py` so its font and case checks include the new menu rows and the readout.

### B4. Acceptance criteria
1. `sh tests/run_all.sh` passes with `src/physics.js` and `tests/*.mjs` untouched (`git diff --stat 8df8cb1 -- src/physics.js tests/*.mjs` is empty).
2. With the dev build served on 8781 and `MARBLES_URL` set, every existing suite passes: `browser_realtime.py`, `t_flow.py` at 1280x720 and 390x844, `t_real.py`, `t_misc.py`, `t_vis.py`, `q_games.py`, `q_edge.py`, `q_text.py`, `q_perf.py`. `grep -rn "8770\|/home/claude/marbles_src" tools tests` shows only the documented default URL.
3. `python3 build.py --out /tmp/t1_fresh` from a fresh `git worktree` of your final commit produces a build that serves and passes `t_flow.py 1280 720` (proves wave 2 can work in worktrees). Remove the worktree afterwards.
4. `q_quality.py` passes.
5. `perf/baseline.json`, `perf/baseline_download.json` and `perf/shots/baseline/` are committed and were produced from the untouched game (commit `8df8cb1`). `perf/t1.json` and `perf/shots/t1/` are produced from your final commit for all three tiers and both viewports.
6. High tier at your final commit versus baseline on desktop: pictures within mean absolute difference 1.0 and 99th percentile 8; draw calls and triangles equal to baseline (this task changes structure, not cost).
7. Phone default (Auto on a phone-sized touch viewport) equals today's phone behaviour or cheaper, never dearer: state the differences.
8. `q_perf.py` thresholds still hold; with the readout closed the JS time per frame is within 0.05 ms of baseline, with it open within 0.3 ms.
9. `src/main.js` contains no asset URL, no base64 decoding and no direct use of `MOBILE` outside the one place where it is computed and passed to `initQuality`.

### B5. Risks to manage
- The refactor of a dense file can silently change behaviour: do step 3 as a pure move, run the suites and the picture comparison, and commit before adding features.
- Changing the number of random draws shifts everything after it in the shared stream; that is why decoration gets its own stream. Verify marble styles are unchanged against the baseline pictures.
- Under software GL the real-clock suites (`t_real.py`, `q_prod.py`, `browser_realtime.py`) will drive the Auto governor to the bottom rung, as the old fallback did. That is expected; make sure nothing breaks when it happens mid-shot.
- Live tier switching can leak GPU memory or recompile every shader; the round-trip check in `q_quality.py` guards the first, and you should report the shader program count per tier.

### B6. In your report, additionally
The final manifest format, the exported API of `assets.js`, `quality.js` and `diag.js` (signatures), the GPU-memory formula, the baseline numbers table (both viewports, both states), and the suite run times you observed (so later engineers can plan their runs).
