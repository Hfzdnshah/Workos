import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import vm from "node:vm";
import worker from "../dist/server/index.js";
// MOCKED engine: every engine response below comes from a fixture HTTP server in this file.
// The real local engine (127.0.0.1:8766) and a real browser are NOT exercised.
const html=await (await worker.fetch(new Request("https://office.test/"),{})).text();
for(const id of ["leMake","leCheck","leCancel","leStatus"])assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
assert.match(html,/Make with Local Engine/);assert.match(html,/Check local result/);assert.match(html,/function leExecute\(/);
assert.ok(html.indexOf('id="leMake"')>html.indexOf('id="panel-video-generation"'));
assert.equal(html.indexOf('127.0.0.1:8766')>0,true);

const state={};
function reset(over={}){Object.assign(state,{health:{ok:true,speech:true,ffmpeg:true},posts:[],cancels:0,polls:0,id:"job1234abcd",script:["running","completed"],postStatus:202,postBody:null,fileHits:0},over);}
const server=http.createServer((req,res)=>{
 const send=(c,b,t="application/json")=>{res.writeHead(c,{"Content-Type":t,"Access-Control-Allow-Origin":"*"});res.end(typeof b==="string"||Buffer.isBuffer(b)?b:JSON.stringify(b));};
 let body="";req.on("data",d=>body+=d);req.on("end",()=>{
  if(req.url==="/api/health")return send(200,state.health);
  if(req.method==="POST"&&req.url==="/api/jobs"){state.posts.push(JSON.parse(body));return send(state.postStatus,state.postBody||{id:state.id});}
  if(req.method==="POST"&&req.url.endsWith("/cancel")){state.cancels++;return send(200,{ok:true});}
  if(req.url.endsWith("/file")){state.fileHits++;return send(200,Buffer.from("MOCK-MP4"),"video/mp4");}
  if(req.url.startsWith("/api/jobs/")){
   const step=state.script[Math.min(state.polls++,state.script.length-1)];
   if(typeof step==="string")return send(200,{status:step,stage:step==="running"?"Rendering scene 2 of 4":"done"});
   return send(200,step);
  }
  send(404,{});
 });
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const port=server.address().port;

const status=[],saved=[],store=new Map(),probe={video:true,audio:true,w:1080,h:1920,duration:18.2};
const els=id=>({value:"",checked:false,hidden:false,disabled:false,textContent:""});
const dom={};const $=id=>dom[id]??=els(id);
const ctx=vm.createContext({$,fetch,Blob,URL,setTimeout,clearTimeout,Date,console,
 otStatus:m=>status.push(m),otLocks:()=>{},otSaveResult:(...a)=>saved.push(a),aeProbe:async()=>({...probe}),
 sessionStorage:{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)}});
vm.runInContext("var otBusy=false,yrBusy=false,videoRecording=false,aeBusy=false;",ctx);
vm.runInContext(fs.readFileSync("worker/studio-local-engine.js","utf8"),ctx);
const run=c=>vm.runInContext(c,ctx);
const layer=(shape,action,w=30,h=20)=>({shape,x:50,y:50,w,h,color:1,action,points:shape==="polygon"?[[0,-40],[40,30],[-40,30]]:[]});
const office={title:"How an umbrella opens",theme:"ocean",scenes:[
 {voice:"A closed umbrella is a tight bundle of ribs.",label:"Closed Ribs",layers:[layer("rect","rise"),layer("ellipse","still"),layer("polygon","pulse")]},
 {voice:"The runner slides up the shaft.",label:"Runner",layers:[layer("rect","slide"),layer("rect","still"),layer("ellipse","still")]},
 {voice:"Ribs push the canopy outward.",layers:[layer("polygon","orbit"),layer("rect","tilt"),layer("ellipse","drop")]}
]};
function setup(over,{keepStore=false}={}){reset(over);status.length=0;saved.length=0;if(!keepStore)store.clear();Object.assign(probe,{video:true,audio:true,w:1080,h:1920});
 run(`leCfg.base="http://127.0.0.1:${port}";leCfg.pollMs=5;leCfg.timeoutMs=4000;leJob=null;leSubmitting=false;leCancelled=false;otBusy=false;`);}
const contract=()=>run("leToContractPlan")(office);
const exec=()=>run("leExecute")(contract(),"How an umbrella opens");
const last=()=>status.at(-1);

// 0. contract conversion
{const p=contract();assert.equal(p.title,office.title);assert.equal(p.scenes.length,3);
 for(const s of p.scenes){assert.ok(s.subject&&s.action&&s.line);assert.ok(["push_in","pull_out","pan","orbit","static"].includes(s.camera));
  assert.ok(s.assets.length>=1&&s.assets.every(a=>a.name&&a.motion));}
 assert.equal(p.scenes[0].subject,"Closed Ribs");assert.equal(p.scenes[2].subject,office.title);
 assert.equal(run("leToContractPlan")(office,"turntable").scenes[1].camera,"orbit");
 assert.equal(run("leValidContract")({title:"x",scenes:[]}),false);}

// 1. success
setup();await exec();
assert.equal(state.posts.length,1);assert.equal(state.fileHits,1);assert.equal(saved.length,1);
assert.equal(saved[0][1],"office-local-engine-job1234abcd.mp4");assert.equal(saved[0][2].w,1080);
assert.ok(status.some(m=>/Rendering scene 2 of 4/.test(m)),"progress text shown");
assert.equal(store.size,0,"job record cleared after saving");

// 2. engine down (nothing listening)
setup();run('leCfg.base="http://127.0.0.1:1"');await exec();
assert.match(last(),/not running/);assert.equal(saved.length,0);assert.equal(state.posts.length,0);

// 3. invalid_plan (job failure and HTTP 400 at submit)
setup({script:[{status:"failed",stage:"validate",error_type:"invalid_plan",message:"scene 2 empty"}]});await exec();
assert.match(last(),/invalid plan/i);assert.equal(saved.length,0);assert.equal(store.size,0);
setup({postStatus:400,postBody:{error_type:"invalid_plan",message:"bad"}});await exec();
assert.match(last(),/invalid plan/i);assert.equal(state.posts.length,1);assert.equal(store.size,0);

// 4. speech_unavailable (job failure, and health preflight blocks submit)
setup({script:[{status:"failed",stage:"speech",error_type:"speech_unavailable",message:"no voice"}]});await exec();
assert.match(last(),/speech voice/i);assert.equal(saved.length,0);
setup({health:{ok:true,speech:false,ffmpeg:true}});await exec();
assert.match(last(),/speech voice/i);assert.equal(state.posts.length,0);

// 5. encode_failed
setup({script:[{status:"failed",stage:"encode",error_type:"encode_failed",message:"ffmpeg exit 1"}]});await exec();
assert.match(last(),/encode/i);assert.doesNotMatch(last(),/not running|invalid plan/i);assert.equal(saved.length,0);

// 5b. bad media is not saved
setup();probe.w=720;await exec();
assert.match(last(),/media check/);assert.equal(saved.length,0);

// 6. duplicate-submit protection: concurrent press, and re-press with a stored job
setup({script:["running","running","running","completed"]});
await Promise.all([exec(),exec()]);
assert.equal(state.posts.length,1,"concurrent presses submit once");assert.equal(saved.length,1);
setup({script:["running"]});run("leCfg.timeoutMs=120");await exec();       // times out, record kept
assert.equal(state.posts.length,1);assert.equal(store.size,1);
state.script=["completed"];state.polls=0;run("leCfg.timeoutMs=4000");await exec(); // same plan again
assert.equal(state.posts.length,1,"same plan resumes stored job, no second POST");assert.equal(saved.length,1);

// 7. timeout -> Check local result, never resubmit
setup({script:["running"]});run("leCfg.timeoutMs=120");await exec();
assert.match(last(),/Check local result/);assert.match(last(),/do not submit again/);assert.equal(saved.length,0);
assert.equal(state.posts.length,1);assert.equal(store.size,1);
state.script=["completed"];state.polls=0;run("leCfg.timeoutMs=4000");
await run("leCheck")();
assert.equal(saved.length,1);assert.equal(state.posts.length,1,"check never resubmits");assert.equal(store.size,0);
await run("leCheck")();assert.match(last(),/No local engine job/);

// 8. cancel
setup({script:["running"]});
const p=exec();await new Promise(r=>setTimeout(r,60));
assert.equal(dom.leCancel.disabled,false,"cancel enabled while running");
await run("leCancel")();await p;
assert.equal(state.cancels,1);assert.equal(saved.length,0);assert.equal(store.size,0);assert.equal(dom.leCancel.disabled,true);

server.close();
console.log("PASS: MOCKED engine route: success, engine down, invalid_plan, speech_unavailable, encode_failed, duplicate-submit protection, timeout->check result, cancel (real engine/UI not exercised).");
