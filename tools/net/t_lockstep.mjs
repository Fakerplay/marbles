// N2 (PLAN2 3.4): the lockstep premise, on the unmodified src/physics.js.
// 50 chained shots. Side A keeps its bodies for the whole game and, after every shot, overwrites x,y with the rounded
// values of the snapshot. Side B builds fresh bodies from the snapshot before every shot. A steps in 1/60 s frames, B in
// irregular 5 to 90 ms frames. After every shot the two rounded rest states must be identical.
// The physics module keeps one frame-time accumulator for all bodies, so each side gets its own module instance.
import {q3} from '../../src/net.js';
const PA=await import('../../src/physics.js?a'),PB=await import('../../src/physics.js?b');
const {RING,START,MR,SR,N}=PA;
let s=20261204;const rnd=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296};
const z=x=>q3(x)+0;

// The rack: N marbles in the ring, on a fixed pattern (the real game sends its own rack as positions).
function rack(){const m=[];for(let i=0;i<N;i++){const a=i*2.399963,r=18+Math.sqrt(i/N)*150;m.push([z(RING.x+Math.cos(a)*r),z(RING.y+Math.sin(a)*r),-1])}return m}
const outside=(x,y)=>Math.hypot(x-RING.x,y-RING.y)>RING.r;
// One shot on one side: bodies for the marbles in play (in snapshot order) plus the shooter. Returns the rounded rest state.
function run(P,bodies,shooter,shot,frame){
  P.launchShot(shooter,shot.x,shot.y,shot.yaw,shot.c);
  const all=[...bodies,shooter];let guard=0,steps=0;
  while(P.moving(all)&&guard++<200000){P.stepFrame(all,frame());steps++}
  return{m:bodies.map(b=>[z(b.x),z(b.y)]),sh:[z(shooter.x),z(shooter.y)],frames:steps};
}
const fresh=(P,snap)=>snap.m.filter(a=>a[2]===-1).map(a=>P.body(a[0],a[1],MR,'m'));

let snap={m:rack()},fails=0,captured=0,firstBad=null,maxFrames=0;
// side A's bodies live for the whole game
let liveA=fresh(PA,snap);const shooterA=PA.body(START.x,START.y,SR,'s');
const variants={reuse:0,reuseNoResync:0};
for(let k=0;k<50;k++){
  const inPlay=snap.m.filter(a=>a[2]===-1);if(!inPlay.length){snap={m:rack()};liveA=fresh(PA,snap)}
  // aim at a marble still in play, with a seeded error, from a seeded spot near the start
  const live=snap.m.filter(a=>a[2]===-1),tgt=live[Math.floor(rnd()*live.length)],x=z(START.x+(rnd()-.5)*300),y=z(START.y+(rnd()-.5)*60);
  const yaw=Math.atan2(tgt[0]-x,tgt[1]-y)+(rnd()-.5)*.08,shot={x,y,yaw,c:.55+rnd()*.45};
  // side A: same body objects, positions overwritten with the snapshot's rounded numbers (the physics notices: see sync())
  live.forEach((a,i)=>{liveA[i].x=a[0];liveA[i].y=a[1]});
  const ra=run(PA,liveA,shooterA,shot,()=>1/60);
  // side B: fresh bodies, irregular frames
  const bodiesB=fresh(PB,snap),rb=run(PB,bodiesB,PB.body(START.x,START.y,SR,'s'),shot,()=>(5+rnd()*85)/1000);
  maxFrames=Math.max(maxFrames,ra.frames);
  const same=JSON.stringify([ra.m,ra.sh])===JSON.stringify([rb.m,rb.sh]);
  if(!same){fails++;if(!firstBad){let worst=0;ra.m.forEach((p,i)=>{worst=Math.max(worst,Math.abs(p[0]-rb.m[i][0]),Math.abs(p[1]-rb.m[i][1]))});firstBad={k,worst}}}
  // the next snapshot is side B's (the "shooter"); captured marbles leave as the game removes them
  let i=0;const keep=[];
  for(const a of snap.m){if(a[2]!==-1)continue;const p=rb.m[i];if(outside(p[0],p[1])){a[2]=k%2;captured++}else{a[0]=p[0];a[1]=p[1];keep.push(liveA[i])}i++}
  liveA=keep;
}
const line=`N2 lockstep: 50 chained shots, ${captured} marbles captured, rest states identical after rounding on ${50-fails} of 50 shots (longest shot ${maxFrames} frames at 1/60 s)`;
console.log((fails?'FAIL ':'PASS ')+line+(firstBad?`; first difference at shot ${firstBad.k}, ${firstBad.worst} mm`:''));
process.exit(fails?1:0);
