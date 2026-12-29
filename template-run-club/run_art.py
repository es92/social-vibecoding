import math
import os,re,sys
S=(sys.argv[1] if len(sys.argv)>1 else 'run-art')+'/'
os.makedirs(S,exist_ok=True)
SKY='<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FAD3AC"/><stop offset="1" stop-color="#FDEBD2"/></linearGradient></defs>'
def tree(x,y,s,c='#D9782F',o='.16'):
    return f'<g transform="translate({x} {y}) scale({s})"><path d="M0 0V-78M2 -50l24 -30" stroke="#6B4632" stroke-width="12" stroke-linecap="round" fill="none"/><circle cx="-34" cy="-104" r="42" fill="{c}"/><circle cx="36" cy="-108" r="44" fill="{c}"/><circle cx="0" cy="-146" r="50" fill="{c}"/><circle cx="18" cy="-156" r="22" fill="#fff" opacity="{o}"/></g>'
def runner(x,y,s,shirt,skin,hair,shorts='#2B211C',shoe='#FFFDF9',bun=False,alt=False):
    leg=(f'<path d="M0 -92L30 -62L20 -18" stroke="{skin}"/><path d="M20 -16h20" stroke="{shoe}" stroke-width="13"/>', f'<path d="M0 -92L-10 -48L-50 -46" stroke="{skin}"/><path d="M-54 -50v18" stroke="{shoe}" stroke-width="13"/>')
    if alt: leg=(f'<path d="M0 -92L22 -54L46 -16" stroke="{skin}"/><path d="M46 -14h19" stroke="{shoe}" stroke-width="13"/>', f'<path d="M0 -92L-16 -50L-46 -22" stroke="{skin}"/><path d="M-50 -24l10 15" stroke="{shoe}" stroke-width="13"/>')
    hairx=f'<path d="M4 -190a19 19 0 0 1 36 -4c-6 4 -14 3 -20 1c-2 6 -4 12 -9 14a19 19 0 0 1 -7 -11z" fill="{hair}"/>'+(f'<circle cx="0" cy="-196" r="9" fill="{hair}"/>' if bun else '')
    return f'''<g transform="translate({x} {y}) scale({s})"><g fill="none" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"><path d="M12 -148L-14 -124L2 -104" stroke="{skin}"/>{leg[1]}<path d="M0 -92L{'-8 -66' if alt else '-6 -66'}M0 -92L{'14 -72' if alt else '20 -72'}" stroke="{shorts}" stroke-width="23"/>{leg[0]}<path d="M0 -92L{'12 -74' if alt else '18 -74'}" stroke="{shorts}" stroke-width="22"/><path d="M2 -98L13 -146" stroke="{shirt}" stroke-width="31"/><path d="M15 -164V-172" stroke="{skin}" stroke-width="12"/></g><circle cx="22" cy="-184" r="18" fill="{skin}"/>{hairx}<g fill="none" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"><path d="M14 -146L22 -118L48 -132" stroke="{skin}"/><path d="M14 -146L18 -130" stroke="{shirt}" stroke-width="17"/></g></g>'''
def scene(w=1600,h=560,run=None,dx=0):
    b=f'{SKY}<rect width="{w}" height="{h}" fill="url(#s)"/><circle cx="1230" cy="190" r="120" fill="#F2B544" opacity=".25"/><circle cx="1230" cy="190" r="74" fill="#F2B544"/><path d="M-10 330C200 250 420 285 640 310S1100 260 1330 290S1540 285 1610 270V600H-10z" fill="#CBD8BA"/>'
    b+=''.join(tree(x,y,s,c) for x,y,s,c in [(150,322,.5,'#E79A3C'),(505,320,.42,'#8FA98A'),(585,322,.52,'#D9782F'),(1010,312,.45,'#8FA98A'),(1085,306,.5,'#E79A3C'),(1440,304,.55,'#C2512E')])
    b+='<path d="M-10 352C260 318 520 362 800 346S1340 318 1610 350V430H-10z" fill="#9CC3C4"/><g stroke="#FFFDF9" stroke-width="6" stroke-linecap="round" opacity=".65"><path d="M330 366h70M470 382h44M760 368h84M930 384h50M1240 362h70M1370 380h44M120 380h60"/></g>'
    b+='<path d="M-10 400C300 384 560 404 820 396S1330 386 1610 402V600H-10z" fill="#8DAA7C"/><path d="M-10 420C300 404 560 422 820 416S1330 408 1610 422V476C1330 464 1080 470 820 472S300 462 -10 476z" fill="#E3C49C"/>'
    b+=tree(395,410,1.0)+tree(1385,408,1.12,'#C2512E')
    b+=(run or '')
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" preserveAspectRatio="xMidYMax slice">{b}</svg>'
R=runner(640,450,.98,'#3F6B45','#8A5A3C','#2B211C',alt=True)+runner(790,456,1.05,'#C2512E','#E8B48C','#5B3A2E',bun=True)+runner(950,450,1.0,'#F2B544','#5E3B28','#1E1613',shorts='#3F6B45',alt=True)+runner(1110,456,1.04,'#FFFDF9','#F0C4A0','#8A4A2E',shorts='#7C3B24',shoe='#C2512E')
open(S+'run-porch.svg','w').write(scene(run=R).replace('<g transform="translate(1440 304) scale(0.55)">','<g transform="translate(1500 306) scale(0.45)">'))
def wrap(w,h,b,vb=None):return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="{vb or f"0 0 {w} {h}"}" preserveAspectRatio="xMidYMid slice">{b}</svg>'
inner=scene(run=R);inner=inner[inner.index('>')+1:-6]
open(S+'run-photo.svg','w').write(wrap(900,540,inner,'560 140 660 396'))
route='<rect width="900" height="540" fill="#CBD8BA"/><path d="M-20 60C160 20 260 150 420 130S700 20 930 90V230C720 170 620 270 430 262S150 180 -20 210z" fill="#9CC3C4"/><g stroke="#E3C49C" stroke-width="20" fill="none"><path d="M-20 420L930 350M220 560L300 230M660 560L600 240"/></g>'+''.join(tree(x,y,s,c) for x,y,s,c in [(90,370,.5,'#8DAA7C'),(420,510,.55,'#E79A3C'),(520,350,.4,'#8DAA7C'),(810,500,.6,'#D9782F'),(120,530,.45,'#E79A3C')])+'<path d="M180 470C120 380 170 290 290 300S470 330 590 290S780 290 760 400S600 500 470 440S260 540 180 470z" fill="none" stroke="#C2512E" stroke-width="15" stroke-linejoin="round" stroke-dasharray="2 27" stroke-linecap="round"/><g transform="translate(180 470)"><path d="M0 0C-46 -56 -44 -112 0 -114S46 -56 0 0z" fill="#C2512E"/><circle cy="-70" r="17" fill="#FFFDF9"/></g><g transform="translate(590 290)"><circle r="21" fill="#FFFDF9"/><circle r="11" fill="#3F6B45"/></g>'
open(S+'run-route.svg','w').write(wrap(900,540,route))
track='<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FAD3AC"/><stop offset="1" stop-color="#FDEBD2"/></linearGradient></defs><rect width="900" height="540" fill="url(#s)"/><path d="M-10 250C200 200 420 230 620 225S860 210 910 220V560H-10z" fill="#8DAA7C"/>'+tree(110,262,.7)+tree(790,258,.8,'#E79A3C')+tree(690,250,.5,'#8FA98A')+'<path d="M-10 300H910V560H-10z" fill="#C2512E"/><g stroke="#FFF6E8" stroke-width="6"><path d="M-10 345H910M-10 400H910M-10 465H910"/></g>'+runner(280,395,1.1,'#F2B544','#5E3B28','#1E1613',shorts='#2B211C')+runner(460,460,1.2,'#3F6B45','#E8B48C','#5B3A2E',shorts='#2B211C',bun=True,alt=True)+runner(650,395,1.1,'#FFFDF9','#8A5A3C','#2B211C',shorts='#7C3B24')
open(S+'run-track.svg','w').write(wrap(900,540,track))
MAPS={'notice':{'#FAD3AC':'#D3E2DE','#FDEBD2':'#EEF2E8','#CBD8BA':'#C3D3C4','#9CC3C4':'#8FB3C6','#8DAA7C':'#7F9F8B','#E3C49C':'#DCCFB6','#C2512E':'#C2331F','#D9782F':'#24406E','#E79A3C':'#F0B93A','#8FA98A':'#6F9484','#F2B544':'#F3C247','#3F6B45':'#24406E'},
'field':{'#FAD3AC':'#8CCBFF','#FDEBD2':'#D6EDFF','#CBD8BA':'#A9E8BC','#9CC3C4':'#4C9DF2','#8DAA7C':'#58C777','#E3C49C':'#FFE29A','#C2512E':'#FF6B5E','#D9782F':'#FF6B5E','#E79A3C':'#FFD23F','#8FA98A':'#8FE3BF','#F2B544':'#FFD23F','#3F6B45':'#3B5BDB'}}
MAPS={'noticeboard':MAPS['notice'],'fieldday':MAPS['field']}
for n in ('porch','route','track','photo'):
    base=open(S+f'run-{n}.svg').read()
    for k,m in MAPS.items():
        out=f'run-{k}.svg' if n=='porch' else f'run-{n}-{k}.svg'
        open(S+out,'w').write(re.sub('#[0-9A-Fa-f]{6}',lambda x:m.get(x.group().upper(),x.group()),base))
