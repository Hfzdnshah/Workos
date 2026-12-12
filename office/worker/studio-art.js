const artOptions={auto:"Auto from scene text",space:"Space & orbits",lab:"Water & particles",person:"Character & story",nature:"Landscape & growth",diagram:"Diagram & connections",force:"Vehicle & force diagram"};
function artKind(text,i){
 const tests={force:/cybertruck|truck|traction|tarik|kenderaan|towing|wheel|force|daya|friction/i,space:/planet|orbit|space|galax|bintang|angkasa|bulan|matahari|gravity|gravit/i,lab:/water|liquid|droplet|bubble|tension|soap|experiment|air\b|sabun|cecair|molekul|paperclip/i,person:/cat|kucing|orang|student|family|friend|child|budak|makan|story|cerita|character|shop/i,nature:/forest|ocean|tree|plant|jungle|hutan|pokok|laut|bunga|bumi/i,diagram:/data|connect|system|network|brain|how|flow|cara|proses|rangkaian/i};
 return Object.keys(tests).find(k=>tests[k].test(text))||["diagram","person","nature","lab","space"][i%5];
}
function artInputs(reset=false){
 const host=$("videoArtChoices");if(!host?.children||typeof document.createElement!=="function")return;
 const items=[$("videoTitle").value,...$("videoSteps").value.split(/\r?\n/).filter(t=>t.trim()).slice(0,5),$("videoCta").value];
 const prev=reset?[]:Array.from(host.querySelectorAll("select"),s=>s.value);
 if(!reset&&prev.length===items.length)return;
 const last=prev.at(-1);
 host.replaceChildren();
 items.forEach((text,i)=>{
  const closing=i===items.length-1,label=document.createElement("label"),select=document.createElement("select");
  label.textContent=i===0?"Opening":closing?"Closing":"Scene "+i;
  for(const [k,v] of Object.entries(artOptions)){const opt=document.createElement("option");opt.value=k;opt.textContent=v;select.append(opt);}
  select.value=(closing?last:(i<prev.length-1?prev[i]:null))||"auto";
  select.onchange=()=>videoRefresh(true);label.append(select);host.append(label);
 });
}
function artSettings(){
 const host=$("videoArtChoices");
 return Array.from(host?.querySelectorAll?.("select")||[],s=>s.value);
}
function artCircle(g,x,y,r,fill){g.fillStyle=fill;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill();}
function artBox(g,x,y,w,h,r,fill){g.fillStyle=fill;g.beginPath();g.roundRect(x,y,w,h,r);g.fill();}
function artEllipse(g,x,y,a,b,tilt,color,line=0){
 g.beginPath();g.ellipse(x,y,a,b,tilt,0,Math.PI*2);
 if(line){g.strokeStyle=color;g.lineWidth=line;g.stroke();}else{g.fillStyle=color;g.fill();}
}
function artLine(g,points,c,width){
 g.strokeStyle=c;g.lineWidth=width;g.lineCap="round";g.beginPath();g.moveTo(...points[0]);for(const p of points.slice(1))g.lineTo(...p);g.stroke();
}
function artDraw(g,t,s){
 const lines=[s.title,...s.steps,s.cta], starts=(typeof fcRenderStarts==="function"?fcRenderStarts(s):fcMotionStarts(s.seconds,s.steps.length));
 const i=Math.max(0,starts.findLastIndex(x=>x<=t)), dt=t-starts[i];
 const text=lines[i]||"", selected=s.art?.[i], kind=selected&&selected!=="auto"&&artOptions[selected]?selected:artKind(text,i);
 const theme={space:["#151c53","#7985ff","#ffca68"],lab:["#102d4a","#55d7e0","#ffc67b"],person:["#4c2256","#ff87a3","#ffd36d"],nature:["#183d47","#66d9ad","#ffd077"],diagram:["#20264e","#9e8cff","#5de5cb"],force:["#142c38","#62bfce","#ffcb70"]}[kind];
 const [bg,main,accent]=theme,depth=s.motion==="depth";
 const frame=typeof shotRows==="function"?shotRows(s)[i]:null;
 if(frame?.ref){
  const progress=dt/Math.max(1,frame.end-frame.start);
  shotPaint(g,frame.ref,frame.move,progress);
 }else{
 g.fillStyle=bg;g.fillRect(0,0,1080,1920);
 if(depth){
  const lit=g.createRadialGradient(560+Math.sin(t*.6)*95,690,80,540,740,790);
  lit.addColorStop(0,main+"84");lit.addColorStop(.53,bg);lit.addColorStop(1,"#070f20");
  g.fillStyle=lit;g.fillRect(0,0,1080,1920);
  const horizon=967;
  for(let n=-4;n<=4;n++)artLine(g,[[540+n*16,horizon],[540+n*219,1258]],"#e1faff1e",2);
  for(let j=0;j<7;j++){const y=horizon+j*j*8+(t*12%8);artLine(g,[[80,y],[1000,y]],"#e1faff12",2);}
 }

 artCircle(g,540,772,357,"#ffffff0d");
 artCircle(g,540,772,309,"#ffffff10");
 for(let k=0;k<21;k++){
  const x=92+k*241%896, y=347+k*173%897;
  artCircle(g,x+(depth?Math.sin(t*.65+k)*24:0),y,3+k%5,k%4===0?"#ffffff55":"#ffffff22");
 }
 g.save();
 const enter=1-(1-Math.min(1,dt/.48))**3;
 const f=.94+.06*enter+(depth?.08*(1-Math.exp(-dt*.6)):0);
 g.translate(540+(depth?Math.sin(dt*.9)*17:0),768+(1-enter)*32);g.scale(f,f);
 if(kind==="force"){
  const shift=Math.sin(t*1.65)*24;g.save();g.translate(shift,0);
  artEllipse(g,0,148,292,30,0,"#060a1479");
  artLine(g,[[-302,160],[295,160]],"#90d4d183",5);
  const poly=(pts,fill)=>{g.fillStyle=fill;g.beginPath();g.moveTo(...pts[0]);for(const pt of pts.slice(1))g.lineTo(...pt);g.closePath();g.fill();};
  poly([[-236,58],[-226,-36],[-105,-50],[-54,-113],[80,-113],[168,-43],[239,-35],[256,56]],main);
  poly([[-225,-36],[-105,-50],[-54,-113],[80,-113],[168,-43],[239,-35],[219,-16]],"#bbf0f1");
  poly([[-84,-48],[-39,-97],[74,-97],[139,-47]],"#163c50");
  artBox(g,-239,47,495,29,8,"#458495");
  for(const x of [-150,155]){
   artCircle(g,x,79,53,"#0b1928");artCircle(g,x,79,30,"#86bdc8");
   const a=t*4;artLine(g,[[x-24*Math.cos(a),79-24*Math.sin(a)],[x+24*Math.cos(a),79+24*Math.sin(a)]],bg,6);artCircle(g,x,79,10,accent);
  }
  const arrow=180+80*(.5+.5*Math.sin(t*2.6));artLine(g,[[-137,-187],[-137+arrow,-187]],accent,12);
  poly([[-137+arrow+27,-187],[-137+arrow-2,-212],[-137+arrow-2,-162]],accent);
  g.restore();
 }else if(kind==="space"){
  artEllipse(g,0,0,302,120,-.35,"#bdbeff77",6);
  artCircle(g,0,0,176,main);
  artEllipse(g,-20,-60,130,25,-.3,"#b9a7ff");
  artEllipse(g,15,45,152,28,-.3,"#505fc0");
  const a=t*.9, x=300*Math.cos(a),y=116*Math.sin(a);
  artCircle(g,x*Math.cos(.35)+y*Math.sin(.35),y*Math.cos(.35)-x*Math.sin(.35),30,accent);
  artCircle(g,-232,-180,20,"#ff8bab");
 }else if(kind==="lab"){
  artBox(g,-206,-160,412,338,50,"#9af7ff");
  artBox(g,-184,-139,368,295,30,bg);
  artBox(g,-184,-26,368,181,28,main);
  for(let n=0;n<6;n++){const x=-153+n*59,y=118-((t*55+n*23)%147);artCircle(g,x+12*Math.sin(t*3+n),y,8+n%3*4,"#f7fcff9c");}
  artEllipse(g,0,207,205,22,0,"#00000039");
  const drop=-248+(t*112)%197;artCircle(g,0,drop,22,accent);
  artLine(g,[[0,drop-33],[-14,drop-8],[14,drop-8],[0,drop-33]],accent,9);
 }else if(kind==="person"){
  const blink=Math.floor(t*10)%38===28,h=Math.sin(t*3)*10;
  artEllipse(g,0,206,246,24,0,"#00000041");
  artBox(g,-124,19+h,248,194,65,main);
  artCircle(g,0,-65+h,134,accent);
  if(/kucing|cat/i.test(text)){
   artLine(g,[[-92,-145+h],[-112,-246+h],[-31,-173+h]],accent,38);
   artLine(g,[[93,-145+h],[110,-246+h],[31,-173+h]],accent,38);
  }
  artEllipse(g,-46,-70+h,13,blink?3:19,0,bg);
  artEllipse(g,46,-70+h,13,blink?3:19,0,bg);
  artLine(g,[[-28,-19+h],[0,-7+h],[28,-19+h]],bg,8);
  const wave=Math.sin(t*7)*38;artLine(g,[[105,85+h],[188,48+h],[224,-22+wave]],main,34);artCircle(g,224,-22+wave,29,accent);
 }else if(kind==="nature"){
  artCircle(g,145,-145+Math.sin(t*.42)*25,81,accent);
  artEllipse(g,0,89,290,138,0,"#286573");
  artEllipse(g,0,144,306,97,0,main);
  for(let j=0;j<3;j++){
   const x=-166+j*166, off=Math.sin(t*2+j)*16;
   artLine(g,[[x,137],[x,-53+off]],"#ee9a67",21);
   artCircle(g,x+off,-67,61,"#22686d");artCircle(g,x-23+off,-94,55,"#8ff1bd");
  }
 }else{
  const nodes=[[-172,-135],[164,-129],[0,153]];
  for(let j=0;j<nodes.length;j++){
   const a=nodes[j],b=nodes[(j+1)%nodes.length],p=(t*.75+j*.32)%1;
   artLine(g,[a,b],"#d7d6ff66",9);
   artCircle(g,a[0]+(b[0]-a[0])*p,a[1]+(b[1]-a[1])*p,16,accent);
  }
  nodes.forEach(([x,y],j)=>{artCircle(g,x,y,77+(Math.sin(t*3+j)+1)*7, j===2?accent:main);artCircle(g,x,y,34,bg);});
 }
 g.restore();
 }
 g.textAlign="left";g.textBaseline="middle";
 g.font="700 36px system-ui";g.fillStyle=accent;
 g.fillText(i===0?"OPENING":i===lines.length-1?"CLOSING":"SCENE "+String(i).padStart(2,"0"),98,212);
 if(s.captions!==false){
  const compact=s.captionLook!=="solid",words=text.replace(/\*/g,"").split(/\s+/);
  const width=compact?720:806;let rows=[],size=compact?54:65;
  for(;size>=(compact?39:43);size-=3){
   g.font="700 "+size+"px system-ui";rows=[];let row="";
   for(const w of words){const n=row?row+" "+w:w;if(row&&g.measureText(n).width>width){rows.push(row);row=w;}else row=n;}
   if(row)rows.push(row);if(rows.length<=4)break;
  }
  if(rows.length>4)rows[3]=rows[3].replace(/…$/,"")+"…";
  if(compact){
   const lines=rows.slice(0,4),spacing=Math.max(60,size+10),height=lines.length*spacing+45;
   artBox(g,105,1450-height,810,height,22,"#0e1927ee");
   g.fillStyle=accent;g.fillRect(119,1450-height+16,5,height-32);
   g.fillStyle="#fffdf2";
   lines.forEach((r,j)=>g.fillText(r,145,1450-height+22+spacing*(j+.5),width));
  }else{
   artBox(g,87,1145,866,344,28,"#0a1326f5");
   g.fillStyle="#fff";
   rows.slice(0,4).forEach((r,j)=>g.fillText(r,118,1317-(Math.min(4,rows.length)-1)*36+j*72,width));
  }
 }
 g.fillStyle="#ffffff32";g.fillRect(98,1650,884,7);
 g.fillStyle=accent;g.fillRect(98,1650,884*Math.min(1,t/s.seconds),7);
 if(s.handle){g.font="600 34px system-ui";g.fillText(s.handle,98,1742,870);}
}
