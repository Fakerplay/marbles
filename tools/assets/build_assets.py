#!/usr/bin/env python3
# The asset pipeline: regenerates everything under shared/assets/ from assets_src/ and rewrites shared/assets/manifest.json.
#   python3 tools/assets/build_assets.py [--check]      (--check: build in memory and report whether the shipped files are identical)
# Deterministic: the same sources and the same Pillow/libwebp give byte-identical files. Verify the result with check_assets.py.
#
# Manifest (format version 1; every "url" is relative to the manifest's folder, "bytes" is the file size and drives the loading bar,
# "v" is the first 8 hex digits of the file's SHA-256 and is appended by the loader as ?v=):
# {
#   "version": 1,
#   "sets": { "full": {"dirtD": {"url","bytes","width","height","v","quality","source":[w,h]}, ... nine keys}, "half": {the same nine keys} },
#   "shared": {
#     "hand": {"url","bytes","v","format":"quant16-1"},                      loaded with either set
#     "sky":  {"format":"gainmap-1",                                          one sky per set (the loader takes shared.sky[<set>])
#              "full": {"width","height","k","base":{"url","bytes","v","quality"},"gain":{"url","bytes","v","width","height"}},
#              "half": {the same}}
#   },
#   "totals": {"full": {"textures","sky","hand","bytes"}, "half": {...}}      what a page load with that set downloads
# }
# The encodings ("gainmap-1", "quant16-1") are specified at the top of tools/assets/asset_lib.py.
import os,sys,json
from asset_lib import *

# Per texture and set: (edge length in pixels, WebP quality). Chosen from the canonical pictures (see the t2-assets report):
# the dirt is seen magnified right in front of the camera and keeps its full size; the grass texture lies under the planted blades.
TEX={'full':{'dirtD':(2048,80),'dirtN':(2048,66),'dirtA':(1024,72),'grassD':(1024,62),'grassN':(512,72),'grassA':(512,62),'skinD':(1024,80),'skinN':(1024,88),'skinR':(1024,72)},
     'half':{'dirtD':(1024,74),'dirtN':(1024,78),'dirtA':(512,72),'grassD':(512,80),'grassN':(256,84),'grassA':(256,78),'skinD':(512,80),'skinN':(512,88),'skinR':(512,72)}}
SKY={'full':(2048,91),'half':(1024,88)}     # (width, WebP quality of the base)

def build():
    """-> ({relative path: bytes}, manifest)"""
    files={};man={'version':1,'sets':{},'shared':{},'totals':{}}
    def put(path,b,**extra):
        files[path]=b;return dict({'url':path,'bytes':len(b),'v':sha8(b)},**extra)
    for s,table in TEX.items():
        man['sets'][s]={}
        for k in TEX_KEYS:
            size,q=table[k];src=open_rgb(os.path.join(SRC,SRC_FILE[k]+'.jpg'));b=webp_bytes(prepare(k,source_at(k,size)),q)
            e=put('%s/%s.webp'%(s,SRC_FILE[k]),b);man['sets'][s][k]={'url':e['url'],'bytes':e['bytes'],'width':size,'height':size,'v':e['v'],'quality':q,'source':[src.width,src.height]}
    hand=hand_encode(load_hand_source());man['shared']['hand']=put('hand.bin',hand,format='quant16-1')
    hdr=load_sky_source();sky={'format':'gainmap-1'}
    for s,(W,q) in SKY.items():
        src=hdr
        while src.shape[1]>W:src=area_half(src)
        base,gain,k,(gw,gh)=sky_encode(src,q)
        sky[s]={'width':src.shape[1],'height':src.shape[0],'k':k,'base':put('%s/sky_base.webp'%s,base,quality=q),'gain':put('%s/sky_gain.png'%s,gain,width=gw,height=gh)}
    man['shared']['sky']=sky
    for s in TEX:
        t=sum(e['bytes'] for e in man['sets'][s].values());y=sky[s]['base']['bytes']+sky[s]['gain']['bytes'];h=man['shared']['hand']['bytes']
        man['totals'][s]={'textures':t,'sky':y,'hand':h,'bytes':t+y+h}
    files['manifest.json']=(json.dumps(man,indent=1)+'\n').encode();return files,man
def main():
    files,man=build()
    if '--check' in sys.argv:
        bad=[p for p,b in files.items() if not os.path.exists(os.path.join(OUT,p)) or open(os.path.join(OUT,p),'rb').read()!=b]
        extra=[os.path.relpath(os.path.join(d,f),OUT) for d,_,fs in os.walk(OUT) for f in fs if os.path.relpath(os.path.join(d,f),OUT) not in files]
        print('shared/assets is up to date' if not bad and not extra else 'shared/assets is STALE: run tools/assets/build_assets.py (differs: %s; not in the manifest: %s)'%(bad,extra));sys.exit(1 if bad or extra else 0)
    for d,_,fs in os.walk(OUT):                       # nothing but the pipeline's output lives here
        for f in fs:
            if os.path.relpath(os.path.join(d,f),OUT) not in files:os.remove(os.path.join(d,f))
    for p,b in files.items():
        os.makedirs(os.path.dirname(os.path.join(OUT,p)),exist_ok=True);open(os.path.join(OUT,p),'wb').write(b)
    for s,t in man['totals'].items():print('%-4s set: textures %7d  sky %6d  hand %6d  total %7d bytes (%.2f MB)'%(s,t['textures'],t['sky'],t['hand'],t['bytes'],t['bytes']/1e6))
    print('wrote',len(files),'files to',OUT)
if __name__=='__main__':main()
