// Each storyboard has its own narration and an original, deterministic visual rig.
const brTopics={
 fries:{name:"Why fries get soggy"},
 zipper:{name:"How a zipper closes"},
 boat:{name:"Why a paper boat floats"},
 watch:{name:"How a mechanical watch ticks"},
 hive:{name:"Inside a honeybee hive"}
};
const brBoatLines={
 en:["Why does a paper boat float?","The folded hull makes a hollow shape","Fold a sheet into a hull. Its hollow shape lets it push water aside without adding much weight.","The water pushes back","Water pushes upward. The boat settles when that upward force balances the boat's weight.","Soak the paper and the boat can lose its shape and sink."],
 ms:["Kenapa bot kertas terapung?","Lipatan membentuk badan bot berongga","Lipat kertas menjadi badan bot. Bentuk berongga menolak air ke tepi tanpa menambah banyak berat.","Air menolak ke atas","Air menolak bot ke atas. Bot stabil apabila daya itu seimbang dengan berat bot.","Kalau kertas lencun, bot boleh hilang bentuk dan tenggelam."]
};
function brPack(k,lang){
 if(k!=="boat"&&k!=="watch"&&k!=="hive")return vgMechanismPack(k,lang);
 const p=(k==="watch"?brWatchLines:k==="hive"?brHiveLines:brBoatLines)[lang];if(!p)return null;
 return {language:lang,hooks:[p[0]],beats:[{label:p[1],voice:p[2]},{label:p[3],voice:p[4]}],closing:p[5]};
}
function brEase(x){x=Math.max(0,Math.min(1,x));return x*x*(3-2*x);}
function brPoly(g,points,color,edge){
 g.beginPath();g.moveTo(...points[0]);points.slice(1).forEach(p=>g.lineTo(...p));g.closePath();g.fillStyle=color;g.fill();
 if(edge){g.strokeStyle=edge;g.lineJoin="round";g.lineWidth=3;g.stroke();}
}
function brPrism(g,x,y,w,h,dx,dy,colors){
 brPoly(g,[[x+w,y],[x+w+dx,y-dy],[x+w+dx,y+h-dy],[x+w,y+h]],colors[2]);
 brPoly(g,[[x,y],[x+dx,y-dy],[x+w+dx,y-dy],[x+w,y]],colors[1]);
 artBox(g,x,y,w,h,Math.min(10,h/3),colors[0]);
}
function brArrow(g,x,y,height,color){
 artLine(g,[[x,y],[x,y-height]],color,7);
 const d=Math.sign(height);
 brPoly(g,[[x-15,y-height+d*14],[x,y-height-d*10],[x+15,y-height+d*14]],color);
}
function brFries(g,i,p,t){
 const dry=["#c38230","#ffdc83","#9f522e"],wet=["#b47943","#efba6b","#8c563e"];
 if(i===1||i===2){
  const move=1-brEase((p-.02)*2.7),cross=260*move;
  brPrism(g,-330-cross*.2,-136,640,248,61,62,dry);
  brPrism(g,-300+cross,-112-cross*.35,579,203,52,47,["#f3c678","#fff0b9","#ca9b5a"]);
  for(let j=0;j<43;j++){const x=-277+j*137%510+cross,y=-91+j*53%155-cross*.35;artEllipse(g,x,y,4+j%6,3+j%4,-.4,"#9d632b6b");}
  const wetness=i===2?brEase(p*1.5):0;
  if(i===2){
   for(let j=0;j<12;j++){const a=(t*.39+j*.083)%1,x=-229+j*97%456;artEllipse(g,x+8*Math.sin(t+j),70-a*176,7,11,-.1,"#80dff4ef");}
   artLine(g,[[-280,-111],[267,-111]],"#a6e9f7",4+wetness*11);
   for(let j=0;j<5;j++)brArrow(g,-215+j*105,47,87*wetness+25,"#63bcdca0");
  }
  return;
 }
 // An original exploded-view takeaway box, with staggered, gravity-led fries.
 const bend=i===3?brEase(p):0;
 for(let j=0;j<8;j++){
  const arrive=brEase((p-j*.055)*2.45),x=-233+j*65,y=18+(j%3)*29-(1-arrive)*240;
  g.save();g.translate(x+bend*10,y+bend*(12+j*5));g.rotate(-.46+(.108*j)+bend*.25);
  brPrism(g,-27,-196,55,258,15,19,bend>.38?wet:dry);g.restore();
 }
 brPoly(g,[[-292,84],[-238,232],[218,232],[285,84],[203,121],[-192,121]],"#b83f32");
 brPoly(g,[[-292,84],[-240,61],[285,61],[285,84],[203,121],[-192,121]],"#ee8060");
 artBox(g,-98,161,196,13,6,"#ffd284");
}
function brZipper(g,i,p,t){
 const head=-246+brEase(p)*456,joined=i===0?-335:i===1?-196:i===2?head:220;
 for(const side of [-1,1]){
  const pos=y=>side*(32+Math.max(0,Math.min(1,(y-joined)/154))*168);
  const band=Array.from({length:42},(_,k)=>{const y=-400+k*20;return [pos(y)+side*69,y];});
  artLine(g,band,"#24586c",119);artLine(g,band.map(([x,y])=>[x+side*42,y]),"#76b4c4",4);
  for(let j=0;j<18;j++){
   const y=-382+j*43+(side>0?21:0);
   brPrism(g,pos(y)-44,y,83,26,10,9,["#cfaa66","#ffdc91","#7e6039"]);
  }
 }
 const slider=i===1?-190:i===2?head:i===3?235:-207+(1-brEase(p*1.95))*-180;
 brPrism(g,-115,slider-57,217,132,16,14,["#af8561","#f8d8a8","#634a39"]);
 artBox(g,-89,slider-37,168,78,29,"#26353f");
 artLine(g,[[-62,slider+24],[0,slider-7],[55,slider+24]],"#fff1ba",8);
 artLine(g,[[0,slider-7],[0,slider-38]],"#fff1ba",8);
 if(i===2)brArrow(g,330,slider-110,-92,"#e8d79d");
}
function brBoat(g,i,p,t){
 const waterY=146;
 if(i!==1){
  const wave=(x,j)=>Math.sin(x/63+t*2.1+j)*8;
  const top=Array.from({length:31},(_,k)=>{const x=-440+k*29;return [x,waterY+wave(x,0)];});
  brPoly(g,[...top,[430,338],[-440,338]],"#174d66");
  for(let j=0;j<5;j++){
   const y=waterY+13+j*33,line=top.map(([x])=>[x,y+wave(x,j)]);
   artLine(g,line,j===0?"#8cfae6":"#6bbece5c",j===0?5:3);
  }
 }
 g.save();
 const lift=i===0?(1-brEase(p*2))*200:i===1?100:0;
 const soak=i===3?brEase((p-.25)*1.32):0;
 g.translate(0,75-lift+soak*177+Math.sin(t*2)*7);g.rotate(soak*.3);
 const fold=i===1?brEase(p*1.55):1,h=130*fold;
 brPoly(g,[[-326,14],[-149,-74-h*.37],[105,-92-h*.35],[334,12],[112,93],[-144,85]],"#d0e2d7","#fff4ce");
 brPoly(g,[[-326,14],[-144,85],[112,93],[334,12],[225,123],[-219,121]],"#70b6ad","#d4fff0");
 brPoly(g,[[-218,32],[-36,-h],[128,36],[112,93],[-144,85]],"#fff0c5","#fff7d2");
 brPoly(g,[[-36,-h],[63,-h+8],[220,18],[128,36]],"#b5d7cf","#def3de");
 artLine(g,[[-316,15],[-142,84],[110,92],[327,13]],"#ffe6a3",6);
 g.restore();
 if(i===2){for(const x of [-236,-80,80,236])brArrow(g,x,305,68+Math.sin(t*3+x)*8,"#a0f9da");brArrow(g,0,-270,-130,"#ffd692");}
}
function brFrame(g,t,s){
 if(s.plan)return brCustomFrame(g,t,s);
 const start=s.sceneStarts,i=Math.max(0,start.findLastIndex(x=>x<=t)),dt=t-start[i];
 const p=Math.max(0,Math.min(1,dt/Math.max(.15,(start[i+1]??s.seconds)-start[i])));
 const kind=s.mechanism,actor=kind==="fries"?brFries:kind==="zipper"?brZipper:kind==="boat"?brBoat:kind==="watch"?brDrawWatch:kind==="hive"?brDrawHive:null;
 if(!actor)throw Error("Missing Build & Reveal visual rig.");
 const accent=kind==="fries"?"#f8bc71":kind==="zipper"?"#f4d195":"#8de7d9";
 const grad=g.createRadialGradient(560,780,109,540,890,1040);grad.addColorStop(0,(kind==="watch"||kind==="hive")?"#624432":kind==="fries"?"#694236":"#233f52");grad.addColorStop(1,"#101621");
 g.fillStyle=grad;g.fillRect(0,0,1080,1920);
 for(let k=0;k<34;k++)artCircle(g,99+k*219%879+Math.sin(t+k)*8,275+k*121%1025,2+k%4,"#ffffff24");
 g.fillStyle=accent;g.font="700 23px system-ui";g.textAlign="left";g.textBaseline="middle";g.fillText("BUILD / REVEAL",106,236);
 g.textAlign="right";g.fillText(String(i+1).padStart(2,"0")+" / "+String(start.length).padStart(2,"0"),973,236);
 artLine(g,[[106,280],[973,280]],"#ffffff4a",2);
 g.save();
 if(s.camera){
  const r=brCameraRig(s.camera,p,dt);g.translate(540+r.x,802+r.y);g.transform(r.z*r.aspect,0,r.shear,r.z,0,0);
 }else{g.translate(540+Math.sin(t*.72)*15,802);const z=.97+.11*brEase(p);g.scale(z,z);}
 artEllipse(g,0,352,404,67,-.02,"#0a111dcc");
 if(kind==="watch")actor(g,t,i,p,s);else actor(g,i,p,t,s);g.restore();
 if(s.captions!==false)vgPaintSyncedCaption(g,vgCaptionAt(s,t,""),accent);
 artBox(g,106,1650,867,6,3,"#ffffff26");
 artBox(g,106,1650,Math.max(6,867*t/s.seconds),6,3,accent);
}
function brUpdate(){
 const active=$("otMotion")?.value==="build-reveal";
 if($("brControls"))$("brControls").hidden=!active;
 if($("brHiveFallback"))$("brHiveFallback").hidden=true;
 if($("otRendererBox"))$("otRendererBox").hidden=active;
 if($("otTopicLabel"))$("otTopicLabel").hidden=active;
 if($("otTopic"))$("otTopic").hidden=active;
 if($("otToolkitCheck"))$("otToolkitCheck").hidden=active;
 if($("otReferenceNotesBox"))$("otReferenceNotesBox").hidden=active;
 brTopicChanged();
 vgToolkitMode();
}
async function brRun(presetOverride="",camera=""){
 if(otBusy||yrBusy||aeBusy||videoRecording)return;
 if(!presetOverride&&$("brTopic")?.value==="custom")return brCustomRun();
 const kind=presetOverride||$("brTopic").value,language=$("otLanguage").value;
 const pack=Object.hasOwn(brTopics,kind)?brPack(kind,language):null;
 if(!pack){otStatus("Choose an available Build & Reveal topic and language.");return;}
 if(typeof MediaRecorder==="undefined"||!MediaRecorder.isTypeSupported("video/mp4")){
  otStatus("MP4 rendering is not available in this browser. Open Office in desktop Chrome, Brave or Edge and try again.");return;
 }
 const presetControls=["brTopic","brPrompt","brLook","brCamera","brVoice","brConsent"];
 otBusy=true;otLocks(true);presetControls.forEach(id=>{if($(id))$(id).disabled=true;});
 $("otPreview")?.pause?.();$("otResult").hidden=true;if($("brHiveFallback"))$("brHiveFallback").hidden=true;
 try{
  const ctx=vnContextFor();if(ctx.state==="suspended")await ctx.resume();
  const {segments}=otNarration(pack);
  otStatus(kind==="watch"?"1 / 2 · Loading the offline watch cutaway and narration…":"1 / 2 · Loading scene narration…");
  const voice=await vgVoiceChoice(ctx,language==="en"?"bundled":"windows",segments,language,kind,[]);
  const spec={...otSpec(pack,voice.timing,segments,"build-reveal",kind,brTopics[kind].name),camera};
  otStatus("2 / 2 · Rendering animated objects and synced captions. Keep this tab visible.");
  const {blob,q}=await brRenderSpec(spec,voice);
  otSaveResult(blob,"build-reveal-"+kind+".mp4",q,spec.subject,voice.label+" · Build & Reveal");
 }catch(e){otStatus("Build & Reveal stopped: "+(e.message||"The MP4 could not be rendered."));}
 finally{otBusy=false;otLocks(false);presetControls.forEach(id=>{if($(id))$(id).disabled=false;});}
}

async function brRenderSpec(spec,voice){
  const canvas=document.createElement("canvas");canvas.width=1080;canvas.height=1920;
  // Check physical action above the captions; not just a changing text layer.
  const g=canvas.getContext("2d",{willReadFrequently:true}),marks=[];
  const first=spec.plan?0:2,last=spec.plan?spec.sceneStarts.length:3;
  for(let i=first;i<last;i++){
   marks.length=0;
   const scene=spec.sceneStarts[i],next=spec.sceneStarts[i+1]??spec.seconds;
  for(const portion of [.12,.8]){
   brFrame(g,scene+(next-scene)*portion,{...spec,captions:false});
   marks.push(g.getImageData(185,455,710,710).data);
  }
  let delta=0;for(let j=0;j<marks[0].length;j+=64)if(Math.abs(marks[0][j]-marks[1][j])+Math.abs(marks[0][j+1]-marks[1][j+1])+Math.abs(marks[0][j+2]-marks[1][j+2])>65)delta++;
  if(delta<140)throw Error("Scene "+(i+1)+" did not pass the moving artwork check. Try a prompt with a clear action.");
  }
  const {blob}=await new Promise((done,fail)=>videoExport(false,{status:$("otStatus"),canvas,buffer:voice.timing.buffer,spec,done,fail}).catch(fail));
  return brVerifyMp4(blob,spec.seconds);
}
