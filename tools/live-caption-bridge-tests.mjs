import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
// Native host recovery/reconnect is retired. Its security obligations transfer
// to the exact-document grant and bounded/revocable OPI worker contract.
const poison=()=>{throw Error('legacy native/network acquisition forbidden')};
const sandbox={self:{},Object,Promise,String,chrome:{runtime:{connectNative:poison,sendNativeMessage:poison}},fetch:poison};vm.runInNewContext(fs.readFileSync('extension/transcription-disabled.js','utf8'),sandbox);
const bridge=sandbox.self.SignalCaptionBridge;let captions=0;bridge.onCaption=()=>captions++;
for(const id of ['call-a','call-b','call-c']){assert.equal(bridge.start(7,id),false);assert.equal(bridge.isFresh(4500),false);assert.equal(bridge.getContext().callId,null);assert.equal(bridge.getStatus().active,false);assert.equal(bridge.getStatus().captureScope,'disabled');assert.equal(bridge.stop(),false);}
assert.equal(captions,0);assert.equal(await sandbox.self.SignalCaptionLab.handle({type:'SIGNAL_LAB_START'}).then(x=>x.ok),false);
await import('./tra-opi/live-broker.test.mjs');
await import('./tra-opi/live-controller.test.mjs');
await import('./tra-opi/authority.test.mjs');
await import('./tra-opi/relay.test.mjs');
console.log('NATIVE_BRIDGE_RETIRED_OPI_AUTHORITY_COMPATIBILITY=PASS');
