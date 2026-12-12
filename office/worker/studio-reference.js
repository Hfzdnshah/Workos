const rmClip={file:null,url:"",start:0,end:0,frames:0,cues:[],notes:[],busy:false,pacing:[]};
function rmStatus(text){const e=$("rmStatus");if(e)e.textContent=text;}
function rmStamp(seconds){
 const n=Math.max(0,seconds), whole=Math.floor(n);
 return Math.floor(whole/60)+":"+String(whole%60).padStart(2,"0")+"."+String(Math.floor((n-whole)*1000+1e-6)).padStart(3,"0");
}
function rmLoad(input){
 if(rmClip.busy||videoRecording||!input.files?.[0])return;
 const v=$("rmVideo");v.pause();
 if(rmClip.url)URL.revokeObjectURL(rmClip.url);
 rmClip.file=input.files[0];rmClip.url=URL.createObjectURL(rmClip.file);
 rmClip.cues=[];rmClip.notes=[];rmClip.frames=0;rmClip.start=0;rmClip.end=0;
 v.src=rmClip.url;$("rmResults").hidden=false;$("rmBrief").hidden=true;$("rmBrief").value="";rmList();rmStatus("Reference loaded locally. Scan from the starting time you choose.");
}
function rmDiff(a,b){
 let sum=0;
 for(let i=0;i<a.length;i+=4)sum+=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]);
 return sum/(a.length/4*3*255);
}
function rmFindCuts(frames,start,end){
 if(frames.length<2)return [];
 const values=frames.map(f=>f.diff).sort((a,b)=>a-b),median=values[Math.floor(values.length/2)]||0;
 const threshold=Math.min(.48,Math.max(.15,median*2.8+.035));
 const picks=[];
 const strongest=frames.filter(x=>x.time>start+.18&&x.time<end-.12&&x.diff>=threshold).sort((a,b)=>b.diff-a.diff);
 for(const p of strongest){
  if(!picks.some(c=>Math.abs(c.time-p.time)<.32))picks.push({time:p.time,kind:"Visual change",enabled:true});
  if(picks.length===14)break;
 }
 return picks.sort((a,b)=>a.time-b.time);
}
async function rmScan(){
 if(rmClip.busy||videoRecording)return;
 if(!rmClip.file){rmStatus("Choose a short reference video first.");return;}
 const v=$("rmVideo"),start=Number($("rmFrom").value),length=Number($("rmLength").value);
 if(!Number.isFinite(start)||start<0||![5,10,15].includes(length)){rmStatus("Choose a valid start time and duration.");return;}
 if(!Number.isFinite(v.duration)||start>=v.duration-.2){rmStatus("Choose a start time inside a readable video.");return;}
 const end=Math.min(v.duration,start+length),before=rmClip.cues.filter(c=>c.kind==="Manual cut"&&c.time>=start&&c.time<end);
 rmClip.busy=true;v.pause();$("rmScan").disabled=$("rmFile").disabled=true;
 rmStatus("Decoding frames on this device…");
 let source;
 try{
  const m=await import("/clip-tools/vendor/mediabunny-1.66.7.mjs");
  source=new m.Input({source:new m.BlobSource(rmClip.file),formats:m.ALL_FORMATS});
  const track=await source.getPrimaryVideoTrack();
  if(!track||!await track.canDecode())throw Error("This browser cannot decode the reference. Try an H.264 MP4 in Chrome or Edge.");
  const sink=new m.VideoSampleSink(track),cv=document.createElement("canvas");cv.width=32;cv.height=18;
  const g=cv.getContext("2d",{willReadFrequently:true});if(!g)throw Error("Frame analysis is unavailable in this browser.");
  let prev=null,count=0;const changes=[];
  for await(const frame of sink.samples(start,end)){
   try{
    if(frame.timestamp<start-.005)continue;
    g.clearRect(0,0,32,18);frame.draw(g,0,0,32,18);
    const bits=g.getImageData(0,0,32,18).data;
    if(prev)changes.push({time:frame.timestamp,diff:rmDiff(prev,bits)});
    prev=bits;count++;
    if(count%90===0)rmStatus("Decoded "+count+" frames locally…");
   }finally{frame.close();}
  }
  if(!count)throw Error("No decodable frames in this window.");
  rmClip.start=start;rmClip.end=end;rmClip.frames=count;
  rmClip.cues=[...rmFindCuts(changes,start,end).filter(c=>!before.some(b=>Math.abs(c.time-b.time)<.22)),...before].sort((a,b)=>a.time-b.time);
  rmList();rmStatus(count+" frames inspected from "+rmStamp(start)+" to "+rmStamp(end)+". "+(rmClip.cues.length+" possible cut cues. Review them before applying."));
 }catch(e){rmStatus(e.message||"Frame analysis could not finish.");}
 finally{source?.dispose();rmClip.busy=false;$("rmScan").disabled=$("rmFile").disabled=false;}
}
function rmPreview(time){
 const v=$("rmVideo");
 if(!Number.isFinite(v.duration))return;
 v.pause();v.currentTime=Math.max(0,Math.min(v.duration-.001,time));
}
function rmMark(){
 const v=$("rmVideo");
 if(!rmClip.file||!Number.isFinite(v.currentTime)||!Number.isFinite(v.duration)||rmClip.busy)return;
 if(!rmClip.end){rmClip.start=0;rmClip.end=Math.min(v.duration,15);}
 const time=v.currentTime;
 if(time<=rmClip.start||time>=rmClip.end){rmStatus("Mark a cut inside the selected scan window.");return;}
 if(!rmClip.cues.some(c=>Math.abs(c.time-time)<.07)){
  if(rmClip.cues.length>=24){rmStatus("This window already has 24 cues. Scan a smaller section.");return;}
  rmClip.cues.push({time,kind:"Manual cut",enabled:true});rmClip.cues.sort((a,b)=>a.time-b.time);rmList();
 }
 rmStatus("Cut marked at "+rmStamp(time)+".");
}
function rmNote(){
 const v=$("rmVideo"),input=$("rmNoteText"),text=input.value.trim();
 if(!rmClip.file||!text||!Number.isFinite(v.currentTime)){rmStatus("Move to a reference timestamp and add a note first.");return;}
 if(rmClip.notes.length>=24){rmStatus("This reference has 24 notes. Copy the brief before clearing the list.");return;}
 rmClip.notes.push({time:v.currentTime,text});input.value="";rmList();rmStatus("Note saved at "+rmStamp(v.currentTime)+".");
}
function rmList(){
 const list=$("rmCueList"),notes=$("rmNotes");
 if(!list||!notes)return;
 const make=(tag,text)=>{const e=document.createElement(tag);if(text)e.textContent=text;return e;};
 list.replaceChildren(...rmClip.cues.map(c=>{
  const li=make("li"),check=make("input"),label=make("label"),jump=make("button","View "+rmStamp(c.time));
  check.type="checkbox";check.checked=c.enabled;check.onchange=()=>{c.enabled=check.checked;$("rmApply").disabled=!rmClip.cues.some(x=>x.enabled);};
  label.append(check,document.createTextNode(c.kind));jump.type="button";jump.onclick=()=>rmPreview(c.time);li.append(jump,label);return li;
 }));
 notes.replaceChildren(...rmClip.notes.map(n=>{
  const li=make("li"),jump=make("button",rmStamp(n.time));
  jump.type="button";jump.onclick=()=>rmPreview(n.time);li.append(jump,make("span",n.text));return li;
 }));
 $("rmApply").disabled=!rmClip.cues.some(c=>c.enabled);
}
function rmPlan(){
 const span=rmClip.end-rmClip.start;
 return span>.3?rmClip.cues.filter(c=>c.enabled).map(c=>(c.time-rmClip.start)/span).filter(k=>k>0&&k<1):[];
}
function rmApply(){
 if(videoRecording)return;
 if($("videoMotion").value==="classic"){rmStatus("Choose Illustrated Explainer or another non-Classic motion style first.");return;}
 const cuts=rmPlan();if(!cuts.length){rmStatus("Select at least one cut inside the current reference window.");return;}
 rmClip.pacing=cuts;
 const s=videoSpec(),result=fcRenderStarts(s),base=fcMotionStarts(s.seconds,s.steps.length);
 if(!result.some((v,i)=>Math.abs(v-base[i])>=.015)){rmClip.pacing=[];rmStatus("No selected cut falls close enough to the existing scene transitions. Add or select another cue.");return;}
 videoRefresh(true);rmStatus("Reference pacing applied to this render. Narration audio was not retimed.");
}
function rmClear(){if(videoRecording)return;rmClip.pacing=[];videoRefresh(true);rmStatus("Restored the default pacing. Reference and notes are kept.");}
function rmCuts(){return rmClip.pacing.slice();}
function fcRenderStarts(s){
 if(Array.isArray(s.sceneStarts)&&s.sceneStarts.length===s.steps.length+2)return s.sceneStarts;
 const base=fcMotionStarts(s.seconds,s.steps.length);
 if(!s.referenceCuts?.length)return base;
 const used=new Set();
 return base.map((v,i)=>{
  if(!i)return 0;
  const left=(base[i-1]+v)/2+.22,right=((base[i+1]??s.seconds)+v)/2-.22;
  let best=null;
  for(const x of s.referenceCuts){
   const at=x*s.seconds;
   if(used.has(x)||at<left||at>right)continue;
   if(best===null||Math.abs(at-v)<Math.abs(best*s.seconds-v))best=x;
  }
  if(best===null)return v;used.add(best);
  return Math.round(best*s.seconds*1000)/1000;
 });
}
function rmBrief(){
 return ["REFERENCE EDIT BRIEF","Source: "+(rmClip.file?.name||"Local video")+" · "+rmStamp(rmClip.start)+"–"+rmStamp(rmClip.end),
  rmClip.frames+" locally decoded frames. Visual-change cues are suggestions, not verified edit points.",
  ...rmClip.cues.filter(c=>c.enabled).map(c=>rmStamp(c.time)+" · "+c.kind),
  ...[...rmClip.notes].sort((a,b)=>a.time-b.time).map(n=>rmStamp(n.time)+" · Note: "+n.text),
  "Use this as timing and creative direction with your own media. Keep timing, titles, palette and movement as separate choices. Review the render at the same notes. Do not copy source assets, logos or audio."].join("\n");
}
async function rmCopy(){
 const f=$("rmBrief");f.hidden=false;f.value=rmBrief();
 try{await navigator.clipboard.writeText(f.value);rmStatus("Reference brief copied, without sharing the video.");}
 catch{f.focus();f.select();rmStatus("Brief ready. Use Ctrl+C or your browser’s Copy command.");}
}
