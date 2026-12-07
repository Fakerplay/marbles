# Fun layers (owner's request, Dec 2026): powers, trick-shot bonuses, the gold marble, emotes and the marble jar.
# Virtual clock, local games. Usage: MARBLES_URL=... python3 tools/qa/q_fun.py
from qa_common import *

# a clear lane: every marble but the ones named moves to the left of the ring
ASIDE="""((keep)=>{const ms=__d.marbles.filter((m,i)=>!m.out&&!keep.includes(i));let i=0;
 for(const x of[-185,-150,-115])for(const y of[-100,-55,-10,35,80]){const m=ms[i++];if(!m)break;m.x=m.px=x;m.y=m.py=y;m.z=m.r;m.vx=m.vy=m.vz=0;__d.syncMesh(m)}return i})(%s)"""
PUT="""((i,x,y)=>{const m=__d.marbles[i];m.x=m.px=x;m.y=m.py=y;m.z=m.r;m.vx=m.vy=m.vz=0;__d.syncMesh(m)})(%d,%f,%f)"""
GIVE="""((id)=>{const p=__d.players[__d.cur];p.pw=[id];return p.pw})(%d)"""

async def shoot(pg,W,H,power,yaw):
    await ev(pg,f"__d.yaw={yaw}");await pull(pg,W,H,power);await ev(pg,f"__d.cock={power};__d.yaw={yaw}");await pg.mouse.up()
async def rest(pg):
    return await run_until(pg,"__d.st.state==='wait'||__d.st.state==='aim'&&__d.handA>=1||__d.st.state==='over'",4000,10)
async def fresh(pg,mode='#startTwo'):
    await ev(pg,"document.getElementById('newBtn').click()");await step(pg,3);await wait_aim(pg);await ev(pg,"__d.steady=true")

async def main():
    t=T();errs=[]
    async with async_playwright() as p:
        W,H=1280,720
        pg=await open_page(p,W,H,query='?intro');pg.on('pageerror',lambda e:errs.append(str(e)))
        await ev(pg,"try{localStorage.clear()}catch(e){}");await fast(pg);await ev(pg,"__d.post=false")
        await pg.click('#startTwo');await step(pg,5);await wait_aim(pg);await ev(pg,"__d.steady=true")

        # ---- the extras of a game
        x=await ev(pg,"(()=>{const X=__d.X,ms=__d.marbles,d=i=>Math.hypot(ms[i].x,ms[i].y);return{X,gold:ms[X.sp].style.name,nearest:ms.every((m,i)=>d(X.sp)<=d(i)),chips:[...document.querySelectorAll('.pl .pw')].map(e=>e.querySelectorAll('.pi').length)}})()")
        t.check('each player starts with one power, shown by the score',all(len(a)==1 for a in x['X']['pw']) and x['chips']==[1,1],str(x))
        t.check('the gold marble (Sona) is the one nearest the centre',x['gold']=='Sona' and x['nearest'],str(x))

        # ---- the ring rule for two players (Dec 2026): a cross of 13, six of each colour, the gold one in the middle
        r=await ev(pg,"(()=>{const t=__d.marbles.map((m,i)=>__d.teamOf(i));return{t,gold:__d.X.sp,min:Math.min(...__d.marbles.flatMap((a,i)=>__d.marbles.slice(i+1).map(b=>Math.hypot(a.x-b.x,a.y-b.y)))),far:Math.max(...__d.marbles.map(m=>Math.hypot(m.x,m.y)))}})()")
        t.check('two players: six marbles of each colour and the gold one at the centre, spread as a cross (at least 45 mm apart, all inside the ring)',
                r['t'].count(0)==6 and r['t'].count(1)==6 and r['t'][r['gold']]==-1 and r['gold']==0 and r['min']>45 and r['far']<200,str(r))
        await fresh(pg);own=await ev(pg,"__d.marbles.findIndex((m,i)=>__d.teamOf(i)===__d.cur)");c0=await ev(pg,"__d.cur")
        await ev(pg,ASIDE%f'[{own}]');await ev(pg,PUT%(own,0,-190));await shoot(pg,W,H,1,'Math.PI');await rest(pg);await run_until(pg,"__d.st.state==='aim'&&__d.handA>=1",3000,10)
        r=await ev(pg,f"({{out:__d.marbles[{own}].out,inRing:Math.hypot(__d.marbles[{own}].x,__d.marbles[{own}].y)<220,score:__d.players[{c0}].score,cur:__d.cur}})")
        t.check('your own colour knocked out goes straight back into the ring, scores nothing, and the turn passes',not r['out'] and r['inRing'] and r['score']==0 and r['cur']!=c0,str(r))
        await fresh(pg)

        # ---- the power bar arms and disarms
        await ev(pg,GIVE%2);await step(pg,2)
        b=await ev(pg,"(()=>{const b=document.querySelector('#pwBar');return{hidden:b.hidden,txt:b.innerText}})()")
        t.check('the power bar shows the pouch on your turn',not b['hidden'] and 'Lattu' in b['txt'],str(b))
        await pg.click('#pwBar button');a1=await ev(pg,"__d.armed");await pg.click('#pwBar button');a2=await ev(pg,"__d.armed");await pg.click('#pwBar button');a3=await ev(pg,"__d.armed")
        t.check('Lattu: tap for left, again for right, again for off',(a1,a2,a3)==(2,5,0),f'{a1} {a2} {a3}')

        # ---- curve: the same shot down an empty lane, with and without the power
        async def lane(code):
            await fresh(pg);await ev(pg,ASIDE%'[]')
            if code:await ev(pg,GIVE%(2 if code in(2,5) else code));await step(pg,2);await ev(pg,f"__d.arm({2 if code in(2,5) else code})")
            if code==5:await ev(pg,"__d.arm(2)")
            await shoot(pg,W,H,.42,'Math.PI');await rest(pg);return await ev(pg,"({x:__d.striker.x,y:__d.striker.y,pw:__d.players[0].pw.length})")
        s0=await lane(0);sl=await lane(2);sr=await lane(5)
        t.check('Lattu bends the shot: left and right land on opposite sides of the straight shot, 30 to 140 mm off',
                abs(s0['x'])<2 and sl['x']*sr['x']<0 and 30<abs(sl['x'])<140 and 30<abs(sr['x'])<140,f'straight {s0} left {sl} right {sr}')
        t.check('a power is spent when the shot leaves',sl['pw']==0,str(sl))

        # ---- steel: heavy and slower; it is the shooter's mass that changes
        await fresh(pg);await ev(pg,ASIDE%'[]');await ev(pg,GIVE%1);await step(pg,2);await ev(pg,"__d.arm(1)")
        look=await ev(pg,"__d.striker.mesh.material&&__d.striker.mesh.material.metalness")
        await shoot(pg,W,H,.42,'Math.PI');await step(pg,6);m=await ev(pg,"({m:__d.striker.m,v:Math.hypot(__d.striker.vx,__d.striker.vy)})")
        t.check('Chharra: the armed shooter turns to steel, three times as heavy in flight',look==1 and abs(m['m']-15**3*3.1)<1e-6,f'metal {look} {m}')
        await rest(pg);s1=await ev(pg,"({y:__d.striker.y})")
        t.check('Chharra: the same pull travels less far than an ordinary shot',s1['y']>s0['y']+60,f'steel {s1} plain {s0}')

        # ---- cracker: a marble near the first hit flies off
        await fresh(pg);await ev(pg,ASIDE%'[2,4]');await ev(pg,PUT%(2,0,60));await ev(pg,PUT%(4,90,60))
        await ev(pg,GIVE%4);await step(pg,2);await ev(pg,"__d.arm(4)");await shoot(pg,W,H,.7,'Math.PI');await rest(pg)
        c=await ev(pg,"({boom:!!((__d.pwr||__d.lastPwr)&&(__d.pwr||__d.lastPwr).boom),m1:Math.hypot(__d.marbles[4].x-90,__d.marbles[4].y-60)})")
        t.check('Phataka: at the first hit it bursts and throws a marble 90 mm away well clear',c['boom'] and c['m1']>40,str(c))

        # ---- clay: after a hit it digs in outside the ring, so it stops nearer than the same shot without clay
        async def clay(on):
            await fresh(pg);await ev(pg,ASIDE%'[0]');await ev(pg,PUT%(0,0,0))
            if on:await ev(pg,GIVE%3);await step(pg,2);await ev(pg,"__d.arm(3)")
            await shoot(pg,W,H,.9,'Math.PI');await rest(pg);dug=await ev(pg,"!!((__d.pwr||__d.lastPwr)&&(__d.pwr||__d.lastPwr).dug)")
            return dug,await ev(pg,"Math.hypot(__d.striker.x,__d.striker.y)")
        d0,r0=await clay(False);d1,r1=await clay(True)
        t.check('Mitti: it digs in after its hit and stops much nearer the ring',d1 and r1<r0-150,f'plain {r0:.0f} mm, clay {r1:.0f} mm, dug {d1}')

        # ---- trick shot: a carom (a marble knocked out by another marble) scores a bonus point
        await fresh(pg);await ev(pg,ASIDE%'[2,4]');await ev(pg,PUT%(2,0,-150));await ev(pg,PUT%(4,0,-185))   # (2 and 4 are player 2's colour)
        sc0=await ev(pg,"__d.players[__d.cur].score");await shoot(pg,W,H,1,'Math.PI');await rest(pg);await run_until(pg,"__d.marbles[4].out||__d.st.state==='aim'&&__d.handA>=1",600,5)
        r=await ev(pg,"({out:[__d.marbles[2].out,__d.marbles[4].out],touched:__d.marbles.map((m,i)=>__d.shotTouch.has(m)?i:-1).filter(i=>i>=0),score:__d.players[0].score,bonus:__d.players[0].bonus,pop:document.querySelector('#pop').innerText})")
        t.check('carom: a marble knocked out by another marble (never touched by the shooter) scores one bonus point',r['out'][1] and 4 not in r['touched'] and r['bonus']>=1 and 'Carom' in r['pop'],str(r))

        # ---- the gold marble wins a power
        await fresh(pg);g=await ev(pg,"__d.X.sp");await ev(pg,ASIDE%f'[{g}]');await ev(pg,PUT%(g,0,180));await ev(pg,"__d.players[__d.cur].pw=[]")
        await shoot(pg,W,H,.95,'Math.PI');await rest(pg);await step(pg,90)
        r=await ev(pg,f"({{out:__d.marbles[{g}].out,pw:__d.players[0].pw,toast:document.getElementById('toastT').textContent}})")
        t.check('the gold marble: knock it out and a power goes into your pouch',len(r['pw'])==1 and 'Gold marble' in r['toast'],str(r))

        # ---- emotes
        await pg.click('#emoBtn');await step(pg,2);n=await ev(pg,"document.querySelectorAll('#emoTray button').length")
        await pg.click('#emoTray button[data-e="8"]');await step(pg,2)
        e=await ev(pg,"(()=>{const d=document.querySelector('.pl .emo');return d&&{t:d.textContent,f:getComputedStyle(d).fontFamily,w:getComputedStyle(d).fontWeight}})()")
        t.check('emotes: ten in the tray; a shout shows over the chip in Inter at 500',n==10 and e and e['t']=='Shabaash!' and 'Inter' in e['f'] and e['w'] in('400','500'),f'{n} {e}')
        await step(pg,200);gone=await ev(pg,"document.querySelectorAll('.pl .emo').length")
        t.check('emotes: the bubble goes away by itself',gone==0,str(gone))

        # ---- the jar: a finished game keeps up to three won marbles; choose one as the shooter
        await fresh(pg);await ev(pg,"(()=>{const c=__d.cur;__d.marbles.slice(1).forEach(m=>{m.out=true;m.owner=c;m.shrink=0;m.mesh.visible=false;__d.captured.push(m)});__d.players[c].score=12;__d.players[c].shown=12})()")
        await ev(pg,PUT%(0,0,0));await shoot(pg,W,H,.95,'Math.PI');await run_until(pg,"__d.sheet==='over'",3000,10)
        j=await ev(pg,"({jar:JSON.parse(localStorage.getItem('marbles.v1')||'{}').jar,line:document.getElementById('ovJar').innerText,dots:document.querySelectorAll('#ovJar i').length})")
        nj=sum((j['jar'] or {}).values())
        t.check('the jar: the end card shows the marbles kept, and they are saved',1<=j['dots']<=3 and nj==j['dots'],str(j))
        await pg.click('#ovJar');await step(pg,2)   # the jar opens from the end card
        k=await ev(pg,"[...document.querySelectorAll('#jarG button')].map(b=>+b.dataset.k)")
        pick=[x for x in k if x<40][0] if any(x<40 for x in k) else 41
        await pg.click(f'#jarG button[data-k="{pick}"]');await step(pg,2)
        r=await ev(pg,f"({{saved:JSON.parse(localStorage.getItem('marbles.v1')).shooter,mine:__d.keyOf(__d.players[0].col)}})")
        t.check('the jar: tapping a marble makes it your shooter',r['saved']==pick,f'{pick} {r}')
        await pg.click('#jarOk');await step(pg,2);await pg.click('#again');await step(pg,5);await wait_aim(pg)
        r=await ev(pg,"__d.keyOf(__d.players[0].col)")
        t.check('the jar: the next game is played with the chosen shooter',r==pick,f'{pick} {r}')
        t.check('no page errors',not errs,str(errs[:3]))
        await pg.close()
    print('q_fun: ALL PASS' if t.ok else f'q_fun: {t.f} FAILED of {t.n}')
    sys.exit(0 if t.ok else 1)
asyncio.run(main())
