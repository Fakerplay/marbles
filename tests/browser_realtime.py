# Real-browser check that the game still plays with the new physics. Needs the test build served, and its address in MARBLES_URL
# (default http://localhost:8770/):
#   python3 build.py && (cd site && python3 -m http.server 8781 &) && MARBLES_URL=http://localhost:8781/ python3 tests/browser_realtime.py
# The scene is hidden so requestAnimationFrame runs at real speed under software rendering; 10 shots at different powers are
# played with the mouse, and every one must leave the 'moving' state by itself (long before the physics' 10 s cut-off and the game's 13 s net).
import asyncio,json,sys,os
sys.path.insert(0,os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),'tools','ux'))
from harness import async_playwright,ARGS,TMP,page_url,guard
URL=page_url()
SAMPLE="""(()=>{const s=__d.striker,all=[...__d.marbles,s].filter(Boolean);let bad=0,q=0;
 for(const b of all){for(const k of['x','y','z','vx','vy','vz','wx','wy','wz'])if(!Number.isFinite(b[k]))bad++;
  if(!b.quat||Math.abs(Math.hypot(...b.quat)-1)>1e-6)q++;const m=b.mesh.quaternion;if(b.shrink===1&&b.mesh.visible&&Math.abs(m.x-b.quat[0])+Math.abs(m.y-b.quat[1])+Math.abs(m.z-b.quat[2])+Math.abs(m.w-b.quat[3])>1e-6)q++}
 return{state:__d.st.state,shotT:__d.st.shotT,bad,q,air:s?s.air:null,slip:s?s.slip:null,sp:s?Math.hypot(s.vx,s.vy):0,z:s?s.z:null}})()"""
REST="""(()=>{const all=[...__d.marbles.filter(m=>!m.out),__d.striker];return{n:all.length,rest:all.every(b=>b.asleep&&b.vx===0&&b.vy===0&&b.vz===0&&b.z===b.r),
 out:__d.marbles.filter(m=>m.out).length,sy:__d.striker.y,sx:__d.striker.x}})()"""
async def main():
    W,H=1000,640;fails=[]
    async with async_playwright() as p:
        b=await p.chromium.launch(args=ARGS)
        ctx=await b.new_context(viewport={'width':W,'height':H});blocked=await guard(ctx);pg=await ctx.new_page();errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
        await pg.goto(URL);await pg.wait_for_function("window.__d&&__d.ready",timeout=120000)
        await pg.evaluate("__d.post=false;__d.scene.visible=false");await pg.wait_for_timeout(1500)
        fps=await pg.evaluate("new Promise(r=>{let n=0,t=performance.now();const f=()=>{if(++n==60)r(60000/(performance.now()-t));else requestAnimationFrame(f)};requestAnimationFrame(f)})")
        print('fps with the scene hidden: %.1f'%fps);stuck=0;longest=0;seen=dict(air=0,slip=0,roll=0);total_out=0
        for i,pw in enumerate([1,.8,.6,.5,.4,.3,.2,.1,.9,.7]):
            await pg.evaluate("document.getElementById('newBtn').click()");await pg.wait_for_timeout(1100)
            await pg.mouse.move(W/2,H*.3);await pg.mouse.down();await pg.mouse.move(W/2+(i%3-1)*25,H*.3+H*.3*pw,steps=2);await pg.wait_for_timeout(120);await pg.mouse.up()
            t=0;st=None;bad=0;q=0;shotT=0;moved=False
            while t<15000:
                await pg.wait_for_timeout(100);t+=100;s=await pg.evaluate(SAMPLE);st=s['state'];bad+=s['bad'];q+=s['q']
                if st=='moving':
                    moved=True;shotT=s['shotT']
                    if s['air']:seen['air']+=1
                    elif s['slip']>0:seen['slip']+=1
                    elif s['sp']>0:seen['roll']+=1
                if st not in('moving','snap'):break
            await pg.wait_for_timeout(450);r=await pg.evaluate(REST);longest=max(longest,shotT);total_out+=r['out']
            okk=moved and st not in('moving','snap') and bad==0 and q==0 and r['rest'] and shotT<10
            if not okk:fails.append((pw,st,shotT,bad,q,r))
            if st in('moving','snap'):stuck+=1
            print('power %.1f -> state %-5s moving for %.2f s; shooter stopped %4.0f mm from the line; %d knocked out; all at rest: %s; NaN %d; bad orientation %d; "%s"'%(pw,st,shotT,780-r['sy'],r['out'],r['rest'],bad,q,await pg.evaluate("document.getElementById('toast').textContent")),flush=True)
        # a few turns in a row in one game (shooter plays on from where it stopped, turns change, captured marbles are filtered out)
        await pg.evaluate("document.getElementById('newBtn').click()");await pg.wait_for_timeout(1100);turns=0
        for i in range(8):
            for _ in range(80):
                if await pg.evaluate("__d.st.state")=='aim':break
                await pg.wait_for_timeout(100)
            if await pg.evaluate("__d.st.state")!='aim':break
            await pg.wait_for_timeout(700)
            await pg.mouse.move(W/2,H*.3);await pg.mouse.down();await pg.mouse.move(W/2+(i%5-2)*12,H*.3+H*.3*(.75+.05*(i%5)),steps=2);await pg.wait_for_timeout(120);await pg.mouse.up()
            t=0
            while t<15000:
                await pg.wait_for_timeout(100);t+=100
                if await pg.evaluate("__d.st.state") not in('moving','snap'):break
            if await pg.evaluate("__d.st.state") in('moving','snap'):stuck+=1
            else:turns+=1
        print('one game, %d shots in a row all settled; score line: %s'%(turns,await pg.evaluate("[...document.querySelectorAll('.pl b')].map(e=>e.textContent).join(' / ')")))
        # with the scene visible (slow software rendering, frames far apart): one shot must still settle and look right
        await pg.evaluate("document.getElementById('newBtn').click()");await pg.wait_for_timeout(1100)
        await pg.evaluate("__d.scene.visible=true");await pg.wait_for_timeout(1500)
        await pg.mouse.move(W/2,H*.3);await pg.mouse.down();await pg.mouse.move(W/2,H*.3+H*.3*.95,steps=2);await pg.wait_for_timeout(400);await pg.mouse.up()
        t=0
        while t<40000:
            await pg.wait_for_timeout(500);t+=500
            if await pg.evaluate("__d.st.state") not in('moving','snap'):break
        s=await pg.evaluate(SAMPLE);await pg.screenshot(path=TMP+'physics_browser.png')
        print('scene visible: state %s after %d ms wall time, game clock %.2f s'%(s['state'],t,s['shotT']))
        if s['state'] in('moving','snap'):stuck+=1
        print('seen while the shooter moved: in the air %d samples, skidding %d, rolling %d'%(seen['air'],seen['slip'],seen['roll']))
        print('stuck shots: %d; longest shot %.2f s; page errors: %s'%(stuck,longest,errs[:3]))
        await b.close()
    good=not fails and not stuck and not errs and turns>=6
    print('browser_realtime: all passed' if good else 'browser_realtime: FAILED %s'%fails);sys.exit(0 if good else 1)
asyncio.run(main())
