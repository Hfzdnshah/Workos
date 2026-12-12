import assert from "node:assert/strict";
import worker from "../dist/server/index.js";
const realFetch = globalThis.fetch;
const site = "https://office.test";
const folder = "https://drive.google.com/drive/folders/FolderExample_abcdefghijk";
const drive = "https://drive.google.com";
const video = drive+"/file/d/FileExample_abcdefghijk/view";
const subfolder = drive+"/drive/folders/SubfolderExample_abcdefghijk";
let requests = 0, mode = "ok";
const row = (href,name)=>`<a href="${href}"><div class="flip-entry-list-icon"></div><div class="flip-entry-title">${name}</div></a>`;
globalThis.fetch = async (target,opts)=>{
    requests++;
    assert.equal(new URL(target).origin, drive);
    assert.equal(new URL(target).pathname, "/embeddedfolderview");
    assert.equal(opts.redirect,"manual");
    assert.deepEqual(opts.headers,{Accept:"text/html"});
    if (mode === "login") return new Response("",{status:302,headers:{Location:"https://accounts.google.com/"}});
    if (mode === "invalid") return new Response("<html>Try again</html>",{headers:{"content-type":"text/html"}});
    return new Response('<div id="flip-contents">'+row(video,"A &amp; B.mp4")+row(video,"duplicate.mp4")+
        row(subfolder+"?resourcekey=key123","Subfolder &#128640;")+
        row("https://evil.test/file/d/FileExample_abcdefghijk/view","blocked.mp4")+
        row(drive+"/file/d/DocumentExample_abcdef/view","hidden.pdf")+'</div>',{headers:{"content-type":"text/html"}});
};
function browse(link=folder,{origin=site,authenticated=true}={}){
    const headers={origin};
    if(authenticated) headers["oai-authenticated-user-id"]="fixture";
    return worker.fetch(new Request(site+"/api/cloud-clips/drive-folder",{method:"POST",headers,body:link}),{DB:{}});
}
assert.equal((await browse(folder,{authenticated:false})).status,401);
assert.equal((await browse(folder,{origin:"https://other.test"})).status,403);
assert.equal((await browse("https://drive.google.com.other.test/drive/folders/FolderExample_abcdefghijk")).status,400);
assert.equal((await browse("x".repeat(1001))).status,413);
assert.equal(requests,0);
const response=await browse(folder+"?resourcekey=abc123");
assert.equal(response.status,200);
assert.equal(response.headers.get("cache-control"),"no-store");
assert.deepEqual(await response.json(),{entries:[
    {kind:"video",name:"A & B.mp4",url:video},
    {kind:"folder",name:"Subfolder 🚀",url:subfolder+"?resourcekey=key123"}
],truncated:false});
mode="login";
assert.equal((await browse()).status,403);
mode="invalid";
assert.equal((await browse()).status,502);
if(process.env.SMOKE_DRIVE_FOLDER){
    globalThis.fetch=realFetch;
    const result=await browse(process.env.SMOKE_DRIVE_FOLDER);
    const value=await result.json();
    assert.equal(result.status,200,JSON.stringify(value));
    console.log("Live Drive listing:",value.entries.length,"entries;",value.entries.filter(e=>e.kind==="video").length,"MP4s");
    if(process.env.SMOKE_REQUIRE_MP4)assert.ok(value.entries.some(e=>e.kind==="video"));
}
console.log("PASS: signed-in, same-origin, restricted Drive folder reader; no job dispatched.");
