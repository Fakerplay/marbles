# r2-net: the online-play module, its transports, a test relay, headless tests

You are an engineer on "Marbles", a first-person marble ring game shipped as a static site (three.js, no server). You build the networking for two-player online play as a self-contained module. Another engineer (r3) wires it into the game afterwards; a third (r1) is editing `src/main.js` right now. Read `PLAN2.md` sections 2, 3.4, 4, 5, 6 and 7 first: section 4 is the protocol you implement, exactly. Budget: 50 minutes. Stop at the budget and report.

## Setup and limits
- `git -C /home/claude/marbles_src worktree add /home/claude/wt2/r2-net -b r2-net`, work only there, with your own `node_modules` (`npm install` inside the worktree). Node is v22 (global `WebSocket` client, `node:test` available).
- You create new files only: `src/net.js`, `src/net_supabase.js`, `tools/net/relay.mjs`, `tools/net/t_proto.mjs`, `tools/net/t_lockstep.mjs`, `tools/net/t_relay.mjs`, `tools/net/t_supabase_stub.mjs`, `briefs/r2-interfaces.md`. You may edit `package.json` and `package-lock.json` (dependencies only). You touch no other existing file. `src/physics.js` is read-only.
- No browser. Not once: r1 has the only browser slot in this wave. Everything you write must run in Node and in a browser unchanged (`net.js` imports nothing from three.js or the DOM; clock, timers, storage and transport are injected).
- Ports 8805 to 8808.

## Read the Supabase documentation before writing the adapter
Use web search and fetch on supabase.com/docs: Realtime Broadcast, Presence, limits, settings, and the JavaScript client reference. Do not write any call from memory. Find out and write down in `briefs/r2-interfaces.md`, with page and date: how a client subscribes to a public channel with only the project URL and the publishable (anon) key; how broadcast is sent and received and whether the sender gets its own messages; how presence is tracked and read; what a client sees on disconnect and whether it rejoins by itself; the Free plan limits and how messages are counted (per send or per delivery); whether the Realtime client can be installed alone, without the rest of the client library, and how big it is when bundled (`node_modules/.bin/esbuild --bundle --minify`). Choose the smallest official package that does the job and pin its exact version.

## Must do, in this order

### 1. `src/net.js`: protocol core (pure)
```
export const PROTO=1
export const q3=x=>Math.round(x*1000)/1000            // the rounding of every number in a snapshot's game part
export function makeCode(rnd=Math.random)             // 5 letters of ABCDEFGHJKLMNPQRSTUVWXYZ
export function normCode(text)                        // -> 'KQXMB' or null (trims, upper-cases, accepts a whole link with ?room=)
export function hashOf(S)                             // FNV-1a 32 of JSON.stringify(S), as 8 hex characters
export function diffGame(a,b)                         // -> {maxErr, captures:boolean}: largest |difference| in m and pos; any o, score or shape difference
export function validate(msg)                         // -> msg or null (PLAN2 section 4, Validation)
export async function loadConfig(url='online.json',fetchFn)   // -> {transport,url,key,aimHz,graceS}; never throws; 'none' when missing or invalid
export function createRoom({transport,clock,storage,cfg,newGame,pid?,name?}) -> room
```
- `clock={now(),setTimeout(fn,ms),clearTimeout(id)}`; `storage={getItem,setItem,removeItem}` (the game passes `sessionStorage`); `newGame(starterSeat) -> game` is the game's function that makes the `game` part of a fresh snapshot (rack positions).
- `room.join(code)`, `room.leave()`, `room.aim({yaw,cock})` (throttled to `cfg.aimHz`, dropped when unchanged), `room.shot({x,y,yaw,c})`, `room.rested({cur,phase,game})` (called by the game on BOTH sides when its simulation of turn `k` rests, with the next state as that side computed it), `room.rematch()`, `room.on(fn)`, `room.state` (`{status,code,seat,k,cur,myTurn,peer:{present,name,awayS},S,corrections,sent,received,lastError}`).
- Events to the game: `status`, `start {S,seat}`, `sync {S,flying,reason}` (replace the table with `S` now), `aim {yaw,cock}`, `shot {x,y,yaw,c}`, `adopt {S,corrected,maxErr}` (turn finished: apply `S`; emitted on the shooter's side too, with its own rounded snapshot), `rematch-offer`, `error`.
- Implement section 4 to the letter: envelope, reliable resend and dedupe, the hello / sync / full / start rules, the turn rules including `result` before `shot`, the precedence order when snapshots disagree, every timeout, rematch, the statuses. Persist `{pid,code,seat,S}` to `storage` on every adopted snapshot. Keep every time constant in one exported object `T` so tests can shorten them.
- If section 4 is ambiguous or wrong somewhere, choose, implement, and write the case and your choice at the top of `briefs/r2-interfaces.md`. Do not leave a case unhandled.

### 2. Transports behind one interface
```
T.join(room,{pid,t0,name}) -> Promise    T.send(msg)    T.leave()
T.onMessage(fn(msg))    T.onPresence(fn([{pid,t0,name}]))    T.onStatus(fn('connecting'|'open'|'closed',detail))
```
Messages are never echoed to the sender. A transport does not reconnect by itself: the room does, by the schedule in section 4 (if the Supabase client insists on rejoining by itself, make the adapter present one consistent picture and describe it).
- `createMockHub({seed,latency:[min,max],loss,dup,reorder})` in `net.js`: in-memory, driven by the injected clock, with `hub.connect()` giving a transport and `hub.cut(pid)` / `hub.heal(pid)`.
- `relayTransport(url)` in `net.js`: WebSocket to the test relay. About 40 lines.
- `src/net_supabase.js`: `export async function supabaseTransport({url,key})`. `net.js` reaches it only through `await import('./net_supabase.js')` inside `createTransport(cfg)`, so the game's main bundle never contains the client library. One channel `marbles:<CODE>`, one broadcast event name, presence tracked once per join and never updated. Cite the documentation pages and the date in a comment at the top.
- `export async function createTransport(cfg)` picks by `cfg.transport`; `'none'` returns null.

### 3. `tools/net/relay.mjs`: the test relay
`node tools/net/relay.mjs --port 8805` : WebSocket rooms by path or first message, forwards every message to the other members of the room, announces joins and leaves (close or 10 s silence), prints one line per room on exit with messages per second (peak over any 1 s) and the largest message. Flags for tests: `--latency MS`, `--loss P`. Either write the WebSocket server with Node's own modules or add `ws` as a dev dependency; it must start after a plain `npm install` in the repository. It is a test tool and is never part of the release.

### 4. Tests (each prints PASS or FAIL lines and exits non-zero on failure)
- `tools/net/t_proto.mjs`: check N1 of PLAN2 3.4 on the mock hub with a virtual clock and a toy game (a `rested` that moves numbers deterministically, and on a chosen fraction of turns gives the watcher a different result so `corrected` is exercised). Also single cases, one PASS line each: both join at once; join by code with nobody there; third joiner gets `full`; `result` arrives before `shot`; `shot` lost and resent; shooter leaves after `shot` (the watcher's provisional result stands and the shooter adopts it on return); shooter returns with its own result after the watcher went provisional; watcher reloads mid-shot (fresh room object, same storage); both reload; a stranger takes the vacant seat; rematch from either side and from both at once; own socket cut for 20 s and for 90 s; invalid and oversized messages are dropped; aim never exceeds `aimHz`.
- `tools/net/t_lockstep.mjs`: check N2. Use `body`, `launchShot`, `stepFrame`, `moving`, `RING`, `START`, `MR`, `SR`, `N` from `src/physics.js`. Side A keeps its bodies and overwrites `x`,`y` with the rounded values after each shot (the physics notices overwritten positions; read `sync` and `init` in `physics.js`); side B builds fresh bodies from the snapshot each turn; A steps at 1/60 s frames, B at irregular 5 to 90 ms frames. 50 chained shots with seeded aims, captured marbles removed as the game does (a marble whose centre is outside the ring radius when all rest is out). Note that the module keeps one accumulator for all bodies: run the two sides one after the other per shot, or in two module instances (`import('../../src/physics.js?b')`). If the rest states differ, find which state leaks and say what r3 must do.
- `tools/net/t_relay.mjs`: check N3; it starts the relay itself on port 8806 and stops it.
- `tools/net/t_supabase_stub.mjs`: drive `supabaseTransport` against a stub that offers exactly the calls the documentation shows, and check join, send, receive, presence list and leave. This proves only that the adapter is consistent with what you read; say so.

### 5. `briefs/r2-interfaces.md` (at most 80 lines) and merge
Exports with signatures; every event with its fields and when it fires; what the game must do on each (in order); how to run the relay and each test; what you learned from the documentation with links and date; bundled sizes of `net.js` alone and of `net_supabase.js` with its library; open points. Then: `git merge master` in the worktree, re-run the four tests and `sh tests/run_all.sh`, and in `/home/claude/marbles_src`: `git merge --no-ff r2-net` (if `index.lock` exists wait 20 s and retry), then `npm install --no-audit --no-fund` there. Never `npm ci` there: r1 may be using that `node_modules`.

## May drop (say so)
`--latency` and `--loss` on the relay; the 90 s cut case; `t_supabase_stub.mjs` if the documentation leaves the client surface unclear (then describe what is unclear). Never drop: N1's random sessions, N2, the Supabase adapter itself.

## Must not
Start a browser. Edit any existing source file. Put a secret anywhere: the publishable key is public by design and comes only from `online.json`. Fetch the client library from a CDN at run time. Add accounts, tables or anything beyond Broadcast and Presence; if you conclude the design cannot work without more, stop and report why.

## Report
PLAN2 section 7. Line 3: N1 (sessions, turns, failures, simulated worst time to converge after a rejoin), N2, N3 (peak messages per second, largest message), the stub test, sizes. Line 6 must say that the Supabase adapter has never met a real project. Add the documentation facts that differ from what PLAN2 assumes.
