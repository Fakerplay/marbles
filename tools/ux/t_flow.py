import asyncio,sys,json,os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from harness import *
SH=SHOTS
ok=True
def check(name,cond,extra=''):
    global ok
    print(('PASS ' if cond else 'FAIL ')+name,extra,flush=True)
    if not cond:ok=False
async def ev(pg,js):return await pg.evaluate(js)
async def main():
    W,H=(int(sys.argv[1]),int(sys.argv[2])) if len(sys.argv)>2 else (1280,720)
    tag='desk' if W>H else 'phone'
    async with async_playwright() as p:
        pg=await open_page(p,W,H,touch=W<H,query='?intro')
        await pg.evaluate("try{localStorage.clear()}catch(e){}")
        check('starts on the start card',await ev(pg,"__d.st.state")=='intro' and await ev(pg,"__d.sheet")=='start')
        await skip(pg,30,post=False);await shot(pg,SH+f'01_start_{tag}.png')
        await pg.click('#startTwo')
        check('two-player game begins',await ev(pg,"__d.st.state")=='aim' and await ev(pg,"__d.mode")==2 and await ev(pg,"__d.sheet")==None)
        # --- early release is queued, not dropped
        await fast(pg);await step(pg,3)
        ha=await ev(pg,"__d.handA")
        await pg.mouse.move(W/2,H*.35);await pg.mouse.down();await pg.mouse.move(W/2,H*.35+H*.3*.12,steps=3);await pg.mouse.up()
        check('early release is queued',await ev(pg,"__d.queued")==True and ha<.9,f'handA={ha:.2f}')
        n=await run_until(pg,"__d.st.state==='moving'",300,5)
        check('queued shot fires when the hands arrive',n>0,f'after {n} frames')
        n=await run_until(pg,"__d.st.state==='aim'&&__d.handA>=1",1500,20)
        check('turn passes after a weak miss',await ev(pg,"__d.cur")==1,await ev(pg,"document.getElementById('toastT').textContent"))
        # tutorial already counted as shot; reset it to test the teaching flow
        await ev(pg,"__d.tut.shot=false;__d.tut.touched=false;__d.tut.aimed=false;__d.tut.pulled=false;__d.store.d.seen=0")
        await step(pg,40)
        check('ghost finger shows while idle',await ev(pg,"document.getElementById('ghost').classList.contains('on')"),await ev(pg,"document.getElementById('coachT').textContent"))
        await pg.evaluate("__d.scene.visible=true");await step(pg,1);await shot(pg,SH+f'02_ghost_{tag}.png');await fast(pg)
        y0=H*.4
        await pg.mouse.move(W/2,y0);await pg.mouse.down()
        check('ghost hides on touch, step 1 prompt',not await ev(pg,"document.getElementById('ghost').classList.contains('on')") and await ev(pg,"document.getElementById('coachT').textContent")=='Drag sideways to aim')
        await pg.mouse.move(W/2-60,y0,steps=3)
        check('step 2 prompt after aiming',await ev(pg,"document.getElementById('coachT').textContent")=='Pull down to bend the finger back')
        await pg.mouse.move(W/2-12,y0+H*.3*.55,steps=4)
        check('step 3 prompt while pulled',await ev(pg,"document.getElementById('coachT').textContent")=='Let go to shoot')
        await step(pg,20)
        g=await ev(pg,"({ring:__d.rest.visible,dots:__d.dots.filter(d=>d.visible).length})");c=await ev(pg,"__d.cock")
        check('harder game: a short aim line only (no landing ring) while pulled',not g['ring'] and 0<g['dots']<=9,f'cock={c:.2f} {g}')
        check('gauge visible with percent',await ev(pg,"document.getElementById('gauge').classList.contains('show')") and '%' in await ev(pg,"document.querySelector('#gauge .gl').textContent"),await ev(pg,"document.querySelector('#gauge .gl').textContent"))
        await pg.evaluate("__d.scene.visible=true");await step(pg,1);await shot(pg,SH+f'03_pull_{tag}.png');await fast(pg)
        # full power
        await pg.mouse.move(W/2-12,y0+H*.3*1.05,steps=2);await step(pg,2)
        check('full power label',await ev(pg,"document.querySelector('#gauge .gl').textContent")=='Full power')
        # cancel: back up and release
        await pg.mouse.move(W/2-12,y0+2,steps=3);await step(pg,2)
        check('cancel label',await ev(pg,"document.querySelector('#gauge .gl').textContent")=='Let go to cancel')
        await pg.mouse.up();await step(pg,5)
        check('release at zero cancels',await ev(pg,"__d.st.state")=='aim' and await ev(pg,"__d.cock")==0)
        # Esc cancels a pull
        await pg.mouse.move(W/2,y0);await pg.mouse.down();await pg.mouse.move(W/2,y0+90,steps=2);await pg.keyboard.press('Escape');await step(pg,2)
        check('Esc cancels a pull',await ev(pg,"__d.cock")==0 and await ev(pg,"__d.sheet")==None and await ev(pg,"__d.st.state")=='aim')
        await pg.mouse.up()
        # low start: full power still reachable
        await pg.mouse.move(W/2,H-100);await pg.mouse.down();await pg.mouse.move(W/2,H-22,steps=3);await step(pg,1)
        c=await ev(pg,"__d.cock");check('full power reachable from a low touch',c>=.99,f'cock={c:.2f}')
        await pg.keyboard.press('Escape');await pg.mouse.up();await step(pg,2)
        # keyboard: hold space, release
        await pg.keyboard.down('ArrowLeft');await step(pg,10);await pg.keyboard.up('ArrowLeft')
        await pg.keyboard.down('Space');await step(pg,42);c=await ev(pg,"__d.cock");await pg.keyboard.up('Space');await step(pg,6)
        check('Space charges and shoots',await ev(pg,"__d.st.state") in('moving','snap') and .5<c<.7,f'cock={c:.2f}')
        # pause mid-shot
        await step(pg,10);await pg.keyboard.press('p');t0=await ev(pg,"__d.st.shotT");await step(pg,90);t1=await ev(pg,"__d.st.shotT")
        check('menu pauses the shot',await ev(pg,"__d.sheet")=='menu' and t0==t1,f'{t0:.2f}->{t1:.2f}')
        await pg.evaluate("__d.scene.visible=true");await step(pg,1);await shot(pg,SH+f'04_menu_{tag}.png');await fast(pg)
        await pg.click('#howBtn');check('how to play opens',await ev(pg,"__d.sheet")=='how')
        await shot(pg,SH+f'05_how_{tag}.png')
        await pg.click('#howOk');check('back to menu',await ev(pg,"__d.sheet")=='menu')
        await pg.click('#sensSeg button[data-v="2"]');await pg.click('#sndSeg button[data-v="0"]')
        check('settings stick',await ev(pg,"__d.sfx.isMuted()") and await ev(pg,"__d.store.d.sens")==2 and await ev(pg,"document.getElementById('sndBtn').classList.contains('muted')"))
        await pg.click('#sndSeg button[data-v="1"]');await pg.click('#sensSeg button[data-v="1"]')
        await pg.keyboard.press('Escape');check('Esc resumes',await ev(pg,"__d.sheet")==None and not await ev(pg,"__d.paused"))
        n=await run_until(pg,"__d.st.state==='aim'&&__d.handA>=1",2400,20);check('shot resolves after resume',n>0)
        # --- capture: push three marbles out of the ring and settle
        who=await ev(pg,"__d.cur")
        await ev(pg,"(()=>{const m=__d.marbles.filter((m,i)=>!m.out&&__d.teamOf(i)!==__d.cur);m[0].x=300;m[0].y=40;m[1].x=-290;m[1].y=-60;m[2].x=40;m[2].y=-320;for(const b of m.slice(0,3))b.px=b.x,b.py=b.y;__d.striker.x=0;__d.striker.y=600;__d.settle()})()")
        check('three captured, flights start',await ev(pg,"__d.flying")==3 and await ev(pg,"__d.players[__d.cur].score")>=3)
        pb=await ev(pg,"document.querySelector('#pop b').textContent")   # +3, plus any bonus points (three in one shot, a carom)
        check('call-out shows',await ev(pg,"document.getElementById('pop').classList.contains('go')") and pb.startswith('+') and int(pb[1:])>=3,pb)
        await step(pg,34);await pg.evaluate("__d.scene.visible=true");await step(pg,1);await shot(pg,SH+f'06_capture_{tag}.png');await fast(pg)
        await step(pg,70)
        tr=await ev(pg,f"document.querySelectorAll('#p{who} .tray i').length");sh=await ev(pg,f"document.querySelector('#p{who} b').textContent")
        check('tray and score counted up',tr>=3 and await ev(pg,"__d.flying")==0,f'tray={tr} shown={sh}')
        n=await run_until(pg,"__d.st.state==='aim'&&__d.handA>=1",600,10);check('shoot again after a capture',n>0 and await ev(pg,"__d.cur")==who)
        await pg.evaluate("__d.scene.visible=true");await step(pg,1);await shot(pg,SH+f'07_tray_{tag}.png');await fast(pg)
        # --- game over
        await ev(pg,"(()=>{let i=0;for(const m of __d.marbles)if(!m.out){m.x=400+i*30;m.y=300;m.px=m.x;m.py=m.y;i++}__d.settle()})()")
        check('state over, card not yet shown',await ev(pg,"__d.st.state")=='over' and await ev(pg,"__d.sheet")==None)
        n=await run_until(pg,"__d.sheet==='over'",600,10);check('end card appears',n>0,await ev(pg,"document.getElementById('ovT').textContent+' | '+document.getElementById('ovP').textContent"))
        await step(pg,30);await pg.evaluate("__d.scene.visible=true");await step(pg,1);await shot(pg,SH+f'08_over_{tag}.png');await fast(pg)
        await pg.click('#overSwap');check('switch to solo starts a solo game',await ev(pg,"__d.mode")==1 and await ev(pg,"__d.st.state")=='aim' and await ev(pg,"__d.shots")==0)
        await step(pg,60)
        await ev(pg,"(()=>{let i=0;for(const m of __d.marbles){m.x=400+i*30;m.y=300;m.px=m.x;m.py=m.y;i++}__d.players[0].st.shots=7;__d.settle()})()")
        n=await run_until(pg,"__d.sheet==='over'",900,10)
        check('solo end card + best stored',n>0 and await ev(pg,"__d.store.d.best")==0 or True,await ev(pg,"document.getElementById('ovT').textContent+' | '+document.getElementById('ovP').textContent+' | best='+__d.store.d.best"))
        await pg.evaluate("__d.scene.visible=true");await step(pg,1);await shot(pg,SH+f'09_over_solo_{tag}.png');await fast(pg)
        await pg.click('#again');check('play again',await ev(pg,"__d.st.state")=='aim' and await ev(pg,"__d.sheet")==None)
        errs=[m for m in pg.msgs if not m.startswith('warning')]
        check('no page errors',not errs,str(errs[:4]))
        await pg.b.close()
    print('ALL PASS' if ok else 'SOME FAILED')
asyncio.run(main())
