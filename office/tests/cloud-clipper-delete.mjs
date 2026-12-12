import assert from "node:assert/strict";
import {createHmac,webcrypto} from "node:crypto";
import worker from "../dist/server/index.js";
const origin="https://office.test", owner="office-owner";
const key=Buffer.alloc(32,39), iv=Buffer.alloc(12,12);
const aes=await webcrypto.subtle.importKey("raw",key,"AES-GCM",false,["encrypt"]);
const aad=Buffer.from("cloud-clip:"+owner);
const ciphertext=Buffer.from(await webcrypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad},aes,Buffer.from("fixture-token")));
const prefix="office-job-"+createHmac("sha256",key).update(aad).digest("hex").slice(0,16);
const tag=prefix+"a".repeat(16), keep=prefix+"b".repeat(16);
const env={CLOUD_CLIP_KEY:key.toString("hex"),DB:{prepare(){return {bind(){return {first:async()=>({ciphertext:ciphertext.toString("hex"),iv:iv.toString("hex")})}}}}}};
const job={tag_name:tag,id:1,name:"Office clip job",body:"",assets:[{name:"clips.json"},{name:"clip-1.mp4"},{name:"clip-hd-1.mp4"}]};
const keepJob={...job,tag_name:keep,id:2};
let runs=[{display_title:tag,status:"completed",conclusion:"success"}], privateRepo=true, deleted=false, deletes=[];
globalThis.fetch=async (url,opts)=>{
    const path=new URL(url).pathname;
    assert.equal(new URL(url).origin,"https://api.github.com");
    if (opts.method==="DELETE") {
        deletes.push(path);
        assert.match(path,/\/releases\/1$/,"Delete this release only, never a workflow, tag, or different release");
        deleted=true; return new Response(null,{status:204});
    }
    if(path.endsWith("/office-cloud-jobs"))return Response.json({private:privateRepo});
    if(path.endsWith("/runs"))return Response.json({workflow_runs:runs});
    if(path.endsWith("/releases/tags/"+tag))return Response.json(job);
    if(path.endsWith("/releases"))return Response.json(deleted?[keepJob]:[job,keepJob]);
    throw new Error("Unexpected call "+path);
};
async function remove(useTag=tag,{confirmation=useTag,authOrigin=origin,user=owner}={}) {
    const headers={origin:authOrigin,"X-Office-Confirm-Delete":confirmation};
    if(user)headers["oai-authenticated-user-id"]=user;
    return worker.fetch(new Request(origin+"/api/cloud-clips/jobs/"+useTag,{method:"DELETE",headers}),env);
}
const list=()=>worker.fetch(new Request(origin+"/api/cloud-clips/jobs",{headers:{"oai-authenticated-user-id":owner}}),env).then(r=>r.json());
assert.equal((await remove(tag,{user:null})).status,401);
assert.equal((await remove(tag,{authOrigin:"https://other.test"})).status,403);
assert.equal((await remove(tag,{confirmation:keep})).status,400);
assert.equal((await remove("office-job-"+"a".repeat(32))).status,404);
privateRepo=false;
assert.equal((await remove()).status,409);
privateRepo=true;
runs.push({display_title:tag+"-hd-1",status:"in_progress"});
assert.equal((await remove()).status,409);
assert.equal((await list()).jobs.find(x=>x.tag===tag).canDelete,false);
runs.pop();
runs[0].status="in_progress";
assert.equal((await remove()).status,409);
runs[0].status="completed";
assert.equal(deletes.length,0);
assert.equal((await list()).jobs.find(x=>x.tag===tag).canDelete,true);
const result=await remove();
assert.equal(result.status,200);
assert.deepEqual(await result.json(),{deleted:true,tag});
assert.equal(deletes.length,1);
assert.deepEqual((await list()).jobs.map(x=>x.tag),[keep]);
console.log("PASS: confirmed owner-scoped deletion, active jobs and HD exports blocked, untouched sibling group.");
