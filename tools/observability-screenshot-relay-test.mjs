import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import handler, {validateScreenshot} from "./observability-relay/api/screenshot.js";

const bytes=Buffer.from([0xFF,0xD8,...Array(256).fill(17),0xFF,0xD9]);
const base64=bytes.toString("base64");
const sha256=createHash("sha256").update(bytes).digest("hex");
const input={
  schema:"signal-interpreter-platform-screenshot/v1",
  origin:"https://app.cloudinterpreter.com",
  route:"/call/abcdefghijklmnopqrstuvwxyz",
  capturedAt:"2026-10-08T16:00:00.000Z",
  mimeType:"image/jpeg",
  sha256,
  base64
};
const normalized=validateScreenshot(input);
assert.equal(normalized.route,"/call/<ID>");
assert.equal(normalized.hash,sha256);
assert.equal(normalized.base64,base64);
assert.throws(()=>validateScreenshot({...input,sha256:"0".repeat(64)}),/does not match image bytes/);
const invalidBytes=Buffer.from([0,1,2,3]);
const invalidBase64=invalidBytes.toString("base64");
const invalidHash=createHash("sha256").update(invalidBytes).digest("hex");
assert.throws(()=>validateScreenshot({...input,sha256:invalidHash,base64:invalidBase64}),/Invalid JPEG screenshot bytes/);
assert.throws(()=>validateScreenshot({...input,origin:"https://example.com"}),/Screenshot origin rejected/);

const originalFetch=globalThis.fetch;
const originalToken=process.env.GITHUB_TOKEN;
const readRefs=[];
let writtenPayload=null;
process.env.GITHUB_TOKEN="fixture-token";
globalThis.fetch=async function(url,init){
  const method=String(init&&init.method||"GET").toUpperCase();
  if(method==="GET"){
    readRefs.push(String(url));
    return{ok:false,status:404,text:async()=>'{ "message":"Not Found" }'};
  }
  if(method==="PUT"){
    writtenPayload=JSON.parse(init.body);
    return{ok:true,status:201,text:async()=>JSON.stringify({content:{sha:"screenshot-blob"},commit:{sha:"screenshot-commit"}})};
  }
  throw new Error("Unexpected method "+method+" "+url);
};
try{
  let statusCode=0,responseBody=null;
  const response={
    setHeader(){},
    status(code){statusCode=code;return this;},
    json(value){responseBody=value;return this;},
    end(){return this;}
  };
  await handler({method:"POST",body:input},response);
  assert.equal(statusCode,200);
  assert.equal(responseBody.accepted,true);
  assert.equal(responseBody.duplicate,false);
  assert.ok(readRefs.length>0&&readRefs.every(url=>url.includes("?ref=observations")),"screenshot relay reads must use the observations branch");
  assert.equal(writtenPayload.branch,"observations","screenshot relay writes must use the observations branch");
  console.log("OBSERVABILITY_SCREENSHOT_RELAY_TEST=PASS");
}finally{
  globalThis.fetch=originalFetch;
  if(originalToken===undefined)delete process.env.GITHUB_TOKEN;else process.env.GITHUB_TOKEN=originalToken;
}
