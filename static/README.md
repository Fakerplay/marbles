# Marbles: putting the site online

This package is the whole game as a static website. It needs no server software, no database and no build step on the host.

## What to upload

Upload the **contents** of the `www` folder (not the folder itself) to the place on your host that serves web pages. That is all the site needs.

- It works at the top of a domain (`https://example.com/`) and in any sub-folder (`https://example.com/games/marbles/`): every address inside the site is relative.
- Serve it over HTTPS. The game itself asks for nothing that strictly needs it, but browsers treat plain HTTP pages as not secure, and `Copy report` in the performance readout can only write to the clipboard on HTTPS (on HTTP it shows the text to copy by hand instead).
- Solo and two players on one device never contact any other website: the 3D engine, the font and all pictures are in the folder. Only online play talks to one other address, your Supabase project (see "Online play" below). There are no cookies, no analytics and no service worker. The only things stored on the player's device are their settings and best score, and during an online game the room they are in (in the tab's session storage, gone when the tab closes).
- `app.<hash>.js` and the files `chunk.<hash>.js`, `net.<hash>.js` and `net_supabase.<hash>.js` are the game's code. The last two are only fetched when someone plays online.
- The `.js` files must be served as JavaScript (`text/javascript`), or browsers refuse to run it. Every ordinary static host does this already. The other files are not sensitive to their type: pictures are loaded as pictures and data is read as raw bytes.
- `README.md`, `CREDITS.md` and the `hosting` folder are for you; they do not need to go online.

## Caching

The site is correct with no cache settings at all. If your host lets you set them, only two files must **not** be cached for long, because they tell the browser which versions of everything else to load:

- `index.html`
- `assets/manifest.json`

Send those with `Cache-Control: no-cache`. `online.json` (the online play settings) is best not cached at all (`Cache-Control: no-store`), so a change to it takes effect on the next visit. Everything else can be cached for a year (`Cache-Control: public, max-age=31536000, immutable`): the bundle has a hash in its name, and assets, fonts and icons are requested with `?v=<hash>`, so a changed file always gets a new address.

When you publish a new version, upload all of `www` again; `index.html` goes last.

The `hosting` folder has optional samples that set this up, switch on compression for the text files and set the content types: `_headers` (Netlify and Cloudflare Pages), `.htaccess` (Apache) and `nginx.conf` (nginx). They are starting points written from each server's documentation and have not been run on those servers, so check the response headers after you install one. The site does not depend on them.

## What changed in this release

- The game runs at real-time speed at any frame rate. Before, a slow frame made the marbles move in slow motion and a fast one made them catch up, which looked like random speed-ups.
- No more slow motion on a hard hit. A hard hit keeps its dust, sound and camera push.
- `High` draws at most 1.5 screen pixels per page pixel (was 2) and does its depth-of-field blur at half size, which should roughly halve its cost on a Retina screen. `Auto` no longer judges the device during the first seconds after loading.
- On `Medium` the marbles are glass again (they bend the picture behind them, as on `High`).
- Online play: two people on two devices, through a shared link (below).

## Online play

Online play lets two people play one game on two devices: one creates a room and sends the link, the other opens it. The site works without it: if it is not set up, `Play online` explains that and solo and two players on one device work as usual.

It needs a free Supabase project, used only for its Realtime service (Broadcast and Presence: the two browsers send each other short messages through it). No tables, no policies, no accounts, no server code. The game state lives in the two browsers.

### How rooms work

- `Play online`, then `Create a room`, gives a five-letter room code and a link like `https://example.com/?room=KQXMB`. The game starts as soon as a second person opens the link (or types the code under `Room code` and chooses `Join`).
- Turns go back and forth as in two players on one device. While it is the friend's turn, you see their aim move live in your own view.
- A room has two seats. A third person who opens the link sees "This room already has two players."
- Seats: a player who reloads the page or loses the connection keeps their seat and comes back to the same game with the same link. The seat is only given to a newcomer once its holder has left the room, chosen `Leave`, or been silent for 30 seconds. So anyone with the link can take a seat that has been empty that long.
- If the friend disconnects, a line counts down `Friend disconnected · waiting 0:59`; after a minute a card says `Your friend left` and offers `Keep waiting` or `Leave`. The room stays open as long as either page is open.
- Limits by design: the browser of the player who shoots is trusted (a modified browser could cheat), anyone with the link can take an empty seat, and there is no shot clock.

### Setting it up (once, about ten minutes)

1. Create a free account at supabase.com and create a new project from the Dashboard of your organization. Any name will do. If the form asks for a password or a region, keep the password somewhere safe (the game never needs it) and choose a region close to your players.
2. In the project, open the **Connect** panel (or **Settings > API Keys**). Copy two values: the **Project URL** (`https://<something>.supabase.co`) and the **Publishable key** (it starts with `sb_publishable_`). Supabase's documentation says the publishable key is safe to expose in a web page: it is meant to be public. Never put a secret key (`sb_secret_...`) or the database password into the site.
3. Put both into the file `online.json` beside `index.html`, exactly like this, with your own values:

```
{"transport":"supabase","url":"https://<your-project>.supabase.co","key":"sb_publishable_...","aimHz":4}
```

4. Leave Realtime switched on, and leave **Allow public access to channels** on in the project's Realtime settings (it is on by default). The game joins public channels; with private-only channels it cannot connect.

That is all: no table, policy or function to create.

To switch online play off again, put `{"transport":"none"}` into `online.json`. To move to another Supabase project, change the two values; nothing else in the site refers to the project. A missing or broken `online.json` counts as switched off.

This release's `online.json` already points at the project created for it (`https://tkdqsawyspnqjhjdxhyu.supabase.co`).

### What it costs: the Free plan

Supabase counts every message delivered: one message from one player to the other counts twice (once sent, once received). The Free plan allows 100 messages a second for the whole project, 200 connections at once, and 2 million messages a month (Supabase's Realtime limits and usage pages, read on 4 December 2026).

Measured in the tests (4 December 2026, with `"aimHz":4`): two browser pages playing through a test relay sent 0.8 to 0.9 messages a second on average and at most 6 in any one second; Supabase counts that as about 1.7 and 12. Those test players barely moved their aim. Players who move their aim the whole time they aim send more: about 3 messages a second on average in the protocol tests, which Supabase counts as about 6. So the Free plan's 100 a second carries **roughly 15 to 20 rooms playing at the same time** (fewer, about 8, in the unlucky moment when every room sends its busiest second at once), and its 2 million messages a month last for roughly 90 hours of play in total (more if players aim calmly). Past those limits Supabase slows or refuses messages; the game then shows `Reconnecting…` or `Connection lost` rather than failing silently. Lowering `aimHz` (1 to 6, messages a second while aiming) saves messages; the friend's view of your aim then moves in larger steps.

### Trying it

Open the site in two browser windows (or on two devices), choose `Play online` and `Create a room` in one, copy the link and open it in the other. Two tabs of the same window work too.

What a player sees when it is not set up: `Play online` opens a card that says "Online play isn't set up on this site yet. Local games work as usual." and a `Back` link.

### What was verified and what was not

- **Verified:** the protocol on a simulated network with delay, loss, duplicates and disconnects (200 sessions); two Node programs through a local test relay; two browser pages through a local test relay, playing a whole game, a rematch, a reload in the middle of a game and a closed page; only in Chromium, headless, on one machine. One short game (three turns) was also played between two headless Chromium pages through the real Supabase project on 4 December 2026: both pages agreed after every turn and an aim reached the other page in about 0.13 seconds.
- **Not verified:** two different browser engines against each other (for example Safari against Chrome), real phones, real mobile or home networks, a tab left in the background for a long time, and how the Free plan's limits behave under many rooms at once.

## Sharing previews and the site address

Link previews on social networks and chat apps only work with full addresses. If you know where the site will live, rebuild with that address:

```
python3 build.py --release --site-url https://example.com/games/marbles/
```

This writes the canonical link, `og:url` and full addresses for the preview picture into `index.html`. Without `--site-url` the page still works everywhere; only link previews may come out without a picture. Rebuilding needs the source repository with Python 3, Node and npm; the new package appears in `release/`.

## Browsers: what was tested and what was not

- **Tested:** Chromium, headless (no window), on software rendering (no graphics chip), driven by automated tests. The previous release was also played on a Mac in Chrome (Apple graphics chip), which is where the frame rates that this release fixes were measured; this release itself has not run there yet.
- **Expected to work, but not yet run:** Chrome and Edge on real hardware (desktop and Android), Safari 16.4 or later on macOS and iOS, Firefox 115 or later. None of them has been tried, no real graphics chip and no real phone has run the game, and no frame rate has been measured anywhere.
- **WebGL 2 is required.** Without it, or when the graphics driver refuses to start, the page shows a plain card, "This browser can't run Marbles", and runs no game code. Browsers too old for JavaScript modules get the same card.
- Browsers that know modules but are older than the versions above (roughly 2017 to 2021) can stay on the loading screen instead of showing the card.

Two things to know about the `Graphics` setting:

- When `Auto` has settled on `Low`, the game remembers it and loads the smaller textures on the next visit. Choosing `Auto` again in the menu resets that.
- A phone in a power-saving mode that caps the frame rate can make `Auto` settle on `Low`. If that happens, choose `Medium` by hand.

## Known issues

- `High` on a phone can use about 430 MiB of graphics memory (an estimate; never measured on a phone). `Auto` never selects `High` on a phone; choose it by hand only on a recent one.
- On `Low` the marbles read as painted balls with a sharp glint rather than glass, the shooter shows a thin blue arc on its lower rim, shadows are blocky and the hands receive no shadow.
- Some controls are smaller than the usual 44 px touch target: the `Graphics` and `Performance readout` switches in the menu (38 px) and the buttons of the readout (28 to 30 px).
- `Auto` takes one step down at a time and needs about 180 slow frames for each step (roughly 10 seconds at 20 frames per second, longer on a slower device), so a weak device can take a minute or more to settle. A device that manages fewer than two frames per second steps down after eight such frames.
- On a phone held sideways with the performance readout open, the readout can cover the pull gauge and the score callout. Close it while playing.
- On a display or power-saving mode capped at 30 frames per second, `Auto` steps down to `Low` although stepping down cannot help there.

## Testing on a real device, and what to send back

The game has never run on a real graphics chip or a real phone, so reports from your devices decide the final quality settings.

1. Open the site on the device. To show the performance readout, add `?stats=1` to the address (for example `https://example.com/?stats=1`), or open `Menu` and set `Performance readout` to `On`, or press `F` on a keyboard.
2. Leave `Graphics` on `Auto`. Start a two-player game and play for about two minutes: aim, take four or five shots, and let the marbles roll to a stop each time.
3. Open the readout and choose `Copy report`. Paste the text into a message.
4. If you have time, repeat with `Graphics` set to `Low`, `Medium` and `High` (reload when the menu offers `Reload now`), and copy a report for each.

Please send back, for each device:

- the copied report text, unedited (it holds the frame rate, slowest frame, quality mode and the step Auto settled on, resolution, draw calls, triangles, memory estimate, the name of the graphics chip and the browser version);
- the device model, and the browser if it is not the built-in one;
- how it felt in your own words: smooth, or stuttering, and when (while aiming, while marbles roll, on the first shot only);
- anything that looked wrong, with a screenshot if you can: missing ground or hands, black or pink surfaces, flicker, text that is cut off or in the wrong font;
- how long the loading screen stayed up, roughly, and on what connection (Wi-Fi or mobile data);
- whether sound played after the first tap, and whether the phone got noticeably warm.

## Credits

See `CREDITS.md` (also online as `CREDITS.txt`) for the licences of three.js, the Supabase Realtime client, Inter and the Poly Haven and MakeHuman assets.
