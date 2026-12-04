# Canonical pictures, deterministic to the pixel on one machine: fixed rack, fixed virtual time, fixed wind, film grain forced to zero.
#   python3 tools/perf/shots.py --out perf/shots/<name> [--tiers low,medium,high]
# Writes <out>/<tier>/ with four pictures read straight from the canvas (no HUD, no vignette), at the drawing-buffer size:
#   1_start_1280x720   the start-card orbit view, card hidden        2_aim_1280x720   the aim view with both hands
#   3_ring_1280x720    close-up of the ring and marbles (window.__cam) 4_aim_390x844    the aim view on a phone (ratio 3, touch)
# "default" adds no ?q= (the only choice on builds without tiers). Compare two sets with tools/perf/compare.py.
import argparse
from perf_common import *
async def picture(pg,vp,path,frames=300,cam=None,t=T0):
    post=shipped_post(pg,vp)
    if cam:await ev(pg,"window.__cam=[__d.V(%s),__d.V(%s)]"%cam)
    await settle(pg,frames,t)
    info=await ev(pg,"(()=>{__d.scene.visible=true;__d.post=%s;const g=__grain0(),w=__wind(10);__focus();__step(1);const u=__png(),o={u,grainOff:g,windSet:w,post:!!__d.post&&(__d.postActive===undefined||__d.postActive),t:performance.now(),st:__d.st.state,handA:__d.handA};__d.scene.visible=false;__d.post=false;window.__cam=null;return o})()"%('true' if post else 'false'))
    size=save_png(info.pop('u'),path);print('  ',os.path.relpath(path),size,info,flush=True);return size
async def main():
    ap=argparse.ArgumentParser();ap.add_argument('--out',required=True);ap.add_argument('--tiers',default='default');ap.add_argument('--viewport',default='',help="e.g. mac: write only 2_aim_<vp>.png and 3_ring_<vp>.png at that viewport (see VIEWPORTS in perf_common.py)");a=ap.parse_args()
    async with async_playwright() as p:
        for tier in a.tiers.split(','):
            d=os.path.join(a.out,tier);print(tier,flush=True)
            if a.viewport:
                vp=a.viewport;pg=await open_canonical(p,vp,tier,patched=True)
                await picture(pg,vp,os.path.join(d,'2_aim_%s.png'%vp));await picture(pg,vp,os.path.join(d,'3_ring_%s.png'%vp),cam=('13,15,36','0,1.2,76'),t=T0+1e6)
                msgs=[m for m in pg.msgs if 'GPU stall due to ReadPixels' not in m];await pg.b.close()
                if msgs:print('   messages:',msgs[:6])
                continue
            pg=await open_canonical(p,'desk',tier,query='intro',patched=True)
            await ev(pg,"__rack(7);document.getElementById('start').hidden=true")
            # the first frame after a time jump moves the orbit camera a long way; 600 frames let it settle completely
            await picture(pg,'desk',os.path.join(d,'1_start_1280x720.png'),600);msgs=list(pg.msgs);await pg.b.close()
            pg=await open_canonical(p,'desk',tier,patched=True)
            await picture(pg,'desk',os.path.join(d,'2_aim_1280x720.png'))
            await picture(pg,'desk',os.path.join(d,'3_ring_1280x720.png'),cam=('13,15,36','0,1.2,76'),t=T0+1e6)
            msgs+=pg.msgs;await pg.b.close()
            pg=await open_canonical(p,'phone',tier,patched=True)
            await picture(pg,'phone',os.path.join(d,'4_aim_390x844.png'));msgs+=pg.msgs;await pg.b.close()
            msgs=[m for m in msgs if 'GPU stall due to ReadPixels' not in m]
            if msgs:print('   messages:',msgs[:6])
    print('wrote',a.out)
asyncio.run(main())
