#!/bin/bash
# start what the survey needs after the machine was restarted
S=/tmp/claude-0/s/465239970310/scratchpad
service postgresql start >/dev/null 2>&1
U=$(python3 -c "import json;e=json.load(open('$S/env.json'));print(e.get('MINIO_ROOT_USER') or e.get('MINIO_ACCESS_KEY') or '')"); P=$(python3 -c "import json;e=json.load(open('$S/env.json'));print(e.get('MINIO_ROOT_PASSWORD') or e.get('MINIO_SECRET_KEY') or '')")
pgrep -f gobuild/minio >/dev/null || (MINIO_ROOT_USER=$U MINIO_ROOT_PASSWORD=$P setsid nohup $S/gobuild/minio server $S/minio-data --address 127.0.0.1:9000 > $S/minio.log 2>&1 &)
pgrep -f fakeapp.js >/dev/null || (setsid nohup node $S/cap/fakeapp.js >/dev/null 2>&1 &)
sleep 2; curl -s -o /dev/null -w "minio %{http_code}\n" http://127.0.0.1:9000/minio/health/live; curl -s -o /dev/null -w "fake %{http_code}\n" http://127.0.0.1:4555/
