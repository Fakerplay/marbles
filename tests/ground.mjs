// Ground contact: skid to roll (5/7), bounces, resting contact, spin, grass, the old "hovering marble" hang.
import {P,ok,done,run,resetHooks} from './_util.mjs';
const {PHYS,MR,SR,H}=P;
console.log('sliding to rolling:');
for(const [r,v0] of[[MR,400],[MR,1000],[SR,2000]]){
  resetHooks();const b=P.body(0,0,r,'m');b.vx=v0;const bs=[b];let t=0,slid=false;
  P.stepFrame(bs,H);t+=H;ok(b.slip>0&&!b.air,`r=${r} v0=${v0}: starts out skidding (slip ${b.slip.toFixed(0)} mm/s)`);
  while(b.slip>0&&t<5){P.stepFrame(bs,H);t+=H}
  const T=2/7*v0/(PHYS.MU_GROUND*PHYS.G),want=5/7*v0-PHYS.ROLL_DECEL*T;   // friction alone gives 5/7; rolling resistance also acted for the T seconds of the skid
  ok(Math.abs(t-T)<=H*1.01,`   skid lasts ${t.toFixed(4)} s (theory ${T.toFixed(4)})`);
  ok(Math.abs(b.vx-want)<PHYS.ROLL_DECEL*H*1.5,`   speed once rolling ${b.vx.toFixed(1)} = 5/7 v0 (${(5/7*v0).toFixed(1)}) less rolling resistance over the skid (${(PHYS.ROLL_DECEL*T).toFixed(1)}): expected ${want.toFixed(1)}`);
  ok(Math.abs(b.vx-b.r*b.wy)<1e-9&&Math.abs(b.wx)<1e-12,`   rolling without slipping: v = r*w (${b.vx.toFixed(2)} vs ${(b.r*b.wy).toFixed(2)})`);
}
console.log('landing without spin (friction acts as an impulse, no rolling resistance involved):');
for(const v0 of[100,300,500]){
  resetHooks();const b=P.body(0,0,SR,'s');b.z=LHz();b.vx=v0;let got=null;P.hooks.land=(B,imp,slip)=>{if(!got)got={v:B.vx,rw:B.r*B.wy,imp,slip}};
  const bs=[b];for(let i=0;i<400&&!got;i++)P.stepFrame(bs,H);
  ok(Math.abs(got.v/v0-5/7)<1e-9&&Math.abs(got.v-got.rw)<1e-9,`v0=${v0}: after touchdown at ${got.imp.toFixed(0)} mm/s the marble moves at ${(got.v/v0).toFixed(6)} of its speed (5/7 = ${(5/7).toFixed(6)}) and rolls`);
}
function LHz(){return P.LH}
{resetHooks();const b=P.body(0,0,SR,'s');b.z=P.LH;b.vx=2300;let n=0,first=null;P.hooks.land=(B,imp,slip)=>{n++;if(!first)first={v:B.vx,rw:B.r*B.wy}};const bs=[b];for(let i=0;i<200&&!first;i++)P.stepFrame(bs,H);
 ok(first.v>5/7*2300&&first.rw<first.v,`at top speed one touchdown is not enough: still skidding after it (v ${first.v.toFixed(0)}, r*w ${first.rw.toFixed(0)})`);
 let t=run(bs);ok(t<5,`   and it ends up rolling and stops (${t.toFixed(2)} s)`)}
console.log('bounces:');
{let last=1;const rows=[];
 for(const h of[2,10,40,80,200,500]){
  resetHooks();const b=P.body(0,0,MR,'m');b.z=MR+h;const bs=[b];const imps=[];let peak=0,after=false;P.hooks.land=(B,imp)=>{imps.push(imp);after=true};
  let t=0;while(P.moving(bs)&&t<10){P.stepFrame(bs,H);t+=H;if(after&&imps.length===1)peak=Math.max(peak,b._z-MR)}
  const imp=Math.sqrt(2*PHYS.G*h),e=Math.sqrt(peak/h);rows.push({h,imp,e,n:imps.length,t});
  ok(Math.abs(imps[0]-imp)<.01*imp,`drop ${h} mm: hits at ${imps[0].toFixed(0)} mm/s (theory ${imp.toFixed(0)}), rebounds to ${peak.toFixed(2)} mm: restitution ${e.toFixed(3)}; ${imps.length} audible bounce(s); at rest after ${t.toFixed(3)} s`);
  ok(e<last,`   restitution lower than for the gentler drop`);last=e;
  ok(b.z===MR&&b.vz===0&&b.asleep&&t<1.5,'   resting exactly on the ground, asleep');
 }}
console.log('the old hang: a marble a hair above the ground with leftover fall speed');
for(const [dz,vz] of[[.04,-5],[.04,0],[.0499,-.001],[.051,0],[.2,3],[0,3],[0,-3],[0,59],[1e-9,-1e-9],[.04,-2000]]){
  resetHooks();const b=P.body(10,10,MR,'m');b.z=MR+dz;b.vz=vz;const bs=[b];const t=run(bs,60,5);
  ok(t<.3&&b.z===MR&&b.vz===0&&!P.moving(bs),`z = r+${dz}, vz = ${vz}: at rest after ${t.toFixed(3)} s`);
}
console.log('spin:');
{resetHooks();const b=P.body(0,0,MR,'m');b.wz=60;b.asleep=false;const bs=[b];const t=run(bs);ok(t>.3&&t<3&&b.x===0&&b.y===0,`a marble spinning on the spot (60 rad/s about the vertical) stays put and stops spinning after ${t.toFixed(2)} s`)}
{resetHooks();const b=P.body(0,0,MR,'m');b.wy=-80;b.asleep=false;const bs=[b];const t=run(bs);ok(t<3&&b.x<-5,`a marble set down with pure backspin (80 rad/s) scoots backward ${(-b.x).toFixed(1)} mm and stops after ${t.toFixed(2)} s`)}
{resetHooks();const b=P.body(0,0,MR,'m');b.vx=700;b.wy=700/MR;const q0=b._q.slice();const bs=[b];let d=0,px=0;
 for(let i=0;i<14;i++){P.stepFrame(bs,H)}   // a short roll along +x (less than half a turn)
 const q=b._q,rel=mulq(q,[-q0[0],-q0[1],-q0[2],q0[3]]),ang=2*Math.acos(Math.min(1,Math.abs(rel[3]))),s=Math.hypot(rel[0],rel[1],rel[2])*Math.sign(rel[3]),ax=[rel[0]/s,rel[1]/s,rel[2]/s];
 ok(Math.abs(ang-b._x/MR)<.01&&Math.abs(ax[2]+1)<1e-6,`orientation: after rolling ${b._x.toFixed(1)} mm along +x the marble has turned ${ang.toFixed(3)} rad (distance/r = ${(b._x/MR).toFixed(3)}) about scene axis (${ax.map(v=>v.toFixed(2))}), the same as the game's own rolling rule (0,0,-1)`);
 ok(Math.abs(Math.hypot(...b.quat)-1)<1e-12,'   quat is a unit quaternion')}
function mulq(a,b){return[a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]]}
console.log('rolling resistance and grass:');
{resetHooks();const d=[];for(const grass of[false,true]){P.hooks.inGrass=()=>grass;const b=P.body(0,0,MR,'m');b.vx=800;b.wy=800/MR;const t=run([b]);d.push(b.x);
  const dec=PHYS.ROLL_DECEL*(grass?PHYS.GRASS_ROLL:1);ok(Math.abs(b.x-800*800/2/dec)<2,`${grass?'grass':'dirt'}: a marble rolling at 800 mm/s stops after ${b.x.toFixed(1)} mm in ${t.toFixed(2)} s (v²/2a = ${(800*800/2/dec).toFixed(1)})`)}
 ok(Math.abs(d[0]/d[1]-PHYS.GRASS_ROLL)<.2,`grass stops it ${(d[0]/d[1]).toFixed(1)} times sooner`)}
{resetHooks();P.hooks.inGrass=(x,y)=>y<-800;const a=P.body(0,780,SR,'s'),b=P.body(0,780,SR,'s');P.launchShot(a,0,780,Math.PI,1);run([a]);P.hooks.inGrass=()=>false;P.launchShot(b,0,780,Math.PI,1);run([b]);
 ok(a.y>b.y+5&&a.y<-800,`full-power shot reaching the grass beyond the ring is grabbed: stops at y=${a.y.toFixed(0)} instead of ${b.y.toFixed(0)}`)}
console.log('walls:');
{resetHooks();let w=0;P.hooks.wall=(b,v)=>w=v;const b=P.body(P.BOUND.x2-100,0,MR,'m');b.vx=3500;b.wy=3500/MR;const bs=[b];let mx=0;const t=run(bs,60,20,()=>mx=Math.max(mx,b._x));
 ok(mx<=P.BOUND.x2-MR&&w>3000&&t<10,`a marble sent at the edge of the world at 3500 mm/s bounces back (hooks.wall ${w.toFixed(0)} mm/s), never passes x=${P.BOUND.x2-MR}, rests after ${t.toFixed(2)} s`)}
done('ground');
