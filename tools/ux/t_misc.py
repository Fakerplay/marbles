import asyncio,sys,json
sys.path.insert(0,'/home/claude/marbles_src/tools/ux')
from harness import *
SH='/home/claude/marbles_src/shots/'
async def main():
    async with async_playwright() as p:
        pg=await open_page(p,1280,720)
        await fast(pg);await step(pg,80)
        # arm shadows from above, with and without the sleeves
        await pg.add_style_tag(content="#hud,#bar,#toast,#coach,#ghost{display:none!important}")
        for name,vis in (('13_arm_shadow_after',True),('13_arm_shadow_before',False)):
            await pg.evaluate(f"window.__cam=[__d.V(-10,150,-95),__d.V(-10,0,-10)];__d.L.sleeve.visible=__d.R.sleeve.visible={'true' if vis else 'false'};__d.scene.visible=true;__d.post=false")
            await step(pg,1);await shot(pg,SH+name+'.png');await fast(pg)
        await pg.evaluate("window.__cam=null;__d.L.sleeve.visible=__d.R.sleeve.visible=true")
        # audio smoke test: unlock by a click, then call every sound
        await pg.mouse.click(640,300);await pg.wait_for_timeout(300)
        r=await pg.evaluate("""(()=>{const s=__d.sfx,out={running:s.running(),muted:s.isMuted()};try{s.click(900,true);s.click(200,false);s.thud(900);s.flick(.7);s.detent(.5);s.chalk();s.collect(0);s.collect(5);s.win();s.miss();s.stuck();s.turn();s.ui();s.frame(1500,.3);s.frame(0,0);out.ok=true}catch(e){out.err=String(e)}
          s.setActive(false);return out})()""")
        await pg.wait_for_timeout(200);r2=await pg.evaluate("(()=>{const a=__d.sfx.running();__d.sfx.setActive(true);return a})()")
        await pg.wait_for_timeout(200);r3=await pg.evaluate("__d.sfx.running()")
        print('audio',r,'running after suspend:',r2,'after resume:',r3)
        # hidden tab cancels a pull
        await step(pg,20)
        await pg.mouse.move(640,250);await pg.mouse.down();await pg.mouse.move(640,350,steps=2)
        c0=await pg.evaluate("__d.cock");await pg.evaluate("window.dispatchEvent(new Event('blur'))");c1=await pg.evaluate("__d.cock");await pg.mouse.up()
        await step(pg,5);print('blur cancels pull:',round(c0,2),'->',c1,'state',await st(pg))
        await pg.mouse.move(640,250);await pg.mouse.down();await pg.mouse.move(640,350,steps=2);await pg.set_viewport_size({'width':720,'height':1100});await pg.wait_for_timeout(200)
        print('resize cancels pull:',await pg.evaluate("__d.cock"),'state',await st(pg));await pg.mouse.up()
        print([m for m in pg.msgs if not m.startswith('warning')][:4])
        await pg.b.close()
        # reduced motion: no ghost, captures still count
        pg=await open_page(p,1280,720,reduced=True)
        await fast(pg);await pg.evaluate("__d.store.d.seen=0");await step(pg,90)
        g=await pg.evaluate("getComputedStyle(document.getElementById('ghost')).display+' / '+document.getElementById('coachT').textContent")
        await pg.evaluate("(()=>{const m=__d.marbles;m[0].x=300;m[0].px=300;m[1].x=-300;m[1].px=-300;__d.striker.x=0;__d.striker.y=600;__d.settle()})()")
        await step(pg,60)
        print('reduced motion: ghost',g,'| tray',await pg.evaluate("document.querySelectorAll('#p0 .tray i').length"),'flying',await pg.evaluate("__d.flying"),[m for m in pg.msgs if not m.startswith('warning')][:4])
        await pg.b.close()
asyncio.run(main())
