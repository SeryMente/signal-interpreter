// Synthetic fixture ONLY. Never import this module from an extension or deployed server.
// A shared in-memory test double models atomic insertion; it is not durable storage.
export function fixtureAdmissionStore({readbackFault=false}={}){
 const rows=new Map();let faulty=readbackFault;
 const store=Object.freeze({
   async claimStart(record){
     if(rows.has(record.id))return false;
     rows.set(record.id,Object.freeze({...record}));return true;
   },
   async readStarted(id){
     const r=rows.get(id);
     return !r?null:faulty?{...r,expiresAt:r.expiresAt+1}:{...r};
   }
 });
 return Object.freeze({store,restoreReadback(){faulty=false},count:()=>rows.size});
}
