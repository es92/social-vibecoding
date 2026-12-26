// open every page once on each copy so that the servers' own caches are filled before anything is timed
const {chromium}=require('playwright');const fs=require('fs');
(async()=>{const b=await chromium.launch();await Promise.all([3000,3001].map(async T=>{const c=await b.newContext({viewport:{width:390,height:844},storageState:JSON.parse(fs.readFileSync('../state'+T+'/member.json'))});const p=await c.newPage();
for(const u of ['/','/#communities','/app/usernode-2d5619/workshop','/app/usernode-2d5619/dev/proposals/33','/app/usernode-2d5619/workshop?ws=needs','/#workshop','/#leaderboard','/app/usernode-2d5619/dev/issues/900001','/app/staging-demo-discussion/workshop?ws=status']){await p.goto('http://localhost:'+T+u);await p.reload().catch(()=>{});await p.waitForTimeout(3500);
if(T===3000&&u.endsWith('ws=status'))console.log(await p.evaluate(()=>document.querySelector('.dev-ws-foryou')?.outerHTML.replace(/<svg.*?<\/svg>/gs,'').slice(0,900)))}}));await b.close()})();
