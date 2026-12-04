#!/usr/bin/env python3
# One canonical picture of the aim view on the phone viewport (390x844 at ratio 3, touch), for judging a texture set there.
#   MARBLES_URL=... python3 tools/assets/phone_sheet.py OUT.png [tier]         (tier: low, medium or high; default medium)
# The same state, clock, wind and grain settings as picture 4 of tools/perf/shots.py. To compare the half set with the full set on the
# phone, serve a second copy of the build whose manifest names the full files under "half" (see the t2-assets report) and run
# tools/perf/compare.py on the two folders.
import sys,os
sys.path.insert(0,os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),'perf'))
from perf_common import *
async def main():
    out=sys.argv[1];tier=sys.argv[2] if len(sys.argv)>2 else 'medium'
    async with async_playwright() as p:
        pg=await open_canonical(p,'phone',tier);post=shipped_post(pg,'phone');await settle(pg)
        info=await ev(pg,"(()=>{__d.scene.visible=true;__d.post=%s;const g=__grain0(),w=__wind(10);__focus();__step(1);const u=__png(),o={u,texSet:__d.assets.texSet,gpuMB:Math.round(__d.assets.gpuBytes/1e5)/10,st:__d.st.state};__d.scene.visible=false;return o})()"%('true' if post else 'false'))
        print(save_png(info.pop('u'),out),info);await pg.b.close()
asyncio.run(main())
