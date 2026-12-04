# Shared by build_assets.py and check_assets.py: the encodings of the shipped assets, written once so that the pipeline, the checker
# and src/assets.js (which mirrors the two decoders in JavaScript) agree.
#
# SKY ("gainmap-1"). The source is a linear HDR equirectangular photo. It is stored as
#   base  W x H lossy WebP, 8-bit sRGB-encoded colour, = hdr / gain, always within 0..1
#   gain  w x h 8-bit greyscale PNG (w = W/GAIN_F), value g; log2(gain) = g / 255 * k   (k is in the manifest)
# Decoder, per output pixel (x, y):
#   g  = bilinear sample of the gain image at pixel centres ((x+.5)/F-.5, (y+.5)/F-.5), wrapping in x and clamping in y
#   gi = floor(g * 16 + .5)                         (the interpolated value is snapped to 1/16 of a step so a lookup table can be used)
#   hdr = srgb_to_linear(base / 255) * 2 ^ (gi / 16 / 255 * k)
# The gain is 1 (g = 0) wherever the photo is not brighter than HEADROOM, so the base is the plain photo there and the gain image is
# mostly black; it rises smoothly around the sun and the brightest clouds.
#
# HAND ("quant16-1"), one little-endian file:
#   u32 magic 'MHND' (0x444E484D), u32 header length n, n bytes of JSON padded with spaces to a multiple of 4, then the arrays in this
#   order without padding: index u16 x 3T, position u16 x 3N (0..65535 across the bounding box in the header), normal u16 x 2N
#   (octahedral), uv u16 x 2N (0..65535 across uvMin..uvMax), skinIndex u8 x 4N, skinWeight u8 x 4N (the four always sum to 255).
import io,json,struct,base64,hashlib,os
import numpy as np
from PIL import Image
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC=os.path.join(ROOT,'assets_src');OUT=os.path.join(ROOT,'shared','assets')
TEX_KEYS=['dirtD','dirtN','dirtA','grassD','grassN','grassA','skinD','skinN','skinR']
SRC_FILE={'dirtD':'dirt_diff','dirtN':'dirt_nor','dirtA':'dirt_arm','grassD':'grass_diff','grassN':'grass_nor','grassA':'grass_arm','skinD':'skin_diff','skinN':'skin_nor','skinR':'skin_rough'}
GAIN_F=8;HEADROOM=.92;EXPOSURE=.74

# ---------- colour ----------
def srgb_to_lin(c):c=np.asarray(c,dtype=np.float64);return np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
def lin_to_srgb(c):c=np.clip(np.asarray(c,dtype=np.float64),0,None);return np.where(c<=.0031308,c*12.92,1.055*c**(1/2.4)-.055)
LIN_LUT=srgb_to_lin(np.arange(256)/255.)
def luminance(rgb):return rgb[...,0]*.2126+rgb[...,1]*.7152+rgb[...,2]*.0722
def aces(rgb,exposure=EXPOSURE):
    # three.js r160 ACESFilmicToneMapping, as the game applies it (renderer.toneMappingExposure = 0.74); returns linear display values 0..1
    A=np.array([[.59719,.35458,.04823],[.07600,.90834,.01566],[.02840,.13383,.83777]]);B=np.array([[1.60475,-.53108,-.07367],[-.10208,1.10813,-.00605],[-.00327,-.07276,1.07602]])
    v=(rgb*(exposure/.6))@A.T;v=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081);return np.clip(v@B.T,0,1)
def solid_angle(H,W):
    # weight of every pixel of an equirectangular image, summing to 1
    w=np.cos((np.arange(H)+.5)/H*np.pi-np.pi/2);return np.repeat((w/w.sum()/W)[:,None],W,1)

# ---------- sky ----------
def load_sky_source():
    m=np.asarray(Image.open(os.path.join(SRC,'sky_m.png')).convert('RGB'),dtype=np.float64);e=np.asarray(Image.open(os.path.join(SRC,'sky_e.png')).convert('L'),dtype=np.float64)
    return (m+.5)*np.exp2(e-136)[...,None]          # exactly what the previous loader produced
def area_half(a):
    # 2x2 box filter in linear light: the half-size source
    H,W=a.shape[:2];return a.reshape(H//2,2,W//2,2,-1).mean((1,3))
def upsample_gain(g,W,H,F=GAIN_F):
    # the decoder's bilinear interpolation of the gain image (see the header), returning gi (integers, 1/16 steps)
    h,w=g.shape;g=g.astype(np.float64)
    sx=(np.arange(W)+.5)/F-.5;x0=np.floor(sx).astype(int);fx=sx-x0;xa=x0%w;xb=(x0+1)%w
    sy=(np.arange(H)+.5)/F-.5;y0=np.floor(sy).astype(int);fy=sy-y0;ya=np.clip(y0,0,h-1);yb=np.clip(y0+1,0,h-1)
    rows=g[ya]*(1-fy)[:,None]+g[yb]*fy[:,None]
    v=rows[:,xa]*(1-fx)[None,:]+rows[:,xb]*fx[None,:]
    return np.floor(v*16+.5).astype(np.int64)
def sky_decode(base8,gain8,k):
    gi=upsample_gain(gain8,base8.shape[1],base8.shape[0]);return LIN_LUT[base8]*np.exp2(gi/16/255*k)[...,None]
def sky_encode(hdr,quality):
    """-> (base webp bytes, gain png bytes, k, gain size)"""
    from scipy import ndimage as ndi
    H,W=hdr.shape[:2];h,w=H//GAIN_F,W//GAIN_F
    need=np.log2(np.maximum(hdr.max(2)/HEADROOM,1))                       # log2 of the gain each pixel needs
    blockmax=lambda a:a.reshape(h,GAIN_F,w,GAIN_F).max((1,3))
    # A texel of the gain image must cover every pixel its bilinear footprint reaches (its own block and the eight around it): then the
    # interpolated gain is never too small. A wider, blurred copy is laid over that so the gain fades in gently instead of in facets.
    cover=ndi.maximum_filter(blockmax(need),size=3,mode=('nearest','wrap'))
    soft=ndi.gaussian_filter(ndi.maximum_filter(cover,size=3,mode=('nearest','wrap')),1.,mode=('nearest','wrap'))
    lo=np.maximum(cover,soft);lo[lo<.02]=0
    k=max(1.,float(np.ceil(lo.max()*100)/100));g8=np.clip(np.ceil(lo/k*255-1e-9),0,255).astype(np.uint8)
    assert (upsample_gain(g8,W,H)/16/255*k>=need-.05).all(),'gain map does not cover the source'   # .05 is well inside the headroom
    gi=upsample_gain(g8,W,H);base=np.clip(hdr/np.exp2(gi/16/255*k)[...,None],0,1)
    b8=np.clip(np.round(lin_to_srgb(base)*255),0,255).astype(np.uint8)
    return webp_bytes(Image.fromarray(b8,'RGB'),quality),png_bytes(Image.fromarray(g8,'L')),float(k),(w,h)
def sky_metrics(src,dec):
    """error of a decoded sky against the HDR source at the same resolution"""
    H,W=src.shape[:2];sa=solid_angle(H,W);Ys=luminance(src);Yd=luminance(dec)
    ts=aces(src);td=aces(dec);Ts=luminance(ts);Td=luminance(td)
    d8=np.abs(np.round(lin_to_srgb(td)*255)-np.round(lin_to_srgb(ts)*255))   # what the screen shows, 8-bit steps
    top=slice(0,H//2)                                                        # the sky half (above the horizon)
    # banding: where the source sky is smooth (no step above 1.5 display levels within 9 pixels), the error averaged over 5x5 pixels
    # is what the eye would see as bands or blotches; pixel noise averages out of it
    from scipy import ndimage as ndi
    Ls=lin_to_srgb(Ts)*255;Ld=lin_to_srgb(Td)*255;gy,gx=np.gradient(Ls)
    smooth=ndi.maximum_filter(np.hypot(gx,gy),size=9)<1.5;smooth[H//2:]=False
    low=np.abs(ndi.uniform_filter(Ld-Ls,5))[smooth] if smooth.any() else np.zeros(1)
    return {'energyRatio':float((Yd*sa).sum()/(Ys*sa).sum()),
            'tonemappedMeanRelError':float((np.abs(Td-Ts)*sa).sum()/(Ts*sa).sum()),
            'tonemappedMeanOfRelError':float((np.abs(Td-Ts)/np.maximum(Ts,.02)*sa).sum()),
            'display8MeanAbs':float(d8.mean()),'display8P99':float(np.percentile(d8,99)),'display8Max':float(d8.max()),
            'skyHalfDisplay8P999':float(np.percentile(d8[top],99.9)),
            'smoothSkyShare':float(smooth.mean()),'smoothSkyLowpassErrP999':float(np.percentile(low,99.9)),'smoothSkyLowpassErrMax':float(low.max()),
            'peakSource':float(src.max()),'peakDecoded':float(dec.max()),'peakRatio':float(dec.max()/src.max()),
            'sunSource':[int(v) for v in np.unravel_index(Ys.argmax(),Ys.shape)][::-1],'sunDecoded':[int(v) for v in np.unravel_index(Yd.argmax(),Yd.shape)][::-1]}

# ---------- images ----------
def webp_bytes(im,quality,lossless=False):
    b=io.BytesIO();im.save(b,'WEBP',quality=quality,method=6,lossless=lossless,exact=False);return b.getvalue()
def png_bytes(im):
    b=io.BytesIO();im.save(b,'PNG',optimize=True);return b.getvalue()
def open_rgb(data_or_path):
    im=Image.open(io.BytesIO(data_or_path) if isinstance(data_or_path,(bytes,bytearray)) else data_or_path);return im.convert('RGB')
def source_at(key,size):
    """the source picture of a texture, resampled to size x size (Lanczos) when it is larger; the arm maps lose their unused blue channel"""
    im=open_rgb(os.path.join(SRC,SRC_FILE[key]+'.jpg'))
    if im.width!=size:im=im.resize((size,size),Image.LANCZOS)
    return im
def prepare(key,im):
    # ground "arm" maps: red = ambient occlusion, green = roughness, blue unused by the shader. Blue is replaced by green, which removes
    # most of the colour difference the encoder would otherwise spend bytes on. skinR: only green (roughness) is read by the material.
    if key in('dirtA','grassA'):
        a=np.asarray(im).copy();a[...,2]=a[...,1];return Image.fromarray(a,'RGB')
    return im
def normal_error(src_im,dec_im):
    def n(im):
        v=np.asarray(im,dtype=np.float64)/127.5-1;return v/np.maximum(np.linalg.norm(v,axis=2,keepdims=True),1e-9)
    d=np.degrees(np.arccos(np.clip((n(src_im)*n(dec_im)).sum(2),-1,1)));return float(d.mean()),float(np.percentile(d,99))

# ---------- hand ----------
MAGIC=0x444E484D
def oct_encode(n):
    n=n/np.maximum(np.abs(n).sum(1,keepdims=True),1e-12);x,y,z=n[:,0],n[:,1],n[:,2]
    neg=z<0;ox=np.where(neg,(1-np.abs(y))*np.where(x>=0,1,-1),x);oy=np.where(neg,(1-np.abs(x))*np.where(y>=0,1,-1),y)
    return np.clip(np.round((np.stack([ox,oy],1)*.5+.5)*65535),0,65535).astype('<u2')
def oct_decode(q):
    f=q.astype(np.float64)/65535*2-1;x,y=f[:,0],f[:,1];z=1-np.abs(x)-np.abs(y);t=np.maximum(-z,0)
    x=x+np.where(x>=0,-t,t);y=y+np.where(y>=0,-t,t);n=np.stack([x,y,z],1);return n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-12)
def load_hand_source():
    D=json.load(open(os.path.join(SRC,'hand.json')));arr=lambda k,t:np.frombuffer(base64.b64decode(D[k]),dtype=t)
    return {'count':D['count'],'position':arr('position','<f4').reshape(-1,3),'normal':arr('normal','<f4').reshape(-1,3),'uv':arr('uv','<f4').reshape(-1,2),
            'skinIndex':arr('skinIndex','<u2').reshape(-1,4),'skinWeight':arr('skinWeight','<f4').reshape(-1,4),'index':arr('index','<u4'),'joints':D['joints'],'bones':D['bones']}
def hand_encode(S):
    N=S['count'];P=S['position'].astype(np.float64);lo=P.min(0);hi=P.max(0)
    qp=np.clip(np.round((P-lo)/(hi-lo)*65535),0,65535).astype('<u2')
    uv=S['uv'].astype(np.float64);ulo=uv.min(0);uhi=uv.max(0);quv=np.clip(np.round((uv-ulo)/(uhi-ulo)*65535),0,65535).astype('<u2')
    w=S['skinWeight'].astype(np.float64);w=w/w.sum(1,keepdims=True)*255;qw=np.floor(w).astype(np.int64);rem=w-qw
    for i in range(N):                                   # largest remainder: the four bytes sum to exactly 255
        for j in np.argsort(-rem[i])[:255-qw[i].sum()]:qw[i,j]+=1
    assert (qw.sum(1)==255).all() and S['index'].max()<65536 and S['skinIndex'].max()<256
    head={'format':'quant16-1','count':N,'tris':len(S['index'])//3,'posMin':[float(v) for v in lo],'posMax':[float(v) for v in hi],'uvMin':[float(v) for v in ulo],'uvMax':[float(v) for v in uhi],
          'unit':'metre','joints':S['joints'],'bones':S['bones']}
    hj=json.dumps(head,separators=(',',':')).encode();hj+=b' '*(-len(hj)%4)
    return struct.pack('<II',MAGIC,len(hj))+hj+S['index'].astype('<u2').tobytes()+qp.tobytes()+oct_encode(S['normal'].astype(np.float64)).tobytes()+quv.tobytes()+S['skinIndex'].astype('u1').tobytes()+qw.astype('u1').tobytes()
def hand_decode(b):
    magic,n=struct.unpack_from('<II',b,0);assert magic==MAGIC;H=json.loads(b[8:8+n].decode());N=H['count'];T=H['tris'];o=8+n
    def take(dt,cnt,cols):
        nonlocal o;a=np.frombuffer(b,dtype=dt,count=cnt*cols,offset=o).reshape(-1,cols);o+=a.nbytes;return a
    idx=take('<u2',T,3).reshape(-1);qp=take('<u2',N,3);qn=take('<u2',N,2);quv=take('<u2',N,2);si=take('u1',N,4);sw=take('u1',N,4);assert o==len(b)
    lo,hi=np.array(H['posMin']),np.array(H['posMax']);ulo,uhi=np.array(H['uvMin']),np.array(H['uvMax'])
    return {'count':N,'position':(lo+qp/65535*(hi-lo)).astype(np.float32),'normal':oct_decode(qn).astype(np.float32),'uv':(ulo+quv/65535*(uhi-ulo)).astype(np.float32),
            'skinIndex':si.astype(np.uint16),'skinWeight':(sw/255).astype(np.float32),'index':idx.astype(np.uint32),'joints':H['joints'],'bones':H['bones']}
def sha8(b):return hashlib.sha256(b).hexdigest()[:8]
