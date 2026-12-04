# Brief t5-compat: integration, cross-browser readiness, failure screen and the final release

Wave 3. You work alone, directly in `/home/claude/marbles_src` on branch `master`, after the three wave-2 branches have been merged. Ports 8785 (dev build) and 8787 (release build).

Your goal: make the merged game correct as a whole, make it ready for Safari (macOS and iOS) and Firefox as well as Chromium, give browsers without WebGL 2 a clean failure screen, and produce the final release folder and zip that QA will test. If the dispatcher appended a "Director notes" section to this brief, fix those items first.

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
- Wave 1 (`t1-foundation`): `src/quality.js` (tiers, Auto governor), `src/diag.js` (performance readout), `src/assets.js` (loader), menu controls for graphics and the readout, location-independent test tooling, `tools/perf/` and baselines in `perf/`.
- Wave 2: `t2-assets` (WebP textures in two sets, gain-map sky, binary hand mesh, streamed loading progress, `tools/assets/`, `tools/qa/q_load.py`), `t3-render` (tier differences: glass modes, shadows, grass, ground, sphere detail; `tools/qa/q_quality.py` extended), `t4-release` (`python3 build.py --release`, esbuild bundle, self-hosted Inter, metadata and icons, `static/`, `tools/qa/q_release.py`, `tools/net/netload.py`, `tools/build/check_release.py`).
- Each was verified on its own branch. Nobody has yet verified them together, and only Chromium (on software GL) has ever run the game.

### B2. Files
You own everything in the repository except: `src/physics.js`, `tests/*.mjs`, `tests/run_all.sh`, `assets_src/**` and the generated asset files under `shared/assets/**` (regenerate them only through `tools/assets/build_assets.py` if you must, and say so). New files you are expected to add: `src/compat.js`, `tools/qa/q_compat.py`, `docs/browser_review.md`, `docs/device_test_guide.md`, `perf/final*.json`, `perf/shots/final/**`.

### B3. Work
1. **Integrate.** Confirm `master` contains the three merges. Build the dev build, serve on 8785, run every suite in section A4 plus `q_load.py`; build the release, serve a copy from an empty directory on 8787, run `q_release.py` and the suites against it. Fix what the combination broke (typical: asset changes versus render changes in the ground and sky, bundling versus dynamic code paths, readout fields after the render work, the loading text and bar). Run `tools/perf/measure.py` and `tools/perf/shots.py` on the integrated build for all tiers and both viewports; compare with `perf/baseline.json` and each task's numbers.
2. **Failure screen.** `src/compat.js` plus markup and CSS in `head.html`: before any renderer is created, test for WebGL 2 (`canvas.getContext('webgl2')`), and show a static card instead of the loading screen when it is missing or when creating the renderer throws: heading `This browser can't run Marbles`, body `Marbles needs WebGL 2, which this browser or device doesn't provide. Try the current version of Chrome, Safari, Firefox or Edge, or switch on hardware acceleration in your browser settings.` Same card for browsers too old for ES modules (a `nomodule` script). Also handle: the context being lost and not restored within a few seconds (a card with a `Reload` button rather than a frozen picture), and features that are optional (half-float colour buffers missing: fall back to no post-processing and an 8-bit path instead of failing). The card obeys the interface text rules and fits all four viewport sizes. No game code may run after the failure card is shown.
3. **Other engines.** Try once to install Firefox and WebKit for Playwright (`python3 -m playwright install firefox webkit`; system libraries may be missing, do not spend more than a few minutes). For each engine that installs, run a smoke flow through `tools/qa/q_compat.py`: load, start card, solo game, one shot resolved, menu, each graphics mode, readout open, no errors; at 1280x720 and 390x844. WebKit on Linux is not Safari on an iPhone, and software rendering may refuse WebGL 2 there; record exactly what ran. `q_compat.py` must also run the failure-screen checks in Chromium by disabling WebGL 2 (for example overriding `HTMLCanvasElement.prototype.getContext` in an init script).
4. **Code-level review** for what cannot be run here, written up in `docs/browser_review.md` as a table: item, where in the code, risk, what you changed or why it is fine. Cover at least:
   - Safari and iOS: `-webkit-backdrop-filter` prefixes; viewport height (`100vh` versus `dvh`, the collapsing toolbar), safe-area insets in portrait and landscape, rotation and `visualViewport` resizes; `touch-action`, double-tap zoom, pull-to-refresh and overscroll, long-press callouts and text selection, pointer capture; audio unlock on the first gesture, `webkitAudioContext`, the context being suspended when the page is hidden or the device locked, the silent switch; `navigator.vibrate` missing; `localStorage` throwing in private mode; canvas size and memory limits (cap the drawing buffer; iOS reloads pages that use too much memory, which is why phones get the half texture set); WebGL 2 details: multisampled half-float render targets, `EXT_color_buffer_half_float` and `EXT_color_buffer_float` availability, linear filtering of half-float textures, maximum texture size and anisotropy; context loss when the tab is backgrounded; `fetch` body streaming and the fallback when a response has no readable stream; WebP decoding and the canvas read-back used for the sky (colour management, premultiplication); the clipboard API needing HTTPS and a user gesture.
   - Firefox: the renderer string (`WEBGL_debug_renderer_info` is deprecated there; use `gl.getParameter(gl.RENDERER)` first), timer precision of 1 ms or coarser and its effect on the governor and the readout, `backdrop-filter` support, pointer capture, software fallback (`failIfMajorPerformanceCaveat` is not to be set), performance of the canvas read-back.
   - All: displays faster than 60 Hz (the game must play at the same speed at 120 Hz and 144 Hz: confirm how `frame()` clamps and steps time, with a virtual-clock test at 8.33 ms and 6.94 ms steps comparing rest positions and shot duration against 16.67 ms within the tolerance `tests/framerate.mjs` already accepts), tab hidden and shown (no time jump, governor reset), window resize and device-pixel-ratio change when a window moves between monitors, keyboard-only play, `prefers-reduced-motion`.
   Fix what you find in the files you own. Keep fixes minimal and local.
5. **Layout pass** at 390x844 (phone portrait), 844x390 (phone landscape), 1366x768 (laptop) and 2560x1440 (large desktop), in Chromium and any other engine you got running: HUD, start card, menu with the new rows, how-to card, end cards, readout, failure card, loading screen. Nothing clipped, overlapping or scrolled off; touch targets at least 44 px; text rules hold. Fix what is yours.
6. **Final release.** From a clean tree at your final commit: `python3 build.py --release`, `python3 tools/build/check_release.py release`, then copy `release/www` to an empty directory, serve it on 8787 and run `q_release.py`, `q_load.py`, `q_quality.py`, `q_compat.py`, `netload.py` for `?q=low`, `?q=medium` (phone and desktop) and `?q=high`, and the suites of section A4. Record everything in `perf/final.json` and `perf/final_download.json`. Leave `release/` and `release/marbles-site.zip` in place for QA and state the commit they were built from.
7. **Device test guide.** `docs/device_test_guide.md`, one page for the owner, also linked from the release README: which devices and browsers to try first, how to open the readout, the three-minute routine (load, start card, a solo game of five shots, switch through the graphics modes, rotate the phone, background and return), and what to send back (`Copy report` text per device and mode, plus anything that looked wrong). State plainly that frame rates have not been measured on real hardware yet and that the Auto thresholds are provisional until those reports come in.

### B4. Acceptance criteria
1. Every suite passes against the integrated dev build and against the final release served from an empty directory: `tests/run_all.sh`, `browser_realtime.py`, `t_flow.py` at both sizes, `t_real.py`, `t_misc.py`, `t_vis.py`, `q_games.py`, `q_edge.py`, `q_text.py`, `q_perf.py`, `q_quality.py`, `q_load.py`, `q_release.py`, `q_compat.py`.
2. Whole-effort budgets from PLAN.md section 1 hold on the final release, measured by `netload.py` and `measure.py`: first-load bytes at most 2.4 MB with the half set and 4.6 MB with the full set; the per-tier proxy table; `release/www` at most 7 MB. Any miss is listed with its size and cause.
3. With WebGL 2 disabled, the failure card appears, no script error is thrown, no asset is downloaded beyond the page, its script and the font, and the text is exactly as specified.
4. `docs/browser_review.md` covers every item in step 4 with a location and an outcome; items you could not verify by running are marked as reviewed in code only.
5. Firefox and WebKit: either `q_compat.py` passes in them, or the report states precisely why they could not be run here.
6. The 120 Hz and 144 Hz virtual-clock check passes.
7. High tier pictures versus `perf/shots/baseline/` (the original game): mean absolute difference at most 3.0 and 99th percentile at most 20 per picture; contact sheets for all tiers in `perf/shots/final/`.
8. `src/physics.js` and `tests/*.mjs` unchanged since commit `8df8cb1`. Working tree clean at the end; `git status --short` is empty apart from ignored build output.

### B5. Risks to manage
- The temptation to fix integration problems by loosening a budget or a test. Do not; report the miss.
- Engine installs can stall on missing system libraries. Time-box them and fall back to the code review.
- Late changes to `main.js` after `t3-render` measured its numbers: re-measure after every change that touches rendering.
- The release must be rebuilt after your last commit; a stale `release/` is the easiest way to fail QA.

### B6. In your report, additionally
The integration defects found and fixed (with the task that introduced each), the final budget table against PLAN.md, the browser matrix (engine, version, what ran, result), the list of code-review findings by severity, and the exact commit and command that produced `release/`.
