import sys
from PIL import Image,ImageDraw
d,out,ids,ws=sys.argv[1],sys.argv[2],sys.argv[3].split(','),sys.argv[4].split(',');h=int(sys.argv[5])
rows=[]
for i in ids:
    t=[]
    for w in ws:
        a=Image.open(f'{d}/{i}-{w}-a.png').convert('RGB');b=Image.open(f'{d}/{i}-{w}-b.png').convert('RGB');m=Image.blend(a,b,.55)
        t.append(m.resize((m.width*h//m.height,h),Image.LANCZOS))
    o=Image.new('RGB',(sum(x.width+6 for x in t),h+14),'red');x0=0
    for x in t:o.paste(x,(x0,14));x0+=x.width+6
    ImageDraw.Draw(o).text((3,1),i+' '+' '.join(ws),fill='white');rows.append(o)
o=Image.new('RGB',(max(r.width for r in rows),sum(r.height for r in rows)),'white');y=0
for r in rows:o.paste(r,(0,y));y+=r.height
o.save(out,quality=84);print(o.size)
