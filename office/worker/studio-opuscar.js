// Catalog facts only. No upstream prompts, demo assets, scripts or runtime.
const brLibrary=/*OPUSCAR_INDEX*/[];
const brRepo="https://github.com/lemomo-ai/lemo-opuscar";
const brSourceRevision="439b98af08b04400f8fd8a8dd19cd773c0c96532";
let brReference=null;
const brCategoryLook={
 "3D & Miniature":"paper-popup","Cartoons":"paper-popup","Data & Maps":"blueprint","Edit & Documentary":"",
 "Film & Tape":"","Games":"neon-tubes","Graphic & Type":"blueprint","Instruments & Evidence":"blueprint",
 "Light & Lines":"neon-tubes","Line Diagrams":"blueprint","Painting & Illustration":"paper-popup",
 "Print & Printmaking":"paper-lantern","Screens & Interfaces":"blueprint","Sketch & Board":"chalkboard","Traditional Crafts":"paper-lantern"
};
const brOfficeLooks={
 "paper-lantern":{mode:"paper",name:"Paper-cut Lightbox",palette:["#28152d","#893749","#ec9666","#ffc378","#c2768a","#fff2bf","#503047"]},
 blueprint:{mode:"blueprint",name:"Engineering Blueprint",palette:["#0c3154","#346786","#93cfe3","#c1f6ff","#2e94a8","#f5feff","#1b496d"]},
 chalkboard:{mode:"chalk",name:"Chalk Sketch",palette:["#172924","#567f6d","#e3e7ce","#f7cb83","#81c9a4","#f7f3dc","#355a4c"]},
 "paper-popup":{mode:"paper",name:"Layered Paper",palette:["#332a38","#b94e56","#f3cba0","#ffe196","#58a993","#fff0d8","#765e69"]},
 "neon-tubes":{mode:"neon",name:"Neon Night",palette:["#120c25","#e848a9","#f98ddb","#67f9fd","#697dff","#f9edff","#302753"]}
};
function brSelectLibrary(){
 const list=$("brLibraryStyles"),filter=$("brLibraryFilter"),count=$("brLibraryCount");
 if(!list||!filter||!count)return;
 const previous=list.value;
 const q=filter.value.toLowerCase().trim();
 const items=brLibrary.filter(x=>!q||x.join(" ").toLowerCase().includes(q));
 if(!q){
  items.sort((a,b)=>Number(Object.hasOwn(brOfficeLooks,b[0]))-Number(Object.hasOwn(brOfficeLooks,a[0])));
 }
 list.replaceChildren();
 for(const [slug,title,group] of items){
  const option=document.createElement("option");option.value=slug;
  option.textContent=title+" · "+group+(Object.hasOwn(brOfficeLooks,slug)?" · Office preview":"");
  list.append(option);
 }
 if(items.some(x=>x[0]===previous))list.value=previous;
 count.textContent=items.length+" of "+brLibrary.length+" reference styles";
 brLibraryChanged();
}
function brLibraryChanged(){
 const slug=$("brLibraryStyles").value,item=brLibrary.find(x=>x[0]===slug),look=brOfficeLooks[slug];
 const note=$("brLibraryNote"),source=$("brStyleSource");
 $("brUseLook").disabled=!item||otBusy;$("brCopyLook").disabled=!item||otBusy;source.hidden=!item;
 if(item)source.href=brRepo+"/blob/"+brSourceRevision+"/styles/"+slug+"/STYLE.md";
 note.textContent=!item?"No styles match. Try another search.":look?
   "Try "+look.name+", an original Office adaptation. For the full source look, use the Claude brief.":
   "Use as inspiration for an original Office animation. Copy a brief for the full source look in Claude Code.";
}
function brLibraryOpen(){
 const details=$("brLibraryPanel");
 if(details?.open&&!$("brLibraryStyles").options.length)brSelectLibrary();
}
function brApplyLook(){
 const slug=$("brLibraryStyles").value,item=brLibrary.find(x=>x[0]===slug);
 if(!item||otBusy)return;
 const direct=Object.hasOwn(brOfficeLooks,slug),look=direct?slug:brCategoryLook[item[2]]||"";
 brReference=item;
 $("otMotion").value="build-reveal";$("brTopic").value="custom";$("brLook").value=look;
 brUpdate();brShowReference();$("brPrompt").focus();
 otStatus(item[1]+" selected. "+(direct?"Office adaptation":"Inspiration for a new Office storyboard")+". Enter a topic, then use Make video.");
}
function brShowReference(){
 if($("brAppliedReference"))$("brAppliedReference").hidden=!brReference;
 if($("brAppliedName"))$("brAppliedName").textContent=brReference?.[1]||"";
}
function brClearReference(){
 if(otBusy)return;
 brReference=null;brShowReference();
}
async function brCopyBrief(){
 const item=brLibrary.find(x=>x[0]===$("brLibraryStyles").value);
 if(!item||otBusy)return;
 const topic=($("brPrompt")?.value||$("otTopic")?.value||"").trim()||"[Replace with your story or topic]";
 const lang=$("otLanguage")?.value==="ms"?"Malaysian Malay":"English";
 const source=brRepo+"/blob/"+brSourceRevision+"/styles/"+item[0]+"/STYLE.md";
 const brief="Create an original 9:16 short (1080 × 1920, 30–45 seconds) using the "+item[1]+
  " style from Lemo-Opuscar by Lemomo (LemoLab). Style reference: "+source+
  "\n\nStory: "+topic+"\nNarration and tight captions: "+lang+
  ". Make the visuals carry each beat; keep voice clear. Use only assets I own or can use commercially. No demo clips, copyrighted characters, purchases, or automatic posting. Review any dependency before installing it. Render an MP4 and verify its duration, picture, and audio before handing it back.";
 const el=$("brLibraryBrief");
 el.value=brief;el.hidden=false;el.focus();el.select();
 try{await navigator.clipboard.writeText(brief);otStatus("Claude brief copied. No agent started.");}
 catch{otStatus("Claude brief is selected below. Copy it manually. No agent started.");}
}
