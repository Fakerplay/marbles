# Interfaces delivered by t1-foundation (commit a3407af), appended by the dispatcher for wave 2

## State of verification you inherit
On the final t1 commit only these ran: headless physics (pass), `t_flow.py 1280 720` (ALL PASS), `q_quality.py` (ALL PASS, 104 checks). Not yet run on it: browser_realtime.py, t_flow 390 844, t_real, t_misc, t_vis, q_games, q_edge, q_text (extended, never executed on the new build), q_perf, q_prod, measure.py, shots.py, download.py; `perf/t1.json` and `perf/shots/t1/` do not exist. `MARBLES_BLOCK_EXTERNAL=1` is implemented but was never exercised. `q_edge.py` has one flaky check at baseline (slow-motion step ratio; depends on the Math.random rack). Baseline numbers are in `perf/baseline.json` and `perf/baseline_download.json` (dev build cold load: 31 requests, 12,208,816 bytes; assets 10,733,003; three.js 1,315,595; game 107,020; fonts 53,198 from two Google origins). Baseline frame: desktop 1280x720 aim 247 draw calls, 1,696,626 triangles, shadow map 4096, scene passes shadow 2 / depth 1 / refraction 1 / main 1 plus 16 full-screen passes, ~487 MiB estimated GPU memory; phone as shipped 128 calls, 936,228 triangles, shadow 2048, passes 1/0/1/1, ~277 MiB. The shadow map is drawn twice per frame on High because three.js redraws it inside the depth-of-field pass; three.js also holds a 24 MiB PMREM scratch target. Low and Medium still run the refraction pass and the 217,800-triangle ground.

## Tooling
Every script under tools/ux, tools/qa and tests/browser_realtime.py takes `MARBLES_URL`; `harness.open_page` also honours `MARBLES_QUERY` and `MARBLES_BLOCK_EXTERNAL=1` (blocked attempts collected in `pg.blocked`). `python3 build.py [--out DIR]` makes a complete dev build including the `assets` and `three` links.
```
python3 tools/perf/measure.py --out FILE [--tiers a,b] [--viewports desk,phone] [--reps 5] [--stats]
python3 tools/perf/shots.py --out DIR [--tiers a,b]          # writes DIR/<tier>/{1_start,2_aim,3_ring}_1280x720.png and 4_aim_390x844.png
python3 tools/perf/compare.py A B [--out DIR] [--max-mean X --max-p99 Y [--only NAME]]
python3 tools/perf/download.py --out FILE [--query q=low] [--phone]
python3 tools/qa/q_quality.py [--shots DIR]
```
`tools/perf/perf_common.py` has `HELPERS` (in-page `__rack(seed)`, `__at(t)`, `__frame1(post)`, `__wind`, `__grain0`), `open_canonical` and `settle`. Baseline pictures are pixel-reproducible (two runs differ by 0.000); High on the t1 build matched baseline exactly (mean 0.000).

## Manifest (`shared/assets/manifest.json`, written by `tools/assets/make_manifest.py`; `--check` verifies it)
```
{ "version": 1,
  "sets": { "full": { "dirtD": {"url","bytes","width","height","v"}, "dirtN", "dirtA", "grassD", "grassN", "grassA", "skinD", "skinN", "skinR" },
            "half": { the same nine keys; today the same files as full } },
  "shared": { "hand": {"url","bytes","v","format":"json-base64"},
              "sky":  {"format":"rgbe-split","width":2048,"height":1024,"m":{"url","bytes","v"},"e":{"url","bytes","v"}} } }
```
`url` is relative to the manifest's folder. `v` is the first 8 hex digits of the file's SHA-256; the loader appends `?v=`. The loader fetches `assets/manifest.json` with `cache:'no-cache'` and throws on an unknown `version`, `sky.format` or `hand.format`.

## `src/assets.js`
```
export async function loadAll({texSet='full', onProgress=(loadedBytes,totalBytes,phase)=>{}}={}) -> A
```
`phase` is `'download'` (advanced by manifest bytes as each file completes), then `'prepare'` once. `A.dirtD … A.skinR` are `THREE.Texture` (main.js sets wrap, anisotropy and colour space). `A.sky` is a `THREE.DataTexture`: RGBA half float, `flipY`, linear filter, no mipmaps, linear colour space. `A.hand` is `{count, position:Float32Array, normal:Float32Array, uv:Float32Array, skinIndex:Uint16Array, skinWeight:Float32Array, index:Uint32Array, joints:{name:[x,y,z]}, bones:[names]}`. `A.info` is `{texSet, files:[{key,url,bytes,width,height}], gpuBytes}`. An unknown `texSet` falls back to `'full'`.

## `src/quality.js` (imports nothing)
```
export const TIERS      // frozen {low, medium, high}; fields: pixelRatioCap, post, shadowSize, shadowSoft, grassBlades,
                        // grassCastsShadow, glass, sphereSegments, skinSheen, anisotropy (16 = device maximum)
export const MODES      // ['auto','low','medium','high']
export const LADDER     // [{name:'high',tier:'high'}, {name:'high, no effects',tier:'high',over:{post:false}}, {name:'medium',tier:'medium'},
                        //  {name:'low',tier:'low'}, {name:'low, 0.75 ratio',tier:'low',over:{pixelRatioCap:.75}}]
export const GOV        // {warmMs:2500, window:90, slowMs:22, ignoreS:.5, windows:2}
export const Q          // live settings: the TIERS fields plus texSet ('full'|'half', fixed at load)
export function initQuality({store, phone, search}) -> Q     // store = {d:{…}, set(key,value)}
export function setMode(mode)
export function onChange(fn)        // fn(changedKeys:string[]); the list may be empty
export const governor   // {frame(rawSeconds, nowMs), reset(), steps, lastMedian, get active}
export function describe() -> {mode, rung, rungName, tier, label, steps, governor, forced, phone, texSet, texSetAfterReload, reloadNeeded, settings}
```
`texSet` rule: low is half; medium is half on phones, otherwise full; high is full. `shadowSoft`, `glass`, `sphereSegments` and `skinSheen` are in the table but `main.js` does not act on them yet. Stored fields in `marbles.v1`: `q` (mode), `qr` (rung Auto reached), `stats` (readout on). URL switches: `?q=`, `?stats=1`, `#dbg`, `?intro`.

## `src/diag.js`
```
export const diag = { init({renderer, scene, describe}), begin(nowMs), end(), open(), close(), toggle(), get isOpen,
                      onToggle(fn), snapshot(), report() -> string, copy(), lastReport }
```
`snapshot()` returns `{open, fps, slowestMs, low1, jsMs, frameMs:{median,p90,p95,p99,longest,frames}, mode, rung, rungName, label, steps, governor, texSet, settings, buffer:[w,h], pixelRatio, calls, triangles, passes:{shadow,depth,refraction,main}, scenePasses, fullscreenPasses, shadowMapSize, shadowMapAllocated, textures, geometries, programs, gpuBytes, gpu:{textureBytes,envBytes,shadowBytes,targetBytes,totalBytes,counted,targets}, webgl, renderer, viewport, devicePixelRatio, userAgent}`. `diag.init` sets `renderer.info.autoReset=false` and wraps `renderer.render`, `renderer.shadowMap.render` and `renderer.setRenderTarget`; `begin()` calls `renderer.info.reset()`. A shadow pass is counted when three.js's own three conditions hold (enabled, `autoUpdate || needsUpdate`, lights present), so `shadowMap.autoUpdate=false` with `needsUpdate` is reported correctly.
GPU memory formula (diag.js and tools/perf/perf_common.py): texture = width x height x bytes per pixel, x 4/3 when mipmapped; render target = its colour texture by the same rule, plus w x h x bpp x samples when multisampled, plus 4 bytes per pixel of depth buffer (x samples when multisampled), plus 4 bytes per pixel for a depth texture; bpp = channels (1 red/depth, 2 red-green, else 4) x 1, 2 (half float) or 4 (float).

## `main.js` hooks
`applyQuality(keys)` handles `pixelRatioCap`, `post` (builds or disposes the composer), `shadowSize`, `grassBlades`, `grassCastsShadow`, `anisotropy`. Grass is planted once at 9,000 blades with its own seeded stream (`mkRnd(DECOR_SEED)`); a tier sets `grass.count`. After the world is built the main random stream restarts at `GAME_SEED`. New on `__d`: `diag`, `q` (the quality module), `Q`, `applyQuality`, `windT`, `grass`, `assets`, `postActive`, `composer`, `RING`, `START`, `captured`, `pushK`, `usePost`, `qStep`, `grassiness`, `syncMesh`, and a setter for `cur`. The readout key is `F`. `grep -n "MOBILE\|assets/\|atob" src/main.js` shows only the two lines where `MOBILE` is computed and passed to `initQuality`.

## Requests t1 left for you
- t3: the shadow map is drawn twice per frame on High; a 24 MiB PMREM scratch target is held; Low and Medium still run the refraction pass and the 217,800-triangle ground.
- t4: the dev build still loads Inter from Google Fonts, so q_text fails under `MARBLES_BLOCK_EXTERNAL=1` until fonts are self-hosted. `q_edge.py` does `import('./physics.js?…')`, which will not resolve in a bundle. `dist/` is still written by build.py. `tools/realtime_example.py` line 8 hard-codes port 8770 (the four `tools/*_example.py` files are obsolete).
- t5: the flaky `q_edge` slow-motion check needs a fixed rack (`__rack` in tools/perf/perf_common.py) instead of Math.random; produce `perf/t1.json`-style measurements and tier pictures; run the suites t1 did not run.
