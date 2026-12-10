import fs from "node:fs";import path from "node:path";import os from "node:os";import {fileURLToPath,pathToFileURL} from "node:url";import {createHash,generateKeyPairSync} from "node:crypto";import {execFileSync} from "node:child_process";
const here=path.dirname(fileURLToPath(import.meta.url)),repo=path.resolve(here,"../.."),sha=x=>createHash("sha256").update(x).digest("hex"),base="6b7d9f50b149dd92cd0b5b73eab538ddaf79ff4d";
const runtime=fs.readFileSync(path.join(repo,"tools/obs-si65-c12-r02/obs-rpc-runtime.js")),db=fs.readFileSync(path.join(repo,"extension/telemetry-db.js"));
if(sha(runtime)!=="d4413e5e1593b0333fc2204fa17aa2c1119636ce73b8ca579ba30e0f02132d6e"||sha(db)!=="b510351db86fba0dad9843a1c1a283ba419f20cb53723c47d7e4b467fce5a56c")throw Error("pinned source mismatch");
if(execFileSync("git",["rev-parse","HEAD^"],{cwd:repo,encoding:"utf8"}).trim()!=="b183da40ce0b83bbe101064f1bd2dc567341d840")throw Error("diagnostic parent mismatch");
const {chromium}=await import(pathToFileURL(path.join(process.env.RUNNER_TEMP,"obs-c11-deps/node_modules/playwright/index.mjs")).href);
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"obs-c11-browser-")),ext=path.join(tmp,"extension"),profile=path.join(tmp,"profile");fs.mkdirSync(ext);
const pub=generateKeyPairSync("rsa",{modulusLength:2048}).publicKey.export({type:"spki",format:"der"}),key=pub.toString("base64"),eid=sha(pub).slice(0,32).replace(/./g,c=>"abcdefghijklmnop"[parseInt(c,16)]);
fs.writeFileSync(path.join(ext,"manifest.json"),JSON.stringify({manifest_version:3,name:"OBS C12 prefix diagnostic",version:"0.0.1",permissions:["storage"],background:{service_worker:"worker.js"},key}));
fs.writeFileSync(path.join(ext,"obs-rpc-runtime.js"),runtime);fs.writeFileSync(path.join(ext,"telemetry-db.js"),db);fs.copyFileSync(path.join(here,"worker.js"),path.join(ext,"worker.js"));
fs.writeFileSync(path.join(ext,"fixture.html"),'<!doctype html><meta charset="utf-8"><script src="fixture-page.js"></script><p>Offline diagnostic fixture</p>');
fs.writeFileSync(path.join(ext,"fixture-page.js"),'window.runFixture=phase=>chrome.runtime.sendMessage({phase});');
const receipt={base,head:execFileSync("git",["rev-parse","HEAD"],{cwd:repo,encoding:"utf8"}).trim(),runtimeSha256:sha(runtime),dbSha256:sha(db),status:"FAIL",phases:[],remote:"MOCK_ONLY local synthetic data",auth:"fixture only",noMedia:true,profileRemoved:false};
try{
 for(let phase=1;phase<=2;phase++){
 const ctx=await chromium.launchPersistentContext(profile,{channel:"chromium",headless:true,args:["--disable-gpu","--disable-background-networking","--disable-sync","--disable-component-update","--no-first-run","--no-default-browser-check","--host-resolver-rules=MAP * ~NOTFOUND","--disable-extensions-except="+ext,"--load-extension="+ext]});
 try{await ctx.route(/^https?:\/\//,r=>r.abort());const page=ctx.pages()[0]||await ctx.newPage();await page.goto("chrome-extension://"+eid+"/fixture.html",{timeout:20000});await page.waitForFunction(()=>typeof window.runFixture==="function",{},{timeout:10000});const result=await page.evaluate(p=>window.runFixture(p),phase);receipt.phases.push(result);console.log("PHASE "+phase+" "+JSON.stringify(result));if(!result||result.error||!result.results.every(x=>x.pass))throw Error("fixture phase failed");}finally{await ctx.close()}
 }
 receipt.status=receipt.phases.some(p=>p.defect)?"CUSTODY_DEFECT_REPRODUCED":"PASS";receipt.checks=receipt.phases.reduce((n,p)=>n+p.results.length,0);console.log("OBS_C12_R02_PREFIX_BROWSER "+receipt.checks+"/"+receipt.checks+" assertions; "+receipt.status+"; DRIVE_MOCK_ONLY; NO_AUDIO");if(receipt.status!=="PASS")process.exitCode=1;
}catch(e){receipt.error=String(e.stack||e);console.error(receipt.error);process.exitCode=1}finally{fs.rmSync(tmp,{recursive:true,force:true});receipt.profileRemoved=!fs.existsSync(tmp);fs.writeFileSync(path.join(here,"RESULT-C12-R02.json"),JSON.stringify(receipt,null,2)+"\n")}
