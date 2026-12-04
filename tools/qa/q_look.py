# Renders the moments worth looking at, at three sizes, into shots/q_<size>_NN_<what>.png (virtual clock, real post-processing where production has it).
from qa_common import *
async def seq(p,W,H,tag,touch):
    post=not touch                      # production builds no post-processing on phones
    pg=await open_page(p,W,H,touch=touch,query='?intro');await ev(pg,"try{localStorage.clear()}catch(e){}")
    async def snap(n,name,pre=1):
        await skip(pg,pre,post=post);await shot(pg,f'{SH}q_{tag}_{n:02d}_{name}.png');print(tag,n,name,await ev(pg,"JSON.stringify({st:__d.st.state,c:+__d.cock.toFixed(2)})"),flush=True)
    await snap(1,'start',30)
    await pg.click('#startTwo');await snap(2,'aim_idle_ghost',110)
    await ev(pg,AIM%(0,0));y0=H*.34;full=full_pull(H,y0)
    await pg.mouse.move(W/2,y0);await pg.mouse.down()
    for n,pw in ((3,.25),(4,.5),(5,.75),(6,1.02)):
        await pg.mouse.move(W/2,y0+full*pw,steps=2);await snap(n,'pull%d'%round(min(1,pw)*100),14)
    await ev(pg,"(()=>{window.__hard=0;const h=__d.hooks,o=h.hit;h.hit=function(a,b,vn){if(vn>380)window.__hard++;return o.apply(this,arguments)}})()")   # the first hard hit is the moment pictured below
    await pg.mouse.up();await fast(pg);await ev(pg,"__d.post=false");await run_until(pg,"__d.st.state==='moving'",30,1)
    await snap(7,'release',2);await snap(8,'flight',6)
    await fast(pg);await ev(pg,"__d.post=false");await run_until(pg,"window.__hard>0||__d.st.state!=='moving'",300,1)
    await snap(9,'hit',3);await snap(10,'hit_push_in',16);await snap(11,'scatter',25)
    await fast(pg);await ev(pg,"__d.post=false");await run_until(pg,"__d.st.state==='wait'",1500,2);await snap(12,'at_rest',2)
    await fast(pg);await ev(pg,"__d.post=false");n=await run_until(pg,"__d.flying>0||(__d.st.state==='aim'&&__d.handA>=1)",400,1)
    if await ev(pg,"__d.flying")>0:await snap(13,'capture_flight',24)
    await fast(pg);await ev(pg,"__d.post=false");await wait_aim(pg);await snap(14,'next_turn',30)
    await ev(pg,"(()=>{let i=0;for(const m of __d.marbles)if(!m.out){m.x=400+i*30;m.y=300;i++}__d.settle()})()")
    await fast(pg);await ev(pg,"__d.post=false");await run_until(pg,"__d.sheet==='over'",900,10);await snap(15,'end_card',30)
    print(tag,'messages',quiet(pg.msgs)[:4]);await pg.b.close()
async def main():
    sizes=[(1280,720,'1280',False),(390,844,'390',True),(1920,900,'1920',False)]
    want=sys.argv[1:] 
    async with async_playwright() as p:
        for W,H,tag,touch in sizes:
            if want and tag not in want:continue
            await seq(p,W,H,tag,touch)
asyncio.run(main())
