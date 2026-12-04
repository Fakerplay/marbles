#!/usr/bin/env python3
# Builds the page from src/.
#   python3 build.py [--out DIR]
# DIR (default <checkout>/site) becomes a complete dev build that any static server can serve: index.html (head.html + import map +
# main.js, unminified), the other src/*.js modules beside it, `assets` linked to <checkout>/shared/assets and `three` linked to the
# three.js r160 package: <checkout>/shared/three if it exists, otherwise the one in the main checkout (a git worktree has none, because
# shared/three is git-ignored). dist/ is still written as before: the same page with three.js from the CDN (wave 2 replaces it).
import os,shutil,subprocess,argparse
D=os.path.dirname(os.path.abspath(__file__))
MAIN_CHECKOUT='/home/claude/marbles_src'
def three_dir():
    c=[os.path.join(D,'shared','three')]
    try:   # the main checkout of this worktree, wherever it is
        g=subprocess.run(['git','-C',D,'rev-parse','--path-format=absolute','--git-common-dir'],capture_output=True,text=True).stdout.strip()
        if g:c.append(os.path.join(os.path.dirname(g),'shared','three'))
    except Exception:pass
    c.append(os.path.join(MAIN_CHECKOUT,'shared','three'))
    for p in c:
        if os.path.isfile(os.path.join(p,'build','three.module.js')):return p
    raise SystemExit('three.js r160 not found; looked in: '+', '.join(c))
def link(dst,src):
    if os.path.islink(dst):
        if os.path.realpath(dst)==os.path.realpath(src):return
        os.unlink(dst)
    elif os.path.exists(dst):raise SystemExit(dst+' exists and is not a link; remove it first')
    os.symlink(src,dst)
def page(imap):
    s=open(D+'/src/main.js').read();head=open(D+'/src/head.html').read()
    return head+'<script type="importmap">'+imap+'</script>\n<script type="module">\n'+s+'\n</script>\n</body></html>\n'
def modules(out):
    for f in sorted(os.listdir(D+'/src')):
        if f.endswith('.js') and f!='main.js':shutil.copy(D+'/src/'+f,os.path.join(out,f))
def main():
    ap=argparse.ArgumentParser();ap.add_argument('--out',default=os.path.join(D,'site'));a=ap.parse_args()
    out=os.path.abspath(a.out);os.makedirs(out,exist_ok=True)
    open(os.path.join(out,'index.html'),'w').write(page('{"imports":{"three":"./three/build/three.module.js","three/addons/":"./three/examples/jsm/"}}'))
    modules(out);link(os.path.join(out,'assets'),os.path.join(D,'shared','assets'));link(os.path.join(out,'three'),three_dir())
    dist=os.path.join(D,'dist');os.makedirs(dist,exist_ok=True)
    open(os.path.join(dist,'index.html'),'w').write(page('{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/"}}'))
    modules(dist)
    print('built',out)
main()
