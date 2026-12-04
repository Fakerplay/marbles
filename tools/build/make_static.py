# Makes the pictures in static/ that go into every build. Run it again only when the icon drawing or the look of the game changes.
#   python3 tools/build/make_static.py --icons              favicon.ico (32 px) and apple-touch-icon.png (180 px) from static/icon.svg
#   python3 tools/build/make_static.py --social             social.jpg (1200x630, at most 200 KB) from a real frame of the game:
#                                                           the High tier with post-processing, canonical aim view, fixed rack and time.
#                                                           Needs a build served at MARBLES_URL (the debug hook is used to pose the frame).
# The icons are drawn by the browser from the SVG, so the three files always show the same drawing.
import argparse,asyncio,sys,os,io,base64
HERE=os.path.dirname(os.path.abspath(__file__));ROOT=os.path.dirname(os.path.dirname(HERE));STATIC=os.path.join(ROOT,'static')
sys.path.insert(0,os.path.join(ROOT,'tools','perf'))
from perf_common import *
from PIL import Image
async def icons(p):
    svg=open(os.path.join(STATIC,'icon.svg')).read()
    b=await p.chromium.launch(args=ARGS)
    async def raster(n,square):
        pg=await b.new_page(viewport={'width':n,'height':n})
        s=svg.replace('rx="14"','rx="0"') if square else svg   # iOS rounds the corners itself and shows transparency as black
        await pg.set_content('<body style="margin:0;background:transparent">'+s.replace('<svg ','<svg width="%d" height="%d" style="display:block" '%(n,n),1))
        png=await pg.screenshot(omit_background=True,clip={'x':0,'y':0,'width':n,'height':n});await pg.close();return Image.open(io.BytesIO(png))
    im=(await raster(180,True)).convert('RGB');im.save(os.path.join(STATIC,'apple-touch-icon.png'),optimize=True)
    im=(await raster(32,False)).convert('RGBA');im.save(os.path.join(STATIC,'favicon.ico'),format='ICO',sizes=[(32,32)])
    await b.close()
    for f in('apple-touch-icon.png','favicon.ico'):print('wrote static/'+f,os.path.getsize(os.path.join(STATIC,f)),'bytes')
async def social(p,limit=200_000):
    VIEWPORTS['social']=dict(W=1200,H=630,dpr=1,touch=False)
    pg=await open_canonical(p,'social','high');await settle(pg,300)
    info=await ev(pg,"(()=>{__d.scene.visible=true;__d.post=true;const g=__grain0(),w=__wind(10);__focus();__step(1);const u=__png(),o={u,grainOff:g,post:!!__d.post&&(__d.postActive===undefined||__d.postActive),st:__d.st.state,tier:__d.q.describe().tier,size:[__d.renderer.domElement.width,__d.renderer.domElement.height]};__d.scene.visible=false;return o})()")
    im=Image.open(io.BytesIO(base64.b64decode(info.pop('u').split(',')[1]))).convert('RGB');msgs=[m for m in pg.msgs if 'GPU stall due to ReadPixels' not in m];await pg.b.close()
    print('frame',info,'messages',msgs[:3])
    if im.size!=(1200,630) or info['st']!='aim' or info['tier']!='high' or not info['post']:raise SystemExit('the frame is not the 1200x630 High aim view: '+str(im.size)+' '+str(info))
    out=os.path.join(STATIC,'social.jpg')
    for q in(88,84,80,76,72,68,64,60):
        buf=io.BytesIO();im.save(buf,'JPEG',quality=q,optimize=True,progressive=True,subsampling='4:2:0')
        if buf.tell()<=limit:break
    else:raise SystemExit('social.jpg does not fit in %d bytes even at quality 60'%limit)
    open(out,'wb').write(buf.getvalue());print('wrote static/social.jpg',buf.tell(),'bytes at JPEG quality',q)
async def main():
    ap=argparse.ArgumentParser();ap.add_argument('--icons',action='store_true');ap.add_argument('--social',action='store_true');a=ap.parse_args()
    if not(a.icons or a.social):ap.error('give --icons, --social or both')
    async with async_playwright() as p:
        if a.icons:await icons(p)
        if a.social:await social(p)
asyncio.run(main())
