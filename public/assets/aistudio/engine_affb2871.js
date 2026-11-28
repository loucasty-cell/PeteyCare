const species = [
 ['Monstera','Monstera deliciosa',26,'split'],['Golden Pothos','Epipremnum aureum',25,'heart'],['Snake Plant','Dracaena trifasciata',14,'spear'],['Spider Plant','Chlorophytum comosum',24,'ribbon'],['Aloe Vera','Aloe vera',12,'spear'],['Areca Palm','Dypsis lutescens',30,'palm'],['Peacock Plant','Goeppertia makoyana',34,'oval'],['Fiddle-Leaf Fig','Ficus lyrata',27,'fiddle']
];
const defaults={species:0, moisture:'21',temp:'23',humidity:'52',light:'bright',mix:'standard',pot:'2',drain:'yes',soil:'dry',symptom:'none',age:'2',days:'7',lens:''};
const rules=[
 ['standing','Standing water','Emergency','Empty the saucer and check drainage.',p=>p.symptom==='standing'],
 ['rot','Possible root rot','Emergency','Pause watering and inspect the roots.',p=>p.symptom==='rot'],
 ['freeze','Cold shock','Emergency','Move the plant away from the cold source.',p=>p.temp!==''&&+p.temp<=5],
 ['heat','Extreme heat','Emergency','Move the plant away from direct heat.',p=>p.temp!==''&&+p.temp>=40],
 ['flood','Saturated soil','Emergency','Pause watering and inspect drainage.',p=>p.moisture!==''&&+p.moisture>=90],
 ['missing','Moisture missing','Check','Take a soil reading before watering.',p=>p.moisture===''],
 ['stale','Stale sensor','Check','Retake the soil reading.',p=>p.age!==''&&+p.age>24],
 ['conflict','Conflicting observations','Check','Check soil beneath the surface and retake the reading.',(p,t)=>p.soil==='wet'&&+p.moisture<=t||p.soil==='dry'&&+p.moisture>=65],
 ['drain','Drainage blocked or absent','Check','Confirm the pot can drain.',p=>p.drain==='no'],
 ['unknown','Drainage unknown','Check','Check for drainage holes.',p=>!p.drain],
 ['sensor','Sensor extreme','Check','Verify the probe placement.',p=>+p.moisture===0],
 ['repeat','Watered recently','Check','Recheck before adding more water.',p=>p.days!==''&&+p.days<1],
 ['wiltwet','Wilting in wet soil','Check','Inspect roots and check for standing water.',p=>p.symptom==='wilt'&&+p.moisture>=65],
 ['pest','Possible pests','Today','Inspect the undersides of leaves.',p=>p.symptom==='pests'],
 ['drywilt','Dry soil with wilting','Today','Confirm dryness, then follow the trial watering plan.',(p,t)=>p.symptom==='wilt'&&+p.moisture<=t],
 ['verydry','Very dry soil','Today','Confirm dryness, then follow the trial watering plan.',(p,t)=>+p.moisture<t-10],
 ['dry','Watering due','Today','Confirm dryness, then follow the trial watering plan.',(p,t)=>+p.moisture<=t],
 ['wet','Soil too wet','Check','Let the mix drain and check again tomorrow.',p=>+p.moisture>=75],
 ['yellow','Yellowing leaves','Check','Review recent watering and light.',p=>p.symptom==='yellow'],
 ['wilt','Wilting observed','Check','Inspect leaves, roots and soil before acting.',p=>p.symptom==='wilt'],
 ['tips','Brown leaf tips','Monitor','Check humidity and watering history.',p=>p.symptom==='tips'],
 ['burn','Leaf scorch suspected','Check','Move away from intense direct light and reassess.',p=>p.symptom==='scorch'],
 ['hot','Warm conditions','Monitor','Check soil sooner as it may dry faster.',p=>p.temp!==''&&+p.temp>=30],
 ['cool','Cool conditions','Monitor','Check the plant for drafts.',p=>p.temp!==''&&+p.temp<13],
 ['humid','High humidity','Monitor','Check airflow around the foliage.',p=>p.humidity!==''&&+p.humidity>=80],
 ['air','Low humidity','Monitor','Inspect for dry leaf edges.',p=>p.humidity!==''&&+p.humidity<30],
 ['sun','Direct sun','Monitor','Check the leaves for heat stress.',p=>p.light==='direct'],
 ['shade','Low light','Monitor','Review the plant’s placement.',p=>p.light==='low'],
 ['soon','Approaching dry','Monitor','Check soil again tomorrow.',(p,t)=>+p.moisture<=t+6],
 ['moist','Recently moist','Monitor','Wait and check the soil again later.',p=>+p.moisture>=60],
 ['steady','Moisture in range','Routine','Wait and check the soil on your next round.',()=>true]
];
function evaluate(p,version='Candidate'){
 const t=species[p.species][2]+(version==='Candidate'?({airy:3,dense:-3}[p.mix]??0):0);
 const hits=rules.filter(r=>r[4](p,t));
 const [id,status,level,action]=hits[0];
 const keys={moisture:'Soil moisture',temp:'Temperature',humidity:'Humidity',light:'Light',mix:'Soil mix',pot:'Pot volume',drain:'Drainage',soil:'Owner soil check',age:'Sensor age',days:'Last watered'};
 const missing=Object.keys(keys).filter(k=>p[k]==='').map(k=>keys[k]);
 const flags=[];
 if(level==='Emergency'||level==='Check')flags.push('Manual review of '+status.toLowerCase());
 if(missing.length)flags.push('Verify missing inputs');
 if(p.lens!==''&&+p.lens<70)flags.push('Confirm species from lens result');
 const ml=['drywilt','verydry','dry'].includes(id)&&p.pot>0&&p.age!==''&&p.days!==''&&p.mix&&p.soil!=='wet'&&(p.lens===''||+p.lens>=70)?Math.round(+p.pot*(version==='Candidate'?65:55)):null;
 return {id,status,level,action,ml,threshold:t,missing,flags,confidence:level==='Check'||missing.length||flags.length?'Needs review':'Complete inputs',trace:[status,...hits.slice(1).filter(r=>r[0]!=='steady').map(r=>r[1])]};
}
if(typeof module!=='undefined')module.exports={species,defaults,rules,evaluate};

