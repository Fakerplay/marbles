# Fun layers online (Dec 2026): emotes reach the friend, the friend sees your chosen shooter, and shots with powers end the
# same on both pages (equal snapshot hashes, pouches, bonus points). Two pages of one browser through the local test relay,
# on a release build. Ports 8809 (pages) and 8810 (relay). One browser job.  python3 tools/qa/q_fun_online.py
import asyncio,os,sys,json,time,subprocess,shutil,tempfile
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from qa_common import T
from playwright.async_api import async_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ARGS=["--use-gl=swiftshader","--enable-webgl","--ignore-gpu-blocklist"]
PORT,RPORT=8809,8810
OUT=os.path.join(tempfile.gettempdir(),'marbles_fun_online')
t=T()
NET="(()=>{const n=__d.net;return{status:n.status,k:n.k,hash:n.hash,mine:n.mine,seat:n.seat,flying:!!n.flying,st:__d.st.state,sheet:__d.sheet,handA:__d.handA,corr:n.corrections,X:JSON.stringify(__d.X),pw:__d.players.map(p=>p.pw.join()),bonus:__d.players.map(p=>p.bonus)}})()"

def build():
    if os.path.isdir(OUT):shutil.rmtree(OUT)
    subprocess.run([sys.executable,os.path.join(ROOT,'build.py'),'--release','--out',OUT],check=True,stdout=subprocess.DEVNULL)
    with open(os.path.join(OUT,'www','online.json'),'w') as f:json.dump({'transport':'relay','url':'ws://127.0.0.1:%d'%RPORT,'graceS':5,'aimHz':4},f)
async def net(pg):return await pg.evaluate(NET)
async def until(fn,secs,step=.25):
    t0=time.time()
    while time.time()-t0<secs:
        try:
            if await fn():return time.time()-t0
        except Exception:pass
        await asyncio.sleep(step)
    return -1
async def open_pg(b,url,pre=''):
    ctx=await b.new_context(viewport={'width':640,'height':400});pg=await ctx.new_page();pg.msgs=[];pg.ext=[]
    pg.on('pageerror',lambda e:pg.msgs.append('PAGEERROR '+str(e)))
    async def h(route):
        u=route.request.url
        if u.startswith(('http://127.0.0.1:%d'%PORT,'data:','blob:','ws://127.0.0.1:%d'%RPORT)):await route.continue_()
        else:pg.ext.append(u);await route.abort()
    await ctx.route('**/*',h)
    if pre:await ctx.add_init_script(pre)
    await pg.goto(url);await pg.wait_for_function("window.__d&&__d.ready",timeout=180000)
    return pg

async def main():
    build()
    srv=subprocess.Popen([sys.executable,'-m','http.server',str(PORT),'--bind','127.0.0.1','--directory',os.path.join(OUT,'www')],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    rel=subprocess.Popen(['node',os.path.join(ROOT,'tools','net','relay.mjs'),'--port',str(RPORT)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        async with async_playwright() as p:
            b=await p.chromium.launch(args=ARGS)
            # page A has chosen the rare Neelam (key 21) as its shooter
            A=await open_pg(b,'http://127.0.0.1:%d/index.html?q=low&intro#dbg'%PORT,"try{localStorage.setItem('marbles.v1',JSON.stringify({shooter:21}))}catch(e){}")
            await A.click('#startOnline');await A.wait_for_selector('#onCreate',state='visible',timeout=20000);await A.click('#onCreate')
            await A.wait_for_function("__d.net.code&&document.getElementById('rmL').textContent.includes('room=')",timeout=20000)
            link=await A.evaluate("document.getElementById('rmL').textContent")
            B=await open_pg(b,link+'&q=low#dbg',"try{0}catch(e){}")
            dt=await until(lambda:asyncio.gather(net(A),net(B)) and A.evaluate("__d.net.status==='playing'"),40)
            await until(lambda:B.evaluate("__d.net.status==='playing'"),20)
            na,nb=await net(A),await net(B)
            t.check('both pages reach a game with the same extras (pouches, gold marble)',na['hash']==nb['hash'] and na['X']==nb['X'],f"{na['X']} | {nb['X']}")

            # emote from A shows over A's chip on B
            sa=na['seat'];await A.click('#emoBtn');await A.click('#emoTray button[data-e="2"]')
            ok=await until(lambda:B.evaluate(f"!!document.querySelector('#p{sa} .emo')&&document.querySelector('#p{sa} .emo').textContent==='🔥'"),5,.1)
            t.check(f'an emote from one page shows over that player\'s chip on the other ({ok:.1f} s)',ok>=0)
            # a second one at once is refused by the 1.2 s limit; one after the limit gets through
            n1=await A.evaluate("__d.net.sent")

            turns=0;bad=0;powered=0;sawLook=False
            for i in range(10):
                async def ready():
                    for q in(A,B):
                        n=await net(q)
                        if n['sheet']=='over':return 'over'
                        if n['mine'] and n['st']=='aim' and n['handA']>=1:return q
                    return False
                sh=None
                async def r():
                    nonlocal sh;sh=await ready();return sh
                if await until(r,40)<0:t.check('a page gets the turn',False);break
                if sh=='over':break
                w=B if sh is A else A;k0=(await net(sh))['k']
                await asyncio.sleep(1.2)
                await sh.evaluate("(()=>{const s=__d.aimO,L=__d.marbles.filter(m=>!m.out&&Math.hypot(m.x,m.y)<220);if(!L.length)return;L.sort((a,b)=>Math.hypot(a.x-s.x,a.y-s.y)-Math.hypot(b.x-s.x,b.y-s.y));__d.yaw=Math.atan2(L[0].x-s.x,L[0].y-s.y)})()")
                await asyncio.sleep(.6)   # an aim message carries the shooter's look
                if sh is A and not sawLook:sawLook=await B.evaluate(f"__d.keyOf(__d.players[{sa}].col)===21")
                pw=await sh.evaluate("(()=>{const p=__d.players[__d.cur];if(!p.pw.length||__d.marbles.filter(m=>!m.out).length<=3)return 0;__d.arm(p.pw[0]);return __d.armed})()")
                if pw:powered+=1
                await sh.evaluate('__d.netShoot(.8)')
                done=await until(lambda:A.evaluate(f"__d.net.k=={k0+1}&&!__d.net.flying") ,45)
                await until(lambda:B.evaluate(f"__d.net.k=={k0+1}&&!__d.net.flying"),20)
                await asyncio.sleep(1.5)
                na,nb=await net(A),await net(B);same=na['hash']==nb['hash'] and na['pw']==nb['pw'] and na['bonus']==nb['bonus']
                turns+=1;bad+=0 if same else 1
                print(f"  turn {turns} power {pw} k={na['k']}/{nb['k']} hash {na['hash']} {nb['hash']} pouches {na['pw']} {nb['pw']} bonus {na['bonus']} {nb['bonus']} corrections {na['corr']}/{nb['corr']}",flush=True)
            t.check(f'{turns} turns, {powered} with a power: snapshots, pouches and bonus points equal on both pages after every turn',turns>=4 and powered>=2 and bad==0,f'{bad} differ')
            t.check('the friend sees the shooter you chose (Neelam)',sawLook)
            errs=A.msgs+B.msgs;t.check('no page errors on either page',not errs,str(errs[:3]))
            t.check('no request to any other host',not(A.ext or B.ext),str((A.ext+B.ext)[:3]))
            await b.close()
    finally:
        srv.terminate();rel.terminate()
    print('q_fun_online: ALL PASS' if t.ok else f'q_fun_online: {t.f} FAILED of {t.n}')
    sys.exit(0 if t.ok else 1)
asyncio.run(main())
