const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm'),crypto=require('node:crypto');
const ts=require('typescript');
const root=path.resolve(__dirname,'..'),read=n=>fs.readFileSync(path.join(root,n),'utf8'),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const retired=['getQuizHome','getQuizPracticeQuestion','getCNEAttendanceSessions','getCNEAttendanceAnalysis','getCNECalendarMonth','getCNESchedulePage','getLearningResource'];
const retiredFns=[...retired.map(n=>'handle'+n[0].toUpperCase()+n.slice(1)),'calculateTopicRelevanceScore','passesClinicalRelevanceGate','cneHybridBankScoreConcept_','cneHybridBankScore_','cneScheduleDateMatches_','cneScheduleOrder_','cneSchedulePageResult_','cneAttendanceAnalysisScheduleRows_'];
const walk=p=>fs.readdirSync(p,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(p,e.name)):[path.join(p,e.name)]);
const parse=(name,text,kind)=>{const s=ts.createSourceFile(name,text,ts.ScriptTarget.Latest,true,kind);assert.equal(s.parseDiagnostics.length,0,name);return s;};
const backend=['Code.gs','Reports.gs'].map(n=>parse(n+'.js',read(n),ts.ScriptKind.JS));
const functions=new Map();let router;
for(const sf of backend)for(const n of sf.statements)if(ts.isFunctionDeclaration(n)&&n.name){assert(!functions.has(n.name.text),'Duplicate function '+n.name.text);functions.set(n.name.text,n.getText(sf));if(n.name.text==='handleRequest')router=n;}
// ZIP52 adds counters only. Strip exact instrumentation wrappers to retain ZIP51's historical byte-equivalence proof.
function withoutDiagnostics(name,body){
  const parsed=parse(name+'.js',body,ts.ScriptKind.JS),edits=[];
  function visit(n){if(ts.isParenthesizedExpression(n)&&n.getText(parsed).startsWith('(/*ZIP52*/')){assert(ts.isBinaryExpression(n.expression)&&n.expression.operatorToken.kind===ts.SyntaxKind.CommaToken);assert(/^typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52\.(reads|writes)\+\+$/.test(n.expression.left.getText(parsed)));edits.push([n.getStart(parsed),n.end,n.expression.right.getText(parsed)]);}else ts.forEachChild(n,visit);}visit(parsed);
  for(const [a,b,v] of edits.sort((x,y)=>y[0]-x[0]))body=body.slice(0,a)+v+body.slice(b);
  body=body.replace(/^ *\/\*ZIP53_STAGE\*\/ .*\n/gm,'');
  if(name==='handleRequest')body=body.replace('\n  _cnePerf52 = {reads:0,writes:0};','').replace('      _cnePerf52 = null;\n','').replace('\n    if (_cnePerf52 && (_cnePerf52.reads || _cnePerf52.writes)) output._perfSheet = _cnePerf52;','').replace('  _cnePerf52 = null;\n','');
  return body;
}
const routes=[];function cases(n){if(ts.isCaseClause(n)&&ts.isStringLiteral(n.expression))routes.push(n.expression.text);ts.forEachChild(n,cases);}cases(router);
const files=walk(path.join(root,'src')).filter(p=>/\.tsx?$/.test(p)&&!p.endsWith('googleAppsScript.ts'));
const casesToRun=[
 ['ZIP55: unchanged backend functions retain exact ZIP54A1 bodies; changed set is bounded and retired functions absent',()=>{
   for(const n of retiredFns)assert(!functions.has(n),n);assert.equal(functions.size,501);
   const digest=sha(JSON.stringify([...functions].filter(([n])=>n!=='handleRequest').map(([n,s])=>[n,sha(withoutDiagnostics(n,s))]).sort()));
   assert.equal(digest,'6a687ec131e37ea0d02ac16370da0b5780aea153b432a9d375ac491df5182f6f');
   const allowed=new Set(["handleGetOfficersDropdown", "getOfficerNameMap", "handleGetWardStaffCounts", "generateUniqueCneId_", "handleUpdateCNE", "readWardLevelSubmissionReceipt_", "handleAddWardLevelSchedule", "getCNEScheduleRecord", "cneRecordConfirmedAttendanceBatch_", "cneRefreshCompletedAttendanceTotals_", "handleRemoveManualParticipant", "handleAddManualParticipants", "prepareMutationOfficerBatch55_", "cneBatchExistingIds55_", "cneLockedParticipantSnapshot55_", "cneAttendanceRecord55_", "cneAttendanceProgressCounts55_", "handleRequest"]);
   const preserved=[...functions].filter(([n])=>!allowed.has(n)).map(([n,s])=>[n,sha(s)]).sort();assert.equal(preserved.length,483);assert.equal(sha(JSON.stringify(preserved)),'8243a39ff9d68a2d9de813b0e5b2fba85aac9d57c18e87dbb790257f641b59b1');
   assert(!read('Code.gs').includes('CLINICAL_PROCEDURAL_TAXONOMY'));assert(!read('Reports.gs').includes('CNE_ATTENDANCE_ANALYSIS_MAX_SELECT_'));
   assert(functions.has('cleanupCompletedCneAiJobs'));
 }],
 ['Router retains exact ZIP50 routing logic except the seven approved legacy cases; 115 unique actions',()=>{
   assert.equal(routes.length,115);assert.equal(new Set(routes).size,115);for(const a of retired)assert(!routes.includes(a),a);
   assert.equal(sha(withoutDiagnostics('handleRequest',functions.get('handleRequest'))),'968db5fa355972bfc9a6b36b5d8a1329c5e7de930aaa27c209622640eb6a8c85');
   for(const a of ['getCNEScheduleAll','getCNEScheduleById','getReferenceMaterial','getQuizHomeCore','getQuizHomeDashboard','getQuizPracticeBatch','getCNEAnalytics','getWardLevelCneOutcomeReport','getCNEQuestionWorkspace','getQRToken','submitPostTest'])assert(routes.includes(a),a);
 }],
 ['103 direct frontend API action calls remain routed; retired wrappers, cache entries, types and UI absent',()=>{
   const api=read('src/services/api.ts'),sf=parse('api.ts',api,ts.ScriptKind.TS),actions=new Set();
   function visit(n){if(ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)&&['executeAction','cachedRead','quizMutation'].includes(n.expression.name.text)&&n.arguments[0]&&ts.isStringLiteral(n.arguments[0]))actions.add(n.arguments[0].text);ts.forEachChild(n,visit);}visit(sf);
   assert.equal(actions.size,103);for(const a of actions)assert(routes.includes(a),a);
   for(const p of files){const s=fs.readFileSync(p,'utf8');for(const a of retired)assert(!new RegExp('\\b'+a+'\\b').test(s),p+': '+a);}
   assert(!fs.existsSync(path.join(root,'src/components/AdminCNEAttendanceAnalysis.tsx')));assert(!read('src/types.ts').includes('interface CNEAttendancePerson'));
   assert(read('src/services/viewNavigation.ts').includes("if (candidate === 'admin-cne-attendance-analysis') return 'admin-reports'"));
 }],
 ['Independent historical scorer remains in test fixture, not in either deployable GAS file or generated mirror',()=>{
   const fixture=read('scripts/fixtures/zip48-bank-scorer.js.txt');assert.equal(sha(fixture),'0230b8354fb083988d45312448ebe86cdec3bd8e44fc5fdda45cfbeabb40dd37');
   for(const p of ['Code.gs','Reports.gs','src/backend/googleAppsScript.ts'])assert(!read(p).includes('function cneHybridBankScore_('));
   assert(read('scripts/zip49-bank-checks.cjs').includes('fixtures/zip48-bank-scorer.js.txt'));
 }],
 ['All frontend TypeScript files and Vite configuration parse; relative imports resolve',()=>{
   for(const p of [...files,path.join(root,'vite.config.ts')]){const sf=parse(p,fs.readFileSync(p,'utf8'));function verify(s){if(typeof s!=='string'||!s.startsWith('.'))return;const resolved=path.resolve(path.dirname(p),s);assert([resolved,resolved+'.ts',resolved+'.tsx',resolved+'.js',resolved+'.cjs',path.join(resolved,'index.ts'),path.join(resolved,'index.tsx')].some(x=>fs.existsSync(x)),p+' missing '+s);}
   function visit(n){if((ts.isImportDeclaration(n)||ts.isExportDeclaration(n))&&n.moduleSpecifier&&ts.isStringLiteral(n.moduleSpecifier))verify(n.moduleSpecifier.text);if(ts.isCallExpression(n)&&n.expression.kind===ts.SyntaxKind.ImportKeyword&&n.arguments[0]&&ts.isStringLiteral(n.arguments[0]))verify(n.arguments[0].text);ts.forEachChild(n,visit);}visit(sf);}
 }],
 ['Production exclusion removes only exact historical installer filenames from output; originals and unrelated assets preserved',()=>{
   const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'cne-zip51-'));try{
     const original=path.join(tmp,'public/assets/aistudio'),dist=path.join(tmp,'dist'),out=path.join(dist,'assets/aistudio');fs.mkdirSync(original,{recursive:true});fs.mkdirSync(out,{recursive:true});
     const names=['CNE_ZIP50_SINGLE_Exact_Installation_PROMPT_a0549e0a.txt','CNE_ZIP45A_SINGLE_Exact_Installation_PROMPT.txt','notes.txt','photo.png','.gitignore'];for(const n of names){fs.writeFileSync(path.join(original,n),'test');fs.copyFileSync(path.join(original,n),path.join(out,n));}
     const helper=require('./exclude-installers.cjs');assert.equal(helper.excludeInstallers(dist),2);assert.equal(helper.excludeInstallers(dist),0);assert.deepEqual(fs.readdirSync(out).sort(),names.slice(2).sort());assert.deepEqual(fs.readdirSync(original).sort(),names.sort());
     assert.equal(helper.excludeInstallers(path.join(tmp,'empty')),0);assert(read('vite.config.ts').includes("name: 'exclude-historical-installers'"));assert(read('vite.config.ts').includes('excludeInstallers(path.resolve(options.dir))'));
   }finally{fs.rmSync(tmp,{recursive:true,force:true});}
 }],
 ['Generated Apps Script mirror is exactly synchronized to both authoritative source files',()=>{
   const assembled=require('./apps-script-source.cjs').readAppsScriptSource(root),escaped=assembled.replace(/\\/g,'\\\\').replace(/`/g,'\\`').replace(/\$\{/g,'\\${');assert(read('src/backend/googleAppsScript.ts').includes('export const APPS_SCRIPT_SOURCE_CODE = `'+escaped+'`;'));
 }]
];let passed=0;for(const [name,test] of casesToRun){try{test();passed++;console.log('PASS '+name);}catch(e){console.error('FAIL '+name,e.stack);}}
if(process.argv.includes('--dist')){const dist=path.join(root,'dist');assert(fs.existsSync(path.join(dist,'index.html')),'Run npm run build first');const published=walk(dist).filter(p=>/^CNE_ZIP[0-9A-Za-z_]+_SINGLE_Exact_Installation_PROMPT(?:_[0-9a-f]+)?\.txt$/.test(path.basename(p)));assert.deepEqual(published,[],'Historical installer TXT in production output');console.log('ZIP51_DIST passed: no installer TXT files in production build');}
console.log('ZIP51_CLEANUP '+JSON.stringify({checks:casesToRun.length,passed,routes:routes.length,backendFunctions:functions.size}));if(passed!==casesToRun.length)process.exit(1);
