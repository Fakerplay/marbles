// Marble-on-marble collisions: restitution, momentum, the 90 degree rule, throw, follow and draw, airborne hits.
import {P,ok,done,run,resetHooks} from './_util.mjs';
const {PHYS,MR,SR}=P,e=v=>Math.max(PHYS.E_BALL_MIN,PHYS.E_BALL-PHYS.E_BALL_K*v);
const deg=r=>r*180/Math.PI;
function pair(v,offset,opt={}){   // marble a moves along +x at speed v toward marble b, which is at rest; offset = sideways miss distance
  resetHooks();
  const ra=opt.ra||MR,a=P.body(-Math.sqrt((ra+MR)**2-offset*offset)-1,offset,ra,'m'),b=P.body(0,0,MR,'m');   // starts 1 mm short of touching
  if(opt.air){a.z=500+ra;b.z=500+MR}   // in free fall side by side: nothing but the collision acts between them
  a.vx=v;a.wy=(opt.spin||0)*v/ra;   // spin 1 = rolling forward, -1 = full backspin
  let post=null;P.hooks.hit=(A,B,cs,nx,ny,nz,slide)=>{if(!post)post={avx:A.vx,avy:A.vy,avz:A.vz,bvx:B.vx,bvy:B.vy,bvz:B.vz,cs,nx,ny,nz,slide,ax:A.x,ay:A.y}};
  const bs=[a,b];let pre=null;
  for(let i=0;i<4000&&!post;i++){pre={vx:a.vx,vy:a.vy,vz:a.vz,bvz:b.vz};P.stepFrame(bs,P.H)}
  pre.vz-=PHYS.G*P.H;pre.bvz-=PHYS.G*P.H;   // gravity acted on both during the step of the hit
  return{a,b,bs,pre,post};
}
console.log('head-on, equal mass, no spin (in free fall, so only the collision acts):');
for(const v of[200,600,1200,2300]){
  const {pre,post}=pair(v,0,{air:true}),E=e(post.cs),got=(post.bvx-post.avx)/post.cs;
  ok(Math.abs(post.cs-v)<1e-9&&Math.abs(got-E)<1e-9,`v=${v}: separation/closing = ${got.toFixed(4)} (restitution set to ${E.toFixed(4)})`);
  ok(Math.abs(post.bvx-(1+E)/2*v)<1e-6&&Math.abs(post.avx-(1-E)/2*v)<1e-6,`v=${v}: target leaves at ${post.bvx.toFixed(1)} = (1+e)/2 v; striker keeps ${post.avx.toFixed(1)} = (1-e)/2 v`);
  ok(Math.abs(post.avx+post.bvx-pre.vx)<1e-6,`v=${v}: momentum conserved`);
}
console.log('head-on on the ground, rolling striker:');
for(const v of[600,2300]){const {post}=pair(v,0,{spin:1}),E=e(post.cs),got=(post.bvx-post.avx)/post.cs;
  ok(Math.abs(got-E)<1e-9&&post.bvx>.9*post.cs,`v=${v}: closing ${post.cs.toFixed(0)}, separation/closing = ${got.toFixed(4)} (set ${E.toFixed(4)}); target leaves at ${post.bvx.toFixed(0)}`)}
console.log('shooter (r=15) into marble (r=12), in free fall, off-centre in 3D:');
{resetHooks();const a=P.body(-45,5,SR,'s'),b=P.body(0,0,MR,'m');a.z=500+SR+6;b.z=500+MR;a.vx=1500;a.wy=40;a.wz=25;a.wx=-10;b.wz=-30;let post=null;
 const snap=()=>({av:[a.vx,a.vy,a.vz],bv:[b.vx,b.vy,b.vz],aw:[a.wx,a.wy,a.wz],bw:[b.wx,b.wy,b.wz]});
 P.hooks.hit=(A,B,cs,nx,ny,nz)=>{post=post||Object.assign(snap(),{cs,n:[nx,ny,nz]})};
 const bs=[a,b];let pre;for(let i=0;i<50&&!post;i++){pre=snap();P.stepFrame(bs,P.H)}
 pre.av[2]-=PHYS.G*P.H;pre.bv[2]-=PHYS.G*P.H;   // gravity acted on both during the step of the hit
 const cross=(u,v)=>[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]],sub=(u,v)=>u.map((x,i)=>x-v[i]),mul=(u,k)=>u.map(x=>x*k),mag=u=>Math.hypot(...u);
 const Pb=mul(sub(post.bv,pre.bv),b.m),Pa=mul(sub(post.av,pre.av),a.m);   // impulse received by each
 ok(mag(Pa.map((x,i)=>x+Pb[i]))/mag(Pb)<1e-12,`linear momentum conserved in 3D (closing speed ${post.cs.toFixed(0)} mm/s, normal ${post.n.map(x=>x.toFixed(2))})`);
 const Ia=.4*a.m*a.r*a.r,Ib=.4*b.m*b.r*b.r,dLa=mul(sub(post.aw,pre.aw),Ia),dLb=mul(sub(post.bw,pre.bw),Ib),Ta=cross(mul(post.n,a.r),Pa),Tb=cross(mul(post.n,-b.r),Pb);
 ok(mag(sub(dLa,Ta))/mag(Ta)<1e-9&&mag(sub(dLb,Tb))/mag(Tb)<1e-9,`each marble's change of spin equals the torque of the contact impulse (angular momentum conserved); spin change ${mag(sub(post.aw,pre.aw)).toFixed(1)} and ${mag(sub(post.bw,pre.bw)).toFixed(1)} rad/s`);
 const ke=s=>.5*a.m*mag(s.av)**2+.5*b.m*mag(s.bv)**2+.5*Ia*mag(s.aw)**2+.5*Ib*mag(s.bw)**2;
 ok(ke(post)<ke(pre),`kinetic energy falls in the hit (to ${(ke(post)/ke(pre)*100).toFixed(1)} %)`)}
console.log('shooter (r=15) into marble (r=12) on the ground, head-on:');
{const {pre,post}=pair(1500,0,{ra:SR});
 ok(post.avx>0&&post.bvx>pre.vx,`heavier shooter keeps going (${post.avx.toFixed(0)} mm/s), marble leaves faster than the shooter came (${post.bvx.toFixed(0)} vs ${pre.vx.toFixed(0)})`);
 ok(post.avz>0&&post.nz<0,`shooter rides up slightly on the smaller marble (vz ${post.avz.toFixed(0)} mm/s)`)}
console.log('oblique hits, equal mass, target at rest, no spin (angle between the two marbles straight after the hit):');
for(const off of[4,8,12,16,20,23]){
  const {pre,post}=pair(1000,off,{air:true}),ang=deg(Math.acos((post.avx*post.bvx+post.avy*post.bvy)/Math.hypot(post.avx,post.avy)/Math.hypot(post.bvx,post.bvy)));
  const line=deg(Math.atan2(post.ny,post.nx)),obj=deg(Math.atan2(post.bvy,post.bvx)),thr=obj-line,th=-line*Math.PI/180,E=e(post.cs);
  const ideal=90-deg(Math.atan((1-E)*Math.cos(th)/(2*Math.sin(th))));   // what restitution alone gives, without friction
  ok(ang<=ideal+1e-6&&ang>ideal-7,`offset ${off} mm (cut ${(-line).toFixed(1)} deg): separation ${ang.toFixed(1)} deg (restitution alone would give ${ideal.toFixed(1)}; friction takes the rest); throw ${thr.toFixed(2)} deg`);
  if(-line>25)ok(ang>80,'   within 10 deg of a right angle');
  ok(thr>0&&thr<=deg(Math.atan(PHYS.MU_BALL))+1e-6,`   target is thrown off the line of centres toward the striker's direction of travel, by no more than atan(friction) = ${deg(Math.atan(PHYS.MU_BALL)).toFixed(2)} deg`);
  ok(Math.abs(post.avx+post.bvx-pre.vx)<1e-6&&Math.abs(post.avy+post.bvy-pre.vy)<1e-6,'   momentum conserved');
}
console.log('follow and draw (equal marbles, head-on at 1000 mm/s, then left to settle):');
{const res={};for(const[name,spin]of[['draw',-1],['stun',0],['follow',1]]){const {a,b,bs,post}=pair(1000,0,{spin});const t=run(bs);res[name]=a.x-post.ax;
  ok(t<8,`${name}: striker ends ${(a.x-post.ax).toFixed(1)} mm from the point of impact, target ${b.x.toFixed(0)} mm, settled in ${t.toFixed(2)} s`)}
 ok(res.draw<-5,'backspin pulls the striker back');ok(res.follow>res.stun+5&&res.stun>res.draw,'topspin follows through further than a stun shot')}
console.log('side spin transfers on a hit:');
{resetHooks();const a=P.body(-25,0,MR,'m'),b=P.body(0,0,MR,'m');a.vx=800;a.wz=60;const bs=[a,b];let got=null;P.hooks.hit=(A,B)=>{if(!got)got={bwz:B.wz,bvy:B.vy}};
 for(let i=0;i<2000&&!got;i++)P.stepFrame(bs,P.H);
 ok(got.bwz<0&&Math.abs(got.bvy)>1,`target picks up opposite spin (${got.bwz.toFixed(1)} rad/s) and is thrown sideways (${got.bvy.toFixed(1)} mm/s)`);ok(run(bs)<8,'and it all settles')}
console.log('shooter arriving in the air:');
for(const off of[30,12,0,-8,-16,-24,-32,-40]){   // where the shooter would first touch down if the marble were not there (the marble is at 0; the shooter flies toward negative y)
  resetHooks();const m=P.body(0,0,MR,'m'),s=P.body(0,200,SR,'s');let hits=0,lands=0,nz=0;P.hooks.hit=(A,B,cs,nx,ny,n3)=>{if(!hits)nz=n3;hits++};P.hooks.land=()=>lands++;
  // launch so that the shooter comes down on (or just beside) the marble: find the power whose first touchdown is at y = off
  let lo=.05,hi=1;for(let k=0;k<40;k++){const p=(lo+hi)/2,t=P.body(0,200,SR,'s');P.launchShot(t,0,200,Math.PI,p);let y=null;const sv=P.hooks.land;P.hooks.land=b=>{if(y===null)y=b.y};for(let i=0;i<400&&y===null;i++)P.stepFrame([t],P.H);P.hooks.land=sv;if(y>off)lo=p;else hi=p}
  P.launchShot(s,0,200,Math.PI,(lo+hi)/2);const bs=[m,s];let emax=-Infinity,ep=P.energy(m)+P.energy(s),t=0;
  while(P.moving(bs)&&t<12){P.stepFrame(bs,P.H);t+=P.H;const en=P.energy(m)+P.energy(s);emax=Math.max(emax,(en-ep)/ep);ep=en||1e-9}
  const d=Math.hypot(m.x-s.x,m.y-s.y,m.z-s.z);
  ok(hits>0&&t<12&&m.z===MR&&s.z===SR&&d>=MR+SR-.02,`touchdown aimed at y=${off}: ${hits} hit(s), first contact normal tilted ${deg(Math.asin(Math.abs(nz))).toFixed(0)} deg from level, settled in ${t.toFixed(2)} s, both on the ground ${d.toFixed(1)} mm apart`);
  ok(emax<1e-9,`   energy never rose in any step (largest change ${emax.toExponential(1)})`);
}
done('collisions');
