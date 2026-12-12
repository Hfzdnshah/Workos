import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import worker from "../dist/server/index.js";

let uses=0;
const inputs={topic:"An umbrella that remembers",audience:"Students",facts:"",language:"en",seconds:45,format:"story",style:"sketch"};
const sample={hooks:["The umbrella knew my name","Would you open it?","It was not raining"],titles:["The umbrella","A rainy mystery","The last bus"],
 beats:[{label:"Find the umbrella",voice:"It sat alone beside the bus stop.",visual:"A paper umbrella on a desk."},{label:"A small turn",voice:"The tag showed her name.",visual:"Reveal a handwritten label."}],
 closing:"What would you do?"};
const env={GEMINI_API_KEY:"fixture",DB:{prepare(q){assert.match(q,/faceless_idea_budget/);return {bind(){return {first:async()=>({attempts:1})}}}}}};
globalThis.fetch=async(url,opts)=>{
 uses++;
 const body=JSON.parse(opts.body);
 assert.match(String(url),/^https:\/\/generativelanguage\.googleapis\.com\//);
 assert.match(body.contents[0].parts[0].text,/first 3 seconds/);
 assert.match(body.contents[0].parts[0].text,/An umbrella that remembers/);
 assert.equal(body.generationConfig.responseJsonSchema.properties.hooks.maxItems,3);
 return Response.json({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify(sample)}]}}]});
};
const url="https://office.test";
const call=(body,origin=url,user="owner")=>worker.fetch(new Request(url+"/api/faceless/production",{method:"POST",body:JSON.stringify(body),
 headers:{origin,"content-type":"application/json","oai-authenticated-user-id":user}}),env);
assert.equal((await call(inputs,"https://elsewhere.test")).status,403);
assert.equal((await call({...inputs,privateDraft:"do not send"})).status,400);
assert.equal(uses,0);
const response=await call(inputs);
assert.equal(response.status,200);
const {pack}=await response.json();
assert.deepEqual(pack.hooks,sample.hooks);
assert.equal(pack.style,"sketch");
assert.equal(uses,1);

const elements=new Map();
const e=()=>({value:"",checked:false,textContent:"",children:[],replaceChildren(){this.children=[]},append(...v){this.children.push(...v)},
 addEventListener(){},focus(){}});
const $=id=>elements.get(id)||elements.set(id,e()).get(id);
let copied="",tab="";
const ctx=vm.createContext({$,document:{createElement:e},videoRecording:false,copy:v=>{copied=v;},fcShowStage:t=>{tab=t;}});
vm.runInContext(fs.readFileSync("worker/studio-ui.js","utf8"),ctx);
vm.runInContext("fcPack="+JSON.stringify(pack)+";fcRenderPack();",ctx);
$("fcPackHook").value=sample.hooks[1];$("fcPackTitle").value=sample.titles[2];
ctx.fcCopyPack(false);
assert.match(copied,/0–3s \| Hook/);
assert.match(copied,/41–45s \| Closing/);
assert.match(copied,/STYLE: Sketchbook/);
ctx.fcCopyPack(true);
assert.match(copied,/^Would you open it\?/);
$("fcTopic").value="Existing draft";
ctx.fcPackPreview();
assert.equal(tab,"Video");
assert.equal($("videoMotion").value,"sketch");
assert.equal($("videoMotionLength").value,"45");
assert.equal($("fcTopic").value,"Existing draft");
const backgrounds=[];
for(const motion of ["sketch","kinetic","editorial","launch"]){
 const recorded=[];
 const g={fillRect(){recorded.push(this.fillStyle);},strokeRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},fillText(){},measureText(){return {width:300};}};
 ctx.fcDrawMotion(g,1,{motion,seconds:45,title:"Example",steps:["Scene one"],cta:"Close"});
 backgrounds.push(recorded[0]);
}
assert.equal(new Set(backgrounds).size,4,"Motion presets actually draw distinct palettes");
console.log("PASS: bounded production request, hook/title choices and timing, four distinct motion renders, original draft unchanged.");

const launchFrames=[];
for(const t of [0,.8,5]){
  const draw=[];
  const g={fillRect(){},fillText(text,x,y){draw.push({text,y,alpha:this.globalAlpha});},measureText(v){return {width:v.length*47};}};
  ctx.fcDrawMotion(g,t,{motion:"launch",seconds:45,title:"One opening for the whole story",steps:["Quiet content"],cta:"Close"});
  launchFrames.push(draw);
}
assert.ok(launchFrames[0][1].alpha < launchFrames[1][1].alpha);
assert.ok(launchFrames[0][1].y > launchFrames[1][1].y);
assert.equal(launchFrames[2][1].alpha,1);
