# Marbles: browser optimisation and release plan

Director's plan for making the game fit for real browsers and phones and for packaging it as a standalone static website. Five engineering tasks in three waves, then one independent QA pass. Each task has a self-contained brief in `briefs/`.

Status today (baseline commit `8df8cb1`): the game works in Chromium on software rendering. It has never run on a real GPU or a phone. A cold load fetches 10.7 MB of assets plus three.js r160 as about ten unminified modules from a public CDN, plus Inter from Google Fonts. Textures are JPG and PNG at up to 2048². Nothing is bundled or minified. There is no manual quality setting and no performance readout. Only Chromium has been tested.

## 1. Budgets and definitions of done

### 1.1 Download

Measured as response body bytes on a cold cache with no HTTP compression (the worst case on a plain host), up to the start card being usable. With gzip on the host the JavaScript shrinks by roughly a further 0.6 MB.

| What | Limit | Target |
|---|---|---|
| First load with the half texture set (phones on Auto, Low and Medium; any device on Low) | 2.4 MB | 2.0 MB |
| First load with the full texture set (desktop-class devices on Auto, Medium and High) | 4.6 MB | 4.2 MB |
| JavaScript bundle (three.js + game), minified | 850 KB, and 240 KB after gzip | |
| `index.html` (with inline CSS) | 40 KB | |
| Fonts (Inter 400 and 500, WOFF2, Latin) | 60 KB together | |
| Assets, full set: textures 2.4 MB, sky 600 KB, hand mesh 320 KB | 3.3 MB | 3.0 MB |
| Assets, half set: textures 0.8 MB, sky 200 KB, hand mesh 320 KB | 1.3 MB | 1.1 MB |
| `release/www` in total (both sets, icons, credits) and the zip | 7 MB | |

On a throttled connection (4 Mbit/s down, 1 Mbit/s up, 100 ms latency, no compression): the loading screen paints within 1.5 s; the last asset byte arrives within 7 s (half set) or 12 s (full set). Time until the start card is usable is reported but has no limit here, because on this machine it is dominated by shader compilation on software rendering.

Loading progress is honest: the bar shows bytes received over total bytes for the chosen set, never moves backwards, is within 0.10 of the true fraction whenever sampled, and reaches the end only with the last byte; a second phase reads `Preparing the scene…`.

### 1.2 Quality modes

The menu offers `Auto`, `Low`, `Medium` and `High`. `?q=low|medium|high|auto` forces a mode for one page load. The choice is stored on the device.

| | Low | Medium | High |
|---|---|---|---|
| Meant for | older or budget phones, weak integrated graphics | recent phones and tablets, ordinary laptops | desktops and laptops with a capable GPU |
| Texture set | half | half on phones, full elsewhere | full |
| Pixel ratio cap | 1.0 | 1.5 | 2.0 |
| Post-processing (depth of field, bloom, film grain, 4x multisampled HDR target) | off | off | on |
| Glass marbles | environment-mapped approximation; no extra scene pass | true refraction through a buffer of at most half the linear size (or the approximation if that proves infeasible in three.js r160) | true refraction at full resolution, as today |
| Shadows | 1024, hard-edged | 2048, soft | 4096, soft |
| Shadow map updates | only on frames where something that casts a shadow moved (all tiers) | | |
| Grass | about 2,500 blades, no shadow casting | about 5,000 blades, no shadow casting | 9,000 blades, casting shadows, as today |
| Ground mesh | at most 2,000 triangles in all tiers (today 217,800) | | |
| Marble spheres | 32x20 segments | 40x28 | 56x40, as today |
| Hand skin | standard material | as today | as today |
| Anisotropic filtering | 2 | 4 | maximum |

**Auto** starts at High on desktop-class devices and at Medium on phones (coarse pointer and short side under 820 px). A governor watches frame intervals after a 2.5 s warm-up; when the median of two consecutive 90-frame windows is worse than 22 ms (about 45 frames per second) it steps one rung down the ladder High, High without post-processing, Medium, Low, Low at 0.75 pixel ratio. It never steps up within a session, it remembers the rung for the next visit, and choosing Auto again resets it. A manual mode switches the governor off. These thresholds are provisional until the owner's device reports come in.

The texture set is fixed when the page loads. Picking a mode that needs the other set applies everything else at once and offers `Reload now`.

Quality never changes the game: physics, rack, marble styles and every random number that game logic uses are identical in all tiers and at any display refresh rate.

### 1.3 Proxy limits per tier

Real frame rates cannot be measured in the build environment (no GPU), so each tier is held to limits on what a frame asks of the GPU. Canonical state: new two-player game, aim state, both hands in; measured at 1280x720 (pixel ratio 1) and 390x844 (pixel ratio 3). Baseline figures are the Director's estimates from the code; task `t1-foundation` measures them into `perf/baseline.json`, and the measured file wins.

| Proxy | Today | Low | Medium | High |
|---|---|---|---|---|
| Scene passes per frame (shadow, depth, refraction, main), at most | 4 desktop, 3 phone | 2 | 3 | 4 |
| The same when nothing is moving (shadow pass skipped) | 4 / 3 | 1 | 2 | 3 |
| Triangles per frame, all passes, at most | about 1.5 M desktop, 1.0 M phone | 160,000 | 330,000 | 950,000 |
| Draw calls per frame, relative to today's desktop figure B | B | 0.5 B | 0.7 B | B |
| Refraction buffer | full resolution, 4x multisampled | none | at most half linear size | full |
| Shadow map | 4096 desktop, 2048 phone | 1024 | 2048 | 4096 |
| Estimated GPU memory of textures | about 167 MB | 45 MB | 45 MB phones, 130 MB desktop | 130 MB |
| Estimated GPU memory in total, relative to today | 100% | 25% | 35% phones, 70% desktop | 85% |
| JS time per frame with the scene hidden | `q_perf.py` limits | unchanged; readout closed adds at most 0.05 ms, open at most 0.3 ms | | |

A miss of less than 15% needs a stated reason; more than that is a failure.

High must look like today's game: canonical pictures within a mean absolute difference of 3.0 and a 99th percentile of 20 (0-255 scale, grain off) against the baseline pictures. Medium and Low are judged by eye from contact sheets: coherent, realistic, nothing missing, no flicker.

### 1.4 Performance readout

Opened by `?stats=1`, a menu switch or a key. Shows frames per second, slowest frame and 1% low, JS time per frame, mode and rung, resolution and pixel ratio, draw calls, triangles, scene passes, shadow-map size, texture count, estimated GPU memory, texture set, WebGL version, GPU name and governor steps. `Copy report` puts all of it on the clipboard as text; that text is what the owner sends back from each test device.

### 1.5 Browser support statement

- Supported: current Chrome and Edge on desktop and Android (version 100 or later), Safari 16.4 or later on macOS and iOS, Firefox 115 or later. WebGL 2 is required.
- Without WebGL 2, or in a browser too old for ES modules, the page shows a plain failure card and runs no game code.
- Verified in this effort: Chromium, automated, on software rendering. Firefox and WebKit are run through Playwright if they can be installed here; otherwise they are covered by a written code review. Safari on a real iPhone and any real GPU remain unverified until the owner tests with the readout; the README and the device test guide say so.

### 1.6 Release folder

Generated by `python3 build.py --release`; `release/` is git-ignored.

```
release/
  www/                        upload the contents; works from the domain root or any sub-folder (all URLs relative)
    index.html                inline critical CSS, no engine code inline
    app.<hash>.js             three.js r160 + game, minified ES module
    app.<hash>.js.LEGAL.txt   licence comments of bundled code
    assets/                   manifest.json and exactly the files it lists (full and half texture sets, sky, hand mesh)
    fonts/                    inter-400.woff2, inter-500.woff2
    favicon.ico, icon.svg, apple-touch-icon.png, social.jpg
    CREDITS.txt
  hosting/                    optional samples: _headers, .htaccess, nginx.conf
  README.md                   deployment guide, including how to run a device test
  CREDITS.md
  marbles-site.zip            www/, hosting/, README.md and CREDITS.md
```

Done means: the zip, unpacked into an empty directory and served by a plain static server with every other origin blocked, passes every suite; no request leaves the origin; the site needs no server configuration; `index.html` and `assets/manifest.json` are the only files that must not be cached for long.

### 1.7 Constraints that hold throughout

- `src/physics.js` and `tests/*.mjs` are frozen; `sh tests/run_all.sh` passes unchanged.
- Interface text: Inter only, weights 400 and 500, sentence case, no serif, no emoji.
- Module boundaries stay clean for the later multiplayer and powers phase (`/home/claude/design/`): no module imports `main.js`, `physics.js` imports nothing, loader, quality and readout live in their own modules.
- three.js stays at r160.

## 2. Tasks and waves

```
Wave 1   t1-foundation                              (alone, main checkout)
Wave 2   t2-assets | t3-render | t4-release         (parallel, one git worktree each, merged when done)
Wave 3   t5-compat                                  (alone, main checkout)
Then     qa                                         (changes nothing)
```

Why this shape: almost everything today lives in one 650-line file, so the first task cuts it along the lines the later tasks need (loader, quality settings, readout) and delivers the readout and quality setting on the existing knobs. After that the asset work, the rendering work and the packaging work own disjoint files and can run at once. Cross-browser work needs to touch all of them, so it comes last, together with integration and the final build.

Isolation in wave 2 is double: exclusive file lists, and a separate git worktree per task, so nobody builds or tests against another task's half-written files. Port 8770 is reserved and unused by this effort; every script takes `MARBLES_URL`.

### File ownership

| Path | Wave 1 | Wave 2 | Wave 3 |
|---|---|---|---|
| `src/main.js`, `src/quality.js`, `src/diag.js` | t1 | t3 | t5 |
| `src/assets.js`, `shared/assets/**`, `assets_src/**`, `tools/assets/**` | t1 (loader, manifest tool) | t2 | t5 (regenerate only through the pipeline) |
| `src/head.html` | t1 | t4 (head, fonts, loading-screen CSS only) | t5 |
| `src/audio.js` | nobody | nobody | t5 |
| `src/compat.js` (new) | | | t5 |
| `build.py`, `.gitignore`, `package.json`, `tools/build/**`, `tools/net/**`, `static/**` | t1 (`build.py`, `.gitignore`) | t4 | t5 |
| `tools/ux/**`, `tests/browser_realtime.py`, `tools/qa/q_games.py`, `q_edge.py`, `q_text.py`, `q_perf.py`, `q_look.py`, `qa_common.py` | t1 | nobody | t5 |
| `tools/qa/q_quality.py` | t1 | t3 | t5 |
| `tools/qa/q_load.py` (new) | | t2 | t5 |
| `tools/qa/q_prod.py` to `q_release.py` | t1 (URL only) | t4 | t5 |
| `tools/qa/q_compat.py` (new), `docs/**` (new) | | | t5 |
| `tools/perf/**` | t1 | t3 | t5 |
| `perf/**` | t1 (`baseline*`, `t1*`) | each task its own `t2*`, `t3*`, `t4*` files | t5 (`final*`) |
| `src/physics.js`, `tests/*.mjs`, `tests/run_all.sh`, `shared/three/**`, `/home/claude/design/**` | read only for everyone | | |

### t1-foundation: quality tiers, diagnostics readout, module seams, tooling (wave 1)

- **Objective.** Deliver the performance readout and the Low / Medium / High / Auto setting on the knobs the game already has, and restructure so wave 2 can run in parallel: extract `assets.js`, `quality.js`, `diag.js`; make all test tooling independent of port and path; add measurement tools; record the baseline.
- **Owns.** `src/main.js`, `src/head.html`, new `src/quality.js`, `src/assets.js`, `src/diag.js`, `build.py`, `.gitignore`, `shared/assets/manifest.json`, `tools/assets/make_manifest.py`, `tools/ux/*.py`, `tools/qa/*.py`, `tests/browser_realtime.py`, new `tools/perf/**` and `perf/**`.
- **Reads.** `src/physics.js`, `src/audio.js`, `tests/*.mjs`, asset files, `shared/three`.
- **Depends on.** Nothing. **Port.** 8781.
- **Acceptance.** All existing suites pass through `MARBLES_URL` on 8781; a build from a fresh worktree works; new `q_quality.py` passes (modes apply live, persistence, governor under stepped slow frames, no leaks over ten round trips, identical game outcome in all tiers, readout placement and text rules); `perf/baseline.json`, `perf/baseline_download.json` and baseline pictures recorded from the untouched game; High unchanged in pictures and proxies; `main.js` free of asset URLs and direct `MOBILE` use.
- **Risks.** Behaviour drift during the refactor (mitigated by a pure-move step verified against baseline pictures before features); shifting the shared random stream; leaks on live tier switching; the size of the task, which is on the critical path.

### t2-assets: asset pipeline and loader (wave 2)

- **Objective.** Assets from 10.7 MB to at most 3.3 MB (full) and 1.3 MB (half): WebP textures in two sets, the HDR sky as a lossy base plus gain map, the hand mesh as quantised binary; streamed, honest loading progress.
- **Owns.** `src/assets.js`, `shared/assets/**`, `assets_src/**`, `tools/assets/**`, `tools/qa/q_load.py`, `perf/t2*`.
- **Reads.** Everything else, notably `src/main.js` (the contract of the object the loader returns must not change).
- **Depends on.** t1 (loader module and manifest). **Port.** 8782.
- **Acceptance.** `tools/assets/check_assets.py` passes the byte budgets and the error metrics (sky energy within 2%, tone-mapped error at most 2%; normal maps mean angular error at most 2 degrees; hand positions within 0.05 mm); texture GPU memory at most 130 MB full and 45 MB half; High pictures within 2.0 / 16 of wave 1; `q_load.py` passes (exact request set per mode, progress honesty under throttling, error path); all suites pass on 8782; `main.js` untouched.
- **Risks.** Visible softening of the dirt close to the camera; colour management in the canvas read-back for the sky across engines; who sets texture flags.

### t3-render: cheaper rendering per tier (wave 2)

- **Objective.** Make the tiers real: coarse ground mesh, shadow updates only when needed, three glass modes, grass and sphere detail per tier, skin variant, shader pre-compilation, final governor ladder; readout reports the passes that actually ran.
- **Owns.** `src/main.js`, `src/quality.js`, `src/diag.js`, `tools/perf/**`, `tools/qa/q_quality.py`, `perf/t3*`.
- **Reads.** `src/assets.js` and assets (contract only), `src/head.html`, `shared/three`.
- **Depends on.** t1. **Port.** 8783.
- **Acceptance.** `perf/t3.json` meets the table in 1.3 for all tiers, both viewports and three states; idle frames skip the shadow pass; Low has no refraction pass and no render target besides the shadow map; High pictures within 2.0 / 16 of wave 1; contact sheets of the three tiers; extended `q_quality.py` and all suites pass on 8783 in every tier; identical game outcome across tiers.
- **Risks.** The half-size refraction buffer relies on three.js internals (fallback defined); stale shadows; the look of the glass approximation on phones; the ground blend at the dirt edge.

### t4-release: bundling, self-hosting, release folder (wave 2)

- **Objective.** `python3 build.py --release` produces the layout in 1.6: esbuild bundle, self-hosted Inter, metadata and icons, credits, hosting samples, README, zip; fast first paint; release smoke test and network measurement tools.
- **Owns.** `build.py`, `package.json`, `package-lock.json`, `tools/build/**`, `tools/net/**`, `static/**`, `src/head.html` (head, fonts, loading-screen CSS), `.gitignore`, `tools/qa/q_prod.py` (removed) and `tools/qa/q_release.py`, `perf/t4*`.
- **Reads.** All `src/*.js`, the manifest and assets.
- **Depends on.** t1. **Ports.** 8784, 8786.
- **Acceptance.** Clean build passes `tools/build/check_release.py`; served from an empty directory (root and sub-folder) it passes `q_release.py` with zero external requests; bundle at most 850 KB and 240 KB gzipped, page at most 40 KB, fonts at most 60 KB, non-asset bytes at most 0.95 MB; first paint within 1.5 s at 4 Mbit/s; every suite passes against both the dev build and the release build; zip equals folder.
- **Risks.** Tree-shaking or minification breaking dynamic paths; reliance on server behaviour; concurrent changes to assets and `main.js` (the build takes file names only from the manifest).

### t5-compat: integration, cross-browser, failure screen, final release (wave 3)

- **Objective.** Make the merged whole correct; WebGL 2 failure card and context-loss handling; Firefox and WebKit through Playwright if installable, otherwise a written code review; layout pass at four sizes; 120 Hz check; final release build; device test guide for the owner.
- **Owns.** Everything except the frozen physics and tests and the asset sources.
- **Depends on.** t2, t3, t4 merged, plus the Director's review notes. **Ports.** 8785, 8787.
- **Acceptance.** Every suite passes on the integrated dev build and on the final release served from an empty directory; whole-effort budgets of section 1 hold on the final release; failure card verified with WebGL 2 disabled; `docs/browser_review.md` complete; `q_compat.py` passes in each engine that could be installed; High within 3.0 / 20 of the original pictures; clean tree, release rebuilt from the final commit.
- **Risks.** Loosening budgets to make integration pass; engine installs stalling; a stale release folder.

### qa: independent test of the release (after wave 3)

- **Objective.** Test the zip exactly as a static host would serve it (unpacked into an empty directory, every other origin blocked), run every suite against it, verify budgets and tier behaviour by the proxies, check the interface at phone portrait, phone landscape, laptop and large desktop, and report defects by severity.
- **Changes nothing in the repository.** **Ports.** 8790, 8791. Brief: `briefs/qa.md`.

## 3. Briefs

| File | For |
|---|---|
| `briefs/t1-foundation.md` | wave 1 engineer |
| `briefs/t2-assets.md` | wave 2 engineer |
| `briefs/t3-render.md` | wave 2 engineer |
| `briefs/t4-release.md` | wave 2 engineer |
| `briefs/t5-compat.md` | wave 3 engineer |
| `briefs/qa.md` | QA agent |

Each brief is complete on its own: shared context and rules (section A, identical in all), then the task (section B) with the state the engineer will find, files owned and read-only, decisions already taken, the work, acceptance criteria with the commands that prove them, risks, and what to report.

Notes for the dispatcher:
- Launch wave 2 only after the Director has reviewed the t1 report. Append to each wave-2 brief the part of the t1 report that gives the module signatures and manifest format (t1 is asked to provide it).
- Launch wave 3 only after all three wave-2 branches are merged into `master` and reviewed. Append the Director's review notes to `briefs/t5-compat.md` as a section titled "Director notes".
- Append the t5 report's release commit and browser matrix to `briefs/qa.md`.
- If a wave-2 merge reports a conflict, stop and return to the Director; it means an ownership rule was broken.

## 4. Trade-offs decided

- **WebP, not KTX2/Basis.** WebP is decoded natively by every browser that has WebGL 2, can be encoded with the tools installed here, and needs no transcoder; it gets the download to target. Basis would also cut GPU memory four to eight times, but costs about 0.5 MB of transcoder, needs an encoder we do not have, and its small mode damages normal maps. GPU memory on phones is handled by the half-size set instead. KTX2 stays an option for a later pass if device reports show memory pressure.
- **Sky as base image plus gain map.** The 4.1 MB lossless RGBE pair becomes a lossy WebP base and a small gain map (about 0.5 MB at 2048x1024, about 0.15 MB at 1024x512 for phones), decoded to the same HDR texture, so lighting, reflections and the sun glint keep their range. Compressing the existing mantissa image lossily was rejected (it breaks at exponent steps).
- **Low replaces refracting glass with an environment-mapped approximation.** The refraction pass redraws the whole scene into a full-resolution multisampled buffer every frame, the single most expensive feature on a phone. Low drops it; Medium keeps true refraction at reduced buffer size if three.js r160 allows it cleanly, otherwise also uses the approximation; High is unchanged.
- **Post-processing only on High.** Depth of field alone costs a further full scene pass.
- **Geometry.** The ground's 217,800 triangles carry three blend values and nothing else; they are replaced in every tier. Sphere and grass detail scale by tier. The hand mesh keeps its detail (it is the visual centre of the game) but ships as binary.
- **esbuild, one bundle, no code splitting.** The game needs the engine before anything can be shown, so splitting would add requests without improving first paint; the loading screen paints from the HTML alone.
- **Dev build stays unbundled; the debug hook stays in the release**, so every suite can run against exactly what ships.
- **Worktrees for the parallel wave.** Exclusive file lists prevent edit conflicts; worktrees also prevent building against a neighbour's half-finished file.
- **No engine upgrade, no service worker, no analytics** in this effort.
- **Frame rates are not claimed.** Limits are set on measurable proxies; real numbers come from the owner's devices through the readout.

## 5. Review checklist (used by the Director on each report)

Scope and hygiene
- [ ] `git log` and `git diff --stat` for the task show only files it owns; commit messages carry the task id; no forced or rewritten history; the wave-2 merge was conflict-free.
- [ ] `src/physics.js` and `tests/*.mjs` unchanged since `8df8cb1`; `sh tests/run_all.sh` passes.
- [ ] No new request to another origin; no new dependency loaded at run time.

Evidence
- [ ] Every acceptance criterion in the brief has a value and the command that produced it; I re-run at least two of them myself, chosen by me, including the one most likely to be optimistic.
- [ ] Measurements state viewport, tier, state and method; before and after are from the same tool.
- [ ] No frame-rate claims from this machine.
- [ ] Changed or removed test checks are declared with old and new assertion; I diff the test files against the previous wave to confirm nothing else was weakened.
- [ ] "Not verified" items are listed; anything described as tested was actually run.

Product
- [ ] High tier pictures against the reference set are within tolerance, and I look at the contact sheets myself rather than trusting the numbers.
- [ ] Medium and Low are coherent: glass reads as glass, shadows present, nothing missing, no flicker.
- [ ] New interface text: Inter 400 and 500, sentence case, no emoji; layout holds at 390x844, 844x390, 1366x768 and 2560x1440.
- [ ] Game outcome identical across tiers and refresh rates for a scripted shot.
- [ ] Module boundaries: nothing imports `main.js`; new logic sits in the module that owns it; the contract of the loader's return object and of `Q` is as specified.

Budgets (section 1), by task
- [ ] t1: baseline files exist and were taken from the untouched game; tooling works from a fresh worktree; proxies unchanged on High.
- [ ] t2: asset bytes and texture memory per set; sky and normal-map error metrics; request set per mode; progress honesty.
- [ ] t3: passes, triangles, draw calls, buffers and memory per tier, viewport and state; idle shadow skip; no leak on tier switching.
- [ ] t4: bundle, page and font sizes; first paint; zero external requests from an empty directory and from a sub-folder; zip equals folder; README followed literally works.
- [ ] t5: all suites on the final release; whole-effort budgets; failure card; browser review complete and honest about what ran; release built from the final commit.

Decision after review: accept; accept with items passed to t5 as "Director notes"; or return to the same engineer with a numbered list of defects.

## 6. Assumptions (the owner's input would change these)

1. The site may live at the domain root or in a sub-folder; the final URL is not known, so absolute social-preview links are produced only when the build is given `--site-url`.
2. The host serves static files over HTTPS with normal MIME types. Compression and cache headers are a bonus the site does not depend on.
3. The interface stays English only; the page title is "Marbles"; the description sentence and the social image are drafted by the engineer and can be replaced.
4. No analytics, cookies, service worker, offline mode or install prompt in this phase. Only the settings are stored on the device.
5. The debug hook (`#dbg`) remaining in the shipped code is acceptable.
6. Supported browsers are those of roughly the last two to three years (section 1.5); older ones get the failure card.
7. Phones are detected as today (coarse pointer and short side under 820 px); tablets count as desktop-class and rely on Auto to step down.
8. A simpler look on Low and possibly Medium (approximated glass, fewer grass blades, no depth of field or bloom) is acceptable in exchange for speed; High keeps today's look.
9. Keeping the original asset sources in the repository under `assets_src/` (about 10 to 15 MB more) is acceptable; they are never shipped.
10. three.js stays at r160; an engine upgrade is a separate decision.
11. The Auto thresholds and the per-tier limits are provisional until the owner reports readout numbers from real devices; a tuning pass after those reports is expected and is not part of this plan.
12. The 4 to 5 MB promise is read as the largest first load (full set, uncompressed); phones download about half of that.
