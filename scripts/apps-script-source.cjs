// Assemble the four core modules plus Reports.gs for the generated mirror and tests.
// Markers are comments in GAS; they preserve original source order for tooling.
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const SECTION_NAMES = ['ward-outcomes', 'analytics-attendance', 'deleted-archive'];

const CORE_FILES = Object.freeze(['Code.gs', 'CneOperations.gs', 'CneQuestions.gs', 'CneAssessments.gs']);
const APPS_SCRIPT_FILES = Object.freeze([...CORE_FILES, 'Reports.gs']);

function readCoreAppsScriptSource(root = ROOT) {
  return CORE_FILES.map(name => {
    const text = fs.readFileSync(path.join(root, name), 'utf8');
    if (!text.trim() || !text.endsWith('\n')) throw new Error('Missing, empty or incomplete Apps Script module: ' + name);
    return text;
  }).join('');
}

function readAppsScriptSource(root = ROOT) {
  const core = readCoreAppsScriptSource(root);
  const reports = fs.readFileSync(path.join(root, 'Reports.gs'), 'utf8');
  const sectionPattern = /^\/\/ @cne-report-section ([a-z-]+)\r?\n/gm;
  const insertPattern = /^\/\/ @cne-report-insert ([a-z-]+)\r?\n/gm;
  const sections = [...reports.matchAll(sectionPattern)];
  const inserts = [...core.matchAll(insertPattern)];
  const names = matches => matches.map(m => m[1]).join(',');
  if (sections[0]?.index !== 0 || names(sections) !== SECTION_NAMES.join(',') || names(inserts) !== SECTION_NAMES.join(',') || !reports.endsWith('\n')) {
    throw new Error('Apps Script split layout is invalid: preserve exactly one section and matching insertion marker for each report block.');
  }
  const bodies = new Map(sections.map((m, i) => [m[1], reports.slice(m.index + m[0].length, sections[i + 1]?.index ?? reports.length)]));
  for (const [name, body] of bodies) {
    if (!body.trim() || !body.endsWith('\n')) throw new Error('Missing or incomplete Apps Script report section: ' + name);
  }
  return core.replace(insertPattern, (_, name) => bodies.get(name));
}

module.exports = { CORE_FILES, APPS_SCRIPT_FILES, readCoreAppsScriptSource, readAppsScriptSource };
