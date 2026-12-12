const leCfg={base:"http://127.0.0.1:8766",pollMs:2000,timeoutMs:600000,key:"office-local-engine-recent"};
let leJob=null,leSubmitting=false,leCancelled=false;
const leCameras=["push_in","pull_out","pan","orbit","static"];
const leVerbs={rise:"rises into place",slide:"slides across",drop:"drops into place",orbit:"orbits the focus",pulse:"pulses to draw attention",tilt:"tilts to reveal detail",still:"holds in view"};
const leMessages={
 invalid_plan:"The local engine rejected this storyboard (invalid plan). Edit the prompt and try again; nothing was rendered.",
 speech_unavailable:"The local engine has no working speech voice. Install or enable a system voice on that PC, then press Make with Local Engine again.",
 encode_failed:"The local engine could not encode the MP4 (encode failed). Check ffmpeg on that PC, then press Make with Local Engine again."
};
function leStatus(m){if(typeof otStatus==="function")otStatus(m);const e=$("leStatus");if(e){e.hidden=false;e.textContent=m;}}
function leUi(){
 const busy=!!leJob||leSubmitting;
 if($("leCancel"))$("leCancel").disabled=!busy;
}
function leHash(s){let h=5381;for(let i=0;i<s.length;i++)h=((h<<5)+h+s.charCodeAt(i))>>>0;return h.toString(16);}
function leText(x,n){return String(x??"").replace(/\s+/g," ").trim().slice(0,n);}
// Office storyboard (build-reveal-plan normalized output) -> engine contract plan.
function leToContractPlan(plan,camera=""){
 const fixed={macro:"push_in",dolly:"pan",turntable:"orbit"}[camera];
 const defaults=["push_in","pan","orbit","pull_out","push_in","pan"];
 const title=leText(plan?.title,80);
 const scenes=(plan?.scenes||[]).slice(0,6).map((s,i)=>{
  const subject=leText(s.label||plan.title,80);
  const layers=[...(s.layers||[])].sort((a,b)=>b.w*b.h-a.w*a.h).slice(0,6);
  const seen=new Map();
  const assets=layers.map(l=>{
   const base=subject+" "+(l.shape==="polygon"?"shape":l.shape),n=(seen.get(base)||0)+1;seen.set(base,n);
   return {name:leText(n>1?base+" "+n:base,60),motion:Object.hasOwn(leVerbs,l.action)?l.action:"still"};
  });
  const moving=layers.find(l=>l.action&&l.action!=="still");
  const action=leText(subject+" "+leVerbs[moving?.action||"still"],160);
  return {subject,action,assets,camera:fixed||defaults[i%defaults.length],line:leText(s.voice,220)};
 });
 return {title,scenes};
}
function leValidContract(p){
 return !!p&&!!p.title&&Array.isArray(p.scenes)&&p.scenes.length>=3&&p.scenes.length<=6&&
  p.scenes.every(s=>s.subject&&s.action&&s.line&&leCameras.includes(s.camera)&&Array.isArray(s.assets)&&s.assets.length>0);
}
function leSave(rec){leJob=rec;try{sessionStorage.setItem(leCfg.key,JSON.stringify(rec));}catch{}}
function leClear(){leJob=null;try{sessionStorage.removeItem(leCfg.key);}catch{}}
function leLoad(){
 if(leJob)return leJob;
 try{const r=JSON.parse(sessionStorage.getItem(leCfg.key)||"null");if(r&&/^[A-Za-z0-9_-]{4,64}$/.test(r.id||""))return r;}catch{}
 return null;
}
function leDownError(e){
 if(e?.leMessage)return e.leMessage;
 if(e instanceof TypeError||/fetch|network|Failed/i.test(e?.message||""))return "The local engine is not running at 127.0.0.1:8766. Start it on this PC, then press Make with Local Engine again.";
 return e?.message||"The local engine could not finish this video.";
}
function leFail(message){const e=Error(message);e.leMessage=message;return e;}
async function leJson(path,opt){
 const r=await fetch(leCfg.base+path,opt);
 let d=null;try{d=await r.json();}catch{}
 return {ok:r.ok,status:r.status,data:d};
}
function leTyped(d){return d&&leMessages[d.error_type]?leMessages[d.error_type]+(d.message?" Detail: "+leText(d.message,160):""):null;}
async function leHealth(){
 let h;
 try{h=await leJson("/api/health");}catch{throw leFail("The local engine is not running at 127.0.0.1:8766. Start it on this PC, then press Make with Local Engine again.");}
 if(!h.ok||!h.data?.ok)throw leFail("The local engine answered but is not ready. Restart it and try again.");
 if(h.data.speech===false)throw leFail(leMessages.speech_unavailable);
 if(h.data.ffmpeg===false)throw leFail(leMessages.encode_failed);
}
async function leSubmit(contract,subject){
 {
  const r=await leJson("/api/jobs",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(contract)});
  if(r.status===202&&/^[A-Za-z0-9_-]{4,64}$/.test(r.data?.id||"")){
   const rec={id:r.data.id,subject,planKey:leHash(JSON.stringify(contract))};leSave(rec);return rec;
  }
  if(r.status===202)throw leFail("The local engine did not return a usable job ID. Do not resubmit until you press Check local result.");
  throw leFail(leTyped(r.data)||(r.status===400||r.status===422?leMessages.invalid_plan:"The local engine refused the job (HTTP "+r.status+")."));
 }
}
async function leDownload(rec){
 const r=await fetch(leCfg.base+"/api/jobs/"+rec.id+"/file");
 if(!r.ok)throw leFail("The local engine has no finished file for this job (HTTP "+r.status+"). Use Check local result.");
 const buf=await r.arrayBuffer(),blob=new Blob([buf],{type:"video/mp4"});
 const q=await aeProbe(blob);
 if(!q.video||!q.audio||q.w!==1080||q.h!==1920)throw leFail("The downloaded file did not pass its media check (needs 1080x1920 with video and audio). It was not saved.");
 return {blob,q,name:"office-local-engine-"+rec.id+".mp4"};
}
async function lePoll(rec){
 const deadline=Date.now()+leCfg.timeoutMs;leCancelled=false;
 while(Date.now()<deadline){
  if(leCancelled)return null;
  let r;
  try{r=await leJson("/api/jobs/"+rec.id);}catch{throw leFail("Lost contact with the local engine. Start it again, then use Check local result; do not submit again.");}
  if(leCancelled)return null;
  if(r.status===404){leClear();throw leFail("The local engine no longer knows this job. You may submit again.");}
  const d=r.data||{};
  if(d.status==="failed"){leClear();throw leFail(leTyped(d)||d.message||"The local engine could not finish this video.");}
  if(d.status==="completed")return leDownload(rec);
  leStatus("Local engine: "+(d.status==="queued"?"queued":"working")+(d.stage?" · "+leText(d.stage,80):"")+". You can leave this tab; do not submit again.");
  await new Promise(x=>setTimeout(x,leCfg.pollMs));
 }
 throw leFail("The local engine has not returned a result yet. Use Check local result; do not submit again.");
}
async function leExecute(contract,subject){
 if(leJob||leSubmitting){leStatus("A local engine job is already running. Wait for it, or use Cancel.");return;}
 if(!leValidContract(contract)){leStatus(leMessages.invalid_plan);return;}
 leSubmitting=true;otBusy=true;otLocks(true);leUi();
 try{
  let rec=leLoad();const key=leHash(JSON.stringify(contract));
  if(rec&&rec.planKey===key){leJob=rec;leStatus("This storyboard is already submitted. Resuming the same job instead of submitting again.");}
  else{
   leStatus("Checking the local engine…");await leHealth();
   leStatus("Submitting storyboard to the local engine…");rec=await leSubmit(contract,subject);
  }
  leJob=rec;leUi();
  const res=await lePoll(rec);
  if(!res){leStatus("Cancelled. Nothing was saved.");return;}
  leClear();
  otSaveResult(res.blob,res.name,res.q,String(rec.subject||"Local engine video"),"Local engine voice · Local MP4");
 }catch(e){leStatus(leDownError(e));}
 finally{leJob=null;leSubmitting=false;otBusy=false;otLocks(false);leUi();}
}
async function leCheck(){
 if(otBusy||yrBusy||videoRecording||aeBusy)return;
 const rec=leLoad();
 if(!rec){leStatus("No local engine job was submitted in this browser tab.");return;}
 otBusy=true;otLocks(true);leJob=rec;leUi();
 try{
  const res=await lePoll(rec);
  if(!res){leStatus("Cancelled. Nothing was saved.");return;}
  leClear();
  otSaveResult(res.blob,res.name,res.q,String(rec.subject||"Local engine video"),"Local engine voice · Local MP4");
 }catch(e){leStatus(leDownError(e));}
 finally{leJob=null;otBusy=false;otLocks(false);leUi();}
}
async function leCancel(){
 const rec=leJob||leLoad();
 if(!rec){leStatus("No local engine job to cancel.");return;}
 leCancelled=true;
 try{
  const r=await fetch(leCfg.base+"/api/jobs/"+rec.id+"/cancel",{method:"POST"});
  leClear();
  leStatus(r.ok?"Cancel sent to the local engine.":"The local engine could not confirm the cancel (HTTP "+r.status+"). Check the engine window.");
 }catch{leStatus("Could not reach the local engine to cancel. The job may still be running on that PC.");}
 leUi();
}
async function leRun(){
 if(otBusy||yrBusy||videoRecording||aeBusy||leJob||leSubmitting)return;
 const prompt=$("brPrompt")?.value.trim()||"",language=$("otLanguage").value,look=$("brLook")?.value||"",camera=$("brCamera")?.value||"";
 const reference=typeof brReference!=="undefined"&&brReference?brReference[0]:"";
 const key=JSON.stringify([prompt,language,look,camera,reference]);
 let plan=typeof brCache!=="undefined"&&brCache?.key===key?brCache.plan:null;
 if(!plan){
  if(prompt.length<8||prompt.length>850){leStatus("Enter a prompt of 8–850 characters.");$("brPrompt")?.focus();return;}
  if(!$("brConsent")?.checked){leStatus("Confirm Gemini use to generate your storyboard. Rendering itself is free and local.");$("brConsent")?.focus();return;}
  otBusy=true;otLocks(true);
  try{
   leStatus("Designing your storyboard…");
   const r=await otJson("/api/faceless/build-reveal",{prompt,language,consent:true,...(look?{look}:{}),...(camera?{camera}:{}),...(reference?{reference}:{})});
   if(!r.plan?.title||![3,4].includes(r.plan.scenes?.length))throw Error("No complete animated storyboard was returned.");
   plan=r.plan;if(typeof brCache!=="undefined")brCache={key,plan};
  }catch(e){leStatus("Storyboard stopped: "+(e.message||"Try again."));return;}
  finally{otBusy=false;otLocks(false);}
 }
 return leExecute(leToContractPlan(plan,camera),plan.title);
}
