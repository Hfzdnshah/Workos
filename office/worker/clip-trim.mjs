import {Input,Output,BufferTarget,BlobSource,Mp4InputFormat,Mp4OutputFormat,Conversion} from "./vendor/mediabunny-1.66.7.mjs";
export async function trimClip(inputBlob,start,end,progress) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end-start < .5) {
        throw new Error("Choose a section at least 0.5 seconds long.");
    }
    const input = new Input({source:new BlobSource(inputBlob),formats:[new Mp4InputFormat()]});
    try {
        if (end > await input.computeDuration()+.25) throw new Error("The end time exceeds the clip duration.");
        const target = new BufferTarget();
        const output = new Output({format:new Mp4OutputFormat(),target});
        const conversion = await Conversion.init({
            input,output,trim:{start,end},
            // Preserve the original audio/video without browser encoding. MP4 edit
            // lists hide video keyframe preroll; cuts can round to nearby frames.
            copy:{mode:"forced",boundaryPolicy:"expand"}
        });
        if (!conversion.isValid || conversion.discardedTracks.length) {
            throw new Error("This clip format cannot be trimmed directly. You can still download the original MP4.");
        }
        if (progress) conversion.onProgress = progress;
        await conversion.execute();
        return new Blob([target.buffer],{type:"video/mp4"});
    } finally { input.dispose(); }
}
