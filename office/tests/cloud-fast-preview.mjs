import assert from "node:assert/strict";
import {webcrypto,createHmac} from "node:crypto";
import worker from "../dist/server/index.js";
const user="fast-preview-owner", secret=Buffer.alloc(32,9), iv=Buffer.alloc(12,8);
const key=await webcrypto.subtle.importKey("raw",secret,"AES-GCM",false,["encrypt"]);
const aad=Buffer.from("cloud-clip:"+user);
const bytes=Buffer.from(await webcrypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad},key,Buffer.from("fixture-token")));
const tag="office-job-"+createHmac("sha256",secret).update(aad).digest("hex").slice(0,16)+"1".repeat(16);
const env={CLOUD_CLIP_KEY:secret.toString("hex"),DB:{prepare:()=>({bind:()=>({first:async()=>({ciphertext:bytes.toString("hex"),iv:iv.toString("hex")})})})}};
const origin="https://office.test";
const asset=(name,id=1)=>({name,id});
const release={id:50,tag_name:tag,body:"Preset: story_hook\nQuality: preview",assets:[asset("clip-1.mp4"),asset("preview-plan.json"),asset("clips.json")]};
const dispatched=[];
let runs=[], releaseWrites=[];
globalThis.fetch=async (url,opts)=>{
  const path=new URL(url).pathname;
  if(path.endsWith("/office-cloud-jobs"))return Response.json({private:true});
  if(path.endsWith("/runs"))return Response.json({workflow_runs:runs});
  if(path.endsWith("/releases/tags/"+tag))return Response.json(release);
  if(path.endsWith("/releases")&&opts.method==="POST"){releaseWrites.push(JSON.parse(opts.body)); return Response.json({id:50});}
  if(path.endsWith("/releases"))return Response.json([release]);
  if(path.endsWith("/dispatches")){dispatched.push(JSON.parse(opts.body));return new Response(null,{status:204});}
  if(path.endsWith("/assets/9"))return new Response("hd-fixture",{headers:{"content-type":"video/mp4"}});
  throw new Error(path);
};
function call(path,method="GET",authOrigin=origin){
  return worker.fetch(new Request(origin+"/api/cloud-clips"+path,{method,headers:{origin:authOrigin,"oai-authenticated-user-id":user}}),env);
}
const preview=await call("/jobs?quality=preview&language=ms&style=story_hook&drive="+encodeURIComponent("https://drive.google.com/file/d/ExampleVideo000000/view"),"POST");
assert.equal(preview.status,202);
assert.equal(dispatched[0].inputs.preview,true);
assert.match(releaseWrites[0].body,/Quality: preview/);
const exportPath="/jobs/"+tag+"/hd/1";
assert.equal((await call(exportPath,"POST","https://not-office.test")).status,403);
assert.equal((await call("/jobs/office-job-"+"1".repeat(32)+"/hd/1","POST")).status,404);
assert.equal((await call("/jobs/"+tag+"/hd/2","POST")).status,409);
assert.equal((await call(exportPath,"POST")).status,202);
assert.deepEqual(dispatched[1].inputs,{tag,language:"ms",export_clip:"1"});
runs=[{display_title:tag+"-hd-1",status:"in_progress"}];
assert.equal((await call(exportPath,"POST")).status,202);
assert.equal(dispatched.length,2,"No duplicate active export");
const list=await (await call("/jobs")).json();
assert.equal(list.jobs[0].exports["1"],"pending");
release.assets.push(asset("clip-hd-1.mp4",9));
const ready=await (await call("/jobs")).json();
assert.deepEqual(ready.jobs[0].clips,["clip-1.mp4"]);
assert.equal(ready.jobs[0].exports["1"],"ready");
const rendered=await call("/jobs/"+tag+"/clip-hd-1.mp4?download=1");
assert.equal(rendered.status,200);
assert.equal(await rendered.text(),"hd-fixture");
assert.equal(dispatched.length,2);
console.log("PASS: opt-in 720p, private single-clip export, pending/ready states, and 1080p download.");
