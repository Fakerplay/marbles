# Quality tiers, the Auto governor and the performance readout, on the virtual clock.
#   python3 tools/qa/q_quality.py [--shots DIR]     (--shots also saves pictures of the readout at the four sizes)
# Covers: every mode applies live and matches the tier table; ?q= and the stored choice; the governor's ladder, its thresholds and
# what switches it off; no GPU objects pile up over ten round trips through the modes; the game's outcome is identical in every tier
# and is not disturbed by switching tiers while paused or by the governor stepping down in mid-shot; the readout's three ways in,
# its placement at four screen sizes, its text rules and its report; the menu rows fit their card.
from qa_common import *
sys.path.insert(0,os.path.join(ROOT,'tools','perf'))
from perf_common import HELPERS
from q_text import AUDIT,problems
TABLE={'low':dict(pixelRatioCap=1,post=False,shadowSize=1024,shadowSoft=False,grassBlades=2500,grassSegments=3,grassCastsShadow=False,glass='envmap',sphereSegments=[32,20],skinSheen=False,anisotropy=2),
       'medium':dict(pixelRatioCap=1.5,post=False,shadowSize=2048,shadowSoft=True,grassBlades=5000,grassSegments=3,grassCastsShadow=False,glass='refract',sphereSegments=[40,28],skinSheen=True,anisotropy=4),
       'high':dict(pixelRatioCap=1.5,post=True,shadowSize=4096,shadowSoft=True,grassBlades=9000,grassSegments=5,grassCastsShadow=True,glass='refract',sphereSegments=[56,40],skinSheen=True,anisotropy=16)}
LADDER=[('high',{}),('high',{'post':False}),('medium',{}),('low',{}),('low',{'pixelRatioCap':.75})]
NAMES=['high','high, no effects','medium','low','low, 0.75 ratio']
def rung_q(i):d=dict(TABLE[LADDER[i][0]]);d.update(LADDER[i][1]);return d
def q_matches(q,want):return all(q.get(k)==v for k,v in want.items()) and set(q)-{'texSet'}==set(want)
LIVE="""(()=>{const r=__d.renderer,s=__d.sun.shadow,g=__d.grass,t=__d.assets?0:0;return{pr:r.getPixelRatio(),post:__d.postActive,composer:!!__d.composer,shadow:s.mapSize.x,grass:g.count,grassShadow:g.castShadow,
  shadowType:r.shadowMap.type,shadowAuto:r.shadowMap.autoUpdate,sphere:[__d.sphere.parameters.widthSegments,__d.sphere.parameters.heightSegments],grassSeg:g.geometry.parameters.heightSegments,
  skinSheen:!!__d.skin.isMeshPhysicalMaterial&&__d.skin.sheen>0,groundTris:(()=>{let n=-1;__d.scene.traverse(o=>{if(o.material===__d.ground)n=o.geometry.index.count/3});return n})(),
  shells:(()=>{let n=0,tr=0,env=0,geo=0,core=0;for(const b of [...__d.marbles,__d.striker])for(const c of b.mesh.children){const k=c.userData.k;if(k==='core'&&c.geometry===__d.sphere)core++;if(k!=='shell')continue;n++;if(c.material.transmission===1&&!c.material.transparent)tr++;if(c.material.userData.env&&c.material.transparent&&!c.material.transmission)env++;if(c.geometry===__d.sphere)geo++}return{n,tr,env,geo,core,bodies:__d.marbles.length+1,painted:[...__d.marbles,__d.striker].filter(b=>!(b.style&&b.style.clear)).length}})(),
  aniso:(()=>{let a=null;__d.scene.traverse(o=>{if(o.isMesh&&o.material&&o.material.normalMap&&o.material.aoMap)a=o.material.map.anisotropy});return a})(),maxAniso:r.capabilities.getMaxAnisotropy(),dpr:devicePixelRatio}})()"""
DESC="(()=>{const d=__d.q.describe();return d})()"
HIDE="__d.scene.visible=false;__d.post=false;0"   # hidden frames must not run the post-processing either: its full-screen passes are slow on software GL
STORED="JSON.parse(localStorage.getItem('marbles.v1')||'{}')"
OUTCOME="""(()=>{const all=[...__d.marbles,__d.striker];return JSON.stringify({p:all.map(b=>[b.x,b.y,b.z,b.out,b.quat.slice()]),q:__d.marbles.map(m=>m.out?null:m.mesh.quaternion.toArray().concat(m.mesh.position.toArray())),sc:__d.players.map(p=>p.score),cur:__d.cur})})()"""
STYLES="""(()=>{const out=[];for(const m of [...__d.marbles,__d.striker]){const s=m.style||{},c=m.mesh.children,core=c.find(o=>o.material&&o.material.map);let h=0;
  if(core){const im=core.material.map.image,d=im.getContext('2d').getImageData(0,0,im.width,im.height).data;for(let i=0;i<d.length;i+=7)h=(h*31+d[i])>>>0}
  out.push([(s.pal||[]).join(','),!!s.clear,c.length,h])}return JSON.stringify(out)})()"""
HUD_RECTS="""(()=>{const R=e=>{const r=e.getBoundingClientRect();return[r.left,r.top,r.right,r.bottom]},vis=e=>{const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>0&&r.height>0&&c.display!=='none'&&c.visibility!=='hidden'&&+c.opacity>0};
  const out={};for(const id of['p0','p1','toast','coach','pow','bar']){const e=document.getElementById(id);if(e&&vis(e))out[id]=R(e)}
  const d=document.getElementById('diag');return{diag:d&&!d.hidden?R(d):null,hud:out,vw:innerWidth,vh:innerHeight,
   btn:d?R(d.querySelector('button')):null,order:d?!!(d.compareDocumentPosition(document.getElementById('gauge'))&Node.DOCUMENT_POSITION_FOLLOWING)&&!!(d.compareDocumentPosition(document.getElementById('hud'))&Node.DOCUMENT_POSITION_FOLLOWING):false,
   z:d?getComputedStyle(d).zIndex:null,pe:d?getComputedStyle(d).pointerEvents:null,scroll:[document.documentElement.scrollWidth,document.documentElement.scrollHeight]}})()"""
def overlap(a,b):return a[0]<b[2]-.5 and b[0]<a[2]-.5 and a[1]<b[3]-.5 and b[1]<a[3]-.5
async def ready(pg,query='',dbg=True):
    await pg.goto('about:blank');await pg.goto(page_url(query,dbg));await pg.wait_for_function("window.__d&&__d.ready",timeout=180000);await ev(pg,"__virt(true)");await ev(pg,HELPERS);await ev(pg,HIDE)
async def menu_pick(pg,sel):
    if await ev(pg,"__d.sheet")!='menu':await pg.keyboard.press('p')
    await pg.click(sel);await step(pg,2)
async def scripted_shot(pg,W,H,pre=''):
    """the same shot every time: fixed virtual time, fixed rack, fixed aim a little off the ring's centre, 90% power"""
    await ev(pg,"__at(4e6);__rack(7)");await run_until(pg,"__d.st.state==='aim'&&__d.handA>=1",600,10)
    if pre:await ev(pg,pre)
    await ev(pg,"__d.yaw=Math.atan2(-__d.aimO.x,-__d.aimO.y)+.012;0");y0=H*.3
    await pg.mouse.move(W/2,y0);await pg.mouse.down();await pg.mouse.move(W/2,y0+full_pull(H,y0)*.9,steps=3);await step(pg,3)
    await ev(pg,"__d.yaw=Math.atan2(-__d.aimO.x,-__d.aimO.y)+.012;0");await step(pg,1);li=await ev(pg,"({yaw:__d.yaw,c:__d.cock})");await pg.mouse.up()
    return li
async def finish(pg,ms=1000/60):
    n=0
    while n<3000:
        await ev(pg,f"__step(20,{ms})");n+=20
        if await ev(pg,"__d.st.state!=='snap'&&__d.st.state!=='moving'"):break
    await ev(pg,f"__step(30,{ms})");return n
async def main():
    t=T();shots=sys.argv[sys.argv.index('--shots')+1] if '--shots' in sys.argv else None;allmsgs=[]
    def done(pg):allmsgs.extend(quiet(pg.msgs))
    async with async_playwright() as p:
        # ============ 1. every mode applies live; Q matches the table; the readout reflects it (640x360 at device pixel ratio 2)
        W,H=640,360
        pg=await open_page(p,W,H,dpr=2);await ev(pg,HELPERS);await ev(pg,"try{localStorage.clear()}catch(e){}");await ev(pg,HIDE);await ev(pg,"__d.diag.open()");await step(pg,400)   # hands in, camera at rest
        d=await ev(pg,DESC);t.check('a desktop-class device starts in Auto on the High rung, texture set full',d['mode']=='auto' and d['rung']==0 and d['texSet']=='full' and d['label']=='Auto · high' and q_matches(d['settings'],TABLE['high']),str(d))
        tiers=await ev(pg,"JSON.parse(JSON.stringify(__d.q.TIERS))");t.check('the frozen tier table holds exactly the specified fields and values',tiers==TABLE and await ev(pg,"Object.isFrozen(__d.q.TIERS)&&Object.isFrozen(__d.q.TIERS.low)"),str(tiers))
        progs={}
        for m in('low','medium','high','auto'):
            await ev(pg,f"__d.q.setMode('{m}')");await step(pg,2);f=await ev(pg,"__frame1(true)");d=await ev(pg,DESC);lv=await ev(pg,LIVE);s=f['diag'];want=TABLE['high' if m=='auto' else m]
            panel=await ev(pg,"__d.diag.close();__d.diag.open();document.getElementById('diag').innerText");await ev(pg,HIDE);progs[m]=f['programs']
            okq=q_matches(d['settings'],want) and d['mode']==m
            oklive=abs(lv['pr']-min(2,want['pixelRatioCap']))<1e-9 and lv['post']==want['post'] and lv['composer']==want['post'] and lv['shadow']==want['shadowSize'] and want['grassBlades']<=lv['grass']<want['grassBlades']+16 and lv['grassShadow']==want['grassCastsShadow'] and lv['aniso']==min(want['anisotropy'],lv['maxAniso'])
            f['passes'].pop('fullscreen',None)
            okread=s['label']==d['label'] and s['buffer']==[round(W*lv['pr']),round(H*lv['pr'])] and s['shadowMapSize']==want['shadowSize'] and (s['passes']['depth']==1)==want['post'] and s['passes']==f['passes'] and s['calls']==f['calls'] and s['triangles']==f['triangles'] and s['texSet']=='full'
            okpanel=d['label'] in panel and ('%d × %d'%(s['buffer'][0],s['buffer'][1])) in panel and str(want['shadowSize']) in panel
            t.check(f'{m}: Q holds the tier values',okq,str(d['settings']))
            t.check(f'{m}: applied live to the renderer (pixel ratio, post-processing, shadow map, grass, filtering)',oklive,str(lv))
            t.check(f'{m}: the readout reports what the instrumented frame did (passes, draw calls, triangles, buffer, shadow map)',okread,f"readout {s['passes']} {s['calls']} {s['triangles']} {s['buffer']} {s['shadowMapSize']} | probe {f['passes']} {f['calls']} {f['triangles']}")
            t.check(f'{m}: the panel shows the mode, resolution and shadow map',okpanel,panel.replace('\n',' | ')[:260])
            # wave 2: what each tier really renders
            sh=lv['shells'];env=want['glass']=='envmap';bw,bh=s['buffer'];k=0 if env else min(1,1/s['pixelRatio'])   # round 2: the refraction buffer holds one pixel per CSS pixel and is never larger than the scene buffer
            okdetail=lv['shadowType']==(2 if want['shadowSoft'] else 0) and lv['shadowAuto']==False and lv['sphere']==want['sphereSegments'] and lv['grassSeg']==want['grassSegments'] and lv['skinSheen']==want['skinSheen'] and 0<lv['groundTris']<=2000
            N=sh['bodies'];okglass=N>=14 and sh['n']==N and sh['geo']==N and sh['core']==sh['painted'] and (sh['env']==N and sh['tr']==0 if env else sh['tr']==N and sh['env']==0) and s['glass']==want['glass'] and f['passes']['refraction']==(0 if env else 1) and s['refractionBuffer']==(None if env else [int(bw*k),int(bh*k)])
            t.check(f'{m}: shadow filter, sphere and grass-blade detail, skin and the coarse ground are those of the tier',okdetail,str({x:lv[x] for x in('shadowType','shadowAuto','sphere','grassSeg','skinSheen','groundTris')}))
            t.check(f'{m}: every marble wears the glass of the tier, and the refraction pass and its buffer size match it ({want["glass"]})',okglass,f"{sh} readout glass {s['glass']} buffer {s['refractionBuffer']} of {s['buffer']} refraction passes {f['passes']['refraction']}")
            f2=await ev(pg,"__frame1(true)");f2['passes'].pop('fullscreen',None);idle=1+(0 if env else 1)+(1 if want['post'] else 0)
            t.check(f'{m}: the next frame, with nothing moving, skips the shadow pass ({idle} scene passes) and the readout says so',f2['passes']['shadow']==0 and f2['scenePasses']==idle and f2['diag']['shadowDrawn']==False and f['diag']['shadowDrawn']==True and f2['diag']['passes']==f2['passes'],f"drawn frame {f['passes']}, idle frame {f2['passes']}")
            await ev(pg,HIDE);n=await ev(pg,"(()=>{const sm=__d.renderer.shadowMap;let n=0;for(let i=0;i<160;i++){sm.needsUpdate=false;__step(1);if(sm.needsUpdate)n++}return n})()")
            t.check(f'{m}: no shadow update is asked for across 160 idle frames (a full cycle of the idle finger motion)',n==0,f'{n} requests')
            if env:
                g=f['diag']['gpu'];t.check(f'{m}: no refraction pass and no render target besides the shadow map',f['passes']['refraction']==0 and g['buffers']==0 and g['targetBytes']==0 and g['shadowBytes']==want['shadowSize']**2*8,str({x:g[x] for x in('buffers','targetBytes','shadowBytes','targets')}))
            print(f"   {m}: {f['calls']} draw calls, {f['triangles']} triangles, passes {f['passes']}, {f['programs']} shader programs, estimated {s['gpuBytes']/2**20:.0f} MB",flush=True)
        # the note about textures: Low wants the half set, the page has the full one
        await menu_pick(pg,'#gfxSeg button[data-v="low"]')
        n=await ev(pg,"({hidden:document.getElementById('gfxNote').hidden,text:document.getElementById('gfxNote').innerText.replace(/\\s+/g,' '),mode:__d.q.describe().mode,tex:__d.q.Q.texSet,pressed:[...document.querySelectorAll('#gfxSeg button')].filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.dataset.v)})")
        t.check('menu: picking Low applies at once, keeps the loaded texture set and shows the reload note',n['hidden']==False and n['text']=='Texture detail changes after a reload Reload now' and n['mode']=='low' and n['tex']=='full' and n['pressed']==['low'],str(n))
        await menu_pick(pg,'#gfxSeg button[data-v="medium"]');n2=await ev(pg,"document.getElementById('gfxNote').hidden")
        t.check('menu: Medium on a desktop uses the full set, so the note goes away',n2==True)
        # ============ 2. the stored choice, ?q=, Reload now
        await menu_pick(pg,'#gfxSeg button[data-v="low"]');st=await ev(pg,STORED);await pg.keyboard.press('Escape')
        t.check('the choice is stored under marbles.v1, field q',st.get('q')=='low',str(st))
        await ready(pg);d=await ev(pg,DESC);lv=await ev(pg,LIVE)
        t.check('after a reload the stored Low is in force and the half texture set was loaded',d['mode']=='low' and q_matches(d['settings'],TABLE['low']) and d['texSet']=='half' and lv['shadow']==1024 and not lv['composer'] and await ev(pg,"__d.assets.texSet")=='half',str(d))
        await ready(pg,'?q=high');d=await ev(pg,DESC);st=await ev(pg,STORED)
        t.check('?q=high overrides the stored choice for this load and stores nothing',d['mode']=='high' and d['forced'] and d['texSet']=='full' and q_matches(d['settings'],TABLE['high']) and st.get('q')=='low',f"{d['mode']} stored {st}")
        await ready(pg,'?q=medium');d=await ev(pg,DESC);t.check('?q=medium',d['mode']=='medium' and q_matches(d['settings'],TABLE['medium']) and d['texSet']=='full')
        await ready(pg,'?q=auto');d=await ev(pg,DESC);t.check('?q=auto starts from the device default',d['mode']=='auto' and d['rung']==0 and (await ev(pg,STORED)).get('q')=='low')
        await ready(pg,'?q=bogus');d=await ev(pg,DESC);t.check('an unknown ?q= value is ignored (the stored choice applies)',d['mode']=='low' and not d['forced'])
        # from the stored Low (half set) pick High: note, then Reload now
        await menu_pick(pg,'#gfxSeg button[data-v="high"]');n=await ev(pg,"({hidden:document.getElementById('gfxNote').hidden,post:!!__d.composer,tex:__d.q.Q.texSet})")
        t.check('High picked on a page that loaded the half set: everything else applies at once, the note offers a reload',n['hidden']==False and n['post'] and n['tex']=='half',str(n))
        async with pg.expect_navigation(timeout=180000):await pg.click('#gfxReload')
        await pg.wait_for_function("window.__d&&__d.ready",timeout=180000);await ev(pg,"__virt(true)");await ev(pg,HELPERS);await ev(pg,HIDE)
        d=await ev(pg,DESC);t.check('Reload now: the page comes back in High with the full set and no note',d['mode']=='high' and d['texSet']=='full' and not d['reloadNeeded'] and await ev(pg,"document.getElementById('gfxNote').hidden"),str(d))
        done(pg);await pg.b.close()

        # ============ 3. the governor
        W,H=640,360
        pg=await open_page(p,W,H);await ev(pg,HELPERS);await ev(pg,"try{localStorage.clear()}catch(e){}");await ev(pg,HIDE);await ev(pg,"__d.q.setMode('auto')")
        G="(()=>{const d=__d.q.describe();return{rung:d.rung,name:d.rungName,steps:d.steps,gov:d.governor,label:d.label,q:d.settings}})()"
        for ms,name in((1000/60,'16.7 ms (60 Hz)'),(1000/120,'8.3 ms (120 Hz)'),(22,'exactly 22 ms')):
            await ev(pg,f"__step(1500,{ms})");g=await ev(pg,G);t.check(f'governor: 1500 frames at {name} do not step down',g['rung']==0 and g['steps']==0,str(g['label']))
        await ev(pg,"for(let i=0;i<1500;i++)__step(1,i%3?17:16)");g=await ev(pg,G);t.check('governor: a 60 Hz display seen through a timer that only ticks in whole milliseconds does not step down',g['rung']==0)
        await ev(pg,"for(let i=0;i<1500;i++)__step(1,i%10?16.7:120)");g=await ev(pg,G);t.check('governor: one long frame in ten does not step down (median, not mean)',g['rung']==0)
        # rule changed after final QA (defect D1: a device under two frames a second stayed on High for good): a hitch of up to seven
        # frames longer than half a second is still ignored; eight in a row step one rung down (covered by tools/qa/q_governor.mjs)
        await ev(pg,"for(let k=0;k<60;k++){__step(7,600);__step(1,16.7)}");g=await ev(pg,G);t.check('governor: hitches of up to seven frames longer than half a second are ignored',g['rung']==0)
        seen=[];frames=[];await ev(pg,"__d.q.governor.reset()")
        for i in range(1,5):
            n=0
            while n<400 and (await ev(pg,G))['rung']<i:await ev(pg,"__step(1,40)");n+=1
            g=await ev(pg,G);seen.append(g);frames.append(n)
        t.check('governor: at 40 ms a frame it walks the ladder High, High without effects, Medium, Low, Low at 0.75 ratio',[g['rung'] for g in seen]==[1,2,3,4] and [g['name'] for g in seen]==NAMES[1:] and all(q_matches(g['q'],rung_q(g['rung'])) for g in seen) and seen[-1]['steps']==4,str([(g['label'],g['q']['post'],g['q']['pixelRatioCap'],g['q']['shadowSize']) for g in seen]))
        warm=round(2500/40)+1+180
        t.check('governor: each step takes the 2.5 s warm-up plus two windows of 90 frames',all(abs(n-warm)<=2 for n in frames),f'{frames} frames per step, expected about {warm}')
        lv=await ev(pg,LIVE);t.check('governor: the bottom rung renders at 0.75 pixel ratio and is applied to the renderer',abs(lv['pr']-.75)<1e-9 and lv['shadow']==1024 and not lv['composer'],str(lv))
        await ev(pg,"__step(800,40)");g=await ev(pg,G);t.check('governor: nothing below the bottom rung, and it never steps back up',g['rung']==4 and g['steps']==4 and not g['gov'])
        await ev(pg,"__step(800,8)");g=await ev(pg,G);t.check('   even when frames turn fast again',g['rung']==4)
        st=await ev(pg,STORED);t.check('governor: the rung reached is stored (field qr)',st.get('qr')==4 and st.get('q')=='auto',str(st))
        await ready(pg);g=await ev(pg,G);t.check('next load in Auto starts on the stored rung',g['rung']==4 and g['label']=='Auto · low, 0.75 ratio' and g['steps']==0,str(g['label']))
        await menu_pick(pg,'#gfxSeg button[data-v="auto"]');await pg.keyboard.press('Escape');g=await ev(pg,G);st=await ev(pg,STORED)
        t.check('choosing Auto again clears the stored rung and starts from the device default',g['rung']==0 and st.get('qr') is None and g['gov'],str(st))
        # a manual mode switches it off
        await ev(pg,"__d.q.setMode('high');__step(800,40)");g=await ev(pg,G);t.check('governor: a manual mode switches it off (800 frames at 40 ms in High)',g['rung']==0 and g['steps']==0 and not g['gov'] and g['label']=='High',str(g['label']))
        # the warm-up starts again when the tab comes back
        await ev(pg,"__d.q.setMode('auto');__step(160,40)")
        await ev(pg,"Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'))")
        await ev(pg,"__step(200,40)");a=(await ev(pg,G))['rung'];await ev(pg,"__step(60,40)");b=(await ev(pg,G))['rung']
        t.check('governor: when the tab becomes visible again the warm-up and both windows start over',a==0 and b==1,f'rung {a} after 160+200 frames around a hidden tab, {b} after 60 more')
        done(pg);await pg.b.close()

        # ============ 4. the game's outcome is identical in every tier
        W,H=640,360;ref=None;sty=None;res={}
        for m,kw in(('high',{}),('medium',{}),('low',{}),('auto',{}),('phone high',dict(touch=True)),('phone auto',dict(touch=True))):
            pg=await open_page(p,*((390,844) if 'phone' in m else (W,H)),query='?q='+m.split()[-1],**kw);await ev(pg,HELPERS);await ev(pg,HIDE)
            vw,vh=(390,844) if 'phone' in m else (W,H);d=await ev(pg,DESC)
            li=await scripted_shot(pg,vw,vh);await finish(pg);o=await ev(pg,OUTCOME);s=await ev(pg,STYLES);res[m]=(o,s,li,d['label'])
            if ref is None:ref,sty=o,s
            if m=='phone high':pref=o
            done(pg);await pg.b.close()
        outs=json.loads(ref);moved=sum(1 for b in outs['p'][:-1] if b[3]) 
        t.check('the scripted shot is a real one (marbles knocked out, shooter far from the line)',moved>=1 and abs(outs['p'][-1][1]-780)>100,f"{moved} out, shooter at {outs['p'][-1][:2]}")
        t.check('identical launch in every tier (the phone-sized screen has its own pull length, so it is compared with itself)',len(set(json.dumps(r[2]) for k,r in res.items() if 'phone' not in k))==1 and res['phone high'][2]==res['phone auto'][2],str({k:v[2] for k,v in res.items()}))
        t.check('a phone starts in Auto on the Medium rung with the half texture set',res['phone auto'][3]=='Auto · medium',res['phone auto'][3])
        for m,(o,s,li,label) in res.items():
            t.check(f'{m} ({label}): positions, heights, orientations, captures, scores and whose turn it is after the shot are bit-for-bit those of High',o==(pref if 'phone' in m else ref))
            t.check(f'{m}: marble styles and painted patterns are identical to High on a desktop',s==sty,s[:120] if s!=sty else '')
        # ============ 5. switching tiers while a shot is paused, and the governor stepping down in mid-shot, do not disturb it
        pg=await open_page(p,W,H,query='?q=high');await ev(pg,HELPERS);await ev(pg,HIDE)
        await scripted_shot(pg,W,H);await run_until(pg,"__d.st.state==='moving'",60,1);await step(pg,25);await pg.keyboard.press('p')
        a=await ev(pg,OUTCOME);ta=await ev(pg,"__d.st.shotT")
        for m in('low','medium','auto','high','low'):await pg.click(f'#gfxSeg button[data-v="{m}"]');await step(pg,20)
        b=await ev(pg,OUTCOME);tb=await ev(pg,"__d.st.shotT");lv=await ev(pg,LIVE)
        t.check('paused mid-shot: five mode changes move nothing and the shot clock holds, yet each applies',a==b and ta==tb and lv['shadow']==1024 and await ev(pg,"__d.paused"),f'shot clock {ta:.3f} -> {tb:.3f}')
        await pg.keyboard.press('Escape');await finish(pg);o=await ev(pg,OUTCOME)
        t.check('   and the shot then ends exactly as the undisturbed one',o==ref)
        done(pg);await pg.b.close()
        # wave 2: shadows follow a shot frame by frame, and changing tier while the marbles are rolling changes nothing about where they stop
        pg=await open_page(p,W,H,query='?q=high');await ev(pg,HELPERS);await ev(pg,HIDE)
        await scripted_shot(pg,W,H);await run_until(pg,"__d.st.state==='moving'",60,1)
        n=await ev(pg,"(()=>{const sm=__d.renderer.shadowMap;let n=0;for(let i=0;i<20;i++){sm.needsUpdate=false;__step(1);if(sm.needsUpdate)n++}return n})()")
        fr=await ev(pg,"__frame1(false)");await ev(pg,HIDE)
        t.check('during a shot the shadow map is redrawn on every frame',n==20 and fr['passes']['shadow']==1 and fr['state']=='moving',f"{n} of 20 frames asked for it; visible frame passes {fr['passes']}")
        seen=[]
        for m in('low','medium','high','low','auto'):await ev(pg,f"__d.q.setMode('{m}')");await step(pg,6);seen.append(await ev(pg,"__d.st.state"))
        await finish(pg);o=await ev(pg,OUTCOME)
        t.check('five tier changes while the marbles are rolling: the shot ends exactly as the undisturbed one',o==ref and seen[0]=='moving',str(seen))
        done(pg);await pg.b.close()
        outc={}
        for m in('auto','high'):
            pg=await open_page(p,W,H,query='?q='+m);await ev(pg,HELPERS);await ev(pg,HIDE)
            await scripted_shot(pg,W,H,pre="__d.q.governor.reset();__step(205,40)");r0=(await ev(pg,DESC))['rung'];await ev(pg,"__step(1,40)")   # in Auto the first step down is now due about 30 frames into the shot
            n=0;rungs=set()
            while n<3000:
                await ev(pg,"__step(5,40)");n+=5
                if await ev(pg,"__d.st.state!=='snap'&&__d.st.state!=='moving'"):break
                rungs.add((await ev(pg,DESC))['rung'])
            await ev(pg,"__step(30,40)");outc[m]=(await ev(pg,OUTCOME),sorted(rungs),r0,n);done(pg);await pg.b.close()
        t.check('at 40 ms a frame the governor steps down while the marbles are moving',outc['auto'][2]==0 and outc['auto'][1]==[0,1] and outc['high'][1]==[0],f"rung at launch {outc['auto'][2]}, rungs seen while moving {outc['auto'][1]}, {outc['auto'][3]} frames")
        t.check('   and the shot ends exactly as the same shot in fixed High at the same frame rate',outc['auto'][0]==outc['high'][0])

        # ============ 6. ten round trips through the modes pile nothing up on the GPU
        pg=await open_page(p,320,180);await ev(pg,HELPERS);await ev(pg,"try{localStorage.clear()}catch(e){}");await ev(pg,HIDE);await step(pg,400)   # hands in and aim dots showing before the first trip, so every trip draws the same things
        MEM="(()=>{const i=__d.renderer.info;return[i.memory.geometries,i.memory.textures,i.programs.length]})()";mem=[]
        for k in range(10):
            for m in('low','medium','high','auto'):await ev(pg,f"__d.scene.visible=false;__d.post=false;__d.q.setMode('{m}');__step(2);__frame1(true);0")
            mem.append(await ev(pg,MEM))
        t.check('ten round trips through all modes: geometries, textures and shader programs no higher than after the first',all(mem[9][i]<=mem[0][i] for i in range(3)),f'after trip 1 {mem[0]}, after trip 10 {mem[9]} (geometries, textures, programs)')
        print('   shader programs with each mode active, after a rendered frame:',progs)
        done(pg);await pg.b.close()

        # ============ 7. the readout: three ways in, placement at four sizes, text rules, the report, the menu rows
        pg=await open_page(p,640,360,query='?stats=1');await ev(pg,HIDE);await step(pg,20)
        a=await ev(pg,"({open:__d.diag.isOpen,vis:!document.getElementById('diag').hidden,stored:JSON.parse(localStorage.getItem('marbles.v1')||'{}').stats})")
        t.check('?stats=1 opens the readout for this load without storing it',a['open'] and a['vis'] and not a['stored'],str(a))
        await pg.keyboard.press('f');b1=await ev(pg,"__d.diag.isOpen");await pg.keyboard.press('F');b2=await ev(pg,"__d.diag.isOpen")
        t.check('the F key closes and opens it',b1==False and b2==True)
        await pg.keyboard.press('f');await menu_pick(pg,'#statSeg button[data-v="1"]');c=await ev(pg,"({open:__d.diag.isOpen,stored:JSON.parse(localStorage.getItem('marbles.v1')||'{}').stats,pressed:[...document.querySelectorAll('#statSeg button')].filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.dataset.v)})")
        t.check('the menu switch opens it and stores the choice',c['open'] and c['stored']==1 and c['pressed']==['1'],str(c))
        await ready(pg);e=await ev(pg,"__d.diag.isOpen");t.check('   and it is open again after a reload',e)
        await menu_pick(pg,'#statSeg button[data-v="0"]');e=await ev(pg,"({open:__d.diag.isOpen,stored:JSON.parse(localStorage.getItem('marbles.v1')||'{}').stats})");t.check('   Off closes it and stores that',not e['open'] and e['stored']==0,str(e))
        done(pg);await pg.b.close()
        for W,H,touch in((390,844,True),(844,390,True),(1280,720,False),(2560,1440,False)):
            pg=await open_page(p,W,H,touch=touch,query='?stats=1');await ev(pg,"try{localStorage.clear()}catch(e){}");await ev(pg,HIDE);await step(pg,120)
            await pg.wait_for_timeout(300)   # web fonts
            # The game's own first toast ("Knock every marble out of the ring") ends on a 2 s timer of its own. If it is still up when
            # this check shows its toast, that timer removes the check's toast before the rectangles are read (seen on the release
            # build at the two phone sizes). Let the game's toast end first; the timer may run on the virtual or on the real clock.
            for _ in range(40):
                if await ev(pg,"!document.getElementById('toast').classList.contains('show')"):break
                await step(pg,10);await pg.wait_for_timeout(100)
            # the fullest HUD: both trays full, the longest toast and prompt, the keyboard power bar
            await ev(pg,"""(()=>{for(const[i,n]of[[0,7],[1,6]]){const tr=document.querySelector('#p'+i+' .tray');for(let k=0;k<n;k++)tr.appendChild(document.createElement('i'))}
              document.getElementById('toastT').textContent='+3, but your shooter stopped in the ring';document.getElementById('toast').classList.add('show');
              document.getElementById('coachT').textContent='Let go to cancel, or pull down again';document.getElementById('coach').classList.add('show')})()""")
            await pg.keyboard.down('Space');await step(pg,20);await pg.wait_for_timeout(500);r=await ev(pg,HUD_RECTS);d=r['diag'];await pg.keyboard.press('Escape');await pg.keyboard.up('Space');await step(pg,3)
            inside=d and d[0]>=0 and d[1]>=0 and d[2]<=r['vw'] and d[3]<=r['vh']
            hits=[k for k,v in r['hud'].items() if d and overlap(d,v)]
            t.check(f'{W}x{H}: the readout is inside the screen',bool(inside),str(d))
            t.check(f'{W}x{H}: it overlaps no HUD element (score chips with full trays, toast, prompt, power bar, buttons)',d is not None and not hits and set(r['hud'])>={'p0','p1','toast','coach','pow','bar'},f"overlaps {hits}; seen {sorted(r['hud'])}")
            t.check(f'{W}x{H}: the pull gauge and the HUD are drawn above it, it takes no pointer events and the page does not scroll',r['order'] and r['z']=='auto' and r['pe']=='none' and r['scroll']==[W,H],str({k:r[k] for k in('order','z','pe','scroll')}))
            # a pull that starts on top of the readout still works, and the gauge shows
            await run_until(pg,"__d.st.state==='aim'&&__d.handA>=1",300,10);x,y=(d[0]+d[2])/2,d[1]+20
            await pg.mouse.move(x,y);await pg.mouse.down();await pg.mouse.move(x,y+60,steps=2);await step(pg,2)
            g=await ev(pg,"({cock:__d.cock,gauge:document.getElementById('gauge').classList.contains('show')})");await pg.keyboard.press('Escape');await pg.mouse.up();await step(pg,2)
            t.check(f'{W}x{H}: a pull started on top of the readout goes through to the game',g['cock']>.1 and g['gauge'],str(g))
            rows=await ev(pg,AUDIT);rows=[x for x in rows if x['vis']];mine=await ev(pg,"[...document.querySelectorAll('#diag *')].map(e=>e.textContent.trim()).filter(Boolean)")
            P=problems([x for x in rows if x['s'] in mine]);n=len(P['vis'])
            t.check(f'{W}x{H}: readout text is Inter 400 or 500, at least 12 px, sentence case, no emoji, nothing clipped ({n} text nodes)',n>=24 and not(P['fam'] or P['wt'] or P['small'] or P['clip'] or P['em'] or P['case']),str({k:[(x['s'] if isinstance(x,dict) else x) for x in v[:3]] for k,v in P.items() if k!='vis' and v}))
            tn=await ev(pg,"getComputedStyle(document.querySelector('#diag b')).fontVariantNumeric");t.check(f'{W}x{H}: tabular numerals',tn=='tabular-nums',tn)
            # the menu rows fit their card
            await pg.keyboard.press('p');await pg.click('#gfxSeg button[data-v="low"]');await pg.click('#gfxSeg button[data-v="high"]');await step(pg,2)
            for m in('low','high'):
                await pg.click(f'#gfxSeg button[data-v="{m}"]');await step(pg,2)
                if not await ev(pg,"document.getElementById('gfxNote').hidden"):break
            mr=await ev(pg,"""(()=>{const c=document.querySelector('#menu .card').getBoundingClientRect(),sh=document.getElementById('menu'),bad=[];
              for(const e of document.querySelectorAll('#menu .card *')){const r=e.getBoundingClientRect();if(!r.width||e.closest('[hidden]'))continue;if(r.left<c.left-.5||r.right>c.right+.5||r.top<c.top-.5||r.bottom>c.bottom+.5)bad.push(e.id||e.textContent.slice(0,20))}
              const segs=[...document.querySelectorAll('#menu .seg')].map(s=>[...s.children].every(b=>b.getBoundingClientRect().top===s.children[0].getBoundingClientRect().top));
              return{card:[c.left,c.top,c.right,c.bottom],bad,segs,note:!document.getElementById('gfxNote').hidden,sheet:[sh.scrollHeight,sh.clientHeight,sh.scrollWidth,sh.clientWidth],doc:[document.documentElement.scrollWidth,document.documentElement.scrollHeight],vw:innerWidth,vh:innerHeight}})()""")
            c=mr['card'];fits=c[0]>=0 and c[1]>=0 and c[2]<=mr['vw'] and c[3]<=mr['vh'] and not mr['bad'] and all(mr['segs']) and mr['sheet'][0]<=mr['sheet'][1] and mr['sheet'][2]<=mr['sheet'][3] and mr['doc']==[W,H]
            t.check(f'{W}x{H}: the menu with the graphics rows and the reload note fits its card and the screen without scrolling',fits and mr['note'],str(mr))
            if shots:
                os.makedirs(shots,exist_ok=True);await pg.screenshot(path=os.path.join(shots,f'menu_{W}x{H}.png'))
            await pg.click('#gfxSeg button[data-v="auto"]');await pg.keyboard.press('Escape')
            if shots and W<2000:
                await ev(pg,"document.getElementById('toast').classList.remove('show');__d.scene.visible=true;__d.post=false");await step(pg,1);await ev(pg,"__d.diag.close();__d.diag.open()");await pg.screenshot(path=os.path.join(shots,f'readout_{W}x{H}.png'));await ev(pg,"__d.scene.visible=false")
            done(pg);await pg.b.close()
        # the readout repaints at most four times a second
        pg=await open_page(p,640,360,query='?stats=1');await ev(pg,HIDE);await step(pg,30)
        n=await ev(pg,"""(()=>{const el=document.getElementById('diag'),orig=Object.getOwnPropertyDescriptor(Node.prototype,'textContent'),times=new Set();
          const mo=new MutationObserver(()=>{});let c=0;const b=el.querySelector('b');   // the first value is frames per second: make every paint change it
          for(let i=0;i<240;i++){__step(1,i%2?10:23.34);const s=el.innerText;if(s!==window.__last){window.__last=s;c++}}return c})()""")
        t.check('the readout repaints at most four times a second (4 s of frames at uneven intervals)',1<=n<=17,f'{n} repaints in 4 s')
        # Copy report: the clipboard, and the selectable fallback
        await pg.context.grant_permissions(['clipboard-read','clipboard-write']);await step(pg,60)
        await pg.click('#diag button');await pg.wait_for_timeout(200);clip=await ev(pg,"navigator.clipboard.readText().catch(e=>'ERR '+e)");rep=await ev(pg,"__d.diag.lastReport");lab=await ev(pg,"document.querySelector('#diag button').textContent")
        need=['Marbles performance report','Quality: ','Frames per second: ','Slowest frame: ','1% low: ','Script per frame: ','Frame times over the last 10 s: median ','Resolution: ','Draw calls: ','Scene passes: ','Shadow map: ','Textures: ','estimated graphics memory: ','Texture set: ','WebGL 2','renderer: ','Viewport: 640 x 360','device pixel ratio','User agent: Mozilla','stepped down 0 times']
        t.check('Copy report puts the whole block on the clipboard',clip==rep and all(s in rep for s in need) and lab=='Copied',f"missing {[s for s in need if s not in rep]} | {len(rep)} characters | button says {lab!r} | {clip[:60]!r}")
        print('   --- report ---');[print('   '+l) for l in rep.split('\n')];print('   --------------')
        await step(pg,120);lab=await ev(pg,"document.querySelector('#diag button').textContent");t.check('   the button label returns',lab=='Copy report',lab)
        await ev(pg,"Object.defineProperty(navigator,'clipboard',{value:undefined,configurable:true})");await pg.click('#diag button');await step(pg,2)
        fb=await ev(pg,"(()=>{const b=document.getElementById('diagCopy'),ta=b&&b.querySelector('textarea');return b?{shown:!b.hidden,same:ta.value===__d.diag.lastReport,sel:ta.selectionStart===0&&ta.selectionEnd===ta.value.length,focus:document.activeElement===ta,ro:ta.readOnly}:null})()")
        t.check('without a clipboard the report is shown as selected, read-only text',bool(fb) and all(fb.values()),str(fb))
        await pg.keyboard.press('p');await pg.keyboard.press('m');k=await ev(pg,"({sheet:__d.sheet,muted:__d.sfx.isMuted()})");await pg.keyboard.press('Escape');k2=await ev(pg,"document.getElementById('diagCopy').hidden")
        t.check('   keys typed in that box do not reach the game, and Escape closes it',k['sheet'] is None and not k['muted'] and k2,str(k))
        snap=await ev(pg,"__d.diag.snapshot()");keys={'fps','slowestMs','low1','jsMs','frameMs','mode','rung','label','steps','buffer','pixelRatio','calls','triangles','passes','scenePasses','shadowMapSize','textures','gpuBytes','texSet','webgl','renderer','viewport','devicePixelRatio','userAgent'}
        t.check('diag.snapshot() returns the same data as an object',keys<=set(snap) and set(snap['passes'])=={'shadow','depth','refraction','main'} and snap['webgl']==2,str(sorted(keys-set(snap))))
        done(pg);await pg.b.close()
        t.check('no console errors, warnings or page errors on any page of this suite',not allmsgs,str(allmsgs[:6]))
    print('q_quality: ALL PASS (%d checks)'%t.n if t.ok else 'q_quality: %d FAILED of %d'%(t.f,t.n));sys.exit(0 if t.ok else 1)
if __name__=='__main__':asyncio.run(main())
