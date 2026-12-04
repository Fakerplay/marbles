// The outcome of a shot must not depend on the display frame rate, and must repeat exactly.
import {P,ok,done,rng,rack,resetHooks} from './_util.mjs';
resetHooks();P.hooks.inGrass=(x,y)=>Math.abs(x)>800||y<-800||y>1650;
function play(seed,frame){   // frame(i) = length of frame i in seconds; returns final positions and how long the shot took
  const rand=rng(seed),ms=rack(rand),s=P.body(0,780,P.SR,'s'),bs=[...ms,s];
  P.launchShot(s,0,780,Math.atan2(ms[0].x,ms[0].y-780)+(rand()-.5)*.05,.55+.45*rand());
  let t=0,i=0,slow=0;P.hooks.hit=(a,b,cs)=>{if(cs>380&&!slow)slow=.6};
  while(P.moving(bs)&&t<20){let dt=Math.min(1/30,frame(i++));if(slow>0){slow-=dt;dt*=.22+.78*Math.pow(1-Math.min(1,Math.max(0,slow)/.6),3)}P.stepFrame(bs,dt);t+=dt}   // includes the game's slow motion after a hard hit
  return{pos:bs.map(b=>[b.x,b.y,b.z,...b.quat]),t,frames:i};
}
const jr=rng(99),rates={'30 Hz':()=>1/30,'60 Hz':()=>1/60,'120 Hz':()=>1/120,'144 Hz':()=>1/144,'irregular 40-165 Hz':()=>1/(40+125*jr())};
let worst={},worstT={},same=true;for(const k in rates){worst[k]=0;worstT[k]=0}
const SHOTS=60;
for(let seed=1;seed<=SHOTS;seed++){
  const ref=play(seed,rates['60 Hz']),again=play(seed,rates['60 Hz']);
  if(JSON.stringify(ref)!==JSON.stringify(again))same=false;
  for(const k in rates){const r=play(seed,rates[k]);let d=0;for(let i=0;i<r.pos.length;i++)d=Math.max(d,Math.hypot(r.pos[i][0]-ref.pos[i][0],r.pos[i][1]-ref.pos[i][1]));
    worst[k]=Math.max(worst[k],d);worstT[k]=Math.max(worstT[k],Math.abs(r.t-ref.t))}
}
ok(same,`${SHOTS} shots played twice at 60 Hz: results identical to the last bit (positions and orientations)`);
for(const k in rates)ok(worst[k]<1e-6,`${k}: largest difference in any marble's resting place against 60 Hz, over ${SHOTS} shots = ${worst[k]} mm (allowed 0.000001); time to settle differs by at most ${(worstT[k]*1000).toFixed(1)} ms`);
// the path in between, not just the end: sample the shooter at the same game times
{const path=(fps)=>{const s=P.body(0,780,P.SR,'s'),m=P.body(8,0,P.MR,'m'),bs=[m,s];P.launchShot(s,0,780,Math.PI,.9);const out=[];for(let i=0;i<fps;i++){P.stepFrame(bs,1/fps);if((i+1)%(fps/30)===0)out.push([s.x,s.y,s.z])}return out};
 const a=path(60);let w=0;for(const f of[30,120,240]){const b=path(f);for(let i=0;i<a.length;i++)w=Math.max(w,Math.hypot(a[i][0]-b[i][0],a[i][1]-b[i][1],a[i][2]-b[i][2]))}
 ok(w<1e-6,`the shooter's published position at the same instants (every 1/30 s for 1 s, including a collision) at 30, 60, 120, 240 Hz differs by at most ${w.toExponential(1)} mm`)}
done('framerate');
