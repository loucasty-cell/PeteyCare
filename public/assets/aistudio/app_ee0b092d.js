const views={lab:['◈','Care Simulator'],garden:['❋','My Garden'],species:['♧','Species Library'],states:['◉','Status Catalog'],lens:['⌖','Detection Lens'],models:['▤','Model Lab'],log:['✓','Validation Log']};
function load(key,fallback){try{return JSON.parse(localStorage.getItem('petey-'+key))??fallback;}catch{return fallback;}}
function save(key,value){localStorage.setItem('petey-'+key,JSON.stringify(value));}
let garden=load('garden',[{id:1,name:'Petey',input:{...defaults}},{id:2,name:'Olive',input:{...defaults,species:2,moisture:'43',soil:'damp'}}]);
let active=load('active',1), logs=load('logs',[]), scans=load('scans',[]), notes=load('notes',[]), records=load('records',[]);
const $=id=>document.getElementById(id);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const plant=()=>garden.find(g=>g.id===active)??garden[0];
const go=view=>{location.hash=view;};
const opts=(options,value)=>options.map(([id,label])=>'<option value="'+esc(id)+'" '+(String(value)===String(id)?'selected':'')+'>'+esc(label)+'</option>').join('');
const select=(name,items,value)=>'<select name="'+name+'">'+opts(items,value)+'</select>';
const field=(label,html)=>'<label>'+label+html+'</label>';
const num=(k,v,min,max,step=1)=>'<input name="'+k+'" type="number" min="'+min+'" max="'+max+'" step="'+step+'" value="'+esc(v)+'" placeholder="Unknown">';
const textfield=(k,required=true)=>'<input name="'+k+'" '+(required?'required':'')+' maxlength="140">';
const choice=(k,arr,v)=>select(k,[['','Unknown'],...arr.map(a=>[a,a[0].toUpperCase()+a.slice(1)])],v);
const title=(k,h,p,action='')=>'<div class="intro"><div><span class="eyebrow">'+k+'</span><h1>'+h+'</h1><p>'+p+'</p></div>'+action+'</div>';
const pill=level=>'<span class="pill" data-level="'+level+'">'+level+'</span>';
const today=()=>new Date().toLocaleDateString();
const entry=(heading,copy)=>'<div class="entry"><b>'+esc(heading)+'</b><p>'+esc(copy)+'</p></div>';
const empty=message=>'<p class="quiet">'+message+'</p>';
function art(canvas,index,level='Routine'){
 const c=canvas.getContext('2d'), type=species[index][3];
 c.clearRect(0,0,440,320);
 function ellipse(x,y,rx,ry,color){c.beginPath();c.ellipse(x,y,rx,ry,0,0,Math.PI*2);c.fillStyle=color;c.fill();}
 ellipse(222,288,104,13,'#31574525');
 const stems=type==='spear'?[[-58,-116],[-34,-160],[0,-183],[29,-153],[54,-115]]:type==='ribbon'?[[-118,-20],[-100,-67],[-68,-107],[-35,-137],[25,-140],[74,-95],[111,-37]]:[[-90,-65],[-70,-130],[-9,-157],[58,-137],[94,-80],[29,-74]];
 stems.forEach(([x,y],i)=>{
   const sx=220+i*5-12, sy=225, ex=220+x,ey=216+y;
   c.beginPath();c.moveTo(sx,sy);c.quadraticCurveTo(220+x*.22,ey+42,ex,ey);c.lineWidth=4;c.strokeStyle='#436842';c.stroke();
   c.save();c.translate(ex,ey);c.rotate(x/165);
   const slim=['spear','ribbon','palm'].includes(type), w=slim?(type==='spear'?16:9):36, h=slim?(type==='spear'?42:33):42;
   const gradient=c.createLinearGradient(-w,0,w,0);gradient.addColorStop(0,['#527b49','#3b663f','#72915a'][i%3]);gradient.addColorStop(1,['#294e36','#426d46','#4e7542'][i%3]);
   c.beginPath();c.moveTo(0,h*.58);
   if(type==='split'){
     for(let side of [-1,1]){
       const direction=side===-1?[.65,.33,0,-.35,-.65,-1]:[-.65,-.35,0,.33,.65,.8];
       direction.forEach((t,j)=>{c.quadraticCurveTo(side*w,t*h-5,side*(j%2===0?w*.85:w*.48),t*h);});
     }
   }else if(type==='heart'){
     c.bezierCurveTo(-w,-2,-w,-h,0,-h*.42);c.bezierCurveTo(w,-h,w,-2,0,h*.58);
   }else if(type==='fiddle'){
     c.bezierCurveTo(-w,-4,-w*.35,-7,-w*.8,-h*.6);c.bezierCurveTo(-w,-h*1.2,w,-h*1.2,w*.8,-h*.6);c.bezierCurveTo(w*.35,-7,w,-4,0,h*.58);
   }else{
     c.quadraticCurveTo(-w*1.5,-6,0,-h);c.quadraticCurveTo(w*1.4,-5,0,h*.58);
   }
   c.closePath();c.fillStyle=gradient;c.fill();c.save();c.clip();
   c.beginPath();c.moveTo(0,h);c.quadraticCurveTo(-4,0,0,-h);c.strokeStyle=type==='ribbon'?'#e0e5ab':'#a6bf7d99';c.lineWidth=type==='ribbon'?4:1.7;c.stroke();
   for(let j=0;j<4;j++){const yy=-18+j*10;c.beginPath();c.moveTo(-w*.76,yy-9);c.lineTo(0,yy);c.lineTo(w*.76,yy-9);c.lineWidth=type==='oval'?4:1;c.stroke();}
   c.restore();c.restore();
 });
 let pot=c.createLinearGradient(165,220,275,260);pot.addColorStop(0,'#a85f43');pot.addColorStop(.48,'#d9926c');pot.addColorStop(1,'#b4694b');
 c.beginPath();c.moveTo(160,219);c.lineTo(174,273);c.quadraticCurveTo(179,291,220,290);c.quadraticCurveTo(260,291,267,273);c.lineTo(280,219);c.closePath();c.fillStyle=pot;c.fill();
 ellipse(220,220,60,13,'#d28d6a');ellipse(220,220,52,8,'#514135');
 ellipse(203,250,4,6,'#442c25');ellipse(237,250,4,6,'#442c25');ellipse(194,258,6,3,'#aa564f');ellipse(246,258,6,3,'#aa564f');
 c.beginPath();c.moveTo(215,level==='Emergency'?261:255);c.quadraticCurveTo(220,level==='Emergency'?250:266,225,level==='Emergency'?261:255);c.lineWidth=2;c.strokeStyle='#442c25';c.stroke();
}
function renderLab(){
 const {name,input:p}=plant(), sp=species[p.species];
 $('page').innerHTML=title('Care workspace','Care Simulator','Change a reading and see how the engine responds.','<button id="walk">Quick walkthrough</button>')+
 '<div class="split"><div><section class="card stage"><div class="stage-top"><span class="eyebrow">Plant companion</span>'+select('active',garden.map(g=>[g.id,g.name]),active).replace('<select','<select id="plantSelect" aria-label="Active plant" style="width:auto"')+'</div><canvas id="character" width="440" height="320" role="img" aria-label="'+esc(sp[0])+' character"></canvas><div class="stage-bottom"><h2>'+esc(name)+'</h2><p><em>'+sp[1]+'</em> &nbsp;·&nbsp; <strong id="mood"></strong></p></div></section>'+
 '<section class="card stats"><div><small>Soil moisture</small><b id="statMoist"></b></div><div><small>Temperature</small><b id="statTemp"></b></div><div><small>Humidity</small><b id="statHumidity"></b></div></section></div>'+
 '<div><section class="card" aria-live="polite" id="reading"></section><section class="card"><div class="row"><h3>Care inputs</h3><button id="reset">Reset</button></div><form id="inputs"><div class="fields">'+
 field('Soil moisture (%)',num('moisture',p.moisture,0,100))+field('Temperature (°C)',num('temp',p.temp,-20,65))+field('Humidity (%)',num('humidity',p.humidity,0,100))+field('Light',choice('light',['bright','low','direct'],p.light))+
 '</div><details class="rule"><summary>Owner & sensor details</summary><div class="fields">'+field('Soil mix',choice('mix',['standard','airy','dense'],p.mix))+field('Pot volume (L)',num('pot',p.pot,.1,100,.1))+field('Drainage',choice('drain',['yes','no'],p.drain))+field('Soil feels',choice('soil',['dry','damp','wet'],p.soil))+field('Visible symptom',choice('symptom',['none','standing','rot','wilt','yellow','tips','scorch','pests'],p.symptom))+field('Sensor age (hours)',num('age',p.age,0,10000))+field('Days since watering',num('days',p.days,0,1000,.1))+'</div></details></form></section></div></div>';
 $('walk').onclick=openTour;
 $('plantSelect').onchange=e=>{active=+e.target.value;save('active',active);renderLab();};
 $('reset').onclick=()=>{plant().input={...defaults,species:p.species};save('garden',garden);renderLab();};
 $('inputs').oninput=e=>{const f=e.target;if(!f.name)return; if(!f.validity.valid){f.reportValidity();return;}p[f.name]=f.value;save('garden',garden);paint();};
 paint();
}
function paint(){
 const {input:p,name}=plant(),r=evaluate(p);
 for(const [id,key,unit] of [['statMoist','moisture','%'],['statTemp','temp',' °C'],['statHumidity','humidity','%']])$(id).textContent=p[key]===''?'Unknown':p[key]+unit;
 $('mood').textContent=r.status;art($('character'),p.species,r.level);
 const open=$('trace')?.open;
 $('reading').innerHTML='<div class="row"><span class="eyebrow">Engine recommendation</span>'+pill(r.level)+'</div><h2>'+r.status+'</h2><p class="water">'+(r.ml===null?'Hold watering':r.ml+' mL trial amount')+'</p><p>'+r.action+'</p><div class="rule quiet"><b>Confidence</b> &nbsp; '+r.confidence+' <span>· heuristic</span></div><details id="trace" class="rule" '+(open?'open':'')+'><summary>Reasoning & review</summary><p>Reading '+(p.moisture===''?'missing':p.moisture+'%')+' · Dry threshold '+r.threshold+'% · Matched '+r.trace.join(', ')+'.</p><p><b>Missing</b> '+(r.missing.join(', ')||'None')+'</p><p><b>Agent-review flags</b> '+(r.flags.join(' · ')||'None generated')+'</p></details><div class="rule"><button class="primary" id="snapshot">Save trial</button></div>';
 $('snapshot').onclick=()=>{logs.unshift({date:today(),name,input:{...p},r});save('logs',logs);go('log');};
}
function renderGarden(){
 $('page').innerHTML=title('Plant collection','My Garden','Keep separate readings and care trials for each plant.')+
 '<div class="grid">'+garden.map(g=>{const s=species[g.input.species],r=evaluate(g.input);return '<article class="card"><canvas width="440" height="320" style="width:100%;background:#edf1e8;border-radius:10px" data-art="'+g.input.species+'" data-urgency="'+r.level+'" role="img" aria-label="'+s[0]+' character"></canvas><div class="row"><h2>'+esc(g.name)+'</h2>'+pill(r.level)+'</div><p>'+s[0]+' · '+r.status+'</p><button class="primary rule" data-open="'+g.id+'">Open care simulator</button></article>';}).join('')+
 '<form class="card" id="add"><h2>Add a plant</h2><div class="fields">'+field('Name',textfield('name'))+field('Species',select('species',species.map((s,i)=>[i,s[0]]),0))+'</div><p><button class="primary">Add to garden</button></p></form></div>';
 document.querySelectorAll('[data-art]').forEach(c=>art(c,+c.dataset.art,c.dataset.urgency));
 document.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>{active=+b.dataset.open;save('active',active);go('lab');});
 $('add').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);const name=f.get('name').trim();if(!name)return;active=Date.now();const input=Object.fromEntries(Object.keys(defaults).map(k=>[k,'']));garden.push({id:active,name,input:{...input,species:+f.get('species')}});save('active',active);save('garden',garden);go('lab');};
}
function renderSpecies(){
 $('page').innerHTML=title('Reference','Species Library','Compare species profiles and their simulated dry thresholds.')+'<div class="grid">'+species.map(([name,latin,t],i)=>'<article class="card"><canvas width="440" height="320" style="width:100%;background:#edf1e8;border-radius:10px" data-art="'+i+'" role="img" aria-label="'+name+' character"></canvas><h2>'+name+'</h2><p><em>'+latin+'</em></p><p>Trial dry threshold <strong>'+t+'%</strong></p></article>').join('')+'</div>';
 document.querySelectorAll('[data-art]').forEach(c=>art(c,+c.dataset.art));
}
function renderStates(){
 $('page').innerHTML=title('Decision reference','Status Catalog',rules.length+' engine states in evaluation order. The first matching rule controls the recommendation.')+'<div class="card"><div class="fields">'+field('Urgency',select('filter',[['','All levels'],...['Emergency','Today','Check','Monitor','Routine'].map(x=>[x,x])],''))+'</div><div id="states" class="scroll"></div></div>';
 const list=()=>{$('states').innerHTML='<table><thead><tr><th>State</th><th>Urgency</th><th>Next action</th></tr></thead><tbody>'+rules.filter(r=>!document.querySelector('[name=filter]').value||r[2]===document.querySelector('[name=filter]').value).map(r=>'<tr><td>'+r[1]+'</td><td>'+pill(r[2])+'</td><td>'+r[3]+'</td></tr>').join('')+'</tbody></table>';};
 document.querySelector('[name=filter]').onchange=list;list();
}
function renderLens(){
 $('page').innerHTML=title('Species identification','Detection Lens','Review recorded model results before using them in a care trial.')+'<div class="split"><form class="card" id="scan"><h2>Record detection</h2><div class="fields">'+field('Predicted species',select('species',species.map((s,i)=>[i,s[0]]),0))+field('Confidence (%)','<input required name="confidence" type="number" min="0" max="100" step=".1">')+field('Model version',textfield('version'))+field('Image or sample ID',textfield('sample'))+'</div><p><button class="primary">Save detection</button></p></form><section class="card"><h2>Detection history</h2>'+ (scans.length?scans.map((s,i)=>entry(species[s.species][0]+' · '+s.confidence+'%',s.version+' · '+s.sample+' · '+(+s.confidence<70?'Species confirmation needed':'Ready for manual review'))+'<p><button data-apply="'+i+'" '+''+'>'+(+s.confidence<70?'Test with ':'Apply to ')+esc(plant().name)+'</button></p>').join(''):empty('No detections recorded.'))+'</section></div>';
 $('scan').onsubmit=e=>{e.preventDefault();scans.unshift(Object.fromEntries(new FormData(e.target)));save('scans',scans);renderLens();};
 document.querySelectorAll('[data-apply]').forEach(b=>b.onclick=()=>{const s=scans[+b.dataset.apply];Object.assign(plant().input,{species:+s.species,lens:s.confidence});save('garden',garden);go('lab');});
}
function exportJson(name,data){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function renderModels(){
 const p=plant().input;
 $('page').innerHTML=title('Experiment tracking','Model Lab','Compare care rules and record training data decisions and measured evaluations.')+
 '<div class="card scroll"><h2>Rule comparison</h2><p>Same inputs from '+esc(plant().name)+'. These are simulator versions.</p><table><thead><tr><th>Version</th><th>Dry threshold</th><th>Status</th><th>Trial amount</th></tr></thead><tbody>'+['Baseline','Candidate'].map(v=>{const r=evaluate(p,v);return '<tr><td>'+v+'</td><td>'+r.threshold+'%</td><td>'+r.status+'</td><td>'+(r.ml===null?'Hold':r.ml+' mL')+'</td></tr>';}).join('')+'</tbody></table></div>'+
 '<div class="split"><form class="card" id="model"><h2>Training & evaluation notes</h2><div class="fields">'+field('Model version',textfield('version'))+field('Dataset or split',textfield('dataset'))+field('Metric',textfield('metric'))+field('Measured result',textfield('result'))+'</div><p>'+field('Notes','<textarea name="note" required></textarea>')+'</p><p><button class="primary">Save evaluation</button></p>'+notes.map(n=>entry(n.version+' · '+n.metric+' '+n.result,n.dataset+' · '+n.note)).join('')+'</form>'+
 '<form class="card" id="data"><h2>Data cleaning queue</h2><div class="fields">'+field('Sample ID',textfield('sample'))+field('Issue',select('issue',[['Duplicate','Duplicate'],['Label mismatch','Label mismatch'],['Missing reading','Missing reading'],['Leakage risk','Leakage risk'],['Outlier','Outlier']],'Duplicate'))+'</div><p><button class="primary">Add sample</button> <button type="button" id="exportModels">Export records</button></p>'+records.map((r,i)=>'<div class="entry"><b>'+esc(r.sample)+'</b> · '+esc(r.issue)+field('Disposition',select('clean'+i,[['Pending','Pending'],['Corrected','Corrected'],['Excluded','Excluded'],['Verified','Verified']],r.status))+'</div>').join('')+'</form></div>';
 $('model').onsubmit=e=>{e.preventDefault();notes.unshift(Object.fromEntries(new FormData(e.target)));save('notes',notes);renderModels();};
 $('data').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target), sample=f.get('sample').trim();if(!sample)return;const existing=records.find(r=>r.sample===sample);if(existing)Object.assign(existing,{issue:f.get('issue'),status:'Pending'});else records.unshift({sample,issue:f.get('issue'),status:'Pending'});save('records',records);renderModels();};
 $('data').onchange=e=>{if(!e.target.name.startsWith('clean'))return;records[+e.target.name.slice(5)].status=e.target.value;save('records',records);};
 $('exportModels').onclick=()=>exportJson('petey-model-records.json',{notes,records});
}
function renderLog(){
 $('page').innerHTML=title('Field testing','Validation Log','Compare saved recommendations with what happened to the plant.', '<button id="exportLog">Export trials</button>')+
 (logs.length?logs.map(({name,date,input,r,outcome,observed},i)=>'<form class="card trial" data-trial="'+i+'"><div class="row"><h2>'+esc(name)+' · '+esc(r.status)+'</h2>'+pill(r.level)+'</div><p>'+esc(date)+' · '+esc(species[input.species][0])+' · '+(r.ml===null?'Hold watering':r.ml+' mL trial')+'</p><div class="fields">'+field('Outcome',select('outcome',[['Pending','Pending'],['Matched','Matched'],['Mismatch','Mismatch'],['Inconclusive','Inconclusive']],outcome??'Pending'))+field('Observed amount, timing or result','<input name="observed" value="'+esc(observed)+'">')+'</div><p><button class="primary">Save observation</button> <span role="status"></span></p></form>').join(''):'<div class="card"><h2>No trials yet</h2><p>Save a trial from the simulator to capture the inputs and engine decision for later comparison.</p><p><a href="#lab">Open Care Simulator</a></p></div>');
 $('exportLog').onclick=()=>exportJson('petey-care-trials.json',logs);
 document.querySelectorAll('.trial').forEach(form=>form.onsubmit=e=>{e.preventDefault();Object.assign(logs[+form.dataset.trial],Object.fromEntries(new FormData(form)));save('logs',logs);form.querySelector('[role=status]').textContent='Observation saved.';});
}
const pages={lab:renderLab,garden:renderGarden,species:renderSpecies,states:renderStates,lens:renderLens,models:renderModels,log:renderLog};
function render(){
 const requested=location.hash.slice(1), current=Object.hasOwn(views,requested)?requested:'lab';
 $('crumb').textContent=views[current][1];
 $('nav').innerHTML=Object.entries(views).map(([k,[icon,name]])=>'<a href="#'+k+'" '+(k===current?'aria-current="page"':'')+'><span aria-hidden="true">'+icon+'</span>'+name+'</a>').join('');
 pages[current]();
}
const tourSteps=[['Meet your plant','Choose a plant in My Garden. Each plant keeps its own species and readings.'],['Change one reading','In Care Simulator, lower the soil moisture or add a symptom under Owner & sensor details. Watch the care cue change.'],['Act on the cue','Read the next action, open Reasoning & review, and save a trial. Later, record what you observed in Validation Log.']];
let position=0;
function tourStep(){const [h,p]=tourSteps[position];$('step').innerHTML='<span class="eyebrow">Step '+(position+1)+' of '+tourSteps.length+'</span><h2>'+h+'</h2><p>'+p+'</p>';$('nextTour').textContent=position===2?'Open simulator':'Continue';}
function openTour(){position=0;tourStep();$('tour').showModal();}
$('guide').onclick=openTour;
$('closeTour').onclick=()=>$('tour').close();
$('nextTour').onclick=()=>{if(position===2){$('tour').close();go('lab');return;}position++;tourStep();};
window.addEventListener('hashchange',render);
render();

