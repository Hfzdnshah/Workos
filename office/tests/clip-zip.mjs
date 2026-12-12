import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {writeClipZip} from "../worker/clip-zip.mjs";
import worker from "../dist/server/index.js";

const directory = fs.mkdtempSync(path.join(os.tmpdir(),"office-test-zip-"));
try{
    const a=Buffer.from("fixture first mp4"),b=Buffer.alloc(70000,13);
    const names=["job-a-clip-1.mp4","job-b-clip-3-1080p.mp4"];
    const parts=[],progress=[];
    await writeClipZip([a,b].map((buf,i)=>({name:names[i],open:async()=>new Blob([buf]).stream()})),
        bytes=>parts.push(bytes),(n,total)=>progress.push([n,total]));
    const zip=path.join(directory,"test.zip");
    fs.writeFileSync(zip,Buffer.concat(parts));
    execFileSync("unzip",["-t",zip]);
    assert.equal(String(execFileSync("unzip",["-Z1",zip])).trim().split("\n").join(","),names.join(","));
    assert.deepEqual(execFileSync("unzip",["-p",zip,names[0]]),a);
    assert.deepEqual(execFileSync("unzip",["-p",zip,names[1]]),b);
    assert.deepEqual(progress,[[1,2],[2,2]]);
    await assert.rejects(writeClipZip([{name:"../unsafe.mp4"}],()=>{}),/Invalid/);
    await assert.rejects(writeClipZip([{name:"clip.mp4",open:()=>new Blob().stream()}],()=>{}),/Empty/);
    const module=await worker.fetch(new Request("https://office.test/clip-tools/clip-zip.mjs"),{});
    assert.equal(module.status,200);
    assert.match(await module.text(),/function writeClipZip/);
    const html=await (await worker.fetch(new Request("https://office.test"),{})).text();
    assert.match(html,/<html lang="en"/);
    assert.match(html,/Download selected \(ZIP\)/);
    assert.match(html,/Projects &amp; Files/);
    assert.match(html,/Prepare posting kit/);
    assert.match(html,/>Malay<\/option>/,"English UI retains Malay caption and writing choices");
    console.log("PASS: valid ZIP with exactly the selected files, hosted module, and English shell.");
}finally{fs.rmSync(directory,{force:true,recursive:true});}
