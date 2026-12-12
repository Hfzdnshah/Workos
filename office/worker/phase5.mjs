// Phase 5 policy: never spend automatically on an unhealthy provider.
const CLAUDE_DISPATCH_PAUSED=true;
const DAILY_API_LIMIT=3;
const dayKey=()=>new Date().toISOString().slice(0,10);
function usageToday(d){const x=d.phase5Usage;return x?.day===dayKey()&&Number.isInteger(x.calls)?x.calls:0}
function reserveApi(d){if(usageToday(d)>=DAILY_API_LIMIT)return false;d.phase5Usage={day:dayKey(),calls:usageToday(d)+1};return true}
function fallbackAgent(r){
 if(!r.w.auto||!r.w.fallbackAuto||!depsReady(r)||r.t.result.trim())return null;
 if(r.t.status!=="Backlog"&&!(r.t.status==="Working"&&r.t.lease&&Date.parse(r.t.lease.expiresAt)<=Date.now()))return null;
 // Manual external stages are never routed without separate fallback consent.
 if(r.t.agent==="claude"&&CLAUDE_DISPATCH_PAUSED)return "chatgpt";
 if(r.t.agent==="gemini"&&r.w.geminiAuto&&(r.t.providerFailed||r.t.cooldownUntil||r.t.lease||r.budgetExhausted))return "chatgpt";
 return null;
}
function effectiveAgent(r){return fallbackAgent(r)||r.t.agent}
function phase5Summary(d){
 const rows=queueRows(d);return {claude_paused:CLAUDE_DISPATCH_PAUSED,claude_reason:"HTTP 400 — generation disabled pending diagnosis",daily_api_limit:DAILY_API_LIMIT,api_attempts_today:usageToday(d),api_attempts_remaining:Math.max(0,DAILY_API_LIMIT-usageToday(d)),max_output_tokens:4096,expired_leases:rows.filter(r=>r.t.status==="Working"&&r.t.lease&&Date.parse(r.t.lease.expiresAt)<=Date.now()).length,fallback_ready:rows.filter(r=>fallbackAgent(r)).length,approvals:rows.filter(r=>r.t.status==="Review").map(r=>({task_id:r.t.id,title:r.t.title,agent:r.t.agent})),events:d.log.slice(0,100)};
}
// Expired paid leases must not repeat external generation. They are recovered
// via an explicit owner-enabled ChatGPT fallback, or held for manual review.
function paidReady(r){return r.t.status==="Backlog"&&!r.t.providerFailed&&(!r.t.cooldownUntil||Date.parse(r.t.cooldownUntil)<=Date.now())&&!r.t.lease&&!r.t.result.trim()}
