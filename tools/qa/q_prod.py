# Production build smoke test. Serve exactly the files that get published (dist/index.html, dist/physics.js, dist/audio.js, assets/)
# from an empty folder and give its address in MARBLES_URL, e.g.:
#   mkdir /tmp/prod && cp dist/* /tmp/prod && cp -r shared/assets /tmp/prod/assets && (cd /tmp/prod && python3 -m http.server <port> &) && MARBLES_URL=http://localhost:<port>/ python3 tools/qa/q_prod.py
# The page is loaded as a player gets it (no debug hooks, three.js from the CDN), a solo game is started and one shot is played with the mouse on the real clock.
import asyncio,sys,time,os
sys.path.insert(0,os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),'ux'))
from harness import async_playwright,ARGS,BASE,SHOTS,page_url
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=ARGS)
        W,H=480,300;pg=await b.new_page(viewport={'width':W,'height':H});msgs=[];reqs=[];failed=[]
        pg.on('pageerror',lambda e:msgs.append('PAGEERROR '+str(e)));pg.on('console',lambda m:msgs.append(m.type+': '+m.text) if m.type in('error','warning') and 'GPU stall due to ReadPixels' not in m.text else None)
        pg.on('request',lambda r:reqs.append(r.url));pg.on('requestfailed',lambda r:failed.append(r.url));pg.on('response',lambda r:failed.append(str(r.status)+' '+r.url) if r.status>=400 else None)
        await pg.goto(page_url(dbg=False));await pg.wait_for_function("!document.getElementById('load')",timeout=180000)
        ok=True
        def check(n,c,e=''):
            nonlocal ok;ok=ok and bool(c);print(('PASS ' if c else 'FAIL ')+n,e,flush=True)
        local=sorted(set(u.replace(BASE,'').split('?')[0] for u in reqs if u.startswith(BASE)));ext=sorted(set(u.split('/')[2] for u in reqs if not u.startswith(BASE)))
        cdn=sorted(set(u for u in reqs if 'jsdelivr' in u))
        print('files fetched from the published folder:',local);print('other hosts:',ext);print('from the CDN:',[u.replace('https://cdn.jsdelivr.net/npm/','') for u in cdn])
        check('game loaded from the published files alone: start card is up, no debug hooks',await pg.evaluate("!document.getElementById('start').hidden&&typeof window.__d==='undefined'"))
        check('three.js r160 and its add-ons came from cdn.jsdelivr.net/npm/three@0.160.0',len(cdn)>=8 and all('/npm/three@0.160.0/' in u for u in cdn),f'{len(cdn)} modules')
        check('exactly index.html, the five game modules, the manifest and the 12 asset files were requested, nothing missing',local==sorted(['index.html','physics.js','audio.js','assets.js','quality.js','diag.js','assets/manifest.json']+['assets/'+f for f in ['dirt_arm.jpg','dirt_diff.jpg','dirt_nor.jpg','grass_arm.jpg','grass_diff.jpg','grass_nor.jpg','hand.json','skin_diff.jpg','skin_nor.jpg','skin_rough.jpg','sky_e.png','sky_m.png']]) and not [f for f in failed if 'favicon' not in f],str(failed[:4]))
        await pg.click('#startSolo');t0=time.time()
        while time.time()-t0<240 and not await pg.evaluate("document.getElementById('coach').classList.contains('show')"):await pg.wait_for_timeout(500)
        await pg.wait_for_timeout(8000)   # the hands slide in (slow under software rendering)
        await pg.mouse.move(W/2,H*.3);await pg.mouse.down();await pg.mouse.move(W/2,H*.3+H*.3*.8,steps=3);await pg.wait_for_timeout(2500)
        g=await pg.evaluate("document.querySelector('#gauge .gl').textContent");await pg.screenshot(path=SHOTS+'q_prod_pull.png');await pg.mouse.up()
        t0=time.time();res=''
        while time.time()-t0<420:
            await pg.wait_for_timeout(1000);res=await pg.evaluate("document.getElementById('toastT').textContent")
            if res and 'Knock every' not in res:break
        hud=await pg.evaluate("document.getElementById('p0').innerText.replace(/\\s+/g,' ')")
        check('a mouse pull shows the gauge, the shot is played and resolved',g.endswith('%') and hud.startswith('Shots 1') and res!='' and 'Knock every' not in res,f'gauge "{g}" hud "{hud}" result "{res}" after {time.time()-t0:.0f} s wall time')
        await pg.screenshot(path=SHOTS+'q_prod_after_shot.png')
        check('no console errors, warnings, page errors or failed requests',not msgs and not [f for f in failed if 'favicon' not in f],str(msgs[:4])+str(failed[:4]))
        await b.close();print('q_prod: ALL PASS' if ok else 'q_prod: FAILED');sys.exit(0 if ok else 1)
asyncio.run(main())
