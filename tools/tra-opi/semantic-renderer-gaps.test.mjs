// Synthetic DOM contract only. No browser, audio, provider, storage or network.
import test from "node:test";
import assert from "node:assert/strict";
import {createOpiSemanticRenderer} from "../../extension/tra-opi/semantic-renderer.mjs";
class Node {
 constructor(doc,tag){this.ownerDocument=doc;this.tag=tag;this.childNodes=[];this.dataset={};this.attrs={};this.value="";this.listeners=[]}
 get textContent(){return this.value+this.childNodes.map(n=>n.textContent).join("")}
 set textContent(v){this.value=String(v);this.childNodes=[]}
 setAttribute(k,v){this.attrs[k]=String(v)}
 appendChild(n){if(n.tag==="#fragment"){for(const c of [...n.childNodes])this.appendChild(c);n.childNodes=[];return n}this.childNodes.push(n);return n}
 append(...items){for(const n of items)this.appendChild(n)}
 replaceChildren(...items){this.childNodes=[];this.value="";this.append(...items)}
 addEventListener(type,fn){this.listeners.push([type,fn])}
}
function fixture(){const doc={createElement:t=>new Node(doc,t),createDocumentFragment:()=>new Node(doc,"#fragment")};const host=doc.createElement("main");let assigned=0;
 const renderer=createOpiSemanticRenderer(host,{onAssign:()=>assigned++});
 return {host,renderer,assigned:()=>assigned,markers:()=>host.childNodes.filter(n=>n.attrs["data-opi-gap"]==="true"),rows:()=>host.childNodes.filter(n=>n.tag==="article")}
}
const row=(id,startMs,text=id,role="POR IDENTIFICAR")=>({id,startMs,endMs:startMs+250,language:"es",role,text,overlap:false});
const gap=(startMs,endMs,code="timeout")=>({source:"private-fixture-source",sequence:1,startMs,endMs,code});
const active=(rows=[],gaps=[])=>({state:"active",rows,gaps});
test("empty initial view keeps original no-silence statement",()=>{const f=fixture();assert.equal(f.renderer.render(active()),true);assert.equal(f.host.textContent,"Sin texto todavía; no se infiere silencio.");assert.equal(f.markers().length,0)});
test("gap-only snapshot exposes incomplete coverage and exact milliseconds",()=>{const f=fixture();assert.equal(f.renderer.render(active([],[gap(125,6500)])),true);assert.equal(f.markers().length,1);assert.match(f.host.textContent,/00:00\.125–00:06\.500/);assert.match(f.host.textContent,/no equivale a silencio/);assert.doesNotMatch(f.host.textContent,/Sin texto todavía|private-fixture-source/)});
test("gap-only mutation refreshes even when the text rows do not change",()=>{const f=fixture(),rows=[row("first",0)];f.renderer.render(active(rows));const node=f.rows()[0];f.renderer.render(active(rows,[gap(100,200)]));assert.equal(f.rows()[0],node);assert.equal(f.markers().length,1);f.renderer.render(active(rows,[gap(100,200,"provider-rate-limit")]));assert.match(f.markers()[0].textContent,/Límite del proveedor/);f.renderer.render(active(rows));assert.equal(f.markers().length,0);assert.equal(f.rows()[0],node)});
test("markers ordered by interval, existing turn order and overlapping source text remain",()=>{const f=fixture(),rows=[row("early",0,"texto uno"),row("middle",1000,"texto dos"),row("late",2000,"texto tres")];f.renderer.render(active(rows,[gap(1600,5000),gap(500,3500)]));assert.deepEqual(f.host.childNodes.map(n=>n.tag),["article","p","article","p","article"]);assert.deepEqual(f.rows().map(n=>n.childNodes[1].textContent),rows.map(r=>r.text));assert.match(f.markers()[0].textContent,/00:00\.500/);assert.match(f.markers()[1].textContent,/00:01\.600/)});
test("unknown reasons and malformed intervals show typed generic marker without raw data",()=>{const f=fixture();f.renderer.render(active([],[{source:"secret-test-id",code:"<script>arbitrary</script>",startMs:-1,endMs:9},null]));assert.equal(f.markers().length,2);for(const n of f.markers()){assert.match(n.textContent,/Tiempo no verificable.*Resultado no disponible/);assert.equal(n.childNodes.length,0);assert.equal(n.listeners.length,0)}assert.doesNotMatch(f.host.textContent,/secret-test-id|script|arbitrary/)});
test("known tail marker is not attributed to a speaker or counted as dialogue",()=>{const f=fixture();f.renderer.render(active([row("x",0,"hola")],[{...gap(250,400,"tail-not-transcribed"),sequence:null}]));assert.equal(f.rows().length,1);const marker=f.markers()[0];assert.match(marker.textContent,/Final de intervalo sin transcribir/);assert.equal(marker.dataset.opiRole,undefined);assert.equal(marker.listeners.length,0);assert.equal(f.assigned(),0)});
test("unchanged normalized gap snapshot does not remount or duplicate markers",()=>{const f=fixture();const a=active([row("x",0)],[gap(0,100)]);f.renderer.render(a);const before=f.markers()[0];f.renderer.render(structuredClone(a));assert.equal(f.markers()[0],before);assert.equal(f.markers().length,1)});
test("clear, stop and invalid row input remove both transcript and gap markers",()=>{const f=fixture(),a=active([row("x",0)],[gap(0,100)]);f.renderer.render(a);assert.equal(f.renderer.clear(),true);assert.equal(f.host.childNodes.length,0);assert.equal(f.renderer.render(a),true);assert.equal(f.renderer.render({...a,state:"stopped"}),false);assert.equal(f.host.childNodes.length,0);f.renderer.render(a);assert.equal(f.renderer.render(active([row("x",0),row("x",2)],a.gaps)),false);assert.equal(f.host.childNodes.length,0)});
