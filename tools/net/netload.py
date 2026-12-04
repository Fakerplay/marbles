# Cold-load measurement through the Chrome DevTools Protocol, cache disabled: first unthrottled, then on a throttled connection.
#   python3 tools/net/netload.py --url URL [--q MODE] [--phone] [--out FILE] [--only fast|slow] [--down 4] [--up 1] [--latency 100]
#     --url      address of the build (root or sub-folder); the page is loaded as a player gets it (no debug hook, real clock)
#     --q MODE   adds ?q=low|medium|high|auto          --phone   390x844 at ratio 3 with touch (the game then treats the device as a phone)
#     --out      where to write the JSON (default perf/t4_netload.json in this checkout)
# Throttled profile (default): 4 Mbit/s down, 1 Mbit/s up, 100 ms latency, applied by Chromium's network stack, so it also holds on localhost.
# Reported per profile:
#   bytes per file and in total   response body bytes as received by the page (Network.dataReceived); with a server that does not
#                                 compress (python3 -m http.server) this equals the file size. "transfer" adds the response headers.
#   firstPaintMs                  first paint and first contentful paint of the page (the loading screen), from the browser's paint timing
#   lastAssetByteMs               when the last byte of the last file under assets/ arrived, from the start of navigation
#   startCardMs                   when the loading screen was removed and the start card became visible (seen by a MutationObserver).
#                                 On this machine this is dominated by shader compilation on software rendering: it says nothing about real devices.
# Requests to any other origin are blocked and listed.
import argparse,asyncio,json,os,sys,time
from urllib.parse import urlsplit
from playwright.async_api import async_playwright
ARGS=["--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"]
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WATCH="""(()=>{const t=()=>{const l=document.getElementById('load'),s=document.getElementById('start');
  if(window.__tLoadGone===undefined&&document.body&&!l&&s)window.__tLoadGone=performance.now();
  if(window.__tStart===undefined&&document.body&&!l&&s&&!s.hidden)window.__tStart=performance.now()};
  new MutationObserver(t).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']})})()"""
async def run(p,a,profile):
    b=await p.chromium.launch(args=ARGS)
    vp=dict(viewport={'width':390,'height':844},device_scale_factor=3,has_touch=True,is_mobile=True) if a.phone else dict(viewport={'width':1280,'height':720})
    ctx=await b.new_context(**vp);pg=await ctx.new_page();cdp=await ctx.new_cdp_session(pg)
    base=a.url if a.url.endswith('/') else a.url.rsplit('/',1)[0]+'/';host=urlsplit(base).netloc;external=[];msgs=[]
    async def route(r):
        u=r.request.url
        if u.startswith(('data:','blob:','about:')) or urlsplit(u).netloc==host:await r.continue_()
        else:external.append(u);await r.abort()
    await ctx.route('**/*',route)
    pg.on('pageerror',lambda e:msgs.append('PAGEERROR '+str(e)));pg.on('console',lambda m:msgs.append(m.type+': '+m.text) if m.type in('error','warning') and 'GPU stall due to ReadPixels' not in m.text else None)
    R={};t0=[None]
    def sent(e):
        r=R.setdefault(e['requestId'],{'url':e['request']['url'],'body':0,'transfer':0,'type':e.get('type','')});r['startMs']=e['timestamp']
        if t0[0] is None:t0[0]=e['timestamp']
    def resp(e):
        r=R.setdefault(e['requestId'],{'url':e['response']['url'],'body':0,'transfer':0});r['status']=e['response']['status'];r['mime']=e['response'].get('mimeType','');r['encoding']=e['response']['headers'].get('Content-Encoding',e['response']['headers'].get('content-encoding',''));r['responseMs']=e['timestamp']
    def data(e):
        if e['requestId'] in R:R[e['requestId']]['body']+=e['dataLength']
    def fin(e):
        if e['requestId'] in R:R[e['requestId']]['transfer']=e['encodedDataLength'];R[e['requestId']]['endMs']=e['timestamp']
    def fail(e):
        if e['requestId'] in R:R[e['requestId']]['failed']=e.get('errorText','failed')
    cdp.on('Network.requestWillBeSent',sent);cdp.on('Network.responseReceived',resp);cdp.on('Network.dataReceived',data);cdp.on('Network.loadingFinished',fin);cdp.on('Network.loadingFailed',fail)
    await cdp.send('Network.enable');await cdp.send('Network.setCacheDisabled',{'cacheDisabled':True})
    if profile=='slow':await cdp.send('Network.emulateNetworkConditions',{'offline':False,'latency':a.latency,'downloadThroughput':a.down*1e6/8,'uploadThroughput':a.up*1e6/8})
    await pg.add_init_script(WATCH)
    url=base+('?q='+a.q if a.q else '');w0=time.time()
    await pg.goto(url,wait_until='commit',timeout=120000)
    await pg.wait_for_function("window.__tStart!==undefined",timeout=600000,polling=250)
    T=await pg.evaluate("({start:__tStart,loadGone:__tLoadGone,paint:Object.fromEntries(performance.getEntriesByType('paint').map(e=>[e.name,e.startTime])),nav:(()=>{const n=performance.getEntriesByType('navigation')[0];return n?{responseStart:n.responseStart,domInteractive:n.domInteractive,domContentLoaded:n.domContentLoadedEventEnd}:{}})()})")
    await pg.wait_for_timeout(1200);wall=time.time()-w0;await b.close()
    files=[]
    for r in R.values():
        u=r['url']
        if u.startswith(('data:','blob:')):continue
        name=u[len(base):].split('?')[0] if u.startswith(base) else u
        files.append({'file':name or 'index.html','bytes':r['body'],'transfer':round(r['transfer']),'status':r.get('status'),'encoding':r.get('encoding',''),'startMs':round((r.get('startMs',t0[0])-t0[0])*1000),'endMs':round((r['endMs']-t0[0])*1000) if 'endMs' in r else None,'failed':r.get('failed')})
    files.sort(key=lambda f:(f['startMs'],f['file']))
    is_asset=lambda f:f['file'].startswith('assets/') and f['file']!='assets/manifest.json'
    assets=[f for f in files if is_asset(f)];dup=sorted(set(f['file'] for f in files if sum(1 for g in files if g['file']==f['file'])>1))
    return {'profile':'unthrottled' if profile=='fast' else '%g Mbit/s down, %g Mbit/s up, %g ms latency'%(a.down,a.up,a.latency),'url':url,'viewport':'390x844 ratio 3, touch' if a.phone else '1280x720 ratio 1',
        'requests':len(files),'totalBytes':sum(f['bytes'] for f in files),'totalTransferBytes':sum(f['transfer'] for f in files),'assetBytes':sum(f['bytes'] for f in assets),'nonAssetBytes':sum(f['bytes'] for f in files if not is_asset(f)),
        'firstPaintMs':round(T['paint'].get('first-paint',-1)),'firstContentfulPaintMs':round(T['paint'].get('first-contentful-paint',-1)),'lastAssetByteMs':max([f['endMs'] or 0 for f in assets],default=None),
        'startCardMs':round(T['start']),'navigation':{k:round(v) for k,v in T['nav'].items()},'wallSeconds':round(wall,1),'compressed':sorted(set(f['encoding'] for f in files if f['encoding'])),
        'requestedTwice':dup,'failed':[f['file'] for f in files if f['failed'] or (f['status'] or 0)>=400],'externalBlocked':external,'messages':msgs[:10],'files':files}
def show(r):
    print('\n== %s  (%s, %s)'%(r['profile'],r['url'],r['viewport']))
    for f in r['files']:print('  %9d bytes  %6s..%-6s ms  %s%s'%(f['bytes'],f['startMs'],f['endMs'],f['file'],'  FAILED' if f['failed'] else ''))
    print('  total %d bytes in %d requests: assets %d, everything else %d%s'%(r['totalBytes'],r['requests'],r['assetBytes'],r['nonAssetBytes'],' (served compressed: %s)'%r['compressed'] if r['compressed'] else ' (served uncompressed)'))
    print('  first paint %d ms, first contentful paint (loading screen) %d ms, last asset byte %s ms, start card visible %d ms (this machine: software rendering)'%(r['firstPaintMs'],r['firstContentfulPaintMs'],r['lastAssetByteMs'],r['startCardMs']))
    if r['requestedTwice'] or r['failed'] or r['externalBlocked'] or r['messages']:print('  requested twice:',r['requestedTwice'],'failed:',r['failed'],'other origins (blocked):',r['externalBlocked'],'messages:',r['messages'][:3])
async def main():
    ap=argparse.ArgumentParser();ap.add_argument('--url',required=True);ap.add_argument('--q',default='');ap.add_argument('--phone',action='store_true');ap.add_argument('--out',default=os.path.join(ROOT,'perf','t4_netload.json'))
    ap.add_argument('--only',choices=['fast','slow']);ap.add_argument('--down',type=float,default=4);ap.add_argument('--up',type=float,default=1);ap.add_argument('--latency',type=float,default=100);a=ap.parse_args()
    runs=[]
    async with async_playwright() as p:
        for prof in([a.only] if a.only else ['fast','slow']):
            r=await run(p,a,prof);show(r);runs.append(r)
    out={'tool':'tools/net/netload.py','url':a.url,'q':a.q,'phone':a.phone,'note':'cold load, cache disabled; times until the start card are dominated by software rendering on the build machine','runs':runs}
    os.makedirs(os.path.dirname(os.path.abspath(a.out)),exist_ok=True);json.dump(out,open(a.out,'w'),indent=1);print('\nwrote',a.out)
asyncio.run(main())
