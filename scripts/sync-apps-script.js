import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { readAppsScriptSource } from './apps-script-source.cjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const destPath = path.join(rootDir, 'src', 'backend', 'googleAppsScript.ts');
const codeGs = readAppsScriptSource(rootDir);

// Safely escape backslashes, backticks, and template interpolation for TypeScript template literal
const escaped = codeGs
  .replace(/\\/g, '\\\\')
  .replace(/`/g, '\\`')
  .replace(/\$\{/g, '\\${');

const fileContent = `/**
 * Google Apps Script Source Export
 * Authoritative sources: Code.gs + CneOperations.gs + CneQuestions.gs + CneAssessments.gs + Reports.gs
 * This file is automatically synchronized from Code.gs + CneOperations.gs + CneQuestions.gs + CneAssessments.gs + Reports.gs
 */
export const APPS_SCRIPT_SOURCE_CODE = \`${escaped}\`;

export const GOOGLE_APPS_SCRIPT_CODE = APPS_SCRIPT_SOURCE_CODE;
`;

fs.writeFileSync(destPath, fileContent, 'utf8');
console.log('Successfully synchronized Code.gs + CneOperations.gs + CneQuestions.gs + CneAssessments.gs + Reports.gs to ' + destPath);
