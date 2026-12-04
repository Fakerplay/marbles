# Every file a cold load requests, with its size, up to the moment the loading screen is gone.
#   python3 tools/perf/download.py --out perf/<name>.json [--query q=low] [--phone]
# Sizes are response body bytes as delivered to the page (after any content decoding); "encoded" is the Content-Length header when the
# server sent one. The page is loaded as a player gets it: no debug hook, real clock, empty cache.
import argparse,time
from perf_common import *
async def main():
    ap=argparse.ArgumentParser();ap.add_argument('--out',required=True);ap.add_argument('--query',default='');ap.add_argument('--phone',action='store_true');a=ap.parse_args()
    v=VIEWPORTS['phone' if a.phone else 'desk']
    async with async_playwright() as p:
        b=await p.chromium.launch(args=ARGS);ctx=await b.new_context(viewport={'width':v['W'],'height':v['H']},has_touch=v['touch'],device_scale_factor=v['dpr']);blocked=await guard(ctx);pg=await ctx.new_page()
        rows=[];failed=[];pend=[]
        async def rec(r):
            try:body=await r.body();n=len(body)
            except Exception:n=None
            cl=r.headers.get('content-length');rows.append({'url':r.url,'status':r.status,'bytes':n,'encoded':int(cl) if cl else None,'type':r.headers.get('content-type','').split(';')[0],'encoding':r.headers.get('content-encoding','')})
        pg.on('response',lambda r:pend.append(asyncio.ensure_future(rec(r))));pg.on('requestfailed',lambda r:failed.append(r.url))
        t0=time.time();await pg.goto(page_url(a.query,dbg=False));await pg.wait_for_function("!document.getElementById('load')",timeout=300000);t1=time.time()
        await pg.wait_for_timeout(1500);await asyncio.gather(*pend);await b.close()
    origin=BASE;kind=lambda u:('assets' if '/assets/' in u else 'three.js' if '/three/' in u or '/npm/three' in u else 'fonts' if 'fonts.g' in u or '/fonts/' in u else 'game')
    for r in rows:r['group']=kind(r['url']);r['sameOrigin']=r['url'].startswith(origin);r['url']=r['url'].replace(origin,'')
    rows.sort(key=lambda r:(r['group'],r['url']));tot={}
    for r in rows:tot[r['group']]=tot.get(r['group'],0)+(r['bytes'] or 0)
    res={'tool':'tools/perf/download.py','url':BASE,'query':a.query,'viewport':[v['W'],v['H'],v['dpr']],'requests':len(rows),'totalBytes':sum(tot.values()),'byGroup':tot,
         'otherOrigins':sorted(set(r['url'].split('/')[2] for r in rows if not r['sameOrigin'])),'failed':failed,'blocked':blocked,'secondsToStartCardOnThisMachine':round(t1-t0,1),'files':rows}
    os.makedirs(os.path.dirname(os.path.abspath(a.out)),exist_ok=True);json.dump(res,open(a.out,'w'),indent=1)
    print('%d requests, %.2f MB:'%(len(rows),res['totalBytes']/2**20),{k:round(v/2**20,3) for k,v in tot.items()},'other origins:',res['otherOrigins'],'failed:',failed[:3]);print('wrote',a.out)
asyncio.run(main())
