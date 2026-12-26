#!/bin/bash
# serve.sh repo port db
S=/tmp/claude-0/s/465239970310/scratchpad
cd "$1"
exec node -e '
const {spawn}=require("child_process");const [repo,port,db]=process.argv.slice(1);
const e={...process.env,...JSON.parse(require("fs").readFileSync("'$S'/env.json","utf8")),PORT:port,...(process.env.SHA?{GIT_SHA:process.env.SHA}:{}),PLATFORM_INTERNAL_URL:"http://127.0.0.1:"+port,DATABASE_URL:"postgres://usernode:localdev@127.0.0.1:5432/"+db};
if(process.env.MINIO_ENDPOINT){}
for(const k of ["HTTPS_PROXY","HTTP_PROXY","https_proxy","http_proxy"])delete e[k];
const c=spawn("node",["server.js"],{cwd:repo,env:e,stdio:"inherit"});c.on("exit",(x)=>process.exit(x||0));
' "$1" "$2" "$3"
