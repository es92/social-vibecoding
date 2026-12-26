# dstack.py dir out ids : the states of each case as big tiles, four to a row
import sys,json
from PIL import Image,ImageDraw
S='/tmp/claude-0/s/465239970310/scratchpad/'
d,out=sys.argv[1:3];tiles=[]
W=640;H=400
rows=[]
for i in sys.argv[3:]:
    r=json.load(open(f'{S}{d}/{i}/r.json'));st=r.get('states',[]);
    if not st: continue
    st=st[-min(len(st),9):] if len(st)>9 else st
    im=[]
    for s in st+[None]:
        f=Image.open(f"{S}{d}/{i}/{s['n'] if s else 'final.png'}").convert('RGB').resize((W,H));t=Image.new('RGB',(W+6,H+18),'#c22');t.paste(f,(0,18));ImageDraw.Draw(t).text((3,3),f"{i} {s['t'] if s else 'final'} ms",fill='white');im.append(t)
    for k in range(0,len(im),5):
        o=Image.new('RGB',((W+6)*5,H+18),'white')
        for j,t in enumerate(im[k:k+5]):o.paste(t,(j*(W+6),0))
        rows.append(o)
o=Image.new('RGB',((W+6)*5,(H+18)*len(rows)),'white')
for k,r in enumerate(rows):o.paste(r,(0,k*(H+18)))
o.save(out,quality=82);print(o.size)
