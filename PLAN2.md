# Marbles round 2: feel fixes and online play

Director's plan. Baseline: master `6095035` (release zip sha256 `1623811c…`). Round 1 documents (`PLAN.md`, `briefs/t1-interfaces.md`) still describe the code. Three engineering tasks in two waves, then one independent QA pass. Briefs: `briefs/r1-feel.md`, `briefs/r2-net.md`, `briefs/r3-online.md`, `briefs/qa2.md`.

## 1. Goals
1. The game runs at real-time speed at any frame rate, with no time-scale change anywhere (user: "randomly speeds up after release", "on impact it suddenly speeds up").
2. High holds 60 frames a second on the reference Mac, Auto stays on High there and is not tripped by the first seconds after load, Medium stays at 120 and its marbles look like glass again.
3. Two people on two devices can play a full game through a shared link or room code, relayed by Supabase Realtime, with honest failure paths. With no configuration the site behaves exactly as today.

Out of scope: more than two players, spectators, accounts, chat, powers, routes, a shot clock.

## 2. Decisions (Director)
- **Impact slow motion: removed entirely**, for everyone. `fx.slowT`, `fx.slowUsed` and the time scale `ts` go. A hard hit keeps its dust, sound and camera push. Game time is never scaled.
- **Frame-time clamp: 100 ms** (`MAX_FRAME=.1`, was 1/30 s). `physics.stepFrame` already caps what it accepts at 0.1 s and steps at a fixed 1/480 s, so at most 48 sub-steps a frame and `physics.js` is untouched. Below 10 frames a second the game runs slower than real time rather than skipping; that is accepted.
- **High pixel-ratio cap: 1.5** (was 2). Medium 1.5 and Low 1 stay. The ladder keeps its five rungs.
- **Post chain on dense screens**: (a) depth of field works at half the linear size of the scene buffer (its depth pass and its blur), and the blurred picture is blended over the sharp full-size one by blur amount, so the play area stays full resolution; (b) bloom stays at half linear size; (c) at most two full-size full-screen passes a frame (today four or five); (d) the HDR scene target is multisampled 4x at pixel ratio 1 or less and 2x above.
- **Refraction buffer, Medium and High alike**: one buffer pixel per CSS pixel, never larger than the scene buffer (`scale=min(1,1/pixelRatio)`), and not multisampled if three.js r160 can be made to do that. Medium's glass mode becomes `refract`; `refract-half` is retired. This replaces round 1's "at most half linear size" for Medium; the reason is the user's report and the cost is offset by dropping multisampling on that buffer.
- **First seconds and Auto**: (a) before the loading screen lifts, every program is compiled with every object visible, every texture is uploaded and three real frames are drawn through the live pipeline; (b) the governor does not run on the start card, while a sheet is open or while paused; it restarts with a 6 s warm-up when the first game begins and 2.5 s after any later reset; (c) a stored Auto rung from before this release is discarded once (`qv:2` in the store), otherwise the user's Mac would stay on Medium for ever.
- **Online needs only Realtime Broadcast and Presence**: no tables, no auth, no server code. Game state lives in the two browsers; each keeps the last agreed snapshot in `sessionStorage`. Presence is tracked once per join and never updated during play. The aim stream is at most 6 messages a second and only when the aim changed (the Director read supabase.com/docs/guides/realtime/limits and /settings on 4 Dec 2026: the Free plan allows 100 messages a second for the whole project and 5 presence calls per 30 s per client; "Allow public access to channels" is on by default and must stay on. Engineers re-check before coding).
- **The rack travels as positions, not as a seed**, and every rest state is rounded to 0.001 mm and applied on both sides, so both browsers start every shot from bit-identical numbers.
- **The watcher sees the opponent's turn through the same first-person view**, driven by the aim stream. No second pair of hands.
- A vacant seat can be taken by anyone who has the link (that is how a player who lost their tab comes back). The shooter's browser is trusted: a modified client can cheat. Both are stated in the README.

## 3. Acceptance criteria

### 3.1 Timing (r1; virtual clock, `tools/qa/q_timing.py`)
| # | Check | Limit |
|---|---|---|
| T1 | Same rack, same shot, frame interval steady at 8.33, 16.7, 33.3, 41.7 and 66.7 ms: game time from launch to rest over real time | 1.000 ± 0.002 each (old build, recorded first as proof: about 0.80 at 41.7 ms, 0.50 at 66.7 ms) |
| T2 | The same shot on the "Mac trace" (intervals cycling 25, 33, 42, 33 ms with one 109 ms and one 300 ms frame mid-flight) | game time = sum of min(interval, 100 ms) within one frame |
| T3 | Rest positions and number of physics steps across T1 and T2 | identical (≤ 1e-6 mm; same step count) |
| T4 | A hard hit (impact speed over 380 mm/s): physics steps per frame on every frame from `shoot()` to rest, impact frame included | interval × 480, ± 1 step; also with reduced motion |
| T5 | `sh tests/run_all.sh` (frozen), `t_flow`, `q_edge`, `q_games`, `tests/browser_realtime.py` | pass; the three `q_edge` checks and one `q_look` picture that name slow motion are rewritten for the new behaviour and listed in the report |

### 3.2 Performance. Reference device: the user's Mac (Chrome, Apple GPU, 120 Hz, device pixel ratio 2, window 1512x754)
| Setting | Before (measured) | Target on that Mac |
|---|---|---|
| High | 3024x1508, median 33.4 ms, p95 109 ms, hitches to 325 ms, readout memory 883 MB | 2268x1131, median ≤ 16.7 ms, p95 ≤ 25 ms, no frame over 50 ms after the first second of play, memory ≤ 485 MB |
| Auto | stepped down twice within seconds, settled on Medium | starts on High and is still on High after 60 s, 0 governor steps |
| Medium | 2268x1131, 8.3 ms, milky marbles | 8.3 ms, glassy marbles |
| Low | 8.3 ms | 8.3 ms, unchanged |

No engineer has a GPU. The proxies, all at the "mac" viewport (1512x754, device scale factor 2, aim state, shadow pass excluded) on old (`6095035`) and new builds, run back to back on the same machine:
| # | Proxy | Limit |
|---|---|---|
| P1 | Software-rendered frame time, median of 5 frames (software rendering is fill-bound, as that GPU is at this size; the Mac must halve its frame time) | new High ≤ 0.50 × old High (target 0.40); new Medium ≤ 1.10 × old Medium; new Low within ± 5% |
| P2 | Shaded megapixels per frame = sum of target sizes over every scene pass and full-screen pass (new tool, from `diag.snapshot()`) | High ≤ 12 MP (Director's estimate of old: about 36; r1 measures it), multisampled part ≤ 2.6 MP at ≤ 2 samples; Medium ≤ 3.8 MP |
| P3 | Buffers: scene 2268x1131 on High; depth-of-field targets ≤ 1134x566; refraction ≤ 1512x754, samples 0 | as stated |
| P4 | Readout's estimated GPU memory on High | ≤ 485 MB (55% of 883) |
| P5 | From the loading screen lifting to the end of the first complete turn: growth of `renderer.info.programs`, textures, and render targets | 0, 0, 0 |
| P6 | Governor on synthetic traces (`q_governor.mjs`): (a) 5 s of 15 to 44 ms frames with three hitches of 190 to 325 ms, then 16.7 ms; (b) steady 33 ms; (c) steady 40 ms | (a) 0 steps; (b) first step between 6 and 13 s; (c) walks the whole ladder as before |
| P7 | High at 1280x720, ratio 1, against the round 1 baseline pictures | whole frame: mean ≤ 3.0, p99 ≤ 20 is the target; if it misses only because the far blur differs, the play-area crop must pass at 3.0 / 20 and the whole frame at mean ≤ 5.0. Both numbers reported |

### 3.3 Glass (r1)
Close-up of the rack at the mac viewport, post off in every picture, pixels inside the marble discs only: Medium against High must reach RMS luminance contrast ≥ 0.85 ×, mean saturation ≥ 0.90 ×, mean luminance within ± 6%. The old Medium is measured first: if it already passes, the metric does not capture what the user saw and r1 must find the real cause before changing anything (see the brief). A contact sheet (old Medium, new Medium, High) goes to `perf/r2/`.

### 3.4 Online (r2, r3, qa2)
| # | Check | Limit |
|---|---|---|
| N1 | Headless protocol test on the mock transport: 200 seeded sessions of 30 turns with latency 0 to 400 ms, 20% loss, duplicates, reordering, random leaves and rejoins of either side | after every turn both sides hold the same `(g,k,hash)`; no session stalls; a third joiner gets `full` |
| N2 | Lockstep premise (`tools/net/t_lockstep.mjs`, uses `src/physics.js` read-only): 50 chained shots, side A reusing its bodies moved to the rounded snapshot, side B rebuilding fresh bodies, different frame partitions | rest states identical after rounding on every shot; if not, the test says which body state leaks and r3 rebuilds bodies after every result |
| N3 | Two Node clients through `tools/net/relay.mjs` | 10 turns, equal hashes, ≤ 8 messages a second per room, every message ≤ 2 KB |
| N4 | Browser, release build, two pages, relay (`tools/qa/q_online.py`): create, join by link, full game, rematch; one page reloads mid-game; one page closes | every turn: equal hashes on both pages; reload restores the same `k` within 10 s; the survivor shows "disconnected" within 15 s and the "left" card after the grace period; the watcher's hands follow the shooter's aim within 0.02 rad inside 500 ms |
| N5 | Release with the shipped `online.json` (`transport:"none"`) | the Online card explains; no request leaves the site's origin; every round 1 suite passes |
| N6 | Download: first load for local play | grows by ≤ 15 KB; the Supabase client is a separate self-hosted file fetched only when online play is used with that transport (limit 300 KB, size reported) |

The Supabase adapter cannot be verified against a real project in this round. Every report and the README say so.

## 4. Online protocol (version 1)

**Room**: one Broadcast channel `marbles:<CODE>`; code = 5 letters from `ABCDEFGHJKLMNPQRSTUVWXYZ`; link `?room=CODE`. **Identity**: `pid` = 16 random hex characters per tab, kept in `sessionStorage` with the room code and last snapshot (key `marbles.net.v1`). **Presence** (tracked once): `{pid,t0,name}` with `t0` = own `Date.now()` at join. Members are ordered by `(t0,pid)`.

**Snapshot** `S={v:1,g,t,k,cur,phase,seats:[pid,pid],names:[..],by,sh,game}`: `g` game id, `t` its creation time, `k` completed shots, `cur` seat to shoot, `phase` `'aim'|'over'`, `by` seat that computed this snapshot, `sh` seat that shot turn `k-1` (both -1 at `k=0`); `game={m:[[x,y,o]×13],pos:[[x,y]|null,[x,y]|null],score:[a,b],st:[{shots,hits,best}×2]}` with `o` = -1 in play or the capturing seat, numbers rounded to 0.001. `hash` = FNV-1a 32 of `JSON.stringify(S)`; builders write keys in this order.

**Messages**: JSON `{v:1,t,from,i,…}`; `i` counts per sender. Reliable types are resent every 1 s until `ack {i}` arrives, 8 tries, and deduplicated by `(from,i)`.
| Type | Fields | Reliable | Sent by, when |
|---|---|---|---|
| `hello` | `have:{g,t,k,h}\|null` | own retry | anyone on join, on reconnect, and when it suspects it is behind |
| `sync` | `to,S,flying:{k,x,y,yaw,c}\|null` | yes | a snapshot holder answering `hello` |
| `full` | `to` | yes | seat 0 when both seats' holders are present and a third says `hello` |
| `start` | `S` (`k=0`), `prev:g\|null` | yes | the host: first game, or rematch |
| `aim` | `k,yaw,cock` | no | the player to shoot, ≤ 6 a second, only on change |
| `shot` | `k,x,y,yaw,c` (exact arguments of `launchShot`) | yes | the shooter, at launch |
| `result` | `k,S` (`S.k=k+1`) | yes | the shooter, when its simulation rests |
| `rematch` | `g` | yes | either player on the game-over card |
| `ping` | `g,k,h` | no | every seated client, every 5 s |
| `bye` | | no | on Leave and `pagehide` |

**Start and seats**: a client with no snapshot sends `hello` when it sees another member, up to 3 times 1.5 s apart, then every 3 s. If no `sync` came and it is first in member order, it is the host: it builds `S0` (seats = first two members, rack from its own game) and sends `start`. A `start` is accepted by a client with no game, or with a finished game whose `g` equals `prev`; otherwise the receiver answers with `sync`. A snapshot holder answers `hello` from a seat holder with `sync`; from a stranger while the other seat's holder is absent with `sync` after rebinding that seat to the stranger; otherwise with `full`.

**Turn**: `aim` → the shooter launches and sends `shot` → both simulate (the watcher from the `shot` inputs, on its own clock) → each calls `rested(next)` when its simulation rests → the shooter's `result` is authoritative: both adopt exactly `result.S`; the watcher reports `corrected` when its own differed by more than 0.5 mm or in any capture. A `result` is applied only by a client at exactly that `k`. `result` before `shot`: adopt at once. Page hidden mid-shot: the game runs the shot to rest at once (shooter: then sends `result`; watcher: adopts when it has the result).

**Who wins when two snapshots disagree**: newer game (`t`, then `g`) → higher `k` → at equal `k` and different hash, the one with `by===sh`. A client that learns it is behind (from `ping`, `hello` or `sync`) adopts the winner whole.

**Timeouts**: the watcher waits 5 s after its own rest for `result`, then sends `hello`; if the shooter is away at that moment the watcher adopts its own result (`by≠sh`, provisional). Peer away = presence leave, `bye`, or 12 s without `ping`: banner with a 60 s countdown (`graceS`), game input held; then the "left" card; the room and snapshot are kept. Own socket closed: reconnect after 1, 2, 4, 8, 8… s for 60 s, then "Connection lost". No shot clock.

**Rematch**: both send `rematch {g}`; when the host has sent its own and received the peer's it sends `start` with `prev:g` and the other seat starting.

**Client statuses**: `off` → `connecting` → `waiting` (alone) → `starting` → `playing` ⇄ `peer-away` → `peer-left`; `playing` → `over` → `starting`; any → `reconnecting` → previous or `lost`; `full`; `closed`.

**Validation**: every incoming message is checked (type, version, sender is the expected seat, `k`, finite numbers, power 0 to 1, positions inside the physics bounds, size ≤ 4 KB) and dropped silently otherwise.

**Configuration**: `online.json` beside `index.html`, fetched without cache at load: `{"transport":"none"}` (shipped), `{"transport":"supabase","url":"https://<ref>.supabase.co","key":"<publishable key>"}`, or `{"transport":"relay","url":"ws://host:port"}` (test relay). Optional `aimHz` (6) and `graceS` (60). Missing or invalid file = `none`.

## 5. Tasks, files, waves
| Wave | Task | Owns (nobody else edits these in that wave) | Ports | Budget |
|---|---|---|---|---|
| 1 | r1-feel, worktree `/home/claude/wt2/r1-feel` | `src/main.js`, `src/quality.js`, `src/diag.js`, `tools/qa/q_timing.py` (new), `q_quality.py`, `q_edge.py`, `q_look.py`, `q_governor.mjs`, `tools/perf/*`, `perf/r2/*` | 8801-8804 | 60 min |
| 1 | r2-net, worktree `/home/claude/wt2/r2-net`. No browser at all | new files only: `src/net.js`, `src/net_supabase.js`, `tools/net/relay.mjs`, `tools/net/t_*.mjs`, `briefs/r2-interfaces.md`; plus `package.json`, `package-lock.json` | 8805-8808 | 50 min |
| 2 | r3-online, on master | `src/main.js`, `src/head.html`, `build.py`, `static/*`, `tools/build/*`, `tools/qa/q_online.py` (new), `q_release.py`, `q_text.py`; `src/net*.js` only to fix a defect, stated in the report | 8809-8812 | 60 min |
| 3 | qa2, in `/home/claude/qa2`, changes nothing in the repository | its own directory | 8813-8815 | 40 min |

r1 and r2 merge themselves into master (`git merge --no-ff`, after merging master into their branch and re-running their fast checks). r3 builds the release and updates `static/README.md`. Then QA, then Director sign-off.

## 6. Rules
1. One browser job at a time on this machine (two cores, software rendering). In wave 1 only r1 may start a browser. Two pages inside one browser process count as one job. Servers die between steps: start the server in the same command that uses it.
2. Do not weaken a check to pass it. A check that must change because this plan changes the behaviour is listed in the report: file, old, new, why.
3. UI text is Inter, weight 400 or 500 only. No serif, no bold, no other family. Copy follows the existing cards.
4. `src/physics.js` and `tests/*.mjs` are frozen. A physics defect counts as proven only by a headless script that uses the unmodified module and shows a wrong result at a fixed 1/480 s step that does not depend on the frame partition. Report it; do not patch it.
5. Engineers read the current Supabase Realtime documentation (Broadcast, Presence, limits, settings, the JavaScript client) before writing adapter code and cite page and date in a comment. Nothing about that API is to be written from memory.
6. No request to another origin except to the configured project when online play is in use. No personal data. Assets procedural or CC0.
7. Fast checks first; the full regression runs once, at integration (r3) and again in QA. Stop at the budget and report what is missing rather than overrun.
8. Commit often with messages `<task>: what changed`, each ending with the two trailer lines given by the dispatcher.

## 7. Report format (final message of every task)
1. Result: done or partial, and what is missing.
2. Commits (hash and one line), and the master hash after the merge.
3. Acceptance table: every row of the brief with limit, measured value, pass or fail. No row left out; "not run" is a valid value.
4. Checks changed or removed: file, old, new, why.
5. Deviations from the brief and why.
6. Not verified, stated plainly.
7. What the next task needs: exports, hooks, commands.
8. Questions for the Director.
