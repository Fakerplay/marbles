import asyncio,json
from playwright.async_api import async_playwright
async def main():
    W,H=390,844
    async with async_playwright() as p:
        b=await p.chromium.launch(args=["--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"])
        ctx=await b.new_context(viewport={'width':W,'height':H},has_touch=True);pg=await ctx.new_page();errs=[];pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
        await pg.goto('http://localhost:8770/index.html?intro#dbg');await pg.wait_for_function("window.__d&&__d.ready",timeout=90000)
        await pg.evaluate("__d.post=false;__d.scene.visible=false");await pg.wait_for_timeout(800)
        fps=await pg.evaluate("new Promise(r=>{let n=0,t=performance.now();const f=()=>{if(++n==60)r(60000/(performance.now()-t));else requestAnimationFrame(f)};requestAnimationFrame(f)})")
        print('fps (scene hidden)',round(fps,1))
        await pg.click('#startHow');await pg.wait_for_timeout(500);await pg.screenshot(path='/home/claude/marbles_src/shots/05_how_phone.png')
        await pg.click('#howOk');print('back on',await pg.evaluate("__d.sheet"))
        await pg.click('#startSolo');await pg.wait_for_timeout(900)
        stuck=0
        for i,pw in enumerate([.62,.8,.45,1,.3,.7]):
            for _ in range(40):
                if await pg.evaluate("__d.st.state")=='aim':break
                await pg.wait_for_timeout(250)
            await pg.mouse.move(W/2,H*.3);await pg.mouse.down();await pg.mouse.move(W/2+(i%3-1)*12,H*.3+H*.3*pw,steps=3);await pg.wait_for_timeout(150)
            pd=await pg.evaluate("__d.pred.d");await pg.mouse.up()
            t=0;st=None
            while t<16000:
                await pg.wait_for_timeout(400);t+=400;st=await pg.evaluate("__d.st.state")
                if st not in('moving','snap'):break
            if st in('moving','snap'):stuck+=1
            await pg.wait_for_timeout(300)
            print('power',pw,'pred %.0fcm'%pd,'->',st,'after',t,'ms |',await pg.evaluate("document.getElementById('toastT').textContent"),'| hud',await pg.evaluate("document.getElementById('p0').innerText.replace(/\\n/g,' ')"),flush=True)
        # frame time while dragging at full power (prediction every frame)
        for _ in range(40):
            if await pg.evaluate("__d.st.state")=='aim':break
            await pg.wait_for_timeout(250)
        await pg.mouse.move(W/2,H*.3);await pg.mouse.down()
        ms=await pg.evaluate("""new Promise(r=>{const c=document.getElementById('c');let n=0,t=performance.now();const f=()=>{n++;c.dispatchEvent(new PointerEvent('pointermove',{pointerId:1,clientX:%d+Math.sin(n)*30,clientY:%d+(n%%2?250:252),bubbles:true}));if(n==120)r((performance.now()-t)/120);else requestAnimationFrame(f)};requestAnimationFrame(f)})"""%(W/2,H*.3))
        print('ms per frame while pulling at full power (scene hidden): %.2f'%ms,'cock',await pg.evaluate("__d.cock"));await pg.keyboard.press('Escape');await pg.mouse.up()
        g0=await pg.evaluate("__d.renderer.info.memory.geometries")
        for _ in range(8):
            await pg.keyboard.press('p');await pg.click('#newBtn');await pg.wait_for_timeout(120)
        print('geometries before/after 8 new games',g0,await pg.evaluate("__d.renderer.info.memory.geometries"),'stuck',stuck,'errors',errs[:3],'state',await pg.evaluate("__d.st.state"),'timers',await pg.evaluate("__d.timers"));await b.close()
asyncio.run(main())
