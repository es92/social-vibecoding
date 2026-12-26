// node signin.js <origin> <outdir>
const R='/home/user/social-vibecoding';process.chdir(R);
const env=JSON.parse(require('fs').readFileSync(__dirname+'/env.json','utf8'));Object.assign(process.env,env);
process.env.IFRAME_JWT_PRIVATE_KEY=env.IFRAME_JWT_PRIVATE_KEY.replace(/\\n/g,'\n');process.env.IFRAME_JWT_PUBLIC_KEY=env.IFRAME_JWT_PUBLIC_KEY.replace(/\\n/g,'\n');
const origin=process.argv[2],out=process.argv[3];
(async()=>{
const {Pool}=require(R+'/node_modules/pg');const pool=new Pool({connectionString:env.DATABASE_URL});
const appId=(await pool.query("select id from apps where slug='usernode-2d5619'")).rows[0].id;
const tokens=await require(R+'/src/services/shots-identities').mintShotsAuthTokens(pool,appId);await pool.end();
const {bootstrapInternalSession}=require(R+'/worker/session-bootstrap');const {warmDemoData}=require(R+'/worker/shots-browser-bootstrap');
const {chromium}=require('playwright');const b=await chromium.launch();
for(const [p,t] of Object.entries(tokens)){ if(p==='full_admin')continue;const c=await b.newContext({serviceWorkers:'block'});
 try{await bootstrapInternalSession(c,origin,origin+'/?token='+t,t);const pg=await c.newPage();await pg.goto(origin+'/?token='+t,{waitUntil:'domcontentloaded'});await pg.waitForTimeout(4000);await warmDemoData(c,origin,(r)=>console.log(p,r));
 const me=await (await c.request.get(origin+'/api/auth/me')).text();console.log(p,me.slice(0,600));
 await pg.close();await c.storageState({path:`${out}/${p}.json`});}catch(e){console.log(p,'ERR',e.message)}
 await c.close();}
await b.close();})();
