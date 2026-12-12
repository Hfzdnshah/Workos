let aeBusy=false,aeOutputUrl="",aeJob=null,aeStop=false;
const aeIds=["Inspect","Transcribe","Edit","Review"];
function aeSet(stage,state,detail){
 const e=$("ae"+stage);if(!e)return;e.dataset.state=state;
 e.querySelector(".ae-state").textContent=({working:"Working",done:"Done",skipped:"Skipped",failed:"Stopped",queued:"Ready"})[state];
 e.querySelector(".ae-detail").textContent=detail;
}
function aeStatus(text){$("aeStatus").textContent=text;}
function aeOpen(){
 fcShowStage("Video",true);
 const box=$("aeCard");box.open=true;aeConnection();$("aeVideo").focus();
}
function aeConnection(){
 const can=typeof EN!=="undefined"&&EN.ok&&typeof enApi==="function";
 $("aeEngineStatus").textContent=can?"Local AI Engine connected. Whisper captions available.":"No local engine connected. Browser Quick Edit works now without automatic transcription.";
 $("aeLocal").disabled=!can||aeBusy;
}
function aeSegments(items,end){
 return (Array.isArray(items)?items:[]).filter(x=>Number.isFinite(x?.start)&&Number.isFinite(x?.end)&&x.start>=0&&x.end>x.start&&x.start<end&&typeof x.text==="string"&&x.text.trim()).slice(0,3500);
}
function aeWindow(duration,target,cues){
 const length=Math.min(duration,target);
 if(duration<=target||!cues.length)return {start:0,end:length};
 const score=(a)=>{
  let sum=0, count=0;
  for(const c of cues){if(c.start<a||c.end>a+length+.03)continue;sum+=Math.min(18,c.text.trim().split(/\s+/).length);count++;}
  return sum+Math.min(12,count)*.5;
 };
 let best=0,bestScore=score(0);
 for(const c of cues){
  const a=Math.max(0,Math.min(duration-length,c.start-.18)),n=score(a);
  if(n>bestScore){best=a;bestScore=n;}
 }
 return {start:best,end:Math.min(duration,best+length)};
}
async function aeEngineJob(type,params){
 if(aeStop)throw Error("Edit cancelled.");
 const out=await enApi("/api/jobs",{method:"POST",body:{type,params}});
 if(typeof out?.id!=="string"||!out.id)throw Error("The local engine did not return a job ID.");
 aeJob=out.id;
 const deadline=Date.now()+20*60*1000;
 try{
  while(Date.now()<deadline){
   if(aeStop){await enApi("/api/jobs/"+encodeURIComponent(out.id)+"/cancel",{method:"POST"}).catch(()=>{});throw Error("Edit cancelled.");}
   const job=await enApi("/api/jobs/"+encodeURIComponent(out.id));
   if(job?.status==="completed")return job.result;
   if(job?.status==="failed"||job?.status==="cancelled")throw Error(job.error||"Local engine job "+job.status+".");
   if(Number.isFinite(job?.progress))aeStatus("Local engine · "+type+" · "+Math.round(job.progress)+"%");
   await new Promise(r=>setTimeout(r,900));
  }
  throw Error("Wait timed out. Check Job queue in Local AI Engine before starting another edit.");
 }finally{aeJob=null;}
}
async function aeLocalEdit(file,target,lang,imported){
 if(!EN.ok)throw Error("Connect Local AI Engine first, or use Browser Quick Edit.");
 const form=new FormData();form.append("file",file);
 const item=await enApi("/api/files/upload",{method:"POST",body:form});
 if(typeof item?.name!=="string")throw Error("The local engine could not read the uploaded video.");
 const info=await aeEngineJob("probe",{path:item.name});
 if(!info?.has_video||!Number.isFinite(info.duration)||info.duration<.5)throw Error("Choose a readable video at least half a second long.");
 aeSet("Inspect","done",info.duration.toFixed(1)+"s · "+info.width+" × "+info.height);
 let captions=aeSegments(imported,info.duration), captionNote="";
 if(info.has_audio&&!captions.length){
  aeSet("Transcribe","working","Whisper is listening to the source on your computer.");
  try{
   const t=await aeEngineJob("transcribe",{path:item.name,language:lang});
   captions=aeSegments(t?.segments,info.duration);
   captionNote=captions.length?captions.length+" speech sections transcribed.":"Whisper found no speech.";
  }catch(e){
   if(aeStop)throw e;
   captionNote="Whisper could not transcribe this file. Exporting without captions.";
  }
 }else captionNote=captions.length?"Imported captions.":"No source audio.";
 let cut=aeWindow(info.duration,target,captions);
 const llm=EN.st?.services?.ollama;
 let selection="";
 if(info.duration>target&&captions.length&&llm&&Array.isArray(llm.models)&&llm.models.length&&["ready","connected","available","ok"].includes(llm.state)){
  try{
   aeSet("Edit","working","Asking the local Ollama model for a self-contained cut.");
   const picks=await aeEngineJob("highlights",{segments:captions,count:1,min_duration:Math.max(12,target-10),max_duration:target,use_llm:true});
   const p=picks?.clips?.[0];
   if(Number.isFinite(p?.start)&&Number.isFinite(p?.end)&&p.start>=0&&p.end<=info.duration+.1&&p.end-p.start>=.5&&p.end-p.start<=target+.1){
    cut={start:p.start,end:Math.min(info.duration,p.end)};selection="Local cut suggestion used. ";
   }
  }catch(e){if(aeStop)throw e;}
 }

 const inCut=captions.filter(c=>c.end>cut.start&&c.start<cut.end);
 aeSet("Transcribe",inCut.length?"done":"skipped",captionNote);
 aeSet("Edit","working","Applying framing, sound cleanup and captions when available.");
 const result=await aeEngineJob("render",{source:item.name,start:cut.start,end:cut.end,broll:[],segments:inCut,
   format:"portrait",captions:inCut.length>0,remove_silence:!!info.has_audio,audio_enhance:!!info.has_audio,
   reframe:$("aeFrame").value==="crop"?"face":"center",keywords:[]});
 if(typeof result?.output!=="string"||!result.output)throw Error("Render completed without a video file.");
 const name=result.output.split(/[\\/]/).at(-1);
 const response=await enApi("/api/files/outputs/"+encodeURIComponent(name),{raw:true});
 const blob=await response.blob();
 const note=[result.notes?.captions,result.notes?.audio,result.notes?.reframe].filter(x=>typeof x==="string").join(" ");
 aeSet("Edit","done",selection+(note||"Rendered vertical MP4 on your computer."));
 return {blob,name,expectedAudio:!!info.has_audio,captioned:inCut.length>0};
}
function aeMediaWait(video,event,ready,action){
 return new Promise((resolve,reject)=>{
  let timer;
  const finish=(error)=>{clearTimeout(timer);video.removeEventListener(event,ok);video.removeEventListener("error",bad);error?reject(error):resolve();};
  const ok=()=>finish(),bad=()=>finish(Error("The browser could not decode this video."));
  video.addEventListener(event,ok,{once:true});video.addEventListener("error",bad,{once:true});
  timer=setTimeout(()=>finish(Error("The video did not become ready.")),14000);
  try{action();if(ready())ok();}catch(e){finish(e);}
 });
}
function aeDraw(g,v,caption,framing,t){
 const W=g.canvas.width,H=g.canvas.height;
 g.fillStyle="#0c1423";g.fillRect(0,0,W,H);
 const aspect=v.videoWidth/v.videoHeight;
 if(framing==="crop"||aspect<.68){
  const scale=Math.max(W/v.videoWidth,H/v.videoHeight)*(t>=4&&Math.floor(t/4)%2?1.065:1);
  const w=v.videoWidth*scale,h=v.videoHeight*scale;
  g.drawImage(v,(W-w)/2,(H-h)/2,w,h);
 }else{
  const scale=Math.min(W/v.videoWidth,H/v.videoHeight),w=v.videoWidth*scale,h=v.videoHeight*scale;
  g.drawImage(v,(W-w)/2,(H-h)/2,w,h);
  g.fillStyle="#77e4c4";g.fillRect((W-w)/2,(H+h)/2,w,3);
 }
 if(caption){
  g.fillStyle="#0a1325df";g.fillRect(34,H-246,W-68,157);
  g.fillStyle="#f7fbff";g.font="700 32px system-ui";g.textAlign="center";g.textBaseline="middle";
  const rows=[];let line="";
  for(const word of caption.split(/\s+/)){const n=line?line+" "+word:word;if(line&&g.measureText(n).width>W-104){rows.push(line);line=word;}else line=n;}
  if(line)rows.push(line);
  rows.slice(0,3).forEach((r,i)=>g.fillText(r,W/2,H-201+i*40,W-105));
 }
}
async function aeBrowserEdit(file,target,cues){
 const v=document.createElement("video"),url=URL.createObjectURL(file),c=document.createElement("canvas");
 v.preload="auto";v.playsInline=true;c.width=720;c.height=1280;
 let ctx,stream,rec,raf=0,failed=false;
 try{
  aeStatus("Inspecting file on this device…");
  await aeMediaWait(v,"loadeddata",()=>v.readyState>=2,()=>{v.src=url;});
  if(!v.videoWidth||!Number.isFinite(v.duration)||v.duration<.5)throw Error("Choose a readable MP4 or MOV file.");
  const input=await aeProbe(file);
  if(!input.video)throw Error("No readable video track.");
  aeSet("Inspect","done",v.duration.toFixed(1)+"s · "+v.videoWidth+" × "+v.videoHeight);
  cues=aeSegments(cues,v.duration);const cut=aeWindow(v.duration,target,cues),picked=cues.filter(x=>x.end>cut.start&&x.start<cut.end);
  aeSet("Transcribe",picked.length?"done":"skipped",picked.length?"Imported captions applied.":"Browser mode does not transcribe. Connect Local AI Engine or add SRT/VTT.");
  const framing=$("aeFrame").value,g=c.getContext("2d");
  if(!g||!c.captureStream||typeof MediaRecorder!=="function")throw Error("Quick Edit needs a compatible desktop browser such as Chrome or Edge.");
  stream=c.captureStream(30);
  if(input.audio){
   ctx=aeBrowserContext;
   if(!ctx||ctx.state==="closed")throw Error("Audio did not start. Retry Quick Edit from this tab.");
   const src=ctx.createMediaElementSource(v), dest=ctx.createMediaStreamDestination(), comp=ctx.createDynamicsCompressor();
   comp.threshold.value=-21;comp.ratio.value=3;src.connect(comp);comp.connect(dest);
   const track=dest.stream.getAudioTracks()[0];if(!track)throw Error("Could not preserve source audio.");
   stream.addTrack(track);
  }else v.muted=true;
  await aeMediaWait(v,"seeked",()=>!v.seeking,()=>{v.currentTime=cut.start;});
  if(aeStop)throw Error("Edit cancelled.");
  const draw=()=>{const cue=picked.find(x=>x.start<=v.currentTime&&v.currentTime<x.end);aeDraw(g,v,cue?.text,framing,Math.max(0,v.currentTime-cut.start));};
  draw();
  const types=input.audio?["video/mp4","video/webm;codecs=vp9,opus","video/webm;codecs=vp8,opus"]:["video/mp4","video/webm;codecs=vp9","video/webm"];
  for(const mimeType of types){if(MediaRecorder.isTypeSupported(mimeType)){try{rec=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:3500000});break;}catch{}}}
  if(!rec)rec=new MediaRecorder(stream);
  const chunks=[],finish=new Promise((resolve,reject)=>{rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};rec.onerror=()=>reject(Error("Browser recording failed."));rec.onstop=()=>resolve();});
  finish.catch(()=>{});
  aeSet("Edit","working","Rendering the automatic cut and reframing vertically.");
  await v.play();rec.start();
  const tick=()=>{draw();const p=Math.max(0,Math.min(1,(v.currentTime-cut.start)/(cut.end-cut.start)));aeStatus("Rendering · "+Math.round(p*100)+"% · Keep this tab visible");
   if(aeStop||v.ended||v.currentTime>=cut.end||failed){v.pause();if(rec.state==="recording")rec.stop();}else raf=requestAnimationFrame(tick);};
  raf=requestAnimationFrame(tick);
  const timeout=setTimeout(()=>{failed=true;if(rec.state==="recording")rec.stop();},(cut.end-cut.start+35)*1000);
  try{await finish;}finally{clearTimeout(timeout);}
  if(aeStop||failed||!chunks.length)throw Error(aeStop?"Edit cancelled.":"Browser rendering did not finish.");
  aeSet("Edit","done","Reframed to 9:16. "+(input.audio?"Kept the source audio. ":"Source has no audio. ")+(picked.length?"Captions applied.":"No captions applied."));
  return {blob:new Blob(chunks,{type:rec.mimeType}),name:"office-auto-edit."+(rec.mimeType.includes("mp4")?"mp4":"webm"),expectedAudio:input.audio,captioned:picked.length>0};
 }finally{
  v.pause();if(raf)cancelAnimationFrame(raf);
  if(rec?.state==="recording")try{rec.stop()}catch{}
  stream?.getTracks().forEach(t=>t.stop());v.removeAttribute("src");v.load();URL.revokeObjectURL(url);
 }
}
async function aeProbe(blob){
 const m=await import("/clip-tools/vendor/mediabunny-1.66.7.mjs");
 const input=new m.Input({source:new m.BlobSource(blob),formats:m.ALL_FORMATS});
 try{
  const v=await input.getPrimaryVideoTrack(),a=await input.getPrimaryAudioTrack();
  const w=v?.getDisplayWidth?await v.getDisplayWidth():v?.displayWidth,h=v?.getDisplayHeight?await v.getDisplayHeight():v?.displayHeight;
  return {audio:!!a,video:!!v,w,h,duration:await input.computeDuration()};
 }finally{input.dispose();}
}
let aeBrowserContext=null;
async function aeRun(path,sourceOverride=null){
 if(aeBusy)return;
 const file=sourceOverride||$("aeVideo").files?.[0],subtitle=sourceOverride?null:$("aeSub").files?.[0],target=Number($("aeLength").value);
 if(!file){aeStatus("Choose a video first.");$("aeVideo").focus();return;}
 if(![30,45,60].includes(target)||!["local","browser"].includes(path))return;
 aeBusy=true;aeStop=false;aeConnection();$("aeQuick").disabled=true;$("aeCancel").hidden=false;
 for(const stage of aeIds)aeSet(stage,"queued","");
 aeSet("Inspect","working","Reading source metadata.");
 let cues=[];
 try{
  if(path==="browser"){
   const Audio=window.AudioContext||window.webkitAudioContext;
   if(Audio){aeBrowserContext??=new Audio();await aeBrowserContext.resume();}
  }
  if(subtitle){
   if(subtitle.size>600000)throw Error("Choose an SRT or VTT file under 600 KB.");
   cues=clipParse(await subtitle.text());
   if(!cues.length)throw Error("No timed captions were found in that SRT/VTT file.");
  }
  const output=await (path==="local"?aeLocalEdit(file,target,$("aeLang").value,cues):aeBrowserEdit(file,target,cues));
  if(aeStop)throw Error("Edit cancelled.");
  aeSet("Review","working","Checking the actual exported container, size and audio track.");
  const q=await aeProbe(output.blob);
  if(!q.video||!q.w||!q.h||Math.abs(q.w/q.h-9/16)>.03||!(q.duration>.2))throw Error("Export did not pass the vertical video check.");
  if(output.expectedAudio&&!q.audio)throw Error("Export lost the source audio. No silent result was offered.");
  aeSet("Review","done",q.w+" × "+q.h+" · "+q.duration.toFixed(1)+"s · "+(q.audio?"Audio track verified":"No audio track in source")+" · Watch the preview before posting.");
  if(aeOutputUrl)URL.revokeObjectURL(aeOutputUrl);
  aeOutputUrl=URL.createObjectURL(output.blob);
  $("aeResultVideo").src=aeOutputUrl;$("aeDownload").href=aeOutputUrl;$("aeDownload").download=output.name;
  $("aeResult").hidden=false;
  aeStatus("Video ready. "+(output.captioned?"Captions applied. ":"No captions added. ")+"Nothing was posted.");
 }catch(e){
  for(const stage of aeIds)if($("ae"+stage).dataset.state==="working")aeSet(stage,"failed","See the message below.");
  aeStatus(e.message||"Auto Edit could not finish.");
 }finally{
  aeBusy=false;aeStop=false;$("aeQuick").disabled=false;$("aeCancel").hidden=true;aeConnection();
 }
}
function aeCancel(){if(!aeBusy)return;aeStop=true;aeStatus("Stopping this edit…");}
