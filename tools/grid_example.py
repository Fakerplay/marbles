import asyncio,sys,json
from playwright.async_api import async_playwright
from PIL import Image
VIEWS={'game':None,'nails':"[__d.V(5,17,-9),__d.V(0,10,-2)]",'lback':"[__d.V(5,20,-22),__d.V(2,5,-9)]",'rtop':"[__d.V(-8,30,-6),__d.V(-5,14,0)]",'pinchL':"[__d.V(17,13,3),__d.V(0,9.5,-1.5)]",'pinchF':"[__d.V(1,14,17),__d.V(0,9,-2)]",'pinchT':"[__d.V(0.5,34,-4),__d.V(0,9,-3)]",'pinchR':"[__d.V(-15,11,6),__d.V(-1,10.5,-1)]",'lfront':"[__d.V(8,5,12),__d.V(1,3,-7)]",'ltop':"[__d.V(2,30,-9),__d.V(1.5,3,-8)]",'ring':"[__d.V(4,7,58),__d.V(0,1,78)]",'far':"[__d.V(30,60,-120),__d.V(0,0,60)]",'lhand':"[__d.V(14,22,-14),__d.V(1,6,-5)]",'rhand':"[__d.V(-12,26,-12),__d.V(-2,11,-1)]",'left':"[__d.V(38,9,-3),__d.V(0,6,-4)]",'right':"[__d.V(-38,9,-3),__d.V(0,6,-4)]",'top':"[__d.V(0,48,-7.5),__d.V(0,0,-7)]",'front':"[__d.V(2,10,34),__d.V(0,6,-4)]",'close':"[__d.V(3,24,-26),__d.V(0,5,-2)]"}
async def main():
    cfg=sys.argv[1] if len(sys.argv)>1 else ''
    if cfg.startswith("@"):cfg=open(cfg[1:]).read()
    views=(sys.argv[2] if len(sys.argv)>2 else 'game,left,right,top').split(',')
    cock=float(sys.argv[3]) if len(sys.argv)>3 else None
    async with async_playwright() as p:
        b=await p.chromium.launch(args=["--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"])
        pg=await b.new_page(viewport={'width':760,'height':500})
        errs=[];pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
        await pg.goto('http://localhost:8765/index.html#dbg');await pg.wait_for_function("window.__d&&__d.ready",timeout=90000);await pg.wait_for_timeout(1200)
        await pg.add_style_tag(content="#hud,#bar,#toast{display:none!important}")
        if cfg: await pg.evaluate("(()=>{const G=__d.GRIP;"+cfg+";__d.setupHands()})()")
        else: await pg.evaluate("__d.setupHands()")
        if cock is not None:
            await pg.mouse.move(380,200);await pg.mouse.down();await pg.mouse.move(380,200+150*cock,steps=5)
        ims=[]
        for v in views:
            await pg.evaluate("window.__cam="+(VIEWS[v] or 'null'));await pg.wait_for_timeout(700 if v=='game' else 250)
            await pg.screenshot(path=f'/tmp/v_{v}.png');ims.append(Image.open(f'/tmp/v_{v}.png'))
        n=len(ims);cols=2 if n>1 else 1;rows=(n+1)//2
        out=Image.new('RGB',(760*cols,500*rows))
        for i,im in enumerate(ims):out.paste(im,(760*(i%cols),500*(i//cols)))
        out.save('/tmp/grid.png')
        print(json.dumps(await pg.evaluate("__d.tips")));print(json.dumps(await pg.evaluate("window.__solve||null")));print(errs)
        await b.close()
asyncio.run(main())
