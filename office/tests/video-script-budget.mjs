import assert from "node:assert/strict";
import fs from "node:fs";
import {DatabaseSync} from "node:sqlite";
import worker from "../dist/server/index.js";
const db=new DatabaseSync(":memory:");
db.exec(fs.readFileSync("drizzle/0004_faceless_idea_budget.sql","utf8"));
db.exec(fs.readFileSync("drizzle/0007_faceless_video_script_budget.sql","utf8"));
const env={GEMINI_API_KEY:"fixture",DB:{prepare:s=>({bind:(...a)=>({first:async()=>db.prepare(s).get(...a)})})}};
let providerCalls=0;
globalThis.fetch=async()=>{providerCalls++;return Response.json({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify({
 hooks:["Why?","Watch this","Can you tell?"],titles:["A test","Another test","Third test"],
 beats:[{label:"Start",visual:"A moving figure",voice:"Look at the figure."},{label:"End",visual:"The figure turns",voice:"Now it turns."}],closing:"Try it."
})}]}}]});};
const site="https://office.test";
const cost=(endpoint,extra={})=>worker.fetch(new Request(site+"/api/faceless/"+endpoint,{
 method:"POST",headers:{origin:site,"Content-Type":"application/json","oai-authenticated-user-id":"owner"},
 body:JSON.stringify({topic:"why fries soggy?",language:"en",seconds:30,format:"story",style:"depth",...extra})}),env);
let now=Date.UTC(2026,11,12,9);Date.now=()=>now;
db.prepare("INSERT INTO faceless_idea_budget(user_id,utc_day,attempts,last_ms) VALUES(?,?,5,?)").run("owner","2026-12-12",now-13000);
assert.equal((await cost("production")).status,200);
assert.equal((await cost("video-script")).status,400);
for(let i=0;i<3;i++){
 const created=await cost("video-script",{consent:true,style:"stick"});assert.equal(created.status,200);
 if(i===0){
  const r=await cost("video-script",{consent:true});assert.equal(r.status,429);
  const d=await r.json();assert.equal(d.code,"office_video_script_limit");assert.equal(d.retryAt,new Date(now+12000).toISOString());
 }
 now+=12001;
}
const fourth=await cost("video-script",{consent:true});
assert.equal(fourth.status,200);
assert.equal(providerCalls,5);
console.log("PASS: production succeeds after five old attempts and Video Generation succeeds after three on the same day.");
