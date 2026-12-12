async function fcReserveVoice(env,user){
 const now=Date.now(),day=new Date(now).toISOString().slice(0,10);
 const result=await env.DB.prepare(
  "INSERT INTO faceless_voice_budget (user_id,utc_day,attempts,last_ms) VALUES (?,?,1,?) " +
  "ON CONFLICT(user_id) DO UPDATE SET utc_day=excluded.utc_day, " +
  "attempts=CASE WHEN utc_day=excluded.utc_day THEN attempts+1 ELSE 1 END,last_ms=excluded.last_ms " +
  "WHERE last_ms<=? RETURNING attempts"
 ).bind(user,day,now,now-12000).first();
 if(result)return null;
 const row=await env.DB.prepare("SELECT utc_day,attempts,last_ms FROM faceless_voice_budget WHERE user_id=?").bind(user).first();
 const seconds=Math.max(1,Math.ceil(((row?.last_ms??now)+12000-now)/1000));
 return {code:"voice_cooldown",error:"Wait "+seconds+" seconds, then try Generate voice again."};
}
async function facelessVoice(request,env,user){
 const data=await fcProductionInput(request), script=typeof data?.script==="string"?data.script.trim():"";
 if(!script||script.length>1600||script.split(/\s+/).length>175||data?.consent!==true||!["Kore","Puck"].includes(data.voice))
  return json({error:"Enter up to 175 words and confirm Gemini usage first."},400);
 const key=await geminiCredential(env,user);
 if(!key)return json({error:"Connect Gemini in Connections, or attach a voice recording instead."},409);
 const limit=await fcReserveVoice(env,user);if(limit)return json(limit,429);
 const a=await fcSpeech(key,data.voice,script,AbortSignal.timeout(85000));
 return a.error?json({error:a.error},a.status):new Response(Uint8Array.from(atob(a.audio),c=>c.charCodeAt(0)),{headers:{"Content-Type":"audio/wav","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
}
async function facelessVideoVoice(request,env,user){
 const d=await fcProductionInput(request);
 const seg=Array.isArray(d?.segments)?d.segments.map(x=>typeof x==="string"?x.trim():""):[];
 if(d?.consent!==true||!["Kore","Puck"].includes(d?.voice)||seg.length<3||seg.length>6||
  seg.some(x=>!x||x.length>450)||seg.join(" ").length>1600||seg.join(" ").split(/\s+/).length>175)
  return json({error:"Confirm Gemini use and supply 3–6 short narration segments."},400);
 const key=await geminiCredential(env,user);
 if(!key)return json({error:"Connect Gemini in Connections first."},409);
 const limit=await fcReserveVoice(env,user);if(limit)return json(limit,429);
 const audio=[],stop=AbortSignal.timeout(95000);let size=0;
 for(const script of seg){
  if(stop.aborted)return json({error:"Narration did not finish. No retry was sent."},502);
  const a=await fcSpeech(key,d.voice,script,AbortSignal.any([stop,AbortSignal.timeout(30000)]));
  if(a.error)return json({error:a.error},a.status);
  size+=a.audio.length;
  if(size>6500000)return json({error:"The combined narration was too long."},502);
  audio.push(a.audio);
 }
 return new Response(JSON.stringify({audio}),{headers:{"Content-Type":"application/json","Cache-Control":"private, no-store"}});
}
async function fcSpeech(key,voice,script,signal){
 try{
  const r=await fetch("https://generativelanguage.googleapis.com/v1beta/interactions",{
   method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":key},signal,
   body:JSON.stringify({model:"gemini-3.8-flash-lite-tts",store:false,input:[{type:"user_input",content:[{
    type:"text",text:script,annotations:[{type:"speech_metadata",style:"Read the spoken words exactly as written in a clear short documentary voice, without adding words, pauses for music, or sound effects."}]
   }]}],response_format:{type:"audio"},generation_config:{speech_config:[{voice}]}})
  });
  if(!r.ok)return {error:r.status===429?"Google Gemini rejected this request because its own speech quota was reached. No retry was sent. You can attach a recording.":"Gemini could not generate speech (HTTP "+r.status+"). You can attach a recording.",status:r.status===429?429:502};
  const d=await r.json(),audio=d.steps?.filter(s=>s.type==="model_output").flatMap(s=>s.content||[]).findLast(v=>v.type==="audio");
  if(typeof audio?.data!=="string"||audio.data.length>7500000)return {error:"Gemini did not return a complete audio track.",status:502};
  const raw=atob(audio.data);
  if(raw.slice(0,4)!=="RIFF"||raw.slice(8,12)!=="WAVE")return {error:"Gemini returned an unsupported audio track.",status:502};
  return {audio:audio.data};
 }catch{return {error:"Voice generation did not finish. No retry was sent. You can attach a recording.",status:502};}
}
