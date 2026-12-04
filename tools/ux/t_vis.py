import asyncio,sys,json
sys.path.insert(0,'/home/claude/marbles_src/tools/ux')
from harness import *
from PIL import Image
SH='/home/claude/marbles_src/shots/'
async def main():
    W,H=(int(sys.argv[1]),int(sys.argv[2])) if len(sys.argv)>2 else (1280,720)
    tag='desk' if W>H else 'phone'
    async with async_playwright() as p:
        pg=await open_page(p,W,H,touch=W<H)
        await pg.evaluate("try{localStorage.clear()}catch(e){}")
        await fast(pg);await step(pg,60)
        # ghost phases, frozen
        await pg.evaluate("__d.store.d.seen=0");await step(pg,40)
        ims=[]
        for d in (0.9,2.6,3.3):
            await pg.add_style_tag(content=f"#ghost i,#ghost u{{animation-play-state:paused!important;animation-delay:-{d}s!important}}")
            await pg.evaluate("__d.scene.visible=true");await step(pg,1);await shot(pg,'/tmp/exp/g.png');ims.append(Image.open('/tmp/exp/g.png').convert('RGB'));await fast(pg)
        out=Image.new('RGB',(W*3,H));[out.paste(im,(W*i,0)) for i,im in enumerate(ims)];out.save(SH+f'10_ghost_phases_{tag}.png')
        # aim guide at two powers
        ims=[]
        for pw in (.3,.55,1.0):
            await pg.mouse.move(W/2,H*.35);await pg.mouse.down();await pg.mouse.move(W/2+10,H*.35+H*.3*pw,steps=3);await step(pg,12)
            await pg.evaluate("__d.scene.visible=true");await step(pg,1);await shot(pg,'/tmp/exp/g.png');ims.append(Image.open('/tmp/exp/g.png').convert('RGB'));await fast(pg)
            print('pred',pw,await pg.evaluate("JSON.stringify(__d.pred)"))
            await pg.keyboard.press('Escape');await pg.mouse.up();await step(pg,3)
        out=Image.new('RGB',(W*3,H));[out.paste(im,(W*i,0)) for i,im in enumerate(ims)];out.save(SH+f'11_aim_guide_{tag}.png')
        # real shot at 60%: then force captures in wait state for the flight filmstrip
        await pg.mouse.move(W/2,H*.35);await pg.mouse.down();await pg.mouse.move(W/2,H*.35+H*.3*.62,steps=3);await step(pg,3);await pg.mouse.up()
        await run_until(pg,"__d.st.state==='wait'",1500,2)
        await pg.evaluate("(()=>{const m=__d.marbles.filter(m=>!m.out&&Math.hypot(m.x,m.y)<220);m[0].x=300;m[0].y=40;m[1].x=-290;m[1].y=-60;m[2].x=40;m[2].y=-300;for(const b of m.slice(0,3))b.px=b.x,b.py=b.y})()")
        await run_until(pg,"__d.flying>0",200,1)
        await pg.add_style_tag(content="#pop.go{animation-play-state:paused!important;animation-delay:-.5s!important}")
        ims=[]
        for n in (22,12,10):
            await step(pg,n);await pg.evaluate("__d.scene.visible=true");await step(pg,1);await shot(pg,'/tmp/exp/g.png');ims.append(Image.open('/tmp/exp/g.png').convert('RGB'));await fast(pg)
        out=Image.new('RGB',(W*3,H));[out.paste(im,(W*i,0)) for i,im in enumerate(ims)];out.save(SH+f'12_capture_flight_{tag}.png')
        print([m for m in pg.msgs if not m.startswith('warning')][:4])
        await pg.b.close()
asyncio.run(main())
