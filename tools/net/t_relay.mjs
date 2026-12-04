// N3 (PLAN2 3.4): two Node clients through tools/net/relay.mjs, on the real clock.
// It starts the relay itself (port 8806) and stops it; the relay's exit line gives messages per second and the largest message.
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {relayTransport,loadConfig,createTransport} from '../../src/net.js';
import {realClock,makeSide,rng,agree} from './_harness.mjs';

const PORT=Number(process.env.PORT||8806),TURNS=10,CODE='RELAY'.replace('E','Q').replace('L','M');   // RQMAY
const relay=spawn(process.execPath,[fileURLToPath(new URL('./relay.mjs',import.meta.url)),'--port',String(PORT)],{stdio:['ignore','pipe','inherit']});
let relayOut='';relay.stdout.on('data',d=>{relayOut+=d});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(c,ms)=>{const t0=Date.now();while(Date.now()-t0<ms){if(c())return Date.now()-t0;await sleep(20)}return-1};
let failed=0;const out=(ok,name,d='')=>{if(!ok)failed++;console.log(`${ok?'PASS':'FAIL'} ${name}${d?'  '+d:''}`)};
try{
  await until(()=>/listening/.test(relayOut),5000);
  const cfg=await loadConfig('x',async()=>({ok:true,json:async()=>({transport:'relay',url:'ws://127.0.0.1:'+PORT})}));
  const log=[];globalThis.__log=log;const r=rng(42),ctx={clock:realClock,connect:()=>{const tr=relayTransport(cfg.url),real=tr.send;tr.send=m=>{log.push([Date.now(),m.t]);real(m)};return tr},code:CODE,cfg,rnd:r,flight:()=>600+r()*600,turns:TURNS};
  const viaCfg=await createTransport(cfg);
  const A=makeSide(ctx,'Asha'),B=makeSide(ctx,'Bo'),sides=[A,B],st=s=>s.room.state;
  A.boot();await sleep(150);B.boot();
  const tStart=await until(()=>sides.every(s=>st(s).status==='playing')&&agree(A,B),10000);
  out(tStart>=0&&!!viaCfg,'two clients join through the relay',`playing after ${tStart} ms`);
  let turnsOK=0,lastK=0;const t0=Date.now();
  while(Date.now()-t0<60000&&st(A).k<TURNS){
    for(const s of sides){const x=st(s);if(x.status==='playing'&&x.myTurn){
      for(let i=0;i<40;i++){s.room.aim({yaw:3+r()*.3,cock:r()});await sleep(30)}   // 1.2 s of aiming, a new aim every frame or two
      s.shoot({x:Math.round(r()*200-100),y:780,yaw:3+r()*.3,c:Math.round((.3+r()*.7)*1000)/1000})}}
    await sleep(20);
    const k=Math.min(st(A).k,st(B).k);if(k>lastK&&agree(A,B)){turnsOK+=k-lastK;lastK=k}
  }
  await until(()=>agree(A,B)&&st(B).k===TURNS,3000);
  if(agree(A,B)&&st(A).k>lastK){turnsOK+=st(A).k-lastK}
  out(turnsOK===TURNS&&agree(A,B)&&st(A).S.phase==='over','N3 ten turns with equal hashes',`${turnsOK} of ${TURNS} turns in ${((Date.now()-t0)/1000).toFixed(1)} s (1.2 s of aiming and 0.6 to 1.2 s of flight a turn), final ${A.have()}, corrections ${st(A).corrections+st(B).corrections}, aims seen by the watchers ${A.aims.length+B.aims.length}`);
  await sleep(1100);
  // one side drops its socket: the other sees it leave, and it comes back by itself
  A.transport.leave();A.room.halt();A.alive=false;
  const tAway=await until(()=>st(B).status==='peer-away',15000);
  A.boot();const tBack=await until(()=>st(B).status==='over'&&st(A).status==='over'&&agree(A,B),15000);
  out(tAway>=0&&tBack>=0,'leave and return through the relay',`"peer-away" after ${tAway} ms, same snapshot again ${tBack} ms after the return`);
  await sleep(1100);for(const s of sides)s.room.leave();
  await sleep(200);
}finally{
  relay.kill('SIGTERM');await new Promise(r=>relay.on('exit',r));
}
const m=/messages (\d+), peak (\d+) msg\/s, largest (\d+) B/.exec(relayOut);
if(m)out(Number(m[2])<=8&&Number(m[3])<=2048,'N3 relay load',`messages ${m[1]}, peak ${m[2]} per second (limit 8), largest ${m[3]} B (limit 2048)`);
else out(false,'N3 relay load','the relay printed no room line: '+relayOut.trim());
{const log=globalThis.__log||[];let best=[];for(let i=0;i<log.length;i++){const w=[];for(let j=i;j<log.length&&log[j][0]-log[i][0]<1000;j++)w.push(log[j][1]);if(w.length>best.length)best=w}
 console.log(`  busiest second as the clients sent it: ${best.length} messages (${best.join(' ')})`)}
console.log(failed?`t_relay: ${failed} FAILED`:'t_relay: all passed');
process.exit(failed?1:0);
