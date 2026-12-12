import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {DatabaseSync} from "node:sqlite";
import worker from "../dist/server/index.js";
const db=new DatabaseSync(":memory:");
db.exec(fs.readFileSync("drizzle/0007_faceless_video_script_budget.sql","utf8"));
const env={GEMINI_API_KEY:"fixture",DB:{prepare:s=>({bind:(...a)=>({first:async()=>db.prepare(s).get(...a)})})}};
const good={title:"How an umbrella opens",theme:"ocean",scenes:Array.from({length:4},(_,i)=>({
 voice:["Watch bees fly inside the hive.","Workers seal honey in some cells.","The queen lays eggs in the brood comb.","A worker dances to signal a flower patch."][i],
 layers:Array.from({length:10},(_,j)=>({shape:"rect",x:40+i*2,y:35+j,w:28,h:18,color:j%7,action:"rise",points:[]}))
}))};
const toCompact=p=>({...p,scenes:p.scenes.map(({voice,layers,label})=>({voice,...(label?{label}:{}),art:layers.map(l=>[l.shape,l.x,l.y,l.w,l.h,l.color,l.action].join(",")+(l.points.length?"|"+l.points.map(x=>x.join(":")).join(";"):""))}))});
good.scenes[0].label="Hive Cells";
good.scenes[0].layers[0]={shape:"polygon",x:50,y:49,w:54,h:43,color:2,action:"pulse",points:[[-40,25],[0,-45],[40,25]]};
let reply=good,wire=null,providerError=null,count=0,now=Date.UTC(2026,11,12,9);
Date.now=()=>now;
globalThis.fetch=async(u,o)=>{
 count++;assert.match(u,/^https:\/\/generativelanguage.googleapis.com\//);
 const body=JSON.parse(o.body);
 if(body.generationConfig.responseJsonSchema||body.generationConfig.responseMimeType)
  return Response.json({error:{status:"INVALID_ARGUMENT",message:"fixture rejects schema generation"}},{status:400});
 assert.match(body.contents[0].parts[0].text,/Show how a bee colony works inside its hive/);
 if(providerError)return Response.json({error:providerError},{status:400});
 return Response.json({candidates:[{finishReason:"STOP",content:{parts:[{text:wire??("```json\n"+JSON.stringify(toCompact(reply))+"\n```")}]}}]});
};
function call(user,consent,origin="https://office.test",reference){
 return worker.fetch(new Request("https://office.test/api/faceless/build-reveal",{method:"POST",headers:{origin,"Content-Type":"application/json",...(user?{"oai-authenticated-user-id":user}:{})},body:JSON.stringify({prompt:"Show how a bee colony works inside its hive, including beeswax cells, honey, the queen, larvae and waggle dancing",language:"en",consent,...(reference?{reference}:{})})}),env);
}
assert.equal((await call(null,true)).status,401);
assert.equal((await call("owner",true,"https://other.test")).status,403);
assert.equal((await call("owner",false)).status,400);
assert.equal((await call("owner",true,undefined,"not-real")).status,400);
assert.equal(count,0);
const ok=await call("owner",true,undefined,"paper-lantern");assert.equal(ok.status,200);assert.deepEqual((await ok.json()).plan,good);
assert.equal((await call("owner",true)).status,429);assert.equal(count,1);
now+=12001;
reply=structuredClone(good);reply.scenes[0].layers[0].shape="svg";
assert.equal((await call("owner",true)).status,200); // skip a bad shape, keep that scene
now+=12001;
for(const s of reply.scenes)s.layers=[];
assert.equal((await call("owner",true)).status,502);
now+=12001;
const compact=toCompact(good);
compact.scenes[1].art[0]="hexagon,50,49,24,30,amber,static";
compact.scenes[1].art=compact.scenes[1].art.map(s=>s.replace(/,rise$/,",static"));
wire='Here is the plan: '+JSON.stringify(compact).slice(0,-3);
const repaired=await call("owner",true);assert.equal(repaired.status,200);
const fixed=(await repaired.json()).plan;assert.equal(fixed.scenes.length,3);
assert.equal(fixed.scenes[1].layers[0].points.length,6);
assert.ok(fixed.scenes[1].layers.some(x=>x.action==="pulse"));
wire=null;

reply=good;
for(let i=0;i<4;i++){
 now+=12001;
 assert.equal((await call("owner",true)).status,200);
}
now+=12001;
providerError={message:"Raw provider details never surfaced",status:"INVALID_ARGUMENT",details:[{reason:"API_KEY_INVALID"}]};
const denied=await call("owner",true);assert.equal(denied.status,502);
const err=await denied.json();assert.equal(err.code,"key_invalid");assert.doesNotMatch(err.error,/Raw provider details/);
const ids={brPrompt:{value:"Show an automatic watch movement and the oscillating balance wheel."},otLanguage:{value:"en"},brVoice:{value:"windows"},brLook:{value:""},brConsent:{checked:false}};
let offline=null;
const ctx=vm.createContext({$:id=>ids[id],brRun:(preset)=>{offline=preset;}});
vm.runInContext(fs.readFileSync("worker/studio-watch-cutaway.js","utf8"),ctx);
vm.runInContext(fs.readFileSync("worker/studio-build-custom.js","utf8"),ctx);
assert.equal(vm.runInContext("brGoodDuration(7158292.9,15)",ctx),false);
assert.equal(vm.runInContext("brGoodDuration(15.08,15)",ctx),true);
await vm.runInContext("brCustomRun()",ctx);
assert.equal(offline,"watch");
console.log("PASS: watch prompt bypasses Gemini with consent off; separate cooldown no daily cap; consent, same-origin, quota, validated geometry, no executable assets, impossible-duration rejection.");
