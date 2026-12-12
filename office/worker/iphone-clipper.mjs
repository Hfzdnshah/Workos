import fs from "node:fs";

export function iphoneClipper() {
    const panels=fs.readFileSync("worker/engine-ui.html","utf8");
    const logic=fs.readFileSync("worker/engine-ui.js","utf8");
    const start=panels.indexOf('<section class="panel section" id="ckCloudCard"');
    const end=panels.indexOf('<details class="panel section"><summary>Local Clipper',start);
    const logicStart=logic.indexOf("async function ckCloudFetch(");
    if (start<0 || end<0 || logicStart<0) throw new Error("Shared cloud clipper markers are missing");
    const panel=panels.slice(start,end)
        .replace("Once the job is submitted, you can close the tab and come back for the results.",
            "Upload a video or paste a Drive link. Tap Results to check your jobs.")
        .replace("<label>Video file <input","<label>Upload a video <input")
        .replace("<label>Or a Drive file or folder link <input","<label>Or paste a Drive file or folder link <input")
        .replace(/<p class="foot">Direct YouTube import is paused[^\n]*<\/p>\n/,"")
        .replace(/\s*<option value="open_world(?:_facecam)?">[^<]*<\/option>/g,"");
    // Keep the same result management, token storage, and media endpoints as the desktop.
    const css=panels.match(/^<style>([\s\S]*?)<\/style>/)?.[1] || "";
    const html=fs.readFileSync("worker/iphone-clipper.html","utf8")
        .replace("/*SHARED_CLIP_CSS*/",()=>css)
        .replace("<!--CLOUD_CLIP_PANEL-->",()=>panel)
        .replace("/*CLOUD_CLIP_SCRIPT*/",()=>logic.slice(logicStart).replace(/<\/script/gi,"<\\/script"));
    return {html,manifest:{
        id:"/clipper/",name:"MLBB Clipper",short_name:"MLBB Clipper",start_url:"/clipper/",scope:"/clipper/",
        display:"standalone",background_color:"#09111c",theme_color:"#09111c",lang:"en",
        icons:[192,512].map(size=>({src:"/clipper/icon-"+size+".png",sizes:size+"x"+size,type:"image/png"}))
    }};
}
