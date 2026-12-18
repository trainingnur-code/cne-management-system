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
  g.SpreadsheetApp={openById(id){stats.opens.push(id);if(!dbs[id])throw Error('No access: '+id);return dbs[id];},flush(){}};
  g.CacheService={getScriptCache:()=>({get:k=>cache.get(k)||null,put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})};
  g.LockService={getScriptLock:()=>({waitLock(){},releaseLock(){},tryLock:()=>true})};
  g.logAuditAction=()=>{};g.getOfficerHeaderMeta_=()=>{throw Error('Roster stub');};g.requireAdmin=()=>null;g.logPerf=()=>{};
  g.getCNEScheduleRecord=id=>({cneId:id,topic:'Asthma',status:'Scheduled'});g.checkQuestionManagementAuthorized=()=>null;
  g.isCNEClosedForParticipantAccess=()=>false;g.isCNEQuestionsLockedCached_=()=>false;
  g.sanitizeCellInput=v=>String(v||'').trim();
  function reset(){g._executionSpreadsheetCache={};g._executionQuizApprovedPool_=null;g._executionQuizScopedPools_=Object.create(null);}
  return {g,stats,main,bank,other,settings,cache,reset,ph,bankRow};
}
const tests=[],test=(n,f)=>tests.push([n,f]);
test('All three configured spreadsheet handles are independent and request-local',()=>{
 const f=fixture(),g=f.g;assert.equal(g.getSpreadsheet('CNE'),f.main);assert.equal(g.getSpreadsheet('OFFICERS').tabs!==f.main.tabs,true);assert.equal(g.getSpreadsheet('QUESTION_BANK'),f.bank);assert.equal(g.cneHybridQuestionBankSheet_(),f.bank.tabs.Question_Index);assert.equal(g.getOrCreateSheet('Question_Index'),f.bank.tabs.Question_Index);assert.equal(g.getOrCreateSheet('Post_Test_Questions'),f.main.tabs.Post_Test_Questions);assert.deepEqual(f.stats.opens,['MAIN','ROSTER','BANK']);assert.equal(f.stats.properties,1);
});
test('Missing/URL/conflicting/inaccessible ID never reads the old bank or leaks inaccessible ID',()=>{
 for(const id of ['', 'https://docs.google.com/spreadsheets/d/BANK/edit','MAIN','ROSTER','STAFF','INACCESSIBLE']){const f=fixture();f.settings.QUESTION_BANK_SPREADSHEET_ID=id;assert.throws(()=>f.g.cneHybridQuestionBankSheet_(),/QUESTION_BANK_(CONFIG|UNAVAILABLE)/);assert(!f.stats.lookups.length);assert(!f.stats.opens.includes('MAIN'));assert(!f.stats.writes.length);}
});
test('Missing external tab never falls back to existing main bank',()=>{const f=fixture({bankExists:false});assert.throws(()=>f.g.cneHybridQuestionBankSheet_(),/QUESTION_BANK_MISSING/);assert.deepEqual(f.stats.opens,['BANK']);assert(!f.stats.writes.length);});
test('Verify Sheets creates exact 17 headers only in external bank; old bank and backup untouched',()=>{
 const f=fixture({bankExists:false}),old=plain(f.main.tabs.Question_Index.grid);f.bank.add('Backup',[['Preserve'],['Data']]);
 const res=f.g.setupAndVerifyCNESheets('ADMIN',null);assert(res.success,res.message);assert.deepEqual(f.bank.tabs.Question_Index.grid,[f.ph]);assert.deepEqual(f.main.tabs.Question_Index.grid,old);assert(res.auditReport.some(x=>x.tab==='Question_Index (main CNE database)'&&x.extraTab));assert(res.auditReport.some(x=>x.tab==='Backup (Question Bank database)'&&x.extraTab));assert(res.auditReport.some(x=>x.tab==='Question_Index'&&x.status.startsWith('Separate Question Bank')));
 f.stats.writes.length=0;const again=f.g.setupAndVerifyCNESheets('ADMIN',null);assert(again.success);assert.equal(f.stats.writes.length,0);
});
test('Clean installation does not create Question_Index in operational database',()=>{const f=fixture({bankExists:false,oldExists:false});const r=f.g.setupAndVerifyCNESheets('ADMIN',null);assert(r.success,r.message);assert(!f.main.tabs.Question_Index);assert.deepEqual(f.bank.tabs.Question_Index.grid,[f.ph]);});
test('Verify preflight stops all writes on missing or inaccessible bank config',()=>{for(const id of ['', 'DENIED','MAIN']){const f=fixture();f.settings.QUESTION_BANK_SPREADSHEET_ID=id;const r=f.g.setupAndVerifyCNESheets('ADMIN',null);assert(!r.success);assert(r.unsafeTabs.includes('Question_Index'));assert.equal(f.stats.writes.length,0);}});
test('Verify preserves populated bank row, reports legacy columns without altering data',()=>{const f=fixture();const grid=f.bank.tabs.Question_Index.grid;const before=plain(grid);assert(f.g.setupAndVerifyCNESheets('ADMIN',null).success);assert.deepEqual(grid,before);grid[0].push('Subtopic');grid[1].push('old metadata');const legacy=plain(grid);assert(!f.g.setupAndVerifyCNESheets('ADMIN',null).success);assert.deepEqual(grid,legacy);});
test('Quiz pool, exact question lookup and clinical post-test search use external bank only',()=>{
 const f=fixture(),g=f.g;const pool=g.cneQuizApprovedPool_();assert(pool.success);assert.deepEqual(plain(pool.questions.map(q=>q.questionId)),['LIVE']);assert.equal(g.cneQuizFindQuestion_('LIVE').questionId,'LIVE');assert.equal(g.cneQuizFindQuestion_('OLD'),null);
 const r=g.handleSearchCNEReferenceQuestions({cneId:'C1',responseFormat:'MULTI_SELECT'},{role:'ADMIN',employeeId:'E1'});assert(r.success,r.message);assert.deepEqual(plain(r.data.map(q=>q.questionId)),['LIVE']);assert(!f.stats.lookups.some(([db,n])=>db==='MAIN'&&n==='Question_Index'));assert.equal(f.stats.opens.filter(id=>id==='BANK').length,1);
});
test('Unit counts cache is isolated by bank ID and cache hit opens no Sheets; switching ID reads new bank',()=>{
 const f=fixture(),g=f.g;assert.equal(g.cneQuizUnitSummary_().data.units[0].name,'Nursing');
 f.reset();f.stats.opens.length=0;assert.equal(g.cneQuizUnitSummary_().data.units[0].name,'Nursing');assert.equal(f.stats.opens.length,0);
 f.settings.QUESTION_BANK_SPREADSHEET_ID='BANK2';f.reset();assert.equal(g.cneQuizUnitSummary_().data.units[0].name,'Other');assert.deepEqual(f.stats.opens,['BANK2']);assert.equal(f.cache.size,2);assert(!JSON.stringify([...f.cache]).includes('correctOption'));
 f.settings.QUESTION_BANK_SPREADSHEET_ID='';f.reset();assert.throws(()=>g.cneQuizUnitSummary_(),/QUESTION_BANK_CONFIG/);
});
test('System Health quick check avoids bank; full checks external headers without bank answer rows',()=>{
 const f=fixture();f.g.handleGetSystemHealth_({full:false},{role:'ADMIN'});assert(!f.stats.opens.includes('BANK'));
 const r=f.g.handleGetSystemHealth_({full:true},{role:'ADMIN'});assert.equal(r.data.checks.find(x=>x.name==='Question Bank').status,'OK');assert(!f.stats.reads.some(([db,n,row,count])=>db==='BANK'&&(n!=='Question_Index'||row!==1||count!==1)));assert.equal(f.stats.writes.length,0);
 f.reset();f.settings.QUESTION_BANK_SPREADSHEET_ID='DENIED';const bad=f.g.handleGetSystemHealth_({full:true},{role:'ADMIN'});assert.equal(bad.data.checks.find(x=>x.name==='Question Bank').status,'ERROR');
});
test('Question bank writes are still routed through centralized external accessor and operational audit/feedback stay main',()=>{const f=fixture(),g=f.g;const bank=g.cneHybridQuestionBankSheet_();const rec=g.cneQuestionReviewRecord109_(bank,'LIVE');assert(rec);const old=plain(f.main.tabs.Question_Index.grid);g.cneUpdateHeaderFields_(bank,rec.rowNum,{Explanation_Rationale:'Updated rationale'},rec.layout);assert.equal(bank.grid[1][f.ph.indexOf('Explanation_Rationale')],'Updated rationale');assert.deepEqual(f.main.tabs.Question_Index.grid,old);assert.equal(g.getOrCreateSheet('Question_Feedback'),f.main.tabs.Question_Feedback);assert.equal(g.getOrCreateSheet('Audit_Log'),f.main.tabs.Audit_Log);});
let passed=0;for(const [name,fn] of tests){try{fn();passed++;console.log('PASS '+name);}catch(e){console.error('FAIL '+name,e.stack);}}
console.log('V113_BANK_DB '+JSON.stringify({checks:tests.length,passed}));if(passed!==tests.length)process.exitCode=1;
