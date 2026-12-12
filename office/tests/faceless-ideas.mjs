import assert from "node:assert/strict";
import fs from "node:fs";
import {DatabaseSync} from "node:sqlite";
import worker from "../dist/server/index.js";
const sql = new DatabaseSync(":memory:");
sql.exec(fs.readFileSync("drizzle/0004_faceless_idea_budget.sql","utf8"));
const env={GEMINI_API_KEY:"fixture-only",DB:{prepare(s){return {bind(...v){return {first:async()=>sql.prepare(s).get(...v)};}};}}};
let attempts=0, expectedLanguage="casual Malaysian Malay";
const ideas=["rank","explain","story"].map((format,i)=>({title:"Fresh concept "+i,hook:"Test hook "+i,format,seconds:"30",scenes:["First beat","Second beat"],closing:"Save it"}));
globalThis.fetch=async (url,opts)=>{
 assert.match(String(url),/^https:\/\/generativelanguage\.googleapis\.com\//);
 assert.equal(opts.headers["x-goog-api-key"],"fixture-only");
 const body=JSON.parse(opts.body);
 assert.equal(body.generationConfig.responseMimeType,"application/json");
 assert.equal(body.generationConfig.responseJsonSchema.minItems,3);
 assert.ok(body.contents[0].parts[0].text.includes(expectedLanguage));
 assert.doesNotMatch(opts.body,/fixture-only|test-user-secret-draft/);
 attempts++;
 return Response.json({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify(ideas)}]}}]});
};
const base="https://office.test";
const call=({origin=base,user="owner",method="POST",language="ms",body}={})=>{
 const headers={origin};if(user)headers["oai-authenticated-user-id"]=user;
 return worker.fetch(new Request(base+"/api/faceless/ideas?language="+language,{headers,method,body,...(body instanceof ReadableStream?{duplex:"half"}:{})}),env);
};
assert.equal((await call({user:null})).status,401);
assert.equal((await call({origin:"https://not-office.test"})).status,403);
assert.equal((await call({method:"GET"})).status,405);
assert.equal((await call({language:"jp"})).status,400);
assert.equal((await call({body:"test-user-secret-draft"})).status,400);
assert.equal(attempts,0);
const stream=(...chunks)=>new ReadableStream({start(controller){
 for(const chunk of chunks)controller.enqueue(new TextEncoder().encode(chunk));
 controller.close();
}});
let now=Date.UTC(2026,11,12,12), dateNow=Date.now;
Date.now=()=>now;
try {
 // Hosted POSTs can have Content-Length 0 but still expose a stream.
 expectedLanguage="plain English";
 const first=await call({language:"en",body:stream("")});
 assert.equal(first.status,200);
 assert.deepEqual((await first.json()).ideas,ideas);
 expectedLanguage="casual Malaysian Malay";
 assert.equal((await call({body:stream("", "test-user-secret-draft")})).status,400);
 assert.equal((await call()).status,429);
 assert.equal(attempts,1);
 for(let i=0;i<4;i++){now+=12001;assert.equal((await call()).status,200);}
 now+=12001;assert.equal((await call()).status,200);
 assert.equal(attempts,6);
 now+=12001;assert.equal((await call({body:""})).status,200);
 assert.equal(attempts,7);
} finally { Date.now=dateNow; sql.close(); }
console.log("PASS: three real schema-validated idea choices from one mocked Gemini call; auth, no draft disclosure, short cooldown and seven successes on one UTC date.");
