import asyncio,sys
sys.path.insert(0,'/home/claude/marbles_src/tools/ux')
from harness import *
async def main():
    async with async_playwright() as p:
        for (W,H,name,touch) in [(1280,720,'desk',False),(390,844,'phone',True)]:
            pg=await open_page(p,W,H,touch=touch)
            await skip(pg,90,post=False)
            await shot(pg,f'/home/claude/marbles_src/shots/base_{name}_aim.png')
            # pull
            await pg.mouse.move(W/2,H*.4);await pg.mouse.down();await pg.mouse.move(W/2,H*.4+H*.2,steps=4)
            await skip(pg,20,post=False)
            await shot(pg,f'/home/claude/marbles_src/shots/base_{name}_pull.png')
            await pg.mouse.up()
            await skip(pg,60,post=False)
            await shot(pg,f'/home/claude/marbles_src/shots/base_{name}_fly.png')
            print(name,await st(pg),pg.msgs[:5])
            await pg.b.close()
asyncio.run(main())
