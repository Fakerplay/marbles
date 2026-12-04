# shared harness: virtual clock so the game runs at a true 60 fps game-time regardless of render speed
# Where the game is served is taken from the environment, and every path is derived from this file's own location:
#   MARBLES_URL             base URL of the build under test (default http://localhost:8770/)
#   MARBLES_QUERY           extra query string for every page load, e.g. q=high
#   MARBLES_BLOCK_EXTERNAL  1 = abort every request to a host other than the one in MARBLES_URL; the attempts are listed in pg.blocked
import asyncio,sys,json,base64,time,os,tempfile
from urllib.parse import urlsplit
from playwright.async_api import async_playwright
ARGS=["--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"]
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # the checkout this file lives in
BASE=os.environ.get('MARBLES_URL','http://localhost:8770/')
if BASE.endswith('.html'):BASE=BASE.rsplit('/',1)[0]
if not BASE.endswith('/'):BASE+='/'
URL=BASE+'index.html'
QUERY=os.environ.get('MARBLES_QUERY','').lstrip('?&')
BLOCK=os.environ.get('MARBLES_BLOCK_EXTERNAL','')=='1'
SHOTS=os.path.join(ROOT,'shots','')
TMP=os.path.join(tempfile.gettempdir(),'marbles_'+str(os.getuid()),'')
os.makedirs(SHOTS,exist_ok=True);os.makedirs(TMP,exist_ok=True)
def page_url(query='',dbg=True):
    q=[s for s in(query.lstrip('?&'),QUERY) if s]   # a query given by the test comes first, so it wins over MARBLES_QUERY
    return URL+('?'+'&'.join(q) if q else '')+('#dbg' if dbg else '')
async def guard(target):
    # with MARBLES_BLOCK_EXTERNAL=1: nothing may leave the origin under test. Returns the list that collects the attempts.
    blocked=[]
    if BLOCK:
        host=urlsplit(BASE).netloc
        async def h(route):
            u=route.request.url
            if u.startswith(('data:','blob:','about:')) or urlsplit(u).netloc==host:await route.continue_()
            else:blocked.append(u);await route.abort()
        await target.route('**/*',h)
    return blocked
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
    pg.msgs=msgs;pg.blocked=await guard(ctx)
    if patched:
        async def h(route):
            body=await(await route.fetch()).text();assert PATCH_FROM in body
            await route.fulfill(body=body.replace(PATCH_FROM,PATCH_TO),content_type='text/html')
        await pg.route('**/index.html*',h)
    if virt:await pg.add_init_script(INIT)
    await pg.goto(page_url(query,dbg))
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
