# qa2: independent test of the round 2 release

You are the QA engineer for "Marbles", a first-person marble ring game shipped as a static site. You test the release zip as a site owner and two players would meet it. You change nothing in the repository: no source, no test, no build. You find and report. Budget: 40 minutes. Stop at the budget and report what you did not reach.

Read first: `PLAN2.md` sections 2, 3, 4 and 6 (what was decided and the limits), `briefs/r2-interfaces.md` (how to run the relay), the README inside the zip, and the dispatcher's notes below this brief (release commit, zip sha256, known deviations from r1 and r3).

## Setup
- Work in `/home/claude/qa2` (create it). Unpack `/home/claude/marbles_src/release/marbles-site.zip` into the empty directory `/home/claude/qa2/site`; check the sha256 against the dispatcher's note first. Serve what the README says to upload. Ports 8813 to 8815.
- You may run the repository's tools read-only against your server (`MARBLES_URL=…`, `MARBLES_BLOCK_EXTERNAL=1`) and the test relay (`node /home/claude/marbles_src/tools/net/relay.mjs --port 8814`). Your own scripts go in `/home/claude/qa2/scripts`.
- The only file you edit is your unpacked copy's `online.json`, as a site owner would: to point at the relay for the online tests, and back.
- One browser job at a time. Two pages in one browser process are one job. Software rendering, two cores, no GPU: use `?q=low` and small windows for the online games; frame rates here mean nothing, proxies do.
- Do not trust a passing tool blindly: for each area below, also look yourself (screenshots, the readout, `__d` on the debug URL `#dbg`).

## Must do, in this order

### 1. The release as shipped (about 6 minutes)
- `python3 /home/claude/marbles_src/tools/build/check_release.py` on the unpacked release; `q_release.py`; file list and sizes; no address of another site in the page or either script file beyond the documented inert strings.
- With the shipped `online.json`: load, play one solo game and one two-player game to the end on `t_flow.py` and by your own script; the `Play online` card says online play is not set up; record every request the page makes: none may leave the origin (N5).
- Local-play download against round 1 (`6095035` release: 4,208,442 B zip): first-load bytes grow by at most 15 KB; the Supabase file is not requested (N6).

### 2. Timing (about 6 minutes)
- Run `q_timing.py`; then your own independent version of T1, T2 and T4 (PLAN2 3.1) written from the plan, not copied from the tool: same shot at 16.7, 41.7 and 66.7 ms frame intervals and on the irregular trace; ratio of game time to real time; identical rest positions; physics steps per frame through a hard hit.
- Confirm by search of the shipped script and by behaviour that no time scale exists: nothing slows or speeds up at release, at impact, or with reduced motion.
- `sh tests/run_all.sh` in the repository (headless physics).

### 3. Performance proxies and glass (about 8 minutes)
- At 1512x754 with device scale factor 2: buffers, passes and estimated memory from the readout's report for High, Medium and Low; compare with P2, P3, P4. One software frame time for High and Medium (P1 is r1's measurement; you only confirm the order of magnitude against r1's file `perf/r2/feel.json`).
- Auto: on a virtual clock feed the page the Mac's first seconds (15 to 44 ms frames with hitches for 5 s, then 16.7 ms): 0 steps, still High after 60 s of game time. Steady 33 ms: it steps down, and not before 6 s. A store holding the old `qr:2` without `qv`: Auto starts on High. `node tools/qa/q_governor.mjs`.
- First seconds (P5): programs, textures and render targets do not grow between the loading screen lifting and the end of the first turn.
- Glass: close-up pictures of the rack on Low, Medium and High at that viewport, post off and as shipped. Judge by eye and say it in words: do Medium's marbles read as clear glass with a sharp refracted image, and how far from High. Compute the three numbers of PLAN2 3.3 yourself.
- High as shipped at 1280x720: look at one picture for depth of field (sharp ring and hands, soft distance), bloom, grain, no seams or halos from the half-size blur, no shimmer between two consecutive frames.

### 4. Online play through the relay (about 14 minutes)
Point your copy's `online.json` at the relay (`graceS` 5 for the timeout cases, the default for one run). Two pages in one browser. Drive them with your own script; use `q_online.py` only as a cross-check.
1. Create a room on page A; the link and the code are shown; `Copy link` works. Open the link on page B: both reach the game; each side shows `You` and `Friend` the right way round; exactly one side can aim.
2. Play a complete game to the game-over card, with misses, single and multiple captures, a shooter that stops inside the ring, and "shoot again". After every turn compare both pages: snapshot hash, scores, every marble's position and tray, whose turn. Count corrections (expected 0 with one engine) and report the relay's messages per second and largest message (limits: 8 a second, 2 KB).
3. The watcher's view: hands and camera follow the shooter's aim (yaw within 0.02 rad inside 500 ms); no input from the watcher changes anything; the watcher cannot shoot.
4. Rematch from the loser's side, then from both sides at once in a second game. The other seat starts.
5. Failure paths, each from a fresh game where needed: reload the watcher during aim; reload the shooter during aim; reload the watcher while a shot is in flight; reload the shooter while its shot is in flight; close one page (banner within 15 s, the "left" card after the grace period, `Keep waiting`, then reopen the link in a new page and continue); both pages reloaded; a third page opening the link gets the "two players" card; stop the relay for 10 s and restart it (both recover); stop it for good (`Connection lost`, `Try again`, `Leave`); `Leave game` from the menu on one side; join by typing the code in lower case; a code nobody created; `?room=` with a malformed code.
6. Hide one page mid-shot (shooter, then watcher) with the page-visibility emulation and confirm the turn still completes on the other page.
7. Send malformed and hostile messages through the relay from a small Node client in the same room (wrong `k`, a `result` from the watcher's seat, positions outside the table, a 100 KB message, garbage): the game ignores them and stays in step.
8. Local play after an online game on the same page (leave, then `Two players`): nothing of the online state remains.
9. Cards at 390x844 and 844x390: nothing clipped or overlapping; every text in Inter at weight 400 or 500 (computed style of every element in the new cards; `q_text.py`); keyboard reaches every control; reduced motion.

### 5. Regression sample (about 4 minutes)
`q_quality.py`, `q_edge.py`, `q_games.py`, `q_compat.py`, `q_load.py` against your server. For every check r1 and r3 reported as changed, read the old and the new version and say whether the change is justified by the plan or weakens the check.

### 6. The README
Follow its "Online play" section literally as far as this machine allows and note every step that is unclear, missing or untrue. Check that it says what was not verified (the Supabase adapter against a real project; two different browser engines; phones; real networks) and the limits by design.

## May drop (say so, in this order)
Section 5's suites beyond `q_edge.py` and `q_quality.py`; case 7; the 844x390 pass; the default-grace run. Never drop: the full online game with per-turn comparison, the reload cases, the not-configured path, your independent timing check.

## Report (`/home/claude/qa2/REPORT.md` and your final message, at most 120 lines)
1. Verdict: ship, ship with notes, or do not ship; one paragraph.
2. What you tested, with the release commit, zip sha256 and your server commands.
3. Results against PLAN2 section 3: every row T1 to T5, P1 to P7, 3.3, N1 to N6 with limit, your measured value, pass, fail or not run.
4. Defects: number, severity (blocks play, wrong but playable, cosmetic), exact steps, expected, seen, evidence path. Suspected cause only if you saw it.
5. Changed checks: justified or weakened, one line each.
6. What could not be tested here and what the user should try first on the Mac and with a real Supabase project (a short ordered list with what to send back: the readout's `Copy report` on High, Auto and Medium after 60 s; a two-device game).


---

## Appendix (added by the dispatcher after r3-online)
- Release under test: `/home/claude/marbles_src/release/marbles-site.zip`, sha256 `01951ca61372c468ddcc84ca3ad5f23ccfb86de2baef5f4c66a07cc055a59a87`, 4,244,868 B, from master `0634c17`. Main bundle `app.bec5392b.js`; split chunks `net.NRMNR7UB.js`, `net_supabase.6NJCVGHD.js`, `chunk.73S35ZUP.js` (106 B, preloaded). `online.json` points at the live Supabase project (public URL + publishable key, aimHz 4).
- Dispatcher rulings: N4 aim-follow (0.02 rad within 500 ms) is judged on real devices; on this machine report the message arrival time and the frame time separately. N6 is judged on online play's own share (14.1 KB against cefa71a); report the total growth against 6095035 (17.6 KB) as a note.
- Checks r3 changed (judge each: legitimate or weakened): check_release.py (chunks, online.json, new chunk checks, first-load bytes, referenced-file rule), q_release.py (expected requests include the 106 B chunk), urlscan.py (three INERT strings from @supabase/realtime-js), q_text.py (online cards, data-raw codes and links, polling waits), new q_online.py (1.2 s pause before aiming).
- Ran on the final bundle by r3: check_release, q_release, q_games, t_misc, q_online. Ran one edit earlier (only the online aim ease differs): run_all, q_quality, q_text, q_compat, q_edge, q_load, t_flow x2, net tests. Not run by anyone in round 2: q_perf, t_vis, t_real, browser_realtime, q_look, measure.py, sub-folder serving.
- Never exercised end to end: typing a room code to join; Reconnecting / Connection lost / Try again in a live session; sync catch-up with a shot in flight; page hidden mid-shot; correction glide. Prioritise the first three through the local relay (tools/net/relay.mjs, which can drop a client).
- Live Supabase: one short headless game passed for r3. You may play ONE more short game through the real project; keep traffic small; change no project setting.
- Machine: two cores, software rendering, ONE browser job at a time. Budget about 45 minutes.
