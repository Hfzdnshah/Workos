/* Local AI Engine workspaces (Phase 7-9). Every action calls the user's local engine; no simulated results. */
const EN={url:localStorage.getItem("en-url")||(["127.0.0.1","localhost"].includes(location.hostname)?location.origin:"http://127.0.0.1:8765"),token:sessionStorage.getItem("en-token")||localStorage.getItem("en-token")||"",ok:false,st:null,clips:[],poll:null,logJob:null};
const enH=s=>esc(s);
async function enApi(path,o={}){if(!EN.token)throw new Error("Not connected: paste the engine token first");let h={Authorization:"Bearer "+EN.token,...(o.headers||{})},body=o.body;if(body&&!(body instanceof FormData)&&typeof body!=="string"){body=JSON.stringify(body);h["Content-Type"]="application/json"}let r;try{r=await fetch(EN.url+path,{method:o.method||"GET",headers:h,body})}catch(e){EN.ok=false;enRenderState();throw new Error("Cannot reach the engine at "+EN.url+" ("+e.message+"). Is Start-Engine.bat running? Browsers can block https pages from reaching local devices — allow it in the site permissions prompt, or use Chrome/Edge.")}if(!r.ok){let t=await r.text();try{t=JSON.parse(t).detail||t}catch{}throw new Error(r.status+": "+t)}return o.raw?r:r.json()}
function semverOlder(current, required) {
    const actual=String(current || "0").split(".").map(Number);
    const target=required.split(".").map(Number);
    const first=target.findIndex((part,i)=>part!==(actual[i]||0));
    return first!==-1 && (actual[first]||0)<target[first];
}
function enRenderState(){let e=$("enState");if(!e)return;e.className="en-pill "+(EN.ok?"connected":"disconnected");e.textContent=EN.ok?"connected":"disconnected";
 const button=$("enQuickConnect");
 button.textContent=EN.ok?"Engine "+EN.st.version+" connected":"Connect local engine";
 if(EN.ok&&semverOlder(EN.st.version,"0.2.0")) enFeedback("", "Your PC has an older engine ("+EN.st.version+"). Close it, re-open Start-Engine.bat, then reconnect for the video fixes.");}
async function enConnect(){EN.url=$("enUrl").value.trim().replace(/\/$/,"");EN.token=$("enToken").value.trim();const msg=$("enMsg");msg.textContent="Testing browser → local engine connection…";try{let r=await fetch(EN.url+"/health");let j=await r.json();if(!j.ok)throw new Error("unexpected /health reply");}catch(e){EN.ok=false;enRenderState();msg.innerHTML='<span class="en-bad">Engine not reachable from this page: '+enH(e.message)+'.</span> Check that Start-Engine.bat is running and the URL is right. If it is running, your browser is blocking https→localhost; allow local network access for this site, or open the engine console at '+enH(EN.url)+'.';return}
 try{EN.st=await enApi("/api/status");EN.ok=true;enFeedback();localStorage.setItem("en-url",EN.url);sessionStorage.setItem("en-token",EN.token);if($("enRemember").checked)localStorage.setItem("en-token",EN.token);else localStorage.removeItem("en-token");msg.innerHTML='<span class="en-ok">Connected and authenticated.</span> Engine v'+enH(EN.st.version);enRenderState();enRenderStatus();enJobs();enStartPoll();await lbRefresh();edCaptions()}catch(e){EN.ok=false;enRenderState();msg.innerHTML='<span class="en-bad">'+enH(e.message)+'</span>'}}
function enDisconnect(){EN.ok=false;EN.token="";sessionStorage.removeItem("en-token");localStorage.removeItem("en-token");clearInterval(EN.poll);EN.poll=null;enRenderState();$("enMsg").textContent="Disconnected. Token forgotten on this device."}
function enRenderStatus(){const s=EN.st;if(!s)return;const h=s.hardware,r=s.recommended;$("enHw").innerHTML=`<b>${enH(h.os)}</b><br>CPU threads ${h.cpu_threads} · RAM ${h.ram_gb} GB · GPU: ${h.gpus.length?h.gpus.map(g=>enH(g.name)+" "+g.vram_gb+" GB").join(", "):"none detected → CPU fallback"} · mode <b>${h.mode.toUpperCase()}</b><br>Recommended for this machine (${enH(r.basis)}): Whisper <b>${enH(r.whisper_model)}</b> on ${r.whisper_device}/${r.whisper_compute} · Ollama <b>${enH(r.ollama_model)}</b>`;
 $("enSvc").innerHTML=Object.entries(s.services).map(([k,v])=>`<div class="en-job"><div><b>${enH(k)}</b> <span class="en-pill ${v.state}">${v.state}</span></div><small>${enH(v.detail||"")}${v.models&&v.models.length?"<br>models: "+v.models.map(enH).join(", "):""}</small></div>`).join("");
 $("edStack").innerHTML=["hyperframes","remotion","voicebox","comfyui","filmcraft"].map(k=>s.services[k]?`<span class="en-pill ${s.services[k].state}">${k}: ${s.services[k].state}</span> `:"").join("")}
function enStartPoll(){clearInterval(EN.poll);EN.poll=setInterval(()=>{if(EN.ok&&["engine","clipper","editor","calendar"].includes(activeTab))enJobs(true)},1500)}
async function enJobs(quiet){if(!EN.ok)return;try{const js=await enApi("/api/jobs");$("enJobs").innerHTML=js.length?js.slice(0,25).map(j=>`<div class="en-job"><div><b>${enH(j.type)}</b> <small>${j.id}</small> · <span class="en-pill ${j.status==="completed"?"connected":j.status==="failed"||j.status==="cancelled"?"unavailable":"disconnected"}">${j.status}</span> ${j.progress}%${j.attempts>1?" · attempt "+j.attempts:""}</div><div class="en-bar"><i style="width:${j.progress}%"></i></div>${j.error?`<small class="en-bad">${enH(j.error).slice(0,300)}</small>`:""}<div class="en-row">${j.status==="running"?`<button onclick="enAct('${j.id}','pause')">Pause</button>`:""}${j.status==="paused"?`<button onclick="enAct('${j.id}','resume')">Resume</button>`:""}${["running","paused","queued"].includes(j.status)?`<button onclick="enAct('${j.id}','cancel')">Cancel</button>`:""}${["failed","cancelled"].includes(j.status)?`<button onclick="enAct('${j.id}','retry')">Retry</button>`:""}<button onclick="enLog('${j.id}')">Logs</button></div></div>`).join(""):"No jobs.";if(EN.logJob)enLog(EN.logJob,true)}catch(e){if(!quiet)console.warn(e)}}
async function enAct(id,a){try{await enApi(`/api/jobs/${id}/${a}`,{method:"POST"});enJobs()}catch(e){alert(e.message)}}
async function enLog(id,keep){EN.logJob=id;$("enLogBox").hidden=false;$("enLogTitle").textContent="Logs · job "+id;const l=await enApi(`/api/jobs/${id}/logs`);$("enLog").textContent=l.map(x=>new Date(x.ts*1e3).toLocaleTimeString()+"  "+x.msg).join("\n")}
const videoWorkspaces = ["library", "clipper", "editor", "engine"];
const videoPattern = /\.(mp4|mov|mkv|webm|avi|m4v)$/i;
const audioPattern = /\.(mp3|wav|m4a)$/i;
const transcripts = new Map();
const videoInfo = new Map();
const actions = {probe:"Reading file",scenes:"Detecting scenes",transcribe:"Transcribing audio",highlights:"Finding highlights",preview:"Rendering preview",render:"Exporting MP4",batch:"Exporting clips",gameplay_scan:"Scanning gameplay",montage_preview:"Rendering montage preview",montage_render:"Exporting montage"};
let runningAction = false, currentJob = null, clipSource = "", editorOutput = null;

function enFeedback(message="", error="") {
    $("enInlineStatus").textContent = message;
    $("enInlineStatus").hidden = !message;
    $("enInlineError").textContent = error;
    $("enInlineError").hidden = !error;
}

function enWorkflow(tab) {
    const toolbar = $("videoWorkflow");
    if (!toolbar) return;
    toolbar.hidden = !videoWorkspaces.includes(tab);
    for (const button of toolbar.querySelectorAll("[data-workspace]")) {
        if (button.dataset.workspace === tab) button.setAttribute("aria-current", "step");
        else button.removeAttribute("aria-current");
    }
}

function enNeed(fn) {
    if (!EN.ok) {
        if (!videoWorkspaces.includes(activeTab)) switchTab("engine");
        enFeedback("", "Connect the Local AI Engine to continue. Start Start-Engine.bat, then enter the engine token.");
        return;
    }
    if (runningAction) return;
    runningAction = true;
    enFeedback("Working…");
    return Promise.resolve().then(fn).then(() => {
        if ($("enInlineStatus").textContent === "Working…") enFeedback();
    }).catch(error => {
        const msg = /metadata_errors/.test(error.message)
            ? "Your PC is running an older engine. Close it, reopen Start-Engine.bat to install the update, then reconnect and retry."
            : error.message;
        if (!videoWorkspaces.includes(activeTab)) alert(msg);
        enFeedback("", msg);
        if (videoWorkspaces.includes(activeTab)) $("enInlineError").scrollIntoView({block:"nearest"});
    }).finally(() => {
        runningAction = false;
        currentJob = null;
        $("enInlineProgress").hidden = true;
        $("enInlineCancel").hidden = true;
        $("enInlineCancel").disabled = false;
    });
}

async function enRun(type, params) {
    const label = actions[type] || type;
    const {id} = await enApi("/api/jobs", {method:"POST", body:{type,params}});
    currentJob = id;
    const bar = $("enInlineProgress");
    bar.value = 0;
    bar.hidden = false;
    $("enInlineCancel").hidden = false;
    enJobs(true);
    for (;;) {
        const job = await enApi("/api/jobs/"+id);
        if (job.status === "cancelled") {
            enFeedback(label+" cancelled.");
            throw new Error("Job cancelled.");
        }
        if (job.status === "failed") throw new Error(job.error || label+" failed.");
        if (job.status === "completed") {
            enFeedback(label+" complete.");
            return job.result;
        }
        bar.value = job.progress;
        enFeedback(label+" · "+job.status+" · "+job.progress+"%");
        await new Promise(resolve => setTimeout(resolve, 750));
    }
}

async function enCancelCurrent() {
    if (!currentJob) return;
    $("enInlineCancel").disabled = true;
    try { await enApi("/api/jobs/"+currentJob+"/cancel", {method:"POST"}); }
    catch (error) {
        enFeedback("",error.message);
        $("enInlineCancel").disabled = false;
    }
}

async function enBlob(kind,name) {
    const res = await enApi(`/api/files/${kind}/${encodeURIComponent(name)}`, {raw:true});
    return URL.createObjectURL(await res.blob());
}

function downloadBlob(url,name) {
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function enDownload(kind,name) {
    downloadBlob(await enBlob(kind,name),name);
}

const basename = path => path.split(/[\\/]/).pop();

function mediaURL(video, url) {
    if (video.src.startsWith("blob:")) URL.revokeObjectURL(video.src);
    video.src = url;
    video.hidden = false;
}

function actionButton(label, fn) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.onclick = fn;
    return button;
}

function showOutput(container, result) {
    const name = basename(result.output);
    const summary = document.createElement("p");
    summary.className = "foot";
    summary.textContent = `${name} · ${result.size.join(" × ")} · ${result.duration}s`;
    const buttons = document.createElement("div");
    buttons.className = "en-row";
    buttons.append(actionButton("Download MP4", () => enNeed(() => enDownload("outputs", name))));
    for (const ext of ["srt", "vtt"]) {
        if (result[ext]) buttons.append(actionButton("Download "+ext.toUpperCase(), () => enNeed(() => enDownload("outputs", basename(result[ext])))));
    }
    container.replaceChildren(summary, buttons);
    const notes = [result.notes?.captions, result.notes?.audio, result.notes?.reframe].filter(Boolean);
    if (notes.length) {
        const note = document.createElement("small");
        note.textContent = notes.join(" · ");
        container.append(note);
    }
}

async function lbRefresh() {
    const files = await enApi("/api/files");
    EN.files = files;
    ckPopulate();
    $("lbPath").textContent = "Workspace: "+files.workspace;
    for (const [kind,id,items] of [["media","lbMedia",files.media],["outputs","lbOut",files.outputs]]) {
        const container = $(id);
        container.replaceChildren();
        for (const item of items) {
            const row = document.createElement("div"), name = document.createElement("b"), size = document.createElement("small");
            row.className = "en-file";
            name.textContent = item.name;
            size.textContent = (item.size/1048576).toFixed(1)+" MB";
            const buttons = document.createElement("div");
            buttons.className = "en-row";
            if (videoPattern.test(item.name)) {
                buttons.append(actionButton("Play", () => enNeed(async() => {
                    const video = $("lbVideo");
                    mediaURL(video, await enBlob(kind,item.name));
                    video.scrollIntoView({block:"nearest"});
                    video.play().catch(()=>{});
                })));
                if (kind === "media") buttons.append(actionButton("Edit", () => enNeed(() => edOpen(item.name))));
            }
            if (kind === "media" && (videoPattern.test(item.name) || audioPattern.test(item.name))) {
                buttons.append(actionButton("Transcribe", () => ckOpen(item.name)));
            }
            buttons.append(actionButton("Download", () => enNeed(() => enDownload(kind,item.name))),
                actionButton("Delete", () => enNeed(() => lbDel(kind,item.name))));
            row.append(name,size,buttons);
            container.append(row);
        }
        if (!items.length) container.textContent = kind === "media" ? "No media yet." : "No exports yet.";
    }
}

async function lbDel(kind,name) {
    if (!confirm("Delete "+name+" from the engine workspace?")) return;
    await enApi(`/api/files/${kind}/${encodeURIComponent(name)}`, {method:"DELETE"});
    if (kind === "media") {
        transcripts.delete(name);
        videoInfo.delete(name);
    }
    await lbRefresh();
}

async function lbUpload(file) {
    if (!file) return null;
    const data = new FormData();
    data.append("file",file);
    const item = await enApi("/api/files/upload",{method:"POST",body:data});
    videoInfo.delete(item.name);
    transcripts.delete(item.name);
    await lbRefresh();
    return item.name;
}

function videoUpload(input, destination) {
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    enNeed(async () => {
        enFeedback("Adding "+file.name+"…");
        const name = await lbUpload(file);
        if (destination === "editor") await edOpen(name);
        else if (destination === "clipper") ckOpen(name);
        enFeedback("Added "+name+".");
    });
}

async function lbImport() {
    const path = $("lbPathIn").value.trim();
    if (!path) throw new Error("Paste the path to a media file first.");
    const item = await enApi("/api/files/import",{method:"POST",body:{path}});
    $("lbPathIn").value = "";
    videoInfo.delete(item.name);
    transcripts.delete(item.name);
    await lbRefresh();
    enFeedback("Added "+item.name+".");
}

function ckPopulate() {
    for (const [id,accept] of [["ckFile",name=>videoPattern.test(name)||audioPattern.test(name)],["edFile",name=>videoPattern.test(name)]]) {
        const field = $(id), previous = field.value;
        const names = (EN.files?.media || []).map(file => file.name).filter(accept);
        field.replaceChildren(new Option(names.length ? "Choose a source" : "Add media to get started",""),
            ...names.map(name=>new Option(name,name)));
        if (names.includes(previous)) field.value = previous;
        else if (previous && id === "ckFile") ckPick();
        else if (previous) edPick();
    }
}

function ckName() {
    const name = $("ckFile").value;
    if (!name) throw new Error("Choose a source or add media first.");
    return name;
}

function ckOpen(name) {
    $("ckFile").value = name;
    ckPick();
    switchTab("clipper");
}

function ckPick() {
    const name = $("ckFile").value;
    if (clipSource !== name) {
        clipSource = name;
        mtReset();
        EN.clips = [];
        $("ckClips").replaceChildren();
        $("ckInfo").textContent = "";
        $("ckOut").replaceChildren();
        $("ckVideo").pause();
        if ($("ckVideo").src.startsWith("blob:")) URL.revokeObjectURL($("ckVideo").src);
        $("ckVideo").removeAttribute("src");
        $("ckVideo").hidden = true;
    }
    ckRenderSegs();
}

async function probeSource(name) {
    if (!videoInfo.has(name)) videoInfo.set(name, await enRun("probe",{path:name}));
    return videoInfo.get(name);
}

async function ckProbe() {
    const name = ckName(), info = await probeSource(name);
    if ($("ckFile").value !== name) return;
    $("ckInfo").textContent = info.has_video
        ? `${info.width} × ${info.height} · ${info.duration.toFixed(2)}s · ${info.vcodec}`
        : `Audio · ${info.duration.toFixed(2)}s · ${info.acodec}`;
}

async function ckScenes() {
    const name = ckName();
    if (!videoPattern.test(name)) throw new Error("Choose a video to detect scenes.");
    const result = await enRun("scenes",{path:name});
    if ($("ckFile").value === name) $("ckInfo").textContent = result.scenes.length+" scene(s): "+result.scenes.slice(0,12).map(scene=>scene.start+"s").join(", ");
}

async function ckTranscribe() {
    const name = ckName();
    const result = await enRun("transcribe",{path:name});
    transcripts.set(name, {segments:result.segments, note:result.segments.length
        ? "Whisper "+result.model+" · language "+result.language+" · word timestamps"
        : "Whisper found no speech in this file."});
    if ($("ckFile").value === name) ckRenderSegs();
    edCaptions();
}

function ckImportSub(input) {
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    enNeed(async()=>{
        const name = ckName();
        const result = await enApi("/api/transcript/parse",{method:"POST",body:{text:await file.text()}});
        transcripts.set(name,{segments:result.segments,note:"Imported "+file.name+". "+result.note});
        if ($("ckFile").value === name) ckRenderSegs();
        edCaptions();
    });
}

function ckRenderSegs() {
    const entry = transcripts.get($("ckFile").value);
    $("ckTrNote").textContent = entry?.note || "No transcript for this source.";
    $("ckSegs").innerHTML = (entry?.segments || []).map((seg,i)=>`<div class="en-seg">
      <input aria-label="Subtitle ${i+1} start" type="number" min="0" step="0.001" value="${seg.start.toFixed(3)}" onchange="ckEditSeg(${i},'start',this)">
      <input aria-label="Subtitle ${i+1} end" type="number" min="0" step="0.001" value="${seg.end.toFixed(3)}" onchange="ckEditSeg(${i},'end',this)">
      <input aria-label="Subtitle ${i+1} text" value="${enH(seg.text)}" onchange="ckEditSeg(${i},'text',this)">
    </div>`).join("");
}

function ckEditSeg(index,key,input) {
    const entry = transcripts.get($("ckFile").value), row = entry.segments[index];
    const value = key === "text" ? input.value.trim() : input.valueAsNumber;
    const start = key === "start" ? value : row.start;
    const end = key === "end" ? value : row.end;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || value === "") {
        input.value = row[key];
        enFeedback("", "Enter subtitle text and an end time after its start.");
        return;
    }
    row[key] = value;
    const words = row.text.split(/\s+/).filter(Boolean), slice = (end-start)/words.length;
    row.words = words.map((word,i)=>({word,start:start+i*slice,end:start+(i+1)*slice}));
    row.word_timing = "estimated";
    entry.note = "Edited lines use estimated word timings.";
    $("ckTrNote").textContent = entry.note;
    enFeedback();
}

function ckExportSubs(fmt) {
    enNeed(async()=>{
        const name = ckName(), segments = transcripts.get(name)?.segments || [];
        if (!segments.length) throw new Error("Create or import a transcript first.");
        const result = await enApi("/api/transcript/export",{method:"POST",body:{segments}});
        downloadBlob(URL.createObjectURL(new Blob([result[fmt]],{type:"text/plain"})), name.replace(/\.[^.]+$/,"")+"."+fmt);
    });
}

async function ckHighlights() {
    const name = ckName(), segments = transcripts.get(name)?.segments || [];
    if (!segments.length) throw new Error("Create or import a transcript first.");
    const count = $("ckCount").valueAsNumber, min = $("ckMin").valueAsNumber, max = $("ckMax").valueAsNumber;
    if (!Number.isInteger(count) || count < 1 || count > 20 || !(min > 0 && max >= min)) throw new Error("Choose 1–20 clips and a valid minimum and maximum duration.");
    const result = await enRun("highlights",{segments,count,min_duration:min,max_duration:max});
    if ($("ckFile").value !== name) return;
    EN.clips = result.clips.map(clip=>({...clip,use:true,format:"portrait"}));
    ckRenderClips(result.method);
    if (!EN.clips.length) enFeedback("No clips fit those limits. Try a shorter minimum duration.");
}

function ckRenderClips(method) {
    $("ckClips").innerHTML = `<p class="foot">Ranking method: ${enH(method)}</p>`+EN.clips.map((clip,i)=>`<div class="en-clip">
      <div class="en-row"><label><input type="checkbox" ${clip.use?"checked":""} onchange="EN.clips[${i}].use=this.checked"> Clip ${i+1}</label>
      <b>Estimated score ${clip.score}/100</b>
      <label>Start (s) <input type="number" step="0.01" value="${clip.start.toFixed(3)}" onchange="EN.clips[${i}].start=this.valueAsNumber"></label>
      <label>End (s) <input type="number" step="0.01" value="${clip.end.toFixed(3)}" onchange="EN.clips[${i}].end=this.valueAsNumber"></label>
      <label>Ratio <select onchange="EN.clips[${i}].format=this.value"><option value="portrait">9:16</option><option value="landscape">16:9</option><option value="square">1:1</option></select></label>
      <button onclick="enNeed(()=>ckOne(${i},'preview'))">Preview</button>
      <button onclick="enNeed(()=>ckOne(${i},'render'))">Export MP4</button>
      <button onclick="enNeed(()=>edOpen(ckName(),EN.clips[${i}]))">Edit clip</button></div>
      <small>${enH(clip.text.slice(0,220))}</small><small>${clip.reasons.map(enH).join(" · ")}</small></div>`).join("");
}

function validateRange(start,end,duration) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) throw new Error("Enter an end time greater than the start time.");
    if (end > duration+0.001) throw new Error("End time exceeds the "+duration.toFixed(3)+"s source.");
}

function ckParams(clip,name,info) {
    validateRange(clip.start,clip.end,info.duration);
    return {source:name,start:clip.start,end:clip.end,segments:transcripts.get(name)?.segments || [],format:clip.format};
}

async function ckOne(index,kind) {
    const name = ckName(), clip = EN.clips[index], info = await probeSource(name);
    if (!info.has_video) throw new Error("Select a video to render an MP4.");
    const result = await enRun(kind,ckParams(clip,name,info));
    if ($("ckFile").value === name) await ckShow(result);
    await lbRefresh();
}

async function ckShow(result) {
    const video = $("ckVideo");
    mediaURL(video,await enBlob("outputs",basename(result.output)));
    showOutput($("ckOut"),result);
}

async function ckBatch() {
    const name = ckName(), selected = EN.clips.filter(clip=>clip.use);
    if (!selected.length) throw new Error("Select at least one clip.");
    const info = await probeSource(name);
    if (!info.has_video) throw new Error("Select a video to render an MP4.");
    const result = await enRun("batch",{clips:selected.map(clip=>ckParams(clip,name,info))});
    const success = result.results.filter(clip=>clip.ok);
    if (success.length && $("ckFile").value === name) await ckShow(success[0]);
    enFeedback(`${success.length}/${result.results.length} exported. See Media Library → Outputs.`,
        result.results.map((clip,i)=>clip.ok?"":`Clip ${i+1}: ${clip.error}`).filter(Boolean).join(" "));
    await lbRefresh();
}

let montageMoments = [], montageDuration = 0, montageScanned = false;

function mtEngine() {
    if (semverOlder(EN.st?.version,"0.3.0")) {
        throw new Error("Gameplay Montage needs Local AI Engine 0.3.0. Restart using Start-Engine.bat, then reconnect.");
    }
}

function mtReset() {
    montageMoments = [];
    montageDuration = 0;
    montageScanned = false;
    const video = $("mtVideo");
    video.pause();
    if (video.src.startsWith("blob:")) URL.revokeObjectURL(video.src);
    video.removeAttribute("src");
    video.load();
    video.hidden = true;
    $("mtOutput").replaceChildren();
    mtRows();
}

$("mtTarget")?.addEventListener("change",mtUpdate);

function mtUpdate() {
    $("mtFacecam").hidden = $("mtLayout").value !== "stacked";
    const duration = montageMoments.reduce((sum,cut)=>sum+Math.max(0,cut.end-cut.start),0);
    const limit = Number($("mtTarget").value);
    let status = "Choose a video above to begin.";
    if (clipSource) status = "Scan for high-motion moments or add your own timestamps.";
    if (montageScanned) status = "No clear motion peaks. Add a moment manually or choose another recording.";
    if (montageMoments.length) status = montageMoments.length+" moment(s) · "+duration.toFixed(1)+"s of "+limit+"s";
    $("mtSummary").textContent = status;
    for (const id of ["mtPreview","mtExport"]) $(id).disabled = !montageMoments.length;
}

function mtRows() {
    const container = $("mtMoments");
    container.replaceChildren();
    montageMoments.forEach((cut,index)=>{
        const row = document.createElement("div");
        row.className = "en-row en-clip";
        const title = document.createElement("b");
        title.textContent = "Moment "+(index+1)+(cut.peak != null ? " · motion at "+cut.peak+"s" : "");
        row.append(title);
        for (const key of ["start","end"]) {
            const label = document.createElement("label"), input = document.createElement("input");
            label.textContent = key === "start" ? "Start (s) " : "End (s) ";
            input.type = "number";
            input.min = "0";
            input.max = montageDuration;
            input.step = "0.001";
            input.value = cut[key];
            input.onchange = ()=>{
                if (Number.isFinite(input.valueAsNumber)) cut[key] = input.valueAsNumber;
                else input.value = cut[key];
                mtUpdate();
            };
            label.append(input);
            row.append(label);
        }
        const move = actionButton("Move earlier",()=>{
            [montageMoments[index-1],montageMoments[index]] = [cut,montageMoments[index-1]];
            mtRows();
            $("mtMoments").children[index-1].querySelector("input").focus();
        });
        move.disabled = index === 0;
        row.append(move,actionButton("Remove",()=>{montageMoments.splice(index,1);mtRows();}));
        container.append(row);
    });
    mtUpdate();
}

async function mtScan() {
    mtEngine();
    const source = ckName();
    if (!videoPattern.test(source)) throw new Error("Choose a gameplay video to scan.");
    const result = await enRun("gameplay_scan",{source,target:Number($("mtTarget").value)});
    if ($("ckFile").value !== source) return;
    montageMoments = result.moments;
    montageDuration = result.duration;
    montageScanned = true;
    mtRows();
    enFeedback(result.moments.length ? "Moments ready to review." : "Scan complete.");
}

async function mtAdd() {
    mtEngine();
    const source = ckName();
    if (montageMoments.length >= 10) throw new Error("A montage can contain up to 10 moments.");
    const info = await probeSource(source);
    if (!info.has_video || info.duration < 0.5) throw new Error("Choose a gameplay video of at least 0.5 seconds.");
    if ($("ckFile").value !== source) return;
    montageDuration = info.duration;
    const previous = montageMoments.at(-1);
    const start = previous && previous.end <= info.duration - 0.5 ? previous.end : 0;
    montageMoments.push({start,end:Math.min(info.duration,start+5)});
    mtRows();
    $("mtMoments").lastElementChild.querySelector("input").focus();
}

async function mtRender(kind) {
    mtEngine();
    const source = ckName();
    const moments = montageMoments.map(({start,end})=>{
        validateRange(start,end,montageDuration);
        if (end-start < 0.5) throw new Error("Each moment needs at least 0.5 seconds.");
        return {start,end};
    });
    const total = moments.reduce((sum,cut)=>sum+cut.end-cut.start,0);
    if (total > Number($("mtTarget").value)+0.001) throw new Error("Shorten the moments or increase the length limit.");
    const layout = $("mtLayout").value, focus = Number($("mtFocus").value);
    const facecam = {x:$("mtX").valueAsNumber,y:$("mtY").valueAsNumber,
        width:$("mtW").valueAsNumber,height:$("mtH").valueAsNumber};
    const segments = $("mtCaptions").checked ? transcripts.get(source)?.segments || [] : [];
    const result = await enRun(kind,{source,moments,layout,focus,facecam,segments});
    if ($("ckFile").value === source) {
        const url = await enBlob("outputs",basename(result.output));
        if ($("ckFile").value !== source) { URL.revokeObjectURL(url); return; }
        const video = $("mtVideo");
        mediaURL(video,url);
        showOutput($("mtOutput"),result);
        video.scrollIntoView({block:"nearest"});
    }
    await lbRefresh();
}

function edName() {
    const name = $("edFile").value;
    if (!name) throw new Error("Choose a source video or add one first.");
    return name;
}

function edCaptions() {
    const entry = transcripts.get($("edFile").value);
    $("edCaptionInfo").textContent = entry?.segments.length
        ? entry.segments.length+" subtitle cues for this source."
        : "Create or import a transcript for this source to add captions.";
}

function edPick() {
    const video = $("edSourceVideo");
    if (video.src.startsWith("blob:")) URL.revokeObjectURL(video.src);
    video.removeAttribute("src");
    video.removeAttribute("data-source");
    video.load();
    video.hidden = true;
    $("edVideo").pause();
    $("edVideo").hidden = true;
    $("edViewLabel").hidden = true;
    $("edEmpty").hidden = false;
    $("edEmpty").textContent = $("edFile").value ? "Show source to set trim points, or render a preview." : "Choose a video to start editing.";
    $("edStart").value = "0";
    $("edEnd").value = "";
    $("edBroll").replaceChildren();
    $("edSourceInfo").textContent = "";
    edCaptions();
}

async function edOpen(name,clip) {
    if (!videoPattern.test(name)) throw new Error("Choose a video file to open the editor.");
    $("edFile").value = name;
    edPick();
    if (clip) {
        $("edStart").value = clip.start;
        $("edEnd").value = clip.end;
        $("edFmt").value = clip.format;
    }
    switchTab("editor");
}

function edView(source) {
    $("edSourceVideo").hidden = !source;
    $("edVideo").hidden = source;
    $(source ? "edVideo" : "edSourceVideo").pause();
    $("edEmpty").hidden = true;
    $("edViewLabel").hidden = false;
    $("edViewLabel").textContent = source ? "Source video" : editorOutput.kind === "preview" ? "Rendered preview" : "Exported video";
}

async function edPlaySource() {
    const name = edName(), info = await probeSource(name);
    if ($("edFile").value !== name) return;
    if (!info.has_video) throw new Error("This file has no video track.");
    $("edSourceInfo").textContent = `${info.width} × ${info.height} · ${info.duration.toFixed(3)}s`;
    const video = $("edSourceVideo");
    if (video.dataset.source !== name) {
        const url = await enBlob("media",name);
        if ($("edFile").value !== name) { URL.revokeObjectURL(url); return; }
        mediaURL(video,url);
        video.dataset.source = name;
    }
    edView(true);
}

function edShowResult() {
    if (!editorOutput) return;
    edView(false);
    $("edVideo").scrollIntoView({block:"nearest"});
}

async function edSetTrim(input) {
    await edPlaySource();
    const video = $("edSourceVideo");
    if (video.readyState < 1) throw new Error("Wait for the source to load, then move the playhead.");
    $(input).value = video.currentTime.toFixed(3);
}

function edAddBroll() {
    const names = (EN.files?.media || []).map(file=>file.name).filter(name=>videoPattern.test(name)||/\.(png|jpe?g)$/i.test(name));
    if (!names.length) throw new Error("Add a video or image in Media Library before adding an overlay.");
    const row = document.createElement("div");
    row.className = "en-row edb";
    row.innerHTML = '<label>Overlay file <select></select></label><label>Start (s) <input type="number" min="0" step=".01" value="0"></label><label>End (s) <input type="number" min="0" step=".01" value="1"></label>';
    row.querySelector("select").append(...names.map(name=>new Option(name,name)));
    row.append(actionButton("Remove overlay",()=>row.remove()));
    $("edBroll").append(row);
}

async function edRun(kind) {
    const source = edName(), start = $("edStart").valueAsNumber, enteredEnd = $("edEnd").valueAsNumber;
    const settings = {segments:transcripts.get(source)?.segments || [],format:$("edFmt").value,captions:$("edCap").checked,
        remove_silence:$("edSil").checked,audio_enhance:$("edAud").checked,reframe:$("edRef").value,
        keywords:$("edKw").value.split(",").map(x=>x.trim()).filter(Boolean)};
    const broll = [...$("edBroll").querySelectorAll(".edb")].map(row=>{
        const [file,from,to] = row.querySelectorAll("select,input");
        return {path:file.value,start:from.valueAsNumber,end:to.valueAsNumber};
    });
    const info = await probeSource(source), end = Number.isNaN(enteredEnd) ? info.duration : enteredEnd;
    if (!info.has_video) throw new Error("This file has no video track.");
    validateRange(start,end,info.duration);
    broll.forEach(overlay=>validateRange(overlay.start,overlay.end,end-start));
    const result = await enRun(kind,{source,start,end,broll,...settings});
    const url = await enBlob("outputs",basename(result.output));
    mediaURL($("edVideo"),url);
    editorOutput = {kind};
    showOutput($("edOut"),result);
    $("edResultBtn").hidden = false;
    edShowResult();
    await lbRefresh();
}
/* ---- Content Factory ---- */
const cfVoices=()=>JSON.parse(localStorage.getItem("cf-voices")||"{}");
function cfVoiceInit(){const v=cfVoices();$("cfVoiceSel").innerHTML="<option value=''>(none)</option>"+Object.keys(v).map(k=>`<option>${enH(k)}</option>`).join("")}
function cfVoiceLoad(){$("cfVoice").value=cfVoices()[$("cfVoiceSel").value]||""}
function cfVoiceSave(){const n=prompt("Profile name?");if(!n)return;const v=cfVoices();v[n]=$("cfVoice").value;localStorage.setItem("cf-voices",JSON.stringify(v));cfVoiceInit();$("cfVoiceSel").value=n}
async function cfExtract(){const u=$("cfUrl").value.trim();if(!u)return;$("cfExMsg").textContent="Fetching…";try{const r=await enApi("/api/product/extract",{method:"POST",body:{url:u}});if(r.name)$("cfName").value=r.name;if(r.price)$("cfPrice").value=r.price;$("cfExMsg").textContent="Found: "+Object.keys(r).filter(k=>!["note","source_url","price_source"].includes(k)).join(", ")+". "+r.note;if(r.description&&!$("cfFeat").value)$("cfFeat").value=r.description}catch(e){$("cfExMsg").textContent=e.message+" — enter details manually."}}
async function cfGenerate(){const plats=[...document.querySelectorAll(".cfPlat:checked")].map(x=>x.value);if(!plats.length)throw new Error("Pick a platform");const product={name:$("cfName").value.trim(),price:$("cfPrice").value.trim(),features:$("cfFeat").value.split("\n").map(x=>x.trim()).filter(Boolean),link:$("cfUrl").value.trim()};$("cfOut").innerHTML="";EN.cf=[];for(const [i,p] of plats.entries()){$("cfMsg").textContent=`Generating ${p} (${i+1}/${plats.length}) with local Ollama…`;try{const r=await enApi("/api/content/generate",{method:"POST",body:{platform:p,mode:$("cfMode").value,lang:$("cfLang").value,framework:$("cfFw").value,hooks:+$("cfHooks").value,topic:$("cfTopic").value,product,brand_voice:{description:$("cfVoice").value}}});EN.cf.push({p,r});cfRender()}catch(e){$("cfOut").innerHTML+=`<div class="en-warn">${enH(p)}: ${enH(e.message)}</div>`}}$("cfMsg").textContent=EN.cf.length?`Done: ${EN.cf.length}/${plats.length} generated.`:"Nothing generated. Start Ollama (local LLM) and try again."}
function cfText(r){return [r.body,r.cta,r.caption,(r.hashtags||[]).map(h=>"#"+String(h).replace(/^#/,"")).join(" "),r.disclosure].filter(Boolean).join("\n\n")}
function cfRender(){$("cfOut").innerHTML=EN.cf.map(({p,r},i)=>`<div class="en-clip"><b>${enH(p)}</b> <small>${enH(r.engine)}</small>${r.unverified_claims?.length?`<div class="en-warn">Unverified claims detected (not in your product facts): ${r.unverified_claims.map(enH).join(", ")} — remove before publishing.</div>`:""}<div><b>Hooks</b><ol>${(r.hooks||[]).map(h=>"<li>"+enH(h)+"</li>").join("")}</ol></div><pre style="white-space:pre-wrap">${enH(cfText(r))}</pre><div class="en-row"><button onclick="navigator.clipboard.writeText(EN.cf[${i}].txt||cfText(EN.cf[${i}].r))">Copy</button><button onclick="cfToCal(${i})">Save as calendar draft</button></div></div>`).join("")}
function cfToCal(i){const {p,r}=EN.cf[i];$("pcText").value=cfText(r);$("pcPlat").value={reels:"instagram",shorts:"youtube"}[p]||p;switchTab("calendar");pcRefresh().catch(()=>{})}
/* ---- Publishing Calendar ---- */
async function pcRefresh(){try{const a=await enApi("/api/publish/accounts");const L=a.accounts||a;$("pcAccSel").innerHTML=L.map(x=>`<option value="${enH(x._id||x.id)}">${enH(x.platform)} · ${enH(x.username||x.displayName||"")}</option>`).join("");$("pcAcc").innerHTML="Zernio: <span class='en-pill connected'>connected</span> "+L.length+" account(s). Platforms without a connected account cannot be published."}catch(e){$("pcAcc").innerHTML="Zernio: <span class='en-pill unavailable'>unavailable</span> "+enH(e.message)+" — you can still prepare drafts and export text; set ZERNIO_API_KEY for the engine to enable sending."}const ps=await enApi("/api/publish/posts");$("pcList").innerHTML=ps.length?ps.map(p=>`<div class="en-post"><div><b>${enH(p.platform)}</b> <span class="en-pill ${p.status==="published"||p.status==="scheduled"?"connected":p.status==="failed"?"unavailable":"disconnected"}">${p.status}</span> ${p.scheduled_for?enH(p.scheduled_for):"no date"}${p.platform_url?` · <a href="${enH(p.platform_url)}" target="_blank" rel="noopener">view</a>`:""}</div><small>${enH(p.content.slice(0,200))}</small>${p.error?`<small class="en-bad">${enH(p.error)}</small>`:""}<div class="en-row">${p.status==="draft"?`<button onclick="pcDo('${p.id}','approve')">Approve</button>`:""}${["approved","failed"].includes(p.status)&&p.approved_at?`<button class="primary" onclick="pcPublish('${p.id}')">${p.status==="failed"?"Retry":"Publish…"}</button>`:""}${!["published","cancelled"].includes(p.status)?`<button onclick="pcDo('${p.id}','cancel')">Cancel</button>`:""}<button onclick="pcLog('${p.id}')">Log</button></div></div>`).join(""):"No posts."}
async function pcCreate(){const w=$("pcWhen").value;try{await enApi("/api/publish/posts",{method:"POST",body:{platform:$("pcPlat").value,account_id:$("pcAccSel").value,content:$("pcText").value,media_url:$("pcMedia").value.trim()||null,scheduled_for:w||null}});$("pcMsg").textContent="Saved as draft.";$("pcText").value="";pcRefresh()}catch(e){$("pcMsg").textContent=/account_id required/.test(e.message)?"Choose a connected account first. Accounts load from your Zernio key held by the local engine; none are available yet.":e.message}}
async function pcDo(id,a){try{await enApi(`/api/publish/posts/${id}/${a}`,{method:"POST"});pcRefresh()}catch(e){alert(e.message)}}
async function pcPublish(id){const t=prompt("This sends a REAL post through your Zernio account. Type PUBLISH to confirm.");if(t!=="PUBLISH")return;try{await enApi(`/api/publish/posts/${id}/publish`,{method:"POST",body:{confirm:"PUBLISH"}})}catch(e){alert(e.message)}pcRefresh()}
async function pcLog(id){const l=await enApi(`/api/publish/posts/${id}/log`);alert(l.map(x=>new Date(x.ts*1e3).toLocaleString()+"  "+x.msg).join("\n"))}
document.addEventListener("DOMContentLoaded",()=>{if(!$("enUrl"))return;$("enUrl").value=EN.url;$("enToken").value=EN.token;$("enRemember").checked=!!localStorage.getItem("en-token");cfVoiceInit();ckPopulate();edCaptions();mtUpdate();enWorkflow(activeTab);if(EN.token)enConnect()});
(function(){const _sw=window.switchTab;window.switchTab=function(t,f){_sw(t,f);enWorkflow(t);if(!EN.ok)return;if(t==="calendar")pcRefresh().catch(e=>console.warn(e));if(t==="library"||t==="clipper"||t==="editor")lbRefresh().catch(e=>enFeedback("",e.message));if(t==="engine")enConnectRefresh()}})();
async function enConnectRefresh(){try{EN.st=await enApi("/api/status");enRenderStatus();enJobs(true)}catch(e){}}
