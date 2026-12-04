// ================= DIAGNOSTICS: the performance readout =================
// A small text panel and a `Copy report` button, for testing on real devices. It builds its own DOM and its own scoped styles, and
// reports what the renderer really did in the last frame: the counts come from watching the renderer (which passes ran, into which
// buffers), never from the quality table. When the panel is closed the per-frame cost is two clock reads and a few counters.
import {HalfFloatType,FloatType,RedFormat,RGFormat,DepthFormat,NearestFilter,LinearFilter,CubeUVReflectionMapping,Vector2} from 'three';

const N=2048;                                             // frames remembered: more than 10 s at 144 Hz
const ft=new Float32Array(N),js=new Float32Array(N),at=new Float64Array(N),tmp=new Float32Array(N);
let fi=0,fn=0,R=null,S=null,describe=()=>({}),lastNow=-1,pend=-1,t0=0,skip=true,open=false,el=null,vals=null,lastPaint=-1e9,gpuName=null,shadowSize=0,box=null;
const cur={shadow:0,depth:0,refraction:0,main:0,fullscreen:0,rw:0,rh:0},last={calls:0,triangles:0,shadow:0,depth:0,refraction:0,main:0,fullscreen:0,rw:0,rh:0,jsMs:0};let refrT=null;   // refrT: the buffer three.js refracts through, once seen
let list=[],lastList=[];   // every pass of the frame in order: [kind, width, height, samples of the buffer drawn into (-1: the canvas, antialiased by the browser)]
const note=(kind,t)=>{if(list.length<64)list.push(t?[kind,t.width,t.height,t.samples||0]:[kind,R.domElement.width,R.domElement.height,-1])};
const targets=new Set(),shadowMaps=new WeakSet(),hooked=new WeakSet(),v2=new Vector2(),subs=[];   // targets: every live buffer the renderer has drawn into

// ---- watching the renderer
function watch(){
  const oR=R.render,oS=R.shadowMap.render,oT=R.setRenderTarget;let inScene=0,inShadow=0,outer=null;
  // a render of the game's scene is the main pass, or the depth pass of the depth of field when a depth material overrides everything;
  // any other render is a full-screen step of the post-processing
  R.render=function(s){if(s!==S){cur.fullscreen++;note('fullscreen',this.getRenderTarget());return oR.apply(this,arguments)}
    if(s.overrideMaterial)cur.depth++;else cur.main++;outer=this.getRenderTarget();note(s.overrideMaterial?'depth':'main',outer);inScene++;try{return oR.apply(this,arguments)}finally{inScene--}};
  // the shadow map is redrawn inside every scene render unless shadows are off or frozen (the same three tests three.js makes)
  R.shadowMap.render=function(lights){
    if(!(this.enabled&&(this.autoUpdate||this.needsUpdate)&&lights.length))return oS.apply(this,arguments);
    cur.shadow++;inShadow++;try{oS.apply(this,arguments)}finally{inShadow--}
    for(const l of lights){const m=l.shadow&&l.shadow.map;if(m)note('shadow',m)}
    for(const l of lights){const m=l.shadow&&l.shadow.map;if(m){shadowSize=m.width;shadowMaps.add(m);if(l.shadow.mapPass)shadowMaps.add(l.shadow.mapPass)}}};
  // inside a scene render three.js switches to another buffer only for shadows and for the refraction (transmission) pass.
  // Every buffer drawn into is remembered until it is disposed, so the memory estimate covers what is allocated, not just what the last frame used.
  R.setRenderTarget=function(t){if(t){if(!targets.has(t)){targets.add(t);if(!hooked.has(t)){hooked.add(t);t.addEventListener('dispose',()=>targets.delete(t))}}if(inScene&&!inShadow&&t!==outer){cur.refraction++;cur.rw=t.width;cur.rh=t.height;refrT=t;note('refraction',t)}}return oT.apply(this,arguments)};
}

// ---- estimated GPU memory
// texture:        width x height x bytes per pixel, x 4/3 when it has mipmaps
// render target:  its colour texture by the same rule
//                 + width x height x bytes per pixel x samples when it is multisampled (the multisample buffer beside the resolved texture)
//                 + width x height x 4 for its depth buffer (x samples when multisampled), + width x height x 4 for a depth texture
// bytes per pixel = channels (1 red or depth, 2 red-green, otherwise 4) x bytes per channel (1, 2 for half float, 4 for float)
// Counted: every texture a material in the scene uses (including those passed to shaders as uniforms), the sky, the filtered
// environment map three.js derives from it, and every render target that has been drawn into and not disposed since: the shadow
// map, the post-processing buffers and the refraction buffer. Driver overhead, geometry and compressed formats are not modelled: it is an estimate.
const bpp=t=>(t.format===RedFormat||t.format===DepthFormat?1:t.format===RGFormat?2:4)*(t.type===HalfFloatType?2:t.type===FloatType?4:1);
const mipped=t=>(t.mipmaps&&t.mipmaps.length>1)||(t.generateMipmaps&&t.minFilter!==NearestFilter&&t.minFilter!==LinearFilter);
function texBytes(t){const im=t.image||{},w=im.naturalWidth||im.width||0,h=im.naturalHeight||im.height||0;return Math.round(w*h*bpp(t)*(mipped(t)?4/3:1))}
function rtBytes(t){const w=t.width,h=t.height,b=bpp(t.texture),s=t.samples||0;let n=w*h*b*(mipped(t.texture)?4/3:1);if(s>0)n+=w*h*b*s;if(t.depthBuffer)n+=w*h*4*Math.max(1,s);if(t.depthTexture)n+=w*h*4;return Math.round(n)}
function gpu(){
  const seen=new Set(),env=new Set();let tex=0,envB=0,shadow=0,rt=0,nTex=0;for(const t of targets)seen.add(t.texture);   // a buffer's own texture is counted with the buffer
  const add=t=>{if(!t||!t.isTexture||seen.has(t))return;seen.add(t);if(t.isRenderTargetTexture||!R.properties.get(t).__webglTexture)return;tex+=texBytes(t);nTex++};
  const mat=m=>{if(!m)return;for(const k in m){const v=m[k];if(v&&v.isTexture)add(v)}
    const p=R.properties.get(m);if(p.uniforms)for(const k in p.uniforms){const u=p.uniforms[k];if(u&&u.value&&u.value.isTexture)add(u.value)}
    if(p.envMap&&p.envMap.isRenderTargetTexture&&!env.has(p.envMap)&&!seen.has(p.envMap)){env.add(p.envMap);envB+=Math.round(p.envMap.image.width*p.envMap.image.height*bpp(p.envMap))}};
  S.traverse(o=>{const m=o.material;if(m){if(Array.isArray(m))m.forEach(mat);else mat(m)}});add(S.environment);add(S.background);
  let nEnv=0,refr=0,nRt=0;   // the filtered sky is a texture three.js renders once: it is counted with the textures, not with the per-frame buffers
  for(const t of targets){const b=rtBytes(t);if(shadowMaps.has(t))shadow+=b;else if(t.texture.mapping===CubeUVReflectionMapping){envB+=b;nEnv++}else{rt+=b;nRt++;if(t===refrT)refr=b}}
  return{textureBytes:tex,envBytes:envB,shadowBytes:shadow,targetBytes:rt,refractionBytes:refr,totalBytes:tex+envB+shadow+rt,counted:nTex+env.size+nEnv,targets:targets.size,buffers:nRt};
}

// ---- frame statistics from the ring of the last N frame intervals
function stats(){
  const now=lastNow;let n1=0,s1=0,j1=0,max5=0,n10=0;
  for(let k=0;k<fn;k++){const i=(fi-1-k+N)%N,age=now-at[i];if(age>10000)break;const d=ft[i];tmp[n10++]=d;if(age<=5000&&d>max5)max5=d;if(age<=1000){n1++;s1+=d;j1+=js[i]}}
  const a=tmp.subarray(0,n10).sort(),pc=p=>n10?a[Math.min(n10-1,Math.floor(p*n10))]:0;
  let low=0;if(n10){const k=Math.max(1,Math.round(n10*.01));let s=0;for(let i=n10-k;i<n10;i++)s+=a[i];low=1000/(s/k)}
  return{fps:s1>0?n1*1000/s1:0,slowestMs:max5,low1:low,jsMs:n1?j1/n1:last.jsMs,frameMs:{median:pc(.5),p90:pc(.9),p95:pc(.95),p99:pc(.99),longest:n10?a[n10-1]:0,frames:n10}};
}
function gpuString(){
  if(gpuName!==null)return gpuName;gpuName='';
  try{const gl=R.getContext();let s=gl.getParameter(gl.RENDERER)||'';
    if(!s||/^(WebKit WebGL|Mozilla)$/.test(s)){const e=gl.getExtension('WEBGL_debug_renderer_info');if(e)s=gl.getParameter(e.UNMASKED_RENDERER_WEBGL)||s}gpuName=String(s)}catch(_){}
  return gpuName;
}

// ---- the data
function snapshot(){
  const st=stats(),q=describe()||{},g=gpu(),sz=R.getDrawingBufferSize(v2);
  return{open,fps:st.fps,slowestMs:st.slowestMs,low1:st.low1,jsMs:st.jsMs,frameMs:st.frameMs,
    mode:q.mode,rung:q.rung,rungName:q.rungName,label:q.label,steps:q.steps,governor:q.governor,texSet:q.texSet,settings:q.settings,
    buffer:[sz.x,sz.y],pixelRatio:R.getPixelRatio(),calls:last.calls,triangles:last.triangles,
    glass:(q.settings||{}).glass,refractionBuffer:last.refraction?[last.rw,last.rh]:null,shadowDrawn:last.shadow>0,
    passes:{shadow:last.shadow,depth:last.depth,refraction:last.refraction,main:last.main},passList:lastList.map(p=>({kind:p[0],w:p[1],h:p[2],samples:p[3]})),scenePasses:last.shadow+last.depth+last.refraction+last.main,fullscreenPasses:last.fullscreen,
    shadowMapSize:last.shadow?shadowSize:0,shadowMapAllocated:shadowSize,textures:R.info.memory.textures,geometries:R.info.memory.geometries,programs:R.info.programs?R.info.programs.length:0,
    gpuBytes:g.totalBytes,gpu:g,webgl:R.capabilities.isWebGL2?2:1,renderer:gpuString(),
    viewport:[innerWidth,innerHeight],devicePixelRatio:window.devicePixelRatio||1,userAgent:navigator.userAgent};
}
const GLASS={envmap:'Reflection only',refract:'Refraction','refract-half':'Refraction, half size'};
const f1=v=>v.toFixed(1),f2=v=>v.toFixed(2),mb=b=>Math.round(b/1048576),num=v=>String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g,',');
function report(){
  const s=snapshot(),p=s.passes,m=s.frameMs,g=s.gpu,q=s.settings||{};
  return['Marbles performance report',
    'Quality: '+s.label+' (rung '+s.rung+', stepped down '+s.steps+(s.steps===1?' time':' times')+' this session)',
    'Frames per second: '+f1(s.fps)+' (last second)',
    'Slowest frame: '+f1(s.slowestMs)+' ms (last 5 s)',
    '1% low: '+f1(s.low1)+' frames per second (last 10 s)',
    'Script per frame: '+f2(s.jsMs)+' ms',
    'Frame times over the last 10 s: median '+f1(m.median)+' ms, 90% '+f1(m.p90)+' ms, 95% '+f1(m.p95)+' ms, 99% '+f1(m.p99)+' ms, longest '+f1(m.longest)+' ms, '+m.frames+' frames',
    'Resolution: '+s.buffer[0]+' x '+s.buffer[1]+' at pixel ratio '+f2(s.pixelRatio),
    'Draw calls: '+num(s.calls)+', triangles: '+num(s.triangles)+' (last frame, all passes)',
    'Scene passes: '+s.scenePasses+' (shadow '+p.shadow+', depth '+p.depth+', refraction '+p.refraction+', main '+p.main+'), full-screen passes: '+s.fullscreenPasses,
    'Shadow map: '+(s.shadowMapAllocated||'none')+(s.shadowMapAllocated?s.shadowDrawn?', drawn in the last frame':', not drawn in the last frame (nothing moved)':''),
    'Glass: '+(GLASS[s.glass]||'not reported').toLowerCase()+(s.refractionBuffer?', refraction buffer '+s.refractionBuffer[0]+' x '+s.refractionBuffer[1]:', no refraction pass in the last frame'),
    'Textures: '+s.textures+', estimated graphics memory: '+mb(s.gpuBytes)+' MB (textures '+mb(g.textureBytes+g.envBytes)+', shadow map '+mb(g.shadowBytes)+', other buffers '+mb(g.targetBytes)+')',
    'Texture set: '+s.texSet,
    'Settings: '+Object.keys(q).map(k=>k+' '+(Array.isArray(q[k])?q[k].join('x'):q[k])).join(', '),
    'WebGL '+s.webgl+', renderer: '+(s.renderer||'not reported'),
    'Viewport: '+s.viewport[0]+' x '+s.viewport[1]+', device pixel ratio '+s.devicePixelRatio,
    'User agent: '+s.userAgent,
    'Time: '+new Date().toISOString()].join('\n');
}

// ---- the panel
const CSS=`#diag{position:fixed;left:max(12px,env(safe-area-inset-left));top:calc(max(12px,env(safe-area-inset-top)) + 104px);width:min(300px,calc(100vw - 24px));margin:0;padding:8px 10px;border-radius:12px;
 background:rgba(22,15,9,.64);color:#f6ead8;font:400 12px/15px Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;pointer-events:none;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);
 display:grid;grid-template-columns:auto 1fr;gap:0 10px;text-align:left}
#diag[hidden]{display:none}
#diag span{color:#d9c4a8;white-space:nowrap}
#diag b{font-weight:500;text-align:right;overflow-wrap:anywhere}
#diag i{grid-column:1/-1;font-style:normal;color:#d9c4a8}
#diag i.one{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#diag button,#diagCopy button{font:500 12px/1 Inter,system-ui,sans-serif;min-height:30px;padding:0 12px;border-radius:9px;pointer-events:auto}
#diag button{grid-column:1/-1;justify-self:start;margin-top:6px}
#diagCopy{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(420px,calc(100vw - 24px));max-height:calc(100vh - 24px);z-index:6;display:grid;gap:8px;padding:14px;border-radius:14px;
 background:rgba(44,29,17,.96);color:#f6ead8;font:400 13px/1.4 Inter,system-ui,sans-serif;box-shadow:0 20px 50px rgba(0,0,0,.4)}
#diagCopy[hidden]{display:none}
#diagCopy textarea{width:100%;height:min(260px,50vh);resize:none;border:1.5px solid rgba(246,234,216,.35);border-radius:9px;background:rgba(22,15,9,.5);color:#f6ead8;font:400 12px/1.4 Inter,system-ui,sans-serif;padding:8px;-webkit-user-select:text;user-select:text}
#diagCopy button{justify-self:end}
/* a phone held sideways: narrower and tighter, between the score chip and the bottom edge, left of the prompt and the toast */
@media (max-height:520px){#diag{top:calc(max(12px,env(safe-area-inset-top)) + 76px);width:228px;padding:6px 9px;line-height:14px;max-height:calc(100vh - max(12px,env(safe-area-inset-top)) - 88px);overflow:hidden;gap:0 6px}#diag button{min-height:28px;margin-top:4px}}`;
const ROWS=[['fps','Frames per second'],['slow','Slowest, 1% low'],['js','Script per frame'],['q','Quality'],['res','Resolution'],['draw','Draws, triangles'],['pass','Scene passes'],['passes'],
  ['shadow','Shadow map'],['glass','Glass'],['tex','Textures, memory'],['set','Texture set'],['steps','Stepped down'],['gl']];
function build(){
  const st=document.createElement('style');st.textContent=CSS;document.head.appendChild(st);
  el=document.createElement('div');el.id='diag';el.hidden=true;el.setAttribute('aria-label','Performance readout');vals={};
  for(const[k,label]of ROWS){
    if(label){const s=document.createElement('span');s.textContent=label;el.appendChild(s);vals[k]=el.appendChild(document.createElement('b'))}
    else{vals[k]=el.appendChild(document.createElement('i'));if(k==='gl'){vals[k].className='one';vals[k].dataset.raw='1'}}
    vals[k].textContent='–'}
  const b=el.appendChild(document.createElement('button'));b.type='button';b.textContent='Copy report';b.onclick=copy;vals.copy=b;
  const hud=document.getElementById('hud');   // before the HUD in the document, so chips, prompts and the pull gauge always draw on top of it
  if(hud&&hud.parentNode)hud.parentNode.insertBefore(el,hud);else document.body.appendChild(el);
}
const put=(k,t)=>{if(vals[k].textContent!==t)vals[k].textContent=t};
function paint(){
  const s=snapshot(),p=s.passes;
  put('fps',f1(s.fps));put('slow',f1(s.slowestMs)+' ms · '+f1(s.low1));put('js',f2(s.jsMs)+' ms');put('q',s.label||'–');
  put('res',s.buffer[0]+' × '+s.buffer[1]+' · '+f2(s.pixelRatio));put('draw',num(s.calls)+' · '+num(s.triangles));put('pass',String(s.scenePasses));
  put('passes','Shadow '+p.shadow+' · depth '+p.depth+' · refraction '+p.refraction+' · main '+p.main);
  put('shadow',s.shadowMapAllocated?s.shadowMapAllocated+(s.shadowDrawn?' · drawn':' · skipped'):'none');put('glass',(GLASS[s.glass]||'–')+(s.refractionBuffer?' · '+s.refractionBuffer[0]+' × '+s.refractionBuffer[1]:''));put('tex',s.textures+' · '+mb(s.gpuBytes)+' MB');put('set',s.texSet||'–');
  put('steps',s.steps===1?'1 time':(s.steps||0)+' times');put('gl','WebGL '+s.webgl+(s.renderer?' · '+s.renderer:''));vals.gl.title=s.renderer||'';
}
async function copy(){
  if(vals.copy&&document.activeElement===vals.copy)vals.copy.blur();   // or Space and the game keys would go to the button
  const t=report();let ok=false;
  try{if(navigator.clipboard&&navigator.clipboard.writeText){await navigator.clipboard.writeText(t);ok=true}}catch(_){}
  diag.lastReport=t;
  if(ok){vals.copy.textContent='Copied';setTimeout(()=>{vals.copy.textContent='Copy report'},1500);return}
  // no clipboard access: show the text, selected, so it can be copied by hand
  if(!box){box=document.createElement('div');box.id='diagCopy';box.setAttribute('role','dialog');box.setAttribute('aria-label','Performance report');
    const p=box.appendChild(document.createElement('div'));p.textContent='Select the text below and copy it';
    const ta=box.appendChild(document.createElement('textarea'));ta.readOnly=true;ta.setAttribute('aria-label','Performance report');
    const b=box.appendChild(document.createElement('button'));b.type='button';b.textContent='Close';// closing also gives up the keyboard focus, which would otherwise stay in the hidden text box and swallow the game's keys
    const shut=()=>{box.hidden=true;if(box.contains(document.activeElement))document.activeElement.blur()};b.onclick=shut;
    box.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Escape')shut()});document.body.appendChild(box)}
  const ta=box.querySelector('textarea');ta.value=t;box.hidden=false;ta.focus();ta.select();
}

export const diag={
  lastReport:'',
  // init({renderer, scene, describe}): describe() is quality.describe; call once, before the first frame
  init(o){R=o.renderer;S=o.scene;if(o.describe)describe=o.describe;R.info.autoReset=false;watch();
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)skip=true})},
  // begin(now) as the first thing in the frame callback, end() as the last
  begin(now){t0=performance.now();pend=lastNow>=0&&!skip?now-lastNow:-1;skip=false;lastNow=now;R.info.reset();cur.shadow=cur.depth=cur.refraction=cur.main=cur.fullscreen=0;list=[]},
  end(){
    const j=performance.now()-t0;last.jsMs=j;if(pend>=0){ft[fi]=pend;js[fi]=j;at[fi]=lastNow;fi=(fi+1)%N;if(fn<N)fn++}
    last.calls=R.info.render.calls;last.triangles=R.info.render.triangles;last.shadow=cur.shadow;last.depth=cur.depth;last.refraction=cur.refraction;last.main=cur.main;last.fullscreen=cur.fullscreen;last.rw=cur.rw;last.rh=cur.rh;lastList=list;
    if(open&&(lastNow-lastPaint>=250||lastNow<lastPaint)){lastPaint=lastNow;paint()}},
  get isOpen(){return open},
  open(){if(open)return;if(!el)build();open=true;el.hidden=false;lastPaint=-1e9;if(R)paint();for(const f of subs)f(true)},
  close(){if(!open)return;open=false;el.hidden=true;if(box)box.hidden=true;for(const f of subs)f(false)},
  toggle(){if(open)this.close();else this.open();return open},
  onToggle(fn){subs.push(fn)},
  // buffers(): every render target that has been drawn into and not disposed; refractionTarget(): the one three.js refracts through, if it exists
  buffers(){return[...targets]},
  refractionTarget(){return refrT&&targets.has(refrT)?refrT:null},
  snapshot,report,copy,
};
