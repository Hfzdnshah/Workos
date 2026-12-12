let vnTrack=null,vnContext=null,vnPreview=null,vnRevision=0;
function vnStatus(message){const n=$("videoVoiceStatus");if(n)n.textContent=message;}
function vnScript(){return $("videoNarration")?.value.trim()||"";}
function vnContextFor(){
 const Audio=window.AudioContext||window.webkitAudioContext;
 if(!Audio)throw new Error("Narration is not supported in this browser.");
 return vnContext??=new Audio();
}
function vnStop(){
 if(vnPreview){try{vnPreview.stop();vnPreview.disconnect()}catch{}vnPreview=null;}
}
function vnBuffer(){
 return vnTrack&&(vnTrack.script===null||vnTrack.script===vnScript())?vnTrack.buffer:null;
}
function vnSeconds(){return vnBuffer()?.duration||0;}
function vnEdit(){
 if(vnTrack?.script!=null&&vnTrack.script!==vnScript()){videoPause();vnStatus("Narration text changed. Generate voice again or remove the previous track.");}
 videoRefresh(true);
}
function vnLoadDraft(text){
 const el=$("videoNarration");if(el){el.value=String(text||"").slice(0,1600);vnEdit();}
}
async function vnAttach(blob,label,script=null,revision=++vnRevision){
 if(!blob||blob.size>24*1024*1024)throw new Error("Choose an audio file up to 24 MB.");
 const ctx=vnContextFor(),buffer=await ctx.decodeAudioData(await blob.arrayBuffer());
 if(!Number.isFinite(buffer.duration)||buffer.duration<.1||buffer.duration>120)throw new Error("Choose an audio track between 0.1 and 120 seconds.");
 if(revision!==vnRevision)return;
 videoPause();vnTrack={buffer,script};$("videoRemoveVoice").hidden=false;
 vnStatus(label+" · "+buffer.duration.toFixed(1)+" seconds · Included in export.");
 $("videoStatus").textContent="Voiceover ready to preview and export.";$("videoSilentExport").hidden=true;
 videoRefresh(true);
}
async function vnFile(input){
 if(videoRecording)return;
 const f=input.files?.[0];if(!f)return;
 try{await vnAttach(f,"Local recording ready");}catch(e){vnStatus(e.message||"This audio file could not be read.");}
 finally{input.value="";}
}
function vnClear(){
 if(videoRecording)return;
 vnRevision++;videoPause();vnTrack=null;$("videoRemoveVoice").hidden=true;
 vnStatus("No voiceover attached.");$("videoStatus").textContent="No audio yet. Add a voiceover before exporting.";videoRefresh(true);
}
async function vnGenerate(){
 if(videoRecording)return;
 const script=vnScript(),button=$("videoGenVoice"),consent=$("videoVoiceConsent");
 if(button.disabled)return;
 if(!script||script.split(/\s+/).length>175){vnStatus("Enter narration with 1–175 words first.");$("videoNarration").focus();return;}
 if(!consent.checked){vnStatus("Confirm Gemini usage first, or attach a recording for free.");consent.focus();return;}
 try{const c=vnContextFor();if(c.state==="suspended")await c.resume();}catch(e){vnStatus(e.message);return;}
 if(button.disabled)return;
 const revision=++vnRevision;
 button.disabled=true;consent.checked=false;vnStatus("Generating narration with Gemini…");
 try{
  const r=await fetch("/api/faceless/voice",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({script,voice:$("videoVoiceName").value,consent:true})});
  if(!r.ok){const d=await r.json().catch(()=>null);throw new Error(d?.error||"Gemini voice generation failed.");}
  if(revision!==vnRevision)return;
  if(vnScript()!==script){vnStatus("Narration changed while generating. The new audio was not attached.");return;}
  await vnAttach(await r.blob(),"Gemini voice ready",script,revision);
 }catch(e){if(revision===vnRevision)vnStatus(e.message||"Voice generation failed.");}
 finally{button.disabled=false;}
}
function vnStale(){return !!vnTrack&&!vnBuffer();}
function vnSource(ctx,buffer,destination){const s=ctx.createBufferSource();s.buffer=buffer;s.connect(destination);return s;}
