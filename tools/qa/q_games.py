# Full games in both modes on the virtual clock (a true 60 fps of game time), checking invariants on every chunk of frames.
from qa_common import *
import random
async def play(pg,t,W,H,name,powers,rnd,maxturns=140):
    seen=set();turns=0;longest=0;bad=[];stuck_shots=0;outs=[]
    while turns<maxturns:
        n=await wait_aim(pg)
        if n<0:t.check(f'{name}: reaches the next aim',False,str(await ev(pg,INV)));break
        if await ev(pg,"__d.sheet")=='over':break
        await ev(pg,AIM%(rnd.randrange(3),(rnd.random()-.5)*.02))
        pw=powers[turns%len(powers)];await pull(pg,W,H,pw);c=await ev(pg,"__d.cock");await pg.mouse.up();turns+=1
        f=0;st='snap';out0=await ev(pg,"__d.marbles.filter(m=>m.out).length")
        while f<1200:
            await step(pg,6);f+=6;r=await ev(pg,INV)
            if r['bad']:bad.append((turns,r['st'],r['bad'][:3]))
            if r['toast']:seen.add(r['toast'])
            st=r['st'];longest=max(longest,r['shotT'])
            if st not in('snap','moving'):break
        if st in('snap','moving'):stuck_shots+=1
        # let the result play out (settle timer, flights, toasts)
        for _ in range(12):
            await step(pg,10);r=await ev(pg,INV)
            if r['bad']:bad.append((turns,r['st'],r['bad'][:3]))
            if r['toast']:seen.add(r['toast'])
        outs.append(await ev(pg,"__d.marbles.filter(m=>m.out).length")-out0)
    over=await ev(pg,"__d.sheet")=='over'
    info=await ev(pg,"({t:document.getElementById('ovT').textContent,p:document.getElementById('ovP').textContent,s:document.getElementById('ovS').innerText.replace(/\\s+/g,' '),sc:__d.players.map(p=>p.score),bonus:__d.players.map(p=>p.bonus|0),out:__d.marbles.filter(m=>m.out).length,cleared:[0,1].some(t=>!__d.marbles.some((m,i)=>!m.out&&__d.teamOf(i)===t)),sh:__d.players.map(p=>p.shown),shots:__d.players.map(p=>p.st.shots),tray:[0,1].map(i=>document.querySelectorAll('#p'+i+' .tray i').length),flying:__d.flying,timers:__d.timers,hud:document.getElementById('hud').innerText.replace(/\\s+/g,' ')})")
    t.check(f'{name}: game played to the end card in {turns} shots',over,f"{info['t']} | {info['p']} | {info['s']}")
    t.check(f'{name}: no shot hung (longest {longest:.2f} s of game time)',stuck_shots==0 and longest<10)
    t.check(f'{name}: invariants held on every sampled frame (no NaN, nothing sunk, hovering or overlapping, meshes follow bodies, score = marbles out)',not bad,str(bad[:5]))
    t.check(f'{name}: every won marble counted (all 13 solo; a two-colour game ends when one colour is cleared), trays and shown scores match (scores include bonus points)',
            sum(info['sc'])-sum(info.get('bonus',[0]))==info['out'] and (info['out']==13 if len(info['sc'])==1 else info['cleared']) and info['sh']==info['sc'] and sum(info['tray'])==info['out'] and info['flying']==0,str(info))
    print('   toasts seen:',sorted(seen));print('   marbles out per shot:',outs)
    return seen,turns,info
async def main():
    t=T();rnd=random.Random(5)
    async with async_playwright() as p:
        W,H=1280,720
        pg=await open_page(p,W,H,query='?intro');await ev(pg,"try{localStorage.clear()}catch(e){}");await fast(pg);await ev(pg,"__d.post=false")
        await pg.click('#startTwo');await step(pg,5)
        seen,turns,info=await play(pg,t,W,H,'two players',[.75,.9,.55,1,.8,.3,.72,.95],rnd)
        t.check('two players (called shots, one shot a turn): saw a win and an empty turn, each passing the turn',any(s.startswith('+') and 'turn passes' in s for s in seen) and 'Turn passes' in seen,str(sorted(seen)))
        t.check('two players: turn changes announced',any("turn" in s and "Player" in s for s in seen))
        t.check('two players: end card names a result',('wins' in info['t'] or 'draw' in info['t']) and (' marbles to ' in info['p'] or ' points to ' in info['p']))
        # rematch
        await pg.click('#again');await step(pg,5)
        r=await ev(pg,INV);t.check('rematch: fresh two-player game',r['st']=='aim' and r['out']==0 and await ev(pg,"__d.marbles.length")==13 and await ev(pg,"__d.mode")==2 and r['sheet'] is None and await ev(pg,"document.querySelectorAll('.tray i').length")==0)
        # a few shots, then finish by hand and switch mode from the end card
        for i in range(3):
            await wait_aim(pg);await ev(pg,AIM%(0,0));await pull(pg,W,H,.85);await pg.mouse.up();await run_until(pg,"__d.st.state!=='snap'&&__d.st.state!=='moving'",1500,10)
        await wait_aim(pg)
        await ev(pg,"(()=>{for(const m of __d.marbles)if(!m.out){m.out=true;m.owner=0}__d.settle()})()")   # every marble gone: the game is over
        n=await run_until(pg,"__d.sheet==='over'",900,10);t.check('second game ends',n>0)
        await pg.click('#overSwap');await step(pg,5)
        t.check('switch mode from the end card: solo game',await ev(pg,"__d.mode")==1 and await ev(pg,"__d.st.state")=='aim' and await ev(pg,"getComputedStyle(document.getElementById('p1')).display")=='none')
        # a deliberate miss first: wide of the ring, so nothing is knocked out and the shooter is not left in the ring
        await wait_aim(pg);await ev(pg,"__d.yaw=Math.PI+.5;0");await pull(pg,W,H,.6);await pg.mouse.up();await run_until(pg,"__d.st.state==='wait'",900,5);await step(pg,20)
        ts=await ev(pg,"document.getElementById('toastT').textContent");t.check('solo: a miss is announced',ts=='Nothing out',ts)
        seen,turns,info=await play(pg,t,W,H,'solo',[.8,.95,.6,1,.74,.88],rnd);turns+=1
        t.check('solo: end card and best score stored',info['t']=='Ring cleared' and await ev(pg,"__d.store.d.best")==turns,f"{info['p']} best={await ev(pg,'__d.store.d.best')}")
        t.check('solo: shoot-again and stuck-in-ring outcomes seen',any('in the ring' in s for s in seen) and any('shoot again' in s for s in seen),'')
        await pg.click('#again');await step(pg,30)
        t.check('play again: solo HUD shows the stored best',('best %d'%turns) in await ev(pg,"document.getElementById('p0').innerText"),await ev(pg,"document.getElementById('p0').innerText.replace(/\\s+/g,' ')"))
        msgs=quiet(pg.msgs);t.check('no console errors, warnings or page errors in three games',not msgs,str(msgs[:6]))
        await pg.b.close()
    print('q_games: ALL PASS (%d checks)'%t.n if t.ok else 'q_games: %d FAILED'%t.f);sys.exit(0 if t.ok else 1)
asyncio.run(main())
