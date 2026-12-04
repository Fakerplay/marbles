# Brief qa: independent test of the finished release

Final step, after wave 3. You change nothing in the repository: no game code, no tests, no build scripts, no report file. Your report is your final message. Pictures go under `/home/claude/marbles_src/shots/qa/` (git-ignored) and scratch files under `/tmp/qa/`. Ports 8790 (the release, served from an empty directory) and 8791 (anything else you need to serve). You did not build this; assume nothing works until you have seen it work.

Your goal: decide whether the release folder is fit to upload to the owner's domain, by testing it exactly as a static host would serve it, and report every defect by severity.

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


Notes on the shared rules for your role: rule 1 means you own only `shots/qa/**` and `/tmp/qa/**`; rule 7 means you do not edit a failing test, you report it; rule 8 does not apply, because you commit nothing. Section A5 is replaced by B3 below.

## B. Your task

### B1. What you are testing
- `/home/claude/marbles_src/release/` as left by `t5-compat`: `www/` (the site), `hosting/` (optional server samples), `README.md`, `CREDITS.md`, and `release/marbles-site.zip`. The wave-3 report (appended to this brief by the dispatcher if available) names the commit it was built from.
- The definition of done is PLAN.md section 1: download budgets, tier definitions and per-tier proxy limits, the browser support statement, the release layout.

### B2. Procedure
1. **Provenance.** `git status --short` is clean; `git log --oneline -15`; `src/physics.js` and `tests/*.mjs` are unchanged since `8df8cb1` (`git diff --stat 8df8cb1 -- src/physics.js tests`). Rebuild into a scratch location (`python3 build.py --release --out /tmp/qa/rebuild`) and compare with `release/` file by file (names and hashes); any difference means the delivered folder is stale: a blocker.
2. **Serve it the way a host would.** Unzip `release/marbles-site.zip` into a new empty directory `/tmp/qa/site` (test the zip, not the folder; then confirm the two are identical). Serve `/tmp/qa/site/www` with `python3 -m http.server 8790` from inside that directory. Nothing else may be reachable: no repository files, no `shared/three`, no symlinks out of the directory (`find /tmp/qa/site -type l` must be empty). Set `MARBLES_URL=http://localhost:8790/` and `MARBLES_BLOCK_EXTERNAL=1` for everything below, so every request to any other origin is aborted and recorded. Any attempted external request is a blocker. Repeat the smoke test (`q_release.py`) with the site copied into a sub-folder (`http://localhost:8791/some/dir/`).
3. **Static inspection of the folder.** Layout matches PLAN.md; `grep` the HTML and JS for `http://` and `https://` and classify every hit (licence text and optional metadata are fine, anything fetched is not); no source maps, test files, `node_modules`, original uncompressed assets or absolute local paths; every file listed in `assets/manifest.json` exists with the stated byte size, and every file in `assets/` is listed; fonts are Inter 400 and 500 only; `CREDITS` names three.js, Inter, the Poly Haven assets and the MakeHuman mesh with licences; the README is accurate (follow it literally as if you were the owner and note every step that is wrong or unclear); `hosting/` samples are consistent with the caching model in the README; page title, description, Open Graph and Twitter tags, icons and `social.jpg` are present and the image is a real picture of the game at 1200x630.
4. **Every existing suite against the release.** `sh tests/run_all.sh`; then with the environment above: `tests/browser_realtime.py`, `tools/ux/t_flow.py 1280 720`, `tools/ux/t_flow.py 390 844`, `tools/ux/t_real.py`, `tools/ux/t_misc.py`, `tools/ux/t_vis.py`, `tools/qa/q_games.py`, `q_edge.py`, `q_text.py`, `q_perf.py`, `q_quality.py`, `q_load.py`, `q_release.py`, `q_compat.py`. Record the final line and failure count of each, and the wall time. Read the test scripts enough to confirm they still assert what their names claim (compare with `git show 8df8cb1:<path>` for the suites that existed before): a check that was weakened or removed without being declared in a task report is a major defect.
5. **Budgets, measured by you.** With `tools/net/netload.py` against 8790, cold cache, for `?q=low`, `?q=medium` on a phone viewport, `?q=medium` on desktop, `?q=high` and plain Auto on phone and desktop: the list of files and bytes, the total against the limits (2.4 MB with the half set, 4.6 MB with the full set; bundle at most 850 KB and 240 KB gzipped; `index.html` at most 40 KB; fonts at most 60 KB; `www` at most 7 MB), and at 4 Mbit/s with 100 ms latency: first paint of the loading screen (at most 1.5 s), last asset byte (at most 7 s half, 12 s full), start card visible (report only: it includes shader compilation on software GL). Check the loading bar yourself under throttling: monotonic, tracks the bytes, not full before the last byte, then the preparing text.
6. **Tier behaviour by the proxies.** With `tools/perf/measure.py` against 8790 and by reading `__d.diag.snapshot()` and the live renderer state yourself (do not trust the tier table): for Low, Medium and High at 1280x720 (ratio 1) and 390x844 (ratio 3), in the three states (idle aim, aiming, shot in flight): scene passes, triangles and draw calls per frame, pixel ratio and drawing-buffer size, shadow-map size and whether it re-rendered, the refraction buffer and its size, post-processing, grass count, sphere segments, texture set and count, estimated GPU memory. Compare each with the limits in PLAN.md section 1 and with `perf/baseline.json`. Then: Auto picks High on desktop and Medium on a phone viewport; the governor walks down the ladder under 40 ms stepped frames and stays put at 16.7 ms and 8.3 ms; a manual choice persists across a reload and stops the governor; `?q=` overrides without persisting; ten round trips through the modes leak nothing (`renderer.info.memory`, program count); a fixed scripted shot ends with identical marble positions in all three tiers and at 60, 120 and 144 Hz stepping within the physics tests' tolerance.
7. **The interface at four sizes**: 390x844 (phone portrait, touch, ratio 3), 844x390 (phone landscape, touch, ratio 3), 1366x768 (laptop) and 2560x1440 (large desktop). For each, with pictures saved to `shots/qa/`: loading screen, start card, how-to card, HUD while aiming with the power gauge showing, a capture callout, the menu with the graphics and readout rows, the readout open during play, the end card (solo and two players), the failure card (WebGL 2 disabled by an init script). Check: nothing clipped, overlapping or off-screen; the readout never covers the score chips, the gauge or the coach text; touch targets at least 44 px on the touch sizes; text is Inter at weights 400 and 500 only (computed styles, and confirm the font file actually loaded rather than a fallback), sentence case, no emoji, no serif; reduced-motion mode still works; keyboard-only play works on the desktop sizes.
8. **Look.** `tools/perf/shots.py` on the release for all tiers; compare High with `perf/shots/baseline/` (mean absolute difference at most 3.0, 99th percentile at most 20 per picture) and look at the contact sheets yourself: High must read as the same game as before; Medium and Low must be coherent (glass still reads as glass, shadows present, no missing ground, grass or hands, no seams in the sky, no flicker across ten consecutive frames).
9. **Robustness.** Play three complete games through the harness on the release (solo and two players) with the invariant checks from `qa_common.py`; block one asset file and confirm the error message; throttle to 400 kbit/s and confirm the page stays responsive and the bar honest; reload in the middle of a shot; background the tab for a minute during a shot (emulate with page visibility) and return; resize continuously during a shot; clear storage and deny storage (make `localStorage` throw) and confirm the game still starts.
10. **Other engines.** If Firefox or WebKit are installed for Playwright (`t5-compat` says), run `q_compat.py` in them against 8790 yourself. Otherwise review `docs/browser_review.md` for gaps and state that real-device testing by the owner is still required before the support statement can be called verified.

### B3. Your report (the final message, not a file)
1. Verdict in one line: ready to upload, ready with listed caveats, or not ready.
2. What was tested (commit, zip hash, how it was served) and what could not be tested here (real GPUs, real phones, Safari on iOS; frame rates).
3. Budget table: limit, measured, pass or fail, for every number in PLAN.md section 1.
4. Tier table: per tier and viewport, the proxies measured against the limits.
5. Suite table: suite, checks passed and failed, wall time.
6. Defects, each with an id, severity, where, how to reproduce (command or steps), expected and actual, evidence (picture path or output), and the task that most likely owns it. Severities: **Blocker** (cannot ship: breaks loading or play, external request, stale or incomplete release, physics changed, a budget missed by more than 15%); **Major** (ships badly: a tier does not do what it claims, a budget missed by up to 15%, layout broken at one of the four sizes, text rule broken, a weakened test); **Minor** (cosmetic or documentation); **Note** (observation or suggestion, including anything that only a real device can settle).
7. The pictures you took, by path.

### B4. Acceptance criteria for your own work
Every step of B2 has a recorded result (pass, fail or could not run, with the reason); every number in the report comes from a command you ran against port 8790 and the report says which; the report separates what was run from what was only read; nothing in the repository changed (`git status --short` is as you found it).

## Director notes (written after wave 2; these override section B wherever they differ)

### What changed since this brief was written
- The release is at `/home/claude/marbles_src/release/` (`www/`, `hosting/`, `README.md`, `CREDITS.md`, `marbles-site.zip`), built by `python3 build.py --release [--out DIR]`. `python3 tools/build/check_release.py DIR --final` checks sizes, external URLs, the manifest and the zip.
- One cold load requests: `index.html`, `app.<hash>.js`, `assets/manifest.json`, two fonts, the favicon, and 12 asset files of exactly one texture set: nine WebP textures, the sky base (WebP) and its gain map (PNG), and `hand.bin`. Sets live in `assets/full/` and `assets/half/`.
- `tools/qa/q_release.py` replaces `q_prod.py`. `tools/net/netload.py --url URL [--q MODE] [--phone] [--only slow|fast]` measures bytes and throttled timings. `tools/assets/check_assets.py` checks the asset budgets in the repository (normal-map angles are reported, not enforced: ruling below). `tools/qa/q_compat.py` checks the WebGL 2 failure card. `tools/perf/shots.py --out DIR --tiers high` and `tools/perf/compare.py A B --max-mean 3 --max-p99 20`; references: `perf/shots/baseline/default` for pictures 1 to 3, `perf/shots/t2/ref_a3407af/high` for picture 4 (phone defaults and marble patterns changed on purpose in wave 1).
- `q_edge.py` needs the physics module as a separate file; wave 3 supplies it to the page from the repository through a test-side route. If that suite cannot load `physics.js` against the release, that is a defect in the test tooling, not in the release.
- Run one browser job at a time. Two cores and software rendering: parallel runs crash.

### Decisions already taken (report as a Note at most, not as a defect)
- Ground normal maps differ from their sources by 4 to 9 degrees on average; accepted, judged on pictures.
- High chosen by hand on a phone-sized screen exceeds the phone memory row; Auto never selects it. Phones get a 2048 shadow map on High if wave 3 had time; check which.
- Low looks simpler by design: approximated glass, hard-edged shadows, no shadow on the hands. A thin blue arc on the shooter's lower rim on Low is a known Minor.
- Items wave 3 lists as dropped or not verified (other browser engines, `docs/` documents, 120 Hz check, context loss, touch targets under 44 px, the 30 frames-per-second governor case) are known; confirm the README does not claim otherwise, and do not spend time re-finding them.

### Order of work if time is short (about 60 minutes)
1. B2 steps 1 and 2: provenance, rebuild and compare, unzip into an empty directory, serve, external requests blocked, `q_release` from the root and from a sub-folder.
2. Step 3 (static inspection, README followed literally, the browser statement says only what was verified) and step 5 (budgets with `netload.py --only slow` for `--q high` and `--q low --phone`).
3. Step 4, serially: `tests/run_all.sh`, `q_compat`, `t_flow` at both sizes, `q_quality`, `q_load`, `q_text`, `q_games`, `q_edge`, `q_perf`. Then `t_misc`, `t_vis`, `t_real`, `browser_realtime` if time allows; name any that did not run.
4. Step 6 by reading `__d.diag.snapshot()` per tier at the two viewports in the aim state, and step 8 for High only.
5. Step 7 pictures at the four sizes for the start card, the menu, play with the readout open, and the failure card.
6. Steps 9 and 10 only if everything above is done.


---

## Appendix (added by the dispatcher after t5-compat)

- **Release under test:** `/home/claude/marbles_src/release/marbles-site.zip`, 4,210,870 B, sha256 `300521863f2ee390ece31446ff9795901ebb4f77c8ed3d4c9e0e96c94e17aa64`, built from commit `21b7de1` with `python3 build.py --release`. Bundle `www/app.4d67c61c.js` (777,198 B). Check the hash before testing.
- **Browser matrix as tested by t5:** Chromium (Playwright), headless, SwiftShader, 2 cores: everything. Firefox, WebKit/Safari, any real graphics chip, any real phone: nothing ran. The release README must say exactly this; check that it does.
- **What t5 ran on the final bundle:** q_release (16), q_compat (29), q_quality (123), q_text (20), check_release --final (22), High pictures against baseline (mean 1.37 to 2.03, limits 3.0 / 20), netload at 4 Mbit/s (full 4,016,869 B, 8.6 s; half on phone 1,812,806 B, 4.2 s). **Ran only on an earlier bundle that differs by 6 lines of src/diag.js:** t_flow at both viewports, q_load, q_games, q_edge, q_perf (build A); browser_realtime, t_misc, t_vis, t_real (build B). These are your first priority to re-run on the final zip.
- **Not done by t5:** the site in a sub-folder on the final build; measure.py per tier on the final build; pictures of Low and Medium on the final build; q_release after the last rebuild (replaced by a byte-for-byte comparison).
- **Checks t5 changed (judge whether each is a legitimate change or a weakened check):** check_release.py and q_release.py now expect two script tags (module bundle plus an inline nomodule fallback); q_text.py allows Chrome, Safari, Firefox, Edge mid-sentence; q_edge.py routes the replay module to src/physics.js and uses `__d.body` / `__d.launchShot`; q_quality.py waits for the game's first toast before its overlap check; check_assets.py reports ground normals without failing (Director ruling).
- **Fixes t5 made to the game:** the readout's report box now closes and gives up keyboard focus (src/diag.js); WebGL 2 failure card (src/compat.js, head.html, guard in main.js); esbuild target es2022.
- **Machine limits:** two cores, software rendering. Run ONE browser job at a time; parallel runs crash. Usage is tight: about 45 minutes, priorities in the order above, then your own exploratory play of the unpacked zip with other origins blocked. Report anything you could not reach as not verified.
