import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const manifest = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
const background = fs.readFileSync("extension/background.js", "utf8");
const popup = fs.readFileSync("extension/ui/popup.js", "utf8");
assert.equal(manifest.version, "0.10.63");
assert.equal(manifest.commands["toggle-global-overlays"].suggested_key.default, "Ctrl+Shift+8");
assert.equal(Object.hasOwn(manifest.commands, "toggle-call-overlays"), false,
  "do not keep the stale duplicate command from the 0.10.38 branch");
assert.match(background, /command === "toggle-global-overlays"/);
// Exercise the current exact serialized preference writer and keyboard branch in a VM.
// No actual Chrome runtime, hotkeys, call control or media APIs are accessible.
const guard=fs.readFileSync("extension/presence-guard.js","utf8");
const start=guard.indexOf("  function writeConfig("),end=guard.indexOf("  function policyOperation(",start);
assert(start>=0&&end>start);
const hs=background.indexOf('    if (command === "toggle-global-overlays")'),he=background.indexOf('    if (command !== "toggle-auto-answer")',hs);
assert(hs>=0&&he>hs);
let cfg={overlaysGlobalEnabled:true,autoAnswerEnabled:true,presenceIdleSeconds:60,volume:0.25,quickAutoAnswerWidgetEnabled:false},fail=false;
const events=[],flights=[];
const chrome={storage:{local:{
  async get(){return{effectifConfig:structuredClone(cfg)};},
  async set(v){if(fail){fail=false;throw Error("fixture-write-failure");}cfg=structuredClone(v.effectifConfig);}
}}};
const ctx={chrome,record:(action,payload)=>events.push({action,payload}),flights};
vm.createContext(ctx);
vm.runInContext("var configWriteQueue=Promise.resolve();\n"+guard.slice(start,end)+
  "\nvar SignalPresenceGuard={writePreferences:function(...args){const p=writePreferences(...args);flights.push(p);return p;}};"+
  "\nfunction key(command){"+background.slice(hs,he)+"}",ctx);
ctx.key("toggle-global-overlays");ctx.key("toggle-global-overlays");
await Promise.all(flights);
await Promise.resolve();
assert.equal(cfg.overlaysGlobalEnabled,true);
assert.deepEqual(events.map(e=>e.action),["GLOBAL_OVERLAYS_DISABLED","GLOBAL_OVERLAYS_ENABLED"]);
assert(events.every(e=>e.payload.hotkey==="Ctrl+Shift+8"));
assert.equal(cfg.volume,0.25);assert.equal(cfg.quickAutoAnswerWidgetEnabled,false);
await ctx.writePreferences({autoAnswerEnabled:false,presenceIdleSeconds:1,volume:0.5});
assert.equal(cfg.autoAnswerEnabled,true);assert.equal(cfg.presenceIdleSeconds,60);assert.equal(cfg.volume,0.5);
fail=true;ctx.key("toggle-global-overlays");await assert.rejects(flights.at(-1),/fixture-write-failure/);
assert.equal(cfg.overlaysGlobalEnabled,true);assert.equal(events.length,2);
ctx.key("toggle-global-overlays");await flights.at(-1);await Promise.resolve();
assert.equal(cfg.overlaysGlobalEnabled,false);assert.equal(events.at(-1).action,"GLOBAL_OVERLAYS_DISABLED");
assert.equal(cfg.autoAnswerEnabled,true);assert.equal(cfg.presenceIdleSeconds,60);
assert.match(popup, /command\.name === "toggle-global-overlays"/);
assert.doesNotMatch(background + popup, /Ctrl\+Shift\+Y|toggle-call-overlays/);
console.log("GLOBAL_OVERLAY_HOTKEY_CONSISTENCY=PASS");
