# Game time against real time (PLAN2 3.1, T1 to T4), on the virtual clock, for any build that exposes window.__d.
#   MARBLES_URL=http://localhost:8801/ python3 tools/qa/q_timing.py [--out FILE] [--report]
# The same rack (__rack(7)) and the same shot (nearest marble, full power) are played at several frame intervals. Before the shot a
# private copy of physics.js plays it one fixed step at a time and remembers the true state of every body after every step, so for each
# frame of the real game the tool knows exactly how many physics steps that frame ran (the state the game holds after the frame is looked
# up in that table). Nothing is taken from the game's own bookkeeping except its state name.
#   real time  = the sum of the frame intervals of every frame in which the shot was in motion, the frame of rest excluded
#   game time  = physics steps taken in those frames / 480
# --report prints the numbers and never fails (for recording what an old build does); without it every row of T1 to T4 is a check.
import argparse,statistics,sys,os
sys.path.insert(0,os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),'perf'))
from qa_common import *
from perf_common import HELPERS
H480=1/480
T1=[('120 Hz',1000/120),('60 Hz',1000/60),('30 Hz',1000/30),('24 Hz',1000/24),('15 Hz',1000/15),('144 Hz',1000/144)]
MAC=[25,33,42,33]            # the "Mac trace": the reference Mac on High before this round, with one 109 ms and one 300 ms frame mid-flight
MAC_LONG={12:109,30:300}     # index of the frame after launch -> its interval
TOOLS=r"""(()=>{
 const key=bs=>bs.map(b=>b._x+','+b._y+','+b._z).join(';');
 // the shot, one fixed step at a time, in a private copy of the physics: state after step k -> k
 window.__table=async li=>{const P=await import('./physics.js?replay='+Math.random());P.hooks.inGrass=__d.hooks.inGrass;let hard=0;P.hooks.hit=(a,b,vn)=>{hard=Math.max(hard,vn)};
   const ms=__d.marbles.filter(m=>!m.out).map(m=>P.body(m.x,m.y,P.MR,'m')),s=P.body(li.x,li.y,P.SR,'s'),bs=[...ms,s];
   P.launchShot(s,li.x,li.y,li.yaw,li.c);const M=new Map();let k=0;M.set(key(bs),0);
   while(P.moving(bs)&&k<480*14){P.stepFrame(bs,P.H);k++;const q=key(bs);if(!M.has(q))M.set(q,k)}
   let last=0;for(const v of M.values())last=Math.max(last,v);   // the last step that changed anything (the step after it only confirms rest)
   window.__T={M,steps:last,rest:bs.map(b=>[b.x,b.y]),hard};return{steps:last,hard,seconds:last/480}};
 window.__k=()=>{const k=__T.M.get(key([...__d.marbles.filter(m=>!m.out),__d.striker]));return k===undefined?-1:k};
 // play frames with the given intervals from now until the shot is over; one row per frame
 window.__trace=(cycle,long,max=4000)=>{const log=[],bodies=()=>[...__d.marbles.filter(m=>!m.out),__d.striker];let i=0,launched=-1,hard=0;
   const h=__d.hooks,o=h.hit;h.hit=function(a,b,vn){hard=Math.max(hard,vn);return o.apply(this,arguments)};
   try{for(let n=0;n<max;n++){const s0=__d.st.state;if(s0!=='snap'&&s0!=='moving'&&(launched>=0||n>120))break;
     let ms=cycle[n%cycle.length];if(launched>=0&&long&&long[n-launched]!==undefined)ms=long[n-launched];
     const t0=__d.st.shotT;__step(1,ms);const s1=__d.st.state;if(launched<0&&s1==='moving')launched=n+1;
     const k=__T.M.get(key(bodies()));
     log.push({ms,s0,s1,k:k===undefined?-1:k,shotT:__d.st.shotT,dShot:s0==='moving'?__d.st.shotT-t0:0,slow:__d.fx&&__d.fx.slowT!==undefined?__d.fx.slowT:null})}}
   finally{h.hit=o}
   return{log,hard,rest:bodies().map(b=>[b.x,b.y]),tableRest:__T.rest,tableSteps:__T.steps}};
 // wall time of one physics frame of a given length in the middle of a full-power shot (the real clock: call with the virtual one off)
 window.__physCost=async(li,dt,reps=30)=>{const P=await import('./physics.js?cost='+Math.random());P.hooks.inGrass=__d.hooks.inGrass;const out=[];let n=0,bodies=0;
   for(let r=0;r<reps;r++){const ms=__d.marbles.filter(m=>!m.out).map(m=>P.body(m.x,m.y,P.MR,'m')),s=P.body(li.x,li.y,P.SR,'s'),bs=[...ms,s];bodies=bs.length;
     P.launchShot(s,li.x,li.y,li.yaw,li.c);let f=0;while(P.moving(bs)&&f<200){const t0=performance.now();P.stepFrame(bs,dt);out.push(performance.now()-t0);f++}n+=f}
   out.sort((a,b)=>a-b);return{frames:out.length,bodies,medianMs:out[out.length>>1],p95Ms:out[Math.floor(out.length*.95)],maxMs:out[out.length-1],meanMs:out.reduce((a,b)=>a+b,0)/out.length}};
 return true})()"""
async def newgame(pg):
    await pg.keyboard.press('p');await pg.click('#newBtn');await step(pg,3)
async def one(pg,W,H,cycle,long=None):
    """New game, fixed rack, full-power shot at the nearest marble; frames from the release on follow `cycle` (ms)."""
    await newgame(pg);await wait_aim(pg);await ev(pg,"__rack(7)");await step(pg,2)
    yaw=await ev(pg,AIM%(0,0));await pull(pg,W,H,1);await ev(pg,"__d.yaw=%r;0"%yaw)
    li=await ev(pg,"({x:__d.aimO.x,y:__d.aimO.y,yaw:__d.yaw,c:__d.cock})");tb=await ev(pg,"__table(%s)"%json.dumps(li))
    await pg.mouse.up()
    r=await ev(pg,"__trace(%s,%s)"%(json.dumps(cycle),json.dumps({str(k):v for k,v in (long or {}).items()})))
    log=r['log'];mv=[f for f in log if f['s0']=='moving'];snap=[f for f in log if f['s0']=='snap']
    # steps per frame: the difference of the table index between consecutive frames
    prev=0;rows=[]
    for f in mv:
        n=(f['k']-prev) if f['k']>=0 else None;rows.append(dict(ms=f['ms'],steps=n,k=f['k'],dShot=f['dShot'],slow=f['slow'],rest=f['s1']!='moving'));prev=f['k'] if f['k']>=0 else prev
    body=[x for x in rows if not x['rest']]          # every frame of motion except the one in which the table came to rest
    # the frame of rest: the physics stops as soon as everything is asleep, so that frame legitimately runs fewer steps. The game then
    # leaves 'moving' one frame later or in the same frame; frames after rest have steps 0 and are not motion either.
    last=max((i for i,x in enumerate(rows) if x['steps']),default=-1);flight=rows[:last]   # frames strictly before the last frame that stepped
    real=sum(x['ms'] for x in flight)/1000;steps=sum(x['steps'] or 0 for x in flight)
    expect=sum(min(x['ms'],100) for x in flight)/1000
    worst=max((abs((x['steps'] or 0)-x['ms']/1000*480) for x in flight),default=0)
    worst_c=max((abs((x['steps'] or 0)-min(x['ms'],100)/1000*480) for x in flight),default=0)
    slowest=min(((x['steps'] or 0)/(x['ms']/1000*480) for x in flight),default=1)
    return dict(launch=li,yaw=yaw,table=tb,frames=len(flight),snapFrames=len(snap),snapMs=sum(f['ms'] for f in snap),real=real,game=steps/480,ratio=(steps/480)/real if real else 0,
        expectClamped=expect,offClampedFrames=(steps/480-expect)/(statistics.median([x['ms'] for x in flight])/1000) if flight else 0,
        worstStepError=worst,worstStepErrorClamped=worst_c,slowestFrameSpeed=slowest,lost=[x for x in rows if x['k']<0][:3],totalSteps=max((x['k'] for x in rows),default=-1),
        hard=r['hard'],rest=r['rest'],tableRest=r['tableRest'],tableSteps=r['tableSteps'],slowSeen=any((x['slow'] or 0)>0 for x in rows),rows=rows)
def dev(a,b):return max((max(abs(p[0]-q[0]),abs(p[1]-q[1])) for p,q in zip(a,b)),default=0) if len(a)==len(b) else float('inf')
async def main():
    ap=argparse.ArgumentParser();ap.add_argument('--out');ap.add_argument('--report',action='store_true');a=ap.parse_args()
    t=T();res={'tool':'tools/qa/q_timing.py','url':BASE,'runs':{}};W,H=1280,720
    def chk(name,ok,extra=''):
        if a.report:print('INFO '+name,extra,'' if ok else '   <-- outside the limit',flush=True)
        else:t.check(name,ok,extra)
    async with async_playwright() as p:
        for reduced in(False,True):
            pg=await open_page(p,W,H,reduced=reduced);await ev(pg,"try{localStorage.clear()}catch(e){}");await fast(pg);await ev(pg,"__d.post=false");await ev(pg,HELPERS);await ev(pg,TOOLS)
            await pg.mouse.click(5,5);await step(pg,30)
            tag=' (reduced motion)' if reduced else ''
            runs=[]
            for name,ms in(T1 if not reduced else T1[1:3]):
                r=await one(pg,W,H,[ms]);runs.append((name,r));res['runs'][name+tag]={k:v for k,v in r.items() if k!='rows'}
                chk(f'T1 {name}{tag}: game time / real time from launch to rest',abs(r['ratio']-1)<=.002,f"{r['ratio']:.4f}  ({r['game']:.3f} s of game in {r['real']:.3f} s, {r['frames']} frames, {r['totalSteps']} steps; snap {r['snapFrames']} frames {r['snapMs']:.0f} ms)")
                chk(f'T4 {name}{tag}: hard hit ({r["hard"]:.0f} mm/s): physics steps on every frame = interval x 480',r['hard']>380 and r['worstStepError']<=1.0001 and not r['lost'],f"worst error {r['worstStepError']:.2f} steps; slowest frame ran at {r['slowestFrameSpeed']:.2f} x real time; slow motion seen: {r['slowSeen']}")
            if not reduced:
                r=await one(pg,W,H,MAC,MAC_LONG);runs.append(('Mac trace',r));res['runs']['Mac trace']={k:v for k,v in r.items() if k!='rows'}
                chk('T2 Mac trace (25, 33, 42, 33 ms with one 109 ms and one 300 ms frame): game time = sum of min(interval, 100 ms) within one frame',abs(r['offClampedFrames'])<=1 and not r['lost'],
                    f"game {r['game']:.3f} s, sum of min(interval,100 ms) {r['expectClamped']:.3f} s, real {r['real']:.3f} s, ratio to real {r['ratio']:.4f}; off by {r['offClampedFrames']:.2f} frames; worst frame error against the clamped interval {r['worstStepErrorClamped']:.2f} steps")
            base=runs[0][1];d=max(dev(r['rest'],base['rest']) for _,r in runs);dt=max(dev(r['rest'],r['tableRest']) for _,r in runs);st={r['totalSteps'] for _,r in runs}
            chk(f'T3{tag}: rest positions identical across {len(runs)} traces and equal to the fixed-step replay; same number of physics steps',d<=1e-6 and dt<=1e-6 and len(st)==1 and st=={base['tableSteps']},f'largest difference between traces {d:.2e} mm, against the replay {dt:.2e} mm; steps {sorted(st)} (replay {base["tableSteps"]})')
            if not reduced:
                await ev(pg,"__virt(false)");c=await ev(pg,"__physCost(%s,.1)"%json.dumps(base['launch']));c16=await ev(pg,"__physCost(%s,1/60)"%json.dumps(base['launch']));await ev(pg,"__virt(true)")
                res['physCost100ms']=c;res['physCost16ms']=c16
                print(f"INFO physics cost of one 100 ms frame (48 steps, {c['bodies']} bodies), real clock, {c['frames']} frames: median {c['medianMs']:.2f} ms, p95 {c['p95Ms']:.2f} ms, max {c['maxMs']:.2f} ms; one 16.7 ms frame (8 steps): median {c16['medianMs']:.2f} ms, max {c16['maxMs']:.2f} ms",flush=True)
            msgs=quiet(pg.msgs);chk(f'no console errors{tag}',not msgs,str(msgs[:3]));await pg.b.close()
    if a.out:os.makedirs(os.path.dirname(os.path.abspath(a.out)),exist_ok=True);json.dump(res,open(a.out,'w'),indent=1)
    if a.report:print('q_timing: report only')
    else:print('q_timing: ALL PASS' if t.ok else f'q_timing: {t.f} FAILED')
    sys.exit(0 if (a.report or t.ok) else 1)
if __name__=='__main__':asyncio.run(main())
