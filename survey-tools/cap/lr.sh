for d in sv_now sv_proto; do psql postgres://usernode:localdev@127.0.0.1/$d -qc "update conversation_members set last_read_message_id=$1 where user_id=2147482996 and conversation_id=21"; done
