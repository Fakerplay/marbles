# r3-online: online play in the game, the release, the README

You are an engineer on "Marbles", a first-person marble ring game in three.js shipped as a static site. Wave 1 is merged: r1 fixed timing and performance in `src/main.js`; r2 delivered `src/net.js`, `src/net_supabase.js`, a test relay and headless tests. You wire online play into the game, build the release and write the README section. You work directly on master in `/home/claude/marbles_src`. Budget: 60 minutes. Stop at the budget and report.

Read first: `PLAN2.md` sections 2, 3.4, 4, 6, 7; `briefs/r2-interfaces.md` (the module you use; follow its "what the game must do" lists); the dispatcher's notes from the r1 and r2 reports appended below this brief, if any; then in `src/main.js` the GAME section (`setup`, `placeStriker`, `startTurn`, `shoot`, `launch`, `settle`, `next`, `over`), SHEETS, INPUT and LOOP, and the cards in `src/head.html`.

## Setup and limits
- You own `src/main.js`, `src/head.html`, `build.py`, `static/*`, `tools/build/*`, `tools/qa/q_online.py` (new), `tools/qa/q_release.py`, `q_text.py`. Change `src/net*.js` only to fix a defect, and list it. `src/physics.js` and `tests/*.mjs` are frozen.
- Ports 8809 to 8812. One browser job at a time; two pages in one browser process are one job. Software rendering on two cores: run online tests at `?q=low` in small windows (640x400) on the real clock, since the network code uses real timers.
- If the Supabase documentation matters to something you write (README, configuration), read the current pages; write nothing about that API from memory.

## Must do, in this order

### 1. Game state as a snapshot (headless-testable first, about 10 minutes)
- `netGame()` builds the `game` part of a snapshot from the table: `m` (13 entries in rack order, `[x,y,o]`), `pos`, `score`, `st`, every number through `q3`. `applyGame(S)` puts the table into exactly that state: positions written into the existing bodies (keep each marble's look and orientation), captured ones marked out and shown in their owner's tray, scores, whose turn, shooter placed at `pos[cur]` or the start line. If r2's lockstep test reported that body state leaks between shots, rebuild the bodies as it says.
- `setup(intro, S)` builds a game from a snapshot instead of `Math.random` when `S` is given. `newGame` for the room = today's rack generation returning a `game` part.
- After every shot in an online game both sides apply the adopted snapshot, the shooter included, so both start the next shot from identical numbers.

### 2. Turn flow (about 15 minutes)
- `mode` gains `'online'` beside solo and two players; seats map to the two existing player slots. Chips read `You` and `Friend`.
- My turn: input as today. While aiming, call `room.aim({yaw,cock})` every frame (the room throttles). In `launch`: `room.shot({x:aimO.x,y:aimO.y,yaw,c:snapC})`. In `settle`: compute the next state by the existing rules, call `room.rested({cur,phase,game})`, and do the visible part (captures flying to the tray, toasts, turn change) from the `adopt` event, not before.
- Friend's turn: input ignored except Menu; coach reads `Friend is aiming…`; on `aim` events ease `yaw` and `cock` toward the received values over about 150 ms so the hands and camera move as they do for a local player; on `shot` run `shoot()` then `launch()` with exactly the received numbers; when the local simulation rests call `room.rested(…)` with your own computed state; on `adopt` apply `S` (if `corrected`, glide the bodies to their places over 300 ms and count it; never show an error for it).
- `sync` event: `setup(false, S)` at once; if `flying` is set, show `Catching up…` and wait for `adopt`.
- Page hidden during a shot in an online game: step the physics to rest in a loop there and then (bounded by the game's own net, `PHYS.T_MAX+3` s of game time) and call `room.rested`. On return, if a snapshot is waiting, apply it at once.
- Online games never pause: the menu is an overlay, game time and the network keep running. Solo and two-player behaviour must not change at all.

### 3. Cards and copy (about 15 minutes). Inter 400 or 500 only; reuse the classes of the existing cards; no new font, weight, colour system or icon set
- Start card: a third button `Play online`.
- Card `online`: title `Play online`; text `Play a friend on another device. One of you creates a room and shares the link.`; button `Create a room`; a five-letter field labelled `Room code` with `Join`; link `Back`. When the configuration says `none`: text `Online play isn't set up on this site yet. Local games work as usual.` and only `Back`.
- Card `room`: title `Room KQXMB`; text `Share this link. The game starts when your friend opens it.`; button `Copy link` (then `Link copied`); line `Waiting for your friend…`; `Leave`. Opening `?room=CODE` goes straight to joining (`Joining room KQXMB…`) once the game has loaded. `full`: `This room already has two players.` and `Back`.
- In play: toasts `Your turn` and `Friend's turn`. Peer away: a banner `Friend disconnected · waiting 0:42` counting down; after the grace period a card `Your friend left` / `The room stays open. They can come back with the same link.` / `Keep waiting`, `Leave`. Own connection: banner `Reconnecting…`, then card `Connection lost` / `Try again`, `Leave`.
- Game over: `You win` or `Friend wins`, the score line as today, `Rematch` (then `Waiting for your friend…`; the other side gets a toast `Friend wants a rematch`), `Leave`.
- Menu in an online game: line `Online · room KQXMB`; `Resume`, `How to play`, `Leave game`; the settings rows stay. Leaving sends `bye`, clears the stored room and removes `?room=` from the address without a reload.
- Every card works with keyboard and touch, at 390x844 and at 844x390, and with reduced motion. `q_text.py` must cover the new cards.
- Test hooks on `__d` (debug URL only): `net` (the room's `state` plus `hash`), and whatever `q_online.py` needs to aim and shoot without a pointer.

### 4. Build, configuration, checks (about 10 minutes)
- `static/online.json` = `{"transport":"none"}`; the release copies it beside `index.html`. Load it at start without blocking the game (`loadConfig`).
- `build.py`: `net.js` goes into the main bundle; `net_supabase.js` and its library become a separate self-hosted file with a content hash that is fetched only when online play is used with that transport (esbuild code splitting or a second entry; no import map, no source map, licence text handled like the main bundle's). The relay transport stays in the bundle; the relay itself is not shipped.
- `tools/build/urlscan.py` and `check_release.py`: the second file is scanned too. If the library carries inert addresses, add the exact strings to `INERT` with a comment saying where they come from, and list them in the report. `static/hosting/_headers` and `nginx.conf`: `online.json` is never cached.
- `tools/qa/q_online.py`: check N4 of PLAN2 3.4. It starts `tools/net/relay.mjs` and a static server on a build whose `online.json` points at the relay (with `graceS` 5), opens two pages in one browser, and plays: create, join by link, a full game to the game-over card (aim and shoot through the hooks; any legal shots), rematch and one turn; in a second run reload one page mid-game, then close one page. It prints the hash on both pages after every turn, the number of corrections, the relay's messages per second.
- Full regression, once, on the release build served from `release/www`: `sh tests/run_all.sh`, the four `tools/net/t_*.mjs`, `node tools/qa/q_governor.mjs`, `q_timing.py`, `t_flow.py` (1280 720 and 390 844), `t_misc.py`, `q_release.py`, `q_quality.py`, `q_text.py`, `q_compat.py`, `q_games.py`, `q_edge.py`, `q_load.py`, `q_online.py`, `python3 tools/build/check_release.py release`. With `MARBLES_BLOCK_EXTERNAL=1` where the tool supports it.
- `python3 build.py --release`; report the zip's sha256 and size, the main bundle's size against `6095035`, and the second file's size.

### 5. `static/README.md`: a section "Online play" (and the "what was tested" section brought up to date)
For a site owner who has never used Supabase, in the README's existing plain style: what online play is and that the site works without it; creating a project (follow the current documentation and name the screens as they are today); where the project URL and the publishable key are found and that this key is meant to be public; putting both into `online.json` beside `index.html`, with the exact file content; the Realtime setting that must stay on for public channels; that no tables, policies or accounts are needed; how many simultaneous games the Free plan carries with the measured messages per second, with the figures and the date you read them; how to test with two browser windows; what a player sees when it is not set up. Then, plainly: verified = protocol on a mock network, two Node clients and two browser pages through a local test relay, Chromium only; not verified = the Supabase adapter against a real project, two different browser engines against each other, real phones, real networks. Limits by design: anyone with the link can take an empty seat; the shooter's browser is trusted; no shot clock. Also one paragraph on what changed in this release for players (real-time speed, no slow motion, High at 1.5 pixel ratio, glass on Medium).

## May drop (say so)
The room-code field (link only); `Link copied` feedback; the glide on correction (snap instead); `q_text.py` coverage of the two failure cards. Never drop: the not-configured path, rejoin by reload, leaving cleanly, the full regression, the README's "not verified" paragraph.

## Must not
Change solo or two-player play. Weaken a check (list every changed one). Make any request to another origin when the transport is `none`. Store anything but the room record in `sessionStorage`. Hard-code a project URL or key.

## Report
PLAN2 section 7. Line 3: N4, N5, N6 and every suite of the regression with its result. Add: corrections seen in the browser games, messages per second, sizes, every changed check, every change to `net*.js`, and what the user must do to go live (three lines).


---

## Appendix (added by the dispatcher after wave 1; master is 3957431, tree clean, fast checks pass)

### Read first
- `briefs/r2-interfaces.md` (written by r2-net): the exact exports of `src/net.js` and `src/net_supabase.js`, the room object, events, statuses, storage key and commands. Integrate from that file, not from PLAN2's sketch, where they differ.
- The Supabase project exists. Its public URL and publishable key are in `/home/claude/dispatch/supabase.env`; put them into the site's `online.json` as the plan's config format says (both are public values that ship in the site; never store or ask for any secret key). r2's live smoke test passed once from Node against this project (`SUPABASE_URL=… SUPABASE_KEY=… NODE_USE_ENV_PROXY=1 node tools/net/live_supabase.mjs`: 7 of 7; one-way latency about 45 ms). It has never run in a browser.

### Dispatcher rulings on the engineers' open questions
1. `net.js` is 16.7 KB minified: load it with `import()` when the player opens the Online card (and `net_supabase.js` only when the transport is `supabase`), so local play pays nothing. esbuild must split it (`--splitting --format=esm`) or build it as a second entry; check_release and q_release must then accept the extra hashed chunk(s): change those checks openly and list them.
2. Supabase counts every delivery (one broadcast to one opponent = 2 messages); the Free plan allows 100 a second per project and 2 million per billing cycle. Ship `aimHz` 4 in `online.json`. The README must state the capacity plainly: roughly 15 to 20 rooms playing at the same time on the Free plan.
3. The seat rule as built stays: a newcomer gets a seat only when its holder has left Presence, said `bye`, or been silent for 30 s. Say so in the README.
4. Do not add `"type":"module"` to package.json (the Node warning is harmless; build tools must not break).
5. High keeps the plan's refraction rule for now (one pixel per CSS pixel). r1 found new High's marbles softer than old High's (contrast 0.78x). `__d.refractScale` is exposed so the dispatcher can compare both on the owner's Mac after deployment; do not change it.
6. The 25 MB of pictures in `perf/r2` stay in the repository; they never enter the release.

### What r1-feel changed that you must respect
- Game time is `min(0.1 s, frame interval)` and is never scaled; the impact slow motion is gone (`fx.slowT`, `fx.slowUsed`, `REFRACT_SCALE` no longer exist on `__d`). The first frame starts the clock; `raw=max(0,…)`.
- Open and close every new card through `sheet()`: that is where the Auto governor is paused and restarted. A new sheet id must be added to `SHEETS`.
- `draw(now, raw)` renders one frame without advancing the game. "Run the shot to rest at once when the page is hidden" is NOT implemented and is yours if the protocol needs it (a hidden tab must still deliver `rested()`; browsers stop animation frames in hidden tabs).
- New post chain (RenderPass, DofPass at half size, BloomPass, FinishPass); `bokeh` on `__d` is the DofPass; High `pixelRatioCap` 1.5; Medium glass `refract`; `GOV.loadWarmMs` 6000; warm-up behind the loading screen (`__d.warm.info`).
- `q_edge.py` imports `TOOLS` from `q_timing.py`. New tools: `tools/qa/q_timing.py`, `tools/perf/{work,glass,first_turn}.py`.
- NOT run by r1 on its final commit: `q_games`, `tests/browser_realtime.py`, `t_flow 390 844`, `q_text`, `q_compat`, `q_load`, `q_perf`, `q_release`, `q_look` (edited, never executed), `measure.py`, and the release build with the new three.js imports (`Pass.js`, `BokehShader.js`, `OutputShader.js`). Build the release early and run these once, one browser job at a time.
- r1's proxy miss: Medium is 1.12x the old software frame time (limit 1.10x), from the larger refraction buffer the plan asked for. Accepted; record it in the README's known issues only if the Mac shows a drop.

### Owner's confirmed design calls
No slow motion on hits; High targets 60 frames a second on Retina screens; anyone with the link can join; no shot clock.
