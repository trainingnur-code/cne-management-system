import type { ApiResponse, CNEAnalytics, CNEAnalyticsRegister, CNEReportPeriod } from '../types';

type LogicalReport = CNEAnalytics | CNEAnalyticsRegister;
type ReportRequest = CNEReportPeriod & {includeEmployees:boolean;fresh?:boolean;reportWireVersion?:number;reportTransferToken?:string;reportTransferIndex?:number};
type WireObject = Record<string, any>;
const MAX_WIRE = 4_000_000;
const PAGE_LENGTH = 440_000;
const fail = (): never => { throw new Error('Invalid or incomplete report data. Refresh and retry.'); };
const object = (v:unknown): v is WireObject => !!v && typeof v==='object' && !Array.isArray(v);
const str = (v:unknown):v is string => typeof v==='string';
const num = (v:unknown):v is number => typeof v==='number'&&Number.isFinite(v);
const nullableNum = (v:unknown) => v===null||num(v);
const bool = (v:unknown) => typeof v==='boolean';
const date = (v:unknown) => str(v)&&/^\d{4}-\d{2}-\d{2}$/.test(v);
const revision = (v:unknown) => str(v)&&/^[a-f0-9]{64}$/.test(v);
const fields = (v:unknown, keys:string[], check:(x:unknown)=>boolean) => object(v)&&keys.every(k=>check(v[k]));
const list = (v:unknown, check:(x:any)=>boolean):boolean => Array.isArray(v)&&v.every(check);
const safeKey = (v:unknown):v is string => str(v)&&!['__proto__','constructor','prototype'].includes(v);

/** Decode the versioned positional wire format, never evaluate data as code. */
export function unpackReportV2(packed:unknown):unknown {
  if(!object(packed)||!Array.isArray(packed.strings)||!packed.strings.every(str)||!Array.isArray(packed.shapes)||!packed.shapes.every((s:unknown)=>Array.isArray(s)&&s.every(safeKey)&&new Set(s).size===s.length))return fail();
  const {strings,shapes}=packed;
  let nodes=0;
  function decode(v:unknown,depth:number):unknown {
    if(++nodes>4_000_000||depth>40)return fail();
    if(v===null||bool(v))return v;
    if(num(v)){if(v>=0)return v;const i=-1-v;if(!Number.isSafeInteger(i)||!str(strings[i]))return fail();return strings[i];}
    if(!Array.isArray(v)||!Number.isInteger(v[0]))return fail();
    if(v[0]===-1)return v.slice(1).map(x=>decode(x,depth+1));
    if(v[0]===-2&&v.length===2&&num(v[1])&&v[1]<0)return v[1];
    const keys=shapes[v[0]];if(!Array.isArray(keys)||keys.length!==v.length-1)return fail();
    const out:WireObject={};keys.forEach((k:string,i:number)=>{out[k]=decode(v[i+1],depth+1);});return out;
  }
  return decode(packed.root,0);
}
function checkGroup(g:unknown):boolean{return fields(g,['name'],str)&&fields(g,['completed','attendance','deliveredHours','participantHours','postTestCount','scoredPostTests','postTestEligibleAttendance','applicableCompletions'],num)&&fields(g,['avgPostTestPercent'],nullableNum);}
function matchesRequest(v:unknown,params:ReportRequest,expectedRevision:unknown):boolean {
  if(!object(v)||v.snapshotVersion!==1||v.snapshotRevision!==expectedRevision||!revision(v.snapshotRevision)||!object(v.period)||!date(v.period.fromDate)||!date(v.period.toDate))return false;
  return ['fromDate','toDate','search','cneType','area','mode'].every(k=>(v.period[k]||'')===((params as unknown as WireObject)[k]||''));
}
function validateLogical(v:unknown,params:ReportRequest,wire:WireObject):v is LogicalReport {
  if(!object(v)||!matchesRequest(v,params,wire.snapshotRevision)||!Array.isArray(wire.recordCounts)||wire.recordCounts.length!==2||!wire.recordCounts.every((x:unknown)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0))return false;
  if(params.includeEmployees){
    if(!Array.isArray(v.employeeRows)||!Array.isArray(v.attendancePacked)||v.employeeRows.length!==wire.recordCounts[0]||v.attendancePacked.length!==wire.recordCounts[1])return false;
    return fields(v.coverage,['available','postingAvailable'],bool)&&fields(v.coverage,['eligible','trained','zeroAttendance','unknownJoining','missingFromRoster','joinedLater'],num)&&
      list(v.postings,p=>fields(p,['name'],str)&&fields(p,['eligible','trained','attendance','participantHours'],num))&&
      list(v.employeeRows,e=>fields(e,['employeeId','name'],str)&&fields(e,['participantHours','cnesAttended','postTestCount','scoredPostTests','unknownDurationCount'],num)&&fields(e,['averageScore'],nullableNum)&&list(e.visits,x=>fields(x,['id'],str)&&fields(x,['postTestCompleted'],bool)&&fields(x,['score'],nullableNum)))&&
      list(v.attendancePacked,a=>Array.isArray(a)&&a.length===10&&a.slice(0,6).every(str)&&(a[6]===0||a[6]===1)&&a.slice(7).every(nullableNum));
  }
  if(!Array.isArray(v.sessions)||!Array.isArray(v.resourceHours)||v.sessions.length!==wire.recordCounts[0]||v.resourceHours.length!==wire.recordCounts[1]||v.kpis?.total!==v.sessions.length)return false;
  return fields(v.kpis,['total','completed','scheduled','canceled','overdueScheduled','deliveredHours','participantHours','resourceHours','attendanceVisits','internalVisits','externalVisits','unknownVisits','uniqueParticipants','postTestCount','scoredPostTests','activeAreas','postTestEligibleAttendance','applicableCompletions'],num)&&fields(v.kpis,['averagePostTestPercent','weightedPostTestPercent','postTestCompletionRate'],nullableNum)&&
    list(v.status,s=>fields(s,['name'],str)&&fields(s,['value'],num))&&list(v.months,m=>fields(m,['month'],str)&&fields(m,['Scheduled','Completed','Canceled','attendance','participantHours','deliveredHours','postTestCount'],num))&&
    ['areas','topics','modes','types','categories','modules'].every(k=>list(v[k],checkGroup))&&
    list(v.sessions,s=>fields(s,['id','topic','area','type','status','mode','category','module','searchText'],str)&&date(s.day)&&fields(s,['durationHours','avgPostTestPercent'],nullableNum)&&fields(s,['attendance','internalVisits','externalVisits','participantHours','postTestCount','scoredPostTests','scoreSum','weightedEarned','weightedPossible','applicableCompletions'],num)&&fields(s,['moduleAssigned','applicablePostTest'],bool)&&list(s.internalKeys,k=>Number.isSafeInteger(k)&&k>=0&&k<v.employeeTotal)&&object(s.reportQuality)&&Object.values(s.reportQuality).every(num))&&
    list(v.resourceHours,r=>fields(r,['employeeId','name'],str)&&fields(r,['external'],bool)&&fields(r,['resourceHours','sessions','unknownDurationCount'],num)&&list(r.sessionIds,str))&&
    object(v.quality)&&Object.values(v.quality).every(num)&&object(v.options)&&['types','areas','modes'].every(k=>list(v.options[k],str))&&num(v.employeeTotal)&&Array.isArray(v.employeeRows)&&v.employeeRows.length===0;
}
function restoreWireModel(v:unknown,wire:WireObject,includeEmployees:boolean):unknown {
  if(!object(v)||!bool(wire.derivedVisits)||!bool(wire.searchSuffix)||!bool(wire.compactAttendance)||wire.derivedVisits&&!includeEmployees||wire.searchSuffix&&includeEmployees||wire.compactAttendance!==includeEmployees)return fail();
  if(wire.compactAttendance){
    const packed=v.attendancePacked;if(!object(packed)||!Array.isArray(packed.people)||packed.people.length%4||!packed.people.every(str)||!Array.isArray(packed.visits)||packed.visits.length%7)return fail();
    const a=packed.visits,rows:unknown[][]=[];
    for(let i=0;i<a.length;i+=7){const person=a[i+1],p=person*4;if(!Number.isSafeInteger(person)||p<0||p+3>=packed.people.length||!str(a[i])||!str(a[i+2])||(a[i+3]!==0&&a[i+3]!==1)||!a.slice(i+4,i+7).every(nullableNum))return fail();rows.push([a[i],packed.people[p],packed.people[p+1],packed.people[p+2],packed.people[p+3],a[i+2],a[i+3],a[i+4],a[i+5],a[i+6]]);}
    v.attendancePacked=rows;
  }
  if(wire.derivedVisits){
    if(!Array.isArray(v.attendancePacked)||!Array.isArray(v.employeeRows))return fail();
    const byEmployee=new Map<string,Array<{id:string;postTestCompleted:boolean;score:number|null}>>();
    for(const a of v.attendancePacked){if(!Array.isArray(a)||a.length!==10||!a.slice(0,6).every(str)||(a[6]!==0&&a[6]!==1)||!a.slice(7).every(nullableNum))return fail();if(a[4]==='INTERNAL'&&a[2]){let visits=byEmployee.get(a[2]);if(!visits){visits=[];byEmployee.set(a[2],visits);}visits.push({id:a[0],postTestCompleted:a[6]===1,score:a[7]});}}
    for(const e of v.employeeRows){if(!object(e)||!str(e.employeeId)||e.visits!==undefined)return fail();e.visits=byEmployee.get(e.employeeId)||[];}
  }
  if(wire.searchSuffix){if(!Array.isArray(v.sessions))return fail();for(const s of v.sessions){if(!fields(s,['id','topic','area','mode','type','module','searchText'],str))return fail();s.searchText=[s.id,s.topic,s.area,s.mode,s.type,s.module].join(' ').toLowerCase()+' '+s.searchText;}}
  return v;
}
const decoded=new WeakMap<object,{logical:LogicalReport;includeEmployees:boolean}>();
/** Keep the legacy logical model unchanged; V2 is a transport schema, not a second calculation engine. */
export function decodeReportResponse(response:ApiResponse<unknown>,params:ReportRequest):ApiResponse<LogicalReport>{
  if(!response.success)return response as ApiResponse<LogicalReport>;
  const data=response.data;
  if(!object(data))return invalid();
  if(data.snapshotVersion!==2){
    // Legacy deployed backend remains usable until the coordinated ZIP 23 deployment.
    if(data.reportPacked!==undefined||data.reportTransfer!==undefined||(data.snapshotVersion!==undefined&&data.snapshotVersion!==1))return invalid();
    return response as ApiResponse<LogicalReport>;
  }
  try{let cached=decoded.get(data);if(!cached){const v=restoreWireModel(unpackReportV2(data.reportPacked),data,params.includeEmployees);if(!validateLogical(v,params,data))return invalid();cached={logical:v,includeEmployees:params.includeEmployees};decoded.set(data,cached);}else if(cached.includeEmployees!==params.includeEmployees||!matchesRequest(cached.logical,params,data.snapshotRevision))return invalid();
    const logical=cached.logical;
    // The timestamp belongs to the completed retrieval, not each cache hit.
    if(str(data.retrievedAt)&&!params.includeEmployees)(logical as CNEAnalytics).retrievedAt=data.retrievedAt;
    return {...response,data:logical};
  }catch{return invalid();}
}
function invalid():ApiResponse<never>{return {success:false,errorCode:'REPORT_INVALID_TRANSPORT',message:'Invalid or incomplete report data. Refresh and retry; no partial results were loaded.'};}
function transferValid(p:unknown):p is WireObject{return object(p)&&str(p.token)&&/^[0-9a-f-]{36}$/i.test(p.token)&&Number.isInteger(p.index)&&Number.isInteger(p.pages)&&p.pages>=2&&p.pages<=Math.ceil(MAX_WIRE/PAGE_LENGTH)&&Number.isInteger(p.length)&&p.length>950_000&&p.length<=MAX_WIRE&&p.pages===Math.ceil(p.length/PAGE_LENGTH)&&p.index>=0&&p.index<p.pages&&str(p.chunk)&&p.chunk.length===Math.min(PAGE_LENGTH,p.length-p.index*PAGE_LENGTH);}
/** Fetch only cache-backed continuations. Never combine independently computed date windows. */
export async function retrieveReportWire(params:ReportRequest,execute:(p:ReportRequest)=>Promise<ApiResponse<unknown>>,sameSession:()=>boolean):Promise<ApiResponse<unknown>>{
  const request={...params,reportWireVersion:2};
  const first=await execute(request);if(!sameSession())return invalid();if(!first.success)return first;
  let response=first;
  if(object(first.data)&&first.data.reportTransfer!==undefined){
    const initial=first.data.reportTransfer;if(!transferValid(initial)||initial.index!==0)return invalid();
    const chunks=[initial.chunk];
    for(let index=1;index<initial.pages;index++){
      if(!sameSession())return invalid();
      const next=await execute({...request,fresh:false,reportTransferToken:initial.token,reportTransferIndex:index});
      if(!sameSession())return invalid();if(!next.success)return next;
      const page=object(next.data)?next.data.reportTransfer:null;
      if(!transferValid(page)||page.index!==index||page.token!==initial.token||page.length!==initial.length||page.pages!==initial.pages)return invalid();
      chunks.push(page.chunk);
    }
    try{const body=chunks.join('');if(body.length!==initial.length)return invalid();const data=JSON.parse(body);if(!object(data)||data.snapshotVersion!==2)return invalid();response={success:true,data};}catch{return invalid();}
  }
  if(object(response.data))response.data.retrievedAt=new Date().toISOString();
  const checked=decodeReportResponse(response,params);return checked.success?response:checked;
}
