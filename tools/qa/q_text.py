# Interface text audit: every visible text node on every sheet and HUD state must be Inter (no serif fallback first), weight 400 or 500,
# no emoji, no ALL CAPS, no Title Case phrases. Also lists every string for a human read-through. Covers the graphics rows of the menu,
# the reload note, the performance readout and its report box, and the online play cards, banner and toasts. tools/qa/q_quality.py reuses AUDIT and problems() from here.
from qa_common import *
AUDIT=r"""(()=>{const out=[],seen=new Set();const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;
 while(n=w.nextNode()){const s=n.textContent.trim();if(!s)continue;const el=n.parentElement;if(el.closest('script,style'))continue;const cs=getComputedStyle(el);
   const r=el.getBoundingClientRect();const vis=r.width>0&&r.height>0&&cs.visibility!=='hidden'&&!el.closest('[hidden]');
   out.push({s,fam:cs.fontFamily,w:cs.fontWeight,size:parseFloat(cs.fontSize),tt:cs.textTransform,fs:cs.fontStyle,vis,raw:!!el.closest('[data-raw]'),clip:vis&&(r.left<-1||r.right>innerWidth+1||r.top<-1||r.bottom>innerHeight+1)})}
 for(const el of document.querySelectorAll('[aria-label],[title]'))if(!el.closest('[data-raw]'))out.push({s:el.getAttribute('aria-label')||el.getAttribute('title'),fam:'Inter',w:'400',size:14,tt:'none',fs:'normal',vis:false,attr:true});
 return out})()"""
import re
EMOJI=re.compile('[\U0001F000-\U0001FAFF☀-➿️←-⇿⬀-⯿]')
UNITS=('MB',)   # unit symbols are written the way the unit is written
def bad_case(s):
    words=[w for w in re.findall(r"[A-Za-z’']+",s)]
    if any(len(w)>1 and w.isupper() and w not in UNITS for w in words):return 'caps'
    caps=[w for w in words[1:] if w[0].isupper() and w not in('Player','Space','Esc','Enter','Shift','Marbles','I','WebGL','Chrome','Safari','Firefox','Edge','Chharra','Lattu','Mitti','Phataka','Sona','Neelam','Moti','Aag','Ring','Gabbi','Dhoos','Maar','Lag')+UNITS]   # browsers named by the failure card; the powers' and rare marbles' names
    # a capital after the first word is fine after a sentence break or a separator
    for w in caps:
        i=s.find(w)
        if i>1 and s[:i].rstrip()[-1:] not in('.',':','·','|','?','!'):return 'title case: '+w
    return ''
def problems(rows):
    # the rules, applied to rows returned by AUDIT. Text marked data-raw in the page is a value reported by the device (the name of the
    # graphics chip): it must still be set in Inter at an allowed weight, but its capitals are not ours to change.
    vis=[r for r in rows if r['vis']]
    return dict(vis=vis,fam=[r for r in vis if not r['fam'].lstrip('"\'').startswith('Inter') or 'serif' in r['fam'].replace('sans-serif','')],
        wt=[r for r in vis if r['w'] not in('400','500')],small=[r for r in vis if r['size']<12],clip=[r for r in vis if r['clip']],
        em=[r for r in rows if EMOJI.search(r['s']) and not r.get('raw')],   # (the emotes players send are their own content, marked data-raw like room codes)
        case=[(r['s'],bad_case(r['s'])) for r in rows if (not r.get('raw') and bad_case(r['s'])) or r['tt']!='none' or r['fs']!='normal'])
async def wait_js(pg,js,secs=30):   # polled from here: the page's own timers and frames run on the virtual clock
    for _ in range(int(secs*10)):
        if await ev(pg,js):return True
        await asyncio.sleep(.1)
    raise TimeoutError('waited %d s for %s'%(secs,js))
async def main():
    t=T();allrows={}
    async with async_playwright() as p:
        for W,H,touch in((1280,720,False),(390,844,True),(1920,900,False),(844,390,True)):
            pg=await open_page(p,W,H,touch=touch,query='?intro');await fast(pg);await ev(pg,"__d.post=false;try{localStorage.clear()}catch(e){}")
            await pg.wait_for_timeout(600)
            fonts=await ev(pg,"({i4:document.fonts.check('400 14px Inter'),i5:document.fonts.check('500 14px Inter'),n:[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family+' '+f.weight)})")
            rows=[]
            async def grab(state):
                for r in await ev(pg,AUDIT):r['state']=state;rows.append(r)
            await grab('start')
            # online play: the lobby (set up, a wrong code, not set up), the room card (host and joiner), the three bad-news cards, the banner and the online toasts
            await pg.click('#startOnline');await wait_js(pg,"!document.getElementById('onGo').hidden||document.getElementById('onP').textContent.includes('set up')")
            await ev(pg,"__d.netUI.cfg({transport:'relay',url:'ws://127.0.0.1:1',aimHz:4,graceS:60});__d.netUI.open()");await wait_js(pg,"!document.getElementById('onGo').hidden");await grab('online')
            await pg.fill('#onCode','kq');await pg.click('#onJoin');await wait_js(pg,"!document.getElementById('onMsg').hidden");await grab('online wrong code')
            await ev(pg,"__d.netUI.cfg({transport:'none',url:'',key:'',aimHz:6,graceS:60});__d.netUI.open()");await wait_js(pg,"document.getElementById('onP').textContent.includes('set up')");await grab('online not set up')
            await ev(pg,"__d.netUI.room('KQXMB',false)");await grab('room host');await ev(pg,"__d.netUI.room('KQXMB',true)");await grab('room join')
            for k in('left','lost','full'):await ev(pg,f"__d.netUI.card('{k}')");await grab('online '+k)
            await ev(pg,"__d.netUI.close();__d.netUI.banner('Friend disconnected · waiting 0:42');__d.netUI.toast(\"Friend's turn\");__d.netUI.coach('Friend is aiming…')");await grab('online banner')
            await ev(pg,"__d.netUI.banner('Reconnecting…');__d.netUI.toast('Friend wants a rematch')");await grab('online reconnecting');await ev(pg,"__d.netUI.banner('');__d.netUI.coach('')")
            online_seen={r['s'] for r in rows if r['vis'] and r['state'].startswith(('online','room'))}
            want={'Play online','Create a room','Room code','Join','Back','A room code is five letters.',"Online play isn't set up on this site yet. Local games work as usual.",'Room','KQXMB','Share this link. The game starts when your friend opens it.','Copy link','Waiting for your friend…','Leave','Joining room','Your friend left','The room stays open. They can come back with the same link.','Keep waiting','Connection lost','Try again','This room already has two players.','Friend disconnected · waiting 0:42',"Friend's turn",'Friend is aiming…','Reconnecting…','Friend wants a rematch'}
            t.check(f'{W}x{H}: every online card, banner and toast was on screen for the audit',want<=online_seen,str(sorted(want-online_seen)))
            await pg.click('#startHow');await grab('how');await pg.click('#howOk');await pg.click('#startTwo');await step(pg,120);await grab('aim')
            await pull(pg,W,H,.5);await grab('pull');await pg.mouse.move(W/2,H*.3+H*.31);await step(pg,2);await grab('full');await pg.mouse.move(W/2,H*.3+1);await step(pg,2);await grab('cancel');await pg.mouse.up();await step(pg,5)
            await pg.keyboard.press('p');await grab('menu')
            # graphics rows: Low and High between them make the reload note appear on any device; then back to Auto
            for m in('low','high'):
                await pg.click(f'#gfxSeg button[data-v="{m}"]');await step(pg,2);await grab('menu graphics '+m)
            await pg.click('#gfxSeg button[data-v="auto"]');await pg.click('#statSeg button[data-v="1"]');await step(pg,20);await grab('menu readout on');await pg.keyboard.press('Escape')
            await step(pg,20);await grab('readout');shown=await ev(pg,"(()=>{const e=document.getElementById('diag');return!!e&&!e.hidden&&e.getBoundingClientRect().height>0})()")
            await ev(pg,"Object.defineProperty(navigator,'clipboard',{value:undefined,configurable:true});document.querySelector('#diag button').click()");await step(pg,2);await grab('report box')
            box=await ev(pg,"(()=>{const e=document.getElementById('diagCopy');return!!e&&!e.hidden})()");await ev(pg,"document.querySelector('#diagCopy button').click()")
            await pg.keyboard.press('f');await step(pg,2);gone=await ev(pg,"document.getElementById('diag').hidden")
            await ev(pg,"(()=>{const m=__d.marbles,r=m.map((b,i)=>i).filter(i=>__d.teamOf(i)!==__d.cur).slice(0,3);m[r[0]].x=300;m[r[1]].x=-300;m[r[2]].y=-320;r.forEach(i=>__d.calls.add(i));__d.striker.x=0;__d.striker.y=600;__d.settle()})()");await step(pg,10);await grab('callout');await step(pg,200)
            await ev(pg,"(()=>{for(const m of __d.marbles)if(!m.out){m.out=true;m.owner=0}__d.settle()})()");await run_until(pg,"__d.sheet==='over'",900,10);await grab('over two')
            await pg.click('#overSwap');await step(pg,60);await grab('solo aim')
            await ev(pg,"__d.store.set('best',20);(()=>{let i=0;for(const m of __d.marbles)if(!m.out){m.x=400+i*30;m.y=300;i++}__d.players[0].st.shots=7;__d.settle()})()");await run_until(pg,"__d.sheet==='over'",900,10);await grab('over solo')
            P=problems(rows);vis,fam,wt,small,clip,em,case=P['vis'],P['fam'],P['wt'],P['small'],P['clip'],P['em'],P['case']
            seen=set(r['s'] for r in vis)
            t.check(f'{W}x{H}: the graphics rows, the reload note, the readout and its report box were on screen for the audit',shown and box and gone and {'Graphics','Auto','Low','Medium','High','Performance readout','Texture detail changes after a reload','Reload now','Frames per second','Copy report','Select the text below and copy it','Close'}<=seen,str(sorted({'Graphics','Auto','Low','Medium','High','Performance readout','Texture detail changes after a reload','Reload now','Frames per second','Copy report','Select the text below and copy it','Close'}-seen)))
            t.check(f'{W}x{H}: Inter 400 and 500 are loaded and used by every visible text node ({len(vis)} nodes over 16 screens)',fonts['i4'] and fonts['i5'] and any('Inter' in f for f in fonts['n']) and not fam,f"loaded {sorted(set(fonts['n']))} bad {[(r['s'],r['fam']) for r in fam[:3]]}")
            t.check(f'{W}x{H}: only weights 400 and 500',not wt,str([(r['s'],r['w']) for r in wt[:4]]))
            t.check(f'{W}x{H}: no emoji, no capitals-only words, no title case, no italics or text-transform',not em and not case,str(em[:3])+str(case[:4]))
            t.check(f'{W}x{H}: nothing smaller than 12 px, no text outside the screen',not small and not clip,str([(r['s'],r['size'],r['state']) for r in (small+clip)[:4]]))
            for r in rows:allrows.setdefault(r['s'],set()).add(r['w'] if not r.get('attr') else 'label')
            await pg.b.close()
    print('every string seen:');[print('  ',sorted(v),k) for k,v in sorted(allrows.items())]
    print('q_text: ALL PASS' if t.ok else 'q_text: FAILED');sys.exit(0 if t.ok else 1)
if __name__=='__main__':asyncio.run(main())
