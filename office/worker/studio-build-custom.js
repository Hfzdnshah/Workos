const brPalettes={
 ocean:["#102b42","#2c91a8","#87dded","#ffcb79","#496cba","#e9fcff","#245965"],
 warm:["#422029","#bf6945","#f2b878","#ffc65e","#906683","#ffeac1","#6f463e"],
 forest:["#152f34","#3e9775","#a1df9a","#ffd477","#586cb1","#f3ffe7","#386756"],
 night:["#16172f","#6958b9","#b6a3f5","#7defd9","#566faa","#f1e6ff","#353a67"],
 studio:["#192734","#538ba6","#a4cbd5","#ffc682","#827097","#f8f4e6","#3b526e"]
};
function brTopicChanged(){
 const custom=$("brTopic")?.value==="custom";
 if($("brCustomFields"))$("brCustomFields").hidden=!custom;
 if($("brPresetHelp"))$("brPresetHelp").hidden=custom;
}
function brCameraRig(mode,p,dt){
 const q=brEase(p);
 if(mode==="macro")return {x:31-62*q,y:11-25*q,z:1.03+.135*q,aspect:1,shear:0};
 if(mode==="dolly")return {x:68-136*q,y:22-38*q,z:.92+.13*q,aspect:1,shear:.035*(1-2*q)};
 if(mode==="turntable"){const a=Math.sin(p*Math.PI*2);return {x:23*a,y:0,z:1,aspect:1-.12*Math.abs(a),shear:.105*a};}
 return {x:Math.sin(dt*.73)*14,y:0,z:.98+.065*q,aspect:1,shear:0};
}
function brCustomFrame(g,t,s){
 const starts=s.sceneStarts,i=Math.max(0,starts.findLastIndex(x=>x<=t)),dt=t-starts[i];
 const p=Math.min(1,Math.max(0,dt/Math.max(.2,(starts[i+1]??s.seconds)-starts[i])));
 const look=Object.hasOwn(brOfficeLooks,s.look)?brOfficeLooks[s.look]:null;
 const mode=look?.mode,layers=s.plan.scenes[i].layers,palette=look?.palette||brPalettes[s.plan.theme],accent=palette[3];
 const bg=g.createRadialGradient(550+Math.sin(t*.4)*95,790,45,553,833,1050);
 bg.addColorStop(0,palette[6]);bg.addColorStop(.55,palette[0]);bg.addColorStop(1,"#070c17");
 g.fillStyle=bg;g.fillRect(0,0,1080,1920);
 if(mode==="blueprint"){
  g.fillStyle="#0e3558";g.fillRect(54,320,972,1010);
  for(let x=64;x<1025;x+=28)artLine(g,[[x,320],[x,1330]],x%140===64?"#bdeeff59":"#bdeeff1c",1);
  for(let y=328;y<1330;y+=28)artLine(g,[[54,y],[1026,y]],y%140===48?"#bdeeff59":"#bdeeff1c",1);
 }else if(mode==="chalk"){
  artBox(g,48,318,984,1026,20,"#866b4d");artBox(g,60,329,960,998,15,"#224134");
  artBox(g,70,1317,940,17,6,"#ddbd88");
 }else if(mode==="paper"){
  for(let j=0;j<6;j++)brPoly(g,[[-30,1145+j*24],[184,1060+j*24],[581,1150+j*22],[1100,1045+j*26],[1100,1390],[-30,1390]],palette[(j+4)%7]);
 }else if(mode==="neon"){
  for(let j=0;j<12;j++){const y=355+j*75;artLine(g,[[53,y],[1027,y]],"#bf72ad1d",2);}
 }
 g.save();g.globalAlpha=mode==="chalk"?.10:.22;
 for(let j=0;j<58;j++){const x=(j*257+91+Math.sin(t*.5+j)*18)%1010+26,y=j*271%1330+270;artCircle(g,x,y,1+(j%5===0?3:1),palette[j%7]);}
 g.restore();
 artLine(g,[[104,299],[976,299]],"#f1fcff35",2);
 g.fillStyle=accent;g.font="700 25px system-ui";g.textAlign="left";g.textBaseline="middle";g.fillText("BUILD / REVEAL",104,246);
 g.textAlign="right";g.fillText("0"+(i+1)+" / 0"+s.plan.scenes.length,976,246);
 g.save();
 g.beginPath();g.roundRect(56,345,968,934,36);g.clip();
 const rig=brCameraRig(s.camera,p,dt);g.translate(541+rig.x,795+rig.y);g.transform(rig.z*rig.aspect,0,rig.shear,rig.z,0,0);
 artEllipse(g,0,387,410,47,-.025,"#070a136e");
 for(const [j,a] of layers.entries()){
  const w=a.w*8.2,h=a.h*8.2,color=palette[a.color];
  const enter=brEase((p-(j%4)*.043)*2.1),q=1-enter;
  let dx=0,dy=0,angle=0,z=1;
  if(a.action==="rise")dy=172*q;
  if(a.action==="slide")dx=-245*q;
  if(a.action==="drop")dy=-240*q;
  if(a.action==="orbit"){dx=74*Math.sin(p*6.283);dy=37*Math.cos(p*6.283);}
  if(a.action==="pulse")z=1+.22*Math.sin(p*3.142);
  if(a.action==="tilt")angle=(.21- .42*brEase(p));
  g.save();g.translate((a.x-50)*8.45+dx,(a.y-50)*8.0+dy);g.rotate(angle);g.scale(z,z);
  const path=()=>{
   g.beginPath();
   if(a.shape==="rect")g.roundRect(-w/2,-h/2,w,h,Math.min(23,w*.18,h*.2));
   else if(a.shape==="ellipse")g.ellipse(0,0,w/2,h/2,0,0,Math.PI*2);
   else{g.moveTo(a.points[0][0]*w/100,a.points[0][1]*h/100);for(const v of a.points.slice(1))g.lineTo(v[0]*w/100,v[1]*h/100);g.closePath();}
  };
  if(mode!=="blueprint"&&mode!=="chalk"&&mode!=="neon"&&w>=55&&h>=32){g.save();g.translate(7,11);path();g.fillStyle="#050b1799";g.fill();g.restore();}
  if(mode==="blueprint"||mode==="chalk"||mode==="neon"||mode==="paper"){
   path();
   if(mode==="blueprint"){
    g.fillStyle=a.color===6?"#15476e":"#123d66cc";g.fill();
    g.strokeStyle=a.color===3?"#5cf4f5":"#d4f4ff";g.lineWidth=w<36?2:3;
    if(a.color===6)g.setLineDash([12,12]);g.stroke();
    if(w>66&&h>62){g.save();g.clip();for(let x=-w/2-h;x<w/2;x+=18)artLine(g,[[x,h/2],[x+h,-h/2]],"#d2edff35",1);g.restore();}
   }else if(mode==="chalk"){
    g.fillStyle=a.color===6?"#19352d":"#d3e6bf28";g.fill();
    g.strokeStyle=a.color===3?palette[3]:"#f3f0db";g.lineWidth=3.5;g.stroke();
    g.translate(1.5,-1.2);path();g.strokeStyle="#edf0d96a";g.lineWidth=1;g.stroke();
   }else if(mode==="neon"){
    g.fillStyle="#211035c9";g.fill();g.shadowColor=color;g.shadowBlur=24;
    g.strokeStyle=color;g.lineWidth=w>60?9:5;g.stroke();
    g.shadowBlur=0;g.strokeStyle="#ffeaffba";g.lineWidth=2;g.stroke();
   }else{
    g.fillStyle=color;g.fill();g.strokeStyle="#fff1d364";g.lineWidth=1.8;g.stroke();
   }
   g.restore();continue;
  }
  path();const fill=g.createLinearGradient(-w*.46,-h*.49,w*.37,h*.51);
  fill.addColorStop(0,color);fill.addColorStop(.49,color);fill.addColorStop(1,palette[0]);g.fillStyle=fill;g.fill();
  g.strokeStyle="#fffdf837";g.lineWidth=w<35?1:2.5;g.stroke();
  if(w>90&&h>62){
   g.save();g.clip();
   const gleam=g.createRadialGradient(-w*.26,-h*.34,0,-w*.26,-h*.34,Math.max(w,h)*.74);
   gleam.addColorStop(0,"#fff9e85c");gleam.addColorStop(1,"#fff9e800");g.fillStyle=gleam;g.fillRect(-w/2,-h/2,w,h);g.restore();
  }
  g.restore();
 }
 g.restore();
 const label=s.plan.scenes[i].label;
 if(label){
  g.save();g.globalAlpha=brEase(dt*3);g.textBaseline="middle";g.textAlign="left";g.font="650 32px system-ui";
  const width=Math.min(672,g.measureText(label).width+64);
  artBox(g,105,1230,width,57,11,"#10141eea");artBox(g,117,1241,5,35,2,accent);
  g.fillStyle="#fff7e5";g.fillText(label,139,1259,width-33);g.restore();
 }
 if(s.captions!==false)vgPaintSyncedCaption(g,vgCaptionAt(s,t,""),accent);
 artBox(g,106,1650,867,6,3,"#ffffff26");
 artBox(g,106,1650,Math.max(6,867*t/s.seconds),6,3,accent);
}
async function brRepairMp4(blob,expected){
 // Safari can emit a fragmented MP4 with a wrapped clock. Keep the encoded
 // tracks; rebuild a short, zero-based timeline instead of trusting its header.
 const m=await import("/clip-tools/vendor/mediabunny-1.66.7.mjs");
 const input=new m.Input({source:new m.BlobSource(blob),formats:[new m.Mp4InputFormat()]});
 try{
  const video=await input.getPrimaryVideoTrack(), audio=await input.getPrimaryAudioTrack();
  if(!video||!audio)throw Error("Missing required tracks.");
  const target=new m.BufferTarget(),out=new m.Output({target,format:new m.Mp4OutputFormat({fastStart:"in-memory"})});
  const tracks=[video,audio],sources=[new m.EncodedVideoPacketSource(await video.getCodec()),new m.EncodedAudioPacketSource(await audio.getCodec())];
  out.addVideoTrack(sources[0]);out.addAudioTrack(sources[1]);
  const base=Math.min(...await Promise.all(tracks.map(s=>s.getFirstTimestamp())));
  if(!Number.isFinite(base))throw Error("Invalid recording clock.");
  await out.start();
  await Promise.all(tracks.map(async(track,i)=>{
   let n=0,end=0;const config=await track.getDecoderConfig(),sink=new m.EncodedPacketSink(track);
   try{
    for await(const pkt of sink.packets()){
     let t=pkt.timestamp-base;
     // 32-bit 600 Hz QuickTime media timestamps can wrap on an iPhone.
     const wrap=4294967296/600;
     if(t>expected+4&&Math.abs(t-wrap)<expected+4)t-=wrap;
     if(t<-.35||t>expected+4||pkt.duration>2||n>=10000)throw Error("Unrecoverable recording timestamps.");
     t=Math.max(0,t);
     await sources[i].add(pkt.clone({timestamp:t}),n?undefined:{decoderConfig:config});
     n++;end=Math.max(end,t+pkt.duration);
    }
    if(!n||end<expected-2||end>expected+4)throw Error("Recording track was incomplete.");
   }finally{sources[i].close();}
  }));
  await out.finalize();return new Blob([target.buffer],{type:"video/mp4"});
 }finally{input.dispose();}
}
function brGoodDuration(d,expected){return Number.isFinite(d)&&d>=expected-1.6&&d<=expected+1.35;}
async function brVerifyMp4(blob,expected){
 if(!blob.type.includes("mp4"))throw Error("This browser could not encode MP4. Try a current Chrome, Brave or Edge.");
 let q=await aeProbe(blob);
 if(q.video&&q.audio&&!brGoodDuration(q.duration,expected)){
  try{blob=await brRepairMp4(blob,expected);q=await aeProbe(blob);}catch{throw Error("This recording has an invalid timeline. No broken MP4 was offered. Try exporting again with the tab visible.");}
 }
 if(!q.video||!q.audio||q.w!==1080||q.h!==1920||!brGoodDuration(q.duration,expected))
  throw Error("The export did not pass the MP4 length, picture and audio checks.");
 return {blob,q};
}
function brRememberPrompt(){try{sessionStorage.setItem("office-br-draft",($("brPrompt")?.value||"").slice(0,850));}catch{}}
if(typeof document!=="undefined")document.addEventListener?.("DOMContentLoaded",()=>{
 try{const p=$("brPrompt"),saved=sessionStorage.getItem("office-br-draft");if(p&&!p.value&&saved)p.value=saved.slice(0,850);}catch{}
});
let brCache=null;
async function brCustomRun(){
 const prompt=$("brPrompt").value.trim(),language=$("otLanguage").value,choice=$("brVoice").value,look=$("brLook")?.value||"",camera=$("brCamera")?.value||"";
 if(prompt.length<8||prompt.length>850){otStatus("Enter a prompt of 8–850 characters.");$("brPrompt").focus();return;}
 if(!look&&!(typeof brReference!=="undefined"&&brReference)&&brWatchPrompt(prompt))return brRun("watch",camera);
 if(!$("brConsent").checked){otStatus("Confirm Gemini use to generate your storyboard.");$("brConsent").focus();return;}
 if(choice==="windows"&&(typeof EN==="undefined"||!EN.token)){otStatus("Connect Local AI Engine for Windows voice, or select Gemini voice.");return;}
 if(typeof MediaRecorder==="undefined"||!MediaRecorder.isTypeSupported("video/mp4")){
  otStatus("This browser cannot record MP4. Try Office in a current desktop Chrome, Brave or Edge.");return;
 }
 const reference=typeof brReference!=="undefined"&&brReference?brReference[0]:"";
 const controls=["brTopic","brPrompt","brVoice","brConsent","brLook","brCamera","brCopyLook","brUseLook","brClearLook"];
 const key=JSON.stringify([prompt,language,look,camera,reference]);
 if(brCache?.key!==key)brCache={key};
 otBusy=true;otLocks(true);controls.forEach(id=>{$(id).disabled=true;});
 $("otPreview")?.pause?.();$("otResult").hidden=true;if($("brHiveFallback"))$("brHiveFallback").hidden=true;
 try{
  const ctx=vnContextFor();if(ctx.state==="suspended")await ctx.resume();
  if(!brCache.plan){
   otStatus("1 / 3 · Designing your illustrated scenes…");
   const r=await otJson("/api/faceless/build-reveal",{prompt,language,consent:true,...(look?{look}:{}),...(camera?{camera}:{}),...(reference?{reference}:{})});
   if(!r.plan?.title||![3,4].includes(r.plan.scenes?.length)||!brPalettes[r.plan.theme])throw Error("No complete animated storyboard was returned.");
   brCache.plan=r.plan;
  }
  const plan=brCache.plan,segments=plan.scenes.map(s=>s.voice);
  if(brCache.voice?.choice!==choice){
   otStatus("2 / 3 · Recording narration for each scene…");
   brCache.voice={...await vgVoiceChoice(ctx,choice,segments,language,"",[]),choice};
  }
  const voice=brCache.voice;
  const pack={hooks:[segments[0]],beats:segments.slice(1,-1).map((voice,i)=>({label:plan.scenes[i+1].label||"Scene "+(i+2)})),closing:segments.at(-1),language};
  const spec={...otSpec(pack,voice.timing,segments,"build-reveal","",plan.title),plan,look,camera};
  otStatus("3 / 3 · Animating your original artwork. Keep this tab visible.");
  const result=await brRenderSpec(spec,voice);
  otSaveResult(result.blob,"build-reveal-custom.mp4",result.q,plan.title,voice.label+" · "+segments.length+" illustrated scenes");
 }catch(e){
  if($("brHiveFallback")&&brHiveMatch(prompt)&&!brCache?.plan)$("brHiveFallback").hidden=false;
  const retry=Date.parse(e.retryAt);
  otStatus("Custom storyboard stopped: "+(e.message||"Try again.")+
   (Number.isFinite(retry)?" Retry after "+new Date(retry).toLocaleTimeString()+".":"")+
   (brCache?.plan?" Your storyboard is kept in this tab for retry.":""));
 }finally{otBusy=false;otLocks(false);controls.forEach(id=>{if($(id))$(id).disabled=false;});brLibraryChanged();}
}
