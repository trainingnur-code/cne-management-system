// Bounded, per-tab diagnostics. No raw payloads, URLs, tokens or identifiers are exported.
export type SheetTiming = { reads:number; writes:number };
export type ApiTiming = { action:string; elapsedMs:number; backendMs:number|null; ok:boolean; at:number; attempts:number; repeated:boolean; afterSave:boolean; sheet:SheetTiming|null; explicitRefresh:boolean; stages:Record<string,number>|null; progressCacheOutcome?:'merged'|'missing_or_expired'|'intervening_invalidation'|'missing_receipt'|'incompatible'|'restore_rejected'; failureCategory?:'timeout'|'network_or_parse'|'response_parse'|'browser_offline'|'http'|'backend' };
export type TimingContext = { key:string|null; target:string|null; startedAt:number; explicitRefresh:boolean };
const recent:ApiTiming[]=[];
const recentReads=new Map<string,number>(), recentSaves=new Map<string,number>();
const WINDOW=30_000, LIMIT=200, BASELINE_KEY='cne.performance.baseline.v1';
let generation=0, startedAt=Date.now();
const STAGE_TAGS:ReadonlySet<string>=new Set(["getCNEScheduleSnapshot [raw values]","getCNEScheduleSnapshot [duration display]","handleGetCNERecords [schedule snapshot]","handleGetCNERecords [officer name map]","handleGetCNERecords [participant projected read]","handleGetCNERecords [participant index]","handleGetCNERecords [authorized record assembly]","handleGetCNEAnalytics [schedule read]","handleGetCNEAnalytics [schedule aggregation]","handleGetCNEAnalytics [participant projected read]","handleGetCNEAnalytics [participant aggregation and output]","Quiz [dashboard summary]","Quiz [dashboard leaderboard]","Quiz [dashboard progress]","Quiz [dashboard insight]","Update CNE [input validation]","Update CNE [lock wait]","Update CNE [live validation and coverage]","Update CNE [record validation and assembly]","Update CNE [write]","Update CNE [audit]","Update CNE [projection]","Ward publish [input validation]","Ward publish [staffing master]","Ward publish [lock wait]","Ward publish [live validation]","Ward publish [receipt lookup]","Ward publish [ID allocation and row build]","Ward publish [write and flush]","Ward publish [receipt confirmation]","Ward publish [audit]","Ward publish [record projection]","Attendance remove [lock wait]","Attendance remove [live validation]","Attendance remove [roster and evidence]","Attendance remove [write and totals]","Attendance remove [audit]","Attendance add [input and employee validation]","Attendance add [lock wait]","Attendance add [live validation]","Attendance add [roster and duplicates]","Attendance add [write and totals]","Attendance add [audit]","handleGetHomeDashboard [impact]","handleGetHomeDashboard [today schedule]","handleGetHomeDashboard [CMS reads]","Ward publish [fresh session]","Ward publish [employee batch preparation]","Ward publish [fresh Area]","Ward publish [fresh Teaching Mode]","Ward publish [live employee and area authorization]","Create CNE [input validation]","Create CNE [staffing master]","Create CNE [lock wait]","Create CNE [live validation]","Create CNE [employee validation]","Create CNE [row preparation]","Create CNE [write and attendance]","Create CNE [audit]","Create CNE [receipt projection]","Finalize CNE [input validation]","Finalize CNE [lock wait]","Finalize CNE [live validation]","Finalize CNE [attendance and scores]","Finalize CNE [write and QR closure]","Finalize CNE [audit]","Finalize CNE [receipt projection]","Reference import [input validation]","Reference import [source lookup and validation]","Reference import [lock wait]","Reference import [live validation]","Reference import [question rows and duplicates]","Reference import [write confirmation]","Reference import [audit]","Ward counts [Area master]","Ward counts [staff master]","Program Impact [schedule snapshot]","Program Impact [participant projection]","Employee names [execution cache]","Employee names [server cache]","Employee names [cold projection]","Employee directory [server cache]","Employee directory [projection]","AI save [audit and review]","AI save [input and lock wait]","AI save [live validation]","AI save [persisted verification]","AI save [question preparation and write]","AI save [quota commit]","AI save [quota retrieval]","CNE ID [batch snapshot]","CNE ID [collision checks]","CNE ID [entropy]","Home CMS [coordinator]","Home CMS [news]","Home CMS [quick links]","Material upload [Drive creation]","Material upload [audit and review]","Material upload [file validation]","Material upload [input access]","Material upload [lock wait]","Material upload [metadata commit]","Material upload [preflight and identity]","Question save [audit]","Question save [input access]","Question save [live validation]","Question save [lock wait]","Question save [payload validation]","Question save [review]","Question save [row preparation]","Question save [write]","Update CNE [physical row]","Quiz [active attempt]","Quiz [active attempt employee search]","Quiz [active attempt layout]","Quiz [active attempt record lookup]","Quiz [start active check]","Quiz [start approved pool]","Quiz [start attempt write]","Quiz [start fresh session]","Quiz [start lock wait]","Quiz [start selection and eligibility]"]);
export type MeasurementLabel='Normal'|'Cold'|'Warm'|'Mutation';
let measurementLabel:MeasurementLabel='Normal';
export function getMeasurementLabel(){return measurementLabel;}
export function setMeasurementLabel(label:MeasurementLabel){if(['Normal','Cold','Warm','Mutation'].includes(label))measurementLabel=label;}
const eligible=(action:string)=>/^(getQuizHomeCore|getQuizHomeDashboard|startQuizScored|getQuizScoredBatch|saveQuizScoredBatch|completeQuizScored|getQuizScoredResult|getQuizMyHistory|getQuizPracticeBatch|getQuizImage|cancelQuizScored)$/.test(action)||!/quiz|posttest|qr|otp|password|login|session/i.test(action);
const readAction=(action:string)=>/^(get|list|search)/.test(action) && action!=='getSystemHealth';
// Bounded, transient fingerprint: no raw request parameters are retained. Approximate (hash collisions possible).
function fingerprint(value:unknown):string|null {
  let budget=2048, h=2166136261, second=0x9e3779b9;
  const add=(s:string)=>{budget-=s.length+1;if(budget<0)throw Error('budget');for(let i=0;i<s.length;i++){h=Math.imul(h^s.charCodeAt(i),16777619);second=Math.imul(second^s.charCodeAt(i),2246822519);}h=Math.imul(h^255,16777619);};
  const visit=(v:unknown,depth:number)=>{if(depth>5)throw Error('depth');if(v===null||typeof v!=='object'){if(typeof v==='string'&&v.length>512)throw Error('size');add(typeof v+':'+String(v));return;}if(Array.isArray(v)){if(v.length>50)throw Error('size');add('[');v.forEach(x=>visit(x,depth+1));add(']');return;}const keys=Object.keys(v).sort();if(keys.length>30)throw Error('size');add('{');for(const k of keys){if(/token|password|otp|secret|base64|employeeid/i.test(k))throw Error('private');add(k);visit((v as Record<string,unknown>)[k],depth+1);}add('}');};
  try{visit(value,0);return (h>>>0).toString(36)+':'+(second>>>0).toString(36);}catch{return null;}
}
export function beginApiTiming(action:string,params:Record<string,unknown>,explicitRefresh=false):TimingContext {
  return {key:eligible(action)&&readAction(action)?fingerprint([action,params]):null,target:eligible(action)&&typeof params.cneId==='string'?fingerprint(params.cneId):null,startedAt:Date.now(),explicitRefresh};
}
function remember(map:Map<string,number>,key:string,at:number){map.delete(key);map.set(key,at);if(map.size>LIMIT)map.delete(map.keys().next().value!);}
const postSaveReads=/^(getCNEScheduleAll|getCNEScheduleById|getCNEActivityProgress|getCNEParticipants|getCNEQuestions|getCNEQuestionWorkspace|getReferenceMaterial)$/;
const saves=/^(addWardLevelSchedule|createCNE|addUnscheduledCNE|deleteCNE|addManualParticipants|removeManualParticipant|updateCNE|saveCNEQuestions|saveReferenceMaterial|uploadLearningResource|deleteLearningResource|generateCNEQuestions:SAVE|finalizeCNE|cancelCNE)$/;
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export function apiTimingGeneration():number{return generation;}
export function recordApiTiming(action:string,elapsedMs:number,backendMs:unknown,ok:boolean,startedGeneration:number,context?:TimingContext,attempts=1,sheet?:unknown,stages?:unknown,failureCategory?:ApiTiming['failureCategory']):ApiTiming|undefined{
  if(generation!==startedGeneration||!eligible(action)||!Number.isFinite(elapsedMs))return;
  const at=Date.now(), prior=context?.key?recentReads.get(context.key):undefined, save=action==='getCNEScheduleAll'?recentSaves.get('schedule-dataset'):context?.target?recentSaves.get(context.target):undefined;
  const repeated=!context?.explicitRefresh&&prior!==undefined&&context!.startedAt>=prior&&context!.startedAt-prior<=WINDOW;
  const afterSave=!!context&&postSaveReads.test(action)&&save!==undefined&&context.startedAt>=save&&context.startedAt-save<=WINDOW;
  if(context?.key)remember(recentReads,context.key,context.startedAt);
  if(ok&&context?.target&&saves.test(action))remember(recentSaves,context.target,at);
  if(ok&&/^(addWardLevelSchedule|createCNE|addUnscheduledCNE|deleteCNE|updateCNE|addManualParticipants|removeManualParticipant|finalizeCNE|cancelCNE)$/.test(action))remember(recentSaves,'schedule-dataset',at);
  const observed=sheet as Partial<SheetTiming>|null|undefined;
  const safeStages:Record<string,number>={};
  if(stages&&typeof stages==='object')for(const name of STAGE_TAGS){const value=(stages as Record<string,unknown>)[name];if(count(value))safeStages[name]=value;}
  recent.push({action,...(!ok?{failureCategory:failureCategory||'backend'}:{}),elapsedMs:Math.max(0,Math.round(elapsedMs)),backendMs:typeof backendMs==='number'&&Number.isFinite(backendMs)&&backendMs>=0?Math.round(backendMs):null,ok,at,explicitRefresh:context?.explicitRefresh===true,stages:Object.keys(safeStages).length?safeStages:null,attempts:count(attempts)&&attempts>0?attempts:1,repeated,afterSave,sheet:observed&&count(observed.reads)&&count(observed.writes)?{reads:observed.reads,writes:observed.writes}:null});
  if(recent.length>100)recent.shift();
  return recent[recent.length-1];
}
export function getApiTimings():ApiTiming[]{return recent.map(item=>({...item,sheet:item.sheet?{...item.sheet}:null,stages:item.stages?{...item.stages}:null}));}
export function getTimingStartedAt(){return startedAt;}
export function resetApiMeasurements(){generation++;recent.length=0;recentReads.clear();recentSaves.clear();startedAt=Date.now();}
export function clearApiTimings(){resetApiMeasurements();measurementLabel='Normal';clearPerformanceBaseline();}
export type TimingSummary={calls:number;attempts:number;failed:number;min:number|null;avg:number|null;median:number|null;p95:number|null;max:number|null;backendAvg:number|null;backendSamples:number;repeated:number;afterSave:number;sheetReads:number;sheetWrites:number;sheetSamples:number};
export function summarizeTimings(rows:ApiTiming[]):TimingSummary {
  const values=rows.map(x=>x.elapsedMs).sort((a,b)=>a-b),backend=rows.flatMap(x=>x.backendMs===null?[]:[x.backendMs]),n=values.length;
  return {calls:n,attempts:rows.reduce((s,x)=>s+x.attempts,0),failed:rows.filter(x=>!x.ok).length,min:n?values[0]:null,avg:n?Math.round(values.reduce((s,x)=>s+x,0)/n):null,median:n?Math.round((values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2):null,p95:n?values[Math.ceil(n*.95)-1]:null,max:n?values[n-1]:null,backendAvg:backend.length?Math.round(backend.reduce((s,x)=>s+x,0)/backend.length):null,backendSamples:backend.length,repeated:rows.filter(x=>x.repeated).length,afterSave:rows.filter(x=>x.afterSave).length,sheetReads:rows.reduce((s,x)=>s+(x.sheet?.reads??0),0),sheetWrites:rows.reduce((s,x)=>s+(x.sheet?.writes??0),0),sheetSamples:rows.filter(x=>x.sheet!==null).length};
}
export function performanceModule(action:string):string {
  if(/Quiz|ClinicalInsight/.test(action))return 'Quiz & clinical learning';
  if(/Analytics|OutcomeReport|WardStaffCounts/.test(action))return 'Reports';
  if(/ReferenceQuestion|CNEQuestion|AiQuota|CNEAi/.test(action))return 'Questions & AI';
  if(/LearningResource|ReferenceMaterial|NursingReference/.test(action))return 'Materials';
  if(/Participant|PostTest|QRToken|CneInterest/.test(action))return 'Attendance & evaluation';
  if(/MyCNERecords/.test(action))return 'My Records';
  if(/CNESchedule|WardLevelSchedule|CNERecords|CNEActivityProgress|^(create|update|delete|finalize|cancel)CNE|UnscheduledCNE/.test(action))return 'Schedule & Calendar';
  if(/HomeDashboard|Gallery|News|QuickLink|Coordinator|Chairperson/.test(action))return 'Home & content';
  return 'Administration & other';
}
export function groupTimings(rows:ApiTiming[],by:'action'|'module'){
  const groups=new Map<string,ApiTiming[]>();for(const row of rows){const key=by==='action'?row.action:performanceModule(row.action);if(!groups.has(key))groups.set(key,[]);groups.get(key)!.push(row);}
  return [...groups].map(([name,values])=>({name,...summarizeTimings(values)})).sort((a,b)=>(b.avg??0)-(a.avg??0)||a.name.localeCompare(b.name));
}
export type PerformanceBaseline={at:number; label?:MeasurementLabel; actions:ReturnType<typeof groupTimings>};
let baselineMemory:PerformanceBaseline|null=null;
export function savePerformanceBaseline(rows:ApiTiming[]){const baseline={at:Date.now(),label:measurementLabel,actions:groupTimings(rows,'action')};baselineMemory=baseline;try{sessionStorage.setItem(BASELINE_KEY,JSON.stringify(baseline));}catch{/* RAM fallback */}return baseline;}
export function getPerformanceBaseline():PerformanceBaseline|null{
  if(baselineMemory)return baselineMemory;
  try{const raw=sessionStorage.getItem(BASELINE_KEY);if(!raw||raw.length>100000)return null;const b=JSON.parse(raw);if(!count(b.at)||(b.label!==undefined&&!['Normal','Cold','Warm','Mutation'].includes(b.label))||!Array.isArray(b.actions)||b.actions.length>100)return null;const fields=['calls','attempts','failed','min','avg','median','p95','max','backendAvg','backendSamples','repeated','afterSave','sheetReads','sheetWrites','sheetSamples'];if(!b.actions.every((x:any)=>x&&typeof x.name==='string'&&/^[A-Za-z][A-Za-z0-9:]{0,80}$/.test(x.name)&&fields.every(f=>x[f]===null||count(x[f]))))return null;return b;}catch{return null;}
}
export function clearPerformanceBaseline(){baselineMemory=null;try{sessionStorage.removeItem(BASELINE_KEY);}catch{}}
