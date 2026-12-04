// ================= ASSETS: photo-scanned ground and sky from Poly Haven (CC0), arm and hand from the MakeHuman base mesh (CC0) =================
// The only module that knows where the asset files are and how they are stored. It reads assets/manifest.json (written by
// tools/assets/make_manifest.py, which documents the format) and hands the game finished objects: textures, the HDR sky as a
// float texture and the hand mesh as typed arrays. Nothing about file names or encodings leaves this module.
import * as THREE from 'three';

const DIR='assets/';
const TEX_KEYS=['dirtD','dirtN','dirtA','grassD','grassN','grassA','skinD','skinN','skinR'];

// estimated GPU memory of what this loader creates: 8-bit RGBA textures with mipmaps (x 4/3) and the sky as half-float RGBA without
const texBytes=(w,h)=>Math.round(w*h*4*4/3),skyBytes=(w,h)=>w*h*8;

function b64arr(s,T){const b=atob(s),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return new T(u.buffer)}

// the hand mesh: {count, position, normal, uv, skinIndex, skinWeight, index, joints:{name:[x,y,z]}, bones:[names]}
function decodeHand(D,entry){
  if(entry.format&&entry.format!=='json-base64')throw new Error('Unknown hand mesh format: '+entry.format);
  return{count:D.count,position:b64arr(D.position,Float32Array),normal:b64arr(D.normal,Float32Array),uv:b64arr(D.uv,Float32Array),
    skinIndex:b64arr(D.skinIndex,Uint16Array),skinWeight:b64arr(D.skinWeight,Float32Array),index:b64arr(D.index,Uint32Array),joints:D.joints,bones:D.bones};
}

// the sky is a high-dynamic-range photo stored as two plain images (colour mantissa + exponent); rebuild the real light values
function decodeSky(imM,imE){
  const W=imM.naturalWidth,H=imM.naturalHeight,px=im=>{const c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(im,0,0);return g.getImageData(0,0,W,H).data};
  const m=px(imM),e=px(imE),out=new Uint16Array(W*H*4),lut=new Float32Array(256),one=THREE.DataUtils.toHalfFloat(1);for(let i=0;i<256;i++)lut[i]=Math.pow(2,i-136);
  for(let i=0;i<W*H;i++){const s=lut[e[i*4]],j=i*4;out[j]=THREE.DataUtils.toHalfFloat((m[j]+.5)*s);out[j+1]=THREE.DataUtils.toHalfFloat((m[j+1]+.5)*s);out[j+2]=THREE.DataUtils.toHalfFloat((m[j+2]+.5)*s);out[j+3]=one}
  const sky=new THREE.DataTexture(out,W,H,THREE.RGBAFormat,THREE.HalfFloatType);sky.flipY=true;sky.minFilter=sky.magFilter=THREE.LinearFilter;sky.generateMipmaps=false;sky.colorSpace=THREE.LinearSRGBColorSpace;sky.needsUpdate=true;
  return sky;
}

// loadAll({texSet, onProgress}) -> A
//   texSet      'full' or 'half': which texture set of the manifest to load
//   onProgress  (loadedBytes, totalBytes, phase) with phase 'download', then 'prepare' once every byte has arrived
// A = { dirtD, dirtN, dirtA, grassD, grassN, grassA, skinD, skinN, skinR : THREE.Texture (wrap, anisotropy and colour space are the game's business)
//       sky  : THREE.DataTexture, equirectangular, linear half-float RGBA
//       hand : see decodeHand
//       info : {texSet, files:[{key,url,bytes,width,height}], gpuBytes} }
export async function loadAll({texSet='full',onProgress=()=>{}}={}){
  const res=await fetch(DIR+'manifest.json',{cache:'no-cache'});if(!res.ok)throw new Error('manifest.json: HTTP '+res.status);
  const man=await res.json();if(man.version!==1)throw new Error('Unknown asset manifest version: '+man.version);
  if(!man.sets[texSet])texSet='full';
  const set=man.sets[texSet],sh=man.shared;if(sh.sky.format!=='rgbe-split')throw new Error('Unknown sky format: '+sh.sky.format);
  const url=e=>DIR+e.url+(e.v?'?v='+e.v:'');
  const jobs=[...TEX_KEYS.map(k=>({key:k,e:set[k],kind:'tex'})),{key:'skyM',e:sh.sky.m,kind:'img'},{key:'skyE',e:sh.sky.e,kind:'img'},{key:'hand',e:sh.hand,kind:'json'}];
  const total=jobs.reduce((n,j)=>n+j.e.bytes,0);let loaded=0;onProgress(0,total,'download');
  const tl=new THREE.TextureLoader(),il=new THREE.ImageLoader(),got={};
  await Promise.all(jobs.map(async j=>{
    if(j.kind==='tex')got[j.key]=await tl.loadAsync(url(j.e));
    else if(j.kind==='img')got[j.key]=await il.loadAsync(url(j.e));
    else{const r=await fetch(url(j.e));if(!r.ok)throw new Error(j.e.url+': HTTP '+r.status);got[j.key]=await r.json()}
    loaded+=j.e.bytes;onProgress(loaded,total,'download')}));
  onProgress(total,total,'prepare');
  await new Promise(r=>setTimeout(r,0));   // let the loading screen show the second phase before the decoding blocks the page
  const A={};let gpu=0;const files=[];
  for(const k of TEX_KEYS){const t=got[k],im=t.image;A[k]=t;gpu+=texBytes(im.naturalWidth||im.width,im.naturalHeight||im.height);files.push({key:k,url:set[k].url,bytes:set[k].bytes,width:im.naturalWidth||im.width,height:im.naturalHeight||im.height})}
  A.sky=decodeSky(got.skyM,got.skyE);gpu+=skyBytes(A.sky.image.width,A.sky.image.height);
  for(const[k,e]of[['skyM',sh.sky.m],['skyE',sh.sky.e]])files.push({key:k,url:e.url,bytes:e.bytes,width:A.sky.image.width,height:A.sky.image.height});
  A.hand=decodeHand(got.hand,sh.hand);files.push({key:'hand',url:sh.hand.url,bytes:sh.hand.bytes,width:0,height:0});
  A.info={texSet,files,gpuBytes:gpu};
  return A;
}
