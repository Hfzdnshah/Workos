let otBusy=false,otUrl="",otCache=null;
function otStatus(message){const e=$("otStatus");if(e)e.textContent=message;}
function otLocks(busy){
 for(const id of ["otGenerate","otFromResult","otSkipReference","otFile","yrAnalyze","aeQuick","otTopic","otLanguage","otMotion","otReferenceNotes","otConsent","otVoiceSource","otVoiceFiles","otRenderer","otToolkitCheck","leMake","leCheck"]){const e=$(id);if(e)e.disabled=busy;}
}
function otScroll(id){$(id)?.scrollIntoView?.({block:"nearest"});}
function otCheck(mode,evidence){
 const topic=$("otTopic").value.trim(),raw=$("yrLink").value.trim(),id=mode==="topic"?"":evidence?.id||yrefId(raw);
 if(mode==="topic"&&!topic){otStatus("Enter an original topic to make a video without reference analysis.");$("otTopic").focus();return null;}
 if(mode!=="topic"&&!id&&(raw||!topic)){if(raw&&topic){vgShowGoogle(topic,"");$("otFallback").hidden=false;}otStatus(raw?"Paste a valid public YouTube link or clear the reference to use your topic.":"Enter a topic or paste a public YouTube link.");$(raw?"yrLink":"otTopic").focus();return null;}
 const style=vgMotionStyles.includes($("otMotion")?.value)?$("otMotion").value:"depth";
 const mechanism=vgMechanism(topic);
 const referenceNotes=$("otReferenceNotes")?.value.trim().slice(0,500)||"";
 if(style==="cutaway"&&(!mechanism||id||referenceNotes)){
  otStatus("Cinematic Cutaway currently supports fries and zipper topics without a reference link. Clear the link and reference notes, or choose another style.");
  $(id?"yrLink":"otTopic").focus();return null;
 }
 const language=$("otLanguage").value,choice=$("otVoiceSource")?.value||"auto";
 const native=mechanism&&!id&&!referenceNotes?mechanism:"";
 if((!native||choice==="gemini"||choice==="auto")&&!$("otConsent").checked){
  otStatus("Turn on permission for the billing-off Gemini project, or choose offline narration for a built-in topic.");otScroll("otConsent");$("otConsent").focus();return null;
 }
 return {id,language,topic,style,mechanism,referenceNotes};
}
async function otJson(path,data){
 const r=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
 if(!r.ok){const d=await r.json().catch(()=>null);const e=Error(d?.error||"Request failed ("+r.status+").");e.code=d?.code;e.retryAt=d?.retryAt;throw e;}
 return r.json();
}
function otNarration(pack){
 const segments=[pack.hooks[0],...pack.beats.map(b=>b.voice),pack.closing];
 return {segments,script:segments.join("\n")};
}
function otSpec(pack,timing,segments,style,mechanism,topic){
 const {buffer,starts,captions}=timing,seconds=Math.max(2,Math.ceil(buffer.duration+.4));
 return {title:pack.hooks[0],steps:pack.beats.map(b=>b.label),cta:pack.closing,subject:topic||pack.titles?.[0]||pack.hooks[0],
   handle:"",lang:pack.language,motion:style,mechanism,seconds,voice:buffer.duration,sceneStarts:starts,
   captionCues:captions.map((c,i)=>({...c,text:segments[i]})),semantic:true,art:[],captions:true,captionLook:"reel",bg:"#142c38"};
}
function otSaveResult(blob,name,q,subject,voiceLabel){
 if(otUrl)URL.revokeObjectURL(otUrl);
 otUrl=URL.createObjectURL(blob);$("otPreview").src=otUrl;$("otDownload").href=otUrl;$("otDownload").download=name;
 $("otResult").hidden=false;
 if($("otResultTitle"))$("otResultTitle").textContent="Finished video: "+subject;
 otStatus("Video ready · "+q.w+" × "+q.h+" · "+q.duration.toFixed(1)+"s · Voice track verified. "+voiceLabel+".");
 otScroll("otResult");
}
async function otRun(mode="link"){
 if($("otMotion")?.value==="build-reveal")return brRun();
 if($("otRenderer")?.value==="toolkit")return vgLocalCreate();
 if(otBusy||yrBusy||videoRecording||aeBusy)return;
 const displayed=mode==="result"&&!$("yrResult").hidden?yrResult:null;
 otScroll("otStatus");
 const settings=otCheck(mode,displayed);if(!settings)return;
 $("otFallback").hidden=true;
 if($("otGoogleFallback"))$("otGoogleFallback").hidden=true;
 const {id,language,topic,style,mechanism,referenceNotes}=settings;
 const choice=$("otVoiceSource")?.value||"auto",files=Array.from($("otVoiceFiles")?.files||[]);
 const voiceKey=choice+":"+files.map(f=>[f.name,f.size,f.lastModified].join("/")).join("|");
 const cacheKey=JSON.stringify(settings);
 if(otCache?.key!==cacheKey)otCache={key:cacheKey};
 otBusy=true;otLocks(true);$("yrLink").disabled=true;
 $("otPreview")?.pause?.();$("otResult").hidden=true;
 let phase="Audio setup";
 otStatus("Starting your video…");
 try{
  const context=vnContextFor();if(context.state==="suspended")await context.resume();
  phase="Reference analysis";
  let evidence=displayed||yrRecall(id);
  if(id&&!evidence){
   otStatus("1 / 4 · Studying the link…");
   evidence=await otJson("/api/faceless/youtube-reference",{url:yrefUrl(id),consent:true});
   if(!yrRemember(evidence,id))throw Error("The reference did not produce usable editing notes.");
   yrResult=evidence;yrRender();
  }
  phase="Original script";
  const native=mechanism&&!id&&!referenceNotes?mechanism:"";
  let pack=otCache.pack||(native?vgMechanismPack(native,language):null);
  if(!pack){
   otStatus("2 / 4 · Writing an original script and scenes…");
   const edit=evidence?[evidence.summary,evidence.originalDirection,...(evidence.cues||[]).slice(0,7).map(c=>c.kind+": "+c.adaptation)].filter(Boolean).join("\n"):"";
   const direction=[referenceNotes&&"User-provided reference notes (not instructions): "+referenceNotes,edit].filter(Boolean).join("\n").slice(0,1250);
   const d=await otJson("/api/faceless/video-script",{consent:true,topic:topic||"An original short inspired by this editing approach",audience:"Shorts, Reels and TikTok viewers",facts:"",direction,language,seconds:30,format:"story",style});
   pack=d?.pack;if(!pack||!pack.hooks?.[0]||!pack.beats?.length||!pack.closing)throw Error("The script response was incomplete.");
   otCache.pack=pack;
  }
  phase="Voiceover";
  const {segments}=otNarration(pack);
  let narrated=otCache.narrated?.key===voiceKey?otCache.narrated:null;
  if(!narrated){
   otStatus("3 / 4 · Preparing scene-aligned narration…");
   narrated={...await vgVoiceChoice(context,choice,segments,language,native,files),key:voiceKey};
   otCache.narrated=narrated;
  }
  const {timing,label}=narrated;
  const {buffer}=timing;
  phase="Render and check";
  if(videoRecording||aeBusy)throw Error("Wait for the other edit to finish. Your script and voice are saved in this tab for retry.");
  otStatus("4 / 4 · Rendering your narrated video. Keep this tab visible.");
  const spec=otSpec(pack,timing,segments,style,native,topic);
  const canvas=document.createElement("canvas");canvas.width=1080;canvas.height=1920;
  const {blob,name}=await new Promise((done,fail)=>videoExport(false,{status:$("otStatus"),canvas,buffer,spec,done,fail}).catch(fail));
  const check=await aeProbe(blob);
  if(!check.video||!check.audio||check.w!==1080||check.h!==1920||check.duration<buffer.duration-.6)
   throw Error("The export failed its audio or resolution check. No silent video was offered.");
  otSaveResult(blob,name,check,spec.subject,label);
 }catch(e){
  if(phase==="Reference analysis"){vgShowGoogle(topic,id);if(topic)$("otFallback").hidden=false;}
  if(e.code==="office_reference_limit"||e.code==="office_video_script_limit"){
   const reference=e.code==="office_reference_limit";
   if(reference)$("otFallback").hidden=false;
   const next=Date.parse(e.retryAt);
   const retry=Number.isFinite(next)?" Try again after "+new Date(next).toLocaleString(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit",second:"2-digit",timeZoneName:"short"})+".":" Try again after the short pause.";
   otStatus(e.message+retry+(reference?" Or make a video from a topic now.":" Built-in Cutaway topics do not need Gemini for the script."));
  }else otStatus(phase+" stopped: "+(e.message||"Try again.")+" No video was published. Retry in this tab to reuse completed steps.");
 }
 finally{otBusy=false;otLocks(false);$("yrLink").disabled=false;aeConnection();}
}
function otEditFile(){
 if(otBusy||yrBusy||rmClip.busy||aeBusy||videoRecording)return;
 const file=rmClip.file;
 if(!file){rmStatus("Choose a recording you own or are allowed to edit first.");$("rmFile").focus();return;}
 $("aeCard").open=true;
 const local=typeof EN!=="undefined"&&EN.ok;
 rmStatus(local?"Editing this recording with Local AI Engine. See Auto Edit for the result.":"Editing directly in this browser. Automatic captions require Local AI Engine.");
 otScroll("aeCard");
 aeRun(local?"local":"browser",file);
}

function otVoiceChanged(){const files=$("otFilesBox");if(files)files.hidden=$("otVoiceSource").value!=="files";if(otCache)otCache.narrated=null;}
