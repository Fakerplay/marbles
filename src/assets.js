// ================= ASSETS: photo-scanned ground and sky from Poly Haven (CC0), arm and hand from the MakeHuman base mesh (CC0) =================
// The only module that knows where the asset files are and how they are stored. It reads assets/manifest.json (written by
// tools/assets/build_assets.py, which documents the format) and hands the game finished objects: textures, the HDR sky as a
// float texture and the hand mesh as typed arrays. Nothing about file names or encodings leaves this module.
// The two encodings decoded here ("gainmap-1" for the sky, "quant16-1" for the hand) are specified in tools/assets/asset_lib.py.
import * as THREE from 'three';

const DIR='assets/';
const TEX_KEYS=['dirtD','dirtN','dirtA','grassD','grassN','grassA','skinD','skinN','skinR'];
const MIME={webp:'image/webp',png:'image/png',jpg:'image/jpeg'};

// estimated GPU memory of what this loader creates: 8-bit RGBA textures with mipmaps (x 4/3) and the sky as half-float RGBA without
const texBytes=(w,h)=>Math.round(w*h*4*4/3),skyBytes=(w,h)=>w*h*8;

// ---- download: every file is read as a stream so the progress is the bytes that have really arrived ----
// onBytes(n) is called with the number of bytes of this file received so far (it restarts from 0 when the file is fetched again)
async function fetchBytes(url,onBytes){
  const res=await fetch(url);if(!res.ok)throw new Error('HTTP '+res.status);
  if(!res.body||!res.body.getReader){const b=new Uint8Array(await res.arrayBuffer());onBytes(b.length);return b}
  const rd=res.body.getReader(),parts=[];let n=0;
  for(;;){const{done,value}=await rd.read();if(done)break;parts.push(value);n+=value.length;onBytes(n)}
  if(parts.length===1)return parts[0];
  const out=new Uint8Array(n);let o=0;for(const p of parts){out.set(p,o);o+=p.length}return out;
}
// one retry per file; the second failure rejects with the file's name, which the game turns into its "Could not load" message
async function fetchWithRetry(url,name,onBytes){
  try{return await fetchBytes(url,onBytes)}catch(e){
    onBytes(0);
    try{return await fetchBytes(url,onBytes)}catch(e2){throw new Error('Could not load '+name+': '+(e2&&e2.message||e2))}
  }
}
// bytes -> a decoded <img> (the same kind of image THREE.TextureLoader hands to a texture, so flipY and the upload path are unchanged)
function toImage(bytes,name){
  const ext=name.slice(name.lastIndexOf('.')+1),u=URL.createObjectURL(new Blob([bytes],{type:MIME[ext]||''}));
  return new Promise((ok,fail)=>{const im=new Image();
    im.onload=()=>{const done=()=>{URL.revokeObjectURL(u);ok(im)};if(im.decode)im.decode().then(done,done);else done()};   // decode() keeps the decompression off the frame that first draws it
    im.onerror=()=>{URL.revokeObjectURL(u);fail(new Error('Could not decode '+name))};im.src=u});
}
// The sky's two pictures are read back as numbers, so they are decoded with createImageBitmap where the browser has it: the decoding
// then happens off the main thread and colour conversion and premultiplication are switched off explicitly. Otherwise an <img>.
async function toBitmap(bytes,name){
  if(typeof createImageBitmap==='function'){
    const ext=name.slice(name.lastIndexOf('.')+1);
    try{return await createImageBitmap(new Blob([bytes],{type:MIME[ext]||''}),{colorSpaceConversion:'none',premultiplyAlpha:'none'})}catch(e){}
  }
  return toImage(bytes,name);
}
function pixels(im){
  // Reads the stored 8-bit values back through a 2D canvas. The sky files carry no colour profile and no alpha channel and the canvas
  // is sRGB, so no colour management or premultiplication changes the numbers (tools/qa/q_load.py compares the result with the
  // reference decoder). A browser that deliberately perturbs canvas read-back (fingerprinting protection) would perturb the sky.
  const W=im.naturalWidth||im.width,H=im.naturalHeight||im.height,c=document.createElement('canvas');c.width=W;c.height=H;
  const g=c.getContext('2d',{willReadFrequently:true,colorSpace:'srgb'})||c.getContext('2d');g.drawImage(im,0,0);const d=g.getImageData(0,0,W,H).data;c.width=c.height=0;return d;
}

// ---- the sky ("gainmap-1"): hdr = srgbToLinear(base) * 2^(gain/255*k), the gain image being smaller and interpolated ----
function decodeSky(imBase,imGain,k){
  const W=imBase.naturalWidth||imBase.width,H=imBase.naturalHeight||imBase.height,w=imGain.naturalWidth||imGain.width,h=imGain.naturalHeight||imGain.height,F=W/w;
  const b=pixels(imBase),gp=pixels(imGain),g=new Float32Array(w*h);for(let i=0;i<w*h;i++)g[i]=gp[i*4];
  const lin=new Float32Array(256);for(let i=0;i<256;i++){const c=i/255;lin[i]=c<=.04045?c/12.92:Math.pow((c+.055)/1.055,2.4)}
  const half=THREE.DataUtils.toHalfFloat,one=half(1),out=new Uint16Array(W*H*4);
  // one table of 256 half floats per gain step that occurs (gain steps are 1/16 of an 8-bit value); most of the sky needs only step 0
  const tabs=new Array(255*16+1),tab=gi=>{let t=tabs[gi];if(!t){t=tabs[gi]=new Uint16Array(256);const s=Math.pow(2,gi/16/255*k);for(let i=0;i<256;i++)t[i]=half(Math.min(lin[i]*s,65000))}return t};
  const xa=new Int32Array(W),xb=new Int32Array(W),fx=new Float32Array(W),row=new Float32Array(w);
  for(let x=0;x<W;x++){const s=(x+.5)/F-.5,x0=Math.floor(s);fx[x]=s-x0;xa[x]=((x0%w)+w)%w;xb[x]=(x0+1)%w}
  for(let y=0;y<H;y++){
    const s=(y+.5)/F-.5,y0=Math.floor(s),fy=s-y0,ya=Math.min(h-1,Math.max(0,y0))*w,yb=Math.min(h-1,Math.max(0,y0+1))*w;let any=false;
    for(let x=0;x<w;x++){const v=g[ya+x]*(1-fy)+g[yb+x]*fy;row[x]=v;if(v>0)any=true}
    let j=y*W*4;
    if(!any){const t=tab(0);for(let x=0;x<W;x++,j+=4){out[j]=t[b[j]];out[j+1]=t[b[j+1]];out[j+2]=t[b[j+2]];out[j+3]=one}}
    else{const t0=tab(0);for(let x=0;x<W;x++,j+=4){const f=fx[x],v=row[xa[x]]*(1-f)+row[xb[x]]*f;let t=t0;if(v>0){const gi=Math.floor(v*16+.5);t=tabs[gi]||tab(gi)}out[j]=t[b[j]];out[j+1]=t[b[j+1]];out[j+2]=t[b[j+2]];out[j+3]=one}}
  }
  const sky=new THREE.DataTexture(out,W,H,THREE.RGBAFormat,THREE.HalfFloatType);sky.flipY=true;sky.minFilter=sky.magFilter=THREE.LinearFilter;sky.generateMipmaps=false;sky.colorSpace=THREE.LinearSRGBColorSpace;sky.needsUpdate=true;
  return sky;
}

// ---- the hand mesh ("quant16-1") -> {count, position, normal, uv, skinIndex, skinWeight, index, joints:{name:[x,y,z]}, bones:[names]} ----
function decodeHand(bytes){
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);if(dv.getUint32(0,true)!==0x444E484D)throw new Error('hand mesh: not a quant16-1 file');
  const n=dv.getUint32(4,true),H=JSON.parse(new TextDecoder().decode(bytes.subarray(8,8+n)));if(H.format!=='quant16-1')throw new Error('Unknown hand mesh format: '+H.format);
  const N=H.count,T=H.tris;let o=8+n;
  const u16=cnt=>{const a=new Uint16Array(cnt);for(let i=0;i<cnt;i++)a[i]=dv.getUint16(o+i*2,true);o+=cnt*2;return a},u8=cnt=>{const a=bytes.subarray(o,o+cnt);o+=cnt;return a};
  const qi=u16(T*3),qp=u16(N*3),qn=u16(N*2),qu=u16(N*2),si=u8(N*4),sw=u8(N*4);if(o!==bytes.length)throw new Error('hand mesh: unexpected length');
  const position=new Float32Array(N*3),normal=new Float32Array(N*3),uv=new Float32Array(N*2),skinIndex=new Uint16Array(N*4),skinWeight=new Float32Array(N*4),index=new Uint32Array(qi);
  for(let i=0;i<N;i++){
    for(let c=0;c<3;c++)position[i*3+c]=H.posMin[c]+qp[i*3+c]/65535*(H.posMax[c]-H.posMin[c]);
    for(let c=0;c<2;c++)uv[i*2+c]=H.uvMin[c]+qu[i*2+c]/65535*(H.uvMax[c]-H.uvMin[c]);
    let x=qn[i*2]/65535*2-1,y=qn[i*2+1]/65535*2-1;const z=1-Math.abs(x)-Math.abs(y),t=Math.max(-z,0);x+=x>=0?-t:t;y+=y>=0?-t:t;   // octahedral
    const l=Math.hypot(x,y,z)||1;normal[i*3]=x/l;normal[i*3+1]=y/l;normal[i*3+2]=z/l;
    for(let c=0;c<4;c++){skinIndex[i*4+c]=si[i*4+c];skinWeight[i*4+c]=sw[i*4+c]/255}
  }
  return{count:N,position,normal,uv,skinIndex,skinWeight,index,joints:H.joints,bones:H.bones};
}

// loadAll({texSet, onProgress}) -> A
//   texSet      'full' or 'half': which texture set of the manifest to load (exactly one set is downloaded)
//   onProgress  (loadedBytes, totalBytes, phase): phase 'download' while bytes arrive (loadedBytes is the number of bytes received so far
//               over all files, it never decreases, and it equals totalBytes only when every file is complete), then 'prepare' once
// A = { dirtD, dirtN, dirtA, grassD, grassN, grassA, skinD, skinN, skinR : THREE.Texture (wrap, anisotropy and colour space are the game's business)
//       sky  : THREE.DataTexture, equirectangular, linear half-float RGBA
//       hand : see decodeHand
//       info : {texSet, files:[{key,url,bytes,width,height}], gpuBytes, totalBytes, skyDecodeMs} }
export async function loadAll({texSet='full',onProgress=()=>{}}={}){
  const res=await fetch(DIR+'manifest.json');   // (no-cache comes from the server; a plain request reuses the page's early fetch)
  if(!res.ok)throw new Error('manifest.json: HTTP '+res.status);
  const man=await res.json();if(man.version!==1)throw new Error('Unknown asset manifest version: '+man.version);
  if(!man.sets[texSet])texSet='full';
  const set=man.sets[texSet],sh=man.shared;
  if(sh.sky.format!=='gainmap-1')throw new Error('Unknown sky format: '+sh.sky.format);
  if(sh.hand.format!=='quant16-1')throw new Error('Unknown hand mesh format: '+sh.hand.format);
  const skyE=sh.sky[texSet]||sh.sky.full,url=e=>DIR+e.url+(e.v?'?v='+e.v:'');
  const jobs=[...TEX_KEYS.map(k=>({key:k,e:set[k]})),{key:'skyBase',e:skyE.base},{key:'skyGain',e:skyE.gain},{key:'hand',e:sh.hand}];
  const total=jobs.reduce((n,j)=>n+j.e.bytes,0);let shown=0,nDone=0;
  // Progress: the sum over the files of the bytes received (a file never counts for more than the manifest says). It is reported only
  // when it grows, and the full total only once the last file is complete, so the bar cannot run backwards or finish early.
  const report=()=>{let n=0;for(const j of jobs)n+=j.done?j.e.bytes:Math.min(j.got||0,j.e.bytes);if(nDone<jobs.length)n=Math.min(n,total-1);else n=total;if(n>shown){shown=n;onProgress(shown,total,'download')}};
  onProgress(0,total,'download');
  const get=j=>fetchWithRetry(url(j.e),j.e.url,n=>{j.got=n;report()}).then(b=>{j.done=true;nDone++;report();return b});
  const by={};for(const j of jobs)by[j.key]=get(j);
  let skyDecodeMs=0;
  // every file is decoded as soon as it is in, while the others are still on their way; the sky's conversion is the only real main-thread work
  const texP=TEX_KEYS.map(k=>by[k].then(b=>toImage(b,set[k].url)).then(im=>{const t=new THREE.Texture(im);t.needsUpdate=true;return t}));
  const skyP=Promise.all([by.skyBase.then(b=>toBitmap(b,skyE.base.url)),by.skyGain.then(b=>toBitmap(b,skyE.gain.url))]).then(([a,g])=>{const t0=performance.now(),s=decodeSky(a,g,skyE.k);skyDecodeMs=performance.now()-t0;if(a.close)a.close();if(g.close)g.close();return s});
  const handP=by.hand.then(decodeHand);
  const all=Promise.all([Promise.all(texP),skyP,handP]);
  all.catch(()=>{});for(const k in by)by[k].catch(()=>{});   // a failure is reported once, by the await below
  await Promise.all(Object.values(by));     // every byte has arrived (a failed file rejects here and ends the load)
  onProgress(total,total,'prepare');
  await new Promise(r=>setTimeout(r,0));   // let the loading screen show the second phase before the scene is built
  const[tex,sky,hand]=await all;
  const A={},files=[];let gpu=0;
  TEX_KEYS.forEach((k,i)=>{const im=tex[i].image,w=im.naturalWidth||im.width,h=im.naturalHeight||im.height;A[k]=tex[i];gpu+=texBytes(w,h);files.push({key:k,url:set[k].url,bytes:set[k].bytes,width:w,height:h})});
  A.sky=sky;gpu+=skyBytes(sky.image.width,sky.image.height);
  files.push({key:'skyBase',url:skyE.base.url,bytes:skyE.base.bytes,width:sky.image.width,height:sky.image.height},{key:'skyGain',url:skyE.gain.url,bytes:skyE.gain.bytes,width:skyE.gain.width,height:skyE.gain.height});
  A.hand=hand;files.push({key:'hand',url:sh.hand.url,bytes:sh.hand.bytes,width:0,height:0});
  A.info={texSet,files,gpuBytes:gpu,totalBytes:total,skyDecodeMs:Math.round(skyDecodeMs*10)/10};
  return A;
}
