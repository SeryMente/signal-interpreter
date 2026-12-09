// A single semantic renderer for both OPI presentations. No storage, network,
// audio, language inference, role inference, or HTML interpretation.
const roles=new Set(["CLIENTE","LEP","INTÉRPRETE","POR IDENTIFICAR"]);
const roleOf=v=>roles.has(v)?v:"POR IDENTIFICAR";
const timeOf=ms=>{if(!Number.isFinite(ms)||ms<0)return "—";const n=Math.floor(ms/1000);return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0")};
function same(a,b){return a&&["id","role","language","text","startMs","endMs","overlap"].every(k=>a[k]===b[k])}
export function createOpiSemanticRenderer(host,{onAssign}={}){
 if(!host?.ownerDocument||typeof host.replaceChildren!=="function")throw Error("renderer-host-required");
 const doc=host.ownerDocument;let nodes=new Map(),last=[];
 function turn(row){
   const el=doc.createElement("article"),meta=doc.createElement("div"),body=doc.createElement("div"),role=roleOf(row.role);
   el.className="turn "+(role==="INTÉRPRETE"?"me":role==="LEP"?"professional":role==="CLIENTE"?"client":"");
   el.dataset.opiRole=role;meta.className="turn-meta";body.className="text";
   for(const [cls,v] of [["name",role],["lang",String(row.language||"und").toUpperCase()],["time",timeOf(row.startMs)]]){
     const n=doc.createElement("span");n.className=cls;n.textContent=v;meta.appendChild(n)
   }
   if(row.overlap){const n=doc.createElement("span");n.className="source";n.textContent="SOLAPAMIENTO";meta.appendChild(n)}
   if(role==="POR IDENTIFICAR"&&typeof onAssign==="function")for(const r of ["CLIENTE","LEP"]){
     const b=doc.createElement("button");b.type="button";b.textContent=r;b.setAttribute("aria-label","Confirmar "+r);
     b.addEventListener("click",e=>{if(e.isTrusted)onAssign(row.id,r,e)});meta.appendChild(b)
   }
   body.textContent=row.text;el.append(meta,body);return el
 }
 function clear(){host.replaceChildren();nodes.clear();last=[];return host.childNodes.length===0}
 function render(s){
   if(!s||!Array.isArray(s.rows)||!Array.isArray(s.gaps)||s.state!=="active"){clear();return false}
   const ids=new Set();for(const r of s.rows){if(!r||typeof r.id!=="string"||ids.has(r.id)||typeof r.text!=="string"){clear();return false}ids.add(r.id)}
   if(last.length===s.rows.length&&s.rows.every((r,i)=>same(last[i],r))&&host.childNodes.length)return true;
   const next=new Map(),fragment=doc.createDocumentFragment();
   for(const row of s.rows){const old=nodes.get(row.id),node=old&&same(old.row,row)?old.node:turn(row);next.set(row.id,{row:{...row},node});fragment.appendChild(node)}
   if(!s.rows.length){const e=doc.createElement("p");e.className="empty";e.textContent="Sin texto todavía; no se infiere silencio.";fragment.appendChild(e)}
   host.replaceChildren(fragment);nodes=next;last=s.rows.map(r=>({...r}));return host.childNodes.length>0
 }
 return Object.freeze({render,clear})
}
