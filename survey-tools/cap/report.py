# report.py id... : states and tracked movement, now against could, from the timing pass
import json,sys,os
S='/tmp/claude-0/s/465239970310/scratchpad'
for i in sys.argv[1:]:
    for d in (os.environ.get('D') or 't3000,t3001').split(','):
        p=f'{S}/{d}/{i}/r.json'
        if not os.path.exists(p): continue
        r=json.load(open(p))
        if 'frames' not in r: print(i,d,'ERR',r.get('error','')[:80]);continue
        print(f"== {i} {d} shifts {sum(s['v'] for s in r['shifts']):.3f} states",[(s['t'],s['frac']) for s in r.get('states',[])])
        seq={}
        for t,n,v in r.get('track',[]): seq.setdefault(n,[]).append((t,v))
        for n,v in seq.items(): print('   ',n,' '.join(f'{t}:{x}' for t,x in v)[:420])
