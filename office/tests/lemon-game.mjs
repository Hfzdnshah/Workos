import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
import worker from "../dist/server/index.js";
const page=await worker.fetch(new Request("https://office.test/cut-challenge/"),{});
assert.equal(page.status,200);
const file=await worker.fetch(new Request("https://office.test/cut-challenge/download"),{});
assert.match(file.headers.get("content-disposition"),/^attachment/);
const html=await page.text();assert.equal(html,fs.readFileSync("worker/lemon-game.html","utf8"));
const cv=new Proxy({}, {get:()=>()=>{}});
const map=new Map(),el=id=>{if(!map.has(id))map.set(id,{getContext:()=>cv,replaceChildren(){},setAttribute(){},addEventListener(){}});return map.get(id);};
const mem=new Map(),context=vm.createContext({document:{getElementById:el,createElement:()=>({}),addEventListener(){}},
 localStorage:{getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)},location:{protocol:"https:"},matchMedia:()=>({matches:false}),
 requestAnimationFrame:()=>1,cancelAnimationFrame:()=>{},performance:{now:()=>0}});
vm.runInContext(html.split("<script>")[1].split("</script>")[0],context);
const run=s=>vm.runInContext(s,context);
run("begin(0);pause();");assert.equal(el("action").textContent,"Resume round");
run("begin(0);for(let r=0;r<3;r++){for(let j=0;j<10;j++){cut(s.start+[1800,1440,1120][r]*target()/2);}if(r<2)begin(0);}");
assert.equal(el("action").textContent,"Play again");
const state=JSON.parse(mem.get("office-lemon-slice-v1"));
assert.equal(state.cuts,30);assert.equal(state.scores[0].hits,30);assert.ok(state.scores[0].score>=3000);
assert.equal(el("break").hidden,true);
console.log("PASS: playable HTML, 3 rounds, pause, scoring and saved leaderboard.");
