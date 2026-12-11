// Build-time only. Never fetch from the browser or expose environment variables.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const RELEASE = 'ZIP57A';
const QUIZ_RELEASE = 'ZIP57A';
const OLD_QUIZ = 'QuizPage-BNKr9auS.js';
const obsolete = /(?:\.format|\[['"]format['"]\])\s*\.replace\s*\(/;
function verifyProductionBuild(outDir) {
  const root = path.resolve(outDir);
  const read = rel => {
    assert(typeof rel === 'string' && rel.length && !path.isAbsolute(rel) && !rel.split(/[\\/]/).includes('..'), 'Invalid asset path');
    const file = path.resolve(root, rel);
    assert(file.startsWith(root + path.sep), 'Asset outside dist');
    assert(fs.existsSync(file) && fs.statSync(file).isFile() && fs.statSync(file).size > 0, 'Missing/empty build file: ' + rel);
    return fs.readFileSync(file);
  };
  assert(!fs.existsSync(path.join(root,'assets/CNE_ZIP55B_bun_lock.txt')), 'Remove temporary lockfile transfer TXT before deployment');
  const html = read('index.html').toString();
  assert(/<meta\s+name="cne-release"\s+content="ZIP57A"\s*\/?\s*>/.test(html), 'Wrong release HTML');
  const manifest = JSON.parse(read('.vite/manifest.json').toString());
  const entry = manifest['index.html'];
  assert(entry?.isEntry, 'Missing HTML entry in Vite manifest');
  const quiz = manifest['src/components/QuizPage.tsx'];
  assert(quiz?.isDynamicEntry && /^assets\/QuizPage-[^/]+\.js$/.test(quiz.file), 'Missing Quiz dynamic entry');
  const moduleScripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^\"]+)"[^>]*>/g)].map(m => m[1].replace(/^\//, ''));
  assert(moduleScripts.includes(entry.file), 'HTML references wrong entry bundle');
  const visited = new Set();
  function visit(key) {
    if (visited.has(key)) return;
    const chunk = manifest[key]; assert(chunk && typeof chunk.file === 'string', 'Missing manifest entry: ' + key);
    visited.add(key);
    read(chunk.file);
    for (const rel of [...(chunk.css || []), ...(chunk.assets || [])]) read(rel);
    for (const child of [...(chunk.imports || []), ...(chunk.dynamicImports || [])]) visit(child);
  }
  visit('index.html');
  assert(visited.has('src/components/QuizPage.tsx'), 'Quiz bundle is not reachable from HTML entry');
  const bytes = read(quiz.file), code = bytes.toString();
  assert(path.basename(quiz.file) !== OLD_QUIZ, 'Old reported Quiz bundle is still in use');
  assert(code.includes('data-cne-quiz-release') && code.includes(QUIZ_RELEASE), 'Quiz release marker missing');
  assert(code.includes('responseFormat') && code.includes('Response Format Performance'), 'Quiz result contract missing');
  assert(!obsolete.test(code), 'Obsolete format.replace expression in Quiz bundle');
  // Check the entrypoint's CSS/preload references, too.
  for (const m of html.matchAll(/<link\b[^>]*\bhref="(\/assets\/[^\"]+)"[^>]*>/g)) read(m[1].slice(1));
  return {release: RELEASE, entry: entry.file, quiz: quiz.file, quizSha256: crypto.createHash('sha256').update(bytes).digest('hex'), reachableManifestEntries: visited.size};
}
module.exports = {verifyProductionBuild};
if (require.main === module) {
  try { console.log('ZIP57A_PRODUCTION ' + JSON.stringify(verifyProductionBuild(process.argv[2] || path.join(__dirname, '..', 'dist')))); }
  catch (error) { console.error('ZIP57A_PRODUCTION_FAILED: ' + error.message); process.exitCode = 1; }
}
