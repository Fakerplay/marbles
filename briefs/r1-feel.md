# r1-feel: real-time speed, cheaper High, glassy Medium, calm Auto

You are an engineer on "Marbles", a first-person marble ring game in three.js r160 shipped as a static site. Read `PLAN2.md` sections 2, 3.1 to 3.3, 5, 6 and 7 first (ten minutes at most), then the parts of `briefs/t1-interfaces.md` on tooling, `quality.js`, `diag.js` and the `main.js` hooks. Budget: 60 minutes. Stop at the budget and report.

## Setup
- `git -C /home/claude/marbles_src worktree add /home/claude/wt2/r1-feel -b r1-feel`, work only there. Link `node_modules` from the main checkout (see how `/home/claude/wt/t3-render` was set up). Do not run `npm ci` or `npm install`.
- You own `src/main.js`, `src/quality.js`, `src/diag.js`, `tools/qa/q_timing.py` (new), `tools/qa/q_quality.py`, `q_edge.py`, `q_look.py`, `q_governor.mjs`, `tools/perf/*`, `perf/r2/*`. Do not touch `src/head.html`, `build.py`, `package.json`, `static/`, `src/physics.js`, `tests/*.mjs` or anything named `net`.
- Ports 8801 to 8804. Dev build: `python3 build.py --out DIR`; every tool takes `MARBLES_URL`. Start the server in the same command as the tool that uses it.
- You are the only task allowed to start a browser in this wave. One browser job at a time. Software rendering, two cores: a frame at 2268x1131 takes seconds; use few frames.
- For "old" numbers, build `6095035` into a second directory (`git worktree add /home/claude/wt2/r1-old 6095035`) and serve it on another of your ports.

## The user's reports you are fixing
"Stutter or low frame rate". "Marbles look pale, not glassy" (on Medium, where Auto had landed). "Physics seems off, it randomly speeds up after release, even the impact it suddenly speeds up". Device: Mac, Chrome, Apple GPU, 120 Hz, device pixel ratio 2, window 1512x754. High ran at 33.4 ms median with frames to 325 ms; with post-processing off it ran at 16.7 ms; Medium at 8.3 ms.

## Must do, in this order

### 1. Real-time speed (about 10 minutes)
Hypothesis to verify first: the loop (`frame`, LOOP section of `main.js`) does `rdt=Math.min(1/30,raw)`, so any frame over 33 ms loses game time; and `fx.slowT` scales time to 0.22 after a hard hit.
1. Write `tools/qa/q_timing.py` (virtual clock from `tools/ux/harness.py`; fixed rack through `__rack` in `tools/perf/perf_common.py`; a fixed yaw and power that give a hard hit). Run it on the old build and keep the numbers: they are the proof.
2. `const MAX_FRAME=.1`; `rdt=paused?0:Math.min(MAX_FRAME,raw)`; `dt=rdt`. Use the same clamp for the wind clock, the camera smoothing on the start card and the focus smoothing. Do not touch `physics.js`: `stepFrame` already accepts up to 0.1 s.
3. Remove the slow motion completely: `fx.slowT`, `fx.slowUsed`, `ts`, the line in `fx.hit`, the resets in `launch` and `fx.clear`; `sfx.frame(…,1)`. Keep dust, sound and the camera push.
4. Look for any other time-scale change between `shoot()` and rest (the `snap` state, `launch`, the camera, timers). Report what you find even if nothing.
5. Rewrite, do not delete, the checks that name slow motion: `q_edge.py` (paused mid-flight; new game mid-shot; "slow motion: the shooter advances on every frame" becomes "a hard hit: physics steps per frame equal interval x 480 on every frame"), and the `hit_slow_motion` picture in `q_look.py` (rename to `hit`). `tests/framerate.mjs` stays as it is: it tests `stepFrame`, and must still pass.
Acceptance: T1 to T5 of PLAN2 3.1. Also report the JS time of one 100 ms frame of physics (48 steps, 14 bodies) on this machine.

### 2. Tier numbers, refraction rule, Medium glass (about 10 minutes)
1. Add a `mac` viewport (1512x754, device scale factor 2, no touch) to `tools/perf/measure.py` and `shots.py`.
2. Diagnose before changing: at the mac viewport, post off, take a close-up of the rack on old Medium and old High and compute the three numbers of PLAN2 3.3 inside the marble discs. If old Medium already passes, the half-size refraction buffer is not what the user saw: compare Medium against High with post on, look at the mip level three.js samples for that buffer and at exposure, and report what you find before going on.
3. `TIERS.high.pixelRatioCap=1.5`. `TIERS.medium.glass='refract'`; retire `'refract-half'`. Replace `REFRACT_SCALE` by `min(1, 1/renderer.getPixelRatio())` for every refracting tier (the existing `getDrawingBufferSize` override is where it applies). Try to make that buffer non-multisampled through the handle `diag.refractionTarget()` already gives you; verify with `diag.snapshot().gpu.targets`. If r160 does not let you, keep multisampling and say so.
4. Update `q_quality.py`'s `TABLE` and its refraction-size expectation to the new rule, and list the change.
Acceptance: P3 (refraction part), 3.3, and Medium's row of P1 and P2.

### 3. Auto and the first seconds (about 15 minutes)
1. `GOV` gains `loadWarmMs:6000`; `governor.reset(ms=GOV.warmMs)`. `main.js` calls `governor.frame` only while a game is on screen: not in `load` or `intro`, not while a sheet is open, not while paused; it calls `governor.reset(GOV.loadWarmMs)` when the first game of the page begins and `governor.reset()` after any sheet closes or the tab returns.
2. Stored rung: write `qv:2` to the store; when the stored `qv` is not 2, ignore the stored `qr` (once), so devices that Auto pushed down before this release start again from the top.
3. Warm-up behind the loading screen (`warmShaders` and the lines after it): make every object visible for the compile (hands, both shooters' materials, dust particles, trail, callout meshes, the caustic spots), upload every texture (`renderer.initTexture`), build the shadow map and the post chain, then draw three real frames through the live pipeline (aim pose with hands in, one frame with the shadow pass dirty) before removing the loading screen. Call `predictRest` about 20 times so the physics is compiled too. Keep the existing 8 s bound.
4. Extend `q_governor.mjs` with the three traces of P6. Where an existing expectation in `q_governor.mjs` or `q_quality.py` contains the old warm-up time, change the number and list it.
Acceptance: P5, P6.

### 4. Post chain (about 20 minutes)
Today (`buildPost`): RenderPass into a 4x multisampled half-float target, `BokehPass` (draws the whole scene again for depth, then a many-tap blur, both at full size), `UnrealBloomPass`, `OutputPass`, grain. Target design, PLAN2 section 2:
1. HDR scene target: `samples` 4 at pixel ratio ≤ 1, 2 above. Rebuild on a pixel-ratio change.
2. Depth of field at half linear size: a depth pass into a half-size target, the blur into a half-size target reading the full-size colour, then one composite at full size that mixes sharp and blurred by blur amount, so the ring and hands stay full resolution. Same look parameters as today (`focus`, `aperture`, `maxblur`, the `focusD` smoothing). You may write your own two small shader passes instead of `BokehPass`; read the r160 source in `node_modules/three/examples/jsm` rather than recalling it.
3. Bloom: confirm from `diag` that it really runs at half linear size after a resize.
4. At most two full-size full-screen passes per frame: fold tone mapping, grain and the depth-of-field composite together where you can.
5. Write `tools/perf/work.py`: shaded megapixels per frame and the multisampled part, from `diag.snapshot()` (extend `diag.js` if a pass or target is not reported). Run old and new at the mac viewport.
Acceptance: P1, P2, P3, P4, P7.
If the new depth of field is not finished at 50 minutes, ship items 1 to 3 of this brief plus 4.1, leave `BokehPass` as it is, and say so in line 1 of the report: the Director will decide what follows.

### 5. Measurements and merge
`perf/r2/feel.json` (old and new, mac viewport and 1280x720, Low, Medium, High: buffers, passes, megapixels, memory, software frame time), `perf/r2/glass_sheet.png`, High pictures against the round 1 baseline. Fast checks before merging: `sh tests/run_all.sh`, `node tools/qa/q_governor.mjs`, `q_timing.py`, `t_flow.py 1280 720`, `q_quality.py`, `q_edge.py`. Then `git merge master` in your worktree, re-run the headless ones, and in `/home/claude/marbles_src`: `git merge --no-ff r1-feel` (if `index.lock` exists wait 20 s and retry; the tree there must be clean). Do not run the full regression: r3 does.

## May drop (say so)
The fold of tone mapping and grain into one pass (4.4); the 2x multisampling rule (4.1) if it costs more than five minutes; taking depth from the main pass instead of a depth pass; `q_look.py` beyond the rename; pictures for Low.

## Must not
Change the game's rules, the rack, any random stream that game logic uses, or what a tier looks like at pixel ratio 1 beyond what this brief states. Add any UI. Touch `head.html`. Weaken a check.

## Report
Use PLAN2 section 7. Line 3 must contain every row T1 to T5, P1 to P7 and 3.3, with old and new values side by side. Add: what caused "speeds up" (with the old-build numbers), what you found about the pale marbles, the new `GOV` and `TIERS` values, every `__d` hook you added or removed, and the exact command lines to reproduce each measurement.
