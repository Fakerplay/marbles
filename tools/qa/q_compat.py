# Failure screen: what a browser that cannot run the game gets. Chromium only; WebGL 2 is taken away with an init script.
#   MARBLES_URL=http://localhost:8787/ python3 tools/qa/q_compat.py
# Checked: with WebGL 2 missing the card replaces the loading screen with exactly the specified text, in Inter, inside the screen at
# four sizes, with no page error, no game code and no asset download; the same card when only the game's own canvas is refused a
# context (three.js throws) or is given WebGL 1 only; the `nomodule` script's code shows the card when it is run; and an ordinary
# load is not affected. Not checked here: any other browser engine. The `nomodule` case is run as a classic script in a current
# Chromium, not in a browser that is really too old for modules.
from qa_common import *
import re,urllib.request
HEAD="This browser can't run Marbles"
BODY="Marbles needs WebGL 2, which this browser or device doesn't provide. Try the current version of Chrome, Safari, Firefox or Edge, or switch on hardware acceleration in your browser settings."
NO_GL2="(()=>{const g=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,...a){return t==='webgl2'?null:g.call(this,t,...a)};if(self.OffscreenCanvas){const o=OffscreenCanvas.prototype.getContext;OffscreenCanvas.prototype.getContext=function(t,...a){return t==='webgl2'?null:o.call(this,t,...a)}}})()"
# the probe canvas works, the game's own canvas gets nothing at all: three.js throws while creating the renderer
NO_CTX_C="(()=>{const g=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,...a){return this.id==='c'?null:g.call(this,t,...a)}})()"
# the probe canvas works, the game's own canvas gets WebGL 1 only: three.js r160 would quietly carry on with WebGL 1
GL1_C="(()=>{const g=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,...a){return this.id==='c'&&t==='webgl2'?null:g.call(this,t,...a)}})()"
STATE=r"""(()=>{const f=document.getElementById('fail'),h=f&&f.querySelector('h2'),p=f&&f.querySelector('p'),c=f&&f.querySelector('.card'),cs=e=>getComputedStyle(e);
 const vis=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&cs(e).visibility!=='hidden'&&cs(e).display!=='none'};
 const r=c?c.getBoundingClientRect():null;
 const others=[...document.body.children].filter(e=>e!==f&&!/^(SCRIPT|NOSCRIPT)$/.test(e.tagName)&&vis(e)).map(e=>e.id||e.tagName);
 return{shown:!!f&&!f.hidden&&vis(f),head:h?h.textContent:'',body:p?p.textContent:'',load:!!document.getElementById('load')&&vis(document.getElementById('load')),
  d:typeof window.__d,others,rect:r?[r.left,r.top,r.right,r.bottom]:null,vw:innerWidth,vh:innerHeight,scrollW:document.documentElement.scrollWidth,scrollH:document.documentElement.scrollHeight,
  fam:[h,p].map(e=>e?cs(e).fontFamily:''),wt:[h,p].map(e=>e?cs(e).fontWeight:''),size:[h,p].map(e=>e?parseFloat(cs(e).fontSize):0),tt:[h,p].map(e=>e?cs(e).textTransform+' '+cs(e).fontStyle:''),
  inter:document.fonts.check('400 14px Inter')&&document.fonts.check('500 14px Inter'),buttons:f?f.querySelectorAll('button,a').length:-1}})()"""
async def load(p,W,H,init,url=None,touch=False):
    b=await p.chromium.launch(args=ARGS);ctx=await b.new_context(viewport={'width':W,'height':H},has_touch=touch);blocked=await guard(ctx);pg=await ctx.new_page()
    pg.errs=[];pg.cons=[];pg.reqs=[];pg.blocked=blocked;pg.b=b
    pg.on('pageerror',lambda e:pg.errs.append(str(e)));pg.on('console',lambda m:pg.cons.append(m.type+': '+m.text) if m.type in('error','warning') else None)
    pg.on('request',lambda r:pg.reqs.append((r.resource_type,r.url)))
    if init:await pg.add_init_script(init)
    await pg.goto(url or page_url('?intro'))
    return pg
def beyond(reqs):
    # everything that is not the page, a script, a font or an icon; and anything at all from the assets folder
    return [u for k,u in reqs if '/assets/' in u or k not in('document','script','font') and not re.search(r'/(favicon\.ico|icon\.svg|apple-touch-icon\.png)(\?|$)',u)]
async def main():
    t=T()
    async with async_playwright() as p:
        # ---------- WebGL 2 missing, at four screen sizes
        for W,H,touch in((1366,768,False),(390,844,True),(844,390,True),(2560,1440,False)):
            pg=await load(p,W,H,NO_GL2,touch=touch)
            try:await pg.wait_for_function("(()=>{const f=document.getElementById('fail');return f&&!f.hidden})()",timeout=30000)
            except Exception as e:pg.errs.append('card did not appear: '+str(e)[:80])
            await pg.wait_for_timeout(1500);await pg.evaluate("document.fonts.ready.then(()=>1)");s=await pg.evaluate(STATE)
            t.check(f'{W}x{H} no WebGL 2: the failure card is shown instead of the loading screen, and nothing else on the page is visible',s['shown'] and not s['load'] and not s['others'],str([s['shown'],s['load'],s['others']]))
            t.check(f'{W}x{H} no WebGL 2: heading and body text exactly as specified, and the card has no button or link',s['head']==HEAD and s['body']==BODY and s['buttons']==0,repr([s['head'],s['body'][:40],s['buttons']]))
            t.check(f'{W}x{H} no WebGL 2: no page error, no console error or warning, and no game object',not pg.errs and not pg.cons and s['d']=='undefined',str(pg.errs[:2]+pg.cons[:2]+[s['d']]))
            extra=beyond(pg.reqs);kinds=sorted(set(k for k,_ in pg.reqs))
            t.check(f'{W}x{H} no WebGL 2: nothing is downloaded beyond the page, its script and the font ({len(pg.reqs)} requests: {", ".join(kinds)})',not extra and not pg.blocked and any(k=='font' for k,_ in pg.reqs),str(extra[:3]+pg.blocked[:2]))
            r=s['rect']
            t.check(f'{W}x{H} no WebGL 2: the card is inside the screen with a margin, nothing scrolls',bool(r) and r[0]>=8 and r[1]>=8 and r[2]<=s['vw']-8 and r[3]<=s['vh']-8 and s['scrollW']<=s['vw'] and s['scrollH']<=s['vh'],str([r,s['vw'],s['vh'],s['scrollW'],s['scrollH']]))
            t.check(f'{W}x{H} no WebGL 2: Inter, weights 400 and 500 only, at least 12 px, no transform or italics',s['inter'] and all(f.lstrip('"\'').startswith('Inter') for f in s['fam']) and s['wt']==['500','400'] and min(s['size'])>=12 and s['tt']==['none normal']*2,str([s['fam'],s['wt'],s['size'],s['tt'],s['inter']]))
            if (W,H)==(390,844):await pg.screenshot(path=SH+'compat_fail_390x844.png')
            if (W,H)==(1366,768):await pg.screenshot(path=SH+'compat_fail_1366x768.png')
            await pg.b.close()
        # ---------- the browser offers WebGL 2, but the game's canvas cannot have it
        for name,init in(('the game canvas is refused any context (three.js throws)',NO_CTX_C),('the game canvas gets WebGL 1 only',GL1_C)):
            pg=await load(p,1366,768,init)
            try:await pg.wait_for_function("(()=>{const f=document.getElementById('fail');return f&&!f.hidden})()",timeout=60000)
            except Exception as e:pg.errs.append('card did not appear: '+str(e)[:80])
            await pg.wait_for_timeout(1500);s=await pg.evaluate(STATE);extra=beyond(pg.reqs)
            # three.js itself writes to the console when it cannot create a context; that is its report, not a script error
            own=[c for c in pg.cons if 'THREE.' not in c and 'WebGL' not in c]
            t.check(f'{name}: the same card, exact text, no page error, no game object, no asset download',s['shown'] and not s['load'] and not s['others'] and s['head']==HEAD and s['body']==BODY and not pg.errs and not own and s['d']=='undefined' and not extra,str([s['shown'],s['load'],s['others'],pg.errs[:2],own[:2],s['d'],extra[:2]]))
            print('   console lines from three.js in this case:',len(pg.cons),[c[:90] for c in pg.cons[:2]],flush=True)
            await pg.b.close()
        # ---------- the nomodule script: its code, run as an ordinary script on the page with every module script taken out
        html=urllib.request.urlopen(URL).read().decode('utf8');nm=re.findall(r'<script nomodule>(.*?)</script>',html,flags=re.S)
        t.check('the page has exactly one inline nomodule script and it is plain old JavaScript (no arrow functions, let, const or template strings)',len(nm)==1 and not re.search(r'=>|\blet\b|\bconst\b|`',nm[0]),str([len(nm),nm[:1]]))
        old=re.sub(r'<script type="(module|importmap)".*?</script>','',html,flags=re.S).replace('<script nomodule>','<script>')
        old=re.sub(r'<link rel="modulepreload"[^>]*>','',old)
        b=await p.chromium.launch(args=ARGS);ctx=await b.new_context(viewport={'width':1366,'height':768});pg=await ctx.new_page();errs=[];reqs=[]
        pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None);pg.on('request',lambda r:reqs.append((r.resource_type,r.url)))
        async def h(route):await route.fulfill(status=200,content_type='text/html; charset=utf-8',body=old)
        await pg.route('**/old-browser.html',h);await pg.goto(BASE+'old-browser.html');await pg.wait_for_timeout(1200);s=await pg.evaluate(STATE)
        t.check('a browser without modules (simulated: module scripts removed, the nomodule script run as a classic script): the same card, exact text, no error, no script or asset download',
                '<script type="module"' not in old and s['shown'] and not s['load'] and not s['others'] and s['head']==HEAD and s['body']==BODY and not errs and not [u for k,u in reqs if k=='script' or '/assets/' in u],str([s['shown'],s['load'],s['others'],errs[:2]]))
        await b.close()
        # ---------- an ordinary load is untouched
        pg=await open_page(p,1366,768,query='?intro');await fast(pg);s=await pg.evaluate(STATE)
        cls=await pg.evaluate("document.body.classList.contains('failed')")
        t.check('with WebGL 2 present the card stays hidden, the page is not marked as failed, the game starts and nothing is reported',not s['shown'] and not cls and s['d']=='object' and not quiet(pg.msgs),str([s['shown'],cls,s['d'],quiet(pg.msgs)[:2]]))
        await pg.b.close()
    print('q_compat: ALL PASS' if t.ok else 'q_compat: FAILED');sys.exit(0 if t.ok else 1)
if __name__=='__main__':asyncio.run(main())
