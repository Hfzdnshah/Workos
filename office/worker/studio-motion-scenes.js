const vgMotionStyles=["cutaway","stick","illustrated","depth"];
const vgMechanisms={
 fries:{
  test:/\b(?:soggy fries|french fries|fries|kentang goreng)\b/i,
  en:["Why do fries go soggy?","Crisp shell, soft center","The crust comes out dry and crisp, but the potato inside is still moist.","Moisture reaches the crust","As the fries sit, moisture can move back into that dry crust. Trapped steam can add to the problem.","A damp crust loses its crunch"],
  ms:["Kenapa fries jadi lembik?","Luar rangup, dalam lembut","Bahagian luar jadi kering dan rangup, tapi kentang di dalam masih lembap.","Air sampai ke kulit luar","Bila fries dibiarkan, lembapan boleh bergerak semula ke kulit luar. Wap yang terperangkap boleh menambah lembapan.","Bila kulit lembap, hilanglah rangup"]
 },
 zipper:{
  test:/\b(?:zipper|zip fastener|zip beg|zip baju)\b/i,
  en:["How does a zipper close?","Two rows, one slider","The slider has a Y-shaped channel. The two rows enter from opposite sides.","The teeth interlock","The narrow part guides the teeth together, one after another. Pull the other way and the slider separates them.","The slider does the work"],
  ms:["Macam mana zip boleh rapat?","Dua baris masuk gelangsar","Gelangsar zip ada alur berbentuk Y. Dua baris gigi masuk dari sisi berbeza.","Gigi zip bercantum","Alur yang sempit rapatkan gigi satu demi satu. Tarik ke arah bertentangan dan gelangsar pisahkan gigi semula.","Gelangsar yang buat kerja"]
 }
};
function vgMechanism(topic){return Object.keys(vgMechanisms).find(k=>vgMechanisms[k].test.test(topic))||"";}
function vgMechanismPack(kind,language){
 const p=vgMechanisms[kind]?.[language];if(!p)return null;
 return {language,hooks:[p[0]],beats:[{label:p[1],voice:p[2]},{label:p[3],voice:p[4]}],closing:p[5]};
}
function vgMotionDraw(g,t,s){
 const lines=[s.title,...s.steps,s.cta],starts=fcRenderStarts(s);
 const scene=Math.max(0,starts.findLastIndex(v=>v<=t)),dt=t-starts[scene];
 const p=Math.max(0,Math.min(1,dt/Math.max(.35,(starts[scene+1]??s.seconds)-starts[scene])));
 const soft=p*p*(3-2*p),cut=!!s.mechanism&&s.motion!=="stick",accent=cut?"#ffb86d":"#9bfad0";
 const light=g.createRadialGradient(540,680,86,540,820,950);
 light.addColorStop(0,cut?"#624028":"#214754");light.addColorStop(1,"#09121c");
 g.fillStyle=light;g.fillRect(0,0,1080,1920);
 for(let j=0;j<40;j++){const x=65+j*131%950,y=230+j*101%1060;artCircle(g,x+Math.sin(t*.5+j)*20,y,2+j%4,"#f7e5d227");}
 g.save();g.translate(540,790);const scale=1+soft*.13;g.scale(scale,scale);
 if(cut&&s.mechanism==="fries")vgDrawFries(g,t,scene,soft);
 else if(cut&&s.mechanism==="zipper")vgDrawZipper(g,t,scene,soft);
 else{
  vgDrawStick(g,t,scene,soft);
  if(s.semantic){
   const label=(s.steps[Math.max(0,Math.min(s.steps.length-1,scene-1))]||s.subject).slice(0,65);
   artBox(g,-370,-438,740,104,24,"#0d182bdc");g.font="700 40px system-ui";g.textAlign="center";g.textBaseline="middle";g.fillStyle="#c7ffe0";
   g.fillText(label,0,-386,650);
  }
 }
 g.restore();
 if(s.captions!==false)vgPaintSyncedCaption(g,vgCaptionAt(s,t,lines[scene]||""),accent);
 artBox(g,103,1666,874,5,2,"#ffffff28");
 artBox(g,103,1666,Math.max(5,874*t/s.seconds),5,2,accent);
}
function vgFriesBody(g,x,y,w,h,a){
 g.save();g.translate(x,y);g.rotate(a);
 const crust=g.createLinearGradient(0,-h*.5,0,h*.5);
 crust.addColorStop(0,"#fff0a6");crust.addColorStop(.12,"#e8aa49");crust.addColorStop(.76,"#b56727");crust.addColorStop(1,"#743610");
 artBox(g,-w/2,-h/2,w,h,h*.14,crust);
 for(let i=0;i<49;i++){const n=i*7919%1237/1237,m=i*1951%293/293;artEllipse(g,w*(n-.5),h*(m-.46),2+i%5,1+i%4,-.4,i%3?"#6d320538":"#fffac269");}
 g.restore();
}
function vgDrawFries(g,t,scene,p){
 artEllipse(g,4,235,352,42,0,"#070b10a8");
 if(scene===0||scene===3){
  for(let j=0;j<6;j++)vgFriesBody(g,-130+j*51,30-Math.sin(j*1.5+t)*18,410-j*13,65,-1.3+j*.23+(scene===3?.22*p:0));
  artBox(g,-208,27,416,198,32,"#a92738");artBox(g,-185,44,370,161,22,"#c74544");
  artBox(g,-104,105,208,9,4,"#ffd88c");
 }else{
  vgFriesBody(g,0,8,650,304,-.045);
  g.save();g.rotate(-.045);
  const wet=scene>=2,core=g.createRadialGradient(-60,-45,14,0,0,343);
  core.addColorStop(0,"#fff1c5");core.addColorStop(.8,"#dec187");core.addColorStop(1,"#b78044");
  artBox(g,-293,-114,586,238,24,core);
  for(let j=0;j<57;j++){const x=j*137%548-275,y=j*79%211-105;artEllipse(g,x,y,6+j%11,4+j%7,j%4,"#5e462254");}
  for(let j=0;j<20;j++){const x=j*73%492-246,k=(t*.37+j*.071)%1,y=wet?80-222*k:76-140*k;artEllipse(g,x+10*Math.sin(t+j),y,5+k*6,8+k*6,-.1,wet?"#8be4f6bb":"#e7fbff60");}
  if(wet){artLine(g,[[-272,-116],[268,-116]],"#b0ebf093",3+9*p);}
  g.restore();
 }
 for(let i=0;i<13;i++){
  const k=(t*.43+i*.077)%1,x=i*97%410-205+35*Math.sin(k*6+i),y=-115-k*296;
  const cloud=g.createRadialGradient(x,y,3,x,y,38+k*34);
  cloud.addColorStop(0,"rgba(234,242,225,"+(.20*Math.sin(k*Math.PI))+")");cloud.addColorStop(1,"#eaf2e100");artCircle(g,x,y,38+k*34,cloud);
 }
}
function vgDrawZipper(g,t,scene,p){
 const slider=scene===0?-155+p*64:scene===1?-220+p*415:scene===2?195-p*415:-145+p*290;
 for(const side of [-1,1]){
  const path=[];for(let y=-360;y<=360;y+=12){const gap=22+Math.max(0,Math.min(1,(slider-y)/130))*184;path.push([side*(gap+73),y]);}
  artLine(g,path,"#163c58",112);artLine(g,path.map(([x,y])=>[x+side*42,y]),"#5790a266",2);
  for(let j=0;j<18;j++){
   const y=j*41-351+(side>0?20:0),gap=22+Math.max(0,Math.min(1,(slider-y)/130))*184;
   const x=side*(gap+20);
   const tooth=g.createLinearGradient(x-34,y-14,x+34,y+14);
   tooth.addColorStop(0,"#929ca2");tooth.addColorStop(.45,"#fff1c8");tooth.addColorStop(1,"#756145");
   artBox(g,x-39,y-13,78,26,8,tooth);
  }
 }
 artBox(g,-111,slider-82,222,154,35,"#cbb08b");
 artBox(g,-89,slider-62,178,117,27,"#2d3c42");
 artLine(g,[[-70,slider-45],[0,slider+4],[0,slider+42]],"#ffe9b1",7);
 artLine(g,[[70,slider-45],[0,slider+4]],"#ffe9b1",7);
}
function vgDrawStick(g,t,scene,p){
 artLine(g,[[-418,273],[418,273]],"#7de5bc70",6);
 artEllipse(g,0,273,330,26,0,"#061014b5");
 const x=scene%2===0?-176+p*260:80-p*155,swing=Math.sin(t*8)*55,bob=Math.cos(t*8)*9;
 const ink="#eefff2",j=scene===0?40:scene%2===1?167:90;
 artCircle(g,x,-150+bob,67,"#c6f6d8");artCircle(g,x+27,-158+bob,6,"#253740");
 artLine(g,[[x,-83+bob],[x,-5+bob],[x+15,99+bob]],ink,16);
 artLine(g,[[x,-25+bob],[x+62,-52+bob],[x+109,-j+swing*.3]],ink,14);
 artLine(g,[[x,-25+bob],[x-62,7+bob],[x-103,25+swing]],ink,14);
 artLine(g,[[x+15,99+bob],[x-44+swing*.35,179],[x-68+swing,261]],ink,16);
 artLine(g,[[x+15,99+bob],[x+49-swing*.35,181],[x+94-swing,261]],ink,16);
 artCircle(g,x+109,-j+swing*.3,13,"#9bfad0");
 const pulse=20+Math.sin(t*4)*6;artCircle(g,241,-145,pulse,"#e8c580");
 artEllipse(g,241,-145,54,54,0,"#f1d59574",3);
}
