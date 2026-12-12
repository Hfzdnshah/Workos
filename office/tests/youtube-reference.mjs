import fs from "node:fs";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import worker from "../dist/server/index.js";
const db=new DatabaseSync(":memory:");
db.exec(fs.readFileSync("drizzle/0006_faceless_reference_budget.sql","utf8"));
const env={GEMINI_API_KEY:"mock-key",DB:{prepare(s){return {bind(...v){return {first:async()=>db.prepare(s).get(...v)}}}}}};
const received=[];
globalThis.fetch=async(url,o)=>{
 assert.equal(url,"https://generativelanguage.googleapis.com/v1beta/interactions");
 assert.equal(o.headers["x-goog-api-key"],"mock-key");
 const b=JSON.parse(o.body);assert.equal(b.store,false);assert.equal(b.input[0].type,"video");
 assert.equal(b.input[0].processing.fps,1);assert.equal(b.input[0].processing.end_offset,"45s");received.push(b.input[0].uri);
 return Response.json({steps:[{type:"model_output",content:[{type:"text",text:JSON.stringify({readable:true,seconds:18,summary:"The example has brisk cuts.",originalDirection:"Build new assets.",cues:[
  {at:5,kind:"Cut",observation:"Hard cut",adaptation:"Change to a wide shot."},
  {at:18,kind:"Text",observation:"outside",adaptation:"discard"}
 ]})}]}]});
};
const call=(url,consent=true,origin="https://office.test",user="owner")=>worker.fetch(new Request("https://office.test/api/faceless/youtube-reference",{
 method:"POST",headers:{origin,...(user?{"oai-authenticated-user-id":user}:{})},body:JSON.stringify({url,consent})
}),env);
assert.equal((await call("https://www.youtube.com.evil.com/shorts/b_OFkLg_V94")).status,400);
assert.equal((await call("https://youtube.com/shorts/b_OFkLg_V94",false)).status,400);
assert.equal((await call("https://youtube.com/shorts/b_OFkLg_V94",true,"https://other.example")).status,403);
assert.equal((await call("https://youtube.com/shorts/b_OFkLg_V94",true,"https://office.test",null)).status,401);
let now=Date.UTC(2026,11,12),original=Date.now;Date.now=()=>now;
try{
 for(const id of ["b_OFkLg_V94","g2NWf7CVy3U","2cK8l5Yg5w8"]){
  const r=await call("https://www.youtube.com/shorts/"+id+"?si=anything");
  assert.equal(r.status,200);const result=await r.json();assert.equal(result.id,id);assert.equal(result.cues.length,1);
  if(id==="b_OFkLg_V94"){
   const blocked=await call("https://youtube.com/shorts/"+id);
   assert.equal(blocked.status,429);
   assert.equal((await blocked.json()).retryAt,new Date(now+20000).toISOString());
  }
  now+=21000;
 }
 const fourth=await call("https://youtube.com/shorts/b_OFkLg_V94");
 assert.equal(fourth.status,200);
}finally{Date.now=original;db.close();}
assert.deepEqual(received,["b_OFkLg_V94","g2NWf7CVy3U","2cK8l5Yg5w8","b_OFkLg_V94"].map(id=>"https://www.youtube.com/watch?v="+id));
console.log("PASS: all three sample links, canonical URL, consent, provider request shape, response validation and separate cooldown, no daily cap.");
