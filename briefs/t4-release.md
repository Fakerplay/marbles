# Brief t4-release: bundling, self-hosting, release folder and zip

Wave 2. You work in your own git worktree `/home/claude/wt/t4-release` on branch `t4-release`, in parallel with `t2-assets` and `t3-render`. Ports 8784 (dev build) and 8786 (release build).

Your goal: one command that turns the repository into a self-contained folder the owner can upload to any ordinary static host: the 3D engine and game code bundled and minified into one file, the Inter font self-hosted, no request to any other origin, proper page metadata and icons, a credits note, cache guidance and a short deployment README, delivered as a folder and a zip.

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
- `build.py` builds the dev test build into `site/` (or `--out DIR`): `src/head.html` + an import map pointing at `./three/` + `src/main.js` inlined as a module, the other `src/*.js` modules copied beside it, `assets` and `three` linked. It also still writes `dist/` with a CDN import map; that goes away in this task.
- Modules: `src/main.js` imports `three`, six `three/addons/...` files, `./physics.js`, `./audio.js`, `./assets.js`, `./quality.js`, `./diag.js`.
- `src/head.html` loads Inter 400 and 500 from Google Fonts (two `preconnect` links and a stylesheet link) and has only a charset, a viewport and `<title>Marbles</title>` in its head.
- The loader fetches `assets/manifest.json` and then the files it lists for one texture set, appending `?v=<hash>`. `t2-assets` is replacing those files and rewriting the manifest while you work; treat the manifest as the single source of truth for which asset files exist.
- `tools/qa/q_prod.py` is the old production smoke test (it expects the CDN). The debug object `window.__d` (only with `#dbg` in the URL) works without source patching, so suites can run against any build.

### B2. Files
You own: `build.py`, `package.json` and `package-lock.json` (new, repository root), `tools/build/**` (new), `tools/net/**` (new), `static/**` (new: fonts, icons, social image, credits, README and hosting samples that go into the release), `src/head.html`, `.gitignore`, `tools/qa/q_prod.py` (delete) and `tools/qa/q_release.py` (new), `perf/t4*.json`.
Read only: all `src/*.js`, `shared/assets/**`, `assets_src/**`, `tools/ux/**`, `tools/perf/**`, the other `tools/qa/*.py`.
In `src/head.html` you may change the `<head>` (metadata, fonts, icons, preload hints), the font-related CSS, and CSS needed for the loading screen to paint early. Do not change the markup or behaviour of the HUD, cards and menu; `t5-compat` does the cross-browser CSS pass afterwards.

### B3. Decisions already taken by the Director
- **Bundler: esbuild** from npm, driven by `build.py`. Output: one minified ES module, target `es2020`, tree-shaken, three.js r160 taken from npm (`three@0.160.0` pinned exactly; it must be byte-identical in version to `shared/three`). No property mangling, so `window.__d` keeps its names.
- **The debug hook stays in the release** (`#dbg`), because the test suites and the QA pass run against the release folder. It exposes nothing sensitive.
- **Dev build stays unbundled** (`site/`, import map to local three.js) for fast iteration; it must also be free of third-party requests after this task (self-hosted font).
- **Release layout** (everything generated; `release/` is git-ignored):
```
release/
  www/                     upload the contents of this folder; it works from the domain root or any sub-folder (all URLs relative)
    index.html             small: inline critical CSS, no inline engine code
    app.<hash>.js          three.js + game, minified
    app.<hash>.js.LEGAL.txt   licence comments of bundled code
    assets/                manifest.json plus exactly the files it lists
    fonts/inter-400.woff2, fonts/inter-500.woff2
    favicon.ico, icon.svg, apple-touch-icon.png, social.jpg
    CREDITS.txt
  hosting/                 optional samples, not required for the site to work: _headers, .htaccess, nginx.conf
  README.md                deployment guide
  CREDITS.md
release/marbles-site.zip   the four entries above, zipped
```
- **Caching model**: `index.html` and `assets/manifest.json` are revalidated on every visit; everything else is safe to cache for a year because its URL changes with its content (`app.<hash>.js`, `?v=<hash>` on assets, and you add a version query to the font and icon URLs). The site must work correctly with no cache configuration at all.
- **No service worker, no analytics, no cookies** in this phase.

### B4. Work
1. **Bundle.** `python3 build.py --release [--out DIR] [--site-url URL]` runs `npm ci` if `node_modules` is missing, bundles with esbuild, writes `release/www/index.html` from `src/head.html` with a `<script type="module" src="app.<hash>.js">` and a matching `modulepreload` link (no import map), copies `assets/manifest.json` and exactly the files it lists, copies `static/` content to its places, writes the zip. It must fail loudly if the bundle or the page references any `http://` or `https://` URL other than in comments, licence text, the README or the optional `--site-url` metadata. `python3 build.py` alone keeps building the dev build; `dist/` is no longer produced.
2. **Font.** Self-host Inter 400 and 500 as WOFF2 (the `@fontsource/inter` npm package has Latin subsets; SIL Open Font Licence). `@font-face` with `font-display: swap`, a `preload` for the 500 weight used on the loading screen, the same family name so no CSS elsewhere changes. Check that every character the interface uses is in the subset (the interface uses `…` and `·`); `q_text.py` must still pass. Remove the Google Fonts links.
3. **First paint.** The loading screen must paint from `index.html` alone: inline CSS, no render-blocking request, the module script non-blocking. Add `preload` hints only where they shorten the critical path (the manifest fetch is a candidate) and measure that they do.
4. **Page metadata.** Title, description, theme colour, Open Graph and Twitter card tags with `social.jpg` (1200x630, made from a real rendered frame of the game, at most 200 KB), `favicon.ico` (32 px), `icon.svg`, `apple-touch-icon.png` (180 px), `lang`, and a `<noscript>` line. Draft the description yourself in one plain sentence. Social scrapers need absolute URLs: with `--site-url https://example.com/path/` the build writes absolute `og:url`, `og:image` and a canonical link; without it those tags are relative or omitted and the README explains the option.
5. **Credits and licences.** `static/CREDITS.md` (and the plain-text copy shipped inside `www/`): three.js (MIT, with its copyright line), Inter (SIL OFL 1.1), the Poly Haven ground textures and sky (CC0), the MakeHuman base mesh behind the hands (CC0), esbuild as a build tool. Take licence facts from the licence files in `node_modules` and from `assets_src/SOURCES.md` when `t2-assets` has merged it (until then, from the comments in `src/main.js`); do not write licence details from memory. esbuild's linked legal comments file ships beside the bundle.
6. **Hosting samples and README.** `hosting/_headers` (Netlify and Cloudflare Pages syntax), `hosting/.htaccess` (Apache), `hosting/nginx.conf` (a `location` snippet): the caching model above, gzip or Brotli for `.js`, `.html`, `.json`, `.svg`, `.txt` and `.bin` where the server supports it, and correct types for `.webp`, `.woff2` and `.js`. `README.md`, one page: what to upload, that it works from a sub-folder, that HTTPS is expected, what must not be cached, how to rebuild with `--site-url`, how to switch on the performance readout (`?stats=1` or the menu) and what to send back from a device test, the supported browsers (copy the statement from PLAN.md section 1), and that the hosting samples are optional.
7. **Tests and measurement.**
   - `tools/qa/q_release.py` replaces `q_prod.py`: it takes `MARBLES_URL`, blocks and records every request to another origin, loads the page as a player gets it (no `#dbg`), checks that the start card comes up, that the set of requested files is exactly `index.html`, the bundle, the manifest, the two fonts and the files of one texture set (and the favicon), nothing missing and nothing extra, plays one solo shot with the mouse on the real clock as the old script did, and fails on any console error, warning, page error, failed request or attempted external request. It also checks the page's metadata tags and that every file in the folder is referenced or deliberately standalone (credits, icons).
   - `tools/net/netload.py --url URL [--q MODE] [--phone]`: cold load through the Chrome DevTools Protocol with the cache disabled, first unthrottled and then at 4 Mbit/s down, 1 Mbit/s up, 100 ms latency; prints and writes JSON with bytes per file and in total (response body sizes), time to first paint of the loading screen, time until the last asset byte, and time until the start card is visible.
   - `tools/build/check_release.py DIR`: sizes against the budgets below, no external URL in shipped HTML or JS outside licence text, every manifest file present, zip contents equal to the folder.

### B5. Acceptance criteria
1. From a clean checkout of your branch: `python3 build.py --release` succeeds and `python3 tools/build/check_release.py release` passes.
2. The release, copied to an empty directory and served with `python3 -m http.server 8786`, passes `q_release.py` with zero requests to any other origin, from the root and also when copied into a sub-folder (`/some/dir/`).
3. Sizes (bytes on disk, uncompressed): bundle at most 850 KB and at most 240 KB after `gzip -9`; `index.html` at most 40 KB; the two fonts together at most 60 KB; `social.jpg` at most 200 KB. Report the bundle's composition (three.js core, add-ons, game code).
4. `netload.py` at 4 Mbit/s: the loading screen's first paint at most 1.5 s. (Total-bytes and total-time budgets depend on `t2-assets`; report your numbers with the assets present in your worktree and separately the non-asset bytes, which must be at most 0.95 MB.)
5. Every suite in section A4 passes against the dev build on 8784 and, with `MARBLES_URL=http://localhost:8786/`, against the release build (the suites use `#dbg`). `q_text.py` passes on both (font and text rules).
6. The dev build makes no third-party request: run one suite with `MARBLES_BLOCK_EXTERNAL=1` and show `pg.blocked` is empty.
7. The zip unpacks to the same files as the folder; `release/www` contains no source maps, no `node_modules`, no `assets_src`, no test files.
8. Your branch touches only your files.

### B6. Risks to manage
- Tree-shaking three.js can drop code that is only reached dynamically, and minification can break code that relies on function or class names. Run the full suites against the release build, not just a smoke test, and compare `tools/perf/shots.py` pictures between the dev and the release build for High (they must be identical within rendering noise).
- `python3 -m http.server` serves no compression and guesses MIME types; a real host may differ. Do not rely on either: images are loaded as images, binary data with `fetch().arrayBuffer()`, and the bundle must be served as JavaScript (state this in the README).
- Parallel work: `t2-assets` changes the asset files and `t3-render` changes `main.js` while you work. Your build must not hard-code asset names or assume anything about `main.js` beyond its imports. After the three branches merge, `t5-compat` rebuilds the final release with your tooling.
- Relative URLs: everything must work from a sub-folder, including the manifest, fonts and icons.

### B7. In your report, additionally
The exact commands to build and to verify, the size table, the `netload.py` output, the list of files in `release/`, and the text of the README's "what to send back from a device test" section.


---

## Appendix (added by the dispatcher after wave 1): read /home/claude/marbles_src/briefs/t1-interfaces.md before starting. It gives the exact module signatures, manifest format, tool commands, baseline numbers and what t1 left unverified.
