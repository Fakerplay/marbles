# r2-net interfaces (online play): what r3 integrates

## Choices where PLAN2 section 4 was silent or would not work (all implemented)
1. `ack` is `{t:'ack',to,a}` (`a` = the `i` it acknowledges). `i` starts at `(now % 1e9)*1000`, so a reloaded tab never reuses a number.
2. `ping` and `hello` carry `have:{g,t,k,h,a}` (`a`=1 when `by===sh`); the plan's flat `g,k,h` cannot rank two games and `t` clashes with the envelope.
3. Host election: the first member hosts after 3 unanswered hellos (4.5 s), or at once when every other member said `hello` with `have:null` (about 300 ms in practice).
4. The host's first snapshot is tentative until the `start` is acknowledged: any `sync` beats it, and of two tentative starts the older `(t,g)` wins. Without this a newcomer's new game would replace a game in progress ("newer game wins").
5. `g` is `<6 hex>.<n>`; `n` counts games in the room and seat `n % 2` starts (snapshots have no "starter" field).
6. No shot before the other seat is known to hold my snapshot (`settled`): after a start, a reconnect, the peer's return or a provisional result, `myTurn` stays false until an ack, ping, hello or sync shows equality.
7. A seat is vacant for a stranger only if its holder is out of Presence, said `bye`, or was silent 30 s (`T.vacant`). 12 s of silence gives the banner, not the seat: with 20% loss two lost pings would otherwise hand the seat over.
8. Equal `k`, different hash, same `a`: the higher hash wins (only makes the order total). After `hello` with an equal snapshot and nothing in flight the answer is a `ping`, not a `sync`.
9. A result that arrives while the game still simulates is held until `rested()`, at most 15 s (`T.holdMax`). The watcher's 5 s wait restarts every 5 s with a `hello` while the shooter is present; a provisional result is taken only when the shooter is away.
10. Aim messages give way when the room already carried 5 messages in the last second (`T.roomRate` 8), so shot, result, acks and a ping fit in N3's limit.
11. Reliable messages do not use up their 8 tries while the socket is closed, and get 3 more after a reconnect.

## Exports of `src/net.js` (no DOM, no three.js)
`PROTO`, `T` (every time constant, ms), `LIM`, `q3(x)`, `makeCode(rnd?)`, `normCode(text)`, `hashOf(S)`, `diffGame(a,b)->{maxErr,captures}`, `validate(msg)`, `validSnap(S)`,
`loadConfig(url='online.json',fetchFn?) -> {transport:'none'|'supabase'|'relay',url,key,aimHz,graceS}` (never throws), `createTransport(cfg) -> transport|null` (async; imports `./net_supabase.js` only for `supabase`),
`createMockHub({seed,latency:[min,max],loss,dup,reorder,clock}) -> {connect(),cut(pid),heal(pid),members(room),stats}`, `relayTransport(url)`,
`createRoom({transport,clock:{now,setTimeout,clearTimeout},storage,cfg,newGame(starterSeat)->game,pid?,name?,rnd?}) -> room`.
`src/net_supabase.js`: `supabaseTransport({url,key}, deps?) -> transport`. Transport: `join(room,{pid,t0,name})->Promise`, `send(msg)`, `leave()`, `onMessage(fn)`, `onPresence(fn)`, `onStatus(fn)`.

## room
- `await room.join(codeOrLink)` -> `true` open, `false` first try failed (it keeps retrying), `null` invalid code. One room object per join; after `lost`, `full` or `leave()` make a new one.
- `room.leave()` (says `bye`, forgets room and snapshot), `room.bye()` (call on `pagehide`; keeps everything), `room.halt()` (stop silently, keep storage).
- `room.aim({yaw,cock})` every frame is fine (throttled, dropped when unchanged, last value always sent). `room.shot({x,y,yaw,c}) -> boolean`: the exact `launchShot` arguments; `false` = not allowed now, do not launch.
- `room.rested({cur,phase,game})`: call on BOTH sides when the simulation of the shot in flight rests, with that side's own next state. `room.rematch()`.
- `room.state`: `{status,code,seat,k,cur,myTurn,peer:{present,name,awayS},S,flying,pid,corrections,sent,received,lastError}`. Enable input only when `status==='playing' && myTurn`.
- `room.on(fn)` -> unsubscribe. Events (`ev.type`):

| Event | Fields | The game must |
|---|---|---|
| `status` | `status,awayS,peer` | redraw the banner or card. Fires on every change and once a second during `peer-away` |
| `start` | `S,seat` | build a fresh table from `S.game` (positions come from `S`, never from a local rack), reset scores, `S.cur` shoots |
| `sync` | `S,flying,reason` (`restore`,`join`,`behind`,`authoritative`,`resume`) | stop any simulation, rebuild bodies from `S` now. If `flying`: launch that shot and call `rested()` when it rests (when `S.cur===seat` it is my own shot again) |
| `aim` | `yaw,cock` | drive the first-person view of the opponent's turn |
| `shot` | `x,y,yaw,c,k` | `launchShot(shooter,x,y,yaw,c)` from the current `S`, simulate on the own clock, then `rested()` |
| `adopt` | `S,corrected,maxErr,provisional` | the turn is over: set every body to `S.game` (also on the shooter's side: these are the rounded numbers), next turn per `S.cur`, `S.phase` |
| `rematch-offer` | `g` | show that the opponent wants a rematch |

Statuses: `off connecting waiting starting playing peer-away peer-left over reconnecting lost full closed`. `S.names[1-seat]` is the opponent's name.
Storage key `marbles.net.v1` = `{pid,code,seat,S}`, written on every adopted snapshot; pass `sessionStorage`. A reload: new room, `join(same code)` emits `sync/restore` at once.
Page hidden mid-shot: run the shot to rest at once and call `rested()`. `newGame(starter)` returns `{m:[[x,y,-1]x13],pos:[null,null],score:[0,0],st:[{shots:0,hits:0,best:0}x2]}`.

## Build (r3)
esbuild inlines `import('./net_supabase.js')` unless the build uses `--splitting --format=esm` or marks it external and builds it as a second entry. Minified sizes (esbuild 0.24, 4 Dec 2026): `net.js` for the game 16.7 KB (7.0 KB gzip; 18.3 KB with the mock hub); `net_supabase.js` with `@supabase/realtime-js` 2.120.0 (pinned, exact) 61.3 KB (18.1 KB gzip). If N6 counts raw bytes, load `net.js` itself with `import()` when the Online card opens. The bundle contains no CDN address; the library's Web Worker (which would fetch from another host) is off by default and not used.

## Run
`node tools/net/relay.mjs --port 8805 [--latency MS] [--loss P]` (prints one line per room on SIGTERM). `node tools/net/t_proto.mjs` (N1; `SESSIONS=20`, `ONLY=cases|random`, `SEED=`, `TRAIL=1`), `node tools/net/t_lockstep.mjs` (N2), `node tools/net/t_relay.mjs` (N3, port 8806), `node tools/net/t_supabase_stub.mjs`.
Live: `SUPABASE_URL=... SUPABASE_KEY=... NODE_USE_ENV_PROXY=1 node tools/net/live_supabase.mjs` (about 40 messages; passed once against the real project on 4 Dec 2026).

## Supabase Realtime, as documented on 4 Dec 2026
- Subscribe with URL and publishable key only: `new RealtimeClient('https://<ref>.supabase.co/realtime/v1',{params:{apikey}})`, `client.channel(name,{config:{broadcast:{self:false,ack:false},presence:{key}}})`, `.subscribe((status,err)=>...)` with `SUBSCRIBED | TIMED_OUT | CLOSED | CHANNEL_ERROR` (package README and source). Keys are `sb_publishable_...`; the docs say `anon` keys are being retired.
- Broadcast: `.on('broadcast',{event},cb)`, `.send({type:'broadcast',event,payload})`; "By default, broadcast messages are only sent to other clients" (https://supabase.com/docs/guides/realtime/broadcast). `send()` on a channel that is not joined silently falls back to an HTTP request; the adapter never sends then.
- Presence: `.on('presence',{event:'sync'},cb)`, `presenceState()` -> `{key:[payload]}`, `track(payload)` (https://supabase.com/docs/guides/realtime/presence).
- Disconnect: the client reconnects and rejoins by itself (1, 2, 5, 10 s; not while the page is hidden). The adapter makes one client per join and disconnects it for good at the first non-`SUBSCRIBED` status or failed heartbeat, so the room's schedule is the only one.
- Free plan (https://supabase.com/docs/guides/realtime/limits): 200 connections, 100 messages/s, 100 joins/s, 20 presence messages/s, 5 presence calls per client per 30 s, 256 KB payload, 2 million messages a month. **Counting is per delivery**: one broadcast = 1 sent + 1 per receiver (https://supabase.com/docs/guides/platform/manage-your-usage/realtime-messages; settings page: rolling average over a minute). A two-player room at N1's average of 2.9 messages/s therefore costs about 6 of the 100; about 15 rooms playing at once, 8 if all aim at the same moment.
- "Allow public access to channels" is on by default and must stay on (https://supabase.com/docs/guides/realtime/settings). Protocol: https://supabase.com/docs/guides/realtime/protocol (heartbeat every 25 s).
- The Realtime client installs alone: `@supabase/realtime-js` (dependencies `@supabase/phoenix`, `tslib`); no need for `@supabase/supabase-js`.

## Open points
- The live test ran from Node through this machine's proxy, never in a browser, and never with a tab in the background (browsers slow timers there; the library offers a `worker` option for heartbeats, unused).
- How long Supabase keeps a crashed tab in Presence was not measured; the 12 s ping silence is what shows "peer-away".
- `package.json` has no `"type":"module"`, so Node prints a harmless warning for every test that imports `src/*.js`.
- A modified client can cheat and anyone with the link can take a vacant seat (by design; README).
