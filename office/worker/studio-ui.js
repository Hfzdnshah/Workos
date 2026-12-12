const FC_KEY = "office-faceless-v1";
const FC_FIELDS = ["Topic","Format","Seconds","Hook","Scenes","Voice","Cta"];
const FC_PLATFORMS = ["yt","tt","ig"];
const fcEl = suffix => $("fc"+suffix);
const fcValue = suffix => fcEl(suffix).value.trim();
let fcStoryboardSpec = null;
function fcStatus(message) { fcEl("Status").textContent=message; }
function fcPersist() {
    try {
        const fields=Object.fromEntries(FC_FIELDS.map(k=>[k,fcEl(k).value]));
        const captions=Object.fromEntries(FC_PLATFORMS.map(k=>[k,fcEl("Caption-"+k).value]));
        const posted=Object.fromEntries(FC_PLATFORMS.map(k=>[k,fcEl("Done-"+k).checked]));
        localStorage.setItem(FC_KEY,JSON.stringify({fields,captions,posted,storyboard:fcStoryboardSpec}));
    } catch { fcStatus("This browser could not save the draft. Copy the brief to keep it."); }
}
function fcPlan(spec) {
    const total=Number(spec.Seconds);
    if(![30,45,65].includes(total)) throw new Error("Choose an available duration.");
    const parts=String(spec.Scenes).split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
    if(parts.length<2||parts.length>5) throw new Error("Enter 2–5 scenes, one per line.");
    const segment=(total-9)/parts.length;
    const rows=[{time:0,label:"Hook",text:spec.Hook}];
    for(const [i,text] of parts.entries()) rows.push({time:4+Math.round(i*segment),label:spec.Format==="rank"?"Point "+(i+1):"Scene "+(i+1),text});
    rows.push({time:total-5,label:"Closing",text:spec.Cta||"Summarize the main idea."});
    return rows;
}
function fcRenderStoryboard() {
    const list=fcEl("Storyboard");
    list.replaceChildren();
    let rows=[];
    try { if(fcStoryboardSpec) rows=fcPlan(fcStoryboardSpec); } catch {}
    list.hidden=!rows.length;
    fcEl("Empty").hidden=!!rows.length;
    fcEl("CopyBrief").disabled=!rows.length;
    for(const row of rows){
        const li=document.createElement("li"), time=document.createElement("time"), text=document.createElement("div");
        time.textContent=String(Math.floor(row.time/60))+":"+String(row.time%60).padStart(2,"0");
        const title=document.createElement("strong"), p=document.createElement("p");
        title.textContent=row.label;p.textContent=row.text;text.append(title,p);li.append(time,text);list.append(li);
    }
}
function fcRead() { return Object.fromEntries(FC_FIELDS.map(k=>[k,fcValue(k)])); }
function fcBuild() {
    const spec=fcRead();
    if(!spec.Topic||!spec.Hook) return fcStatus("Enter a title and hook first.");
    try{fcPlan(spec);}catch(error){return fcStatus(error.message);}
    fcStoryboardSpec=spec;
    const cta=spec.Cta||"";
    const starter={
        yt:[spec.Topic,spec.Hook,cta,"#Shorts"],
        tt:[spec.Hook,cta],
        ig:[spec.Topic,spec.Hook,cta]
    };
    for(const k of FC_PLATFORMS) if(!fcValue("Caption-"+k))fcEl("Caption-"+k).value=starter[k].filter(Boolean).join("\n\n");
    fcRenderStoryboard();
    fcStatus("Storyboard ready. Your edited captions are unchanged.");
    fcPersist();
}
function fcReset(){
    if(!confirm("Clear the Faceless draft in this browser? Your clips and other Office data will not change."))return;
    fcEl("Draft").reset();
    for(const k of FC_PLATFORMS){fcEl("Caption-"+k).value="";fcEl("Done-"+k).checked=false;}
    fcStoryboardSpec=null;
    fcRenderStoryboard();
    fcStatus("New draft ready.");
    fcPersist();
    fcEl("Topic").focus();
}
function fcExample(){
    return {Topic:"3 things to check before buying a viral product",Format:"rank",Seconds:"45",
        Hook:"A viral product isn’t always worth it. Check these three things first.",
        Scenes:"Measure your space before you buy.\nLook at photo reviews, not just ratings.\nCompare checkout totals, not banner prices.",
        Voice:"Start with size: measure your space rather than guessing from a photo. Then check photo reviews for problems that come up repeatedly. Finally, compare the checkout totals. Shipping can change which one is cheaper.",
        Cta:"Save this checklist for your next purchase."};
}
function fcSample(){
    if(FC_FIELDS.filter(k=>!["Format","Seconds"].includes(k)).some(k=>fcValue(k)))return fcStatus("This draft has content. Clear the idea fields before loading the example.");
    for(const [k,v] of Object.entries(fcExample()))fcEl(k).value=v;
    fcBuild();
}
function fcBrief(spec) {
    return ["FACELESS STUDIO • PRODUCTION BRIEF","Title: "+spec.Topic,"Format: 9:16, target "+spec.Seconds+" seconds",
        ...fcPlan(spec).map(r=>r.time+"s • "+r.label+": "+r.text),
        "Narration: "+(spec.Voice||"Write narration from the points above."),
        "Visuals: use your own footage, original graphics, or licensed assets. Verify facts and audio before uploading.",
        "Output: one clean MP4 for Shorts, TikTok, and Instagram Reels. The account owner publishes it."].join("\n");
}
function fcCopy(which){
    const value=which==="brief"&&fcStoryboardSpec?fcBrief(fcStoryboardSpec):
        FC_PLATFORMS.includes(which)?fcValue("Caption-"+which):"";
    if(!value) return fcStatus("No text to copy yet.");
    copy(value);
    fcStatus(which==="brief"?"Production brief copied.":"Caption copied.");
}
function fcOpenRenderer(){
    const s=fcRead();
    if(!s.Topic||!s.Hook)return fcStatus("Enter a title and hook first.");
    let rows;try{rows=fcPlan(s);}catch(error){return fcStatus(error.message);}
    if(typeof videoRecording!=="undefined"&&videoRecording)return fcStatus("Wait for Video Studio to finish exporting.");
    const motion=Object.hasOwn(FC_MOTION,fcValue("PackStyle"))?fcValue("PackStyle"):"sketch";
    $("videoMotion").value=motion;
    $("videoMotionLength").value=s.Seconds;
    $("videoLang").value=fcValue("IdeaLanguage")==="en"?"en":"ms";
    $("videoTitle").value=s.Hook;
    $("videoSteps").value=rows.slice(1,-1).map(r=>r.text).join("\n").slice(0,500);
    $("videoCta").value=s.Cta;
    if(typeof artInputs==="function")artInputs(true);
    if(typeof shotReset==="function")shotReset();
    if(typeof vnLoadDraft==="function")vnLoadDraft(s.Voice||[s.Hook,...rows.slice(1,-1).map(r=>r.text),s.Cta].filter(Boolean).join("\n"));
    fcShowStage("Video",true,true);
    $("videoStatus").textContent="Draft loaded. Add voiceover before exporting.";
}
const fcIdeaFormats={rank:"Checklist",explain:"Explainer",story:"Short story"};
function fcIdeaStatus(message) { fcEl("IdeaStatus").textContent=message; }
function fcIdeaUse(idea) {
    const occupied=FC_FIELDS.some(k=>!["Format","Seconds"].includes(k)&&fcValue(k)) ||
        FC_PLATFORMS.some(k=>fcValue("Caption-"+k)||fcEl("Done-"+k).checked);
    if(occupied){
        fcIdeaStatus("Your draft has content. Copy this idea or start a new draft before using it.");
        return;
    }
    const fields={Topic:idea.title,Hook:idea.hook,Scenes:idea.scenes.join("\n"),Cta:idea.closing,
        Format:idea.format,Seconds:idea.seconds};
    for(const [k,v] of Object.entries(fields))fcEl(k).value=v;
    fcBuild();
    fcIdeaStatus("Idea added to your draft and storyboard.");
    fcEl("Topic").focus();
}
function fcRenderIdeas(ideas) {
    const list=fcEl("IdeaChoices");
    list.replaceChildren();
    const make=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e;};
    for(const idea of ideas){
        const card=make("article","");card.className="fc-idea-card";
        const meta=make("small",fcIdeaFormats[idea.format]+" · "+idea.seconds+"s");
        const title=make("h4",idea.title), hook=make("p",idea.hook);
        const scenes=make("ol","");
        for(const s of idea.scenes)scenes.append(make("li",s));
        const note=make("p","Closing: "+idea.closing);
        const actions=make("div","");actions.className="studio-actions";
        const use=make("button","Use idea"),save=make("button","Copy idea");
        use.type=save.type="button";
        use.addEventListener("click",()=>fcIdeaUse(idea));
        save.addEventListener("click",()=>{
            copy([idea.title,idea.hook,...idea.scenes,idea.closing].join("\n"));
            fcIdeaStatus("Idea copied. Your draft is unchanged.");
        });
        actions.append(use,save);
        card.append(meta,title,hook,scenes,note,actions);
        list.append(card);
    }
}
async function fcGenerateIdeas() {
    const button=fcEl("RandomButton");
    if(button.disabled)return;
    button.disabled=true;
    fcIdeaStatus("Generating three ideas…");
    try {
        const response=await fetch("/api/faceless/ideas?language="+encodeURIComponent(fcEl("IdeaLanguage").value),{method:"POST"});
        const data=await response.json().catch(()=>null);
        if(!response.ok||!Array.isArray(data?.ideas)||data.ideas.length!==3)
            throw new Error(data?.error||"Ideas could not be generated.");
        fcRenderIdeas(data.ideas);
        fcIdeaStatus("Three ideas ready. Pick one or generate another batch.");
    } catch(e) {
        fcIdeaStatus(e.message||"Ideas could not be generated. Your draft is unchanged.");
    } finally {
        button.disabled=false;
    }
}

(function fcInit(){
    const form=fcEl("Draft");
    if(!form) return;
    try{
        const old=JSON.parse(localStorage.getItem(FC_KEY)||"null");
        if(old){
            for(const k of FC_FIELDS)if(typeof old.fields?.[k]==="string")fcEl(k).value=old.fields[k];
            for(const k of FC_PLATFORMS){
                if(typeof old.captions?.[k]==="string")fcEl("Caption-"+k).value=old.captions[k];
                fcEl("Done-"+k).checked=old.posted?.[k]===true;
            }
            if(old.storyboard)fcStoryboardSpec=old.storyboard;
        }
    }catch{}
    fcRenderStoryboard();
    form.addEventListener("input",fcPersist);
    for(const k of FC_PLATFORMS){
        fcEl("Caption-"+k).addEventListener("input",fcPersist);
        fcEl("Done-"+k).addEventListener("change",fcPersist);
    }
})();

const FC_MOTION={
    sketch:{name:"Sketchbook",bg:"#f3ebd5",ink:"#221f2b",accent:"#a32e57",font:"monospace",notes:"Paper grid, ink outlines and hand-labeled scenes. Reveal one labelled sketch at a time."},
    kinetic:{name:"Kinetic Type",bg:"#11151a",ink:"#f6fff5",accent:"#b0fa4b",font:"system-ui",notes:"Oversized words on near-black. Use a fast type wipe with a consistent lime accent."},
    depth:{name:"Depth Explainer",bg:"#142c38",ink:"#f5fcff",accent:"#66d9ad",font:"system-ui",notes:"Layered 2D artwork with a camera push, changing foreground depth and short readable callouts. Use a force diagram, lab or orbit where it suits the subject."},
    illustrated:{name:"Illustrated Explainer",bg:"#151c53",ink:"#f8fbff",accent:"#66d9ad",font:"system-ui",notes:"Animated vector scenes selected from the subject (space, lab, character, landscape, or diagram). Short captions leave room for the art."},
    launch:{name:"Launch Type",bg:"#091017",ink:"#f1f5fa",accent:"#a4f3d5",font:"system-ui",notes:"Dark launch-card layout with a staggered fade and lift on the opening lines. Keep later scenes still and easy to read."},
    editorial:{name:"Editorial Cards",bg:"#14253a",ink:"#f5eee0",accent:"#ffb86e",font:"Georgia",notes:"Magazine-style layouts with a serif headline, a side rail and deliberate card cuts."}
};
function fcMotionStarts(seconds,count){
    return [0,...Array.from({length:count},(_,i)=>Math.round(3+i*(seconds-7)/count)),seconds-4];
}
function fcDrawMotion(g,t,s){
    if(s.semantic&&typeof vgMotionDraw==="function"){
        if(s.mechanism||s.motion==="stick")vgMotionDraw(g,t,s);else vgDrawSemantic(g,t,s);return;
    }
    if(["illustrated","depth"].includes(s.motion)&&typeof artDraw==="function"){artDraw(g,t,s);return;}
    const m=FC_MOTION[s.motion]||FC_MOTION.sketch,W=1080,H=1920;
    const texts=[s.title,...s.steps,s.cta],starts=(typeof fcRenderStarts==="function"?fcRenderStarts(s):fcMotionStarts(s.seconds,s.steps.length));
    let scene=starts.findLastIndex(n=>n<=t);if(scene<0)scene=0;
    const dt=t-starts[scene],line=texts[scene]||"",k=Math.min(1,t/s.seconds);
    g.fillStyle=m.bg;g.fillRect(0,0,W,H);
    g.textBaseline="middle";g.textAlign="left";
    if(s.motion==="launch"){
        fcDrawLaunch(g,m,scene,texts.length,line,dt,k,s.handle);
        return;
    }
    if(s.motion==="sketch"){
        g.fillStyle="#221f2b16";
        for(let x=80;x<W-80;x+=42)g.fillRect(x,125,2,1590);
        for(let y=125;y<1740;y+=42)g.fillRect(80,y,920,2);
        g.strokeStyle=m.ink;g.lineWidth=6;g.strokeRect(88,455,900,737);
        g.strokeStyle=m.accent;g.lineWidth=9;g.beginPath();g.moveTo(105,1216);g.lineTo(865,1201);g.lineTo(960,1218);g.stroke();
    }else if(s.motion==="kinetic"){
        g.fillStyle=m.accent;g.fillRect(72,405,Math.round(936*Math.min(1,.18+dt*3)),16);
        g.fillRect(68,1260,944,52);
        g.fillStyle="#ffffff12";g.fillRect(70,458,925,735);
    }else{
        g.fillStyle="#f5eee018";g.fillRect(78,450,924,720);
        g.fillStyle=m.accent;g.fillRect(90,470,14,662);
        g.fillRect(96,1278,880,3);
        g.fillStyle="#f5eee043";g.fillRect(94,311,885,2);
    }
    g.fillStyle=m.accent;g.font="700 38px "+m.font;
    g.fillText(scene===0?"OPENING":scene===texts.length-1?"CLOSING":"SCENE  "+String(scene).padStart(2,"0"),96,233,870);
    g.fillStyle=m.ink;g.font=(s.motion==="kinetic"?"900 100px ":"700 82px ")+m.font;
    const value=(s.motion==="kinetic"?line.toUpperCase():line).replace(/\*/g,"");
    const rows=[];let buffer="";
    for(const word of value.split(/\s+/)){
        const next=(buffer?buffer+" ":"")+word;
        if(buffer&&g.measureText(next).width>790){rows.push(buffer);buffer=word;}
        else buffer=next;
    }
    if(buffer)rows.push(buffer);
    rows.slice(0,5).forEach((r,i)=>g.fillText(r,139,615+i*111+(s.motion==="kinetic"?Math.max(0,1-dt*4)*50:0),790));
    g.fillStyle=m.accent;g.fillRect(95,1640,890*k,9);
    g.fillStyle=m.ink;g.font="600 34px "+m.font;g.fillText(s.handle||m.name,94,1768,870);
}
function fcDrawLaunch(g,m,scene,total,text,dt,progress,handle){
    const opening=scene===0, ending=scene===total-1;
    g.fillStyle=m.accent;g.fillRect(108,318,60,8);
    g.font="700 36px system-ui";
    g.fillText(opening?"THE OPENING":ending?"NEXT STEP":"SCENE "+String(scene).padStart(2,"0"),108,267,860);
    const value=text.replace(/\*/g,"");let rows=[],size=108;
    for(;size>=58;size-=5){
        g.font=(opening?"800 ":"680 ")+size+"px system-ui";rows=[];let row="";
        for(const word of value.split(/\s+/)){
            const next=row?row+" "+word:word;
            if(row&&g.measureText(next).width>864){rows.push(row);row=word;}else row=next;
        }
        if(row)rows.push(row);
        if(rows.length<=5)break;
    }
    const lineHeight=Math.max(70,size*1.13),top=875-(rows.length-1)*lineHeight/2;
    rows.forEach((row,i)=>{
        const p=opening?Math.max(0,Math.min(1,(dt-i*.11)/.55)):1,ease=1-(1-p)**3;
        g.globalAlpha=opening?.14+.86*ease:1;
        g.fillStyle=ending?m.accent:m.ink;
        g.fillText(row,108,top+i*lineHeight+(1-ease)*58,864);
    });
    g.globalAlpha=1;
    g.fillStyle="#ffffff22";g.fillRect(108,1640,864,7);
    g.fillStyle=m.accent;g.fillRect(108,1640,864*progress,7);
    g.font="600 32px system-ui";g.fillText(handle||"LAUNCH TYPE",108,1744,864);
}
let fcPack=null;
function fcPackStatus(text){fcEl("PackStatus").textContent=text;}
async function fcGeneratePack(){
    const topic=fcValue("Topic"), button=fcEl("PackButton");
    if(button.disabled)return;
    if(!topic){fcPackStatus("Enter a working title first or pick an idea.");fcEl("Topic").focus();return;}
    const inputs={topic,audience:fcValue("PackAudience"),facts:fcValue("PackFacts"),format:fcValue("Format"),
        style:fcValue("PackStyle"),language:fcValue("IdeaLanguage"),seconds:Number(fcValue("Seconds"))};
    button.disabled=true;fcPackStatus("Building the production pack…");
    try{
        const r=await fetch("/api/faceless/production",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(inputs)});
        const d=await r.json().catch(()=>null);
        if(!r.ok||!d?.pack)throw new Error(d?.error||"Production pack unavailable.");
        fcPack=d.pack;fcRenderPack();fcPackStatus("Production pack ready. Pick a hook and title, or open a motion preview.");
    }catch(e){fcPackStatus(e.message||"No production pack was generated.");}
    finally{button.disabled=false;}
}
function fcRenderPack(){
    const put=(suffix,values)=>{
        const sel=fcEl(suffix);sel.replaceChildren();
        for(const text of values){const o=document.createElement("option");o.textContent=o.value=text;sel.append(o);}
    };
    put("PackHook",fcPack.hooks);put("PackTitle",fcPack.titles);
    fcEl("PackOutput").hidden=false;fcPackRenderBeats();
}
function fcPackRows(pack,hook) {
    const starts=fcMotionStarts(pack.seconds,pack.beats.length);
    const lines=[{label:"Hook",voice:hook,visual:"Lead with the strongest opening visual."},...pack.beats,
        {label:"Closing",voice:pack.closing,visual:"End on one clear call to action."}];
    return lines.map((l,i)=>({...l,start:starts[i],end:starts[i+1]??pack.seconds}));
}
function fcPackRenderBeats(){
    if(!fcPack)return;
    const list=fcEl("PackBeats");list.replaceChildren();
    for(const row of fcPackRows(fcPack,fcValue("PackHook"))){
        const li=document.createElement("li"),time=document.createElement("time"),body=document.createElement("div");
        const title=document.createElement("strong"),voice=document.createElement("p"),visual=document.createElement("p");
        time.textContent=row.start+"–"+row.end+"s";title.textContent=row.label;voice.textContent=row.voice;visual.textContent="Visual: "+row.visual;
        body.append(title,voice,visual);li.append(time,body);list.append(li);
    }
}
function fcCopyPack(voiceOnly){
    if(!fcPack)return;
    const rows=fcPackRows(fcPack,fcValue("PackHook")),m=FC_MOTION[fcPack.style];
    if(voiceOnly)copy(rows.map(r=>r.voice).join("\n\n"));
    else copy(["FACELESS PRODUCTION BRIEF","PLAN: "+fcValue("PackTitle")+" · 9:16 · "+fcPack.seconds+"s",
        "Audience: "+(fcPack.audience||"General audience"),"BUILD: script and visual beats",
        ...rows.map(r=>r.start+"–"+r.end+"s | "+r.label+"\nVoice: "+r.voice+"\nVisual: "+r.visual),
        "STYLE: "+m.name+" · "+m.bg+", "+m.ink+", "+m.accent,"ANIMATE: "+m.notes,
        "Record or generate the voiceover separately and check timing and factual claims before posting."].join("\n\n"));
    fcPackStatus(voiceOnly?"Voiceover script copied.":"Production brief copied.");
}
function fcPackPreview(){
    if(!fcPack||videoRecording)return;
    $("videoMotion").value=fcPack.style;
    $("videoMotionLength").value=String(fcPack.seconds);
    $("videoLang").value=fcPack.language;
    $("videoTitle").value=fcValue("PackHook");
    $("videoSteps").value=fcPack.beats.map(b=>b.label).join("\n");
    $("videoCta").value=fcPack.closing;
    if(typeof artInputs==="function")artInputs(true);
    if(typeof shotReset==="function")shotReset();
    if(typeof vnLoadDraft==="function")vnLoadDraft([fcValue("PackHook"),...fcPack.beats.map(b=>b.voice),fcPack.closing].join("\n"));
    fcShowStage("Video",true,true);
    $("videoStatus").textContent="Production pack loaded. Add voiceover before exporting.";
}

if(typeof fcStage!=="undefined" && fcStage==="Video" && typeof videoRefresh==="function") videoRefresh(true);
