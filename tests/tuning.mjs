// Feel: how far does the shooter go for a given pull, and what does a shot do to the rack?
// Intent (integration retune): about half a pull just reaches the ring's near edge; a 70-75 % pull is a solid knocking shot
// (most such shots knock at least one marble out); full power stays sensible (lively, never a clear-out, stays on the field).
import {P,ok,done,run,rng,rack,resetHooks} from './_util.mjs';
const {SR,START,RING,PHYS}=P;resetHooks();const grass=(x,y)=>Math.abs(x)>800||y<-800||y>1650;P.hooks.inGrass=grass;   // the game's dirt patch, roughly
const near=START.y-RING.r,far=START.y+RING.r;
function shot(p){const b=P.body(START.x,START.y,SR,'s'),v=P.launchShot(b,START.x,START.y,Math.PI,p);let land=null,bounces=0;P.hooks.land=x=>{bounces++;if(land===null)land=START.y-x.y};const t=run([b]);P.hooks.land=()=>{};return{v,d:START.y-b.y,t,land,bounces}}
console.log(`  power  launch mm/s  first touchdown mm  bounces  stops at mm  seconds   (ring: near edge ${near}, centre ${START.y}, far edge ${far}; grass from 1580)`);
for(const p of[.1,.2,.3,.4,.5,.55,.6,.65,.7,.75,.8,.85,.9,1]){const r=shot(p);
  console.log(`  ${p.toFixed(2).padStart(5)}  ${r.v.toFixed(0).padStart(11)}  ${r.land.toFixed(0).padStart(18)}  ${String(r.bounces).padStart(7)}  ${r.d.toFixed(0).padStart(11)}  ${r.t.toFixed(2).padStart(7)}   ${r.d<near?'short of the ring':r.d<far?'stops in the ring':'through the ring'}`)}
let lo=0,hi=1;for(let i=0;i<40;i++){const m=(lo+hi)/2;if(shot(m).d<near)lo=m;else hi=m}
ok(hi>=.45&&hi<=.52,`the ring's near edge (${near} mm) is just reached at ${(hi*100).toFixed(1)} % power (target 45-52 %: roughly half a pull)`);
{const d=shot(.06).d;ok(d>0&&d<60,`the weakest pull that shoots at all (6 %) just drops the shooter off the finger: ${d.toFixed(0)} mm`)}
const full=shot(1);ok(full.d>far+150&&full.d<2200,`full power with nothing in the way: ${full.d.toFixed(0)} mm, ${(full.d-far).toFixed(0)} mm past the far edge of the ring`);
{let mono=true,prev=0;for(let p=.06;p<=1.0001;p+=.02){const d=shot(p).d;if(d<=prev)mono=false;prev=d}ok(mono,'more pull always goes further (checked every 2 %)')}
console.log('what shots at a fresh rack do (300 racks each, aimed at a random marble with a small error):');
for(const p of[.7,.75,.85,1]){const rand=rng(11);const hist=[];let sum=0,stuck=0,T=0,fast=0;
  for(let k=0;k<300;k++){const ms=rack(rand),s=P.body(START.x,START.y,SR,'s'),bs=[...ms,s],tg=ms[Math.floor(rand()*ms.length)];let vmax=0;
    P.launchShot(s,START.x,START.y,Math.atan2(tg.x-START.x,tg.y-START.y)+(rand()-.5)*.03,p);
    T+=run(bs,60,30,()=>{for(const m of ms)vmax=Math.max(vmax,Math.hypot(m.vx,m.vy))});
    const out=ms.filter(m=>Math.hypot(m.x,m.y)>RING.r).length;hist[out]=(hist[out]||0)+1;sum+=out;if(Math.hypot(s.x,s.y)<RING.r)stuck++;fast=Math.max(fast,vmax)}
  const h=[];for(let i=0;i<hist.length;i++)h.push(`${i}: ${hist[i]||0}`);
  console.log(`  ${(p*100).toFixed(0)} % power: marbles knocked out per shot, mean ${(sum/300).toFixed(2)}  [${h.join(', ')}]; shooter left in the ring ${stuck} times; mean time to settle ${(T/300).toFixed(2)} s; fastest marble ${fast.toFixed(0)} mm/s`);
  const some=1-(hist[0]||0)/300;
  if(p===.7)ok(sum/300>=.45&&some>=.5,`   a 70 % pull knocks out ${(sum/300).toFixed(2)} marbles on average and at least one on ${(some*100).toFixed(0)} % of shots (wanted: at least 0.45, and at least half the shots)`);
  if(p===.75)ok(sum/300>=.85&&some>=.75,`   a 75 % pull knocks out ${(sum/300).toFixed(2)} marbles on average and at least one on ${(some*100).toFixed(0)} % of shots (wanted: at least 0.85, and at least three shots in four)`);
  if(p===.85)ok(sum/300>=1.3,`   an 85 % pull knocks out ${(sum/300).toFixed(2)} marbles on average (wanted: at least 1.3)`);
  if(p===1){ok(sum/300>=1.5&&sum/300<=4,`   a full-power shot knocks out ${(sum/300).toFixed(2)} marbles on average (wanted: 1.5 to 4, not a clear-out)`);ok(hist.length-1>=3&&hist.length-1<=8,`   best single shot took ${hist.length-1}`);ok(fast<P.MAXV*1.3,'   no marble ever moves faster than a marble struck head-on by the shooter can')}}
done('tuning');
