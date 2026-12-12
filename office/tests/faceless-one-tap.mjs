import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const id="Zjto8CIJ62o",link="https://youtube.com/shorts/"+id;
const evidence={id,seconds:45,summary:"Use clear edits.",originalDirection:"Original topic.",cues:[{kind:"Visual",at:3,observation:"Wide shot",adaptation:"Start wide."}]};
const paths={analysis:"/api/faceless/youtube-reference",script:"/api/faceless/video-script",voice:"/api/faceless/video-voice"};
const saved=new Map();
function mockAudio(n,fixture=true){
 const x=new Float32Array(n);if(fixture)x.fill(.15,150,n-240);
 return {length:n,duration:n/8000,sampleRate:8000,getChannelData:()=>x};
}
function harness({limit=false,store=new Map(),url=link}={}){
 const els=new Map(),calls=[],scroll=[],motions=[],specs=[],engineCalls=[];let editArgs, counter=0;
 const node=()=>({value:"",textContent:"",hidden:true,focus(){},replaceChildren(){},append(){}});
 const el=id=>{if(!els.has(id))els.set(id,{...node(),scrollIntoView(){scroll.push(id);}});return els.get(id)};
 el("yrLink").value=url;el("otConsent").checked=true;el("otLanguage").value="ms";
 const context=vm.createContext({$:el,URL:Object.assign(class extends URL {},{createObjectURL:()=>"fixture-blob",revokeObjectURL(){}}),
  sessionStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
  videoRecording:false,rmClip:{busy:false,file:{name:"recording.mp4"}},aeBusy:false,aeConnection(){},rmStatus(){},rmStamp:()=> "0:00.000",
  aeRun:(...x)=>{editArgs=x},EN:{ok:true,token:"mock"},atob,Blob,FormData,
  enApi:async (url,options)=>{engineCalls.push([url,options]);const id="0123456789abcdef01234567";if(url==="/api/toolkit")return {available:true};if(url==="/api/toolkit/create")return {id};if(url==="/api/toolkit/render/"+id)return {status:"completed",name:"office-toolkit-"+id+".mp4"};return {blob:async()=>new Blob(["mp4"])};},vnContextFor:()=>({state:"running",sampleRate:8000,
    decodeAudioData:async bytes=>mockAudio(new Uint8Array(bytes)[0]*8000),
    createBuffer:(_,n)=>mockAudio(n,false)}),document:{createElement:node},
  fetch:async (url,opts)=>{
   calls.push([url,JSON.parse(opts.body)]);
   if(url===paths.analysis)return limit?{ok:false,status:429,json:async()=>({code:"office_reference_limit",error:"Office daily reference limit reached.",retryAt:"2026-12-13T00:00:00Z"})}:{ok:true,json:async()=>evidence};
   if(url===paths.voice)return {ok:true,json:async()=>({audio:JSON.parse(opts.body).segments.map((_,i)=>btoa(String.fromCharCode([2,5,3,2,4,2][i])))})};
   return {ok:true,json:async()=>({pack:{hooks:["Start"],beats:[{label:"Example",voice:"Speak a sentence."},{label:"Why?",voice:"Another line of voice."}],closing:"Done",language:"ms"}})};
  },
  videoExport:async (_,job)=>{counter++;motions.push(job.spec.motion);specs.push(job.spec);assert.ok(job.buffer);assert.equal(job.spec.steps.length,2);assert.deepEqual([...job.spec.sceneStarts].sort((a,b)=>a-b),[...job.spec.sceneStarts]);job.done({blob:{},name:"faceless-video.webm"});},
  aeProbe:async()=>({video:true,audio:true,w:1080,h:1920,duration:23})});
 for(const f of ["youtube-reference.mjs","studio-youtube-reference.js","studio-motion-scenes.js","studio-aligned-scenes.js","studio-toolkit.js","studio-one-tap.js"])vm.runInContext(fs.readFileSync("worker/"+f,"utf8"),context);
 return {context,el,calls,scroll,motions,specs,engineCalls,paths:()=>calls.map(x=>x[0]),edits:()=>editArgs,renders:()=>counter};
}
{
 const a=harness({store:saved});
 a.el("yrConsent").checked=true;
 await a.context.yrAnalyze();
 assert.deepEqual(a.paths(),[paths.analysis]);
 assert.equal(a.el("yrResult").hidden,false);
 assert.ok(saved.size);
 // The result's secondary button must act on the actual displayed brief.
 a.el("yrLink").value="https://youtube.com/shorts/g2NWf7CVy3U";
 await a.context.otRun("result");
 assert.deepEqual(a.paths(),[paths.analysis,paths.script,paths.voice]);
 assert.match(a.calls[1][1].direction,/clear edits/);
 assert.equal(a.scroll[0],"otStatus");
 assert.equal(a.el("otResult").hidden,false);
 assert.equal(a.el("otDownload").href,"fixture-blob");
 assert.match(a.el("otStatus").textContent,/Voice track verified/);
 a.context.otEditFile();assert.deepEqual(a.edits().map(x=>x?.name||x),["local","recording.mp4"]);
}
{
 const a=harness({limit:true,store:saved,url:"https://youtu.be/"+id+"?si=test"});
 await a.context.otRun();
 assert.deepEqual(a.paths(),[paths.script,paths.voice]);
 assert.match(a.calls[0][1].direction,/Start wide/);
 a.el("otTopic").value="A new subject";
 await a.context.otRun();
 assert.deepEqual(a.paths(),[paths.script,paths.voice,paths.script,paths.voice]);
 assert.equal(a.renders(),2);
}
{
 const a=harness({limit:true});
 await a.context.otRun();
 assert.deepEqual(a.paths(),[paths.analysis]);
 assert.equal(a.el("otFallback").hidden,false);
 assert.match(a.el("otStatus").textContent,/Try again after/);
 assert.equal(a.el("otGoogleFallback").hidden,false);
 assert.equal(new URL(a.el("otGoogleLink").href).searchParams.get("q"),'YouTube "'+id+'"');
 await a.context.otRun("topic");
 assert.match(a.el("otStatus").textContent,/Enter an original topic/);
 assert.deepEqual(a.paths(),[paths.analysis]);
 a.el("otTopic").value="How rain sounds on a roof";
 await a.context.otRun("topic");
 assert.deepEqual(a.paths(),[paths.analysis,paths.script,paths.voice]);
 assert.equal(a.calls[1][1].direction,"");
 assert.equal(a.el("otResult").hidden,false);
}
{
 const a=harness({store:saved,url:"https://youtube.com/shorts/g2NWf7CVy3U",limit:true});
 await a.context.otRun();
 assert.deepEqual(a.paths(),[paths.analysis]);
 assert.equal(a.el("otFallback").hidden,false);
}
{
 const a=harness({url:"",limit:true});
 a.el("otTopic").value="Why does a paper boat float?";
 a.el("otMotion").value="illustrated";
 await a.context.otRun("auto");
 assert.deepEqual(a.paths(),[paths.script,paths.voice]);
 assert.equal(a.calls[0][1].style,"illustrated");
 assert.equal(a.calls[0][1].topic,"Why does a paper boat float?");
 assert.deepEqual(a.motions,["illustrated"]);
 assert.equal(a.el("otResult").hidden,false);
}
{
 const a=harness({url:"",limit:true});
 a.el("otTopic").value="why fries soggy?";
 a.el("otMotion").value="cutaway";
 a.el("otLanguage").value="en";
 await a.context.otRun("auto");
 assert.deepEqual(a.paths(),[paths.voice]);
 assert.match(a.calls[0][1].segments.join(" "),/moisture can move back/i);
 assert.equal(a.specs[0].mechanism,"fries");
 assert.equal(a.specs[0].captionCues[1].text,a.calls[0][1].segments[1]);
 assert.ok(a.specs[0].captionCues[1].start>=a.specs[0].sceneStarts[1]);
 assert.ok(a.specs[0].sceneStarts[2]-a.specs[0].sceneStarts[1]>4.5);
 assert.equal(a.context.vgCaptionAt(a.specs[0],a.specs[0].captionCues[2].start+.03,""),a.calls[0][1].segments[2]);
 assert.deepEqual(a.motions,["cutaway"]);
 assert.equal(a.el("otResult").hidden,false);
}
{
 const a=harness({url:""});
 a.el("otTopic").value="why fries soggy?";
 a.el("otLanguage").value="en";
 a.el("otRenderer").value="toolkit";
 a.el("otConsent").checked=false;
 a.el("yrLink").value="https://youtube.com/shorts/Zjto8CIJ62o";
 await a.context.otRun("auto");
 assert.equal(a.renders(),0,"Toolkit path must not use browser canvas encoding");
 assert.deepEqual(a.engineCalls.map(v=>v[0]),["/api/toolkit","/api/toolkit/create","/api/toolkit/render/0123456789abcdef01234567","/api/files/outputs/office-toolkit-0123456789abcdef01234567.mp4"]);
 const body=a.engineCalls[1][1].body;
 assert.equal(body.topic,"why fries soggy?");
 assert.equal(body.language,"en");
 assert.deepEqual(a.paths(),[],"Toolkit mode must not call hosted script, voice or reference endpoints");
 assert.match(a.el("otStatus").textContent,/Toolkit MP4/);
 assert.match(a.el("otDownload").download,/\.mp4$/);
}
console.log("PASS: both buttons, reload and changed-topic reuse, quota fallback, link isolation, narration and downloadable result.");
