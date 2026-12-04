import asyncio,json
from playwright.async_api import async_playwright
async def main():
    W,H=1000,640
    async with async_playwright() as p:
        b=await p.chromium.launch(args=["--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"])
        pg=await b.new_page(viewport={'width':W,'height':H});errs=[];pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
        await pg.goto('http://localhost:8770/index.html#dbg');await pg.wait_for_function("window.__d&&__d.ready",timeout=90000)
        await pg.evaluate("__d.post=false;__d.scene.visible=false");await pg.wait_for_timeout(1500)
        fps=await pg.evaluate("new Promise(r=>{let n=0,t=performance.now();const f=()=>{if(++n==60)r(60000/(performance.now()-t));else requestAnimationFrame(f)};requestAnimationFrame(f)})")
        print('fps',round(fps,1));stuck=0
        for i,pw in enumerate([1,.8,.6,.5,.4,.3,.2,.1,.9,.7]):
            await pg.evaluate("document.getElementById('newBtn').click()");await pg.wait_for_timeout(1100)
            await pg.mouse.move(W/2,H*.3);await pg.mouse.down();await pg.mouse.move(W/2+(i%3-1)*25,H*.3+H*.3*pw,steps=2);await pg.wait_for_timeout(120);await pg.mouse.up()
            t=0;st=None
            while t<14000:
                await pg.wait_for_timeout(500);t+=500;st=await pg.evaluate("__d.st.state")
                if st not in('moving','snap'):break
            if st in('moving','snap'):stuck+=1
            print('power',pw,'->',st,'after',t,'ms',await pg.evaluate("document.getElementById('toast').textContent"),flush=True)
        # stale-timer check: New game right after a miss must start on Player 1
        await pg.evaluate("document.getElementById('newBtn').click()");await pg.wait_for_timeout(1100)
        await pg.mouse.move(W/2,H*.3);await pg.mouse.down();await pg.mouse.move(W/2+300,H*.3+H*.3*.2,steps=2);await pg.wait_for_timeout(120);await pg.mouse.up()
        for _ in range(60):
            await pg.wait_for_timeout(100)
            if await pg.evaluate("__d.st.state")=='wait':break
        await pg.evaluate("document.getElementById('newBtn').click()");await pg.wait_for_timeout(2500)
        print('after New game during wait: on=',await pg.evaluate("[...document.querySelectorAll('.pl.on')].map(e=>e.id).join()"),'state',await pg.evaluate("__d.st.state"))
        g0=await pg.evaluate("__d.renderer.info.memory.geometries")
        for _ in range(10):
            await pg.evaluate("document.getElementById('newBtn').click()");await pg.wait_for_timeout(150)
        await pg.evaluate("__d.scene.visible=true");await pg.wait_for_timeout(1500)
        print('geometries before/after 10 new games',g0,await pg.evaluate("__d.renderer.info.memory.geometries"),'stuck',stuck,'errors',errs[:3]);await b.close()
asyncio.run(main())
