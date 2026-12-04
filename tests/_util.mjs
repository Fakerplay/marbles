// shared helpers for the headless physics tests
import * as P from '../src/physics.js';
export {P};
export let fails=0;
export function ok(cond,msg){if(cond)console.log('  ok   '+msg);else{fails++;console.log('  FAIL '+msg)}}
export function done(name){console.log(fails?`${name}: ${fails} FAILED`:`${name}: all passed`);process.exit(fails?1:0)}
// run until at rest; returns game seconds taken (Infinity if it never settled within maxT)
export function run(bs,fps=60,maxT=30,each){const dt=1/fps;let t=0;while(P.moving(bs)){if(t>=maxT)return Infinity;P.stepFrame(bs,dt);t+=dt;if(each)each(t)}return t}
export function rng(seed){let s=seed>>>0||1;return()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296}}
// a rack like the game's: 13 marbles scattered in the inner 60% of the ring, no two closer than 3.4 radii
export function rack(rand){const ms=[];let g=0;while(ms.length<P.N&&g++<5000){const a=rand()*Math.PI*2,d=Math.sqrt(rand())*P.RING.r*.6,x=Math.cos(a)*d,y=Math.sin(a)*d;if(ms.every(m=>Math.hypot(m.x-x,m.y-y)>P.MR*3.4))ms.push(P.body(x,y,P.MR,'m'))}return ms}
export function resetHooks(){P.hooks.land=()=>{};P.hooks.hit=()=>{};P.hooks.inGrass=()=>false;P.hooks.wall=()=>{};P.hooks.rest=()=>{}}
