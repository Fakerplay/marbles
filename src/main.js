import {showFailure,never} from './compat.js';   // first on purpose: without WebGL 2 nothing below this line runs
import * as THREE from 'three';
import {RING,START,MR,SR,N,MAXV,LH,PHYS,hooks,body,launchShot,stepFrame,moving,predictRest,forceRest} from './physics.js';
import * as sfx from './audio.js';
import {loadAll} from './assets.js';
import * as quality from './quality.js';
import {diag} from './diag.js';
import {GroundProjectedSkybox} from 'three/addons/objects/GroundProjectedSkybox.js';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {Pass,FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {BokehShader} from 'three/addons/shaders/BokehShader.js';
import {OutputShader} from 'three/addons/shaders/OutputShader.js';

const $=id=>document.getElementById(id);
const DBG=location.hash==='#dbg';
const CALM=matchMedia('(prefers-reduced-motion:reduce)').matches;

// ================= PHYSICS lives in physics.js (mm, seconds; z up) =================
const S=0.1;                              // physics mm → scene cm

// Seeded random numbers. `rnd` is the one stream behind everything a player or a test can observe (where the dirt ends, the chalk,
// marble patterns and orientations). Decoration whose amount depends on the quality tier (the grass) draws from its own stream and
// the main stream restarts from a fixed value once the world is built, so no tier can shift what comes after. The two constants are
// where the single stream of the original game stood at those points on a desktop: High looks exactly as it did.
const mkRnd=s0=>{let s=s0;return()=>(s=(s*16807)%2147483647)/2147483647};
const DECOR_SEED=1925017613,GAME_SEED=1049239840;
let seed=11;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
const rr=(a,b)=>a+rnd()*(b-a);
function mkNoise(n=4,f=1.6){const k=[];for(let i=0;i<n;i++){const s=f*(1+i*.7);k.push([rr(-1,1)*s,rr(-1,1)*s,rr(-1,1)*s,rr(0,6.3)])}
  return(x,y,z)=>{let v=0;for(const a of k)v+=Math.sin(a[0]*x+a[1]*y+a[2]*z+a[3]);return v/n}}
// where the bare dirt ends and the grass starts (scene cm; ring at the origin, player at +z)
const PATH_X=80,PATH_FAR=-80,PATH_NEAR=165;
const edgeN=mkNoise(4,.03),edgeN2=mkNoise(3,.11);
const grassiness=(x,z)=>{const e=edgeN(x,0,z)*16+edgeN2(x,0,z)*5;return Math.max(0,Math.min(1,Math.max((Math.abs(x)-PATH_X+e)/22,(PATH_FAR-z+e)/22,(z-PATH_NEAR+e)/22)))};

let marbles=[],striker=null;
var ringMesh=null,pitMesh=null,idleB=null,VAR='ring';   // (var: buildWorld runs before the modes block below is reached)
const calls=new Set();
const calledRing=()=>VAR==='ring'&&mode===2;
function targetOptions(){
  const options=marbles.flatMap((body,id)=>body.out||teamOf(id)===cur?[]:[{body,id}]);
  if(idleB)options.push({body:idleB,id:-1});
  return options;
}
function pickTarget(x,y,touch){
  let nearest=null, distance=touch?40:26;
  for(const option of targetOptions()){
    const point=option.body.mesh.position.clone().project(camera);
    if(Math.abs(point.z)>1) continue;
    const gap=Math.hypot((point.x+1)*innerWidth/2-x,(1-point.y)*innerHeight/2-y);
    if(gap<distance){nearest=option;distance=gap}
  }
  if(!nearest){toast('Tap a rival marble, gold, or the rival shooter');return}
  const id=nearest.id;
  if(calls.has(id)) calls.delete(id);
  else {
    if(id<0 || [...calls].some(k=>k<0)) calls.clear();
    if(calls.size===3){toast('Three targets already called');return}
    calls.add(id);
  }
  toast([...calls].some(k=>k<0)?'Rival shooter called':calls.size+' of 3 targets called');
}
function drawCalls(){
  const el=$('callMarks');
  el.hidden=state!=='aim'||paused||!calls.size;
  if(el.hidden) return;
  while(el.children.length<calls.size) el.append(document.createElement('i'));
  let index=0;
  for(const id of calls){
    const b=id<0?idleB:marbles[id];
    if(!b) continue;
    const point=b.mesh.position.clone().project(camera);
    const mark=el.children[index++];
    mark.style.left=(point.x+1)*50+'%';
    mark.style.top=(1-point.y)*50+'%';
  }
  while(el.children.length>index) el.lastChild.remove();
}
function live(){const a=marbles.filter(m=>!m.out);if(striker)a.push(striker);if(idleB)a.push(idleB);return a}

// ================= SOUND lives in audio.js. Here: optional storage and haptics (both may be missing or blocked) =================
const store={d:{},set(k,v){this.d[k]=v;try{localStorage.setItem('marbles.v1',JSON.stringify(this.d))}catch(_){}}};
try{const v=JSON.parse(localStorage.getItem('marbles.v1')||'{}');store.d=v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch(_){store.d={}}
const buzz=p=>{try{if(navigator.vibrate&&!sfx.isMuted())navigator.vibrate(p)}catch(_){}};

// ================= RENDERER =================
const cv=$('c');
// compat.js has already checked that the browser offers WebGL 2. Creating the real context can still fail (a blocked or exhausted
// graphics driver), and three.js would then throw or quietly fall back to WebGL 1: show the failure card instead and stop here.
let renderer=null;
try{renderer=new THREE.WebGLRenderer({canvas:cv,antialias:true,powerPreference:'high-performance'})}catch(_){}
if(!renderer||!renderer.capabilities.isWebGL2){try{renderer&&renderer.dispose()}catch(_){}showFailure();await never()}
// ================= QUALITY lives in quality.js. Q is the live settings object: every tier-dependent value below is read from it =================
const MOBILE=matchMedia('(pointer:coarse)').matches&&Math.min(innerWidth,innerHeight)<820;   // a phone; read nowhere else
const Q=quality.initQuality({store,phone:MOBILE,search:location.search}),governor=quality.governor;
const pixelRatio=()=>Math.min(devicePixelRatio||1,Q.pixelRatioCap);
// anisotropic filtering: each texture has its own ceiling (the ground and chalk take all the device has, skin and marbles up to 8)
const ANISO=[],aniso=cap=>Math.min(cap,Q.anisotropy,renderer.capabilities.getMaxAnisotropy()),setAniso=(t,cap=Infinity)=>{ANISO.push([t,cap]);t.anisotropy=aniso(cap);return t};
renderer.setPixelRatio(pixelRatio());
// shadows: soft or hard-edged per tier, and drawn only on frames where something that casts one has moved (see shadowCheck)
const shadowType=()=>Q.shadowSoft?THREE.PCFSoftShadowMap:THREE.BasicShadowMap;
renderer.shadowMap.enabled=true;renderer.shadowMap.type=shadowType();renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
// The refraction buffer (glass 'refract') holds one pixel per CSS pixel and is never larger than the scene buffer: on a dense screen the
// glass bends a picture of the scene that is as sharp as the page itself, at 1/pixelRatio of the scene's linear size. three.js r160 sizes
// that buffer from getDrawingBufferSize each time it draws the pass and samples it by normalised screen position, so reporting the
// smaller size while (and only while) the scene is being drawn is all it takes. The buffer is also made non-multisampled (trimRefraction).
const refractScale=()=>Math.min(1,1/renderer.getPixelRatio()),_bufSize=renderer.getDrawingBufferSize;let drawing=false;
renderer.getDrawingBufferSize=function(t){_bufSize.call(this,t);if(drawing){const k=refractScale();if(k<1)t.set(Math.max(1,Math.floor(t.x*k)),Math.max(1,Math.floor(t.y*k)))}return t};
// three.js creates its refraction buffer with 4 samples and offers no setting for it. The buffer is only ever seen through glass, so
// once it exists it is switched to a plain one: three.js builds it again, without multisampling, the next time it draws the pass.
function trimRefraction(){const t=diag.refractionTarget();if(t&&t.samples>0){t.samples=0;t.dispose()}}

renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=.74;
const scene=new THREE.Scene();
const camera=new THREE.PerspectiveCamera(52,1,1,60000);
let composer=null,bokeh=null,grainPass=null,usePost=true;
function resize(){const w=innerWidth,h=innerHeight;renderer.setSize(w,h,false);camera.aspect=w/h;camera.fov=w<h?66:52;camera.updateProjectionMatrix();if(composer)sizePost()}
addEventListener('resize',resize);resize();
const V=(x,y,z)=>new THREE.Vector3(x,y,z),N3=(x,y,z)=>V(x,y,z).normalize();

// ================= ASSETS are loaded and decoded by assets.js; A is what it returns =================
let A=null;

// ================= WORLD =================
const SUN_DIR=N3(-.6,.368,.71);          // matches the sun in the sky photo
let sun,ENV,grass=null,grassEnds=[],groundMat=null;const windT={value:0};
// one blade: a tapering, curved strip of `seg` segments (2 triangles each), dark at the root and pale at the tip
function bladeGeo(seg){const bg=new THREE.PlaneGeometry(1,1,1,seg);bg.translate(0,.5,0);const bp=bg.attributes.position,bc=new Float32Array(bp.count*3),lo=new THREE.Color('#4d5c20'),hi=new THREE.Color('#cdc474'),c=new THREE.Color();
  for(let i=0;i<bp.count;i++){const t=bp.getY(i);bp.setX(i,bp.getX(i)*(1-t*.94));bp.setZ(i,t*t*.5);c.copy(lo).lerp(hi,Math.pow(t,1.4));bc[i*3]=c.r;bc[i*3+1]=c.g;bc[i*3+2]=c.b}
  bg.setAttribute('color',new THREE.BufferAttribute(bc,3));bg.computeVertexNormals();return bg}
// the grass is planted once at full density, clump by clump; a tier draws the first clumps up to its number of blades
const grassCount=()=>{for(const e of grassEnds)if(e>=Q.grassBlades)return e;return grassEnds.length?grassEnds[grassEnds.length-1]:0};
function buildWorld(){
  for(const k of['dirtD','dirtN','dirtA','grassD','grassN','grassA']){const t=A[k];t.wrapS=t.wrapT=THREE.RepeatWrapping;setAniso(t)}
  A.dirtD.colorSpace=A.grassD.colorSpace=THREE.SRGBColorSpace;
  // sky: lights the scene, shows in reflections, and is projected onto a dome and ground so the meadow carries on to the horizon
  A.sky.mapping=THREE.EquirectangularReflectionMapping;ENV=A.sky;scene.environment=ENV;
  const dome=new GroundProjectedSkybox(ENV,{height:150,radius:2600});dome.scale.setScalar(20000);scene.add(dome);
  sun=new THREE.DirectionalLight(new THREE.Color(1,.86,.7),5.2);sun.castShadow=true;sun.shadow.mapSize.set(Q.shadowSize,Q.shadowSize);
  Object.assign(sun.shadow.camera,{left:-130,right:130,top:130,bottom:-130,near:10,far:900});sun.shadow.bias=-.0004;sun.shadow.normalBias=.06;sun.shadow.radius=2.5;sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun);scene.add(sun.target);

  // ground: scanned red dirt on the play patch, scanned grass floor around it, blended per pixel
  // The three blend values (grass blend, tint noise, distance fade) used to ride on the vertices of a 330x330 plane (217,800 triangles).
  // They now live in a small mask texture with one texel exactly where each of those vertices was, filtered linearly, on a plane of
  // 128 triangles: the same values at the same places, so the dirt-to-grass edge is where and how it was.
  const GS=2600,SEG=330,MW=SEG+1,geo=new THREE.PlaneGeometry(GS,GS,8,8);geo.rotateX(-Math.PI/2);geo.translate(0,0,60);
  const p=geo.attributes.position,uv=geo.attributes.uv,msk=new Uint8Array(MW*MW*4),tn=mkNoise(4,.012);
  for(let i=0;i<p.count;i++)uv.setXY(i,p.getX(i)/207,-p.getZ(i)/207);
  for(let j=0;j<MW;j++)for(let i=0;i<MW;i++){const x=-GS/2+i*GS/SEG,z=-GS/2+60+j*GS/SEG,o=(j*MW+i)*4;
    msk[o]=Math.round(grassiness(x,z)*255);msk[o+1]=Math.round((.5+.5*tn(x,0,z))*255);msk[o+2]=Math.round(Math.min(1,Math.max(0,(Math.hypot(x,z-60)-700)/520))*255);msk[o+3]=255}
  const mask=new THREE.DataTexture(msk,MW,MW,THREE.RGBAFormat);mask.magFilter=mask.minFilter=THREE.LinearFilter;mask.needsUpdate=true;
  const gm=groundMat=new THREE.MeshStandardMaterial({map:A.dirtD,normalMap:A.dirtN,roughnessMap:A.dirtA,aoMap:A.dirtA,envMapIntensity:.75});
  gm.normalScale.set(.6,.6);gm.aoMapIntensity=.7;
  gm.userData.pit={value:new THREE.Vector4(0,0,0,0)};   // x, z, radius (scene units), on
  gm.onBeforeCompile=sh=>{
    sh.uniforms.uPit=gm.userData.pit;
    sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 vWp;').replace('#include <begin_vertex>','#include <begin_vertex>\nvWp=(modelMatrix*vec4(position,1.)).xz;');
    sh.fragmentShader=sh.fragmentShader.replace('#include <clipping_planes_fragment>','#include <clipping_planes_fragment>\nif(uPit.w>.5&&distance(vWp,uPit.xy)<uPit.z)discard;   // the mouth of the pit').replace('#include <common>','#include <common>\nuniform vec4 uPit;varying vec2 vWp;');
    Object.assign(sh.uniforms,{map2:{value:A.grassD},nor2:{value:A.grassN},arm2:{value:A.grassA},gMask:{value:mask},farCol:{value:new THREE.Color(.36,.31,.17)},gTint:{value:new THREE.Color(1.0,.95,.62)}});
    sh.fragmentShader=sh.fragmentShader
      .replace('#include <common>','#include <common>\nuniform sampler2D map2;uniform sampler2D nor2;uniform sampler2D arm2;uniform sampler2D gMask;uniform vec3 farCol;uniform vec3 gTint;float bl;vec3 vColor;')
      .replace('#include <map_fragment>',`vColor=texture2D(gMask,(vec2(vMapUv.x*207.+${GS/2}.,${GS/2-60}.-vMapUv.y*207.)*${SEG/GS}+.5)/${MW}.).rgb;   // world x,z -> the texel that sits where the vertex was
        vec4 c1=texture2D(map,vMapUv);vec2 uvG=vMapUv*1.035;vec4 c2=texture2D(map2,uvG);
        bl=smoothstep(.28,.72,vColor.r+(dot(c2.rgb,vec3(.333))-.22)*.9-(c1.r-.45)*.35);
        vec3 gc=mix(c1.rgb*vec3(.96,.8,.64),c2.rgb*gTint,bl)*mix(.82,1.12,vColor.g);
        diffuseColor.rgb*=mix(gc,farCol,vColor.b);`)
      .replace('#include <color_fragment>','')
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=roughness;roughnessFactor*=mix(mix(texture2D(roughnessMap,vRoughnessMapUv).g,texture2D(arm2,vMapUv*1.035).g,bl),1.,vColor.b);')
      .replace('#include <normal_fragment_maps>',THREE.ShaderChunk.normal_fragment_maps.replace('texture2D( normalMap, vNormalMapUv ).xyz','mix(mix(texture2D( normalMap, vNormalMapUv ).xyz,texture2D(nor2,vNormalMapUv*1.035).xyz,bl),vec3(.5,.5,1.),vColor.b)'))};
  const ground=new THREE.Mesh(geo,gm);ground.receiveShadow=true;scene.add(ground);

  // chalk ring and shooting mark, rubbed into the dirt
  const chalk=(w,h,draw)=>{const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'));const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;setAniso(t);
    return new THREE.MeshStandardMaterial({map:t,transparent:true,roughness:1,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-3,envMapIntensity:.6})};
  const ringM=new THREE.Mesh(new THREE.PlaneGeometry(50,50),chalk(1024,1024,g=>{const R=RING.r*S/25*512;
    for(let k=0;k<5;k++){g.strokeStyle=`rgba(246,242,234,${.34+k*.14})`;g.lineWidth=17-k*2.8;g.beginPath();
      for(let a=0;a<=Math.PI*2+.02;a+=.02){const j=(rnd()-.5)*5;const x=512+Math.cos(a)*(R+j),y=512+Math.sin(a)*(R+j);a?g.lineTo(x,y):g.moveTo(x,y)}g.stroke()}
    for(let i=0;i<4200;i++){const a=rnd()*7,d=R+(rnd()-.5)*(rnd()<.2?70:26);g.fillStyle=`rgba(250,246,238,${rnd()*.45})`;g.fillRect(512+Math.cos(a)*d,512+Math.sin(a)*d,rr(1,3),rr(1,3))}
    g.globalCompositeOperation='destination-out';for(let i=0;i<1500;i++){const a=rnd()*7,d=R+(rnd()-.5)*18;g.fillStyle=`rgba(0,0,0,${rr(.3,.8)})`;g.beginPath();g.arc(512+Math.cos(a)*d,512+Math.sin(a)*d,rnd()*3.2+.6,0,7);g.fill()}}));
  ringM.rotation.x=-Math.PI/2;ringM.position.set(0,.05,0);ringM.receiveShadow=true;scene.add(ringM);ringMesh=ringM;
  const lineM=new THREE.Mesh(new THREE.PlaneGeometry(46,2.4),chalk(1024,48,g=>{
    for(let k=0;k<3;k++){g.strokeStyle=`rgba(246,242,234,${.36+k*.2})`;g.lineWidth=13-k*4;g.beginPath();for(let x=20;x<=1004;x+=8)g.lineTo(x,24+(rnd()-.5)*5);g.stroke()}
    g.globalCompositeOperation='destination-out';for(let i=0;i<800;i++){g.fillStyle=`rgba(0,0,0,${rr(.3,.8)})`;g.beginPath();g.arc(rnd()*1024,rnd()*48,rnd()*3+.5,0,7);g.fill()}}));
  lineM.rotation.x=-Math.PI/2;lineM.position.set(0,.05,(START.y+55)*S);lineM.receiveShadow=true;scene.add(lineM);

  // grass blades growing out of the grass floor near the patch
  {const bg=bladeGeo(Q.grassSegments);
   const M=[],C=[],d=new THREE.Object3D(),tints=['#ffffff','#f3e7a8','#d6dc92','#fff0b0','#b7c97a','#e9d9a0'].map(h=>new THREE.Color(h)),MAX=quality.TIERS.high.grassBlades;
   const rnd=mkRnd(DECOR_SEED),rr=(a,b)=>a+rnd()*(b-a);   // decoration has its own stream (see the top of the file)
   for(let t=0;t<16000&&M.length<MAX;t++){const x=rr(-330,330),z=rr(-330,300),gs=grassiness(x,z);if(rnd()>gs*gs)continue;
     const n=6+rnd()*9|0,tall=rr(.7,1.7)*(.6+gs*.8),tint=tints[rnd()*tints.length|0];
     for(let i=0;i<n;i++){const a=rnd()*6.3,r=rnd()*3.4;d.position.set(x+Math.cos(a)*r,0,z+Math.sin(a)*r);d.rotation.set(rr(-.55,.55),rnd()*6.3,rr(-.5,.5));
       d.scale.set(rr(.28,.6),rr(4,11)*tall,rr(4,9));d.updateMatrix();M.push(d.matrix.clone());C.push(tint.clone().multiplyScalar(rr(.7,1.1)))}
     grassEnds.push(M.length)}
   const gmat=new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.62,envMapIntensity:.8});
   gmat.onBeforeCompile=sh=>{sh.uniforms.uT=windT;sh.vertexShader=sh.vertexShader.replace('#include <common>','#include <common>\nuniform float uT;')
     .replace('#include <begin_vertex>','#include <begin_vertex>\n#ifdef USE_INSTANCING\nfloat ph=instanceMatrix[3].x*.07+instanceMatrix[3].z*.05;float bend=transformed.y*transformed.y;transformed.x+=(sin(uT*1.5+ph)+.5*sin(uT*3.1+ph*1.7))*bend*.09;transformed.z+=cos(uT*1.1+ph*1.3)*bend*.07;\n#endif')};
   grass=new THREE.InstancedMesh(bg,gmat,M.length);
   M.forEach((m,i)=>{grass.setMatrixAt(i,m);grass.setColorAt(i,C[i])});grass.count=grassCount();grass.castShadow=Q.grassCastsShadow;grass.receiveShadow=true;scene.add(grass);}
  seed=GAME_SEED;
}

// ================= MARBLES: a painted core inside real refracting glass =================
let sphere=new THREE.SphereGeometry(1,Q.sphereSegments[0],Q.sphereSegments[1]);   // shared by every core and shell; rebuilt when the tier changes
function swirlTex(pal,o={}){ // painted in 3D so it wraps the sphere without seams
  const W=384,H=192,c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d',{willReadFrequently:true}),im=g.createImageData(W,H),d=im.data;
  const col=pal.map(h=>{const k=new THREE.Color(h).convertLinearToSRGB();return[k.r*255,k.g*255,k.b*255]}),n1=mkNoise(3,.9),n2=mkNoise(3,1.0),n3=mkNoise(3,.9),n4=mkNoise(4,2.4),n5=mkNoise(3,1.1);
  const ax=N3(rr(-1,1),rr(-1,1),rr(-1,1)),f=o.freq||rr(.85,1.35),w1=o.w1||rr(.2,.4),w2=o.w2||rr(.07,.14),wp=o.warp||rr(.8,1.25);
  for(let y=0;y<H;y++){const ph=(y+.5)/H*Math.PI,sy=Math.cos(ph),sr=Math.sin(ph);
    for(let x=0;x<W;x++){const th=(x+.5)/W*Math.PI*2,px=sr*Math.cos(th),pz=sr*Math.sin(th);
      const qx=px+wp*n1(px,sy,pz),qy=sy+wp*n2(px,sy,pz),qz=pz+wp*n3(px,sy,pz);
      const s=(qx*ax.x+qy*ax.y+qz*ax.z)*f+n4(px,sy,pz)*.35,a=Math.abs(Math.sin(s*Math.PI)),b=Math.abs(Math.sin(s*Math.PI-.42-w1*.5));
      const mk=.35+.9*Math.min(1,Math.max(0,n5(qx,qy,qz)*1.4+.55));
      const k1=Math.min(1,Math.max(0,(w1*mk-a)/.03)),k2=col[2]?Math.min(1,Math.max(0,(w2*mk-b)/.025)):0,i=(y*W+x)*4;
      let r=col[0][0],G=col[0][1],B=col[0][2];const sh=1+n4(qx,qy,qz)*.08;
      r=r*sh+(col[1][0]-r*sh)*k1;G=G*sh+(col[1][1]-G*sh)*k1;B=B*sh+(col[1][2]-B*sh)*k1;
      if(k2){r+=(col[2][0]-r)*k2;G+=(col[2][1]-G)*k2;B+=(col[2][2]-B)*k2}
      d[i]=r;d[i+1]=G;d[i+2]=B;d[i+3]=255}}
  g.putImageData(im,0,0);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return setAniso(t,8);
}
const vaneGeo=(()=>{const g=new THREE.SphereGeometry(1,24,16);g.scale(.2,.9,.5);const p=g.attributes.position;
  for(let i=0;i<p.count;i++){const y=p.getY(i),a=y*1.5,x=p.getX(i),z=p.getZ(i);p.setX(i,x*Math.cos(a)-z*Math.sin(a));p.setZ(i,x*Math.sin(a)+z*Math.cos(a))}g.computeVertexNormals();return g})();
const causGeo=new THREE.PlaneGeometry(1,1);
// The glass shell, in one of two forms (Q.glass):
//   'refract'                  real refraction: three.js draws the opaque scene into a buffer first and the shell bends it (one more scene pass)
//   'envmap'                   no extra pass. The shell is a clear coat: the sky mirrored with a Fresnel falloff plus the sun's glint, blended
//                              over what is inside. A solid glass ball magnifies its core until it fills the ball, so the painted core is drawn
//                              almost as large as the shell (CORE_ENV). Where there is no core behind the glass (the rim, and the whole of a
//                              clear cat's-eye) the shell shows what a solid ball of glass would: the view ray is bent in and out of the
//                              sphere exactly and looks up the sky photo that way, or the sunlit dirt when it ends up pointing down.
const CORE=.9,CORE_ENV=.975,VANE=.72,VANE_ENV=.8,GLASS_GROUND=new THREE.Color(.5,.3,.17);
const glassEnv=()=>Q.glass==='envmap';
function glassCompile(sh){Object.assign(sh.uniforms,this.userData.u);
  sh.fragmentShader=sh.fragmentShader.replace('#include <common>','#include <common>\nuniform vec3 gTint;uniform vec3 gGround;uniform float gClear;')
    .replace('#include <opaque_fragment>',`{vec3 vd=normalize(vViewPosition);float ndv=saturate(dot(normal,vd)),fr=.04+.96*pow(1.-ndv,5.),rim=sqrt(max(0.,1.-ndv*ndv));
      vec3 t1=refract(-vd,normal,.6667),n2=normal-2.*dot(normal,t1)*t1,ex=refract(t1,-n2,1.5);if(dot(ex,ex)<.5)ex=t1;
      vec3 wd=inverseTransformDirection(ex,viewMatrix),body=gGround;
      #ifdef ENVMAP_TYPE_CUBE_UV
      body=mix(gGround,textureCubeUV(envMap,wd,.2).rgb*.8,smoothstep(-.08,.2,wd.y));
      #endif
      float ba=mix(smoothstep(.9,.995,rim)*.85,mix(.3,.94,smoothstep(.3,1.,rim)),gClear);
      gl_FragColor=vec4(outgoingLight+body*gTint*ba*(1.-fr),saturate(ba+fr*(1.-ba)));}`)
    .replace('#include <premultiplied_alpha_fragment>','')}
function shellMat(tint,clear){
  if(!glassEnv())return new THREE.MeshPhysicalMaterial({color:'#ffffff',transmission:1,thickness:1.5,ior:1.5,roughness:.015,metalness:0,attenuationColor:new THREE.Color(tint),attenuationDistance:2.6,specularIntensity:1,envMapIntensity:1.25});
  const m=new THREE.MeshStandardMaterial({color:'#000000',roughness:.015,metalness:0,envMapIntensity:1.25,transparent:true,premultipliedAlpha:true});
  m.userData.u={gTint:{value:new THREE.Color(tint).lerp(new THREE.Color('#ffffff'),.4)},gGround:{value:GLASS_GROUND},gClear:{value:clear?1:0}};m.userData.env=true;m.onBeforeCompile=glassCompile;return m}
const shellOf=style=>shellMat(style.clear?style.pal[0]:'#ffffff',!!style.clear);
// put the current shell material, sphere geometry and core size on one marble
function dress(g){const st=g.userData.style,env=glassEnv();
  for(const c of g.children){const k=c.userData.k;if(k==='shell'){c.material=st.mats.shell;c.geometry=sphere}else if(k==='core'){c.geometry=sphere;c.scale.setScalar(env?CORE_ENV:CORE)}else if(k==='vane')c.scale.setScalar(env?VANE_ENV:VANE)}}
const everyMarble=()=>striker?marbles.concat(striker):marbles;
function makeMarble(r,style){
  const g=new THREE.Group();g.userData.style=style;g.userData.caus=[style.clear?style.pal[0]:'#ffe9c8',style.clear?.5:.16];
  styleMats(style);   // built once per style and reused for every game and every turn
  if(style.clear){ // cat's-eye: twisted colour vanes floating in clear glass
    for(let i=0;i<3;i++){const v=new THREE.Mesh(vaneGeo,style.mats.vanes[i%2]);v.rotation.y=i*Math.PI/3;v.userData.k='vane';v.castShadow=true;g.add(v)}
  }else{const core=new THREE.Mesh(sphere,style.mats.core);core.userData.k='core';core.castShadow=true;g.add(core)}
  {const sh=new THREE.Mesh(sphere,style.mats.shell);sh.userData.k='shell';g.add(sh)}dress(g);
  g.scale.setScalar(r*S);g.rotation.set(rnd()*6,rnd()*6,rnd()*6);scene.add(g);return g;
}
function dropBody(b){shDirty=true;scene.remove(b.mesh);if(b.caus){scene.remove(b.caus);b.caus.material.dispose();b.caus=null}}
const STYLES=[{pal:['#e84a1c','#16110f','#f4ecdc']},{pal:['#f3efe4','#1b1512','#d8421e']},{pal:['#a9c920','#4a2410','#e9e04a']},{pal:['#38a6dc','#b3261e','#f1d02c']},
  {pal:['#f2c81a','#2747b8','#f6f1e2']},{pal:['#c7151f','#f3ead8','#7a0d12']},{pal:['#d9f0ff','#1f5fd8','#f08a3c'],clear:true},{pal:['#141a16','#35b44a','#e3d23a']},
  {pal:['#3fa63c','#b9e37a','#1d5a24']},{pal:['#2aa39b','#e8f4ea','#12544f']},{pal:['#1b2c7c','#6fb6f2','#e9eefc']},{pal:['#fff0dc','#d83a2a','#f2c838'],clear:true},{pal:['#8a93a8','#f1f1f1','#3b4254']},
  {pal:['#e9f7e6','#1f9a4a','#f1e23a'],clear:true},
  {pal:['#ff8a3d','#6b1d0c','#ffe3b0']},{pal:['#ffe6c9','#e2441f','#f7b52c'],clear:true}];   // two more warm looks so each colour has six different marbles
// rare marbles (Dec 2026): Sona is the gold special marble of every rack (knock it out to win a power); the others turn up now and then
const RARE=[{name:'Sona',pal:['#f2c14e','#7a4a08','#fff3c4']},{name:'Neelam',pal:['#bfe3ff','#1238a8','#7fd0ff'],clear:true},{name:'Moti',pal:['#f6efe6','#cdb8a2','#ffffff']},{name:'Aag',pal:['#ffd2a6','#d6280f','#ffb400'],clear:true}];
const PCOL=[{hex:'#f3efe4',pal:['#f6f2e8','#c41f1a','#191412'],w1:.2,w2:.1,name:'Safed'},{hex:'#17161a',pal:['#141317','#f0c81e','#f1ece0'],w1:.2,w2:.1,name:'Kaali'}],ALL_STYLES=STYLES.concat(RARE,PCOL);
const SNAMES=['Laal','Doodh','Hara','Neela','Peela','Lahu','Kancha','Raat','Patta','Samundar','Aasmaan','Gulaal','Dhuan','Pudina','Kesar','Jalebi'];
STYLES.forEach((s,i)=>{s.hex=s.pal[0];s.name=SNAMES[i]});RARE.forEach(s=>{s.hex=s.pal[0];s.rare=true});
// a style's key in the jar and online: 0..13 the ordinary marbles, 20..23 the rare ones, 40..41 the two shooters
const keyOf=st=>{let i=STYLES.indexOf(st);if(i>=0)return i;i=RARE.indexOf(st);if(i>=0)return 20+i;i=PCOL.indexOf(st);return i>=0?40+i:40};
const styleOf=k=>k>=40&&k<42?PCOL[k-40]:k>=20&&k<24?RARE[k-20]:k>=0&&k<STYLES.length?STYLES[k]:PCOL[0];
function syncMesh(b){
  const m=b.mesh;const dx=(b.x-b.px)*S,dz=(b.y-b.py)*S,d=Math.hypot(dx,dz);
  if(b.quat)m.quaternion.set(b.quat[0],b.quat[1],b.quat[2],b.quat[3]);   // physics may supply the orientation itself (scene axes, [x,y,z,w])
  else if(d>1e-5)m.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(V(dz,0,-dx).normalize(),d/(b.r*S))); // otherwise: rolling without slipping
  b.px=b.x;b.py=b.y;
  m.position.set(b.x*S,b.z*S*b.shrink,b.y*S);m.scale.setScalar(b.r*S*b.shrink);
  if(VAR!=='ring'&&pitMesh&&pitMesh.visible&&b.pitS){const d=Math.hypot(b.x-PIT.x,b.y-PIT.y),fl=pitDepthAt(Math.max(0,d-b.r*.6));m.position.y-=(b.pitS.in?fl:Math.min(fl,b.pitS.f))*S}   // falling into the pit, or down in it
  else if(VAR!=='ring'&&pitMesh&&pitMesh.visible){const d=Math.hypot(b.x-PIT.x,b.y-PIT.y);if(d<PIT.r+b.r)m.position.y-=Math.max(0,pitDepthAt(Math.max(0,d-b.r*.6))-(d>PIT.r?(d-PIT.r)*1.5:0))*S*Math.min(1,(PIT.r+b.r-d)/b.r)}   // rolling over the hole: down into it
  if(!b.caus)addCaustic(b,...m.userData.caus);
  const h=b.z*S,lift=Math.max(0,1-(h-b.r*S)/6),rr_=b.r*S*b.shrink;                       // the spot slides along the sun's direction and fades as the marble leaves the ground
  b.caus.position.set(m.position.x-SUN_DIR.x*h/SUN_DIR.y,.07,m.position.z-SUN_DIR.z*h/SUN_DIR.y);b.caus.scale.set(rr_*1.25,rr_*2.6,1);
  b.causK=b.causK===undefined?(b.grass?.3:1):b.causK+((b.grass?.3:1)-b.causK)*.15;                 // blades of grass break the spot up
  b.caus.material.opacity=b.causO*lift*b.causK*(m.visible?1:0);b.caus.visible=b.shrink>0&&m.visible&&!b.fly;
}

// ================= EFFECTS: dust, trails in the dirt, light focused by the glass =================
const softTex=(()=>{const c=document.createElement('canvas');c.width=c.height=64;const g=c.getContext('2d'),gr=g.createRadialGradient(32,32,0,32,32,32);
  gr.addColorStop(0,'rgba(255,255,255,1)');gr.addColorStop(.35,'rgba(255,255,255,.55)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,64,64);return new THREE.CanvasTexture(c)})();
const DUSTC=new THREE.Color('#d8b890'),CHALKC=new THREE.Color('#fffaf0'),WARNC=new THREE.Color('#ff9a5c');
const fx={parts:[],
  init(){
    for(let i=0;i<56;i++){const m=new THREE.Sprite(new THREE.SpriteMaterial({map:softTex,color:'#d8b890',transparent:true,opacity:0,depthWrite:false}));m.visible=false;scene.add(m);this.parts.push({m,life:0,max:1,v:V(0,0,0),s0:1,s1:3})}
    // trails: thin dark ribbons laid where a marble has rolled
    this.TR=4000;const g=new THREE.BufferGeometry();this.tp=new Float32Array(this.TR*18);g.setAttribute('position',new THREE.BufferAttribute(this.tp,3));g.setDrawRange(0,0);
    const tu=new Float32Array(this.TR*12);for(let i=0;i<this.TR;i++)tu.set([0,0,1,0,1,1,0,0,1,1,0,1],i*12);g.setAttribute('uv',new THREE.BufferAttribute(tu,2));
    const pc=document.createElement('canvas');pc.width=32;pc.height=2;const pg=pc.getContext('2d'),gr=pg.createLinearGradient(0,0,32,0);gr.addColorStop(0,'rgba(255,255,255,0)');gr.addColorStop(.5,'rgba(255,255,255,1)');gr.addColorStop(1,'rgba(255,255,255,0)');pg.fillStyle=gr;pg.fillRect(0,0,32,2);
    this.trail=new THREE.Mesh(g,new THREE.MeshBasicMaterial({color:'#2c1c0e',alphaMap:new THREE.CanvasTexture(pc),transparent:true,opacity:.2,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2}));this.trail.frustumCulled=false;this.trail.renderOrder=1;scene.add(this.trail);this.tn=0;
  },
  dust(x,z,str,vx=0,vy=0,col=DUSTC,ob=1){if(str<.08)return;const n=2+str*7|0,sp=Math.hypot(vx,vy)||1;
    for(let i=0;i<n;i++){const p=this.parts.find(q=>q.life<=0);if(!p)return;const a=Math.random()*6.3,r=Math.random();
      p.m.position.set(x+Math.cos(a)*r,.4+Math.random()*.6,z+Math.sin(a)*r);p.v.set(Math.cos(a)*(4+8*str)*r+vx/sp*10*str,6+Math.random()*14*str,Math.sin(a)*(4+8*str)*r+vy/sp*10*str);
      p.max=p.life=.5+Math.random()*.7;p.s0=1+str*1.5;p.s1=4+str*7+Math.random()*3;p.o=(.1+.2*str)*ob;p.m.material.color.copy(col);p.m.visible=true}},
  hit(x,z,vn,nx,ny){this.dust(x,z,Math.min(.6,vn/2200))},   // a hit raises dust; game time is never scaled
  track(b,dt=0){ // called for every marble in motion: lays a trail while it is on the dirt (not in the air, not on grass)
    if(b.air||b.grass){b.tx=undefined;return}
    const x=b.x*S,z=b.y*S;if(b.tx===undefined){b.tx=x;b.tz=z;return}
    const dx=x-b.tx,dz=z-b.tz,d=Math.hypot(dx,dz);if(d<.8)return;
    const skid=Math.min(1,b.slip/1500);                                  // a skidding marble scuffs a wider mark and raises a little dust
    if(skid>.3&&(b.dustT=(b.dustT||0)-dt)<=0){b.dustT=.07;this.dust(x,z,.1+.16*skid,b.vx,b.vy,DUSTC,.7)}
    const w=b.r*S*(.3+Math.random()*.1)*(1+.5*skid),px=-dz/d*w,pz=dx/d*w,o=(this.tn%this.TR)*18,y=.06,t=this.tp;
    t.set([b.tx-px,y,b.tz-pz, b.tx+px,y,b.tz+pz, x+px,y,z+pz,  b.tx-px,y,b.tz-pz, x+px,y,z+pz, x-px,y,z-pz],o);
    this.tn++;this.trail.geometry.setDrawRange(0,Math.min(this.tn,this.TR)*6);this.trail.geometry.attributes.position.needsUpdate=true;b.tx=x;b.tz=z},
  clear(){this.tn=0;this.trail.geometry.setDrawRange(0,0);for(const p of this.parts){p.life=0;p.m.visible=false}},
  update(dt){for(const p of this.parts){if(p.life<=0)continue;p.life-=dt;if(p.life<=0){p.m.visible=false;continue}
      const k=1-p.life/p.max;p.v.multiplyScalar(1-dt*2.2);p.v.y-=6*dt;p.m.position.addScaledVector(p.v,dt);if(p.m.position.y<.3)p.m.position.y=.3;
      const sc=p.s0+(p.s1-p.s0)*Math.sqrt(k);p.m.scale.set(sc,sc,1);p.m.material.opacity=p.o*Math.min(1,k*8)*(1-k)}}
};
// the bright spot a glass ball focuses into its own shadow
const SUN_H=N3(SUN_DIR.x,0,SUN_DIR.z),CAUS_ANG=Math.atan2(-SUN_H.x,-SUN_H.z);
function addCaustic(b,tint,strength){
  const m=new THREE.Mesh(causGeo,new THREE.MeshBasicMaterial({map:softTex,color:tint,transparent:true,opacity:strength,blending:THREE.AdditiveBlending,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-4}));
  m.rotation.set(-Math.PI/2,0,CAUS_ANG);m.renderOrder=2;scene.add(m);b.caus=m;b.causO=strength;
}
// ---- post-processing (tiers with Q.post). One frame:
//   scene            -> the HDR buffer, full size, multisampled (plus the refraction pass inside it)
//   depth of field   -> scene depth into a buffer of half the linear size, then the lens blur (the 41 taps of three.js's BokehShader,
//                       same focus, aperture and maxblur as before) into another half-size buffer, reading the full-size picture; its
//                       alpha carries how much blur the lens asks for at that pixel
//   bloom            -> bright parts, blurred, all at half linear size and below (UnrealBloomPass without its last step)
//   finish           -> the one full-size full-screen pass, straight to the screen: sharp picture and blurred picture mixed by blur amount
//                       (so the ring and the hands keep every pixel), bloom added, tone mapping, sRGB, film grain
// Until round 2 this was BokehPass (a full-size depth pass and a full-size 41-tap blur), bloom blended at full size, OutputPass and a
// grain pass: four full-size full-screen passes and a second full-size scene pass, which cost the reference Mac half its frame.
class DofPass extends Pass{
  constructor(scene,camera,o){super();this.scene=scene;this.camera=camera;this.needsSwap=false;
    this.depth=new THREE.WebGLRenderTarget(1,1,{minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,type:THREE.HalfFloatType});
    this.blur=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,depthBuffer:false});
    this.materialDepth=new THREE.MeshDepthMaterial();this.materialDepth.depthPacking=THREE.RGBADepthPacking;this.materialDepth.blending=THREE.NoBlending;
    const u=this.uniforms=THREE.UniformsUtils.clone(BokehShader.uniforms);u.tDepth.value=this.depth.texture;u.focus.value=o.focus;u.aperture.value=o.aperture;u.maxblur.value=o.maxblur;u.aspect.value=camera.aspect;
    const tail='gl_FragColor.a = 1.0;',fs=BokehShader.fragmentShader;if(!fs.includes(tail))throw new Error('BokehShader changed');
    this.material=new THREE.ShaderMaterial({defines:Object.assign({},BokehShader.defines),uniforms:u,vertexShader:BokehShader.vertexShader,fragmentShader:fs.replace(tail,'gl_FragColor.a = abs( dofblur.x ) / maxblur;')});
    this.fsQuad=new FullScreenQuad(this.material);this._c=new THREE.Color()}
  render(renderer,writeBuffer,readBuffer){
    const u=this.uniforms,a=renderer.getClearAlpha(),auto=renderer.autoClear;renderer.getClearColor(this._c);
    this.scene.overrideMaterial=this.materialDepth;renderer.autoClear=false;renderer.setClearColor(0xffffff);renderer.setClearAlpha(1);
    try{renderer.setRenderTarget(this.depth);renderer.clear();renderer.render(this.scene,this.camera)}finally{this.scene.overrideMaterial=null}
    u.tColor.value=readBuffer.texture;u.nearClip.value=this.camera.near;u.farClip.value=this.camera.far;
    renderer.setRenderTarget(this.blur);this.fsQuad.render(renderer);
    renderer.setClearColor(this._c);renderer.setClearAlpha(a);renderer.autoClear=auto}
  setSize(w,h){this.uniforms.aspect.value=w/h;const hw=Math.max(1,Math.round(w/2)),hh=Math.max(1,Math.round(h/2));this.depth.setSize(hw,hh);this.blur.setSize(hw,hh)}
  dispose(){this.depth.dispose();this.blur.dispose();this.materialDepth.dispose();this.material.dispose();this.fsQuad.dispose()}
}
// UnrealBloomPass (three.js r160) up to and including "Composite All the mips"; the result stays in its own half-size buffer (this.texture)
// and the finish pass adds it, instead of one more full-size blend
class BloomPass extends UnrealBloomPass{
  constructor(...a){super(...a);this.needsSwap=false}
  get texture(){return this.renderTargetsHorizontal[0].texture}
  render(renderer,writeBuffer,readBuffer){
    renderer.getClearColor(this._oldClearColor);this.oldClearAlpha=renderer.getClearAlpha();const oldAutoClear=renderer.autoClear;renderer.autoClear=false;renderer.setClearColor(this.clearColor,0);
    this.highPassUniforms['tDiffuse'].value=readBuffer.texture;this.highPassUniforms['luminosityThreshold'].value=this.threshold;this.fsQuad.material=this.materialHighPassFilter;
    renderer.setRenderTarget(this.renderTargetBright);renderer.clear();this.fsQuad.render(renderer);
    let input=this.renderTargetBright;
    for(let i=0;i<this.nMips;i++){const m=this.fsQuad.material=this.separableBlurMaterials[i];
      m.uniforms['colorTexture'].value=input.texture;m.uniforms['direction'].value=UnrealBloomPass.BlurDirectionX;renderer.setRenderTarget(this.renderTargetsHorizontal[i]);renderer.clear();this.fsQuad.render(renderer);
      m.uniforms['colorTexture'].value=this.renderTargetsHorizontal[i].texture;m.uniforms['direction'].value=UnrealBloomPass.BlurDirectionY;renderer.setRenderTarget(this.renderTargetsVertical[i]);renderer.clear();this.fsQuad.render(renderer);
      input=this.renderTargetsVertical[i]}
    this.fsQuad.material=this.compositeMaterial;this.compositeMaterial.uniforms['bloomStrength'].value=this.strength;this.compositeMaterial.uniforms['bloomRadius'].value=this.radius;this.compositeMaterial.uniforms['bloomTintColors'].value=this.bloomTintColors;
    renderer.setRenderTarget(this.renderTargetsHorizontal[0]);renderer.clear();this.fsQuad.render(renderer);
    renderer.setClearColor(this._oldClearColor,this.oldClearAlpha);renderer.autoClear=oldAutoClear}
}
// OutputShader (three.js r160: tone mapping and sRGB) with the depth-of-field mix and the bloom in front of it and the film grain behind it.
// The mix: the lens blur's radius in buffer pixels decides. Under half a pixel the sharp picture is used alone, from two pixels up the
// half-size blurred one (which cannot show anything finer than that anyway), in between a blend of the two.
class FinishPass extends Pass{
  constructor(dof,bloom){super();this.dof=dof;this.bloom=bloom;this.needsSwap=false;
    this.uniforms={tDiffuse:{value:null},tBlur:{value:null},tBloom:{value:null},toneMappingExposure:{value:1},blurPx:{value:1},t:{value:0},amt:{value:.032}};
    const A='uniform sampler2D tDiffuse;',B='gl_FragColor = texture2D( tDiffuse, vUv );',fs=OutputShader.fragmentShader,end=fs.lastIndexOf('}');if(!fs.includes(A)||!fs.includes(B))throw new Error('OutputShader changed');
    this.material=new THREE.RawShaderMaterial({name:'Finish',uniforms:this.uniforms,defines:{SRGB_TRANSFER:'',ACES_FILMIC_TONE_MAPPING:''},vertexShader:OutputShader.vertexShader,
      fragmentShader:(fs.slice(0,end)+'float g=h(gl_FragCoord.xy)+h(gl_FragCoord.yx+7.)-1.;gl_FragColor.rgb+=g*amt*(1.-.6*dot(gl_FragColor.rgb,vec3(.333)));\n}'+fs.slice(end+1))
        .replace(A,A+'uniform sampler2D tBlur;uniform sampler2D tBloom;uniform float blurPx,t,amt;float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233))+t)*43758.5453);}')
        .replace(B,'vec4 bl=texture2D(tBlur,vUv);gl_FragColor=vec4(mix(texture2D(tDiffuse,vUv).rgb,bl.rgb,smoothstep(.5,2.,bl.a*blurPx))+texture2D(tBloom,vUv).rgb,1.);')});
    this.fsQuad=new FullScreenQuad(this.material)}
  render(renderer,writeBuffer,readBuffer){
    const u=this.uniforms;u.tDiffuse.value=readBuffer.texture;u.tBlur.value=this.dof.blur.texture;u.tBloom.value=this.bloom.texture;u.toneMappingExposure.value=renderer.toneMappingExposure;
    u.blurPx.value=.4*this.dof.uniforms.maxblur.value*readBuffer.width;   // the widest tap of the lens blur, in pixels of the scene buffer
    renderer.setRenderTarget(this.renderToScreen?null:writeBuffer);this.fsQuad.render(renderer)}
  dispose(){this.material.dispose();this.fsQuad.dispose()}
}
function buildPost(){
  const sz=_bufSize.call(renderer,new THREE.Vector2());
  composer=new EffectComposer(renderer,new THREE.WebGLRenderTarget(sz.x,sz.y,{type:THREE.HalfFloatType,samples:hdrSamples()}));
  // The composer keeps two buffers and makes the second a copy of the first. The scene is always drawn into the second (the frame loop
  // puts the pair back in this order before every frame) and every later step reads it; nothing writes to the first any more, so it is 1x1.
  {const t=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});composer.renderTarget1.dispose();composer.renderTarget1=composer.writeBuffer=t}
  composer.addPass(new RenderPass(scene,camera));
  bokeh=new DofPass(scene,camera,{focus:115,aperture:3.2e-5,maxblur:.0095});composer.addPass(bokeh);              // soft distance, sharp play area
  const bloom=new BloomPass(new THREE.Vector2(sz.x/2,sz.y/2),.2,.55,1.15);composer.addPass(bloom);               // glints on glass and nails bleed a little
  grainPass=new FinishPass(bokeh,bloom);composer.addPass(grainPass);sizePost();
}
function sizePost(){composer.setPixelRatio(renderer.getPixelRatio());composer.setSize(innerWidth,innerHeight);composer.renderTarget1.setSize(1,1)}

// the HDR scene buffer is multisampled 4 times at one buffer pixel per CSS pixel or fewer, twice above (the pixels are smaller there)
const hdrSamples=()=>renderer.getPixelRatio()>1?2:4;
function dropPost(){if(!composer)return;for(const p of composer.passes)if(p.dispose)p.dispose();composer.dispose();composer=bokeh=grainPass=null}
// Applies the settings in Q to the live scene, with no reload: called with the keys that changed (or nothing, for all of them).
// Everything replaced here is disposed first, so switching back and forth does not pile up buffers on the GPU.
function applyQuality(keys){
  const has=k=>!keys||keys.includes(k);
  if(has('pixelRatioCap'))renderer.setPixelRatio(pixelRatio());
  if(has('pixelRatioCap')&&composer&&composer.renderTarget2.samples!==hdrSamples())dropPost();   // the sample count follows the pixel ratio: build the chain again
  if(has('post')||has('pixelRatioCap')){if(!Q.post)dropPost();else if(!composer){buildPost();focusD=camera.position.distanceTo(camLook)*(state==='aim'||state==='snap'?1.55:1)}}
  if(has('pixelRatioCap')||has('post'))resize();
  if(has('shadowSize')&&sun.shadow.mapSize.x!==Q.shadowSize){sun.shadow.mapSize.set(Q.shadowSize,Q.shadowSize);if(sun.shadow.map){sun.shadow.map.dispose();sun.shadow.map=null}}
  if(has('shadowSoft')&&renderer.shadowMap.type!==shadowType()){renderer.shadowMap.type=shadowType();for(const r of[LEFT,RIGHT])r.mesh.receiveShadow=Q.shadowSoft;   // the filter is compiled into every material that receives shadows
    const seen=new Set(),touch=m=>{if(m&&!seen.has(m)){seen.add(m);m.needsUpdate=true}};scene.traverse(o=>{if(o.material)touch(o.material)});for(const s of ALL_STYLES)if(s.mats)for(const k in s.mats)[].concat(s.mats[k]).forEach(touch)}
  if(has('sphereSegments')&&(sphere.parameters.widthSegments!==Q.sphereSegments[0]||sphere.parameters.heightSegments!==Q.sphereSegments[1])){const old=sphere;sphere=new THREE.SphereGeometry(1,Q.sphereSegments[0],Q.sphereSegments[1]);for(const b of everyMarble())dress(b.mesh);old.dispose()}
  if(has('glass')){
    if(shellEnv!==glassEnv()){shellEnv=glassEnv();for(const s of ALL_STYLES)if(s.mats){s.mats.shell.dispose();s.mats.shell=shellOf(s)}for(const b of everyMarble())dress(b.mesh)}
    if(glassEnv()){const t=diag.refractionTarget();if(t)t.dispose()}}   // no refraction pass any more: give its buffer back (three.js allocates it again if it is ever needed)
  if(has('grassSegments')&&grass.geometry.parameters.heightSegments!==Q.grassSegments){const old=grass.geometry;grass.geometry=bladeGeo(Q.grassSegments);old.dispose()}
  if(has('skinSheen')&&!!skinMat.isMeshPhysicalMaterial!==Q.skinSheen){const old=skinMat;skinMat=makeSkin();for(const r of[LEFT,RIGHT])r.mesh.material=skinMat;old.dispose()}
  if(has('grassBlades'))grass.count=grassCount();
  if(has('grassCastsShadow'))grass.castShadow=Q.grassCastsShadow;
  if(has('anisotropy'))for(const[t,cap]of ANISO){const a=aniso(cap);if(t.anisotropy!==a){t.anisotropy=a;t.version++}}   // version alone: the sampler is updated, the image is not uploaded again
  shDirty=true;syncGfx();
  if(keys&&keys.length)try{warmShaders().catch(()=>{})}catch(_){}   // start compiling whatever is new now, in parallel where the browser can
}
let shellEnv=glassEnv();
// Hand every shader in the scene to the driver. Where the browser can compile in parallel (KHR_parallel_shader_compile) this returns at
// once and the promise resolves when they are all linked; elsewhere it compiles them here and now.
function warmShaders(){if(renderer.extensions.has('KHR_parallel_shader_compile'))return renderer.compileAsync(scene,camera);renderer.compile(scene,camera);return Promise.resolve()}
// Behind the loading screen, once: everything the first turns will need is compiled, uploaded and drawn before the player sees a frame,
// so nothing is left to stall the first seconds (which is also when Auto used to judge the device).
//   1. both shooters' paint and glass exist (the second player's used to be made at its first turn)
//   2. every object is made visible: hands, dust, trail, aim dots, landing ring, light spots
//   3. every texture is uploaded and every shader compiled, for the screen and for an off-screen buffer (the refraction pass and the
//      post-processing draw the scene into one, which is a different shader variant); in parallel where the browser can, at most 8 s
//   4. three real frames go through the live pipeline in the aim view with the hands in, the first two with the shadow map drawn
//   5. the physics runs twenty predicted shots so its code is compiled too
// Then everything is put back as it was. warm.info says what happened (for tests).
const warm={info:null};
function styleMats(style){
  if(style.mats)return;
  // each look is painted from its own fixed stream, so a marble's pattern is the same whichever looks a game happens to build first
  const keep=seed;seed=(ALL_STYLES.indexOf(style)+1)*7919;try{styleMats0(style)}finally{seed=keep}
}
function styleMats0(style){
  if(style.clear)style.mats={vanes:[1,2].map(i=>new THREE.MeshStandardMaterial({color:style.pal[i],roughness:.35,envMapIntensity:.6,emissive:style.pal[i],emissiveIntensity:.12})),shell:shellOf(style)};
  else{const tex=swirlTex(style.pal,style);style.mats={core:new THREE.MeshStandardMaterial({map:tex,roughness:.3,envMapIntensity:.5,emissive:'#ffffff',emissiveMap:tex,emissiveIntensity:.13}),shell:shellOf(style)}}
}
async function warmUp(){
  const t0=performance.now(),info=warm.info={ms:0,frames:0,textures:0,compiled:false,error:null};
  // 1. The shooters' paint is drawn from the seeded stream. Where the stream stands when each is painted is kept as it always was in a
  // first game (the first player's after the rack of the first game has been turned, the second's after the first shooter), and the
  // stream is then put back, so the marbles of the first game lie exactly as before.
  {const keep=seed,had=!!PCOL[0].mats;if(!had){for(let i=0;i<N*3;i++)rnd();styleMats(PCOL[0]);for(let i=0;i<3;i++)rnd()}styleMats(PCOL[1]);if(!had)seed=keep}
  const extra=PCOL.map(st=>{const g=new THREE.Group();g.add(new THREE.Mesh(sphere,st.mats.core),new THREE.Mesh(sphere,st.mats.shell));g.scale.setScalar(SR*S);g.position.set(START.x*S+4,SR*S,START.y*S-8);scene.add(g);return g});
  const hidden=[];scene.traverse(o=>{if(!o.visible){hidden.push(o);o.visible=true}});
  const cam={p:camera.position.clone(),q:camera.quaternion.clone()},off=hand.userData.off,hv=hand.visible;
  try{
    setHandIn(1);placeHand(START.x,START.y,Math.PI);poseFinger(0);aimPose(START.x,START.y,Math.PI,0);camPos.copy(tPos);camLook.copy(tLook);camera.position.copy(tPos);camera.lookAt(tLook);camera.updateMatrixWorld();
    for(const o of hidden)o.visible=true;   // setHandIn decides the hand's own flag; everything else stays forced on
    const seen=new Set(),tex=t=>{if(t&&t.isTexture&&!t.isRenderTargetTexture&&!seen.has(t)&&t.image){seen.add(t);try{renderer.initTexture(t)}catch(_){}}};
    const mat=m=>{if(!m)return;for(const k in m)tex(m[k]);const u=m.userData&&m.userData.u;if(u)for(const k in u)tex(u[k]&&u[k].value)};
    scene.traverse(o=>{if(o.material)[].concat(o.material).forEach(mat)});for(const st of ALL_STYLES)if(st.mats)for(const k in st.mats)[].concat(st.mats[k]).forEach(mat);tex(scene.environment);
    info.textures=seen.size;
    const rt=new THREE.WebGLRenderTarget(4,4,{type:THREE.HalfFloatType});
    try{await Promise.race([(async()=>{await warmShaders();renderer.setRenderTarget(rt);try{await warmShaders()}finally{renderer.setRenderTarget(null)}info.compiled=true})(),new Promise(r=>setTimeout(r,8000))])}
    finally{renderer.setRenderTarget(null);rt.dispose()}
    for(let i=0;i<3;i++){if(i<2)shDirty=true;draw(performance.now(),1/60);info.frames++}
    for(let i=1;i<=20;i++)predictRest(START.x,START.y,Math.PI+(i-10)*.01,i/20,{});
  }catch(e){info.error=String(e);console.warn('Warm-up cut short',e)}
  finally{
    for(const o of hidden)o.visible=false;for(const g of extra)scene.remove(g);
    hand.visible=hv;hand.userData.off=off;camera.position.copy(cam.p);camera.quaternion.copy(cam.q);first=true;shDirty=true;focusD=115;info.ms=performance.now()-t0;
  }
}

// Shadows are drawn only on frames where something that casts one has moved since the map was last drawn: a marble (rolling, lifted by
// the hand, or flying to a score chip), the hands (place, turn, finger pose, letting go), the set of objects, the quality tier, or the
// patch of ground the map covers (it follows the camera's target). Called once per frame, just before drawing. The thresholds: 0.02 cm
// for a marble and for the map's place (a third of a texel at 4096, where a texel is 0.06 cm); for the shooter 0.075 cm and for the
// trigger finger 2.5% of its travel, because while nobody touches the screen that finger breathes (and the shooter resting on it moves
// by up to 0.06 cm): a still scene must cost no shadow pass. A moving shadow is therefore never more than about a texel behind.
const SH_EPS=.02,SH_EPS_S=.075,SH_N=7,shSig=new Float32Array(SH_N*40),shHand={x:0,y:0,z:0,r:0,c:0,o:0,v:false},shLook=V(0,-1e9,0);let shDirty=true,shCount=-1,openNow=0;
function shadowCheck(){
  let need=shDirty;const nm=marbles.length,nb=nm+(striker?1:0);
  if(!need){
    if(nb!==shCount)need=true;
    else for(let k=0;k<nb;k++){const m=(k<nm?marbles[k]:striker).mesh,p=m.position,q=m.quaternion,i=k*SH_N,e=k<nm?SH_EPS:SH_EPS_S;
      if(Math.abs(p.x-shSig[i])>e||Math.abs(p.y-shSig[i+1])>e||Math.abs(p.z-shSig[i+2])>e||Math.abs(m.scale.x-shSig[i+3])>.004||(m.visible?1:0)!==shSig[i+4]||Math.abs(q.x-shSig[i+5])>.004||Math.abs(q.y-shSig[i+6])>.004){need=true;break}}
    const h=shHand,p=hand.position;
    if(!need&&(hand.visible!==h.v||(h.v&&(Math.abs(p.x-h.x)>SH_EPS||Math.abs(p.y-h.y)>SH_EPS||Math.abs(p.z-h.z)>SH_EPS||Math.abs(hand.rotation.y-h.r)>2e-4||Math.abs(cockNow-h.c)>.025||Math.abs(openNow-h.o)>.01))))need=true;
    if(!need&&camLook.distanceToSquared(shLook)>4e-4)need=true;
  }
  if(!need)return;
  for(let k=0;k<nb;k++){const m=(k<nm?marbles[k]:striker).mesh,p=m.position,q=m.quaternion,i=k*SH_N;shSig[i]=p.x;shSig[i+1]=p.y;shSig[i+2]=p.z;shSig[i+3]=m.scale.x;shSig[i+4]=m.visible?1:0;shSig[i+5]=q.x;shSig[i+6]=q.y}
  shCount=nb;{const h=shHand,p=hand.position;h.x=p.x;h.y=p.y;h.z=p.z;h.r=hand.rotation.y;h.c=cockNow;h.o=openNow;h.v=hand.visible}shLook.copy(camLook);
  sun.target.position.copy(camLook);sun.position.copy(camLook).addScaledVector(SUN_DIR,400);   // the map covers the ground around the camera's target
  renderer.shadowMap.needsUpdate=true;shDirty=false;
}

// What the physics reports (speeds in mm/s). The aim guide's prediction never fires these: see predictRest in physics.js.
const GRASSC=new THREE.Color('#c9c08a');
hooks.land=(b,imp,slip=0)=>{const g=hooks.inGrass(b.x,b.y);sfx.thud(imp,slip,g);     // a fast shooter lands skidding: the dust is thrown forward and there is a short scrape under the thud
  fx.dust(b.x*S,b.y*S,Math.min(1,imp/1300+Math.min(.25,slip/9000))*(g?.5:1),b.vx,b.vy,g?GRASSC:DUSTC)};
hooks.hit=(a,b,vn,nx,ny,nz,slide=0)=>{sfx.click(vn,a===striker||b===striker,slide);if(vn>MAXV*.28)buzz(8);fx.hit((a.x+b.x)/2*S,(a.y+b.y)/2*S,vn,nx,ny)};
hooks.wall=(b,v)=>{if(v<60)return;sfx.bump(v);fx.dust(b.x*S,b.y*S,Math.min(.5,v/1600),-b.vx,-b.vy,GRASSC,.8)};   // the far edge of the meadow: a soft knock in the grass
hooks.rest=b=>{b.tx=undefined};          // a marble that has stopped ends its trail there
hooks.inGrass=(x,y)=>grassiness(x*S,y*S)>.4;

const snd={sp:0,gr:0,sk:0};   // what the rolling sound was last fed (for tests)
// --- aim guide: dots along the shot, and a ring where the shooter would stop
const dotMat=new THREE.MeshBasicMaterial({color:'#fffaf0',transparent:true,opacity:.8,depthWrite:false,toneMapped:false});
const dots=[];for(let i=0;i<24;i++){const d=new THREE.Mesh(new THREE.CircleGeometry(.6,14),dotMat.clone());d.rotation.x=-Math.PI/2;d.visible=false;d.renderOrder=3;scene.add(d);dots.push(d)}
const rest=new THREE.Mesh(new THREE.RingGeometry(SR*S*1.55,SR*S*2.15,40),dotMat.clone());rest.rotation.x=-Math.PI/2;rest.visible=false;rest.renderOrder=3;rest.material.opacity=.9;scene.add(rest);
// How far will this pull send the shooter? Ask the physics itself: predictRest flies a private marble through the same steps as a real
// shot, fires no hooks and touches no shared state, so it is safe (and cheap) to call on every aim frame.
const pred={c:-1,yaw:0,x:0,y:0,d:0,ex:0,ey:0,lx:0,ly:0,t:0,n:0},predOut={};
function predict(){
  if(pred.c===cock&&pred.yaw===yaw&&pred.x===aimO.x&&pred.y===aimO.y)return;
  pred.c=cock;pred.yaw=yaw;pred.x=aimO.x;pred.y=aimO.y;pred.n++;
  const r=predictRest(aimO.x,aimO.y,yaw,cock,predOut);
  pred.ex=r.x;pred.ey=r.y;pred.lx=r.lx;pred.ly=r.ly;pred.t=r.t;pred.d=Math.hypot(r.x-aimO.x,r.y-aimO.y)*S;
}

// ================= HANDS =================
// local frame of `hand`: launch point on the ground at the origin, +z = shot direction, y up; the marble's centre starts at y=HY
const HY=LH*S,MRAD=SR*S;
const hand=new THREE.Group();scene.add(hand);
const FING=['index-finger','middle-finger','ring-finger','pinky-finger'],FJ=['metacarpal','phalanx-proximal','phalanx-intermediate','phalanx-distal','tip'],TJ=['metacarpal','phalanx-proximal','phalanx-distal','tip'];
const qA=new THREE.Quaternion();
let LEFT=null,RIGHT=null,cockNow=0,skinMat;
function makeRig(D,left){ // D holds a left arm as typed arrays (see assets.js); the right one is its mirror image
  const sx=left?1:-1,root=new THREE.Group();hand.add(root);
  const pos=D.position.slice(),nor=D.normal.slice(),idx=D.index.slice();
  if(!left){for(let i=0;i<pos.length;i+=3){pos[i]*=-1;nor[i]*=-1}for(let i=0;i<idx.length;i+=3){const t=idx[i+1];idx[i+1]=idx[i+2];idx[i+2]=t}}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(pos,3));g.setAttribute('normal',new THREE.BufferAttribute(nor,3));
  g.setAttribute('uv',new THREE.BufferAttribute(D.uv.slice(),2));g.setAttribute('skinIndex',new THREE.BufferAttribute(D.skinIndex.slice(),4));
  g.setAttribute('skinWeight',new THREE.BufferAttribute(D.skinWeight.slice(),4));g.setIndex(new THREE.BufferAttribute(idx,1));
  const bones={};for(const n in D.joints){const b=new THREE.Bone();b.name=n;b.position.set(D.joints[n][0]*sx,D.joints[n][1],D.joints[n][2]);b.userData.p0=b.position.clone();b.userData.q0=b.quaternion.clone();bones[n]=b;root.add(b)}
  const mesh=new THREE.SkinnedMesh(g,skinMat);mesh.castShadow=true;mesh.receiveShadow=Q.shadowSoft;mesh.frustumCulled=false;root.add(mesh);   // a hard-edged 1024 map stair-steps where the arm shadows itself: with that filter the hands only cast
  root.updateMatrixWorld(true);mesh.bind(new THREE.Skeleton(D.bones.map(n=>bones[n])));
  const P=n=>bones[n].userData.p0;
  const F=P('middle-finger-tip').clone().sub(P('middle-finger-phalanx-proximal')).normalize();
  const T=P('index-finger-phalanx-proximal').clone().sub(P('pinky-finger-phalanx-proximal')).normalize();
  const Nn=new THREE.Vector3().crossVectors(T,F).normalize().multiplyScalar(left?-1:1); // palm normal, pointing out of the palm
  F.sub(Nn.clone().multiplyScalar(F.dot(Nn))).normalize();
  const rig={root,bones,F,N:Nn,T,left,P,mesh,armDir:P('forearm').clone().sub(P('wrist')).normalize()};
  root.scale.setScalar(100);return rig;
}
function chain(r,names,rots){ // rots[i] = list of [axis, angle] applied about joint i; everything further out follows
  const B=names.map(n=>r.bones[n]);
  for(let i=0;i<rots.length;i++){if(!rots[i])continue;
    for(const[ax,an]of rots[i]){if(!an)continue;qA.setFromAxisAngle(ax,an);const piv=B[i].position.clone();
      for(let k=i;k<B.length;k++){if(k>i)B[k].position.sub(piv).applyQuaternion(qA).add(piv);B[k].quaternion.premultiply(qA)}
      for(let m=i+1;m<rots.length;m++)if(rots[m])rots[m]=rots[m].map(([a,g])=>[a.clone().applyQuaternion(qA),g]);}}
}
function pose(r,sp){ // sp: {index:[p,i,d], middle…, ring…, pinky…, thumb:{opp,swing,curl:[m,p,d]}, spread:{finger:angle}, arm:[x,y,z] forearm direction in the hand frame}
  for(const k in r.bones){r.bones[k].position.copy(r.bones[k].userData.p0);r.bones[k].quaternion.copy(r.bones[k].userData.q0)}
  for(const f of FING){const a=sp[f.split('-')[0]]||[0,0,0];const names=FJ.map(j=>f+'-'+j);
    const Ff=r.P(f+'-tip').clone().sub(r.P(f+'-phalanx-proximal')).normalize();const ax=new THREE.Vector3().crossVectors(Ff,r.N).normalize();
    const spr=(sp.spread&&sp.spread[f.split('-')[0]])||0;
    chain(r,names,[null,[[r.N,spr*(r.left?-1:1)],[ax,a[0]]],[[ax,a[1]]],[[ax,a[2]]]]);}
  const t=sp.thumb||{};const names=TJ.map(j=>'thumb-'+j);
  const Ft=r.P('thumb-tip').clone().sub(r.P('thumb-phalanx-proximal')).normalize();const tax=new THREE.Vector3().crossVectors(Ft,r.N).normalize();
  const c=t.curl||[0,0,0];
  chain(r,names,[[[r.F,(t.opp||0)*(r.left?-1:1)],[r.N,(t.swing||0)*(r.left?-1:1)],[tax,c[0]]],[[tax,c[1]]],[[tax,c[2]]]]);
  if(sp.arm){const target=N3(...sp.arm).applyQuaternion(r.root.quaternion.clone().invert()),fb=r.bones.forearm;qA.setFromUnitVectors(r.armDir,target);
    fb.position.sub(r.P('wrist')).applyQuaternion(qA).add(r.P('wrist'));fb.quaternion.premultiply(qA)}
}
function orient(r,Fw,Nw){
  Nw=Nw.clone().sub(Fw.clone().multiplyScalar(Nw.dot(Fw))).normalize();
  const m0=new THREE.Matrix4().makeBasis(r.F,r.N,new THREE.Vector3().crossVectors(r.F,r.N));
  const m1=new THREE.Matrix4().makeBasis(Fw,Nw,new THREE.Vector3().crossVectors(Fw,Nw));
  r.root.quaternion.setFromRotationMatrix(m1.multiply(m0.transpose()));
}
function boneLocal(r,name){return r.bones[name].position.clone().multiplyScalar(100).applyQuaternion(r.root.quaternion).add(r.root.position)}
// ---- the grip
// left hand: thumb planted on the dirt, palm lifted, MIDDLE finger raised highest: it is the trigger
// right hand: thumb and index pinch the marble against that fingertip and pull it back; letting go springs it forward
const GRIP={
  L:{F:[-.22,.16,.96],N:[0,-1,0],arm:[.4,.12,-.9],
     pose:{index:[1.16,.45,.15],ring:[1.03,.41,.15],pinky:[1.2,.46,.15],spread:{index:-.3,ring:.2,pinky:.42},thumb:{opp:-.4,swing:-.2,curl:[0,0,0]}},
     trig:{touch:[-.44,-.03,0],cock:[-.74,-.14,-.08],out:[.05,.12,.1]}},
  R:{F:[.6,-.4,.69],N:[.2,-1,-.1],arm:[-.42,.12,-.9],mid:[.03,1.33,.05],
     pose:{index:[.9,1.12,.67],middle:[1.0,1.2,.7],ring:[1.15,1.3,.8],pinky:[1.25,1.4,.85],thumb:{opp:.5,swing:.2,curl:[.08,.2,.2]}}},
};
const mix=(a,b,k)=>a.map((v,i)=>v+(b[i]-v)*k);
function leftPose(c){const t=GRIP.L.trig,k=Math.min(1,Math.abs(c));return Object.assign({},GRIP.L.pose,{middle:mix(t.touch,c>=0?t.cock:t.out,k),arm:GRIP.L.arm})}
function rightPose(o){const P=GRIP.R.pose; // o: how far the pinch has opened after letting go
  return Object.assign({},P,{index:P.index.map(v=>v*(1-.6*o)),thumb:{opp:P.thumb.opp,swing:P.thumb.swing-.45*o,curl:P.thumb.curl},arm:GRIP.R.arm})}
const rBase=V(0,0,0),m0=V(0,0,0),marbleLocal=V(0,LH*S,0),relOff=V(0,0,0),offV=V(0,0,0);
function tipFrame(){ // position and orientation of the trigger fingertip (left middle finger)
  const tip=boneLocal(LEFT,'middle-finger-tip'),dir=tip.clone().sub(boneLocal(LEFT,'middle-finger-phalanx-distal')).normalize();
  const n=LEFT.N.clone().applyQuaternion(LEFT.root.quaternion);n.sub(dir.clone().multiplyScalar(n.dot(dir))).normalize();
  return{tip,dir,n,q:new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(dir,n,new THREE.Vector3().crossVectors(dir,n)))};
}
function triggerMarble(){ // where the marble sits: pressed on the pad of that fingertip
  const f=tipFrame();return f.tip.clone().add(f.n.multiplyScalar(MRAD+GRIP.pad[0])).sub(f.dir.multiplyScalar(GRIP.pad[1]));
}
const tip0=V(0,0,0),qTip0=new THREE.Quaternion(),qR0=new THREE.Quaternion(),relQ=new THREE.Quaternion(),relP=V(0,0,0);
GRIP.pad=[.75,.9];
function setupHands(){
  orient(LEFT,N3(...GRIP.L.F),N3(...GRIP.L.N));pose(LEFT,leftPose(0));
  LEFT.root.position.set(0,0,0);LEFT.root.position.copy(V(0,HY,0).sub(triggerMarble()));m0.copy(triggerMarble());{const f=tipFrame();tip0.copy(f.tip);qTip0.copy(f.q);relP.copy(f.tip);relQ.identity()}
  orient(RIGHT,N3(...GRIP.R.F),N3(...GRIP.R.N));qR0.copy(RIGHT.root.quaternion);pose(RIGHT,rightPose(0));RIGHT.root.position.set(0,0,0);
  const mid=boneLocal(RIGHT,'thumb-tip').add(boneLocal(RIGHT,'index-finger-tip')).multiplyScalar(.5);
  RIGHT.root.position.copy(V(GRIP.R.mid[0],HY+GRIP.R.mid[1],GRIP.R.mid[2]).sub(mid));rBase.copy(RIGHT.root.position);
  if(DBG&&window.__d){const o={};for(const[k,r]of[['L',LEFT],['R',RIGHT]])for(const n of['wrist','forearm','thumb-tip','index-finger-tip','index-finger-phalanx-distal','middle-finger-tip','middle-finger-phalanx-proximal','pinky-finger-tip','ring-finger-phalanx-distal'])o[k+':'+n]=boneLocal(r,n).toArray().map(v=>+v.toFixed(1));window.__d.tips=o}
}
function poseFinger(c,o=0){ // c: 1 = finger bent fully back, 0 = neutral (launch point), <0 = follow-through; o: 0→1 right hand lets go
  cockNow=c;openNow=o;if(!RIGHT)return;
  pose(LEFT,leftPose(c));
  if(c>=0)marbleLocal.copy(triggerMarble());
  // the right hand is locked to the fingertip it is pinching: it moves and tilts with it, so the two hands never pass through each other…
  if(!o){const f=tipFrame();relQ.copy(f.q).multiply(qTip0.clone().invert());relP.copy(f.tip)}
  RIGHT.root.quaternion.copy(relQ).multiply(qR0);pose(RIGHT,rightPose(o));
  offV.copy(rBase).sub(tip0).applyQuaternion(relQ).add(relP);
  RIGHT.root.position.copy(offV).add(V(-2.2,2.6,-2.4).multiplyScalar(o));   // …then it opens and lifts away
  for(const r of[LEFT,RIGHT])if(r.sleeve){const w=boneLocal(r,'wrist'),f=boneLocal(r,'forearm'),d=f.sub(w).normalize();r.sleeve.position.copy(w).addScaledVector(d,ARM_L+SLEEVE/2-4);r.sleeve.quaternion.setFromUnitVectors(Y_UP,d)}
}
// shadow-only sleeves: the arm meshes stop at the elbow, so without these their shadows end in a blunt stump on the dirt
const SLEEVE=170,Y_UP=V(0,1,0);let ARM_L=22;
const ease=t=>t*t*(3-2*t);
function setHandIn(a){hand.visible=a>0.01;hand.userData.off=1-ease(Math.min(1,Math.max(0,a)))} // 0 = out of frame toward the player, 1 = in place
function placeHand(ox,oy,ya){const o=hand.userData.off||0;hand.position.copy(local(0,-7*o,-34*o,ox,oy,ya));hand.rotation.y=ya}
// skin with its soft sheen layer, or (Q.skinSheen off) the plain standard material: the same maps, one lobe less per pixel
function makeSkin(){const o={map:A.skinD,normalMap:A.skinN,normalScale:new THREE.Vector2(1.1,1.1),roughnessMap:A.skinR,roughness:1,metalness:0,envMapIntensity:.85};
  return Q.skinSheen?new THREE.MeshPhysicalMaterial(Object.assign(o,{sheen:.28,sheenRoughness:.5,sheenColor:new THREE.Color('#e8a78c')})):new THREE.MeshStandardMaterial(o)}
function buildHands(){
  // skin: baked colour, relief (knuckle creases, tendons, veins, nails, pores) and gloss maps
  A.skinD.colorSpace=THREE.SRGBColorSpace;for(const k of['skinD','skinN','skinR'])setAniso(A[k],8);
  skinMat=makeSkin();
  LEFT=makeRig(A.hand,true);RIGHT=makeRig(A.hand,false);setupHands();
  ARM_L=LEFT.P('forearm').distanceTo(LEFT.P('wrist'))*100;const sm=new THREE.MeshBasicMaterial({colorWrite:false,depthWrite:false});
  for(const r of[LEFT,RIGHT]){r.sleeve=new THREE.Mesh(new THREE.CylinderGeometry(5,4.1,SLEEVE,10,1),sm);r.sleeve.castShadow=true;r.sleeve.frustumCulled=false;hand.add(r.sleeve)}poseFinger(cockNow);
}

// ================= GAME =================
let drag=null,kb=null,queued=false,paused=false,openSheet=null,howBack=null;
let gen=0;const timers=[];
const later=(fn,ms)=>{timers.push({t:ms/1000,fn,g:gen})};   // timers run on game time: they pause with the game and the tab, and die with an abandoned game
function runTimers(dt){for(let i=timers.length-1;i>=0;i--){const t=timers[i];if(t.g!==gen){timers.splice(i,1);continue}if((t.t-=dt)<=0){timers.splice(i,1);t.fn()}}}
// Online play (two devices, one room). `online` is true while a room's game is on the table; the game is then a two-player game whose
// player slots are the room's two seats. Everything else about a room lives in `net` (see ONLINE below). src/net.js is fetched when the
// player opens the Online card or arrives by a room link, so a local game never loads it.
let online=false;
const net={mod:null,cfg:null,room:null,off:null,code:'',link:'',created:false,busy:false,seat:0,last:null,aimT:null,remote:false,sim:false,restK:-1,fixed:0,card:'',under:null,offer:false,
  ok(){const r=this.room&&this.room.state;return!!r&&r.status==='playing'&&r.myTurn}};
const mine=()=>!online||(cur===net.seat&&net.ok());   // may the person at this device aim and shoot now?
let aimO={x:0,y:0},snapT=0,snapC=0,handA=0,mode=2,players=[],cur=0,state='load',yaw=Math.PI,cock=0,flickT=-1,shotT=0,shots=0,captured=[],shotPose=null,idleT=0,lastQ=0,flying=0,ghostOn=false,idleTip=false;
const tut={shot:false,aimed:false,pulled:false,touched:false};   // what the player has already done once
const SENS=[.55,1,1.7];let sensI=store.d.sens===0||store.d.sens===2?store.d.sens:1;
// the rack: N marbles scattered inside the ring, none touching; [x,y,-1] each (-1 = in play), in the order that decides each marble's look
function rack(){
  // a cross, as a real ring is laid out: one marble at the centre (the gold one) and three on each arm, 58 mm apart, the whole cross
  // turned by a random angle and each marble nudged a few millimetres, so every game is a little different. Spread out like this,
  // one shot rarely takes more than one or two, so a long run has to be earned.
  const a=[[RING.x,RING.y,-1]],th=(Math.random()-.5)*Math.PI/2.2,j=()=>(Math.random()-.5)*10;
  for(let arm=0;arm<4;arm++){const an=th+arm*Math.PI/2;for(let k=1;k<=3;k++)a.push([RING.x+Math.cos(an)*k*58+j(),RING.y+Math.sin(an)*k*58+j(),-1])}
  return a;
}
// Two players each put six marbles of their own colour into the ring (warm colours for player 1, cool for player 2), alternating along
// the arms; the gold one in the middle belongs to nobody. You win only your friend's marbles (and the gold); knock out one of your own
// and it goes straight back into the ring. The game ends when one colour has been cleared from the ring.
const TEAM_STYLES=[[0,5,4,11,14,15],[3,10,9,6,8,13]],TEAMC=['#e8622a','#2f8fd0'];
const teamOf=i=>marbles[i]&&marbles[i].team!==undefined?marbles[i].team:X&&X.tm&&i!==X.sp&&i>0?((i-1)%3+Math.floor((i-1)/3))%2:-1;
const teamRank=i=>{let n=0;for(let j=0;j<i;j++)if(teamOf(j)===teamOf(i))n++;return n};   // the n-th marble of its colour gets that colour's n-th look
const teamLeft=t=>marbles.some((m,i)=>!m.out&&teamOf(i)===t);
// The extras of a new game: which marble is the gold one (nearest the centre), sometimes one rare marble, where the lid of powers
// starts (powers are dealt in the order 1,2,3,4,1,…), and one power for each player to start with.
const lidAt=n=>n%4+1;
function newX(m,tm=0,r=seeded(m.reduce((h,a)=>(h*31+Math.round(a[0]*7)*17+Math.round(a[1]*7))|0,7))){   // drawn from the rack itself, so the same rack always has the same extras
  let sp=0;m.forEach((a,i)=>{if(Math.hypot(a[0]-RING.x,a[1]-RING.y)<Math.hypot(m[sp][0]-RING.x,m[sp][1]-RING.y))sp=i});
  let rr=-1,rs=0;if(!tm&&r()<.35){rr=(sp+1+Math.floor(r()*(m.length-1)))%m.length;rs=1+Math.floor(r()*3)}   // (two-colour games keep their colours clear)
  const lid=Math.floor(r()*4);
  return{pw:[[lidAt(lid)],[lidAt(lid+1)]],lid:lid+2,sp,rr,rs,b:[0,0],tm};
}
// A new table. With a room's snapshot (online play) the table is built from it instead: positions, who holds which marble, scores, whose turn.
function setup(intro,snap){
  calls.clear();endPower();
  const G=snap?snap.game:null;
  if(G)setVariant(G.variant||'ring');
  gen++;timers.length=0;cancelPull(true);
  for(const m of marbles)dropBody(m);if(striker)dropBody(striker);
  fx.clear();marbles=[];
  if(!online&&VAR!=='ring')mode=2;
  const M=G?G.m:VAR==='ring'?rack():modeRack();X=G&&G.x?JSON.parse(JSON.stringify(G.x)):VAR==='ring'?newX(M,mode===2?1:0):{pw:[[],[]],lid:0,sp:-1,rr:-1,rs:0,b:[0,0],tm:0};
  for(const p of M){if(VAR==='gabbi'){const b=body(p[0],p[1],MR,'m');b.team=marbles.length%2;b.style=STYLES[TEAM_STYLES[b.team][Math.floor(marbles.length/2)%6]];b.mesh=makeMarble(MR,b.style);b.wasIn=true;syncMesh(b);marbles.push(b);continue}
    const i=marbles.length,b=body(p[0],p[1],MR,'m'),t=teamOf(i);b.style=i===X.sp?RARE[0]:i===X.rr?RARE[X.rs]:t>=0?STYLES[TEAM_STYLES[t][teamRank(i)%6]]:STYLES[i%STYLES.length];b.mesh=makeMarble(MR,b.style);b.wasIn=true;syncMesh(b);marbles.push(b)}
  const myCol=styleOf(store.d.shooter===undefined?40:store.d.shooter),meI=online?net.seat:0;
  players=[{name:'Player 1',col:PCOL[0]},{name:'Player 2',col:PCOL[1]}].slice(0,mode).map((p,i)=>Object.assign(p,{score:0,shown:0,pos:null,st:{shots:0,hits:0,best:0},pw:X.pw[i].slice(),bonus:X.b[i]}));
  if(players[meI])players[meI].col=myCol;else players[0].col=myCol;
  if(online&&net.skFriend!==undefined)players[1-net.seat].col=styleOf(net.skFriend);
  armed=0;pwr=null;turnPw=false;setSteel(false);
  if(online)players.forEach((p,i)=>{p.name=i===net.seat?'You':'Friend'});
  cur=snap?snap.cur:0;captured=[];shots=0;striker=null;flying=0;shotPose=null;flickT=-1;
  for(const i of[0,1])$('p'+i).querySelector('.tray').textContent='';
  $('p1').style.display=mode===2?'':'none';$('p0').querySelector('.nm').textContent=mode===2?players[0].name:'Shots';$('p0').style.maxWidth=mode===1?'80vw':'';
  $('p1').querySelector('.nm').textContent=mode===2?players[1].name:'Player 2';
  if(G){
    marbles.forEach((b,i)=>{const o=G.m[i][2];if(o>=0){b.out=true;b.owner=o;b.shrink=0;b.mesh.visible=false;captured.push(b);syncMesh(b);trayDot(b)}});
    players.forEach((p,i)=>{p.score=p.shown=G.score[i];p.st={...G.st[i]};p.pos=G.pos[i]?{x:G.pos[i][0],y:G.pos[i][1]}:null});
  }
  $('ovJar').textContent='';modeSetup();pouchDots();
  if(G&&G.variant){
    mst={round:G.round,first:G.first,shot:G.step,thrower:G.first,bank:G.score.slice(),target:marbles[G.target]};
    players.forEach((p,i)=>{p.score=p.shown=G.score[i];p.pos=G.pos[i]?{x:G.pos[i][0],y:G.pos[i][1]}:null});
  }
  targetMesh.visible=false;
  $('pop').classList.remove('go');coach();ghost(false);
  if(intro){state='intro';updHud();return}
  if(snap&&snap.phase==='over'){state='over';updHud();over();return}
  if(!online&&startMode()){updHud();return}
  startTurn(true);
  if(G?.variant==='dhoos'){
    if(!mst.target){state='pick';coach(cur===net.seat?'Tap the marble your friend must hit':'Friend is choosing your target')}
    else {targetMesh.visible=true;targetMesh.position.set(mst.target.x*S,.07,mst.target.y*S)}
  }
}
function placeStriker(p){
  if(striker)dropBody(striker);
  const pos=(calledRing()?ringPosition(p.pos):p.pos)||START;striker=body(pos.x,pos.y,SR,'s');aimO={x:pos.x,y:pos.y};handA=0;striker.mesh=makeMarble(SR,p.col);syncMesh(striker);
  yaw=Math.atan2(RING.x-striker.x,RING.y-striker.y);
}
function startTurn(first){
  calls.clear();
  const p=players[cur];armed=0;turnPw=false;endPower();placeStriker(p);placeIdle();state='aim';cock=0;flickT=-1;queued=false;idleT=0;idleTip=false;updHud();
  const hue=t=>t===0?'warm (red, orange, yellow)':'cool (blue, green)';
  if(online){net.aimT=null;toast(first&&X.tm?`Your marbles are the ${hue(net.seat)} ones · win your friend's`:cur===net.seat?'Your turn':"Friend's turn",p.col.hex);if(!first)sfx.turn();netCoach();return}
  if(VAR!=='ring'&&!online){toast(first?(VAR==='gabbi'?`Gabbi · sink the cool marbles · yours are warm`:`${MODES[VAR].name} · ${p.name} first`):VAR==='dhoos'?`${p.name}: hit the marked marble`:`${p.name}'s turn`,p.col.hex);if(!first)sfx.turn();if(!tut.shot)coach('Drag sideways to aim, pull down, then let go',-1);return}
  if(mode===2){toast(first&&X.tm?`${p.name}: win the ${hue(1-cur).split(' ')[0]} marbles · yours are ${hue(cur).split(' ')[0]}`:`${p.name}'s turn`,p.col.hex);if(!first)sfx.turn()}else if(first)toast('Knock every marble out of the ring');
  if(!tut.shot)coach('Drag sideways to aim, pull down, then let go',-1);
}
function updHud(){
  players.forEach((p,i)=>{const el=$('p'+i);el.classList.toggle('tm',!!(X&&X.tm)||VAR==='gabbi');el.querySelector('.dot').style.background=p.col.hex;el.querySelector('b').textContent=mode===1?shots:p.shown;el.classList.toggle('on',i===cur&&state!=='intro')});
  if(VAR!=='ring'&&mode===2){for(const i of[0,1])$('p'+i).querySelector('small').textContent=VAR==='maar'?'of 5':VAR==='lag'?'of 4':VAR==='dhoos'?'in hand':'sunk';pouchDots();return}
  $('p0').querySelector('small').textContent=mode===1?`${left()===N?0:N-left()} of ${N} out`+(store.d.best?` · best ${store.d.best}`:''):'';pouchDots();
}
let tt;function toast(t,col){const el=$('toast'),d=el.firstElementChild;$('toastT').textContent=t;if(col)d.style.background=col;else d.removeAttribute('style');el.classList.add('show');clearTimeout(tt);tt=setTimeout(()=>el.classList.remove('show'),2000)}
// the prompt pill at the bottom: text plus (optionally) which of the three steps the player is on
let coachNow='';function coach(t,step=-1){const el=$('coach'),key=(t||'')+step;if(key===coachNow)return;coachNow=key;if(!t){el.classList.remove('show');return}
  $('coachT').textContent=t;const s=el.firstElementChild;if(step>=0){if(s.children.length!==3)s.innerHTML='<i></i><i></i><i></i>';[...s.children].forEach((c,i)=>c.classList.toggle('on',i<=step))}else s.textContent='';el.classList.add('show')}
function ghost(on){on=!!on&&!CALM;if(on===ghostOn)return;ghostOn=on;$('ghost').classList.toggle('on',on)}   // a ghost finger that performs aim, pull, release
const WORDS=['','','Two in one shot','Three in one shot','Four in one shot','Five in one shot'];
function callout(n){const el=$('pop');el.firstElementChild.textContent='+'+n;el.lastElementChild.textContent=WORDS[n]||`${n} in one shot`;el.classList.remove('go');void el.offsetWidth;el.classList.add('go');buzz([12,50,12])}
// A shaky hand: the harder the pull, the more the aim sways. Nothing below 40 % of a pull, then up to about 2.3 degrees at full power,
// as two slow waves (periods of about 2 and 1.2 s), so a player can still time the release. The sway is applied to the aim only while
// a frame is drawn (wobA) and baked into the aim at release; the room relays the swayed aim, so the friend watches the same tremor.
let wobA=0,steady=false;   // steady: tests that check exact determinism switch the sway off (debug hook only)
function wobble(now,c){if(steady)return 0;const k=Math.max(0,(c-.4)/.6);if(!k)return 0;const t=now/1000;return .04*k*Math.sqrt(k)*(.62*Math.sin(t*3.1)+.38*Math.sin(t*5.3+1.3))}
// Tests only (__d.autoCall): call the up-to-three rival marbles nearest the aim line, so scripted shots in a two-player Ring are legal.
let autoCall=false;
function callNearest(){const ux=Math.sin(yaw),uy=Math.cos(yaw);
  targetOptions().filter(o=>o.id>=0&&Math.hypot(o.body.x-RING.x,o.body.y-RING.y)<=RING.r).map(o=>{const dx=o.body.x-aimO.x,dy=o.body.y-aimO.y;return{id:o.id,k:Math.abs(dx*uy-dy*ux)+(dx*ux+dy*uy<0?1e4:0)}})
    .sort((a,b)=>a.k-b.k).slice(0,3).forEach(o=>calls.add(o.id))}
function shoot(){if(calledRing()&&!calls.size&&autoCall)callNearest();if(calledRing()&&!calls.size){cock=0;queued=false;toast("Tap up to three rival marbles, gold, or the rival shooter");return}if(!net.remote){if(wobA)wobA=0;else yaw+=wobble(performance.now(),cock)}snapC=cock;snapT=0;state='snap';queued=false}   // the bent finger springs back first…
function launch(){                                   // …and the marble leaves it at the neutral point
  const code=online&&net.remote?net.rp|0:armed;armed=0;$('pwBar').hidden=true;
  if(online){   // the room hears of this player's own shot here, with the very numbers the physics gets; a shot it refuses is not taken
    const remote=net.remote;net.remote=false;
    if(!remote&&!(cur===net.seat&&net.room&&net.room.shot({x:aimO.x,y:aimO.y,yaw,c:snapC,p:code,calls:[...calls]}))){state='aim';cock=0;armed=code;return}
    for(const m of marbles)if(m.gl)glideEnd(m);
    net.sim=true;
  }
  shotTouch=new Set();modeShot={first:null,hitIdle:false};const pk=startPower(code);
  launchShot(striker,aimO.x,aimO.y,yaw,snapC*pk);
  shotPose={x:aimO.x,y:aimO.y,yaw,c:snapC};pushK=0;pushOK=Math.abs(Math.sin(yaw)*(RING.y-aimO.y)-Math.cos(yaw)*(RING.x-aimO.x))<RING.r*1.6&&Math.sin(yaw)*(RING.x-aimO.x)+Math.cos(yaw)*(RING.y-aimO.y)>0;flickT=0;state='moving';shotT=0;shots++;players[cur].st.shots++;updHud();sfx.flick(snapC);buzz(10);
  if(!tut.shot&&(!online||cur===net.seat)){tut.shot=true;store.set('seen',1)}coach();ghost(false);
  for(const m of marbles)m.wasIn=Math.hypot(m.x-RING.x,m.y-RING.y)<RING.r;
}
// ================= FUN LAYERS (Dec 2026): powers, trick shots, emotes, the marble jar =================
// Powers live in special marbles: a player holds at most two (the pouch), may shoot with one per turn, never when three or fewer
// marbles are left, and a power is spent when the shot leaves the finger. Every player starts with one; knocking out the gold marble
// wins the next one on the lid. Each power is one small, deterministic change to the shot (online, both pages play it the same way).
//   1 Chharra · steel    three times as heavy, leaves at 75 % of the speed (the pull is scaled by 0.825)
//   2 Lattu · curve      after it lands it bends on an arc of radius 900 mm for 450 mm, or until its first hit (side chosen: left or right)
//   3 Mitti · clay       after its first hit, once it is outside the ring, it digs in (it rolls as if on grass) so it stops close
//   4 Phataka · cracker  at its first hit, every marble within 150 mm is pushed away from it, up to 1000 mm/s
const POWERS={1:{name:'Chharra',tip:'Chharra: steel, three times as heavy. It ploughs through a crowd'},2:{name:'Lattu',tip:'Lattu: spins and bends after it lands. Tap again to switch sides'},
  3:{name:'Mitti',tip:'Mitti: clay. After its first hit it digs in outside the ring'},4:{name:'Phataka',tip:'Phataka: bursts at the first hit and scatters what is near'}};
let X=null,armed=0,pwr=null,turnPw=false,shotTouch=new Set(),steelMesh=null,steelOn=false;
const pwId=c=>c===5?2:c;
const left=()=>marbles.filter(m=>!m.out).length;
// may the player at this device arm a power now?
const canArm=()=>VAR==='ring'&&state==='aim'&&!paused&&mine()&&!turnPw&&players[cur]&&players[cur].pw.length>0&&left()>3&&handA>.6&&!queued;
function arm(id){
  if(!canArm())return;
  if(id===2)armed=armed===2?5:armed===5?0:2;else armed=armed===id?0:id;
  setSteel(armed===1);showPw();
  coach(armed?POWERS[pwId(armed)].tip+(armed===2?' · bends left':armed===5?' · bends right':''):null);sfx.turn&&sfx.turn();buzz(6);
}
// the steel marble looks like a ball bearing: a mirror sphere stands in for the shooter's own mesh while it is armed and in flight
function setSteel(on){
  if(on===steelOn||!striker){steelOn=on&&!!striker;return}
  if(on){if(!steelMesh){steelMesh=new THREE.Mesh(new THREE.SphereGeometry(1,40,28),new THREE.MeshStandardMaterial({color:0xe8eaee,metalness:1,roughness:.07}));steelMesh.castShadow=true}
    steelMesh.scale.setScalar(SR*S);scene.add(steelMesh);striker.mesh.visible=false;striker.realMesh=striker.mesh;striker.mesh=steelMesh;syncMesh(striker)}
  else{scene.remove(steelMesh);if(striker.realMesh){striker.mesh=striker.realMesh;striker.realMesh=null;striker.mesh.visible=true;syncMesh(striker)}}
  steelOn=on;shDirty=true;
}
// the power bar under the aim: one button per power in the pouch, shown only when one may be armed
function showPw(){
  const el=$('pwBar'),ok=canArm()||(armed&&state==='aim');
  if(!ok){el.hidden=true;return}
  const ids=players[cur].pw;let h='';
  ids.forEach(id=>{const on=armed&&pwId(armed)===id,lbl=POWERS[id].name+(id===2&&on?(armed===2?' ←':' →'):'');h+=`<button data-id="${id}" aria-pressed="${on}"><i class="pi p${id}"></i>${lbl}</button>`});
  if(el.innerHTML!==h)el.innerHTML=h;el.hidden=false;
}
function pouchDots(){players.forEach((p,i)=>{const el=$('p'+i).querySelector('.pw');const t=(p.pw||[]).map(id=>`<i class="pi p${id}" title="${POWERS[id].name}"></i>`).join('');if(el.innerHTML!==t)el.innerHTML=t})}
// a power's effect while the shot is in flight. Physics asks hooks.inGrass once per step for every rolling marble; for the shooter
// with a power that question is also the moment to bend it (curve) or to make it dig in (clay). Only + - * / and sqrt are used,
// so both pages of an online game compute the very same numbers.
function powerStep(g){
  const s=striker;
  if(pwr.id===2&&pwr.landed&&!pwr.hit&&pwr.dist<450){const v=Math.hypot(s.vx,s.vy);
    if(v>0){const a=pwr.side*v*(1/480)/900,c=1-a*a/2,n=1/Math.sqrt(c*c+a*a);let x=s.vx,y=s.vy;s.vx=(x*c-y*a)*n;s.vy=(x*a+y*c)*n;x=s.wx;y=s.wy;s.wx=(x*c-y*a)*n;s.wy=(x*a+y*c)*n;pwr.dist+=v/480}}
  if(pwr.id===3&&pwr.hit&&Math.hypot(s.x-RING.x,s.y-RING.y)>RING.r+SR){if(!pwr.dug){pwr.dug=true;fx.dust(s.x*S,s.y*S,.7,s.vx,s.vy,DUSTC,1.3)}return true}
  return g;
}
// the cracker: marbles near the first hit fly apart
function crack(cx,cy){
  for(const m of marbles){if(m.out)continue;const d=Math.hypot(m.x-cx,m.y-cy);if(d<=0||d>=150)continue;
    const k=1300*(1-d/150)/d;m.vx+=(m.x-cx)*k;m.vy+=(m.y-cy)*k;m.vz+=220*(1-d/150);m.wx=-m.vy/m.r;m.wy=m.vx/m.r;m.asleep=false}   // a small hop, and rolling spin so no speed is lost to skidding
  for(let i=0;i<8;i++){const a=i*Math.PI/4;fx.dust((cx+Math.cos(a)*40)*S,(cy+Math.sin(a)*40)*S,.8,Math.cos(a)*900,Math.sin(a)*900,DUSTC,1.4)}
  sfx.click(2600,true,0);buzz(40);pwr.boom=true;
}
{const land0=hooks.land,hit0=hooks.hit,grass0=hooks.inGrass;
  hooks.land=(b,...a)=>{if(pwr&&b===striker)pwr.landed=true;return land0(b,...a)};
  hooks.hit=(a,b,...r)=>{if(a===striker||b===striker){shotTouch.add(a===striker?b:a);if(pwr&&!pwr.hit){pwr.hit=true;if(pwr.id===4)crack(striker.x,striker.y)}}return hit0(a,b,...r)};
  hooks.inGrass=(x,y)=>pwr&&striker&&x===striker.x&&y===striker.y?powerStep(grass0(x,y)):grass0(x,y);}
// the power used for the shot being launched now: spend it, set it up, tell the player
let lastPwr=null;// tests that move the rack (debug hook): redraw the extras for the marbles where they now stand, as a new game would
function reX(){if(online)return;const m=marbles.map(b=>[b.x,b.y,-1]);X=newX(m,X?X.tm|0:0);
  marbles.forEach((b,i)=>{const t=teamOf(i),st=i===X.sp?RARE[0]:i===X.rr?RARE[X.rs]:t>=0?STYLES[TEAM_STYLES[t][teamRank(i)%6]]:STYLES[i%STYLES.length];if(b.style!==st){const q=b.mesh.quaternion.clone();dropBody(b);b.style=st;b.mesh=makeMarble(MR,st);b.mesh.quaternion.copy(q);syncMesh(b)}});
  players.forEach((p,i)=>{p.pw=X.pw[i].slice();p.bonus=0});pouchDots()}
function endPower(){if(pwr)lastPwr=pwr;pwr=null;setSteel(false);if(striker)striker.m=SR*SR*SR}
function startPower(code){
  pwr=null;if(!code)return 1;
  const id=pwId(code),p=players[cur],i=p.pw.indexOf(id);if(i<0)return 1;
  p.pw.splice(i,1);turnPw=true;pouchDots();
  pwr={id,side:code===5?1:code===2?-1:0,landed:false,hit:false,dist:0,dug:false};
  if(id===1){setSteel(true);striker.m=SR*SR*SR*3.1}
  toast(POWERS[id].name+'!');
  return id===1?.825:1;
}
// trick shots, judged when the table rests: three or more out in one shot (+1), and a carom: a marble that went out without the
// shooter touching it (+1). The gold marble wins the next power on the lid (unless the pouch is full).
function tricks(won,pw,give){
  let pts=0,words=[],gold=false;
  if(won.length>=3){pts++;words.push('bonus +1')}
  if(won.some(m=>!shotTouch.has(m))){pts++;words.push('Carom +1')}
  if(won.some(m=>marbles.indexOf(m)===X.sp)){gold=true;if(pw.length<2){const id=lidAt(X.lid++);pw.push(id);give(id)}else words.push('Pouch full')}
  return{pts,words,gold};
}
function trickCall(got,t){
  if(got<2&&!t.pts)return;
  const el=$('pop');el.firstElementChild.textContent='+'+(got+t.pts);el.lastElementChild.textContent=[got>1?WORDS[got]||`${got} in one shot`:'',...t.words].filter(Boolean).join(' · ');
  el.classList.remove('go');void el.offsetWidth;el.classList.add('go');
}
// ---- emotes: six faces and four shouts; they show over the sender's score chip for a couple of seconds
const EMOTES=['😂','😮','🔥','😤','👏','🙏','Arre!','Bas?','Shabaash!','Phir se!'];
let emoteAt=0;
function showEmote(i,e){
  const chip=$('p'+i);if(!chip||chip.style.display==='none'||!EMOTES[e])return;
  const d=document.createElement('div');d.className='emo'+(e>5?' txt':'');d.dataset.raw='';d.textContent=EMOTES[e];chip.appendChild(d);
  setTimeout(()=>d.remove(),2400);
}
function sendEmote(e){
  const t=performance.now();if(t-emoteAt<1200)return;emoteAt=t;
  const i=online?net.seat:mode===2?cur:0;showEmote(i,e);$('emoTray').hidden=true;
  if(online&&net.room)net.room.emote(e);buzz(4);
}
// ---- the marble jar: after each game you keep up to three of the marbles you won (rare ones first). Choose any as your shooter.
function jarGet(){const j=store.d.jar;return j&&typeof j==='object'?j:{}}
function keepMarbles(){
  const me=online?net.seat:0,won=captured.filter(m=>m.owner===me);if(!won.length)return[];
  const pick=won.filter(m=>m.style.rare).concat(won.filter(m=>!m.style.rare).sort(()=>Math.random()-.5)).slice(0,3);
  const j={...jarGet()},kept=[];
  for(const m of pick){const k=keyOf(m.style);kept.push({k,isNew:!j[k]});j[k]=(j[k]|0)+1}
  store.set('jar',j);return kept;
}
const swatch=st=>`radial-gradient(circle at 35% 30%,#fff 0 10%,${st.pal[0]} 45%,${st.pal[1]} 130%)`;
function showJar(){
  const j=jarGet(),cur_=store.d.shooter===undefined?40:store.d.shooter,keys=[40,41,...Object.keys(j).map(Number).filter(k=>k<40).sort((a,b)=>(b>=20)-(a>=20)||a-b)];
  let n=0,h='';for(const k of keys){const st=styleOf(k),c=k>=40?1:j[k]|0;n+=k>=40?0:c;
    h+=`<button data-k="${k}" aria-pressed="${k===cur_}" title="${st.name}"><i style="background:${swatch(st)}"></i><span>${st.name}${st.rare?' ✦':''}</span><small>${k>=40?'shooter':'×'+c}</small></button>`}
  $('jarG').innerHTML=h;$('jarP').textContent=n?`${n} marble${n===1?'':'s'} collected · tap one to shoot with it`:'Win marbles to fill your jar · tap one to shoot with it';
}

// ================= MODES (Dec 2026): Ring, Gabbi, Dhoos, Maar, Lag =================
// Ring is the original game. The others are the old street games, for two players on one device:
//   Gabbi  each player has five marbles of their colour around a small pit; sink your friend's. A shooter that falls into the pit
//          gives back one marble its player had sunk. The first to sink all five of the other's wins.
//   Dhoos  each round both players put three marbles into a pot, which is thrown down near the pit. The other player picks which marble
//          must be hit; hit it first and you win the whole pot. A miss passes the shot, and the target is picked again. Five rounds,
//          or until someone cannot pay in: the bigger pile wins.
//   Maar   two shooters on open ground. Hit your friend's shooter for a point and shoot again; first to five.
//   Lag    both players flick from the line toward the pit; the shooter nearer the pit (or in it) wins the round. First to four.
// The pit is a small hollow: a marble rolling slowly over it is pulled to its middle and stops; a fast one rolls across.
const PIT={x:RING.x,y:RING.y,r:46,d:42};   // a hole 92 mm across and 42 mm deep
const MODES={
  ring:{name:'Ring',p:'Flick your shooter at the chalk ring and knock the marbles out. Every one you knock out is yours.',unit:'marbles'},
  gabbi:{name:'Gabbi',p:'Knock your friend’s marbles into the pit. If your shooter falls in, one you sank comes back out.',unit:'sunk'},
  dhoos:{name:'Dhoos',p:'Both pay three marbles into the pot. Your friend picks the one you must hit: hit it and the pot is yours.',unit:'marbles'},
  maar:{name:'Maar',p:'Two shooters, open ground. Hit your friend’s shooter for a point. First to five.',unit:'hits'},
  lag:{name:'Lag',p:'Both flick toward the pit. Nearest wins the round. First to four.',unit:'rounds'}};
// How to play, per game: the goal in one line, then what happens on a turn. Written from the rules as coded below.
const RULES={
  ring:{goal:'Knock marbles out of the chalk ring.',two:[
    ['Each of you has a colour in the ring. Win the most marbles; the game ends when one colour is cleared.'],
    ['Before you shoot, tap up to three of your friend’s marbles, or the gold one, to call them.','Only called marbles that leave the ring are yours. Anything else goes back in.'],
    ['One flick a turn, then it is your friend’s go.','Your shooter stays where it stops. If it stops inside the ring, you start again from the line.'],
    ['Call your friend’s shooter on its own and hit it to steal a point and send it back to the line.'],
    ['Knock out the gold marble to win a power. Tap a power by your score before you pull.']],
   solo:[
    ['Knock all thirteen marbles out in as few shots as you can.'],
    ['Knock one out and you shoot again from where your shooter stopped.','Knock nothing out and that shot still counts.'],
    ['If your shooter stops inside the ring, one marble you won goes back in and you start from the line.'],
    ['Knock out the gold marble to win a power. Three out at once, or a carom, is a bonus.']]},
  gabbi:{goal:'Knock your friend’s marbles into the pit.',two:[
    ['Ten marbles are scattered around the pit: five are yours, five are your friend’s. The swatch by each score shows your colour.'],
    ['Sink one of your friend’s marbles and you shoot again.','Sink all five to win.'],
    ['Sink one of your own and it comes back out, and the turn passes.'],
    ['If your shooter falls in, one you sank comes back out and the turn passes. Knock your friend’s shooter in and one of theirs comes out.'],
    ['Roll gently near the pit: a fast marble hops over it, a slow one drops in.']]},
  dhoos:{goal:'Hit the marble your friend picks and take the whole pot.',two:[
    ['You both start with nine marbles. Each round you both put up to three into the pot.'],
    ['One of you throws the pot near the pit. Any that drop straight in belong to the thrower.'],
    ['Your friend taps the marble you must hit. Hit it first and the pot is yours.','Miss, or hit another marble first, and your friend takes the shot instead.'],
    ['The thrower changes each round. After five rounds, or when one of you runs out, the most marbles wins.']]},
  maar:{goal:'Hit your friend’s shooter.',two:[
    ['Two shooters on open ground, no ring.'],
    ['Hit your friend’s shooter for a point and shoot again.'],
    ['Miss and the turn passes. Roll off the ground and you start again from the line.'],
    ['First to five wins.']]},
  lag:{goal:'Get your shooter nearest the pit.',two:[
    ['Each round you both flick once toward the pit.'],
    ['Nearest to the pit wins the round. In the pit beats everything.','Dead level and nobody scores.'],
    ['Who goes first changes each round.'],
    ['First to four rounds wins.']]}};
let howV='ring';
for(const b of document.querySelectorAll('.modes button[data-m]'))b.insertAdjacentHTML('afterbegin','<span class="orb" aria-hidden="true"></span>');   // each game's own marble
function showHow(v){howV=MODES[v]?v:'ring';const R=RULES[howV],L=(howV==='ring'&&mode===1&&!online)?R.solo:R.two;
  for(const b of $('howSeg').children){const on=b.dataset.m===howV;b.setAttribute('aria-pressed',on);b.setAttribute('aria-selected',on)}
  const g=$('howGoal');g.textContent='';g.dataset.m=howV;g.insertAdjacentHTML('afterbegin','<span class="orb" aria-hidden="true"></span>');g.append(MODES[howV].name+': '+R.goal);
  const ol=$('howList');ol.textContent='';for(const [t,n] of L){const li=document.createElement('li'),d=document.createElement('div');d.textContent=t;if(n){const sp=document.createElement('span');sp.textContent=' '+n;d.appendChild(sp)}li.appendChild(d);ol.appendChild(li)}}
const usesPit=()=>VAR==='gabbi'||VAR==='dhoos'||VAR==='lag';
const twoShooters=()=>VAR==='gabbi'||VAR==='maar'||VAR==='lag';
const inPit=b=>{const d=Math.hypot(b.x-PIT.x,b.y-PIT.y);return d<PIT.r*.8||!!(b.pitS&&b.pitS.in&&d<PIT.r)};
const farOff=b=>Math.hypot(b.x-RING.x,b.y-RING.y)>1150;
let modeShot={first:null,hitIdle:false},mst={};   // what the shooter touched this shot; the mode's own state
function bodyAt(x,y){for(const b of marbles)if(!b.out&&b.x===x&&b.y===y)return b;if(striker&&striker.x===x&&striker.y===y)return striker;if(idleB&&idleB.x===x&&idleB.y===y)return idleB;return null}
// The pit, as a real hole. A marble whose centre passes the rim starts to fall (g t²/2) while it carries on across the mouth.
//  - fall as deep as the floor under it  → it lands in the pit and stays there
//  - reach the far wall: it meets the edge as a ball meets a step as high as it has dropped. It loses speed on the knock
//    (v' = v(7r-5h)/7r) and climbs out only if what is left lifts it h (v'² > 10/7 g h); otherwise it falls back and stays.
//    So a hard shot (about 1.5 m/s or more across the middle) crosses the pit, slowed; a gentle one drops in
// Once in, it rolls on the bowl: the slope pulls it toward the bottom, loose soil soaks up its speed, the walls hold it.
// The state lives on the marble (b.pitS) and is advanced once per physics step, so it is the same on every machine.
const PIT_G=PHYS.G,PIT_H=1/480;
const pitSlope=d=>{const u=Math.min(1,d/PIT.r);return 5*PIT.d*Math.pow(u,4)/PIT.r};
function pitStep(b,x,y){
  const dx=x-PIT.x,dy=y-PIT.y,d=Math.hypot(dx,dy),s=b.pitS;
  if(!s){if(d>=PIT.r)return false;b.pitS={in:false,t:0,f:0};return pitStep(b,x,y)}
  if(d>PIT.r+b.r+2||(!s.in&&d>=PIT.r)){b.pitS=null;return false}   // moved away (placed elsewhere, or out the near side again)
  const nx=d>1e-6?dx/d:0,ny=d>1e-6?dy/d:0,vr=b.vx*nx+b.vy*ny;
  if(!s.in){
    s.t+=PIT_H;s.f=(s.v0||0)*s.t+.5*PIT_G*s.t*s.t;
    const floor=pitDepthAt(Math.max(0,d-b.r*.5));
    if(s.f>=floor-1){s.in=true;const k=.45;b.vx*=k;b.vy*=k;b.vz=0;sfx.thud(Math.min(900,PIT_G*s.t*.6),0,true);return true}   // down on the floor
    if(d>=PIT.r-b.r*.35&&vr>0){
      const h=s.f;if(h<b.r*.95){const v1=vr*(7*b.r-5*h)/(7*b.r),need=10/7*PIT_G*h;   // it meets the far edge h below its centre's start: rolling over a step
        if(v1*v1>need){const v2=Math.sqrt(v1*v1-need);b.vx+=nx*(v2-vr);b.vy+=ny*(v2-vr);b.pitS=null;sfx.thud(Math.min(700,Math.abs(vr-v2)),0,false);return false}}   // climbs out over the lip, slower
      s.in=true;b.vx-=nx*vr*1.3;b.vy-=ny*vr*1.3;b.vx*=.6;b.vy*=.6;sfx.thud(Math.min(900,Math.abs(vr)*.6),0,true);return true}   // into the far wall
    return false}                                     // still falling across the mouth: no ground under it yet
  // in the pit: the slope draws it down, the soil slows it, the wall keeps it
  const sl=pitSlope(d),a=PIT_G*5/7*sl/(1+sl*sl)*PIT_H;b.vx-=nx*a;b.vy-=ny*a;
  const k=1-5*PIT_H;b.vx*=k;b.vy*=k;
  const wall=PIT.r-b.r*.9;
  if(d>wall&&vr>0){b.vx-=nx*vr*1.3;b.vy-=ny*vr*1.3;b.x=PIT.x+nx*wall;b.y=PIT.y+ny*wall}
  return false}   // (plain dirt friction: the slope, not grass-like drag, decides where it ends up)
{const g0=hooks.inGrass;hooks.inGrass=(x,y)=>{
  if(usesPit()){const b=bodyAt(x,y);if(b)return pitStep(b,x,y)||g0(x,y);if(Math.hypot(x-PIT.x,y-PIT.y)<PIT.r)return true}   // (no body: the aim guide's prediction)
  return g0(x,y)}}
{const land0=hooks.land;hooks.land=(b,imp,...r)=>{if(usesPit()&&!b.pitS&&Math.hypot(b.x-PIT.x,b.y-PIT.y)<PIT.r){b.pitS={in:false,t:0,f:0,v0:Math.max(0,imp||0)};return}return land0(b,imp,...r)}}   // coming down over the mouth: there is no ground there, it keeps falling
{const hit0=hooks.hit;hooks.hit=(a,b,...r)=>{if(VAR!=='ring'&&(a===striker||b===striker)){const o=a===striker?b:a;if(!modeShot.first)modeShot.first=o;if(o===idleB)modeShot.hitIdle=true}return hit0(a,b,...r)}}
// The pit: the ground has a round hole cut in it (see the ground shader), and under it a bowl of dug earth: steep walls, a rounded
// bottom, darker the deeper it goes, with a ring of loosened soil and a few clods thrown up around the rim.
const pitDepthAt=d=>{const u=Math.min(1,d/PIT.r);return PIT.d*(1-Math.pow(u,5))};   // depth of the pit's floor at distance d from the middle
// A hand-scooped hole, not a turned bowl: an uneven outline, steep walls with a rounded floor, deep shade toward the bottom,
// a low ring of loosened soil that tucks under the ground (so there is no seam), the scooped-out earth heaped on one side,
// and crumbs scattered around it, more of them on the heap side.
function makePit(){
  const rnd=mkRnd(4242),g=new THREE.Group(),R=PIT.r,D=PIT.d,NA=144,NI=18,NL=10,ph=[rnd()*6.3,rnd()*6.3,rnd()*6.3,rnd()*6.3],heap=rnd()*6.3;
  const edge=t=>R*(1.02+.05*Math.sin(2*t+ph[0])+.035*Math.sin(3*t+ph[1])+.02*Math.sin(5*t+ph[2])+.01*Math.sin(9*t+ph[3]));
  const heapAt=t=>{const d=Math.atan2(Math.sin(t-heap),Math.cos(t-heap));return Math.exp(-d*d/.5)};
  const P=[],C=[],I=[],row=NI+NL+1;
  for(let a=0;a<=NA;a++){const t=a/NA*Math.PI*2,e=edge(t),h=heapAt(t),ct=Math.cos(t),st=Math.sin(t);
    for(let j=0;j<row;j++){let r,y,k;
      if(j<=NI){const u=j/NI;r=u*e;y=-D*(1-Math.pow(u,5))*(.92+.08*Math.sin(3*t+ph[1]));
        k=.1+.5*Math.pow(1-(-y)/D,2.6)}            // dark at the bottom, light only right at the top
      else{const v=(j-NI)/NL,w=10+h*22,bump=.55+.9*rnd();r=e+v*(8+w)+(rnd()-.5)*3;y=(Math.sin(Math.PI*Math.min(1,v*1.25))*(.7+h*4)*bump)-(v>.85?(v-.85)*14:0);
        k=(.66+.3*v)*(.85+.3*rnd())}   // lumpy, not a smooth ring                                 // freshly turned soil, a little darker than the trodden ground
      if(j===NI)y=.4+rnd()*.8;
      P.push(ct*r*S,y*S,st*r*S);C.push(k*.97,k*.81,k*.66)}}
  for(let a=0;a<NA;a++)for(let j=0;j<row-1;j++){const q=a*row+j,n=q+row;I.push(q,n,q+1,q+1,n,n+1)}
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(P,3));geo.setAttribute('color',new THREE.Float32BufferAttribute(C,3));
  const uvs=[];for(let i=0;i<P.length;i+=3){const dz=Math.min(0,P[i+1])*1.6;uvs.push((P[i]*(1-dz/(R*S*.9))+PIT.x*S)/207,-(P[i+2]*(1-dz/(R*S*.9))+PIT.y*S+dz)/207)}   // walls get their own texture, not one smeared down themgeo.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  geo.setIndex(I);geo.computeVertexNormals();
  const tex=A.dirtD;
  const mat=new THREE.MeshStandardMaterial({map:tex,normalMap:A.dirtN,normalScale:new THREE.Vector2(1.4,1.4),vertexColors:true,roughness:1,side:THREE.DoubleSide});
  const bowl=new THREE.Mesh(geo,mat);bowl.receiveShadow=true;bowl.castShadow=true;g.add(bowl);
  const cm=new THREE.MeshStandardMaterial({map:tex,color:0x6e5240,roughness:1,flatShading:true}),cg=new THREE.IcosahedronGeometry(1,0);
  for(let i=0;i<46;i++){let t=rnd()*6.3;if(rnd()<.55)t=heap+(rnd()-.5)*1.6;
    const h=heapAt(t),r=edge(t)+3+Math.pow(rnd(),1.6)*(18+h*30),s=.9+Math.pow(rnd(),2)*(2.4+h*2.2);
    const v=Math.min(1,(r-edge(t))/(8+10+h*22)),y=Math.max(0,Math.sin(Math.PI*Math.min(1,v*1.25))*(1.6+h*5.5));
    const c=new THREE.Mesh(cg,cm);c.scale.set(s*S*(1+rnd()*.6),s*S*.65,s*S);c.rotation.set(rnd()*6,rnd()*6,rnd()*6);
    c.position.set(Math.cos(t)*r*S,(y+s*.3)*S,Math.sin(t)*r*S);c.castShadow=c.receiveShadow=true;g.add(c)}
  for(let i=0;i<7;i++){const t=rnd()*6.3,r=edge(t)*(.35+rnd()*.45),u=r/edge(t),s=.8+rnd()*1.3;   // a few that fell in
    const c=new THREE.Mesh(cg,cm);c.scale.set(s*S,s*S*.6,s*S*1.2);c.rotation.set(rnd()*6,rnd()*6,rnd()*6);
    c.position.set(Math.cos(t)*r*S,(-D*(1-Math.pow(u,5))*.95+s*.3)*S,Math.sin(t)*r*S);c.receiveShadow=true;g.add(c)}
  let cut=0;for(let a=0;a<360;a++)cut=Math.max(cut,edge(a/360*Math.PI*2));g.userData.cut=cut+.5;   // the ground is opened to the widest point; the soil ring covers the rest
  g.position.set(PIT.x*S,0,PIT.y*S);scene.add(g);return g;
}
function showPit(on){if(pitMesh)pitMesh.visible=on;const u=groundMat&&groundMat.userData.pit;if(u)u.value.set(PIT.x*S,PIT.y*S,on?(pitMesh&&pitMesh.userData.cut||PIT.r)*S:0,on?1:0);shDirty=true}
// a marble that drops into the pit sits low in it, a little off the middle so several can be seen
function sink(m,owner){
  m.pitS=null;m.out=true;m.sunk=true;m.owner=owner;if(!captured.includes(m))captured.push(m);m.vx=m.vy=m.vz=0;
  const k=captured.filter(c=>c.sunk).length,a=k*2.4,rr_=k<2?0:PIT.r*(k<7?.36:.55);m.mesh.visible=true;m.mesh.position.set((PIT.x+Math.cos(a)*rr_)*S,(m.r-pitDepthAt(rr_)+(k>6?m.r*1.2:0))*S,(PIT.y+Math.sin(a)*rr_)*S);m.caus&&(m.caus.visible=false);
  if(owner>=0){trayDot(m);players[owner].score++;players[owner].shown=players[owner].score}
  fx.dust(PIT.x*S,PIT.y*S,.5,0,0,DUSTC,1.1);sfx.collect&&sfx.collect(0);
}
// out of the pit again, onto open ground near it
function unsink(m,rnd_){
  m.pitS=null;const o=m.owner,i=captured.indexOf(m);if(i>=0)captured.splice(i,1);m.out=false;m.sunk=false;
  if(o>=0){players[o].score--;players[o].shown=players[o].score;const t=$('p'+o).querySelector('.tray');t.textContent='';for(const c of captured)if(c.owner===o)trayDot(c)}
  m.owner=-1;const q=openSpot(rnd_||Math.random);putBack(m,q.x,q.y);
}
// a free spot on the ground 110 to 280 mm from the pit, clear of everything
function openSpot(r){
  const others=[...marbles.filter(m=>!m.out),striker,idleB].filter(Boolean);
  for(let n=0;n<800;n++){const a=r()*Math.PI*2,d=110+r()*170,x=PIT.x+Math.cos(a)*d,y=PIT.y+Math.sin(a)*d;
    if(others.every(o=>Math.hypot(o.x-x,o.y-y)>o.r+MR+30)&&Math.hypot(x-START.x,y-START.y)>120)return{x,y}}
  return{x:PIT.x+150,y:PIT.y};
}
// the layout for a new game of each mode: [x, y, -1, colour]
function modeRack(){
  const a=[],far=(x,y,min)=>a.every(m=>Math.hypot(m[0]-x,m[1]-y)>min);
  if(VAR==='gabbi'){let n=0;while(a.length<10&&n++<4000){const an=Math.random()*Math.PI*2,d=110+Math.random()*170,x=PIT.x+Math.cos(an)*d,y=PIT.y+Math.sin(an)*d;if(far(x,y,64))a.push([x,y,-1,a.length%2])}}
  return a;
}
// the pot of a Dhoos round: six marbles land near the pit; now and then one drops straight in and is the thrower's at once
function throwPot(){
  const r=Math.random,got=[];
  for(let i=0;i<6;i++){let x,y,n=0;do{const an=r()*Math.PI*2,d=r()<.12?0:60+r()*190;x=PIT.x+Math.cos(an)*d;y=PIT.y+Math.sin(an)*d}while(n++<200&&!marbles.filter(m=>!m.out).every(m=>Math.hypot(m.x-x,m.y-y)>MR*2.6));
    const b=body(x,y,MR,'m');b.style=STYLES[(mst.round*6+i)%STYLES.length];b.mesh=makeMarble(MR,b.style);b.wasIn=true;b.team=-1;syncMesh(b);marbles.push(b);fx.dust(x*S,y*S,.6,0,0,DUSTC,1.2);
    if(inPit(b)){sink(b,-1);got.push(b)}}
  return got;
}
function modeSetup(){
  if(!pitMesh)pitMesh=makePit();
  showPit(usesPit());if(ringMesh)ringMesh.visible=VAR==='ring';
  if(idleB){dropBody(idleB);idleB=null}
  mst={};modeShot={first:null,hitIdle:false};$('target').hidden=true;
  if(VAR==='maar')players[1].pos={x:(Math.random()-.5)*300,y:250+Math.random()*200};
  if(VAR==='dhoos'){mst={round:0,bank:[9,9],thrower:0,pot:[],target:null};players.forEach((p,i)=>{p.score=p.shown=mst.bank[i]})}
  if(VAR==='lag')mst={first:0,shot:0};
}
// the waiting player's shooter lies where it stopped, as a real marble that can be hit
function placeIdle(){
  if(idleB){dropBody(idleB);idleB=null}
  if((!twoShooters()&&!calledRing())||mode!==2)return;
  const o=players[1-cur];if(!o||!o.pos)return;
  if(Math.hypot(o.pos.x-striker.x,o.pos.y-striker.y)<SR*2+4)o.pos={x:o.pos.x+SR*3,y:o.pos.y};
  idleB=body(o.pos.x,o.pos.y,SR,'s');idleB.mesh=makeMarble(SR,o.col);syncMesh(idleB);
  if(VAR==='maar')yaw=Math.atan2(idleB.x-striker.x,idleB.y-striker.y);
}
// Dhoos: the other player taps the marble that must be hit
const ray=new THREE.Raycaster(),rayP=new THREE.Vector2();
function pickAt(cx,cy){
  rayP.set(cx/innerWidth*2-1,-(cy/innerHeight)*2+1);ray.setFromCamera(rayP,camera);
  let best=null,bd=1e9;for(const m of marbles){if(m.out)continue;const d=ray.ray.distanceToPoint(m.mesh.position);if(d<bd){bd=d;best=m}}
  if(best&&bd<MR*S*3)setTarget(best);
}
function setTarget(m){
  if(online){
    const id=marbles.indexOf(m);
    if(mine()&&net.room.shot({x:0,y:0,yaw:0,c:0,calls:[id]}))netPick(id);
    return;
  }
  mst.target=m;const t=$('target');t.hidden=true;targetMesh.visible=true;targetMesh.position.set(m.x*S,.07,m.y*S);
  coach();toast(`${players[cur].name}: hit the marked marble`,players[cur].col.hex);state='wait';later(()=>{startTurn()},700);
}
const targetMesh=(()=>{const m=new THREE.Mesh(new THREE.RingGeometry(MR*S*1.5,MR*S*2.1,40),new THREE.MeshBasicMaterial({color:0xffd23f,transparent:true,opacity:.95,depthWrite:false}));m.rotation.x=-Math.PI/2;m.visible=false;m.renderOrder=4;scene.add(m);return m})();
function askPick(){
  state='pick';const picker=players[1-cur];targetMesh.visible=false;mst.target=null;
  const t=$('target');t.textContent=`${picker.name}: tap the marble ${players[cur].name} must hit`;t.hidden=false;coach();
}
function dhoosRound(){
  mst.round++;const st=Math.min(3,mst.bank[0],mst.bank[1]);
  if(st<=0||mst.round>5){state='over';later(over,400);return}
  for(const m of marbles)dropBody(m);marbles=marbles.filter(m=>m.out&&m.owner>=0);for(const m of marbles)m.mesh.visible=false;
  for(const m of captured)if(m.sunk&&m.owner<0)m.mesh.visible=false;
  mst.bank[0]-=st;mst.bank[1]-=st;players.forEach((p,i)=>{p.score=p.shown=mst.bank[i]});
  cur=mst.thrower;const fell=throwPot();
  if(fell.length){mst.bank[cur]+=fell.length;players[cur].score=players[cur].shown=mst.bank[cur];fell.forEach(b=>b.owner=cur)}
  mst.potLeft=6-fell.length;updHud();
  toast(`Round ${mst.round} · ${players[cur].name} throws the pot`+(fell.length?` · ${fell.length} fell in`:''),players[cur].col.hex);
  later(askPick,1300);
}
function startMode(){
  if(VAR==='dhoos'){state='wait';later(dhoosRound,500);return true}
  return false;
}
function settleMode(){
  const p=players[cur],o=players[1-cur];
  p.pos={x:striker.x,y:striker.y};if(idleB)o.pos={x:idleB.x,y:idleB.y};
  if(farOff(striker))p.pos=null;if(idleB&&farOff(idleB))o.pos=null;
  const finish=(seat,phase='aim')=>{state='wait';net.sim=false;net.room.rested({cur:seat,phase,game:netGame()})};
  const pass=(msg,extra=0)=>{if(online)return finish(1-cur);toast(msg);sfx.miss();next(extra)},again=(msg)=>{if(online)return finish(cur);toast(msg);later(()=>{aimO={x:striker.x,y:striker.y};yaw=VAR==='maar'&&idleB?Math.atan2(idleB.x-striker.x,idleB.y-striker.y):Math.atan2(PIT.x-striker.x,PIT.y-striker.y);state='aim';cock=0;flickT=-1;handA=0;idleT=0;idleTip=false;queued=false},800)};
  if(VAR==='gabbi'){
    let won=0,own=0,fell=false,hitIn=false;
    marbles.forEach(m=>{if(m.out||!inPit(m))return;if(m.team===1-cur){sink(m,cur);won++}else{unsink2(m);own++}});
    if(inPit(striker)){fell=true;p.pos=null;const back=captured.filter(m=>m.owner===cur).pop();if(back)unsink(back)}
    if(idleB&&inPit(idleB)){hitIn=true;o.pos=null;const back=captured.filter(m=>m.owner===1-cur).pop();if(back)unsink(back)}
    updHud();
    if(!marbles.some(m=>!m.out&&m.team===1-cur)){if(online)return finish(cur,'over');state='over';later(over,900);return}
    if(fell)return pass('Your shooter fell in'+(captured.length?' · one of yours comes back out':'')+' · turn passes',300);
    if(won){p.st.hits++;p.st.best=Math.max(p.st.best,won)}   // (counted for the end card's accuracy and best shot)
    if(won)return again((won>1?`${won} in the pit!`:'In the pit!')+(hitIn?' · and their shooter too':'')+' · shoot again');
    if(hitIn)return pass('Their shooter fell in · one they sank comes back out · turn passes');
    return pass(own?'Your own marble fell in · it comes back out · turn passes':'Nothing in · turn passes');
  }
  if(VAR==='maar'){
    if(modeShot.hitIdle){p.score++;p.shown=p.score;p.st.hits++;updHud();sfx.collect&&sfx.collect(0);
      if(p.score>=5){if(online)return finish(cur,'over');state='over';later(over,900);return}
      return again(`Maar! ${p.score} of 5 · shoot again`)}
    return pass(p.pos?'Missed · turn passes':'Off the ground · back to the line · turn passes');
  }
  if(VAR==='lag'){
    mst.shot++;
    if(mst.shot<2){if(online){o.pos=null;return finish(1-cur)}toast(`${o.name}: beat that`);state='wait';later(()=>{cur=1-cur;players[cur].pos=null;startTurn()},1000);return}
    const d=pl=>pl.pos?Math.max(0,Math.hypot(pl.pos.x-PIT.x,pl.pos.y-PIT.y)-(inPitXY(pl.pos)?1e4:0)):Infinity;
    const d0=d(players[0]),d1=d(players[1]);let w=d0<d1?0:d1<d0?1:-1;
    if(w>=0){players[w].score++;players[w].shown=players[w].score}updHud();
    const msg=w<0?'Dead level · nobody scores':`${players[w].name} wins the round`+(inPitXY(players[w].pos)?' · in the pit!':'')+` · ${players[0].score}–${players[1].score}`;
    toast(msg,w>=0?players[w].col.hex:undefined);
    if(online){mst.first=1-mst.first;mst.shot=0;players.forEach(q=>q.pos=null);return finish(mst.first,players.some(q=>q.score>=4)?'over':'aim')}
    if(players.some(q=>q.score>=4)){state='over';later(over,1200);return}
    state='wait';later(()=>{mst.first=1-mst.first;mst.shot=0;players.forEach(q=>q.pos=null);cur=mst.first;startTurn()},1600);return;
  }
  if(VAR==='dhoos'){
    const hit=mst.target&&modeShot.first===mst.target;
    if(online){
      const g=netGame();g.target=-1;
      if(hit){g.score[cur]+=g.m.length;g.st[cur].hits++;g.first=1-g.first}
      const done=hit&&(g.round>=5||Math.min(...g.score)===0);
      if(hit&&!done)onlinePot(g);
      g.pos[hit?g.first:1-cur]=null;
      net.sim=false;state='wait';net.room.rested({cur:hit?1-g.first:cur,phase:done?'over':'aim',game:g});return;
    }
    marbles.forEach(m=>{if(!m.out&&inPit(m))sink(m,-1)});
    if(hit){const pot=marbles.filter(m=>m.owner<0||!m.out);let n=pot.length;for(const m of pot){m.owner=cur}mst.bank[cur]+=n;p.score=p.shown=mst.bank[cur];p.st.hits++;
      targetMesh.visible=false;updHud();toast(`Hit! The pot is yours · +${n}`,p.col.hex);sfx.collect&&sfx.collect(0);
      mst.thrower=1-mst.thrower;state='wait';later(dhoosRound,1800);return}
    targetMesh.visible=false;toast(modeShot.first?'Wrong marble · the shot passes':'Missed · the shot passes');sfx.miss();
    state='wait';later(()=>{cur=1-cur;players[cur].pos=null;askPick()},1200);return;
  }
}
const inPitXY=q=>!!q&&Math.hypot(q.x-PIT.x,q.y-PIT.y)<PIT.r*.8;
function unsink2(m){const q=openSpot(Math.random);putBack(m,q.x,q.y)}   // an own marble rolled into the pit: straight back out

// --- the penalty for a shooter that stops inside the ring: one marble its player won goes back into the ring
// a free spot inside the ring, clear of the other marbles and of the shooter (rnd: Math.random here, a seeded stream online so both pages agree)
function freeSpot(rnd,skip){
  const others=marbles.filter(m=>!m.out&&m!==skip).map(m=>[m.x,m.y,MR]);if(striker)others.push([striker.x,striker.y,SR]);
  for(let tries=0;tries<600;tries++){const gap=tries<400?MR*3.4:MR*2.4,an=rnd()*Math.PI*2,d=Math.sqrt(rnd())*RING.r*.6,x=RING.x+Math.cos(an)*d,y=RING.y+Math.sin(an)*d;
    if(others.every(o=>Math.hypot(o[0]-x,o[1]-y)>Math.max(gap,o[2]+MR+4)))return{x,y}}
  return{x:RING.x,y:RING.y};
}
function seeded(n){let a=(n|0)^0x9e3779b9;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
// which marble goes back: the one this player has held longest (one still flying to the chip only if there is no other)
function pickBack(owner){const mine=captured.filter(m=>m.owner===owner);return mine.find(m=>!m.fly)||mine[0]||null}
// put a captured marble back on the table at (x,y); the score chips, trays and counts follow
function returnMarble(m,x,y){
  const o=m.owner,p=players[o];
  if(m.fly){m.fly=null;flying--}else if(p)p.shown=Math.max(0,p.shown-1);
  const i=captured.indexOf(m);if(i>=0)captured.splice(i,1);
  m.out=false;m.owner=-1;m.shrink=1;m.mesh.visible=true;m.mesh.scale.setScalar(m.r*S);
  m.x=m.px=x;m.y=m.py=y;m.z=m.r;m.vx=m.vy=m.vz=m.wx=m.wy=m.wz=0;m.wasIn=true;syncMesh(m);
  fx.dust(x*S,y*S,.5,0,0,CHALKC,1.2);
  if(o>=0){const t=$('p'+o).querySelector('.tray');t.textContent='';for(const c of captured)if(c.owner===o&&!c.fly)trayDot(c)}
  updHud();
}
function settle(){
  if(calledRing())return settleCalledRing();
  if(VAR!=='ring')return settleMode();
  const p=players[cur],won=[];let own=0;
  marbles.forEach((m,i)=>{if(m.out||Math.hypot(m.x-RING.x,m.y-RING.y)<=RING.r)return;
    if(teamOf(i)===cur){const q=freeSpot(seeded(shots*97+i*13+5),m);putBack(m,q.x,q.y);own++;return}   // your own colour: straight back into the ring
    m.out=true;captured.push(m);won.push(m)});
  const got=won.length,flyMs=got?300+got*130:0;p.score+=got;if(got){p.st.hits++;p.st.best=Math.max(p.st.best,got);collect(won,cur)}
  const tr=tricks(won,p.pw,id=>later(()=>toast(`Gold marble! ${POWERS[id].name} for your pouch`),got>1?900:0));
  p.score+=tr.pts;p.bonus+=tr.pts;p.shown+=tr.pts;trickCall(got,tr);endPower();pouchDots();
  if(!marbles.some(m=>!m.out)||X.tm&&(!teamLeft(0)||!teamLeft(1))){state='over';later(over,750+flyMs);return}
  const sIn=Math.hypot(striker.x-RING.x,striker.y-RING.y)<RING.r;
  if(sIn){p.pos=null;const back=pickBack(cur);
    if(back){const q=freeSpot(seeded(shots*131+cur*17+marbles.indexOf(back)),back);returnMarble(back,q.x,q.y);p.score--}
    toast(back?(got?`+${got}, but your shooter stopped in the ring · one goes back`:'Stopped in the ring · one marble goes back'):got?`+${got}, but your shooter stopped in the ring`:'Stopped in the ring · back to the line');sfx.stuck();return next(flyMs)}
  p.pos={x:striker.x,y:striker.y};
  if(got){toast(got>1?`+${got} · shoot again`:'+1 · shoot again from here');later(()=>{aimO={x:striker.x,y:striker.y};yaw=Math.atan2(RING.x-striker.x,RING.y-striker.y);state='aim';cock=0;flickT=-1;handA=0;idleT=0;idleTip=false;queued=false},700+got*110)}
  else{toast(own?(own>1?`${own} of your own marbles · back in the ring`:'Your own marble · back in the ring')+(mode===2?' · turn passes':''):mode===2?'Nothing out · turn passes':'Nothing out');sfx.miss();next()}
}
// one of your own marbles knocked out: it goes back into the ring at a free spot
function putBack(m,x,y){m.x=m.px=x;m.y=m.py=y;m.z=m.r;m.vx=m.vy=m.vz=m.wx=m.wy=m.wz=0;m.wasIn=true;syncMesh(m);fx.dust(x*S,y*S,.5,0,0,CHALKC,1.2)}
function next(extra=0){state='wait';later(()=>{if(mode===2)cur=1-cur;startTurn()},900+extra)}
// --- captured marbles fly up to their owner's score chip; the number counts up as each one lands
const FLY=.62,flyV=V(0,0,0);
function collect(won,owner){
  const b=$('p'+owner).querySelector('b').getBoundingClientRect(),nx=(b.left+b.width/2)/innerWidth*2-1,ny=1-(b.top+b.height/2)/innerHeight*2;
  won.forEach((m,i)=>{m.owner=owner;m.fly={t:-(.22+i*.13)/FLY,nx,ny,x:m.x*S,y:m.z*S,z:m.y*S,i};flying++});
}
function flyStep(m,dt){
  const f=m.fly;f.t+=dt/FLY;if(f.t<0)return;
  if(m.caus)m.caus.visible=false;
  if(f.t>=1||CALM){m.fly=null;m.shrink=0;m.mesh.visible=false;flying--;arrive(m,f.i);return}
  const t=f.t,e=t*t*t*(3-2*t);                         // a slow lift, then it races to the chip
  flyV.set(f.nx,f.ny,.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(24).add(camera.position);
  m.mesh.position.set(f.x+(flyV.x-f.x)*e,f.y+(flyV.y-f.y)*e+Math.sin(Math.PI*Math.min(1,t*1.25))*5*(1-e),f.z+(flyV.z-f.z)*e);
  m.mesh.scale.setScalar(m.r*S*(1-.7*e));m.mesh.rotateX(dt*8);
}
function arrive(m,i){
  const p=players[m.owner];if(!p)return;p.shown++;updHud();const el=$('p'+m.owner),b=el.querySelector('b');
  if(mode===2){b.classList.remove('pop');void b.offsetWidth;b.classList.add('pop')}
  trayDot(m);
  sfx.collect(i);buzz(6);
}
function trayDot(m){const d=document.createElement('i'),pal=m.style.pal;d.style.background=`radial-gradient(circle at 35% 30%,#fff 0 10%,${pal[0]} 45%,${pal[1]} 130%)`;$('p'+m.owner).querySelector('.tray').appendChild(d)}
function over(){
  state='over';$('pop').classList.remove('go');for(const p of players)p.shown=p.score;updHud();
  const pct=s=>s.shots?Math.round(s.hits/s.shots*100)+'%':'0%',S_=$('ovS');let h='';
  $('overSwap').textContent=online?'Leave':VAR!=='ring'?'Change game':mode===2?'Switch to solo':'Switch to two players';$('ovTag').hidden=true;$('again').disabled=false;net.offer=false;netNote();
  if(mode===2){const[a,b]=players,w=a.score>b.score?a:b;$('ovT').textContent=a.score===b.score?'It’s a draw':online?(w===players[net.seat]?'You win':'Friend wins'):w.name+' wins';$('ovP').textContent=`${Math.max(a.score,b.score)} ${VAR!=='ring'?MODES[VAR].unit:a.bonus||b.bonus?'points':'marbles'} to ${Math.min(a.score,b.score)}`;
    S_.className='stats';S_.style.gridTemplateColumns='1fr auto auto auto auto';h='<span></span><span class="h">Points</span><span class="h">Shots</span><span class="h">Accuracy</span><span class="h">Best</span>';
    for(const p of players)h+=`<span class="who"><span class="dot" style="background:${p.col.hex}"></span>${p.name}</span><span class="n">${p.score}</span><span class="n">${p.st.shots}</span><span class="n">${pct(p.st)}</span><span class="n">${p.st.best}</span>`;
    $('again').textContent='Rematch'}
  else{const p=players[0],best=store.d.best,nb=!best||shots<best;if(nb)store.set('best',shots);$('ovT').textContent='Ring cleared';$('ovP').textContent=`All ${N} marbles in ${shots} shots`+(best&&!nb?` · your best is ${best}`:'');$('ovTag').hidden=!(nb&&best);
    S_.className='stats solo';S_.style.gridTemplateColumns='1fr 1fr 1fr';h=`<span class="h">Shots</span><span class="h">Accuracy</span><span class="h">Best shot</span><span class="n">${shots}</span><span class="n">${pct(p.st)}</span><span class="n">${p.st.best}</span>`;
    $('again').textContent='Play again'}
  S_.innerHTML=h;
  {const kept=keepMarbles(),el=$('ovJar');el.textContent='';
    if(kept.length){el.append('Into your jar ');for(const k of kept){const i=document.createElement('i');i.style.background=swatch(styleOf(k.k));i.title=styleOf(k.k).name;el.append(i)}
      const nw=kept.filter(k=>k.isNew).length;if(nw)el.append(` · ${nw} new`)}}
  sfx.win();sheet('over');
}

// ================= ONLINE: a room on two devices (src/net.js; briefs/r2-interfaces.md) =================
// The room decides whose turn it is and which snapshot both sides hold; the game shows it. After every shot both sides compute the
// next state by the rules below (netRest), the room picks the shooter's, and both apply exactly that one (netAdopt), so every shot
// starts from identical numbers. Nothing here runs in a solo or two-player game.
async function netLoad(){   // net.js and online.json are fetched only now, when the player wants online play
  if(!net.mod)net.mod=await import('./net.js');
  if(!net.cfg)net.cfg=await net.mod.loadConfig('online.json');
  return net.cfg;
}
function netGame(){   // the `game` part of a snapshot, from the table as it stands
  const q=net.mod.q3;
  return{...(VAR!=='ring'?{variant:VAR,round:mst.round||0,first:mst.first||0,step:mst.shot||0,target:marbles.indexOf(mst.target)}:{}),m:marbles.map(b=>[q(b.x),q(b.y),b.out?b.owner:-1]),pos:[0,1].map(i=>players[i].pos?[q(players[i].pos.x),q(players[i].pos.y)]:null),
    score:[0,1].map(i=>players[i].score),st:[0,1].map(i=>({shots:players[i].st.shots,hits:players[i].st.hits,best:players[i].st.best})),
    x:{pw:[0,1].map(i=>players[i].pw.slice()),lid:X.lid,sp:X.sp,rr:X.rr,rs:X.rs,b:[0,1].map(i=>players[i].bonus),tm:X.tm|0}};
}
function onlinePot(g){
  g.round++;g.target=-1;g.m=[];
  const stake=Math.min(3,...g.score);
  g.score=g.score.map(n=>n-stake);
  for(let i=0;i<stake*2;i++){
    let x,y;
    do{const a=Math.random()*Math.PI*2,d=60+Math.random()*190;x=PIT.x+Math.cos(a)*d;y=PIT.y+Math.sin(a)*d}
    while(g.m.some(m=>Math.hypot(x-m[0],y-m[1])<MR*2.6));
    g.m.push([x,y,-1]);
  }
}
function netNewGame(starter){
  if(VAR!=='ring'){
    const g={variant:VAR,round:0,first:VAR==='dhoos'?1-starter:starter,step:0,target:-1,m:modeRack().map(m=>m.slice(0,3)),pos:[null,null],score:[0,0],st:[0,1].map(()=>({shots:0,hits:0,best:0})),x:{pw:[[],[]],lid:0,sp:-1,rr:-1,rs:0,b:[0,0],tm:0}};
    if(VAR==='maar')g.pos[1-starter]=[0,350];
    if(VAR==='dhoos'){g.score=[9,9];onlinePot(g)}
    return g;
  }
  const m=rack();return{m,pos:[null,null],score:[0,0],st:[{shots:0,hits:0,best:0},{shots:0,hits:0,best:0}],x:newX(m,1)}}
let bannerT='';function banner(t){if(t===bannerT)return;bannerT=t;const el=$('banner');if(t)el.textContent=t;el.classList.toggle('show',!!t)}
function netCoach(){if(!online)return;if(cur!==net.seat)coach('Friend is aiming…');else if(!tut.shot)coach('Drag sideways to aim, pull down, then let go',-1);else coach()}
function netNote(t){const el=$('ovNote');el.hidden=!t;el.textContent=t||''}
// the shot has come to rest here: the next state by the game's rules, without showing any of it yet
function ringPosition(ball){
  return ball&&Math.hypot(ball.x-RING.x,ball.y-RING.y)>RING.r+SR?{x:ball.x,y:ball.y}:null;
}
function settleCalledRing(){
  if(online&&!net.sim)return;
  net.sim=false;state='wait';
  const shooter=players[cur],rival=players[1-cur],won=[];
  const stolenHit=idleB&&calls.has(-1)&&shotTouch.has(idleB);
  const random=seeded(shooter.st.shots*131+cur);
  for(const [i,m] of marbles.entries()){
    if(m.out||Math.hypot(m.x-RING.x,m.y-RING.y)<=RING.r)continue;
    if(calls.has(i)&&teamOf(i)!==cur&&won.length<3){
      m.out=true;m.owner=cur;captured.push(m);won.push(m);
    }else{
      const pos=freeSpot(random,m);putBack(m,pos.x,pos.y);
    }
  }
  shooter.pos=ringPosition(striker);
  if(idleB)rival.pos=stolenHit?null:ringPosition(idleB);
  const stolen=stolenHit&&rival.score>0?1:0;
  rival.score-=stolen;rival.shown-=stolen;
  shooter.score+=won.length+stolen;shooter.shown+=stolen;
  if(won.length||stolenHit)shooter.st.hits++;
  shooter.st.best=Math.max(shooter.st.best,won.length);
  if(won.includes(marbles[X.sp])&&shooter.pw.length<2)shooter.pw.push(lidAt(X.lid++));
  endPower();
  const finished=!left()||(X.tm&&(!teamLeft(0)||!teamLeft(1)));
  if(online){net.room.rested({cur:1-cur,phase:finished?'over':'aim',game:netGame()});return}
  collect(won,cur);updHud();
  toast(stolen?'Point stolen · turn passes':stolenHit?'Rival back to line':won.length?'+'+won.length+' · turn passes':'Turn passes');
  if(finished){state='over';later(over,1100+won.length*130)}else next(300+won.length*130);
}
function glideEnd(m){const g=m.gl;m.gl=null;m.x=g.x;m.y=g.y;m.px=m.x;m.py=m.y}
// the turn is over with this snapshot: captures fly to the tray, toasts, the next turn
function netAdopt(e){
  if(e.corrected)net.fixed++;
  net.sim=false;setup(false,e.S);
}
// a shot to play out here: the friend's, or one that was in flight when this page came back
function netPick(id){
  const g=netGame();g.target=id;
  net.room.rested({cur:1-cur,phase:'aim',game:g});
}
function netShot(f){
  if(online&&VAR==='dhoos'&&state==='pick'){netPick(f.calls[0]);return}
  if(!online)return;
  if(state!=='aim'&&state!=='snap'){gen++;timers.length=0;cur=net.room.state.S.cur;startTurn(true)}
  else if(state==='snap')return;
  calls.clear();for(const id of f.calls||[])calls.add(id);
  coach();aimO={x:f.x,y:f.y};yaw=f.yaw;cock=f.c;net.aimT=null;net.remote=true;net.rp=f.p|0;shoot();
  if(document.hidden)netRush();
}
// a hidden page gets no frames: play the shot in flight to rest at once (bounded by the game's own net) so the room hears of it
function netRush(){
  if(!online)return;
  if(state==='snap')launch();
  if(state!=='moving')return;
  const bodies=live();
  while(shotT<=PHYS.T_MAX+3&&moving(bodies)){stepFrame(bodies,1/60);shotT+=1/60}
  if(moving(bodies))forceRest(bodies);
  for(const m of marbles)if(!m.out)syncMesh(m);
  settle();
}
// a room's game is on the table (a new game, a rematch, a reload, a catch-up)
function netBegin(S,fly){
  online=true;mode=2;net.seat=S.seats.indexOf(net.room.pid);net.sim=false;net.aimT=null;net.remote=false;
  if(openSheet&&openSheet!=='menu'&&openSheet!=='how')sheet(null);
  setup(false,S);
  if(fly&&S.phase==='aim'){coach('Catching up…');netShot(fly)}
}
function netEvent(e){
  switch(e.type){
    case'status':netStatus(e.status,e.awayS);break;
    case'start':netBegin(e.S,null);break;
    case'sync':netBegin(e.S,e.flying);break;
    case'aim':net.aimT={yaw:e.yaw,cock:e.cock,at:Date.now()};
      if(e.sk!==undefined&&e.sk!==net.skFriend){net.skFriend=e.sk;const f=players[1-net.seat];if(f){f.col=styleOf(e.sk);if(cur===1-net.seat&&striker&&!steelOn){dropBody(striker);striker.mesh=makeMarble(SR,f.col);syncMesh(striker)}updHud()}}break;
    case'emote':if(store.d.emo!==0)showEmote(1-net.seat,e.e);break;
    case'shot':netShot(e);break;
    case'adopt':netAdopt(e);break;
    case'rematch-offer':if(!net.offer){net.offer=true;toast('Friend wants a rematch')}break;
  }
}
const withCode=(el,a,b='')=>{el.textContent='';const c=document.createElement('span');c.dataset.raw='';c.textContent=net.code;el.append(a,c,b)};   // a room code is data in capitals, not copy (q_text exempts data-raw)
const mmss=s=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
function netCard(kind){   // the card for a room's bad news; kind: left, lost, full
  if(net.card===kind&&openSheet==='net')return;
  if(openSheet!=='net')net.under=openSheet;net.card=kind;
  const T={left:['Your friend left','The room stays open. They can come back with the same link.','Keep waiting','Leave'],
    lost:['Connection lost','Check your connection, then try again.','Try again','Leave'],full:['','This room already has two players.','Back','']}[kind];
  if(kind==='full')withCode($('ntH'),'Room ');else $('ntH').textContent=T[0];$('ntP').textContent=T[1];$('ntA').textContent=T[2];$('ntB').textContent=T[3];$('ntB').hidden=!T[3];sheet('net');
}
function netStatus(s,away){
  if(!net.room)return;
  const lobby=openSheet==='room';
  if(s==='peer-away')banner('Friend disconnected · waiting '+mmss(away||0));
  else if(s==='peer-left')banner(net.card==='left-ok'?'Waiting for your friend…':'');
  else if(s==='reconnecting')banner(online?'Reconnecting…':'');
  else banner('');
  if(s==='peer-left'&&online&&net.card!=='left-ok')netCard('left');
  else if(s==='lost')netCard('lost');
  else if(s==='full')netCard('full');
  else if(openSheet==='net'&&(s==='playing'||s==='over'||s==='peer-away')){net.card='';sheet(net.under&&net.under!=='net'?net.under:null)}
  if(s==='playing'||s==='peer-away')net.card=net.card==='left-ok'?'':net.card;
  if(lobby){const w=$('rmW');w.textContent=s==='connecting'||s==='reconnecting'?'Connecting…':s==='starting'?'Your friend is here. Starting…':'Waiting for your friend…'}
  if(online&&state==='aim')netCoach();
}
function roomCard(join){
  withCode($('rmH'),'Room ');if(join)withCode($('rmP'),'Joining room ','…');else $('rmP').textContent='Share this link. The game starts when your friend opens it.';
  $('rmL').textContent=net.link;$('rmL').hidden=join;$('rmCopy').hidden=join;$('rmCopy').textContent='Copy link';$('rmW').hidden=join;$('rmW').textContent='Waiting for your friend…';sheet('room');
}
function setRoomParam(code){try{const u=new URL(location.href);if(code)u.searchParams.set('room',code);else u.searchParams.delete('room');if(u.href!==location.href)history.replaceState(history.state,'',u.href)}catch(_){}}
function netDrop(){if(net.off)net.off();net.off=null;if(net.room)try{net.room.halt()}catch(_){}net.room=null;net.card='';banner('')}
async function netOpen(){   // the Online card
  $('onMsg').hidden=true;$('onGo').hidden=true;$('onP').textContent='Play a friend on another device. One of you creates a room and shares the link.';sheet('online');
  const cfg=await netLoad();if(openSheet!=='online')return;
  if(cfg.transport==='none'){$('onP').textContent="Online play isn't set up on this site yet. Local games work as usual.";$('onBack').focus({preventScroll:true});return}
  $('onGo').hidden=false;$('onCreate').focus({preventScroll:true});
}
async function netJoin(text,created){
  if(net.busy||state==='load')return;net.busy=true;
  try{
    const cfg=await netLoad();
    if(cfg.transport==='none'){setRoomParam(null);await netOpen();return}
    const code=created?net.mod.makeCode():net.mod.normCode(String(text||''));
    if(!code){if(openSheet!=='online')await netOpen();if(!$('onGo').hidden){$('onMsg').textContent='A room code is five letters.';$('onMsg').hidden=false}setRoomParam(null);return}
    netDrop();
    let storage;try{storage=sessionStorage;storage.getItem('x')}catch(_){const d={};storage={getItem:k=>d[k]??null,setItem:(k,v)=>{d[k]=String(v)}}}
    const transport=await net.mod.createTransport(cfg);
    const room=net.mod.createRoom({transport,clock:{now:()=>Date.now(),setTimeout:(f,ms)=>setTimeout(f,ms),clearTimeout:t=>clearTimeout(t)},storage,cfg,newGame:netNewGame});
    net.room=room;net.code=code;net.created=created;net.skFriend=undefined;net.fixed=0;net.offer=false;
    const u=new URL(location.origin+location.pathname);u.searchParams.set('room',code);net.link=u.href;
    setRoomParam(code);net.off=room.on(netEvent);
    if(!online)roomCard(!created);
    await room.join(code);
  }catch(e){console.warn('Online play could not start',e);netDrop();if(!online){await netOpen();$('onMsg').textContent='Could not reach the room. Try again in a moment.';$('onMsg').hidden=$('onGo').hidden}}
  finally{net.busy=false}
}
function netLeave(){   // Leave: say bye, forget the room, back to the start card without a reload
  if(net.room)try{net.room.leave()}catch(_){}
  netDrop();setRoomParam(null);
  const was=online;online=false;net.seat=0;net.sim=false;
  if(was||state!=='intro')setup(true);sheet('start');
}
function netRematch(){if(net.room&&net.room.rematch()){$('again').disabled=true;netNote('Waiting for your friend…')}}
$('startOnline').onclick=e=>whenWarm(e.currentTarget,()=>netOpen());$('onBack').onclick=()=>sheet('start');
$('onCreate').onclick=()=>netJoin('',true);$('onJoin').onclick=()=>netJoin($('onCode').value,false);
$('onCode').addEventListener('input',e=>{const t=e.target,v=t.value.toUpperCase().replace(/[^A-Z]/g,'').slice(0,5);if(v!==t.value)t.value=v;$('onMsg').hidden=true});
$('rmLeave').onclick=()=>netLeave();
$('rmCopy').onclick=async()=>{let ok=false;try{await navigator.clipboard.writeText(net.link);ok=true}catch(_){}
  if(!ok)try{const r=document.createRange();r.selectNodeContents($('rmL'));const s=getSelection();s.removeAllRanges();s.addRange(r);ok=document.execCommand('copy')}catch(_){}
  $('rmCopy').textContent=ok?'Link copied':'Select the link above to copy it'};
$('ntA').onclick=()=>{const k=net.card;if(k==='left'){net.card='left-ok';sheet(net.under&&net.under!=='net'?net.under:null);banner('Waiting for your friend…')}else if(k==='lost'){const c=net.code;netJoin(c,false)}else netLeave()};
$('ntB').onclick=()=>netLeave();

// ================= SHEETS: start, pause menu, how to play, game over; online: the lobby, the room, a room's bad news =================
const SHEETS=['start','menu','how','over','online','room','net','jar'];
let gameSeen=false;   // has a game been on screen since the page loaded?
function sheet(id){
  if(openSheet&&!id){if(gameSeen)governor.reset();else{gameSeen=true;governor.reset(quality.GOV.loadWarmMs)}}   // a sheet closes: the governor starts over (the first game of the page gets the long warm-up)
  openSheet=id||null;for(const s of SHEETS)$(s).hidden=s!==id;paused=!online&&(id==='menu'||id==='how');   // an online game never pauses: its menu is an overlay
  document.body.classList.toggle('sh',!online&&(id==='how'||id==='menu'||id==='jar'));   // a sheet is up: the game's banners and tips step back
  document.body.classList.toggle('veil',id==='start'||(id==='how'&&howBack==='start')||(!!id&&state==='intro'));
  if(id){cancelPull(true);const b=[...$(id).querySelectorAll('button')].find(x=>x.getClientRects().length);if(b)b.focus({preventScroll:true})}else if(document.activeElement&&document.activeElement.blur)document.activeElement.blur();
}
function syncSeg(){for(const b of $('sndSeg').children)b.setAttribute('aria-pressed',(b.dataset.v==='1')!==sfx.isMuted());for(const b of $('sensSeg').children)b.setAttribute('aria-pressed',+b.dataset.v===sensI);syncGfx()}
// graphics mode, the note that a different texture set needs a reload, and the readout switch
function syncGfx(){const d=quality.describe();for(const b of $('gfxSeg').children)b.setAttribute('aria-pressed',b.dataset.v===d.mode);$('gfxNote').hidden=!d.reloadNeeded;for(const b of $('statSeg').children)b.setAttribute('aria-pressed',(b.dataset.v==='1')===diag.isOpen)}
function setStats(on){if(state==='load')return;if(on)diag.open();else diag.close();store.set('stats',on?1:0);syncGfx()}
function setMute(m){sfx.setMuted(m);store.set('mute',m?1:0);const b=$('sndBtn');b.classList.toggle('muted',m);b.setAttribute('aria-label',m?'Sound off':'Sound on');syncSeg()}
function openMenu(){if(state==='load'||state==='intro'||openSheet)return;$('mnH').textContent=online?'Menu':'Paused';if(online)withCode($('mnP'),'Online · room ');else $('mnP').textContent=mode===2?'Two players':'Solo';$('gameModes').textContent=online?'Leave room and choose game mode':'Solo or online';$('mnGame').hidden=online;for(const b of $('mnSeg').children)b.setAttribute('aria-pressed',b.dataset.m===VAR);if(!online)$('mnP').textContent=MODES[VAR].name+' · '+(mode===2?'Two players':'Solo');
  $('newBtn').hidden=online;syncSeg();sheet('menu')}
function newGame(m){if(state==='load'||online)return;if(m)mode=m;if(VAR!=='ring')mode=2;sheet(null);setup()}
function setVariant(v){VAR=MODES[v]?v:'ring';store.set('variant',VAR);$('stP').textContent=MODES[VAR].p;$('modeNm').textContent=MODES[VAR].name;document.body.dataset.m=VAR;$('startHow').textContent='How '+MODES[VAR].name+' works';
  for(const b of $('modeSeg').children)b.setAttribute('aria-pressed',b.dataset.m===VAR);
  $('startSolo').hidden=VAR!=='ring';$('startOnline').parentElement.hidden=false;$('startTwo').textContent=VAR==='ring'?'Two players':'Play';
  if(state==='intro'){if(VAR!=='ring')mode=2;setup(true)}}
$('menuBtn').onclick=openMenu;$('resume').onclick=()=>sheet(null);$('newBtn').onclick=()=>newGame();$('again').onclick=()=>online?netRematch():newGame();
$('gameModes').onclick=netLeave;$('overSwap').onclick=()=>online?netLeave():VAR!=='ring'?sheet('start'):newGame(mode===2?1:2);
$('modeSeg').onclick=e=>{const b=e.target.closest('button');if(b)setVariant(b.dataset.m)};setVariant(store.d.variant||'ring');
$('startTwo').onclick=e=>whenWarm(e.currentTarget,()=>newGame(2));$('startSolo').onclick=e=>whenWarm(e.currentTarget,()=>newGame(1));
let jarBack='start';$('startJar').onclick=()=>{jarBack='start';showJar();sheet('jar')};$('ovJar').onclick=()=>{jarBack='over';showJar();sheet('jar')};$('jarOk').onclick=()=>sheet(jarBack);
$('jarG').onclick=e=>{const b=e.target.closest('button');if(!b)return;store.set('shooter',+b.dataset.k);showJar();
  const me=online?net.seat:0;if(players[me]&&state!=='moving'&&state!=='snap'){players[me].col=styleOf(+b.dataset.k);if(cur===me&&striker&&!steelOn){dropBody(striker);striker.mesh=makeMarble(SR,players[me].col);syncMesh(striker)}updHud()}};
$('pwBar').onclick=e=>{const b=e.target.closest('button');if(b)arm(+b.dataset.id)};
$('emoBtn').onclick=()=>{const t=$('emoTray');if(t.hidden)emoTrayFill();t.hidden=!t.hidden};
$('emoTray').onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.hide!==undefined){store.set('emo',store.d.emo===0?1:0);emoTrayFill();return}sendEmote(+b.dataset.e)};
function emoTrayFill(){$('emoTray').innerHTML=EMOTES.map((t,i)=>`<button data-e="${i}" data-raw class="${i>5?'txt':''}" aria-label="${t}">${t}</button>`).join('')+(online?`<button class="hide" data-hide>${store.d.emo===0?'Show your friend’s emotes':'Hide your friend’s emotes'}</button>`:'')}
emoTrayFill();
$('startHow').onclick=()=>{howBack='start';showHow(VAR);sheet('how')};$('howBtn').onclick=()=>{howBack='menu';showHow(VAR);sheet('how')};
$('howOk').onclick=()=>sheet(howBack);
$('modeBtn').onclick=()=>{if(state==='load'||state==='intro'||openSheet)return;howBack=null;showHow(VAR);sheet('how')};
$('howSeg').onclick=e=>{const b=e.target.closest('button');if(b)showHow(b.dataset.m)};
$('mnSeg').onclick=e=>{const b=e.target.closest('button');if(!b||online)return;const v=b.dataset.m;if(v===VAR){newGame();return}VAR=v;store.set('variant',VAR);setVariant(v);newGame(v==='ring'?mode:2)};   // another game, straight away$('howOk').onclick=()=>sheet(howBack);
$('sndBtn').onclick=()=>{setMute(!sfx.isMuted());$('sndBtn').blur()};$('sndSeg').onclick=e=>{const b=e.target.closest('button');if(b)setMute(b.dataset.v==='0')};
$('sensSeg').onclick=e=>{const b=e.target.closest('button');if(b){sensI=+b.dataset.v;store.set('sens',sensI);syncSeg()}};
$('gfxSeg').onclick=e=>{const b=e.target.closest('button');if(b)quality.setMode(b.dataset.v)};   // applies at once through applyQuality; a paused shot is not touched
$('statSeg').onclick=e=>{const b=e.target.closest('button');if(b)setStats(b.dataset.v==='1')};
$('gfxReload').onclick=()=>{const u=new URL(location.href);u.searchParams.delete('q');if(u.href===location.href)location.reload();else location.replace(u.href)};   // the stored choice decides after the reload, not a ?q= left in the address
document.addEventListener('click',e=>{if(e.target.closest&&e.target.closest('button')){sfx.unlock();sfx.ui()}},true);
// audio may only start inside a gesture, and iOS parks it again after interruptions: every gesture gets a chance to wake it
for(const ev of['pointerdown','touchend','keydown'])addEventListener(ev,()=>sfx.unlock(),{capture:true,passive:true});

// ================= INPUT =================
// --- the pull gauge, drawn beside the point where the drag started
const GA=$('gauge');
function gaugeOpen(){const side=drag.x>innerWidth*.5?-1:1;GA.style.transform=`translate(${drag.x+side*54}px,${drag.y}px)`;GA.children[1].style.height=drag.full+'px';GA.children[2].style.top=12+drag.full+'px';GA.children[3].className='gl '+(side<0?'l':'r');gaugeSet()}
function gaugeSet(){const l=GA.children[3],txt=cock>=1?'Full power':cock>.06?Math.round(cock*100)+'%':drag.maxC>.06?'Let go to cancel':'';
  GA.classList.toggle('show',cock>.02||drag.maxC>.06);GA.classList.toggle('full',cock>=1);GA.children[1].firstElementChild.style.transform=`scaleY(${cock})`;
  l.style.transform=`translateY(${cock*drag.full+2}px)`;if(l.textContent!==txt)l.textContent=txt;l.style.display=txt?'':'none'}
function detents(){const q=cock*5|0;if(q>lastQ){sfx.detent(cock);if(q===5)buzz(12)}lastQ=q}
function endPull(){drag=null;kb=null;cv.classList.remove('dragging');GA.classList.remove('show');$('pow').classList.remove('show')}
function release(){   // the pointer or key was let go
  const c=cock;endPull();
  if(c>.06){if(handA>.9)shoot();else queued=true}   // released before the hands arrived: the shot waits for them instead of being lost
  else{cock=0;if(!tut.shot)coach(c>.02?'Pull further down, then let go':'Drag sideways to aim, pull down, then let go',-1);else if(c>.02){coach('Pull further down to shoot',-1);idleTip=true}}
}
function cancelPull(quiet){if(!drag&&!kb&&!queued)return;endPull();cock=0;queued=false;if(!quiet&&state==='aim')toast('Shot cancelled')}
cv.addEventListener('pointerdown',e=>{
  if(state==='pick'&&!paused){pickAt(e.clientX,e.clientY);return}
  if(drag){if(e.pointerId!==drag.id)cancelPull();return}     // a second finger cancels the pull
  if(state!=='aim'||kb||paused||!mine())return;
  const full=Math.max(70,Math.min(innerHeight*.3,innerHeight-e.clientY-24));   // full power is a 30% pull, or less when there is no room left below the finger
  cock=0;queued=false;lastQ=0;idleT=0;drag={id:e.pointerId,x:e.clientX,y:e.clientY,yaw,full,maxC:0};try{cv.setPointerCapture(e.pointerId)}catch(_){}
  cv.classList.add('dragging');ghost(false);tut.touched=true;gaugeOpen();
  if(!tut.shot)coach(tut.aimed?'Pull down to bend the finger back':'Drag sideways to aim',tut.aimed?1:0);else{coach();idleTip=false}
});
cv.addEventListener('pointermove',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  const dx=e.clientX-drag.x;
  yaw=drag.yaw-dx*2.2/Math.max(innerWidth,480)*SENS[sensI];
  cock=Math.max(0,Math.min(1,(e.clientY-drag.y)/drag.full));drag.maxC=Math.max(drag.maxC,cock);detents();gaugeSet();
  if(!tut.shot){if(Math.abs(dx)>36)tut.aimed=true;if(cock>.2)tut.pulled=true;
    if(cock>.2)coach('Let go to shoot',2);else if(tut.pulled&&cock<=.06)coach('Let go to cancel, or pull down again',1);else if(tut.aimed)coach('Pull down to bend the finger back',1);else coach('Drag sideways to aim',0)}
});
cv.addEventListener('pointerup',e=>{if(drag&&e.pointerId===drag.id){
    if(calledRing()&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<(e.pointerType==='touch'?16:8)){const {x,y,yaw:originalYaw}=drag;endPull();yaw=originalYaw;cock=0;pickTarget(x,y,e.pointerType==='touch')}
    else release();
  }});
cv.addEventListener('pointercancel',e=>{if(drag&&e.pointerId===drag.id)cancelPull(true)});
cv.addEventListener('lostpointercapture',e=>{if(drag&&e.pointerId===drag.id)cancelPull(true)});
cv.addEventListener('contextmenu',e=>e.preventDefault());
// --- keyboard: arrows aim (Shift = fine), hold Space or Enter to charge and release to shoot, Esc cancels or pauses, P pauses, M mutes, F shows the performance readout
const keys={l:0,r:0,fine:false};let keyT=0;
addEventListener('keydown',e=>{
  const k=e.key;
  if(e.target&&e.target.tagName==='INPUT'){if(k==='Enter')$('onJoin').click();else if(k==='Escape')sheet('start');return}   // the room code field takes its own letters
  if((k==='f'||k==='F')&&!e.ctrlKey&&!e.metaKey&&!e.altKey)return setStats(!diag.isOpen);   // the performance readout
  if(openSheet){if(k==='Escape'){if(openSheet==='menu')sheet(null);else if(openSheet==='how')sheet(howBack);else if(openSheet==='online')sheet('start')}return}
  if(k==='Escape'){if(drag||kb||queued)cancelPull();else openMenu();return}
  if(e.target.closest&&e.target.closest('button'))return;   // a focused button handles Space and Enter itself
  if(k==='p'||k==='P')return openMenu();
  if(k==='m'||k==='M')return setMute(!sfx.isMuted());
  keys.fine=e.shiftKey;
  if(k==='ArrowLeft'){keys.l=1;e.preventDefault()}else if(k==='ArrowRight'){keys.r=1;e.preventDefault()}
  else if(k===' '||k==='Enter'){e.preventDefault();if(state==='aim'&&!drag&&!kb&&!e.repeat&&mine()){kb={t:0};cock=0;queued=false;lastQ=0;idleT=0;ghost(false);tut.touched=true;$('pow').classList.add('show');if(!tut.shot)coach('Hold to build power, let go to shoot',2)}}
});
addEventListener('keyup',e=>{const k=e.key;keys.fine=e.shiftKey;if(k==='ArrowLeft')keys.l=0;else if(k==='ArrowRight')keys.r=0;else if((k===' '||k==='Enter')&&kb)release()});
// --- leaving and coming back
document.addEventListener('visibilitychange',()=>{const h=document.hidden;sfx.setActive(!h);if(h){cancelPull(true);keys.l=keys.r=0;if(online)netRush()}else{last=performance.now();governor.reset()}});
addEventListener('pagehide',()=>{if(net.room)try{net.room.bye()}catch(_){}});   // tell the friend at once; the room and its snapshot stay in this tab
addEventListener('blur',()=>{cancelPull(true);keys.l=keys.r=0});
addEventListener('resize',()=>{if(drag)cancelPull(true)});
cv.addEventListener('webglcontextlost',e=>{e.preventDefault();toast('Graphics were interrupted · restoring')});
cv.addEventListener('webglcontextrestored',()=>{shDirty=true;envTrimmed=false});   // every buffer is gone: draw the shadow map again

// ================= CAMERA =================
const UP=V(0,1,0),camPos=V(0,0,0),camLook=V(0,0,0),tPos=V(0,0,0),tLook=V(0,0,0);
function local(x,y,z,ox,oz,ya){return V(x,y,z).applyAxisAngle(UP,ya).add(V(ox*S,0,oz*S))}
const CAM={pos:[19,37,-45],look:[-1,0,24]};let pushK=0,pushOK=true,focusD=115;
function aimPose(ox,oz,ya,c){tPos.copy(local(CAM.pos[0],CAM.pos[1]+c*.8,CAM.pos[2]-c*1.5,ox,oz,ya));tLook.copy(local(...CAM.look,ox,oz,ya))}
let first=true;

// ================= LOOP =================
// Game time is real time. The only thing that ever shortens a frame's share of it is MAX_FRAME: a frame longer than that (under ten
// frames a second) advances the game by MAX_FRAME, so the game then runs slower than real time instead of skipping ahead. The physics
// takes fixed steps of 1/480 s whatever the frame length (physics.js, stepFrame: at most 48 steps a frame), and nothing scales time.
const MAX_FRAME=.1;
let last=performance.now();
function frame(now){
  diag.begin(now);
  // a frame's timestamp can lie before the clock reading taken when the loop was started or the tab came back (the browser stamps the frame
  // when it begins it, and after a long task that is well in the past): time never runs backwards
  const raw=Math.max(0,(now-last)/1000),rdt=paused?0:Math.min(MAX_FRAME,raw),dt=rdt;last=now;
  windT.value+=Math.min(MAX_FRAME,raw);
  // in Auto: if the device struggles, step down a rung (quality.js decides, applyQuality carries it out). Only a game on screen counts:
  // not the start card, not what goes on under a sheet, not a paused game
  if(state!=='load'&&state!=='intro'&&!openSheet&&!paused)governor.frame(raw,now);
  runTimers(rdt);
  const my=mine();
  if(state==='aim'&&online&&cur!==net.seat){   // the friend's turn: the hands and the camera follow the aim the room relays (about 150 ms behind each message)
    const a=net.aimT;if(a){const k=1-Math.exp(-Math.min(.5,raw)/.05);yaw+=(a.yaw-yaw)*k;cock+=(a.cock-cock)*k}}
  else if(state==='aim'&&!paused){
    const d=my?keys.l-keys.r:0;if(d){keyT+=rdt;yaw+=d*rdt*(keys.fine?.1:.22+Math.min(1,keyT)*.7);idleT=0}else keyT=0;
    if(kb){kb.t+=rdt;cock=Math.min(1,kb.t/1.15);$('pow').firstElementChild.style.width=cock*100+'%';detents()}
    if(my&&!wobA){wobA=wobble(now,cock);yaw+=wobA}
    if(online&&my)net.room.aim({yaw,cock,sk:store.d.shooter===undefined?40:store.d.shooter});   // every frame; the room sends a few a second, and only when the aim changed
    if(queued&&handA>.9)shoot();
    else if(!drag&&!kb&&!openSheet&&my){idleT+=rdt;   // nobody is touching: bring the teaching back
      if(!tut.shot){if(!ghostOn&&!store.d.seen&&handA>=1&&idleT>(tut.touched?4:.4)){ghost(true);coach('Drag sideways to aim, pull down, then let go',-1)}}
      else if(idleT>12&&!idleTip){idleTip=true;coach('Drag to aim, pull down, then let go to shoot',-1)}}
  }
  if(state==='moving'){const bodies=live();stepFrame(bodies,dt);shotT+=rdt;let sp=0,gr=0,sk=0;
    // rolling and skidding sound, trails and skid dust come from what the physics says each marble is doing: on the ground or in the air, its speed, how fast its underside is slipping, dirt or grass
    for(const b of bodies){if(b.asleep)continue;fx.track(b,dt);if(!b.air){const s=Math.hypot(b.vx,b.vy);sp+=s;if(b.grass)gr+=s;else sk+=b.slip}}
    sfx.frame(sp,sp?gr/sp:0,sk,1);snd.sp=sp;snd.gr=gr;snd.sk=sk;
    for(const m of marbles)if(!m.out){const inn=Math.hypot(m.x-RING.x,m.y-RING.y)<RING.r;if(m.wasIn&&!inn){fx.dust(m.x*S,m.y*S,.55,m.vx,m.vy,CHALKC,1.5);sfx.chalk()}m.wasIn=inn}   // a marble crossing the chalk kicks some of it up
    // The physics puts the table to rest by itself after T_MAX seconds of motion. Behind that, the game's own net: whatever the physics says, the shot is over 3 s later.
    const late=shotT>PHYS.T_MAX+3;if(late)forceRest(bodies);
    if(late||(shotT>.2&&!moving(bodies))){state='wait';later(settle,250)}}
  else{sfx.frame(0,0,0,1);snd.sp=snd.gr=snd.sk=0}
  drawCalls();fx.update(dt);
  if(online)for(const m of marbles)if(m.gl){const g=m.gl;g.t+=Math.min(MAX_FRAME,raw)/.3;if(g.t>=1)glideEnd(m);else{const e=g.t*g.t*(3-2*g.t);m.x=g.x0+(g.x-g.x0)*e;m.y=g.y0+(g.y-g.y0)*e}}   // a corrected marble slides to its true place
  for(const m of marbles)if(!m.out)syncMesh(m);

  if(state==='aim'||state==='snap'){
    handA=Math.min(1,handA+dt*2.6);setHandIn(handA);placeHand(aimO.x,aimO.y,yaw);
    if(state==='snap'){snapT+=dt;const k=Math.min(1,snapT/.05);poseFinger(snapC*(1-k*k),k);if(k>=1)launch()}
    else poseFinger(Math.max(0,cock+(drag||kb||queued?0:Math.sin(now/400)*.02)));
    if(state!=='moving'){ // the marble rides the fingertip (and is lifted onto it at the start of a turn)
      const w=local(marbleLocal.x,marbleLocal.y,marbleLocal.z,aimO.x,aimO.y,yaw),e=state==='snap'?1:handA<.75?0:Math.min(1,dt*(handA<1?10:30));
      striker.x+=(w.x/S-striker.x)*e;striker.y+=(w.z/S-striker.y)*e;striker.z+=(w.y/S-striker.z)*e;striker.vz=0}
  }else if(flickT>=0&&shotPose){
    flickT+=dt;const t=flickT;
    setHandIn(1-Math.max(0,t-.5)/.55);placeHand(shotPose.x,shotPose.y,shotPose.yaw);
    poseFinger(-Math.min(1,t/.07)*shotPose.c,1);
  }else setHandIn(0);
  if(striker)syncMesh(striker);if(idleB)syncMesh(idleB);

  // aim guide: dots that end where the shooter would come to rest if it hit nothing, and a ring there (orange when that is inside the chalk ring)
  // (harder game: only a short line that shows the direction; where the shooter will stop is for the player to judge)
  const showDots=state==='aim'&&handA>.6&&!queued;if(state==='aim'||!$('pwBar').hidden)showPw();
  const sx=aimO.x*S,sz=aimO.y*S,far=false,ex=sx+Math.sin(yaw)*28,ez=sz+Math.cos(yaw)*28;
  const nd=Math.min(dots.length,9);   // a short shot gets few dots (about one every 3 cm), so a gentle pull does not smear them into a bar
  for(let i=0;i<dots.length;i++){const d=dots[i];
    if(!showDots||i>=nd){d.visible=false;continue}
    const t=(i+1)/(nd+1);
    d.visible=true;d.position.set(sx+(ex-sx)*t,.12,sz+(ez-sz)*t);
    d.material.opacity=far?.45+.5*(1-t):.42*(1-t);d.scale.setScalar(1.3-.35*t)}
  rest.visible=far;if(far){rest.position.set(ex,.13,ez);rest.material.color.copy(Math.hypot(pred.ex-RING.x,pred.ey-RING.y)<RING.r?WARNC:CHALKC)}

  if(state==='intro'){const a=CALM?.6:.6+now*.00004;tPos.set(RING.x*S+Math.sin(a)*44,camera.aspect<1?19:14,RING.y*S+Math.cos(a)*44);tLook.set(RING.x*S,1,RING.y*S)}   // start card: a slow drift around the ring
  else if(state==='aim'||state==='snap'){aimPose(aimO.x,aimO.y,yaw,cock)}
  else if(shotPose){ // rise a little to watch the shot
    const w=Math.min(1,shotT/1.2),ringV=V(RING.x*S,0,RING.y*S);
    tPos.copy(local(CAM.pos[0],CAM.pos[1]+w*10,CAM.pos[2]-w*4,shotPose.x,shotPose.y,shotPose.yaw));
    tLook.copy(local(...CAM.look,shotPose.x,shotPose.y,shotPose.yaw)).lerp(ringV,w*.75);
    // as the shooter closes on the ring, push in for a close look at the hit
    if(state==='moving'&&pushOK){const d=Math.hypot(striker.x-RING.x,striker.y-RING.y)*S;pushK=Math.max(pushK,Math.min(1,Math.max(0,(95-d)/55)))}
    const pk=ease(pushK),dir=V(Math.sin(shotPose.yaw),0,Math.cos(shotPose.yaw)),back=camera.aspect<1?1.35:1;   // a tall screen sees less to the sides: stay further back so the whole ring is in view
    tPos.lerp(ringV.clone().addScaledVector(dir,-58*back).add(V(dir.z*9,30*back,-dir.x*9)),pk);tLook.lerp(ringV.clone().addScaledVector(dir,4),pk);
  }
  if(first){camPos.copy(tPos);camLook.copy(tLook);first=false}
  const cdt=state==='intro'?Math.min(MAX_FRAME,raw):dt,kk=1-Math.exp(-cdt*(drag?18:5));camPos.lerp(tPos,kk);camLook.lerp(tLook,kk);
  camera.position.copy(camPos);camera.lookAt(camLook);
  if(wobA){yaw-=wobA;wobA=0}   // the drawn frame swayed; input and the next frame start from the steady aim
  if(!CALM&&state==='aim'){const t=now/1000;camera.position.x+=(Math.sin(t*.9)+.5*Math.sin(t*2.3))*.1;camera.position.y+=(Math.sin(t*1.3+1)+.4*Math.sin(t*2.9))*.08;camera.rotateZ(Math.sin(t*.7)*.0025)}   // a hand-held camera is never perfectly still
  if(window.__cam){camera.position.copy(hand.localToWorld(window.__cam[0].clone()));camera.lookAt(hand.localToWorld(window.__cam[1].clone()))}
  if(flying){camera.updateMatrixWorld();for(const m of marbles)if(m.fly)flyStep(m,rdt)}
  draw(now,raw);
  diag.end();
  requestAnimationFrame(frame);
}
// one picture of the scene as it stands, through whatever pipeline the tier uses
function draw(now,raw){
  shadowCheck();drawing=true;
  try{
    if(usePost&&Q.post&&composer){focusD+=(camera.position.distanceTo(camLook)*(state==='aim'||state==='snap'?1.55:1)-focusD)*Math.min(1,Math.min(MAX_FRAME,raw)*4);bokeh.uniforms.focus.value=focusD;grainPass.uniforms.t.value=now%1000;composer.writeBuffer=composer.renderTarget1;composer.readBuffer=composer.renderTarget2;composer.render()}
    else renderer.render(scene,camera);
  }finally{drawing=false}
  trimRefraction();if(!envTrimmed&&renderer.info.render.calls>0)trimEnv();
}

// three.js keeps a second, scratch copy of the filtered sky (about 24 MB) after it has built the first. It is only needed again if the
// sky has to be filtered again, and three.js allocates it again by itself in that case; so once the scene has been drawn, give it back.
let envTrimmed=false;
function trimEnv(){envTrimmed=true;try{const env=renderer.properties.get(groundMat).envMap;if(!env)return;
  for(const t of diag.buffers())if(t.texture.mapping===THREE.CubeUVReflectionMapping&&t.texture!==env)t.dispose()}catch(_){}}
// Until the warm-up behind the start card is done, a button that starts a game says so and waits for it, then goes on.
let warmP=null;const warmWait=[];
function whenWarm(btn,go){if(!warmP)return go();if(btn.dataset.wait)return;const t=btn.textContent;btn.dataset.wait=1;btn.textContent='Getting ready…';btn.setAttribute('aria-busy','true');
  warmWait.push(()=>{btn.textContent=t;delete btn.dataset.wait;btn.removeAttribute('aria-busy');go()})}
const ROOM=new URLSearchParams(location.search).get('room');   // arrived by a room link (or reloaded inside a room)
const INTRO=!DBG||/intro/.test(location.search)||ROOM!==null;   // the debug URL drops straight into a game, as test tools expect
const loadBar=$('loadB').firstElementChild;
loadAll({texSet:Q.texSet,onProgress:(n,total,phase)=>{loadBar.style.width=(total?n/total*100:0)+'%';if(phase==='prepare')$('loadT').textContent='Preparing the scene…'}}).then(async a=>{
  A=a;buildWorld();fx.init();buildHands();if(Q.post)buildPost();
  diag.init({renderer,scene,describe:quality.describe});quality.onChange(applyQuality);
  if(DBG)window.__d={get st(){return{state,shotT}},THREE,camera,hand,scene,renderer,setupHands,poseFinger,GRIP,CAM,fx,sfx,store,tut,get marbles(){return marbles},get striker(){return striker},get post(){return usePost},set post(v){usePost=v},get bokeh(){return bokeh},V,N3,pose,rightPose,leftPose,boneLocal,HY,get L(){return LEFT},get R(){return RIGHT},get sun(){return sun},
    get players(){return players},get calls(){return calls},get autoCall(){return autoCall},set autoCall(v){autoCall=!!v},get cur(){return cur},get mode(){return online?'online':mode},get yaw(){return yaw},set yaw(v){yaw=v},get steady(){return steady},set steady(v){steady=!!v},get X(){return X},reX,teamOf,setVariant,get VAR(){return VAR},PIT,get idleB(){return idleB},get mst(){return mst},get modeShot(){return modeShot},setTarget,pickAt,inPit,get pwr(){return pwr},get lastPwr(){return lastPwr},get armed(){return armed},arm,get shotTouch(){return shotTouch},keyOf,styleOf,RARE,STYLES,wobble,get shotPose(){return shotPose},get cock(){return cock},set cock(v){cock=v},
    get net(){const r=net.room?net.room.state:null;return r?{...r,hash:r.S?net.mod.hashOf(r.S):null,fixed:net.fixed,online,mine:mine(),card:net.card,aim:net.aimT}:{status:'off',online,cfg:net.cfg}},netShoot(c){if(state!=='aim'||!mine())return false;cock=c;handA=1;shoot();return true},netGame,rack,
    netUI:{open:netOpen,room(c,j){net.code=c;net.link=location.origin+location.pathname+'?room='+c;roomCard(j)},card(k){net.code=net.code||'KQXMB';netCard(k)},banner,toast,coach,cfg(c){net.cfg=c},close(){net.card='';sheet('start')}},get handA(){return handA},get aimO(){return aimO},get pred(){return pred},get paused(){return paused},get sheet(){return openSheet},get queued(){return queued},get flying(){return flying},get shots(){return shots},get timers(){return timers.length},get camLook(){return camLook},get focusD(){return focusD},set focusD(v){focusD=v},settle,over,startTurn,predictRest,forceRest,body,launchShot,PHYS,MAXV,hooks,snd,dots,rest,
    set cur(v){cur=v},get captured(){return captured},RING,START,get composer(){return composer},get pushK(){return pushK},get usePost(){return usePost},get qStep(){return governor.steps},grassiness,syncMesh,
    diag,q:quality,Q,applyQuality,windT,get grass(){return grass},get assets(){return A.info},get postActive(){return!!(usePost&&Q.post&&composer)},
    get sphere(){return sphere},get skin(){return skinMat},get ground(){return groundMat},shadowCheck,get shadowDirty(){return shDirty},set shadowDirty(v){shDirty=!!v},get refractScale(){return refractScale()},get hdrSamples(){return hdrSamples()},MAX_FRAME,warm,get gameSeen(){return gameSeen},ready:false,tips:null};
  if(DBG)setupHands();
  setMute(!!store.d.mute);
  if(/[?&]stats=1(&|$)/.test(location.search)||store.d.stats)diag.open();
  setup(INTRO);
  // Still behind the loading screen ("Preparing the scene…"): compile, upload and draw everything now (warmUp), so the first frames the
  // player sees do not stall. The wait for the compiler is bounded, because a browser may never report completion in a background tab.
  if(INTRO){   // the player reads the start card while the warm-up runs; the scene fades in behind it when it is done
    $('load').remove();document.body.classList.add('warming');sheet('start');
    const v0=VAR;warmP=warmUp().catch(e=>console.warn('Warm-up skipped',e)).then(()=>{warmP=null;document.body.classList.remove('warming');if(VAR!==v0&&state==='intro')setVariant(VAR);for(const f of warmWait.splice(0))f()});
    await warmP;
  }else{try{await warmUp()}catch(e){console.warn('Warm-up skipped',e)}
    $('load').remove();document.body.classList.remove('veil');gameSeen=true}
  if(DBG)window.__d.ready=true;
  if(ROOM!==null)netJoin(ROOM,false);
  governor.reset(quality.GOV.loadWarmMs);requestAnimationFrame(t=>{last=t;frame(t)});   // the first frame starts the clock: nothing of the loading time counts as game time
}).catch(e=>{console.error(e);$('loadT').textContent='Could not load the game files. Check your connection and reload.'});
