import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const ctx=vm.createContext({fcMotionStarts:(seconds,count)=>[0,...Array.from({length:count},(_,i)=>Math.round(3+i*(seconds-7)/count)),seconds-4]});
vm.runInContext(fs.readFileSync("worker/studio-art.js","utf8"),ctx);
assert.equal(ctx.artKind("Surface tension and soap",0),"lab");
assert.equal(ctx.artKind("Planet orbits",0),"space");
assert.equal(ctx.artKind("Kucing oyen",0),"person");
const frame=(t,kind,captions)=>{
 const log=[];
 const g=new Proxy({}, {get:(o,k)=>k in o?o[k]:k==="measureText"?text=>({width:text.length*36}):(...args)=>log.push([k,o.fillStyle,...args])});
 ctx.artDraw(g,t,{title:"Surface tension",cta:"Try it",steps:["Add soap"],seconds:30,art:[kind],captions});
 return log;
};
const a=frame(0,"lab",false),b=frame(1.3,"lab",false),c=frame(1.3,"space",false);
assert.ok(a.some(r=>r[0]==="roundRect"));assert.notDeepEqual(a,b);assert.notDeepEqual(b,c);
assert.ok(frame(1,"lab",true).some(r=>r[0]==="fillText"&&r[2]==="Surface tension"));
assert.ok(!b.some(r=>r[0]==="fillText"&&r[2]==="Surface tension"));
console.log("PASS: subject-based moving illustrations, manual scene override and optional captions.");
