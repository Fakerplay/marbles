// Energy must never increase: every step of 300 random shots into a full rack is checked.
import {P,ok,done,rng,rack,resetHooks} from './_util.mjs';
resetHooks();const rand=rng(2024);let worst=-Infinity,steps=0,shots=0,hits=0,start=0,end=0;
P.hooks.hit=()=>hits++;P.hooks.inGrass=(x,y)=>Math.abs(x)>800||y<-800||y>1650;
for(let k=0;k<300;k++){
  const ms=rack(rand),s=P.body(0,780,P.SR,'s'),bs=[...ms,s];
  const a=rand()*Math.PI*2,d=k%3?780:260+rand()*200,x=Math.sin(a)*d,y=Math.cos(a)*d;       // from the line, or from close in (so the shooter comes down among the marbles)
  const tgt=ms[Math.floor(rand()*ms.length)],yaw=Math.atan2(tgt.x-x,tgt.y-y)+(rand()-.5)*.06;
  P.launchShot(s,x,y,yaw,.3+.7*rand(),k%5===0?rand()*2-1:undefined);
  const E=()=>{let e=0;for(const b of bs)e+=P.energy(b);return e};let ep=E(),t=0;const e0=ep;start+=e0;
  while(P.moving(bs)&&t<15){P.stepFrame(bs,P.H);t+=P.H;steps++;const en=E();worst=Math.max(worst,(en-ep)/e0);ep=en}
  end+=ep;shots++;
}
ok(worst<=1e-12,`${shots} shots, ${steps} steps, ${hits} collisions: largest rise of total energy in any one step = ${worst.toExponential(2)} of the shot's starting energy (allowed 1e-12, rounding)`);
ok(end===0,`all energy is gone at rest (${end})`);
done('energy');
