import json,sys
g=json.load(open(sys.argv[1]));page=sys.argv[2];keys=sys.argv[3].split('|')
for w in sorted({int(k.rsplit('-',1)[1]) for k in g if k.rsplit('-',1)[0]==page}):
    print(w,' '.join(f"{q.strip()[:26]}={[tuple(r[2:6]) for r in g[f'{page}-{w}'] if q in r[1] or (len(r)>7 and q in str(r[7]))][:3]}" for q in keys))
