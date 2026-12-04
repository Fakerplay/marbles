# What one frame asks of the GPU in pixels, and how long software rendering takes to draw it (PLAN2 P1 to P4).
#   MARBLES_URL=... python3 tools/perf/work.py --out FILE --label new [--tiers low,medium,high] [--viewports mac,desk] [--frames 5]
# For each viewport and tier (forced with ?q=): the canonical aim state (fixed rack, both hands in, virtual clock), one frame that draws
# the shadow map (not timed), then --frames frames in which nothing moves (no shadow pass). Reported per run:
#   passes       every scene pass and full-screen pass of the last frame with the size and sample count of the buffer it drew into, counted
#                by wrapping renderer.render and renderer.setRenderTarget here (the same on every build); "diagPasses" is the build's own
#                list (diag.snapshot().passList) when it has one, and the two must agree
#   shadedMP     the sum of those buffer sizes, in megapixels: every pixel a pass may shade once (overdraw inside a pass is not counted)
#   msaaMP       the part of it drawn into a multisampled buffer, with the largest sample count; canvasMP: drawn straight to the canvas,
#                which the browser antialiases (its sample count is the browser's choice and is not visible to the page)
#   frameMs      wall time of each timed frame (one pixel is read back before and after, so the drawing is finished when the clock stops) and
#                the median. This machine renders in software on two cores: the number is only good for
#                comparing two builds measured back to back with this tool. It is not a frame rate.
#   gpuMB        the readout's estimate of graphics memory (diag.snapshot().gpuBytes)
# Results are appended to FILE under runs[label/viewport/tier], so an old and a new build can share one file.
import argparse,statistics
from perf_common import *
WORK=r"""(()=>{const d=__d,S=d.scene,r=d.renderer;
 window.__work=post=>{const L=[];let inScene=0,inShadow=0,outer=null;const oR=r.render,oS=r.shadowMap.render,oT=r.setRenderTarget;
  const tgt=t=>t?[t.width,t.height,t.samples||0]:[r.domElement.width,r.domElement.height,-1];
  r.render=function(s){const t=r.getRenderTarget();if(s!==S){L.push(['fullscreen',...tgt(t)]);return oR.apply(this,arguments)}L.push([s.overrideMaterial?'depth':'main',...tgt(t)]);outer=t;inScene++;try{return oR.apply(this,arguments)}finally{inScene--}};
  r.shadowMap.render=function(l){if(this.enabled&&(this.autoUpdate||this.needsUpdate)&&l.length){L.push(['shadow',0,0,0]);inShadow++;try{return oS.apply(this,arguments)}finally{inShadow--}}return oS.apply(this,arguments)};
  r.setRenderTarget=function(t){if(t&&inScene&&!inShadow&&t!==outer)L.push(['refraction',...tgt(t)]);return oT.apply(this,arguments)};
  // the page hands its drawing commands to another process: reading one pixel back before and after makes the clock wait until they are done
  const gl=r.getContext(),px=new Uint8Array(4),sync=()=>{gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);r.resetState()};
  S.visible=true;d.post=post;__focus();sync();const t0=Date.now();try{__step(1)}finally{r.render=oR;r.shadowMap.render=oS;r.setRenderTarget=oT}
  sync();const ms=Date.now()-t0,s=d.diag.snapshot();
  return{ms,list:L,diag:s.passList||null,buffer:s.buffer,pixelRatio:s.pixelRatio,gpuBytes:s.gpuBytes,gpu:s.gpu,refraction:s.refractionBuffer,programs:s.programs,textures:s.textures,
    targets:d.diag.buffers?d.diag.buffers().map(t=>({w:t.width,h:t.height,samples:t.samples||0,half:t.texture.type===d.THREE.HalfFloatType,mip:!!t.texture.generateMipmaps})):null}};return true})()"""
def summarise(L):
    P=[p for p in L if p[0]!='shadow'];mp=lambda q:sum(p[1]*p[2] for p in q)/1e6
    return dict(passes=[dict(kind=p[0],w=p[1],h=p[2],samples=p[3]) for p in L],shadedMP=round(mp(P),3),sceneMP=round(mp([p for p in P if p[0]!='fullscreen']),3),fullscreenMP=round(mp([p for p in P if p[0]=='fullscreen']),3),
        msaaMP=round(mp([p for p in P if p[3]>0]),3),msaaSamples=max([p[3] for p in P if p[3]>0],default=0),canvasMP=round(mp([p for p in P if p[3]<0]),3),
        fullSizeFullscreen=sum(1 for p in P if p[0]=='fullscreen' and p[1]*p[2]>=.99*max(q[1]*q[2] for q in P)),shadowPasses=sum(1 for p in L if p[0]=='shadow'))
async def one(p,vp,tier,frames):
    v=VIEWPORTS[vp];pg=await open_canonical(p,vp,tier);post=shipped_post(pg,vp);await ev(pg,WORK);await settle(pg)
    await ev(pg,"if('shadowDirty' in __d)__d.shadowDirty=true;0");first=await ev(pg,"__work(%s)"%('true' if post else 'false'))
    runs=[await ev(pg,"__work(%s)"%('true' if post else 'false')) for _ in range(frames)];last=runs[-1];s=summarise(last['list'])
    if last['diag'] is not None:
        mine=[(q['kind'],q['w'],q['h'],q['samples']) for q in s['passes'] if q['kind']!='shadow'];theirs=[(q['kind'],q['w'],q['h'],q['samples']) for q in last['diag'] if q['kind']!='shadow'];s['diagAgrees']=mine==theirs
    s.update(viewport=vp,css=[v['W'],v['H']],dpr=v['dpr'],tier=tier,post=post,buffer=last['buffer'],pixelRatio=last['pixelRatio'],refraction=last['refraction'],frameMs=[r['ms'] for r in runs],frameMsMedian=statistics.median(r['ms'] for r in runs),
        shadowFrameMs=first['ms'],shadowPassesInFirst=sum(1 for q in first['list'] if q[0]=='shadow'),gpuMB=round(last['gpuBytes']/2**20,1),gpu=last['gpu'],targets=last['targets'],programs=last['programs'],textures=last['textures'],
        messages=[m for m in pg.msgs if 'GPU stall due to ReadPixels' not in m][:4])
    await pg.b.close();return s
async def main():
    ap=argparse.ArgumentParser();ap.add_argument('--out',required=True);ap.add_argument('--label',required=True);ap.add_argument('--tiers',default='low,medium,high');ap.add_argument('--viewports',default='mac,desk');ap.add_argument('--frames',type=int,default=5);a=ap.parse_args()
    res=json.load(open(a.out)) if os.path.exists(a.out) else {'tool':'tools/perf/work.py','note':'frameMs is software rendering on two cores: compare builds, do not read it as a frame rate','runs':{}}
    async with async_playwright() as p:
        for vp in a.viewports.split(','):
            for tier in a.tiers.split(','):
                s=await one(p,vp,tier,a.frames);s['url']=BASE;res['runs']['%s/%s/%s'%(a.label,vp,tier)]=s
                print('%-4s %-5s %-6s buffer %4dx%-4d pr %.2f  shaded %6.2f MP (scene %5.2f, full-screen %5.2f; multisampled %5.2f at %d samples; to canvas %5.2f)  full-size full-screen passes %d  refraction %s  frame %s ms median %.0f  memory %.0f MB%s'%(
                    a.label,vp,tier,s['buffer'][0],s['buffer'][1],s['pixelRatio'],s['shadedMP'],s['sceneMP'],s['fullscreenMP'],s['msaaMP'],s['msaaSamples'],s['canvasMP'],s['fullSizeFullscreen'],s['refraction'],s['frameMs'],s['frameMsMedian'],s['gpuMB'],'' if s.get('diagAgrees',True) else '  DIAG DISAGREES'),flush=True)
                if s['messages']:print('   messages:',s['messages'])
                os.makedirs(os.path.dirname(os.path.abspath(a.out)),exist_ok=True);json.dump(res,open(a.out,'w'),indent=1)
    print('wrote',a.out)
if __name__=='__main__':asyncio.run(main())
