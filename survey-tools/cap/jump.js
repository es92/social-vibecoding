const {chromium}=require('playwright');const createProxy=require('./proxy');const fs=require('fs');const {execSync}=require('child_process');
const T=+(process.env.TARGET||3000),DB=T===3000?'sv_now':'sv_proto';
(async()=>{const b=await chromium.launch({args:['--ignore-certificate-errors']});
for(const [cpu,delay,dev] of JSON.parse(process.argv[2])){
execSync(`psql postgres://usernode:localdev@127.0.0.1/${DB} -qc "update conversation_members m set last_read_message_id=b.v from (select ${process.env.LR||157} v) b where m.user_id=2147482996 and m.conversation_id=21"`);
const px=await createProxy(T);const o='https://localhost:'+px.port;const st=JSON.parse(fs.readFileSync('../state'+T+'/member.json'));st.origins.forEach(x=>{x.origin=o});
const c=await b.newContext({viewport:dev==='d'?{width:1280,height:800}:{width:390,height:844},isMobile:dev!=='d',hasTouch:dev!=='d',storageState:st,serviceWorkers:'block',ignoreHTTPSErrors:true});const pg=await c.newPage();
await pg.goto(o+'/#messages');await pg.waitForTimeout(3500);px.set({delay});const cdp=await c.newCDPSession(pg);if(cpu>1)await cdp.send('Emulation.setCPUThrottlingRate',{rate:cpu});
await pg.evaluate(()=>{window.__m=[];const t0=performance.now();let last='';const f=()=>{const sc=document.querySelector('#messages-screen .messages-thread-pane .messages-thread-scroll');if(sc){const r=sc.getBoundingClientRect();const first=[...sc.querySelectorAll('.messages-message[data-message-id]')].find(e=>{const q=e.getBoundingClientRect();return q.top>=r.top-4});const n=first?first.textContent.match(/line (\d+)/)?.[1]:null;const count=sc.querySelectorAll('.messages-message[data-message-id]').length;const k='first visible line '+n+' of '+count+' drawn, scrollTop '+Math.round(sc.scrollTop);if(k!==last){last=k;window.__m.push([Math.round(performance.now()-t0),k])}}requestAnimationFrame(f)};f();document.querySelector('[data-inbox-row="person:21"]').click()});
await pg.waitForTimeout(cpu>1?6000:4000);console.log('## cpu',cpu,'delay',delay,dev||'phone');console.log((await pg.evaluate(()=>window.__m)).map(x=>x.join(' ')).join('\n'));await c.close();px.close()}
await b.close()})();
