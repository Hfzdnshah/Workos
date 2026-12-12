const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const str=(v,max=20000)=>typeof v==="string"&&v.length<=max;
const allowedAgents=new Set(["chatgpt","claude","gemini","github"]);
const allowedStatuses=new Set(["Backlog","Working","Review","Done"]);
const validId=v=>str(v,100)&&/^[a-zA-Z0-9-]+$/.test(v);
const validUrl=(v,allowed)=>{if(v==="")return true;try{let u=new URL(v);return u.protocol==="https:"&&allowed.includes(u.hostname)}catch{return false}};
function validWorkflows(ws,tasks){
 if(ws===undefined)return true;
 if(!Array.isArray(ws)||ws.length>100)return false;
 const byId=new Map(tasks.map(t=>[t.id,t])),wfIds=new Set(),used=new Set();
 return ws.every(w=>w&&validId(w.id)&&!wfIds.has(w.id)&&wfIds.add(w.id)&&str(w.title,100)&&str(w.project,100)&&str(w.brief,8000)&&str(w.created,100)&&(w.fallbackAuto===undefined||typeof w.fallbackAuto==="boolean")&&(w.auto===undefined||typeof w.auto==="boolean")&&(w.geminiAuto===undefined||typeof w.geminiAuto==="boolean")&&(w.claudeAuto===undefined||typeof w.claudeAuto==="boolean")&&Array.isArray(w.steps)&&w.steps.length>0&&w.steps.length<=15&&w.steps.every((s,i)=>s&&byId.has(s.taskId)&&!used.has(s.taskId)&&used.add(s.taskId)&&Array.isArray(s.dependsOn)&&new Set(s.dependsOn).size===s.dependsOn.length&&s.dependsOn.every(id=>w.steps.slice(0,i).some(x=>x.taskId===id))&&(byId.get(s.taskId).status==="Backlog"||s.dependsOn.every(id=>byId.get(id).status==="Done"))&&(!["Review","Done"].includes(byId.get(s.taskId).status)||!!byId.get(s.taskId).result.trim())));
}
function valid(data){
 return data&&str(data.context,200000)&&Array.isArray(data.tasks)&&data.tasks.length<=1000&&data.tasks.every(t=>t&&validId(t.id)&&str(t.title,120)&&str(t.project,100)&&str(t.brief)&&str(t.result)&&allowedAgents.has(t.agent)&&allowedStatuses.has(t.status)&&(t.lease===undefined||t.lease&&validId(t.lease.id)&&str(t.lease.expiresAt,100)&&t.status==="Working")&&(t.cooldownUntil===undefined||str(t.cooldownUntil,100)))&&Array.isArray(data.projects)&&data.projects.length<=500&&data.projects.every(p=>p&&validId(p.id)&&str(p.name,100)&&str(p.objective)&&str(p.decision)&&str(p.repo,2048)&&str(p.drive,2048)&&validUrl(p.repo,["github.com"])&&validUrl(p.drive,["drive.google.com","docs.google.com"]))&&Array.isArray(data.log)&&data.log.length<=100&&data.log.every(l=>l&&str(l.message,500)&&str(l.time,100))&&validWorkflows(data.workflows,data.tasks);
}
export async function api(request,env){
 const u=new URL(request.url);
 if(["/api/faceless/ideas","/api/faceless/production","/api/faceless/build-reveal","/api/faceless/video-script","/api/faceless/voice","/api/faceless/video-voice","/api/faceless/youtube-reference"].includes(u.pathname)){
  const user=request.headers.get("oai-authenticated-user-id");
  if(!user)return json({error:"Sign in required."},401);
  if(request.method!=="POST")return json({error:"Method not allowed."},405);
  if(request.headers.get("origin")!==u.origin)return json({error:"Origin denied."},403);
  if(!env.DB)return json({error:"Idea generation is unavailable."},503);
  try{if(u.pathname.endsWith("/build-reveal"))return await brGeneratePlan(request,env,user);if(u.pathname.endsWith("/youtube-reference"))return await facelessYouTubeReference(request,env,user);if(u.pathname.endsWith("/video-voice"))return await facelessVideoVoice(request,env,user);if(u.pathname.endsWith("/voice"))return await facelessVoice(request,env,user);if(u.pathname.endsWith("/video-script"))return await facelessProduction(request,env,user,true);return await (u.pathname.endsWith("/production") ? facelessProduction(request,env,user) : facelessIdeaBatch(request,env,user,u.searchParams.get("language")||"ms"));}
  catch{return json({error:"Idea generation is unavailable. Try again later."},503);}
 }
 if(u.pathname.startsWith("/api/cloud-clips/")){
  const user=request.headers.get("oai-authenticated-user-id");
  if(!user)return json({error:"Sign in required"},401);
  if(!env.DB)return json({error:"Cloud storage unavailable"},503);
  try{return await ckCloudApi(request,env,user,u)}catch(error){
   return json({error:error.message.startsWith("GitHub")?error.message:"Cloud Clipper could not complete the request."},502);
  }
 }
if(!["/api/phase5","/api/backup","/api/gemini","/api/gemini/key","/api/gemini/verify","/api/claude","/api/claude/key","/api/claude/verify"].includes(u.pathname))return json({error:"Not found"},404);
 const user=request.headers.get("oai-authenticated-user-id");if(!user)return json({error:"Sign in required"},401);if(!env.DB)return json({error:"Backup storage unavailable"},503);
 try{
 if(u.pathname==="/api/phase5"){if(request.method!=="GET")return json({error:"Method not allowed"},405);const row=await dbRead(env,user);return json(row?{version:row.version,...phase5Summary(JSON.parse(row.data_json))}:phase5Summary({tasks:[],workflows:[],log:[]}));}
 if(u.pathname==="/api/gemini/verify"){if(request.method!=="GET")return json({error:"Method not allowed"},405);return json(await verifyGeminiCredential(env,user));}
 if(u.pathname==="/api/gemini/key"){if(request.headers.get("origin")!==u.origin)return json({error:"Origin denied"},403);return await manageGeminiCredential(request,env,user);}
 if(u.pathname==="/api/gemini"){if(request.method==="GET")return json(await geminiStatus(env,user));if(request.method!=="POST")return json({error:"Method not allowed"},405);if(request.headers.get("origin")!==u.origin)return json({error:"Origin denied"},403);return json(await runGemini(env,user));}
 if(u.pathname==="/api/claude/verify"){if(request.method!=="GET")return json({error:"Method not allowed"},405);return json(await verifyClaudeCredential(env,user));}
 if(u.pathname==="/api/claude/key"){if(request.headers.get("origin")!==u.origin)return json({error:"Origin denied"},403);return await manageClaudeCredential(request,env,user);}
 if(u.pathname==="/api/claude"){if(request.method==="GET")return json(await claudeStatus(env,user));if(request.method!=="POST")return json({error:"Method not allowed"},405);if(request.headers.get("origin")!==u.origin)return json({error:"Origin denied"},403);return json(await runClaude(env,user));}
 if(request.method==="GET"){const r=await env.DB.prepare("SELECT data_json, version, updated_at FROM office_backups WHERE user_id=?").bind(user).first();return json(r?{data:JSON.parse(r.data_json),version:r.version,updatedAt:r.updated_at}:{data:null,version:0,updatedAt:null});}
 if(request.method!=="PUT")return json({error:"Method not allowed"},405);
 if(request.headers.get("origin")!==u.origin)return json({error:"Origin denied"},403);
 if(!request.headers.get("content-type")?.startsWith("application/json"))return json({error:"JSON required"},415);
 const text=await request.text();if(text.length>1000000)return json({error:"Backup is too large"},413);
 const {data,version}=JSON.parse(text);if(!Number.isInteger(version)||version<0||!valid(data))return json({error:"Invalid backup"},400);
 const prior=version?await dbRead(env,user):null;if(prior&&prior.version!==version)return json({error:"Cloud version changed"},409);if(prior){const previous=JSON.parse(prior.data_json);if(previous.phase5Usage)data.phase5Usage=previous.phase5Usage;else delete data.phase5Usage;}else delete data.phase5Usage;const next=version+1,updatedAt=new Date().toISOString();
 let result;
 if(version===0){result=await env.DB.prepare("INSERT OR IGNORE INTO office_backups(user_id,data_json,version,updated_at) VALUES(?,?,?,?)").bind(user,JSON.stringify(data),next,updatedAt).run();}
 else{result=await env.DB.prepare("UPDATE office_backups SET data_json=?,version=?,updated_at=? WHERE user_id=? AND version=?").bind(JSON.stringify(data),next,updatedAt,user,version).run();}
 if(!result.meta?.changes)return json({error:"Cloud version changed"},409);
 return json({version:next,updatedAt});
 }catch(e){return json({error:"Storage operation failed"},500)}
}
