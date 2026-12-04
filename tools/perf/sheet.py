# Contact sheets of the canonical pictures, one tier beside the other.
#   python3 tools/perf/sheet.py perf/shots/<name> [--tiers low,medium,high] [--crop]
# For every picture found in <dir>/<first tier>/ writes <dir>/sheet_<picture>.jpg: the tiers side by side, each resampled to the
# size of the largest (tiers render at different pixel ratios), with the tier's name above it. With --crop it also writes
# <dir>/crop_<picture>.jpg: the middle of each picture at its own pixels, where the marbles are in the aim and ring views.
import argparse,os
from PIL import Image,ImageDraw
def main():
    ap=argparse.ArgumentParser();ap.add_argument('dir');ap.add_argument('--tiers',default='low,medium,high');ap.add_argument('--crop',action='store_true');a=ap.parse_args()
    tiers=a.tiers.split(',');names=sorted(f for f in os.listdir(os.path.join(a.dir,tiers[0])) if f.endswith('.png'))
    for n in names:
        ims=[Image.open(os.path.join(a.dir,t,n)).convert('RGB') for t in tiers];W=max(i.width for i in ims);H=max(i.height for i in ims);G=12;T=22
        sheet=Image.new('RGB',(W*len(ims)+G*(len(ims)-1),H+T),(24,24,24));d=ImageDraw.Draw(sheet)
        for k,(t,i) in enumerate(zip(tiers,ims)):
            x=k*(W+G);sheet.paste(i if i.size==(W,H) else i.resize((W,H),Image.LANCZOS),(x,T));d.text((x+6,5),'%s  (%d x %d)'%(t,i.width,i.height),fill=(235,235,235))
        out=os.path.join(a.dir,'sheet_'+n[:-4]+'.jpg');sheet.save(out,quality=88);print(out,sheet.size)
        if a.crop:
            cw,ch=(W*len(ims)+G*(len(ims)-1))//len(ims)-G,0
            cs=[];
            for i in ims:
                s=i.width/W;w=int(W*.42*s);h=int(H*.42*s);cx,cy=i.width//2,int(i.height*(.5 if '3_ring' in n else .36 if '4_aim' in n else .5))
                cs.append(i.crop((cx-w//2,cy-h//2,cx+w//2,cy+h//2)).resize((int(W*.42)*2,int(H*.42)*2),Image.LANCZOS))
            cw,ch=cs[0].size;sh=Image.new('RGB',(cw*len(cs)+G*(len(cs)-1),ch+T),(24,24,24));d=ImageDraw.Draw(sh)
            for k,(t,c) in enumerate(zip(tiers,cs)):sh.paste(c,(k*(cw+G),T));d.text((k*(cw+G)+6,5),t+'  (middle of the picture, enlarged 2x)',fill=(235,235,235))
            out=os.path.join(a.dir,'crop_'+n[:-4]+'.jpg');sh.save(out,quality=90);print(out,sh.size)
main()
