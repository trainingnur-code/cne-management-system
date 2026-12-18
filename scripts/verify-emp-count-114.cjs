'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),crypto=require('node:crypto');
const {readAppsScriptSource}=require('./apps-script-source.cjs');
const source=readAppsScriptSource(),plain=x=>JSON.parse(JSON.stringify(x));
function fixture({bankExists=true,oldExists=true}={}){
  const g=vm.createContext({console,Logger:{log(){}}});vm.runInContext(source,g);
  const stats={opens:[],lookups:[],reads:[],writes:[],properties:0},cache=new Map();
  const settings={CNE_SPREADSHEET_ID:'MAIN',DROPDOWN_SPREADSHEET_ID:'ROSTER',CNE_STAFF_COUNT_SPREADSHEET_ID:'STAFF',QUESTION_BANK_SPREADSHEET_ID:'BANK'};
  g.Utilities={DigestAlgorithm:{SHA_256:'SHA256'},computeDigest:(_,v)=>Array.from(crypto.createHash('sha256').update(v).digest())};
  g.PropertiesService={getScriptProperties:()=>({getProperty:k=>settings[k]||null,getProperties(){stats.properties++;return {...settings};}})};
  const ph=Array.from(g.CNE_SHEET_HEADERS.Question_Index);
  const base={Question_ID:'LIVE',Unit:'Nursing',Topic:'Asthma',Clinical_Search_Tags:'["Respiratory assessment","Asthma"]',Question_Type:'TEXT',Question_Text:'What is the appropriate nursing action for asthma?',Option_A:'Assess',Option_B:'Delay',Option_C:'Reassess',Option_D:'Ignore',Option_E:'Monitor',Option_F:'Escalate',Correct_Answer:'A,C,F',Explanation_Rationale:'Assess and escalate appropriate clinical findings.',Verification_Status:'CLINICALLY_APPROVED',Response_Format:'MULTI_SELECT'};
  const bankRow=(opts={})=>ph.map(h=>({...base,...opts})[h]??'');
  function sheet(db,name,grid=[]){
    const s={grid:plain(grid),getName:()=>name,getLastRow:()=>s.grid.length,getLastColumn:()=>Math.max(1,...s.grid.map(r=>r.length)),getMaxColumns:()=>Math.max(30,s.getLastColumn()),getMaxRows:()=>Math.max(100,s.getLastRow()),insertColumnsAfter(){},insertRowsAfter(){},
      getRange(r,col,n=1,w=1){return {getValues(){stats.reads.push([db,name,r,n,w]);return Array.from({length:n},(_,i)=>Array.from({length:w},(_,j)=>s.grid[r+i-1]?.[col+j-1]??''));},getDisplayValues(){return this.getValues().map(row=>row.map(String));},setFontWeight(){return this;},setValue(v){return this.setValues([[v]]);},setValues(vals){stats.writes.push([db,name,r,col]);vals.forEach((row,i)=>{s.grid[r+i-1]??=[];row.forEach((v,j)=>s.grid[r+i-1][col+j-1]=v);});return this;},createTextFinder(v){return {matchEntireCell(){return this;},findAll(){return s.grid.slice(r-1,r+n-1).flatMap((row,i)=>String(row[col-1])===String(v)?[{getRow:()=>r+i}]:[]);}};}};},
      getDataRange(){return s.getRange(1,1,s.getLastRow(),s.getLastColumn());},appendRow(row){stats.writes.push([db,name,s.grid.length+1,1]);s.grid.push(plain(row));}};
    return s;
  }
  function db(id){
    const tabs={};return {tabs,add(n,grid){return tabs[n]=sheet(id,n,grid);},getSheetByName(n){stats.lookups.push([id,n]);return tabs[n]||null;},getSheets(){return Object.values(tabs);},insertSheet(n){assert(!tabs[n]);stats.writes.push([id,n,'insert']);return this.add(n,[]);}};
  }
  const main=db('MAIN'),bank=db('BANK'),other=db('BANK2'),roster=db('ROSTER');
  for(const [n,h] of Object.entries(g.CNE_SHEET_HEADERS))if(n!=='Question_Index')main.add(n,[Array.from(h)]);
  main.add('AI_Rejected_Questions',[Array.from(g.CNE_AI_REJECTED_HEADERS_)]);
  // Avoid unrelated module seeding in the schema-specific tests.
  main.tabs.Kayakalp_Modules.grid.push(['KAYA_01','Fixture','ACTIVE',1,'']);
  if(oldExists)main.add('Question_Index',[ph,bankRow({Question_ID:'OLD'})]);
  if(bankExists)bank.add('Question_Index',[ph,bankRow()]);
  other.add('Question_Index',[ph,bankRow({Question_ID:'SECOND',Unit:'Other'})]);
  const dbs={MAIN:main,BANK:bank,BANK2:other,ROSTER:roster};
  main.add('Emp_Count',[['Area','Final Total','','Unrelated'],[' Ward 424A ',25,'','#REF!'],['Ward 424B','0','','ignored'],['  NICU  ',42],['','','','#N/A']]);
  main.add('CNE staff count',[['Area','Final Total'],['NICU',999]]);
  roster.add('CNE staff count',[['Area','Final Total'],['NICU',888]]);
  g.SpreadsheetApp={openById(id){stats.opens.push(id);if(!dbs[id])throw Error('No access: '+id);return dbs[id];},flush(){}};
  g.CacheService={getScriptCache:()=>({get:k=>cache.get(k)||null,put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})};
  g.LockService={getScriptLock:()=>({waitLock(){},releaseLock(){},tryLock:()=>true})};
  g.logAuditAction=()=>{};g.getOfficerHeaderMeta_=()=>{throw Error('Roster stub');};g.requireAdmin=()=>null;g.logPerf=()=>{};
  g.getCNEScheduleRecord=id=>({cneId:id,topic:'Asthma',status:'Scheduled'});g.checkQuestionManagementAuthorized=()=>null;
  g.isCNEClosedForParticipantAccess=()=>false;g.isCNEQuestionsLockedCached_=()=>false;
  g.sanitizeCellInput=v=>String(v||'').trim();
  function reset(){g._executionSpreadsheetCache={};g._executionQuizApprovedPool_=null;g._executionQuizScopedPools_=Object.create(null);}
  g.console={warn(){},log(){}};
  return {g,stats,main,bank,other,settings,cache,reset,ph,bankRow,roster};
}
const tests=[],test=(n,f)=>tests.push([n,f]);
const staffKey='cne_staff_count_map_emp_count_v114';
const admin={role:'ADMIN',employeeId:'ADMIN'};
test('Only main Emp_Count A:B is read; no external/legacy source or extra columns',()=>{
 const f=fixture(),g=f.g;
 assert.equal(g.getCneStaffCountSheet_(),f.main.tabs.Emp_Count);
 const result=g.getCneStaffCountMap_(true);
 assert.deepEqual(plain(result),{'ward 424a':25,'ward 424b':0,nicu:42});
 assert.deepEqual(f.stats.opens,['MAIN']);assert.equal(f.stats.properties,0);
 assert.deepEqual(f.stats.reads,[['MAIN','Emp_Count',1,5,2]]);
 assert.equal(f.stats.writes.length,0);
});
test('Header recognition or headerless A:B without dropping first valid row',()=>{
 for(const grid of [
 [['Name of the IPD/OPD','Final Total'],['NICU',42]],
 [['Ward','Staff Count'],['NICU',42]],
 [['',''],['Area','Total Allotted Staff'],['NICU',42]],
 [['NICU',42],['','','irrelevant']]
 ]){
  const f=fixture();f.main.tabs.Emp_Count.grid=grid;const r=f.g.readCneStaffCountMaster114_();
  assert(r.success,r.message);assert.equal(r.map.nicu,42);assert.equal(r.validRows,1);
 }
});
test('Normalized exact ward matching retains genuine zero and existing missing-ward zero policy',()=>{
 const f=fixture(),g=f.g,m=g.getCneStaffCountMap_(true);
 assert.equal(g.getStaffCountForArea_('  WARD   424A ',m),25);
 assert.equal(g.getStaffCountForArea_('Ward 424B',m),0);
 assert.equal(g.getStaffCountForArea_('Ward 424',m),0);
 assert.equal(m['ward 424'],undefined);assert.equal(m['ward 424b'],0);
});
test('Missing tab does not fall back to legacy main/roster or configured external ID',()=>{
 const f=fixture();delete f.main.tabs.Emp_Count;
 const r=f.g.getCneStaffCountMap_(true);assert.equal(r.__staff_master_unavailable__,true);
 assert.deepEqual(f.stats.opens,['MAIN']);assert.deepEqual(f.stats.lookups,[['MAIN','Emp_Count']]);assert.equal(f.stats.writes.length,0);
});
test('Empty data, header only, and unrelated columns never yield successful empty map',()=>{
 for(const grid of [[],[['Area','Final Total']],[['Area','Final Total'],['','','other data']],[['','','other data']]]){
  const f=fixture();f.main.tabs.Emp_Count.grid=grid;
  assert.equal(f.g.getCneStaffCountMap_(true).__staff_master_unavailable__,true);
  assert(!f.cache.has(staffKey));
 }
});
test('Formula errors, missing count, orphan count, negative/fractional/non-numeric values fail closed',()=>{
 for(const row of [['#REF!',2],['PICU','#REF!'],['PICU','#N/A'],['PICU','#DIV/0!'],['PICU',''],['',9],['PICU',-5],['PICU',1.5],['PICU','Loading...'],['PICU',true],['PICU','0x10']]){
  const f=fixture();f.main.tabs.Emp_Count.grid=[['Area','Final Total'],['NICU',42],row];
  assert.equal(f.g.getCneStaffCountMap_(true).__staff_master_unavailable__,true,JSON.stringify(row));
  assert(!f.cache.has(staffKey));
 }
});
test('Duplicate normalized ward names are rejected even when counts agree',()=>{
 const f=fixture();f.main.tabs.Emp_Count.grid=[['Area','Final Total'],['Ward  A',42],[' ward a ',42]];
 const r=f.g.readCneStaffCountMaster114_();assert(!r.success);assert.match(r.message,/Duplicate/);
});
test('Old cache cannot leak into new source; display cache avoids reads, fresh reads see current counts, failure evicts',()=>{
 const f=fixture(),g=f.g;f.cache.set('cne_staff_count_map',JSON.stringify({nicu:999}));
 assert.equal(g.getCneStaffCountMap_(false).nicu,42);
 const before=f.stats.reads.length;f.main.tabs.Emp_Count.grid[3][1]=50;
 assert.equal(g.getCneStaffCountMap_(false).nicu,42);assert.equal(f.stats.reads.length,before);
 assert.equal(g.getCneStaffCountMap_(true).nicu,50);assert.equal(f.stats.reads.length,before+1);
 f.main.tabs.Emp_Count.grid[3][1]='#N/A';
 assert.equal(g.getCneStaffCountMap_(true).__staff_master_unavailable__,true);assert(!f.cache.has(staffKey));
 assert.equal(g.getCneStaffCountMap_(false).__staff_master_unavailable__,true);
});
test('Fresh invalid source blocks staffing-dependent create/selection; uncounted metadata path unaffected',()=>{
 const f=fixture(),g=f.g;g.checkCNEAuthorized=()=>null;g.getAreaStatusMap_=()=>({NICU:'ACTIVE',PICU:'ACTIVE'});
 const s={NICU:'ACTIVE',PICU:'ACTIVE'},valid=g.getCneStaffCountMap_(true);
 assert.equal(g.resolveCneParticipatingWards_(['NICU'],'NICU',admin,valid,s,true).totalAllottedStaff,42);
 f.main.tabs.Emp_Count.grid[3][1]='#REF!';
 const invalid=g.getCneStaffCountMap_(true);
 const r=g.resolveCneParticipatingWards_(['NICU'],'NICU',admin,invalid,s,true);
 assert(!r.success);assert.equal(r.errorCode,'WARD_STAFF_MASTER_UNAVAILABLE');
 assert.equal(g.resolveCneParticipatingWards_(['NICU'],'NICU',admin,invalid,s,false).totalAllottedStaff,null);
});
test('Admin and area-incharge count endpoint honors cache/fresh failure and guest remains denied',()=>{
 const f=fixture(),g=f.g;g.getAreaStatusMap_=()=>({NICU:'ACTIVE','WARD 424B':'ACTIVE',CLOSED:'INACTIVE'});
 assert.equal(g.handleGetWardStaffCounts({},null).errorCode,'FORBIDDEN');
 const r=g.handleGetWardStaffCounts({},admin);assert(r.success);assert.deepEqual(plain(r.data),{NICU:42,'WARD 424B':0});
 f.main.tabs.Emp_Count.grid[3][1]='';
 const bad=g.handleGetWardStaffCounts({forceFresh:true},{role:'AREA_INCHARGE'});
 assert(!bad.success);assert.equal(bad.errorCode,'WARD_STAFF_MASTER_UNAVAILABLE');
});
test('Admin Verify Sheets reports Emp_Count read-only, never writes A:B, other columns or old records',()=>{
 const f=fixture(),g=f.g;const snap=plain(f.main.tabs.Emp_Count.grid);
 const r=g.setupAndVerifyCNESheets('ADMIN',null);assert(r.success,r.message);
 assert(r.auditReport.some(x=>x.tab==='Emp_Count'&&x.status.includes('verified')&&!x.extraTab));
 assert.deepEqual(f.main.tabs.Emp_Count.grid,snap);
 assert(!f.stats.writes.some(([,name])=>name==='Emp_Count'));
 f.main.tabs.Emp_Count.grid[3][1]='#REF!';const bad=g.setupAndVerifyCNESheets('ADMIN',null);
 const item=bad.auditReport.find(x=>x.tab==='Emp_Count');
 assert(item.error);assert.match(item.error,/Formula error/);assert(!f.stats.writes.some(([,name])=>name==='Emp_Count'));
 delete f.main.tabs.Emp_Count;const missing=g.setupAndVerifyCNESheets('ADMIN',null);
 assert(missing.auditReport.some(x=>x.tab==='Emp_Count'&&x.error));assert(!f.main.tabs.Emp_Count);
});
test('Full System Health validates only A:B; quick overview never reads staff count',()=>{
 const f=fixture(),g=f.g;
 g.handleGetSystemHealth_({full:false},admin);assert(!f.stats.lookups.some(([,n])=>n==='Emp_Count'));
 const r=g.handleGetSystemHealth_({full:true},admin);assert.equal(r.data.checks.find(x=>x.name==='Staff Count').status,'OK');
 const reads=f.stats.reads.filter(([,n])=>n==='Emp_Count');assert.deepEqual(reads,[['MAIN','Emp_Count',1,5,2]]);
 f.main.tabs.Emp_Count.grid[3][1]='#N/A';const bad=g.handleGetSystemHealth_({full:true},admin);assert.equal(bad.data.checks.find(x=>x.name==='Staff Count').status,'ERROR');
 assert.equal(f.stats.writes.length,0);
});
test('Removed staff property no longer restricts question-bank ID or changes other properties',()=>{
 const f=fixture();f.settings.CNE_STAFF_COUNT_SPREADSHEET_ID='BANK';assert.equal(f.g.getQuestionBankSpreadsheetId_(),'BANK');assert.equal(f.g.getSpreadsheet('QUESTION_BANK'),f.bank);assert.equal(f.settings.CNE_STAFF_COUNT_SPREADSHEET_ID,'BANK');
 assert(!source.includes('CNE_STAFF_COUNT_SPREADSHEET_ID'));
});
let passed=0;for(const [name,fn] of tests){try{fn();passed++;console.log('PASS '+name);}catch(e){console.error('FAIL '+name,e.stack);}}
console.log('V114_EMP_COUNT '+JSON.stringify({checks:tests.length,passed}));if(passed!==tests.length)process.exitCode=1;
