# Shared pieces of the measurement tools. Everything here works against any build that exposes window.__d (page URL ending in #dbg),
# including the original game (commit 8df8cb1), so that "before" and "after" always come from the same tool.
import asyncio,sys,json,os,base64,io
sys.path.insert(0,os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),'ux'))
from harness import *
VIEWPORTS={'desk':dict(W=1280,H=720,dpr=1,touch=False),'phone':dict(W=390,H=844,dpr=3,touch=True),
           'mac':dict(W=1512,H=754,dpr=2,touch=False)}   # mac: the reference device of round 2 (Chrome window 1512x754 at device pixel ratio 2)
T0=4e6   # every canonical frame is rendered at this virtual time (ms) plus a fixed number of frames
async def ev(pg,js):return await pg.evaluate(js)

# --- helpers installed in the page -----------------------------------------------------------------------------------------------
HELPERS=r"""(()=>{
 const d=__d,T=d.THREE,r=d.renderer;
 // a fixed rack: positions and orientations from a seeded generator (the game itself racks with Math.random)
 window.__rack=(seed=7)=>{let s=seed;const R=()=>(s=(s*16807)%2147483647)/2147483647,ms=d.marbles,P=[],RR=220,MR=ms[0].r;
   while(P.length<ms.length){const a=R()*Math.PI*2,q=Math.sqrt(R())*RR*.6,x=Math.cos(a)*q,y=Math.sin(a)*q;if(P.every(p=>Math.hypot(p[0]-x,p[1]-y)>MR*3.4))P.push([x,y])}
   ms.forEach((m,i)=>{const u=R(),v=R()*Math.PI*2,w=R()*Math.PI*2,a=Math.sqrt(1-u),c=Math.sqrt(u),q=[a*Math.sin(v),a*Math.cos(v),c*Math.sin(w),c*Math.cos(w)];
     Object.assign(m,{x:P[i][0],y:P[i][1],px:P[i][0],py:P[i][1],_x:P[i][0],_y:P[i][1],_ox:P[i][0],_oy:P[i][1],_rx:P[i][0],_ry:P[i][1]});for(let k=0;k<4;k++)m.quat[k]=m._q[k]=m._oq[k]=q[k]});if(d.reX)d.reX();return P.length};   // (reX: the gold and rare marbles and the starting powers follow the rack)
 // jump the virtual clock to exactly t (two hops: the second difference is exact in floating point)
 window.__at=t=>{let n=performance.now();if(n>=t)throw new Error('virtual time is already past '+t);if(n<t*.9)__step(1,t*.9-n);__step(1,t-performance.now());return performance.now()};
 // the wind that moves the grass: the uniform object is shared with the game's own counter
 window.__wind=v=>{if(d.windT){d.windT.value=v;return true}let ok=false;d.scene.traverse(o=>{if(o.isInstancedMesh){const p=r.properties.get(o.material);if(p&&p.uniforms&&p.uniforms.uT){p.uniforms.uT.value=v;ok=true}}});return ok};
 window.__grain0=()=>{const c=d.composer;if(!c)return false;let ok=false;for(const p of c.passes)if(p.uniforms&&p.uniforms.amt){p.uniforms.amt.value=0;ok=true}return ok};
 window.__focus=()=>{try{const s=d.st.state;d.focusD=d.camera.position.distanceTo(d.camLook)*(s==='aim'||s==='snap'?1.55:1)}catch(e){}};
 // --- what one frame asks of the GPU, counted by instrumenting the renderer (independent of the game's own readout) ---
 const bpp=t=>{const ch=t.format===T.RedFormat||t.format===T.DepthFormat?1:t.format===T.RGFormat?2:4,by=t.type===T.HalfFloatType?2:t.type===T.FloatType?4:1;return ch*by};
 // estimated GPU memory (the same formula as src/diag.js): a texture is width x height x bytes per pixel, x 4/3 when it has mipmaps;
 // a render target is its colour texture by the same rule, plus width x height x bytes per pixel x samples when multisampled,
 // plus a 4-byte depth buffer per pixel (per sample when multisampled), plus 4 bytes per pixel for a depth texture
 const mip=t=>(t.mipmaps&&t.mipmaps.length>1)||(t.generateMipmaps&&t.minFilter!==T.NearestFilter&&t.minFilter!==T.LinearFilter);
 const texBytes=t=>{const im=t.image||{},w=im.width||im.naturalWidth||0,h=im.height||im.naturalHeight||0;return{w,h,bytes:Math.round(w*h*bpp(t)*(mip(t)?4/3:1))}};
 const rtBytes=t=>{const w=t.width,h=t.height,tx=t.texture,b=bpp(tx),s=t.samples||0;let n=w*h*b*(mip(tx)?4/3:1);if(s>0)n+=w*h*b*s;if(t.depthBuffer)n+=w*h*4*Math.max(1,s);if(t.depthTexture)n+=w*h*4;return Math.round(n)};
 window.__gpu=(targets)=>{const seen=new Map(),add=t=>{if(t&&t.isTexture&&!t.isRenderTargetTexture&&!seen.has(t.uuid)&&r.properties.get(t).__webglTexture)seen.set(t.uuid,t)};
   const env=new Map();
   const mat=m=>{if(!m)return;for(const k in m)add(m[k]);const p=r.properties.get(m);if(p){if(p.uniforms)for(const k in p.uniforms)add(p.uniforms[k]&&p.uniforms[k].value);if(p.envMap&&p.envMap.isRenderTargetTexture)env.set(p.envMap.uuid,p.envMap)}};
   d.scene.traverse(o=>{if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(mat)});add(d.scene.environment);add(d.scene.background);
   let tb=0;const tex=[];for(const t of seen.values()){const b=texBytes(t);tb+=b.bytes;tex.push([b.w,b.h,b.bytes])}
   let eb=0;for(const t of env.values()){const b=Math.round(t.image.width*t.image.height*bpp(t));eb+=b;tex.push([t.image.width,t.image.height,b,'pmrem'])}
   const rts=[];let rb=0,sb=0;for(const t of targets||[]){const b=rtBytes(t),sh=!!(d.sun&&d.sun.shadow.map===t);if(sh)sb+=b;else rb+=b;rts.push({w:t.width,h:t.height,samples:t.samples||0,half:t.texture.type===T.HalfFloatType,mip:!!mip(t.texture),depth:!!t.depthBuffer,shadow:sh,bytes:b})}
   return{textures:seen.size,textureBytes:tb,envBytes:eb,shadowBytes:sb,targetBytes:rb,targets:rts.length,totalBytes:tb+eb+sb+rb,textureList:tex.sort((a,b)=>b[2]-a[2]),targetList:rts.sort((a,b)=>b.bytes-a.bytes)}};
 // render exactly one frame with the scene visible and report what happened in it
 window.__frame1=(post)=>{const S=d.scene,c={shadow:0,depth:0,refraction:0,main:0,fullscreen:0},targets=new Set();let inScene=0,inShadow=0,outer=null;
   const oR=r.render,oS=r.shadowMap.render,oT=r.setRenderTarget;
   r.render=function(s){if(s!==S){c.fullscreen++;return oR.apply(this,arguments)}if(s.overrideMaterial)c.depth++;else c.main++;outer=r.getRenderTarget();inScene++;try{return oR.apply(this,arguments)}finally{inScene--}};
   r.shadowMap.render=function(l){if(this.enabled&&(this.autoUpdate||this.needsUpdate)&&l.length){c.shadow++;inShadow++;try{return oS.apply(this,arguments)}finally{inShadow--}}return oS.apply(this,arguments)};
   r.setRenderTarget=function(t){if(t){targets.add(t);if(inScene&&!inShadow&&t!==outer)c.refraction++}return oT.apply(this,arguments)};
   const ar=r.info.autoReset;S.visible=true;if(post!==undefined)d.post=post;__focus();r.info.autoReset=false;r.info.reset();
   const t0=Date.now();try{__step(1)}finally{r.render=oR;r.shadowMap.render=oS;r.setRenderTarget=oT}
   const sz=r.getDrawingBufferSize(new T.Vector2()),sm=d.sun.shadow,out={calls:r.info.render.calls,triangles:r.info.render.triangles,points:r.info.render.points,lines:r.info.render.lines,
     buffer:[sz.x,sz.y],pixelRatio:r.getPixelRatio(),devicePixelRatio:devicePixelRatio,shadowMapSize:sm.map?sm.map.width:sm.mapSize.x,shadowType:r.shadowMap.type,
     postFlag:!!d.post,postRan:c.fullscreen>0,passes:c,scenePasses:c.shadow+c.depth+c.refraction+c.main,geometries:r.info.memory.geometries,texturesInfo:r.info.memory.textures,programs:r.info.programs?r.info.programs.length:null,
     gpu:__gpu(targets),wallMsVisibleFrame:Date.now()-t0,state:d.st.state,shotT:d.st.shotT,
     visibleMeshes:(()=>{let n=0;S.traverse(o=>{if((o.isMesh||o.isSprite)&&o.visible)n++});return n})()};
   r.info.autoReset=ar;if(d.diag&&d.diag.snapshot)try{out.diag=d.diag.snapshot()}catch(e){out.diagError=String(e)}
   if(d.q&&d.q.describe)try{out.quality=d.q.describe()}catch(e){}
   return out};
 window.__png=()=>document.getElementById('c').toDataURL('image/png');
 return true})()"""

async def open_canonical(p,vp,tier='default',query='',patched=False):
    """A page in the canonical state: two-player game, fixed rack, aim, hands fully in, scene hidden, virtual time T0+300 frames."""
    v=VIEWPORTS[vp];q='&'.join(s for s in(query.lstrip('?&'),('q='+tier) if tier!='default' else '') if s)
    pg=await open_page(p,v['W'],v['H'],touch=v['touch'],dpr=v['dpr'],query=('?'+q) if q else '',patched=patched)
    await ev(pg,HELPERS);pg.post0=await ev(pg,"!!__d.post");pg.has_q=await ev(pg,"!!__d.q")
    await ev(pg,"__d.scene.visible=false;__d.post=false;try{localStorage.clear()}catch(e){}")
    if 'intro' not in query:await ev(pg,"__rack(7)")
    return pg
async def settle(pg,frames=300,t=T0):
    # time only moves forward: a second picture on the same page must name a later time
    await ev(pg,f"__at({t});__step({frames})")
def shipped_post(pg,vp):
    # The original game builds post-processing on a phone only because the debug URL asks for it; players on phones never get it.
    # So on that build the phone is measured as shipped (post off). Builds with quality tiers decide for themselves.
    return pg.post0 if (pg.has_q or not VIEWPORTS[vp]['touch']) else False
def save_png(data_url,path):
    from PIL import Image
    im=Image.open(io.BytesIO(base64.b64decode(data_url.split(',')[1]))).convert('RGB');os.makedirs(os.path.dirname(path),exist_ok=True);im.save(path,optimize=True);return im.size
