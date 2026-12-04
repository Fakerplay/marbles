# Loading: what is requested, whether the bar tells the truth, and what happens when a file cannot be fetched.
#   MARBLES_URL=http://localhost:<port>/ python3 tools/qa/q_load.py [--out perf/t2_load.json] [--fast] [--parts 1,2,3,4]
# 1. Request sets. For ?q=low, ?q=medium (desktop and phone viewport) and ?q=high the page must request manifest.json and exactly the
#    files of the chosen texture set (taken from the manifest served by the build under test), each once, with no 404, no failed
#    request and nothing from another origin. The dev build still links Inter from Google Fonts until fonts are self-hosted (task
#    t4-release); those two hosts are listed and tolerated here, every other foreign host fails the check.
# 2. Honest progress. With the cache off and the connection throttled through the Chrome DevTools Protocol (4 Mbit/s down, 1 Mbit/s up,
#    100 ms latency) the loading bar is sampled about every 60 ms: its position (the width the page gives the bar, which is what the
#    loader reported) and, at the same moment, the true fraction: asset bytes the browser has received (Network.dataReceived) over the
#    manifest total for the set. The bar must never move backwards, never be more than 0.10 away from the truth, and not be full before
#    the last byte. The time of the last asset byte must be within the plan's limit (12 s full, 7 s half); the main-thread time of the
#    sky conversion is reported (target 150 ms; only above 500 ms does it fail, because timing here depends on the machine's load).
# 3. Failure. A file that fails once and then loads: the game starts. A file that fails twice: the existing message
#    "Could not load the game files. Check your connection and reload." appears and the file was asked for exactly twice.
# 4. The sky the page built equals the reference decoder of tools/assets/asset_lib.py at sample points (catches colour management or
#    premultiplication in the browser's read-back).
# --fast: only one viewport per texture set in part 1 (high desktop, low desktop) and the full set in part 2.
import sys,os,json,time,asyncio
sys.path.insert(0,os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),'ux'))
sys.path.insert(0,os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),'assets'))
from harness import *
from urllib.request import urlopen
FONT_HOSTS=('fonts.googleapis.com','fonts.gstatic.com')
MSG='Could not load the game files. Check your connection and reload.'
fails=[];n_checks=0;OUT={}
def check(name,ok,detail=''):
    global n_checks;n_checks+=1;print(('  ok    ' if ok else '  FAIL  ')+name+('   '+str(detail) if detail else ''),flush=True)
    if not ok:fails.append(name)
MAN=json.load(urlopen(BASE+'assets/manifest.json'))
def set_files(s):
    y=MAN['shared']['sky'][s];return {e['url']:e['bytes'] for e in list(MAN['sets'][s].values())+[y['base'],y['gain'],MAN['shared']['hand']]}
def rel(u):return u[len(BASE):].split('?')[0] if u.startswith(BASE) else u
async def new_page(p,W,H,touch,dpr):
    b=await p.chromium.launch(args=ARGS);ctx=await b.new_context(viewport={'width':W,'height':H},has_touch=touch,device_scale_factor=dpr);pg=await ctx.new_page();pg.b=b;pg.ctx=ctx
    pg.msgs=[];pg.on('pageerror',lambda e:pg.msgs.append('PAGEERROR '+str(e)));return pg
async def requests_for(p,q,W,H,touch,dpr,want_set):
    pg=await new_page(p,W,H,touch,dpr);reqs=[];resp={};failed=[]
    pg.on('request',lambda r:reqs.append(r.url));pg.on('response',lambda r:resp.__setitem__(r.url,r.status));pg.on('requestfailed',lambda r:failed.append(r.url))
    await pg.goto(page_url('q='+q));await pg.wait_for_function("window.__d&&__d.ready",timeout=240000)
    info=await pg.evaluate("__d.assets");tex=await pg.evaluate("__d.q.describe().texSet");await pg.b.close()
    assets=sorted(rel(u) for u in reqs if '/assets/' in u);want=sorted(['assets/manifest.json']+['assets/'+f for f in set_files(want_set)])
    foreign=sorted(set(urlsplit(u).netloc for u in reqs if not u.startswith(BASE) and not u.startswith(('data:','blob:'))));name='?q=%s at %dx%d%s'%(q,W,H,' touch' if touch else '')
    check(name+': texture set '+want_set+', and exactly its %d files plus the manifest are requested, once each'%len(set_files(want_set)),tex==want_set and info['texSet']==want_set and assets==want,'' if assets==want else 'unexpected %s, missing %s'%(sorted(set(assets)-set(want)),sorted(set(want)-set(assets))))
    bad=[rel(u)+' '+str(s) for u,s in resp.items() if s>=400];check(name+': no failed request and no 4xx/5xx',not bad and not failed,bad+failed)
    other=[h for h in foreign if h not in FONT_HOSTS];check(name+': no request to another origin'+(' (the dev build\'s Google Fonts links are tolerated here; removing them is t4-release)' if foreign and not other else ''),not other,foreign)
    tot=sum(set_files(want_set).values());files_ok=sorted(f['url'] for f in info['files'])==sorted(set_files(want_set)) and all(f['bytes']==set_files(want_set)[f['url']] for f in info['files'])
    lim=130e6 if want_set=='full' else 45e6
    check(name+': the readout data is right (files and bytes as in the manifest, total %d bytes, estimated texture memory %.1f MB <= %.0f MB)'%(tot,info['gpuBytes']/1e6,lim/1e6),files_ok and info['totalBytes']==tot and info['gpuBytes']<=lim)
    check(name+': no page error',not pg.msgs,pg.msgs[:3]);return info
async def throttled(p,q,want_set,W=1280,H=720,touch=False,dpr=1):
    pg=await new_page(p,W,H,touch,dpr);cdp=await pg.ctx.new_cdp_session(pg);files=set_files(want_set);total=sum(files.values())
    ids={};got={'n':0,'last':None,'first':None}
    def on_req(e):
        u=e['request']['url']
        if u.startswith(BASE+'assets/') and rel(u)!='assets/manifest.json':ids[e['requestId']]=u
    def on_data(e):
        if e['requestId'] in ids:
            got['n']+=e['dataLength'];got['last']=time.time()
            if got['first'] is None:got['first']=time.time()
    cdp.on('Network.requestWillBeSent',on_req);cdp.on('Network.dataReceived',on_data)
    await cdp.send('Network.enable');await cdp.send('Network.setCacheDisabled',{'cacheDisabled':True})
    await cdp.send('Network.emulateNetworkConditions',{'offline':False,'latency':100,'downloadThroughput':4e6/8,'uploadThroughput':1e6/8})
    # the page's own record of every position the loader gave the bar (so no change between two samples is missed)
    await pg.add_init_script("""(()=>{window.__bar=[];const t=setInterval(()=>{const b=document.querySelector('#loadB b');if(!b)return;clearInterval(t);
      let last=null;const rec=()=>{const v=parseFloat(b.style.width)||0;if(v!==last){last=v;__bar.push(v)}};rec();new MutationObserver(rec).observe(b,{attributes:true,attributeFilter:['style']});
      const T=document.getElementById('loadT');window.__barText=[T.textContent];new MutationObserver(()=>__barText.push(T.textContent+'@'+last)).observe(T,{childList:true,characterData:true,subtree:true})},1)})()""")
    t0=time.time();await pg.goto(page_url('q='+q),wait_until='commit');samples=[];text=''
    while time.time()-t0<180:
        s=await pg.evaluate("(()=>{const b=document.querySelector('#loadB b'),t=document.getElementById('loadT');return b?{bar:(parseFloat(b.style.width)||0)/100,text:t?t.textContent:''}:null})()")
        true=min(1,got['n']/total)
        if s is None:
            if samples:break
        else:
            samples.append({'t':round(time.time()-t0,3),'bar':s['bar'],'true':true});text=s['text']
            if s['bar']>=1 and got['n']>=total and 'Preparing' in s['text']:break
        await asyncio.sleep(.06)
    # The scene is built right after the last byte and blocks the page, so the final state may fall between two samples: the page's own
    # record (every position the loader set, and every change of the text with the bar position at that moment) settles it.
    try:
        await pg.wait_for_function("window.__d&&__d.ready",timeout=240000);info=await pg.evaluate("__d.assets")
    except Exception as e:info={'error':str(e)};print('   could not read the loader info:',e)
    trace=await pg.evaluate("window.__bar||[]");texts=await pg.evaluate("window.__barText||[]");text=texts[-1].split('@')[0] if texts else text
    await pg.b.close()
    dl=[s for s in samples if 0<s['true']<1];name='throttled 4 Mbit/s, %s set (%.2f MB)'%(want_set,total/1e6)
    back=[(a,b) for a,b in zip(trace,trace[1:]) if b<a-1e-9]+[(a['bar'],b['bar']) for a,b in zip(samples,samples[1:]) if b['bar']<a['bar']-1e-9]
    worst=max((abs(s['bar']-s['true']) for s in samples),default=1);early=[s for s in samples if s['bar']>=.9995 and s['true']<1]
    full_once=bool(trace) and trace[-1]==100 and trace.count(100)==1 and texts[-1:]==['Preparing the scene…@100'] and len(texts)==2
    check(name+': the bar was sampled at least 20 times while bytes were arriving',len(dl)>=20,'%d samples during the download, %d in all, %d positions set by the loader'%(len(dl),len(samples),len(trace)))
    check(name+': the bar never moves backwards',not back and len(trace)>=20,back[:3])
    check(name+': the bar is never more than 0.10 from the true fraction of bytes received',worst<=.10,'largest difference %.3f'%worst)
    check(name+': the bar is not full before the last byte, and is full after it',not early and full_once and got['n']==total,'received %d of %d bytes; the loader set 100%% once, as its last position, and the text changed once, at 100%%'%(got['n'],total) if full_once else 'positions end %s, texts %s'%(trace[-3:],texts))
    check(name+': the second phase reads "Preparing the scene…"',text=='Preparing the scene…',text)
    last=round(got['last']-t0,2) if got['last'] else None;lim=12 if want_set=='full' else 7
    check(name+': last asset byte within %d s of navigation (plan 1.1)'%lim,last is not None and last<=lim,'%s s'%last)
    # Timing on this shared, software-rendering machine varies several-fold with its load, so the target (150 ms) is printed and only a
    # gross regression fails the run.
    sky=info.get('skyDecodeMs');check(name+': sky conversion on the main thread is reported and under 500 ms (target 150 ms)',sky is not None and sky<=500,'%s ms%s'%(sky,'' if sky is not None and sky<=150 else '  (over the 150 ms target on this run)'))
    OUT['throttled_'+want_set]={'totalBytes':total,'samples':len(samples),'samplesDuringDownload':len(dl),'barPositions':len(trace),'largestDifference':round(worst,4),'lastAssetByteS':last,'firstAssetByteS':round(got['first']-t0,2) if got['first'] else None,'skyDecodeMs':sky,'trace':samples[::max(1,len(samples)//40)]}
async def failure(p,times):
    pg=await new_page(p,1280,720,False,1);target='assets/'+MAN['shared']['hand']['url'];seen={'n':0}
    async def h(route):
        seen['n']+=1
        if seen['n']<=times:await route.abort()
        else:await route.continue_()
    await pg.route('**/'+target+'*',h);await pg.goto(page_url('q=low'))
    if times==1:
        try:await pg.wait_for_function("window.__d&&__d.ready",timeout=240000);ok=True
        except Exception:ok=False
        check('a file that fails once is fetched again and the game starts',ok and seen['n']==2,'%d requests for %s'%(seen['n'],target))
    else:
        try:await pg.wait_for_function("document.getElementById('loadT')&&document.getElementById('loadT').textContent.startsWith('Could not')",timeout=120000)
        except Exception:pass
        t=await pg.evaluate("(()=>{const t=document.getElementById('loadT');return t?t.textContent:null})()");bar=await pg.evaluate("(()=>{const b=document.querySelector('#loadB b');return b?parseFloat(b.style.width)||0:null})()")
        check('a file that fails twice: the page shows the existing message and asked for the file exactly twice',t==MSG and seen['n']==2,'text %r, %d requests'%(t,seen['n']))
        check('a file that fails twice: the bar is not full and the game did not start',bar is not None and bar<100 and not await pg.evaluate("!!(window.__d&&__d.ready)"),'bar at %s%%'%bar)
    await pg.b.close()
async def sky_matches(p):
    import numpy as np
    from PIL import Image
    import io,asset_lib as L
    for s,q in(('full','high'),('half','low')):
        y=MAN['shared']['sky'][s];rd=lambda e:urlopen(BASE+'assets/'+e['url']).read()
        ref=L.sky_decode(np.asarray(Image.open(io.BytesIO(rd(y['base']))).convert('RGB')),np.asarray(Image.open(io.BytesIO(rd(y['gain']))).convert('L')),y['k'])
        H,W=ref.shape[:2];rs=np.random.RandomState(5);ys,xs=np.unravel_index(ref.sum(2).argmax(),(H,W));pts=[(int(xs),int(ys))]+[(int(rs.randint(W)),int(rs.randint(H))) for _ in range(400)]
        pg=await open_page(p,query='q='+q)
        got=await pg.evaluate("(pts=>{const im=__d.scene.environment.image,f=__d.THREE.DataUtils.fromHalfFloat;return{w:im.width,h:im.height,v:pts.map(([x,y])=>{const j=(y*im.width+x)*4;return[f(im.data[j]),f(im.data[j+1]),f(im.data[j+2])]})}})",pts)
        await pg.b.close();g=np.array(got['v']);r=np.array([ref[y_,x_] for x_,y_ in pts]);err=np.abs(g-r)/np.maximum(r,1e-3)
        check('%s sky in the page equals the reference decoder at 401 points (within 1%%: half-float rounding)'%s,(got['w'],got['h'])==(W,H) and err.max()<=.01,'size %dx%d, largest relative difference %.4f, sun %.2f against %.2f'%(got['w'],got['h'],err.max(),g[0].max(),r[0].max()))
async def main():
    fast='--fast' in sys.argv;parts=set(sys.argv[sys.argv.index('--parts')+1].split(',')) if '--parts' in sys.argv else set('1234')
    async with async_playwright() as p:
        if '1' in parts:
            print('1. request sets',flush=True)
            cases=[('high',1280,720,False,1,'full'),('low',1280,720,False,1,'half')]+([] if fast else [('medium',1280,720,False,1,'full'),('medium',390,844,True,3,'half')])
            for q,W,H,touch,dpr,s in cases:
                info=await requests_for(p,q,W,H,touch,dpr,s);OUT['load_%s_%dx%d'%(q,W,H)]={'texSet':info['texSet'],'gpuBytes':info['gpuBytes'],'totalBytes':info['totalBytes'],'skyDecodeMs':info.get('skyDecodeMs')}
        if '2' in parts:
            print('2. honest progress',flush=True)
            await throttled(p,'high','full')
            if not fast:await throttled(p,'low','half')
        if '3' in parts:
            print('3. failure',flush=True)
            await failure(p,2)
            if not fast:await failure(p,1)
        if '4' in parts:
            print('4. sky decode in the page',flush=True)
            await sky_matches(p)
    OUT['failed']=fails
    if '--out' in sys.argv:
        f=sys.argv[sys.argv.index('--out')+1];os.makedirs(os.path.dirname(os.path.abspath(f)),exist_ok=True);json.dump(OUT,open(f,'w'),indent=1)
    print('\n%d checks, %d failed'%(n_checks,len(fails)));print('ALL PASS' if not fails else 'FAILED: '+'; '.join(fails));sys.exit(1 if fails else 0)
asyncio.run(main())
