# N4 (PLAN2 3.4): online play between two pages of one browser, through the local test relay, on a release build.
#   python3 tools/qa/q_online.py [--turns N] [--keep]
# Builds the release into a scratch folder (python3 build.py --release --out ...), points its online.json at the relay
# (graceS 5, aimHz 4), starts tools/net/relay.mjs and a static server, and plays on the real clock at ?q=low in 640x400 windows:
#   run 1: create a room, join by the link, a full game to the game-over card (aim and shoot through the __d hooks), rematch, one turn;
#   run 2: a new room, two turns, reload one page mid-game (it must come back at the same k within 10 s), one more turn, then close
#          that page: the survivor must show "Friend disconnected" within 15 s and the "Your friend left" card after the grace period.
# After every turn it prints k and the snapshot hash on both pages; at the end the corrections and the relay's messages per second.
# Ports 8809 (pages) and 8810 (relay). One browser job.
import asyncio,os,sys,json,time,subprocess,shutil,signal,argparse,random,tempfile
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from qa_common import T
from playwright.async_api import async_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ARGS=["--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"]
ap=argparse.ArgumentParser();ap.add_argument('--turns',type=int,default=80);ap.add_argument('--keep',action='store_true');ap.add_argument('--supabase',action='store_true',help='once, by hand: a short game (create, join, 3 turns, leave) through the real Supabase project in static/online.json, through this machine\'s outbound proxy');ap.add_argument('--www',help='use this release www/ instead of building one (its online.json is replaced in a copy)');a=ap.parse_args()
PORT,RPORT=8809,8810
OUT=os.path.join(tempfile.gettempdir(),'marbles_online_rel')
t=T();rnd=random.Random(4);SPAN={}   # room code -> [first seen, last seen] (wall clock)

def build():
    if os.path.isdir(OUT):shutil.rmtree(OUT)
    if a.www:shutil.copytree(a.www,os.path.join(OUT,'www'))
    else:subprocess.run([sys.executable,os.path.join(ROOT,'build.py'),'--release','--out',OUT],check=True,stdout=subprocess.DEVNULL)
    if a.supabase:shutil.copy(os.path.join(ROOT,'static','online.json'),os.path.join(OUT,'www','online.json'))
    else:
        with open(os.path.join(OUT,'www','online.json'),'w') as f:json.dump({'transport':'relay','url':'ws://127.0.0.1:%d'%RPORT,'graceS':5,'aimHz':4},f)
SB_HOST=json.load(open(os.path.join(ROOT,'static','online.json'))).get('url','').replace('https://','') if a.supabase else None
NET="(()=>{const n=__d.net;return{status:n.status,k:n.k,hash:n.hash,mine:n.mine,cur:n.cur,seat:n.seat,flying:!!n.flying,corr:n.corrections,fixed:n.fixed,st:__d.st.state,sheet:__d.sheet,yaw:__d.yaw,handA:__d.handA,code:n.code}})()"
AIM=r"""(()=>{const s=__d.aimO,L=__d.marbles.filter(m=>!m.out&&Math.hypot(m.x,m.y)<220);if(!L.length)return null;
 L.sort((a,b)=>Math.hypot(a.x-s.x,a.y-s.y)-Math.hypot(b.x-s.x,b.y-s.y));const tg=L[Math.min(L.length-1,%d)];__d.yaw=Math.atan2(tg.x-s.x,tg.y-s.y)+(%f);return __d.yaw})()"""
async def net(pg):return await pg.evaluate(NET)
async def until(fn,secs,step=.25):
    t0=time.time()
    while time.time()-t0<secs:
        r=await fn()
        if r:return time.time()-t0
        await asyncio.sleep(step)
    return -1

async def open_pg(b,url):
    ctx=await b.new_context(viewport={'width':640,'height':400})
    pg=await ctx.new_page();pg.msgs=[]
    pg.on('pageerror',lambda e:pg.msgs.append('PAGEERROR '+str(e)));pg.on('console',lambda m:pg.msgs.append(m.type+': '+m.text) if m.type=='error' else None)
    pg.ext=[]
    async def h(route):
        u=route.request.url
        if u.startswith(('http://127.0.0.1:%d'%PORT,'data:','blob:','ws://127.0.0.1:%d'%RPORT)) or (SB_HOST and u.split('/')[2:3]==[SB_HOST]):await route.continue_()
        else:pg.ext.append(u);await route.abort()
    await ctx.route('**/*',h)
    await pg.goto(url);await pg.wait_for_function("window.__d&&__d.ready",timeout=180000)
    return pg

async def host_and_join(b,name):
    A=await open_pg(b,'http://127.0.0.1:%d/index.html?q=low&intro#dbg'%PORT)
    await A.click('#startOnline');await A.wait_for_selector('#onCreate',state='visible',timeout=20000);await A.click('#onCreate')
    await A.wait_for_function("__d.net.code&&document.getElementById('rmL').textContent.includes('room=')",timeout=20000)
    await until(lambda:A.evaluate("document.getElementById('rmW').textContent.startsWith('Waiting')"),20)   # "Connecting…" first, while the transport joins
    link=await A.evaluate("document.getElementById('rmL').textContent");rm=await A.evaluate("({h:document.getElementById('rmH').textContent,w:document.getElementById('rmW').textContent,url:location.search})")
    t.check(f'{name}: the host sees its room card with the link and the waiting line, and the address carries ?room=',rm['h'].startswith('Room ') and 'Waiting for your friend' in rm['w'] and 'room=' in rm['url'],str(rm)+' '+link)
    SPAN[rm['h'][5:]]=[time.time(),None]
    B=await open_pg(b,link+'&q=low#dbg')
    dt=await until(lambda:both(A,B,lambda n:n['status']=='playing' and n['st'] in('aim','wait')),40)
    na,nb=await net(A),await net(B)
    t.check(f'{name}: the friend joins by the link and both pages reach a game ({dt:.1f} s)',dt>=0 and na['hash']==nb['hash'] and {na['seat'],nb['seat']}=={0,1},f"{na} {nb}")
    return A,B
async def both(A,B,f):
    try:return f(await net(A)) and f(await net(B))
    except Exception:return False

async def turn(A,B,label,log):
    """One shot by whichever page may shoot now. Returns 'over' at the end of a game, False on a failure."""
    sh=None
    async def ready():
        nonlocal sh
        for p in(A,B):
            n=await net(p)
            if n['sheet']=='over':sh='over';return True
            if n['mine'] and n['st']=='aim' and n['handA']>=1:sh=p;return True
        return False
    if await until(ready,40)<0:t.check(f'{label}: a page gets the turn within 40 s',False,f'{await net(A)} {await net(B)}');return False
    if sh=='over':return 'over'
    w=B if sh is A else A;k0=(await net(sh))['k']
    await asyncio.sleep(1.2)   # a person looks before aiming; right after a turn the room spends its message budget on result, acks and pings, and aim messages wait (T.roomRate)
    yaw=await sh.evaluate(AIM%(rnd.randrange(3),(rnd.random()-.5)*.04))
    if yaw is None:return 'over'
    # N4: the watcher's view follows the shooter's aim within 0.02 rad inside 500 ms (aim stream throttled to aimHz 4)
    t0=time.time();follow=-1;ms0=t0*1000
    while time.time()-t0<3:
        if abs((await w.evaluate('__d.yaw'))-yaw)<=.02:follow=time.time()-t0;break
        await asyncio.sleep(.05)
    am=await w.evaluate('__d.net.aim');arr=(am['at']-ms0)/1000 if am and abs(am['yaw']-yaw)<2e-4 else -1
    fi=await w.evaluate("new Promise(r=>{let n=0;const t0=performance.now();const f=()=>{n++;if(performance.now()-t0<1000)requestAnimationFrame(f);else r((performance.now()-t0)/n)};requestAnimationFrame(f)})")
    log['follow'].append(follow);log.setdefault('arrive',[]).append(arr);log.setdefault('frame',[]).append(fi)
    ok=await sh.evaluate('__d.netShoot(%f)'%(.62+rnd.random()*.38))
    if not ok:t.check(f'{label}: the shooter may shoot',False,str(await net(sh)));return False
    done=await until(lambda:both(A,B,lambda n:n['k']==k0+1 and not n['flying'] and n['st'] in('aim','wait','over')),45)
    na,nb=await net(A),await net(B)
    same=done>=0 and na['hash']==nb['hash']
    log['turns']+=1;log['bad']+=0 if same else 1
    print(f'  {label} k={na["k"]}/{nb["k"]} hash {na["hash"]} {nb["hash"]} {"same" if same else "DIFFERENT"} follow {follow:.2f}s aim message {arr:.2f}s frame {fi:.0f}ms corrections {na["corr"]}/{nb["corr"]}',flush=True)
    return True if same else False

async def main():
    build()
    srv=subprocess.Popen([sys.executable,'-m','http.server',str(PORT),'--bind','127.0.0.1','--directory',os.path.join(OUT,'www')],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    rel=subprocess.Popen(['node',os.path.join(ROOT,'tools','net','relay.mjs'),'--port',str(RPORT)],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    time.sleep(1)
    try:
        async with async_playwright() as p:
            b=await p.chromium.launch(args=ARGS,proxy={'server':os.environ['HTTPS_PROXY'],'bypass':'127.0.0.1,localhost'} if a.supabase else None)
            if a.supabase:
                A,B=await host_and_join(b,'supabase')
                log={'turns':0,'bad':0,'follow':[]}
                for i in range(3):await turn(A,B,'supabase turn %d'%(i+1),log)
                t.check('supabase: three turns with equal hashes on both pages',log['turns']==3 and log['bad']==0)
                await A.click('#menuBtn');await A.click('#leaveBtn')
                gone=await until(lambda:B.evaluate("document.getElementById('banner').textContent.startsWith('Friend disconnected')"),15)
                t.check('supabase: Leave game on one page, "Friend disconnected" on the other',gone>=0)
                errs=[m for m in A.msgs+B.msgs if 'GPU stall' not in m];t.check('supabase: no page errors',not errs,str(errs[:3]));t.check('supabase: no host contacted but the page and the project',not(A.ext+B.ext),str((A.ext+B.ext)[:3]))
                await b.close();return
            # ---------------- run 0: online play switched off; local play loads nothing of it
            A=await open_pg(b,'http://127.0.0.1:%d/index.html?q=low&intro#dbg'%PORT)
            reqs=[];A.on('request',lambda r:reqs.append(r.url))
            await A.route('**/online.json',lambda route:route.fulfill(status=200,content_type='application/json',body='{"transport":"none"}'))
            await A.click('#startSolo');await asyncio.sleep(2)
            local=[u for u in reqs if 'net.' in u or 'net_supabase' in u or 'online.json' in u]
            await A.reload();await A.wait_for_function("window.__d&&__d.ready",timeout=180000);reqs.clear()
            await A.click('#startOnline');await asyncio.sleep(1.5)
            card=await A.evaluate("({p:document.getElementById('onP').textContent,go:!document.getElementById('onGo').hidden,back:!!document.getElementById('onBack').getClientRects().length})")
            t.check('online.json "none": a local game fetches nothing of online play (no net.*.js, no online.json)',not local,str(local))
            t.check('online.json "none": Play online explains that it is not set up, offers only Back, and fetches no Supabase client',card['p']=="Online play isn't set up on this site yet. Local games work as usual." and not card['go'] and card['back'] and not any('net_supabase' in u for u in reqs),str(card)+str([u.rsplit('/',1)[1] for u in reqs]))
            await A.context.close()
            # ---------------- run 1: a whole game, rematch, one turn
            A,B=await host_and_join(b,'run 1')
            log={'turns':0,'bad':0,'follow':[]};res=True;n=0
            while n<a.turns:
                n+=1;res=await turn(A,B,'run 1 turn %d'%n,log)
                if res!=True:break
            na,nb=await net(A),await net(B)
            ovA=await A.evaluate("({t:document.getElementById('ovT').textContent,p:document.getElementById('ovP').textContent,again:document.getElementById('again').textContent,swap:document.getElementById('overSwap').textContent})")
            ovB=await B.evaluate("document.getElementById('ovT').textContent")
            t.check(f'run 1: a full game to the game-over card on both pages ({log["turns"]} turns)',res=='over' and na['sheet']=='over' and nb['sheet']=='over',f'{ovA} | {ovB}')
            t.check('run 1: equal hashes on both pages after every turn',log['bad']==0 and log['turns']>0,f'{log["bad"]} of {log["turns"]} differ')
            t.check('run 1: the end card reads "You win" on one page and "Friend wins" on the other (or a draw on both), with Rematch and Leave',
                    ({ovA['t'],ovB} in({'You win','Friend wins'},) or ovA['t']==ovB=='It’s a draw') and ovA['again']=='Rematch' and ovA['swap']=='Leave',f'{ovA} {ovB}')
            fol=[f for f in log['follow']]
            t.check('run 1: the watcher\'s view follows the shooter\'s aim within 0.02 rad inside 500 ms on every turn',fol and all(0<=f<=.5 for f in fol),'max %.2f s, misses %d of %d'%(max(fol) if fol else -1,sum(1 for f in fol if not 0<=f<=.5),len(fol)))
            arr=log.get('arrive',[]);fr=sorted(log.get('frame',[]))
            t.check('run 1: the shooter\'s aim message reaches the watcher within 500 ms on every turn (network part of the line above)',arr and all(0<=x<=.5 for x in arr),'max %.2f s, median %.2f s, misses %d of %d'%(max(arr),sorted(arr)[len(arr)//2],sum(1 for x in arr if not 0<=x<=.5),len(arr)))
            print('INFO watcher frame interval on this machine (two pages, software rendering): median %.0f ms, max %.0f ms; view follow median %.2f s'%(fr[len(fr)//2],fr[-1],sorted(fol)[len(fol)//2]) if fr and fol else 'INFO no frame data')
            await A.click('#again')
            note=await A.evaluate("document.getElementById('ovNote').textContent")
            tB=await until(lambda:B.evaluate("document.getElementById('toastT').textContent==='Friend wants a rematch'"),10,.1)
            await B.click('#again')
            dt=await until(lambda:both(A,B,lambda n:n['status']=='playing' and n['k']==0 and n['sheet'] is None),20)
            t.check(f'rematch: "Waiting for your friend…" on the asking page, "Friend wants a rematch" on the other, a new game on both ({dt:.1f} s)',note=='Waiting for your friend…' and tB>=0 and dt>=0,f'{note!r} {tB} {await net(A)}')
            r=await turn(A,B,'rematch turn 1',log)
            t.check('rematch: one turn with equal hashes',r is True)
            corr1=((await net(A))['corr'],(await net(B))['corr'],(await net(A))['fixed'],(await net(B))['fixed'])
            await A.click('#menuBtn');mn=await A.evaluate("({p:document.getElementById('mnP').textContent,leave:!document.getElementById('leaveBtn').hidden,newg:!document.getElementById('newBtn').hidden,paused:__d.paused})")
            t.check('menu in an online game: "Online · room CODE", Leave game shown, New game hidden, the game not paused',mn['p']=='Online · room '+na['code'] and mn['leave'] and not mn['newg'] and not mn['paused'],str(mn))
            await A.click('#leaveBtn');SPAN[na['code']][1]=time.time()
            lv=await A.evaluate("({s:__d.sheet,u:location.search,st:sessionStorage.getItem('marbles.net.v1')})")
            gone=await until(lambda:B.evaluate("document.getElementById('banner').textContent.startsWith('Friend disconnected')"),15)
            t.check('Leave game: back to the start card, ?room= gone from the address, the stored room forgotten, and the friend sees "Friend disconnected"',lv['s']=='start' and 'room=' not in lv['u'] and (lv['st'] is None or 'code' not in json.loads(lv['st'])) and gone>=0,str(lv)+' %.1f'%gone)
            ext=A.ext+B.ext;errs=[m for m in A.msgs+B.msgs if 'GPU stall' not in m]
            await A.context.close();await B.context.close()
            # ---------------- run 2: reload mid-game, then one page closes
            A,B=await host_and_join(b,'run 2')
            log2={'turns':0,'bad':0,'follow':[]}
            for i in range(2):await turn(A,B,'run 2 turn %d'%(i+1),log2)
            k=(await net(A))['k'];await B.reload()
            await B.wait_for_function("window.__d&&__d.ready",timeout=180000);t0=time.time()
            dt=await until(lambda:both(A,B,lambda n:n['k']==k and n['status']=='playing'),30)
            back=time.time()-t0;na,nb=await net(A),await net(B)
            t.check(f'run 2: the reloaded page is back in the game at the same k with the same hash ({back:.1f} s after load, limit 10 s)',dt>=0 and back<=10 and na['hash']==nb['hash'],f'{na} {nb}')
            r=await turn(A,B,'run 2 turn 3 (after the reload)',log2)
            t.check('run 2: play goes on after the reload with equal hashes',r is True and log2['bad']==0)
            await B.context.close();t0=time.time();SPAN[(await net(A))['code']][1]=t0
            d1=await until(lambda:A.evaluate("document.getElementById('banner').classList.contains('show')&&document.getElementById('banner').textContent.startsWith('Friend disconnected · waiting 0:')"),15,.1)
            d2=await until(lambda:A.evaluate("__d.sheet==='net'&&document.getElementById('ntH').textContent==='Your friend left'"),30,.2)
            card=await A.evaluate("({p:document.getElementById('ntP').textContent,a:document.getElementById('ntA').textContent,b:document.getElementById('ntB').textContent})")
            t.check(f'run 2: the survivor shows "Friend disconnected · waiting 0:0x" within 15 s ({d1:.1f} s)',d1>=0)
            t.check(f'run 2: then the card "Your friend left" with Keep waiting and Leave after the 5 s grace period ({d1+d2:.1f} s after the close)',d2>=0 and card['a']=='Keep waiting' and card['b']=='Leave' and 'same link' in card['p'],str(card))
            await A.click('#ntA');kw=await A.evaluate("({s:__d.sheet,b:document.getElementById('banner').textContent})")
            t.check('Keep waiting closes the card and leaves a "Waiting for your friend…" line',kw['s'] is None and kw['b']=='Waiting for your friend…',str(kw))
            ext+=A.ext;errs+=[m for m in A.msgs if 'GPU stall' not in m]
            t.check('no request to any other host than the page and the relay',not ext,str(ext[:4]))
            t.check('no page errors or console errors on any page',not errs,str(errs[:4]))
            print('INFO corrections (room count A/B, glides A/B) after run 1 and the rematch: %s; after run 2: A %d'%(corr1,(await net(A))['corr']))
            await b.close()
    finally:
        srv.terminate();rel.send_signal(signal.SIGTERM)
        try:out,_=rel.communicate(timeout=5)
        except Exception:out=''
        print('INFO relay:',' | '.join(l for l in (out or '').splitlines() if l.strip()))
        import re as _re
        for m in _re.finditer(r'room ([A-Z]{5}): messages (\d+), peak (\d+)',out or ''):
            c,nm,pk=m.group(1),int(m.group(2)),int(m.group(3));sp=SPAN.get(c)
            if sp and sp[1]:print('INFO room %s: %d messages in %.0f s = %.2f a second on average, peak %d in one second (Supabase would count each twice: %.1f and %d)'%(c,nm,sp[1]-sp[0],nm/(sp[1]-sp[0]),pk,2*nm/(sp[1]-sp[0]),2*pk))
        if not a.keep:shutil.rmtree(OUT,ignore_errors=True)
    print('q_online: ALL PASS (%d checks)'%t.n if t.ok else 'q_online: %d of %d checks FAILED'%(t.f,t.n));sys.exit(0 if t.ok else 1)
asyncio.run(main())
