#!/usr/bin/env python3
# Verifies the shipped assets from the manifest and the files themselves (no browser):
#   python3 tools/assets/check_assets.py [--json FILE] [--normals-strict]
# byte budgets, dimensions, estimated GPU memory, the sky against the HDR source, the normal maps against their sources, the hand
# mesh round trip, and that shared/assets holds exactly what the pipeline produces. Exit code 1 when a check fails.
# Limits are in bytes, 1 MB = 1,000,000 bytes (the stricter reading of the plan's table).
import os,sys,json
from asset_lib import *
LIMIT={'full':{'bytes':3300000,'textures':2400000,'sky':600000,'gpu':130e6},'half':{'bytes':1300000,'textures':800000,'sky':200000,'gpu':45e6}}
HAND_LIMIT=320000
# Normal maps: the acceptance criterion of the brief (mean <= 2 degrees, 99th percentile <= 8 degrees against the source at the shipped
# resolution) is checked and reported for every map. See the t2-assets report: the photo-scanned ground normals cannot meet it inside
# the byte budget with lossy WebP, so for those two maps the result is printed as NOT MET. The Director accepted the measured values (wave-2 review, ruling a: the pictures
# are the test that matters), so by default this is reported without failing the run; --normals-strict restores the failing check.
NORMAL_MEAN,NORMAL_P99=2.,8.
fails=[];rows=[];out={}
def check(name,ok,detail=''):
    rows.append((ok,name,detail));print(('ok    ' if ok else 'FAIL  ')+name+('   '+detail if detail else ''),flush=True)
    if not ok:fails.append(name)
def main():
    report_only='--normals-strict' not in sys.argv   # --normals-report-only is still accepted and is now the default
    man=json.load(open(os.path.join(OUT,'manifest.json')));rd=lambda e:open(os.path.join(OUT,e['url']),'rb').read()
    check('manifest version 1 with sets full and half and the nine texture keys each',man.get('version')==1 and set(man['sets'])=={'full','half'} and all(list(man['sets'][s])==TEX_KEYS for s in man['sets']))
    listed=set(['manifest.json']);hdr=load_sky_source();out['sets']={}
    for s in('full','half'):
        o=out['sets'][s]={'files':{}};tb=0;gpu=0
        for k in TEX_KEYS:
            e=man['sets'][s][k];b=rd(e);listed.add(e['url']);im=Image.open(io.BytesIO(b));tb+=len(b);gpu+=round(e['width']*e['height']*4*4/3)
            ok=len(b)==e['bytes'] and sha8(b)==e['v'] and im.size==(e['width'],e['height']) and im.format=='WEBP' and im.mode=='RGB' and not im.info.get('icc_profile')
            check('%s %s: %dx%d WebP, %d bytes, matches the manifest, no alpha, no profile'%(s,k,e['width'],e['height'],len(b)),ok)
            o['files'][k]={'url':e['url'],'bytes':len(b),'size':e['width'],'quality':e.get('quality')}
            if s=='half':
                f=man['sets']['full'][k];check('half %s is half the linear size of full'%k,e['width']*2==f['width'] and e['height']*2==f['height'])
            if k.endswith('N'):
                m,p=normal_error(source_at(k,e['width']),im.convert('RGB'));ok=m<=NORMAL_MEAN and p<=NORMAL_P99;o['files'][k].update(normalMeanDeg=round(m,3),normalP99Deg=round(p,3))
                name='%s %s normal map against its source at %d px: mean angle <= %g deg and 99th percentile <= %g deg'%(s,k,e['width'],NORMAL_MEAN,NORMAL_P99)
                if ok or not report_only:check(name,ok,'mean %.2f, p99 %.2f'%(m,p))
                else:print('NOT MET (reported only)  '+name+'   mean %.2f, p99 %.2f'%(m,p))
        y=man['shared']['sky'][s];bb=rd(y['base']);gb=rd(y['gain']);listed.update([y['base']['url'],y['gain']['url']]);bi=Image.open(io.BytesIO(bb));gi=Image.open(io.BytesIO(gb))
        check('%s sky: base %dx%d WebP without alpha or profile, gain %dx%d greyscale PNG without profile or gamma, sizes match the manifest'%(s,y['width'],y['height'],y['gain']['width'],y['gain']['height']),
              bi.size==(y['width'],y['height']) and bi.mode=='RGB' and not bi.info.get('icc_profile') and gi.size==(y['gain']['width'],y['gain']['height']) and gi.mode=='L' and not gi.info.get('icc_profile') and 'gamma' not in gi.info
              and len(bb)==y['base']['bytes'] and len(gb)==y['gain']['bytes'] and sha8(bb)==y['base']['v'] and sha8(gb)==y['gain']['v'] and y['width']==(2048 if s=='full' else 1024))
        src=hdr
        while src.shape[1]>y['width']:src=area_half(src)
        m=sky_metrics(src,sky_decode(np.asarray(bi.convert('RGB')),np.asarray(gi),y['k']));o['sky']=dict(m,k=y['k'],baseBytes=len(bb),gainBytes=len(gb),quality=y['base'].get('quality'))
        check('%s sky total energy within 2%% of the source'%s,abs(m['energyRatio']-1)<=.02,'ratio %.4f'%m['energyRatio'])
        check('%s sky mean relative luminance error after ACES at exposure %.2f <= 2%%'%(s,EXPOSURE),m['tonemappedMeanRelError']<=.02,'%.2f%% (sum of |error| over sum of luminance, weighted by solid angle; mean of per-pixel relative error %.2f%%)'%(m['tonemappedMeanRelError']*100,m['tonemappedMeanOfRelError']*100))
        check('%s sky gradient: no banding (5x5-averaged error on the smooth sky <= 2 display levels)'%s,m['smoothSkyLowpassErrMax']<=2.,'max %.2f, 99.9th percentile %.2f, over %.0f%% of the picture'%(m['smoothSkyLowpassErrMax'],m['smoothSkyLowpassErrP999'],m['smoothSkyShare']*100))
        check('%s sky peak within 15%% of the source'%s,abs(m['peakRatio']-1)<=.15,'source %.2f, decoded %.2f'%(m['peakSource'],m['peakDecoded']))
        sx,sy=m['sunSource'];dec=sky_decode(np.asarray(bi.convert('RGB')),np.asarray(gi),y['k']);box=dec[max(0,sy-3):sy+4,max(0,sx-3):sx+4].max()
        check('%s sky orientation unchanged: the source\'s brightest pixel is still at the peak level'%s,box>=.85*m['peakSource'],'decoded maximum within 3 px of the source sun (%d, %d): %.2f'%(sx,sy,box))
        sk=len(bb)+len(gb);gpu+=y['width']*y['height']*8;hb=man['shared']['hand']['bytes'];tot=tb+sk+hb;L=LIMIT[s]
        o.update(textures=tb,skyBytes=sk,hand=hb,bytes=tot,gpuBytes=gpu)
        check('%s set textures <= %d bytes'%(s,L['textures']),tb<=L['textures'],'%d'%tb);check('%s set sky <= %d bytes'%(s,L['sky']),sk<=L['sky'],'%d'%sk)
        check('%s set download in total <= %d bytes'%(s,L['bytes']),tot<=L['bytes'],'%d (%.2f MB)'%(tot,tot/1e6))
        check('%s set estimated GPU memory of the textures <= %.0f MB'%(s,L['gpu']/1e6),gpu<=L['gpu'],'%.1f MB (%.1f MiB)'%(gpu/1e6,gpu/2**20))
        check('%s totals in the manifest are right'%s,man['totals'][s]=={'textures':tb,'sky':sk,'hand':hb,'bytes':tot})
    # hand
    e=man['shared']['hand'];b=rd(e);listed.add(e['url']);S=load_hand_source();D=hand_decode(b)
    check('hand mesh file <= %d bytes and matches the manifest'%HAND_LIMIT,len(b)<=HAND_LIMIT and len(b)==e['bytes'] and sha8(b)==e['v'] and e['format']=='quant16-1','%d bytes'%len(b))
    perr=np.abs(D['position'].astype(np.float64)-S['position']).max()*1000   # the source is in metres (MakeHuman decimetres x 0.1)
    check('hand positions within 0.05 mm (source unit: metre)',perr<=.05,'max %.5f mm'%perr)
    nerr=np.degrees(np.arccos(np.clip((D['normal']*S['normal']/np.maximum(np.linalg.norm(S['normal'],axis=1,keepdims=True),1e-9)).sum(1),-1,1))).max()
    check('hand normals within 0.1 degree',nerr<=.1,'max %.4f deg'%nerr)
    check('hand texture coordinates within 1/20000',np.abs(D['uv']-S['uv']).max()<=5e-5,'max %.2e'%np.abs(D['uv']-S['uv']).max())
    ws=D['skinWeight'].astype(np.float64).sum(1);sw=S['skinWeight']/S['skinWeight'].sum(1,keepdims=True)
    check('hand skin weights sum to 1 for every vertex and are within 1/255 of the source',np.abs(ws-1).max()<=1e-6 and np.abs(D['skinWeight']-sw).max()<=1/255+1e-6,'sum off by at most %.1e, weight off by at most %.4f'%(np.abs(ws-1).max(),np.abs(D['skinWeight']-sw).max()))
    check('hand index buffer, skin indices, vertex count, joints and bone names identical',np.array_equal(D['index'],S['index']) and np.array_equal(D['skinIndex'],S['skinIndex']) and D['count']==S['count'] and D['joints']==S['joints'] and D['bones']==S['bones'],'%d vertices, %d triangles'%(D['count'],len(D['index'])//3))
    out['hand']={'bytes':len(b),'maxPositionErrorMm':float(perr),'maxNormalErrorDeg':float(nerr)}
    # the folder holds exactly the manifest's files, and they are what the pipeline produces from assets_src
    have=set(os.path.relpath(os.path.join(d,f),OUT) for d,_,fs in os.walk(OUT) for f in fs)
    check('shared/assets holds exactly the files the manifest lists',have==listed,'extra %s, missing %s'%(sorted(have-listed),sorted(listed-have)) if have!=listed else '%d files'%len(have))
    import build_assets;files,_=build_assets.build()
    check('the pipeline reproduces every shipped file byte for byte',all(open(os.path.join(OUT,p),'rb').read()==v for p,v in files.items() if os.path.exists(os.path.join(OUT,p))) and set(files)==have)
    out['failed']=fails
    if '--json' in sys.argv:
        p=sys.argv[sys.argv.index('--json')+1];os.makedirs(os.path.dirname(os.path.abspath(p)),exist_ok=True);json.dump(out,open(p,'w'),indent=1)
    print('\n%d checks, %d failed'%(len(rows),len(fails)));print('ASSET CHECKS PASSED' if not fails else 'ASSET CHECKS FAILED: '+'; '.join(fails));sys.exit(1 if fails else 0)
main()
