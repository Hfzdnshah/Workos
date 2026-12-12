import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
import worker from "../dist/server/index.js";
const user="owner-fixture";
const key=Buffer.alloc(32,9),iv=Buffer.alloc(12,8);
const aes=await webcrypto.subtle.importKey("raw",key,"AES-GCM",false,["encrypt"]);
const ciphertext=Buffer.from(await webcrypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:Buffer.from("cloud-clip:"+user)},aes,Buffer.from("synthetic-token")));
const env={CLOUD_CLIP_KEY:key.toString("hex"),DB:{prepare(){return {bind(){return {first:async()=>({ciphertext:ciphertext.toString("hex"),iv:iv.toString("hex")})}}}}}};
const track=[];
let blockDispatch=false;
let requestedPreset="gaming", requestedLanguage="ms", requestedCount, requestedCamera;
let uploaded=0;
globalThis.FixedLengthStream=class {
    constructor(size){
        let bytes=0;
        const stream=new TransformStream({
            transform(chunk,controller){bytes+=chunk.byteLength; controller.enqueue(chunk);},
            flush(){assert.equal(bytes,size);}
        });
        this.readable=stream.readable;
        this.writable=stream.writable;
    }
};
globalThis.fetch=async (url,opts)=>{
    const pathname=new URL(url).pathname;
    if (new URL(url).hostname==="uploads.github.com"){
        assert.equal(opts.body instanceof ReadableStream,true);
        assert.equal(opts.headers["Content-Length"],String(55*1024*1024));
        for await (const chunk of opts.body) uploaded+=chunk.byteLength;
        return Response.json({id:3},{status:201});
    }
    const body=opts.body ? JSON.parse(opts.body) : null;
    track.push([pathname,opts.method||"GET",body]);
    if(pathname.endsWith("/dispatches")){
        assert.equal(body.inputs.style,requestedPreset);
        assert.equal(body.inputs.language,requestedLanguage);
        assert.equal(body.inputs.clip_count,requestedCount);
        assert.equal(body.inputs.camera,requestedCamera);
        assert.equal(typeof body.inputs.clip_seconds,"string");
        assert.equal(body.inputs.clip_seconds,"30");
        assert.equal(body.inputs.duration,undefined);
        if(blockDispatch) return Response.json({message:"input error, synthetic-token"}, {status:422});
        return new Response(null,{status:204});
    }
    if(opts.method==="PATCH")return Response.json({id:2});
    if(pathname.endsWith("/releases"))return Response.json({id:2});
    if(pathname.endsWith("/office-cloud-jobs"))return Response.json({private:true});
    throw new Error("Unexpected URL");
};
const origin="https://office.test";
function submit(source,seconds="30"){
    const query=new URLSearchParams({language:"ms",style:"gaming",duration:seconds,...source});
    return worker.fetch(new Request(origin+"/api/cloud-clips/jobs?"+query,{method:"POST",headers:{origin,"oai-authenticated-user-id":user}}),env);
}
assert.equal((await submit({youtube:"https://youtu.be/Fixture0001"})).status,422);
assert.equal(track.length,0,"YouTube rejection does not create a release or consume Actions");
const source={drive:"https://drive.google.com/file/d/ExampleDriveId_ForTests_12345/view"};
assert.equal((await submit(source,"61")).status,400);
assert.equal(track.length,0,"Invalid duration does not dispatch");
assert.equal((await submit(source)).status,202);
assert.equal(track.filter(([path])=>path.endsWith("/dispatches")).length,1);
let remain=55;
const bytes=new Uint8Array(1024*1024);
const data=new ReadableStream({pull(controller){
    if (remain-- > 0) controller.enqueue(bytes);
    else controller.close();
}});
const local=await worker.fetch(new Request(origin+"/api/cloud-clips/jobs?language=ms&style=gaming&duration=30&ext=mp4",{
    method:"POST",headers:{origin,"oai-authenticated-user-id":user,"content-length":String(55*1024*1024)},body:data,duplex:"half"
}),env);
assert.equal(local.status,202);
assert.equal(uploaded,55*1024*1024);
requestedPreset="open_world_facecam";
requestedLanguage="en";
assert.equal((await submit({...source,style:requestedPreset,language:requestedLanguage})).status,202);
requestedPreset="story_hook";
requestedLanguage="en";
requestedCount="10";
requestedCamera="none";
const beforeCount=track.length;
assert.equal((await submit({...source,count:"11"})).status,400);
assert.equal((await submit({...source,camera:"unknown"})).status,400);
assert.equal(track.length,beforeCount);
assert.equal((await submit({...source,style:requestedPreset,language:requestedLanguage,count:requestedCount,camera:requestedCamera})).status,202);
assert.match(track.findLast(([path])=>path.endsWith("/releases"))[2].body,/Requested clips: 10/);
requestedCount=undefined;
requestedCamera=undefined;
requestedPreset="gaming";
requestedLanguage="ms";
blockDispatch=true;
const failure=await submit(source);
assert.equal(failure.status,422);
assert.doesNotMatch(await failure.text(),/synthetic-token/);
assert.equal(track.at(-1)[1],"PATCH");
console.log("PASS: safe YouTube fallback, validated text duration, one dispatch, safe 422 handling.");
