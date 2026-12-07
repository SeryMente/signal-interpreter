import fs from "node:fs";
import path from "node:path";
import {createHash} from "node:crypto";
const stage="dist/SignalInterpreter-TRA-candidate";
fs.mkdirSync(stage,{recursive:true});
const inventory=JSON.parse(fs.readFileSync("payload-sha256.json","utf8"));
const sha=b=>createHash("sha256").update(b).digest("hex").toUpperCase();
for(const e of inventory.files){const actual=sha(fs.readFileSync(e.path));if(actual!==e.sha256.toUpperCase())throw Error("inventory mismatch "+e.path);const dest=path.join(stage,e.path);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(e.path,dest);}
fs.copyFileSync("README.md",path.join(stage,"README.md"));
const manifest=JSON.parse(fs.readFileSync(path.join(stage,"manifest.json"),"utf8"));manifest.version_name=manifest.version+" TRA laboratory candidate";
fs.writeFileSync(path.join(stage,"manifest.json"),JSON.stringify(manifest,null,2)+"\n");
inventory.files.find(e=>e.path==="manifest.json").sha256=sha(fs.readFileSync(path.join(stage,"manifest.json")));
fs.writeFileSync(path.join(stage,"payload-sha256.json"),JSON.stringify(inventory,null,2)+"\n");
fs.writeFileSync(path.join(stage,"TRA-CANDIDATE-NO-PRODUCCION.txt"),"Candidato de laboratorio TRA. Base "+manifest.version+". No reemplazar la extension estable. Cargar solo en perfil Chrome de prueba. OPI sintetica, no transcripcion real. Main no integrado.\n");
for(const e of inventory.files)if(sha(fs.readFileSync(path.join(stage,e.path)))!==e.sha256.toUpperCase())throw Error("staged mismatch "+e.path);
console.log("CANDIDATE_PAYLOAD_SHA256=PASS entries="+inventory.files.length);
