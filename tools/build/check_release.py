# Checks a release package made by `python3 build.py --release` without starting a browser.
#   python3 tools/build/check_release.py DIR [--final]
# DIR is the release folder (it holds www/, hosting/, README.md, CREDITS.md and marbles-site.zip).
# Budgets (bytes on disk, uncompressed, 1 KB = 1000 bytes): bundle 850 KB and 240 KB after gzip -9, index.html 40 KB, the two fonts 60 KB together,
# social.jpg 200 KB, each split-off chunk 300 KB (PLAN2 N6), and the non-asset part of a first load (page + bundle + its static chunks + fonts + manifest) 0.95 MB.
# The size of www/ in total (PLAN.md: 7 MB) depends on the asset pipeline; it is printed, and enforced only with --final.
import sys,os,re,json,hashlib,zipfile,subprocess,argparse
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import urlscan
ap=argparse.ArgumentParser();ap.add_argument('dir');ap.add_argument('--final',action='store_true',help='also enforce the 7 MB limit on www/ and on the zip');a=ap.parse_args()
R=os.path.abspath(a.dir);W=os.path.join(R,'www');ok=True;n=0
def check(name,cond,extra=''):
    global ok,n;n+=1;ok=ok and bool(cond);print(('PASS ' if cond else 'FAIL ')+name,extra,flush=True)
def rb(*p):
    with open(os.path.join(*p),'rb') as f:return f.read()
def tree(top):
    out={}
    for r,ds,fs in os.walk(top):
        for f in fs:p=os.path.join(r,f);out[os.path.relpath(p,top).replace(os.sep,'/')]=p
    return out
if not os.path.isfile(os.path.join(W,'index.html')):raise SystemExit('check_release: '+W+'/index.html not found; give the release folder (the one that holds www/)')
files=tree(W);html=rb(W,'index.html').decode('utf8')
# --- layout
bundles=[f for f in files if re.fullmatch(r'app\.[0-9a-f]{8}\.js',f)]
check('exactly one bundle app.<hash>.js, and its name is the hash of its content',len(bundles)==1 and bundles[0]=='app.%s.js'%hashlib.sha256(rb(W,bundles[0]).replace(('/*! For license information please see %s.LEGAL.txt */'%bundles[0]).encode(),b'/*! For license information please see app.js.LEGAL.txt */')).hexdigest()[:8],str(bundles))
B=bundles[0] if bundles else '';js=rb(W,B).decode('utf8') if B else ''
man=json.loads(rb(W,'assets','manifest.json'));listed={}
def walk(o):
    if isinstance(o,dict):
        if isinstance(o.get('url'),str):listed[o['url']]=o
        for v in o.values():walk(v)
    elif isinstance(o,list):
        for v in o:walk(v)
walk(man)
# the chunks esbuild splits off for online play (net.<h>.js, net_supabase.<h>.js) and the helpers they share with the game (chunk.<h>.js)
chunks=sorted(f for f in files if re.fullmatch(r'(chunk|net|net_supabase)\.[A-Z0-9]{8}\.js',f))
cjs={f:rb(W,f).decode('utf8') for f in chunks}
fixed={'index.html','_headers',B,B+'.LEGAL.txt','assets/manifest.json','online.json',*chunks,*[f+'.LEGAL.txt' for f in chunks if f+'.LEGAL.txt' in files],'fonts/inter-400.woff2','fonts/inter-500.woff2','favicon.ico','icon.svg','apple-touch-icon.png','social.jpg','CREDITS.txt'}
want=fixed|{'assets/'+u for u in listed}
check('www/ holds exactly the release layout: page, bundle, licence file, split-off chunks, online.json, manifest and the files it lists, two fonts, four pictures, credits',set(files)==want,'missing %s extra %s'%(sorted(want-set(files)),sorted(set(files)-want)))
badm=[u for u,e in listed.items() if 'assets/'+u not in files or ('bytes' in e and e['bytes']!=os.path.getsize(files['assets/'+u])) or ('v' in e and e['v']!=hashlib.sha256(rb(files['assets/'+u])).hexdigest()[:8])]
check('every file in the manifest is present with the size and hash the manifest states (%d files)'%len(listed),listed and not badm,str(badm[:4]))
junk=[f for f in files if f.endswith(('.map','.py','.mjs','.sh','.ts')) or re.search(r'(^|/)(node_modules|assets_src|tests?|tools|src|\.git)(/|$)',f) or os.path.basename(f).startswith('.')]
check('no source maps, node_modules, assets_src, sources, tests or hidden files in www/',not junk and not any(os.path.islink(p) for p in files.values()),str(junk[:4]))
top=sorted(os.listdir(R))
check('the release folder holds www/, hosting/, README.md, CREDITS.md and marbles-site.zip and nothing else',top==sorted(['www','hosting','README.md','CREDITS.md','marbles-site.zip']),str(top))
check('hosting/ holds the three optional samples',sorted(os.listdir(os.path.join(R,'hosting')))==['.htaccess','_headers','nginx.conf'],str(sorted(os.listdir(os.path.join(R,'hosting')))))
# --- the page
check('index.html loads the bundle as a module with a matching modulepreload, has one inline nomodule script (the failure card for browsers without modules), no import map and no inline engine code',
      html.count('<script')==2 and html.count('<script nomodule>')==1 and html.count('<script type="module"')==1 and '<script type="module" src="%s"></script>'%B in html and '<link rel="modulepreload" href="%s">'%B in html and 'importmap' not in html,'%d script tags'%html.count('<script'))
m=re.search(r'<meta property="og:url" content="([^"]+)"',html);site=m.group(1) if m else None
bad=urlscan.scan_page(html,site);jbad,inert=urlscan.scan_js(js)
check('index.html names no other website'+(' (site address from --site-url: %s)'%site if site else ''),not bad,str(bad[:4]))
check('the bundle names no other website outside the %d inert strings listed in tools/build/urlscan.py'%len(urlscan.INERT),not jbad,'unexpected %s; inert found: %s'%(jbad[:4],sorted(set(inert))))
for f in chunks:
    cb,ci=urlscan.scan_js(cjs[f]);inert+=ci
    check('%s names no other website outside the inert strings listed in tools/build/urlscan.py'%f,not cb,'unexpected %s'%cb[:4])
net_c=[f for f in chunks if f.startswith('net.')];sb_c=[f for f in chunks if f.startswith('net_supabase.')]
check('online play is split off: exactly one net.<h>.js and one net_supabase.<h>.js; the main bundle does not contain src/net.js (its storage key) and loads net.<h>.js only through import()',
      len(net_c)==1 and len(sb_c)==1 and 'marbles.net.v1' not in js and 'marbles.net.v1' in cjs[net_c[0]] and ('import("./%s")'%net_c[0]) in js and ('from"./%s"'%net_c[0]) not in js,str(chunks))
check('the Supabase client is fetched only by net.<h>.js through import(), and no chunk has a source map reference',
      bool(sb_c) and ('import("./%s")'%sb_c[0]) in cjs.get(net_c[0] if net_c else '','') and all(('./'+sb_c[0]) not in t for f,t in cjs.items() if f!=net_c[0]) and './'+sb_c[0] not in js and not any('sourceMappingURL' in t for t in cjs.values()))
refd={f for f in chunks if ('./'+f) in js or any(('./'+f) in t for t in cjs.values())}
check('every chunk is imported by the bundle or by another chunk, and every chunk the bundle imports statically has a modulepreload link',refd==set(chunks) and all('<link rel="modulepreload" href="%s">'%f in html for f in chunks if ('from"./%s"'%f) in js),str(sorted(set(chunks)-refd)))
try:oc=json.loads(rb(W,'online.json'));okc=isinstance(oc,dict) and oc.get('transport') in('none','supabase','relay')
except Exception:okc=False;oc=None
check('online.json is valid JSON with a transport of none, supabase or relay',okc,str(oc)[:120])
if okc and oc.get('transport')=='supabase':check('online.json for Supabase holds only the public address and a publishable key (never a secret key)',re_ok:=(isinstance(oc.get('key'),str) and oc['key'].startswith('sb_publishable_') and re.fullmatch(r'https://[a-z0-9]+\.supabase\.co',str(oc.get('url',''))) is not None),str({k:(v[:24]+'…' if isinstance(v,str) and len(v)>24 else v) for k,v in oc.items()}))
check('the bundle has no source map reference and still carries the debug hook names (no property mangling)','sourceMappingURL' not in js and '__d' in js and 'applyQuality' in js)
local=html.replace('"'+site,'"') if site else html   # with --site-url the preview picture has a full address
refs=set(re.findall(r'''(?:href|src|content)="([^"#?:]+\.[a-z0-9]+)(?:\?v=[0-9a-f]{8})?"''',local))|set(re.findall(r'url\(([^)?]+)(?:\?v=[0-9a-f]{8})?\)',local))
loose=[f for f in files if f not in refs and not f.startswith('assets/') and f not in(B+'.LEGAL.txt','CREDITS.txt','index.html','online.json','_headers') and f not in refd and not (f.endswith('.LEGAL.txt') and f[:-10] in chunks)]
check('every file outside assets/ is referenced by the page, except the two standalone texts (credits, licence comments), online.json (read by net.<h>.js) and the chunks (imported by the bundle)',not loose and (B+'.LEGAL.txt') in js,str(loose))
stamped=[f for f in('fonts/inter-400.woff2','fonts/inter-500.woff2','favicon.ico','icon.svg','apple-touch-icon.png','social.jpg') if (f+'?v='+hashlib.sha256(rb(W,f)).hexdigest()[:8]) not in html]
check('font and picture addresses in the page carry ?v=<hash of the file>',not stamped,str(stamped))
absu=[u for u in re.findall(r'''(?:href|src)="([^"]+)"''',html)+re.findall(r'url\(([^)]+)\)',html) if u.startswith('/') or (site and u.startswith(site) and u!=site)]
check('every address the page loads is relative, so the site works from a sub-folder',not absu,str(absu[:4]))
# --- sizes
gz=len(subprocess.run(['gzip','-9','-c',os.path.join(W,B)],capture_output=True).stdout) if B else 0
sz=lambda f:os.path.getsize(files[f]) if f in files else 0
fonts=sz('fonts/inter-400.woff2')+sz('fonts/inter-500.woff2');pre=[f for f in chunks if ('from"./%s"'%f) in js];nonasset=sz('index.html')+sz(B)+sum(sz(f) for f in pre)+fonts+sz('assets/manifest.json');total=sum(os.path.getsize(p) for p in files.values())
check('bundle at most 850,000 bytes',0<sz(B)<=850_000,'%d bytes'%sz(B))
check('bundle at most 240,000 bytes after gzip -9',0<gz<=240_000,'%d bytes'%gz)
check('index.html at most 40,000 bytes',0<sz('index.html')<=40_000,'%d bytes'%sz('index.html'))
check('the two fonts together at most 60,000 bytes',0<fonts<=60_000,'%d bytes'%fonts)
check('social.jpg at most 200,000 bytes',0<sz('social.jpg')<=200_000,'%d bytes'%sz('social.jpg'))
for f in chunks:check('%s at most 300,000 bytes'%f,0<sz(f)<=300_000,'%d bytes'%sz(f))
check('non-asset bytes of a first load (page, bundle and the chunks it imports statically, fonts, manifest) at most 950,000 bytes',nonasset<=950_000,'%d bytes'%nonasset)
try:
    from PIL import Image
    s=Image.open(files['social.jpg']);t=Image.open(files['apple-touch-icon.png']);i=Image.open(files['favicon.ico'])
    check('social.jpg is a 1200x630 JPEG, apple-touch-icon.png is 180x180, favicon.ico is 32x32',s.size==(1200,630) and s.format=='JPEG' and t.size==(180,180) and i.size==(32,32) and i.format=='ICO','%s %s %s'%(s.size,t.size,i.size))
except ImportError:print('SKIP picture dimensions (Pillow is not installed)')
# --- the zip
zp=os.path.join(R,'marbles-site.zip');z=zipfile.ZipFile(zp);zn={i.filename:i for i in z.infolist() if not i.is_dir()}
folder={k:v for k,v in tree(R).items() if k!='marbles-site.zip'}
diff=[k for k in set(zn)|set(folder) if k not in zn or k not in folder or z.read(k)!=rb(folder[k])]
check('the zip unpacks to exactly the files of the folder (%d files, compared byte for byte)'%len(folder),not diff and z.testzip() is None,str(sorted(diff)[:4]))
big=total>7_000_000 or os.path.getsize(zp)>7_000_000
if a.final:check('www/ and the zip at most 7,000,000 bytes each',not big,'www %d, zip %d'%(total,os.path.getsize(zp)))
else:print('INFO www/ is %d bytes and the zip %d bytes%s'%(total,os.path.getsize(zp),' (over the 7 MB plan limit: that limit depends on the asset pipeline and is enforced only with --final)' if big else ''))
print('INFO assets: %d files, %d bytes; non-asset first load: %d bytes'%(len(listed),sum(sz('assets/'+u) for u in listed),nonasset))
print('check_release: ALL PASS (%d checks)'%n if ok else 'check_release: FAILED');sys.exit(0 if ok else 1)
