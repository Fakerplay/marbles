# PLAN2 P5: nothing is compiled, uploaded or allocated after the loading screen lifts.
#   MARBLES_URL=... python3 tools/perf/first_turn.py [--tier high] [--out FILE]
# A small window (640x360, so software rendering can draw every frame) with every frame really drawn: the page is opened in a two-player
# game, the counts are taken before the first frame of the loop (programs: renderer.info.programs; textures: renderer.info.memory.textures;
# render targets: diag.buffers()), then one complete turn is played with the scene visible: aim, pull, shoot, the shot comes to rest, the
# turn passes and the second player's hand and shooter are in place (if the first shot keeps the turn, a second one past the ring hands it over). The counts are taken again; all three must not have grown.
import argparse,sys,os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from perf_common import *
COUNT="({programs:__d.renderer.info.programs.length,textures:__d.renderer.info.memory.textures,targets:__d.diag.buffers().length,geometries:__d.renderer.info.memory.geometries,warm:__d.warm?__d.warm.info:null,state:__d.st.state,cur:__d.cur,shots:__d.shots})"
async def main():
    ap=argparse.ArgumentParser();ap.add_argument('--tier',default='high');ap.add_argument('--out');a=ap.parse_args();W,H=640,360
    async with async_playwright() as p:
        pg=await open_page(p,W,H,query='?q='+a.tier);await ev(pg,HELPERS);await ev(pg,"try{localStorage.clear()}catch(e){}")
        c0=await ev(pg,COUNT);await ev(pg,"__rack(7)");MS=50;frames=0
        async def shoot(yaw):
            nonlocal frames
            await step(pg,30,MS);frames+=30;await ev(pg,"__d.yaw=%s;0"%yaw);y0=H*.3;full=max(70,min(H*.3,H-y0-24))
            await pg.mouse.move(W/2,y0);await pg.mouse.down();await pg.mouse.move(W/2,y0+full+2,steps=3);await step(pg,3,MS);await ev(pg,"__d.yaw=%s;0"%yaw);await pg.mouse.up();await step(pg,6,MS);frames+=9
            for _ in range(40):
                await step(pg,10,MS);frames+=10
                s=await ev(pg,"({st:__d.st.state,h:__d.handA,fly:__d.flying})")
                if s['st']=='aim' and s['h']>=1 and not s['fly']:break
        await shoot("Math.atan2(-__d.aimO.x,-__d.aimO.y)")                      # a full-power shot into the rack: hits, dust, perhaps a capture
        if await ev(pg,"__d.cur")==0:await shoot("Math.atan2(-__d.aimO.x,-__d.aimO.y)+1.2")   # the shooter kept the turn: a shot past the ring hands it over
        await step(pg,20,MS);frames+=20;c1=await ev(pg,COUNT);msgs=[m for m in pg.msgs if 'GPU stall due to ReadPixels' not in m];await pg.b.close()
    grow={k:c1[k]-c0[k] for k in('programs','textures','targets')};ok=c1['cur']==1 and c1['shots']>=1 and all(v<=0 for v in grow.values())
    print('at the end of loading:',c0);print('after %d shot(s), with the second player now aiming (%d frames drawn):'%(c1['shots'],frames),c1);print(('PASS' if ok else 'FAIL')+' P5 %s: growth of programs, textures, render targets = %d, %d, %d'%(a.tier,grow['programs'],grow['textures'],grow['targets']),msgs[:3] if msgs else '')
    if a.out:json.dump(dict(tier=a.tier,before=c0,after=c1,growth=grow,ok=ok),open(a.out,'w'),indent=1)
    sys.exit(0 if ok else 1)
asyncio.run(main())
