# Compares two sets of canonical pictures (directories written by shots.py, one tier each).
#   python3 tools/perf/compare.py A B [--out DIR] [--max-mean 1.0 --max-p99 8 [--only 1280x720]]
# Prints, per picture present in both, the mean absolute difference and the 99th percentile of the absolute difference over all
# pixels and channels (0-255 scale), and writes a contact sheet per picture: A | B | difference x8. When the two pictures differ in
# size (different pixel-ratio caps), B is resampled to A's size first and the row says so. With --max-mean/--max-p99 the exit code is
# 1 when a picture (whose name contains --only, if given) exceeds a limit.
import argparse,os,sys
import numpy as np
from PIL import Image
def main():
    ap=argparse.ArgumentParser();ap.add_argument('a');ap.add_argument('b');ap.add_argument('--out');ap.add_argument('--max-mean',type=float);ap.add_argument('--max-p99',type=float);ap.add_argument('--only',default='');a=ap.parse_args()
    out=a.out or os.path.join(a.b.rstrip('/'),'_vs_'+'_'.join(os.path.abspath(a.a).split(os.sep)[-2:]));os.makedirs(out,exist_ok=True)
    names=sorted(f for f in os.listdir(a.a) if f.endswith('.png') and os.path.exists(os.path.join(a.b,f)));ok=True
    if not names:print('no pictures in common');sys.exit(2)
    print('%-24s %10s %8s %8s  %s'%('picture','mean abs','p99','max','note'))
    for f in names:
        A=Image.open(os.path.join(a.a,f)).convert('RGB');B=Image.open(os.path.join(a.b,f)).convert('RGB');note=''
        if B.size!=A.size:note='B resampled from %dx%d to %dx%d'%(B.size+A.size);B=B.resize(A.size,Image.LANCZOS)
        d=np.abs(np.asarray(A,dtype=np.int16)-np.asarray(B,dtype=np.int16));m=float(d.mean());p=float(np.percentile(d,99));gated=a.only in f
        bad=gated and ((a.max_mean is not None and m>a.max_mean) or (a.max_p99 is not None and p>a.max_p99))
        if bad:ok=False;note+=' OVER LIMIT'
        print('%-24s %10.3f %8.1f %8d  %s'%(f[:-4],m,p,int(d.max()),note.strip()))
        sheet=Image.new('RGB',(A.width*3,A.height));sheet.paste(A,(0,0));sheet.paste(B,(A.width,0));sheet.paste(Image.fromarray(np.clip(d*8,0,255).astype(np.uint8)),(A.width*2,0))
        if sheet.width>3000:sheet=sheet.resize((3000,round(sheet.height*3000/sheet.width)),Image.LANCZOS)
        sheet.save(os.path.join(out,f[:-4]+'.jpg'),quality=88)
    print('contact sheets in',out);sys.exit(0 if ok else 1)
main()
