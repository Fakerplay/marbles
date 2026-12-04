// predictRest(): the aim guide's question "where would this pull leave the shooter?". It must give exactly the answer a real
// unobstructed shot gives, fire no hooks, and leave no trace: a prediction made at any moment of a game must not change what follows.
import {P,ok,done,run,rng,rack,resetHooks} from './_util.mjs';
const {SR,MR,START,RING,PHYS,BOUND}=P;resetHooks();
const grass=(x,y)=>Math.abs(x)>800||y<-800||y>1650;   // the game's dirt patch, roughly
// every field of every marble, except _ht (the step number of its last reported hit: the step counter runs on from one test game to the next) ...
const snap=bs=>JSON.stringify(bs.map(b=>{const o={};for(const k in b)if(k!=='mesh'&&k!=='_ht')o[k]=b[k];return o}));
// ... which is compared separately: between two runs of the same game every marble's _ht must differ by one and the same number of steps.
// If a prediction advanced the step counter, marbles hit before and after it would differ by different amounts.
const hts=bs=>bs.map(b=>b._ht),sameClock=(a,b)=>{const d=a.map((v,i)=>v<0?null:b[i]-v).filter(v=>v!==null);return d.length>3&&d.every(v=>v===d[0])&&a.every((v,i)=>(v<0)===(b[i]<0))};

console.log('same answer as a real shot with nothing in the way:');
{P.hooks.inGrass=grass;const rand=rng(21);let worst=0,worstT=0,n=0,same=0;
 for(const fps of[60,144,30])for(let i=0;i<120;i++){
   const x=(rand()-.5)*1400,y=(rand()-.5)*1400+300,yaw=rand()*Math.PI*2,p=i<12?[.02,.06,.1,.2,.3,.4,.5,.6,.7,.8,.9,1][i]:rand();
   const pr=P.predictRest(x,y,yaw,p),b=P.body(x,y,SR,'s');P.launchShot(b,x,y,yaw,p);const t=run([b],fps);
   const d=Math.hypot(pr.x-b.x,pr.y-b.y);worst=Math.max(worst,d);worstT=Math.max(worstT,Math.abs(pr.t-t));n++;if(pr.x===b.x&&pr.y===b.y)same++}
 ok(same===n&&worst===0,`${n} shots (every power, direction and starting point, dirt and grass, at 30/60/144 Hz): the predicted rest point is bit-for-bit the real one (${same} identical, worst difference ${worst} mm)`);
 ok(worstT<=1/30+1e-9,`   and the predicted time to rest is the real one to within a frame (worst ${(worstT*1000).toFixed(1)} ms)`);
 const pr=P.predictRest(START.x,START.y,Math.PI,1),b=P.body(START.x,START.y,SR,'s');let land=null;P.hooks.land=x=>{if(!land)land=[x.x,x.y]};P.launchShot(b,START.x,START.y,Math.PI,1);run([b]);P.hooks.land=()=>{};
 ok(land&&pr.lx===land[0]&&pr.ly===land[1],`   first touchdown reported too: ${(START.y-pr.ly).toFixed(0)} mm from the line at full power`);
 const o={};ok(P.predictRest(0,0,0,.5,o)===o&&Number.isFinite(o.x+o.y+o.lx+o.ly+o.t),'   writes into the object it is given (no allocation per frame)');
 const z=P.predictRest(10,20,1,0);ok(Math.hypot(z.x-10,z.y-20)<1&&Number.isFinite(z.t),'   zero power: the shooter just drops where it is');
 const w=P.predictRest(10,20,1,NaN),v=P.predictRest(10,20,1,7),f=P.predictRest(10,20,1,1);ok(Number.isFinite(w.x+w.y)&&v.x===f.x&&v.y===f.y,'   power is clamped to 0..1 like launchShot (NaN = 0, 7 = 1)')}

console.log('no hooks fire, not even at the edge of the world:');
{resetHooks();let events=0,grassQ=0;P.hooks.land=()=>events++;P.hooks.hit=()=>events++;P.hooks.wall=()=>events++;P.hooks.rest=()=>events++;P.hooks.inGrass=(x,y)=>{grassQ++;return false};
 const pr=P.predictRest(0,BOUND.y1+400,Math.PI,1);                       // straight at the far edge from 400 mm away
 let walls=0,rests=0;P.hooks.wall=()=>walls++;P.hooks.rest=()=>rests++;P.hooks.land=()=>{};P.hooks.hit=()=>{};
 const b=P.body(0,BOUND.y1+400,SR,'s');P.launchShot(b,0,BOUND.y1+400,Math.PI,1);run([b]);
 ok(events===0&&grassQ>0,`a full-power prediction into the world edge fired ${events} land/hit/wall/rest events (the ground query inGrass was asked ${grassQ} times, as in a real shot)`);
 ok(walls>=1&&rests===1&&pr.x===b.x&&pr.y===b.y,`   the real shot did bounce off the edge (${walls} wall, ${rests} rest events) and stopped exactly where predicted`);
 resetHooks()}

console.log('a prediction leaves no trace: predictions in the middle of a shot do not change that shot:');
function game(predictAt,fps=60){   // one shot at a fresh rack, logging every event; predictAt(frame) may call predictRest
  resetHooks();P.hooks.inGrass=grass;const rand=rng(77),ms=rack(rand),s=P.body(START.x,START.y,SR,'s'),bs=[...ms,s],log=[];
  P.hooks.hit=(a,b,c)=>log.push('h'+bs.indexOf(a)+','+bs.indexOf(b)+','+c);P.hooks.land=(b,i,sl)=>log.push('l'+bs.indexOf(b)+','+i+','+sl);P.hooks.wall=(b,v)=>log.push('w'+v);P.hooks.rest=b=>log.push('r'+bs.indexOf(b));
  P.launchShot(s,START.x,START.y,Math.PI+.02,.9);let f=0,t=0;
  while(P.moving(bs)&&t<30){if(predictAt)predictAt(f,bs);P.stepFrame(bs,1/fps);f++;t+=1/fps}
  // then the next turn: aim (predictions every frame), then a second shot from where the shooter stopped
  for(let i=0;i<90;i++)if(predictAt)predictAt(1000+i,bs);
  const live=bs.filter(b=>b===s||Math.hypot(b.x,b.y)<RING.r);P.launchShot(s,s.x,s.y,Math.atan2(-s.x,-s.y),.8);
  while(P.moving(live)&&t<60){if(predictAt)predictAt(f,live);P.stepFrame(live,1/fps);f++;t+=1/fps}
  resetHooks();return{end:snap(bs),ht:hts(bs),log:log.join(' '),frames:f}}
for(const fps of[60,144]){
  const clean=game(null,fps);let calls=0;
  const noisy=game((f,bs)=>{calls++;const before=snap(bs);for(let k=0;k<3;k++)P.predictRest(bs[bs.length-1].x,bs[bs.length-1].y,f*.37,((f*7)%11)/10);if(f%13===0&&snap(bs)!==before)calls=-1e9},fps);
  ok(calls>0,`${fps} Hz: predictRest was called three times on each of ${calls} frames (mid-flight, mid-collision, while aiming the next shot) and never altered a marble`);
  ok(noisy.end===clean.end&&noisy.frames===clean.frames,`   two shots played with those predictions end bit-for-bit as without them (${clean.frames} frames, every field of every marble)`);
  ok(sameClock(clean.ht,noisy.ht),'   the step clock was not advanced or reset by any of them (hit time stamps line up)');
  ok(noisy.log===clean.log&&clean.log.length>50,`   and the events reported to the game are the same, in the same order (${clean.log.split(' ').length} land/hit/rest events)`)}

console.log('the old way (a throwaway body through launchShot/stepFrame) is what this replaces: it resets the banked frame time and the motion timer and advances the step counter:');
{const run2=old=>{resetHooks();const rand=rng(5),ms=rack(rand),s=P.body(START.x,START.y,SR,'s'),bs=[...ms,s];P.launchShot(s,START.x,START.y,Math.PI,1);let f=0;
   while(P.moving(bs)&&f<3000){if(old&&f===60){const g=P.body(0,0,SR,'s');P.launchShot(g,0,0,0,.5);for(let i=0;i<5;i++)P.stepFrame([g],1/60)}else if(!old&&f===60)P.predictRest(0,0,0,.5);P.stepFrame(bs,1/144);f++}return{s:snap(bs),h:hts(bs)}};
 const a=run2(false);resetHooks();const rand=rng(5),ms=rack(rand),s=P.body(START.x,START.y,SR,'s'),bs=[...ms,s];P.launchShot(s,START.x,START.y,Math.PI,1);run(bs,144);
 const ref={s:snap(bs),h:hts(bs)};ok(a.s===ref.s&&sameClock(ref.h,a.h),'predictRest in the middle of the collisions of a 144 Hz shot: outcome and clocks unchanged');const o=run2(true);ok(o.s!==a.s||!sameClock(a.h,o.h),'   (a throwaway body through launchShot/stepFrame at the same moment does disturb the shared clocks: this test can tell the difference)')}

console.log('cost:');
{resetHooks();P.hooks.inGrass=grass;for(let i=0;i<200;i++)P.predictRest(START.x,START.y,Math.PI,1);const o={},t0=performance.now();let steps=0;
 for(let i=0;i<2000;i++)steps+=P.predictRest(START.x,START.y,Math.PI+i*1e-4,.5+.5*(i%2),o).t/P.H;const ms=(performance.now()-t0)/2000;
 ok(ms<.5,`one prediction takes ${(ms*1000).toFixed(0)} microseconds on average (${Math.round(steps/2000)} steps), against a 16.7 ms frame`)}
done('predict');
