// Match each shot and caption to its own decoded speech, never a word-count ratio.
function vgSpeechSpan(b){
  const hz=b.sampleRate,step=Math.max(1,Math.floor(hz*.012)),x=b.getChannelData(0);
  let first=-1,last=-1;
  for(let i=0;i<x.length;i+=step){
   let sum=0,n=0;
   for(let j=i;j<Math.min(i+step,x.length);j+=3){sum+=x[j]*x[j];n++;}
   if(n&&Math.sqrt(sum/n)>.006){if(first<0)first=i;last=Math.min(x.length,i+step);}
  }
  if(first<0||last-first<hz*.15)throw Error("A narration scene contains no usable speech.");
  return {from:Math.max(0,first-Math.round(hz*.04)),to:Math.min(x.length,last+Math.round(hz*.12)),onset:first};
}
async function vgJoinSpeech(ctx,pieces){
 const clips=await Promise.all(pieces.map(p=>ctx.decodeAudioData(Uint8Array.from(atob(p),c=>c.charCodeAt(0)).buffer)));
 return vgAssembleSpeech(ctx,clips);
}
function vgAssembleSpeech(ctx,clips){
 const hz=ctx.sampleRate,spans=clips.map(vgSpeechSpan),gap=Math.round(.14*hz);
 if(clips.some(b=>b.sampleRate!==hz))throw Error("The narration tracks have incompatible sample rates.");
 const length=spans.reduce((sum,v)=>sum+v.to-v.from,0)+(spans.length-1)*gap;
 if(length/hz>75)throw Error("The narration is too long to render.");
 const buffer=ctx.createBuffer(1,length,hz),wave=buffer.getChannelData(0),starts=[],captions=[];
 let cursor=0;
 for(const [i,v] of spans.entries()){
  starts.push(cursor/hz);captions.push({start:(cursor+v.onset-v.from)/hz,end:(cursor+v.to-v.from)/hz});
  wave.set(clips[i].getChannelData(0).subarray(v.from,v.to),cursor);cursor+=v.to-v.from+gap;
 }
 return {buffer,starts,captions};
}
function vgCaptionAt(s,t,fallback){
 if(!Array.isArray(s.captionCues))return fallback;
 return s.captionCues.find(c=>t>=c.start&&t<c.end)?.text||"";
}
function vgSearchHref(topic,id){
 const term=topic.trim()||(id?'YouTube "'+id+'"':"");
 return term?"https://www.google.com/search?q="+encodeURIComponent(term):"";
}
function vgShowGoogle(topic,id){
 const href=vgSearchHref(topic,id),box=$("otGoogleFallback");
 if(!box)return;
 box.hidden=!href;if(href)$("otGoogleLink").href=href;
}
function vgDrawSemantic(g,t,s){
 const i=Math.max(0,fcRenderStarts(s).findLastIndex(x=>x<=t));
 const dt=Math.max(0,t-fcRenderStarts(s)[i]),steps=s.steps,headline=s.subject||s.title;
 const text=i===0?steps[0]:steps[Math.min(i-1,steps.length-1)];
 const previous=i<=1?headline:steps[Math.min(i-2,steps.length-1)];
 const ease=1-Math.exp(-dt*2.1),light=g.createRadialGradient(530,700,80,530,920,1050);
 light.addColorStop(0,s.motion==="depth"?"#20435a":"#263b58");light.addColorStop(1,"#08111f");
 g.fillStyle=light;g.fillRect(0,0,1080,1920);
 const node=(x,y,w,h,title,ink)=>{
  artBox(g,x,y+16,w,h,26,"#070f18");artBox(g,x,y,w,h,26,"#192f43");
  artBox(g,x+18,y+23,6,h-46,3,ink);g.font="700 47px system-ui";g.fillStyle="#f1f8ff";g.textAlign="center";g.textBaseline="middle";
  const words=title.split(/\s+/),lines=[];let row="";
  for(const a of words){const r=row?row+" "+a:a;if(row&&g.measureText(r).width>w-96){lines.push(row);row=a;}else row=r;}
  if(row)lines.push(row);lines.slice(0,3).forEach((r,j)=>g.fillText(r,x+w/2,y+h/2+(j-(Math.min(3,lines.length)-1)/2)*54,w-72));
 };
 node(158,393,764,219,previous,"#86d0e0");
 artLine(g,[[540,621],[540,807]],"#5dbaab83",7);
 artLine(g,[[512,790],[540,825],[568,790]],"#93efd0",8);
 for(let j=0;j<4;j++){const p=(dt*.75+j*.25)%1;artCircle(g,540,628+168*p,8,"#9afece");}
 node(158,858+(1-ease)*70,764,220,text,"#a3eccf");
 vgPaintSyncedCaption(g,vgCaptionAt(s,t,""),"#9bfad0");
}
function vgPaintSyncedCaption(g,text,accent){
 if(!text)return;
 const words=text.split(/\s+/),out=[];let row="";
 for(let size=45;size>=30;size-=3){
  out.length=0;row="";g.font="700 "+size+"px system-ui";
  for(const w of words){const r=row?row+" "+w:w;if(row&&g.measureText(r).width>782){out.push(row);row=w;}else row=r;}
  if(row)out.push(row);if(out.length<=5||size===30)break;
 }
 const lines=out.slice(0,7),lineHeight=46,h=lines.length*lineHeight+38;
 artBox(g,93,1580-h,836,h,19,"#0a101cf4");g.fillStyle=accent;g.fillRect(108,1595-h,5,h-30);
 g.fillStyle="#f7fbff";g.textAlign="left";g.textBaseline="middle";
 lines.forEach((v,i)=>g.fillText(v,127,1599-h+lineHeight*(i+.5),783));
}
async function vgVoiceChoice(context,choice,segments,language,native,files){
 const readFiles=async()=>{
  if(files.length!==segments.length)throw Error("Attach one audio file per scene, in order ("+segments.length+" files for this video).");
  if(files.some(f=>f.size>12*1024*1024))throw Error("Each scene audio file must be 12 MB or less.");
  return {timing:vgAssembleSpeech(context,await Promise.all(files.map(async f=>context.decodeAudioData(await f.arrayBuffer())))),label:"Attached audio"};
 };
 const windows=async()=>{
  if(typeof EN==="undefined"||!EN.token||typeof enApi!=="function")throw Error("Connect Local AI Engine or choose another voice source.");
  const d=await enApi("/api/voice/windows",{method:"POST",body:{segments,language}});
  return {timing:await vgJoinReply(context,d,segments),label:"Windows voice (offline)"};
 };
 const bundled=async()=>{
  if(!native||language!=="en")throw Error("Built-in narration is available in English for supported storyboard presets.");
  const clips=await Promise.all(segments.map(async (_,i)=>{
   const r=await fetch("/office-voice/"+native+"-"+i+".mp3");
   if(!r.ok)throw Error("Built-in narration is unavailable.");
   return context.decodeAudioData(await r.arrayBuffer());
  }));
  return {timing:vgAssembleSpeech(context,clips),label:"Built-in English voice"};
 };
 if(choice==="files")return readFiles();
 if(choice==="windows")return windows();
 if(choice==="bundled")return bundled();
 try{
  const d=await otJson("/api/faceless/video-voice",{segments,voice:"Kore",consent:true});
  return {timing:await vgJoinReply(context,d,segments),label:"Gemini voice"};
 }catch(error){
  if(choice!=="auto")throw error;
  otStatus("Cloud voice unavailable. Trying offline narration; no Gemini retry.");
  if(native&&language==="en")try{return await bundled();}catch{}
  try{return await windows();}catch{}
  throw Error("Cloud voice is unavailable and no offline voice is connected for this language. Connect Windows voice or attach scene audio here.");
 }
}
async function vgJoinReply(context,d,segments){
 if(!Array.isArray(d?.audio)||d.audio.length!==segments.length||d.audio.some(a=>typeof a!=="string"))throw Error("The scene audio response was incomplete.");
 return vgJoinSpeech(context,d.audio);
}
