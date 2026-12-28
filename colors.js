'use strict';
const $=id=>document.getElementById(id),ctx=c=>c.getContext('2d',{willReadFrequently:true});
const sheet=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
const labels=['透明','肌','髪','服'],palette=['','#ffc79f','#476bbb','#c04758'];
let w,h,original,mask,paint,regions,outer,spots,missing=[],focus=-1,tool=1,historyList=[];
const message=t=>$('status').textContent=t;
function choose(n){
  tool=n;
  for(let i=0;i<=3;i++)$(i?'label'+i:'erase').setAttribute('aria-pressed',i===n);
}
for(let i=1;i<=3;i++){
  const b=document.createElement('button'),el=document.createElement('input');
  b.id='label'+i;b.textContent=labels[i];b.onclick=()=>choose(i);
  el.type='color';el.value=palette[i];el.id='color'+i;el.setAttribute('aria-label',labels[i]+'の色');
  el.oninput=()=>{palette[i]=el.value;choose(i);draw()};
  $('palette').append(b,el);
}
$('erase').onclick=()=>choose(0);
function load(source,saved){
  const width=source.width,height=source.height,size=width*height;
  if(!size||size>4194304||Math.max(width,height)>8192)throw Error('419万画素以内、一辺8192 px以内の線画をお使いください。');
  const img=ctx(source).getImageData(0,0,width,height),d=img.data;
  let next=new Uint8Array(size);
  if(saved){
    if(saved.format!=='ink-colors/1'||!Array.isArray(saved.palette)||saved.palette.length!==4||
       saved.palette.slice(1).some(c=>!/^#[a-f0-9]{6}$/i.test(c))||typeof saved.mask!=='string'||saved.mask.length>6000000)throw Error('作業JSONを確認してください。');
    next=Uint8Array.from(atob(saved.mask),c=>c.charCodeAt(0));
    if(next.length!==size||next.some(i=>i>3))throw Error('塗り分けのデータが不正です。');
    $('bridge').checked=saved.bridge===true;$('limit').value=saved.limit;
    for(let i=1;i<=3;i++)palette[i]=$('color'+i).value=saved.palette[i];
  }else{
    for(let p=0;p<d.length;p+=4){
      const l=(d[p]*.299+d[p+1]*.587+d[p+2]*.114);
      d[p+3]=Math.round(d[p+3]*(1-l/255));d[p]=d[p+1]=d[p+2]=0;
    }
  }
  w=width;h=height;original=img;paint=next;historyList=[];
  for(const id of ['lines','mix']){$(id).width=w;$(id).height=h}
  ctx($('lines')).putImageData(img,0,0);choose(1);analyze();
}
// Scan for small breaks with continuing ink on both sides. Never draw onto the source.
function analyze(){
  const n=w*h,max=Math.max(0,Math.min(8,Math.floor(Number($('limit').value)||0)));
  $('limit').value=max;mask=new Uint8Array(n);spots=[];
  for(let i=0;i<n;i++)mask[i]=original.data[4*i+3]>=96?1:0;
  // A connected corner can resemble two endpoints on a single scan line.
  function joined(start,end){
    const x=start%w,y=Math.floor(start/w),radius=max+2,seen=new Set([start]);
    for(const k of seen)for(const delta of [-1,1,-w,w,-w-1,-w+1,w-1,w+1]){
      const j=k+delta;
      if(mask[j]!==1||Math.abs(j%w-k%w)>1||Math.abs(j%w-x)>radius||Math.abs(Math.floor(j/w)-y)>radius)continue;
      if(j===end)return true;
      seen.add(j);
    }
    return false;
  }
  if(max)for(let i=0;i<n;i++){
    if(mask[i]!==1)continue;
    for(const step of [1,w]){
      const pos=step===1?i%w:Math.floor(i/w),edge=step===1?w:h;
      if(!pos||pos+3>=edge||mask[i-step]!==1||mask[i+step]===1)continue;
      let len=1;
      while(len<=max&&pos+len+2<edge&&mask[i+step*(len+1)]!==1)len++;
      if(len>max||pos+len+2>=edge||mask[i+step*(len+1)]!==1||mask[i+step*(len+2)]!==1)continue;
      if(joined(i,i+step*(len+1)))continue;
      const adjacent=mask[i+step-(step===1?w:1)]===2;
      for(let k=1;k<=len;k++)mask[i+step*k]=2;
      if(!adjacent)spots.push(i+step*Math.ceil(len/2));
    }
  }
  const close=$('bridge').checked,queue=new Int32Array(n);
  regions=new Int32Array(n);outer=new Set([0]);let id=0,end;
  const push=i=>{if(!regions[i]&&mask[i]!==1&&!(close&&mask[i]===2)){regions[i]=id;queue[end++]=i}};
  for(let i=0;i<n;i++){
    if(regions[i]||mask[i]===1||(close&&mask[i]===2))continue;
    id++;end=0;push(i);
    for(let j=0;j<end;j++){
      const k=queue[j],x=k%w;
      if(!x||x===w-1||k<w||k>=n-w)outer.add(id);
      if(x)push(k-1);if(x<w-1)push(k+1);if(k>=w)push(k-w);if(k<n-w)push(k+w);
    }
  }
  focus=-1;message('線画 '+w+' × '+h+' px');draw();
}
function colors(only=0){
  const c=sheet(w,h),g=ctx(c),pixels=g.createImageData(w,h),d=pixels.data;
  const ink=palette.map(c=>[1,3,5].map(k=>parseInt(c.slice(k,k+2),16)));
  for(let i=0;i<paint.length;i++){
    const k=paint[i];if(!k||only&&only!==k)continue;
    d[4*i]=ink[k][0];d[4*i+1]=ink[k][1];d[4*i+2]=ink[k][2];d[4*i+3]=255;
  }
  g.putImageData(pixels,0,0);return c;
}
function composite(){
  const c=colors();ctx(c).drawImage($('lines'),0,0);return c;
}
function draw(){
  const g=ctx($('mix')),pic=composite();g.clearRect(0,0,w,h);g.drawImage(pic,0,0);
  const d=ctx($('lines')).getImageData(0,0,w,h).data,base=original.data;
  let diff=0;const todo=new Map(),overlay=g.createImageData(w,h);
  for(let i=0;i<paint.length;i++){
    const k=4*i;
    if(d[k]!==base[k]||d[k+1]!==base[k+1]||d[k+2]!==base[k+2]||d[k+3]!==base[k+3])diff++;
    const id=regions[i];
    if(!paint[i]&&!outer.has(id)){
      if(!todo.has(id))todo.set(id,i);
      overlay.data.set([255,202,34,104],k);
    }
  }
  missing=[...todo.values()];
  if($('guide').checked){
    const layer=sheet(w,h);ctx(layer).putImageData(overlay,0,0);g.drawImage(layer,0,0);
    const circle=(i,color)=>{g.lineWidth=Math.max(1,w/235);g.strokeStyle=color;g.beginPath();g.arc(i%w,Math.floor(i/w),Math.max(4,w/55),0,Math.PI*2);g.stroke()};
    for(const i of spots.slice(0,2000))circle(i,'#f33249');
    if(missing[focus]!=null)circle(missing[focus],'#006fde');
  }
  $('diff').value='抽出直後からの線画の変化　'+diff+' 画素';
  $('stats').value='隙間 '+spots.length+' か所 ／ 未着色 '+missing.length+' 領域';
  $('undo').disabled=!historyList.length;$('next').disabled=!missing.length;
}
$('mix').onclick=e=>{
  const i=Math.floor(e.offsetY*h/$('mix').clientHeight)*w+Math.floor(e.offsetX*w/$('mix').clientWidth),id=regions[i];
  if(!id||outer.has(id))return message(!id?'線の内側を選んでください。':'外側とつながっています。隙間を確認してください。');
  historyList.push(paint.slice());if(historyList.length>12)historyList.shift();
  for(let j=0;j<paint.length;j++)if(regions[j]===id)paint[j]=tool;
  focus=-1;message(tool?labels[tool]+'を塗りました。':'色を外しました。');draw();
};
$('undo').onclick=()=>{if(historyList.length){paint=historyList.pop();draw()}};
$('bridge').onchange=$('limit').onchange=analyze;$('guide').onchange=draw;
$('next').onclick=()=>{focus=(focus+1)%missing.length;$('guide').checked=true;draw()};
function save(blob,name){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),15000);
}
const json=(data,name)=>save(new Blob([JSON.stringify(data)],{type:'application/json'}),name);
$('project').onclick=()=>{
  const layers=[1,2,3,0].map(i=>({id:'ink-'+i,name:i?labels[i]:'線画',type:'raster',mode:'source-over',opacity:1,clip:false,visible:true,dataURL:(i?colors(i):$('lines')).toDataURL()}));
  json({format:'SimplePaint',version:2,width:w,height:h,activeLayer:0,layers},'colors.simplepaint');
};
$('work').onclick=()=>{
  let data='';for(let i=0;i<paint.length;i+=8192)data+=String.fromCharCode(...paint.subarray(i,i+8192));
  json({format:'ink-colors/1',source:$('lines').toDataURL(),mask:btoa(data),palette,limit:$('limit').value,bridge:$('bridge').checked},'colors.json');
};
for(const [id,fn] of [['result',composite],['color',colors],['line',()=>$('lines')]])$(id).onclick=()=>fn().toBlob(b=>save(b,id+'.png'));
$('open').onclick=()=>$('file').click();
$('file').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return;
  try{
    let file=f,data;
    if(/\.json$/i.test(f.name)){
      data=JSON.parse(await f.text());
      if(typeof data?.source!=='string'||!data.source.startsWith('data:image/png;base64,'))throw Error('作業JSONをお選びください。');
      file=await (await fetch(data.source)).blob();
    }
    const img=await createImageBitmap(file);
    if(img.width*img.height>4194304)throw Error('419万画素以下に縮小してください。');
    const c=sheet(img.width,img.height);ctx(c).drawImage(img,0,0);img.close();load(c,data);
  }catch(error){message('読込失敗。'+error.message)}
};
function demo(){
  const c=sheet(300,216),g=ctx(c);
  g.lineWidth=2;g.strokeRect(93,20,114,104);g.strokeRect(62,124,176,74);
  g.beginPath();g.moveTo(93,67);g.lineTo(140,67);g.lineTo(145,53);g.lineTo(150,67);g.lineTo(207,67);g.stroke();
  g.clearRect(92,40,2,3);g.fillRect(115,83,7,10);g.fillRect(175,83,7,10);g.fillRect(143,108,14,2);
  $('limit').value=3;$('bridge').checked=true;load(c);
}
$('demo').onclick=demo;demo();
