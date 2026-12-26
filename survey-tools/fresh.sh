#!/bin/bash
# fresh seeded databases for both copies, plus a few obviously made-up channel messages
S=/tmp/claude-0/s/465239970310/scratchpad; PG=postgres://usernode:localdev@127.0.0.1
pkill -f "node server.js"; sleep 1.5
psql $PG/postgres -qc "DROP DATABASE IF EXISTS sv_now" -c "DROP DATABASE IF EXISTS sv_proto" -c "DROP DATABASE IF EXISTS sv_base" -c "CREATE DATABASE sv_base"
(SHA=ed0b6fcb1f3aea3c4e7fbc108b2ed03823d01a33 setsid nohup $S/serve.sh $S/prod 3000 sv_base > $S/seed.log 2>&1 &)
for i in $(seq 1 60); do curl -s -m 2 localhost:3000/health >/dev/null && break; sleep 1; done; sleep 4
psql $PG/sv_base -q <<'SQL'
INSERT INTO chat_messages (app_id,user_id,content,msg_type,thread_type,thread_ref,created_at)
SELECT 1,u.id,m.c,'message','category',(SELECT id FROM app_category_registry WHERE app_id=1 AND topic_handle='onboarding' LIMIT 1),now()-m.t
FROM (VALUES ('staging-demo-general-ada','[Example] Two people asked where the sign-up link went.',interval '52 min'),('staging-demo-general-lin','[Example] It is under the first card now. I will write that down.',interval '47 min'),('usernode-capture','[Example] Could the first card say it?',interval '40 min'),('staging-demo-general-ada','[Example] That would help. I can file it.',interval '31 min'),('staging-demo-general-lin','[Example] Filed. Thanks both.',interval '12 min')) m(n,c,t) JOIN users u ON u.username=m.n ORDER BY m.t DESC;
SQL
pkill -f "node server.js"; sleep 2
psql $PG/sv_base -qc "UPDATE conversation_members SET last_read_message_id=157 WHERE user_id=2147482996 AND conversation_id=21" -c "UPDATE conversation_members SET last_read_message_id=(SELECT max(id) FROM conversation_messages WHERE conversation_id=20) WHERE user_id=2147482996 AND conversation_id=20"
psql $PG/postgres -qc "CREATE DATABASE sv_now TEMPLATE sv_base" -c "CREATE DATABASE sv_proto TEMPLATE sv_base"
(SHA=ed0b6fcb1f3aea3c4e7fbc108b2ed03823d01a33 setsid nohup $S/serve.sh $S/prod 3000 sv_now > $S/server.log 2>&1 &)
(SHA=1111111111111111111111111111111111111111 setsid nohup $S/serve.sh $S/proto 3001 sv_proto > $S/server2.log 2>&1 &)
for p in 3000 3001; do for i in $(seq 1 60); do curl -s -m 2 localhost:$p/health >/dev/null && break; sleep 1; done; done
sed "s#env.DATABASE_URL#(process.env.DBU||env.DATABASE_URL)#" $S/signin.js > $S/signin2.js
mkdir -p $S/state3000 $S/state3001
DBU=$PG/sv_now node $S/signin2.js http://localhost:3000 $S/state3000 | grep -c '"user"'; DBU=$PG/sv_proto node $S/signin2.js http://localhost:3001 $S/state3001 | grep -c '"user"'
