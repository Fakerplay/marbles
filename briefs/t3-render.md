# Brief t3-render: cheaper rendering per quality tier

Wave 2. You work in your own git worktree `/home/claude/wt/t3-render` on branch `t3-render`, in parallel with `t2-assets` and `t4-release`. Port 8783.

Your goal: make each frame cheaper, most of all on phones, by giving the Low, Medium and High tiers real differences in what is rendered, while High keeps today's look. You cannot measure frame rates here; you are judged on scene passes, triangles, draw calls, buffer sizes and estimated GPU memory per tier, and on pictures.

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
- `src/quality.js` holds the tier table `TIERS`, the live settings `Q`, the Auto governor and persistence. `src/diag.js` is the performance readout. `src/main.js` reads every tier-dependent value from `Q` and has one `applyQuality(changedKeys)` function for live changes. `tools/perf/measure.py`, `tools/perf/shots.py`, `tools/perf/compare.py` and `tools/qa/q_quality.py` exist; `perf/baseline.json`, `perf/t1.json` and reference pictures in `perf/shots/` exist. Read the wave-1 report excerpt appended to this brief for exact signatures.
- What a frame costs today on High at the canonical state (new two-player game, aim state, hands in). These are the Director's estimates from the code; `perf/baseline.json` has the measured values and wins:
  - Four traversals of the scene: the shadow map (4096², soft), the depth pass of the depth-of-field effect, three.js's transmission pass for the refracting glass (the whole opaque scene rendered again into a full-resolution, 4x multisampled, mipmapped half-float buffer), and the main pass into a 4x multisampled half-float target, followed by bloom, output and grain passes.
  - About 470,000 triangles per traversal: the ground is a flat plane of 330x330 segments (217,800 triangles) that exists only to carry three per-vertex blend values; 9,000 grass blades of 10 triangles; 14 marbles of two 56x40 spheres each (about 122,000 triangles); two skinned arms of 16,840 triangles each; the sky dome.
  - Shadows re-render every frame even when nothing that casts a shadow has moved. The grass casts shadows.
- Fields of `Q` that wave 1 declared but did not implement (they currently behave as High everywhere): `glass` (`"envmap"`, `"refract-half"`, `"refract"`), `sphereSegments`, `shadowSoft`, `skinSheen`.

### B2. Files
You own: `src/main.js`, `src/quality.js`, `src/diag.js`, `tools/perf/**`, `tools/qa/q_quality.py`, `perf/t3*.json`, `perf/shots/t3/**`.
Read only: everything else, in particular `src/assets.js`, `shared/assets/**`, `src/head.html`, `src/audio.js`, `src/physics.js`, `build.py`, `tools/ux/**`, the other `tools/qa/*.py`. The object `A` returned by the loader keeps its keys and types; `t2-assets` is changing the files behind it at the same time. Do not depend on file names, formats or image sizes. If you need a UI change in `head.html`, request it in your report instead.

### B3. Target tiers (the definition of done for this task)

| | Low | Medium | High |
|---|---|---|---|
| Meant for | older or budget phones, weak integrated graphics | recent phones and tablets, ordinary laptops | desktops and laptops with a capable GPU |
| Pixel ratio cap | 1.0 | 1.5 | 2.0 |
| Post-processing | none | none | depth of field, bloom, grain |
| Glass | environment-mapped approximation, no extra scene pass | true refraction through a buffer of at most half the linear size, or the approximation if that proves infeasible | true refraction, as today |
| Shadows | 1024, hard-edged filter | 2048, soft | 4096, soft |
| Shadow updates | only on frames where a caster moved (all tiers) | | |
| Grass | about 2,500 blades, 3 segments, no shadow casting | about 5,000 blades, 3 segments, no shadow casting | 9,000 blades, 5 segments, casts shadows (as today) |
| Ground mesh | at most 2,000 triangles in every tier (20,000 is the hard limit) | | |
| Marble spheres | 32x20 | 40x28 | 56x40 |
| Skin | standard material, no sheen | as today | as today |
| Scene passes per frame, at most | 2 | 3 | 4 |
| Triangles per frame, all passes, at most | 160,000 | 330,000 | 950,000 |
| Draw calls per frame, relative to the High baseline B in `perf/baseline.json` | 0.5 B | 0.7 B | B |
| Estimated GPU memory (textures + shadow map + render targets) relative to baseline | 25% | 35% on phones, 70% on desktop | 85% |

Texture-set sizes are `t2-assets`'s job; for the memory row, report your part (shadow map and render targets) separately from textures so the Director can add the two.

### B4. Work
1. **Ground.** Replace the dense plane by a coarse one. The three per-vertex values (grass blend, tint noise, distance fade) become either a small mask texture generated at start-up from the same functions (`grassiness`, the tint noise, the distance formula) or a much coarser vertex grid where the functions are smooth enough; `grassiness` itself must keep returning the same values because the physics hook `hooks.inGrass` and the grass placement use it. All tiers. The dirt-to-grass edge must look the same as today.
2. **Shadows.** Render the shadow map only when something that casts a shadow moved since the last update (marbles in motion or flying to the tray, hand or finger pose changing, objects added or removed, tier change), using `shadowMap.autoUpdate=false` and `needsUpdate`. Size and filter per tier, switching live. Grass casts shadows on High only; make sure the grass still receives them. Check that the shadow never lags visibly behind a moving marble or the hand.
3. **Glass.** Implement the three `Q.glass` modes on the marble shell material:
   - `"refract"`: today's `MeshPhysicalMaterial` transmission.
   - `"envmap"`: no transmission pass at all. The painted core or the cat's-eye vanes stay visible through a transparent shell that reflects the sky with a Fresnel falloff and keeps the bright sun glint; the core should read as magnified, as it does through real glass (scaling the core up slightly is acceptable); the existing caustic spot and shadow stay. For the clear cat's-eye styles, a refracted lookup into the environment, tinted toward the ground colour, is the suggested way to keep them looking like glass rather than like bubbles. It must look like a glass marble at phone size; it need not match High in a close-up.
   - `"refract-half"`: try, in this order, and stop at the first that works without artefacts: (a) make three.js allocate its transmission buffer at half the linear size, for example by having `renderer.getDrawingBufferSize` report a scaled size only while the main scene is being rendered (r160 sizes the buffer from that call and samples it by screen position; there is no built-in resolution scale in r160; read `renderTransmissionPass` in `shared/three/build/three.module.js` before relying on this); (b) use the `"envmap"` approximation for Medium as well. Do not upgrade three.js and do not edit files under `shared/three`. Say which you shipped.
   Switching modes live must not leak materials or programs.
4. **Marble and grass detail.** Sphere segment counts per tier (rebuild the shared geometry on change and dispose the old one). Grass blade count and segments per tier with its own seeded random stream (wave 1 set this up), so the same blades exist in every tier where counts allow and game-visible randomness is unaffected.
5. **Skin** per `Q.skinSheen`. Anything else you find that is costly and invisible, for example the three chalk textures at 1024² or anisotropy 8 on small canvases, may be reduced on Low; list it.
6. **Shader compile hitch.** Use `renderer.compileAsync` (available in r160) in the loader's `"prepare"` phase and after a tier change where it helps, so the first frame and the first shot do not stall while shaders compile. Keep the context-loss handler working.
7. **Governor.** Finalise the Auto ladder in `quality.js` now that the rungs differ: High, High without post-processing, Medium, Low, Low at 0.75 pixel ratio. Keep the rule that it never steps up within a session and never changes the texture set.
8. **Readout.** `diag.js` must report the passes that actually ran in the last frame (shadow rendered or skipped, refraction pass and its buffer size, depth pass, main), and the glass mode. Extend `tools/perf/measure.py` to record these and a third state: idle aim with nothing moving (where the shadow pass should be skipped).
9. **Tests.** Extend `q_quality.py`: per tier, the live values in the renderer and scene match the table (pixel ratio, shadow size and filter, grass count, sphere segments, glass mode, post); the shadow map is not re-rendered across 60 idle frames and is re-rendered during a shot; ten round trips through all modes do not grow `renderer.info.memory` or the program count; switching tier in the middle of a shot does not change where the marbles come to rest; no console errors or warnings in any tier.

### B5. Acceptance criteria
1. `perf/t3.json` (from `measure.py`, both viewports, three tiers, three states) meets every numeric row of the table in B3. Where a number misses by less than 15%, say why; more than that is not met.
2. High versus `perf/shots/t1/` High: mean absolute difference at most 2.0 and 99th percentile at most 16 per picture (grain off). Provide contact sheets of Low, Medium and High side by side for the four canonical pictures on both viewports in `perf/shots/t3/`, and point out every visible difference yourself.
3. Idle aim state: shadow pass skipped in every tier (scene passes: Low 1, Medium 2, High 3).
4. Low renders no transmission pass (`renderer.info` triangles and the readout agree) and allocates no render target other than the shadow map.
5. Every suite in section A4 passes against your build on 8783, including the extended `q_quality.py`; `q_perf.py` thresholds hold in every tier (run it with `MARBLES_QUERY=q=low`, `q=medium`, `q=high`).
6. `sh tests/run_all.sh` passes; `src/physics.js` untouched; marble styles and rest positions for a fixed scripted shot are identical across tiers (check in `q_quality.py`).
7. Your branch touches only your files (`git diff --stat master...t3-render` lists nothing else).

### B6. Risks to manage
- The transmission-buffer trick depends on three.js internals; verify with the readout that the buffer really is smaller and that refraction still lines up with the scene behind the marble. If in doubt, ship (b).
- Skipping shadow updates can leave stale shadows after an object is removed, after a tier change or after context restore; force an update on those events.
- The glass approximation is the most visible change on phones. Compare at 390x844 in the aim view, where marbles are small, and in the close-up.
- Replacing the ground mesh changes how the blend is interpolated; a mask texture needs enough resolution at the dirt edge near the player (the play patch is about 160 by 245 units inside a 2,600-unit plane), or a non-uniform mapping.
- Do not let decoration changes consume the game's random stream.

### B7. In your report, additionally
A before/after table per tier and viewport (passes, triangles, draw calls, shadow size, buffers and their sizes, estimated memory split into textures and your part, JS ms per frame), which glass variant Medium uses and why, and the list of every visual difference between tiers.


---

## Appendix (added by the dispatcher after wave 1): read /home/claude/marbles_src/briefs/t1-interfaces.md before starting. It gives the exact module signatures, manifest format, tool commands, baseline numbers and what t1 left unverified.
