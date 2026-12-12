let yrResult=null,yrBusy=false;
const yrCacheKey="office-reference-analysis-v1",yrSaved=new Map();
function yrUsable(value,id){
 return value?.id===id&&/^[A-Za-z0-9_-]{11}$/.test(id)&&typeof value.summary==="string"&&value.summary.trim()&&
  value.summary.length<=350&&typeof value.originalDirection==="string"&&value.originalDirection.length<=520&&
  typeof value.seconds==="number"&&value.seconds>=1&&value.seconds<=45&&
  Array.isArray(value.cues)&&value.cues.length>0&&value.cues.length<=10&&value.cues.every(c=>c&&
   Number.isFinite(c.at)&&c.at>=0&&c.at<value.seconds&&yrefKinds.includes(c.kind)&&
   typeof c.observation==="string"&&c.observation.length<=180&&typeof c.adaptation==="string"&&c.adaptation.length<=180);
}
function yrRecall(id){
 if(yrResult?.id===id)return yrResult;
 if(yrSaved.has(id))return yrSaved.get(id);
 try{
  const raw=sessionStorage.getItem(yrCacheKey);
  const saved=raw&&raw.length<48000?JSON.parse(raw)?.[id]:null;
  if(yrUsable(saved,id)){yrSaved.set(id,saved);return saved;}
 }catch{}
 return null;
}
function yrRemember(value,id){
 if(!yrUsable(value,id))return false;
 yrSaved.set(id,value);
 try{
  const data=JSON.parse(sessionStorage.getItem(yrCacheKey)||"{}")||{};
  delete data[id];data[id]=value;
  sessionStorage.setItem(yrCacheKey,JSON.stringify(Object.fromEntries(Object.entries(data).slice(-6))));
 }catch{}
 return true;
}
function yrStatus(text){$("yrStatus").textContent=text;}
function yrLoad(){
 const id=yrefId($("yrLink").value);
 if(!id){yrStatus("Paste a public YouTube Shorts or video link.");return;}
 const a=$("yrOpen");a.href=yrefUrl(id);a.hidden=false;yrStatus("YouTube reference ready. Analyze it to get an edit brief, or open it on YouTube free.");
}
function yrChange(){
 $("yrOpen").hidden=true;
 const id=yrefId($("yrLink").value),saved=yrRecall(id);
 if(saved&&yrResult!==saved){yrResult=saved;yrRender();yrStatus("Reusing the saved edit brief. No new analysis was sent.");}
 else if(yrResult&&yrResult.id!==id){
  yrResult=null;$("yrResult").hidden=true;$("yrBrief").hidden=true;$("yrBrief").value="";
 }
}
function yrRender(){
 const {id,seconds,summary,originalDirection,cues}=yrResult, list=$("yrCues");
 $("yrSummary").textContent=summary;$("yrDirection").textContent=originalDirection;
 $("yrRange").textContent="Estimated first "+seconds+"s · Gemini samples frames. Verify each cue yourself.";
 list.replaceChildren(...cues.map(c=>{
  const li=document.createElement("li"),title=document.createElement("a"),obs=document.createElement("p"),adapt=document.createElement("p");
  title.href=yrefUrl(id)+"&t="+Math.floor(c.at)+"s";title.target="_blank";title.rel="noopener noreferrer";
  title.textContent=rmStamp(c.at).slice(0,-4)+" · "+c.kind;obs.textContent=c.observation;adapt.textContent="Try: "+c.adaptation;
  li.append(title,obs,adapt);
  if(c.kind==="Cut"&&c.at>0){const label=document.createElement("label"),box=document.createElement("input");box.type="checkbox";box.checked=true;box.onchange=()=>{c.enabled=box.checked;yrCheckApply();};label.append(box,document.createTextNode("Use this cut for pacing"));li.append(label);}
  return li;
 }));
 yrCheckApply();$("yrResult").hidden=false;
}
function yrCheckApply(){
 $("yrApply").disabled=!yrResult?.cues.some(c=>c.kind==="Cut"&&c.at>0&&c.enabled!==false);
}
async function yrAnalyze(){
 if(yrBusy||otBusy||videoRecording)return;
 const input=$("yrLink"),id=yrefId(input.value);
 if(!id){yrStatus("Paste a public YouTube Shorts or video link.");input.focus();return;}
 const saved=yrRecall(id);
 if(saved){yrResult=saved;yrRender();yrStatus("Reusing the saved edit brief. No new analysis was sent.");return;}
 if(!$("yrConsent").checked){yrStatus("Confirm sending the link to your billing-off Gemini project, or open it on YouTube without analysis.");$("yrConsent").focus();return;}
 yrLoad();yrBusy=true;$("yrAnalyze").disabled=true;input.disabled=true;$("yrConsent").checked=false;
 yrStatus("Gemini is analyzing the reference…");
 try{
  const r=await fetch("/api/faceless/youtube-reference",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url:yrefUrl(id),consent:true})});
  const d=await r.json().catch(()=>null);
  if(!r.ok||!yrRemember(d,id))throw Error(d?.error||"YouTube analysis was unavailable.");
  yrResult=d;yrRender();yrStatus("Edit brief ready. Review the estimated timestamps before applying pacing.");
 }catch(e){yrStatus(e.message);if(typeof vgShowGoogle==="function"){vgShowGoogle($("otTopic").value,id);$("otGoogleFallback")?.scrollIntoView?.({block:"nearest"});}}
 finally{yrBusy=false;$("yrAnalyze").disabled=false;input.disabled=false;}
}
function yrApply(){
 if(!yrResult||videoRecording)return;
 if($("videoMotion").value==="classic"){yrStatus("Choose Depth Explainer or another non-Classic motion style first.");return;}
 const cuts=yrResult.cues.filter(c=>c.kind==="Cut"&&c.enabled!==false&&c.at>0).map(c=>c.at/yrResult.seconds);
 if(!cuts.length)return;
 const previous=rmCuts();
 rmClip.pacing=cuts;
 const s=videoSpec(), base=fcMotionStarts(s.seconds,s.steps.length),next=fcRenderStarts(s);
 if(!next.some((time,i)=>Math.abs(time-base[i])>.02)){rmClip.pacing=previous;yrStatus("No checked cue matched a scene boundary. Try a different reference or adjust how many scenes you use.");return;}
 videoRefresh(true);
 yrStatus("Applied selected pacing to preview and export. Your script, footage and existing voiceover were not replaced.");
}
function yrText(){
 const r=yrResult;if(!r)return "";
 return ["YOUTUBE EDIT REFERENCE",yrefUrl(r.id),"First "+r.seconds+" seconds, estimated from sampled frames. Verify times against the original.",r.summary,
 ...r.cues.map(c=>rmStamp(c.at)+" · "+c.kind+" · "+c.observation+" | Adapt: "+c.adaptation),r.originalDirection,
 "Use your own media and voice. Recheck timing on the final render."].join("\n\n");
}
async function yrCopy(){
 if(!yrResult)return;
 const f=$("yrBrief");f.value=yrText();f.hidden=false;
 try{await navigator.clipboard.writeText(f.value);yrStatus("Edit brief copied.");}
 catch{f.focus();f.select();yrStatus("Brief ready. Use Ctrl+C or your browser’s Copy command.");}
}
