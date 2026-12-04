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

## Supported browsers

- Supported: current Chrome and Edge on desktop and Android (version 100 or later), Safari 16.4 or later on macOS and iOS, Firefox 115 or later. WebGL 2 is required.
- Without WebGL 2, or in a browser too old for ES modules, the page shows a plain failure card and runs no game code.
- Verified in this effort: Chromium, automated, on software rendering. Firefox and WebKit are run through Playwright if they can be installed here; otherwise they are covered by a written code review. Safari on a real iPhone and any real GPU remain unverified until the owner tests with the readout; the README and the device test guide say so.

## Testing on a real device, and what to send back

The game has never run on a real graphics chip or a real phone, so reports from your devices decide the final quality settings.

1. Open the site on the device. To show the performance readout, add `?stats=1` to the address (for example `https://example.com/?stats=1`), or open `Menu` and set `Performance readout` to `On`, or press `F` on a keyboard.
2. Leave `Graphics` on `Auto`. Start a two-player game and play for about a minute: aim, take four or five shots, and let the marbles roll to a stop each time.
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
