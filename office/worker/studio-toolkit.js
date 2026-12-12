let vgToolkitJob=null;
function vgPcmFile(buffer){
 const x=buffer.getChannelData(0),hz=buffer.sampleRate;
 if(!Number.isInteger(hz)||hz<8000||hz>48000||buffer.duration>75)throw Error("Toolkit needs a mono voice track under 75 seconds.");
 const bytes=new ArrayBuffer(44+x.length*2),v=new DataView(bytes);
 const tag=(at,t)=>[...t].forEach((c,i)=>v.setUint8(at+i,c.charCodeAt(0)));
 tag(0,"RIFF");v.setUint32(4,bytes.byteLength-8,true);tag(8,"WAVE");tag(12,"fmt ");
 v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,hz,true);
 v.setUint32(28,hz*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,"data");v.setUint32(40,x.length*2,true);
 for(let i=0;i<x.length;i++)v.setInt16(44+i*2,Math.max(-1,Math.min(1,x[i]))*32767,true);
 return new Blob([bytes],{type:"audio/wav"});
}
async function vgToolkitReady(){
 if(typeof EN==="undefined"||!EN.token||typeof enApi!=="function")throw Error("Connect Local AI Engine first to use Toolkit.");
 const d=await enApi("/api/toolkit");
 if(!d?.available)throw Error("Agent Video Toolkit is not available on the connected PC.");
}
function vgToolkitPayload(s){
 const {title,subject,steps,cta,motion,mechanism,seconds,sceneStarts,captionCues}=s;
 return {title,subject,steps,cta,motion,mechanism,seconds,sceneStarts,captionCues};
}
async function vgToolkitSubmit(s,buffer,voice){
 const data=new FormData();
 data.append("spec",JSON.stringify(vgToolkitPayload(s)));data.append("audio",vgPcmFile(buffer),"voice.wav");
 const d=await enApi("/api/toolkit/render",{method:"POST",body:data});
 if(!/^[a-f0-9]{24}$/.test(d?.id||""))throw Error("Toolkit did not return a usable job ID. Do not resubmit until you check your PC.");
 vgToolkitJob={id:d.id,subject:s.subject,voice};
 try{sessionStorage.setItem("office-toolkit-recent",JSON.stringify(vgToolkitJob));}catch{}
 return vgToolkitJob;
}
async function vgToolkitPoll(job){
 const deadline=Date.now()+650000;
 while(Date.now()<deadline){
  const d=await enApi("/api/toolkit/render/"+job.id);
  if(d.status==="failed")throw Error(d.stage||"Toolkit render failed.");
  if(d.status==="completed"){
   const expected="office-toolkit-"+job.id+".mp4";
   if(d.name!==expected)throw Error("Toolkit returned an unexpected file name.");
   const res=await enApi("/api/files/outputs/"+expected,{raw:true}),blob=await res.blob();
   const q=await aeProbe(blob);
   if(!q.video||!q.audio||q.w!==1080||q.h!==1920)throw Error("The downloaded Toolkit file did not pass its media check.");
   return {blob,name:expected,q};
  }
  otStatus(d.stage||"Toolkit is working on the PC. You can leave this tab.");
  await new Promise(r=>setTimeout(r,2400));
 }
 throw Error("Toolkit has not returned a result yet. Use Check Toolkit result; do not submit again.");
}
async function vgCheckRecent(){
 if(otBusy||yrBusy||videoRecording||aeBusy)return;
 let rec=vgToolkitJob;
 try{if(!rec)rec=JSON.parse(sessionStorage.getItem("office-toolkit-recent")||"null");}catch{}
 if(!rec||!(/^[a-f0-9]{24}$/.test(rec.id))){otStatus("No Toolkit job was submitted in this browser tab.");return;}
 otBusy=true;otLocks(true);
 try{
  await vgToolkitReady();
  const {blob,name,q}=await vgToolkitPoll(rec);
  otSaveResult(blob,name,q,String(rec.subject||"Toolkit video"),String(rec.voice||"Narration")+" · Toolkit MP4");
 }catch(e){otStatus(e.message||"Cannot check the Toolkit result.");}
 finally{otBusy=false;otLocks(false);}
}
function vgToolkitMode(){
 const selected=$("otRenderer")?.value==="toolkit",cloud=$("otCloudControls"),badge=$("otToolkitInfo"),ref=$("otCloudReference");
 const standalone=$("otMotion")?.value==="build-reveal";
 if(cloud)cloud.hidden=selected||standalone;if(badge)badge.hidden=!selected||standalone;if(ref)ref.hidden=selected||standalone;
}
function vgToolkitInit(){
 const renderer=$("otRenderer");
 if(!renderer)return;
 try{
  const saved=localStorage.getItem("office-render-engine");
  if(["browser","toolkit"].includes(saved))renderer.value=saved;
  else if(typeof navigator!=="undefined"&&/Windows/i.test(navigator.userAgent))renderer.value="toolkit";
 }catch{}
 if(typeof brUpdate==="function")brUpdate();else vgToolkitMode();
}
function vgToolkitChanged(){
 try{localStorage.setItem("office-render-engine",$("otRenderer").value);}catch{}
 vgToolkitMode();
}
async function vgLocalCreate(){
 if(otBusy||yrBusy||videoRecording||aeBusy)return;
 const topic=$("otTopic").value.trim(),language=$("otLanguage").value,motion=$("otMotion").value,notes=$("otReferenceNotes")?.value.trim()||"";
 if(topic.length<3){otStatus("Enter your topic first. Toolkit does not need a YouTube link.");$("otTopic").focus();return;}
 if(motion==="cutaway"&&(!vgMechanism(topic)||language!=="en"||notes)){
  otStatus("Choose English and a fries or zipper topic without notes for Cinematic Cutaway. For another topic choose Depth or Illustrated.");
  return;
 }
 otBusy=true;otLocks(true);$("yrLink").disabled=true;$("otPreview")?.pause?.();$("otResult").hidden=true;
 otStatus("Connecting to the Toolkit on your PC…");
 try{
  await vgToolkitReady();
  const d=await enApi("/api/toolkit/create",{method:"POST",body:{topic,language,motion,notes}});
  if(!/^[a-f0-9]{24}$/.test(d?.id||""))throw Error("Toolkit did not return a job ID. Check the Local AI Engine before resubmitting.");
  vgToolkitJob={id:d.id,subject:topic,voice:"Windows voice"};
  try{sessionStorage.setItem("office-toolkit-recent",JSON.stringify(vgToolkitJob));}catch{}
  const {blob,name,q}=await vgToolkitPoll(vgToolkitJob);
  otSaveResult(blob,name,q,topic,"Windows voice · Local Toolkit MP4");
 }catch(e){
  const m=e.message||"Toolkit could not finish this video.";
  otStatus(m.includes("404")?"This Local AI Engine needs the Toolkit workflow update. Check the engine connection and refresh.":m);
 }finally{otBusy=false;otLocks(false);$("yrLink").disabled=false;aeConnection();}
}
if(typeof document!=="undefined")document.addEventListener?.("DOMContentLoaded",vgToolkitInit);
