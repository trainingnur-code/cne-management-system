import type { CNEAnalytics, CNEAnalyticsRegister, CNEReportEmployee, CNEReportGroup, CNEReportPeriod, CNEReportSnapshotSession, KayakalpModule } from '../types';
import type { ReportSection } from './reportExports';
import { kayakalpNames, displayKayakalp } from './kayakalp';

// Only the period determines the retrieval key. Filters are local to the report.
export const reportFetchPeriod=(p:CNEReportPeriod):CNEReportPeriod=>({fromDate:p.fromDate,toDate:p.toDate,search:'',cneType:'',area:'',mode:''});
export const coversReportPeriod=(outer:CNEReportPeriod,inner:CNEReportPeriod)=>outer.fromDate<=inner.fromDate&&outer.toDate>=inner.toDate;
export function isReportSnapshot(data:CNEAnalytics|undefined):data is CNEAnalytics {
  return !!data&&data.snapshotVersion===1&&Array.isArray(data.sessions)&&data.sessions.every(s=>Array.isArray((s as CNEReportSnapshotSession).internalKeys));
}
export function selectReportSnapshot(source:CNEAnalytics,period:CNEReportPeriod,today:string):CNEAnalytics {
  if(!coversReportPeriod(source.period,period))throw new Error('Report period is not loaded.');
  const sessions=(source.sessions as CNEReportSnapshotSession[]).filter(s=>s.day>=period.fromDate&&s.day<=period.toDate&&(!period.cneType||s.type===period.cneType)&&(!period.area||s.area===period.area)&&(!period.mode||s.mode===period.mode)&&(!period.search||s.searchText.includes(period.search.trim().toLowerCase().slice(0,120))));
  const k={...source.kpis}; for(const key of Object.keys(k) as Array<keyof typeof k>) (k as Record<string,number|null>)[key]=0;
  k.averagePostTestPercent=k.weightedPostTestPercent=k.postTestCompletionRate=null;
  const quality={...source.quality};
  // Excluded invalid/missing/duplicate schedule rows cannot be assigned to an accepted session.
  // These three warnings describe the loaded source period, not the filtered rows.
  for(const key of Object.keys(quality))if(!['invalidStatus','duplicateSessions','missingSessionId'].includes(key))quality[key]=0;
  const groups={types:new Map<string,CNEReportGroup>(),categories:new Map<string,CNEReportGroup>(),areas:new Map<string,CNEReportGroup>(),topics:new Map<string,CNEReportGroup>(),modes:new Map<string,CNEReportGroup>(),modules:new Map<string,CNEReportGroup>()};
  const group=(map:Map<string,CNEReportGroup>,name:string)=>{let g=map.get(name);if(!g){g={name,completed:0,attendance:0,deliveredHours:0,participantHours:0,postTestCount:0,scoredPostTests:0,postTestEligibleAttendance:0,applicableCompletions:0,avgPostTestPercent:null};map.set(name,g);}return g;};
  ['CENTRAL','WARD_LEVEL','UNSCHEDULED_CENTRAL','UNSCHEDULED_WARD_LEVEL','EXTERNAL_OFFSITE','EXTERNAL_ONSITE','DEPARTMENTAL'].forEach(t=>group(groups.types,t));
  ['Common','Area-specific','External'].forEach(t=>group(groups.categories,t));
  const months=new Map<string,CNEAnalytics['months'][number]>();
  let year=Number(period.fromDate.slice(0,4)),month=Number(period.fromDate.slice(5,7));
  while(year<=9999){const key=`${String(year).padStart(4,'0')}-${String(month).padStart(2,'0')}`;if(key>period.toDate.slice(0,7))break;months.set(key,{month:key,Scheduled:0,Completed:0,Canceled:0,attendance:0,participantHours:0,deliveredHours:0,postTestCount:0});if(++month===13){month=1;year++;}}
  const ids=new Set<number>();let sum=0,earned=0,possible=0;
  for(const s of sessions){
    k.total++;const m=months.get(s.day.slice(0,7))!;
    if(!['CENTRAL','WARD_LEVEL','UNSCHEDULED_CENTRAL','UNSCHEDULED_WARD_LEVEL','EXTERNAL_OFFSITE','EXTERNAL_ONSITE','DEPARTMENTAL'].includes(s.type))quality.invalidType++;
    if(s.status==='Scheduled'){k.scheduled++;m.Scheduled++;if(s.day<today)k.overdueScheduled++;continue;}
    if(s.status==='Canceled'){k.canceled++;m.Canceled++;continue;}
    if(s.status!=='Completed')continue;
    k.completed++;m.Completed++;const hrs=s.durationHours??0;
    if(s.durationHours===null)quality.missingDuration++;
    if(s.unverifiedPostTest)quality.unverifiedPostTestSessions++;
    for(const [key,v] of Object.entries(s.reportQuality))quality[key]=(quality[key]||0)+v;
    k.deliveredHours+=hrs;k.participantHours+=s.participantHours;k.attendanceVisits+=s.attendance;k.internalVisits+=s.internalVisits;k.externalVisits+=s.externalVisits;k.unknownVisits+=s.attendance-s.internalVisits-s.externalVisits;
    k.postTestCount+=s.postTestCount;k.scoredPostTests+=s.scoredPostTests;sum+=s.scoreSum;earned+=s.weightedEarned;possible+=s.weightedPossible;
    const eligible=s.applicablePostTest?s.attendance:0;k.postTestEligibleAttendance+=eligible;k.applicableCompletions+=s.applicableCompletions;
    s.internalKeys.forEach(id=>ids.add(id));m.attendance+=s.attendance;m.deliveredHours+=hrs;m.participantHours+=s.participantHours;m.postTestCount+=s.postTestCount;
    for(const g of [group(groups.types,s.type),group(groups.categories,s.category),group(groups.areas,s.area),group(groups.topics,s.topic),group(groups.modes,s.mode),...(s.moduleAssigned?kayakalpNames(s.module):[s.module]).map(name=>group(groups.modules,name))]){
      const scoreTotal=(g.avgPostTestPercent??0)*g.scoredPostTests+s.scoreSum;
      g.completed++;g.attendance+=s.attendance;g.deliveredHours+=hrs;g.participantHours+=s.participantHours;g.postTestCount+=s.postTestCount;g.scoredPostTests+=s.scoredPostTests;g.postTestEligibleAttendance+=eligible;g.applicableCompletions+=s.applicableCompletions;g.avgPostTestPercent=g.scoredPostTests?scoreTotal/g.scoredPostTests:null;
    }
  }
  const sessionMap=new Map(sessions.filter(s=>s.status==='Completed').map(s=>[s.id,s]));
  const resourceHours=source.resourceHours.flatMap(r=>{const sessionIds=r.sessionIds.filter(id=>sessionMap.has(id));if(!sessionIds.length)return [];const duration=sessionIds.reduce((n,id)=>n+(sessionMap.get(id)!.durationHours??0),0);if(!r.external)k.resourceHours+=duration;return [{...r,sessionIds,sessions:sessionIds.length,resourceHours:duration,unknownDurationCount:sessionIds.filter(id=>sessionMap.get(id)!.durationHours===null).length}];});
  k.uniqueParticipants=ids.size;k.activeAreas=groups.areas.size;k.averagePostTestPercent=k.scoredPostTests?sum/k.scoredPostTests:null;k.weightedPostTestPercent=possible?100*earned/possible:null;k.postTestCompletionRate=k.postTestEligibleAttendance?100*k.applicableCompletions/k.postTestEligibleAttendance:null;
  const sorted=(map:Map<string,CNEReportGroup>)=>Array.from(map.values()).sort((a,b)=>a.name.localeCompare(b.name));
  return {...source,period,sessions,kpis:k,quality,resourceHours,months:[...months.values()],status:[{name:'Scheduled',value:k.scheduled},{name:'Completed',value:k.completed},{name:'Canceled',value:k.canceled}],types:sorted(groups.types),categories:sorted(groups.categories),areas:sorted(groups.areas),topics:sorted(groups.topics),modes:sorted(groups.modes),modules:sorted(groups.modules),employeeTotal:ids.size,employeeRows:[]};
}
export const sameReportRevision=(snapshot:CNEAnalytics,register:CNEAnalyticsRegister)=>snapshot.snapshotVersion===register.snapshotVersion&&typeof snapshot.snapshotRevision==='string'&&snapshot.snapshotRevision.length===64&&snapshot.snapshotRevision===register.snapshotRevision;
export const hasReportAttendance=(r:CNEAnalyticsRegister|undefined|null):boolean=>!!r&&(Array.isArray(r.attendanceRows)?r.attendanceRows.every(v=>!!v&&typeof v.sessionId==='string'&&typeof v.identity==='string'):Array.isArray(r.attendancePacked)&&r.attendancePacked.every(v=>Array.isArray(v)&&v.length===10&&typeof v[0]==='string'&&typeof v[1]==='string'&&(v[6]===0||v[6]===1)));
export function decodeReportAttendance(source:CNEAnalyticsRegister):CNEReportAttendance[]|undefined {return source.attendanceRows??source.attendancePacked?.map(v=>({sessionId:v[0],identity:v[1],employeeId:v[2],name:v[3],participantType:v[4],source:v[5],postTestCompleted:v[6]===1,score:v[7],earned:v[8],possible:v[9]}));}
export function selectReportRegister(source:CNEAnalyticsRegister,data:CNEAnalytics):CNEAnalyticsRegister {
  if(!coversReportPeriod(source.period,data.period))throw new Error('Register period is not loaded.');
  if(!sameReportRevision(data,source))throw new Error('Report data changed. Refresh the report before viewing the employee register.');
  const sessions=new Map(data.sessions.filter(s=>s.status==='Completed').map(s=>[s.id,s]));
  const coverage={...source.coverage,eligible:0,trained:0,zeroAttendance:0,unknownJoining:0,missingFromRoster:0};
  const postingMap=new Map<string,CNEAnalyticsRegister['postings'][number]>();const employeeRows:CNEReportEmployee[]=[];
  for(const e of source.employeeRows){
    const visits=e.visits.filter(v=>sessions.has(v.id));const scores=visits.flatMap(v=>v.score===null?[]:[v.score]);
    const inCoverage=!!e.inCoverage&&(!e.joiningDay||e.joiningDay<=data.period.toDate);
    if(e.inCoverage&&!inCoverage)coverage.joinedLater++;
    if(!visits.length&&!inCoverage)continue;
    const participantHours=visits.reduce((n,v)=>n+(sessions.get(v.id)!.durationHours??0),0);
    const row={...e,visits,inCoverage,posting:inCoverage?e.posting:null,joiningUnknown:inCoverage&&!!e.joiningUnknown,participantHours,cnesAttended:visits.length,unknownDurationCount:visits.filter(v=>sessions.get(v.id)!.durationHours===null).length,postTestCount:visits.filter(v=>v.postTestCompleted).length,scoredPostTests:scores.length,averageScore:scores.length?scores.reduce((a,b)=>a+b,0)/scores.length:null};
    employeeRows.push(row);
    if(coverage.available&&visits.length&&!e.rosterKnown)coverage.missingFromRoster++;
    if(inCoverage){coverage.eligible++;if(visits.length)coverage.trained++;else coverage.zeroAttendance++;if(e.joiningUnknown)coverage.unknownJoining++;
      if(coverage.postingAvailable){const name=e.posting||'Unknown current posting';let g=postingMap.get(name);if(!g){g={name,eligible:0,trained:0,attendance:0,participantHours:0};postingMap.set(name,g);}g.eligible++;g.trained+=visits.length?1:0;g.attendance+=visits.length;g.participantHours+=participantHours;}
    }
  }
  return {...source,period:data.period,attendanceRows:decodeReportAttendance(source)?.filter(v=>sessions.has(v.sessionId)),attendancePacked:undefined,employeeRows,coverage,postings:[...postingMap.values()].sort((a,b)=>a.name.localeCompare(b.name))};
}
export function kayakalpSection(data:CNEAnalytics,master:KayakalpModule[]|null):ReportSection {
  const groups=new Map<string,[number,number]>();
  const active=(master??[]).filter(m=>m.status==='ACTIVE').slice().sort((a,b)=>a.displayOrder-b.displayOrder||a.name.localeCompare(b.name));
  for(const m of active)groups.set(m.name,[0,0]);
  // Keep historical/inactive names with activity; never invent a module for blank assignments.
  const classified=new Map<string,CNEReportSnapshotSession>();for(const s of data.sessions as CNEReportSnapshotSession[]){if(s.status!=='Completed'||!s.moduleAssigned||classified.has(s.id))continue;classified.set(s.id,s);for(const name of kayakalpNames(s.module)){const g=groups.get(name)??[0,0];g[0]++;g[1]+=s.attendance;groups.set(name,g);}}
  const rows=Array.from(groups,([name,[cnes,visits]])=>[name,cnes,visits]);
  return {title:'Kayakalp Module Statistics',heads:['Module_Name','Number of CNEs','Number of Participants'],rows,totalRow:['Total',classified.size,[...classified.values()].reduce((n,s)=>n+s.attendance,0)],note:'Completed classified CNEs only; participants are confirmed attendance visits, not unique people. Each assigned module receives full credit; overall totals count each session and its attendance once. '+(master===null?'Module master unavailable; zero-activity modules cannot be shown.':'Active modules in master display order; historical assigned names with activity are appended.')};
}

// Report Explorer: one calculation registry shared by the table, chart, totals and detail records.
import type { CNEReportAttendance, CNEReportResource } from '../types';
import type { ReportCell } from './reportExports';
export type ExplorerDataset='activity'|'employees'|'resources';
export type ExplorerDimension='type'|'category'|'area'|'topic'|'mode'|'module'|'month'|'year'|'session'|'employee'|'designation'|'participantType'|'resource'|'resourceType'|'frequency';
export const explorerDimensions:Record<ExplorerDimension,string>={type:'CNE Type',category:'CNE Category',area:'CNE Area',topic:'Topic',mode:'Teaching Mode',module:'Module_Name',month:'Month',year:'Year',session:'CNE Session',employee:'Participant',designation:'Designation',participantType:'Participant Type',resource:'Resource Person',resourceType:'Resource Person Type',frequency:'Attendance Frequency'};
export const sessionDimensions:ExplorerDimension[]=['type','category','area','topic','mode','module','month','year','session'];
export const explorerGroups:Record<ExplorerDataset,ExplorerDimension[]>={activity:sessionDimensions,employees:['employee','designation','participantType','frequency',...sessionDimensions],resources:['resource','resourceType',...sessionDimensions]};
export interface ExplorerScope { sessions:CNEReportSnapshotSession[]; visits:CNEReportAttendance[]; people:ExplorerPerson[]; teaching:ExplorerTeaching[]; denominator:number; detailsReady:boolean; rosterReady:boolean; rosterLoaded:boolean; dataset:ExplorerDataset; }
export interface ExplorerPerson { key:string; name:string; employeeId:string; type:string; roster?:CNEReportEmployee; }
export interface ExplorerTeaching { key:string; resource:CNEReportResource; session:CNEReportSnapshotSession }
export interface ExplorerRow { key:string; labels:string[]; scope:ExplorerScope }
export interface ExplorerMetric { label:string; unit:'count'|'hours'|'percent'|'text'; datasets:ExplorerDataset[]; note:string; detail:'sessions'|'visits'|'unique'|'teaching'|'scored'|'tests'|'roster'|'eligible'|'weighted'|'applicable'|'none'; value:(s:ExplorerScope,target:number|null)=>ReportCell }
const sum=<T,>(rows:T[],fn:(r:T)=>number)=>rows.reduce((n,r)=>n+fn(r),0);
const countSessions=(s:ExplorerScope)=>s.dataset==='activity'?s.sessions.length:s.dataset==='employees'?new Set(s.visits.map(v=>v.sessionId)).size:new Set(s.teaching.map(t=>t.session.id)).size;
const validScores=(s:ExplorerScope)=>s.visits.filter(v=>v.score!==null);
const internal=(v:CNEReportAttendance)=>v.participantType==='INTERNAL'&&!!v.employeeId;
const visitHours=(s:ExplorerScope)=>{const map=new Map(s.sessions.map(x=>[x.id,x.durationHours]));return sum(s.visits.filter(internal),v=>map.get(v.sessionId)??0);};
const eligiblePeople=(s:ExplorerScope)=>s.people.filter(p=>p.roster?.inCoverage);
const trainedKeys=(s:ExplorerScope)=>new Set(s.visits.map(v=>v.identity));
const rosterTrained=(s:ExplorerScope)=>{const keys=trainedKeys(s);return eligiblePeople(s).filter(p=>keys.has(p.key));};
const knownTeaching=(s:ExplorerScope)=>sum(s.teaching,t=>t.session.durationHours??0);
const singlePerson=(s:ExplorerScope)=>s.people.length===1?s.people[0]:null;
const singleResource=(s:ExplorerScope)=>{const m=new Map(s.teaching.map(t=>[t.key,t.resource]));return m.size===1?[...m.values()][0]:null;};
const singleSession=(s:ExplorerScope)=>s.sessions.length===1?s.sessions[0]:null;
function targetState(s:ExplorerScope,p:ExplorerPerson,t:number|null){if(t===null||p.type!=='INTERNAL'||!p.employeeId)return null;const visits=s.visits.filter(v=>v.identity===p.key),map=new Map(s.sessions.map(x=>[x.id,x.durationHours]));const hours=sum(visits,v=>map.get(v.sessionId)??0);return hours>=t?'Achieved':visits.some(v=>map.get(v.sessionId)===null)?'Unknown':'Below target';}
const countUnique=(s:ExplorerScope)=>s.dataset==='activity'?new Set(s.sessions.flatMap(x=>x.internalKeys)).size:new Set(s.visits.filter(internal).map(v=>v.employeeId)).size;
const applicableVisits=(s:ExplorerScope)=>{const ids=new Set(s.sessions.filter(x=>x.applicablePostTest).map(x=>x.id));return s.visits.filter(v=>ids.has(v.sessionId));};
const avg=(n:number,d:number)=>d?n/d:null;
const ACT:ExplorerDataset[]=['activity'],EMP:ExplorerDataset[]=['employees'],RES:ExplorerDataset[]=['resources'],AE:ExplorerDataset[]=['activity','employees'],ALL:ExplorerDataset[]=['activity','employees','resources'];
export const explorerMetrics:Record<string,ExplorerMetric>={
 employeeId:{label:'Employee ID',unit:'text',datasets:EMP,note:'Recorded normalized employee ID for an individual participant; unavailable for name-only or multi-person groups.',detail:'none',value:s=>singlePerson(s)?.employeeId||null},
 employeeName:{label:'Participant Name',unit:'text',datasets:EMP,note:'Current roster name for a matched internal employee, otherwise the recorded participant name.',detail:'none',value:s=>singlePerson(s)?.name??null},
 designation:{label:'Designation',unit:'text',datasets:EMP,note:'Verified current roster designation, where available; not historical posting.',detail:'none',value:s=>singlePerson(s)?.roster?.designation??null},
 participantType:{label:'Participant Type',unit:'text',datasets:EMP,note:'Recorded participant type for an individual identity.',detail:'none',value:s=>singlePerson(s)?.type??null},
 rosterStatus:{label:'Roster Status',unit:'text',datasets:EMP,note:'Current-roster eligibility at the report end date; historical attendees outside this roster remain visible.',detail:'none',value:s=>{const p=singlePerson(s);return !p||p.type!=='INTERNAL'||!p.employeeId||!s.detailsReady?null:p.roster?.inCoverage?(p.roster.joiningUnknown?'Eligible; joining date unknown':'Eligible'):p.roster?.rosterKnown?'Outside eligible roster':s.rosterLoaded?'Not in current roster':null;}},
 joining:{label:'Joining Date',unit:'text',datasets:EMP,note:'Verified current roster date of joining, if available.',detail:'none',value:s=>singlePerson(s)?.roster?.joiningDay??null},
 resourceId:{label:'Resource Person ID',unit:'text',datasets:RES,note:'Normalized internal resource-person employee ID; external names are not verified IDs.',detail:'none',value:s=>singleResource(s)?.employeeId||null},
 resourceName:{label:'Resource Person Name',unit:'text',datasets:RES,note:'Recorded resource-person name for individual teaching groups.',detail:'none',value:s=>singleResource(s)?.name??null},
 sessionId:{label:'CNE ID',unit:'text',datasets:ACT,note:'Unique ID when the group contains exactly one completed CNE.',detail:'none',value:s=>singleSession(s)?.id??null},
 sessionDate:{label:'CNE Date',unit:'text',datasets:ACT,note:'India-calendar session start date when the group contains one completed CNE.',detail:'none',value:s=>singleSession(s)?.day??null},
 sessionTopic:{label:'CNE Topic',unit:'text',datasets:ACT,note:'Recorded topic when the group contains one completed CNE.',detail:'none',value:s=>singleSession(s)?.topic??null},
 sessionArea:{label:'CNE Area',unit:'text',datasets:ACT,note:'Organizing area of a single CNE, not employee posting.',detail:'none',value:s=>singleSession(s)?.area??null},
 sessionType:{label:'CNE Type',unit:'text',datasets:ACT,note:'Canonical type of a single completed CNE.',detail:'none',value:s=>singleSession(s)?.type??null},
 sessionMode:{label:'Teaching Mode',unit:'text',datasets:ACT,note:'Recorded teaching mode of a single completed CNE.',detail:'none',value:s=>singleSession(s)?.mode??null},
 sessionModule:{label:'Kayakalp Module',unit:'text',datasets:ACT,note:'Assigned module of a single completed CNE; unassigned is unavailable.',detail:'none',value:s=>singleSession(s)?.moduleAssigned?displayKayakalp(singleSession(s)!.module):null},
 cnes:{label:'Number of CNEs',unit:'count',datasets:ALL,note:'Distinct completed CNE IDs. For participants or resource persons, counts only sessions with attendance or teaching assignments.',detail:'sessions',value:countSessions},
 attendance:{label:'Number of Participants',unit:'count',datasets:AE,note:'Confirmed attendance visits. Repeated attendance at different CNEs counts separately; duplicate identities in one CNE count once.',detail:'visits',value:s=>s.dataset==='activity'?sum(s.sessions,x=>x.attendance):s.visits.length},
 unique:{label:'Unique Employees',unit:'count',datasets:AE,note:'Distinct internal employee IDs with confirmed attendance. External and missing-ID identities are excluded.',detail:'unique',value:countUnique},
 internal:{label:'Internal Participants',unit:'count',datasets:AE,note:'Confirmed internal attendance visits, including internal records with missing IDs.',detail:'visits',value:s=>s.dataset==='activity'?sum(s.sessions,x=>x.internalVisits):s.visits.filter(v=>v.participantType==='INTERNAL').length},
 external:{label:'External Participants',unit:'count',datasets:AE,note:'Confirmed external attendance visits; name-only identities are not assumed to identify the same person across sessions.',detail:'visits',value:s=>s.dataset==='activity'?sum(s.sessions,x=>x.externalVisits):s.visits.filter(v=>v.participantType==='EXTERNAL').length},
 unknown:{label:'Unclassified Participants',unit:'count',datasets:AE,note:'Confirmed attendance visits with neither an internal nor an external participant type.',detail:'visits',value:s=>s.dataset==='activity'?sum(s.sessions,x=>x.attendance-x.internalVisits-x.externalVisits):s.visits.filter(v=>!['INTERNAL','EXTERNAL'].includes(v.participantType)).length},
 identities:{label:'Distinct Participant Identities',unit:'count',datasets:EMP,note:'Distinct participant identity keys. Name-only records are session/record scoped, not verified unique people across sessions.',detail:'visits',value:s=>trainedKeys(s).size},
 duration:{label:'Known Delivered Hours',unit:'hours',datasets:ACT,note:'Sum of known duration of completed sessions; unknown durations are excluded and flagged.',detail:'sessions',value:s=>sum(s.sessions,x=>x.durationHours??0)},
 hours:{label:'Known Participant-hours',unit:'hours',datasets:AE,note:'Known session duration multiplied by confirmed internal attendance with valid employee IDs. Teaching is not credited to attendance targets.',detail:'visits',value:s=>s.dataset==='activity'?sum(s.sessions,x=>x.participantHours):visitHours(s)},
 teaching:{label:'Credited Teaching Hours',unit:'hours',datasets:['activity','resources'],note:'Full known session duration credited to every assigned resource person. Internal and external contributions are shown separately when grouped by resource type.',detail:'teaching',value:knownTeaching},
 internalTeaching:{label:'Internal Credited Teaching Hours',unit:'hours',datasets:['activity','resources'],note:'Full known duration credited to each assigned internal resource person.',detail:'teaching',value:s=>sum(s.teaching.filter(t=>!t.resource.external),t=>t.session.durationHours??0)},
 externalTeaching:{label:'External Credited Teaching Hours',unit:'hours',datasets:['activity','resources'],note:'Full known duration credited to each assigned external recorded resource person.',detail:'teaching',value:s=>sum(s.teaching.filter(t=>t.resource.external),t=>t.session.durationHours??0)},
 engagements:{label:'Teaching Engagements',unit:'count',datasets:['activity','resources'],note:'One assignment per resource person and completed CNE; multiple teachers in a session count separately.',detail:'teaching',value:s=>s.teaching.length},
 tests:{label:'Post-tests Completed',unit:'count',datasets:AE,note:'Confirmed attendance records with completed post-test status, independent of score validity.',detail:'tests',value:s=>s.dataset==='activity'?sum(s.sessions,x=>x.postTestCount):s.visits.filter(v=>v.postTestCompleted).length},
 scored:{label:'Valid Scored Post-tests',unit:'count',datasets:AE,note:'Completed submissions with validated scores.',detail:'scored',value:s=>s.dataset==='activity'?sum(s.sessions,x=>x.scoredPostTests):validScores(s).length},
 unscored:{label:'Completed Tests without Valid Score',unit:'count',datasets:AE,note:'Completed submissions minus valid scored submissions.',detail:'tests',value:s=>s.dataset==='activity'?sum(s.sessions,x=>x.postTestCount-x.scoredPostTests):s.visits.filter(v=>v.postTestCompleted&&v.score===null).length},
 average:{label:'Average Score (%)',unit:'percent',datasets:AE,note:'Arithmetic mean of valid submission percentages; unavailable when none are scored.',detail:'scored',value:s=>s.dataset==='activity'?avg(sum(s.sessions,x=>x.scoreSum),sum(s.sessions,x=>x.scoredPostTests)):avg(sum(validScores(s),v=>v.score!),validScores(s).length)},
 weighted:{label:'Weighted Score (%)',unit:'percent',datasets:AE,note:'100 × total validated earned marks divided by total validated possible marks; unavailable without valid marks.',detail:'weighted',value:s=>s.dataset==='activity'?avg(100*sum(s.sessions,x=>x.weightedEarned),sum(s.sessions,x=>x.weightedPossible)):avg(100*sum(s.visits,v=>v.earned??0),sum(s.visits,v=>v.possible??0))},
 completion:{label:'Post-test Completion Rate (%)',unit:'percent',datasets:AE,note:'100 × completed tests for applicable sessions divided by confirmed attendance at sessions with a verified applicable question set. Image file accessibility is not verified.',detail:'applicable',value:s=>s.dataset==='activity'?avg(100*sum(s.sessions,x=>x.applicableCompletions),sum(s.sessions,x=>x.applicablePostTest?x.attendance:0)):avg(100*applicableVisits(s).filter(v=>v.postTestCompleted).length,applicableVisits(s).length)},
 attendedAll:{label:'Attended All Selected CNEs',unit:'count',datasets:EMP,note:'Distinct matching participant identities that attended every selected completed CNE; unavailable with no selected sessions.',detail:'visits',value:s=>s.denominator?s.people.filter(p=>new Set(s.visits.filter(v=>v.identity===p.key).map(v=>v.sessionId)).size===s.denominator).length:null},
 eligible:{label:'Eligible Current Roster',unit:'count',datasets:EMP,note:'Valid current-roster employees, excluding known joining dates after the report end. Unknown joining dates are included and flagged. Not a historical staff census.',detail:'roster',value:s=>s.rosterReady?eligiblePeople(s).length:null},
 trained:{label:'Trained Eligible Employees',unit:'count',datasets:EMP,note:'Eligible current-roster employees with at least one matching confirmed attendance.',detail:'roster',value:s=>s.rosterReady?rosterTrained(s).length:null},
 zero:{label:'Zero Attendance',unit:'count',datasets:EMP,note:'Eligible current-roster employees without confirmed attendance at any matching CNE.',detail:'roster',value:s=>s.rosterReady?eligiblePeople(s).length-rosterTrained(s).length:null},
 coverage:{label:'Roster Coverage (%)',unit:'percent',datasets:EMP,note:'100 × trained eligible current-roster employees divided by the eligible current roster. Not historical compliance.',detail:'roster',value:s=>s.rosterReady?avg(100*rosterTrained(s).length,eligiblePeople(s).length):null},
 unknownJoining:{label:'Unknown Joining Dates',unit:'count',datasets:EMP,note:'Eligible current-roster employees without a verified joining date.',detail:'roster',value:s=>s.rosterReady?eligiblePeople(s).filter(p=>p.roster?.joiningUnknown).length:null},
 target:{label:'Target Status',unit:'text',datasets:EMP,note:'For a single internal employee: known participant-hours compared with the optional user-entered target. Unknown duration makes a below-target result uncertain.',detail:'none',value:(s,t)=>singlePerson(s)?targetState(s,singlePerson(s)!,t):null},
 targetAchieved:{label:'Target Achieved (Employees)',unit:'count',datasets:EMP,note:'Eligible current-roster employees with known participant-hours at or above the optional target. Requires inclusion of zero-attendance roster.',detail:'roster',value:(s,t)=>t===null||!s.rosterReady?null:eligiblePeople(s).filter(p=>targetState(s,p,t)==='Achieved').length},
 targetBelow:{label:'Below Target (Employees)',unit:'count',datasets:EMP,note:'Eligible current-roster employees with complete known duration and hours below the user-entered target.',detail:'roster',value:(s,t)=>t===null||!s.rosterReady?null:eligiblePeople(s).filter(p=>targetState(s,p,t)==='Below target').length},
 targetUnknown:{label:'Uncertain Target (Employees)',unit:'count',datasets:EMP,note:'Eligible current-roster employees below the known target with missing contributing session duration.',detail:'roster',value:(s,t)=>t===null||!s.rosterReady?null:eligiblePeople(s).filter(p=>targetState(s,p,t)==='Unknown').length},
 selected:{label:'Selected CNEs',unit:'count',datasets:EMP,note:'Number of completed CNEs in the selected session context, whether attended or not.',detail:'eligible',value:s=>s.denominator},
 attendedPct:{label:'Selected CNE Attendance (%)',unit:'percent',datasets:EMP,note:'For an individual participant: 100 × distinct attended sessions divided by selected completed sessions. Not mandatory training compliance.',detail:'eligible',value:s=>s.people.length===1?avg(100*countSessions(s),s.denominator):null},
 first:{label:'First Attendance',unit:'text',datasets:EMP,note:'Earliest matching confirmed attended session date.',detail:'none',value:s=>s.sessions.filter(x=>s.visits.some(v=>v.sessionId===x.id)).map(x=>x.day).sort()[0]??null},
 last:{label:'Last Attendance',unit:'text',datasets:EMP,note:'Latest matching confirmed attended session date.',detail:'none',value:s=>s.sessions.filter(x=>s.visits.some(v=>v.sessionId===x.id)).map(x=>x.day).sort().at(-1)??null},
 missingDuration:{label:'Missing Durations',unit:'count',datasets:ALL,note:'Distinct contributing completed sessions without known duration; hours may be incomplete.',detail:'sessions',value:s=>s.sessions.filter(x=>x.durationHours===null&&(s.dataset==='activity'||s.visits.some(v=>v.sessionId===x.id)||s.teaching.some(t=>t.session.id===x.id))).length}
};
export interface ExplorerConfig { dataset:ExplorerDataset; primary:ExplorerDimension; secondary?:ExplorerDimension; includeZero:boolean; participantType:string|string[]|null; employeeSearch:string; minAttendance:string; maxAttendance:string; minHours:string; maxHours:string; target:number|null; targetFilter:string; source:string|string[]|null; }
export function explorerSessionValue(s:CNEReportSnapshotSession,d:ExplorerDimension):string {return d==='month'?s.day.slice(0,7):d==='year'?s.day.slice(0,4):d==='session'?`${s.day} · ${s.topic} (${s.id})`:sessionDimensions.includes(d)?String(s[d as 'type'|'category'|'area'|'topic'|'mode'|'module']):'';}
export function explorerSessionValues(s:CNEReportSnapshotSession,d:ExplorerDimension):string[]{return d==='module'&&s.moduleAssigned?kayakalpNames(s.module):[explorerSessionValue(s,d)];}
export function buildExplorer(data:CNEAnalytics,reg:CNEAnalyticsRegister|null,master:KayakalpModule[]|null,c:ExplorerConfig):{rows:ExplorerRow[];total:ExplorerScope;overflow?:boolean} {
 const sessions=(data.sessions as CNEReportSnapshotSession[]).filter(s=>s.status==='Completed');
 const map=new Map(sessions.map(s=>[s.id,s]));
 const roster=new Map((reg?.employeeRows??[]).map(e=>[e.employeeId,e]));
 let visits=(reg?decodeReportAttendance(reg)??[]:[]).filter(v=>map.has(v.sessionId));
 const peopleMap=new Map<string,ExplorerPerson>();
 for(const v of visits){const e=internal(v)?roster.get(v.employeeId):undefined;peopleMap.set(v.identity,{key:v.identity,name:e?.name||v.name,employeeId:v.employeeId,type:v.participantType,roster:e});}
 if(c.includeZero&&reg?.coverage.available)for(const e of roster.values())if(e.inCoverage&&!peopleMap.has('I:'+e.employeeId))peopleMap.set('I:'+e.employeeId,{key:'I:'+e.employeeId,name:e.name,employeeId:e.employeeId,type:'INTERNAL',roster:e});
 let people=[...peopleMap.values()];
 if(c.dataset==='employees'){
   const matches=(selection:string|string[]|null,value:string)=>Array.isArray(selection)?selection.includes(value):!selection||selection===value;
   visits=visits.filter(v=>matches(c.source,v.source));
   const byPerson=new Map<string,CNEReportAttendance[]>();for(const v of visits){let a=byPerson.get(v.identity);if(!a)byPerson.set(v.identity,a=[]);a.push(v);}
   people=people.filter(p=>{const v=byPerson.get(p.key)??[],n=new Set(v.map(x=>x.sessionId)).size,h=sum(v.filter(internal),x=>map.get(x.sessionId)?.durationHours??0);const unknown=v.some(x=>map.get(x.sessionId)?.durationHours===null);return (n>0||c.includeZero&&p.roster?.inCoverage)&&matches(c.participantType,p.type)&&(!c.employeeSearch||`${p.name} ${p.employeeId}`.toLowerCase().includes(c.employeeSearch.toLowerCase()))&&(!c.minAttendance||n>=Number(c.minAttendance))&&(!c.maxAttendance||n<=Number(c.maxAttendance))&&(!c.minHours||h>=Number(c.minHours))&&(!c.maxHours||h<=Number(c.maxHours))&&(!c.targetFilter||c.target!==null&&p.type==='INTERNAL'&&!!p.employeeId&&(h>=c.target?'Achieved':unknown?'Unknown':'Below target')===c.targetFilter);});
   const ids=new Set(people.map(p=>p.key));visits=visits.filter(v=>ids.has(v.identity));
 }
 const teaching:ExplorerTeaching[]=data.resourceHours.flatMap(r=>r.sessionIds.flatMap(id=>{const session=map.get(id);return session?[{key:(r.external?'E:'+r.name.toLowerCase():'I:'+r.employeeId),resource:r,session}]:[];}));
 const base:ExplorerScope={sessions,visits,people,teaching,denominator:sessions.length,detailsReady:hasReportAttendance(reg),rosterReady:!!reg?.coverage.available&&c.includeZero,rosterLoaded:!!reg?.coverage.available,dataset:c.dataset};
 const dimensions=[c.primary,...(c.secondary&&c.secondary!==c.primary?[c.secondary]:[])];
 const dimsSession=dimensions.filter(d=>sessionDimensions.includes(d));
 const dimsPerson=dimensions.filter(d=>!sessionDimensions.includes(d));
 // Partition sessions first, then people/teaching. This avoids participant × teacher fan-out.
 const partitions=new Map<string,{labels:string[];sessions:CNEReportSnapshotSession[]}>();
 function part(labels:string[]){const key=JSON.stringify(labels);let p=partitions.get(key);if(!p)partitions.set(key,p={labels,sessions:[]});return p;}
 if(!dimsSession.length)part([]).sessions.push(...sessions);
 else for(const s of sessions){if(dimsSession.includes('module')&&!s.moduleAssigned)continue;let labels:string[][]=[[]];for(const d of dimsSession)labels=labels.flatMap(a=>explorerSessionValues(s,d).map(v=>[...a,v]));for(const l of labels)part(l).sessions.push(s);}
 if(c.dataset==='activity'&&dimsSession.length===1){const dim=dimsSession[0];if(dim==='module'){const active=(master??[]).filter(x=>x.status==='ACTIVE').sort((a,b)=>a.displayOrder-b.displayOrder||a.name.localeCompare(b.name));const ordered=new Map<string,{labels:string[];sessions:CNEReportSnapshotSession[]}>();for(const m of active){const p=part([m.name]);ordered.set(JSON.stringify([m.name]),p);}for(const [k,p] of partitions)ordered.set(k,p);partitions.clear();for(const [k,p] of ordered)partitions.set(k,p);}
 if(dim==='type')for(const x of data.types)part([x.name]);if(dim==='category')for(const x of data.categories)part([x.name]);if(dim==='month')for(const x of data.months)part([x.month]);if(dim==='year')for(const x of data.months)part([x.month.slice(0,4)]);}
 const rows:ExplorerRow[]=[];
 if(c.dataset==='employees'&&dimsPerson.includes('employee')&&c.includeZero&&partitions.size*Math.max(1,people.length)>20000)return {rows:[],total:base,overflow:true};
 // Chronological ordering uses raw ISO keys, not presentation labels. Keep non-time group encounter order.
 const temporal=(d:ExplorerDimension)=>d==='month'||d==='year';
 const ranks=dimsSession.map((_,i)=>new Map([...new Set([...partitions.values()].map(p=>p.labels[i]))].map((v,n)=>[v,n])));
 const orderedPartitions=dimsSession.some(temporal)?[...partitions.values()].sort((a,b)=>{for(let i=0;i<dimsSession.length;i++){const cmp=temporal(dimsSession[i])?a.labels[i].localeCompare(b.labels[i]):(ranks[i].get(a.labels[i])??0)-(ranks[i].get(b.labels[i])??0);if(cmp)return cmp;}return 0;}):[...partitions.values()];
 for(const p of orderedPartitions){
   const ids=new Set(p.sessions.map(s=>s.id));const pv=visits.filter(v=>ids.has(v.sessionId)),pt=teaching.filter(t=>ids.has(t.session.id));
   const present=new Set(pv.map(v=>v.identity));const pp=c.dataset==='employees'?people.filter(person=>present.has(person.key)||c.includeZero&&person.roster?.inCoverage):people.filter(person=>present.has(person.key));
   const make=(personLabels:string[],scope:ExplorerScope)=>{const labels=dimensions.map(d=>sessionDimensions.includes(d)?p.labels[dimsSession.indexOf(d)]:personLabels[dimsPerson.indexOf(d)]);rows.push({key:JSON.stringify(labels),labels,scope});};
   const scoped={...base,sessions:p.sessions,visits:pv,people:pp,teaching:pt,denominator:p.sessions.length};
   if(!dimsPerson.length){make([],scoped);continue;}
   if(c.dataset==='employees'){
      const byPerson=new Map<string,CNEReportAttendance[]>();for(const v of pv){let a=byPerson.get(v.identity);if(!a)byPerson.set(v.identity,a=[]);a.push(v);}
      const grouped=new Map<string,{labels:string[];people:ExplorerPerson[]}>();
      for(const person of pp){const labels=dimsPerson.map(d=>d==='employee'?`${person.name}${person.employeeId?' ('+person.employeeId+(person.type==='INTERNAL'?'':', '+person.type)+')':` (${person.key})`}`:d==='designation'?(person.roster?.designation||'Unknown designation'):d==='participantType'?person.type:String(new Set((byPerson.get(person.key)??[]).map(v=>v.sessionId)).size));const key=JSON.stringify([labels,dimsPerson.includes('employee')?person.key:'']);let g=grouped.get(key);if(!g)grouped.set(key,g={labels,people:[]});g.people.push(person);}
      for(const g of grouped.values())make(g.labels,{...scoped,people:g.people,visits:g.people.flatMap(person=>byPerson.get(person.key)??[]),teaching:[]});
   } else if(c.dataset==='resources'){
      const grouped=new Map<string,{labels:string[];teaching:ExplorerTeaching[]}>();for(const t of pt){const labels=dimsPerson.map(d=>d==='resource'?`${t.resource.name}${t.resource.external?' (external)':` (${t.resource.employeeId})`}`:t.resource.external?'External':'Internal');const key=JSON.stringify([labels,dimsPerson.includes('resource')?t.key:'']);let g=grouped.get(key);if(!g)grouped.set(key,g={labels,teaching:[]});g.teaching.push(t);}for(const g of grouped.values())make(g.labels,{...scoped,teaching:g.teaching,visits:[],people:[]});
   }
 }
 return rows.length>20000?{rows:[],total:base,overflow:true}:{rows,total:mergeExplorerScopes(rows.map(r=>r.scope),base)};
}
export function mergeExplorerScopes(scopes:ExplorerScope[],base:ExplorerScope):ExplorerScope {
 // Stream into maps rather than materializing repeated session/roster arrays.
 const sessions=new Map<string,CNEReportSnapshotSession>(),visits=new Map<string,CNEReportAttendance>(),people=new Map<string,ExplorerPerson>(),teaching=new Map<string,ExplorerTeaching>();
 for(const scope of scopes){for(const v of scope.sessions)sessions.set(v.id,v);for(const v of scope.visits)visits.set(JSON.stringify([v.sessionId,v.identity]),v);for(const v of scope.people)people.set(v.key,v);for(const v of scope.teaching)teaching.set(JSON.stringify([v.key,v.session.id]),v);}
 return {...base,sessions:[...sessions.values()],visits:[...visits.values()],people:[...people.values()],teaching:[...teaching.values()],denominator:sessions.size};
}
export function explorerDetail(scope:ExplorerScope,id:string,title:string,target:number|null=null):ReportSection|null {
 const metric=explorerMetrics[id];if(!metric||metric.detail==='none')return null;
 const s=scope;const sessionMap=new Map(s.sessions.map(x=>[x.id,x]));const ids=new Set(s.dataset==='employees'?s.visits.map(v=>v.sessionId):s.dataset==='resources'?s.teaching.map(t=>t.session.id):s.sessions.map(x=>x.id));
 if(metric.detail==='sessions'||metric.detail==='eligible'){
   const records=s.sessions.filter(x=>(metric.detail==='eligible'||ids.has(x.id))&&(id!=='missingDuration'||x.durationHours===null));
   return {title,heads:['Date','CNE ID','Topic','CNE Type','Area','Duration (hrs)','Teaching mode','Module',...(id==='attendedPct'?['Attended']:[])],rows:records.map(x=>[x.day,x.id,x.topic,x.type,x.area,x.durationHours,x.mode,displayKayakalp(x.module),...(id==='attendedPct'?[ids.has(x.id)?'Yes':'No']:[])]),note:metric.note};
 }
 if(metric.detail==='teaching')return {title,heads:['Resource person','Type','Date','CNE ID','Topic','Area','Credited hours'],rows:s.teaching.filter(t=>id==='internalTeaching'?!t.resource.external:id==='externalTeaching'?t.resource.external:true).map(t=>[t.resource.name,t.resource.external?'External':'Internal',t.session.day,t.session.id,t.session.topic,t.session.area,t.session.durationHours]),note:metric.note};
 if(!s.detailsReady)return null;
 if(metric.detail==='roster'){const keys=trainedKeys(s);let people=eligiblePeople(s);if(id==='trained')people=people.filter(p=>keys.has(p.key));if(id==='zero')people=people.filter(p=>!keys.has(p.key));if(id==='unknownJoining')people=people.filter(p=>p.roster?.joiningUnknown);if(id==='targetAchieved'||id==='targetBelow'||id==='targetUnknown')people=people.filter(p=>targetState(s,p,target)===(id==='targetAchieved'?'Achieved':id==='targetBelow'?'Below target':'Unknown'));return {title,heads:['Employee ID','Name','Joining date','Attended CNEs','Known participant-hours',...(target===null?[]:['Target status'])],rows:people.map(p=>[p.employeeId,p.name,p.roster?.joiningDay??null,new Set(s.visits.filter(v=>v.identity===p.key).map(v=>v.sessionId)).size,visitHours({...s,visits:s.visits.filter(v=>v.identity===p.key)}),...(target===null?[]:[targetState(s,p,target)])]),note:metric.note};}
 if(id==='attendedAll'){const g=new Map<string,{name:string;ids:Set<string>}>();for(const v of s.visits){let r=g.get(v.identity);if(!r)g.set(v.identity,r={name:v.name,ids:new Set()});r.ids.add(v.sessionId);}return {title,heads:['Participant','CNEs attended'],rows:[...g.values()].filter(r=>r.ids.size===s.denominator).map(r=>[r.name,r.ids.size]),note:metric.note};}
 if(id==='identities'){const g=new Map<string,{name:string;type:string;ids:Set<string>}>();for(const v of s.visits){let row=g.get(v.identity);if(!row)g.set(v.identity,row={name:v.name,type:v.participantType,ids:new Set()});row.ids.add(v.sessionId);}return {title,heads:['Participant','Type','CNEs attended'],rows:[...g.values()].map(x=>[x.name,x.type,x.ids.size]),note:metric.note};}
 if(metric.detail==='unique'){const g=new Map<string,{name:string;ids:Set<string>}>();for(const v of s.visits.filter(internal)){let row=g.get(v.employeeId);if(!row)g.set(v.employeeId,row={name:v.name,ids:new Set()});row.ids.add(v.sessionId);}return {title,heads:['Employee ID','Name','CNEs attended'],rows:[...g].map(([key,x])=>[key,x.name,x.ids.size]),note:metric.note};}
 let v=s.visits;
 if(id==='internal')v=v.filter(x=>x.participantType==='INTERNAL');if(id==='external')v=v.filter(x=>x.participantType==='EXTERNAL');if(id==='unknown')v=v.filter(x=>!['INTERNAL','EXTERNAL'].includes(x.participantType));if(id==='unscored')v=v.filter(x=>x.postTestCompleted&&x.score===null);if(id==='hours')v=v.filter(internal);
 if(metric.detail==='tests')v=v.filter(x=>x.postTestCompleted);if(metric.detail==='scored')v=v.filter(x=>x.score!==null);if(metric.detail==='weighted')v=v.filter(x=>x.possible!==null);if(metric.detail==='applicable')v=applicableVisits(s);
 return {title,heads:['Employee ID','Participant','Type','Date','CNE ID','Topic','Area','Duration (hrs)','Source','Test completed','Score %','Earned','Possible'],rows:v.map(x=>{const t=sessionMap.get(x.sessionId)!;return [x.employeeId,x.name,x.participantType,t.day,t.id,t.topic,t.area,t.durationHours,x.source,x.postTestCompleted?'Yes':'No',x.score,x.earned,x.possible];}),note:metric.note};
}

// Chart operations use report scopes, not sums of already-aggregated non-additive values.
export type ChartLevel=ExplorerDimension|'quarter'|'day';
export function chartLevelValue(s:CNEReportSnapshotSession,level:ChartLevel):string {
 return level==='quarter'?`${s.day.slice(0,4)} Q${Math.ceil(Number(s.day.slice(5,7))/3)}`:level==='day'?s.day:explorerSessionValue(s,level);
}
export function chartPartition(scope:ExplorerScope,level:ChartLevel):ExplorerRow[] {
 const groups=new Map<string,CNEReportSnapshotSession[]>();
 for(const s of scope.sessions){if(level==='module'&&!s.moduleAssigned)continue;for(const key of level==='module'?kayakalpNames(s.module):[chartLevelValue(s,level)]){if(!key)continue;const g=groups.get(key)??[];g.push(s);groups.set(key,g);}}
 return [...groups].sort(([a],[b])=>a.localeCompare(b)).map(([label,sessions])=>{const ids=new Set(sessions.map(s=>s.id)),visits=scope.visits.filter(v=>ids.has(v.sessionId)),present=new Set(visits.map(v=>v.identity));return {key:JSON.stringify([level,label]),labels:[label],scope:{...scope,sessions,visits,people:scope.people.filter(p=>present.has(p.key)||scope.rosterReady&&p.roster?.inCoverage),teaching:scope.teaching.filter(t=>ids.has(t.session.id)),denominator:sessions.length}};});
}
export function chartHistogram<T>(rows:T[],value:(row:T)=>number|null,width?:number):{label:string;rows:T[];low:number;high:number}[] {
 const valid=rows.flatMap(r=>{const v=value(r);return v!==null&&Number.isFinite(v)?[{r,v}]:[]});if(!valid.length)return [];
 const min=Math.min(...valid.map(x=>x.v)),max=Math.max(...valid.map(x=>x.v));const span=max-min;let step=width&&Number.isFinite(width)&&width>0?width:Math.max(span/Math.min(20,Math.ceil(Math.sqrt(valid.length))),1e-9);if(!span&&!width)step=1; if(span/step>100)step=span/100;
 const start=Math.floor(min/step)*step;const count=Math.min(102,Math.max(1,Math.floor((max-start)/step+1e-9)+1));
 const fmt=(x:number)=>{let clean=Number(x.toPrecision(12));if(Math.abs(clean-x)>Math.abs(step)*1e-7)clean=x;return (Object.is(clean,-0)?0:clean).toString();};const bins=Array.from({length:count},(_,i)=>({low:start+i*step,high:start+(i+1)*step,label:`${fmt(start+i*step)} – <${fmt(start+(i+1)*step)}`,rows:[] as T[]}));
 for(const x of valid)bins[Math.min(count-1,Math.max(0,Math.floor((x.v-start)/step+1e-9)))].rows.push(x.r);return bins;
}
