# The glass check of PLAN2 3.3: a close-up of the rack at the "mac" viewport with post-processing off, and three numbers taken from the
# pixels inside the marble discs only (each disc shrunk to 90 % of its radius so the silhouette edge and the ground do not count):
#   contrast    RMS contrast of luminance inside each disc (standard deviation of Rec. 709 luminance of the sRGB values), mean over discs
#   saturation  mean HSV saturation
#   luminance   mean luminance
#   MARBLES_URL=... python3 tools/perf/glass.py shot --tier medium --out perf/r2/glass/new_medium.png [--post] [--viewport mac]
#   python3 tools/perf/glass.py sheet --out perf/r2/glass_sheet.png LABEL=PNG LABEL=PNG ... --ref LABEL    (ratios against the reference)
# The disc positions come from the game's own camera and marbles, so two builds or two buffer sizes are measured over the same glass.
import argparse,sys,os,json
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
DISCS=r"""(()=>{const c=__d.camera,T=__d.THREE,sz=__d.renderer.getDrawingBufferSize(new T.Vector2()),out=[];c.updateMatrixWorld();
 const right=new T.Vector3().setFromMatrixColumn(c.matrixWorld,0);
 for(const m of __d.marbles){if(m.out)continue;const p=m.mesh.position.clone(),r=m.r*.1,a=p.clone().project(c),b=p.clone().addScaledVector(right,r).project(c);
   if(a.z<-1||a.z>1)continue;out.push({x:(a.x*.5+.5)*sz.x,y:(1-(a.y*.5+.5))*sz.y,r:Math.abs(b.x-a.x)*.5*sz.x})}
 return{discs:out,buffer:[sz.x,sz.y]}})()"""
def metrics(path,discs):
    import numpy as np
    from PIL import Image
    im=np.asarray(Image.open(path).convert('RGB')).astype(np.float64)/255;h,w,_=im.shape;Y=im@np.array([.2126,.7152,.0722])
    mx=im.max(2);mn=im.min(2);S=np.where(mx>0,(mx-mn)/np.maximum(mx,1e-9),0);yy,xx=np.mgrid[0:h,0:w];cs=[];ss=[];ls=[];n=0
    for d in discs:
        r=d['r']*.9
        if r<6 or d['x']-r<0 or d['y']-r<0 or d['x']+r>=w or d['y']+r>=h:continue
        x0,x1,y0,y1=int(d['x']-r),int(d['x']+r)+1,int(d['y']-r),int(d['y']+r)+1
        m=((xx[y0:y1,x0:x1]-d['x'])**2+(yy[y0:y1,x0:x1]-d['y'])**2)<=r*r
        cs.append(float(Y[y0:y1,x0:x1][m].std()));ss.append(float(S[y0:y1,x0:x1][m].mean()));ls.append(float(Y[y0:y1,x0:x1][m].mean()));n+=int(m.sum())
    return dict(discs=len(cs),pixels=n,contrast=sum(cs)/len(cs),saturation=sum(ss)/len(ss),luminance=sum(ls)/len(ls))
async def shot(a):
    from perf_common import open_canonical,settle,ev,save_png,T0,async_playwright
    async with async_playwright() as p:
        pg=await open_canonical(p,a.viewport,a.tier,patched=True)
        await ev(pg,"window.__cam=[__d.V(13,15,36),__d.V(0,1.2,76)]");await settle(pg,300,T0+1e6)
        info=await ev(pg,"(()=>{__d.scene.visible=true;__d.post=%s;const g=__grain0(),w=__wind(10);__focus();__step(1);const u=__png(),o={u,post:!!__d.post&&(__d.postActive===undefined||__d.postActive),discs:%s,snap:__d.diag.snapshot(),rt:(()=>{const t=__d.diag.refractionTarget&&__d.diag.refractionTarget();return t?{w:t.width,h:t.height,samples:t.samples,mip:t.texture.generateMipmaps,type:t.texture.type}:null})(),exposure:__d.renderer.toneMappingExposure};__d.scene.visible=false;__d.post=false;window.__cam=null;return o})()"%('true' if a.post else 'false',DISCS))
        size=save_png(info.pop('u'),a.out);d=info['discs'];s=info['snap'];m=metrics(a.out,d['discs'])
        out=dict(file=a.out,url=os.environ.get('MARBLES_URL',''),tier=a.tier,viewport=a.viewport,post=info['post'],buffer=d['buffer'],pixelRatio=s['pixelRatio'],glass=s.get('glass'),refractionBuffer=s.get('refractionBuffer'),refractionTarget=info['rt'],exposure=info['exposure'],discs=d['discs'],metrics=m)
        json.dump(out,open(os.path.splitext(a.out)[0]+'.json','w'),indent=1);print(json.dumps({k:v for k,v in out.items() if k!='discs'}),flush=True)
        msgs=[x for x in pg.msgs if 'GPU stall due to ReadPixels' not in x]
        if msgs:print('   messages:',msgs[:4])
        await pg.b.close()
def sheet(a):
    from PIL import Image,ImageDraw,ImageFont
    items=[x.split('=',1) for x in a.items];data={k:json.load(open(os.path.splitext(v)[0]+'.json')) for k,v in items};ref=data[a.ref]['metrics'];tiles=[];rows={}
    try:font=ImageFont.truetype(os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),'static','fonts','inter-500.ttf'),22)
    except Exception:font=ImageFont.load_default()
    for k,v in items:
        d=data[k];im=Image.open(v).convert('RGB');W,H=im.size;ds=d['discs'];x0=max(0,min(q['x']-q['r'] for q in ds)-20);x1=min(W,max(q['x']+q['r'] for q in ds)+20);y0=max(0,min(q['y']-q['r'] for q in ds)-20);y1=min(H,max(q['y']+q['r'] for q in ds)+20)
        c=im.crop((int(x0),int(y0),int(x1),int(y1)));c=c.resize((900,round(c.size[1]*900/c.size[0])),Image.LANCZOS);m=d['metrics']
        rows[k]=dict(contrast=m['contrast'],saturation=m['saturation'],luminance=m['luminance'],contrastRatio=m['contrast']/ref['contrast'],saturationRatio=m['saturation']/ref['saturation'],luminanceRatio=m['luminance']/ref['luminance'],buffer=d['buffer'],refraction=d['refractionBuffer'],glass=d['glass'],post=d['post'])
        t=Image.new('RGB',(900,c.size[1]+64),(28,20,14));t.paste(c,(0,64));g=ImageDraw.Draw(t)
        g.text((12,6),f"{k}: buffer {d['buffer'][0]}x{d['buffer'][1]}, refraction {('%dx%d'%tuple(d['refractionBuffer'])) if d['refractionBuffer'] else 'none'}",fill=(246,234,216),font=font)
        g.text((12,34),f"contrast {m['contrast']:.4f} ({rows[k]['contrastRatio']:.2f}x)  saturation {m['saturation']:.4f} ({rows[k]['saturationRatio']:.2f}x)  luminance {m['luminance']:.4f} ({rows[k]['luminanceRatio']:.2f}x)",fill=(217,196,168),font=font);tiles.append(t)
    out=Image.new('RGB',(900,sum(t.size[1] for t in tiles)),(0,0,0));y=0
    for t in tiles:out.paste(t,(0,y));y+=t.size[1]
    os.makedirs(os.path.dirname(os.path.abspath(a.out)),exist_ok=True);out.save(a.out,optimize=True);json.dump(dict(reference=a.ref,rows=rows),open(os.path.splitext(a.out)[0]+'.json','w'),indent=1)
    for k,r in rows.items():print('%-12s contrast %.4f (%.2fx)  saturation %.4f (%.2fx)  luminance %.4f (%.2fx)  buffer %s refraction %s'%(k,r['contrast'],r['contrastRatio'],r['saturation'],r['saturationRatio'],r['luminance'],r['luminanceRatio'],r['buffer'],r['refraction']))
    print('wrote',a.out)
if __name__=='__main__':
    ap=argparse.ArgumentParser();sub=ap.add_subparsers(dest='cmd',required=True)
    s=sub.add_parser('shot');s.add_argument('--tier',required=True);s.add_argument('--out',required=True);s.add_argument('--post',action='store_true');s.add_argument('--viewport',default='mac')
    h=sub.add_parser('sheet');h.add_argument('--out',required=True);h.add_argument('--ref',required=True);h.add_argument('items',nargs='+')
    a=ap.parse_args()
    if a.cmd=='shot':
        import asyncio;asyncio.run(shot(a))
    else:sheet(a)
