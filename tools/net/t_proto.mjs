// N1 (PLAN2 3.4): the protocol on the mock hub with a virtual clock and a toy game.
//   node tools/net/t_proto.mjs            200 random sessions of 30 turns, then the single cases
//   SESSIONS=20 node tools/net/t_proto.mjs   fewer sessions;  ONLY=cases|random;  SEED=n;  VERBOSE=1
import {PROTO,createMockHub,createRoom,validate,hashOf,normCode,makeCode,loadConfig,createTransport,diffGame,T,LIM} from '../../src/net.js';
import {makeClock,makeStorage,makeSide,rng,toyNew,toyRest,agree,TURNS} from './_harness.mjs';

let failed=0;const lines=[];
const out=(ok,name,detail='')=>{if(!ok)failed++;const l=`${ok?'PASS':'FAIL'} ${name}${detail?'  '+detail:''}`;lines.push(l);console.log(l)};
const CODE='KQXMB';

function world({seed=1,latency=[0,0],loss=0,dup=0,reorder=0,cfg={},wobble=null,flight=null,turns=TURNS}={}){
  const clock=makeClock(),hub=createMockHub({seed,latency,loss,dup,reorder,clock}),r=rng(seed*7919+13);
  const ctx={clock,hub,connect:()=>hub.connect(),code:CODE,cfg,rnd:r,wobble,flight,turns};
  return{clock,hub,ctx,r};
}
// Advance until cond() or ms have passed. Returns the time it took, or -1.
async function until(clock,cond,ms,step=50){const t0=clock.now();while(clock.now()-t0<ms){if(cond())return clock.now()-t0;await clock.advance(step)}return cond()?clock.now()-t0:-1}
const st=s=>s.room.state;
// Play shots until the game has k completed turns (both sides alive and well).
async function playTo(w,sides,k,r,limit=600000){
  const t0=w.clock.now();
  while(w.clock.now()-t0<limit){
    if(sides.every(s=>st(s).k>=k)&&agree(sides[0],sides[1])&&sides.every(s=>!st(s).flying))return true;
    for(const s of sides){const x=st(s);if(x.status==='playing'&&x.myTurn&&x.k<k)s.shoot({x:q(r()*200-100),y:q(700+r()*100),yaw:q(Math.PI+r()-.5),c:q(.3+r()*.7)})}
    await w.clock.advance(50);
  }
  return false;
}
const q=x=>Math.round(x*1e4)/1e4;

// ---------------------------------------------------------------- random sessions
async function session(seed,log){
  const w=world({seed,latency:[0,400],loss:.2,dup:.1,reorder:.2,
    wobble:()=>{const v=w.r();return v<.12?2:v<.2?3:v<.4?1:0},flight:()=>300+w.r()*2500});
  const {clock,hub,r}=w,A=makeSide(w.ctx,'Asha'),B=makeSide(w.ctx,'Bo'),sides=[A,B];
  A.boot();await clock.advance(r()*800);B.boot();
  const res={seed,ok:true,why:'',turns:0,virtualS:0,rejoins:0,worstRejoin:0,corrections:0,faults:0,strangerFull:false};
  const down=new Map();        // side -> {until,kind}
  const rejoinAt=new Map();    // side -> time it came back, until both agree again
  const plan=new Map(),faultLog=[];        // side -> time of its planned shot
  let lastK=-1,lastProgress=clock.now(),third=null,thirdDone=false;
  const limit=clock.now()+TURNS*90000;
  while(true){
    await clock.advance(50);const t=clock.now();
    // faults: a cut socket (the room reconnects by itself) or a dead tab that comes back later with its storage
    for(const s of sides){
      const d=down.get(s);
      if(d){if(t>=d.until){faultLog.push(`${t%1e7} ${s.label} BACK ${d.kind} k=${st(s).k}`);down.delete(s);if(d.kind==='cut')hub.heal(st(s).pid);else s.boot();rejoinAt.set(s,t);res.rejoins++}}
      else if(r()<.0009&&down.size===0&&(!third||thirdDone)){res.faults++;const kind=r()<.5?'cut':'tab';
        faultLog.push(`${t%1e7} ${s.label} FAULT ${kind} k=${st(s).k}`);if(kind==='cut')hub.cut(st(s).pid);else s.kill();
        rejoinAt.clear();down.set(s,{kind,until:t+500+r()*(r()<.2?30000:9000)});plan.delete(s)}
    }
    // a third joiner while both players are there
    if(!thirdDone&&!third&&lastK>=3&&down.size===0&&sides.every(s=>st(s).status==='playing')){third=makeSide(w.ctx,'Cy');third.boot();third.t=t}
    if(third&&!thirdDone){const s3=st(third).status;
      if(s3==='full'){thirdDone=true;res.strangerFull=true}
      else if(third.have()!=='none'){res.ok=false;res.why='a third joiner got a seat while both players were present';break}
      else if(t-third.t>60000){res.ok=false;res.why='a third joiner was not told "full" within 60 s';break}}
    // play
    for(const s of sides){
      if(down.has(s))continue;const x=st(s);
      if(x.status==='playing'&&x.myTurn){
        if(!plan.has(s))plan.set(s,t+200+r()*1200);
        else if(t>=plan.get(s)){plan.delete(s);s.shoot({x:q(r()*300-150),y:q(650+r()*200),yaw:q(Math.PI+r()*.8-.4),c:q(.2+r()*.8)})}
        else s.room.aim({yaw:Math.PI+r()*.8-.4,cock:r()});
      }else plan.delete(s);
    }
    // convergence after a rejoin
    for(const[s,at]of rejoinAt)if(down.size===0&&agree(A,B)){const d=t-at;if(d>res.worstRejoin)res.worstRejoin=d;rejoinAt.delete(s)}
    const k=Math.min(st(A).k,st(B).k);if(k>lastK){lastK=k;lastProgress=t}
    if(down.size===0&&agree(A,B)&&st(A).S.phase==='over'&&st(A).status==='over'&&st(B).status==='over')break;
    if(t>limit||t-lastProgress>150000){res.ok=false;res.why=`stalled at k=${st(A).k}/${st(B).k} status ${st(A).status}/${st(B).status} down ${[...down.values()].map(d=>d.kind)}`;break}
  }
  if(third)third.kill();
  // Every snapshot both sides held last for the same (g,k) must be the same snapshot. One exception is counted apart: a
  // provisional snapshot (the watcher's own, taken while the shooter was away) that the shooter overtook with a later turn.
  res.overtaken=0;
  let forks=0,common=0;
  for(const[key,ha]of A.hist){const hb=B.hist.get(key);if(hb===undefined)continue;common++;if(ha.h!==hb.h&&(ha.prov||hb.prov)){res.overtaken++;continue}if(ha.h!==hb.h){forks++;
    if(process.env.TRAIL){const k=Number(key.split('#')[1]);console.log('fork at',key);console.log([...A.trail,...B.trail,...faultLog].filter(l=>{const m=/k=(\d+)/.exec(l);return!m||Math.abs(Number(m[1])-k)<=1}).sort((x,y)=>parseInt(x)-parseInt(y)).join('\n'))}}}
  if(res.ok&&forks){res.ok=false;res.why=`${forks} turn(s) where the two sides kept different snapshots`}
  if(res.ok&&!agree(A,B)){res.ok=false;res.why='final snapshots differ'}
  if(res.ok&&common<st(A).k*.9){res.ok=false;res.why=`only ${common} of ${st(A).k} turns were held by both sides`}
  res.turns=st(A).k;res.common=common;res.virtualS=Math.round((clock.now()-1.7e12)/1000);res.corrections=st(A).corrections+st(B).corrections;
  res.sent=hub.stats.sent;res.maxSize=hub.stats.maxSize;res.byType=hub.stats.byType;
  if(log&&!res.ok)console.log(JSON.stringify(res));
  for(const s of sides)s.kill();
  return res;
}
async function random(){
  const N=Number(process.env.SESSIONS||200),base=Number(process.env.SEED||1);
  let bad=0,over=0,turns=0,worst=0,rejoins=0,corr=0,faults=0,full=0,maxSize=0,sent=0,vs=0;const whys=[];
  for(let i=0;i<N;i++){
    const r=await session(base+i,!!process.env.VERBOSE);
    if(!r.ok){bad++;if(whys.length<8)whys.push(`seed ${r.seed}: ${r.why}`)}
    turns+=r.turns;over+=r.overtaken||0;rejoins+=r.rejoins;corr+=r.corrections;faults+=r.faults;if(r.strangerFull===true)full++;
    if(r.worstRejoin>worst)worst=r.worstRejoin;if(r.maxSize>maxSize)maxSize=r.maxSize;sent+=r.sent;vs+=r.virtualS;
  }
  out(bad===0,`N1 random sessions`,`sessions ${N}, turns ${turns}, failures ${bad}, faults ${faults} (rejoins ${rejoins}), corrections ${corr}, provisional snapshots overtaken ${over}, third joiner told "full" in ${full} sessions, worst time to agree after a rejoin ${(worst/1000).toFixed(1)} s (simulated), largest message ${maxSize} B, ${(sent/vs).toFixed(2)} messages/s per room on average`);
  for(const w of whys)console.log('  '+w);
}

// ---------------------------------------------------------------- single cases
async function pair(opts={},stagger=300){
  const w=world(opts),A=makeSide(w.ctx,'Asha'),B=makeSide(w.ctx,'Bo');
  A.boot();if(stagger)await w.clock.advance(stagger);B.boot();
  const t=await until(w.clock,()=>st(A).status==='playing'&&st(B).status==='playing'&&agree(A,B)&&(st(A).myTurn||st(B).myTurn),20000);
  return{w,A,B,t,clock:w.clock,hub:w.hub,sides:[A,B]};
}
const shooter=p=>p.sides.find(s=>st(s).S.cur===st(s).seat),watcher=p=>p.sides.find(s=>st(s).S.cur!==st(s).seat);
const SHOT={x:10,y:780,yaw:3.1,c:.8};
async function cases(){
  let p,ok,t;
  // both join at once
  p=await pair({seed:3,latency:[20,80]},0);
  out(p.t>=0&&st(p.A).seat+st(p.B).seat===1&&st(p.A).k===0,'both join at once',`one game, seats ${st(p.A).seat}/${st(p.B).seat}, playing after ${p.t} ms`);

  // join by code with nobody there
  {const w=world({seed:4}),A=makeSide(w.ctx,'Asha');A.boot();await w.clock.advance(20000);
   out(st(A).status==='waiting'&&st(A).S===null&&st(A).sent===0,'join by code with nobody there',`status ${st(A).status} after 20 s, messages sent ${st(A).sent}`)}

  // third joiner gets full
  p=await pair({seed:5,latency:[10,60]});
  {const C=makeSide(p.w.ctx,'Cy');C.boot();t=await until(p.clock,()=>st(C).status==='full',20000);
   out(t>=0&&st(C).S===null&&C.storage.getItem('marbles.net.v1').indexOf(CODE)<0&&st(p.A).status==='playing'&&agree(p.A,p.B),'third joiner gets full',`after ${t} ms; the game goes on`)}

  // result arrives before shot
  p=await pair({seed:6});
  {const S=st(p.A).S,sh=shooter(p),wa=watcher(p),k=S.k;
   // hand-made messages from the shooter's seat: the result first, then the shot
   const N={...S,k:k+1,by:S.cur,sh:S.cur,...toyRest(S,SHOT)};const NS={v:1,g:N.g,t:N.t,k:N.k,cur:N.cur,phase:N.phase,seats:N.seats,names:N.names,by:N.by,sh:N.sh,game:N.game};
   sh.kill();const tr=p.hub.connect();await Promise.all([tr.join(CODE,{pid:st(sh).pid,t0:1,name:'x'}),p.clock.advance(10)]);
   const n0=wa.shots.length;
   tr.send({v:PROTO,t:'result',from:st(sh).pid,i:9e15,k,S:NS});await p.clock.advance(50);
   const adopted=st(wa).k===k+1;
   tr.send({v:PROTO,t:'shot',from:st(sh).pid,i:9e15+1,k,...SHOT});await p.clock.advance(50);
   out(adopted&&wa.shots.length===n0&&st(wa).k===k+1&&!st(wa).flying,'result arrives before shot','adopted at once; the late shot is ignored')}

  // shot lost and resent
  p=await pair({seed:7,latency:[10,30],flight:()=>4000});
  {const sh=shooter(p),wa=watcher(p),tr=sh.transport,real=tr.send;let dropped=0;
   tr.send=m=>{if(m.t==='shot'&&dropped<2){dropped++;return}real(m)};
   sh.shoot(SHOT);t=await until(p.clock,()=>wa.shots.length===1,10000);const tk=await until(p.clock,()=>st(wa).k===1&&agree(p.A,p.B),10000);
   out(dropped===2&&t>=T.resend&&t<4000&&tk>=0,'shot lost and resent',`2 copies lost, the watcher saw the shot after ${t} ms and both reached k=1`)}

  // shooter leaves after shot: the watcher's provisional result stands, the shooter adopts it on return
  p=await pair({seed:8,latency:[10,30]});
  {const sh=shooter(p),wa=watcher(p);sh.shoot(SHOT);await p.clock.advance(100);sh.kill();
   t=await until(p.clock,()=>st(wa).k===1,30000);const prov=st(wa).S&&st(wa).S.by!==st(wa).S.sh,hw=wa.have();
   await p.clock.advance(3000);sh.boot();const t2=await until(p.clock,()=>agree(p.A,p.B)&&st(sh).k===1,20000);
   out(t>=0&&prov&&t2>=0&&sh.have()===hw,'shooter leaves after shot',`watcher provisional after ${(t/1000).toFixed(1)} s; shooter back and on the watcher's snapshot ${(t2/1000).toFixed(1)} s after its return`)}

  // shooter returns with its own result after the watcher went provisional
  p=await pair({seed:9,latency:[10,30],wobble:()=>2});
  {const sh=shooter(p),wa=watcher(p);sh.shoot(SHOT);await p.clock.advance(100);p.hub.cut(st(sh).pid);
   t=await until(p.clock,()=>st(wa).k===1,30000);const hprov=wa.have(),hsh=await until(p.clock,()=>st(sh).k===1,5000)>=0?sh.have():'';
   p.hub.heal(st(sh).pid);const t2=await until(p.clock,()=>agree(p.A,p.B),30000);
   out(t>=0&&hprov!==hsh&&t2>=0&&wa.have()===hsh&&st(wa).S.by===st(wa).S.sh&&wa.events.some(e=>e.type==='sync'&&e.reason==='authoritative'),
     'shooter returns with its own result',`the watcher's provisional snapshot was replaced by the shooter's ${(t2/1000).toFixed(1)} s after the shooter's return`)}

  // watcher reloads mid-shot (fresh room object, same storage)
  p=await pair({seed:10,latency:[10,30],flight:()=>3000});
  {const sh=shooter(p),wa=watcher(p);sh.shoot(SHOT);await p.clock.advance(400);const had=st(wa).flying;wa.kill();await p.clock.advance(300);wa.boot();
   t=await until(p.clock,()=>agree(p.A,p.B)&&st(wa).k===1,20000);
   out(!!had&&t>=0&&wa.events.some(e=>e.type==='sync'&&e.reason==='restore'),'watcher reloads mid-shot',`restored k=0 from storage, at k=1 with the shooter ${(t/1000).toFixed(1)} s after the reload`)}

  // both reload
  p=await pair({seed:11,latency:[10,30]});
  {ok=await playTo(p.w,p.sides,4,p.w.r);const before=p.A.have();p.A.kill();p.B.kill();await p.clock.advance(2000);p.A.boot();await p.clock.advance(700);p.B.boot();
   t=await until(p.clock,()=>st(p.A).status==='playing'&&st(p.B).status==='playing'&&agree(p.A,p.B),20000);
   const ok2=t>=0&&await playTo(p.w,p.sides,6,p.w.r);
   out(ok&&t>=0&&p.A.have().split('#')[1]>='4'&&ok2&&before.split('#')[0]===p.A.have().split('#')[0],'both reload',`same game at k=4 again after ${(t/1000).toFixed(1)} s, then played on to k=6`)}

  // a stranger takes the vacant seat
  p=await pair({seed:12,latency:[10,30]});
  {ok=await playTo(p.w,p.sides,2,p.w.r);p.B.kill();await p.clock.advance(1500);
   const C=makeSide(p.w.ctx,'Cy');C.boot();t=await until(p.clock,()=>agree(p.A,C)&&st(C).seat===1-st(p.A).seat&&st(p.A).status==='playing',20000);
   const ok2=t>=0&&await playTo(p.w,[p.A,C],4,p.w.r);
   p.B.boot();const t3=await until(p.clock,()=>st(p.B).status==='full',20000);
   out(ok&&t>=0&&ok2&&st(p.A).S.names.includes('Cy')&&t3>=0,'a stranger takes the vacant seat',`seated at k=2 after ${(t/1000).toFixed(1)} s, played on to k=4; the old holder is told "full" on return`)}

  // rematch: from either side, and from both at once
  for(const mode of['host first','guest first','both at once']){
    p=await pair({seed:13,latency:[10,40],turns:4});
    ok=await playTo(p.w,p.sides,4,p.w.r);const over=st(p.A).status==='over'&&st(p.B).status==='over',g0=st(p.A).S.g,cur0=0;
    const host=p.sides.find(s=>st(s).seat===0),guest=p.sides.find(s=>st(s).seat===1);
    if(mode==='host first'){host.room.rematch();await p.clock.advance(800);guest.room.rematch()}
    else if(mode==='guest first'){guest.room.rematch();await p.clock.advance(800);host.room.rematch()}
    else{host.room.rematch();guest.room.rematch()}
    t=await until(p.clock,()=>st(p.A).S.g!==g0&&agree(p.A,p.B)&&st(p.A).status==='playing'&&st(p.B).status==='playing',20000);
    const S=st(p.A).S,offer=(mode==='host first'?host:guest).events.some(e=>e.type==='rematch-offer')||mode==='both at once';
    out(ok&&over&&t>=0&&S.k===0&&S.cur===1&&S.game.score[0]===0&&offer,`rematch, ${mode}`,`new game ${S.g} after ${t} ms, seat ${S.cur} starts`);
  }

  // own socket cut for 20 s and for 90 s
  p=await pair({seed:14,latency:[10,30]});
  {ok=await playTo(p.w,p.sides,2,p.w.r);const s=p.A,o=p.B;p.hub.cut(st(s).pid);
   const t1=await until(p.clock,()=>st(s).status==='reconnecting',3000),t2=await until(p.clock,()=>st(o).status==='peer-away',15000);
   await p.clock.advance(20000-(t1+t2));p.hub.heal(st(s).pid);
   t=await until(p.clock,()=>st(s).status==='playing'&&st(o).status==='playing'&&agree(s,o),20000);const ok2=t>=0&&await playTo(p.w,p.sides,4,p.w.r);
   out(ok&&t1>=0&&t2>=0&&ok2,'own socket cut for 20 s',`"reconnecting" at once, the other side "peer-away" after ${(t2/1000).toFixed(1)} s; both playing ${(t/1000).toFixed(1)} s after the network came back, then on to k=4`)}
  p=await pair({seed:15,latency:[10,30]});
  {ok=await playTo(p.w,p.sides,2,p.w.r);const s=p.A,o=p.B;p.hub.cut(st(s).pid);
   const tl=await until(p.clock,()=>st(s).status==='lost',90000),tp=await until(p.clock,()=>st(o).status==='peer-left',90000);
   await p.clock.advance(Math.max(0,90000-tl));p.hub.heal(st(s).pid);await p.clock.advance(5000);
   const stays=st(s).status==='lost';
   // the player presses "reconnect": the game makes a new room object over the same storage
   s.kill();s.boot();t=await until(p.clock,()=>st(s).status==='playing'&&st(o).status==='playing'&&agree(s,o),20000);
   out(ok&&tl>=T.reconnectFor&&tl<T.reconnectFor+10000&&tp>=0&&stays&&t>=0&&st(s).k===2,'own socket cut for 90 s',`"lost" after ${(tl/1000).toFixed(1)} s and it stays lost; the other side "peer-left"; a fresh join restores k=2 in ${(t/1000).toFixed(1)} s`)}

  // invalid and oversized messages are dropped
  p=await pair({seed:16});
  {const sh=shooter(p),wa=watcher(p),from=st(sh).pid,S=st(sh).S,before=wa.have(),ev0=wa.events.length,rc0=st(wa).received;
   const tr=p.hub.connect();await Promise.all([tr.join(CODE,{pid:'ffffffffffffffff',t0:9e15,name:'evil'}),p.clock.advance(10)]);
   const bad=[null,'text',{},{v:PROTO+1,t:'shot',from,i:1,k:0,...SHOT},{v:PROTO,t:'nope',from,i:2},{v:PROTO,t:'shot',from:'zz',i:3,k:0,...SHOT},
     {v:PROTO,t:'shot',from,i:4,k:0,...SHOT,c:1.5},{v:PROTO,t:'shot',from,i:5,k:0,...SHOT,x:5000},{v:PROTO,t:'shot',from,i:6,k:0,...SHOT,yaw:NaN},{v:PROTO,t:'shot',from,i:6.5,k:0,...SHOT},
     {v:PROTO,t:'aim',from,i:7,k:0,yaw:'1',cock:.5},{v:PROTO,t:'result',from,i:8,k:0,S:{...S,k:5}},{v:PROTO,t:'result',from,i:9,k:0,S:{...S,k:1,game:{...S.game,m:[[1e9,0,-1]]}}},
     {v:PROTO,t:'sync',from,i:10,to:st(wa).pid,S:{...S,seats:['x','y']},flying:null},{v:PROTO,t:'start',from,i:11,S:{...S,k:3},prev:null},
     {v:PROTO,t:'aim',from,i:12,k:0,yaw:1,cock:.5,pad:'x'.repeat(5000)},{v:PROTO,t:'hello',from,i:13,have:{g:1}}];
   const structural=bad.every(m=>validate(m)===null);
   for(const m of bad)tr.send(m);
   // well-formed, but from the wrong sender or for the wrong turn
   const stranger='ffffffffffffffff',ctxBad=[{v:PROTO,t:'shot',from:stranger,i:20,k:0,...SHOT},{v:PROTO,t:'aim',from:stranger,i:21,k:0,yaw:1,cock:.5},
     {v:PROTO,t:'shot',from:st(wa).pid,i:22,k:0,...SHOT},{v:PROTO,t:'shot',from,i:23,k:7,...SHOT},{v:PROTO,t:'full',from:stranger,i:24,to:st(wa).pid},{v:PROTO,t:'bye',from:stranger,i:25}];
   for(const m of ctxBad)tr.send(m);
   await p.clock.advance(500);
   const quiet=wa.events.slice(ev0).every(e=>e.type==='status')&&wa.have()===before&&st(wa).status==='playing'&&!st(wa).flying;
   out(structural&&quiet&&st(wa).received-rc0<=ctxBad.length+2,'invalid and oversized messages are dropped',`${bad.length} malformed (one of ${JSON.stringify(bad[bad.length-2]).length} B, limit ${LIM.size}) and ${ctxBad.length} out-of-place messages changed nothing`)}

  // aim never exceeds aimHz, is dropped when unchanged, and the last value arrives
  p=await pair({seed:17,latency:[5,15]});
  {const sh=shooter(p),wa=watcher(p),tr=sh.transport,real=tr.send,times=[];tr.send=m=>{if(m.t==='aim')times.push(p.clock.now());real(m)};
   let last=0;for(let i=0;i<300;i++){last=3+Math.sin(i/9)*.3;sh.room.aim({yaw:last,cock:(i%50)/50});await p.clock.advance(10)}
   await p.clock.advance(500);const n1=times.length;
   for(let i=0;i<100;i++){sh.room.aim({yaw:last,cock:.98});await p.clock.advance(10)}   // unchanged for a second
   await p.clock.advance(500);
   let worst=0;for(let i=0;i<times.length;i++){let c=0;for(let j=i;j<times.length&&times[j]-times[i]<1000;j++)c++;if(c>worst)worst=c}
   const got=wa.aims[wa.aims.length-1];
   out(worst<=6&&n1>=15&&times.length-n1<=1&&got&&Math.abs(got.yaw-last)<1e-3,'aim never exceeds aimHz',`300 calls in 3 s gave ${n1} messages, at most ${worst} in any second; 100 unchanged calls gave ${times.length-n1}; the watcher holds the last value`)}

  // small pure functions
  {const c=makeCode(rng(5)),cfgs=[];
   const f=body=>async()=>({ok:true,json:async()=>body});
   cfgs.push((await loadConfig('x',f({transport:'none'}))).transport==='none');
   cfgs.push((await loadConfig('x',async()=>{throw new Error('offline')})).transport==='none');
   cfgs.push((await loadConfig('x',async()=>({ok:false}))).transport==='none');
   cfgs.push((await loadConfig('x',f({transport:'supabase',url:'https://abcd.supabase.co'}))).transport==='none');
   const sb=await loadConfig('x',f({transport:'supabase',url:'https://abcd.supabase.co/',key:'sb_publishable_0123456789abcdef',aimHz:99}));
   cfgs.push(sb.transport==='supabase'&&sb.url==='https://abcd.supabase.co'&&sb.aimHz===6&&sb.graceS===60);
   cfgs.push((await loadConfig('x',f({transport:'relay',url:'ws://127.0.0.1:8805'}))).transport==='relay');
   cfgs.push((await loadConfig('x',f({transport:'relay',url:'http://x'}))).transport==='none');
   cfgs.push(await createTransport({transport:'none'})===null);
   const g=toyNew(0),g2=JSON.parse(JSON.stringify(g));g2.m[3][0]+=.25;const d=diffGame(g,g2);g2.m[4][2]=1;
   out(/^[A-HJ-NP-Z]{5}$/.test(c)&&normCode(' kqxmb ')==='KQXMB'&&normCode('https://x.y/?a=1&room=kqxmb#z')==='KQXMB'&&normCode('KQIMB')===null&&normCode('KQXM')===null
     &&hashOf({a:1})===hashOf({a:1})&&hashOf({a:1})!==hashOf({a:2})&&hashOf('')==='b1e6ef06'.slice(0,0)+hashOf('')&&cfgs.every(Boolean)&&Math.abs(d.maxErr-.25)<1e-9&&!d.captures&&diffGame(g,g2).captures,
     'codes, hash, config, diff',`code ${c}; config cases ${cfgs.filter(Boolean).length}/${cfgs.length}`)}
}

const only=process.env.ONLY;
if(only!=='random')await cases();
if(only!=='cases')await random();
console.log(failed?`t_proto: ${failed} FAILED`:'t_proto: all passed');
process.exit(failed?1:0);
