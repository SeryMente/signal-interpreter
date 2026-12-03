import fs from "node:fs";import path from "node:path";import vm from "node:vm";import assert from "node:assert/strict";import {fileURLToPath} from "node:url";
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),"candidato"),src=fs.readFileSync(path.join(root,"extension/telemetry-db.js"),"utf8");
const old="2020-01-01T00:00:00.000Z",recent=new Date(Date.now()-3600000).toISOString(),sha="b".repeat(64);
function engine(rows,state,broken=false){
 const tables={events:new Map(rows.map(x=>[x.sequence,x])),snapshots:new Map(),signalSegments:new Map(),metadata:new Map()};
 const IDBKeyRange={upperBound:(n,open=false)=>({n,open})};
 const database={transaction(name){const table=tables[name];let tx={};
  function done(){setImmediate(()=>tx.oncomplete?.());}
  function request(value){const r={result:value};setImmediate(()=>{r.onsuccess?.();done();});return r;}
  function cursor(field,range){let rs=[...table.entries()].filter(([k,v])=>!range||(range.open?v[field]<range.n:v[field]<=range.n)).sort((a,b)=>a[1][field]<b[1][field]?-1:a[1][field]>b[1][field]?1:0);
   let i=0,r={};function tick(){setImmediate(()=>{let row=rs[i];if(!row){r.result=null;r.onsuccess?.();done();return;}let moved=false;r.result={value:row[1],delete(){table.delete(row[0]);},continue(){moved=true;i++;tick();}};r.onsuccess?.();if(!moved)done();});}tick();return r;
  }
  const store={count:()=>request(table.size),openCursor:r=>cursor("sequence",r),index:field=>({openCursor:r=>cursor(field,r)})};tx.objectStore=()=>store;return tx;
 }};
 const ctx=vm.createContext({indexedDB:{open(){const r={result:database};setImmediate(()=>r.onsuccess?.());return r;}},IDBKeyRange,chrome:{storage:{local:{get:async()=>{if(broken)throw Error("storage-down");return{signalObservationSyncState:state};}}}},navigator:{},Date,Promise,console});ctx.self=ctx;vm.runInContext(src,ctx);return{api:ctx.KhoraTelemetryDB,tables};
}
const rows=Array.from({length:1005},(_,i)=>({sequence:i+1,timestamp:i<3?old:recent}));
let h=engine(rows,{destination:"google-drive",ackedSequence:2,lastDriveFileId:"mock",lastDriveSha256:sha});
let r=await h.api.prune({retentionDays:7,maxEvents:1000});assert.equal(r.expiredEvents,2);assert.equal(r.excessEvents,0);assert.equal(r.retentionAckedSequence,2);assert.equal(h.tables.events.size,1003);assert.ok(h.tables.events.has(3));assert.ok(h.tables.events.has(1005));console.log("PASS expired and cap-excess unacknowledged events preserved");
h=engine(rows,{destination:"google-drive",ackedSequence:10,lastDriveFileId:"mock",lastDriveSha256:sha});r=await h.api.prune({retentionDays:7,maxEvents:1000});assert.equal(r.expiredEvents,3);assert.equal(r.excessEvents,2);assert.equal(h.tables.events.size,1000);assert.ok(h.tables.events.has(11));console.log("PASS acknowledged retention and cap still function");
for(const [state,broken] of [[{},false],[{destination:"google-drive",ackedSequence:1005,lastDriveFileId:"mock",lastDriveSha256:"bad"},false],[{destination:"github",ackedSequence:1005,lastDriveFileId:"mock",lastDriveSha256:sha},false],[{destination:"google-drive",ackedSequence:1005,lastDriveFileId:"mock",lastDriveSha256:sha},true]]){h=engine(rows,state,broken);r=await h.api.prune({retentionDays:7,maxEvents:1000});assert.equal(r.retentionAckedSequence,0);assert.equal(h.tables.events.size,1005);}
console.log("PASS missing, invalid, legacy or unreadable receipt fails closed");const fresh=rows.map((e,i)=>({...e,timestamp:i<3?old:new Date().toISOString()}));h=engine(fresh,{destination:"google-drive",ackedSequence:1005,lastDriveFileId:"mock",lastDriveSha256:sha});r=await h.api.prune({retentionDays:7,maxEvents:1000});assert.equal(r.excessEvents,0);assert.equal(h.tables.events.size,1002);console.log("PASS recent pre-incident window protected after verified ACK");console.log("TOTAL_PASS=4");
