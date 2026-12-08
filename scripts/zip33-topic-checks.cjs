'use strict';
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {existsSync, mkdtempSync, readFileSync, rmSync} = require('node:fs');
const {join,resolve} = require('node:path');
const {tmpdir} = require('node:os');
const {performance} = require('node:perf_hooks');
// Fixed queries and expected clinical concepts, independently specified for nursing
// specialties, common abbreviations, legacy rankings and Indian/British synonyms.
const FIXTURES = `
nursing|Nursing Fundamentals
nursing diagnosis|Nursing Diagnosis
nursing care plan|Nursing Care Plan (NCP)
bed bath|Bed Bath
bedmaking|Bed Making
pericare|Perineal Care
mouth care|Oral Hygiene
oral care|Oral Hygiene
patient teaching|Patient Education
discharge planning|Discharge Planning
occupied bed|Occupied Bed Making
unoccupied bed|Unoccupied Bed Making
hair washing|Hair Washing in Bed
denture care|Denture Care
log rolling|Log Rolling
heel offloading|Heel Offloading
assisted ambulation|Assisted Ambulation
range of motion|Range of Motion
orthostatic vital|Orthostatic Vital Signs
nonverbal pain|Nonverbal Pain Assessment
intake and output|Intake and Output
patient positioning|Patient Positioning
bedside handover|Bedside Handover
restraint monitoring|Restraint Monitoring
teach back|Teach-Back Method
iv cannula|Peripheral Intravenous Cannulation
iv cannulation|Peripheral Intravenous Cannulation
cannula insertion|Peripheral Intravenous Cannulation
iv infiltration|Intravenous Infiltration
iv cannula care|Peripheral Intravenous Catheter Care
venepuncture|Venepuncture
venipuncture|Venepuncture
ng tube feeding|Nasogastric Tube Feeding
ngt|Nasogastric Tube (NGT)
ryle's tube|Nasogastric Tube (NGT)
ryles tube feeding|Nasogastric Tube Feeding
foley care|Urinary Catheter Care
catheterisation|Urinary Catheterization
subcutaneous injection|Subcutaneous Injection
intramuscular injection|Intramuscular Injection
blood culture collection|Blood Culture Collection
specimen labelling|Specimen Labelling
arterial line care|Arterial Line Care
midline catheter|Midline Catheter Care
bladder scanning|Bladder Scanning
stoma pouch|Ostomy Pouch Change
nasopharyngeal suction|Nasopharyngeal Suctioning
tracheostomy suction|Tracheostomy Suctioning
metered dose inhaler|Metered Dose Inhaler
insulin pen|Insulin Pen Technique
wound irrigation|Wound Irrigation
suture removal|Suture Removal
chest drain care|Chest Drain Care
epidural catheter|Epidural Catheter Monitoring
lumbar puncture assistance|Lumbar Puncture Assistance
ventilator weaning|Ventilator Weaning
spontaneous breathing trial|Spontaneous Breathing Trial
spontaneous awakening|Spontaneous Awakening Trial
cuff pressure|Cuff Pressure Monitoring
extubation readiness|Extubation Readiness
icu delirium|ICU Delirium Screening
icu acquired weakness|ICU Acquired Weakness
vasopressor monitoring|Vasopressor Monitoring
arterial waveform|Arterial Waveform Assessment
fluid responsiveness|Fluid Responsiveness Assessment
lactate monitoring|Lactate Monitoring
sepsis screening|Sepsis Screening
sepsis|Sepsis
sepsis nursing monitoring|Sepsis Nursing Monitoring and Escalation
icu sleep|ICU Sleep Promotion
triage reassessment|Triage Reassessment
rapid response team|Rapid Response Team Activation
emergency trolley|Emergency Trolley Management
chest compression quality|Chest Compression Quality
post cardiac arrest|Post Cardiac Arrest Care
shock recognition|Shock Recognition
mass casualty triage|Mass Casualty Triage
pelvic binder|Pelvic Binder Care
snakebite nursing|Snakebite Nursing Care
heatstroke recognition|Heatstroke Recognition
smoke inhalation|Smoke Inhalation Assessment
acute dyspnoea|Acute Dyspnea Assessment
emergency stroke|Emergency Stroke Recognition
paediatric emergency triage|Pediatric Emergency Triage
medication reconciliation|Medication Reconciliation
drug dosage calculation|Drug Dosage Calculation
infusion rate calculation|Infusion Rate Calculation
independent double check|Independent Double Check
medication labelling|Medication Labelling
cold chain medication|Cold Chain Medication Storage
narcotic accountability|Narcotic Accountability
medication near miss|Medication Near Miss
therapeutic drug monitoring|Therapeutic Drug Monitoring
insulin|Insulin Therapy
warfarin therapy|Warfarin Therapy
potassium chloride safety|Potassium Chloride Safety
hypertonic saline safety|Hypertonic Saline Safety
inhaled corticosteroid therapy|Inhaled Corticosteroid Therapy
lithium therapy|Lithium Therapy
cytotoxic drug handling|Cytotoxic Drug Handling
uterotonic medication|Uterotonic Medication Safety
hand hygiene audit|Hand Hygiene Audit
standard precautions|Standard Precautions
respirator fit testing|Respirator Fit Testing
aseptic technique|Aseptic Technique
needle prick injury|Needlestick Injury
needlestick injury|Needlestick Injury
terminal cleaning|Terminal Cleaning
high touch surface|High Touch Surface Cleaning
blood spill|Blood Spill Management
biomedical waste segregation|Biomedical Waste Segregation
instrument precleaning|Instrument Precleaning
steam sterilisation|Steam Sterilisation
biological indicator|Biological Indicator
endoscope reprocessing|Endoscope Reprocessing
central line care bundle|Central Line Care Bundle
ventilator care bundle|Ventilator Care Bundle
outbreak investigation|Outbreak Investigation
bedsore|Pressure Injury
bed sore|Pressure Injury
pressure injury staging|Pressure Injury Staging
wound exudate|Wound Exudate Assessment
wound odour|Wound Odour Assessment
skin tear|Skin Tear Management
diabetic foot ulcer|Diabetic Foot Ulcer Care
venous leg ulcer|Venous Leg Ulcer Care
wound dehiscence|Wound Dehiscence Recognition
hydrocolloid dressing|Hydrocolloid Dressing
peristomal skin|Peristomal Skin Care
high output stoma|High Output Stoma Monitoring
fall|Fall Prevention
post fall assessment|Post-Fall Assessment
12 lead ecg|Twelve Lead Electrocardiogram Acquisition
ecg lead placement|Electrocardiogram Lead Placement
telemetry alarm|Telemetry Alarm Management
arrhythmia recognition|Arrhythmia Recognition
qt interval|QT Interval Monitoring
radial access site|Radial Access Site Monitoring
pacemaker site|Pacemaker Site Care
sternotomy wound|Sternotomy Wound Care
peripheral perfusion|Peripheral Perfusion Assessment
neurological observations|Neurological Observations
pupillary assessment|Pupillary Assessment
stroke swallow|Stroke Swallow Screening
seizure precautions|Seizure Precautions
external ventricular drain|External Ventricular Drain Care
autonomic dysreflexia|Autonomic Dysreflexia Recognition
neurovascular assessment|Neurovascular Assessment
haemodialysis|Hemodialysis
intradialytic hypotension|Intradialytic Hypotension Recognition
dialysis catheter care|Dialysis Catheter Care
kidney failure|Renal Failure
fluid restriction education|Fluid Restriction Education
hyperkalaemia|Hyperkalemia
hyponatraemia|Hyponatremia
nephrostomy tube care|Nephrostomy Tube Care
continuous bladder irrigation|Continuous Bladder Irrigation
blood sugar|Blood Glucose Testing
rbs testing|Random Blood Glucose Testing
continuous glucose monitoring|Continuous Glucose Monitoring
hypoglycaemia prevention|Hypoglycemia Prevention
sick day diabetes|Sick Day Diabetes Education
lung auscultation|Lung Auscultation
work of breathing|Work of Breathing Assessment
oxygen weaning|Oxygen Weaning
pulmonary rehabilitation|Pulmonary Rehabilitation
home oxygen education|Home Oxygen Education
capnography interpretation|Capnography Interpretation
paediatric assessment|Pediatric Assessment
pediatric dehydration|Pediatric Dehydration Assessment
paediatric fluid balance|Pediatric Fluid Balance
pediatric safeguarding|Pediatric Safeguarding
pews|Pediatric Early Warning Score (PEWS)
growth chart interpretation|Growth Chart Interpretation
kangaroo mother care|Kangaroo Mother Care
neonatal thermoregulation|Neonatal Thermoregulation
neonatal hypoglycaemia screening|Neonatal Hypoglycemia Screening
neonatal phototherapy|Neonatal Phototherapy Monitoring
neonatal apnoea|Neonatal Apnea Monitoring
expressed breast milk|Expressed Breast Milk Handling
human milk bank|Human Milk Bank Safety
newborn screening|Newborn Screening
antenatal counselling|Antenatal Counselling
fetal heart rate monitoring|Fetal Heart Rate Monitoring
foetal movement|Fetal Movement Counselling
labour progress|Labour Progress Assessment
respectful maternity care|Respectful Maternity Care
obstetric haemorrhage|Obstetric Hemorrhage Recognition
lochia assessment|Lochia Assessment
postpartum depression screening|Postpartum Depression Screening
pregnancy loss support|Pregnancy Loss Support
neutropenic precautions|Neutropenic Precautions
chemotherapy extravasation|Chemotherapy Extravasation Recognition
radiation skin care|Radiation Skin Care
cancer fatigue|Cancer Fatigue Management
oncology palliative|Oncology Palliative Care
surgical counts|Surgical
sponge count|Sponge Count
sterile field maintenance|Sterile Field Maintenance
scrub nurse|Scrub Nurse Responsibilities
surgical time out|Surgical Time Out
malignant hyperthermia preparedness|Malignant Hyperthermia Preparedness
postoperative nausea|Postoperative Nausea Assessment
suicide risk assessment|Suicide Risk Assessment
therapeutic milieu|Therapeutic Milieu
trauma informed care|Trauma Informed Care
psychiatric discharge|Psychiatric Discharge Planning
frailty assessment|Frailty Assessment
contracture prevention|Contracture Prevention
dementia communication|Dementia Communication
palliative pain|Palliative Pain Assessment
bereavement support|Bereavement Support
infusion pump|Infusion Pump
syringe pump|Syringe Pump
oxygen concentrator|Oxygen Concentrator
vaccine refrigerator|Vaccine Refrigerator
braden scale|Braden Scale
morse fall scale|Morse Fall Scale
nips|Neonatal Infant Pain Scale (NIPS)
cpot|Critical Care Pain Observation Tool (CPOT)
news2|National Early Warning Score 2 (NEWS2)
nursing audit|Nursing Audit
staff fatigue|Staff Fatigue Management
incident reporting|Incident Reporting
root cause analysis|Root Cause Analysis
bedside teaching|Bedside Teaching
return demonstration|Return Demonstration
osce|Objective Structured Clinical Examination
ospe|Objective Structured Practical Examination (OSPE)
research ethics|Research Ethics
critical appraisal|Critical Appraisal
kayakalp|Kayakalp
nqas|National Quality Assurance Standards (NQAS)
laqshya|Labour Room Quality Improvement Initiative (LaQshya)
musqan|MusQan Child Health Quality Initiative
iphs|Indian Public Health Standards (IPHS)
community health assessment|Community Health Assessment
immunisation counselling|Immunisation Counselling
vaccine adverse event|Vaccine Adverse Event Reporting
anaemia|Anemia
oedema|Edema
pnuemonia|Pneumonia
resusitation|Resuscitation
heart attack|Myocardial Infarction (MI)
care of gastritis|Nursing Care of Patients with Gastritis
care of acute gastritis|Nursing Care of Patients with Acute Gastritis
ncp gastritis|Nursing Care Plan for Patients with Gastritis
case hypertension|Case Presentation: Hypertension
nursing care of MI|Nursing Care of Patients with Myocardial Infarction (MI)
HTN|Hypertension
NASH|Metabolic Dysfunction-Associated Steatohepatitis (MASH)
NAFLD|Metabolic Dysfunction-Associated Steatotic Liver Disease (MASLD)
loading dose MI|Medication Administration in Myocardial Infarction (MI): Loading-Dose Protocols
`.trim().split('\n').map(line=>line.split('|'));
const FIRST = new Map([
  ['nursing','Nursing Fundamentals'],['nursing diagnosis','Nursing Diagnosis'],
  ['nursing care plan','Nursing Care Plan (NCP)'],['oral care','Oral Hygiene'],
  ['mouth care','Oral Hygiene'],['bedsore','Pressure Injury'],['bed sore','Pressure Injury'],
  ['iv cannula','Peripheral Intravenous Cannulation'],['iv cannulation','Peripheral Intravenous Cannulation'],
  ['ng tube feeding','Nasogastric Tube Feeding'],['ngt','Nasogastric Tube (NGT)'],
  ['fall','Fall Prevention'],['sepsis','Sepsis'],['insulin','Insulin Therapy'],
  ['kidney failure','Renal Failure'],['nqas','National Quality Assurance Standards (NQAS)'],
  ['pews','Pediatric Early Warning Score (PEWS)'],['anaemia','Anemia'],['oedema','Edema'],
  ['pnuemonia','Pneumonia'],['HTN','Hypertension'],
  ['care of gastritis','Nursing Care of Patients with Gastritis'],
  ['care of acute gastritis','Nursing Care of Patients with Acute Gastritis'],
  ['ncp gastritis','Nursing Care Plan for Patients with Gastritis'],
  ['case hypertension','Case Presentation: Hypertension'],
  ['nursing care of MI','Nursing Care of Patients with Myocardial Infarction (MI)']
]);
function makeCases(root=resolve(__dirname,'..')){
  return [['ZIP33 expanded terminology, nursing relevance, abbreviation safety and indexed search',()=>{
    const tmp=mkdtempSync(join(tmpdir(),'cne-zip33-'));
    try{
      const dir=join(root,'src/data');
      const local=join(root,'node_modules','.bin',process.platform==='win32'?'tsc.cmd':'tsc');
      execFileSync(existsSync(local)?local:'tsc',['--target','ES2020','--module','commonjs','--outDir',tmp,join(dir,'cneMasterTerminology.ts'),join(dir,'cneTopicEngine.ts')],{stdio:'pipe'});
      const start=performance.now();
      const engine=require(join(tmp,'cneTopicEngine.js'));
      const startupMs=performance.now()-start;
      const master=require(join(tmp,'cneMasterTerminology.js'));
      const records=master.STANDARDIZED_CNE_MASTER_SUGGESTIONS;
      const norm=master.normalizeCneVocabulary;
      const abbr=master.CLINICAL_ABBREVIATIONS;
      assert(records.length>=3000&&records.length<=4000,'Expected 3000–4000 CNE candidate titles');
      assert.equal(new Set(records.map(t=>norm(t.title))).size,records.length,'Duplicate normalized preferred titles');
      assert.equal(new Set(abbr.map(a=>a.short.toUpperCase())).size,abbr.length,'Duplicate abbreviations');
      assert(abbr.length>=600,'Vocabulary abbreviation coverage lost');
      const titles=new Set(records.map(t=>t.title));
      for(const r of records){
        assert(r.title.trim()===r.title&&r.title.length>=2&&r.category&&Array.isArray(r.aliases));
        assert(!/\b(?:undefined|null)\b|[\r\n]/i.test(r.title),'Invalid topic text: '+r.title);
        if(r.derivedFrom)assert(titles.has(r.derivedFrom),'Orphan educational focus: '+r.title);
      }
      assert(FIXTURES.length>=200&&new Set(FIXTURES.map(f=>f[0].toLowerCase())).size===FIXTURES.length);
      const errors=[];
      for(const [q,expected] of FIXTURES){
        const results=engine.suggestCneTopics(q,5).map(t=>t.text);
        if(!results.some(t=>norm(t).includes(norm(expected))))errors.push(q+' -> '+results.join(' / ')+' (expected '+expected+')');
        assert(results.length<=5&&new Set(results.map(norm)).size===results.length,'Duplicate or excess suggestions for '+q);
        if(FIRST.has(q)&&results[0]!==FIRST.get(q))errors.push(q+' wrong first result: '+results[0]);
      }
      assert.equal(errors.length,0,errors.join('\n'));
      const query=q=>engine.suggestCneTopics(q,5).map(t=>t.text);
      assert(query('oral care').every(t=>!/anticoagulant|glucose tolerance|rehydration/i.test(t)));
      assert(query('fall').every(t=>!/fallot/i.test(t)));
      assert(query('sepsis').some(t=>/screening/i.test(t))&&query('sepsis').some(t=>/monitoring/i.test(t)));
      assert(query('kidney failure').every(t=>!/acute|chronic/i.test(t)));
      for(const q of ['insulin','infusion pump','IV cannulation','NQAS','PEWS','MAR','SBAR','NSAIDs'])assert(query(q).every(t=>!/^Nursing Care (?:Plan for|of) Patients with/.test(t)),'Inappropriate condition template: '+q);
      for(const q of ['GBS','gbs','BPD','ICD','ALL','MS','QD','QOD','MSO4','MgSO4','IU']){
        assert(engine.needsTopicClarification(q).length>0,'Safety clarification lost: '+q);
        assert(query(q).every(t=>!/^Nursing Care (?:Plan for|of) Patients with/.test(t)),'Unresolved abbreviation received an inferred plan: '+q);
      }
      for(const q of ['Guillain–Barré Syndrome (GBS)','Group B Streptococcus (GBS) Infection','Acute Lymphoblastic Leukemia (ALL)','ICD-11'])assert.equal(engine.needsTopicClarification(q).length,0,q);
      assert(engine.needsTopicClarification('Guillain–Barré Syndrome (GBS) and GBS').some(x=>x.short==='GBS'),'Second unresolved occurrence must still be flagged');
      assert(engine.needsTopicClarification('MSO4').some(x=>x.status==='unsafe'));
      assert.equal(engine.correctCompletedClinicalWord('paediatric '),null);
      assert.equal(engine.correctCompletedClinicalWord('haemorrhage '),null);
      assert.equal(engine.correctCompletedClinicalWord('pnuemonia ').value,'pneumonia ');
      assert.equal(engine.correctCompletedClinicalWord('Research causality '),null);
      assert.deepEqual(query(''),[]);assert.deepEqual(query('x'),[]);assert.deepEqual(query('zzzzunknownclinicalword'),[]);
      assert.deepEqual(query('Ms'),[]);
      const input=readFileSync(join(root,'src/components/cne/SmartCneTopicInput.tsx'),'utf8');
      assert(input.includes('suggestCneTopics(value,5)')&&input.includes('setCustomValidity')&&input.includes('Undo'));
      for(const s of [input,readFileSync(join(dir,'cneTopicEngine.ts'),'utf8'),readFileSync(join(dir,'cneMasterTerminology.ts'),'utf8')])assert(!/\bfetch\s*\(|\bXMLHttpRequest\b|ApiService\./.test(s),'External retrieval introduced');
      const forms=['src/components/CNESchedule.tsx','src/components/cne/WardLevelScheduleModal.tsx','src/components/cne/AddUnscheduledCneModal.tsx'];
      assert.deepEqual(forms.map(f=>(readFileSync(join(root,f),'utf8').match(/<SmartCneTopicInput/g)||[]).length),[2,1,1]);
      // Warm indexed search: same fixed mixed workload, median/p95 plus initial module
      // setup; loose regression ceiling avoids treating synthetic timing as live latency.
      for(const [q] of FIXTURES)query(q);
      const samples=[];for(let round=0;round<3;round++)for(const [q] of FIXTURES){const t=performance.now();query(q);samples.push(performance.now()-t);}
      samples.sort((a,b)=>a-b);
      const median=samples[Math.floor(samples.length/2)], p95=samples[Math.ceil(samples.length*.95)-1];
      assert(p95<50,'Warm local query p95 exceeded 50 ms: '+p95);
      console.log('ZIP33_TOPIC '+JSON.stringify({titles:records.length,baseTitles:records.filter(t=>!t.derivedFrom).length,educationalFocusTitles:records.filter(t=>t.derivedFrom).length,abbreviations:abbr.length,fixtures:FIXTURES.length,firstRankFixtures:FIRST.size,normalizedUnique:true,ambiguitySafe:true,noNetwork:true,sharedFields:4}));
      console.log('ZIP33_TOPIC_BENCH '+JSON.stringify({queries:samples.length,startupMs:+startupMs.toFixed(2),medianMs:+median.toFixed(3),p95Ms:+p95.toFixed(3),maxMs:+samples.at(-1).toFixed(3),runtime:'Node synthetic'}));
    }finally{rmSync(tmp,{recursive:true,force:true});}
  }]];
}
module.exports={makeCases};
if(require.main===module){for(const [name,test] of makeCases()){test();console.log('PASS '+name);}}
