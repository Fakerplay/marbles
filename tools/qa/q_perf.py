# Frame cost of the game's own code with the 3D scene hidden (so software rendering does not drown it): idle aim, aiming at
# full power with the aim moving every frame (a fresh prediction each frame), and a full-power shot. Also the prediction alone.
from qa_common import *
async def main():
    t=T()
    async with async_playwright() as p:
        W,H=1280,720
        pg=await open_page(p,W,H);await fast(pg);await ev(pg,"__d.post=false");await pg.mouse.click(5,5);await step(pg,90)
        RUN="(()=>{const t0=Date.now();%s;return(Date.now()-t0)/%d})()"
        idle=await ev(pg,RUN%("__step(600)",600))
        await ev(pg,AIM%(0,0));await pg.mouse.move(W/2,H*.3);await pg.mouse.down();await pg.mouse.move(W/2,H*.3+H*.3+4,steps=2);await step(pg,2)
        n0=await ev(pg,"__d.pred.n")
        aim=await ev(pg,RUN%("const c=document.getElementById('c');for(let i=0;i<600;i++){c.dispatchEvent(new PointerEvent('pointermove',{pointerId:1,clientX:%d+Math.sin(i*.3)*60,clientY:%d,bubbles:true}));__step(1)}"%(W/2,H*.3+H*.3+4),600))
        n1=await ev(pg,"__d.pred.n");c=await ev(pg,"__d.cock")
        await ev(pg,AIM%(0,0));await pg.mouse.up();await run_until(pg,"__d.st.state==='moving'",30,1)
        shot_=await ev(pg,RUN%("let n=0;while(__d.st.state==='moving'&&n<600){__step(1);n++}window.__n=n",1));nfr=await ev(pg,"__n");shot_/=max(1,nfr)
        pr=await ev(pg,"(()=>{const o={};for(let i=0;i<300;i++)__d.predictRest(0,780,Math.PI+i*1e-4,1,o);const t0=performance.now.call(performance),d0=Date.now();for(let i=0;i<20000;i++)__d.predictRest(0,780,Math.PI+i*1e-5,.5+.5*(i%2),o);return(Date.now()-d0)/20000})()")
        print(f'idle aim: {idle:.3f} ms/frame; aiming at full power, aim moving every frame ({n1-n0} predictions in 600 frames, cock {c:.2f}): {aim:.3f} ms/frame; full-power shot ({nfr} frames): {shot_:.3f} ms/frame; one prediction: {pr*1000:.0f} microseconds')
        t.check('a prediction really ran on every one of those aim frames',n1-n0>=598)
        t.check('aiming at full power costs well under a tenth of a 60 fps frame',aim<1.67,f'{aim:.3f} ms')
        t.check('a full-power shot costs well under a tenth of a 60 fps frame',shot_<1.67,f'{shot_:.3f} ms')
        t.check('prediction adds less than 0.3 ms to an aim frame',aim-idle<.3,f'{aim-idle:.3f} ms')
        t.check('no console errors or warnings',not quiet(pg.msgs),str(quiet(pg.msgs)[:4]))
        await pg.b.close()
    print('q_perf: ALL PASS' if t.ok else 'q_perf: FAILED');sys.exit(0 if t.ok else 1)
asyncio.run(main())
