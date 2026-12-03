(function(){
"use strict";
const $=id=>document.getElementById(id);
const api=SignalObservabilityRelay;
const say=(t,error=false)=>{$("status").textContent=t;$("status").style.color=error?"#ff8b8b":"#76d7a5";};
let normalPreview=false;
function visible(node,v){if(node){node.hidden=!v;node.style.display=v?"":"none";}}
async function syncSettings(){const r=await chrome.runtime.sendMessage({type:"SI_DRIVE_SYNC_SETTINGS"});if(!r?.ok)throw Error(r?.error||"settings-sync-failed");return r;}
async function render(){
  const info=await api.getStatus(), connected=info.connected;
  const preview=connected&&normalPreview;
  const authError=/google-authorization-required|drive-http-401|drive-permission-required/.test(info.settingsSyncError||"");
  visible($("driveConnect"),!connected||authError);
  if($("driveAutoSyncInfo"))$("driveAutoSyncInfo").textContent=info.settingsSyncError?"Sincronizacion pendiente: "+info.settingsSyncError:info.settingsDeferred?"Preferencias: se recuperaran al terminar la llamada":info.lastSettingsAt?"Preferencias sincronizadas: "+new Date(info.lastSettingsAt).toLocaleString():"Sincronizacion automatica cada minuto";
  $("driveConnect").disabled=!info.configured;
  visible($("driveDisconnect"),connected);
  visible($("driveSaveSettings"),connected);
  visible($("driveViewSwitch"),connected);
  $("driveViewSwitch").textContent=preview?"Volver a modo Developer":"Vista usuario normal";
  visible($("export"),connected&&!preview);
  visible(document.querySelector(".publish-card"),connected&&!preview);
  visible($("telemetryMeta")?.closest(".sub-card"),connected&&!preview);
  visible($("last"),connected&&!preview);
  visible($("telemetryCount")?.closest(".panel-heading-meta")||$("telemetryCount"),connected&&!preview);
  if($("githubAuthInfo"))$("githubAuthInfo").textContent=info.connected?"Google Drive vinculado · "+(preview?"Vista usuario":"Developer"):(info.error||"Sin vincular");
}
$("driveConnect").addEventListener("click",async()=>{
  $("driveConnect").disabled=true;
  try{await api.connectDeveloper();say("Cuenta Developer verificada. Sincronizacion privada habilitada.");await render();try{await syncSettings();say("Preferencias verificadas en Drive.");}catch(_){say("Cuenta vinculada; preferencias pendientes de sincronizar.",true);}chrome.runtime.sendMessage({type:"SIGNAL_OBSERVATION_SYNC_NOW"}).catch(()=>{});}
  catch(e){say(String(e.message||e),true);}
  finally{await render();}
});
$("driveDisconnect").addEventListener("click",async()=>{try{await api.disconnect();normalPreview=false;say("Drive desvinculado. Persistencia local activa.");}catch(e){say(String(e.message||e),true);}await render();});
$("driveSaveSettings").addEventListener("click",async()=>{try{await syncSettings();say("Preferencias verificadas en Drive.");}catch(e){say(String(e.message||e),true);}});
$("driveViewSwitch").addEventListener("click",async()=>{const s=await api.getStatus();if(!s.connected)return;normalPreview=!normalPreview;await render();});
chrome.storage.onChanged.addListener((changes,area)=>{if(area==="local"&&(changes.siDriveDeveloperBindingV1||changes.siDriveLastObservationV1||changes.siDriveAutoSyncHealthV2))render().catch(()=>{});});
render().catch(()=>{});
})();
