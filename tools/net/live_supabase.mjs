// Live smoke test of the Supabase adapter against a real project. Not part of the automatic tests.
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_KEY=<publishable key> node tools/net/live_supabase.mjs
//   (behind an HTTPS proxy: NODE_USE_ENV_PROXY=1 node ..., Node 22.21 or later)
// Two Node clients join one throwaway room over Broadcast and Presence, measure a few message round trips, then two
// rooms start a game, exchange one shot and its result, and leave. About 40 messages in all. It changes nothing in the project.
import {supabaseTransport} from '../../src/net_supabase.js';
import {createRoom,makeCode,hashOf} from '../../src/net.js';
import {realClock,makeStorage,toyNew,toyRest} from './_harness.mjs';

const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_KEY;
if(!url||!key){console.log('SKIP live_supabase: set SUPABASE_URL and SUPABASE_KEY');process.exit(2)}
let failed=0;const out=(ok,name,d='')=>{if(!ok)failed++;console.log(`${ok?'PASS':'FAIL'} ${name}${d?'  '+d:''}`)};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(c,ms)=>{const t0=Date.now();while(Date.now()-t0<ms){if(c())return Date.now()-t0;await sleep(25)}return-1};
const code=makeCode(),hex=()=>[...Array(16)].map(()=>'0123456789abcdef'[Math.floor(Math.random()*16)]).join('');
console.log(`project ${url.replace(/^https:\/\/([a-z0-9]{4})[a-z0-9]*/,'https://$1…')}, key ${key.slice(0,15)}… (${key.length} characters), room ${code}, Node ${process.version}`);
const hard=setTimeout(()=>{console.log('FAIL timed out after 60 s');process.exit(1)},60000);

// ---- 1. the transport alone
const mk=async(pid,name)=>{const t=await supabaseTransport({url,key}),log={m:[],p:[],s:[]};
  t.onMessage(m=>log.m.push({at:Date.now(),m}));t.onPresence(p=>log.p.push(p));t.onStatus((s,d)=>log.s.push(s+(d?': '+d:'')));return{t,log,pid,name}};
const a=await mk(hex(),'smoke-a'),b=await mk(hex(),'smoke-b');
let t0=Date.now(),err='';
await a.t.join(code,{pid:a.pid,t0:Date.now(),name:a.name}).catch(e=>{err=e.message});
const tJoinA=Date.now()-t0;
out(!err,'first client joins',err?`refused: ${err}; statuses ${a.log.s.join(' | ')}`:`subscribed and presence tracked in ${tJoinA} ms`);
if(err){console.log('live_supabase: FAILED at the first join; nothing else was tried');process.exit(1)}
t0=Date.now();await b.t.join(code,{pid:b.pid,t0:Date.now(),name:b.name}).catch(e=>{err=e.message});
out(!err,'second client joins',err?`refused: ${err}`:`in ${Date.now()-t0} ms`);
const tp=await until(()=>[a,b].every(x=>(x.log.p[x.log.p.length-1]||[]).length===2),8000);
out(tp>=0,'presence',tp>=0?`both clients list both members ${tp} ms after the second join: ${JSON.stringify((a.log.p[a.log.p.length-1]||[]).map(x=>x.name))}`:`lists seen: a ${JSON.stringify(a.log.p.slice(-1))} b ${JSON.stringify(b.log.p.slice(-1))}`);
const lat=[];
for(let i=0;i<6;i++){const from=i%2?b:a,to=i%2?a:b,n=to.log.m.length,sentAt=Date.now();
  from.t.send({v:1,t:'bye',from:from.pid,i,probe:sentAt});
  const w=await until(()=>to.log.m.length>n,5000);if(w>=0)lat.push(to.log.m[to.log.m.length-1].at-sentAt);await sleep(150)}
lat.sort((x,y)=>x-y);
out(lat.length===6&&a.log.m.every(x=>x.m.from===b.pid)&&b.log.m.every(x=>x.m.from===a.pid),'broadcast both ways',
  `${lat.length} of 6 delivered, none echoed to its sender; one-way latency min ${lat[0]} ms, median ${lat[Math.floor(lat.length/2)]} ms, max ${lat[lat.length-1]} ms`);
b.t.leave();const tl=await until(()=>(a.log.p[a.log.p.length-1]||[]).length===1,10000);
out(tl>=0,'leave is seen',tl>=0?`the other client's list dropped to one member after ${tl} ms`:'the member list did not change within 10 s');
a.t.leave();await sleep(300);

// ---- 2. two rooms: start, one shot, its result
const code2=makeCode(),sides=[];
for(const name of['smoke-a','smoke-b']){
  const tr=await supabaseTransport({url,key}),s={name,ev:[],shotAt:0};let sent=0;const real=tr.send;tr.send=m=>{sent++;real(m)};s.sent=()=>sent;
  s.room=createRoom({transport:tr,clock:realClock,storage:makeStorage(),cfg:{},newGame:toyNew,name});
  s.room.on(e=>{s.ev.push({at:Date.now(),...e});
    if(e.type==='shot'){s.shotAt=Date.now();const S=s.room.state.S;setTimeout(()=>s.room.rested(toyRest(S,{k:S.k,x:e.x,y:e.y,yaw:e.yaw,c:e.c})),400)}});
  sides.push(s);
}
t0=Date.now();
await sides[0].room.join(code2);await sleep(300);await sides[1].room.join(code2);
const st=s=>s.room.state,same=()=>st(sides[0]).S&&st(sides[1]).S&&hashOf(st(sides[0]).S)===hashOf(st(sides[1]).S);
const tStart=await until(()=>sides.every(s=>st(s).status==='playing')&&same()&&sides.some(s=>st(s).myTurn),15000);
out(tStart>=0,'two rooms start a game',tStart>=0?`both "playing" on game ${st(sides[0]).S.g} ${Date.now()-t0} ms after the first join`:`statuses ${sides.map(s=>st(s).status+' '+(st(s).lastError||''))}`);
if(tStart>=0){
  const sh=sides.find(s=>st(s).myTurn),wa=sides.find(s=>s!==sh),S=st(sh).S,shot={x:10,y:780,yaw:3.1,c:.8};
  for(let i=0;i<5;i++){sh.room.aim({yaw:3.1+i*.01,cock:.2*i});await sleep(170)}
  const sentAt=Date.now();sh.room.shot(shot);setTimeout(()=>sh.room.rested(toyRest(S,{k:0,...shot})),400);
  const tShot=await until(()=>wa.shotAt>0,8000),tK=await until(()=>sides.every(s=>st(s).k===1)&&same(),10000);
  const aims=wa.ev.filter(e=>e.type==='aim').length,ad=wa.ev.find(e=>e.type==='adopt');
  out(tShot>=0&&tK>=0,'one shot and its result',`aims received ${aims} of 5; shot seen by the watcher ${wa.shotAt-sentAt} ms after it was sent; both at k=1 with hash ${hashOf(st(sh).S)} after ${tK} ms; watcher corrected: ${ad&&ad.corrected}`);
}
for(const s of sides)s.room.leave();
await sleep(500);
console.log(`  messages sent in the game part: ${sides.map(s=>s.sent()).join(' + ')}`);
console.log(failed?`live_supabase: ${failed} FAILED`:'live_supabase: all passed');
clearTimeout(hard);process.exit(failed?1:0);
