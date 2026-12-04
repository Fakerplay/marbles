# shared harness: virtual clock so the game runs at a true 60 fps game-time regardless of render speed
import asyncio,sys,json,base64,time
from playwright.async_api import async_playwright
ARGS=["--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"]
URL='http://localhost:8770/index.html'
INIT=r"""
(()=>{
  const realRAF=window.requestAnimationFrame.bind(window),realST=window.setTimeout.bind(window),realCT=window.clearTimeout.bind(window),realNow=performance.now.bind(performance);
  let q=[],vt=realNow(),timers=[],tid=1e6,virt=false;
  window.__virt=(on)=>{virt=on;vt=realNow()};
  window.requestAnimationFrame=cb=>{if(!virt)return realRAF(cb);q.push(cb);return q.length};
  performance.now=()=>virt?vt:realNow();
  window.setTimeout=(fn,ms,...a)=>{if(!virt||typeof fn!=='function'||fn.__real)return realST(fn,ms,...a);const id=tid++;timers.push({id,t:vt+(ms||0),fn,a});return id};
  window.clearTimeout=id=>{if(id>=1e6){timers=timers.filter(t=>t.id!==id)}else realCT(id)};
  window.__step=(n=1,ms=1000/60)=>{for(let i=0;i<n;i++){vt+=ms;const due=timers.filter(t=>t.t<=vt);timers=timers.filter(t=>t.t>vt);for(const t of due)t.fn(...t.a);if(window.__pre)window.__pre();const c=q;q=[];for(const f of c)f(vt)}};
  const pump=()=>realRAF(pump);pump();
  window.__grab=()=>document.getElementById('c').toDataURL('image/jpeg',.92);
})();
"""
PATCH_FROM="ready:true,tips:null}"
PATCH_TO="ready:true,tips:null,get marbles(){return marbles},get striker(){return striker},get players(){return players},get cur(){return cur},set cur(v){cur=v},get mode(){return mode},get yaw(){return yaw},set yaw(v){yaw=v},get cock(){return cock},get handA(){return handA},get aimO(){return aimO},get captured(){return captured},startTurn,settle,RING,START,get composer(){return composer},get pushK(){return pushK},get focusD(){return focusD},set focusD(v){focusD=v},get camLook(){return camLook},get usePost(){return usePost},get qStep(){return qStep},grassiness,syncMesh}"
async def open_page(p,W=1280,H=720,dbg=True,patched=False,touch=False,virt=True,dpr=1,query='',reduced=False):
    b=await p.chromium.launch(args=ARGS)
    ctx=await b.new_context(viewport={'width':W,'height':H},has_touch=touch,device_scale_factor=dpr,reduced_motion='reduce' if reduced else 'no-preference')
    pg=await ctx.new_page()
    msgs=[];pg.on('pageerror',lambda e:msgs.append('PAGEERROR '+str(e)));pg.on('console',lambda m:msgs.append(m.type+': '+m.text) if m.type in('error','warning') else None)
    pg.msgs=msgs
    if patched:
        src=open('/home/claude/marbles_src/site/index.html').read();assert PATCH_FROM in src
        body=src.replace(PATCH_FROM,PATCH_TO)
        async def h(route):await route.fulfill(body=body,content_type='text/html')
        await pg.route('**/index.html',h)
    if virt:await pg.add_init_script(INIT)
    await pg.goto(URL+query+('#dbg' if dbg else ''))
    if dbg:
        await pg.wait_for_function("window.__d&&__d.ready",timeout=120000)
    else:
        await pg.wait_for_function("!document.getElementById('load')",timeout=120000)
    if virt:await pg.evaluate("__virt(true)")
    pg.b=b
    return pg
async def step(pg,n=1,ms=1000/60):
    await pg.evaluate(f"__step({n},{ms})")
async def shot(pg,path):
    await pg.screenshot(path=path,timeout=120000)
async def grab(pg,path,pre=''):
    # advance exactly one frame and read the canvas back in the same task (no HUD)
    d=await pg.evaluate('(()=>{'+pre+';__step(1);return __grab()})()')
    open(path,'wb').write(base64.b64decode(d.split(',')[1]))
async def st(pg):
    return await pg.evaluate("__d.st.state")
async def fast(pg,on=True):
    # hide the 3D scene so frames cost nothing (logic still runs)
    await pg.evaluate(f"__d.scene.visible={'false' if on else 'true'}")
async def run_until(pg,cond,maxframes=3000,chunk=30):
    n=0
    while n<maxframes:
        await step(pg,chunk);n+=chunk
        if await pg.evaluate(cond):return n
    return -1

async def skip(pg,n,post=None):
    """advance n frames without paying for rendering, then render one real frame"""
    was=await pg.evaluate("__d.post")
    await pg.evaluate("__d.scene.visible=false;__d.post=false")
    if n>1:await step(pg,n-1)
    want=was if post is None else post
    await pg.evaluate("__d.scene.visible=true;__d.post=%s"%('true' if want else 'false'))
    if want:
        await pg.evaluate("(()=>{try{const s=__d.st.state;__d.focusD=__d.camera.position.distanceTo(__d.camLook)*(s==='aim'||s==='snap'?1.55:1)}catch(e){}})()")
    await step(pg,1)

WORKAROUND="window.__pre=()=>{for(const b of [...__d.marbles,__d.striker])if(b&&b.z<=b.r+.05&&b.vz<0){b.vz=0;b.z=b.r}}"
