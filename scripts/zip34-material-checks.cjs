const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
function makeCases(root){
 const gas=fs.readFileSync(path.join(root,'Code.gs'),'utf8');const c={console,Date,Math,JSON};vm.createContext(c);vm.runInContext(gas,c,{timeout:15000});
 const plain=x=>JSON.parse(JSON.stringify(x));
 const fixtures=[
  ['ZIP34 CKD page 20 preserves short respiratory list',()=>{
   const text='Respiratory changes\nPulmonary edema\nPleuritis\nTachypnea';
   const chunks=c.chunkExtractedContent(text,'PDF','Chronic Kidney Disease');
   assert.equal(chunks.length,1);assert.equal(chunks[0].heading,'Respiratory changes');assert(chunks[0].text.includes('Tachypnea'));
   assert(c.cneMaterialTeachingPassage_(chunks[0].text,chunks[0].heading));
   assert(!c.cneMaterialTextReadable_('...broken PDF endstream',8));
  }],
  ['ZIP34 CKD page 10 structured table and page 20 list, missing pages fail closed',()=>{
   const pages=[{page:1,status:'NON_TEACHING',reason:'COVER',blocks:[]},
     {page:2,status:'TEACHING',reason:'',blocks:[{heading:'Classification of Chronic Kidney Disease',kind:'TABLE',text:'Stage | Description | GFR, ml/min\n0 | With risk factors | >90\n1 | Kidney damage with normal GFR | ≥90\n2 | Kidney damage with mild decrease in GFR | 60-89\n3 | Moderate decrease in GFR | 30-59\n4 | Severe decrease in GFR | 15-29\n5 | End stage renal disease | <15'}]},
     {page:3,status:'TEACHING',reason:'',blocks:[{heading:'Respiratory changes',kind:'LIST',text:'Pulmonary edema\nPleuritis\nTachypnea'}]},
     {page:4,status:'NON_TEACHING',reason:'REFERENCES',blocks:[]}];
   const result=c.cneMaterialVisualPdfValidate_({pages},4);assert(result.success,JSON.stringify(result));assert.equal(result.chunks.length,2);assert(result.chunks[0].heading.startsWith('Page 2'));assert(result.chunks[0].text.includes('≥90'));assert(result.chunks[1].text.includes('Pleuritis'));
   assert(!c.cneMaterialVisualPdfValidate_({pages:pages.slice(0,3)},4).success);
   const broken=plain(pages);broken[1].blocks[0].text+='\n3 | 30-59';assert(!c.cneMaterialVisualPdfValidate_({pages:broken},4).success);
   const uncertain=plain(pages);uncertain[2].status='UNCERTAIN';assert(!c.cneMaterialVisualPdfValidate_({pages:uncertain},4).success);
   const wrong=plain(pages);wrong[2].page=2;assert(!c.cneMaterialVisualPdfValidate_({pages:wrong},4).success);
  }],
  ['ZIP34 native PDF explicit enablement and simple page count safety',()=>{
   c.PropertiesService={getScriptProperties:()=>({getProperty:()=>''})};
   c.UrlFetchApp={fetch:()=>{throw Error('No external request allowed in this test');}};
   assert.equal(c.cneMaterialVisualPdf_({},'CKD','CNE',{employeeId:'E'}).errorCode,'PDF_VISUAL_DISABLED');
   assert.equal(c.cneMaterialSimplePdfPageCount_({getDataAsString:()=>'/Type /Pages /Count 2 /Type /Page /Type /Page'}),2);
   assert.equal(c.cneMaterialSimplePdfPageCount_({getDataAsString:()=>'/ObjStm /Count 2 /Type /Page /Type /Page'}),0);
   assert.equal(c.cneMaterialSimplePdfPageCount_({getDataAsString:()=>'/Type /Pages /Count 3 /Type /Page /Type /Page'}),0);
  }],
  ['ZIP34 model cooldown and healthy preference scoped by key',()=>{
   const config={GEMINI_API_KEY:'TEST-A',GEMINI_MODEL_1:'gemini-3.5-flash-lite',GEMINI_MODEL_2:'gemini-3.6-flash',GEMINI_MODEL_3:'gemini-3.8-flash',GEMINI_MODEL_4:'gemini-2.5-flash',GEMINI_MODEL_5:'gemini-3-flash'};const props={getProperty:k=>config[k]||''};
   const cache=new Map();c.Utilities={DigestAlgorithm:{SHA_256:'SHA_256'},computeDigest:(_,key)=>key,base64EncodeWebSafe:x=>Buffer.from(x).toString('base64url')};c.CacheService={getScriptCache:()=>({get:k=>cache.get(k)?.value,put:(k,v,ttl)=>cache.set(k,{value:v,ttl})})};
   assert.deepEqual(plain(c.cneAiMaterialReviewModels_(props)),['gemini-3.6-flash','gemini-3.8-flash','gemini-3.5-flash-lite']);
   c.cneAiMaterialHealthRecord_(props,'gemini-3.6-flash',{success:false,errorCode:'AI_TEMPORARILY_UNAVAILABLE'});
   c.cneAiMaterialHealthRecord_(props,'gemini-3.5-flash-lite',{success:true});
   assert.deepEqual(plain(c.cneAiMaterialReviewModels_(props)),['gemini-3.5-flash-lite','gemini-3.8-flash']);
   assert([...cache.values()].some(x=>x.ttl===300));config.GEMINI_API_KEY='TEST-B';assert.equal(c.cneAiMaterialReviewModels_(props)[0],'gemini-3.6-flash');
  }],
  ['ZIP34 batch writes do not touch unrelated rows',()=>{
   const writes=[];const sheet={getRange:(row,col,n,w)=>({setValues:data=>writes.push({row,col,n,w,data:plain(data)})})};
   const rows=[{rowNumber:2,values:['first'],status:'SUCCESS'},{rowNumber:3,values:['second'],status:'AI_FLAGGED'},{rowNumber:5,values:['third'],status:'SUCCESS'}];
   c.cneAiMaterialWriteReviewColumns_(sheet,{clinicalkeywords:0,extractionstatus:1},rows);assert.equal(writes.length,4);assert(writes.every(x=>x.row+x.n<=4||x.row>=5));
  }],
  ['ZIP34 small V4 blueprint preserves all bounded evidence IDs',()=>{
   const rows=Array.from({length:21},(_,i)=>({sourceType:'UPLOADED_CNE',indexId:'IDX_CNE_FILE_V4_AABBCCDD_C'+(i+1),sectionHeading:'Assessment '+i,chunkText:'Nursing assessment requires monitoring renal function, electrolyte levels, fluid status and clinical findings. Evidence number '+i+'.'}));
   const picked=c.cneAiSelectTopicEvidence_(rows,true,'CKD');assert.equal(picked.length,21);const expanded=c.cneAiExpandObjectiveEvidence_(picked,rows,[]);assert.equal(expanded.evidence.length,21);assert(c.cneMaterialCurrentIndexId_('IDX_CNE_FILE_V3_AABBCCDD_C1'));assert(c.cneMaterialCurrentIndexId_('IDX_CNE_FILE_V4_AABBCCDD_C1'));
  }],
  ['ZIP34 no material review polling, neutral question action, consent bound to file',()=>{
   const api=fs.readFileSync(path.join(root,'src/services/api.ts'),'utf8');const review=api.slice(api.indexOf('static async completeCNEMaterialTextReview'),api.indexOf('static async getCNEAiGenerationProgress'));assert(!review.includes('setInterval'));
   const ui=fs.readFileSync(path.join(root,'src/components/cne/CNEQuestionsModal.tsx'),'utf8');const btn=ui.slice(ui.indexOf('onClick={() => void requestAiGeneration()}'),ui.indexOf('onClick={openQuestionBank}'));assert(btn.includes('bg-white')&&!btn.includes('bg-purple-700'));
   assert(gas.includes("String(params.expectedVisualFileId||'')!==driveFileId"));assert(api.includes('visualPdfConsent, expectedVisualFileId'));
  }]
 ];return fixtures;
}
module.exports={makeCases};if(require.main===module){const fixtures=makeCases(path.resolve(__dirname,'..'));for(const [name,test] of fixtures){test();console.log('PASS '+name);}console.log('ZIP34_MATERIAL '+JSON.stringify({checks:fixtures.length,passed:fixtures.length,mode:'mock and deterministic source tests; no live Gemini'}));}
