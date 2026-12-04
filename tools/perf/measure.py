# What a frame asks of the GPU, per viewport and quality tier. No frame rates: this machine has no GPU (see the brief, A2).
#   python3 tools/perf/measure.py --out perf/<name>.json [--tiers low,medium,high] [--viewports desk,phone] [--reps 5]
# For each viewport (1280x720 at device pixel ratio 1; 390x844 at ratio 3 with touch) and tier (forced with ?q=; "default" adds no
# ?q=, which is the only choice on builds without tiers) three states are measured on the virtual clock with a fixed rack:
#   aim     new two-player game, aim state, both hands fully in; the frame in which the shadow map is (re)drawn
#   idle    the very next frame of the same state: nothing has moved (builds that draw shadows on demand skip the shadow pass here)
#   flight  a full-power shot at the ring, 40 frames after launch (marbles moving)
# In each state exactly one real frame is rendered with the scene visible, between renderer.info.reset() calls, and counted by
# instrumenting renderer.render, renderer.shadowMap.render and renderer.setRenderTarget (so the numbers do not depend on the game's
# own readout; when the build has one, its snapshot is stored beside them under "diag"). JS time is measured with the scene hidden.
import argparse,statistics
from perf_common import *
JS_HIDDEN="(()=>{const t0=Date.now();__step(600);return(Date.now()-t0)/600})()"
JS_NORENDER="(()=>{const r=__d.renderer,o=r.render;r.render=()=>{};const t0=Date.now();try{__step(600)}finally{r.render=o}return(Date.now()-t0)/600})()"
async def js_time(pg,reps):
    a=[];b=[]
    for _ in range(reps):a.append(await ev(pg,JS_HIDDEN));b.append(await ev(pg,JS_NORENDER))
    return {'jsMsHidden':round(statistics.median(a),4),'jsMsHiddenMin':round(min(a),4),'jsMsNoRender':round(statistics.median(b),4),'jsMsNoRenderMin':round(min(b),4),'reps':reps}
async def one(p,vp,tier,reps,stats):
    v=VIEWPORTS[vp];pg=await open_canonical(p,vp,tier,query='stats=1' if stats else '');post=shipped_post(pg,vp)
    out={'viewport':vp,'css':[v['W'],v['H']],'dpr':v['dpr'],'touch':v['touch'],'tier':tier,'hasQuality':pg.has_q,'postAsShipped':post}
    await settle(pg);hands=await ev(pg,"__d.handA")
    await ev(pg,"if('shadowDirty' in __d)__d.shadowDirty=true;0")   # builds that draw shadows on demand: make this the frame that draws them
    aim=await ev(pg,"__frame1(%s)"%('true' if post else 'false'));aim['handA']=hands
    idle=await ev(pg,"__frame1(%s)"%('true' if post else 'false'));out['idle']=idle
    await ev(pg,"__d.scene.visible=false;__d.post=false");aim.update(await js_time(pg,reps));out['aim']=aim
    # full-power shot straight at the ring
    W,H=v['W'],v['H'];y0=H*.3;full=max(70,min(H*.3,H-y0-24))
    await ev(pg,"__d.yaw=Math.atan2(-__d.aimO.x,-__d.aimO.y);0")
    await pg.mouse.move(W/2,y0);await pg.mouse.down();await pg.mouse.move(W/2,y0+full+2,steps=3);await step(pg,3);cock=await ev(pg,"__d.cock");await ev(pg,"__d.yaw=Math.atan2(-__d.aimO.x,-__d.aimO.y);0");await pg.mouse.up()
    n=await run_until(pg,"__d.st.state==='moving'",60,1);await step(pg,39)
    fl=await ev(pg,"__frame1(%s)"%('true' if post else 'false'));fl['cock']=cock;fl['framesToLaunch']=n
    fl['moving']=await ev(pg,"[...__d.marbles,__d.striker].filter(b=>b&&!b.asleep).length")
    await ev(pg,"__d.scene.visible=false;__d.post=false")
    t=await ev(pg,"(()=>{let n=0;const t0=Date.now();while(__d.st.state==='moving'&&n<900){__step(1);n++}return[(Date.now()-t0)/Math.max(1,n),n]})()")
    fl['jsMsHidden']=round(t[0],4);fl['framesMoving']=t[1]+40
    fl['end']=await ev(pg,"({striker:[__d.striker.x,__d.striker.y],marbles:__d.marbles.map(m=>[m.x,m.y,m.out])})")
    out['flight']=fl;out['messages']=[m for m in pg.msgs if 'GPU stall due to ReadPixels' not in m][:6]
    await pg.b.close();return out
def line(r,s):
    a=r[s];g=a['gpu'];c=a['passes']
    return '%-5s %-7s %-6s calls %4d  tris %8d  buffer %4dx%-4d pr %.2f  shadow %4d  post %-5s passes s%d d%d r%d m%d (+%d full-screen)  textures %d (%.1f MB)  targets %.1f MB  shadow %.1f MB  total %.1f MB  geom %d prog %s  js %.3f ms'%(
        r['viewport'],r['tier'],s,a['calls'],a['triangles'],a['buffer'][0],a['buffer'][1],a['pixelRatio'],a['shadowMapSize'],a['postRan'],c['shadow'],c['depth'],c['refraction'],c['main'],c['fullscreen'],
        a['texturesInfo'],(g['textureBytes']+g['envBytes'])/2**20,g['targetBytes']/2**20,g['shadowBytes']/2**20,g['totalBytes']/2**20,a['geometries'],a['programs'],a.get('jsMsNoRender',a.get('jsMsHidden',0)))
async def main():
    ap=argparse.ArgumentParser();ap.add_argument('--out',required=True);ap.add_argument('--tiers',default='default');ap.add_argument('--viewports',default='desk,phone');ap.add_argument('--reps',type=int,default=5)
    ap.add_argument('--stats',action='store_true',help='measure with the performance readout open (?stats=1)');a=ap.parse_args()
    res={'tool':'tools/perf/measure.py','url':BASE,'query':QUERY,'statsOpen':a.stats,'note':'counts are for exactly one rendered frame; JS time is wall time per stepped frame with the scene hidden (jsMsHidden) and with renderer.render stubbed out (jsMsNoRender), median of reps runs of 600 frames, on software GL: compare only against numbers taken the same way on the same machine','runs':[]}
    async with async_playwright() as p:
        for vp in a.viewports.split(','):
            for tier in a.tiers.split(','):
                r=await one(p,vp,tier,a.reps,a.stats);res['runs'].append(r);print(line(r,'aim'),flush=True);print(line(r,'idle'),flush=True);print(line(r,'flight'),flush=True)
                if r['messages']:print('   messages:',r['messages'])
                os.makedirs(os.path.dirname(os.path.abspath(a.out)),exist_ok=True);json.dump(res,open(a.out,'w'),indent=1)
    print('wrote',a.out)
asyncio.run(main())
