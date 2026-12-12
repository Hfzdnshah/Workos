const shotLibrary=new Map(),shotAssignments=new Map();
const shotMoves={push:"Slow push in",pan:"Pan across",still:"Still frame"};
let shotFileSerial=0,shotLoading=false;
const shotText=(...parts)=>parts.join(" ").replace(/[\r\n\t]+/g," ").trim();
function shotStatus(message){const e=$("videoShotStatus");if(e)e.textContent=message;}
function shotRows(s){
 const values=[s.title,...s.steps,s.cta],starts=(typeof fcRenderStarts==="function"?fcRenderStarts(s):fcMotionStarts(s.seconds,s.steps.length));
 return values.map((text,i)=> {
  const closing=i===values.length-1,key=i===0?"intro":closing?"outro":"scene-"+i;
  const assigned=shotAssignments.get(key),ref=shotLibrary.get(assigned?.id),move=Object.hasOwn(shotMoves,assigned?.move)?assigned.move:"push";
  const art=s.art?.[i]&&s.art[i]!=="auto"?s.art[i]:artKind(text,i);
  return {key,text,label:i===0?"Opening":closing?"Closing":"Scene "+i,start:starts[i],end:starts[i+1]??s.seconds,ref,move,art};
 });
}
function shotTimingLabel(value){return (Math.floor(value/60)+":"+String(Math.floor(value%60)).padStart(2,"0"));}
function shotWrite(s){
 return ["VERTICAL SHOT LIST · 1080 × 1920 · "+s.seconds+"s",shotText(s.title),
  "Use your own or authorized images. Keep the same character, costume, palette and props across related shots. Secure any audio and image rights before publishing.",
  ...shotRows(s).map(r=>shotTimingLabel(r.start)+"–"+shotTimingLabel(r.end)+" | "+r.label+"\n"+
    "Beat: "+shotText(r.text)+"\nVisual: "+(r.ref?"Local reference "+shotText(r.ref.name)+" · "+shotMoves[r.move]:(artOptions[r.art]||"Built-in illustration"))),
  "Review the opening, shot continuity, captions, narration level and final export before posting. Files stay local; attach references separately if you use another tool."].join("\n\n");
}
async function shotCopy(){
 const s=videoSpec();if(!["illustrated","depth"].includes(s.motion))return;
 const text=shotWrite(s), field=$("videoShotText");
 field.value=text;field.hidden=false;$("videoShotTextLabel").hidden=false;
 try{await navigator.clipboard.writeText(text);shotStatus("Shot list copied. Image files were not shared.");}
 catch{field.focus();field.select();shotStatus("Shot list is selected. Use Ctrl+C or your browser’s Copy command.");}
}
function shotEl(tag,text){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;}
function shotOption(k,v){const el=shotEl("option",v);el.value=k;return el;}
function shotReset(){shotAssignments.clear();const field=$("videoShotText");if(field){field.value="";field.hidden=true;$("videoShotTextLabel").hidden=true;}shotRefresh(true);}
async function shotAdd(input){
 if(shotLoading||videoRecording)return;
 const files=[...(input.files||[])];input.value="";
 if(!files.length)return;
 shotLoading=true;let added=0;
 try{
  for(const f of files){
   if(shotLibrary.size>=7)break;
   if(!["image/jpeg","image/png","image/webp"].includes(f.type)||f.size>8*1024*1024)continue;
   try{
    const image=await createImageBitmap(f,{resizeWidth:1200,resizeQuality:"high"});
    if(!image.width||image.height>6000){image.close();continue;}
    const id="frame-"+(++shotFileSerial);
    shotLibrary.set(id,{id,image,name:f.name.slice(0,100)});added++;
   }catch{}
  }
 }finally{
  shotLoading=false;shotRefresh(true);shotStatus(added+" added · "+shotLibrary.size+" of 7 images. "+(added<files.length?"Some files exceeded the file limits or could not be read. ":"")+"Assign an image to any shot.");
 }
}
function shotRemove(id){
 if(videoRecording)return;
 shotLibrary.get(id)?.image.close();shotLibrary.delete(id);
 for(const [k,v] of shotAssignments)if(v.id===id)shotAssignments.delete(k);
 videoRefresh(true);shotRefresh(true);shotStatus("Reference removed. Affected shots use built-in art again.");
}
let shotSignature="";
function shotRefresh(force=false){
 const host=$("videoShotRows");
 if(!host?.children||typeof document.createElement!=="function")return;
 const s=videoSpec();
 if(!["illustrated","depth"].includes(s.motion))return;
 const rows=shotRows(s);
 const sig=JSON.stringify(rows.map(r=>[r.key,r.start,r.end,r.text,r.ref?.id,r.move]));
 if(!force&&sig===shotSignature)return;
 shotSignature=sig;host.replaceChildren();
 for(const r of rows){
  const item=shotEl("article");item.className="fc-shot-row";
  const header=shotEl("div");header.className="fc-shot-heading";
  const name=shotEl("strong",r.label);
  const review=shotEl("button",shotTimingLabel(r.start)+"–"+shotTimingLabel(r.end));review.type="button";
  review.setAttribute("aria-label","Review "+r.label.toLowerCase());review.onclick=()=>{videoSeekTo(r.start+.12);$("videoCanvas").scrollIntoView?.({block:"nearest"});};
  header.append(name,review);
  const beat=shotEl("p",r.text);beat.className="studio-muted";
  const pick=shotEl("label",r.label+" reference"),sel=shotEl("select");
  sel.setAttribute("aria-label",r.label+" reference");sel.append(shotOption("","Use illustrated art"));
  for(const [id,f] of shotLibrary)sel.append(shotOption(id,f.name));
  sel.value=r.ref?.id||"";pick.append(sel);
  const direction=shotEl("label",r.label+" camera"),move=shotEl("select");
  move.setAttribute("aria-label",r.label+" camera");
  for(const [k,v] of Object.entries(shotMoves))move.append(shotOption(k,v));
  move.value=r.move;move.disabled=!r.ref;direction.append(move);
  function assign(){
   if(videoRecording){sel.value=r.ref?.id||"";move.value=r.move;return;}
   shotAssignments.set(r.key,{id:sel.value,move:move.value});
   move.disabled=!sel.value;
   if(sel.value)shotStatus("Reference applied to "+r.label.toLowerCase()+".");
   videoSeekTo(r.start+.12);
  }
  sel.onchange=move.onchange=assign;
  item.append(header,beat,pick,direction);host.append(item);
 }
 const files=$("videoShotFiles");files.replaceChildren();
 for(const [id,f] of shotLibrary){
  const button=shotEl("button","Remove "+f.name);button.type="button";button.onclick=()=>shotRemove(id);files.append(button);
 }
}
function shotPaint(g,ref,move,progress){
 const w=1080,h=1920,img=ref.image,p=Math.max(0,Math.min(1,progress)),ease=p*p*(3-2*p);
 const scale=Math.max(w/img.width,h/img.height)*(move==="pan"?1.14:move==="push"?1.025+.135*ease:1);
 const width=img.width*scale,height=img.height*scale;
 const x=(w-width)/2+(move==="pan"?(ease-.5)*Math.min(width-w,240)*.82:0);
 g.drawImage(img,x,(h-height)/2,width,height);
 g.fillStyle="#09132644";g.fillRect(0,0,w,h);
}
function shotWorkflow(){
 if(videoRecording)return;
 const s=videoSpec();
 if(!s.title||!s.steps.length)return toast("Enter a hook and at least one scene first.");
 const brief=["illustrated","depth"].includes(s.motion)?shotWrite(s):JSON.stringify(s,null,2);
 switchTab("phase3");openWorkflow();
 $("wfTitle").value=("Video: "+s.title).slice(0,100);$("wfType").value="video";
 $("wfBrief").value="Create a 9:16 short from this brief. Ask before using paid services. Do not publish. Review the actual video if available.\n\n"+brief;
 for(const id of ["wfAuto","wfGeminiAuto","wfClaudeAuto"]){const x=$(id);if(x)x.checked=false;}
 draftStages=[
  {title:"Plan the shots",agent:"chatgpt",brief:"Tighten the hook and create a timed shot plan. Specify each visual, camera move and narration cue.",dependsOn:[]},
  {title:"Check facts and visual continuity",agent:"gemini",brief:"Check continuity of character, props and styling; flag factual claims needing evidence or assets needing rights clearance.",dependsOn:[1]},
  {title:"Prepare the edit",agent:"claude",brief:"Use the approved shot plan and continuity notes. Deliver timing and assembly instructions or the actual video if tools are available. Do not call it rendered without a file.",dependsOn:[1,2]},
  {title:"Independent playback review",agent:"chatgpt",brief:"Review the actual playback with sound if attached. Check opening, sync, captions, crop and each cut. Report time-coded fixes, or say what is unverified. Do not publish.",dependsOn:[3]}
 ];
 renderPlan();toast("Video workflow drafted. No agent was started.");
}
