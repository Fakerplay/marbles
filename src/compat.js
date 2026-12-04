// Browser gate. main.js imports this module first, so it is evaluated before three.js and before any game code.
// It imports nothing. When WebGL 2 is missing it shows the failure card from head.html and then never finishes loading:
// a module that awaits forever keeps every module that depends on it from running, without throwing an error.
// (Browsers too old for ES modules never get here; the `nomodule` script in head.html shows the same card for them.)

// A throwaway canvas answers the question without touching the game's own canvas; its context is given back at once.
export function hasWebGL2(){
  try{
    const gl=document.createElement('canvas').getContext('webgl2');
    if(!gl)return false;
    const x=gl.getExtension('WEBGL_lose_context');if(x)x.loseContext();
    return true;
  }catch(_){return false}
}
// Replace the loading screen (and everything else on the page) with the failure card.
export function showFailure(){
  const l=document.getElementById('load');if(l)l.remove();
  document.body.classList.add('failed');
  const f=document.getElementById('fail');if(f)f.hidden=false;
}
// Awaited after showFailure(): nothing after it runs.
export const never=()=>new Promise(()=>{});

if(!hasWebGL2()){showFailure();await never()}
