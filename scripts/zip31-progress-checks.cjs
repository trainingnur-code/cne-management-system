// Component behavioral checks, using the real TSX with a small element-tree
// renderer. Browser-native click/keyboard/layout verification is separate.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),ts=require('typescript');
function makeCases(root){return [['ZIP31 six-card progress: lifecycle, evidence, permission gates, callbacks, errors and shared Schedule/Calendar wiring',()=>{
  const jsx=(type,props)=>({type,props});
  const icons=new Proxy({}, {get:(_t,key)=>props=>jsx('svg',{...props,'data-icon':String(key)})});
  const sources={};
  function load(file){
    if(sources[file])return sources[file];
    const source=fs.readFileSync(path.join(root,file),'utf8');
    const result=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});
    assert(!result.diagnostics?.some(d=>d.category===ts.DiagnosticCategory.Error),file+' TSX syntax');
    const m={exports:{}};vm.runInNewContext(result.outputText,{module:m,exports:m.exports,Date,require(name){
      if(name==='react/jsx-runtime')return {jsx,jsxs:jsx};
      if(name==='react')return {};
      if(name==='lucide-react')return icons;
      if(name==='../common/CacheRefresh')return load('src/components/common/CacheRefresh.tsx');
      if(name==='../../services/api')return {ApiService:{getDatasetRetrievedAt(){throw Error('Must use snapshot-specific timestamp');}}};
      throw Error('Unexpected progress dependency '+name);
    }});sources[file]=m.exports;return m.exports;
  }
  const {ProgressPanel}=load('src/components/cne/ProgressPanel.tsx');
  const calls=[];
  const base={cne:{cneId:'CNE-X',status:'Scheduled',cneType:'CENTRAL'},user:{role:'ADMIN'},canOperate:true,canLifecycle:true,canManagePostTest:true,isActivityLoading:false,activityError:null,
    activityProgress:{cneId:'CNE-X',progressVersion:2,checkedAt:'2026-12-07T08:00:00.000Z',lifecycleStatus:'Scheduled',materialStatus:'Added',questionsStatus:'Generated',finalizedQuestionsCount:7,requiredQuestionsCount:5,maximumQuestionsCount:10,qrStatus:'Generated',participantsCount:24,postTestCompletedCount:18,postTestEligibleCount:24,postTestStatus:'Available',finalizationStatus:'Not Finalized'}};
  for(const key of ['onRetryProgress','onOpenMaterial','onOpenQuestions','onOpenQR','onOpenPostTest','onOpenParticipants','onOpenFinalize'])base[key]=cne=>calls.push([key,cne?.cneId]);
  const nodes=(node)=>{if(node==null||typeof node!=='object')return [];if(Array.isArray(node))return node.flatMap(nodes);if(typeof node.type==='function')return nodes(node.type(node.props));return [node,...nodes(node.props?.children)];};
  const text=(node)=>{if(node==null||typeof node==='boolean')return '';if(typeof node!=='object')return String(node);if(Array.isArray(node))return node.map(text).join(' ');if(typeof node.type==='function')return text(node.type(node.props));return text(node.props?.children);};
  function render(over={},data={}){const p={...base,...over,activityProgress:over.activityProgress===null?null:{...base.activityProgress,...data,...over.activityProgress}};const tree=ProgressPanel(p);const all=nodes(tree);const cards=all.filter(n=>n.type==='button'&&n.props.className?.includes('cne-progress-card'));
    assert.equal(cards.length,6);const refresh=all.find(n=>n.type==='button'&&n.props['aria-label']==='Refresh current data');assert(refresh);return {p,tree,cards,refresh,all,labels:cards.map(n=>n.props['aria-label']),content:text(tree)};}
  let v=render();assert(v.labels[0].includes('Available'));assert(v.labels[1].includes('7 finalized'));assert(v.labels[2].includes('Active'));assert(v.labels[3].includes('18 / 24')&&v.labels[3].includes('75%'));assert(v.labels[4].includes('24, Confirmed attendees'));assert(v.labels[5].includes('Ready to finalize'));assert(v.content.includes('3 / 3 ready'));assert(v.content.includes('01:30 PM'));
  // ZIP32: compact presentation without changing ZIP31 behavioral assertions.
  const {CacheRefresh}=load('src/components/common/CacheRefresh.tsx');
  assert.equal(text(v.cards[3]).replace(/\s+/g,' ').trim(),'Post-Test 18 / 24 · 75%');
  assert.equal(text(v.cards[4]).replace(/\s+/g,' ').trim(),'Attendance 24 Attended');
  assert(!text(v.cards[0]).includes('Learning material found'));
  assert(v.cards.every(n=>n.props.title===n.props['aria-label']&&n.props.className.includes('min-h-[64px]')));
  assert(v.cards.every(n=>nodes(n).some(x=>x.type==='span'&&x.props.className?.includes('text-xs leading-snug')&&!x.props.className.includes('font-bold'))));
  const disclosure=v.all.find(n=>n.type==='details');assert(disclosure&&!disclosure.props.open);
  assert(text(disclosure).includes('Learning material found')&&text(disclosure).includes('75% of confirmed eligible attendees'));
  assert(!text(v.refresh).includes('Refresh'));assert.equal(v.refresh.props.title,'Refresh current data');
  const standard=nodes(CacheRefresh({retrievedAt:base.activityProgress.checkedAt,busy:false,onRefresh:()=>{}})).find(n=>n.type==='button');
  assert(text(standard).includes('Refresh'));
  const compact=v.all.find(n=>n.props?.className?.includes('auto-rows-fr'));assert(compact&&compact.props.className.includes('grid-cols-2 sm:grid-cols-3'));
  console.log('ZIP32_COMPACT '+JSON.stringify({cards:6,regularStatus:true,countsPreserved:true,collapsedDetails:true,iconOnlyRefresh:true,standardRefreshPreserved:true,responsiveGrid:true}));
  for(const card of v.cards){assert(!card.props.disabled);card.props.onClick();}v.refresh.props.onClick();assert.equal(calls.length,7);assert(calls.slice(0,6).every(c=>c[1]==='CNE-X'));assert.equal(calls[6][0],'onRetryProgress');
  let matrix=0;const types=['CENTRAL','WARD_LEVEL','UNSCHEDULED_CENTRAL','UNSCHEDULED_WARD_LEVEL','DEPARTMENTAL','EXTERNAL_ONSITE','EXTERNAL_OFFSITE'];
  for(const type of types)for(const status of ['Scheduled','Completed','Canceled'])for(const role of ['ADMIN','AREA_INCHARGE','RESOURCE_PERSON','EMPLOYEE']){
    const admin=role==='ADMIN',operate=admin||role==='RESOURCE_PERSON'||role==='AREA_INCHARGE'&&type==='WARD_LEVEL',lifecycle=admin||role==='AREA_INCHARGE'&&type==='WARD_LEVEL',closed=status!=='Scheduled';
    v=render({cne:{cneId:'CNE-X',cneType:type,status},user:{role},canOperate:operate,canLifecycle:lifecycle,canManagePostTest:operate},{lifecycleStatus:status,finalizationStatus:status==='Completed'?'Finalized':'Not Finalized'});
    assert(!v.cards[0].props.disabled&&!v.cards[1].props.disabled&&!v.cards[4].props.disabled,'read-only access stays clickable');
    assert.equal(v.cards[2].props.disabled,closed||!operate);assert.equal(v.cards[3].props.disabled,closed||!operate);assert.equal(v.cards[5].props.disabled,closed||!lifecycle);
    assert.equal(v.labels[4].includes('View only'),status==='Canceled'||status==='Completed'&&!admin||status==='Scheduled'&&!operate&&!lifecycle);
    if(closed){assert(v.labels[2].includes('Closed'));assert(!v.all.some(n=>n.type==='progress'));assert(v.labels[5].includes(status));}
    else assert(v.all.some(n=>n.type==='progress'));
    matrix++;
  }
  v=render({cne:{cneId:'CNE-X',status:'Completed',cneType:'UNSCHEDULED_WARD_LEVEL'}},{lifecycleStatus:'Completed',finalizationStatus:'Finalized',materialStatus:'Not Added',questionsStatus:'Not Generated',finalizedQuestionsCount:0,qrStatus:'Not Generated',postTestCompletedCount:0,postTestEligibleCount:null,postTestStatus:'Not Recorded',participantsCount:20});
  assert(v.cards[0].props.title.includes('View only')&&text(v.cards[0]).includes('Not recorded')&&!text(v.cards[0]).includes('View only'));
  assert(nodes(v.cards[0]).some(n=>n.type==='span'&&n.props.className?.includes('text-xs leading-snug')&&n.props.className.includes('font-normal')));
  assert(v.labels[3].includes('Not recorded')&&!v.labels[3].includes('100%'));assert(v.labels[5].includes('Completed'));assert(!v.content.includes('ready'));
  v=render({cne:{cneId:'CNE-X',status:'Completed'}},{lifecycleStatus:'Completed',participantsCount:0,postTestCompletedCount:0,postTestEligibleCount:0,postTestStatus:'Not Recorded',finalizationStatus:'Finalized'});assert(v.labels[5].includes('No confirmed attendance remains')&&v.cards[5].props.disabled);
  v=render({},{participantsCount:0,postTestCompletedCount:0,postTestEligibleCount:0});assert(v.cards[5].props.disabled&&v.labels[5].includes('Attendance required'));
  v=render({},{questionsStatus:'Correction Required',finalizedQuestionsCount:11,postTestEligibleCount:null});assert(v.labels[1].includes('Correction required'));assert(v.labels[2].includes('Waiting for questions'));assert(v.labels[3].includes('Completion rate unavailable'));assert(!v.cards[5].props.disabled,'Preparation never becomes a new finalization prerequisite');
  v=render({},{materialStatus:'Unavailable',questionsStatus:'Unavailable',finalizedQuestionsCount:null,qrStatus:'Unavailable',postTestStatus:'Unavailable',postTestCompletedCount:0,postTestEligibleCount:null});assert(v.labels.slice(0,4).every(l=>l.includes('Unable to verify')));assert(v.content.includes('Not fully verified'));assert(!v.cards[5].props.disabled);
  v=render({isActivityLoading:true,activityProgress:null});assert(v.cards.every(n=>n.props.disabled)&&v.refresh.props.disabled);assert(v.content.includes('Loading progress'));
  v=render({activityProgress:null,activityError:'Sheet unavailable'});assert(v.cards.every(n=>n.props.disabled)&&!v.refresh.props.disabled);assert(v.content.includes('Sheet unavailable'));
  v=render({},{progressVersion:undefined,postTestStatus:'Completed'});assert(v.cards.every(n=>n.props.disabled));assert(!v.labels[3].includes('Completed'));
  v=render({},{cneId:'OTHER',lifecycleStatus:'Completed',finalizationStatus:'Finalized'});assert(!v.labels[5].includes('Completed'));assert(v.cards.every(n=>n.props.disabled));
  const read=f=>fs.readFileSync(path.join(root,f),'utf8');const schedule=read('src/components/CNESchedule.tsx'),calendar=read('src/components/cne/CalendarFullCneDetails.tsx'),detail=read('src/components/cne/CneDetailsModal.tsx');
  assert(schedule.includes('<CneDetailsModal')&&schedule.includes('fetchActivityProgress(selectedDetailCne.cneId, true)')&&schedule.includes('fetchActivityProgress(cneId, true)'));
  assert(calendar.includes('<CneDetailsModal')&&calendar.includes('onRetryProgress={() => { void reloadProgress(true); }}')&&calendar.includes('void reloadProgress(true);'));
  assert(detail.includes('<ProgressPanel')&&detail.includes('onRetryProgress={onRetryProgress}'));
  console.log('ZIP31_UI '+JSON.stringify({cards:6,roleLifecycleFixtures:matrix,forwardedCallbacks:calls.length,legacyEvidenceRejected:true,staleOtherCneRejected:true,loadingAndErrorStates:true,sharedDetailsWiring:true}));
}]];}
module.exports={makeCases};
if(require.main===module)for(const [name,test] of makeCases(path.resolve(__dirname,'..'))){test();console.log('PASS '+name);}
