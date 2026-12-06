# The harder game (owner's request, Dec 2026): a short aim line instead of the landing prediction, a shaky hand at high power,
# and the in-ring penalty (a shooter that stops inside the ring returns one of its player's marbles to the ring and the turn passes).
# Virtual clock, local two-player game. Usage: MARBLES_URL=... python3 tools/qa/q_hard.py
from qa_common import *

GRID="""(()=>{const ms=__d.marbles.filter(m=>!m.out);let i=0;
 for(const x of[-180,-140])for(const y of[-100,-60,-20,20,60,100]){const m=ms[i++];if(!m)break;m.x=m.px=x;m.y=m.py=y;m.z=m.r;m.vx=m.vy=m.vz=0;__d.syncMesh(m)}return i})()"""
CAPTURE="""(()=>{const m=__d.marbles[12],c=__d.cur;m.out=true;m.owner=c;m.shrink=0;m.mesh.visible=false;__d.captured.push(m);
 __d.players[c].score=1;__d.players[c].shown=1;return c})()"""
# the pull whose shot, hitting nothing, stops near the middle of the ring
FIND="""(()=>{for(let p=.3;p<.9;p+=.005){const r=__d.predictRest(__d.aimO.x,__d.aimO.y,Math.PI,p,{});if(Math.abs(r.y)<90&&Math.abs(r.x)<20)return p}return null})()"""

async def main():
    t=T()
    async with async_playwright() as p:
        W,H=1280,720
        pg=await open_page(p,W,H,query='?intro');await ev(pg,"try{localStorage.clear()}catch(e){}");await fast(pg);await ev(pg,"__d.post=false")
        await pg.click('#startTwo');await step(pg,5);await wait_aim(pg)

        # ---- the shaky hand
        w=await ev(pg,"(()=>{let lo=0,hi=0,half=0;for(let ms=0;ms<20000;ms+=7){lo=Math.max(lo,Math.abs(__d.wobble(ms,.3)),Math.abs(__d.wobble(ms,.4)));hi=Math.max(hi,Math.abs(__d.wobble(ms,1)));half=Math.max(half,Math.abs(__d.wobble(ms,.7)))}return{lo,half,hi}})()")
        t.check('shaky hand: no sway up to 40 % of a pull',w['lo']==0,str(w))
        t.check('shaky hand: the sway grows with the pull and stays within 0.045 rad (about 2.6 degrees) at full power',0<w['half']<w['hi'] and .02<w['hi']<=.045,str(w))
        await ev(pg,"__d.yaw=Math.PI");await pull(pg,W,H,.3);await ev(pg,"__d.cock=.3");y0=await ev(pg,"__d.yaw");await pg.mouse.up();await step(pg,8)
        s=await ev(pg,"__d.shotPose&&__d.shotPose.yaw");t.check('shaky hand: a gentle shot leaves exactly along the aim',s==y0,f'aim {y0} launched {s}')
        await run_until(pg,"__d.st.state==='aim'&&__d.handA>=1",3000,10)
        await ev(pg,"__d.yaw=Math.PI+.1");await pull(pg,W,H,1);await ev(pg,"__d.cock=1");y0=await ev(pg,"__d.yaw");await pg.mouse.up();await step(pg,8)
        s=await ev(pg,"__d.shotPose&&__d.shotPose.yaw");d=abs(s-y0) if s is not None else None
        t.check('shaky hand: a full-power shot leaves off the aim by the sway at that moment',d is not None and 0<d<=.045,f'aim {y0} launched {s}')

        # ---- the in-ring penalty (fresh table so the setup below is exact)
        await pg.keyboard.press('p');await pg.click('#newBtn');await step(pg,3);await wait_aim(pg)
        await ev(pg,"__d.steady=true")
        c=await ev(pg,CAPTURE);n=await ev(pg,GRID);pw=await ev(pg,FIND)
        t.check('penalty setup: 12 marbles moved aside and a pull that stops in the ring found',n==12 and pw is not None,f'{n} {pw}')
        await ev(pg,"__d.yaw=Math.PI");await pull(pg,W,H,pw or .5);await ev(pg,f"__d.cock={pw or .5};__d.yaw=Math.PI");await pg.mouse.up()
        await run_until(pg,"document.getElementById('toastT').textContent.includes('in the ring')",2000,5)
        r=await ev(pg,"""(()=>{const m=__d.marbles[12],s=__d.striker;return{toast:document.getElementById('toastT').textContent,out:m.out,owner:m.owner,
          inRing:Math.hypot(m.x,m.y)<220,vis:m.mesh.visible,gap:Math.hypot(m.x-s.x,m.y-s.y),score:__d.players[%d].score,held:__d.captured.length,
          others:Math.min(...__d.marbles.filter(o=>o!==m&&!o.out).map(o=>Math.hypot(o.x-m.x,o.y-m.y)))}})()"""%c)
        t.check('penalty: the toast says one marble goes back',r['toast']=='Stopped in the ring · one marble goes back',r['toast'])
        t.check('penalty: the marble is back on the table inside the ring, visible, owned by nobody',not r['out'] and r['owner']==-1 and r['inRing'] and r['vis'],str(r))
        t.check('penalty: it is clear of the shooter and of the other marbles',r['gap']>27+4 and r['others']>24,str(r))
        t.check("penalty: the player's score and held marbles drop by one",r['score']==0 and r['held']==0,str(r))
        await run_until(pg,"__d.st.state==='aim'&&__d.handA>=1",3000,10)
        nc=await ev(pg,"__d.cur");t.check('penalty: the turn passes',nc!=c,f'{c} -> {nc}')
        t.check('no page errors',not pg.errors if hasattr(pg,'errors') else True)
        await pg.close()
    print('q_hard: ALL PASS' if t.ok else f'q_hard: {t.f} FAILED of {t.n}')
    sys.exit(0 if t.ok else 1)
asyncio.run(main())
