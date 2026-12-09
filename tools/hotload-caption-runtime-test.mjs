import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const bg=fs.readFileSync('extension/background.js','utf8');
function part(start,end){const a=bg.indexOf(start),b=bg.indexOf(end,a+1);assert(a>=0&&b>a,start);return bg.slice(a,b);}
const auth='https://app.cloudinterpreter.com',profile=auth+'/profile/me',call=auth+'/call/synthetic';
function harness(o={}){
 const events=[],actions=[],timers=[];let reads=0,queries=0;
 const state={hotLoadLease:{},hotLoadUpdate:{availableVersion:'0.10.64'},microphoneMuted:true,...o.state};
 const clone=x=>structuredClone(x);
 const chrome={runtime:{getManifest:()=>({version:'0.10.63'}),reload:()=>actions.push('reload')},storage:{local:{get:async()=>{reads++;if(o.readError)throw Error('fixture');return o.missing?{}:{effectifState:clone(o.stateAt?.(reads)||state)}},set:async v=>{actions.push('persist');Object.assign(state,clone(v.effectifState));}}},tabs:{query:async()=>{queries++;if(o.queryError)throw Error('fixture');return o.tabsAt?.(queries)||o.tabs||[{id:7,url:profile}]},get:async()=>({id:7,url:o.liveUrl||profile})}};
 const sb={chrome,console,Date,Number,Object,Promise,String,Map,URL,hotloadReloadScheduled:false,hotloadLastExistingTabScanAt:0,HOTLOAD_EXISTING_TAB_SCAN_MIN_MS:5000,HOTLOAD_SCHEMA:'signal-hotload/v1',AUTHORIZED_ORIGIN:auth,baseState:()=>({hotLoadLease:{},hotLoadUpdate:{}}),normalizeStateShape:x=>x,cloneStateForStorage:clone,iso:()=>new Date().toISOString(),record:(action,payload)=>events.push({action,payload}),isAuthorizedCloudUrl:u=>String(u).startsWith(auth+'/'),isCloudCallUrl:u=>String(u).startsWith(auth+'/call/'),isQuickWidgetProfileRouteUrl:u=>String(u).startsWith(auth+'/profile/'),isAuthorizedProfileUrl:u=>u===profile,ensureMainMicrophoneGuards:async id=>actions.push(['guard',id]),runExtensionScript:async spec=>actions.push(['inject',spec]),prepareAutoAnswerRuntimeForTab:async()=>actions.push('profile-prepare'),setTimeout:fn=>{timers.push(fn);return timers.length;}};
 vm.createContext(sb);vm.runInContext(part('  function hasActiveCall(state)','  async function ensureMainMicrophoneGuards')+'\n'+part('  async function hotloadExistingCloudTabs(trigger)','  // A widget is not the answering runtime.')+'\n'+part('  async function recoverAfterRuntimeBoundary(trigger)','\n  function uid()'),sb);return {sb,actions,events,timers,state};
}
for(const opts of [{state:{callId:'a',callStartedAt:'2026-01-01'}},{state:{pendingCall:{attemptId:'a'}}},{state:{pendingCallEnd:{callId:'a'}}},{tabs:[{id:7,url:call}]},{missing:true},{readError:true},{queryError:true}]){
 const h=harness(opts);assert.equal(await h.sb.scheduleSafeRuntimeReload('test'),false);
 assert.equal(await h.sb.coordinateUpdateAvailability({version:'0.10.64'}),false);
 assert.equal((await h.sb.hotloadExistingCloudTabs('test')).skipped,'protected-call-context');
 assert.equal(await h.sb.recoverAfterRuntimeBoundary('test'),false);
 assert(!h.actions.some(a=>a==='reload'||Array.isArray(a)),JSON.stringify(h.actions));assert.equal(h.timers.length,0);
 assert.equal(h.state.microphoneMuted,true);
}
const routeRace=harness({tabsAt:n=>n===1?[{id:7,url:profile}]:[{id:8,url:call}]});assert.equal((await routeRace.sb.hotloadExistingCloudTabs('test')).skipped,'call-route-present');assert.equal(routeRace.actions.length,0);
const stateRace=harness({stateAt:n=>n===1?{hotLoadLease:{},hotLoadUpdate:{}}:{callId:'a',callStartedAt:'2026-01-01',hotLoadLease:{},hotLoadUpdate:{}}});assert.equal((await stateRace.sb.hotloadExistingCloudTabs('test')).skipped,'protected-call-context');assert.equal(stateRace.actions.length,0);
const changed=harness({liveUrl:call});assert.equal((await changed.sb.hotloadExistingCloudTabs('test')).result.injected,0);assert.equal(changed.actions.length,0);
const safe=harness();assert.equal((await safe.sb.hotloadExistingCloudTabs('test')).result.injected,1);assert.deepEqual(safe.actions.filter(a=>Array.isArray(a)&&a[0]==='inject').map(a=>Array.from(a[1].files)),[['quick-autoanswer-widget.js']]);assert.equal((await safe.sb.hotloadExistingCloudTabs('test')).skipped,'recent-scan');assert.equal(await safe.sb.recoverAfterRuntimeBoundary('test'),true);
const reload=harness();assert.equal(await reload.sb.scheduleSafeRuntimeReload('safe'),true);assert.equal(reload.actions[0],'persist');assert.equal(reload.actions.includes('reload'),false);reload.timers[0]();assert.equal(reload.actions.at(-1),'reload');
console.log('HOTLOAD_PROTECTED_CALL_RUNTIME_TEST=PASS');
