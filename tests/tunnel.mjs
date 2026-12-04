// No tunnelling: a marble at top speed (and well beyond) must never pass through another one or through the edge of the world.
import {P,ok,done,rng,resetHooks} from './_util.mjs';
const {MR,SR,MAXV,H}=P;resetHooks();const rand=rng(5);
let cases=0,missed=0,ghost=0,worstAngle=0,worstSkim=0;
for(const [v,ra,fps] of[[MAXV,SR,60],[MAXV,SR,30],[MAXV,SR,144],[MAXV*1.3,MR,60],[3900,MR,30],[3900,SR,120]]){
  for(let k=0;k<400;k++){
    const R=ra+MR,off=(rand()*2-1)*(R+3),start=-(60+rand()*40),dzc=ra-MR;      // random sideways offset and random phase of the step grid
    const a=P.body(start,off,ra,'m'),b=P.body(0,0,MR,'m'),bs=[a,b];a.vx=v;a.wy=v/ra;
    let hit=null;P.hooks.hit=(A,B,cs,nx,ny)=>{if(!hit)hit={nx,ny}};
    for(let i=0;i<40&&!hit;i++){P.stepFrame(bs,1/fps);if(a._x>R+5)break}
    P.forceRest(bs);   // end of this case: stop the clock that measures how long the table has been in motion
    const reach=Math.sqrt(R*R-dzc*dzc),skim=(v*H)**2/(8*R)+.02;   // a graze shallower than this can fall between two steps (0.13 mm at top speed)
    const should=Math.abs(off)<reach-skim,shouldNot=Math.abs(off)>reach+.001;cases++;worstSkim=Math.max(worstSkim,v<=MAXV?skim:0);
    if(should&&!hit)missed++;if(shouldNot&&hit)ghost++;
    if(hit&&should){const want=Math.atan2(-off,Math.sqrt(reach*reach-off*off)),got=Math.atan2(hit.ny,hit.nx);worstAngle=Math.max(worstAngle,Math.abs(want-got)*180/Math.PI)}
  }
}
ok(missed===0,`${cases} passes at ${MAXV}-3900 mm/s, at 30/60/120/144 Hz, random offsets and step phases: every pass that overlaps the marble's path by more than a hair (${worstSkim.toFixed(2)} mm at top speed) registers a hit (missed ${missed})`);
ok(ghost===0,`no hit is reported when the paths do not touch (${ghost})`);
ok(worstAngle<1.5,`the contact normal is the true one at the instant of touching, not that of the overlapped positions: worst error ${worstAngle.toFixed(2)} deg`);
{let out=0,n=0;for(let k=0;k<200;k++){const b=P.body((rand()-.5)*3000,(rand()-.5)*3000,k%2?MR:SR,'m');const a=rand()*6.283;b.vx=Math.cos(a)*3900;b.vy=Math.sin(a)*3900;b.vz=rand()*800;const bs=[b];
  for(let i=0;i<600&&P.moving(bs);i++){P.stepFrame(bs,1/30);n++;if(Math.abs(b._x)>P.BOUND.x2-b.r+1e-9||Math.abs(b._y)>P.BOUND.y2-b.r+1e-9||b._z<b.r)out++}}
 ok(out===0,`200 marbles thrown at the edge of the world at 3900 mm/s with 30 Hz frames: never outside it or under the ground in any of ${n} frames`)}
{const b=P.body(0,0,MR,'m');b.z=MR+3000;const bs=[b];let low=1e9;while(P.moving(bs)){P.stepFrame(bs,1/30);low=Math.min(low,b._z)}ok(low>=MR,`a marble dropped from 3 m (lands at ${Math.sqrt(2*9800*3000).toFixed(0)} mm/s) never goes below the ground`)}
done('tunnel');
