// A single semantic renderer for both OPI presentations. No storage, network,
// audio, language inference, role inference, or HTML interpretation.
const roles=new Set(["CLIENTE","LEP","INTÉRPRETE","POR IDENTIFICAR"]);
const roleOf=v=>roles.has(v)?v:"POR IDENTIFICAR";
const timeOf=ms=>{if(!Number.isFinite(ms)||ms<0)return "—";const n=Math.floor(ms/1000);return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0")};
function same(a,b){return a&&["id","role","language","text","startMs","endMs","overlap"].every(k=>a[k]===b[k])}
// Technical gap markers never assert silence, a particular speaker, or
// that other sources had no result. Never expose source IDs or raw codes.
const gapReasons=new Map([
 ["backlog","Cola de transcripción saturada"],["sequence-gap","Secuencia incompleta"],
 ["tail-not-transcribed","Final de intervalo sin transcribir"],["provider-rate-limit","Límite del proveedor"],
 ["provider-unavailable","Proveedor no disponible"],["provider-rejected","Solicitud rechazada"],
 ["provider-response","Respuesta no utilizable"],["timeout","Tiempo de espera agotado"],
 ["capture-permission","Procesamiento no autorizado"],["identity-lost","Identidad no vigente"],
 ["cancelled","Procesamiento interrumpido"],["transport-error","Error de transporte"],
 ["invalid-window","Intervalo no válido"],["speaker-attribution","Atribución no verificada"]
]);
const safeMs=ms=>Number.isSafeInteger(ms)&&ms>=0;
const preciseTime=ms=>timeOf(ms)+"."+String(ms%1000).padStart(3,"0");
function gapOf(g){
 const valid=safeMs(g?.startMs)&&safeMs(g?.endMs)&&g.endMs>g.startMs;
 return {startMs:valid?g.startMs:null,endMs:valid?g.endMs:null,
  label:gapReasons.get(g?.code)||"Resultado no disponible"};
}
const sameGap=(a,b)=>a&&a.startMs===b.startMs&&a.endMs===b.endMs&&a.label===b.label;
function gapOrder(a,b){
 if(a.startMs===null)return b.startMs===null?0:1;
 if(b.startMs===null)return -1;
 return a.startMs-b.startMs||a.endMs-b.endMs;
}
export function createOpiSemanticRenderer(host,{onAssign}={}){
 if(!host?.ownerDocument||typeof host.replaceChildren!=="function")throw Error("renderer-host-required");
 const doc=host.ownerDocument;let nodes=new Map(),last=[],lastGaps=[];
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
 function gapMarker(g){
   const p=doc.createElement("p");p.className="empty";
   p.setAttribute("data-opi-gap","true");
   const range=g.startMs===null?"Tiempo no verificable":preciseTime(g.startMs)+"–"+preciseTime(g.endMs);
   p.textContent="Cobertura incompleta · "+range+" · "+g.label+". Al menos una fuente sin resultado; no equivale a silencio.";
   return p
 }
 function clear(){host.replaceChildren();nodes.clear();last=[];lastGaps=[];return host.childNodes.length===0}
 function render(s){
   if(!s||!Array.isArray(s.rows)||!Array.isArray(s.gaps)||s.state!=="active"){clear();return false}
   const ids=new Set();for(const r of s.rows){if(!r||typeof r.id!=="string"||ids.has(r.id)||typeof r.text!=="string"){clear();return false}ids.add(r.id)}
   const gaps=s.gaps.map(gapOf).sort(gapOrder);
   if(last.length===s.rows.length&&s.rows.every((r,i)=>same(last[i],r))&&
      lastGaps.length===gaps.length&&gaps.every((g,i)=>sameGap(lastGaps[i],g))&&host.childNodes.length)return true;
   const next=new Map(),fragment=doc.createDocumentFragment();let index=0;
   // Preserve the engine's row sequence verbatim. Insert technical markers
   // by interval start; simultaneous rows from other sources stay visible.
   for(const row of s.rows){
     while(index<gaps.length&&gaps[index].startMs!==null&&safeMs(row.startMs)&&gaps[index].startMs<=row.startMs)fragment.appendChild(gapMarker(gaps[index++]));
     const old=nodes.get(row.id),node=old&&same(old.row,row)?old.node:turn(row);next.set(row.id,{row:{...row},node});fragment.appendChild(node)
   }
   while(index<gaps.length)fragment.appendChild(gapMarker(gaps[index++]));
   if(!s.rows.length&&!gaps.length){const e=doc.createElement("p");e.className="empty";e.textContent="Sin texto todavía; no se infiere silencio.";fragment.appendChild(e)}
   host.replaceChildren(fragment);nodes=next;last=s.rows.map(r=>({...r}));lastGaps=gaps;return host.childNodes.length>0
 }
 return Object.freeze({render,clear})
}
