# Release smoke test: the published folder, loaded the way a player gets it, with every other origin blocked.
#   Serve release/www from an empty folder (root or any sub-folder) and give its address in MARBLES_URL, e.g.:
#     rm -rf /tmp/rel && mkdir -p /tmp/rel && cp -r release/www/. /tmp/rel/ && (cd /tmp/rel && python3 -m http.server 8786 &)
#     MARBLES_URL=http://localhost:8786/ python3 tools/qa/q_release.py [--dir release/www]
#   --dir is the folder being served (default <checkout>/release/www): every file in it must be referenced by the page, the manifest or
#   the bundle, or be one of the standalone files (credits, icons for other devices), and must come back from the server byte for byte.
# What it does: blocks and records every request to another origin; loads the page without the debug hook; checks that the start card
# comes up and that the requested files are exactly the page, the bundle, the manifest, the two fonts and the files of one texture set
# (plus an icon if the browser asks for one); checks the metadata; plays one solo shot with the mouse on the real clock; fails on any
# console error or warning, page error, failed request or attempted request to another origin.
import asyncio,sys,time,os,re,json,argparse,urllib.request
from urllib.parse import urlsplit
sys.path.insert(0,os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),'ux'))
from harness import async_playwright,ARGS,BASE,SHOTS,ROOT,page_url
def get(path):
    with urllib.request.urlopen(BASE+path,timeout=30) as r:return r.status,r.read(),r.headers.get('content-type','')
async def main():
    ap=argparse.ArgumentParser();ap.add_argument('--dir',default=os.path.join(ROOT,'release','www'));a=ap.parse_args()
    ok=True;n=0
    def check(name,c,e=''):
        nonlocal ok,n;n+=1;ok=ok and bool(c);print(('PASS ' if c else 'FAIL ')+name,e,flush=True)
    html=get('index.html')[1].decode('utf8');bm=re.findall(r'<script type="module" src="(app\.[0-9a-f]{8}\.js)"></script>',html);B=bm[0] if len(bm)==1 else ''
    check('the page loads one bundle app.<hash>.js as a module, with no import map',B and 'importmap' not in html,str(bm))
    # the files of one texture set, read from the manifest without assuming its layout: every "url" under sets.<name>, plus every "url"
    # under shared, where an object that has one entry per set name contributes only the entry of that set
    man=json.loads(get('assets/manifest.json')[1]);names=set(man['sets'])
    def urls(o,k):
        if isinstance(o,dict):
            if isinstance(o.get('url'),str):yield 'assets/'+o['url']
            for key,v in o.items():
                if key in names and key!=k:continue
                yield from urls(v,k)
        elif isinstance(o,list):
            for v in o:yield from urls(v,k)
    sets={k:set(urls(man['sets'][k],k))|set(urls(man.get('shared',{}),k)) for k in names}
    host=urlsplit(BASE).netloc;W,H=480,300
    async with async_playwright() as p:
        b=await p.chromium.launch(args=ARGS);ctx=await b.new_context(viewport={'width':W,'height':H});pg=await ctx.new_page();msgs=[];reqs=[];failed=[];external=[]
        async def route(r):
            u=r.request.url
            if u.startswith(('data:','blob:','about:')) or urlsplit(u).netloc==host:await r.continue_()
            else:external.append(u);await r.abort()
        await ctx.route('**/*',route)
        pg.on('pageerror',lambda e:msgs.append('PAGEERROR '+str(e)));pg.on('console',lambda m:msgs.append(m.type+': '+m.text) if m.type in('error','warning') and 'GPU stall due to ReadPixels' not in m.text else None)
        pg.on('request',lambda r:reqs.append(r.url));pg.on('requestfailed',lambda r:failed.append('failed '+r.url));pg.on('response',lambda r:failed.append(str(r.status)+' '+r.url) if r.status>=400 else None)
        t0=time.time();await pg.goto(page_url(dbg=False));await pg.wait_for_function("!document.getElementById('load')",timeout=300000)
        print('loading screen gone after %.0f s wall time on this machine'%(time.time()-t0),flush=True)
        check('the game came up from the published files alone: start card visible, no debug hook',await pg.evaluate("!document.getElementById('start').hidden&&typeof window.__d==='undefined'"))
        await pg.wait_for_timeout(1500)
        local=sorted(set(u[len(BASE):].split('?')[0].split('#')[0] for u in reqs if u.startswith(BASE)));noq=[u for u in reqs if u.startswith(BASE+'assets/') and '?v=' not in u and not u.endswith('manifest.json')]
        icons={'favicon.ico','icon.svg'};pre=set(re.findall(r'<link rel="modulepreload" href="(chunk\.[A-Z0-9]{8}\.js)">',html))   # helpers the bundle shares with the online-play chunks: loaded with the page
        core={'index.html',B,'assets/manifest.json','fonts/inter-400.woff2','fonts/inter-500.woff2'}|pre;got=set(local)-icons;assets={f for f in got if f.startswith('assets/') and f!='assets/manifest.json'}
        which=[k for k,s in sets.items() if assets==s]
        print('requested:',local);print('texture set(s) matching the requested asset files:',which)
        check('requested files are exactly the page, the bundle (and the small shared chunk it imports), the manifest, the two fonts and the files of one texture set (and an icon), nothing missing, nothing extra: no online-play file, no online.json',
              got-assets==core and which,'missing %s extra %s'%(sorted(core-got),sorted(got-assets-core)) if got-assets!=core else ('' if which else 'asset files match no single set: '+str(sorted(assets))))
        check('every asset file was requested with its ?v=<hash>, and fonts with theirs',not noq and all('?v=' in u for u in reqs if '/fonts/' in u),str(noq[:3]))
        check('no request to any other origin was attempted',not external and all(u.startswith((BASE,'data:','blob:')) for u in reqs),str((external+[u for u in reqs if not u.startswith((BASE,'data:','blob:'))])[:4]))
        # metadata
        M=await pg.evaluate("""(()=>{const q=s=>document.querySelector(s),c=s=>(q(s)||{}).content||'',h=s=>(q(s)||{getAttribute(){return''}}).getAttribute('href')||'';
          return{lang:document.documentElement.lang,title:document.title,desc:c('meta[name=description]'),theme:c('meta[name=theme-color]'),ogt:c('meta[property="og:title"]'),ogd:c('meta[property="og:description"]'),ogi:c('meta[property="og:image"]'),
           ogw:c('meta[property="og:image:width"]'),ogh:c('meta[property="og:image:height"]'),oga:c('meta[property="og:image:alt"]'),ogtype:c('meta[property="og:type"]'),ogu:c('meta[property="og:url"]'),canon:h('link[rel=canonical]'),
           tw:c('meta[name="twitter:card"]'),twi:c('meta[name="twitter:image"]'),twt:c('meta[name="twitter:title"]'),twd:c('meta[name="twitter:description"]'),ico:h('link[rel=icon][sizes]'),svg:h('link[rel=icon][type="image/svg+xml"]'),apple:h('link[rel=apple-touch-icon]'),
           noscript:(q('noscript')||{}).textContent||'',nsVisible:(()=>{const e=q('noscript');if(!e)return false;const r=e.getBoundingClientRect();return r.width>0&&r.height>0})(),viewport:c('meta[name=viewport]'),charset:document.characterSet,
           preloadFont:h('link[rel=preload][as=font]'),modpre:h('link[rel=modulepreload]'),sheets:document.querySelectorAll('link[rel=stylesheet]').length,scripts:[...document.scripts].map(s=>[s.noModule?'nomodule':s.type,s.getAttribute('src')]),
           fonts:[...document.fonts].map(f=>f.family.replace(/"/g,'')+' '+f.weight+' '+f.status+' '+f.display).sort(),loadFont:getComputedStyle(document.body).fontFamily}})()""")
        check('title, language, charset, viewport, one-sentence description and theme colour',M['title']=='Marbles' and M['lang']=='en' and M['charset']=='UTF-8' and 'width=device-width' in M['viewport'] and 50<=len(M['desc'])<=170 and M['desc'].count('.')==1 and re.fullmatch('#[0-9a-f]{6}',M['theme']),f"{M['title']!r} {M['lang']!r} description {len(M['desc'])} characters, theme {M['theme']!r}")
        check('Open Graph and Twitter card tags with the 1200x630 picture',M['ogt']=='Marbles' and M['ogd']==M['desc'] and M['ogtype']=='website' and 'social.jpg?v=' in M['ogi'] and (M['ogw'],M['ogh'])==('1200','630') and M['oga'] and M['tw']=='summary_large_image' and M['twi']==M['ogi'] and M['twt'] and M['twd'],f"og:image {M['ogi']!r}")
        if M['ogu']:check('built with a site address: og:url, the canonical link and the picture address are absolute and agree',re.match(r'https?://',M['ogu']) and M['canon']==M['ogu'] and M['ogi'].startswith(M['ogu']),f"{M['ogu']!r} {M['canon']!r} {M['ogi']!r}")
        else:check('built without a site address: no og:url, no canonical link, picture address relative',not M['canon'] and not re.match(r'[a-z]+:|/',M['ogi']),f"{M['canon']!r} {M['ogi']!r}")
        check('icons: favicon.ico, icon.svg and apple-touch-icon.png, each with a version',all(x in y and '?v=' in y for x,y in(('favicon.ico',M['ico']),('icon.svg',M['svg']),('apple-touch-icon.png',M['apple']))),str([M['ico'],M['svg'],M['apple']]))
        check('a noscript line exists and stays hidden while scripts run',len(M['noscript'])>20 and not M['nsVisible'],repr(M['noscript'][:60]))
        check('nothing blocks the first paint: no external stylesheet, the only scripts are the module bundle (preloaded) and one inline nomodule script that browsers with modules skip, the loading-screen font is preloaded',M['sheets']==0 and M['scripts']==[['nomodule',None],['module',B]] and M['modpre']==B and 'inter-500.woff2?v=' in M['preloadFont'],str([M['sheets'],M['scripts'],M['modpre'],M['preloadFont']]))
        check('Inter 400 and 500 are loaded from this site with font-display swap',M['fonts']==['Inter 400 loaded swap','Inter 500 loaded swap'] and M['loadFont'].startswith('Inter'),str(M['fonts']))
        # the folder: everything in it is used or deliberately standalone, and the server returns it unchanged
        if os.path.isdir(a.dir):
            disk={}
            for r,ds,fs in os.walk(a.dir):
                for f in fs:disk[os.path.relpath(os.path.join(r,f),a.dir).replace(os.sep,'/')]=os.path.join(r,f)
            js=get(B)[1].decode('utf8') if B else ''
            used=core|set().union(*sets.values())|{f for f in('favicon.ico','icon.svg','apple-touch-icon.png','social.jpg') if f+'?v=' in html}|({B+'.LEGAL.txt'} if B+'.LEGAL.txt' in js else set())
            # the online-play chunks: imported by the bundle or by each other through import(); online.json is read by net.<h>.js
            seen_js={B:js};todo=[js]
            while todo:
                for c in re.findall(r'"\./((?:chunk|net|net_supabase)\.[A-Z0-9]{8}\.js)"',todo.pop()):
                    if c not in seen_js:seen_js[c]=get(c)[1].decode('utf8');todo.append(seen_js[c])
            chunks=set(seen_js)-{B};used|=chunks|{c+'.LEGAL.txt' for c in chunks if c+'.LEGAL.txt' in seen_js[c]}|({'online.json'} if any('online.json' in t for t in seen_js.values()) else set())
            standalone={'CREDITS.txt','_headers'};stray=sorted(set(disk)-used-standalone);gone=sorted((used|standalone)-set(disk));differ=[]
            for f,pth in sorted(disk.items()):
                try:
                    st,body,ct=get(f)
                    if st!=200 or body!=open(pth,'rb').read():differ.append(f)
                    if f==B and 'javascript' not in ct:differ.append(f+' served as '+ct)
                except Exception as e:differ.append(f+' '+str(e)[:40])
            check('every file in the folder (%d) is referenced by the page, the manifest, the bundle or its chunks, or is the standalone credits file; none is missing'%len(disk),not stray and not gone,'unreferenced %s missing %s'%(stray,gone))
            check('the server returns every file of the folder unchanged, and the bundle as JavaScript',not differ,str(differ[:4]))
        else:check('the served folder is available for comparison (--dir)',False,a.dir+' not found')
        # one solo shot with the mouse, real clock
        await pg.click('#startSolo',timeout=180000);t0=time.time()   # generous: a busy machine on software rendering answers slowly
        while time.time()-t0<240 and not await pg.evaluate("document.getElementById('coach').classList.contains('show')"):await pg.wait_for_timeout(500)
        await pg.wait_for_timeout(8000)   # the hands slide in (slow under software rendering)
        await pg.mouse.move(W/2,H*.3);await pg.mouse.down();await pg.mouse.move(W/2,H*.3+H*.3*.8,steps=3);await pg.wait_for_timeout(2500)
        g=await pg.evaluate("document.querySelector('#gauge .gl').textContent");await pg.screenshot(path=SHOTS+'q_release_pull.png');await pg.mouse.up()
        t0=time.time();res=''
        while time.time()-t0<420:
            await pg.wait_for_timeout(1000);res=await pg.evaluate("document.getElementById('toastT').textContent")
            if res and 'Knock every' not in res:break
        hud=await pg.evaluate("document.getElementById('p0').innerText.replace(/\\s+/g,' ')")
        check('a mouse pull shows the gauge, the shot is played and resolved',g.endswith('%') and hud.startswith('Shots 1') and res!='' and 'Knock every' not in res,f'gauge "{g}" hud "{hud}" result "{res}" after {time.time()-t0:.0f} s wall time')
        await pg.screenshot(path=SHOTS+'q_release_after_shot.png')
        late=[u for u in reqs if not u.startswith((BASE,'data:','blob:'))]
        check('no console errors, warnings, page errors or failed requests, and still no request to another origin after play',not msgs and not failed and not external and not late,str((msgs+failed+external+late)[:5]))
        await b.close()
    print('q_release: ALL PASS (%d checks)'%n if ok else 'q_release: FAILED');sys.exit(0 if ok else 1)
asyncio.run(main())
