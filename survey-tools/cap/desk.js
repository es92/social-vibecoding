// the survey's cases at computer width; node desk.js group -> dk-<group>.json
const F=Object.values(require('./final.js')).flat();const W=+(process.env.W||1280),H=+(process.env.H||800);
const rail={pin1:'#platform-rail-pinned .platform-rail-row',open:'[data-rail-open]',places:'.platform-rail-places a',title:'#header-title > *'};
const T={
 thread:{panelhead:'.dev-ws-side #dev-topic-thread .messages-thread-header, [data-thread-column] .messages-thread-header',lrow:'[data-ai-line], .space-y-2.animate-pulse > div',newchat:'.dev-ws-newchat'},
 hub:{back:'#dev-workshop [data-hub-back], .dev-ws-hub-back',banner:'[data-ws-hub-skeleton], [data-app-banner]',foryou:'#dev-workshop .dev-ws-foryou',counts:'[data-ws-hub-popularity]',ask:'[data-notify-ask]',disc:'#dev-workshop [data-ws-discussion], .dev-ws-discussion'},
 ws:{lrow:'[data-ai-line], .space-y-2.animate-pulse > div',newchat:'.dev-ws-newchat',ask:'[data-new-thread], .messages-new-thread'},
 msgs:{list:'.messages-list-pane',row:'#messages-screen .ui-lrow',pane:'.messages-thread-pane',msg:'#messages-screen .messages-message',box:'#messages-screen .messages-thread-pane .messages-composer'},
 home:{apps:'#home-apps-section',search:'.home-hero-search',started:'#home-started-section'}};
const g=(id,track,o={})=>{const c=F.find(x=>x.id===id);if(!c)throw id;return{...c,...o,device:'desktop',dpr:+(process.env.DPR||1),settle:4000,dur:o.dur||(c.warm?5500:8500),track:{...(track||{}),...rail},ls:undefined,keepBar:c.warm?undefined:true}};
const w=(id,from,go,track,o={})=>({id,warm:true,from,go,cpu:4,delay:400,dpr:+(process.env.DPR||1),device:'desktop',settle:4000,dur:5000,track:{...(track||{}),...rail},...o});
const c=(id,path,track,o={})=>({id,path,cpu:4,delay:400,dpr:+(process.env.DPR||1),device:'desktop',dur:8000,primeMs:3500,keepBar:true,track:{...(track||{}),...rail},...o});
const WS='/app/usernode-2d5619/workshop',HUB='/app/staging-demo-discussion/workshop?ws=status';
const LS={'usernode.first-paint.v1':JSON.stringify({sizes:{[W+'x'+H+'|normal']:{at:1,homeApps:297.5,homeDiscover:0,homeChallenges:0,railCommunities:194,railRows:16,homeIcons:1,heroNamed:0,heroButtons:2,heroStarted:180}}})};
module.exports={
 a:[g('change-cold',T.thread),g('request-cold',T.thread),g('decision-cold',T.thread),g('hub-cold',T.hub),g('ws-cold',T.ws),g('msgs-cold',T.msgs),g('app-cold'),g('prefs-cold')],
 b:[g('thread-tap',T.thread),g('thread-link',T.thread),g('priv-tap',T.thread),g('home-tab',T.home),g('home-cold',T.home),g('conv-tap',T.msgs),g('conv-cold',T.msgs)],
 c:[g('hub-tap',T.hub),g('hubhome-tap',T.hub),g('ws-link',T.ws),g('ws-tap',T.ws),g('threads-tap',T.ws),g('threads-cold',T.ws),g('notif-cold'),g('preview-tap',{card:'.rf-page',beside:'[data-rf-beside] .rf-desc'}),g('review-cold',{card:'.rf-page'}),g('reply-cold',T.msgs)],
 d:[g('needs-tap',{row:'[data-needs-act] .ui-lrow'}),g('needs-cold',{row:'[data-needs-act] .ui-lrow'}),g('topic',{room:'.dev-ws-topic-host',msg:'.dev-ws-topic-host .messages-message'}),g('topic-cold',{room:'.dev-ws-topic-host',msg:'.dev-ws-topic-host .messages-message'}),g('leader',{paused:'[data-challenges-paused]'}),g('me-tap',{face:'#profile-screen [class*=rounded-full]'}),g('person'),g('so-cold'),g('week-cold'),g('comm-cold')],
 e:[w('comm-tap','/',[{js:'#platform-tab-workshop'}]),w('msgs-tap','/',[{js:'#platform-tab-messages'}],T.msgs),w('prefs-tap','/',[{js:'#platform-rail-settings'}]),w('proj-switch',WS,[{js:'[data-rail-community=staging-demo-invite-club], .platform-rail-communities [data-rail-community]:not([data-rail-open])'}],T.hub),w('place-switch','/app/usernode-2d5619/workshop?ws=status',[{js:'.platform-rail-places a:last-of-type'}],T.ws),w('thread-next',WS,[{js:'[data-ai-line=need]'},{wait:3500},{js:'.dc-lift [data-ai-line=need]:nth-of-type(2), [data-ai-line=need] ~ * [data-ai-line=need]'}],T.thread),w('app-tap','/',[{click:'[data-slug=staging-demo-vote-row]'}],{}, {fakeUrl:'staging-demo-vote-row'}),c('you-cold','/#profile'),c('priv-cold','/#workshop/thread/41',T.thread),c('so-home','/',{},{state:'none',nofiles:true})],
};
for(const k in module.exports)for(const x of module.exports[k])if(!x.warm&&!/^so-/.test(x.id)){x.ls=LS;x.keepBar=true}
{const t=[...module.exports.b,...module.exports.e];for(const x of t)if(/thread-tap|thread-next/.test(x.id))x.settle=6000;const n=t.find(x=>x.id==='thread-next');n.go[2]={js:'[data-ai-line=need]',n:4}}
if(require.main===module){const k=process.argv[2];require('fs').writeFileSync('dk-'+k+'.json',JSON.stringify(k==='all'?Object.values(module.exports).flat():module.exports[k]))}
