import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {projectDialogue,ROLE} from '../extension/tra-opi/engine.mjs';
// The retired overlay, smart-token lookups and text heuristics are not part of
// the approved literal OPI surface. Preserve text and no source/role guessing.
const stub={self:{},Object,Promise,String};vm.runInNewContext(fs.readFileSync('extension/transcription-disabled.js','utf8'),stub);
const core=stub.self.SignalCaptionCore;
assert.equal(core.normalizeText('  hello   world  '),'hello world');
for(const t of ['yes','ZXQV','English','Español','123 456 789'])assert.equal(core.resolveLanguage(t),'unknown');
assert.equal((await core.createLatestOnlyDispatcher().enqueue({sequence:1})).ok,false);
assert.equal(stub.self.SignalCaptionBridge.start(7,'old'),false);
assert.equal(stub.self.SignalCaptionBridge.isFresh(4500),false);
const texts=['Please call (555) 123-4567 at 123 Main Street, Austin, TX.','Call +1 (415) 555-0123, then 77 Broadway Avenue, New York.','Vivo en Avenida Reforma 123, Colonia Juárez. Llámeme al +52 442 123 4567.','Dirección: Avenida Reforma 123, Colonia Juárez, Querétaro, Qro. Tel. +52 442 123 4567.','Ship to 123 Main Street, Austin, TX 78701. Call 555-123-4567.','The appointment is on 2026-10-09, call at 555-123-4567.','La cita es a las 10:30 y son 3 pacientes.','Please call me tomorrow','call me tomorrow morning'];
const raw=texts.map((text,i)=>({id:'r'+i,source:'remote',sequence:i+1,index:0,startMs:i*6000,endMs:i*6000+400,text,role:ROLE.unknown,speakerId:null,language:'unknown'}));
const projected=projectDialogue([...raw].reverse());
assert.deepEqual(projected.map(r=>r.text),texts);assert(projected.every(r=>r.role===ROLE.unknown));
assert.deepEqual(raw.map(r=>r.text),texts,'projection never mutates raw evidence');
const a={...raw[0],role:ROLE.client,startMs:6000,endMs:6400,sequence:1},q={...a,id:'q',sequence:2,startMs:6005,endMs:6405};
assert.equal(projectDialogue([a,q]).length,1);
assert.equal(projectDialogue([{...a,role:ROLE.unknown},{...q,role:ROLE.unknown}]).length,2);
assert.equal(projectDialogue([a,{...q,text:'different'}]).length,2,'uncertain overlaps never silently discarded');
await import('./tra-opi/engine.test.mjs');
await import('./tra-opi/source-context.test.mjs');
console.log('OPI_LITERAL_CORE_COMPATIBILITY=PASS');
