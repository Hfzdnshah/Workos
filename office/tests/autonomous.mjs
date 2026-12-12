import fs from 'node:fs';import assert from 'node:assert/strict';
const worker=await import('data:text/javascript;base64,'+fs.readFileSync('dist/server/index.js').toString('base64'));
let rows=new Map();
const db={prepare(sql){return{bind(...a){return{first:async()=>rows.get(a[0])||null,run:async()=>{if(sql.startsWith('UPDATE')){let [data,version,updated_at,user,old]=a;let r=rows.get(user);if(!r||r.version!==old)return {meta:{changes:0}};rows.set(user,{data_json:data,version,updated_at});return {meta:{changes:1}}}let [user,data,version,updated_at]=a;if(rows.has(user))return {meta:{changes:0}};rows.set(user,{data_json:data,version,updated_at});return {meta:{changes:1}}}}}}}};
const env={DB:db};
let seq=0;async function rpc(method,params,user="owner"){let req=new Request("https://example.test/mcp",{method:"POST",headers:{"content-type":"application/json",...(user?{"oai-authenticated-user-id":user}:{})},body:JSON.stringify({jsonrpc:"2.0",id:++seq,method,params})});let res=await worker.default.fetch(req,env);return (await res.json()).result;}
async function call(name,args={},user="owner"){let r=await rpc("tools/call",{name,arguments:args},user);return {data:JSON.parse(r.content[0].text),isError:r.isError}}
const data={tasks:[{id:"a",title:"Plan",project:"Test",agent:"chatgpt",status:"Backlog",brief:"Draft a plan",result:""},{id:"b",title:"Research",project:"Test",agent:"gemini",status:"Backlog",brief:"Find facts",result:""},{id:"c",title:"QA",project:"Test",agent:"github",status:"Backlog",brief:"Review code",result:""}],context:"Context",log:[],projects:[],workflows:[{id:"w",title:"Test mission",project:"Test",brief:"Deliver",auto:false,created:new Date().toISOString(),steps:[{taskId:"a",dependsOn:[]},{taskId:"b",dependsOn:[]},{taskId:"c",dependsOn:["a","b"]}]}]};
rows.set("owner",{data_json:JSON.stringify(data),version:1,updated_at:new Date().toISOString()});
const discover=await rpc("server/discover",{},"");assert.deepEqual(discover.supportedVersions,["2026-07-28"]);assert.equal((await rpc("tools/list",{},"")).tools.length,7);
assert.equal((await call("get_office_status",{},"")).isError,true);
assert.equal((await call("get_office_status",{},"other")).data.status,"empty");
assert.equal((await call("claim_next_task")).data.status,"idle");
data.workflows[0].auto=true;rows.get("owner").data_json=JSON.stringify(data);
assert.equal((await call("get_office_status")).data.ready,1);
const c=await call("claim_next_task");assert.equal(c.data.status,"claimed");assert.equal(c.data.task_id,"a");
assert.equal((await call("claim_next_task")).data.status,"idle");
assert.equal((await call("submit_task_result",{task_id:"a",lease_id:"bad",result:"Fake"})).isError,true);
assert.equal((await call("submit_task_result",{task_id:"a",lease_id:c.data.lease_id,result:"Plan drafted and evidence recorded."})).data.stage_status,"Review");
let current=JSON.parse(rows.get("owner").data_json);assert.equal(current.tasks[0].status,"Review");
assert.equal((await call("claim_next_task")).data.status,"idle");current.tasks[0].status="Done";current.tasks[1].status="Done";current.tasks[1].result="Approved research";rows.get("owner").data_json=JSON.stringify(current);
const qa=await call("claim_next_task",{agent:"github"});assert.equal(qa.data.task_id,"c");assert.equal(qa.data.approved_outputs.length,2);
assert.equal((await call("release_task",{task_id:"c",lease_id:qa.data.lease_id,reason:"No repository access"})).data.stage_status,"Backlog");
assert.equal((await call("claim_next_task")).data.status,"idle");
assert.equal((await call("claim_next_task",{agent:"claude"})).isError,true);
const wrong=await call("submit_task_result",{task_id:"c",lease_id:qa.data.lease_id,result:"late"});assert.equal(wrong.isError,true);
console.log("PASS: discovery, isolation, opt-in, queue claim, duplicate protection, invalid lease, review-only submission, dependency approval, handover, GitHub role, release cooldown, no Claude automation");
