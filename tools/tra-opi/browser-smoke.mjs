// Actual Chromium with an isolated unpacked extension profile. Synthetic sources only.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {pathToFileURL} from "node:url";
const {chromium}=await import(pathToFileURL(process.env.TRA_PLAYWRIGHT_MODULE).href);
const root=process.cwd(),manifest=JSON.parse(fs.readFileSync("manifest.json","utf8"));
const id=[...createHash("sha256").update(Buffer.from(manifest.key,"base64")).digest().subarray(0,16)].map(x=>String.fromCharCode(97+(x>>4),97+(x&15))).join("");
const profile=fs.mkdtempSync(path.join(os.tmpdir(),"tra-chromium-"));
let context;
try{
 const launch=()=>chromium.launchPersistentContext(profile,{channel:"chromium",headless:true,args:["--disable-extensions-except="+root,"--load-extension="+root,"--disable-background-networking","--no-proxy-server","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"]});
 async function isolatedPage(){
   await context.route(/^https?:\/\//,route=>route.abort("blockedbyclient"));
   const p=await context.newPage();
   await p.goto("chrome-extension://"+id+"/extension/ui/lab.html");
   await p.locator("#opiStart").waitFor();
   return p;
 }
 // Provision only the disposable profile's existing lab lock, then terminate
 // the entire first browser. Any in-flight install/login bootstrap dies with it.
 context=await launch();
 const setup=await isolatedPage();
 await setup.evaluate(async()=>{
   await chrome.storage.local.set({signalLabLock:true});
   const s=await chrome.storage.local.get("signalLabLock");
   if(s.signalLabLock!==true)throw Error("lab-lock-not-persisted");
 });
 await context.close();context=null;
 // Restart with the persisted lock already active before onStartup runs.
 context=await launch();
 const page=await isolatedPage();
 assert.equal(await page.evaluate(async()=>(await chrome.storage.local.get("signalLabLock")).signalLabLock),true,"Lab lock not persisted across restart");
 await page.waitForFunction(async()=>{try{const r=await chrome.runtime.sendMessage({type:"SIGNAL_LAB_CONTEXT"});return r?.ok===true&&r.active!==true;}catch{return false;}},{},{timeout:15000});
 const isolation=await page.evaluate(async()=>{
   const stored=await chrome.storage.local.get("effectifState");
   if(stored.effectifState?.callId)return {ok:false,reason:"call-state-present"};
   const tabs=await chrome.tabs.query({});
   const platform=t=>[t.url,t.pendingUrl].some(u=>/^https:\/\/app\.cloudinterpreter\.com(?:\/|$)/i.test(u||""));
   const signin=t=>[t.url,t.pendingUrl].filter(u=>/^https:\/\/app\.cloudinterpreter\.com(?:\/|$)/i.test(u||"")).every(u=>/^https:\/\/app\.cloudinterpreter\.com\/auth\/signin(?:[?#].*)?$/i.test(u));
   const matches=tabs.filter(platform);
   if(matches.some(t=>!signin(t)))return {ok:false,reason:"unexpected-platform-tab"};
   // Only the bootstrap's login probe in this ephemeral CI profile.
   if(matches.length)await chrome.tabs.remove(matches.map(t=>t.id));
   const remaining=(await chrome.tabs.query({})).some(platform);
   return {ok:!remaining,reason:remaining?"platform-probe-remains":"isolated"};
 });
 assert.equal(isolation.ok,true,isolation.reason);
 await page.bringToFront();
 await page.locator("#opiStart").click();
 try{await page.waitForFunction(()=>["pass","fail"].includes(document.getElementById("opiStatus").dataset.result),{},{timeout:45000});}catch(e){const stage=await page.locator("#opiStatus").getAttribute("data-stage").catch(()=>null);throw Error("Chromium laboratory timed out at "+(stage||"before-start"));}
 const state=await page.locator("#opiStatus").evaluate(e=>({result:e.dataset.result,stage:e.dataset.stage,reason:e.dataset.reason}));
 assert.equal(state.result,"pass","Actual Chromium lab failed at "+state.stage+"; reason="+(state.reason||"unreported"));
 const cdp=await context.newCDPSession(page);
 const children=n=>[...(n.children||[]),...(n.shadowRoots||[]),...(n.contentDocument?[n.contentDocument]:[])];
 const collect=(n,cls,out=[])=>{const a=n.attributes||[];if(a.some((v,i)=>i%2===0&&v==="class"&&a[i+1].split(/\s+/).includes(cls))){const content=x=>x.nodeValue||children(x).map(content).join("");out.push(content(n));}for(const c of children(n))collect(c,cls,out);return out;};
 const dom=await cdp.send("DOM.getDocument",{depth:-1,pierce:true});
 const roles=collect(dom.root,"role"),texts=collect(dom.root,"text");
 for(const r of ["CLIENTE","LEP","INTÉRPRETE"])assert.ok(roles.includes(r),"Missing actual rendered role: "+r);
 for(const t of ["No, 5 mg.","Yes, 5 mg.","No, cinco miligramos."])assert.ok(texts.includes(t),"Missing actual rendered literal");
 await page.locator("#opiClear").click();
 await page.waitForFunction(()=>document.getElementById("opiStatus").dataset.result==="");
 const cleared=await cdp.send("DOM.getDocument",{depth:-1,pierce:true});
 assert.ok(!collect(cleared.root,"text").some(t=>["No, 5 mg.","Yes, 5 mg.","No, cinco miligramos."].includes(t)));
 console.log("TRA_CHROMIUM_LAB=PASS; actual worklet, three roles, overlay, clear; mock ASR only, no external network");
}finally{await context?.close();fs.rmSync(profile,{recursive:true,force:true});}
