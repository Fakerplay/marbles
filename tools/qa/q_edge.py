# Seams and edge cases on the virtual clock: prediction and determinism inside the real game, new game at awkward moments,
# pause, cancel paths, keyboard, multi-touch, resize, hidden tab, safety nets, signals feeding sound and effects, leaks.
from qa_common import *
import re
from q_timing import TOOLS as STEP_TOOLS   # __table(launch): the shot in a private copy of the physics, one step at a time; __k(): how many steps the game has run
# The release is one bundle and ships no loose physics.js. The replay below wants its own private copy of the physics module, so the
# test answers that one request (physics.js?replay=...) with the repository's src/physics.js. Nothing in the build changes.
PHYS_SRC=os.path.join(ROOT,'src','physics.js')
async def serve_physics(pg):
    async def h(route):await route.fulfill(status=200,content_type='text/javascript',body=open(PHYS_SRC,encoding='utf8').read())
    await pg.route(re.compile(r'/physics\.js\?replay='),h)
RACK="(()=>{window.__rack=__d.marbles.map(m=>[m.x,m.y,m.out]);return __rack.length})()"
REPLAY=r"""(async()=>{const P=await import('./physics.js?replay='+Math.random());P.hooks.inGrass=__d.hooks.inGrass;
 const ms=__rack.filter(m=>!m[2]).map(m=>P.body(m[0],m[1],P.MR,'m')),s=P.body(%s,P.SR,'s'),bs=[...ms,s];
 P.launchShot(s,%s,%s,%s);let n=0;while(P.moving(bs)&&n<3000){P.stepFrame(bs,1/60);n++}
 const live=__d.marbles.filter((m,i)=>!__rack[i][2]);let same=live.length===ms.length,worst=0;
 live.forEach((m,i)=>{const d=Math.hypot(m.x-ms[i].x,m.y-ms[i].y);worst=Math.max(worst,d);if(m.x!==ms[i].x||m.y!==ms[i].y)same=false});
 const ds=Math.hypot(__d.striker.x-s.x,__d.striker.y-s.y);if(ds!==0)same=false;return{same,worst:Math.max(worst,ds),frames:n}})()"""
async def launch_info(pg):
    return await ev(pg,"({x:__d.aimO.x,y:__d.aimO.y,yaw:__d.yaw,c:__d.cock})")
async def replay(pg,li):
    return await ev(pg,REPLAY%(f"{li['x']!r},{li['y']!r}",f"{li['x']!r},{li['y']!r}",repr(li['yaw']),repr(li['c'])))
async def settled(pg,maxf=1500):
    return await run_until(pg,"__d.st.state!=='snap'&&__d.st.state!=='moving'",maxf,4)
async def newgame(pg,mode=None):
    await pg.keyboard.press('p')
    if mode is None:await pg.click('#newBtn')
    else:await pg.click('#gameModes');await step(pg,3);await pg.click('#startSolo' if mode==1 else '#startTwo')   # modes are chosen on the start card now
    await step(pg,3)
async def main():
    t=T()
    async with async_playwright() as p:
        W,H=1280,720
        pg=await open_page(p,W,H);await serve_physics(pg);await ev(pg,"try{localStorage.clear()}catch(e){}");await fast(pg);await ev(pg,"__d.post=false")
        # the shaky hand (harder game) sways the aim at release; these checks are about exact determinism, so the sway is off here.
        # The sway itself is checked by tools/qa/q_hard.py.
        await ev(pg,"__d.steady=true")
        await pg.mouse.click(5,5);await step(pg,90)   # a gesture so audio is running for the whole session
        t.check('audio is running (so every sound path below really executes)',await ev(pg,"__d.sfx.running()"))

        # ---------- prediction inside the game: wiggle the aim and the pull for a second (a prediction every frame), then shoot
        await ev(pg,RACK);await ev(pg,AIM%(0,0));y0=H*.3;n0=await ev(pg,"__d.pred.n")   # (the harder game draws no prediction: the count must stay where it is)
        await pg.mouse.move(W/2,y0);await pg.mouse.down()
        for i in range(60):
            await pg.mouse.move(W/2+((i*37)%90-45),y0+H*.3*(.1+.85*((i*7)%10)/10));await step(pg,1)
        await ev(pg,AIM%(0,0));await pg.mouse.move(W/2+3,y0+H*.3*.9);await step(pg,2)
        li=await launch_info(pg);pr=await ev(pg,"({n:__d.pred.n,ring:__d.rest.visible})");await pg.mouse.up()
        n=await settled(pg);r=await replay(pg,li)
        t.check('harder game: no landing prediction is computed or drawn while aiming',pr['n']-n0==0 and not pr['ring'],f"{pr['n']-n0} predictions, ring {pr['ring']}")
        t.check('real shot after those predictions ends exactly as the same shot replayed in a fresh copy of the physics',n>0 and r['same'],str(r))
        await step(pg,60)
        # ---------- an unobstructed shot stops exactly on the landing ring
        await newgame(pg);await wait_aim(pg);await ev(pg,"__d.yaw=Math.PI+.62");await pull(pg,W,H,.8)
        pr=await ev(pg,"Object.assign((()=>{const o={},r=__d.predictRest(__d.aimO.x,__d.aimO.y,__d.yaw,__d.cock,o);return{x:r.x,y:r.y}})(),{vis:__d.rest.visible,dots:__d.dots.filter(d=>d.visible).length})");await pg.mouse.up();n=await settled(pg)
        s=await ev(pg,"({x:__d.striker.x,y:__d.striker.y})")
        t.check('a shot that hits nothing stops exactly where predictRest says (the landing ring itself is no longer drawn; the guide is at most 9 dots)',n>0 and s['x']==pr['x'] and s['y']==pr['y'] and not pr['vis'] and 0<pr['dots']<=9,f"pred {pr} actual {s}")
        await step(pg,90)
        # ---------- pause, hidden tab and a resize in mid-flight do not change the outcome
        await newgame(pg);await wait_aim(pg);await ev(pg,RACK);await ev(pg,AIM%(1,.004));await pull(pg,W,H,1);li=await launch_info(pg);await pg.mouse.up()
        await run_until(pg,"__d.st.state==='moving'",60,1);await step(pg,14)
        await pg.keyboard.press('p');a=await ev(pg,"JSON.stringify([__d.striker.x,__d.striker.y,__d.striker.z,__d.st.shotT,__d.marbles.map(m=>[m.x,m.y,m.z]),__d.fx.parts.map(p=>p.life)])");await step(pg,120);b=await ev(pg,"JSON.stringify([__d.striker.x,__d.striker.y,__d.striker.z,__d.st.shotT,__d.marbles.map(m=>[m.x,m.y,m.z]),__d.fx.parts.map(p=>p.life)])")
        t.check('paused mid-flight: nothing moves for two seconds; the shot clock, every marble and the dust hold',a==b and await ev(pg,"__d.paused"),a[:120])
        await pg.keyboard.press('Escape');await step(pg,6)
        await ev(pg,"Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))")
        t0=await ev(pg,"__d.st.shotT");await ev(pg,"__step(1,8000)");await ev(pg,"Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'))");await step(pg,1);t1=await ev(pg,"__d.st.shotT")
        t.check('tab hidden for 8 s mid-flight: the game clock moves on by at most one clamped frame (0.1 s) and one normal frame',t1-t0<=.1+1/60+1e-6,f'{t1-t0:.3f} s')
        await pg.set_viewport_size({'width':700,'height':900});await step(pg,5);await pg.set_viewport_size({'width':W,'height':H});await step(pg,2)
        n=await settled(pg);r=await replay(pg,li)
        t.check('shot interrupted by pause, hidden tab and two resizes ends exactly as the uninterrupted replay',n>0 and r['same'],str(r))
        await step(pg,90)

        # ---------- new game at awkward moments
        await newgame(pg);await wait_aim(pg);await ev(pg,AIM%(0,0));await pull(pg,W,H,1);await pg.mouse.up();await run_until(pg,"__d.st.state==='moving'",60,1);await step(pg,22)
        mid=await ev(pg,"({st:__d.st.state,dust:__d.fx.parts.filter(p=>p.life>0).length,mv:__d.marbles.filter(m=>!m.asleep).length})")
        await newgame(pg);r=await ev(pg,INV)
        z=await ev(pg,"({dust:__d.fx.parts.filter(p=>p.life>0).length,n:__d.marbles.length,asleep:__d.marbles.every(m=>m.asleep&&m.vx===0),sc:__d.players.map(p=>p.score),shots:__d.shots,sx:__d.striker.x,sy:__d.striker.y,cur:__d.cur,trail:__d.fx.tn,snd:__d.snd.sp})")
        t.check('new game mid-shot (marbles flying, dust from the hit in the air): clean table',mid['st']=='moving' and mid['mv']>=1 and mid['dust']>0 and r['st']=='aim' and z['n']==13 and z['asleep'] and z['dust']==0 and z['sc']==[0,0] and z['shots']==0 and z['cur']==0 and z['trail']==0 and not r['bad'],f'mid {mid} after {z} {r["bad"]}')
        await step(pg,200);r=await ev(pg,INV)
        t.check('   and nothing from the abandoned shot fires later (no stale settle, no toast, still aiming)',r['st']=='aim' and r['out']==0 and r['cur']==0 and r['timers']==0 and r['toast']=='' and await ev(pg,"__d.shots")==0,str(r))
        await ev(pg,AIM%(0,0));await pull(pg,W,H,.9);await pg.mouse.up();n=await settled(pg);t.check('   the next shot plays normally',n>0 and not (await ev(pg,INV))['bad'])
        # between the shot ending and the result (state wait), and during capture flights
        await newgame(pg);await wait_aim(pg);await ev(pg,AIM%(0,0));await pull(pg,W,H,1);await pg.mouse.up();await run_until(pg,"__d.st.state==='wait'",1500,1)
        await newgame(pg);await step(pg,120);r=await ev(pg,INV);t.check('new game in the pause before the result: no stale result',r['st']=='aim' and r['out']==0 and r['cur']==0 and r['timers']==0,str(r))
        await ev(pg,"(()=>{const m=__d.marbles,r=m.map((b,i)=>i).filter(i=>__d.teamOf(i)!==__d.cur).slice(0,3);m[r[0]].x=300;m[r[1]].x=-300;m[r[2]].y=-320;r.forEach(i=>__d.calls.add(i));__d.striker.x=0;__d.striker.y=600;__d.settle()})()")   # three called rival marbles knocked out;await step(pg,25)
        fl=await ev(pg,"__d.flying");await newgame(pg);await step(pg,120);r=await ev(pg,INV)
        t.check('new game while captured marbles are flying to the chip',fl>0 and await ev(pg,"__d.flying")==0 and r['st']=='aim' and r['out']==0 and not r['bad'] and await ev(pg,"document.querySelectorAll('.tray i').length")==0,f'flying {fl} {r}')
        # mid-aim, with a pull in progress
        await wait_aim(pg);await pull(pg,W,H,.7);c=await ev(pg,"__d.cock");await pg.keyboard.press('p')
        g=await ev(pg,"({c:__d.cock,g:document.getElementById('gauge').classList.contains('show'),sheet:__d.sheet})");await pg.keyboard.press('Escape');await pg.mouse.up();await step(pg,30)
        t.check('menu opened mid-pull: pull dropped, gauge hidden, releasing afterwards does not shoot',c>.6 and g=={'c':0,'g':False,'sheet':'menu'} and await ev(pg,"__d.st.state")=='aim' and await ev(pg,"__d.shots")==0,str(g))
        await pull(pg,W,H,.7);await pg.keyboard.press('p');await pg.mouse.up();await pg.click('#gameModes');await step(pg,3);await pg.click('#startSolo');await step(pg,60)
        t.check('switch mode mid-pull: solo game, no shot fired',await ev(pg,"__d.mode")==1 and await ev(pg,"__d.st.state")=='aim' and await ev(pg,"__d.shots")==0 and await ev(pg,"__d.cock")==0)
        await newgame(pg,2);await wait_aim(pg)

        # ---------- the three ways to cancel a pull
        sh0=await ev(pg,"__d.shots")
        await pull(pg,W,H,.8);await pg.mouse.move(W/2,H*.3+1,steps=3);await step(pg,2);lab=await ev(pg,"document.querySelector('#gauge .gl').textContent");await pg.mouse.up();await step(pg,20)
        t.check('cancel 1: pull back up and let go',lab=='Let go to cancel' and await ev(pg,"__d.st.state")=='aim' and await ev(pg,"__d.cock")==0 and await ev(pg,"__d.shots")==sh0)
        await pull(pg,W,H,.8);await pg.keyboard.press('Escape');await step(pg,2);ts=await ev(pg,"document.getElementById('toastT').textContent");await pg.mouse.up();await step(pg,20)
        t.check('cancel 2: Esc',ts=='Shot cancelled' and await ev(pg,"__d.st.state")=='aim' and await ev(pg,"__d.cock")==0 and await ev(pg,"__d.shots")==sh0 and await ev(pg,"__d.sheet") is None)
        await ev(pg,"document.getElementById('toastT').textContent=''")
        await pull(pg,W,H,.8);await ev(pg,"document.getElementById('c').dispatchEvent(new PointerEvent('pointerdown',{pointerId:77,clientX:300,clientY:300,bubbles:true,pointerType:'touch'}))");await step(pg,2)
        ts=await ev(pg,"document.getElementById('toastT').textContent");c=await ev(pg,"__d.cock");await pg.mouse.up();await ev(pg,"document.getElementById('c').dispatchEvent(new PointerEvent('pointerup',{pointerId:77,clientX:300,clientY:300,bubbles:true,pointerType:'touch'}))");await step(pg,20)
        t.check('cancel 3: a second pointer goes down',ts=='Shot cancelled' and c==0 and await ev(pg,"__d.st.state")=='aim' and await ev(pg,"__d.shots")==sh0)

        # ---------- keyboard only
        y0=await ev(pg,"__d.yaw");await pg.keyboard.down('ArrowLeft');await step(pg,20);await pg.keyboard.up('ArrowLeft');y1=await ev(pg,"__d.yaw")
        await pg.keyboard.down('Shift');await pg.keyboard.down('ArrowRight');await step(pg,20);await pg.keyboard.up('ArrowRight');await pg.keyboard.up('Shift');y2=await ev(pg,"__d.yaw")
        t.check('arrows aim, Shift aims finely',y1>y0+.05 and 0<y1-y2<(y1-y0)*.6,f'{y0:.3f} {y1:.3f} {y2:.3f}')
        await pg.keyboard.down('Space');await step(pg,30);await pg.keyboard.down('Space');await pg.keyboard.down('Space');await step(pg,10);c=await ev(pg,"__d.cock")
        t.check('Space charges; key repeat does not restart the charge',.5<c<.65 and await ev(pg,"document.getElementById('pow').classList.contains('show')"),f'cock {c:.2f}')
        await pg.keyboard.press('Escape');await step(pg,2);c2=await ev(pg,"__d.cock");await pg.keyboard.up('Space');await step(pg,20)
        t.check('Esc cancels a keyboard charge; letting go afterwards does not shoot',c2==0 and await ev(pg,"__d.st.state")=='aim' and await ev(pg,"__d.shots")==sh0 and not await ev(pg,"document.getElementById('pow').classList.contains('show')"))
        await ev(pg,AIM%(0,0));await pg.keyboard.down('Enter');await step(pg,90);c=await ev(pg,"__d.cock");await pg.keyboard.up('Enter');await step(pg,8)
        t.check('Enter held past full power, released: shoots at 100 %',c==1 and await ev(pg,"__d.st.state") in('snap','moving') and await ev(pg,"__d.shots")==sh0+1)
        await pg.keyboard.press('m');m1=await ev(pg,"__d.sfx.isMuted()");await pg.keyboard.press('m');m2=await ev(pg,"__d.sfx.isMuted()")
        await pg.keyboard.press('Escape');s1=await ev(pg,"__d.sheet");await pg.keyboard.press('Escape');s2=await ev(pg,"__d.sheet")
        t.check('M mutes and unmutes; Esc opens the menu mid-shot and closes it',m1 and not m2 and s1=='menu' and s2 is None)
        n=await settled(pg);t.check('keyboard shot resolves',n>0);await step(pg,120)

        # ---------- signals that feed sound and effects
        await newgame(pg);await wait_aim(pg)
        await ev(pg,"(()=>{window.__ev={land:[],hit:[],wall:[],rest:0};const h=__d.hooks,o={land:h.land,hit:h.hit,wall:h.wall,rest:h.rest};h.land=(b,i,s)=>{__ev.land.push([i,s]);o.land(b,i,s)};h.hit=(a,b,v,x,y,z,s)=>{__ev.hit.push([v,s]);o.hit(a,b,v,x,y,z,s)};h.wall=(b,v)=>{__ev.wall.push(v);o.wall(b,v)};h.rest=b=>{__ev.rest++;o.rest(b)};window.__o=o})()")
        await pull(pg,W,H,.6);await step(pg,30);e0=await ev(pg,"JSON.stringify(__ev)");
        t.check('aiming with the guide showing for half a second fires no land, hit, wall or rest event',e0=='{"land":[],"hit":[],"wall":[],"rest":0}' and await ev(pg,"__d.fx.parts.filter(p=>p.life>0).length")==0,e0)
        await ev(pg,AIM%(0,0));await pg.mouse.move(W/2,H*.3+H*.3+5);await step(pg,2)
        await ev(pg,STEP_TOOLS);await ev(pg,"__table(%s)"%json.dumps(await launch_info(pg)));await pg.mouse.up()
        log=[];f=0
        while f<900:
            await step(pg,1);f+=1;r=await ev(pg,"({rsp:[...__d.marbles.filter(m=>!m.out),__d.striker].filter(b=>!b.asleep&&!b.air).reduce((a,b)=>a+Math.hypot(b.vx,b.vy),0),rsk:[...__d.marbles.filter(m=>!m.out),__d.striker].filter(b=>!b.asleep&&!b.air&&!b.grass).reduce((a,b)=>a+b.slip,0),st:__d.st.state,air:__d.striker.air,slip:__d.striker.slip,sp:__d.snd.sp,sk:__d.snd.sk,v:Math.hypot(__d.striker.vx,__d.striker.vy),k:__k(),x:__d.striker.x,y:__d.striker.y,tn:__d.fx.tn,parts:__d.fx.parts.filter(p=>p.life>0).length,mv:__d.marbles.filter(m=>!m.asleep).length})")
            if r['st']=='moving':log.append(r)
            elif log:break
        air=[r for r in log if r['air'] and r['mv']==0];roll=[r for r in log if r['rsp']>0];skid=[r for r in log if r['rsk']>0]
        t.check('rolling sound: silent while the shooter is in the air',len(air)>3 and all(r['sp']==0 and r['sk']==0 for r in air),f'{len(air)} airborne frames')
        t.check('rolling sound: on every frame it is fed exactly the summed speed of the marbles on the ground and the summed skid of those on dirt',len(roll)>30 and all(abs(r['sp']-r['rsp'])<1e-9 and abs(r['sk']-r['rsk'])<1e-9 for r in log),f'{len(roll)} frames with marbles rolling (peak {max(r["sp"] for r in log):.0f} mm/s summed), {len(skid)} with a marble skidding between bounces')
        t.check('   and goes quiet when everything stops',await ev(pg,"__d.snd.sp")==0 and await ev(pg,"__d.snd.sk")==0)
        e=await ev(pg,"__ev");t.check('full-power shot: land (with skid speed), hit (with slide speed) and rest events reached the game',len(e['land'])>=2 and e['land'][0][1]>1500 and len(e['hit'])>=1 and any(h[1]>0 for h in e['hit']) and e['rest']>=2,f"land {[[round(a) for a in l] for l in e['land'][:3]]} hits {len(e['hit'])} hardest {max(h[0] for h in e['hit']):.0f} rest {e['rest']}")
        t.check('   trail laid and dust raised',max(r['tn'] for r in log)>10 and max(r['parts'] for r in log)>3,f"trail {max(r['tn'] for r in log)} segments, {max(r['parts'] for r in log)} dust sprites")
        # a hard hit: no frame runs slow or fast. The table built before the shot knows the state after every physics step, so the number of
        # steps each frame ran is read from the game's own bodies. Frames here are 1/60 s: 8 steps each, 7 or 9 when the remainder carries.
        # (The first row of the log is the frame of the launch itself, which runs no step: differences start from it.)
        ks=[r['k'] for r in log];steps=[b-a for a,b in zip(ks,ks[1:])];lastf=max((i for i,n in enumerate(steps) if n>0),default=-1);fl=steps[:lastf]
        hard=max(h[0] for h in e['hit']) if e['hit'] else 0
        t.check('a hard hit: physics steps per frame equal interval x 480 on every frame',hard>380 and len(fl)>30 and min(ks)>=0 and all(abs(n-1000/60/1000*480)<=1 for n in fl),f'hardest hit {hard:.0f} mm/s, {len(fl)} frames from launch to the frame before rest, steps per frame from {min(fl) if fl else None} to {max(fl) if fl else None} (8 expected), {sum(1 for k in ks if k<0)} frames off the replay')
        await step(pg,150)
        # the edge of the world
        await ev(pg,"__ev.wall=[];__d.players[__d.cur].pos={x:200,y:-1560};__d.startTurn()");await wait_aim(pg);await ev(pg,"__d.yaw=Math.PI");await pull(pg,W,H,1);pr=await ev(pg,"(()=>{const o={},r=__d.predictRest(__d.aimO.x,__d.aimO.y,__d.yaw,__d.cock,o);return{x:r.x,y:r.y}})()");pw=await ev(pg,"__ev.wall.length");await pg.mouse.up()
        await run_until(pg,"__ev.wall.length>0",600,1);parts=await ev(pg,"__d.fx.parts.filter(p=>p.life>0).length");n=await settled(pg);e=await ev(pg,"__ev");s=await ev(pg,"({x:__d.striker.x,y:__d.striker.y})")
        t.check('edge of the world: the prediction fired no wall event, the real shot did, with a dust puff, and stopped where predicted',pw==0 and len(e['wall'])>=1 and e['wall'][0]>60 and parts>0 and n>0 and s['x']==pr['x'] and s['y']==pr['y'],f"wall speeds {[round(v) for v in e['wall']]} parts {parts} pred {pr} actual {s}")
        await ev(pg,"Object.assign(__d.hooks,__o);0");await step(pg,150)

        # ---------- safety nets
        await newgame(pg);await wait_aim(pg);await ev(pg,"(()=>{const o=__d.hooks.land;window.__ol=o;__d.hooks.land=(b,i,s)=>{b.vz=900;b.vx+=40;o(b,i,s)}})()")
        await ev(pg,AIM%(0,0));await pull(pg,W,H,1);await pg.mouse.up();await run_until(pg,"__d.st.state==='moving'",60,1);n=await run_until(pg,"__d.st.state!=='moving'",1200,2);tt=await ev(pg,"__d.st.shotT")
        await ev(pg,"__d.hooks.land=__ol;0");r=await ev(pg,INV)
        t.check('marbles that never stop bouncing: the physics rests the table after 10 s of motion and the turn carries on',n>0 and 9.9<tt<11 and not r['bad'],f'shot clock {tt:.2f} s {r["bad"]}')
        await step(pg,200);await newgame(pg);await wait_aim(pg)
        # the physics' motion timer is reset every 5 s from outside (what the old prediction did on every aim frame) while marbles keep bouncing: only the game's own net is left
        await ev(pg,"(async()=>{const P={body:__d.body,launchShot:__d.launchShot,SR:__d.striker.r,hooks:__d.hooks};const o=__d.hooks.land;window.__ol=o;__d.hooks.land=(b,i,s)=>{b.vz=900;b.vx+=40;o(b,i,s)};const g=P.body(5000,5000,P.SR,'s');let n=0;window.__pre=()=>{if(__d.st.state==='moving'&&++n%300===0)P.launchShot(g,5000,5000,0,0)};return P.hooks===__d.hooks})()")
        await ev(pg,AIM%(0,0));await pull(pg,W,H,.9);await pg.mouse.up();await run_until(pg,"__d.st.state==='moving'",60,1);n=await run_until(pg,"__d.st.state!=='moving'",1200,2);tt=await ev(pg,"__d.st.shotT")
        await ev(pg,"__d.hooks.land=__ol;window.__pre=null;0");await step(pg,2)
        t.check("a table the physics never puts to rest (its motion timer keeps being reset): the game's own net ends the shot at 13 s",n>0 and 13<tt<13.2,f'shot clock {tt:.2f} s')
        n=await wait_aim(pg,2000);r=await ev(pg,INV);t.check('   and play continues',n>0 and r['st'] in('aim',) and not [b for b in r['bad'] if 'score' not in b],str(r['bad'][:4]))

        # ---------- resize and rotation
        await newgame(pg);await wait_aim(pg)
        for (w,h) in [(390,844),(844,390),(1920,900),(320,480),(W,H)]:
            await pull(pg,await ev(pg,"innerWidth"),await ev(pg,"innerHeight"),.5);await pg.set_viewport_size({'width':w,'height':h})
            for _ in range(60):
                if await ev(pg,"innerWidth")==w and await ev(pg,"innerHeight")==h:break
                await asyncio.sleep(.05)
            await asyncio.sleep(.15);await step(pg,3)
            z=await ev(pg,"(()=>{const s=__d.renderer.getSize(new __d.THREE.Vector2());return{w:s.x,h:s.y,asp:__d.camera.aspect,fov:__d.camera.fov,c:__d.cock,st:__d.st.state,g:document.getElementById('gauge').classList.contains('show')}})()");await pg.mouse.up();await step(pg,3)
            t.check(f'resize to {w}x{h} mid-pull: pull dropped, renderer and camera follow',z['w']==w and z['h']==h and abs(z['asp']-w/h)<1e-6 and z['fov']==(66 if w<h else 52) and z['c']==0 and z['st']=='aim' and not z['g'] and await ev(pg,"__d.shots")==0,str(z))
        # ---------- no leaks across 20 new games (some abandoned mid-shot, some with captures)
        await step(pg,60);await ev(pg,"__d.scene.visible=true");await step(pg,1);await fast(pg)
        m0=await ev(pg,"({g:__d.renderer.info.memory.geometries,t:__d.renderer.info.memory.textures,p:__d.renderer.info.programs.length,c:__d.scene.children.length})")
        for i in range(20):
            await wait_aim(pg,600)
            if i%3==0:
                await ev(pg,AIM%(0,0));await pull(pg,W,H,1);await pg.mouse.up();await step(pg,40 if i%2 else 400)
            if i%4==1:await ev(pg,"(()=>{const m=__d.marbles;m[0].x=300;m[1].x=-300;__d.striker.x=0;__d.striker.y=600;__d.settle()})()");await step(pg,30 if i%8==1 else 120)
            if i==10:await ev(pg,"__d.scene.visible=true");await step(pg,1);await fast(pg)
            await newgame(pg,2 if i%5==4 else None)
        await wait_aim(pg);await ev(pg,"__d.scene.visible=true");await step(pg,1);await fast(pg)
        m1=await ev(pg,"({g:__d.renderer.info.memory.geometries,t:__d.renderer.info.memory.textures,p:__d.renderer.info.programs.length,c:__d.scene.children.length})")
        t.check('20 new games: geometries, textures, shader programs and scene objects do not grow',m1['g']<=m0['g'] and m1['t']<=m0['t'] and m1['p']<=m0['p'] and m1['c']<=m0['c'],f'before {m0} after {m1}')
        msgs=quiet(pg.msgs);t.check('no console errors, warnings or page errors in the whole session',not msgs,str(msgs[:6]))
        await pg.b.close()

        # ---------- real multi-touch on a phone-sized touch screen
        W,H=390,844
        pg=await open_page(p,W,H,touch=True);await fast(pg);await ev(pg,"__d.post=false");await step(pg,90)
        cdp=await pg.context.new_cdp_session(pg)
        async def touch(kind,pts):
            await cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':[{'x':x,'y':y,'id':i} for (i,x,y) in pts]});await asyncio.sleep(.12)   # touch moves are delivered with the browser's next real frame
        await touch('touchStart',[(1,195,300)]);await touch('touchMove',[(1,195,420)]);await touch('touchMove',[(1,200,470)]);await step(pg,3);c=await ev(pg,"__d.cock")
        await touch('touchStart',[(1,200,470),(2,90,600)]);await step(pg,2);c2=await ev(pg,"__d.cock");ts=await ev(pg,"document.getElementById('toastT').textContent")
        await touch('touchMove',[(1,200,520),(2,90,650)]);await step(pg,2);c3=await ev(pg,"__d.cock");await touch('touchEnd',[(2,90,650)]);await touch('touchEnd',[]);await step(pg,20)
        t.check('touch: one finger pulls, a second finger cancels, moving and lifting both does not shoot',c>.5 and c2==0 and c3==0 and ts=='Shot cancelled' and await ev(pg,"__d.st.state")=='aim' and await ev(pg,"__d.shots")==0,f'cock {c:.2f} -> {c2} -> {c3} "{ts}"')
        await touch('touchStart',[(1,195,300)]);await touch('touchMove',[(1,195,400)]);await touch('touchMove',[(1,195,300+H*.3*.8)]);await step(pg,3);c=await ev(pg,"__d.cock");await touch('touchEnd',[]);await step(pg,8)
        t.check('touch: a single-finger pull right afterwards shoots',.75<c<.85 and await ev(pg,"__d.st.state") in('snap','moving') and await ev(pg,"__d.shots")==1,f'cock {c:.2f}')
        n=await settled(pg);await step(pg,150)
        await wait_aim(pg);await touch('touchStart',[(1,120,300),(2,270,300)]);await touch('touchMove',[(1,120,450),(2,270,450)]);await step(pg,3);c=await ev(pg,"__d.cock");await touch('touchEnd',[]);await step(pg,20)
        t.check('touch: two fingers landing together never shoot',c==0 and await ev(pg,"__d.st.state")=='aim' and await ev(pg,"__d.shots")==1,f'cock {c}')
        await touch('touchStart',[(1,195,300)]);await touch('touchMove',[(1,195,460)]);await step(pg,2);await touch('touchCancel',[]);await step(pg,10)
        t.check('touch: a cancelled touch (system gesture) drops the pull',await ev(pg,"__d.cock")==0 and await ev(pg,"__d.st.state")=='aim' and await ev(pg,"__d.shots")==1)
        msgs=quiet(pg.msgs);t.check('no console errors or warnings in the touch session',not msgs,str(msgs[:6]))
        await pg.b.close()
    print('q_edge: ALL PASS (%d checks)'%t.n if t.ok else 'q_edge: %d FAILED of %d'%(t.f,t.n));sys.exit(0 if t.ok else 1)
asyncio.run(main())
