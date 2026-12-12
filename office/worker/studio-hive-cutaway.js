const brHiveLines={
 en:["A beehive runs like a living workshop.","Honey cells","Workers shape wax into hexagonal cells. Some cells hold nectar; as water evaporates, it thickens into honey.","Brood comb and queen","In the brood comb the queen lays eggs. Nurse bees feed the larvae as they grow.","Back from a good flower patch, a worker’s waggle dance signals its direction and distance."],
 ms:["Sarang lebah macam bengkel hidup.","Sel madu","Lebah pekerja membentuk lilin jadi sel segi enam. Air dalam nektar menyejat, lalu nektar memekat menjadi madu.","Sel anak dan ratu","Ratu bertelur dalam sel anak. Lebah penjaga menyuap larva ketika ia membesar.","Bila jumpa bunga, tarian goyang lebah pekerja tunjuk arah dan jarak kepada kumpulannya."]
};
function brHiveMatch(prompt){return /\b(bee(?:s|hive|swax)?|hive|honeycomb|lebah)\b/i.test(prompt);}
function brHex(x,y,r){
 return Array.from({length:6},(_,i)=>{const a=(i+.5)*Math.PI/3;return [x+Math.cos(a)*r,y+Math.sin(a)*r];});
}
function brHiveCell(g,x,y,r,state,t){
 const amber=g.createLinearGradient(x-r,y-r,x+r,y+r);amber.addColorStop(0,"#ffe19a");amber.addColorStop(.47,"#bb682c");amber.addColorStop(1,"#4a241a");
 brPoly(g,brHex(x,y+10,r*1.04),"#4c251c");
 brPoly(g,brHex(x,y,r),amber,"#985124");
 const inner=brHex(x+4,y+6,r*.77),cup=g.createRadialGradient(x-18,y-15,3,x,y,Math.max(2,r));
 cup.addColorStop(0,state==="honey"?"#db8a2d":"#5d311c");cup.addColorStop(1,"#311a1a");
 brPoly(g,inner,cup);
 if(state==="honey"){
  g.save();brPoly(g,inner,"#c9751d");g.clip();
  const pool=g.createRadialGradient(x-16,y-13,3,x,y,r*.85);pool.addColorStop(0,"#ffd468");pool.addColorStop(.64,"#c07724");pool.addColorStop(1,"#582b19");artEllipse(g,x,y+12,r*.71,r*.63,0,pool);
  artEllipse(g,x-15,y-5+Math.sin(t)*3,r*.22,r*.047,-.25,"#fff1b5");
  artCircle(g,x+12,y+8,2.8,"#f8bc58");g.restore();
 }else if(state==="brood"){
  const gr=g.createLinearGradient(x-r*.55,y-r*.3,x+r*.4,y+r*.43);gr.addColorStop(0,"#fff0ba");gr.addColorStop(1,"#aa7847");
  artEllipse(g,x+1,y+10,r*.36,r*.27,-.63,gr);artEllipse(g,x-8,y+13,r*.16,r*.11,-.63,"#97623c");
  for(let j=0;j<4;j++)artEllipse(g,x-10+j*5,y+19-j*5,r*.18,r*.027,-.63,"#fde4a692");
 }else if(state==="egg"){
  artEllipse(g,x+7,y+8,r*.071,r*.20,.46,"#fff2c8");
 }
}
function brBee(g,x,y,scale,turn,t,queen=false){
 g.save();g.translate(x,y);g.rotate(turn);g.scale(scale,scale);
 artEllipse(g,12,32,78,20,0,"#0f0b136b");
 // Wings, veins, jointed legs and separate thorax/head, not a single icon.
 const flap=12*Math.sin(t*42),abdomen=queen?68:48;
 for(const side of [-1,1]){
  g.save();g.scale(1,side);g.rotate((flap/90+.08)*side);
  const wing=g.createLinearGradient(5,-10,78,-58);wing.addColorStop(0,"#fff4cebf");wing.addColorStop(1,"#c9e5e82e");
  artEllipse(g,21,-24,66,20,-.48,wing);artEllipse(g,19,-22,65,20,-.48,"#f9e2af77",1.7);
  for(let j=0;j<3;j++)artLine(g,[[-7,-12],[23+j*8,-30-j*3],[58+j*5,-47+j*7]],"#c4c2aa82",1);
  g.restore();
  for(let j=0;j<3;j++){const xx=-23+j*18;artLine(g,[[xx,side*12],[xx+(j-1)*14,side*(23+Math.sin(t*11+j)*4)],[xx+14,side*29]],"#4c2c19",3);}
 }
 const body=g.createLinearGradient(0,-30,0,32);body.addColorStop(0,"#ffd18c");body.addColorStop(.36,queen?"#ed9b48":"#ce8e42");body.addColorStop(1,"#532d1e");
 g.save();g.beginPath();g.ellipse(34,0,abdomen,queen?22:27,0,0,Math.PI*2);g.clip();
 artEllipse(g,34,0,abdomen,queen?22:27,0,body);
 for(let j=0;j<4;j++){const xx=9+j*(queen?22:15);artEllipse(g,xx,1,queen?6:6.5,28,-.04,"#462323");}
 g.restore();
 artEllipse(g,-14,0,27,26,0,body);artEllipse(g,-42,0,19,17,0,"#62402e");artEllipse(g,-51,-5,8,7,0,"#211823");artCircle(g,-53,-8,2,"#eec17c");
 for(let j=0;j<11;j++)artLine(g,[[-31+j*3,-18+Math.sin(j)*5],[-35+j*3,-26+Math.sin(j)*3]],"#f5b8659f",1);
 artLine(g,[[-51,-7],[-62,-13],[-70,-8]],"#482b1e",2.5);artLine(g,[[-51,8],[-63,12],[-69,7]],"#482b1e",2.5);
 g.restore();
}
function brDrawHive(g,i,p,t,s){
 const en=s.lang!=="ms",f=brEase(p),r=i===2?77:62;
 for(let row=-4;row<=4;row++)for(let col=-4;col<=4;col++){
  const x=(col+(row%2)*.5)*r*1.72,y=row*r*1.5;
  const center=Math.abs(row)<=1&&Math.abs(col)<=1;
  let state=(col+row*2)%4===0?"honey":"empty";
  if(i===1&&row<1&&(col+row)%3!==0)state="honey";
  if(i===2&&center)state=row===0&&col===0?"egg":"brood";
  if(Math.abs(x)>510||Math.abs(y)>430)continue;
  if(i===1&&row===1&&col===0){
   g.save();g.globalAlpha=.22+f*.78;brHiveCell(g,x,y,r,state,t);g.restore();
  }else brHiveCell(g,x,y,r,state,t);
 }
 if(i===0){brBee(g,120-f*235,10+55*Math.sin(t*.7),1.69,-.23,t);brBee(g,-195+f*129,245,1.10,Math.PI+.15,t+.2);}
 if(i===1){
  brBee(g,44-54*f,81+10*Math.sin(t*2),1.69,-.16,t);
  for(let j=0;j<9;j++){const k=(t*.9+j*.15)%1;artCircle(g,-101-6*Math.sin(t+j)+k*62,88+k*56,2+j%4,"#ffe3a0cd");}
 }
 if(i===2){
  brBee(g,100-f*84,-36+f*28,1.69,Math.PI*.89,t,true);
  brBee(g,-186+60*f,101+5*Math.sin(t*3),1.30,-.19,t+.6);
  brWatchLabel(g,en?"Queen Bee":"Ratu",-250,-302,46,-20);
  brWatchLabel(g,en?"Larvae":"Larva",130,-214,116,75);
 }
 if(i===3){
  const u=t*2.5,route=Array.from({length:73},(_,j)=>{const a=j/72*Math.PI*2;return [147*Math.sin(a),93*Math.sin(2*a)];});
  artLine(g,route,"#f7d58f8a",4);
  brBee(g,147*Math.sin(u),93*Math.sin(2*u),1.5,Math.atan2(186*Math.cos(u*2),147*Math.cos(u))+Math.PI,t);
  brBee(g,-204,191,1.04,-.3,t+.5);
 }
 const labels=en?["Honeycomb","Honey Cells","Brood Comb","Waggle Dance"]:["Sarang Lebah","Sel Madu","Sel Anak","Tarian Goyang"];
 g.fillStyle="#ffe4b0";g.font="650 28px system-ui";g.textBaseline="middle";g.textAlign="center";
 artBox(g,-171,-434,342,41,9,"#261812eb");g.fillText(labels[i],0,-413,310);
}
