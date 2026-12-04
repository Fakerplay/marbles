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
console.log(fail?`q_governor: ${fail} FAILED`:'q_governor: ALL PASS');process.exit(fail?1:0);
