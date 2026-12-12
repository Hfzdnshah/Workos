import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";

const script = fs.readFileSync("worker/engine-ui.js","utf8");
const montage = script.slice(script.indexOf("function mtRows"),script.indexOf("async function mtScan"));
assert.ok(!montage.includes("job.error"),"Gameplay Montage must render without a cloud job");
assert.match(script.slice(script.indexOf("function ckCloudRow"),script.indexOf("async function ckCloudRefresh")),/job\.error/);

function element() {
    return {
        hidden:false,children:[],append(...children){this.children.push(...children);},
        insertBefore(child,reference){this.children.splice(reference?this.children.indexOf(reference):this.children.length,0,child);},
        attrs:{},events:{},dataset:{},
        setAttribute(k,v){this.attrs[k]=v;if(k==="data-ck-key")this.dataset.ckKey=v;if(k==="data-ck-group-select")this.dataset.ckGroupSelect=v;},
        removeAttribute(){},addEventListener(k,v){this.events[k]=v;},
        querySelectorAll(selector){return this.children.flatMap(c=>[...(((selector==="input[data-ck-key]"&&c.dataset?.ckKey)||(selector==="button[data-ck-group-select]"&&c.dataset?.ckGroupSelect))?[c]:[]),...(c.querySelectorAll?.(selector)||[])]);},
        replaceChildren(){this.children=[]; this.value="";},
        add(option){this.children.push(option);},className:"",textContent:""
    };
}
const fields = new Map();
const get = id => {
    if (!fields.has(id)) fields.set(id,element());
    return fields.get(id);
};
let jobs = [
    {tag:"ready",created:"2026-12-11",status:"ready",clips:["clip-1.mp4","clip-2.mp4"]},
    {tag:"blocked",created:"2026-12-11",status:"failure",clips:[],error:"YouTube verification required"},
    {tag:"running",created:"2026-12-11",status:"in_progress",run:1234,clips:[],stage:"Transcribing and rendering"},
    {tag:"second",created:"2026-12-10",status:"ready",clips:["clip-1.mp4"]}
];
let timer;
const context = vm.createContext({
    $:get,AbortController,Option:class {constructor(text,value){this.text=text;this.value=value;}},activeTab:"clipper",
    fetch:async path=>({ok:true,json:async()=>path.endsWith("/connection")?{connected:true}:{jobs}}),
    document:{createElement:element,addEventListener(){},hidden:false},
    clearTimeout(){},setTimeout(fn){timer=fn;},
    actionButton:(label,click)=>({...element(),textContent:label,click})
});
vm.runInContext(script.slice(script.indexOf("async function ckCloudFetch")),context);
await vm.runInContext("ckCloudRefresh()",context);
const ready = get("ckCloudJobs").children[0];
assert.equal(get("ckCloudJobs").children[1].children[1].children[0].textContent,"YouTube verification required");
assert.equal(get("ckCloudJobs").children[2].children[1].children[0].textContent,"Transcribing and rendering");
assert.equal(typeof timer,"function");
await vm.runInContext("ckCloudRefresh()",context);
assert.equal(get("ckCloudJobs").children[0],ready,"Polling should preserve a displayed video");
const head = ready.children[0];
const clipGroup = ready.children[1];
const toggle = head.children[1].children[1];
const choice = clipGroup.children[1].children[0].children[0];
choice.checked=true;
choice.events.change();
assert.equal(get("ckSelectionCount").textContent,"1 selected");
assert.match(get("ckSelectionList").children[0].children[0].textContent,/Clip 1 · MP4/);
toggle.click();
assert.equal(clipGroup.hidden,true);
assert.equal(get("ckSelectionCount").textContent,"1 selected");
assert.equal(get("ckCloudJobs").children[2].children[0].children[1].children[0].href,
    "https://github.com/Hfzdnshah/office-cloud-jobs/actions/runs/1234");
context.ckClearSelection();
assert.equal(choice.checked,false);
toggle.click();
assert.equal(clipGroup.hidden,false);
const groupSelect=clipGroup.children[0].children[0];
groupSelect.click();
assert.equal(choice.checked,true);
assert.equal(get("ckSelectionCount").textContent,"2 selected");
assert.equal(groupSelect.textContent,"Deselect all (2)");
context.ckSelectAllResults();
assert.equal(get("ckSelectionCount").textContent,"3 selected");
assert.equal(get("ckSelectAllResults").textContent,"Deselect all results (3)");
groupSelect.click();
assert.equal(get("ckSelectionCount").textContent,"1 selected","Only this group was deselected");
toggle.click();
context.ckSelectAllResults();
assert.equal(get("ckSelectionCount").textContent,"3 selected","Collapsed groups are still selectable");
assert.equal(ready.attrs["data-collapsed"],"true");
context.ckClearSelection();
console.log("PASS: cloud errors, active stage, polling, and preserved preview.");

const api = fs.readFileSync("worker/cloud-clips.mjs","utf8");
const sourceContext = vm.createContext({URL,TextEncoder});
vm.runInContext(api.slice(0,api.indexOf("async function ckCloudApi")),sourceContext);
const id = "ExampleDriveId_ForTests_12345";
assert.equal(sourceContext.ckDriveId("https://drive.google.com/file/d/"+id+"/view?usp=sharing"),id);
for (const blocked of [
    "https://drive.google.com.evil.test/file/d/"+id+"/view",
    "https://user@drive.google.com/file/d/"+id+"/view",
    "https://drive.google.com/drive/folders/"+id,
    "http://drive.google.com/file/d/"+id+"/view",
]) assert.equal(sourceContext.ckDriveId(blocked),"");
assert.match(api,/clip-\(\?:\[1-9\]\|10\)/);

context.URL = URL;
context.URLSearchParams = URLSearchParams;
let request;
context.fetch = async (path,opts) => {
    if (opts?.method === "POST") request = [path,opts];
    return {ok:true,json:async()=>path.endsWith("/connection")?{connected:false}:{jobs:[]}};
};
get("ckLanguage").value = "ms";
const form = {
    elements:{youtube:{value:"https://drive.google.com/file/d/"+id+"/view?usp=sharing"},file:{files:[]},authorized:{checked:true},style:{value:"gaming"}},
    querySelector(){return {disabled:false}},reset(){}
};
await context.ckCloudSubmit(form);
const sent = new URL(request[0],"https://office.example");
assert.equal(sent.searchParams.get("style"),"gaming");
assert.equal(sent.searchParams.get("drive").includes(id),true);
assert.equal(sent.searchParams.has("youtube"),false);
assert.equal(request[1].body,undefined);
console.log("PASS: Cloud Clipper sends the Gaming preset and correctly routes a Drive-only job.");

form.elements.duration = {value:"30"};
request = null;
form.elements.youtube.value = "https://youtu.be/Fixture0001";
await context.ckCloudSubmit(form);
assert.equal(request,null,"A YouTube link must not dispatch a doomed cloud job");
assert.match(get("ckCloudStatus").textContent,/No job submitted/);
form.elements.youtube.value = "https://drive.google.com/file/d/"+id+"/view";
await context.ckCloudSubmit(form);
const fresh = new URL(request[0],"https://office.example");
assert.equal(fresh.searchParams.get("duration"),"30");
assert.equal(fresh.searchParams.get("drive"),form.elements.youtube.value);
assert.equal(get("ckCloudResults").hidden,false);
assert.equal(get("ckCloudShow").textContent,"Hide results");

request = null;
form.elements.duration.value = "61";
await context.ckCloudSubmit(form);
assert.equal(request,null);
let focused = false;
form.elements.youtube.focus = ()=>{focused = true;};
form.reset = ()=>{form.elements.youtube.value="";form.elements.duration.value="";};
context.ckCloudReset(form);
assert.equal(form.elements.duration.value,"");
assert.equal(focused,true);
assert.equal(get("ckCloudResults").hidden,false,"Reset must not hide or clear existing results");
console.log("PASS: custom length, no-job YouTube fallback, results, and non-destructive reset.");


const folder = "https://drive.google.com/drive/folders/"+id;
const selectedVideo = "https://drive.google.com/file/d/A_real_fixture_video_1234/view";
let listing;
form.elements.duration.value = "20";
form.elements.youtube.value = folder;
request = null;
const priorFetch = context.fetch;
context.fetch = async (path, opts) => {
    if (path.endsWith("/drive-folder")) {
        listing = opts;
        return {ok:true,json:async()=>({entries:[{kind:"video",name:"<b>Test</b>.mp4",url:selectedVideo}]})};
    }
    return priorFetch(path,opts);
};
await context.ckCloudSubmit(form);
assert.equal(request,null,"A folder itself must never dispatch");
await context.ckDriveBrowseFolder(form);
assert.equal(listing.body,folder);
assert.equal(get("ckDrivePickLabel").hidden,false);
assert.equal(get("ckDrivePick").children[1].text,"<b>Test</b>.mp4");
assert.equal(form.elements.authorized.checked,false);
await context.ckCloudSubmit(form);
assert.equal(request,null,"Require an explicit video selection");
get("ckDrivePick").value = selectedVideo;
form.elements.authorized.checked = true;
await context.ckCloudSubmit(form);
assert.equal(new URL(request[0],"https://office.example").searchParams.get("drive"),selectedVideo);
assert.equal(get("ckDrivePanel").hidden,true);
console.log("PASS: browsing doesn't create a job; only the chosen video is sent.");
form.elements.youtube.value = selectedVideo;
form.elements.count = {value:"10"};
form.elements.style.value = "creator_duo";
form.elements.camera = {value:"top_right"};
context.ckClipStyle(form);
assert.equal(get("ckClipCam").disabled,false);
await context.ckCloudSubmit(form);
const configured = new URL(request[0],"https://office.example");
assert.equal(configured.searchParams.get("style"),"creator_duo");
assert.equal(configured.searchParams.get("count"),"10");
assert.equal(configured.searchParams.get("camera"),"top_right");
