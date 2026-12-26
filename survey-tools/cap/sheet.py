# sheet.py outdir id... -> outdir/id/sheet.jpg : distinct frames with times
import sys,json,os
from PIL import Image,ImageDraw,ImageChops,ImageStat
out=sys.argv[1];ids=sys.argv[2:]
def small(im):return im.convert('L').resize((im.width//4,im.height//4))
for id in ids:
    d=f'{out}/{id}';r=json.load(open(f'{d}/r.json'))
    if 'frames' not in r: print(id,'no frames',r.get('error'));continue
    keep=[];last=None
    for i,f in enumerate(r['frames']):
        im=Image.open(f"{d}/{f['n']}").convert('RGB');s=small(im)
        nxt=r['frames'][i+1]['t'] if i+1<len(r['frames']) else 1e9
        if last is not None:
            df=ImageChops.difference(s,last);frac=sum(df.histogram()[14:])/(s.width*s.height)
            if frac<0.004: continue
        else: frac=1
        # settle: if next frame comes within 45ms, take the later of the pair
        if nxt-f['t']<45 and i+1<len(r['frames']):
            s2=small(Image.open(f"{d}/{r['frames'][i+1]['n']}").convert('RGB'));d2=ImageChops.difference(s,s2)
            if sum(d2.histogram()[14:])/(s.width*s.height)>0.02: continue
        keep.append((f['t'],im,frac,f['n']));last=s
    r['states']=[{'t':t,'n':nn,'frac':round(fr,3)} for t,_,fr,nn in keep];json.dump(r,open(f'{d}/r.json','w'),indent=1)
    fin=Image.open(f'{d}/final.png').convert('RGB')
    n=min(len(keep),13);sel=keep[:n];w=260 if fin.width<600 else 460;h=int(w*fin.height/fin.width)
    W=Image.new('RGB',((w+8)*(n+1),h+22),'#c22');dr=ImageDraw.Draw(W)
    for i,(t,im,fr,_) in enumerate(sel+[(None,fin,0,0)]):
        W.paste(im.resize((w,h)),(i*(w+8),22));dr.text((i*(w+8)+4,4),(f'{t} ms  ch {fr:.2f}' if t is not None else 'final'),fill='white')
    W.save(f'{d}/sheet.jpg',quality=82);print(id,len(keep),'states',[k[0] for k in keep])
