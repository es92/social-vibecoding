#!/bin/bash
S=/tmp/claude-0/s/465239970310/scratchpad; R=/home/user/social-vibecoding
mkdir -p $S/proto
(cd $R && tar cf - --exclude=./node_modules --exclude=./frontend/node_modules --exclude=./.git --exclude=./public/index.html --exclude=./public/shell --exclude=./public.precompressed .) | (cd $S/proto && tar xf -)
cp $R/public/sw.js $S/proto/public/sw.js
ln -sfn $R/node_modules $S/proto/node_modules; [ -e $S/proto/frontend/node_modules ] || ln -s $R/frontend/node_modules $S/proto/frontend/node_modules
cd $S/proto; export GIT_SHA=1111111111111111111111111111111111111111
node frontend/scripts/build-shell.mjs --keep-prerender >$S/pb.log 2>&1 && node scripts/build-tailwind.js >>$S/pb.log 2>&1 && node scripts/minify-legacy-assets.js >>$S/pb.log 2>&1 && node frontend/scripts/build-shell.mjs --document >>$S/pb.log 2>&1 && node scripts/build-shell-release.js >>$S/pb.log 2>&1 && node scripts/precompress-static-assets.js >>$S/pb.log 2>&1 || { echo BUILD FAILED; tail -n 30 $S/pb.log; exit 1; }
pkill -f "proto 3001" ; for p in $(lsof -ti tcp:3001 -s tcp:listen 2>/dev/null); do kill $p; done; sleep 1
(SHA=$GIT_SHA setsid nohup $S/serve.sh $S/proto 3001 sv_proto > $S/server2.log 2>&1 &)
for i in $(seq 1 40); do curl -s -m 2 localhost:3001/health >/dev/null && break; sleep 1; done; echo proto up $i
