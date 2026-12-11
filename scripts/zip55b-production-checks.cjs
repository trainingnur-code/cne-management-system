const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {verifyProductionBuild} = require('./verify-production-build.cjs');
const root = path.join(__dirname, '..');
const read = n => fs.readFileSync(path.join(root,n),'utf8');
const cases = [
 ['Current source has release markers and safe result labels', () => {
   const q=read('src/components/QuizPage.tsx');
   assert(q.includes('data-cne-quiz-release="ZIP57A"'));
   assert(q.includes('quizResultFormatLabel(f.responseFormat)'));
   assert(q.includes('quizResultFormatLabel(responseFormat(r.question))'));
   assert(!/\.format\s*\.replace\s*\(/.test(q));
   assert(read('index.html').includes('name="cne-release" content="ZIP57A"'));
   assert(JSON.parse(read('package.json')).scripts.build.includes('verify-production-build.cjs'));
 }],
 ['Valid manifest and release-marked compiled fixture accepted', d => { const v=verifyProductionBuild(d); assert.equal(v.release,'ZIP57A');assert.equal(v.quiz,'assets/QuizPage-new.js');assert.equal(v.reachableManifestEntries,3);assert.match(v.quizSha256,/^[a-f0-9]{64}$/); }],
 ['Old renderer rejected even if marker is present', d => { fs.appendFileSync(path.join(d,'assets/QuizPage-new.js'),' e.format.replace("_"," ");'); assert.throws(()=>verifyProductionBuild(d),/Obsolete/); }],
 ['Old or unmarked build rejected', d => { fs.writeFileSync(path.join(d,'assets/QuizPage-new.js'),'responseFormat; "Response Format Performance";');assert.throws(()=>verifyProductionBuild(d),/marker missing/); }],
 ['Missing dependency rejected', d => { fs.unlinkSync(path.join(d,'assets/vendor.js'));assert.throws(()=>verifyProductionBuild(d),/Missing\/empty/); }],
 ['Stale HTML rejected', d => { fs.writeFileSync(path.join(d,'index.html'),'<meta name="cne-release" content="ZIP55A"><script src="/assets/main.js"></script>');assert.throws(()=>verifyProductionBuild(d),/Wrong release HTML/); }],
 ['HTML entry mismatch rejected', d => { fs.writeFileSync(path.join(d,'index.html'),'<meta name="cne-release" content="ZIP57A"><script src="/assets/stale.js"></script>');assert.throws(()=>verifyProductionBuild(d),/wrong entry/); }],
 ['Unreachable Quiz bundle rejected', d => { const p=path.join(d,'.vite/manifest.json'),m=JSON.parse(fs.readFileSync(p));delete m['index.html'].dynamicImports;fs.writeFileSync(p,JSON.stringify(m));assert.throws(()=>verifyProductionBuild(d),/not reachable/); }],
];
function fixture(d){
  const put=(n,t)=>{const p=path.join(d,n);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,t);};
  put('index.html','<meta name="cne-release" content="ZIP57A"><script type="module" src="/assets/main.js"></script><link rel="stylesheet" href="/assets/main.css">');
  put('.vite/manifest.json',JSON.stringify({'index.html':{file:'assets/main.js',isEntry:true,css:['assets/main.css'],dynamicImports:['src/components/QuizPage.tsx']},'src/components/QuizPage.tsx':{file:'assets/QuizPage-new.js',isDynamicEntry:true,imports:['vendor']},vendor:{file:'assets/vendor.js'}}));
  put('assets/main.js','import("./QuizPage-new.js")');put('assets/QuizPage-new.js','const p={"data-cne-quiz-release":"ZIP57A",responseFormat:"SINGLE_SELECT",title:"Response Format Performance"};');put('assets/vendor.js','export {};');put('assets/main.css','body{}');
}
let passed=0;
for(const [name,test] of cases){const d=fs.mkdtempSync(path.join(os.tmpdir(),'zip55b-'));try{fixture(d);test(d);passed++;console.log('PASS '+name);}catch(e){console.error('FAIL '+name,e);}finally{fs.rmSync(d,{recursive:true,force:true});}}
console.log('ZIP55B_CHECKS '+JSON.stringify({checks:cases.length,passed}));if(passed!==cases.length)process.exitCode=1;
