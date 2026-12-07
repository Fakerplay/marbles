// Marbles: online play for two players (PLAN2 section 4, protocol version 1).
// Pure JavaScript: nothing from three.js or the DOM. The clock, the timers, the storage and the transport are injected,
// so the same file runs in a browser and headless in Node (tools/net/t_*.mjs).
// Choices made where the plan is silent are listed at the top of briefs/r2-interfaces.md.
export const PROTO=2;
// Every time constant, in milliseconds (tests shorten them).
export const T={
  tick:200,              // housekeeping interval: resends, pings, timeouts
  resend:1000,tries:8,   // reliable messages: resend interval and number of sends
  helloGap:1500,helloFast:3,helloSlow:3000,helloMin:800,   // hello: 3 times 1.5 s apart, then every 3 s; never more often than helloMin
  ping:5000,peerSilent:12000,                              // ping interval; peer counts as away after this long without any message
  vacant:30000,          // a silent peer that is still listed as present gives up its seat to a stranger only after this long
  resultWait:5000,       // the watcher waits this long after its own rest for the shooter's result
  holdMax:15000,         // a result that arrived mid-simulation is applied at the latest after this long (the game never called rested)
  reconnect:[1000,2000,4000,8000],reconnectFor:60000,      // own socket closed: retry delays (last one repeats) and when to give up
  roomRate:8,            // messages a second in one room, both directions together: aim messages give way so that shot, result, acks and a ping still fit
  joinTimeout:10000,     // a transport join that has not settled after this long counts as failed
};
export const LIM={xy:1900,size:4096,name:24};   // physics bounds (mm), largest message (bytes of JSON), longest name
const ALPHA='ABCDEFGHJKLMNPQRSTUVWXYZ',KEY='marbles.net.v2';
const RELIABLE={sync:1,full:1,start:1,shot:1,result:1,rematch:1};

export const q3=x=>Math.round(x*1000)/1000;
const z3=x=>q3(x)+0;   // the same rounding, with -0 turned into 0 so that both sides hold bit-identical numbers
export function makeCode(rnd=Math.random){let s='';for(let i=0;i<5;i++)s+=ALPHA[Math.min(ALPHA.length-1,Math.floor(rnd()*ALPHA.length))];return s}
export function normCode(text){
  if(typeof text!=='string')return null;
  let s=text.trim();const m=/[?&#]room=([A-Za-z]+)/.exec(s);if(m)s=m[1];
  s=s.toUpperCase();return/^[A-HJ-NP-Z]{5}$/.test(s)?s:null;
}
// FNV-1a, 32 bit, over the UTF-16 code units of JSON.stringify(S) (low byte, then the high byte when it is not zero).
export function hashOf(S){
  const s=JSON.stringify(S);let h=0x811c9dc5;
  for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);h=Math.imul(h^(c&255),16777619);if(c>255)h=Math.imul(h^(c>>8),16777619)}
  return(h>>>0).toString(16).padStart(8,'0');
}
export function diffGame(a,b){
  let maxErr=0,captures=false;const d=(p,q)=>{const e=Math.abs(p-q);if(e>maxErr)maxErr=e};
  if(!a||!b||a.m.length!==b.m.length)return{maxErr:Infinity,captures:true};
  for(let i=0;i<a.m.length;i++){d(a.m[i][0],b.m[i][0]);d(a.m[i][1],b.m[i][1]);if(a.m[i][2]!==b.m[i][2])captures=true}
  for(let i=0;i<2;i++){const p=a.pos[i],q=b.pos[i];if(!p!==!q)captures=true;else if(p){d(p[0],q[0]);d(p[1],q[1])}
    if(a.score[i]!==b.score[i])captures=true}
  return{maxErr,captures};
}

// ---------------------------------------------------------------- snapshots and messages
const fin=Number.isFinite,int=Number.isInteger,HEX=/^[0-9a-f]{16}$/,H8=/^[0-9a-f]{8}$/;
const str=(s,n)=>typeof s==='string'&&s.length<=n,inXY=v=>fin(v)&&Math.abs(v)<=LIM.xy,seatN=v=>v===0||v===1;
// Rebuild a snapshot with its keys in the one order every builder uses, every number of the game part rounded.
function canonGame(G){return{
  m:G.m.map(a=>[z3(a[0]),z3(a[1]),a[2]]),
  pos:[0,1].map(i=>G.pos[i]?[z3(G.pos[i][0]),z3(G.pos[i][1])]:null),
  score:[G.score[0],G.score[1]],
  st:[0,1].map(i=>({shots:G.st[i].shots,hits:G.st[i].hits,best:z3(G.st[i].best)})),
  x:canonX(G.x)}}
// the game's extras: each player's pouch of powers (ids 1..4, at most 2), the next power on the lid, the special (gold) marble,
// the rare marble and its look, and the bonus points from trick shots. A game made before the extras existed gets an empty set.
function canonX(x){x=x||{};return{pw:[0,1].map(i=>x.pw&&Array.isArray(x.pw[i])?x.pw[i].slice(0,2):[]),lid:x.lid|0,sp:x.sp===undefined?-1:x.sp,rr:x.rr===undefined?-1:x.rr,rs:x.rs|0,b:[0,1].map(i=>x.b?x.b[i]|0:0)}}
function validX(x,n){
  if(x===undefined)return true;
  if(!x||typeof x!=='object'||!Array.isArray(x.pw)||x.pw.length!==2||!int(x.lid)||x.lid<0||x.lid>1e4||!int(x.sp)||x.sp<-1||x.sp>=n||!int(x.rr)||x.rr<-1||x.rr>=n||!int(x.rs)||x.rs<0||x.rs>15||!Array.isArray(x.b)||x.b.length!==2)return false;
  for(let i=0;i<2;i++){const a=x.pw[i];if(!Array.isArray(a)||a.length>2||!a.every(v=>int(v)&&v>=1&&v<=4))return false;if(!int(x.b[i])||x.b[i]<0||x.b[i]>3*n)return false}
  return true}
function canonS(S){return{v:1,g:S.g,t:S.t,k:S.k,cur:S.cur,phase:S.phase,seats:[S.seats[0],S.seats[1]],names:[S.names[0],S.names[1]],by:S.by,sh:S.sh,game:canonGame(S.game)}}
function validGame(G){
  if(!G||!Array.isArray(G.m)||G.m.length<1||G.m.length>32||!Array.isArray(G.pos)||G.pos.length!==2||!Array.isArray(G.score)||G.score.length!==2||!Array.isArray(G.st)||G.st.length!==2)return false;
  for(const a of G.m)if(!Array.isArray(a)||a.length!==3||!inXY(a[0])||!inXY(a[1])||!(a[2]===-1||seatN(a[2])))return false;
  for(let i=0;i<2;i++){const p=G.pos[i],s=G.st[i];
    if(p!==null&&!(Array.isArray(p)&&p.length===2&&inXY(p[0])&&inXY(p[1])))return false;
    if(!int(G.score[i])||G.score[i]<0||G.score[i]>4*G.m.length)return false;   // (bonus points can lift a score above the marbles held)
    if(!s||!int(s.shots)||s.shots<0||!int(s.hits)||s.hits<0||!fin(s.best)||s.best<0)return false}
  return validX(G.x,G.m.length);
}
export function validSnap(S){
  return!!S&&S.v===1&&str(S.g,24)&&S.g.length>0&&fin(S.t)&&int(S.k)&&S.k>=0&&S.k<1e6&&seatN(S.cur)&&(S.phase==='aim'||S.phase==='over')
    &&Array.isArray(S.seats)&&S.seats.length===2&&HEX.test(S.seats[0])&&HEX.test(S.seats[1])&&S.seats[0]!==S.seats[1]
    &&Array.isArray(S.names)&&S.names.length===2&&str(S.names[0],LIM.name)&&str(S.names[1],LIM.name)
    &&(S.by===-1||seatN(S.by))&&(S.sh===-1||seatN(S.sh))&&(S.k>0||(S.by===-1&&S.sh===-1))&&validGame(S.game);
}
const validHave=h=>h===null||(!!h&&str(h.g,24)&&fin(h.t)&&int(h.k)&&h.k>=0&&H8.test(h.h)&&(h.a===0||h.a===1));
const validCalls=a=>Array.isArray(a)&&a.length>=1&&a.length<=3&&new Set(a).size===a.length&&a.every(id=>int(id)&&id>=-1&&id<32)&&(!a.includes(-1)||a.length===1);
const validFly=f=>validCalls(f?.calls)&&!!f&&int(f.k)&&f.k>=0&&inXY(f.x)&&inXY(f.y)&&fin(f.yaw)&&fin(f.c)&&f.c>=0&&f.c<=1&&(f.p===undefined||(int(f.p)&&f.p>=0&&f.p<=5));
const fly0=(k,f)=>({k,x:f.x,y:f.y,yaw:f.yaw,c:f.c,p:f.p|0,calls:f.calls.slice()});
// Structure, types, ranges and size of one incoming message. Returns the message, or null. (Who may send what, and for
// which turn, depends on the state of the room and is checked there.)
export function validate(msg){
  try{
    const m=msg;
    if(!m||typeof m!=='object'||m.v!==PROTO||typeof m.t!=='string'||!HEX.test(m.from)||!int(m.i)||m.i<0||!Number.isSafeInteger(m.i))return null;
    if(JSON.stringify(m).length>LIM.size)return null;
    switch(m.t){
      case'hello':return validHave(m.have)?m:null;
      case'sync':return HEX.test(m.to)&&validSnap(m.S)&&(m.flying===null||validFly(m.flying))?m:null;
      case'full':return HEX.test(m.to)?m:null;
      case'start':return validSnap(m.S)&&m.S.k===0&&(m.prev===null||str(m.prev,24))?m:null;
      case'aim':return int(m.k)&&m.k>=0&&fin(m.yaw)&&fin(m.cock)&&m.cock>=0&&m.cock<=1&&(m.sk===undefined||(int(m.sk)&&m.sk>=0&&m.sk<64))?m:null;
      case'emote':return int(m.e)&&m.e>=0&&m.e<16?m:null;
      case'shot':return validFly(m)?m:null;
      case'result':return int(m.k)&&m.k>=0&&validSnap(m.S)&&m.S.k===m.k+1&&seatN(m.S.by)&&m.S.by===m.S.sh?m:null;
      case'rematch':return str(m.g,24)?m:null;
      case'ping':return m.have!==null&&validHave(m.have)?m:null;
      case'bye':return m;
      case'ack':return HEX.test(m.to)&&int(m.a)&&m.a>=0?m:null;
    }
    return null;
  }catch(e){return null}
}
// Which of two snapshots wins (PLAN2: newer game, then higher k, then the one computed by its shooter). a,b = {g,t,k,h,a}.
// The last line is a tie-break the plan does not need to name: it only makes the order total.
function cmpHave(a,b){
  if(a.g!==b.g){if(a.t!==b.t)return a.t>b.t?1:-1;return a.g>b.g?1:-1}
  if(a.k!==b.k)return a.k>b.k?1:-1;
  if(a.h===b.h)return 0;
  if(a.a!==b.a)return a.a?1:-1;
  return a.h>b.h?1:-1;
}
const gameNo=g=>{const n=parseInt(String(g).split('.')[1],10);return n>=0?n:0};

// ---------------------------------------------------------------- configuration
export async function loadConfig(url='online.json',fetchFn){
  const none={transport:'none',url:'',key:'',aimHz:6,graceS:60};
  try{
    const f=fetchFn||globalThis.fetch;if(!f)return none;
    const r=await f(url,{cache:'no-store'});if(!r||!r.ok)return none;
    const c=await r.json();if(!c||typeof c!=='object')return none;
    const out={...none,aimHz:fin(c.aimHz)?Math.min(6,Math.max(1,c.aimHz)):6,graceS:fin(c.graceS)?Math.min(600,Math.max(5,c.graceS)):60};
    if(c.transport==='supabase'&&typeof c.url==='string'&&/^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(c.url)&&typeof c.key==='string'&&c.key.length>=20&&c.key.length<=600&&!/\s/.test(c.key))
      return{...out,transport:'supabase',url:c.url.replace(/\/+$/,''),key:c.key};
    if(c.transport==='relay'&&typeof c.url==='string'&&/^wss?:\/\/[^\s]+$/i.test(c.url))return{...out,transport:'relay',url:c.url.replace(/\/+$/,'')};
    return c.transport==='none'?out:none;
  }catch(e){return none}
}
// The transport for a configuration; null for 'none'. The Supabase adapter and its client library are loaded only here.
export async function createTransport(cfg){
  if(!cfg||cfg.transport==='none')return null;
  if(cfg.transport==='relay')return relayTransport(cfg.url);
  if(cfg.transport==='supabase'){const mod=await import('./net_supabase.js');return mod.supabaseTransport(cfg)}
  return null;
}

// ---------------------------------------------------------------- the room
export function createRoom({transport,clock,storage,cfg,newGame,pid,name,rnd=Math.random}){
  cfg={aimHz:6,graceS:60,...(cfg||{})};
  const now=()=>clock.now();
  const subs=new Set();
  const emit=(type,data)=>{const e={type,...data};for(const f of[...subs]){try{f(e)}catch(err){lastError='listener: '+(err&&err.message);if(globalThis.console)console.error(err)}}};
  const hex=n=>{let s='';for(let i=0;i<n;i++)s+='0123456789abcdef'[Math.floor(rnd()*16)&15];return s};
  const readStore=()=>{try{const o=JSON.parse(storage.getItem(KEY)||'null');return o&&typeof o==='object'?o:null}catch(e){return null}};
  const st0=readStore();
  const me={pid:pid||(st0&&HEX.test(st0.pid)?st0.pid:hex(16)),name:String(name||'').slice(0,LIM.name),t0:0};
  let code=null,S=null,h=null,seat=-1;
  let conn='off';          // off | connecting | open | closed (reconnecting) | lost | full | left
  let everOpen=false,joinGen=0,dead=false;
  let members=[];          // presence, ordered by (t0,pid)
  let heard=0,peerBye=false,awaySince=null,wasAway=false,gotPresence=false;
  let n=0;                 // own message counter; starts from the clock so that a reloaded tab never reuses a number
  const pend=new Map();    // reliable messages not yet acknowledged: i -> {m,tries,next}
  const seen=new Map();    // reliable messages already handled: 'from:i' -> true (bounded)
  let flying=null;         // the shot of turn S.k in flight: {k,x,y,yaw,c}
  let sim=false;           // the game is simulating `flying` and has not called rested() yet
  let held=null,heldAt=0;  // the shooter's result, received while the game was still simulating
  let own=null,ownAt=0;    // the watcher's own result, waiting for the shooter's
  let tentative=false,startI=-1;   // own first snapshot, not yet confirmed by the other seat
  let settled=false;               // the other seat is known to hold my snapshot; no shot of mine before that
  let myRe=null,peerRe=null;
  let asking=false,helloN=0,helloNext=0,helloLast=-1e9,helloNull=new Set();
  let lastPing=0,reconn=null,tickId=null;
  let aimSent=null,aimSentAt=-1e9,aimNext=null,aimTimer=null,emoteAt=-1e9;
  const traffic=[];        // times of the messages of the last second, sent and received
  const tally=()=>{const t=now();traffic.push(t);while(traffic.length&&t-traffic[0]>=1000)traffic.shift()};
  let corrections=0,sent=0,received=0,lastError=null,lastStatus='off',lastAway=-1,lastPeerName=null;

  const haveOf=()=>S?{g:S.g,t:S.t,k:S.k,h,a:S.by===S.sh?1:0}:null;
  const peerPid=()=>S&&seat>=0?S.seats[1-seat]:null;
  const present=p=>members.some(m=>m.pid===p);
  const peerAway=()=>{const p=peerPid();return!p||!present(p)||peerBye||now()-heard>T.peerSilent};
  function persist(){try{storage.setItem(KEY,JSON.stringify(code?{pid:me.pid,code,seat,S}:{pid:me.pid}))}catch(e){}}
  function setS(next){S=next;h=S?hashOf(S):null;seat=S?S.seats.indexOf(me.pid):-1;persist()}
  function clearTurn(){flying=null;sim=false;held=null;own=null}

  function raw(t,fields){
    if(n===0)n=(Math.floor(now())%1e9)*1000;
    const m={v:PROTO,t,from:me.pid,i:n++,...fields};
    if(RELIABLE[t])pend.set(m.i,{m,tries:0,next:0});
    if(conn==='open'){try{transport.send(m);sent++;tally()}catch(e){lastError='send: '+(e&&e.message)}
      if(RELIABLE[t]){const p=pend.get(m.i);p.tries=1;p.next=now()+T.resend}}
    return m.i;
  }
  const ack=m=>raw('ack',{to:m.from,a:m.i});
  const sendSync=to=>raw('sync',{to,S,flying:flying&&flying.k===S.k?flying:null});
  function ask(force){   // say hello now (I may be behind), not more often than helloMin
    asking=true;if(!force&&now()-helloLast<T.helloMin)return;
    if(conn!=='open')return;
    helloLast=now();raw('hello',{have:haveOf()});
  }

  // -------- status
  function statusNow(){
    if(conn==='off')return'off';if(conn==='left')return'closed';if(conn==='full')return'full';if(conn==='lost')return'lost';
    if(conn!=='open')return everOpen||reconn?'reconnecting':'connecting';
    if(!S||seat<0)return members.length>1?'starting':'waiting';
    if(peerAway())return awaySince!==null&&now()-awaySince>=cfg.graceS*1000?'peer-left':'peer-away';
    if(S.phase==='over')return myRe===S.g&&peerRe===S.g?'starting':'over';
    return'playing';
  }
  function awayS(){return awaySince===null?0:Math.max(0,Math.ceil(cfg.graceS-(now()-awaySince)/1000))}
  function refresh(){
    if(conn==='open'&&S&&seat>=0){
      const away=peerAway();
      if(away&&awaySince===null)awaySince=now();
      if(!away&&awaySince!==null){awaySince=null;if(wasAway){settled=false;asking=true;helloNext=now()+T.helloGap}}   // the peer is back: compare notes (its own hello usually comes first)
      wasAway=away;
    }else if(conn==='open'){awaySince=null;wasAway=false}
    const s=statusNow(),a=s==='peer-away'?awayS():0,pn=S&&seat>=0?S.names[1-seat]:null;
    if(s!==lastStatus||a!==lastAway||pn!==lastPeerName){lastStatus=s;lastAway=a;lastPeerName=pn;emit('status',{status:s,awayS:a,peer:state().peer})}
  }
  function state(){
    const s=statusNow(),p=peerPid();
    return{status:s,code,seat,k:S?S.k:0,cur:S?S.cur:-1,myTurn:!!S&&seat>=0&&S.phase==='aim'&&S.cur===seat&&!flying&&settled&&!tentative,
      peer:{present:!!p&&conn==='open'&&!peerAway(),name:S&&seat>=0?S.names[1-seat]:'',awayS:s==='peer-away'?awayS():0},
      S,flying,pid:me.pid,corrections,sent,received,lastError};
  }

  // -------- snapshots
  function replace(next,fly,reason){   // take a whole snapshot from the other side: the table is replaced
    setS(canonS(next));clearTurn();tentative=false;asking=false;settled=true;
    if(S.phase!=='over'){myRe=peerRe=null}
    if(fly&&fly.k===S.k&&S.phase==='aim'){flying=fly0(fly.k,fly);sim=true}
    emit('sync',{S,flying,reason});
  }
  function finishTurn(next,mine){      // the turn is over with this snapshot (the shooter's, or my own provisional one)
    let corrected=false,maxErr=0;
    if(mine){const d=diffGame(mine.game,next.game);maxErr=d.maxErr;corrected=d.maxErr>0.5||d.captures||mine.cur!==next.cur||mine.phase!==next.phase}
    if(corrected)corrections++;
    setS(canonS(next));clearTurn();settled=S.by===S.sh;if(!settled)asking=true;
    emit('adopt',{S,corrected,maxErr,provisional:S.by!==S.sh});
  }
  function hostStart(prev){
    const no=prev?gameNo(prev)+1:0,starter=no%2;
    let seats,names;
    if(prev){seats=S.seats;names=S.names}
    else{seats=[members[0].pid,members[1].pid];names=[members[0].name||'',members[1].name||'']}
    const S0=canonS({v:1,g:hex(6)+'.'+no,t:Math.floor(now()),k:0,cur:starter,phase:'aim',seats,names,by:-1,sh:-1,game:newGame(starter)});
    setS(S0);clearTurn();myRe=peerRe=null;asking=false;heard=now();peerBye=false;
    tentative=!prev;settled=false;startI=raw('start',{S,prev:prev||null});
    emit('start',{S,seat});
  }
  function tryRematch(){if(S&&S.phase==='over'&&seat===0&&myRe===S.g&&peerRe===S.g&&conn==='open')hostStart(S.g)}

  // -------- incoming
  function onMessage(msg){
    if(dead)return;
    const m=validate(msg);if(!m||m.from===me.pid)return;
    received++;if(S&&seat>=0&&S.seats.indexOf(m.from)>=0)tally();
    const p=peerPid();if(p&&m.from===p){heard=now();if(m.t!=='bye')peerBye=false}
    if(m.t==='ack'){if(m.to===me.pid){const q=pend.get(m.a);if(q){pend.delete(m.a);if(m.a===startI)tentative=false;if(p&&m.from===p&&(q.m.t==='sync'||q.m.t==='start'||q.m.t==='result')&&q.m.S&&hashOf(q.m.S)===h)settled=true}}refresh();return}
    if(RELIABLE[m.t]){
      if(m.to&&m.to!==me.pid)return;
      const key=m.from+':'+m.i;
      if(seen.has(key)){ack(m);return}
      if(handle(m)){seen.set(key,1);if(seen.size>600){const it=seen.keys();for(let j=0;j<200;j++)seen.delete(it.next().value)}ack(m)}
    }else handle(m);
    refresh();
  }
  // Returns true when the message is dealt with (applied, or of no further use); false when it is ahead of me and should come again.
  function handle(m){
    const p=peerPid(),fromPeer=!!p&&m.from===p;
    switch(m.t){
      case'hello':{
        if(!S||seat<0){if(m.have===null)helloNull.add(m.from);return true}
        if(fromPeer){
          const c=m.have?cmpHave(haveOf(),m.have):1;
          if(c<0)ask(tentative);else if(c===0&&m.have&&!flying){settled=true;asking=false;raw('ping',{have:haveOf()})}   // same snapshot, nothing in flight: a ping says so
          else{if(c===0&&m.have){settled=true;asking=false}sendSync(m.from)}
          if(m.have&&m.have.g===S.g)tentative=false;
        }else if(!present(p)||peerBye||now()-heard>T.vacant){            // a stranger takes the vacant seat
          const seats=[...S.seats],names=[...S.names],mem=members.find(x=>x.pid===m.from);
          seats[1-seat]=m.from;names[1-seat]=mem&&mem.name?String(mem.name).slice(0,LIM.name):'';
          setS(canonS({...S,seats,names}));heard=now();peerBye=false;pend.forEach((q,i)=>{if(q.m.t!=='sync')pend.delete(i)});
          sendSync(m.from);
        }else if(seat===0&&!peerAway())raw('full',{to:m.from});
        return true}
      case'sync':{
        if(m.S.seats.indexOf(me.pid)<0||m.S.seats.indexOf(m.from)<0)return true;
        const next=canonS(m.S),nh={g:next.g,t:next.t,k:next.k,h:hashOf(next),a:next.by===next.sh?1:0};
        if(!S||seat<0||tentative){replace(next,m.flying,S?'authoritative':'join');heard=now();peerBye=false;return true}
        const c=cmpHave(nh,haveOf());
        if(c>0){
          if(next.g===S.g&&next.k===S.k+1&&S.cur!==seat&&(own||sim||flying))finishTurn(next,own);   // the result I was waiting for, by another road
          else replace(next,m.flying,next.g===S.g&&next.k===S.k?'authoritative':'behind');
        }else if(c===0){
          asking=false;settled=true;
          if(m.flying&&m.flying.k===S.k&&!flying&&S.phase==='aim'){
            flying=fly0(S.k,m.flying);sim=true;
            if(S.cur===seat)emit('sync',{S,flying,reason:'resume'});else emit('shot',{...flying});
          }
        }
        return true}
      case'full':
        if(S&&seat>=0&&S.seats.indexOf(m.from)<0)return true;
        conn='full';code=null;setS(null);clearTurn();stop();try{transport.leave()}catch(e){}
        return true;
      case'start':{
        const N=m.S;
        if(N.seats.indexOf(me.pid)<0||N.seats[0]!==m.from)return true;
        if(S&&seat>=0&&S.g===N.g)return true;
        const accept=!S||seat<0||(tentative?(N.t<S.t||(N.t===S.t&&N.g<S.g)):(S.phase==='over'&&m.prev===S.g&&S.seats.indexOf(m.from)>=0));
        if(!accept){if(S.seats.indexOf(m.from)>=0||tentative)sendSync(m.from);return true}
        setS(canonS(N));clearTurn();tentative=false;asking=false;settled=true;myRe=peerRe=null;heard=now();peerBye=false;
        emit('start',{S,seat});
        return true}
      case'aim':
        if(S&&fromPeer&&S.phase==='aim'&&S.cur===1-seat&&m.k===S.k&&!flying)emit('aim',{yaw:m.yaw,cock:m.cock,sk:m.sk});
        return true;
      case'emote':
        if(S&&fromPeer)emit('emote',{e:m.e});
        return true;
      case'shot':{
        if(!S||!fromPeer)return true;
        if(m.k<S.k||S.phase!=='aim'||S.cur!==1-seat)return m.k<=S.k;
        if(m.k>S.k)return false;
        if(flying)return true;
        flying=fly0(m.k,m);sim=true;
        emit('shot',{...flying});
        return true}
      case'result':{
        const N=m.S;
        if(!S||!fromPeer||N.g!==S.g||N.seats[0]!==S.seats[0]||N.seats[1]!==S.seats[1]||N.sh!==1-seat)return true;
        if(N.k===S.k){           // I went on alone with my own (provisional) result; the shooter's own result wins
          if(S.by!==S.sh&&hashOf(canonS(N))!==h)replace(N,null,'authoritative');
          return true}
        if(m.k<S.k)return true;
        if(m.k>S.k){ask();return false}
        if(S.cur!==1-seat||S.phase!=='aim')return true;
        if(sim){held=N;heldAt=now()}else finishTurn(N,own);
        return true}
      case'rematch':
        if(!S||!fromPeer)return true;
        if(m.g!==S.g)return gameNo(m.g)<=gameNo(S.g)||S.phase==='over';
        if(S.phase!=='over')return false;
        if(peerRe!==S.g){peerRe=S.g;emit('rematch-offer',{g:S.g})}
        tryRematch();
        return true;
      case'ping':{
        if(!S||!fromPeer)return true;
        const c=cmpHave(haveOf(),m.have);
        if(c===0){asking=false;tentative=false;settled=true}
        else if(c<0){const transient=m.have.g===S.g&&m.have.k===S.k+1&&(sim||own||held);if(!transient)ask()}
        return true}
      case'bye':if(fromPeer)peerBye=true;return true;
    }
    return true;
  }

  // -------- time
  function tick(){
    tickId=null;if(dead)return;
    const t=now();
    if(reconn&&conn==='closed'&&t>=reconn.next){
      if(t-reconn.since>=T.reconnectFor){conn='lost';reconn=null;refresh();stop();return}
      connect();
    }
    if(conn==='open'){
      for(const[i,q]of pend){if(t<q.next)continue;if(q.tries>=T.tries){pend.delete(i);continue}
        try{transport.send(q.m);sent++;tally()}catch(e){}q.tries++;q.next=t+T.resend}
      if(S&&seat>=0&&t-lastPing>=T.ping){lastPing=t;raw('ping',{have:haveOf()})}
      if((!S||seat<0||asking)&&members.length>1&&t>=helloNext){
        if(!S&&members[0].pid===me.pid&&(helloN>=T.helloFast||members.every(x=>x.pid===me.pid||helloNull.has(x.pid))))hostStart(null);
        else{helloLast=t;raw('hello',{have:haveOf()});helloN++;helloNext=t+(helloN<T.helloFast?T.helloGap:helloN===T.helloFast?T.helloGap:T.helloSlow)}
      }
      if(!S&&members.length>1&&members[0].pid===me.pid&&helloN>0&&members.every(x=>x.pid===me.pid||helloNull.has(x.pid)))hostStart(null);
      if(own&&t-ownAt>=T.resultWait){if(gotPresence&&peerAway())finishTurn(own,null);else{ownAt=t;ask(true)}}
      if(held&&t-heldAt>=T.holdMax){const N=held;finishTurn(N,null)}
    }
    refresh();
    tickId=clock.setTimeout(tick,T.tick);
  }
  function stop(){if(tickId!==null){clock.clearTimeout(tickId);tickId=null}if(aimTimer!==null){clock.clearTimeout(aimTimer);aimTimer=null}}
  function closed(detail){
    if(dead||conn==='left'||conn==='full'||conn==='lost'||conn==='off')return;
    if(detail)lastError=String(detail);
    joinGen++;members=[];
    if(!reconn)reconn={since:now(),n:0,next:now()+T.reconnect[0]};
    else{reconn.n++;reconn.next=now()+T.reconnect[Math.min(reconn.n,T.reconnect.length-1)]}
    conn='closed';refresh();
  }
  function connect(){
    const gen=++joinGen;conn='connecting';let done=false;
    const fail=e=>{if(done||gen!==joinGen)return;done=true;clock.clearTimeout(to);try{transport.leave()}catch(x){}closed(e&&e.message||e||'join failed');return false};
    const to=clock.setTimeout(()=>fail('join timed out'),T.joinTimeout);
    let pr;try{pr=transport.join(code,{pid:me.pid,t0:me.t0,name:me.name})}catch(e){pr=Promise.reject(e)}
    return Promise.resolve(pr).then(()=>{
      if(done||gen!==joinGen||dead)return false;done=true;clock.clearTimeout(to);
      const first=!everOpen;conn='open';everOpen=true;reconn=null;heard=now();peerBye=false;lastPing=now();
      helloN=0;helloNext=now();helloNull=new Set();asking=!!S;settled=false;gotPresence=false;if(own)ownAt=now();if(held)heldAt=now();
      for(const q of pend.values()){q.tries=Math.min(q.tries,T.tries-3);q.next=now()}
      if(first&&S)emit('sync',{S,flying:null,reason:'restore'});
      refresh();return true;
    },fail);
  }

  transport.onMessage(onMessage);
  transport.onPresence(list=>{
    if(dead||!Array.isArray(list))return;
    members=list.filter(x=>x&&HEX.test(x.pid)&&fin(x.t0)).map(x=>({pid:x.pid,t0:x.t0,name:typeof x.name==='string'?x.name.slice(0,LIM.name):''}))
      .sort((a,b)=>a.t0-b.t0||(a.pid<b.pid?-1:a.pid>b.pid?1:0));
    gotPresence=true;
    const p=peerPid();if(p&&present(p)&&awaySince!==null&&!peerBye&&now()-heard>T.peerSilent)heard=now()-T.peerSilent+T.ping+T.tick*2;   // back in the room: allow one ping interval
    refresh();
  });
  transport.onStatus((s,detail)=>{if(s==='closed'&&(conn==='open'||conn==='connecting'))closed(detail||'connection closed')});

  // -------- the game's side
  const room={
    get state(){return state()},
    get pid(){return me.pid},
    on(fn){subs.add(fn);return()=>subs.delete(fn)},
    // Join a room by code (or by a whole link). Resolves true when the connection is open, false when the first try failed
    // (the room then keeps trying by the reconnect schedule) and null for an invalid code.
    async join(text){
      const c=normCode(text);if(!c||dead)return null;
      if(conn!=='off'&&conn!=='left'&&conn!=='full'&&conn!=='lost')return false;
      code=c;me.t0=Math.floor(now());everOpen=false;reconn=null;pend.clear();clearTurn();myRe=peerRe=null;tentative=false;
      const st=readStore();
      if(st&&st.code===c&&st.pid===me.pid&&validSnap(st.S)&&st.S.seats.indexOf(me.pid)>=0)setS(canonS(st.S));else setS(null);
      const pr=connect();refresh();if(tickId===null)tickId=clock.setTimeout(tick,T.tick);
      return pr;
    },
    // Leave for good: tells the other side, forgets the room and its snapshot (the tab's id is kept).
    leave(){
      if(conn==='open')raw('bye',{});
      stop();conn='left';joinGen++;try{transport.leave()}catch(e){}
      code=null;S=null;h=null;seat=-1;clearTurn();pend.clear();persist();refresh();
    },
    // pagehide: tell the other side at once, keep everything (the page may come back).
    bye(){if(conn==='open')raw('bye',{})},
    // Stop without a word and keep the stored snapshot: what a closed or reloaded tab amounts to. For tests and unload.
    halt(){dead=true;stop();joinGen++},
    aim(a){
      if(!a||!fin(a.yaw)||!fin(a.cock)||!state().myTurn||lastStatus!=='playing')return false;
      aimNext={yaw:Math.round(a.yaw*1e4)/1e4,cock:Math.min(1,Math.max(0,Math.round(a.cock*1e3)/1e3)),sk:int(a.sk)&&a.sk>=0&&a.sk<64?a.sk:undefined};
      const gap=1000/cfg.aimHz,flush=()=>{
        aimTimer=null;const v=aimNext;aimNext=null;
        if(!v||!S||S.cur!==seat||flying||conn!=='open'||(aimSent&&aimSent.k===S.k&&aimSent.yaw===v.yaw&&aimSent.cock===v.cock))return;
        const t=now();while(traffic.length&&t-traffic[0]>=1000)traffic.shift();
        if(traffic.length>=T.roomRate-3){aimNext=v;aimTimer=clock.setTimeout(flush,traffic[0]+1001-t);return}   // the room is busy: this aim waits
        aimSent={k:S.k,yaw:v.yaw,cock:v.cock};aimSentAt=now();raw('aim',v.sk===undefined?{k:S.k,yaw:v.yaw,cock:v.cock}:{k:S.k,yaw:v.yaw,cock:v.cock,sk:v.sk});
      };
      if(aimTimer!==null)return true;
      const wait=aimSentAt+gap-now();
      if(wait<=0)flush();else aimTimer=clock.setTimeout(flush,wait);
      return true;
    },
    // The local player launches: the exact arguments of physics.launchShot. Returns false when it is not this player's shot to take.
    shot(s){
      if(!s||!state().myTurn||statusNow()!=='playing'||!validFly({k:S.k,x:s.x,y:s.y,yaw:s.yaw,c:s.c,p:s.p|0,calls:s.calls}))return false;
      flying=fly0(S.k,s);sim=true;aimNext=null;
      raw('shot',{...flying});refresh();
      return true;
    },
    // The game's simulation of the shot in flight has come to rest, on either side. next = {cur,phase,game} as this side computed it.
    rested(next){
      if(!S||seat<0||!flying||!sim||flying.k!==S.k||!next||!seatN(next.cur)||(next.phase!=='aim'&&next.phase!=='over')||!validGame(next.game))return false;
      sim=false;
      const N=canonS({v:1,g:S.g,t:S.t,k:S.k+1,cur:next.cur,phase:next.phase,seats:S.seats,names:S.names,by:seat,sh:S.cur,game:next.game});
      if(S.cur===seat){const k=S.k;setS(N);clearTurn();raw('result',{k,S});emit('adopt',{S,corrected:false,maxErr:0,provisional:false})}
      else if(held){const R=held;finishTurn(R,N)}
      else{own=N;ownAt=now()}
      refresh();return true;
    },
    // An emote (0..15) for the friend: at most one every 1.2 s, dropped when the room is busy or not open.
    emote(e){
      if(!int(e)||e<0||e>=16||!S||seat<0||conn!=='open')return false;
      const t=now();if(t-emoteAt<1200)return false;
      while(traffic.length&&t-traffic[0]>=1000)traffic.shift();if(traffic.length>=T.roomRate-2)return false;
      emoteAt=t;raw('emote',{e});return true;
    },
    rematch(){
      if(!S||seat<0||S.phase!=='over'||myRe===S.g)return false;
      myRe=S.g;raw('rematch',{g:S.g});tryRematch();refresh();return true;
    },
  };
  return room;
}

// ---------------------------------------------------------------- transports
// Interface: join(room,{pid,t0,name}) -> Promise, send(msg), leave(), onMessage(fn), onPresence(fn), onStatus(fn).
// A transport never echoes a message to its sender and never reconnects by itself.

// In-memory hub for tests, driven by the injected clock. latency in ms; loss, dup and reorder are probabilities per delivery.
export function createMockHub({seed=1,latency=[0,0],loss=0,dup=0,reorder=0,clock}){
  let s=(seed>>>0)||1;const rnd=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296};
  const rooms=new Map(),cut=new Set(),ends=new Set();
  const stats={sent:0,delivered:0,dropped:0,maxSize:0,byType:{}};
  const lat=()=>latency[0]+rnd()*(latency[1]-latency[0]);
  const list=r=>[...(rooms.get(r)||[])].map(e=>({...e.info}));
  const announce=r=>{for(const e of rooms.get(r)||[])clock.setTimeout(()=>{if(e.open)e.p(list(r))},lat())};
  function drop(e,why){if(!e.open)return;e.open=false;const set=rooms.get(e.room);if(set){set.delete(e);announce(e.room)}if(why)e.s('closed',why)}
  return{
    stats,rnd,
    cut(pid){cut.add(pid);for(const e of ends)if(e.info&&e.info.pid===pid)drop(e,'cut')},
    heal(pid){cut.delete(pid)},
    members:r=>list(r),
    connect(){
      const e={open:false,room:null,info:null,m(){},p(){},s(){}};ends.add(e);
      return{
        join(room,info){
          drop(e);e.s('connecting');
          return new Promise((res,rej)=>clock.setTimeout(()=>{
            if(cut.has(info.pid)){e.s('closed','unreachable');rej(new Error('unreachable'));return}
            e.open=true;e.room=room;e.info={pid:info.pid,t0:info.t0,name:info.name};
            if(!rooms.has(room))rooms.set(room,new Set());rooms.get(room).add(e);
            e.s('open');announce(room);res();
          },lat()));
        },
        send(msg){
          if(!e.open)return;
          const text=JSON.stringify(msg===undefined?null:msg),ty=msg&&msg.t;stats.sent++;stats.byType[ty]=(stats.byType[ty]||0)+1;if(text.length>stats.maxSize&&validate(msg))stats.maxSize=text.length;
          for(const o of rooms.get(e.room)||[]){
            if(o===e)continue;
            const go=()=>{if(rnd()<loss){stats.dropped++;return}
              clock.setTimeout(()=>{if(o.open&&o.room===e.room){stats.delivered++;o.m(JSON.parse(text))}},lat()+(rnd()<reorder?rnd()*2*latency[1]:0))};
            go();if(rnd()<dup)go();
          }
        },
        leave(){drop(e)},
        onMessage(f){e.m=f},onPresence(f){e.p=f},onStatus(f){e.s=f},
      };
    },
  };
}

// WebSocket to the test relay (tools/net/relay.mjs). Works in a browser and in Node 22 (global WebSocket).
export function relayTransport(url,WS=globalThis.WebSocket){
  let ws=null,hb=null,onM=()=>{},onP=()=>{},onS=()=>{};
  const shut=()=>{const w=ws;ws=null;if(hb){clearInterval(hb);hb=null}if(w){try{w.close()}catch(e){}}};
  return{
    join(room,info){
      shut();onS('connecting');
      return new Promise((res,rej)=>{
        const w=ws=new WS(url.replace(/\/+$/,'')+'/'+room);let opened=false;
        w.onopen=()=>{if(w!==ws)return;opened=true;w.send(JSON.stringify({sys:'join',pid:info.pid,t0:info.t0,name:info.name}));
          hb=setInterval(()=>{try{w.send('{"sys":"hb"}')}catch(e){}},3000);onS('open');res()};
        w.onmessage=ev=>{if(w!==ws)return;let m;try{m=JSON.parse(ev.data)}catch(e){return}
          if(m&&m.sys==='presence')onP(m.members);else if(m&&!m.sys)onM(m)};
        w.onclose=w.onerror=()=>{if(w!==ws)return;shut();onS('closed','relay connection closed');if(!opened)rej(new Error('relay unreachable'))};
      });
    },
    send(msg){if(ws&&ws.readyState===1)ws.send(JSON.stringify(msg))},
    leave(){shut()},
    onMessage(f){onM=f},onPresence(f){onP=f},onStatus(f){onS=f},
  };
}

// Group rooms have a fixed roster. The host publishes the board after accepting
// the active seat's result. Repeating the latest board also repairs missed broadcasts.
export function createGroupRoom({transport,storage,newGame,capacity,created}){
  const listeners=new Set();
  const emit=(type,data={})=>listeners.forEach(fn=>fn({type,...data}));
  let members=[],board=null,host=null,flight=null,pending=null,timer=null,code;
  let pid,sequence=0,lastAim=0,status='connecting',closed=false;
  const votes=new Set();
  const send=(type,data={})=>transport.send({group:1,type,from:pid,...data});
  function refresh(){
    const present=new Set(members.map(m=>m.pid));
    status=!board?'waiting':!board.seats.includes(pid)?'full':
      board.seats.some(id=>!present.has(id))?'peer-left':board.phase==='over'?'over':'playing';
    emit('status',{status,awayS:0});
    if(!board)emit('lobby',{count:Math.min(capacity,present.size),capacity});
  }
  function publish(){if(board&&pid===host)send('board',{board,flight})}
  function adopt(next){
    if(!next.seats.includes(pid)){status='full';emit('status',{status});return}
    const fresh=!board||next.g!==board.g;
    if(!fresh&&next.k<=board.k)return;
    board=next;flight=pending=null;votes.clear();
    if(created)storage.setItem(code+".board",JSON.stringify(board));
    refresh();emit(fresh?'start':'adopt',{S:board});
  }
  function start(seats){
    sequence++;
    adopt({v:1,g:Date.now()+'-'+sequence,k:0,cur:(sequence-1)%capacity,
      phase:'aim',sh:-1,seats,game:newGame(capacity)});
    publish();
  }
  function finish(from,k,result){
    if(pid!==host||!board||k!==board.k||from!==board.seats[board.cur]||
       result?.cur!==(board.cur+1)%capacity||!['aim','over'].includes(result.phase)||
       !validGroupGame(result.game,capacity))return;
    adopt({...board,...result,k:k+1,sh:board.cur});publish();
  }
  function receiveShot(data){
    if(!data||!board||flight||data.k!==board.k||!validGroupShot(data,capacity))return;
    flight=data;emit('shot',data);
  }
  transport.onPresence(list=>{
    members=list;
    if(!board&&created&&list.some(m=>m.pid===pid)&&list.length>=capacity){
      const rest=list.filter(m=>m.pid!==pid).sort((a,b)=>a.t0-b.t0||a.pid.localeCompare(b.pid));
      start([pid,...rest.slice(0,capacity-1).map(m=>m.pid)]);
    }else refresh();
  });
  transport.onMessage(m=>{
    if(!m||m.group!==1||closed)return;
    if(m.type==='board'){
      const b=m.board;
      if(created||!b||!Array.isArray(b.seats)||b.seats.length!==capacity||
        new Set(b.seats).size!==capacity||b.seats[0]!==m.from||(host&&host!==m.from)||
        !Number.isInteger(b.cur)||b.cur<0||b.cur>=capacity||!Number.isInteger(b.k)||
        !validGroupGame(b.game,capacity))return;
      if(board&&b.g!==board.g&&b.k!==0)return;
      host=m.from;adopt(b);
      if(board?.g===b.g&&board.k===b.k&&m.flight&&board.seats[board.cur]!==pid)receiveShot(m.flight);
      return;
    }
    if(!board||m.g!==board.g||!board.seats.includes(m.from))return;
    const seat=board.seats.indexOf(m.from);
    if(m.type==='result')finish(m.from,m.k,m.result);
    if(m.type==='shot'&&seat===board.cur)receiveShot(m.shot);
    if(m.type==='aim'&&seat===board.cur&&m.k===board.k&&fin(m.yaw)&&fin(m.cock))emit('aim',m);
    if(m.type==='emote'&&int(m.e)&&m.e>=0&&m.e<10)emit('emote',{seat,e:m.e});
    if(m.type==='rematch'&&pid===host&&board.phase==='over'){votes.add(m.from);if(votes.size===capacity)start(board.seats)}
  });
  transport.onStatus(s=>{if(s==='closed'&&!closed){status='lost';emit('status',{status})}});
  const halt=()=>{closed=true;clearInterval(timer);transport.leave()};
  return {
    get pid(){return pid},get state(){return {S:board,status,myTurn:status==='playing'&&board.seats[board.cur]===pid}},
    on(fn){listeners.add(fn);return()=>listeners.delete(fn)},
    async join(room){
      code='party-'+room;
      pid=storage.getItem(code)||crypto.randomUUID();storage.setItem(code,pid);
      created=created||storage.getItem(code+'.host')===pid;
      if(created){
        host=pid;storage.setItem(code+'.host',pid);
        const saved=storage.getItem(code+'.board');
        if(saved){try{const b=JSON.parse(saved);if(b.seats[0]===pid&&validGroupGame(b.game,capacity))adopt(b)}catch{}}
      }
      await transport.join(code,{pid,t0:Date.now(),name:'Player'});
      timer=setInterval(()=>{publish();if(pending)send('result',pending);if(votes.has(pid)&&pid!==host)send('rematch',{g:board.g})},1200);
    },
    shot(s){if(!this.state.myTurn||flight)return false;flight={...s,k:board.k};
      send('shot',{g:board.g,shot:flight});return true},
    rested(result){if(board.seats[board.cur]!==pid)return;
      if(pid===host)finish(pid,board.k,result);
      else{pending={g:board.g,k:board.k,result};send('result',pending)}},
    aim(a){if(!this.state.myTurn||Date.now()-lastAim<200)return;lastAim=Date.now();send('aim',{g:board.g,k:board.k,yaw:a.yaw,cock:a.cock})},
    emote(e){if(board)send('emote',{g:board.g,e})},
    rematch(){if(board?.phase!=='over')return false;votes.add(pid);send('rematch',{g:board.g});if(pid===host&&votes.size===capacity)start(board.seats);return true},
    halt,leave:halt,bye(){}
  };
}
function validGroupShot(f,n){
  return inXY(f.x)&&inXY(f.y)&&fin(f.yaw)&&fin(f.c)&&f.c>=0&&f.c<=1&&
    Array.isArray(f.calls)&&f.calls.length>=1&&f.calls.length<=3&&
    f.calls.every(i=>int(i)&&i>=-n&&i<32);
}
function validGroupGame(g,n){
  if(!g||!Array.isArray(g.m)||g.m.length!==13||!g.x)return false;
  return [g.pos,g.score,g.st,g.x.pw,g.x.b].every(a=>Array.isArray(a)&&a.length===n)&&
    g.m.every(m=>Array.isArray(m)&&inXY(m[0])&&inXY(m[1])&&int(m[2])&&m[2]>=-1&&m[2]<n)&&
    g.score.every(s=>int(s)&&s>=0)&&g.pos.every(p=>p===null||Array.isArray(p)&&p.every(inXY))&&
    g.st.every(s=>s&&[s.shots,s.hits,s.best].every(int))&&g.x.pw.every(a=>Array.isArray(a)&&a.every(i=>[1,2,3,4].includes(i)));
}
