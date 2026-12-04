// Headless check of the Auto governor's long-frame rule (final-QA defect D1). Run: node tools/qa/q_governor.mjs
import * as q from '../../src/quality.js';
let fail=0;const check=(name,ok,info='')=>{console.log((ok?'PASS ':'FAIL ')+name+(ok?'':' '+info));if(!ok)fail++};
const store={d:{},set(k,v){this.d[k]=v}};
q.initQuality({store,phone:false,search:''});
let now=0;const step=(n,ms)=>{for(let i=0;i<n;i++){now+=ms;q.governor.frame(ms/1000,now)}};
check('starts in Auto on the top rung',q.describe().mode==='auto'&&q.describe().rung===0,JSON.stringify(q.describe().label));
step(400,16.7);check('60 Hz frames do not step down',q.describe().rung===0);
for(let k=0;k<60;k++){step(7,600);step(1,16.7)}
check('hitches of seven long frames in a row are ignored',q.describe().rung===0&&q.governor.steps===0);
step(7,1300);check('seven frames of 1.3 s are not yet enough',q.describe().rung===0);
step(1,1300);check('the eighth in a row steps one rung down',q.describe().rung===1&&q.governor.steps===1&&store.d.qr===1,JSON.stringify(store.d));
const last=q.LADDER.length-1;step(400,1300);
check('a device stuck at 1.3 s a frame reaches the bottom rung and stops there',q.describe().rung===last&&q.governor.steps===last,String(q.describe().rung));
step(60,1300);check('nothing below the bottom rung',q.describe().rung===last);

// ---- round 2 (PLAN2 P6): the first seconds after loading, and what the stored rung is worth
// main.js feeds the governor only while a game is on screen and starts the first game of a page with governor.reset(GOV.loadWarmMs).
const fresh=(d={})=>{const st={d,set(k,v){this.d[k]=v}};q.initQuality({store:st,phone:false,search:''});q.governor.reset(q.GOV.loadWarmMs);now=0;return st};
check('GOV: 2.5 s warm-up after a reset, 6 s for the first game of a page',q.GOV.warmMs===2500&&q.GOV.loadWarmMs===6000,JSON.stringify(q.GOV));
// (a) the reference Mac's first seconds: 5 s of frames between 15 and 44 ms with three hitches (190, 250, 325 ms), then a steady 16.7 ms
{fresh();let s=12345,t=0,k=0;const R=()=>(s=(s*16807)%2147483647)/2147483647,hitch=[[1000,190],[2500,250],[4000,325]];
 while(t<5000){let ms=15+R()*29;if(k<3&&t>=hitch[k][0])ms=hitch[k++][1];step(1,ms);t+=ms}
 step(Math.round(20000/16.7),16.7);
 check('(a) 5 s of 15 to 44 ms frames with three hitches of 190 to 325 ms, then 16.7 ms: no step',q.describe().rung===0&&q.governor.steps===0&&k===3,`rung ${q.describe().rung}, steps ${q.governor.steps}, hitches played ${k}`)}
// (b) a device that really runs at 33 ms: the first step comes after the long warm-up and two windows
{fresh();let first=-1;for(let i=0;i<700&&first<0;i++){step(1,33);if(q.governor.steps===1)first=now}
 check('(b) steady 33 ms: the first step down comes between 6 and 13 s',first>=6000&&first<=13000,`first step at ${(first/1000).toFixed(2)} s`)}
// (c) steady 40 ms walks the whole ladder as before: every later step takes the 2.5 s warm-up and two windows
{const st=fresh(),at=[];let n=0;while(q.governor.steps<q.LADDER.length-1&&n++<4000){const b=q.governor.steps;step(1,40);if(q.governor.steps!==b)at.push(now)}
 const gaps=at.slice(1).map((t,i)=>t-at[i]),want=2500+40+180*40;
 check('(c) steady 40 ms: walks the whole ladder, first step after the 6 s warm-up, each later one 2.5 s plus two windows apart',at.length===q.LADDER.length-1&&q.describe().rung===q.LADDER.length-1&&Math.abs(at[0]-(6000+40+180*40))<=80&&gaps.every(g=>Math.abs(g-want)<=80)&&st.d.qr===q.LADDER.length-1&&st.d.qv===2,`steps at ${at.map(t=>(t/1000).toFixed(2))} s, stored ${JSON.stringify(st.d)}`)}
// a rung stored before this release is dropped once; one stored by this release is kept
{const st=fresh({q:'auto',qr:2});check('a stored Auto rung without qv:2 is ignored and cleared: Auto starts from the top',q.describe().rung===0&&st.d.qr===null&&st.d.qv===2,JSON.stringify(st.d));
 const s2=fresh({q:'auto',qr:2,qv:2});check('a rung stored with qv:2 is used',q.describe().rung===2&&s2.d.qr===2,JSON.stringify(s2.d));
 const s3=fresh({q:'medium'});check('a stored manual mode is untouched and nothing is written',q.describe().mode==='medium'&&JSON.stringify(s3.d)==='{"q":"medium"}',JSON.stringify(s3.d))}
console.log(fail?`q_governor: ${fail} FAILED`:'q_governor: ALL PASS');process.exit(fail?1:0);
