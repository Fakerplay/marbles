# shared helpers for the integration QA scripts (virtual-clock harness from tools/ux)
import asyncio,sys,json,time,os
sys.path.insert(0,os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),'ux'))
from harness import *
SH=SHOTS
class T:
    def __init__(s):s.ok=True;s.n=0;s.f=0
    def check(s,name,cond,extra=''):
        s.n+=1
        if not cond:s.ok=False;s.f+=1
        print(('PASS ' if cond else 'FAIL ')+name,extra,flush=True)
async def ev(pg,js):return await pg.evaluate(js)
# everything that must hold on every frame of every state
INV=r"""(()=>{const st=__d.st.state,s=__d.striker,ms=__d.marbles,bad=[];
 const all=ms.concat(s?[s]:[]);
 for(const b of all){for(const k of['x','y','z','vx','vy','vz','wx','wy','wz'])if(!Number.isFinite(b[k]))bad.push('nan '+k);
   if(!b.quat||Math.abs(Math.hypot(...b.quat)-1)>1e-6)bad.push('quat');
   const p=b.mesh.position;if(!Number.isFinite(p.x+p.y+p.z))bad.push('mesh nan')}
 for(const b of ms){if(b.out)continue;
   if(b.z<b.r-.05)bad.push('sunk '+(b.z-b.r).toFixed(2));
   if(b.asleep&&Math.abs(b.z-b.r)>1e-6)bad.push('hover at rest '+(b.z-b.r).toFixed(2));
   if(Math.abs(b.mesh.position.y-b.z*.1)>1e-6)bad.push('mesh off body');
   const q=b.mesh.quaternion;if(Math.abs(q.x-b.quat[0])+Math.abs(q.y-b.quat[1])+Math.abs(q.z-b.quat[2])+Math.abs(q.w-b.quat[3])>1e-6)bad.push('mesh orientation')}
 if(st!=='moving'&&st!=='snap'){const L=ms.filter(m=>!m.out);for(let i=0;i<L.length;i++)for(let j=i+1;j<L.length;j++){const d=Math.hypot(L[i].x-L[j].x,L[i].y-L[j].y);if(d<L[i].r+L[j].r-.1)bad.push('overlap '+d.toFixed(2))}}
 const sc=__d.players.reduce((a,p)=>a+p.score-(p.bonus|0),0),out=ms.filter(m=>m.out).length;if(sc!==out)bad.push('score '+sc+' vs out '+out);   // a score is marbles held plus bonus points
 return{st,bad,shotT:__d.st.shotT,toast:document.getElementById('toast').classList.contains('show')?document.getElementById('toastT').textContent:'',sheet:__d.sheet,out,cur:__d.cur,timers:__d.timers}})()"""
def full_pull(H,y):return max(70,min(H*.3,H-y-24))
async def pull(pg,W,H,power,dx=0,y0=None,frames=3):
    y0=H*.3 if y0 is None else y0
    await pg.mouse.move(W/2,y0);await pg.mouse.down();await pg.mouse.move(W/2+dx,y0+full_pull(H,y0)*power+.01,steps=3);await step(pg,frames)
async def wait_aim(pg,maxf=1500):
    return await run_until(pg,"(__d.st.state==='aim'&&__d.handA>=1)||__d.sheet==='over'",maxf,10)
AIM=r"""(()=>{const s=__d.striker,L=__d.marbles.filter(m=>!m.out&&Math.hypot(m.x,m.y)<220);if(!L.length)return null;
 L.sort((a,b)=>Math.hypot(a.x-s.x,a.y-s.y)-Math.hypot(b.x-s.x,b.y-s.y));const t=L[Math.min(L.length-1,%d)];__d.yaw=Math.atan2(t.x-__d.aimO.x,t.y-__d.aimO.y)+(%f);return __d.yaw})()"""

# SwiftShader (software GL in this headless environment) logs a driver performance note whenever the page is read back for
# compositing. It comes from the GPU process, not from the game, and does not appear on real hardware. Everything else counts.
def quiet(msgs):return [m for m in msgs if 'GPU stall due to ReadPixels' not in m]
