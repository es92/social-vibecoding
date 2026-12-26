// node film.js cases.json outdir [parallel] -- records what is drawn, frame by frame
const fs=require('fs'),path=require('path');const {chromium}=require('playwright');const createProxy=require('./proxy');
const [,,casesFile,out,par='3']=process.argv;const cases=JSON.parse(fs.readFileSync(casesFile));const TARGET=+(process.env.TARGET||3000);
const DEV={phone:{viewport:{width:390,height:844},hasTouch:true,isMobile:true},desktop:{viewport:{width:1280,height:800}}};
const INIT=()=>{
  window.__ls=[];try{new PerformanceObserver(l=>{for(const e of l.getEntries()){window.__ls.push({t:e.startTime,v:e.value,src:(e.sources||[]).slice(0,5).map(s=>{const n=s.node;const el=n&&(n.nodeType===1?n:n.parentElement);return{id:el?(el.id?'#'+el.id:el.tagName.toLowerCase()+'.'+String(el.className.baseVal??el.className).split(/\s+/).slice(0,3).join('.')):'?',txt:(el&&el.textContent||'').trim().slice(0,30),p:[s.previousRect.x,s.previousRect.y,s.previousRect.width,s.previousRect.height].map(Math.round),c:[s.currentRect.x,s.currentRect.y,s.currentRect.width,s.currentRect.height].map(Math.round)}})})}}).observe({type:'layout-shift',buffered:true})}catch{}
  const css='.animate-pulse,[class*="skeleton"],[class*="pulse"]{animation:none!important}';
  const add=()=>{const s=document.createElement('style');s.textContent=css;(document.head||document.documentElement).appendChild(s)};if(document.documentElement)add();else new MutationObserver((m,o)=>{if(document.documentElement){o.disconnect();add()}}).observe(document,{childList:true});
};
const RW=slug=>(u,b)=>{if(!b.includes('"'+slug+'"'))return null;try{const j=JSON.parse(b);const w=o=>{if(o&&typeof o==='object'){if(o.slug===slug&&'status' in o){o.url='http://localhost:4555/';o.status='running'}for(const k in o)w(o[k])}};w(j);return JSON.stringify(j)}catch{return null}};
async function run(browser,c){
  const px=await createProxy(TARGET);if(c.fakeUrl)px.set({rewrite:RW(c.fakeUrl)});const origin='https://localhost:'+px.port;
  const st=c.state==='none'?undefined:JSON.parse(fs.readFileSync(path.join(__dirname,'../state'+TARGET+'/'+(c.state||'member')+'.json')));
  if(st){for(const o of st.origins)o.origin=origin; if(c.first!==false&&!c.keepAll){for(const o of st.origins)o.localStorage=o.localStorage.filter(l=>/^(usernode\.session\.v1|homeroom:language:shown|usernode\.api-identity|usernode:kept:owner|theme|homeroom:interface-mode)/.test(l.name))}
   if(c.cookiesOnly)for(const o of st.origins)o.localStorage=[];
   for(const [k,v] of Object.entries(c.ls||{}))for(const o of st.origins)o.localStorage.push({name:k,value:v})}
  const ctx=await browser.newContext({...DEV[c.device||'phone'],deviceScaleFactor:c.dpr||1,storageState:st,serviceWorkers:c.sw?'allow':'block',ignoreHTTPSErrors:true,colorScheme:c.theme||'light',reducedMotion:'reduce'});
  await ctx.addInitScript(INIT);if(c.track)await ctx.addInitScript(tr=>{window.__tk=[];const last={};const f=()=>{for(const [n,q] of Object.entries(tr)){let e=null;for(const x of document.querySelectorAll(q)){if(x.getClientRects().length&&getComputedStyle(x).visibility!=='hidden'){e=x;break}}const r=e&&e.getBoundingClientRect();const v=r?[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)].join():'-';if(last[n]!==v){last[n]=v;window.__tk.push([Math.round(performance.now()-(window.__t0||0)),n,v])}}requestAnimationFrame(f)};requestAnimationFrame(f)},c.track);const pg=await ctx.newPage();const errs=[];pg.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,160))});
  const dir=path.join(out,c.id);fs.rmSync(dir,{recursive:true,force:true});fs.mkdirSync(dir,{recursive:true});
  const res={id:c.id,...c};
  try{
    if(!c.warm&&!c.again&&!c.nofiles){const p0=await ctx.newPage();await p0.goto(origin+(c.prime||'/'),{waitUntil:'load'});await p0.waitForTimeout(c.primeMs||2500);await p0.evaluate(keep=>{for(const k of Object.keys(localStorage))if(!keep.includes(k)&&!(keep.includes('__bar')&&/first-paint/.test(k))&&!/^(homeroom:|usernode\.api-identity)/.test(k)||(/project-(bar|name)|first-paint/.test(k)&&!keep.includes('__bar')))localStorage.removeItem(k);sessionStorage.clear()},st?[...st.origins[0].localStorage.map(l=>l.name),...(c.keepBar?['__bar']:[])]:[]);await p0.close();}
    if(c.warm){ // in-app: open `from`, let it settle, optional pre steps
      await pg.goto(origin+c.from,{waitUntil:'load'});await pg.waitForTimeout(c.settle||3000);
      for(const s of c.pre||[])await step(pg,s);
    } else if(c.again){ await pg.goto(origin+c.path,{waitUntil:'load'});await pg.waitForTimeout(c.settle||4000); if(c.sw){await pg.waitForTimeout(1500);await pg.goto(origin+c.path,{waitUntil:'load'});await pg.reload();await pg.waitForTimeout(3500)}}
    const cdp=await ctx.newCDPSession(pg);const frames=[];
    cdp.on('Page.screencastFrame',f=>{frames.push({t:f.metadata.timestamp*1000,d:f.data});cdp.send('Page.screencastFrameAck',{sessionId:f.sessionId}).catch(()=>{})});
    px.set({rewrite:c.fakeUrl?RW(c.fakeUrl):null,delay:c.delay??400,extra:c.extra?new Function('u',c.extra):null});
    if(c.cpu)await cdp.send('Emulation.setCPUThrottlingRate',{rate:c.cpu});
    if(c.net){await cdp.send('Network.enable');await cdp.send('Network.emulateNetworkConditions',{offline:false,...c.net})}
    await cdp.send('Page.startScreencast',{format:'jpeg',quality:c.dpr?92:80,maxWidth:4000,maxHeight:4000,everyNthFrame:1});
    px.log.length=0;const t0=Date.now();const vp=DEV[c.device||'phone'].viewport;
    if(c.warm){await pg.evaluate(()=>{window.__ls.length=0;window.__t0=performance.now();if(window.__tk)window.__tk.length=0});for(const s of c.go)await step(pg,s)}
    else if(c.again){pg.reload({waitUntil:'commit'}).catch(()=>{})}
    else pg.goto(origin+c.path,{waitUntil:'commit'}).catch(()=>{});
    await pg.waitForTimeout(c.dur||6000);
    await cdp.send('Page.stopScreencast');
    res.t0=t0;res.url=pg.url().replace(origin,'');
    res.shifts=await pg.evaluate(()=>window.__ls.map(e=>({...e,t:Math.round(e.t-(window.__t0||0)),v:+e.v.toFixed(4)})));
    if(c.track)res.track=(await pg.evaluate(()=>window.__tk)).filter(x=>x[0]>=0);
    res.api=px.log.map(r=>({u:r.url.slice(0,140),m:r.method,t:r.t0-t0,srv:r.server,done:r.t1?r.t1-t0:null,s:r.status}));
    res.errs=errs;
    res.frames=frames.map((f,i)=>{const n=String(i).padStart(3,'0')+'.jpg';fs.writeFileSync(path.join(dir,n),Buffer.from(f.d,'base64'));return{n,t:Math.round(f.t-t0)}});
    await pg.screenshot({path:path.join(dir,'final.png')});
    if(c.full){}
  }catch(e){res.error=e.message.slice(0,400);await pg.screenshot({path:path.join(dir,'final.png')}).catch(()=>{})}
  fs.writeFileSync(path.join(dir,'r.json'),JSON.stringify(res,null,1));
  await ctx.close();px.close();return res;
}
async function step(pg,s){
  if(s.wait)return pg.waitForTimeout(s.wait);
  if(s.eval)return pg.evaluate(s.eval);
  if(s.js)return pg.evaluate(([q,n])=>document.querySelectorAll(q)[n||0].click(),[s.js,s.n]);
  if(s.hash)return pg.evaluate(h=>{location.hash=h},s.hash);
  if(s.click)return pg.locator(s.click).first().click({timeout:5000});
  if(s.text)return pg.getByText(s.text,{exact:!!s.exact}).first().click({timeout:5000});
  if(s.role)return pg.getByRole(s.role[0],{name:s.role[1]}).first().click({timeout:5000});
}
(async()=>{const b=await chromium.launch({args:['--ignore-certificate-errors',...(cases.some(c=>c.dpr===2)?['--force-device-scale-factor=2']:[])]});const q=cases.slice();const t=Date.now();
await Promise.all(Array.from({length:+par},async()=>{while(q.length){const c=q.shift();const r=await run(b,c);console.log(r.id,r.error?'ERR '+r.error:`frames ${r.frames.length} shifts ${r.shifts.length} sum ${r.shifts.reduce((a,s)=>a+s.v,0).toFixed(3)} api ${r.api.length} url ${r.url}`)}}));
await b.close();console.log('took',((Date.now()-t)/1000).toFixed(0)+'s')})();
