import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import work from "../dist/server/index.js";
const source=fs.readFileSync("worker/engine-ui.js","utf8");
const a=source.indexOf("function ckLatestReadyBatch"),b=source.indexOf("function ckUpdateBatchControls",a);
const newSet=[{key:"latest",quality:"1080p"}], oldSet=[{key:"older",quality:"720p"}];
let sent;
const selected=new Map([["older",oldSet[0]]]);
const context=vm.createContext({ckAvailable:new Map([["latest",newSet],["older",oldSet]]),ckSelection:selected,ckZipBusy:false,ckDownloadSelection:(...args)=>{sent=args;}});
vm.runInContext(source.slice(a,b),context);
context.ckDownloadLatestBatch();
assert.equal(sent[0],newSet);assert.equal(sent[1],"office-latest-batch");
assert.deepEqual([...selected.keys()],["older"]);
context.ckZipBusy=true;sent=null;context.ckDownloadLatestBatch();assert.equal(sent,null);
for(const path of ["/","/clipper/"]){const r=await work.fetch(new Request("https://office.test"+path),{});assert.match(await r.text(),/id="ckLatestBatchDownload"/);}
console.log("PASS: latest ready batch only; preserves manual selection; desktop and iPhone.");
