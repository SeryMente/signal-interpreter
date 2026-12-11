import test from "node:test";
import assert from "node:assert/strict";
import {createOpiViewOwner} from "../../extension/tra-opi/session-view-owner.mjs";
const ctx={callId:"synthetic-call",documentId:"synthetic-doc",tabId:4,callStartedAt:"2026-12-09T00:00:00Z"};
const binding={...ctx,sessionId:"synthetic-session",generation:1};
const proof={isTrusted:true,explicitStart:true,explicitStop:true,allowed:true};
const snapshot=(rows=[])=>({state:"active",rows,gaps:[],pending:0,microphonePaused:false});
const rows=[{id:"s1",role:"POR IDENTIFICAR",language:"es",text:"hola",startMs:0,endMs:20,ids:["s1"]},{id:"s2",role:"INTÉRPRETE",language:"en",text:"hello",startMs:20,endMs:40,ids:["s2"]}];
function fixture({error,delay=false}={}){
 let auth=true,starts=0,stops=0,assigns=0,opts,resolveStart;const timers=new Map(),health=[];let timerId=0;let value=snapshot(rows);
 const controller={binding,snapshot:()=>value,stop:()=>{stops++},assignRole:()=>{assigns++;return true}};
 const owner=createOpiViewOwner({startController:async x=>{starts++;opts=x;if(error)throw Object.assign(Error(error),{code:error});if(delay)await new Promise(r=>resolveStart=r);return controller},authorizeStart:(c,p)=>p.allowed&&c.callId===ctx.callId,authorizeView:(b,o,p)=>p?.allowed===true&&p?.isTrusted===true,authorityCurrent:()=>auth,onHealth:h=>health.push(h),setTimer:fn=>{timers.set(++timerId,fn);return timerId},clearTimer:id=>timers.delete(id)});
 function view(mode,overrides={}){let packets=[],purges=0;const x=owner.attach({binding,mode,proof,deliver:p=>{packets.push(p);return true},purge:()=>{purges++;packets=[];return true},...overrides});return {...x,packets:()=>packets,purges:()=>purges}}
 return {owner,health,view,counts:()=>({starts,stops,assigns}),emit:s=>{value=s;opts.onSnapshot(s)},lost:()=>auth=false,finish:()=>opts.onStop("identity-lost"),release:()=>resolveStart(),timeout:()=>{for(const f of [...timers.values()])f()},timers};
}
async function start(f){const a=await f.owner.start({context:ctx,proof});assert.equal(a.ok,true);return a.binding}
function show(f,mode){const v=f.view(mode);assert.equal(v.ok,true);assert.equal(v.handle.ack(v.packets()[0].sequence),true);assert.equal(v.handle.ready(),true);assert.equal(v.handle.commit(proof).ok,true);return v}
test("explicit start and positive independent authority required",async()=>{const f=fixture();assert.equal((await f.owner.start({context:ctx,proof:{...proof,isTrusted:false}})).ok,false);assert.equal((await f.owner.start({context:ctx,proof:{...proof,allowed:false}})).ok,false);assert.equal(f.counts().starts,0);await start(f);assert.equal((await f.owner.start({context:ctx,proof})).reasonCode,"session-active");assert.equal(f.counts().starts,1)});
test("relay unconfigured is a distinct fail-closed diagnosis",async()=>{const f=fixture({error:"provider-unconfigured"});assert.equal((await f.owner.start({context:ctx,proof})).reasonCode,"provider-unconfigured");assert.equal(f.owner.getHealth().stage,"PROVIDER_UNCONFIGURED");assert.equal(f.view("EMBEBIDO").ok,false)});
test("grant absence distinct from provider configuration",async()=>{const f=fixture({error:"grant-missing"});assert.equal((await f.owner.start({context:ctx,proof})).reasonCode,"grant-missing");assert.equal(f.owner.getHealth().stage,"GRANT_MISSING")});
test("source unavailable and valid no-text state differ",async()=>{const a=fixture({error:"remote-track-reference-unavailable"});await a.owner.start({context:ctx,proof});assert.equal(a.owner.getHealth().stage,"SOURCE_UNAVAILABLE");const f=fixture();await start(f);f.emit(snapshot());assert.equal(f.owner.getHealth().stage,"ACTIVE_NO_TEXT")});
test("five round trips preserve same session, text, order, role and engine",async()=>{const f=fixture();await start(f);let v=show(f,"EMBEBIDO");for(let i=0;i<10;i++){const next=f.view(i%2===0?"PESTANA":"EMBEBIDO");assert.equal(next.ok,true);assert.deepEqual(next.packets()[0].snapshot.rows,rows);assert.deepEqual(next.packets()[0].binding,binding);assert.equal(next.handle.commit(proof).ok,false);assert.equal(next.handle.ack(next.packets()[0].sequence),true);assert.equal(next.handle.commit(proof).ok,true);assert.equal(v.purges(),1);v=next}assert.deepEqual(f.counts(),{starts:1,stops:0,assigns:0});f.owner.revoke();assert.equal(v.purges(),1);assert.equal(f.counts().stops,1)});
test("closing a committed view does not stop engine; reopen latest snapshot",async()=>{const f=fixture();await start(f);const v=show(f,"EMBEBIDO");assert.equal(v.handle.detach(proof),true);assert.equal(v.purges(),1);f.emit(snapshot([...rows,{id:"s3",role:"LEP",text:"yes"}]));const next=show(f,"EMBEBIDO");assert.equal(next.packets()[0].snapshot.rows.length,3);assert.equal(f.counts().starts,1);assert.equal(f.counts().stops,0)});
test("old view kept while new view unacknowledged then rollback",async()=>{const f=fixture();await start(f);const v=show(f,"EMBEBIDO"),n=f.view("PESTANA");assert.equal(n.handle.ready(),false);assert.equal(v.purges(),0);assert.equal(n.handle.rollback(proof),true);assert.equal(v.purges(),0);assert.equal(n.purges(),1);assert.equal(f.owner.getHealth().view,"EMBEBIDO")});
test("one in-flight snapshot, newest coalesced and stale ACK rejected",async()=>{const f=fixture();await start(f);const v=f.view("EMBEBIDO");const a=v.packets()[0].sequence;for(let i=0;i<50;i++)f.emit(snapshot([{id:"row",text:String(i)}]));assert.equal(v.packets().length,1);assert.equal(v.handle.ack(a+1),false);assert.equal(v.handle.ack(a),true);assert.equal(v.packets().length,2);assert.equal(v.packets()[1].snapshot.rows[0].text,"49");assert.equal(v.handle.ack(a),false);assert.equal(v.handle.ack(v.packets()[1].sequence),true)});
test("view mutation cannot change canonical snapshot",async()=>{const f=fixture();await start(f);const v=show(f,"EMBEBIDO");v.packets()[0].snapshot.rows[0].text="mutated";const n=f.view("PESTANA");assert.equal(n.packets()[0].snapshot.rows[0].text,"hola")});
test("wrong document/lease/tab and unauthorized attach denied",async()=>{const f=fixture();await start(f);for(const b of [{...binding,documentId:"different"},{...binding,sessionId:"different"},{...binding,tabId:5}])assert.equal(f.view("EMBEBIDO",{binding:b}).ok,false);assert.equal(f.view("EMBEBIDO",{proof:{allowed:false,isTrusted:true}}).ok,false);assert.equal(f.counts().stops,0)});
test("duplicate same mode and concurrent candidate denied",async()=>{const f=fixture();await start(f);show(f,"EMBEBIDO");assert.equal(f.view("EMBEBIDO").ok,false);const n=f.view("PESTANA");assert.equal(n.ok,true);assert.equal(f.view("PESTANA").ok,false)});
test("unresponsive candidate times out without stopping valid old view",async()=>{const f=fixture();await start(f);const v=show(f,"EMBEBIDO"),n=f.view("PESTANA");f.timeout();assert.equal(n.purges(),1);assert.equal(v.purges(),0);assert.equal(f.counts().stops,0);assert.equal(f.owner.getHealth().stage,"VIEW_FAILURE")});
test("unknown committed view disconnect stops only session and purges",async()=>{const f=fixture();await start(f);const v=show(f,"EMBEBIDO");v.handle.disconnect();assert.equal(v.purges(),1);assert.equal(f.counts().stops,1);assert.equal(f.owner.getHealth().stage,"VIEW_FAILURE")});
test("identity loss purges committed and staged projections",async()=>{const f=fixture();await start(f);const v=show(f,"EMBEBIDO"),n=f.view("PESTANA");f.lost();assert.equal(n.handle.ack(n.packets()[0].sequence),false);assert.equal(v.purges(),1);assert.equal(n.purges(),1);assert.equal(f.counts().stops,1)});
test("explicit stop distinct from close, and stale callbacks cannot resurrect",async()=>{const f=fixture();await start(f);const v=show(f,"EMBEBIDO");assert.equal(f.owner.stop({binding,proof:{...proof,explicitStop:false}}),false);assert.equal(f.owner.stop({binding,proof}),true);f.emit(snapshot(rows));assert.equal(v.purges(),1);assert.equal(f.view("PESTANA").ok,false);assert.equal(f.owner.getHealth().stage,"STOPPED")});
test("revocation during asynchronous start cancels and stops late controller",async()=>{const f=fixture({delay:true});const pending=f.owner.start({context:ctx,proof});f.owner.revoke();f.release();assert.equal((await pending).ok,false);assert.equal(f.counts().stops,1);assert.equal(f.view("EMBEBIDO").ok,false)});
test("rejected purge fails closed instead of leaking competing views",async()=>{const f=fixture();await start(f);const v=f.view("EMBEBIDO",{purge:()=>false});v.handle.ack(v.packets()[0].sequence);v.handle.commit(proof);const n=f.view("PESTANA");n.handle.ack(n.packets()[0].sequence);assert.equal(n.handle.commit(proof).ok,false);assert.equal(f.counts().stops,1);assert.equal(n.purges(),1);assert.equal(f.owner.getHealth().stage,"VIEW_CLEANUP_UNVERIFIED")});
test("role assignment restricted to authorized committed view and remote roles",async()=>{const f=fixture();await start(f);const v=show(f,"EMBEBIDO"),n=f.view("PESTANA");assert.equal(n.handle.assign("s1","LEP",proof),false);assert.equal(v.handle.assign("s1","INTÉRPRETE",proof),false);assert.equal(v.handle.assign("s1","LEP",{...proof,allowed:false}),false);assert.equal(v.handle.assign("s1","LEP",proof),true);assert.equal(f.counts().assigns,1)});
test("technical status excludes text, content, call/session ids and credentials",async()=>{const f=fixture();await start(f);show(f,"EMBEBIDO");f.emit(snapshot(rows));for(const h of f.health){assert.deepEqual(Object.keys(h).sort(),["availability","reasonCode","schema","stage","view"]);assert.doesNotMatch(JSON.stringify(h),/synthetic-call|synthetic-session|hola|hello|token|secret/i)}});
test("controller-originated stop clears both views and text",async()=>{const f=fixture();await start(f);const v=show(f,"EMBEBIDO"),n=f.view("PESTANA");f.finish();assert.equal(v.purges(),1);assert.equal(n.purges(),1);assert.equal(f.view("EMBEBIDO").ok,false);assert.equal(f.owner.getHealth().stage,"REVOKED")});

test("C03 isolated wire waits for exact erase ACK, then commits new view without stopping controller",async()=>{
 const {createOpiWireProducer}=await import("../../extension/tra-opi/view-wire.mjs");
 const context={callId:"synthetic-c",tabId:4,documentId:"synthetic-d",callStartedAt:"2026-12-09T00:00:00Z"};
 const proof={isTrusted:true,explicitStart:true};let stops=0,assigns=0;
 const owner=createOpiViewOwner({startController:async()=>({binding:{...context,sessionId:"synthetic-s"},snapshot:()=>({state:"active",rows:[],gaps:[],microphonePaused:false}),stop:()=>stops++,assignRole:()=>{assigns++;return true}}),authorizeStart:()=>true,authorizeView:(_b,_o,p)=>p===proof,authorityCurrent:()=>true});
 const s=await owner.start({context,proof});assert.equal(s.ok,true);
 const producer=createOpiWireProducer({owner,authorizeClaim:x=>x.identity==="attested",nonceFactory:()=>"nonce_synthetic_123456"});
 function connect(kind,token,asyncErase){
   const messages=[];
   const v=producer.connect({binding:s.binding,viewToken:token,kind,identity:"attested",proof,send:m=>{messages.push(m);return true},purge:()=>!asyncErase,verifyErasure:asyncErase?(_r,x)=>x.identity==="attested":undefined});
   const env=(op,rest={})=>({op,binding:s.binding,viewToken:token,generation:s.binding.generation,...rest});
   assert.equal(v.receive(env("attach",{kind})),true);assert.equal(v.receive(env("ack",{sequence:messages[0].sequence})),true);
   return {v,messages,env};
 }
 try{
  const a=connect("TAB","synthetic_token_1",true);assert.equal(a.v.commit(proof),true);
  assert.equal(a.v.assign("id","LEP",proof),true);
  const b=connect("EMBEDDED","synthetic_token_2",false);assert.equal(b.v.commit(proof),false);
  assert.equal(a.v.requestErasure(proof),true);const receipt=a.messages.find(m=>m.type==="purge");
  assert.equal(a.v.assign("id","LEP",proof),false);assert.equal(a.v.receive(a.env("purged",{nonce:"wrong_nonce_123456"})),false);
  assert.equal(b.v.commit(proof),false);assert.equal(producer.hasPendingErasure(),true);
  assert.equal(a.v.receive(a.env("purged",{nonce:receipt.nonce})),true);
  assert.equal(b.v.commit(proof),true);assert.equal(stops,0);assert.equal(assigns,1);assert.equal(producer.hasPendingErasure(),false);
 }finally{owner.revoke()}
});
