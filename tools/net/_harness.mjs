// Shared by the tools/net tests: a virtual clock, a toy game, and a "side" (one player's tab: storage, transport, room, game glue).
import {createRoom,hashOf,q3} from '../../src/net.js';

export function makeClock(t0=1.7e12){
  let t=t0,id=0;const q=new Map();
  return{
    now:()=>t,
    setTimeout(fn,ms){id++;q.set(id,{at:t+Math.max(0,ms||0),fn,id});return id},
    clearTimeout(i){q.delete(i)},
    // Run every timer due within the next ms, in order, letting promise callbacks run after each.
    async advance(ms){
      const end=t+ms;
      for(;;){let best=null;for(const e of q.values())if(e.at<=end&&(!best||e.at<best.at||(e.at===best.at&&e.id<best.id)))best=e;
        if(!best)break;q.delete(best.id);if(best.at>t)t=best.at;best.fn();await null;await null;await null}
      t=end;await null;await null;await null;
    },
  };
}
export const realClock={now:()=>Date.now(),setTimeout:(f,ms)=>setTimeout(f,ms),clearTimeout:i=>clearTimeout(i)};
export function makeStorage(){const m=new Map();return{getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>{m.set(k,String(v))},removeItem:k=>{m.delete(k)},_m:m}}
export function rng(seed){let s=(seed>>>0)||1;return()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296}}

// The toy game: 13 numbers pairs that move deterministically with every shot; some shots capture a marble.
export const TURNS=30;
export function toyNew(starter){
  const m=[];for(let i=0;i<13;i++)m.push([q3(Math.cos(i*.9)*60+i),q3(Math.sin(i*.7)*60-i),-1]);
  return{m,pos:[null,null],score:[0,0],st:[{shots:0,hits:0,best:0},{shots:0,hits:0,best:0}]};
}
// What the table is after shot `fly` on snapshot S. wobble: 0 none, 1 a difference below 0.5 mm, 2 above it, 3 a different capture.
export function toyRest(S,fly,wobble=0,turns=TURNS){
  const r=rng(parseInt(hashOf([S.g,S.k,fly.x,fly.y,fly.yaw,fly.c]),16)),sh=S.cur,G=JSON.parse(JSON.stringify(S.game));
  let hit=0;const live=G.m.filter(a=>a[2]===-1);
  for(const a of live){a[0]=Math.max(-1800,Math.min(1800,a[0]+(r()-.5)*40));a[1]=Math.max(-1800,Math.min(1800,a[1]+(r()-.5)*40))}
  const cap=r()<.4;if(cap&&live.length){live[Math.floor(r()*live.length)][2]=sh;G.score[sh]++;hit=1}
  G.pos[sh]=[fly.x*.5+(r()-.5)*30,fly.y*.5];G.st[sh].shots++;G.st[sh].hits+=hit;G.st[sh].best=Math.max(G.st[sh].best,hit);
  const liveNow=G.m.filter(a=>a[2]===-1);
  if(wobble===1&&liveNow.length)liveNow[0][0]+=.2;
  if(wobble===2&&liveNow.length)liveNow[0][0]+=.9;
  let cur=hit?sh:1-sh;
  if(wobble===3&&liveNow.length){liveNow[0][2]=sh;G.score[sh]++;cur=sh}
  const over=S.k+1>=turns||G.m.every(a=>a[2]!==-1);
  return{cur,phase:over?'over':'aim',game:G};
}

// One player's tab. ctx = {clock, connect() -> transport, code, cfg, rnd, wobble(side) -> 0..3, flight() -> ms, turns}
export function makeSide(ctx,label,storage=makeStorage()){
  const side={label,storage,room:null,transport:null,events:[],hist:new Map(),table:null,restId:null,alive:false,counts:{},aims:[],shots:[],trail:[]};
  const note=S=>{if(S)side.hist.set(S.g+'#'+S.k,{h:hashOf(S),prov:S.k>0&&S.by!==S.sh})};
  function planRest(fly){
    if(side.restId!==null)ctx.clock.clearTimeout(side.restId);
    const room=side.room;
    side.restId=ctx.clock.setTimeout(()=>{
      side.restId=null;if(room!==side.room||!side.alive)return;
      const S=room.state.S;if(!S||S.k!==fly.k)return;
      const w=S.cur===room.state.seat?0:(ctx.wobble?ctx.wobble(side):0);
      room.rested(toyRest(S,fly,w,ctx.turns||TURNS));
    },ctx.flight?ctx.flight(side):500);
  }
  side.boot=()=>{
    side.transport=ctx.connect();side.alive=true;
    const room=side.room=createRoom({transport:side.transport,clock:ctx.clock,storage,cfg:ctx.cfg||{},newGame:toyNew,name:label,rnd:ctx.rnd});
    room.on(ev=>{
      if(room!==side.room)return;
      side.events.push(ev);side.counts[ev.type]=(side.counts[ev.type]||0)+1;
      if(ev.type==='start'||ev.type==='sync'||ev.type==='adopt'){side.table=ev.S;note(ev.S);side.trail.push(`${ctx.clock.now()%1e7} ${label} ${ev.type}${ev.reason?'/'+ev.reason:''}${ev.provisional?'/prov':''}${ev.corrected?'/corr':''} k=${ev.S.k} cur=${ev.S.cur} by=${ev.S.by} sh=${ev.S.sh} ${hashOf(ev.S)}${ev.flying?' flying':''}`)}
      if(ev.type==='shot')side.trail.push(`${ctx.clock.now()%1e7} ${label} shot k=${ev.k}`);
      if(ev.type==='sync'&&ev.flying)planRest(ev.flying);
      if(ev.type==='shot'){side.shots.push(ev);planRest({k:room.state.S.k,x:ev.x,y:ev.y,yaw:ev.yaw,c:ev.c})}
      if(ev.type==='aim')side.aims.push({t:ctx.clock.now(),...ev});
    });
    return room.join(ctx.code);
  };
  // The local player shoots (returns false when the room refuses).
  side.shoot=(s)=>{const k=side.room.state.k;if(!side.room.shot(s))return false;side.trail.push(`${ctx.clock.now()%1e7} ${label} SHOOT k=${k}`);planRest({k,...s});return true};
  // The tab dies without a word (closed, crashed or reloading): the snapshot stays in its storage.
  side.kill=()=>{if(!side.alive)return;side.trail.push(`${ctx.clock.now()%1e7} ${label} KILLED`);side.alive=false;side.room.halt();try{side.transport.leave()}catch(e){}if(side.restId!==null){ctx.clock.clearTimeout(side.restId);side.restId=null}};
  side.have=()=>{const S=side.room&&side.room.state.S;return S?S.g+'#'+S.k+'#'+hashOf(S):'none'};
  return side;
}
export const agree=(a,b)=>a.have()!=='none'&&a.have()===b.have();
