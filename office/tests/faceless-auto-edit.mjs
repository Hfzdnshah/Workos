import fs from "node:fs";import vm from "node:vm";import assert from "node:assert/strict";
const calls=[],stages={};let last=0;
const field={value:"crop"};
const info={has_video:true,has_audio:true,duration:82,width:1920,height:1080};
const cues=[{start:30,end:32,text:"A complete sentence starts in the middle of the source"},{start:33,end:38,text:"The next sentence continues the explanation"}];
const render={output:"output/auto-edit.mp4",notes:{audio:"Audio retained"}};
const ctx=vm.createContext({EN:{ok:true},FormData,Blob,Response,$:id=>field,
 enApi:async (path,options)=>{
  calls.push({path,options});
  if(path==="/api/files/upload"){assert.ok(options.body.get("file") instanceof Blob);return {name:"original.mp4"};}
  if(path==="/api/jobs"){return {id:String(++last)};}
  if(path==="/api/files/outputs/auto-edit.mp4")return new Response("test export");
  return {status:"completed",result:[null,info,{segments:cues},render][Number(path.split("/").at(-1))]};
 }});
vm.runInContext(fs.readFileSync("worker/studio-auto-edit.js","utf8"),ctx);
ctx.aeSet=(stage,state)=>stages[stage]=state;
const out=await ctx.aeLocalEdit(new Blob(["source"]),30,"ms",[]);
const jobs=calls.filter(x=>x.path==="/api/jobs").map(x=>x.options.body);
assert.deepEqual(jobs.map(j=>j.type),["probe","transcribe","render"]);
const p=jobs[2].params;assert.ok(p.start>0);assert.equal(p.end-p.start,30);
assert.equal(p.format,"portrait");assert.equal(p.reframe,"face");
assert.ok(p.captions&&p.remove_silence&&p.audio_enhance);
assert.equal(out.expectedAudio,true);assert.equal(await out.blob.text(),"test export");
assert.equal(stages.Transcribe,"done");
assert.match(fs.readFileSync("worker/studio-ui.html","utf8"),/Run full AI edit/);
console.log("PASS: one-click source upload, speech recognition, automatic cut, render, and download through the local engine contract.");
