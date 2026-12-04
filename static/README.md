# Marbles: putting the site online

This package is the whole game as a static website. It needs no server software, no database and no build step on the host.

## What to upload

Upload the **contents** of the `www` folder (not the folder itself) to the place on your host that serves web pages. That is all the site needs.

- It works at the top of a domain (`https://example.com/`) and in any sub-folder (`https://example.com/games/marbles/`): every address inside the site is relative.
- Serve it over HTTPS. The game itself asks for nothing that strictly needs it, but browsers treat plain HTTP pages as not secure, and `Copy report` in the performance readout can only write to the clipboard on HTTPS (on HTTP it shows the text to copy by hand instead).
- The game never contacts any other website: the 3D engine, the font and all pictures are in the folder. There are no cookies, no analytics and no service worker. The only thing stored on the player's device is their settings and best score.
- `app.<hash>.js` must be served as JavaScript (`text/javascript`), or browsers refuse to run it. Every ordinary static host does this already. The other files are not sensitive to their type: pictures are loaded as pictures and data is read as raw bytes.
- `README.md`, `CREDITS.md` and the `hosting` folder are for you; they do not need to go online.

## Caching

The site is correct with no cache settings at all. If your host lets you set them, only two files must **not** be cached for long, because they tell the browser which versions of everything else to load:

- `index.html`
- `assets/manifest.json`

Send those with `Cache-Control: no-cache`. Everything else can be cached for a year (`Cache-Control: public, max-age=31536000, immutable`): the bundle has a hash in its name, and assets, fonts and icons are requested with `?v=<hash>`, so a changed file always gets a new address.

When you publish a new version, upload all of `www` again; `index.html` goes last.

The `hosting` folder has optional samples that set this up, switch on compression for the text files and set the content types: `_headers` (Netlify and Cloudflare Pages), `.htaccess` (Apache) and `nginx.conf` (nginx). They are starting points written from each server's documentation and have not been run on those servers, so check the response headers after you install one. The site does not depend on them.

## Sharing previews and the site address

Link previews on social networks and chat apps only work with full addresses. If you know where the site will live, rebuild with that address:

```
python3 build.py --release --site-url https://example.com/games/marbles/
```

This writes the canonical link, `og:url` and full addresses for the preview picture into `index.html`. Without `--site-url` the page still works everywhere; only link previews may come out without a picture. Rebuilding needs the source repository with Python 3, Node and npm; the new package appears in `release/`.

## Browsers: what was tested and what was not

- **Tested:** only Chromium, headless (no window), on software rendering (no graphics chip), driven by automated tests. That is the only place this release has ever run.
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

See `CREDITS.md` (also online as `CREDITS.txt`) for the licences of three.js, Inter and the Poly Haven and MakeHuman assets.
