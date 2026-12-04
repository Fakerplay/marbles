import asyncio,sys
from playwright.async_api import async_playwright
from PIL import Image
async def main():
    W,H=(int(sys.argv[1]),int(sys.argv[2])) if len(sys.argv)>2 else (760,500)
    async with async_playwright() as p:
        b=await p.chromium.launch(args=["--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"])
        pg=await b.new_page(viewport={'width':W,'height':H},has_touch=False)
        errs=[];pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
        await pg.goto('http://localhost:8765/index.html#dbg');await pg.wait_for_function("window.__d&&__d.ready",timeout=90000);await pg.wait_for_timeout(1500)
        ims=[]
        async def snap():
            await pg.screenshot(path='/tmp/f.png');ims.append(Image.open('/tmp/f.png').copy())
        await snap()
        await pg.mouse.move(W/2,H*.4);await pg.mouse.down();await pg.mouse.move(W/2-30,H*.4+H*.24,steps=6);await pg.wait_for_timeout(500);await snap()
        await pg.mouse.up();await pg.wait_for_timeout(90);await snap()
        await pg.wait_for_timeout(350);await snap()
        await pg.wait_for_timeout(3200);await snap()
        await pg.wait_for_timeout(2500);await snap()
        cols=3 if W>H else 6;rows=(len(ims)+cols-1)//cols
        out=Image.new('RGB',(W*cols,H*rows))
        for i,im in enumerate(ims):out.paste(im,(W*(i%cols),H*(i//cols)))
        out.save("/tmp/flow.png");print(await pg.evaluate("JSON.stringify(__d.st)"));print(errs,await pg.evaluate("document.getElementById('toast').textContent"))
        await b.close()
asyncio.run(main())
