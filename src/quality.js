// ================= QUALITY: graphics tiers, the Auto governor, and the one live settings object the renderer reads =================
// Nothing here touches the renderer, the scene or the game: this module only decides numbers. main.js applies them (applyQuality).
// Quality never changes the game itself: nothing in Q may feed the physics, the rack, the marble styles or any random number
// that game logic uses.

// One row per tier. main.js acts on every field (applyQuality).
export const TIERS=Object.freeze({
  low:   Object.freeze({pixelRatioCap:1,  post:false,shadowSize:1024,shadowSoft:false,grassBlades:2500,grassSegments:3,grassCastsShadow:false,glass:'envmap',      sphereSegments:Object.freeze([32,20]),skinSheen:false,anisotropy:2}),
  medium:Object.freeze({pixelRatioCap:1.5,post:false,shadowSize:2048,shadowSoft:true, grassBlades:5000,grassSegments:3,grassCastsShadow:false,glass:'refract',     sphereSegments:Object.freeze([40,28]),skinSheen:true, anisotropy:4}),
  high:  Object.freeze({pixelRatioCap:1.5,post:true, shadowSize:4096,shadowSoft:true, grassBlades:9000,grassSegments:5,grassCastsShadow:true, glass:'refract',     sphereSegments:Object.freeze([56,40]),skinSheen:true, anisotropy:16}),
});
// pixelRatioCap  the most device pixels per CSS pixel the scene is drawn at (High was 2 until round 2: on a dense screen that is 1.8 times
//                the pixels of 1.5 for a difference the eye barely finds, and it cost the reference Mac half its frame rate)
// post           depth of field, bloom, film grain and the multisampled HDR target (4 samples at pixel ratio 1 or less, 2 above)
// shadowSoft     soft shadow edges (off: one hard-edged sample)
// grassSegments  segments per grass blade (two triangles each)
// glass          'refract' = true refraction (one more scene pass, into a buffer of one pixel per CSS pixel and never larger than the
//                scene buffer: main.js, refractScale), 'envmap' = environment-mapped approximation with no extra pass
// sphereSegments marble sphere detail
// skinSheen      the hand's sheen layer
// anisotropy     16 means "the most the device offers": the renderer clamps it to its own maximum
// texSet         'full' or 'half', see texSetFor: fixed when the page loads, never changed afterwards
export const MODES=Object.freeze(['auto','low','medium','high']);
// What Auto steps down through when the device cannot keep up. It never steps up within a session.
export const LADDER=Object.freeze([
  Object.freeze({name:'high',tier:'high'}),
  Object.freeze({name:'high, no effects',tier:'high',over:Object.freeze({post:false})}),
  Object.freeze({name:'medium',tier:'medium'}),
  Object.freeze({name:'low',tier:'low'}),
  Object.freeze({name:'low, 0.75 ratio',tier:'low',over:Object.freeze({pixelRatioCap:.75})}),
]);
const RUNG_OF={high:0,medium:2,low:3};
// warmMs: frames ignored after any reset; loadWarmMs: the same for the first game of a page load, when the browser is still settling
export const GOV=Object.freeze({warmMs:2500,loadWarmMs:6000,window:90,slowMs:22,ignoreS:.5,windows:2});
const STORE_V=2;   // the stored Auto rung (qr) counts only when it was written by this version of the rules (qv)

// The live resolved settings. Mutated in place, so every reader always sees the current values.
export const Q={pixelRatioCap:1.5,post:true,shadowSize:4096,shadowSoft:true,grassBlades:9000,grassSegments:5,grassCastsShadow:true,glass:'refract',sphereSegments:[56,40],skinSheen:true,anisotropy:16,texSet:'full'};

let mode='auto',rung=0,phone=false,store=null,persist=true,forced=false;const subs=[];
const defaultRung=()=>phone?RUNG_OF.medium:RUNG_OF.high;
const texSetFor=tier=>tier==='low'?'half':tier==='medium'?(phone?'half':'full'):'full';
const same=(a,b)=>Array.isArray(a)?a.length===b.length&&a.every((v,i)=>v===b[i]):a===b;
function resolve(){   // write the current rung into Q; returns the keys that changed
  const r=LADDER[rung],t=Object.assign({},TIERS[r.tier],r.over),changed=[];
  for(const k in t){const v=Array.isArray(t[k])?t[k].slice():t[k];if(!same(Q[k],v)){Q[k]=v;changed.push(k)}}
  return changed;
}
function emit(changed){for(const f of subs)f(changed)}
function save(k,v){if(persist&&store)try{store.set(k,v)}catch(_){}}

// initQuality({store, phone, search}) -> Q
//   store   {d:{...}, set(key,value)}: the game's settings store (localStorage key marbles.v1); fields used: q (mode), qr (rung Auto reached),
//           qv (the version of the rules that wrote qr). A qr from an older version is dropped once: it was reached under a governor that
//           also counted the first seconds after loading, and under a costlier High
//   phone   true on a phone-class device (coarse pointer and short side under 820 px)
//   search  location.search; ?q=auto|low|medium|high forces a mode for this page load and is not stored
export function initQuality(o={}){
  store=o.store||null;phone=!!o.phone;const d=(store&&store.d)||{};
  let q=null;try{q=new URLSearchParams(o.search||'').get('q')}catch(_){}
  forced=MODES.includes(q);persist=!forced;
  mode=forced?q:MODES.includes(d.q)?d.q:'auto';
  const old=d.qv!==STORE_V;if(old&&d.qr!=null&&persist){save('qr',null);save('qv',STORE_V)}
  if(mode==='auto'){const s=forced||old?NaN:+d.qr;rung=Number.isInteger(s)&&s>defaultRung()&&s<LADDER.length?s:defaultRung()}else rung=RUNG_OF[mode];
  resolve();Q.texSet=texSetFor(LADDER[rung].tier);governor.steps=0;governor.reset();
  return Q;
}
// setMode(mode): the player's choice in the menu. Applies at once, is stored, and (for Auto) forgets the rung reached before.
export function setMode(m){
  if(!MODES.includes(m))return;
  persist=true;forced=false;mode=m;rung=m==='auto'?defaultRung():RUNG_OF[m];
  save('q',m);save('qr',null);save('qv',STORE_V);
  governor.reset();emit(resolve());
}
// onChange(fn): fn(changedKeys) after every mode change and every governor step (the list may be empty)
export function onChange(fn){subs.push(fn)}

// The governor watches frame intervals while the mode is Auto and main.js feeds it (only while a game is on screen: not on the start
// card, not under a sheet, not while paused). After a warm-up (and again whenever reset() is called: a sheet closed, tab shown
// again, tier just changed; reset(ms) sets how long that warm-up is) it fills windows of GOV.window frames, ignoring any frame longer than GOV.ignoreS; when the median of
// GOV.windows consecutive windows is above GOV.slowMs it steps one rung down the ladder. A median over 90 frames does not care
// about a timer that only ticks in whole milliseconds, a display running at 120 Hz simply never trips it, and since it only looks
// at the numbers it is given it behaves identically on a virtual clock.
// Frames longer than GOV.ignoreS are hitches when they come alone, but a device that only ever produces such frames (under two a
// second) would never fill a window: LONG_RUN of them in a row count as proof and step one rung down at once.
const LONG_RUN=8;
const win=new Float32Array(GOV.window),sorted=new Float32Array(GOV.window);
export const governor={steps:0,lastMedian:0,
  get active(){return mode==='auto'&&rung<LADDER.length-1},
  reset(ms=GOV.warmMs){this._t0=-1;this._n=0;this._slow=0;this._long=0;this._warm=ms},
  frame(raw,now){
    if(mode!=='auto'||rung>=LADDER.length-1)return;
    if(this._t0<0){this._t0=now;return}
    if(now-this._t0<this._warm||!(raw>0))return;
    if(raw>GOV.ignoreS){if(++this._long>=LONG_RUN){rung++;this.steps++;save('qr',rung);save('qv',STORE_V);this.reset();emit(resolve())}return}
    this._long=0;
    win[this._n++]=raw*1000;if(this._n<GOV.window)return;
    sorted.set(win);sorted.sort();this._n=0;this.lastMedian=(sorted[GOV.window/2-1]+sorted[GOV.window/2])/2;
    if(this.lastMedian<=GOV.slowMs){this._slow=0;return}
    if(++this._slow<GOV.windows)return;
    rung++;this.steps++;save('qr',rung);save('qv',STORE_V);this.reset();emit(resolve());
  }};
governor.reset();

// describe(): a plain object for the readout and the menu
export function describe(){
  const r=LADDER[rung],next=texSetFor(r.tier),cap=mode[0].toUpperCase()+mode.slice(1);
  return{mode,rung,rungName:r.name,tier:r.tier,label:mode==='auto'?'Auto · '+r.name:cap,steps:governor.steps,governor:governor.active,forced,phone,
    texSet:Q.texSet,texSetAfterReload:next,reloadNeeded:next!==Q.texSet,settings:Object.assign({},Q,{sphereSegments:Q.sphereSegments.slice()})};
}
