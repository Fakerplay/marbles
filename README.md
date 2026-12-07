# Marbles

A first-person kanche (Indian marble) ring game for the browser, built with three.js. Flick your shooter at the chalk ring and knock the marbles out. Play solo, two players on one device, or online with a friend by sharing a link.

## Run it locally

You need Node.js 18 or newer and Python 3.

```
npm ci
python3 build.py                 # development build into site/
python3 -m http.server 8000 --directory site
```

Then open http://localhost:8000. Add `#dbg` to the address to expose the debug hook (`window.__d`) that the tests use, and `?stats=1` (or press F) for the performance readout.

## Build the website

```
python3 build.py --release       # release/www (the site), release/marbles-site.zip, release/README.md
```

Upload the contents of `release/www` to any static host (Netlify, Cloudflare Pages, GitHub Pages and so on). `release/README.md` covers hosting, caching and what has been tested.

## Online play

Online rooms run on Supabase Realtime (Broadcast and Presence; no database tables). The project URL and the publishable key live in `static/online.json`, which is copied into the site. Both values are public by design. To use your own project, put its URL and publishable key there, or set `"transport":"none"` to switch online play off.

## Where things are

| Path | What it is |
|---|---|
| `src/main.js` | The game: scene, hands, input, rules, powers, emotes, the marble jar |
| `src/physics.js` | Deterministic marble physics (fixed 1/480 s step) |
| `src/net.js`, `src/net_supabase.js` | The online room protocol and the Supabase transport |
| `src/quality.js`, `src/diag.js` | Graphics tiers with the Auto governor, and the performance readout |
| `src/head.html` | Page markup and styles |
| `shared/assets/`, `assets_src/` | Textures, sky and hand mesh (CC0), and their sources |
| `static/` | Fonts, icons, credits and hosting samples for the release |
| `tests/`, `tools/` | Headless physics tests, browser test suites, build and measurement tools |
| `PLAN.md`, `PLAN2.md`, `briefs/` | Design and engineering notes from each round of work |

## Tests

```
sh tests/run_all.sh                                   # physics, headless
node tools/net/t_proto.mjs                            # online protocol, headless
python3 -m pip install playwright && python3 -m playwright install chromium
MARBLES_URL=http://localhost:8000/ python3 tools/qa/q_fun.py    # one of the browser suites (see tools/qa and tools/ux)
```

Run browser suites one at a time against a running build.

## Credits

three.js (MIT), Inter (SIL OFL), textures and sky from Poly Haven (CC0), hand from the MakeHuman base mesh (CC0). Full texts are in `static/CREDITS.md`.
