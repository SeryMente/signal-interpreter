import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
const root=path.resolve(process.argv[2]||process.cwd());
const inv=JSON.parse(fs.readFileSync(path.join(root,'payload-sha256.json'),'utf8'));
assert.equal(inv.schema,'signal-interpreter-payload-sha256/v1');
assert.ok(inv.files.length>=60);
const pkg=fs.mkdtempSync(path.join(root,'package-ci-'));
const sha=b=>createHash('sha256').update(b).digest('hex').toUpperCase();
const tests=['autoanswer-profile-overlay-regression-test.mjs','autoanswer-runtime-guard-test.mjs','dashboard-navigation-test.mjs','microphone-global-toggle-test.mjs','microphone-guard-test.mjs','overlay-activation-regression-test.mjs','overlay-global-toggle-regression-test.mjs','portable-root-test.mjs','presence-connect-test.mjs','presence-guard-test.mjs','signal-interpreter-longitudinal-regression-test.mjs','tab-audio-preflight-test.mjs','transcription-disabled-regression-test.mjs','verify-release-package.mjs','autoanswer-latency-regression-test.mjs'];
const results=[];
try {
 const seen=new Set();
 for(const e of inv.files){
  assert.ok(typeof e.path==='string'&&!path.isAbsolute(e.path)&&!e.path.split(/[\\/]/).includes('..')&&!seen.has(e.path.toLowerCase()));
  seen.add(e.path.toLowerCase());
  const src=path.join(root,e.path),dest=path.join(pkg,e.path),data=fs.readFileSync(src);
  assert.equal(sha(data),String(e.sha256).toUpperCase(),e.path);
  fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,data);
 }
 fs.copyFileSync(path.join(root,'payload-sha256.json'),path.join(pkg,'payload-sha256.json'));
 for(const name of tests){
  assert.ok(seen.has('tools/'+name),name+' must be in inventory');
  const z=spawnSync(process.execPath,[path.join('tools',name)],{cwd:pkg,env:{SYSTEMROOT:process.env.SYSTEMROOT||'',WINDIR:process.env.WINDIR||'',TEMP:pkg,TMP:pkg,CI:'true'},encoding:'utf8',timeout:12000,maxBuffer:1024*1024,windowsHide:true});
  results.push({test:name,status:z.status,stdout:(z.stdout||'').trim().slice(-1600),stderr:(z.stderr||'').trim().slice(-1200),error:z.error?String(z.error):null});
  assert.equal(z.status,0,JSON.stringify(results.at(-1)));
 }
 console.log(JSON.stringify({resultado:'PASS',repositorio:'SeryMente/signal-interpreter',packageFiles:inv.files.length,passed:results.length,results}));
}finally{fs.rmSync(pkg,{recursive:true,force:true,maxRetries:3,retryDelay:100})}
