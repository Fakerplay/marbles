# The street-game modes (Dec 2026): Gabbi, Dhoos, Maar, Lag. Two players on one device, virtual clock.
# Usage: MARBLES_URL=... python3 tools/qa/q_modes.py
from qa_common import *

PUT="""((i,x,y)=>{const m=__d.marbles[i];m.x=m.px=x;m.y=m.py=y;m.z=m.r;m.vx=m.vy=m.vz=0;__d.syncMesh(m)})(%d,%f,%f)"""
async def start(pg,m):
    await ev(pg,f"__d.setVariant('{m}');document.getElementById('startTwo').click()");await step(pg,5)
    await run_until(pg,"__d.st.state==='aim'&&__d.handA>=1||__d.st.state==='pick'",3000,10);await ev(pg,"__d.steady=true")
async def shoot(pg,W,H,power,yaw):
    await ev(pg,f"__d.yaw={yaw}");await pull(pg,W,H,power);await ev(pg,f"__d.cock={power};__d.yaw={yaw}");await pg.mouse.up()
async def rest(pg):
    await run_until(pg,"__d.st.state==='moving'",400,5)
    return await run_until(pg,"__d.st.state!=='moving'&&__d.st.state!=='snap'",4000,10)
async def settled(pg):
    await step(pg,150)   # past every pending turn change (they wait up to 1.8 s)
    return await run_until(pg,"(__d.st.state==='aim'&&__d.handA>=1)||__d.st.state==='pick'||__d.sheet==='over'",3000,10)
AWAY="""(()=>{for(const m of __d.marbles){if(m.out)continue;m.x=m.px=-600+Math.random()*80;m.y=m.py=-600-Math.random()*80;m.vx=m.vy=0;__d.syncMesh(m)}})()"""

async def main():
    t=T();errs=[]
    async with async_playwright() as p:
        W,H=1280,720
        pg=await open_page(p,W,H,query='?intro');pg.on('pageerror',lambda e:errs.append(str(e)))
        await ev(pg,"try{localStorage.clear()}catch(e){}");await fast(pg);await ev(pg,"__d.post=false")

        # ---- the start card offers the five games
        n=await ev(pg,"[...document.querySelectorAll('#modeSeg button')].map(b=>b.textContent)")
        t.check('the start card offers Ring, Gabbi, Dhoos, Maar and Lag',n==['Ring','Gabbi','Dhoos','Maar','Lag'],str(n))
        await ev(pg,"__d.setVariant('gabbi')");s=await ev(pg,"({solo:document.getElementById('startSolo').hidden,online:document.getElementById('startOnline').parentElement.hidden,play:document.getElementById('startTwo').textContent,p:document.getElementById('stP').textContent})")
        t.check('a street game is for two players: solo is hidden, online rooms are offered',s['solo'] and not s['online'] and s['play']=='Play',str(s))

        # ---- the pit catches a slow marble and lets a fast one roll across
        await start(pg,'gabbi');await ev(pg,AWAY)
        pw=await ev(pg,"(()=>{let best=null;for(let p=.3;p<.9;p+=.005){const r=__d.predictRest(__d.aimO.x,__d.aimO.y,Math.PI,p,{});if(Math.hypot(r.x,r.y)<15){best=p;break}}return best})()")
        await shoot(pg,W,H,pw or .5,'Math.PI');await rest(pg);s1=await ev(pg,"({x:__d.striker.x,y:__d.striker.y,inPit:__d.inPit(__d.striker)})")
        t.check('the pit: a roll that reaches it slowly drops in and stays',s1['inPit'],f'power {pw} {s1}')
        await start(pg,'gabbi');await ev(pg,AWAY)
        await shoot(pg,W,H,.95,'Math.PI');await rest(pg);s2=await ev(pg,"({y:__d.striker.y,inPit:__d.inPit(__d.striker)})")
        t.check('the pit: a hard shot rolls straight across it',not s2['inPit'] and s2['y']<-60,str(s2))

        # ---- Gabbi rules (positions set, then the table is judged as it would be after a shot)
        await start(pg,'gabbi');c=await ev(pg,"__d.cur")
        opp=await ev(pg,"__d.marbles.findIndex(m=>m.team===1-__d.cur)");own=await ev(pg,"__d.marbles.findIndex(m=>m.team===__d.cur)")
        r=await ev(pg,"({teams:__d.marbles.map(m=>m.team),near:Math.min(...__d.marbles.map(m=>Math.hypot(m.x,m.y))),gap:Math.min(...__d.marbles.flatMap((a,i)=>__d.marbles.slice(i+1).map(b=>Math.hypot(a.x-b.x,a.y-b.y))))})")
        t.check('Gabbi: five marbles of each colour around the pit, clear of it and of each other',r['teams'].count(0)==5 and r['teams'].count(1)==5 and r['near']>100 and r['gap']>60,str(r))
        await ev(pg,PUT%(opp,0,0));await ev(pg,"__d.striker.x=__d.striker.px=0;__d.striker.y=__d.striker.py=500;__d.settle()");await settled(pg)
        r=await ev(pg,f"({{sunk:__d.marbles[{opp}].sunk,score:__d.players[{c}].score,cur:__d.cur,toast:document.getElementById('toastT').textContent}})")
        t.check("Gabbi: your friend's marble in the pit is yours and you shoot again",r['sunk'] and r['score']==1 and r['cur']==c and 'In the pit' in r['toast'],str(r))
        await ev(pg,PUT%(own,0,0));await ev(pg,"__d.striker.x=__d.striker.px=0;__d.striker.y=__d.striker.py=500;__d.settle()");await settled(pg)
        r=await ev(pg,f"({{out:__d.marbles[{own}].out,d:Math.hypot(__d.marbles[{own}].x,__d.marbles[{own}].y),score:__d.players[{c}].score,cur:__d.cur}})")
        t.check('Gabbi: your own marble in the pit comes straight back out and the turn passes',not r['out'] and r['d']>100 and r['score']==1 and r['cur']!=c,str(r))
        # the other player's shooter falls in: one they sank comes back out
        c2=await ev(pg,"__d.cur");opp2=await ev(pg,"__d.marbles.findIndex(m=>!m.out&&m.team===1-__d.cur)")
        await ev(pg,PUT%(opp2,0,0));await ev(pg,"__d.striker.x=__d.striker.px=0;__d.striker.y=__d.striker.py=500;__d.settle()");await settled(pg)
        s0=await ev(pg,f"__d.players[{c2}].score")
        await ev(pg,"__d.striker.x=__d.striker.px=0;__d.striker.y=__d.striker.py=0;__d.settle()");await settled(pg)
        r=await ev(pg,f"({{score:__d.players[{c2}].score,cur:__d.cur,back:!__d.marbles[{opp2}].out,toast:document.getElementById('toastT').textContent}})")
        t.check('Gabbi: a shooter that falls into the pit gives back one marble its player sank, and the turn passes',s0==1 and r['score']==0 and r['back'] and r['cur']!=c2,str(r))
        # win: the last of the friend's marbles
        await start(pg,'gabbi');c=await ev(pg,"__d.cur")
        await ev(pg,"(()=>{const c=__d.cur,ms=__d.marbles.filter(m=>m.team===1-c);ms.slice(1).forEach((m,k)=>{m.out=true;m.sunk=true;m.owner=c;__d.captured.push(m)});__d.players[c].score=4;__d.players[c].shown=4})()")
        last=await ev(pg,"__d.marbles.findIndex(m=>!m.out&&m.team===1-__d.cur)");await ev(pg,PUT%(last,0,0));await ev(pg,"__d.striker.x=__d.striker.px=0;__d.striker.y=__d.striker.py=500;__d.settle()")
        await run_until(pg,"__d.sheet==='over'",3000,10)
        r=await ev(pg,"({t:document.getElementById('ovT').textContent,p:document.getElementById('ovP').textContent})")
        t.check('Gabbi: sinking all five of your friend’s marbles wins',r['t'].endswith('wins') and r['p'].startswith('5 sunk'),str(r))

        # ---- Maar: hit the other shooter for a point and shoot again; first to five
        await start(pg,'maar');c=await ev(pg,"__d.cur")
        await ev(pg,"__d.idleB.x=__d.idleB.px=0;__d.idleB.y=__d.idleB.py=400;__d.syncMesh(__d.idleB)")
        await shoot(pg,W,H,.6,'Math.PI');await rest(pg);await settled(pg)
        r=await ev(pg,f"({{score:__d.players[{c}].score,cur:__d.cur,hit:__d.modeShot.hitIdle}})")
        t.check('Maar: hitting your friend’s shooter scores a point and you shoot again',r['hit'] and r['score']==1 and r['cur']==c,str(r))
        await ev(pg,"__d.idleB.x=__d.idleB.px=500;__d.idleB.y=__d.idleB.py=-300;__d.syncMesh(__d.idleB)")
        await shoot(pg,W,H,.4,'Math.PI');await rest(pg);await settled(pg)
        r=await ev(pg,f"({{score:__d.players[{c}].score,cur:__d.cur}})");t.check('Maar: a miss passes the turn',r['score']==1 and r['cur']!=c,str(r))
        await ev(pg,f"__d.players[__d.cur].score=4");await ev(pg,"(()=>{const s=__d.striker;__d.idleB.x=__d.idleB.px=s.x;__d.idleB.y=__d.idleB.py=s.y-140;__d.syncMesh(__d.idleB)})()")
        await shoot(pg,W,H,.45,'Math.atan2(__d.idleB.x-__d.striker.x,__d.idleB.y-__d.striker.y)');await rest(pg);await run_until(pg,"__d.sheet==='over'",3000,10)
        r=await ev(pg,"({t:document.getElementById('ovT').textContent,p:document.getElementById('ovP').textContent})")
        t.check('Maar: the fifth hit wins',r['t'].endswith('wins') and r['p'].startswith('5 hits'),str(r))

        # ---- Lag: two shots a round, nearer the pit wins; the second shooter can knock the first away
        await start(pg,'lag');f=await ev(pg,"__d.cur")
        await shoot(pg,W,H,.5,'Math.PI');await rest(pg);await settled(pg)
        r=await ev(pg,"({cur:__d.cur,idle:!!__d.idleB,shot:__d.mst.shot})")
        t.check('Lag: after the first shot the other player shoots, with the first shooter lying on the ground',r['cur']!=f and r['idle'] and r['shot']==1,str(r))
        p0=await ev(pg,f"__d.players[{f}].pos");d0=(p0['x']**2+p0['y']**2)**.5
        await shoot(pg,W,H,.98,'Math.PI+0.5');await rest(pg);await settled(pg)
        r=await ev(pg,"({sc:__d.players.map(p=>p.score),toast:document.getElementById('toastT').textContent,first:__d.mst.first,cur:__d.cur})")
        t.check('Lag: the nearer shooter wins the round; the next round starts with the other player',r['sc'][f]==1 and sum(r['sc'])==1 and r['first']!=f and r['cur']!=f,f'first lay {d0:.0f} mm away {r}')

        # ---- Dhoos: the pot, the pick, the hit
        await start(pg,'dhoos')
        r=await ev(pg,"({st:__d.st.state,ground:__d.marbles.filter(m=>!m.out).length,fell:__d.captured.filter(m=>m.sunk).length,bank:__d.mst.bank,prompt:document.getElementById('target').textContent})")
        t.check('Dhoos: three each go into the pot, it lands by the pit, and the other player is asked to pick',r['st']=='pick' and r['ground']+r['fell']==6 and sum(r['bank'])+r['ground']==18 and 'tap the marble' in r['prompt'],str(r))
        c=await ev(pg,"__d.cur");tg=await ev(pg,"__d.marbles.findIndex(m=>!m.out)")
        await ev(pg,AWAY);await ev(pg,PUT%(tg,0,300));await ev(pg,f"__d.setTarget(__d.marbles[{tg}])");await run_until(pg,"__d.st.state==='aim'&&__d.handA>=1",2000,10)
        b0=await ev(pg,f"__d.mst.bank[{c}]");gnd=await ev(pg,"__d.marbles.filter(m=>!m.out).length");await shoot(pg,W,H,.6,'Math.PI');await rest(pg);await step(pg,60)
        r=await ev(pg,f"({{bank:__d.mst.bank,first:__d.marbles.indexOf(__d.modeShot.first),toast:document.getElementById('toastT').textContent}})")
        t.check('Dhoos: hit the picked marble first and everything left in the pot is yours',r['first']==tg and r['bank'][c]==b0+gnd and 'pot is yours' in r['toast'],f'{b0}+{gnd} {r}')
        await run_until(pg,"__d.st.state==='pick'",3000,10);c=await ev(pg,"__d.cur")
        tg=await ev(pg,"__d.marbles.findIndex(m=>!m.out)");other=await ev(pg,f"__d.marbles.findIndex((m,i)=>!m.out&&i!=={tg})")
        await ev(pg,AWAY);await ev(pg,PUT%(tg,300,-200));await ev(pg,PUT%(other,0,300));await ev(pg,f"__d.setTarget(__d.marbles[{tg}])");await run_until(pg,"__d.st.state==='aim'&&__d.handA>=1",2000,10)
        await shoot(pg,W,H,.6,'Math.PI');await rest(pg);await run_until(pg,"__d.st.state==='pick'",3000,10)
        r=await ev(pg,"({st:__d.st.state,cur:__d.cur,toast:document.getElementById('toastT').textContent})")
        t.check('Dhoos: hitting the wrong marble passes the shot, and a new target is picked',r['st']=='pick' and r['cur']!=c and 'Wrong marble' in r['toast'],str(r))
        # a tap picks the marble under the finger
        await fast(pg,False);await step(pg,2)
        xy=await ev(pg,f"(()=>{{const m=__d.marbles[{tg}],v=m.mesh.position.clone().project(__d.camera);return[(v.x+1)/2*innerWidth,(1-v.y)/2*innerHeight]}})()")
        await pg.mouse.click(xy[0],xy[1]);await step(pg,3);await fast(pg)
        r=await ev(pg,f"__d.mst.target===__d.marbles[{tg}]")
        t.check('Dhoos: tapping a marble on screen picks it',r,str(xy))

        # ---- the ring game is unchanged
        await start(pg,'ring');r=await ev(pg,"({n:__d.marbles.length,ring:__d.idleB===null})")
        t.check('back to Ring: 13 marbles and no second shooter on the ground',r['n']==13 and r['ring'],str(r))
        t.check('no page errors',not errs,str(errs[:3]))
        await pg.close()
    print('q_modes: ALL PASS' if t.ok else f'q_modes: {t.f} FAILED of {t.n}')
    sys.exit(0 if t.ok else 1)
asyncio.run(main())
