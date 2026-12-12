// Stream uncompressed MP4 files into a ZIP. MP4 is already compressed.
const crcTable = Uint32Array.from({length:256},(_,n)=>{
    for (let i=0;i<8;i++) n=(n>>>1)^((n&1)?0xedb88320:0);
    return n>>>0;
});
const MAX=0xffffffff;
const encoder=new TextEncoder();
const block=n=>{const bytes=new Uint8Array(n); return {bytes, v:new DataView(bytes.buffer)};};

export async function writeClipZip(entries, write, onFile=()=>{}) {
    if (!entries.length || entries.length>=65535) throw new Error("Choose at least one clip.");
    const central=[],names=new Set();
    let offset=0;
    const emit=async bytes=>{
        if(offset+bytes.byteLength>=MAX) throw new Error("This ZIP would exceed 4 GB. Download the clips in smaller batches.");
        await write(bytes);
        offset+=bytes.byteLength;
    };
    const flags=0x0808;
    for(const [index,entry] of entries.entries()){
        if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,100}\.mp4$/.test(entry.name) || names.has(entry.name))
            throw new Error("Invalid or duplicate clip name.");
        names.add(entry.name);
        onFile(index+1,entries.length);
        const stream=await entry.open();
        if(!stream) throw new Error("Clip stream unavailable: "+entry.name);
        const name=encoder.encode(entry.name);
        const at=offset;
        const h=block(30+name.length);
        h.v.setUint32(0,0x04034b50,true); h.v.setUint16(4,20,true); h.v.setUint16(6,flags,true);
        h.v.setUint16(12,0x21,true); h.v.setUint16(26,name.length,true); h.bytes.set(name,30);
        const reader=stream.getReader();
        let size=0,crc=0xffffffff, complete=false;
        try{
            await emit(h.bytes);
            for(;;){
                const {value,done}=await reader.read();
                if(done){complete=true;break;}
                size+=value.byteLength;
                for(let i=0;i<value.length;i++) crc=(crc>>>8)^crcTable[(crc^value[i])&255];
                await emit(value);
            }
        }finally{
            if(!complete) await reader.cancel().catch(()=>{});
            reader.releaseLock();
        }
        if(!size) throw new Error("Empty download: "+entry.name);
        crc=(crc^0xffffffff)>>>0;
        const d=block(16);
        d.v.setUint32(0,0x08074b50,true); d.v.setUint32(4,crc,true); d.v.setUint32(8,size,true); d.v.setUint32(12,size,true);
        await emit(d.bytes);
        const c=block(46+name.length);
        c.v.setUint32(0,0x02014b50,true); c.v.setUint16(4,20,true); c.v.setUint16(6,20,true);
        c.v.setUint16(8,flags,true); c.v.setUint16(14,0x21,true); c.v.setUint32(16,crc,true);
        c.v.setUint32(20,size,true); c.v.setUint32(24,size,true); c.v.setUint16(28,name.length,true);
        c.v.setUint32(42,at,true); c.bytes.set(name,46); central.push(c.bytes);
    }
    const directory=offset;
    for(const c of central) await emit(c);
    const end=block(22);
    end.v.setUint32(0,0x06054b50,true); end.v.setUint16(8,entries.length,true); end.v.setUint16(10,entries.length,true);
    end.v.setUint32(12,offset-directory,true); end.v.setUint32(16,directory,true);
    await emit(end.bytes);
}
