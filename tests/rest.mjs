// Resting contact: a cluster of touching marbles must stay perfectly still; a settled table must stay settled.
import {P,ok,done,run,rng,rack,resetHooks} from './_util.mjs';
const {MR,SR}=P;resetHooks();
function cluster(gap=0){   // 7 marbles in a touching hexagon, three more in a touching row, and the shooter leaning on the row
  const bs=[P.body(0,0,MR,'m')],D=2*MR-gap;for(let i=0;i<6;i++)bs.push(P.body(Math.cos(i*Math.PI/3)*D,Math.sin(i*Math.PI/3)*D,MR,'m'));
  for(let i=0;i<3;i++)bs.push(P.body(120+i*D,40,MR,'m'));
  bs.push(P.body(120-Math.sqrt((MR+SR-gap)**2-(SR-MR)**2),40,SR,'s'));return bs}
const snap=bs=>bs.map(b=>[b.x,b.y,b.z]),drift=(bs,s)=>Math.max(...bs.map((b,i)=>Math.hypot(b.x-s[i][0],b.y-s[i][1],b.z-s[i][2])));
for(const[name,gap,wake]of[['touching exactly',0,false],['touching, all woken up',0,true],['overlapping by 0.005 mm, woken',.005,true],['overlapping by 0.3 mm (must be pushed apart, then stay)',.3,true]]){
  const bs=cluster(gap),s0=snap(bs);if(wake)for(const b of bs)b.asleep=false;
  let frames=0,movingFrames=0,s1=null;
  for(let i=0;i<600;i++){P.stepFrame(bs,1/60);frames++;if(P.moving(bs))movingFrames++;if(i===59)s1=snap(bs)}   // 10 s at 60 fps
  const d0=drift(bs,s0),d1=drift(bs,s1);
  if(gap<=.005)ok(d0===0&&movingFrames<=1,`${name}: largest movement over 10 s = ${d0} mm; frames reported as moving: ${movingFrames}`);
  else{let pen=0;for(let i=0;i<bs.length;i++)for(let j=i+1;j<bs.length;j++)pen=Math.max(pen,bs[i].r+bs[j].r-Math.hypot(bs[i].x-bs[j].x,bs[i].y-bs[j].y,bs[i].z-bs[j].z));
    ok(d1===0&&movingFrames<60&&pen<.02,`${name}: separated by at most ${d0.toFixed(3)} mm in the first second (${movingFrames} moving frames), then no movement at all for 9 s (${d1} mm); deepest overlap left ${pen.toFixed(4)} mm`)}
  ok(bs.every(b=>b.z===b.r&&b.vx===0&&b.vy===0&&b.vz===0&&b.wx===0&&b.wy===0&&b.wz===0&&b.asleep),'   every marble exactly at rest on the ground');
}
console.log('a marble rolls gently into the cluster and stops against it:');
{const bs=cluster(0),m=P.body(-60,0,MR,'m');bs.push(m);m.vx=160;m.wy=160/MR;const t=run(bs),s=snap(bs);
 for(let i=0;i<600;i++)P.stepFrame(bs,1/60);
 ok(t<3&&drift(bs,s)===0&&!P.moving(bs),`settled after ${t.toFixed(2)} s; no movement in the 10 s after that`)}
console.log('after real shots:');
{const rand=rng(7);let worst=0,n=0;
 for(let k=0;k<40;k++){const ms=rack(rand),s=P.body(0,780,SR,'s'),bs=[...ms,s];P.launchShot(s,0,780,Math.PI+(rand()-.5)*.3,.6+.4*rand());
  const t=run(bs);const s0=snap(bs);let woke=false;for(let i=0;i<600;i++){P.stepFrame(bs,1/60);if(P.moving(bs))woke=true}
  worst=Math.max(worst,drift(bs,s0));if(woke||t===Infinity)n++}
 ok(worst===0&&n===0,`40 racks: once moving() is false nothing moves again during the next 10 s (largest movement ${worst} mm)`)}
done('rest');
