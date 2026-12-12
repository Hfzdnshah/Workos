import assert from "node:assert/strict";
import worker from "../dist/server/index.js";
for(const k of ["fries","zipper"]) for(let i=0;i<4;i++){
 const r=await worker.fetch(new Request("https://office.test/office-voice/"+k+"-"+i+".mp3"),{});
 assert.equal(r.status,200); assert.equal(r.headers.get("content-type"),"audio/mpeg");
 assert.ok((await r.arrayBuffer()).byteLength>3000);
}
assert.equal((await worker.fetch(new Request("https://office.test/office-voice/unknown.mp3"),{})).status,404);
console.log("PASS: eight fixed spoken audio assets, no arbitrary file reads.");
