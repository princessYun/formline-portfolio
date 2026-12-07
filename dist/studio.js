const q=s=>document.querySelector(s);
const views=['등각도','정면도','평면도','우측면도'];
let view=0;
const cyl=()=>q('#shape').value==='cylinder';
const sphere=()=>q('#shape').value==='sphere';
const bolt=()=>q('#shape').value==='boltPlate';
let currentBoltModel=null;
function init(values){
 if(!Array.isArray(values))values=null;
 const settings=bolt()?FormlineBoltPlate.fields.map(field=>[field.label,field.defaultValue,field.key]):cyl()?[['지름',80],['높이',60]]:sphere()?[['지름',80]]:[['가로',120],['세로',80],['두께',24]];
 q('#inputs').className=bolt()?'fields-grid':'';
 q('#inputs').innerHTML=settings.map(([label,n,key],i)=>`<div class="field ${bolt()&&i===2?'field-wide':''}"><label for="d${i}">${label} (mm)</label><input type="number" id="d${i}" ${key?'data-field="'+key+'"':''} min="${bolt()?'0':'0.001'}" ${bolt()?'':'max="100000"'} step="any" value="${values?(values[i]??''):n}" aria-describedby="msg"></div>`).join('');
 q('#example').hidden=!bolt();q('#coordinates').hidden=!bolt();
 q('#export-note').textContent=bolt()?'판 중심을 원점으로 외곽과 구멍 4개를 mm 단위로 저장합니다. 표시한 치수는 DXF에도 선과 문자로 포함됩니다.':'정면도·평면도·우측면도를 실제 치수(mm)로 저장합니다. 표시한 치수는 DXF에도 선과 문자로 포함됩니다.';
 draw();
}
function plateInput(){return Object.fromEntries(Array.from(document.querySelectorAll('#inputs input'),el=>[el.dataset.field,el.validity.badInput?'not-a-number':el.value]));}
function showErrors(errors){
 const box=q('#msg');box.replaceChildren();
 for(const el of document.querySelectorAll('#inputs input'))el.setAttribute('aria-invalid',String(errors.some(error=>error.field===el.dataset.field)));
 if(errors.length){const list=document.createElement('ul');for(const error of errors){const item=document.createElement('li');item.textContent=error.message;list.append(item)}box.append(list)}
}
const escapeText=text=>String(text).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
// SVG uses this model's exact mm coordinates, including the four circles.
// Only the page transform and readable screen font size differ from the DXF.
function sketchPlate(model){
 const b=model.bounds,k=Math.min(580/(b.maxX-b.minX),340/(b.maxY-b.minY)),cx=(b.minX+b.maxX)/2,cy=(b.minY+b.maxY)/2;
 const P=p=>[350+(p[0]-cx)*k,220-(p[1]-cy)*k];
 return model.entities.filter(e=>q('#dimensions').checked||!['DIMENSION','DIM_TEXT'].includes(e.layer)).map(e=>{
 const attrs=`data-layer="${e.layer}"`;
 if(e.type==='LINE'){const a=P(e.a),b=P(e.b),cls=e.layer==='CENTER'?'centerline':e.layer==='DIMENSION'?'dimension-line':'outline';return `<path ${attrs} class="${cls}" d="M${a}L${b}" fill="none"/>`}
 if(e.type==='CIRCLE'){const p=P(e.center);return `<circle ${attrs} class="hole" data-mm-x="${e.center[0]}" data-mm-y="${e.center[1]}" data-mm-radius="${e.radius}" cx="${p[0]}" cy="${p[1]}" r="${e.radius*k}"/>`}
 if(e.type==='SOLID')return `<polygon ${attrs} class="dimension-arrow" points="${e.points.map(P).join(' ')}"/>`;
 if(e.type==='TEXT')return `<text ${attrs} class="dimension-text" style="text-anchor:${e.align==='left'?'start':'middle'}" transform="translate(${P(e.at)}) rotate(${-e.rotation})">${escapeText(e.text.replace(/%%c/gi,'Ø'))}</text>`;
 return '';
 }).join('');
}
function drawPlate(){
 const result=FormlineBoltPlate.create(plateInput());
 currentBoltModel=result.model;showErrors(result.errors);q('#save').disabled=!result.ok;
 q('nav').innerHTML='<button type="button" aria-pressed="true">체결판 정면도</button>';
 q('#caption').textContent='배관 지지대용 체결판 · 정면도'+(q('#dimensions').checked?' · 치수 표시':'');
 q('#model-summary').textContent='';q('#coordinates tbody').replaceChildren();
 if(!result.ok){q('#standard-sheet svg').innerHTML='';q('#standard-sheet svg').setAttribute('aria-label','입력값 오류로 체결판 도면을 생성하지 않았습니다.');return}
 const model=result.model,p=model.parameters;
 q('#model-summary').textContent=`판 ${p.width} × ${p.height} mm · 구멍 4-Ø${p.holeDiameter} · 중심 간격 ${p.pitchX} × ${p.pitchY} mm`;
 q('#standard-sheet svg').setAttribute('aria-label',`체결판 정면도, 판 ${p.width} × ${p.height} mm, 구멍 4개 지름 ${p.holeDiameter} mm, 가로 중심 간격 ${p.pitchX} mm, 세로 중심 간격 ${p.pitchY} mm`);
 q('#standard-sheet svg').innerHTML='<g id="drawing">'+sketchPlate(model)+'</g>';
 q('#coordinates tbody').innerHTML=model.holes.map(h=>`<tr><th scope="row">${escapeText(h.id)}</th><td>${h.cx}</td><td>${h.cy}</td></tr>`).join('');
 fitDrawing();
}
function fitDrawing(){const group=q('#drawing');if(!group)return;const box=group.getBBox(),w=Math.max(700,box.width+90),h=Math.max(440,box.height+90);q('#standard-sheet svg').setAttribute('viewBox',`${box.x+box.width/2-w/2} ${box.y+box.height/2-h/2} ${w} ${h}`)}
function size(){let [w,d,h]=Array.from(document.querySelectorAll('#inputs input'),el=>el.valueAsNumber);return sphere()?[w,w,w]:cyl()?[w,w,d]:[w,d,h]}
const number=n=>String(n);
const poly=(pts,color)=>`<polygon class="outline" points="${pts.join(' ')}" style="fill:${color}"/>`;
function dim(a,b,offset,value,visible=q('#dimensions').checked){
 if(!visible)return '';
 const A=a.map((v,i)=>v+offset[i]),B=b.map((v,i)=>v+offset[i]);
 const length=Math.hypot(B[0]-A[0],B[1]-A[1]),u=[(B[0]-A[0])/length,(B[1]-A[1])/length],n=[-u[1],u[0]];
 const move=(p,v,s)=>p.map((x,i)=>x+v[i]*s),text=typeof value==='number'?number(value):value;
 const textWidth=text.length*(window.innerWidth<=720?16:10),outer=length<textWidth+30;
 const extension=(p,P)=>{const len=Math.hypot(P[0]-p[0],P[1]-p[1]),v=P.map((x,i)=>(x-p[i])/len);return `M${move(p,v,5)}L${move(P,v,7)}`};
 const arrow=(p,d)=>`<polygon class="dimension-arrow" points="${[p,move(move(p,u,9*d),n,3),move(move(p,u,9*d),n,-3)].join(' ')}"/>`;
 let angle=Math.atan2(u[1],u[0])*180/Math.PI;
 if(angle>=90)angle-=180;if(angle< -90)angle+=180;
 const pos=outer?move(B,u,22+textWidth/2):[(A[0]+B[0])/2,(A[1]+B[1])/2];
 const start=outer?move(A,u,-16):A,end=outer?move(B,u,18+textWidth):B;
 return `<g data-kind="dimension"><path class="dimension-line" d="${extension(a,A)} ${extension(b,B)} M${start}L${end}"/>${arrow(A,outer?-1:1)}${arrow(B,outer?1:-1)}<text class="dimension-text" transform="translate(${pos}) rotate(${angle})" y="-7">${text}</text></g>`;
}
function sketch(w,d,h){
 if(sphere()){
 return `<circle class="outline" cx="350" cy="210" r="130"/><path class="centerline" d="M204 210H496 M350 64V356"/>`+dim([220,210],[480,210],[0,-164],'SØ'+number(w));
 }
 if(view===0&&!cyl()){
 const k=Math.min(470/(.866*(w+d)),280/(.5*(w+d)+h));
 const P=(x,y,z)=>[350+.866*k*(x-y-(w-d)/2),210+k*(.5*(x+y)-z-((w+d)/4-h/2))];
 const a=P(0,0,h),b=P(w,0,h),c=P(w,d,h),e=P(0,d,h),B=P(w,0,0),C=P(w,d,0),E=P(0,d,0);
 return poly([e,c,C,E],'#e4ece6')+poly([b,c,C,B],'#ccdcd2')+poly([a,b,c,e],'#f3f7f4')+dim(E,C,[-18,34],w)+dim(C,B,[18,34],d)+dim(e,E,[-40,0],h);
 }
 if(cyl()&&(view===0||view===2)){
 const iso=view===0,ratio=iso?1/Math.sqrt(3):1;
 const k=Math.min(410/w,270/(ratio*w+(iso?h:0))),rx=k*w/2,ry=rx*ratio,body=iso?h*k:0,y=210-body/2;
 let s=iso?`<path class="outline" d="M${350-rx} ${y}v${body}a${rx} ${ry} 0 0 0 ${2*rx} 0v${-body}" style="fill:#dbe7df"/>`:'';
 s+=`<ellipse class="outline" cx="350" cy="${y}" rx="${rx}" ry="${ry}"/>`;
 if(!iso)s+=`<path class="centerline" d="M${350-rx-16} ${y}H${350+rx+16}M350 ${y-ry-16}V${y+ry+16}"/>`;
 return s+dim([350-rx,y],[350+rx,y],[0,-ry-34],'Ø'+number(w))+(iso?dim([350+rx,y],[350+rx,y+body],[40,0],h):'');
 }
 const x=view===3?d:w,y=view===2?d:h,k=Math.min(450/x,260/y);
 const l=350-x*k/2,r=350+x*k/2,t=210-y*k/2,b=210+y*k/2;
 const center=cyl()?`<path class="centerline" d="M350 ${t-16}V${b+16}"/>`:'';
 return poly([[l,t],[r,t],[r,b],[l,b]],'#f2f6f3')+center+dim([l,b],[r,b],[0,36],cyl()?'Ø'+number(x):x)+dim([r,t],[r,b],[42,0],y);
}
function draw(){
 if(bolt()){drawPlate();return}
 currentBoltModel=null;q('#model-summary').textContent='';
 const dims=size(),ok=dims.every(n=>Number.isFinite(n)&&n>=.001&&n<=100000);
 q('#save').disabled=!ok;q('#msg').textContent=ok?'':'0.001~100,000 mm 범위로 입력해 주세요.';
 q('nav').innerHTML=views.map((n,i)=>`<button data-id="${i}" aria-pressed="${i===view}">${n}</button>`).join('');
 q('#caption').textContent=(sphere()?'구':cyl()?'원기둥':'사각 판재')+' · '+views[view]+(q('#dimensions').checked?' · 치수 표시':'');
 q('#standard-sheet svg').setAttribute('aria-label',(sphere()?'구':cyl()?'원기둥':'사각 판재')+' '+views[view]+' 도면'+(ok?' '+(sphere()?'지름 '+number(dims[0]):cyl()?'지름 '+number(dims[0])+', 높이 '+number(dims[2]):'가로 '+number(dims[0])+', 세로 '+number(dims[1])+', 두께 '+number(dims[2]))+' mm':''));
 q('#standard-sheet svg').innerHTML=ok?'<g id="drawing">'+sketch(...dims)+'</g>':'';
 if(ok)fitDrawing();
}
function dxf(w,d,h){
 return FormlineDXF.create({shape:sphere()?'sphere':cyl()?'cylinder':'plate',width:w,depth:d,height:h,showDimensions:q('#dimensions').checked});
}
q('#inputs').oninput=draw;q('#shape').onchange=init;q('#reset').onclick=init;
q('#example').onclick=()=>{q('#shape').value='boltPlate';init()};
q('#dimensions').onchange=draw;
window.addEventListener('resize',draw);
q('nav').onclick=e=>{const b=e.target.closest('button');if(b&&!bolt()){view=Number(b.dataset.id);draw()}};
q('#save').onclick=()=>{
 draw();if(q('#save').disabled)return;
 const text=bolt()?FormlineDXF.createFromModel(currentBoltModel,{showDimensions:q('#dimensions').checked}):dxf(...size());
 const p=currentBoltModel?.parameters,name=p?`Formline-bolt-plate-${p.width}x${p.height}-d${p.holeDiameter}-p${p.pitchX}x${p.pitchY}mm.dxf`:'Formline-'+q('#shape').value+'-'+size().join('x')+'mm.dxf';
 const blob=new Blob([text],{type:'application/dxf'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
};
init();
