#!/usr/bin/env python3
# Writes shared/assets/manifest.json, the only place that names the asset files. src/assets.js reads it at run time.
#   python3 tools/assets/make_manifest.py [--check]
#
# Format (version 1). Every "url" is relative to the folder the manifest is in. "bytes" is the file size, used for the loading
# progress; "v" is the first 8 hex digits of the file's SHA-256, appended by the loader as ?v= so a changed file is never served
# from an old cache entry.
# {
#   "version": 1,
#   "sets": {                      texture sets; the page loads exactly one of them ("full" or "half")
#     "full": {"dirtD": {"url","bytes","width","height","v"}, "dirtN", "dirtA", "grassD", "grassN", "grassA", "skinD", "skinN", "skinR"},
#     "half": {the same nine keys}
#   },
#   "shared": {                    loaded with either set
#     "hand": {"url","bytes","v","format":"json-base64"},
#     "sky":  {"format":"rgbe-split","width","height","m":{"url","bytes","v"},"e":{"url","bytes","v"}}
#   }
# }
# For now "half" points at the same files as "full"; the asset pipeline (task t2-assets) replaces this tool's tables.
import os,sys,json,hashlib
from PIL import Image
D=os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),'shared','assets')
TEX={'dirtD':'dirt_diff.jpg','dirtN':'dirt_nor.jpg','dirtA':'dirt_arm.jpg','grassD':'grass_diff.jpg','grassN':'grass_nor.jpg','grassA':'grass_arm.jpg','skinD':'skin_diff.jpg','skinN':'skin_nor.jpg','skinR':'skin_rough.jpg'}
SETS={'full':TEX,'half':TEX}
def entry(f,size=False):
    p=os.path.join(D,f);b=open(p,'rb').read();e={'url':f,'bytes':len(b)}
    if size:e['width'],e['height']=Image.open(p).size
    e['v']=hashlib.sha256(b).hexdigest()[:8];return e
def build():
    w,h=Image.open(os.path.join(D,'sky_m.png')).size
    return {'version':1,'sets':{s:{k:entry(f,True) for k,f in t.items()} for s,t in SETS.items()},
            'shared':{'hand':dict(entry('hand.json'),format='json-base64'),'sky':{'format':'rgbe-split','width':w,'height':h,'m':entry('sky_m.png'),'e':entry('sky_e.png')}}}
def main():
    m=build();p=os.path.join(D,'manifest.json');s=json.dumps(m,indent=1)+'\n'
    if '--check' in sys.argv:
        ok=os.path.exists(p) and open(p).read()==s;print('manifest is up to date' if ok else 'manifest is STALE: run tools/assets/make_manifest.py');sys.exit(0 if ok else 1)
    open(p,'w').write(s)
    for name,t in m['sets'].items():print(name,'set: %d textures, %.2f MB'%(len(t),sum(e['bytes'] for e in t.values())/2**20))
    sh=m['shared'];print('shared: %.2f MB'%((sh['hand']['bytes']+sh['sky']['m']['bytes']+sh['sky']['e']['bytes'])/2**20));print('wrote',p)
main()
