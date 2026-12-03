import fs from 'node:fs';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
const load=async src=>import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
const s=fs.readFileSync('tools/presence-guard-test.mjs','utf8');
const c=fs.readFileSync('tools/presence-connect-test.mjs','utf8');
const H=(await load(s.slice(0,s.indexOf('const h=harness();'))+'\nexport {harness};')).harness;
const C=(await load(c.slice(0,c.indexOf('let h=harness();'))+'\nexport {harness};')).harness;
const tick=()=>new Promise(r=>setImmediate(r));
let cases=[];
async function connect({cold=false,revoke=false,withdraw=false,stall=false}={}){
 let seed=H();seed.setNow(Date.now());await seed.guard.arm(60);
 let g=cold?H({signalPresenceGuard:seed.guard.snapshot()},{...seed.sessionData}):seed;
 g.setNow(Date.now());
 const h=C();h.ctx.presenceState=seed.guard.snapshot();
 const orig=g.chrome.storage.local.set;
 let unblock;const blocked=new Promise(r=>unblock=r);
 let writes=0;
 g.chrome.storage.local.set=async patch=>{
   if(patch.signalPresenceGuard){writes++;if(stall)await blocked;}
   return orig(patch);
 };
 h.ctx.chrome.runtime.sendMessage=async m=>{
   if(m.type==='SIGNAL_PRESENCE_AUTHORIZE'){
      const grant=await g.guard.authorize(m,g.sender);
      assert.equal(grant.ok,true,'eligible initial grant');
      if(revoke)g.guard.disarm('test-revoke-in-transit');
      if(withdraw){h.dialogVisible(false);h.button.isConnected=false;}
      return grant;
   }
   if(m.type==='SIGNAL_PRESENCE_VALIDATE')return g.message(m,g.sender);
   if(m.type==='SIGNAL_PRESENCE_RELEASE')return g.guard.releaseAuthorization(m,g.sender);
   throw Error('unexpected message '+m.type);
 };
 let started=performance.now();
 try{
   await Promise.race([h.ctx.run(),new Promise((_,reject)=>setTimeout(()=>reject(Error('authorization stalled')),550))]);
   const ms=performance.now()-started;
   assert.equal(h.clicks(),revoke||withdraw?0:1,'safe click result');
   if(!revoke&&!withdraw)assert.ok(ms<614,'latency window');
   if(revoke)assert.equal(g.guard.snapshot().armed,false);
   cases.push({cold,revoke,withdraw,stall,clicks:h.clicks(),ms:Math.round(ms),writes});
 }finally{unblock();await tick();}
}
await connect({stall:true});
await connect({cold:true,stall:true});
await connect({revoke:true,stall:true});
await connect({withdraw:true,stall:true});
const g=H();g.setNow(Date.now());await g.guard.arm(60);
const grant=await g.guard.authorize({modality:'OPI',requestId:'lease-validation'},g.sender);
assert.equal(grant.ok,true);
const validate={type:'SIGNAL_PRESENCE_VALIDATE',requestId:'lease-validation',generation:grant.generation};
assert.equal((await g.message(validate,{...g.sender,tab:{id:8,url:g.sender.tab.url}})).ok,false,'other tab cannot validate');
assert.equal((await g.message(validate,g.sender)).ok,true);
assert.equal((await g.message(validate,g.sender)).ok,false,'validation single use');
const g2=H();g2.setNow(Date.now());await g2.guard.arm(60);
const exp=await g2.guard.authorize({modality:'OPI',requestId:'expired'},g2.sender);
g2.setNow(exp.expiresAt+1);
assert.equal((await g2.message({type:'SIGNAL_PRESENCE_VALIDATE',requestId:'expired',generation:exp.generation},g2.sender)).ok,false,'expired grant rejected');
console.log(JSON.stringify({result:'PASS',synthetic:true,cases,leaseValidation:'sender, expiry, single-use'}));
