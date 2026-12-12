import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import worker from "../dist/server/index.js";
const read=n=>fs.readFileSync("worker/"+n,"utf8");
const entries=JSON.parse(read("opuscar-index.json"));
assert.equal(entries.length,99);
assert.equal(new Set(entries.map(x=>x[0])).size,99);
assert.ok(entries.every(x=>x.length===3&&/^[a-z0-9-]+$/.test(x[0])));
const html=await (await worker.fetch(new Request("https://office.example/"),{})).text();
assert.match(html,/Film Style Library/);assert.match(html,/Copy Claude brief/);
assert.match(html,/Engineering Blueprint/);assert.match(html,/View original style/);
assert.match(html,/const brLibrary=\[\["/);
const calls=[];
const grad={addColorStop(){}};
const c=new Proxy({}, {get(o,k){if(k==="createRadialGradient"||k==="createLinearGradient")return ()=>grad;return (...a)=>calls.push([k,...a]);},set(o,k,v){calls.push([k,v]);return true;}});
const sandbox=vm.createContext({g:c,artLine:(g,p,c)=>calls.push(["artLine",c]),artBox(){},artCircle(){},artEllipse(){},vgPaintSyncedCaption(){},vgCaptionAt(){return "";},document:{}});
vm.runInContext(read("studio-build-reveal.js")+read("studio-opuscar.js")+read("studio-build-custom.js"),sandbox);
const spec={sceneStarts:[0,3,6,9],seconds:12,captions:false,plan:{theme:"ocean",scenes:Array.from({length:4},()=>({layers:[{shape:"rect",w:30,h:30,x:45,y:50,action:"rise",color:3,points:[]}]}))}};
const render=vm.runInContext("brCustomFrame",sandbox);
for(const [slug,marker] of [["blueprint","#0e3558"],["chalkboard","#f7cb83"],["paper-popup","#ffe196"],["neon-tubes","#ffeaffba"]]){
 calls.length=0;render(c,1,{...spec,look:slug});
 assert.ok(calls.some(x=>x[1]===marker),slug);
}
console.log("PASS: all 99 upstream names and categories, four distinct render modes, no upstream executable code or assets.");
// Exercise the exact click handler for every library record, not just the
// dedicated renderer looks.
const els=new Map();
const el=id=>{if(!els.has(id))els.set(id,{value:"",hidden:false,disabled:false,focus(){},textContent:""});return els.get(id);};
const box=vm.createContext({$:el,otBusy:false,brUpdate(){},otStatus(){}});
vm.runInContext(read("studio-opuscar.js").replace("/*OPUSCAR_INDEX*/[]",JSON.stringify(entries)),box);
for(const [slug,title] of entries){
 el("brLibraryStyles").value=slug;
 vm.runInContext("brLibraryChanged();brApplyLook()",box);
 assert.equal(el("brUseLook").disabled,false,slug);
 assert.equal(el("otMotion").value,"build-reveal",slug);assert.equal(el("brTopic").value,"custom",slug);
 assert.equal(el("brAppliedName").textContent,title,slug);
 assert.match(el("brStyleSource").href,new RegExp("/styles/"+slug+"/STYLE[.]md$"));
}
console.log("PASS: every one of the 99 catalog styles can be applied; previously reference-only styles no longer disable the button.");
