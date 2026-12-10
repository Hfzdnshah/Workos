import fs from "node:fs";import vm from "node:vm";import assert from "node:assert/strict";
const html=fs.readFileSync("worker/office.html","utf8");
assert.match(html,/id="nav-video"/);assert.match(html,/id="panel-video"/);
const script=html.split("<script>")[1].split("</script>")[0];
const els=new Map(),el=id=>{if(!els.has(id))els.set(id,{value:"",innerHTML:"",textContent:"",hidden:false,addEventListener(){},classList:{add(){},remove(){}},reset(){},showModal(){this.open=true},close(){}});return els.get(id)};
const cache=new Map();const sb={document:{getElementById:el},localStorage:{getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v)},URL,console,crypto:globalThis.crypto,TextEncoder,Date,setTimeout:()=>0,clearTimeout:()=>{},fetch:async()=>({ok:true,json:async()=>({data:{tasks:[],workflows:[],projects:[],log:[],context:""},version:1})})};vm.createContext(sb);vm.runInContext(script,sb);
const run=x=>vm.runInContext(x,sb);el("videoTitle").value="One *idea*";el("videoSteps").value="A\nB\nC\nD\nE\nF";el("videoCta").value="Follow";el("videoBg").value="#15123a";
assert.equal(run("videoSpec().steps.length"),5);assert.equal(run("videoTiming(videoSpec()).duration"),13.2);
let drawn=0;el("videoCanvas").getContext=()=>({fillRect(){drawn++},beginPath(){},arc(){},fill(){},roundRect(){},fillText(){},measureText(s){return{width:s.length*30}}});const before=run("JSON.stringify(state)");run('switchTab("video")');assert.equal(el("panel-video").hidden,false);assert.ok(drawn>0);run("videoDraft()");assert.equal(el("wfType").value,"video");assert.equal(run("draftStages.length"),4);assert.equal(run("JSON.stringify(state)"),before);console.log("PASS: video tab, spec boundary, timing, canvas preview, editable workflow draft, unchanged queue");
