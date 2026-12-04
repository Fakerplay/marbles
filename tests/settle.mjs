// Every shot must come to rest, promptly, with sane numbers. 1500 randomised shots, including whole games played shot after shot,
// shots that come down right on top of marbles, and deliberately nasty starting states.
import {P,ok,done,rng,rack,resetHooks} from './_util.mjs';
const {MR,SR,RING,START,PHYS}=P;resetHooks();
const SEED=(+process.env.SEED||0)*100;   // SEED=1,2,... plays a different 1700 shots
const grass=(x,y)=>Math.abs(x)>800||y<-800||y>1650;P.hooks.inGrass=grass;
let hooksBad=0;const num=(...a)=>{for(const v of a)if(!Number.isFinite(v))hooksBad++};
P.hooks.land=(b,imp,slip)=>num(imp,slip,b.x,b.y);P.hooks.hit=(a,b,cs,nx,ny,nz,sl)=>{num(cs,nx,ny,nz,sl);if(Math.abs(Math.hypot(nx,ny,nz)-1)>1e-9)hooksBad++};
const times=[],FPS=[30,60,120,144];let bad=0,capped=0,nan=0,overlap=0,offGround=0,outside=0,shots=0,maxPen=0,knocked=0,airHits=0;
function check(bs,t){
  shots++;times.push(t);if(!(t<PHYS.T_MAX+.2))bad++;if(t>=PHYS.T_MAX-.05)capped++;
  for(const b of bs){
    if(![b.x,b.y,b.z,b.vx,b.vy,b.vz,b.wx,b.wy,b.wz,...b.quat].every(Number.isFinite))nan++;
    if(b.z!==b.r||b.vx||b.vy||b.vz||b.wx||b.wy||b.wz||!b.asleep||b.air)offGround++;
    if(Math.abs(b.x)>P.BOUND.x2-b.r+1e-9||Math.abs(b.y)>P.BOUND.y2-b.r+1e-9)outside++;
  }
  for(let i=0;i<bs.length;i++)for(let j=i+1;j<bs.length;j++){const pen=bs[i].r+bs[j].r-Math.hypot(bs[i].x-bs[j].x,bs[i].y-bs[j].y,bs[i].z-bs[j].z);maxPen=Math.max(maxPen,pen);if(pen>.05)overlap++}
}
function play(bs,fps,jit){let t=0;while(P.moving(bs)){if(t>30)return Infinity;const dt=Math.min(1/30,jit?(.5+jit())/fps:1/fps);P.stepFrame(bs,dt);t+=dt;
  for(const b of bs)if(!Number.isFinite(b.x+b.y+b.z+b.vx+b.vy+b.vz)){nan++;return Infinity}}return t}
// 1) 500 single shots from the line at a fresh rack: any power, aimed anywhere near the ring (some miss it altogether)
{const rand=rng(1+SEED);for(let k=0;k<500;k++){const ms=rack(rand),s=P.body(START.x,START.y,SR,'s'),bs=[...ms,s];
  P.launchShot(s,START.x,START.y,Math.PI+(rand()-.5)*.9,k<20?1:.06+.94*rand());check(bs,play(bs,FPS[k%4],k%3?null:rand))}}
// 2) 60 whole games (up to 12 shots each) with the game's rules: captured marbles leave, the shooter plays on from where it stopped
{const rand=rng(2+SEED);for(let g=0;g<60;g++){let ms=rack(rand),pos=null;
  for(let n=0;n<12&&ms.length;n++){const p=pos||START,s=P.body(p.x,p.y,SR,'s'),bs=[...ms,s];
    const tgt=ms[Math.floor(rand()*ms.length)];P.launchShot(s,p.x,p.y,Math.atan2(tgt.x-p.x,tgt.y-p.y)+(rand()-.5)*.08,.35+.65*rand());
    check(bs,play(bs,FPS[(g+n)%4],rand));
    const before=ms.length;ms=ms.filter(m=>Math.hypot(m.x-RING.x,m.y-RING.y)<=RING.r);knocked+=before-ms.length;
    pos=Math.hypot(s.x,s.y)<RING.r?null:{x:s.x,y:s.y}}}}
// 3) 300 shots that come down on or beside a marble (launched from just outside a tight pack)
{const rand=rng(3+SEED);for(let k=0;k<300;k++){const ms=[];for(let i=0;i<7;i++){const a=i*Math.PI/3,d=i?2*MR+rand()*3:0;ms.push(P.body(Math.cos(a)*d,Math.sin(a)*d,MR,'m'))}
  const a=rand()*Math.PI*2,d=110+rand()*260,x=Math.sin(a)*d,y=Math.cos(a)*d,s=P.body(x,y,SR,'s'),bs=[...ms,s];let first=true;
  const v=(d+(rand()-.5)*50)/.125,pw=Math.min(1,Math.max(.06,(v/P.MAXV)**(1/PHYS.LAUNCH_EXP)));   // the flight lasts about 0.125 s
  const hit=P.hooks.hit;P.hooks.hit=(A,B,cs,nx,ny,nz,sl)=>{if(first&&Math.abs(nz)>.3)airHits++;first=false;hit(A,B,cs,nx,ny,nz,sl)};
  P.launchShot(s,x,y,Math.atan2(-x,-y)+(rand()-.5)*.1,pw,rand()*2-1);check(bs,play(bs,FPS[k%4],rand));P.hooks.hit=hit}}
// 4) 200 nasty states: everything thrown at once, marbles stacked exactly on top of each other, started overlapping, dropped from a height, spun hard
{const rand=rng(4+SEED);for(let k=0;k<200;k++){const ms=rack(rand),s=P.body(0,300,SR,'s'),bs=[...ms,s];
  for(const b of bs){b.vx=(rand()-.5)*5000;b.vy=(rand()-.5)*5000;if(k%2)b.vz=rand()*1500;b.wx=(rand()-.5)*600;b.wy=(rand()-.5)*600;b.wz=(rand()-.5)*600}
  if(k%4===0){s.x=ms[0].x;s.y=ms[0].y;s.z=MR*2+SR;s.vx=s.vy=s.vz=0;s.wx=s.wy=s.wz=0;ms[1].x=ms[0].x;ms[1].y=ms[0].y;ms[1].z=MR*2+SR*2+MR+40}   // a tower, perfectly centred
  if(k%4===1){ms[2].x=ms[3].x+1;ms[2].y=ms[3].y;ms[4].x=ms[5].x;ms[4].y=ms[5].y}                                                             // deep overlaps, one of them total
  if(k%4===2){for(const b of bs)b.z=b.r+rand()*400}
  check(bs,play(bs,FPS[k%4],rand))}}
times.sort((a,b)=>a-b);const q=p=>times[Math.min(times.length-1,Math.floor(p*times.length))],mean=times.reduce((a,b)=>a+b,0)/times.length;
ok(bad===0,`${shots} shots: every one settled (moving() became false); none ran past ${PHYS.T_MAX} s`);
ok(nan===0&&hooksBad===0,`no NaN or Infinity anywhere, in any frame, nor in any value handed to the hooks`);
console.log(`       time to settle, game seconds: mean ${mean.toFixed(2)}, median ${q(.5).toFixed(2)}, 95% ${q(.95).toFixed(2)}, 99% ${q(.99).toFixed(2)}, longest ${times[times.length-1].toFixed(2)}`);
ok(capped===0,`the last-resort cut-off at ${PHYS.T_MAX} s was needed ${capped} times`);
ok(offGround===0,'at rest every marble is exactly on the ground with exactly zero velocity and spin');
ok(overlap===0,`no marbles left overlapping (deepest overlap found ${maxPen.toFixed(4)} mm)`);
ok(outside===0,'no marble outside the world');
console.log(`       (in the games ${knocked} marbles were knocked out of the ring; ${airHits} of the 300 close-in shots first struck a marble from above)`);
done('settle');
