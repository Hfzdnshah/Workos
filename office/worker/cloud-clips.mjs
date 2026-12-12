const CK_REPO = "Hfzdnshah/office-cloud-jobs";
const CK_API = "https://api.github.com/repos/" + CK_REPO;
const CK_STYLES = ["classic","gaming","gaming_facecam","open_world","open_world_facecam","reaction_split","creator_duo","story_hook"];
const CK_CAMERAS = ["bottom_left","bottom_right","top_left","top_right","none"];
const CK_OUTPUT = /^clip-(?:[1-9]|10)\.mp4$/;
const ckHex = bytes => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2,"0")).join("");
const ckBytes = hex => Uint8Array.from(hex.match(/../g), n => parseInt(n,16));
const ckText = text => new TextEncoder().encode(text);

async function ckCloudKey(env) {
    if (!/^[a-f0-9]{64}$/.test(env.CLOUD_CLIP_KEY || "")) return null;
    return crypto.subtle.importKey("raw",ckBytes(env.CLOUD_CLIP_KEY),"AES-GCM",false,["encrypt","decrypt"]);
}

async function ckGit(token, url, options = {}) {
    const response = await fetch(url,{
        signal:AbortSignal.timeout(90000),...options,redirect:"manual",headers:{
            Authorization:"Bearer "+token,Accept:"application/vnd.github+json",
            "User-Agent":"AI-Command-Office","X-GitHub-Api-Version":"2022-11-28",...options.headers
        }
    });
    if (response.ok || response.status === 302) return response;
    if (response.status === 401 || response.status === 403 || response.status === 404) {
        throw new Error("GitHub denied this operation ("+response.status+"). Check the token and access to the private runner.");
    }
    throw Object.assign(new Error("GitHub returned "+response.status+"."),{status:response.status});
}
const ckGitJson = (token,url,body) => ckGit(token,url,{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)
});

async function ckUploadSource(token,releaseId,ext,source,size) {
    const uploadUrl = "https://uploads.github.com/repos/"+CK_REPO+"/releases/"+releaseId+"/assets?name=source."+ext;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(300000)]);
    // Cloudflare sets Content-Length automatically for a FixedLengthStream.
    // Stream chunks into GitHub rather than buffering the video in the Worker.
    const fixed = typeof FixedLengthStream === "function" ? new FixedLengthStream(size) : null;
    const sending = ckGit(token,uploadUrl,{
        method:"POST",signal,headers:{"Content-Type":"application/octet-stream","Content-Length":String(size)},body:fixed?.readable || source
    });
    try {
        const [response] = await Promise.all([sending,fixed ? source.pipeTo(fixed.writable,{signal}) : undefined]);
        if (response.status !== 201) throw new Error("GitHub did not confirm the source upload.");
        await response.body?.cancel().catch(()=>{});
    } catch(error) {
        controller.abort();
        throw error;
    }
}


function ckYouTube(value) {
    try {
        const u = new URL(value);
        if (!["http:","https:"].includes(u.protocol) || u.username || u.password || u.port) return "";
        const path = u.pathname.split("/").filter(Boolean);
        let id;
        if (u.hostname === "youtu.be" && path.length === 1) id = path[0];
        if (["youtube.com","www.youtube.com","m.youtube.com"].includes(u.hostname)) {
            if (path.length === 1 && path[0] === "watch") id = u.searchParams.get("v");
            if (path.length === 2 && ["shorts","live"].includes(path[0])) id = path[1];
        }
        return id && /^[\w-]{11}$/.test(id) ? "https://www.youtube.com/watch?v="+id : "";
    } catch { return ""; }
}

function ckDriveId(value) {
    try {
        const u = new URL(value);
        if (u.origin !== "https://drive.google.com" || u.username || u.password) return "";
        return u.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]{12,120})(?:\/(?:view|preview))?\/?$/)?.[1] || "";
    } catch { return ""; }
}

// Google's anonymous embedded folder view exposes only entries already
// accessible without an account. Never send cookies or follow a login redirect.
function ckFolderLink(value) {
    if (typeof value !== "string" || value.length > 1000) return null;
    try {
        const u = new URL(value);
        if (u.origin !== "https://drive.google.com" || u.username || u.password) return null;
        const id = u.pathname.match(/^\/drive\/(?:(?:u\/\d{1,4}|mobile)\/)?folders\/([\w-]{12,120})(?:\/view)?\/?$/)?.[1];
        const key = u.searchParams.get("resourcekey") || "";
        if (!id || (key && !/^[\w-]{1,128}$/.test(key))) return null;
        const link = "https://drive.google.com/drive/folders/"+id+(key?"?resourcekey="+key:"");
        return {id,key,link};
    } catch { return null; }
}

function ckDriveDecode(text) {
    const entities = {amp:"&",lt:"<",gt:">",quot:'"',apos:"'",nbsp:" "};
    return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(all,code)=>{
        if (code[0] !== "#") return entities[code.toLowerCase()] ?? all;
        const hex = code[1]?.toLowerCase() === "x";
        const point = Number.parseInt(code.slice(hex?2:1),hex?16:10);
        return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : "\ufffd";
    });
}

function ckParseDriveFolder(html) {
    if (!/<div\b[^>]*\bid=["']flip-contents["']/i.test(html)) return null;
    const entries = [], seen = new Set(), max = 150;
    let truncated = false;
    for (const m of html.matchAll(/<a\s+[^>]*?\bhref\s*=\s*(?:"([^"]{1,1000})"|'([^']{1,1000})')[^>]*>([\s\S]*?)<\/a>/gi)) {
        const href = ckDriveDecode(m[1] || m[2]);
        const folder = ckFolderLink(href), file = ckDriveId(href);
        if (!folder && !file) continue;
        const title = m[3].match(/<div\s+class=["']flip-entry-title["'][^>]*>([^<]{1,2048})<\/div>/i)?.[1];
        if (!title) continue;
        const name = ckDriveDecode(title).trim().slice(0,500);
        // Existing anonymous runner accepts MP4 sources; don't list docs/shortcuts.
        if (!name || (!folder && !/\.mp4$/i.test(name))) continue;
        const id = folder?.id || file;
        if (seen.has(id)) continue;
        seen.add(id);
        if (entries.length === max) { truncated = true; break; }
        entries.push({name,kind:folder?"folder":"video",url:folder?.link || "https://drive.google.com/file/d/"+file+"/view"});
    }
    return {entries,truncated};
}

async function ckReadDriveFolder(request) {
    if (request.method !== "POST") return json({error:"Method not allowed"},405);
    // Use a bounded body so resource keys aren't written into request URLs.
    const readerInput = request.body?.getReader();
    if (!readerInput) return json({error:"Paste a valid Google Drive folder link."},400);
    const decoder = new TextDecoder();
    let input = "", bytes = 0;
    while (true) {
        const {value,done} = await readerInput.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 1000) {
            await readerInput.cancel();
            return json({error:"The folder link is too long."},413);
        }
        input += decoder.decode(value,{stream:true});
    }
    const folder = ckFolderLink((input+decoder.decode()).trim());
    if (!folder) return json({error:"Paste a valid Google Drive folder link."},400);
    const google = new URL("https://drive.google.com/embeddedfolderview");
    google.searchParams.set("id",folder.id);
    if (folder.key) google.searchParams.set("resourcekey",folder.key);
    const needsAccess = "Office cannot open this folder without signing in. Open it in Drive and upload the MP4 without changing sharing settings.";
    try {
        const response = await fetch(google,{redirect:"manual",signal:AbortSignal.timeout(10000),headers:{Accept:"text/html"}});
        if (!response.ok) {
            await response.body?.cancel();
            if ([301,302,303,307,308,401,403,404].includes(response.status)) return json({error:needsAccess},403);
            return json({error:"Google Drive is unavailable. Try again or use an MP4 link."},502);
        }
        if (!response.body || !response.headers.get("content-type")?.startsWith("text/html")) {
            await response.body?.cancel();
            return json({error:"Google Drive did not return a file list. Open the folder in Drive to choose a file."},502);
        }
        const reader = response.body.getReader(), decode = new TextDecoder();
        let html = "", size = 0;
        while (true) {
            const {value,done} = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 2_000_000) {
                await reader.cancel();
                return json({error:"The folder listing is too large. Try a subfolder or an MP4 link."},422);
            }
            html += decode.decode(value,{stream:true});
        }
        const list = ckParseDriveFolder(html+decode.decode());
        if (!list) return json({error:"Office could not read this folder. Open it in Drive or use an MP4 link."},502);
        return json(list);
    } catch {
        return json({error:"Office could not read the Drive folder. Try again or use an MP4 link."},502);
    }
}

// Use manual redirects on all Worker compatibility dates. Never send the
// GitHub token to the release CDN or expose its signed URL to the client.
const CK_MEDIA_HOSTS = new Set([
    "release-assets.githubusercontent.com",
    "objects.githubusercontent.com",
    "github-releases.githubusercontent.com"
]);
const ckMediaRedirect = status => [301,302,303,307,308].includes(status);
function ckMediaLocation(value,base) {
    if (!value) return null;
    try {
        const url = new URL(value,base);
        if (url.protocol === "https:" && !url.port && !url.username &&
            !url.password && CK_MEDIA_HOSTS.has(url.hostname)) return url;
    } catch {}
    return null;
}

async function ckMediaResponse(token,asset,range,download) {
    const rangeHeaders = range ? {Range:range} : {};
    let stage = "github-api";
    try {
        let media = await fetch(CK_API+"/releases/assets/"+asset.id,{
            redirect:"manual",signal:AbortSignal.timeout(90000),headers:{
                ...rangeHeaders,Authorization:"Bearer "+token,
                Accept:"application/octet-stream","User-Agent":"AI-Command-Office",
                "X-GitHub-Api-Version":"2022-11-28"
            }
        });
        let location;
        for (let hop=0; ckMediaRedirect(media.status) && hop<3; hop++) {
            stage = "release-redirect";
            location = ckMediaLocation(media.headers.get("location"),location);
            await media.body?.cancel().catch(()=>{});
            if (!location) throw new Error("Rejected redirect");
            stage = "release-cdn";
            media = await fetch(location.href,{
                redirect:"manual",signal:AbortSignal.timeout(90000),headers:rangeHeaders
            });
        }
        if (media.status === 416) {
            const headers = {"Cache-Control":"private, no-store"};
            const contentRange = media.headers.get("content-range");
            if (contentRange) headers["Content-Range"] = contentRange;
            await media.body?.cancel().catch(()=>{});
            return new Response(null,{status:416,headers});
        }
        const contentType = media.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
        if (![200,206].includes(media.status) || !media.body ||
            !["application/octet-stream","video/mp4"].includes(contentType)) {
            console.warn("cloud-clip-media:",stage,media.status,"invalid-response");
            await media.body?.cancel().catch(()=>{});
            return json({error:"Office could not retrieve the MP4. Try the private release on GitHub."},502);
        }
        const output = new Headers({"Content-Type":"video/mp4","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});
        for (const name of ["Content-Length","Content-Range","Accept-Ranges"]) {
            const value = media.headers.get(name);
            if (value) output.set(name,value);
        }
        if (download) output.set("Content-Disposition",'attachment; filename="'+asset.name+'"');
        return new Response(media.body,{status:media.status,headers:output});
    } catch {
        console.warn("cloud-clip-media:",stage,"request-failed");
        return json({error:"Office could not retrieve the MP4. Try the private release on GitHub."},502);
    }
}

function ckJobDeletable(release,runs) {
    if (!/^office-job-[0-9a-f]{32}$/.test(release.tag_name) || !Array.isArray(release.assets) || !Array.isArray(runs)) return false;
    const tag = release.tag_name;
    if (runs.some(run=>(run.display_title === tag || String(run.display_title || "").startsWith(tag+"-hd-")) && run.status !== "completed")) return false;
    return release.name === "Office clip submission failed" ||
        release.assets.some(asset=>asset.name === "clips.json") ||
        runs.some(run=>run.display_title === tag && run.status === "completed");
}

async function ckCloudApi(request,env,user,url) {
    const route = url.pathname.slice("/api/cloud-clips".length);
    if (request.method !== "GET" && request.headers.get("origin") !== url.origin) return json({error:"Origin denied"},403);
    if (route === "/drive-folder") return ckReadDriveFolder(request);
    const key = await ckCloudKey(env);
    if (!key) return json({error:"Cloud Clipper is unavailable."},503);
    const row = await env.DB.prepare("SELECT ciphertext,iv FROM cloud_clip_connections WHERE user_id=?").bind(user).first();
    const aad = ckText("cloud-clip:"+user);
    if (route === "/connection") {
        if (request.method === "GET") return json({connected:!!row});
        if (request.method === "DELETE") {
            await env.DB.prepare("DELETE FROM cloud_clip_connections WHERE user_id=?").bind(user).run();
            return json({connected:false});
        }
        if (request.method !== "PUT") return json({error:"Method not allowed"},405);
        const {token} = await request.json();
        if (typeof token !== "string" || !/^github_pat_[A-Za-z0-9_]{30,255}$/.test(token)) return json({error:"Use a fine-grained GitHub token."},400);
        const repo = await (await ckGit(token,CK_API)).json();
        if (repo.private !== true) return json({error:"The runner repository must be private."},409);
        await ckGit(token,CK_API+"/actions/workflows/clip.yml");
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const data = await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad},key,ckText(token));
        await env.DB.prepare("INSERT INTO cloud_clip_connections(user_id,ciphertext,iv) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET ciphertext=excluded.ciphertext,iv=excluded.iv")
            .bind(user,ckHex(data),ckHex(iv)).run();
        return json({connected:true});
    }
    if (!row) return json({error:"Connect GitHub in Cloud Clipper first."},409);
    const token = new TextDecoder().decode(await crypto.subtle.decrypt({
        name:"AES-GCM",iv:ckBytes(row.iv),additionalData:aad
    },key,ckBytes(row.ciphertext)));
    const prefix = "office-job-"+ckHex(await crypto.subtle.sign("HMAC",
        await crypto.subtle.importKey("raw",ckBytes(env.CLOUD_CLIP_KEY),{name:"HMAC",hash:"SHA-256"},false,["sign"]),aad)).slice(0,16);

    if (route === "/jobs" && request.method === "POST") {
        const language = url.searchParams.get("language");
        if (!["ms","id","en"].includes(language)) return json({error:"Choose Malay, Indonesian, or English."},400);
        const rawLink = url.searchParams.get("youtube") || "";
        const youtube = rawLink && ckYouTube(rawLink);
        const rawDrive = url.searchParams.get("drive") || "";
        const drive = rawDrive && ckDriveId(rawDrive);
        const style = url.searchParams.get("style") || "classic";
        const rawDuration = url.searchParams.get("duration");
        const duration = rawDuration === null || rawDuration === "" ? 0 : Number(rawDuration);
        if (rawDuration && (!/^\d{2}$/.test(rawDuration) || duration < 10 || duration > 60)) {
            return json({error:"Choose a clip length between 10 and 60 seconds."},400);
        }
        if (!CK_STYLES.includes(style)) return json({error:"Invalid clip style."},400);
        const quality = url.searchParams.get("quality") || "standard";
        if (!["standard","preview"].includes(quality)) return json({error:"Invalid processing mode."},400);
        const preview = quality === "preview";
        const count = url.searchParams.get("count") || "";
        const camera = url.searchParams.get("camera") || "";
        if (count && !/^(?:[1-9]|10)$/.test(count)) return json({error:"Choose between 1 and 10 clips."},400);
        if (camera && !CK_CAMERAS.includes(camera)) return json({error:"Invalid facecam position."},400);
        if (rawLink && !youtube) return json({error:"Invalid YouTube link."},400);
        if (youtube) return json({error:"Direct YouTube import is paused. Choose the original MP4 or a Google Drive file link. No job submitted."},422);
        if (rawDrive && !drive) return json({error:"Choose one MP4 from the Drive folder first."},400);
        if (youtube && drive) return json({error:"Choose one source."},400);
        const ext = (url.searchParams.get("ext") || "").toLowerCase();
        const file = drive ? null : request.body;
        const size = Number(request.headers.get("content-length"));
        if (!drive) {
            if (!file || !Number.isSafeInteger(size) || size <= 0) return json({error:"The file is empty or its size could not be read. Choose it again or use a Drive link."},400);
            if (!/^(mp4|mov|mkv|webm|avi|m4v)$/.test(ext)) return json({error:"Unsupported video file."},400);
        }
        const repo = await (await ckGit(token,CK_API)).json();
        if (repo.private !== true) return json({error:"The runner repository must be private."},409);
        const tag = prefix+ckHex(crypto.getRandomValues(new Uint8Array(8)));
        const release = await (await ckGitJson(token,CK_API+"/releases",{tag_name:tag,name:"Office clip job",body:(youtube?"Source: YouTube":drive?"Source: Google Drive":"Source: video file")+"\nPreset: "+style+(count?"\nRequested clips: "+count:"")+(preview?"\nQuality: preview":""),draft:false,prerelease:true})).json();
        try {
            if (file) await ckUploadSource(token,release.id,ext,file,size);
            await ckGitJson(token,CK_API+"/actions/workflows/clip.yml/dispatches",{ref:"main",inputs:{tag,language,youtube_url:youtube || "",drive_id:drive || "",style,...(duration?{clip_seconds:String(duration)}:{}),...(count?{clip_count:count}:{}),...(camera?{camera}:{}),...(preview?{preview:true}:{})}});
        } catch (error) {
            await ckGit(token,CK_API+"/releases/"+release.id,{
                method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:"Office clip submission failed"})
            }).catch(()=>{});
            if (error.status === 413) return json({error:"The direct upload was too large. Use a Google Drive link."},413);
            if (error.status === 422) {
                console.warn("cloud-clip-submit: workflow validation rejected");
                return json({error:"GitHub rejected the job settings. Rendering did not start. Check the source or duration and try again."},422);
            }
            throw error;
        }
        return json({tag},202);
    }
    const hd = route.match(/^\/jobs\/(office-job-[0-9a-f]{32})\/hd\/([1-9]|10)$/);
    if (request.method === "POST" && hd && hd[1].startsWith(prefix)) {
        const [,tag,number] = hd;
        const [repo,release] = await Promise.all([
            ckGit(token,CK_API).then(r=>r.json()),
            ckGit(token,CK_API+"/releases/tags/"+tag).then(r=>r.json())
        ]);
        if (repo.private !== true || release.tag_name !== tag) return json({error:"Private export unavailable."},409);
        const has = name=>release.assets.some(a=>a.name === name);
        if (has("clip-hd-"+number+".mp4")) return json({status:"ready"});
        if (!has("preview-plan.json") || !has("clips.json") || !has("clip-"+number+".mp4"))
            return json({error:"The clip preview is not ready yet."},409);
        const runs = await ckGit(token,CK_API+"/actions/workflows/clip.yml/runs?per_page=100").then(r=>r.json());
        if (runs.workflow_runs.some(r=>r.display_title === tag+"-hd-"+number && r.status !== "completed")) {
            return json({status:"pending"},202);
        }
        await ckGitJson(token,CK_API+"/actions/workflows/clip.yml/dispatches",{ref:"main",inputs:{tag,language:"ms",export_clip:number}});
        return json({status:"pending"},202);
    }
    const remove = route.match(/^\/jobs\/(office-job-[0-9a-f]{32})$/);
    if (request.method === "DELETE" && remove && remove[1].startsWith(prefix)) {
        const tag = remove[1];
        // A confirmed deletion must identify the same exact job in the URL and header.
        if (request.headers.get("x-office-confirm-delete") !== tag) return json({error:"Confirm which job group to delete."},400);
        const [repo,release,runs] = await Promise.all([
            ckGit(token,CK_API).then(r=>r.json()),
            ckGit(token,CK_API+"/releases/tags/"+tag).then(r=>r.json()),
            ckGit(token,CK_API+"/actions/workflows/clip.yml/runs?per_page=100").then(r=>r.json())
        ]);
        if (repo.private !== true || release.tag_name !== tag || !Number.isSafeInteger(release.id) || release.id < 1) {
            return json({error:"Could not verify the private job group."},409);
        }
        if (!ckJobDeletable(release,runs.workflow_runs)) {
            return json({error:"This job or an HD export may still be running. Wait for it to finish before deleting."},409);
        }
        const response = await ckGit(token,CK_API+"/releases/"+release.id,{method:"DELETE"});
        if (response.status !== 204) return json({error:"GitHub did not confirm deletion. Refresh the results before trying again."},502);
        return json({deleted:true,tag});
    }
    if (route === "/jobs" && request.method === "GET") {
        const [releases,runs] = await Promise.all([
            ckGit(token,CK_API+"/releases?per_page=100").then(r=>r.json()),
            ckGit(token,CK_API+"/actions/workflows/clip.yml/runs?per_page=100").then(r=>r.json())
        ]);
        const jobs = releases.filter(r=>r.tag_name.startsWith(prefix)).map(r=>{
            const run = runs.workflow_runs.find(run=>run.display_title === r.tag_name);
            const finished = r.assets.some(a=>a.name === "clips.json");
            const body = String(r.body||"");
            const preset = body.match(/(?:^|\n)Preset: ([a-z_]+)(?:$|\n)/)?.[1];
            const fast = /(?:^|\n)Quality: preview(?:$|\n)/.test(body);
            const clips = finished ? r.assets.filter(a=>CK_OUTPUT.test(a.name)).map(a=>a.name).sort((a,b)=>parseInt(a.slice(5),10)-parseInt(b.slice(5),10)) : [];
            const exports = {};
            if (fast && finished && r.assets.some(a=>a.name === "preview-plan.json")) {
                for (const clip of clips) {
                    const n = String(parseInt(clip.slice(5),10));
                    const exportRun = runs.workflow_runs.find(run=>run.display_title === r.tag_name+"-hd-"+n);
                    exports[n] = r.assets.some(a=>a.name === "clip-hd-"+n+".mp4") ? "ready"
                        : !exportRun ? "idle" : exportRun.status !== "completed" ? "pending" : "failed";
                }
            }
            const requested = Number(body.match(/(?:^|\n)Requested clips: ([1-9]|10)(?:$|\n)/)?.[1] || 0);
            return {
                tag:r.tag_name,created:run?.created_at || r.published_at || r.created_at,
                preset:CK_STYLES.includes(preset)?preset:"",
                requested,
                canDelete:ckJobDeletable(r,runs.workflow_runs),
                ...(fast?{fast,exports}:{}),
                status:finished?"ready":run?.conclusion || run?.status || (r.name === "Office clip submission failed"?"failure":"pending"),
                ...(r.name === "Office clip submission failed" && !run ? {error:"The job did not reach the GitHub runner. No clips were rendered."} : {}),
                run:run?.id || null,
                clips
            };
        }).sort((a,b)=>Date.parse(b.created)-Date.parse(a.created));
        const stageNames = {
            "Install engine dependencies":"Preparing the engine",
            "Install YouTube import support":"Preparing YouTube import",
            "Download YouTube video":"Downloading video from YouTube",
            "Download Google Drive video":"Downloading MP4 from Drive",
            "Get uploaded source from the private release":"Reading the video file",
            "Generate clips":"Transcribing and rendering",
            "Store results in the private release":"Saving MP4s"
        };
        const inspect = jobs.filter(job=>job.run && ["in_progress","failure"].includes(job.status)).slice(0,5);
        await Promise.all(inspect.map(async job=>{
            try {
                const detail = await (await ckGit(token,CK_API+"/actions/runs/"+job.run+"/jobs?per_page=10")).json();
                const steps = detail.jobs.flatMap(entry=>entry.steps || []);
                if (job.status === "in_progress") {
                    job.stage = stageNames[steps.find(entry=>entry.status === "in_progress")?.name];
                    return;
                }
                const step = steps.find(entry=>entry.conclusion === "failure");
                if (step?.name === "Download YouTube video") {
                    job.sourceBlocked = "youtube";
                    job.error = "YouTube blocked the runner before rendering. Use the original MP4 or a Drive file link.";
                } else if (step?.name === "Download Google Drive video") {
                    job.error = "The runner could not download the MP4 from Drive. Check file permissions and the GitHub log for storage or connection errors.";
                } else if (step?.name === "Get uploaded source from the private release") {
                    job.error = "The runner could not read the uploaded file. Try submitting the original file again.";
                } else if (step?.name === "Generate clips") {
                    job.error = "Transcription or rendering failed. Open the GitHub job to check the log.";
                }
            } catch {}
        }));
        return json({jobs});
    }
    const match = route.match(/^\/jobs\/(office-job-[0-9a-f]{32})\/(clip-(?:hd-)?(?:[1-9]|10)\.mp4)$/);
    if (request.method === "GET" && match && match[1].startsWith(prefix)) {
        const release = await (await ckGit(token,CK_API+"/releases/tags/"+match[1])).json();
        const asset = release.assets.find(a=>a.name === match[2]);
        if (!asset) return json({error:"Clip not found."},404);
        return ckMediaResponse(token,asset,request.headers.get("range"),url.searchParams.has("download"));
    }
    return json({error:"Not found"},404);
}
