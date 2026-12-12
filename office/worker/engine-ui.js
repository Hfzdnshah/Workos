/* Local AI Engine workspaces (Phase 7-9). Every action calls the user's local engine; no simulated results. */
const EN={url:localStorage.getItem("en-url")||(["127.0.0.1","localhost"].includes(location.hostname)?location.origin:"http://127.0.0.1:8765"),token:sessionStorage.getItem("en-token")||localStorage.getItem("en-token")||"",ok:false,st:null,poll:null,logJob:null};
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
    clearTimeout(ckCloudTimer);
    if (tab === "clipper") ckCloudRefresh();
    else ckCloudRevision++;
    const toolbar = $("videoWorkflow");
    if (!toolbar) return;
    toolbar.hidden = !videoWorkspaces.includes(tab);
    for (const button of toolbar.querySelectorAll("[data-workspace]")) {
        if (button.dataset.workspace === tab) button.setAttribute("aria-current", "step");
        else button.removeAttribute("aria-current");
    }
}

function enDismissJob() {
    $("enJobProgress").hidden = true;
}

function enJobStatus(message) {
    if ($("enJobStatus").textContent !== message) $("enJobStatus").textContent = message;
}

function enNeed(fn) {
    if (!EN.ok) {
        if (!videoWorkspaces.includes(activeTab)) switchTab("engine");
        enFeedback("", "Connect the Local AI Engine to continue. Start Start-Engine.bat, then enter the engine token.");
        return;
    }
    if (runningAction) return;
    runningAction = true;
    enDismissJob();
    enFeedback("Working…");
    return Promise.resolve().then(fn).then(() => {
        if ($("enInlineStatus").textContent === "Working…") enFeedback();
    }).catch(error => {
        const msg = /metadata_errors/.test(error.message)
            ? "Your PC is running an older engine. Close it, reopen Start-Engine.bat to install the update, then reconnect and retry."
            : error.message;
        if (!videoWorkspaces.includes(activeTab)) alert(msg);
        enFeedback("", msg);
        if (!$("enJobProgress").hidden) enJobStatus(msg);
        else if (videoWorkspaces.includes(activeTab)) $("enInlineError").scrollIntoView({block:"nearest"});
    }).finally(() => {
        runningAction = false;
        currentJob = null;
        $("enInlineProgress").hidden = true;
        $("enJobDismiss").hidden = false;
        $("enInlineCancel").hidden = true;
        $("enInlineCancel").disabled = false;
    });
}

async function enRun(type, params, label = actions[type] || type) {
    const bar = $("enInlineProgress");
    bar.removeAttribute("value");
    bar.hidden = false;
    $("enJobProgress").hidden = false;
    $("enJobDismiss").hidden = true;
    enJobStatus(label+"…");
    const {id} = await enApi("/api/jobs", {method:"POST", body:{type,params}});
    currentJob = id;
    $("enInlineCancel").disabled = false;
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
            enJobStatus(label+" complete.");
            bar.value = 100;
            currentJob = null;
            $("enInlineCancel").hidden = true;
            return job.result;
        }
        bar.value = job.progress;
        enJobStatus(label+" · "+job.status+" · "+job.progress+"%");
        await new Promise(resolve => setTimeout(resolve, 750));
    }
}

async function enCancelCurrent() {
    if (!currentJob) return;
    $("enInlineCancel").disabled = true;
    try { await enApi("/api/jobs/"+currentJob+"/cancel", {method:"POST"}); }
    catch (error) {
        enFeedback("",error.message);
        enJobStatus(error.message);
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
        ckClearResults();
        $("ckInfo").textContent = "";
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

function ckSaveLanguage() {
    localStorage.setItem("office-caption-language",$("ckLanguage").value);
}

$("ckLanguage").value = localStorage.getItem("office-caption-language") === "id" ? "id" : "ms";

async function ckTranscribe(name = ckName(), language = $("ckLanguage").value) {
    const result = await enRun("transcribe",{path:name,language});
    const languageName = language === "id" ? "Indonesian" : "Malay";
    transcripts.set(name, {segments:result.segments, language, note:result.segments.length
        ? languageName+" · Whisper "+result.model+" · word timestamps"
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
        transcripts.set(name,{segments:result.segments,imported:true,note:"Imported "+file.name+". "+result.note});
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

function ckClearResults() {
    const results = $("ckResults");
    for (const video of results.querySelectorAll("video")) {
        video.pause();
        if (video.src.startsWith("blob:")) URL.revokeObjectURL(video.src);
    }
    results.replaceChildren();
}

function ckInputChanged(field) {
    if (field.id === "ckFile") $("ckUpload").value = "";
    else if (field.files.length) $("ckFile").value = "";
    ckPick();
}

async function ckAuto() {
    const upload = $("ckUpload"), library = $("ckFile"), generate = $("ckGenerate"), captionLanguage = $("ckLanguage");
    const file = upload.files[0];
    if (!file && !library.value) throw new Error("Choose a video file or select one from Media Library.");
    upload.disabled = library.disabled = generate.disabled = captionLanguage.disabled = true;
    try {
        if (file) {
            enFeedback("Adding video…");
            $("enJobProgress").hidden = false;
            $("enJobDismiss").hidden = true;
            $("enInlineProgress").removeAttribute("value");
            $("enInlineProgress").hidden = false;
            enJobStatus("Adding video to the local engine…");
            library.value = await lbUpload(file);
            upload.value = "";
            ckPick();
        }
        const name = ckName();
        if (!videoPattern.test(name)) throw new Error("Choose a video file.");
        const info = await probeSource(name);
        if (!info.has_video) throw new Error("This file has no video track.");
        mtEngine();
        const clipLength = Math.min(45,info.duration);
        if (clipLength < 0.5) throw new Error("Choose a video of at least 0.5 seconds.");
        const existing = transcripts.get(name);
        if (info.has_audio && !existing?.imported && existing?.language !== captionLanguage.value) {
            await ckTranscribe(name,captionLanguage.value);
        }
        const segments = transcripts.get(name)?.segments || [];
        let clips = [];
        if (clipLength === info.duration) {
            clips = [{start:0,end:clipLength}];
        } else {
            if (segments.length) {
                const result = await enRun("highlights",{
                    segments,count:3,min_duration:35,max_duration:45,use_llm:false
                });
                clips = result.clips;
            }
            if (!clips.length) {
                const result = await enRun("gameplay_scan",{source:name,target:60});
                clips = result.moments.slice(0,3).map(moment=>({
                    start:(moment.start+moment.end-clipLength)/2
                }));
            }
            clips = clips.reduce((windows,clip)=>{
                const start = Math.max(0,Math.min(clip.start,info.duration-clipLength));
                if (windows.some(window=>Math.abs(window.start-start)<clipLength/2)) return windows;
                return [...windows,{...clip,start,end:start+clipLength}];
            },[]);
        }
        if (!clips.length) throw new Error("No highlights found. Try another video or use Gameplay Montage under Advanced tools.");
        ckClearResults();
        let ready = 0;
        for (const [index, clip] of clips.entries()) {
            const output = await enRun("montage_render", {
                source:name,moments:[{start:clip.start,end:clip.end}],layout:"fit",segments
            }, `Exporting clip ${index+1} of ${clips.length}`);
            ckAddResult(output,clip,index);
            ready++;
        }
        const message = ready === 1 ? "1 clip ready." : `${ready} clips ready.`;
        enFeedback(message);
        enJobStatus(message);
        await lbRefresh();
    } finally {
        upload.disabled = library.disabled = generate.disabled = captionLanguage.disabled = false;
    }
}

function ckAddResult(output, clip, index) {
    const row = document.createElement("article");
    row.className = "en-clip";
    const title = document.createElement("strong");
    title.textContent = clip.text?.trim().split(/\s+/).slice(0,10).join(" ") || `Clip ${index+1}`;
    const time = document.createElement("small");
    time.textContent = `${Number(output.duration).toFixed(1)}s · 9:16`;
    const video = document.createElement("video");
    video.controls = video.playsInline = true;
    video.hidden = true;
    video.setAttribute("aria-label",`Preview clip ${index+1}`);
    const feedback = document.createElement("small");
    feedback.setAttribute("role","status");
    const name = basename(output.output);
    const preview = actionButton("Preview",async()=>{
        preview.disabled = true;
        feedback.textContent = "";
        try {
            if (video.hidden) {
                const url = await enBlob("outputs",name);
                if (!row.isConnected) { URL.revokeObjectURL(url); return; }
                mediaURL(video,url);
            }
            for (const other of $("ckResults").querySelectorAll("video")) if (other !== video) other.pause();
            await video.play();
        } catch (error) {
            if (error.name !== "AbortError") feedback.textContent = error.message;
        } finally {
            preview.disabled = false;
        }
    });
    const download = actionButton("Export MP4",async()=>{
        download.disabled = true;
        feedback.textContent = "";
        try { await enDownload("outputs",name); }
        catch (error) { feedback.textContent = error.message; }
        finally { download.disabled = false; }
    });
    const buttons = document.createElement("div");
    buttons.className = "en-row";
    buttons.append(preview,download);
    row.append(title,time,video,buttons,feedback);
    $("ckResults").append(row);
}

function validateRange(start,end,duration) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) throw new Error("Enter an end time greater than the start time.");
    if (end > duration+0.001) throw new Error("End time exceeds the "+duration.toFixed(3)+"s source.");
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


async function ckCloudFetch(path,options) {
    const response = await fetch("/api/cloud-clips"+path,options);
    const result = await response.json().catch(()=>null);
    if (response.status === 413) throw new Error(result?.error || "The direct upload was too large. Use a Google Drive link.");
    if (!response.ok || !result) throw new Error(result?.error || "Office couldn't read the response. Check the connection or sign in again.");
    return result;
}

function ckCloudStatus(message) {
    $("ckCloudStatus").textContent = message;
    $("ckCloudConnectionStatus").textContent = $("ckCloudReady").hidden ? message : "";
}

let ckCloudTimer, ckCloudRevision = 0;
const ckCloudRows = new Map();

function ckCloudSetResults(open) {
    $("ckCloudResults").hidden = !open;
    const toggle = $("ckCloudShow");
    toggle.textContent = open ? "Hide results" : "Show results";
    toggle.setAttribute("aria-expanded",String(open));
    if (!open) for (const video of $("ckCloudJobs").querySelectorAll("video")) video.pause();
}

async function ckCloudShowResults() {
    const open = $("ckCloudResults").hidden;
    ckCloudSetResults(open);
    if (open) await ckCloudRefresh();
}

let ckDriveRequest, ckDriveListedLink = "";
function ckDriveFolder(value) {
    try {
        const u = new URL(value);
        const id = u.pathname.match(/^\/drive\/(?:(?:u\/\d{1,4}|mobile)\/)?folders\/([\w-]{12,120})(?:\/view)?\/?$/)?.[1];
        const key = u.searchParams.get("resourcekey") || "";
        if (u.origin !== "https://drive.google.com" || u.username || u.password || !id || (key && !/^[\w-]{1,128}$/.test(key))) return "";
        return "https://drive.google.com/drive/folders/"+id+(key?"?resourcekey="+key:"");
    } catch { return ""; }
}

function ckDriveClear(form) {
    ckDriveRequest?.abort();
    ckDriveRequest = null;
    ckDriveListedLink = "";
    $("ckDriveBrowse").disabled = false;
    $("ckDrivePanel").hidden = true;
    $("ckDriveOpen").removeAttribute("href");
    $("ckDrivePick").replaceChildren();
    $("ckDrivePickLabel").hidden = true;
    $("ckDriveSubfolders").replaceChildren();
    $("ckDriveSubfolders").hidden = true;
    if (form) form.elements.authorized.checked = false;
}

async function ckDriveBrowseFolder(form, next) {
    if (next) form.elements.youtube.value = next;
    const folder = ckDriveFolder(form.elements.youtube.value.trim());
    if (!folder) {
        ckCloudStatus("Paste a Google Drive folder link first. For a direct MP4 link, select Generate clips.");
        return;
    }
    ckDriveClear(form);
    const controller = ckDriveRequest = new AbortController();
    $("ckDrivePanel").hidden = false;
    $("ckDriveBrowse").disabled = true;
    $("ckDriveOpen").href = folder;
    $("ckDriveStatus").textContent = "Reading folder…";
    ckCloudStatus("");
    try {
        const result = await ckCloudFetch("/drive-folder",{method:"POST",body:folder,signal:controller.signal});
        if (controller.signal.aborted) return;
        const videos = result.entries.filter(f=>f.kind==="video");
        const subfolders = result.entries.filter(f=>f.kind==="folder");
        const picker = $("ckDrivePick");
        if (videos.length) {
            picker.add(new Option("Choose an MP4 video",""));
            for (const file of videos) picker.add(new Option(file.name,file.url));
            $("ckDrivePickLabel").hidden = false;
        }
        const sub = $("ckDriveSubfolders");
        for (const entry of subfolders) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = "Folder: "+entry.name;
            button.addEventListener("click",()=>ckDriveBrowseFolder(form,entry.url));
            sub.append(button);
        }
        sub.hidden = !subfolders.length;
        ckDriveListedLink = folder;
        $("ckDriveStatus").textContent = (videos.length ? videos.length+" MP4 files found. Choose a video to clip." : "No MP4 files in this folder." )+
            (subfolders.length ? " Subfolder: "+subfolders.length+"." : "")+
            (result.truncated ? " The list was shortened. Open the folder in Drive to see all files." : "");
    } catch(error) {
        if (!controller.signal.aborted) $("ckDriveStatus").textContent = error.message;
    } finally {
        if (ckDriveRequest === controller) {
            ckDriveRequest = null;
            $("ckDriveBrowse").disabled = false;
        }
    }
}

const ckStyleInfo = {
    gaming:["MLBB / MOBA","Prioritizes audio cues for team fights and objectives.",false],
    gaming_facecam:["MLBB / MOBA · facecam","Team fights and objectives with the facecam on top.",true],
    open_world:["GTA / Open-world","Prioritizes cues for chases, crashes, stunts, and reactions.",false],
    open_world_facecam:["GTA / Open-world · facecam","Open-world moments with the facecam on top.",true],
    classic:["Classic","Simple cuts without extra titles.",false],
    reaction_split:["Reaction Split","Larger gameplay below the facecam, with a focus on reactions and bold captions.",true],
    creator_duo:["Creator Duo","A 50/50 split with captions that highlight each spoken word.",true],
    story_hook:["Story Hook","Opens with a real spoken quote, followed by captions.",true]
};

function ckClipStyle(form) {
    const preset = ckStyleInfo[form.elements.style.value] || ckStyleInfo.classic;
    $("ckClipCamLabel").hidden = !preset[2];
    $("ckClipCam").disabled = !preset[2];
    $("ckClipStyleHelp").textContent = preset[0]+": "+preset[1]+(preset[2]?" Choose the source facecam position, or select No facecam.":"");
}

function ckCloudReset(form) {
    form.reset();
    ckDriveClear(form);
    ckClipStyle(form);
    ckCloudStatus("Form cleared. Existing jobs and clips are unchanged.");
    form.elements.youtube.focus();
}

function ckCloudEditor(path,clip,video) {
    const panel = document.createElement("div");
    panel.className = "en-clip";
    panel.hidden = true;
    const heading = document.createElement("strong");
    heading.textContent = "Trim "+clip;
    const controls = document.createElement("div");
    controls.className = "ck-controls";
    const field = text => {
        const label = document.createElement("label");
        label.textContent = text;
        const input = document.createElement("input");
        input.type = "number";
        input.min = "0";
        input.step = "0.01";
        input.disabled = true;
        label.append(input);
        controls.append(label);
        return input;
    };
    const first = field("Start (seconds)"), last = field("End (seconds)");
    const message = document.createElement("p");
    message.className = "foot";
    message.setAttribute("role","status");
    let stopAt = null;
    const sync = () => {
        if (!Number.isFinite(video.duration) || !video.duration) return;
        first.max = last.max = video.duration.toFixed(2);
        if (!last.value) { first.value = "0"; last.value = last.max; }
        first.disabled = last.disabled = false;
        save.disabled = watch.disabled = from.disabled = to.disabled = false;
    };
    function range() {
        const start = first.valueAsNumber, end = Math.min(last.valueAsNumber,video.duration);
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end-start < .5) {
            message.textContent = "Choose valid start and end times (at least 0.5 seconds apart).";
            return null;
        }
        return {start,end};
    }
    const from = actionButton("Set start from playhead",()=>{first.value = video.currentTime.toFixed(2);});
    const to = actionButton("Set end from playhead",()=>{last.value = video.currentTime.toFixed(2);});
    const watch = actionButton("Preview trim",async()=>{
        const cut = range();
        if (!cut) return;
        stopAt = cut.end;
        video.currentTime = cut.start;
        try { await video.play(); } catch { message.textContent = "Press Play to continue the preview."; }
    });
    const save = actionButton("Download trimmed MP4",async()=>{
        const cut = range();
        if (!cut || save.disabled) return;
        save.disabled = true;
        video.pause();
        message.textContent = "Loading clip for browser trimming…";
        try {
            const [{trimClip}, response] = await Promise.all([import("/clip-tools/clip-trim.mjs"),fetch(path)]);
            if (!response.ok || !response.headers.get("content-type")?.startsWith("video/mp4")) {
                throw new Error("Could not load the MP4. Try downloading the original.");
            }
            const maxBytes = 128*1024*1024;
            if (Number(response.headers.get("content-length")) > maxBytes) {
                await response.body?.cancel();
                throw new Error("This clip exceeds 128 MiB. Download the original MP4 to edit it.");
            }
            const reader = response.body.getReader();
            const chunks = [];
            let size = 0;
            for (;;) {
                const {value,done} = await reader.read();
                if (done) break;
                size += value.byteLength;
                if (size > maxBytes) {
                    await reader.cancel();
                    throw new Error("This clip exceeds 128 MiB. Download the original MP4 to edit it.");
                }
                chunks.push(value);
            }
            const blob = await trimClip(new Blob(chunks,{type:"video/mp4"}),cut.start,cut.end,
                progress=>{message.textContent = "Trim MP4: "+Math.round(progress*100)+"%";});
            const local = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = local;
            a.download = clip.replace(/\.mp4$/,"-trim.mp4");
            document.body.append(a);
            a.click();
            a.remove();
            setTimeout(()=>URL.revokeObjectURL(local),60000);
            message.textContent = "Trimmed MP4 downloaded. The original is unchanged.";
        } catch(error) {
            message.textContent = error.message || "Trimming failed. You can still download the original.";
        } finally { save.disabled = false; }
    });
    save.disabled = watch.disabled = from.disabled = to.disabled = true;
    video.addEventListener("loadedmetadata",sync);
    video.addEventListener("timeupdate",()=>{
        if (stopAt !== null && video.currentTime >= stopAt) { video.pause(); stopAt = null; }
    });
    video.addEventListener("error",()=>{
        message.textContent = "Could not open the video. Try Preview again or open the MP4 on GitHub.";
    });
    controls.append(from,to,watch,save);
    panel.append(heading,controls,message);
    return {panel,sync};
}

const ckLocalHd = new Map();
async function ckCloudSendHD(tag, number, button) {
    const key = tag+":"+number;
    button.disabled = true;
    button.textContent = "Submitting export…";
    try {
        const result = await ckCloudFetch("/jobs/"+tag+"/hd/"+number,{method:"POST"});
        ckLocalHd.set(key,Date.now());
        button.textContent = result.status === "ready" ? "1080p ready" : "1080p queued";
        ckCloudStatus("1080p export submitted. Check back here for the result.");
        await ckCloudRefresh();
    } catch(error) {
        ckCloudStatus(error.message);
        button.disabled = false;
        button.textContent = "Render 1080p";
    }
}

const ckCollapsed = new Set(), ckSelection = new Map(), ckAvailable = new Map();
let ckZipBusy = false;
const ckJobTime = date=>new Date(date).toLocaleString("en");
function ckClipChoice(job,clip) {
    const number=String(parseInt(clip.slice(5),10)), high=job.exports?.[number]==="ready";
    const quality=job.fast?(high?"1080p":"720p"):"MP4";
    const path="/api/cloud-clips/jobs/"+job.tag+"/"+(high?"clip-hd-"+number+".mp4":clip);
    return {key:job.tag+":"+clip,number,quality,path,
        filename:job.tag+"-clip-"+number+(job.fast?(high?"-1080p":"-720p"):"")+".mp4",
        label:"Clip "+number+" · "+quality+" · "+ckJobTime(job.created)};
}
function ckBatchSelect(choices) {
    if (ckZipBusy || !choices.length) return;
    const deselect=choices.every(item=>ckSelection.has(item.key));
    for (const item of choices) {
        if(deselect) ckSelection.delete(item.key);
        else if(!ckSelection.has(item.key)) ckSelection.set(item.key,item);
    }
    ckSyncChecks(); ckRenderSelected();
}
function ckSelectAllResults() { ckBatchSelect(Array.from(ckAvailable.values()).flat()); }
// The API returns newest jobs first; ckAvailable contains only published MP4s.
function ckLatestReadyBatch(){return ckAvailable.values().next().value || [];}
function ckDownloadLatestBatch(){
    const clips=ckLatestReadyBatch();
    if(clips.length&&!ckZipBusy) return ckDownloadSelection(clips,"office-latest-batch");
}

function ckUpdateBatchControls() {
    const all=Array.from(ckAvailable.values()).flat();
    const overall=$("ckSelectAllResults"),bar=$("ckResultsSelectBar"),latest=$("ckLatestBatchDownload");
    if(latest){
        const batch=ckLatestReadyBatch();
        latest.disabled=ckZipBusy||!batch.length;
        latest.textContent="Download latest batch"+(batch.length?" ("+batch.length+")":"");
    }
    if (overall && bar) {
        bar.hidden=!all.length;
        overall.disabled=ckZipBusy || !all.length;
        overall.textContent=(all.length&&all.every(item=>ckSelection.has(item.key))?"Deselect all results":"Select all results")+" ("+all.length+")";
    }
    for(const button of $("ckCloudJobs").querySelectorAll("button[data-ck-group-select]")) {
        const choices=ckAvailable.get(button.dataset.ckGroupSelect) || [];
        button.disabled=ckZipBusy || !choices.length;
        button.textContent=(choices.length&&choices.every(item=>ckSelection.has(item.key))?"Deselect all":"Select all")+" ("+choices.length+")";
    }
}
function ckSyncChecks() {
    for (const box of $("ckCloudJobs").querySelectorAll("input[data-ck-key]")) {
        box.checked = ckSelection.has(box.dataset.ckKey);
        box.disabled = ckZipBusy;
    }
}
function ckRenderSelected() {
    ckUpdateBatchControls();
    const panel = $("ckSelection");
    if (!panel) return;
    panel.hidden = !ckSelection.size;
    $("ckSelectionCount").textContent = ckSelection.size+" selected";
    $("ckSelectionDownload").disabled = ckZipBusy || !ckSelection.size;
    $("ckSelectionClear").disabled = ckZipBusy;
    const list = $("ckSelectionList");
    list.replaceChildren();
    for (const [key,item] of ckSelection) {
        const li = document.createElement("li");
        const remove = actionButton(item.label+" ×",()=>{
            ckSelection.delete(key); ckSyncChecks(); ckRenderSelected();
        });
        remove.setAttribute("aria-label","Remove "+item.label);
        remove.disabled = ckZipBusy;
        li.append(remove);
        list.append(li);
    }
}
function ckClearSelection() {
    if(ckZipBusy) return;
    ckSelection.clear(); ckSyncChecks(); ckRenderSelected();
}
async function ckDownloadSelection(choices=null,prefix="office-clips") {
    const selected = choices?Array.from(choices):Array.from(ckSelection.values());
    if (ckZipBusy || !selected.length) return;
    const msg = $("ckSelectionStatus");
    const filename = prefix+"-"+new Date().toISOString().slice(0,10)+".zip";
    let output, picker;
    ckZipBusy = true; ckSyncChecks(); ckRenderSelected();
    try {
        // Ask before awaiting anything else, while the click still grants permission.
        if (typeof window.showSaveFilePicker === "function") {
            try {
                picker = await window.showSaveFilePicker({suggestedName:filename,types:[
                    {description:"ZIP archive",accept:{"application/zip":[".zip"]}}
                ]});
            } catch(error) {
                if (error.name !== "SecurityError" && error.name !== "NotSupportedError") throw error;
            }
        }
        if (picker) output = await picker.createWritable();
        const {writeClipZip} = await import("/clip-tools/clip-zip.mjs");
        const parts = [];
        const entries = selected.map(item=>({name:item.filename,open:async()=>{
            const response = await fetch(item.path+"?download=1",{cache:"no-store"});
            if (!response.ok || !response.body || !response.headers.get("content-type")?.startsWith("video/mp4")) {
                await response.body?.cancel().catch(()=>{});
                throw new Error("Could not download "+item.label+". Try again or download it individually.");
            }
            return response.body;
        }}));
        await writeClipZip(entries,output ? bytes=>output.write(bytes) : bytes=>{parts.push(bytes);},
            (i,total)=>{msg.textContent="Preparing clip "+i+" of "+total+"…";});
        if (output) { await output.close(); output=null; }
        else {
            const anchor = document.createElement("a");
            anchor.href = URL.createObjectURL(new Blob(parts,{type:"application/zip"}));
            anchor.download=filename;
            document.body.append(anchor); anchor.click(); anchor.remove();
            setTimeout(()=>URL.revokeObjectURL(anchor.href),60000);
        }
        msg.textContent = "ZIP ready: "+selected.length+" "+(selected.length===1?"clip.":"clips.");
    } catch(error) {
        if (output) await output.abort().catch(()=>{});
        msg.textContent=error.name==="AbortError"?"Download cancelled.":error.message;
    } finally { ckZipBusy=false; ckSyncChecks(); ckRenderSelected(); }
}

let ckDeleteTarget = null, ckDeleteBusy = false;
function ckOpenDelete(job) {
    if (ckDeleteBusy || !job.canDelete) return;
    if (ckZipBusy) { ckCloudStatus("Wait for the ZIP download to finish before deleting a group."); return; }
    if (Array.from(ckLocalHd.keys()).some(key=>key.startsWith(job.tag+":"))) {
        ckCloudStatus("An HD export has just been submitted. Wait for it to finish before deleting."); return;
    }
    ckDeleteTarget = job.tag;
    $("ckDeleteDetails").textContent = ckJobTime(job.created)+" · "+
        (job.clips.length ? job.clips.length+(job.clips.length===1?" clip":" clips") : "No finished clips");
    $("ckDeleteStatus").textContent = "";
    $("ckDeleteDialog").showModal();
}

async function ckDeleteGroup() {
    const dialog = $("ckDeleteDialog"), tag = ckDeleteTarget;
    if (!dialog.open || ckDeleteBusy || !tag) return;
    const confirm = $("ckDeleteConfirm"), cancel = $("ckDeleteCancel"), error = $("ckDeleteStatus");
    ckDeleteBusy = confirm.disabled = cancel.disabled = true;
    confirm.textContent = "Deleting…";
    error.textContent = "";
    try {
        const result = await ckCloudFetch("/jobs/"+tag,{method:"DELETE",headers:{"X-Office-Confirm-Delete":tag}});
        if (result.deleted !== true || result.tag !== tag) throw new Error("Deletion was not confirmed. Refresh the results before trying again.");
        dialog.close();
        ckDeleteTarget = null;
        ckCloudRows.get(tag)?.element.remove();
        ckCloudRows.delete(tag);
        ckAvailable.delete(tag);
        ckCollapsed.delete(tag);
        for (const key of ckSelection.keys()) if (key.startsWith(tag+":")) ckSelection.delete(key);
        ckRenderSelected();
        ckCloudStatus("Job group deleted.");
        await ckCloudRefresh();
    } catch(e) {
        error.textContent=e.message;
    } finally {
        ckDeleteBusy = confirm.disabled = cancel.disabled = false;
        confirm.textContent = "Delete group";
    }
}

function ckCloudRow(job) {
    const row = document.createElement("article");
    row.className = "en-clip ck-job-card";
    const head = document.createElement("div"), meta = document.createElement("div");
    head.className = "ck-job-head"; meta.className = "ck-job-meta";
    const label = document.createElement("strong");
    label.textContent = ckJobTime(job.created);
    const group = document.createElement("div");
    group.className = "ck-job-content";
    group.id = "ck-group-"+job.tag;
    const status = {ready:"Ready",queued:"Queued",pending:"Waiting",in_progress:"Running",failure:"Failed",cancelled:"Cancelled",waiting:"Waiting",requested:"Queued"};
    const state = status[job.status] || job.status;
    const runLink = Number.isSafeInteger(Number(job.run)) && Number(job.run)>0;
    const dot = document.createElement(runLink?"a":"span");
    dot.className = "ck-job-indicator";
    dot.setAttribute("data-state",job.status);
    const light = document.createElement("span");
    light.className = "ck-job-dot"; light.setAttribute("aria-hidden","true");
    const stateText = document.createElement("span");
    stateText.textContent = state;
    dot.append(light,stateText);
    if (runLink) {
        dot.href = "https://github.com/Hfzdnshah/office-cloud-jobs/actions/runs/"+Number(job.run);
        dot.target = "_blank"; dot.rel = "noopener noreferrer";
        const arrow = document.createElement("span");
        arrow.textContent = "↗"; arrow.setAttribute("aria-hidden","true"); dot.append(arrow);
        dot.title = (job.stage || state)+" · Open live GitHub job";
        dot.setAttribute("aria-label",state+" — Open live GitHub job");
    }
    const toggle = actionButton("Collapse group",()=>{
        if (group.hidden) ckCollapsed.delete(job.tag);
        else {
            ckCollapsed.add(job.tag);
            for(const player of group.querySelectorAll("video"))player.pause();
        }
        applyCollapse();
    });
    const applyCollapse = ()=>{
        group.hidden = ckCollapsed.has(job.tag);
        row.setAttribute("data-collapsed",String(group.hidden));
        toggle.textContent = group.hidden ? "Expand group"+(job.clips.length?" ("+job.clips.length+")":"") : "Collapse group";
        toggle.setAttribute("aria-expanded",String(!group.hidden));
    };
    toggle.setAttribute("aria-controls",group.id);
    applyCollapse();
    meta.append(dot,toggle);
    if (job.canDelete) {
        const remove = actionButton("Delete…",()=>ckOpenDelete(job));
        remove.className = "ck-delete-action";
        remove.setAttribute("aria-label","Delete job group from "+ckJobTime(job.created));
        meta.append(remove);
    }
    head.append(label,meta);
    row.append(head,group);
    if (job.preset || job.requested || job.fast) {
        const chip = document.createElement("span");
        chip.className = "foot";
        const name = ckStyleInfo[job.preset]?.[0] || "";
        const count = job.requested ? (job.status === "ready" ? job.clips.length+" of "+job.requested+" clips" : job.requested+" clips requested") : "";
        chip.textContent = [name,count,job.fast?"Fast Preview · 720p":""].filter(Boolean).join(" · ");
        group.append(chip);
    }
    if (job.stage || job.error) {
        const detail = document.createElement("p");
        detail.className = job.error ? "en-bad" : "foot";
        detail.textContent = job.error || job.stage;
        group.append(detail);
    }
    if (job.status === "failure" && job.sourceBlocked === "youtube") {
        const recover = actionButton("Use MP4 or Drive",()=>{
            const form = $("ckCloudForm");
            form.scrollIntoView({block:"center"});
            form.elements.youtube.focus();
            ckCloudStatus("Choose an MP4 or paste a Drive link. Your clip settings are preserved.");
        });
        group.append(recover);
    }
    if (job.clips.length) {
        const controls=document.createElement("div");
        controls.className="en-row ck-group-selection";
        const select=actionButton("Select all ("+job.clips.length+")",()=>{
            ckBatchSelect(ckAvailable.get(job.tag)||[]);
        });
        select.setAttribute("data-ck-group-select",job.tag);
        select.title="Toggle all clips in this group";
        controls.append(select);
        group.append(controls);
    }
    for (const clip of job.clips) {
        const path = "/api/cloud-clips/jobs/"+job.tag+"/"+clip;
        const actions = document.createElement("div");
        actions.className = "ck-clip-item";
        const video = document.createElement("video");
        video.hidden = true;
        video.controls = video.playsInline = true;
        const preview = actionButton("Preview "+clip,()=>{
            if (!video.src || video.error) video.src = path;
            video.hidden = !video.hidden;
            preview.setAttribute("aria-expanded",String(!video.hidden));
            if (video.hidden) video.pause();
        });
        preview.setAttribute("aria-expanded","false");
        const link = document.createElement("a");
        link.href = path+"?download=1";
        link.textContent = job.fast ? "Download 720p" : "Export MP4";
        let editor;
        const edit = actionButton("Edit clip",()=>{
            if (!editor) {
                editor = ckCloudEditor(path,clip,video);
                video.after(editor.panel);
            }
            editor.panel.hidden = !editor.panel.hidden;
            edit.setAttribute("aria-expanded",String(!editor.panel.hidden));
            if (editor.panel.hidden) return;
            if (!video.src || video.error) video.src = path;
            video.hidden = false;
            preview.setAttribute("aria-expanded","true");
            editor.sync();
        });
        edit.setAttribute("aria-expanded","false");
        actions.append(preview,link,edit);
        const entry=ckClipChoice(job,clip);
        const {key,number,quality}=entry;
        const hdStatus=job.exports?.[number];
        const choice = document.createElement("input");
        choice.type = "checkbox";
        choice.setAttribute("data-ck-key",key);
        choice.checked = ckSelection.has(key);
        choice.disabled = ckZipBusy;
        const choose = document.createElement("label");
        choose.className = "ck-clip-check";
        const chooseText = document.createElement("span");
        chooseText.textContent = "Clip "+number;
        choose.append(choice,chooseText);
        choice.setAttribute("aria-label","Select clip "+number+" ("+quality+") from "+ckJobTime(job.created));
        choice.addEventListener("change",()=>{
            if (choice.checked) ckSelection.set(key,entry);
            else ckSelection.delete(key);
            ckRenderSelected();
        });
        actions.insertBefore(choose,actions.children[0] || null);
        if (hdStatus === "ready") {
            const hdLink = document.createElement("a");
            hdLink.href = "/api/cloud-clips/jobs/"+job.tag+"/clip-hd-"+number+".mp4?download=1";
            hdLink.textContent = "Download 1080p";
            actions.append(hdLink);
        } else if (hdStatus) {
            const key = job.tag+":"+number;
            const localPending = (Date.now() - (ckLocalHd.get(key) || 0)) < 45000;
            const pending = hdStatus === "pending" || localPending;
            const exportButton = actionButton(pending?"Rendering 1080p":hdStatus==="failed"?"Retry 1080p render":"Render 1080p",
                ()=>ckCloudSendHD(job.tag,number,exportButton));
            exportButton.disabled = pending;
            actions.append(exportButton);
        }
        group.append(actions,video);
    }
    if (job.clips.length && /^office-job-[0-9a-f]{32}$/.test(job.tag)) {
        const fallback = document.createElement("a");
        fallback.className = "foot";
        fallback.href = "https://github.com/Hfzdnshah/office-cloud-jobs/releases/tag/"+job.tag;
        fallback.textContent = "Open private MP4s on GitHub";
        group.append(fallback);
    }
    return row;
}

async function ckCloudRefresh() {
    clearTimeout(ckCloudTimer);
    const revision = ++ckCloudRevision;
    let refreshAgain = false;
    try {
        const {connected} = await ckCloudFetch("/connection");
        if (revision !== ckCloudRevision) return;
        $("ckCloudReady").hidden = !connected;
        $("ckCloudConnect").hidden = connected;
        if (!connected) return;
        const {jobs} = await ckCloudFetch("/jobs");
        if (revision !== ckCloudRevision) return;
        const container = $("ckCloudJobs");
        const current = new Set(jobs.map(job=>job.tag));
        ckAvailable.clear();
        for(const job of jobs) if(job.clips.length)ckAvailable.set(job.tag,job.clips.map(clip=>ckClipChoice(job,clip)));
        for (const [id,entry] of ckCloudRows) {
            if (current.has(id)) continue;
            entry.element.remove();
            ckCloudRows.delete(id);
        }
        for (const job of jobs) {
            for (const [number,state] of Object.entries(job.exports || {})) {
                const key = job.tag+":"+number;
                if (state === "ready" || state === "pending" || Date.now()-(ckLocalHd.get(key)||0)>=45000) ckLocalHd.delete(key);
            }
            const signature = JSON.stringify(job)+":"+Array.from(ckLocalHd.keys()).filter(k=>k.startsWith(job.tag+":")).join(",");
            const previous = ckCloudRows.get(job.tag);
            if (previous?.signature === signature) continue;
            const element = ckCloudRow(job);
            if (previous) previous.element.replaceWith(element);
            else {
                const index = jobs.indexOf(job);
                container.insertBefore(element,container.children[index] || null);
            }
            ckCloudRows.set(job.tag,{signature,element});
        }
        ckUpdateBatchControls();
        $("ckCloudEmpty").hidden = jobs.length > 0;
        $("ckCloudRefreshError").hidden = true;
        refreshAgain = ckLocalHd.size > 0 || jobs.some(job=>["queued","pending","in_progress","waiting","requested"].includes(job.status) || Object.values(job.exports || {}).includes("pending"));
    } catch(error) {
        if (revision !== ckCloudRevision) return;
        $("ckCloudRefreshError").textContent = error.message;
        $("ckCloudRefreshError").hidden = false;
        refreshAgain = !$("ckCloudReady").hidden;
    } finally {
        if (refreshAgain && revision === ckCloudRevision && activeTab === "clipper" && !document.hidden) {
            ckCloudTimer = setTimeout(ckCloudRefresh,15000);
        }
    }
}

document.addEventListener("visibilitychange",()=>{
    if (document.hidden) clearTimeout(ckCloudTimer);
    else if (activeTab === "clipper") ckCloudRefresh();
});

async function ckCloudConnect(form) {
    const field = form.elements.token, token = field.value.trim();
    field.value = "";
    ckCloudStatus("Checking GitHub connection…");
    try {
        await ckCloudFetch("/connection",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({token})});
        ckCloudStatus("GitHub connected.");
        await ckCloudRefresh();
    } catch(error) { ckCloudStatus(error.message); }
}

async function ckCloudDisconnect() {
    try {
        await ckCloudFetch("/connection",{method:"DELETE"});
        $("ckCloudJobs").replaceChildren();
        ckCloudRows.clear();
        ckAvailable.clear();
        ckSelection.clear(); ckCollapsed.clear(); ckRenderSelected();
        $("ckCloudRefreshError").hidden = true;
        ckCloudStatus("GitHub disconnected.");
        await ckCloudRefresh();
    } catch(error) { ckCloudStatus(error.message); }
}

async function ckCloudSubmit(form) {
    let link = form.elements.youtube.value.trim();
    const file = form.elements.file.files[0], folder = ckDriveFolder(link);
    if (folder) {
        if (ckDriveListedLink !== folder || !$("ckDrivePick").value) {
            ckCloudStatus("Select Browse Drive folder and choose one MP4 before generating clips.");
            return;
        }
        link = $("ckDrivePick").value;
    }
    if ((!link && !file) || (link && file)) {
        ckCloudStatus("Choose one source: an MP4 file or a Google Drive file link.");
        return;
    }
    if (link) {
        let host;
        try { host = new URL(link).hostname; } catch {}
        if (host !== "drive.google.com") {
            ckCloudStatus("No job submitted. Replace the YouTube link with an MP4 or a Google Drive file link.");
            return;
        }
    }
    const duration = form.elements.duration?.value ?? "";
    const count = form.elements.count?.value ?? "";
    const camera = ckStyleInfo[form.elements.style.value]?.[2] ? form.elements.camera?.value : "";
    if (count && !/^(?:[1-9]|10)$/.test(count)) {
        ckCloudStatus("Choose between 1 and 10 clips.");
        return;
    }
    if (duration && (!/^\d{2}$/.test(duration) || +duration < 10 || +duration > 60)) {
        ckCloudStatus("Choose a clip length between 10 and 60 seconds.");
        return;
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    ckCloudStatus("Submitting job… Wait for confirmation before closing this tab.");
    const query = new URLSearchParams({language:form.elements.language?.value || $("ckLanguage").value,style:form.elements.style.value});
    if (duration) query.set("duration",duration);
    if (count) query.set("count",count);
    if (form.elements.quality?.value === "preview") query.set("quality","preview");
    if (camera) query.set("camera",camera);
    try {
        if (link) query.set("drive",link);
        else query.set("ext",file.name.split(".").at(-1));
        await ckCloudFetch("/jobs?"+query,{method:"POST",body:file || undefined});
        form.reset();
        ckDriveClear(form);
        ckClipStyle(form);
        ckCloudSetResults(true);
        ckCloudStatus("Job submitted. You can close this tab and check the results later.");
        await ckCloudRefresh();
    } catch(error) { ckCloudStatus(error.message); }
    finally { button.disabled = false; }
}
