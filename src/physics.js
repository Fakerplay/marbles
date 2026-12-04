// Marbles: physics. Pure JavaScript with no rendering or DOM, so it can be tested headless (node).
// Units: millimetres, seconds, radians. x,y = position on the ground plane, z = height of the marble's centre (rests at z = r).
// The ring is at the origin; the player starts at +y and shoots toward -y.
//
// Model: every marble is a rigid solid sphere with a linear velocity (vx,vy,vz) and a spin (wx,wy,wz).
//  - Ground: Coulomb friction acts on the slip between the marble's lowest point and the dirt, so a marble that lands
//    sliding spins up until it rolls (a marble with no spin ends at 5/7 of its speed). A rolling marble loses speed to
//    rolling resistance; spin about the vertical axis dies away through pivot friction. Bounces lose more energy the
//    harder they are, and a rebound too small to see is dropped, which leaves the marble in clean resting contact.
//  - Marble on marble: an impulse along the line of centres (glass restitution) plus a friction impulse on the slip of
//    the two touching surfaces, spin included. That gives throw on cut shots and follow/draw from top/back spin, and
//    works the same in 3D when the shooter arrives in the air.
//  - Time: the simulation always advances in fixed steps of H seconds. stepFrame() banks the frame time and runs as
//    many whole steps as fit, then publishes positions blended between the last two steps. The sequence of steps, and
//    so the outcome of a shot, does not depend on the display frame rate.
//  - Rest: a marble on the ground with no velocity and no spin goes to sleep. Friction is a constant deceleration, so
//    every marble reaches exactly zero in finite time. As a last resort the whole table is put to rest after T_MAX
//    seconds of continuous motion. moving() is therefore certain to become false.
export const RING={x:0,y:0,r:220};
export const START={x:0,y:780};          // shooting spot
export const BOUND={x1:-1900,x2:1900,y1:-1900,y2:1900};
export const MR=12,SR=15,N=13;           // marble radius, shooter radius, marbles in the ring
export const MAXV=2900,LH=95;            // top launch speed (mm/s); launch height of the shooter's centre (mm)
export const H=1/480;                    // fixed simulation step (s)

// Every tunable number in one place (exported read-only for tests and tools).
export const PHYS=Object.freeze({
  G:9800,                // gravity, mm/s²
  LAUNCH_EXP:1.5,        // launch speed = power^LAUNCH_EXP * MAXV (a gentle pull is gentle; about half a pull reaches the ring, 70-75 % knocks marbles out)
  LAUNCH_VZ:-30,         // the flick leaves the finger almost level
  LAUNCH_SPIN:-0.1,      // spin from the flick as a fraction of rolling spin (negative = a little backspin off the finger pad)
  MU_GROUND:0.35,        // sliding friction, glass on packed dirt
  ROLL_DECEL:600,        // rolling resistance on packed dirt as a deceleration, mm/s² (coefficient 0.06)
  ROLL_DRAG:0,           // extra rolling loss proportional to speed, 1/s
  GRASS_ROLL:6,          // grass: rolling resistance multiplier
  GRASS_MU:0.6,          // grass: sliding friction
  GRASS_BOUNCE:0.45,     // grass: bounce multiplier
  SPIN_DECEL:25,         // pivot friction on spin about the vertical axis, rad/s²
  SPIN_DRAG:2,           // ... plus a part proportional to the spin, 1/s
  E_GROUND:0.55,         // ground restitution for a gentle touch ...
  E_GROUND_V:1500,       // ... falling as 1/(1+impact/E_GROUND_V): 0.30 at 1250 mm/s
  V_STICK:60,            // a rebound slower than this (0.2 mm high) is dropped: resting contact
  E_BALL:0.95,           // glass on glass restitution at low speed ...
  E_BALL_K:3e-5,         // ... falling by this much per mm/s of closing speed ...
  E_BALL_MIN:0.8,        // ... but never below this
  V_REST:25,             // marbles closing slower than this do not bounce off each other (stops jitter in a cluster)
  MU_BALL:0.10,          // friction between two glass surfaces
  E_WALL:0.4,            // the edge of the world
  LAND_MIN:80,           // hooks.land fires for landings harder than this, mm/s
  HIT_MIN:12,            // hooks.hit fires for collisions closing faster than this, mm/s ...
  HIT_GAP:0.04,          // ... and not again for the same marbles within this many seconds unless the new hit is harder
  SLOP:0.01,             // overlap left uncorrected, mm
  GAP:0.05,              // a marble this close to the ground counts as touching it, mm
  V_CAP:4000,W_CAP:800,  // safety limits on speed (mm/s) and spin (rad/s); never reached in normal play
  ITER:3,                // contact passes per step
  T_MAX:10,              // seconds of continuous motion after which everything is put to rest
});
const {G,MU_GROUND,ROLL_DECEL,ROLL_DRAG,GRASS_ROLL,GRASS_MU,GRASS_BOUNCE,SPIN_DECEL,SPIN_DRAG,E_GROUND,E_GROUND_V,V_STICK,
  E_BALL,E_BALL_K,E_BALL_MIN,V_REST,MU_BALL,E_WALL,LAND_MIN,HIT_MIN,HIT_GAP,SLOP,GAP,V_CAP,W_CAP,ITER,T_MAX}=PHYS;

// The game fills these in. They are how physics tells the game that something audible/visible happened.
// All speeds are in mm/s. Hooks are called in the middle of a step, with the bodies' true (not blended) positions.
export const hooks={
  land(b,impactSpeed,slipSpeed){},       // marble b came down on the ground at this downward speed; slipSpeed = how fast its underside skidded over the dirt at that moment
  hit(a,b,closingSpeed,nx,ny,nz,slideSpeed){}, // marbles a and b collided; (nx,ny,nz) is the unit normal from a to b; slideSpeed = how fast the two surfaces rubbed past each other
  inGrass(x,y){return false},            // is this ground point (mm) grass? Grass slows marbles
  wall(b,speed){},                       // marble b bounced off the edge of the world at this speed
  rest(b){},                             // marble b has come to rest (fell asleep)
};

// A marble. Fields the game may read: x,y,z, vx,vy,vz, r, kind, plus
//   wx,wy,wz  spin in rad/s about the physics axes        quat   orientation [x,y,z,w] in SCENE axes (scene x = x, scene y = z, scene z = y)
//   air       true while it is off the ground             slip   skid speed of its underside over the ground, mm/s (0 when rolling or in the air)
//   grass     true while it is on grass                   asleep true once it is at rest
// Rolling speed for a rolling sound is hypot(vx,vy) while !air.
// The game may overwrite x,y,z and vx,vy,vz at any time (it carries the shooter on the fingertip while aiming); this is picked up on the next call.
export function body(x,y,r,kind){
  const b={x,y,z:r,vx:0,vy:0,vz:0,wx:0,wy:0,wz:0,r,m:r*r*r,kind,out:false,shrink:1,mesh:null,px:x,py:y,
    quat:[0,0,0,1],air:false,slip:0,grass:false,asleep:true,
    _g:true,                          // in contact with the ground
    _x:x,_y:y,_z:r,_ox:x,_oy:y,_oz:r, // true position now, and one step ago (x,y,z hold a blend of the two between frames)
    _q:[0,0,0,1],_oq:[0,0,0,1],       // true orientation now, and one step ago
    _rx:x,_ry:y,_rz:r,_rvx:0,_rvy:0,_rvz:0,   // what we last published, to notice when the game overwrites it
    _ht:-1e9,_hc:0,_busy:false};                          // when its last collision was reported (step number) and how hard it was
  // start every marble in a different orientation (a fixed function of where it is placed, so runs repeat exactly)
  let s=Math.sin(x*12.9898+y*78.233+r*37.719)*43758.5453;const rn=()=>{s=Math.sin(s*91.3458+1.7)*47453.5453;return s-Math.floor(s)};
  const u=rn(),v=rn()*Math.PI*2,w=rn()*Math.PI*2,a=Math.sqrt(1-u),c=Math.sqrt(u),q=b._q;
  q[0]=a*Math.sin(v);q[1]=a*Math.cos(v);q[2]=c*Math.sin(w);q[3]=c*Math.cos(w);
  for(let i=0;i<4;i++)b._oq[i]=b.quat[i]=q[i];
  return b;
}

let acc=0,awakeT=0,tick=0;   // frame time not yet simulated; how long the table has been in motion; steps taken so far

// Put the shooter b at the launch point and send it off. power is 0..1, yaw is the heading (vx = sin(yaw), vy = cos(yaw)).
// spin (optional) is the flick's spin as a fraction of rolling spin: 1 = full topspin, 0 = none, negative = backspin.
// Returns the launch speed in mm/s.
export function launchShot(b,x,y,yaw,power,spin=PHYS.LAUNCH_SPIN){
  init(b);
  const v=setOff(b,x,y,yaw,power,spin);
  acc=0;awakeT=0;
  mark(b);
  return v;
}
// The launch speed for a pull of `power` (0..1), mm/s.
export function launchSpeed(power){return(power>0?Math.min(1,power):0)**PHYS.LAUNCH_EXP*MAXV}
function setOff(b,x,y,yaw,power,spin){
  const v=launchSpeed(power),sx=Math.sin(yaw),cy=Math.cos(yaw);
  b.x=x;b.y=y;b.z=LH;b.px=x;b.py=y;
  b.vx=sx*v;b.vy=cy*v;b.vz=PHYS.LAUNCH_VZ;
  b.wx=-cy*v/b.r*spin;b.wy=sx*v/b.r*spin;b.wz=0;   // rolling spin for this velocity, scaled
  b._g=false;b.asleep=false;b.air=true;b.slip=0;
  b._x=b._ox=x;b._y=b._oy=y;b._z=b._oz=LH;
  return v;
}

// Where would the shooter come to rest if it were launched like this and hit nothing? For the aim guide.
// It flies a private marble through exactly the same per-step code as a real shot (same launch, same fixed steps, same
// ground, grass and world edge), so the answer is bit-for-bit what launchShot + stepFrame give for an unobstructed shot.
// It has no side effects: no event hook fires (land, hit, wall, rest), and the step clock, the banked frame time, the
// motion timer and every real marble are left alone. hooks.inGrass is consulted, as a pure question about the ground.
// Returns `out` (a new object if none is given): x,y = rest point (mm); lx,ly = first touchdown (mm); t = seconds until at rest.
// Cost: one marble, no contacts; a full-power shot is about 700 steps (well under 0.1 ms).
let quiet=false,ghost=null;
export function predictRest(x,y,yaw,power,out={}){
  const b=ghost||(ghost=body(0,0,SR,'s')),was=quiet;
  setOff(b,x,y,yaw,power,PHYS.LAUNCH_SPIN);
  let n=0,landed=false;const max=Math.round(T_MAX/H);out.lx=x;out.ly=y;quiet=true;
  try{
    while(!b.asleep&&n<max){advance(b,H);finish(b);n++;if(!landed&&b.z<=b.r){landed=true;out.lx=b.x;out.ly=b.y}}
    if(!b.asleep)sleep(b);            // the same last resort as a real shot: at rest where it is after T_MAX
  }finally{quiet=was}
  out.x=b.x;out.y=b.y;out.t=n*H;
  return out;
}

// Advance all bodies in `bs` by dt seconds of game time (dt is at most 1/30).
export function stepFrame(bs,dt){
  const n=bs.length;let awake=false;
  for(let i=0;i<n;i++){const b=bs[i];sync(b);b.x=b._x;b.y=b._y;b.z=b._z;if(!b.asleep)awake=true}   // work on the true positions
  if(!awake){acc=0;awakeT=0}
  else{
    acc+=dt>0?Math.min(dt,.1):0;
    while(acc>=H){
      acc-=H;tick++;step(bs,H);awakeT+=H;
      if(awakeT>=T_MAX)restAll(bs);
      awake=false;for(let i=0;i<n;i++)if(!bs[i].asleep){awake=true;break}
      if(!awake){acc=0;awakeT=0;break}
    }
  }
  // publish: positions and orientations blended between the last two steps, so motion is smooth at any frame rate and in slow motion
  const k=acc/H;
  for(let i=0;i<n;i++){const b=bs[i];
    b._x=b.x;b._y=b.y;b._z=b.z;
    if(!b.asleep){
      b.x=b._ox+(b.x-b._ox)*k;b.y=b._oy+(b.y-b._oy)*k;b.z=b._oz+(b.z-b._oz)*k;
      const q=b._q,o=b._oq,Q=b.quat,d=q[0]*o[0]+q[1]*o[1]+q[2]*o[2]+q[3]*o[3]<0?-1:1;let s=0;
      for(let j=0;j<4;j++){Q[j]=o[j]*d+(q[j]-o[j]*d)*k;s+=Q[j]*Q[j]}
      s=1/Math.sqrt(s);for(let j=0;j<4;j++)Q[j]*=s;
    }else{const q=b._q,Q=b.quat;Q[0]=q[0];Q[1]=q[1];Q[2]=q[2];Q[3]=q[3]}
    b.air=!b._g;
    mark(b);
  }
}

// Is anything still in motion? False exactly when every marble is asleep: on the ground, zero velocity, zero spin.
export function moving(bs){
  let any=false;
  for(let i=0;i<bs.length;i++){sync(bs[i]);if(!bs[i].asleep)any=true}
  return any;
}

// Put everything to rest where it is, at once (marbles in the air are set down; overlaps are pushed apart).
export function forceRest(bs){
  for(let i=0;i<bs.length;i++){const b=bs[i];sync(b);b.x=b._x;b.y=b._y;b.z=b._z}
  restAll(bs);acc=0;awakeT=0;
  for(let i=0;i<bs.length;i++){const b=bs[i],q=b._q,Q=b.quat;b._x=b.x;b._y=b.y;b._z=b.z;Q[0]=q[0];Q[1]=q[1];Q[2]=q[2];Q[3]=q[3];b.air=false;mark(b)}
}
function restAll(bs){
  const n=bs.length;
  for(let i=0;i<n;i++){const b=bs[i];if(!fin(b)){b.x=fin0(b._ox);b.y=fin0(b._oy)}b.z=b.r;sleep(b)}
  for(let pass=0;pass<24;pass++){let moved=false;
    for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
      const a=bs[i],b=bs[j],R=a.r+b.r,dz=b.r-a.r,want=Math.sqrt(R*R-dz*dz);let dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy);
      if(d>=want-1e-9)continue;
      if(d<1e-9){dx=1;dy=0}else{dx/=d;dy/=d}
      const k=(want+1e-6-d)/(1/a.m+1/b.m);
      a.x-=dx*k/a.m;a.y-=dy*k/a.m;b.x+=dx*k/b.m;b.y+=dy*k/b.m;moved=true}
    if(!moved)break}
  for(let i=0;i<n;i++){const b=bs[i];b._ox=b.x;b._oy=b.y;b._oz=b.z}
}

// Kinetic plus potential energy of a marble (mass unit: mm³ of glass). For tests; call it between stepFrame calls.
export function energy(b){return .5*b.m*(b.vx*b.vx+b.vy*b.vy+b.vz*b.vz)+.2*b.m*b.r*b.r*(b.wx*b.wx+b.wy*b.wy+b.wz*b.wz)+b.m*G*(b._z-b.r)}   // uses the true height, not the blended one

// ---------------------------------------------------------------- internals
const fin=b=>Number.isFinite(b.x+b.y+b.z+b.vx+b.vy+b.vz+b.wx+b.wy+b.wz);
const fin0=v=>Number.isFinite(v)?v:0;
function mark(b){b._rx=b.x;b._ry=b.y;b._rz=b.z;b._rvx=b.vx;b._rvy=b.vy;b._rvz=b.vz}
function init(b){   // tolerate a body that was not made by body()
  if(b._q)return;
  const t=body(b.x,b.y,b.r,b.kind);for(const k in t)if(!(k in b))b[k]=t[k];
  b._x=b.x;b._y=b.y;b._z=b.z;b._ox=b.x;b._oy=b.y;b._oz=b.z;b.m=b.r*b.r*b.r;b.asleep=false;b._g=b.z<=b.r+GAP;mark(b);
}
function sleep(b){
  b.vx=b.vy=b.vz=0;b.wx=b.wy=b.wz=0;b.slip=0;b._g=true;b._ox=b.x;b._oy=b.y;b._oz=b.z;
  const q=b._q,o=b._oq;o[0]=q[0];o[1]=q[1];o[2]=q[2];o[3]=q[3];
  if(!b.asleep){b.asleep=true;if(!quiet)hooks.rest(b)}
}
// The game may have moved the marble or changed its velocity since we last published. Take its word for it.
function sync(b){
  init(b);
  if(b.x!==b._rx||b.y!==b._ry||b.z!==b._rz){
    if(!Number.isFinite(b.x+b.y+b.z)){b.x=b._x;b.y=b._y;b.z=b._z}
    if(b.z<=b.r+GAP){b.z=b.r;b._g=true}else{b._g=false;b.asleep=false}
    b._x=b._ox=b.x;b._y=b._oy=b.y;b._z=b._oz=b.z;
    const q=b._q,o=b._oq;o[0]=q[0];o[1]=q[1];o[2]=q[2];o[3]=q[3];
    b._rx=b.x;b._ry=b.y;b._rz=b.z;
  }
  if(b.vx!==b._rvx||b.vy!==b._rvy||b.vz!==b._rvz){
    if(!Number.isFinite(b.vx+b.vy+b.vz))b.vx=b.vy=b.vz=0;
    if(b.vx===0&&b.vy===0&&b.vz===0&&b._g){b.x=b._x;b.y=b._y;b.z=b._z;sleep(b);b._rx=b.x;b._ry=b.y;b._rz=b.z}   // stopped by the game (its safety net): that includes the spin
    else b.asleep=false;
    b._rvx=b.vx;b._rvy=b.vy;b._rvz=b.vz;
  }
}

// One fixed step.
function step(bs,h){
  const n=bs.length;
  for(let i=0;i<n;i++)advance(bs[i],h);
  for(let it=0;it<ITER;it++){
    let touched=false;
    for(let i=0;i<n;i++)for(let j=i+1;j<n;j++)if(collide(bs[i],bs[j]))touched=true;
    if(!touched)break;
    for(let i=0;i<n;i++)if(bs[i].asleep)bs[i].z=bs[i].r;else ground(bs[i]);
  }
  for(let i=0;i<n;i++)finish(bs[i]);
}
// First half of a step for one marble: move it (ground friction or free flight), turn it, keep it inside the world and on the ground.
function advance(b,h){
  b._ox=b.x;b._oy=b.y;b._oz=b.z;b._busy=false;
  if(b.asleep)return;
  const q=b._q,o=b._oq;o[0]=q[0];o[1]=q[1];o[2]=q[2];o[3]=q[3];
  if(b._g){rollAndSkid(b,h);b.x+=b.vx*h;b.y+=b.vy*h}
  else{b.x+=b.vx*h;b.y+=b.vy*h;b.z+=b.vz*h-.5*G*h*h;b.vz-=G*h;b.slip=0;b.grass=false}   // free flight, exact for constant gravity
  turn(b,h);walls(b);ground(b);
}
// Second half, after the contacts: safety limits, and sleep once it has really stopped.
function finish(b){
  if(b.asleep)return;
  if(!fin(b)){b.x=fin0(b._ox);b.y=fin0(b._oy);b.z=b.r;sleep(b);return}   // cannot happen; if it ever does, the marble stays where it last was
  const v2=b.vx*b.vx+b.vy*b.vy+b.vz*b.vz;if(v2>V_CAP*V_CAP){const k=V_CAP/Math.sqrt(v2);b.vx*=k;b.vy*=k;b.vz*=k}
  const w2=b.wx*b.wx+b.wy*b.wy+b.wz*b.wz;if(w2>W_CAP*W_CAP){const k=W_CAP/Math.sqrt(w2);b.wx*=k;b.wy*=k;b.wz*=k}
  if(b._g&&!b._busy&&b.vx===0&&b.vy===0&&b.vz===0&&b.wx===0&&b.wy===0&&b.wz===0)sleep(b);   // (_busy: still being pushed out of an overlap)
}

// Friction impulse at the lowest point of the marble: changes the speed by dv against the slip direction (ux,uy) and the spin to match.
function skid(b,ux,uy,dv){b.vx-=ux*dv;b.vy-=uy*dv;const k=2.5*dv/b.r;b.wx-=uy*k;b.wy+=ux*k}

// A marble in contact with the ground: sliding friction until it rolls, then rolling resistance; pivot friction on vertical spin.
function rollAndSkid(b,h){
  const still=b.vx===0&&b.vy===0&&b.wx===0&&b.wy===0;
  if(!still){
    const grass=b.grass=!!hooks.inGrass(b.x,b.y);
    // slip of the lowest point over the ground
    const ux=b.vx-b.r*b.wy,uy=b.vy+b.r*b.wx,s=Math.hypot(ux,uy);
    let rolling=true;b.slip=0;
    if(s>1e-9){const need=s*2/7,can=(grass?GRASS_MU:MU_GROUND)*G*h;      // need = the speed change that ends the slip exactly
      if(can<need){rolling=false;skid(b,ux/s,uy/s,can);b.slip=s-3.5*can}else skid(b,ux/s,uy/s,need)}
    const sp=Math.hypot(b.vx,b.vy),dec=(ROLL_DECEL*(grass?GRASS_ROLL:1)+ROLL_DRAG*sp)*h;
    if(rolling){
      if(sp<=dec)b.vx=b.vy=0;else{const k=(sp-dec)/sp;b.vx*=k;b.vy*=k}
      b.wx=-b.vy/b.r;b.wy=b.vx/b.r;                                      // rolling without slipping
    }else{
      if(sp<=dec)b.vx=b.vy=0;else{const k=(sp-dec)/sp;b.vx*=k;b.vy*=k}
      const ws=Math.hypot(b.wx,b.wy),dw=dec/b.r;if(ws<=dw)b.wx=b.wy=0;else{const k=(ws-dw)/ws;b.wx*=k;b.wy*=k}
    }
  }else b.slip=0;
  if(b.wz!==0){const a=Math.abs(b.wz),dw=(SPIN_DECEL+SPIN_DRAG*a)*h*(b.grass?3:1);b.wz=a<=dw?0:b.wz-Math.sign(b.wz)*dw}
}

// Turn the marble by its spin. The orientation is kept in scene axes (y up), a mirror image of the physics axes, so the spin vector is (-wx,-wz,-wy) there.
function turn(b,h){
  const ax=-b.wx,ay=-b.wz,az=-b.wy;if(ax===0&&ay===0&&az===0)return;
  const q=b._q,x=q[0],y=q[1],z=q[2],w=q[3],k=.5*h;
  let nx=x+k*(ax*w+ay*z-az*y),ny=y+k*(ay*w+az*x-ax*z),nz=z+k*(az*w+ax*y-ay*x),nw=w-k*(ax*x+ay*y+az*z);
  const s=1/Math.sqrt(nx*nx+ny*ny+nz*nz+nw*nw);q[0]=nx*s;q[1]=ny*s;q[2]=nz*s;q[3]=nw*s;
}

function walls(b){
  if(b.x<BOUND.x1+b.r){b.x=BOUND.x1+b.r;if(b.vx<0){if(!quiet)hooks.wall(b,-b.vx);b.vx=-b.vx*E_WALL}}
  else if(b.x>BOUND.x2-b.r){b.x=BOUND.x2-b.r;if(b.vx>0){if(!quiet)hooks.wall(b,b.vx);b.vx=-b.vx*E_WALL}}
  if(b.y<BOUND.y1+b.r){b.y=BOUND.y1+b.r;if(b.vy<0){if(!quiet)hooks.wall(b,-b.vy);b.vy=-b.vy*E_WALL}}
  else if(b.y>BOUND.y2-b.r){b.y=BOUND.y2-b.r;if(b.vy>0){if(!quiet)hooks.wall(b,b.vy);b.vy=-b.vy*E_WALL}}
}

// Keep the marble on or above the ground and decide whether it is in contact with it.
function ground(b){
  const below=b.r-b.z;
  if(below<0){                       // above the ground
    if(!b._g)return;
    if(b.vz>V_STICK||below<-1)b._g=false;        // it really left the ground
    else{b.z=b.r;if(b.vz>0)b.vz=0;else if(b.vz<0)press(b)}
    return;
  }
  if(!b._g&&below>0&&b.vz<0){const v2=b.vz*b.vz-2*G*below;b.vz=v2>0?-Math.sqrt(v2):0}   // the step overshot the ground: speed at the moment of touching
  b.z=b.r;
  if(b.vz<0)press(b);
  else if(b.vz<=V_STICK){b.vz=0;b._g=true}
  else b._g=false;
}

// The marble comes down on the ground at speed -vz: bounce (or not) and skid.
function press(b){
  const imp=-b.vz,grass=!!hooks.inGrass(b.x,b.y),landing=!b._g;
  let up=imp*E_GROUND/(1+imp/E_GROUND_V)*(grass?GRASS_BOUNCE:1);if(up<V_STICK)up=0;
  b.vz=up;b._g=up===0;
  const ux=b.vx-b.r*b.wy,uy=b.vy+b.r*b.wx,s=Math.hypot(ux,uy);
  if(s>1e-9)skid(b,ux/s,uy/s,Math.min((grass?GRASS_MU:MU_GROUND)*(imp+up),s*2/7));
  if(landing&&imp>=LAND_MIN&&!quiet)hooks.land(b,imp,s);   // a marble squeezed into the dirt by another one is not a landing
}

// Move a marble back to where it was t seconds ago (free flight if it is in the air), or forward again.
function back(b,t){b.x-=b.vx*t;b.y-=b.vy*t;if(!b._g){b.z-=b.vz*t+.5*G*t*t;b.vz+=G*t}}
function fwd(b,t){b.x+=b.vx*t;b.y+=b.vy*t;if(!b._g){b.z+=b.vz*t-.5*G*t*t;b.vz-=G*t}else if(b.vz>V_STICK)b.z+=b.vz*t}

// Two marbles: returns true if they touch.
function collide(a,b){
  let dx=b.x-a.x,dy=b.y-a.y;const R=a.r+b.r;
  if(dx>=R||dx<=-R||dy>=R||dy<=-R)return false;
  let dz=b.z-a.z,d2=dx*dx+dy*dy+dz*dz;if(d2>=R*R)return false;
  if(a.asleep&&b.asleep&&d2>(R-.02)*(R-.02))return false;   // two sleepers in resting contact are left alone (only a real overlap, which the game never creates, is pushed apart)
  // The step has carried them into each other. If they are closing, go back to the instant they first touched, so the
  // bounce happens at the true point of contact (this is what makes cut angles right at speed), then play the rest of the step forward.
  let tau=0;
  {const ux=b.vx-a.vx,uy=b.vy-a.vy,uz=b.vz-a.vz,pv=dx*ux+dy*uy+dz*uz,u2=ux*ux+uy*uy+uz*uz;
   // (a glancing pair may already be past its closest point when the step ends; that still counts if the two were apart when the step began)
   const ox=b._ox-a._ox,oy=b._oy-a._oy,oz=b._oz-a._oz;
   if(u2>0&&(pv<0||ox*ox+oy*oy+oz*oz>=R*R)){tau=(pv+Math.sqrt(pv*pv-u2*(d2-R*R)))/u2;
     if(tau>0&&tau<=H){back(a,tau);back(b,tau);dx=b.x-a.x;dy=b.y-a.y;dz=b.z-a.z;d2=dx*dx+dy*dy+dz*dz}else tau=0}}
  const d=Math.sqrt(d2);let nx=1,ny=0,nz=0;if(d>1e-9){nx=dx/d;ny=dy/d;nz=dz/d}
  const ia=1/a.m,ib=1/b.m,im=ia+ib;
  // velocity of b's touching point relative to a's (spin included): point on a = va + wa × (ra n), point on b = vb − wb × (rb n)
  const sx=a.r*a.wx+b.r*b.wx,sy=a.r*a.wy+b.r*b.wy,sz=a.r*a.wz+b.r*b.wz;
  const rx=b.vx-a.vx-(sy*nz-sz*ny),ry=b.vy-a.vy-(sz*nx-sx*nz),rz=b.vz-a.vz-(sx*ny-sy*nx);
  const vn=rx*nx+ry*ny+rz*nz;
  let cs=0,vt=0;
  if(vn<0){
    cs=-vn;const e=cs>V_REST?Math.max(E_BALL_MIN,E_BALL-E_BALL_K*cs):0,jn=(1+e)*cs/im;
    let px=jn*nx,py=jn*ny,pz=jn*nz;                    // impulse on b (a gets the opposite)
    const tx=rx-vn*nx,ty=ry-vn*ny,tz=rz-vn*nz;vt=Math.hypot(tx,ty,tz);
    if(vt>1e-9){const jt=Math.min(MU_BALL*jn,vt*2/7/im)/vt;px-=tx*jt;py-=ty*jt;pz-=tz*jt}   // friction: at most enough to stop the surfaces sliding
    a.vx-=px*ia;a.vy-=py*ia;a.vz-=pz*ia;b.vx+=px*ib;b.vy+=py*ib;b.vz+=pz*ib;
    const cx=ny*pz-nz*py,cy=nz*px-nx*pz,cz=nx*py-ny*px,ka=2.5*ia/a.r,kb=2.5*ib/b.r;   // both spins change by −(r/I)(n × impulse)
    a.wx-=cx*ka;a.wy-=cy*ka;a.wz-=cz*ka;b.wx-=cx*kb;b.wy-=cy*kb;b.wz-=cz*kb;
    a.asleep=b.asleep=false;
  }
  if(tau>0){fwd(a,tau);fwd(b,tau)}
  if(cs>=HIT_MIN){   // report it, but not the rattle of a marble squeezed between another one and the ground: the same two within HIT_GAP seconds only if harder
    const again=tick-a._ht<HIT_GAP/H&&tick-b._ht<HIT_GAP/H&&cs<=Math.max(a._hc,b._hc);
    if(!again){a._ht=b._ht=tick;a._hc=b._hc=cs;hooks.hit(a,b,cs,nx,ny,nz,vt)}
  }
  if(tau>0)return true;
  // (only reached for marbles that were already touching: resting or squeezed contact)
  // Push them apart, unless they are flying apart fast enough to be clear of each other within the next step anyway.
  const sep=(b.vx-a.vx)*nx+(b.vy-a.vy)*ny+(b.vz-a.vz)*nz,pen=sep>30&&sep*H>=R-d?0:R-d-SLOP;
  if(pen>1e-6){
    // a marble that gets shoved stays awake (or wakes up) for at least one more step, so it can in turn make room among its neighbours
    a._busy=b._busy=true;a.asleep=b.asleep=false;const k=pen/im;a.x-=nx*k*ia;a.y-=ny*k*ia;a.z-=nz*k*ia;b.x+=nx*k*ib;b.y+=ny*k*ib;b.z+=nz*k*ib}
  return true;
}
