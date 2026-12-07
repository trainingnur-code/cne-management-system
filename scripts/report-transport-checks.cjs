// Permanent ZIP 23 regression/scale tests. Real GAS handler and browser decoder;
// synthetic rows, instrumented cache and read helpers, never live Google Sheets.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {createHash,randomUUID}=require('node:crypto');
const {performance}=require('node:perf_hooks');
const ts=require('typescript');
const {readAppsScriptSource}=require('./apps-script-source.cjs');
const plain=v=>JSON.parse(JSON.stringify(v));
const eq=(a,b)=>assert.deepEqual(plain(a),plain(b));
const period={fromDate:'2026-01-01',toDate:'2026-12-31',search:'',cneType:'',area:'',mode:''};
const admin={employeeId:'ADMIN',role:'ADMIN',passwordVersion:1};
function loadTs(root,file){const module={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:module.exports,module,Date,require(name){if(name==='./kayakalp')return loadTs(root,'src/services/kayakalp.ts');throw Error(name);}});return module.exports;}
function fixture(source,n,visits,employees,multi=false){
  const ctx=vm.createContext({Date,console:{log(){},warn(){},error(){}},Logger:{log(){}}});vm.runInContext(source,ctx);
  const sh=Array.from(ctx.CNE_SHEET_HEADERS.CNE_Schedule),ph=Array.from(ctx.CNE_SHEET_HEADERS.CNE_Participants),make=(headers,record)=>headers.map(k=>record[k]??'');
  const names={},officers={},display=[['Employee ID','Designation']];
  for(let i=0;i<employees;i++){const id='EMP'+String(i).padStart(6,'0'),name=`Nursing Officer ${i} ${i%7===0?'कुमार 👩🏽‍⚕️':'Sharma'}`;names[id]=name;officers[id]={name,doj:'2020-01-01',designation:'Nursing Officer'};display.push([id,'Nursing Officer']);}
  const ids=Object.keys(names),schedule=[],people=[],unique=new Set();let internal=0,external=0,post=0,scored=0,eligible=0,applicable=0,duplicates=0;
  for(let i=0;i<n;i++){
    const cid=`CNE-2026-${String(i+1).padStart(7,'0')}`,day=new Date(Date.UTC(2026,0,1+i%365)).toISOString().slice(0,10);
    schedule.push(make(sh,{CNE_ID:cid,From_Date:day,Topic:`Clinical training module ${i}: infection prevention, nursing safety and patient care practice`,Area:`Ward ${i%48}`,Duration:'02:00:00',Mode_of_Teaching:i%3?'Lecture':'Demonstration',Status:'Completed',Internal_Resource_Person_IDs:ids[i%employees]+';'+ids[(i+1)%employees],External_Resource_Persons:`Guest educator ${i%70}`,CNE_Type:['WARD_LEVEL','UNSCHEDULED_WARD_LEVEL','CENTRAL','DEPARTMENTAL'][i%4],Kayakalp_Module:multi&&i%4===2?JSON.stringify([`Module ${i%15}`,"Shared module A","Shared module B"]):`Module ${i%15}`}));
    const count=Math.floor(visits/n)+(i<visits%n?1:0);
    for(let j=0;j<count;j++){
      const guest=j%11===10,eid=guest?'':ids[(i*37+j)%employees],complete=j%3===0,valid=complete&&j%7!==0;
      const row=make(ph,{Participant_ID:`P${i}_${j}`,CNE_ID:cid,Employee_ID:eid,Participant_Name:guest?`External trainee ${i}_${j}`:names[eid],Participant_Type:guest?'EXTERNAL':'INTERNAL',Attendance_Status:'ATTENDED',Attendance_Source:['QR','MANUAL','RETROSPECTIVE','POST_TEST'][j%4],Post_Test_Status:complete?'COMPLETED':'',Post_Test_Score:valid?4:'',Post_Test_Total:valid?5:'',Post_Test_Percentage:valid?80:complete?101:''});
      people.push(row);if(guest)external++;else{internal++;unique.add(eid);}if(complete)post++;if(valid)scored++;if(i%2===0){eligible++;if(complete)applicable++;}
      if(j===0&&i%20===0){people.push(row.slice());duplicates++;}
    }
    if(i%15===0)people.push(make(ph,{Participant_ID:`pending${i}`,CNE_ID:cid,Employee_ID:ids[i%employees],Participant_Name:'Registration only',Participant_Type:'INTERNAL',Attendance_Status:'PENDING',Attendance_Source:'MANUAL'}));
  }
  const reads={schedule:0,participants:0,roster:0,names:0,questions:0,sheet:0,headers:0},cacheStats={get:0,getAll:0,put:0,putAll:0},store=new Map();let clock=0;
  function put(k,v,ttl){assert(k.length<=250);assert(Buffer.byteLength(v,'utf8')<=100000);store.set(k,{value:v,expires:clock+ttl});}
  function get(k){const item=store.get(k);return item&&item.expires>clock?item.value:null;}
  const cache={get(k){cacheStats.get++;return get(k);},put(k,v,t){cacheStats.put++;put(k,v,t);},getAll(keys){cacheStats.getAll++;return Object.fromEntries(keys.flatMap(k=>get(k)===null?[]:[[k,get(k)]]));},putAll(values,t){cacheStats.putAll++;Object.entries(values).forEach(([k,v])=>put(k,v,t));},remove(k){store.delete(k);},removeAll(keys){keys.forEach(k=>store.delete(k));}};
  ctx.CacheService={getScriptCache:()=>cache};ctx.Utilities={getUuid:randomUUID,DigestAlgorithm:{SHA_256:'SHA_256'},computeDigest:(_,text)=>Array.from(createHash('sha256').update(text).digest())};
  ctx.getIndiaTodayString=()=> '2026-12-06';ctx.logPerf=()=>{};
  ctx.getSpreadsheet=()=>({getSheetByName:()=>{reads.sheet++;return {};}});ctx.getHeaderMap=()=>{reads.headers++;return Object.fromEntries(sh.map((h,i)=>[h.toLowerCase().replace(/[^a-z0-9]/g,''),i]));};
  ctx.readWardLevelOutcomeScheduleRows_=()=>{reads.schedule++;return schedule;};ctx.getOfficerNameMap=()=>{reads.names++;return names;};ctx.getExecutionRosterData=()=>{reads.roster++;return {byNormId:officers,displayData:display,colMap:{empCol:0}};};
  ctx.cneReportApplicableTests_=(_,selected)=>{reads.questions++;return Object.fromEntries(Object.keys(selected).filter((_,i)=>i%2===0).map(k=>[k,true]));};ctx.cneParticipantSheet_=()=>({});ctx.cneParticipantAllRows_=()=>{reads.participants++;return people;};
  return {ctx,reads,cacheStats,store,cache,advance:s=>{clock+=s;},expected:{internal,external,unique:unique.size,post,scored,eligible,applicable,duplicates},call:(p,user=admin)=>ctx.handleGetCNEAnalytics(p,user)};
}
// Reference calculation path: remove ONLY the response-size guard in the isolated VM.
// When supplied, baselineSource is the exact ZIP 22 assembled backend (independent comparison).
function withoutCeiling(source){return source.replace(/if\(JSON\.stringify\(response\)\.length>1000000\)/g,'if(false)');}
function makeCases(root,baselineSource){
  const source=readAppsScriptSource(root),reference=withoutCeiling(baselineSource||source),transport=loadTs(root,'src/services/reportTransport.ts'),local=loadTs(root,'src/services/reportSnapshot.ts');
  async function retrieve(f,includeEmployees,extra={},mutate){let calls=0,chars=0,largest=0,wireLength=0;const params={...period,includeEmployees,...extra};const started=performance.now();const response=await transport.retrieveReportWire(params,async p=>{calls++;const result=f.call(p);const size=JSON.stringify(result).length;chars+=size;largest=Math.max(largest,size);assert(size<1000000,'V2 response ceiling');if(mutate)mutate(p,result,calls);return plain(result);},()=>true);if(response.success)wireLength=JSON.stringify(response.data).length;const decoded=transport.decodeReportResponse(response,params);return {decoded,calls,chars,largest,wireLength,ms:Math.round(performance.now()-started)};}
  function clean(r){const copy=plain(r);delete copy.retrievedAt;return copy;}
  const cases=[];
  for(const [n,visits,employees] of [[100,2000,300],[500,8000,1000],[1618,17607,1500],[2500,30000,1500],[5000,60000,2000]]){
    cases.push([`Report transport V2: ${n} sessions / ${visits} visits, full equivalence and bounded cached transfer`,async()=>{
      const f=fixture(source,n,visits,employees),ref=fixture(reference,n,visits,employees);
      const orig=ref.call({...period,includeEmployees:false}),origRegister=ref.call({...period,includeEmployees:true});assert(orig.success);assert(origRegister.success);
      const start=performance.now(),overview=await retrieve(f,false);assert(overview.decoded.success,overview.decoded.message);const after={...f.reads};
      const register=await retrieve(f,true);assert(register.decoded.success,register.decoded.message);
      if(n<=1618){assert.equal(overview.calls,1);assert.equal(register.calls,1);}else{assert(overview.calls>1);assert(register.calls>1);}
      assert.equal(f.reads.schedule,1);assert.equal(f.reads.participants,1);assert.equal(f.reads.questions,1);assert.equal(f.reads.names,1);assert.equal(f.reads.roster,1);assert.equal(f.reads.sheet,after.sheet);assert.equal(f.reads.headers,after.headers);
      const o=overview.decoded.data,r=register.decoded.data;eq(clean(o),orig.data);eq(clean(r),origRegister.data);assert(local.sameReportRevision(o,r));
      assert.equal(o.sessions.length,n);assert.equal(o.kpis.completed,n);assert.equal(o.kpis.attendanceVisits,visits);assert.equal(o.kpis.internalVisits,f.expected.internal);assert.equal(o.kpis.externalVisits,f.expected.external);assert.equal(o.kpis.uniqueParticipants,f.expected.unique);assert.equal(o.kpis.deliveredHours,n*2);assert.equal(o.kpis.resourceHours,n*4);assert.equal(o.kpis.participantHours,f.expected.internal*2);assert.equal(o.kpis.postTestCount,f.expected.post);assert.equal(o.kpis.scoredPostTests,f.expected.scored);assert.equal(o.kpis.postTestEligibleAttendance,f.expected.eligible);assert.equal(o.kpis.applicableCompletions,f.expected.applicable);assert.equal(o.quality.duplicateAttendance,f.expected.duplicates);assert.equal(local.decodeReportAttendance(r).length,visits);assert.equal(r.employeeRows.length,employees);
      const selection={...period,area:'Ward 0'},actual=local.selectReportSnapshot(o,selection,'2026-12-06'),expected=local.selectReportSnapshot(orig.data,selection,'2026-12-06');eq(actual.kpis,expected.kpis);eq(local.selectReportRegister(r,actual).employeeRows,local.selectReportRegister(origRegister.data,expected).employeeRows);
      const cacheBytes=[...f.store.values()].reduce((sum,x)=>sum+Buffer.byteLength(x.value,'utf8'),0);const values=[...f.store.values()];assert(values.every(x=>Buffer.byteLength(x.value,'utf8')<=100000));assert(f.store.size<1000);
      console.log('REPORT_V2_BENCH '+JSON.stringify({sessions:n,visits,legacySnapshot:JSON.stringify(orig).length,legacyRegister:JSON.stringify(origRegister).length,wireSnapshot:overview.wireLength,wireRegister:register.wireLength,snapshotRequests:overview.calls,registerRequests:register.calls,largestSnapshotResponse:overview.largest,largestRegisterResponse:register.largest,summaryMs:overview.ms,registerMs:register.ms,totalMs:Math.round(performance.now()-start),reads:f.reads,legacyReads:ref.reads,cacheBytes,cacheEntries:f.store.size}));
    }]);
  }
  cases.push(['ZIP25: annual multi-module transport retains full credit, distinct totals and one schedule/participant scan',async()=>{
    const f=fixture(source,1618,17607,1500,true),overview=await retrieve(f,false),register=await retrieve(f,true);assert(overview.decoded.success);assert(register.decoded.success);
    const o=overview.decoded.data,r=register.decoded.data;assert(local.sameReportRevision(o,r));assert.equal(o.kpis.completed,1618);assert.equal(o.kpis.attendanceVisits,17607);assert.equal(local.decodeReportAttendance(r).length,17607);assert.equal(f.reads.schedule,1);assert.equal(f.reads.participants,1);
    const overlapping=o.sessions.filter(s=>s.module.startsWith('['));assert.equal(overlapping.length,404);const visits=overlapping.reduce((n,s)=>n+s.attendance,0);assert.equal(o.modules.find(g=>g.name==='Shared module A').attendance,visits);assert.equal(o.modules.find(g=>g.name==='Shared module B').completed,404);
    const report=local.kayakalpSection(o,null);eq(report.totalRow,['Total',1618,17607]);const reduced=local.selectReportSnapshot(o,period,'2026-12-06');eq(reduced.modules,o.modules);
    console.log('ZIP25_MULTI_BENCH '+JSON.stringify({sessions:1618,visits:17607,overlapping:overlapping.length,wireSnapshot:overview.wireLength,wireRegister:register.wireLength,snapshotRequests:overview.calls,registerRequests:register.calls,reads:f.reads}));
  }]);
  cases.push(['Report transport V2: failed/malformed/expired continuations, scope and revision isolation',async()=>{
    const f=fixture(source,100,2000,300);
    const raw=f.call({...period,reportWireVersion:2});assert(raw.success);const params={...period,includeEmployees:false};
    const bad=plain(raw);bad.data.reportPacked.root=[999999];assert(!transport.decodeReportResponse(bad,params).success);
    const badDict=plain(raw);badDict.data.reportPacked.shapes[0].push('__proto__');assert(!transport.decodeReportResponse(badDict,params).success);
    const badCounts=plain(raw);badCounts.data.recordCounts[0]++;assert(!transport.decodeReportResponse(badCounts,params).success);
    const badRevision=plain(raw);badRevision.data.snapshotRevision='0'.repeat(64);assert(!transport.decodeReportResponse(badRevision,params).success);
    assert(!transport.decodeReportResponse(raw,{...params,area:'Different'}).success);assert(!transport.decodeReportResponse(raw,{...params,includeEmployees:true}).success);
    assert(!transport.decodeReportResponse({...raw,data:{...raw.data,snapshotVersion:3}},params).success);
    // Force a genuine multipart payload using a valid full report with long unique strings.
    const legacy=f.call({...period});assert(legacy.success);const large=plain(legacy);large.data.sessions.forEach((s,i)=>{s.searchText+=('unique-'+i+' 👩🏽‍⚕️ ').repeat(600);});
    const baseKey='test_'+randomUUID();const transfer=f.ctx.cneReportWireResponse_(large,baseKey);assert(transfer.success&&transfer.data.reportTransfer);
    const initial=transfer.data.reportTransfer;const collected=await transport.retrieveReportWire(params,async p=>p.reportTransferToken?plain(f.ctx.cneReportTransferPage_(baseKey,p.reportTransferToken,p.reportTransferIndex)):plain(transfer),()=>true);assert(collected.success,collected.message);eq(clean(transport.decodeReportResponse(collected,params).data),large.data);
    const before={...f.reads};assert(!f.ctx.cneReportTransferPage_(baseKey+'other',initial.token,1).success);assert(!f.ctx.cneReportTransferPage_(baseKey,initial.token,999).success);eq(f.reads,before);
    const chunkKey=baseKey+'_'+initial.token+'_22';f.store.delete(chunkKey);assert(!f.ctx.cneReportTransferPage_(baseKey,initial.token,1).success);
    const missing=await transport.retrieveReportWire(params,async p=>p.reportTransferToken?plain(f.ctx.cneReportTransferPage_(baseKey,p.reportTransferToken,p.reportTransferIndex)):plain(transfer),()=>true);assert(!missing.success);
    const overflow=plain(legacy);overflow.data.sessions[0].searchText='X'.repeat(4_100_000);assert.equal(f.ctx.cneReportWireResponse_(overflow,baseKey).errorCode,'REPORT_SNAPSHOT_TOO_LARGE');
    const fresh=f.call({...period,reportWireVersion:2});assert(fresh.success);const oldRevision=fresh.data.snapshotRevision;f.advance(46);const readCount=f.reads.participants;const reg=f.call({...period,includeEmployees:true,reportWireVersion:2});assert(reg.success);assert.equal(f.reads.participants,readCount+1);assert.equal(reg.data.snapshotRevision,oldRevision);
    const beforeDenial={...f.reads};const denied=f.call({...period,reportWireVersion:2,reportTransferToken:initial.token,reportTransferIndex:1},{role:'EMPLOYEE',employeeId:'OTHER'});assert(!denied.success);eq(beforeDenial,f.reads);
    let same=true;const aborted=await transport.retrieveReportWire(params,async()=>{same=false;return raw;},()=>same);assert(!aborted.success);
  }]);
  cases.push(['Report transport V2: actual endpoint multipart scope/generation and cache failure',async()=>{
    const f=fixture(source,5000,60000,2000);const overview=await retrieve(f,false);assert(overview.decoded.success);const first=f.call({...period,includeEmployees:true,reportWireVersion:2});assert(first.success&&first.data.reportTransfer,'Stress register should exercise real continuation route');const p=first.data.reportTransfer;const req={...period,includeEmployees:true,reportWireVersion:2,reportTransferToken:p.token,reportTransferIndex:1};
    const before={...f.reads};assert(f.call(req).success);assert(!f.call(req,{...admin,employeeId:'OTHER'}).success);assert(!f.call(req,{...admin,passwordVersion:2}).success);assert(!f.call({...req,includeEmployees:false}).success);assert(!f.call({...req,toDate:'2026-11-30'}).success);eq(f.reads,before);
    f.ctx.cneReportInvalidateAfterMutation_('updateCNE',{success:true});assert(!f.call(req).success);eq(f.reads,before);
    const second=f.call({...period,includeEmployees:true,reportWireVersion:2});assert(second.success&&second.data.reportTransfer);const next={...req,reportTransferToken:second.data.reportTransfer.token};f.advance(181);const after={...f.reads};assert(!f.call(next).success);eq(f.reads,after);
  }]);
  cases.push(['Report transport V2: actual ApiService caches compact responses, deduplicates requests, preserves timestamp and clears on logout',async()=>{
    const f=fixture(source,1618,17607,1500),memory=loadTs(root,'src/services/memoryCache.ts'),timing=loadTs(root,'src/services/apiTiming.ts');
    const storage=new Map(),localStorage={get length(){return storage.size;},key:i=>[...storage.keys()][i]??null,getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
    const initial={INITIAL_CNE_RECORDS:[],INITIAL_UPCOMING_CLASSES:[],INITIAL_AREAS:[],INITIAL_COORDINATOR_DESK:{},INITIAL_NEWS_EVENTS:[],INITIAL_QUICK_LINKS:[],INITIAL_GALLERY:[],INITIAL_PROGRAM_IMPACT:{}};
    const module={exports:{}};const apiSource=fs.readFileSync(path.join(root,'src/services/api.ts'),'utf8').replace('(import.meta as any).env','({})');
    vm.runInNewContext(ts.transpileModule(apiSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:module.exports,module,console,Date,localStorage,require(name){if(name==='./memoryCache')return memory;if(name==='./apiTiming')return timing;if(name==='./reportTransport')return transport;if(name==='./initialData')return initial;if(name==='../utils')return {getIndiaTodayIsoDate:()=> '2026-12-06'};throw Error(name);}});
    const api=module.exports.ApiService;api.saveSessionUser({employeeId:'ADMIN',role:'ADMIN',token:`ADMIN:${Date.now()}:${'a'.repeat(32)}~YQ:1:fake-signature`});let calls=0;
    api.executeAction=async(action,p)=>{assert.equal(action,'getCNEAnalytics');assert.equal(p.reportWireVersion,2);calls++;return plain(f.call(p));};
    const [one,two]=await Promise.all([api.getCNEAnalytics(period),api.getCNEAnalytics(period)]);assert(one.success&&two.success);eq(one.data,two.data);assert.equal(calls,1);const timestamp=one.data.retrievedAt;
    const reg=await api.getCNEAnalytics({...period,includeEmployees:true});assert(reg.success);assert(local.sameReportRevision(one.data,reg.data));assert.equal(calls,2);
    const again=await api.getCNEAnalytics(period),againReg=await api.getCNEAnalytics({...period,includeEmployees:true});assert(again.success&&againReg.success);assert.equal(again.data.retrievedAt,timestamp);assert.equal(calls,2);assert.equal(memory.getMemoryCacheStats().entries,2);assert(memory.getMemoryCacheStats().estimatedBytes<=memory.getMemoryCacheStats().limitBytes);
    const raw=memory.peekMemoryResponse('getCNEAnalytics',`ADMIN:${api.getSessionUser().token}`,{...period,includeEmployees:false});assert.equal(raw.data.snapshotVersion,2);assert(!raw.data.sessions);assert.equal(f.reads.schedule,1);assert.equal(f.reads.participants,1);assert([...storage.keys()].every(k=>k==='cne_session_user'));
    api.invalidateCache('getCNEAnalytics');assert.equal(memory.getMemoryCacheStats().entries,0);const fresh=await api.getCNEAnalytics({...period,fresh:true});assert(fresh.success);assert.equal(calls,3);assert.equal(f.reads.participants,2);api.logout();assert.equal(memory.getMemoryCacheStats().entries,0);
  }]);
  return cases;
}
module.exports={makeCases};
if(require.main===module){(async()=>{const root=path.resolve(__dirname,'..');const baseline=process.argv[2]?fs.readFileSync(process.argv[2],'utf8'):undefined;for(const [name,test] of makeCases(root,baseline)){await test();console.log('PASS '+name);}})().catch(e=>{console.error(e);process.exitCode=1;});}
