const brWatchLines={
 en:["What makes a mechanical watch tick?","Mainspring","Winding coils the mainspring inside its barrel. As it unwinds, it feeds stored energy into the gear train.","Gear train and escapement","Jewel bearings support the tiny pivots. The escapement releases the gear train in steps as the balance wheel rocks back and forth.","In an automatic watch, the swinging rotor winds that same spring."],
 ms:["Kenapa jam mekanikal berdetik?","Spring utama","Bila jam diputar, spring utama bergulung di dalam bekasnya. Bila ia mengendur, tenaga mengalir ke rangkaian gear.","Gear dan mekanisme pelepas","Galas permata menyokong paksi halus. Mekanisme pelepas melepaskan gear langkah demi langkah apabila roda imbangan berayun.","Dalam jam automatik, rotor yang berayun menggulung spring yang sama."]
};
function brWatchPrompt(s){
 return /\b(?:mechanical watch|automatic watch|watch movement|jam mekanikal|jam automatik)\b/i.test(s)||
 (/\b(?:mainspring|escapement|balance wheel)\b/i.test(s)&&/\b(?:gear train|jewel bearings|rotor|winding)\b/i.test(s));
}
function brMetal(g,r,style){
 const c=style==="steel"?["#edf5fb","#7e9bad","#c7d8de","#3d5061"]:["#ffec9b","#bf7828","#f4c46c","#673414"];
 const m=g.createLinearGradient(-r,-r,r,r);c.forEach((v,i)=>m.addColorStop(i/3,v));return m;
}
function brGear(g,x,y,r,teeth,angle,style="brass"){
 g.save();g.translate(x,y);g.rotate(angle);
 g.beginPath();
 for(let j=0;j<teeth*4;j++){
  const a=j/(teeth*4)*Math.PI*2,k=r*(j%4===1||j%4===2?1.095:.93);
  if(j===0)g.moveTo(Math.cos(a)*k,Math.sin(a)*k);else g.lineTo(Math.cos(a)*k,Math.sin(a)*k);
 }
 g.closePath();
 g.moveTo(r*.76,0);g.arc(0,0,r*.76,0,2*Math.PI);
 g.fillStyle=brMetal(g,r,style);g.fill("evenodd");
 g.strokeStyle="#ffebb981";g.lineWidth=2;g.stroke();
 for(let j=0;j<5;j++){const a=j/5*Math.PI*2;artLine(g,[[0,0],[r*.82*Math.cos(a),r*.82*Math.sin(a)]],style==="steel"?"#aabfc8":"#d39a4d",Math.max(8,r*.12));}
 artCircle(g,0,0,r*.18,"#563928");artCircle(g,0,0,r*.11,"#cbdbe0");g.restore();
}
function brRuby(g,x,y,r){
 artCircle(g,x,y,r+3,"#6a3824");artCircle(g,x,y,r,"#a51d4b");artCircle(g,x-3,y-5,r*.45,"#f97ba1");artCircle(g,x,y,r*.22,"#342339");
}
function brWatchLabel(g,text,x,y,px,py){
 const w=Math.max(130,text.length*14+38);
 artLine(g,[[x+w*.5,y+33],[x+w*.5,y+56],[px,py]],"#f6cf7fbf",2);
 artCircle(g,px,py,4,"#ffd892");artBox(g,x,y,w,36,8,"#241b18e8");
 g.fillStyle="#ffdda5";g.font="600 23px system-ui";g.textAlign="center";g.textBaseline="middle";g.fillText(text,x+w/2,y+18,w-12);
}
function brWatchBarrel(g,x,y,r,t,open){
 g.save();g.translate(x,y);
 artCircle(g,0,10,r+9,"#56311b");artCircle(g,0,0,r+7,brMetal(g,r));artCircle(g,0,0,r*.90,"#261c1e");
 const points=[],n=190,turns=5.4;
 for(let j=0;j<=n;j++){
  const p=j/n,a=turns*Math.PI*2*p+t*.77,k=(12+p*r*.77)*(1-.12*Math.sin(t*1.5)*(1-p));
  points.push([k*Math.cos(a),k*Math.sin(a)]);
 }
 artLine(g,points,"#513720",14);artLine(g,points,"#efc573",7);
 artCircle(g,0,0,14,"#d6a56d");
 if(open<1){
  const off=(open-1)*168;
  g.globalAlpha=1-open*.53;artEllipse(g,0,off,r+4,r*.76,0,brMetal(g,r));g.globalAlpha=1;
 }
 g.restore();
}
function brDrawWatch(g,t,i,p,s){
 const ms=s.lang==="ms",scale=i===1?1.03:i===2?.96:.91;
 g.save();g.scale(scale,scale);
 const f=brEase(p),tick=Math.floor(t*5)*.15;
 artCircle(g,0,18,345,"#15151d");artCircle(g,0,5,340,brMetal(g,337,"steel"));artCircle(g,0,8,318,"#26232a");artCircle(g,0,8,306,"#503626");
 const face=g.createRadialGradient(-160,-200,13,0,11,338);face.addColorStop(0,"#a17d53");face.addColorStop(.53,"#624837");face.addColorStop(1,"#211c22");artCircle(g,0,8,299,face);
 for(let j=0;j<135;j++){const z=j*2.399,r=294*Math.sqrt((j+.5)/135);artCircle(g,Math.cos(z)*r,Math.sin(z)*r,1+j%3,"#f9df9d33");}
 for(let j=0;j<8;j++){
  const a=j*Math.PI/4,r=278,x=r*Math.cos(a),y=r*Math.sin(a);
  artCircle(g,x,y,13,"#b69a7c");artLine(g,[[x-7,y-4],[x+7,y+4]],"#5c5757",3);
 }
 brPrism(g,315,-30,69,69,10,5,["#7d8185","#d9d9d6","#5b6267"]);
 if(i===0){
  g.save();g.globalAlpha=1-f;artCircle(g,0,5,297,"#131d2d");
  for(let j=0;j<12;j++){const a=j*Math.PI/6,x=Math.sin(a),y=-Math.cos(a);artLine(g,[[x*248,y*248],[x*270,y*270]],"#e3d3b3",8);}
  g.translate(0,5);g.rotate(-.9);artLine(g,[[0,13],[0,-140]],"#d5ba89",12);g.rotate(1.7+tick*.5);artLine(g,[[0,17],[0,-221]],"#f0d0a2",6);artCircle(g,0,0,13,"#c99357");g.restore();
  g.save();g.globalAlpha=f; brWatchBarrel(g,-109,-95,104,t,1);brGear(g,89,34,84,28,-t*.48);brGear(g,-68,111,55,20,t*.74,"steel");brRuby(g,89,34,15);g.restore();
 }else if(i===1){
  brWatchBarrel(g,-64,1,164,t,brEase(p*2));
  brGear(g,178,112,75,26,-t*.5);
  brWatchLabel(g,ms?"Spring utama":"Mainspring",-207,-289,-65,-28);
 }else if(i===2){
  const enter=200*(1-brEase(p*3));
  brGear(g,-188,-72,76,34,t*.38);brGear(g,-54,-58+enter,55,22,-t*.58,"steel");
  brGear(g,38,7-enter,57,25,t*.58);brGear(g,152,44,41,16,-tick,"steel");
  brRuby(g,-188,-72,15);brRuby(g,-54,-58+enter,12);brRuby(g,38,7-enter,11);
  const rock=.36*Math.sin(t*15);
  g.save();g.translate(127,145);g.rotate(rock);
  artEllipse(g,0,0,60,60,0,"#f3c77d",10);
  for(let j=0;j<3;j++){const a=j*2.094;artLine(g,[[0,0],[58*Math.cos(a),58*Math.sin(a)]],"#ffc778",8);}
  brRuby(g,0,0,13);g.restore();
  brWatchLabel(g,ms?"Gear dan galas":"Gear train / jewel bearings",-260,-270,-101,-61);
  brWatchLabel(g,ms?"Pelepas":"Escapement",139,-203,152,44);
  brWatchLabel(g,ms?"Roda imbangan":"Balance wheel",57,244,127,160);
 }else{
  brWatchBarrel(g,-77,-101,103,t,1);brGear(g,92,-4,58,25,-t*.52);brRuby(g,92,-4,14);
  g.save();g.rotate(Math.sin(t*1.7)*.88+.3);
  g.beginPath();g.arc(0,0,271,.14,Math.PI-.14);g.arc(0,0,139,Math.PI-.14,.14,true);g.closePath();
  g.fillStyle=brMetal(g,273,"steel");g.fill();g.strokeStyle="#fff6d990";g.lineWidth=3;g.stroke();
  artLine(g,[[0,0],[0,148]],"#9fadb9",30);brRuby(g,0,0,19);g.restore();
  brWatchLabel(g,ms?"Rotor berayun":"Oscillating weight / rotor",-258,-300,9,128);
 }
 g.restore();
}
