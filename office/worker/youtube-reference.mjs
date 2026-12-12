function yrefId(raw){
 if(typeof raw!=="string"||raw.length>1024)return "";
 try{
  const u=new URL(raw.trim());
  if(u.protocol!=="https:"||u.username||u.password||u.port)return "";
  let id="";
  if(u.hostname==="youtu.be")id=u.pathname.match(/^\/([A-Za-z0-9_-]{11})\/?$/)?.[1]||"";
  if(["youtube.com","www.youtube.com","m.youtube.com"].includes(u.hostname)){
   if(u.pathname==="/watch")id=u.searchParams.get("v")||"";
   else id=u.pathname.match(/^\/shorts\/([A-Za-z0-9_-]{11})\/?$/)?.[1]||"";
  }
  return /^[A-Za-z0-9_-]{11}$/.test(id)?id:"";
 }catch{return "";}
}
function yrefUrl(id){return "https://www.youtube.com/watch?v="+id;}
const yrefKinds=["Cut","Camera","Text","Visual","Audio"];
