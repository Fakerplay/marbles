#!/usr/bin/env python3
# Builds the site from src/.
#
#   python3 build.py [--out DIR]
#       Dev build into DIR (default <checkout>/site): index.html = src/head.html + an import map to ./three/ + src/main.js inlined and
#       unminified, the other src/*.js modules beside it, `assets` and `three` linked, fonts and icons linked from static/.
#       three.js r160 comes from <checkout>/shared/three, or the main checkout's copy (a git worktree has none), or node_modules/three.
#       Needs no npm. Makes no request to any other origin.
#
#   python3 build.py --release [--out DIR] [--site-url URL] [--stats FILE]
#       Release package into DIR (default <checkout>/release), replacing what is there:
#         DIR/www/        index.html, app.<hash>.js (three.js + game, minified by esbuild), app.<hash>.js.LEGAL.txt, assets/ (manifest.json and
#                         exactly the files it lists), fonts/, icons, social.jpg, CREDITS.txt, online.json (online play settings, from static/),
#                         and the chunks esbuild splits off: net.<h>.js (online play, fetched when the player opens the Online card),
#                         net_supabase.<h>.js (the Supabase client, fetched only when online.json says "supabase"), chunk.<h>.js (a
#                         few helpers they share with the game). <h> is esbuild's content hash.
#         DIR/hosting/    optional server samples;  DIR/README.md, DIR/CREDITS.md;  DIR/marbles-site.zip with all of the above
#       Runs `npm ci` first when node_modules is missing. --site-url writes absolute canonical / og:url / preview-picture addresses.
#       --stats FILE writes the sizes and the bundle's composition as JSON. Fails if the page or the bundle names any other website
#       (see tools/build/urlscan.py). Verify with: python3 tools/build/check_release.py DIR
import os,sys,re,json,shutil,subprocess,argparse,hashlib,gzip,zipfile
D=os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0,os.path.join(D,'tools','build'))
import urlscan
MAIN_CHECKOUT='/home/claude/marbles_src'
THREE_VERSION='0.160.0'
ICONS=['favicon.ico','icon.svg','apple-touch-icon.png','social.jpg']
FONTS=['fonts/inter-400.woff2','fonts/inter-500.woff2']
FONT_SRC={'fonts/inter-400.woff2':'inter-latin-400-normal.woff2','fonts/inter-500.woff2':'inter-latin-500-normal.woff2'}
ZIP_NAME='marbles-site.zip'
def die(msg):raise SystemExit('build.py: '+msg)
def rd(p,mode='r'):
    with open(p,mode) as f:return f.read()
def wr(p,data):
    os.makedirs(os.path.dirname(p),exist_ok=True)
    with open(p,'wb' if isinstance(data,bytes) else 'w') as f:f.write(data)
def h8(b):return hashlib.sha256(b).hexdigest()[:8]
def three_dir():
    c=[os.path.join(D,'shared','three')]
    try:   # the main checkout of this worktree, wherever it is
        g=subprocess.run(['git','-C',D,'rev-parse','--path-format=absolute','--git-common-dir'],capture_output=True,text=True).stdout.strip()
        if g:c.append(os.path.join(os.path.dirname(g),'shared','three'))
    except Exception:pass
    c+=[os.path.join(MAIN_CHECKOUT,'shared','three'),os.path.join(D,'node_modules','three')]
    for p in c:
        if os.path.isfile(os.path.join(p,'build','three.module.js')):return p
    die('three.js r160 not found; looked in: '+', '.join(c))
def link(dst,src):
    if os.path.islink(dst):
        if os.path.realpath(dst)==os.path.realpath(src):return
        os.unlink(dst)
    elif os.path.exists(dst):die(dst+' exists and is not a link; remove it first')
    os.symlink(src,dst)
def static_files(strict=True):
    miss=[f for f in ICONS+FONTS if not os.path.isfile(os.path.join(D,'static',f))]
    if miss and (strict or any(f in FONTS for f in miss)):die('missing in static/: '+', '.join(miss)+' (icons and social.jpg are made by tools/build/make_static.py)')
    if miss:print('note: not made yet, left out of the dev build:',', '.join(miss),'(tools/build/make_static.py makes them)')
    return [f for f in ICONS+FONTS if f not in miss]
def head(site_url=None,extra_head='',strict=True):
    """src/head.html with ?v=<hash> on every font and icon address, the --site-url tags and the build's own head lines."""
    s=rd(D+'/src/head.html')
    for f in static_files(strict):
        v=h8(rd(os.path.join(D,'static',f),'rb'));n=0
        for a,b in(('"%s"'%f,'"%s?v=%s"'%(f,v)),('(%s)'%f,'(%s?v=%s)'%(f,v))):n+=s.count(a);s=s.replace(a,b)
        if not n:die('src/head.html does not reference '+f)
    m=re.search(r'<!--build:site-url.*?-->',s,flags=re.S)
    if not m:die('src/head.html lost its <!--build:site-url--> marker')
    tags=''
    if site_url:
        if not re.match(r'https?://[^\s"<>]+/$',site_url):die('--site-url must be a full address ending in /, e.g. https://example.com/marbles/')
        tags='<link rel="canonical" href="%s"><meta property="og:url" content="%s">'%(site_url,site_url)
        s,k=re.subn(r'(<meta (?:property="og:image"|name="twitter:image") content=")(social\.jpg)',lambda g:g.group(1)+site_url+g.group(2),s)
        if k!=2:die('src/head.html: expected og:image and twitter:image pointing at social.jpg')
    s=s[:m.start()]+tags+s[m.end():]
    m=re.search(r'<!--build:head.*?-->',s,flags=re.S)
    if not m:die('src/head.html lost its <!--build:head--> marker')
    return s[:m.start()]+extra_head+s[m.end():]
def manifest_files(adir):
    """Every file the manifest lists (any object with a "url"), relative to the assets folder. The manifest is the only source of names."""
    man=json.loads(rd(os.path.join(adir,'manifest.json')));out={}
    def walk(o):
        if isinstance(o,dict):
            if isinstance(o.get('url'),str):out[o['url']]=o
            for v in o.values():walk(v)
        elif isinstance(o,list):
            for v in o:walk(v)
    walk(man)
    for u in out:
        if u.startswith(('/','http:','https:','//')) or '..' in u.split('/'):die('manifest lists an address outside the assets folder: '+u)
    return out

# ---------------------------------------------------------------- dev build
def dev(out):
    os.makedirs(out,exist_ok=True)
    imap='{"imports":{"three":"./three/build/three.module.js","three/addons/":"./three/examples/jsm/"}}'
    wr(os.path.join(out,'index.html'),head(strict=False)+'<script type="importmap">'+imap+'</script>\n<script type="module">\n'+rd(D+'/src/main.js')+'\n</script>\n</body></html>\n')
    for f in sorted(os.listdir(D+'/src')):
        if f.endswith('.js') and f!='main.js':shutil.copy(D+'/src/'+f,os.path.join(out,f))
    link(os.path.join(out,'assets'),os.path.join(D,'shared','assets'));link(os.path.join(out,'three'),three_dir())
    link(os.path.join(out,'fonts'),os.path.join(D,'static','fonts'))
    if not os.path.lexists(os.path.join(out,'online.json')):shutil.copy(os.path.join(D,'static','online.json'),os.path.join(out,'online.json'))   # a copy: tests point it elsewhere
    for f in ICONS:
        if os.path.isfile(os.path.join(D,'static',f)):link(os.path.join(out,f),os.path.join(D,'static',f))
    print('built',out)

# ---------------------------------------------------------------- release build
def npm_ready():
    nm=os.path.join(D,'node_modules')
    if not os.path.isfile(os.path.join(nm,'.bin','esbuild')) or not os.path.isdir(os.path.join(nm,'three')):
        print('node_modules is missing: running npm ci',flush=True)
        r=subprocess.run(['npm','ci','--no-audit','--no-fund'],cwd=D)
        if r.returncode:die('npm ci failed')
    v=json.loads(rd(os.path.join(nm,'three','package.json')))['version']
    if v!=THREE_VERSION:die('node_modules/three is %s, expected exactly %s'%(v,THREE_VERSION))
    try:   # the dev build and the tests use shared/three: the bundle must be made from the very same engine file
        a=rd(os.path.join(three_dir(),'build','three.module.js'),'rb');b=rd(os.path.join(nm,'three','build','three.module.js'),'rb')
        if a!=b:die('three.module.js differs between '+three_dir()+' and node_modules/three')
    except FileNotFoundError:pass
    for f,src in FONT_SRC.items():
        if rd(os.path.join(D,'static',f),'rb')!=rd(os.path.join(nm,'@fontsource','inter','files',src),'rb'):die('static/'+f+' is not the file from @fontsource/inter ('+src+')')
    return nm
CHUNK=re.compile(r'(chunk|net|net_supabase)\.[A-Z0-9]{8}\.js')
def bundle(tmp):
    """The game as app.js plus the chunks esbuild splits off at the dynamic import() of src/net.js (and, inside it, of net_supabase.js)."""
    r=subprocess.run([os.path.join(D,'node_modules','.bin','esbuild'),os.path.join(D,'src','main.js'),'--bundle','--minify','--format=esm','--splitting','--target=es2022',
        '--tree-shaking=true','--legal-comments=linked','--charset=utf8','--log-level=warning','--outdir='+tmp,'--entry-names=app','--chunk-names=[name].[hash]','--metafile='+os.path.join(tmp,'meta.json')],cwd=D,capture_output=True,text=True)
    if r.returncode or r.stderr.strip():die('esbuild failed or warned:\n'+r.stdout+r.stderr)
    js=rd(os.path.join(tmp,'app.js'),'rb');legal=rd(os.path.join(tmp,'app.js.LEGAL.txt'))
    name='app.%s.js'%h8(js)
    tail=b'/*! For license information please see app.js.LEGAL.txt */'
    if js.count(tail)!=1:die('esbuild did not write the expected licence pointer at the end of the bundle')
    js=js.replace(tail,('/*! For license information please see %s.LEGAL.txt */'%name).encode())
    meta=json.loads(rd(os.path.join(tmp,'meta.json')))
    chunks={}   # name -> (bytes, licence text or '')
    for f in sorted(os.listdir(tmp)):
        if not f.endswith('.js') or f=='app.js':continue
        if not CHUNK.fullmatch(f):die('esbuild wrote an unexpected file: '+f)
        c=rd(os.path.join(tmp,f),'rb');lp=os.path.join(tmp,f+'.LEGAL.txt');lt=rd(lp) if os.path.isfile(lp) else ''
        ptr=('/*! For license information please see %s.LEGAL.txt */'%f).encode()
        if not lt.strip():c=c.replace(b'\n'+ptr,b'').replace(ptr,b'');lt=''   # nothing to point at: no pointer, no empty file
        chunks[f]=(c,lt)
    comp={'three.js core':0,'three.js add-ons':0,'game code':0,'other':0};per={};chunk_in={}
    for o,v in meta['outputs'].items():
        base=os.path.basename(o)
        if not base.endswith('.js'):continue
        for p,i in v.get('inputs',{}).items():
            if base!='app.js':
                chunk_in.setdefault(base,[]).append(p)
                if not p.startswith(('src/net','node_modules/@supabase/')):die('a split-off chunk holds code from an unexpected place: '+p)
                continue
            k='three.js core' if p.startswith('node_modules/three/build/') else 'three.js add-ons' if p.startswith('node_modules/three/examples/') else 'game code' if p.startswith('src/') else 'other'
            comp[k]+=i['bytesInOutput'];per[p]=i['bytesInOutput']
    if comp['other']:die('the bundle contains code from an unexpected place: '+str([p for p in per if not p.startswith(('node_modules/three/','src/'))]))
    if any(p.startswith('src/net') for p in per):die('src/net*.js ended up in the main bundle; it must stay behind import()')
    static=[os.path.basename(i['path']) for i in meta['outputs'][next(o for o in meta['outputs'] if os.path.basename(o)=='app.js')]['imports'] if i['kind']=='import-statement']
    return name,js,legal,comp,per,chunks,static
def credits(nm):
    t=rd(os.path.join(D,'static','CREDITS.md'))
    three_lic=rd(os.path.join(nm,'three','LICENSE')).strip();inter_lic=rd(os.path.join(nm,'@fontsource','inter','LICENSE')).strip()
    pick=lambda txt:next(l.strip() for l in txt.splitlines() if l.strip().lower().startswith('copyright'))
    ver=lambda *p:json.loads(rd(os.path.join(nm,*p,'package.json')))['version']
    if 'MIT' not in three_lic.splitlines()[0]:die('node_modules/three/LICENSE is no longer the MIT licence')
    if 'SIL Open Font License, Version 1.1' not in inter_lic:die('the Inter licence file is no longer the SIL Open Font License 1.1')
    src=os.path.join(D,'assets_src','SOURCES.md')
    assets=''   # the paragraphs above name every source; assets_src/SOURCES.md is the repository's own record and is not published
    sb=lambda p,f:rd(os.path.join(nm,'@supabase',p,f)).strip()
    rt_lic,ph_lic=sb('realtime-js','LICENSE'),sb('phoenix','LICENSE.md')
    if not rt_lic.startswith('MIT') or 'MIT License' not in ph_lic.splitlines()[0]:die('the Supabase Realtime client or Phoenix client licence is no longer MIT')
    rep={'SUPABASE_RT_VERSION':ver('@supabase','realtime-js'),'PHOENIX_VERSION':ver('@supabase','phoenix'),'SUPABASE_RT_COPYRIGHT':pick(rt_lic),'PHOENIX_COPYRIGHT':pick(ph_lic),
         'SUPABASE_RT_LICENSE':rt_lic,'PHOENIX_LICENSE':ph_lic,'THREE_VERSION':'r'+ver('three').split('.')[1]+' (npm '+ver('three')+')','THREE_COPYRIGHT':pick(three_lic),'THREE_LICENSE':three_lic,'INTER_COPYRIGHT':pick(inter_lic),
         'INTER_LICENSE':inter_lic,'FONTSOURCE_VERSION':ver('@fontsource','inter'),'ESBUILD_VERSION':ver('esbuild'),'ASSET_SOURCES':assets}
    for k,v in rep.items():
        if '{{'+k+'}}' not in t:die('static/CREDITS.md lost its {{'+k+'}} marker')
        t=t.replace('{{'+k+'}}',v)
    if '{{' in t:die('static/CREDITS.md has an unknown {{marker}}')
    t=re.sub(r'\n{3,}','\n\n',t)
    # the plain-text copy that goes online: the same words without the markdown marks
    x=re.sub(r'^```\n','',t,flags=re.M);x=re.sub(r'^(#+) (.*)$',lambda m:m.group(2)+'\n'+('=' if len(m.group(1))==1 else '-')*len(m.group(2)),x,flags=re.M);x=x.replace('**','').replace('`','')
    return t,x
def release(out,site_url,stats):
    nm=npm_ready();static_files();head(site_url)   # every input is checked before anything of the old release is removed
    if os.path.realpath(out) in(os.path.realpath(D),os.path.realpath(os.path.join(D,'src')),'/') or os.path.commonpath([os.path.realpath(out),os.path.realpath(D)])==os.path.realpath(out):die('refusing to write the release into '+out)
    for n in('www','hosting','README.md','CREDITS.md',ZIP_NAME):   # only what a release consists of is ever removed
        p=os.path.join(out,n)
        if os.path.isdir(p):shutil.rmtree(p)
        elif os.path.exists(p):os.unlink(p)
    www=os.path.join(out,'www');tmp=os.path.join(out,'.tmp');os.makedirs(tmp,exist_ok=True)
    try:name,js,legal,comp,per,chunks,static=bundle(tmp)
    finally:shutil.rmtree(tmp,ignore_errors=True)
    hd=json.loads(rd(os.path.join(D,'shared','assets','manifest.json')))['shared']['hand']
    early='<link rel="preload" href="assets/manifest.json" as="fetch" crossorigin><link rel="preload" href="assets/%s?v=%s" as="fetch" crossorigin>'%(hd['url'],hd['v'])   # fetched while the code downloads, not after it
    html=head(site_url,''.join('<link rel="modulepreload" href="%s">'%f for f in [name]+static)+early)+'<script type="module" src="%s"></script>\n</body></html>\n'%name
    # nothing in the page or the bundle may name another website
    bad=urlscan.scan_page(html,site_url);jbad,inert=urlscan.scan_js(js.decode('utf8'))
    if bad:die('index.html references another website: '+', '.join(sorted(set(bad))))
    if jbad:die('the bundle references another website: '+', '.join(sorted(set(jbad)))+'\n  (if this is text that is never fetched, add it to INERT in tools/build/urlscan.py with the reason)')
    for f,(c,lt) in chunks.items():
        cb,ci=urlscan.scan_js(c.decode('utf8'));inert+=ci
        if cb:die(f+' references another website: '+', '.join(sorted(set(cb)))+'\n  (if this is text that is never fetched, add it to INERT in tools/build/urlscan.py with the reason)')
        if 'sourceMappingURL' in c.decode('utf8'):die(f+' has a source map reference')
    try:oc=json.loads(rd(os.path.join(D,'static','online.json')))
    except Exception as e:die('static/online.json is not valid JSON: %s'%e)
    if not isinstance(oc,dict) or oc.get('transport') not in('none','supabase','relay'):die('static/online.json needs "transport": "none", "supabase" or "relay"')
    if 'importmap' in html or 'sourceMappingURL' in js.decode('utf8'):die('the release page must have no import map and the bundle no source map')
    wr(os.path.join(www,'index.html'),html);wr(os.path.join(www,name),js);wr(os.path.join(www,name+'.LEGAL.txt'),legal)
    for f,(c,lt) in chunks.items():
        wr(os.path.join(www,f),c)
        if lt:wr(os.path.join(www,f+'.LEGAL.txt'),lt)
    wr(os.path.join(www,'online.json'),rd(os.path.join(D,'static','online.json'),'rb'))
    adir=os.path.join(D,'shared','assets');files=manifest_files(adir)
    wr(os.path.join(www,'assets','manifest.json'),rd(os.path.join(adir,'manifest.json'),'rb'))
    for u,e in sorted(files.items()):
        src=os.path.join(adir,u)
        if not os.path.isfile(src):die('the manifest lists a file that does not exist: assets/'+u)
        b=rd(src,'rb')
        if 'bytes' in e and e['bytes']!=len(b):die('assets/%s is %d bytes, the manifest says %d (run tools/assets/make_manifest.py)'%(u,len(b),e['bytes']))
        if 'v' in e and e['v']!=h8(b):die('assets/%s does not match its hash in the manifest (run tools/assets/make_manifest.py)'%u)
        wr(os.path.join(www,'assets',u),b)
    for f in ICONS+FONTS:wr(os.path.join(www,f),rd(os.path.join(D,'static',f),'rb'))
    md,txt=credits(nm);wr(os.path.join(www,'CREDITS.txt'),txt);wr(os.path.join(out,'CREDITS.md'),md)
    shutil.copy(os.path.join(D,'static','README.md'),os.path.join(out,'README.md'))
    for f in sorted(os.listdir(os.path.join(D,'static','hosting'))):wr(os.path.join(out,'hosting',f),rd(os.path.join(D,'static','hosting',f),'rb'))
    wr(os.path.join(www,'_headers'),rd(os.path.join(D,'static','hosting','_headers'),'rb'))   # Netlify and Cloudflare Pages read it from the published folder: repeat visits come from the cache
    # the zip: the four entries, in a fixed order with fixed dates so that the same input gives the same file
    names=[]
    for top in('README.md','CREDITS.md','hosting','www'):
        p=os.path.join(out,top)
        if os.path.isfile(p):names.append(top)
        else:
            for r,ds,fs in os.walk(p):
                ds.sort()
                for f in sorted(fs):names.append(os.path.relpath(os.path.join(r,f),out).replace(os.sep,'/'))
    zp=os.path.join(out,ZIP_NAME)
    with zipfile.ZipFile(zp,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for n in names:
            zi=zipfile.ZipInfo(n,(2026,1,1,0,0,0));zi.compress_type=zipfile.ZIP_DEFLATED;zi.external_attr=0o644<<16;z.writestr(zi,rd(os.path.join(out,n),'rb'))
    size=lambda *p:os.path.getsize(os.path.join(www,*p))
    S={'bundle':name,'bundleBytes':len(js),'bundleGzip9Bytes':len(gzip.compress(js,9,mtime=0)),'composition':comp,'compositionShare':{k:round(v/sum(comp.values()),4) for k,v in comp.items() if v},
       'modules':dict(sorted(per.items(),key=lambda kv:-kv[1])),'indexHtmlBytes':size('index.html'),'fontBytes':sum(size(f) for f in FONTS),'socialJpgBytes':size('social.jpg'),
       'manifestBytes':size('assets','manifest.json'),'assetFiles':len(files),'assetBytes':sum(size('assets',u) for u in files),
       'wwwBytes':sum(os.path.getsize(os.path.join(r,f)) for r,_,fs in os.walk(www) for f in fs),'zipBytes':os.path.getsize(zp),'siteUrl':site_url,'chunks':{f:len(c) for f,(c,lt) in chunks.items()},'staticChunks':static,'inertAddressesInBundle':sorted(set(inert))}
    S['nonAssetFirstLoadBytes']=S['indexHtmlBytes']+S['bundleBytes']+sum(len(chunks[f][0]) for f in static)+S['fontBytes']+S['manifestBytes']
    if stats:wr(os.path.abspath(stats),json.dumps(S,indent=1)+'\n')
    print('bundle %s: %d bytes (%d after gzip -9): three.js core %d, add-ons %d, game code %d'%(name,S['bundleBytes'],S['bundleGzip9Bytes'],comp['three.js core'],comp['three.js add-ons'],comp['game code']))
    print('chunks: '+', '.join('%s %d'%(f,len(c)) for f,(c,lt) in chunks.items())+' (loaded with the page: %s)'%(', '.join(static) or 'none'))
    print('index.html %d, fonts %d, social.jpg %d, assets %d files %d bytes, www %d bytes, zip %d bytes'%(S['indexHtmlBytes'],S['fontBytes'],S['socialJpgBytes'],S['assetFiles'],S['assetBytes'],S['wwwBytes'],S['zipBytes']))
    print('built',out,'(upload the contents of www/; check with: python3 tools/build/check_release.py '+out+')')
def main():
    ap=argparse.ArgumentParser(description='Builds the Marbles site: the dev build by default, the release package with --release.')
    ap.add_argument('--release',action='store_true');ap.add_argument('--out');ap.add_argument('--site-url');ap.add_argument('--stats');a=ap.parse_args()
    if a.release:release(os.path.abspath(a.out or os.path.join(D,'release')),a.site_url,a.stats)
    else:
        if a.site_url or a.stats:die('--site-url and --stats belong to --release')
        dev(os.path.abspath(a.out or os.path.join(D,'site')))
main()
