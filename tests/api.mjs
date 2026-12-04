// The contract with main.js: exports, body fields, and everything the game does behind the physics' back.
import {P,ok,done,run,rng,rack,resetHooks} from './_util.mjs';
const {MR,SR,START,PHYS}=P;resetHooks();
for(const k of['RING','START','BOUND','MR','SR','N','MAXV','LH','hooks','body','launchShot','stepFrame','moving','predictRest','forceRest','launchSpeed','PHYS','H'])ok(k in P,`export ${k}`);
ok(typeof P.hooks.land==='function'&&typeof P.hooks.hit==='function'&&typeof P.hooks.inGrass==='function','hooks.land, hooks.hit, hooks.inGrass');
{const b=P.body(3,4,MR,'m');ok(b.x===3&&b.y===4&&b.z===MR&&b.vx===0&&b.vy===0&&b.vz===0&&b.r===MR&&b.kind==='m'&&b.out===false&&b.shrink===1&&b.mesh===null&&b.px===3&&b.py===4,'body(): x,y,z,vx,vy,vz,r,kind,out,shrink,mesh,px,py as before');
 ok(Array.isArray(b.quat)&&b.quat.length===4&&Math.abs(Math.hypot(...b.quat)-1)<1e-12&&!P.moving([b]),'body(): quat is a unit quaternion; a new marble is at rest')}
{const s=P.body(0,0,SR,'s'),v=P.launchShot(s,10,20,.3,.5);ok(Math.abs(v-.5**PHYS.LAUNCH_EXP*P.MAXV)<1e-9&&Math.abs(s.vx-Math.sin(.3)*v)<1e-9&&Math.abs(s.vy-Math.cos(.3)*v)<1e-9&&s.x===10&&s.y===20&&s.z===P.LH&&P.moving([s]),'launchShot(): returns the speed, vx = sin(yaw) v, vy = cos(yaw) v, starts at height LH, moving() is true');
 ok(P.launchShot(P.body(0,0,SR,'s'),0,0,0,1)===P.MAXV&&P.launchShot(P.body(0,0,SR,'s'),0,0,0,7)===P.MAXV&&P.launchShot(P.body(0,0,SR,'s'),0,0,0,NaN)===0,'launchShot(): full power = MAXV; power is clamped to 0..1')}
console.log('the game carries the shooter on the fingertip while aiming (overwrites x,y,z every frame, vz = 0), then launches:');
{const rand=rng(3),ms=rack(rand),s=P.body(START.x,START.y,SR,'s'),bs=[...ms,s];
 for(let i=0;i<120;i++){s.x=START.x+Math.sin(i/9)*4;s.y=START.y+30;s.z=80+Math.cos(i/7)*10;s.vz=0}
 const v=P.launchShot(s,START.x,START.y,Math.PI,.9);const t=run(bs);ok(v>0&&t<8&&s.z===SR,`shot plays and settles normally (${t.toFixed(2)} s)`);
 // next turn: same body carried again without a launch, with stepFrame/moving called anyway
 s.x=START.x;s.y=START.y;s.z=70;s.vz=0;ok(P.moving(bs),'a marble held in the air counts as moving if the game asks');P.stepFrame(bs,1/60);ok(s.z<70&&s.z>60&&Number.isFinite(s.z),'   and falls if the game steps the physics (no error, no NaN)');
 s.z=SR;s.vz=0;s.vx=s.vy=0;ok(!P.moving(bs),'put back on the ground with zero velocity: at rest again')}
console.log("the game stopping every marble by hand (zeroes vx,vy,vz and sets z = r on every body, every frame; its old safety net, still tolerated):");
{const rand=rng(4),ms=rack(rand),s=P.body(START.x,START.y,SR,'s'),bs=[...ms,s];P.launchShot(s,START.x,START.y,Math.PI,1);for(let i=0;i<45;i++)P.stepFrame(bs,1/60);
 const was=bs.filter(b=>b.vx||b.vy||b.vz||b.wx||b.wy||b.wz).length;for(const b of bs){b.vx=b.vy=b.vz=0;b.z=b.r}
 ok(was>1&&!P.moving(bs)&&bs.every(b=>b.wx===0&&b.wy===0&&b.wz===0),`mid-shot, ${was} marbles moving and spinning: after the game zeroes them moving() is false at once and the spin is gone too`);
 const snap=bs.map(b=>b.x+','+b.y);for(let i=0;i<120;i++){P.stepFrame(bs,1/60);for(const b of bs){b.vx=b.vy=b.vz=0;b.z=b.r}}
 ok(!P.moving(bs)&&snap.join()===bs.map(b=>b.x+','+b.y).join(),'   and nothing creeps afterwards')}
console.log('the game filters captured marbles out of the list between shots; a marble may also be given a velocity directly:');
{const rand=rng(5);let ms=rack(rand);const s=P.body(START.x,START.y,SR,'s');P.launchShot(s,START.x,START.y,Math.PI,1);run([...ms,s]);ms=ms.slice(0,6);
 const s2=P.body(START.x,START.y,SR,'s'),bs=[...ms,s2];P.launchShot(s2,START.x,START.y,Math.PI,.8);ok(run(bs)<8,'a shorter list on the next shot is fine');
 ms[0].vx=300;ok(P.moving(bs),'a sleeping marble given a velocity by the game is moving');ok(run(bs)<8&&ms[0].asleep,'   and settles');
 const plain={x:50,y:50,z:MR,vx:100,vy:0,vz:0,r:MR,kind:'m'};ok(run([plain])<8&&plain.vx===0&&plain.x>50,'a plain object that never went through body() is adopted')}
console.log('odd frame times:');
{const s=P.body(0,0,SR,'s');P.launchShot(s,0,780,Math.PI,.8);const bs=[s];for(const dt of[0,-1,NaN,undefined,1e-9,5,Infinity])P.stepFrame(bs,dt);
 ok(Number.isFinite(s.x+s.y+s.z+s.vx+s.vy+s.vz)&&run(bs)<8,'dt of 0, negative, NaN, undefined, tiny, 5 s, Infinity: no error, no NaN, still settles')}
console.log('published signals:');
{const s=P.body(0,0,SR,'s');P.launchShot(s,0,780,Math.PI,1);const bs=[s];let sawAir=false,sawSlip=false,sawRoll=false,rested=0,lands=[];P.hooks.rest=()=>rested++;P.hooks.land=(b,imp,slip)=>lands.push([imp,slip]);
 while(P.moving(bs)){P.stepFrame(bs,1/60);if(s.air)sawAir=true;else if(s.slip>0)sawSlip=true;else if(Math.hypot(s.vx,s.vy)>0&&Math.abs(Math.hypot(s.vx,s.vy)-s.r*Math.hypot(s.wx,s.wy))<1e-6)sawRoll=true}
 ok(sawAir&&sawSlip&&sawRoll,'during a full-power shot the shooter is seen in the air (air), skidding (slip > 0) and rolling (slip = 0, v = r w)');
 ok(rested===1&&s.asleep&&!s.air&&s.slip===0,'hooks.rest fired once when it stopped; asleep is true');
 ok(lands.length>=2&&lands[0][0]>1000&&lands[0][1]>2000&&lands.every((l,i)=>!i||l[0]<lands[i-1][0]),`hooks.land(b, impact, slip): ${lands.map(l=>l.map(v=>v.toFixed(0)).join('/')).join('  ')} mm/s`)}
console.log('last resort: something keeps the table moving for ever (here a hook that kicks every marble that lands):');
{resetHooks();const rand=rng(6),ms=rack(rand),s=P.body(START.x,START.y,SR,'s'),bs=[...ms,s];P.hooks.land=b=>{b.vz=900;b.vx+=50};P.launchShot(s,START.x,START.y,Math.PI,1);
 let t=0;while(P.moving(bs)&&t<30){P.stepFrame(bs,1/60);t+=1/60}resetHooks();
 let pen=0;for(let i=0;i<bs.length;i++)for(let j=i+1;j<bs.length;j++)pen=Math.max(pen,bs[i].r+bs[j].r-Math.hypot(bs[i].x-bs[j].x,bs[i].y-bs[j].y));
 ok(Math.abs(t-PHYS.T_MAX)<.05&&bs.every(b=>b.z===b.r&&b.asleep)&&pen<.01,`moving() became false after ${t.toFixed(2)} s (the cut-off is ${PHYS.T_MAX} s, ahead of the game's own net at T_MAX + 3 s, which calls forceRest); every marble set down on the ground, none overlapping`);
 const a=P.body(0,0,MR,'m'),b=P.body(5,0,MR,'m'),c=P.body(0,0,SR,'s');c.z=200;c.vx=900;a.wz=50;a.asleep=false;P.forceRest([a,b,c]);
 ok(!P.moving([a,b,c])&&c.z===SR&&Math.hypot(a.x-b.x,a.y-b.y)>=2*MR-1e-6&&Math.hypot(a.x-c.x,a.y-c.y,a.z-c.z)>=MR+SR-1e-6,'forceRest(): everything is at rest on the ground at once, overlaps pushed apart')}
done('api');
