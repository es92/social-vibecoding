// HTTP/2 delay proxy (production is HTTP/2, so answers do not queue six at a time).
const http=require('http'),http2=require('http2'),net=require('net'),tls=require('tls'),fs=require('fs');
const HOP=new Set(['connection','keep-alive','transfer-encoding','upgrade','proxy-connection','te','http2-settings','host']);
module.exports=function createProxy(target){
  let cfg={delay:0,hold:null,extra:null};let held=[];const log=[];
  const agent=new http.Agent({keepAlive:true,maxSockets:128});
  const srv=http2.createSecureServer({key:fs.readFileSync(__dirname+'/k.pem'),cert:fs.readFileSync(__dirname+'/c.pem'),allowHTTP1:true},(req,res)=>{
    const t0=Date.now();const api=/^\/api\//.test(req.url);const rec={url:req.url,method:req.method,t0};if(api)log.push(rec);
    const host='localhost:'+srv.address().port;const h={};for(const [k,v] of Object.entries(req.headers))if(!k.startsWith(':')&&!HOP.has(k))h[k]=v;
    h.host=host;h['x-forwarded-proto']='https';if(api)delete h['accept-encoding'];
    const chunks=[];req.on('data',c=>chunks.push(c));req.on('error',()=>{});req.on('end',()=>{
      const up=http.request({host:'127.0.0.1',port:target,path:req.url,method:req.method,headers:h,agent},r=>{
        rec.server=Date.now()-t0;rec.status=r.statusCode;
        const stream=/event-stream/.test(r.headers['content-type']||'');
        const rh={};for(const [k,v] of Object.entries(r.headers))if(!HOP.has(k))rh[k]=v;
        const pipe=()=>{try{rec.t1=Date.now();res.writeHead(r.statusCode,rh);r.pipe(res)}catch{}};
        if(!api||stream)return pipe();
        const body=[];r.on('data',c=>body.push(c));r.on('end',()=>{
          let b=Buffer.concat(body);
          if(/json/.test(rh['content-type']||'')){const s=b.toString('utf8');if(s.includes('"codeChangesPaused":true'))b=Buffer.from(s.replaceAll('"codeChangesPaused":true','"codeChangesPaused":false'));if(cfg.rewrite){const n=cfg.rewrite(req.url,b.toString('utf8'));if(n!=null)b=Buffer.from(n)}}
          if(rh['content-length'])rh['content-length']=String(b.length);
          const send=()=>{try{rec.t1=Date.now();res.writeHead(r.statusCode,rh);res.end(b)}catch{}};
          const d=(cfg.extra&&cfg.extra(req.url))??cfg.delay;const wait=Math.max(0,d-(Date.now()-t0));
          const go=()=>{if(cfg.hold&&cfg.hold.test(req.url)&&req.method==='GET')held.push(send);else send()};
          if(wait)setTimeout(go,wait);else go();
        });
      });
      up.on('error',e=>{try{res.writeHead(502);res.end(String(e))}catch{}});
      if(chunks.length)up.write(Buffer.concat(chunks));up.end();
    });
  });
  srv.on('sessionError',()=>{});srv.on('tlsClientError',()=>{});
  srv.on('upgrade',(req,sock,head)=>{const u=net.connect(target,'127.0.0.1',()=>{let h=`${req.method} ${req.url} HTTP/1.1\r\n`;for(let i=0;i<req.rawHeaders.length;i+=2)h+=`${req.rawHeaders[i]}: ${req.rawHeaders[i+1]}\r\n`;u.write(h+'x-forwarded-proto: https\r\n\r\n');if(head.length)u.write(head);u.pipe(sock);sock.pipe(u)});u.on('error',()=>sock.destroy());sock.on('error',()=>u.destroy())});
  return new Promise(ok=>srv.listen(0,'127.0.0.1',()=>ok({port:srv.address().port,log,set(c){cfg={...cfg,...c}},release(){const h=held;held=[];cfg.hold=null;h.forEach(f=>f())},heldCount:()=>held.length,close(){srv.close()}})));
};
