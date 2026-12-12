import assert from "node:assert/strict";
import {createHmac,webcrypto} from "node:crypto";
import worker from "../dist/server/index.js";

const user = "owner-fixture";
const rawKey = Buffer.alloc(32,7);
const aad = Buffer.from("cloud-clip:"+user);
const iv = Buffer.alloc(12,8);
const key = await webcrypto.subtle.importKey("raw",rawKey,"AES-GCM",false,["encrypt"]);
const ciphertext = Buffer.from(await webcrypto.subtle.encrypt(
    {name:"AES-GCM",iv,additionalData:aad},key,Buffer.from("mock-token")));
const db = {prepare(sql) {
    assert.match(sql,/^SELECT/,"No writes or runner dispatches while serving media");
    return {bind(id) { return {first:async()=>id===user?{
        ciphertext:ciphertext.toString("hex"),iv:iv.toString("hex")
    }:null}; }};
}};
const env = {CLOUD_CLIP_KEY:rawKey.toString("hex"),DB:db};
const prefix = createHmac("sha256",rawKey).update(aad).digest("hex").slice(0,16);
const tag = "office-job-"+prefix+"1234567890abcdef";
const base = "https://private-office.example/api/cloud-clips/jobs/";
const mp4 = new Uint8Array([0,0,0,24,102,116,121,112]);
let mode,fetches;
globalThis.fetch = async (url,options) => {
    const u = new URL(url);
    fetches.push(u.host);
    assert.equal(options.redirect,"manual","Use compatible manual redirect handling");
    const headers = new Headers(options.headers);
    if (u.host==="api.github.com") {
        assert.equal(headers.get("Authorization"),"Bearer mock-token");
        if (u.pathname.endsWith("/tags/"+tag)) return Response.json({assets:[{id:123,name:"clip-1.mp4"}]});
        assert.ok(u.pathname.endsWith("/releases/assets/123"));
        assert.equal(headers.get("Accept"),"application/octet-stream");
        if (mode==="direct") return new Response(mp4,{headers:{"Content-Type":"video/mp4"}});
        if (mode==="metadata") return Response.json({name:"clip-1.mp4"});
        if (mode==="unsafe") return new Response(null,{status:302,headers:{Location:"https://bad.example/file"}});
        return new Response(null,{status:302,headers:{Location:"https://release-assets.githubusercontent.com/file?opaque=fixture"}});
    }
    assert.equal(headers.get("Authorization"),null,"Never forward the GitHub token to the CDN");
    if (u.host==="release-assets.githubusercontent.com") {
        if (mode==="unsafe-secondary") return new Response(null,{status:307,headers:{Location:"https://release-assets.githubusercontent.com.bad.example/file"}});
        if (mode==="loop") return new Response(null,{status:307,headers:{Location:"/file?opaque=fixture"}});
        return new Response(null,{status:307,headers:{Location:"https://objects.githubusercontent.com/file?opaque=fixture"}});
    }
    assert.equal(u.host,"objects.githubusercontent.com");
    if (mode==="bad-range") return new Response(null,{status:416,headers:{"Content-Range":"bytes */8"}});
    const range = headers.get("Range");
    if (range) assert.equal(range,"bytes=0-7");
    return new Response(mp4,{status:range?206:200,headers:{
        "Content-Type":"application/octet-stream","Content-Length":"8","Accept-Ranges":"bytes",
        ...(range?{"Content-Range":"bytes 0-7/8"}:{})
    }});
};
const get = (query="",headers={},id=user,job=tag) => worker.fetch(new Request(base+job+"/clip-1.mp4"+query,{
    headers:{...headers,...(id?{"oai-authenticated-user-id":id}:{})}
}),env);

mode="redirect"; fetches=[];
let r=await get("",{Range:"bytes=0-7"});
assert.equal(r.status,206);
assert.equal(r.headers.get("Content-Type"),"video/mp4");
assert.equal(r.headers.get("Content-Range"),"bytes 0-7/8");
assert.equal(r.headers.get("Accept-Ranges"),"bytes");
assert.equal(r.headers.get("Content-Length"),"8");
assert.equal(r.headers.get("Cache-Control"),"private, no-store");
assert.equal(r.headers.get("Location"),null);
assert.deepEqual(new Uint8Array(await r.arrayBuffer()),mp4);

r=await get("?download=1");
assert.equal(r.status,200);
assert.equal(r.headers.get("Content-Disposition"),'attachment; filename="clip-1.mp4"');
assert.deepEqual(new Uint8Array(await r.arrayBuffer()),mp4);

mode="direct"; r=await get(); assert.equal(r.status,200);
mode="bad-range"; r=await get("",{Range:"bytes=999-"}); assert.equal(r.status,416);
assert.equal(r.headers.get("Content-Range"),"bytes */8");

for (const test of ["metadata","unsafe","unsafe-secondary","loop"]) {
    mode=test; fetches=[]; r=await get(); assert.equal(r.status,502);
    assert.ok(fetches.length<=5);
    assert.ok(fetches.every(host=>["api.github.com","release-assets.githubusercontent.com"].includes(host)));
    assert.doesNotMatch(await r.text(),/mock-token|opaque|bad.example/);
}
fetches=[];
assert.equal((await get("",{},null)).status,401);
assert.equal((await get("",{},"someone-else")).status,409);
assert.equal((await get("",{},user,"office-job-"+"e".repeat(32))).status,404);
assert.equal(fetches.length,0);
console.log("PASS: deployed Worker entry point streams MP4 preview and export, preserves access checks, and blocks unsafe redirects.");
