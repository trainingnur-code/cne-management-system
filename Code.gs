/**
 * ============================================================================
 * CLINICAL NURSING EDUCATION (CNE) MANAGEMENT SYSTEM - GOOGLE APPS SCRIPT API
 * All India Institute of Medical Sciences, Rishikesh
 * Production Hardened, Zero-Backdoor, Server-Side Authorization & Concurrency Safe Engine
 * ============================================================================
 */

// Global Normalization Helper: Trim & Uppercase Employee ID as Pure String
function normalizeEmpId(id) {
  if (id === null || id === undefined) return '';
  return String(id).trim().toUpperCase();
}

// Seven canonical CNE values; legacy names from unreleased builds are not accepted.
// Backend has its own small allowlist because browser-supplied values are not trusted.
var CNE_TYPE_CONFIG = Object.freeze({
  CENTRAL: { prefix: 'C', workflow: 'SCHEDULED' },
  WARD_LEVEL: { prefix: 'W', workflow: 'SCHEDULED' },
  UNSCHEDULED_CENTRAL: { prefix: 'UC', workflow: 'RETROSPECTIVE' },
  UNSCHEDULED_WARD_LEVEL: { prefix: 'UW', workflow: 'RETROSPECTIVE' },
  EXTERNAL_OFFSITE: { prefix: 'UO', workflow: 'RETROSPECTIVE' },
  EXTERNAL_ONSITE: { prefix: 'UI', workflow: 'RETROSPECTIVE' },
  DEPARTMENTAL: { prefix: 'UD', workflow: 'RETROSPECTIVE' }
});
function normalizeCNEType(value) {
  return typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(CNE_TYPE_CONFIG, value) ? value : null;
}

// A single canonical lifecycle vocabulary. Unknown values must never be silently
// converted into Scheduled: a mistyped update could otherwise reopen a CNE.
function normalizeCNEStatus(statusStr) {
  if (statusStr === 'Scheduled' || statusStr === 'Completed' || statusStr === 'Canceled') return statusStr;
  return null;
}

// Formula Injection Prevention: Prepend apostrophe to user strings starting with =, +, -, @, \t, \r
function sanitizeCellInput(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  var str = String(val).trim();
  if (/^[=+\-@\t\r]/.test(str)) {
    return "'" + str;
  }
  return str;
}

// Performance Diagnostic Logger (Lightweight server-side timing, no secrets or sensitive data)
function logPerf(tag, startedAt, extra) {
  var elapsedMs = Date.now() - startedAt;
  /*ZIP53_STAGE*/ if (typeof _cnePerf53Stages!=='undefined' && _cnePerf53Stages && CNE_PERF53_TAGS_.indexOf(tag)>=0) _cnePerf53Stages[tag]=Math.max(0,elapsedMs);
  Logger.log('[PERF] ' + tag + ': ' + elapsedMs + 'ms' + (extra ? ' | ' + extra : ''));
  return elapsedMs;
}

// Request-level In-Memory Execution Caches (reset every request execution)
var _inMemoryRoleCache = {};
var _inMemoryOfficerMap = null;
var _executionRosterData = null;
var _officerHeaderMeta = null;
var _executionSpreadsheetCache = {};
var _executionCredentialCache = {};
var _executionOfficerById = {};
var _executionCneScheduleSnapshot = null;
var _executionScheduleParticipantRows = null;
var _executionQuizApprovedPool_ = null;
var _executionQuizScopedPools_ = Object.create(null);
var _roleHeaderMeta = null;
var _areaInchargeHeaderMeta = null;

// Global Configuration & Sheet Resolution (Strict separation: Officers Roster requires DROPDOWN_SPREADSHEET_ID)
function getSpreadsheet(type) {
  var requested = String(type || 'CNE').toUpperCase();
  var cacheKey = requested === 'OFFICERS' ? 'OFFICERS' : requested === 'QUESTION_BANK' ? 'QUESTION_BANK' : 'CNE';
  if (_executionSpreadsheetCache && _executionSpreadsheetCache[cacheKey]) {
    return _executionSpreadsheetCache[cacheKey];
  }

  var props = PropertiesService.getScriptProperties();
  var spreadsheet;

  if (cacheKey === 'OFFICERS') {
    var dropdownId = props.getProperty('DROPDOWN_SPREADSHEET_ID');
    if (!dropdownId || dropdownId.trim() === '') {
      throw new Error('DROPDOWN_SPREADSHEET_ID is not configured in Script Properties. Institutional roster lookup requires DROPDOWN_SPREADSHEET_ID to prevent reading operational CNE sheets.');
    }
    try {
      spreadsheet = SpreadsheetApp.openById(dropdownId.trim());
    } catch (e) {
      throw new Error('Could not open Employee Master spreadsheet with DROPDOWN_SPREADSHEET_ID: ' + e.message);
    }
  } else if (cacheKey === 'QUESTION_BANK') {
    var bankId = getQuestionBankSpreadsheetId_(props);
    try {
      spreadsheet = SpreadsheetApp.openById(bankId);
    } catch (e) {
      throw new Error('QUESTION_BANK_UNAVAILABLE: Cannot open the configured Question Bank spreadsheet. Check QUESTION_BANK_SPREADSHEET_ID and Apps Script account access.');
    }
  } else {
    var cneId = props.getProperty('CNE_SPREADSHEET_ID') || props.getProperty('SPREADSHEET_ID');
    if (!cneId || cneId.trim() === '') {
      throw new Error('CNE_SPREADSHEET_ID is not configured in Script Properties. Please configure the CNE Database Spreadsheet ID.');
    }
    try {
      spreadsheet = SpreadsheetApp.openById(cneId.trim());
    } catch (e) {
      throw new Error('Could not open CNE spreadsheet with CNE_SPREADSHEET_ID: ' + e.message);
    }
  }

  _executionSpreadsheetCache[cacheKey] = spreadsheet;
  return spreadsheet;
}

// Cache only the resolved configuration within this execution; handleRequest
// already resets this cache. Never substitute the operational database.
function getQuestionBankSpreadsheetId_(props) {
  if (_executionSpreadsheetCache.QUESTION_BANK_ID) return _executionSpreadsheetCache.QUESTION_BANK_ID;
  var settings = (props || PropertiesService.getScriptProperties()).getProperties();
  var id = String(settings.QUESTION_BANK_SPREADSHEET_ID || '').trim();
  if (!id || !/^[A-Za-z0-9_-]{1,150}$/.test(id)) {
    throw new Error('QUESTION_BANK_CONFIG: Set QUESTION_BANK_SPREADSHEET_ID to the spreadsheet ID (not the URL or tab gid) in Script Properties.');
  }
  var otherIds = [settings.CNE_SPREADSHEET_ID || settings.SPREADSHEET_ID, settings.DROPDOWN_SPREADSHEET_ID, settings.CNE_STAFF_COUNT_SPREADSHEET_ID];
  if (otherIds.some(function(other){return String(other || '').trim() === id;})) {
    throw new Error('QUESTION_BANK_CONFIG: QUESTION_BANK_SPREADSHEET_ID must identify a separate spreadsheet, not another configured database.');
  }
  _executionSpreadsheetCache.QUESTION_BANK_ID = id;
  return id;
}

function getCNESpreadsheet() {
  return getSpreadsheet('CNE');
}

/**
 * Setup Utility: Run this once in Apps Script Editor to generate strong random keys if missing
 */
function setupSecurityProperties() {
  var props = PropertiesService.getScriptProperties();
  var updated = [];
  
  if (!props.getProperty('SESSION_SECRET')) {
    var randomSecret = Utilities.getUuid() + '-' + Utilities.getUuid() + '-' + Date.now();
    props.setProperty('SESSION_SECRET', randomSecret);
    updated.push('SESSION_SECRET generated');
  }
  if (!props.getProperty('LOGIN_SESSION_SECRET_V2')) {
    props.setProperty('LOGIN_SESSION_SECRET_V2', Utilities.getUuid()+'-'+Utilities.getUuid());
    updated.push('LOGIN_SESSION_SECRET_V2 generated');
  }
  if (!props.getProperty('PASSWORD_PEPPER')) {
    var randomPepper = Utilities.getUuid() + '-pepper-' + Date.now();
    props.setProperty('PASSWORD_PEPPER', randomPepper);
    updated.push('PASSWORD_PEPPER generated');
  }
  if (!props.getProperty('OTP_SECRET')) {
    var randomOtpSecret = Utilities.getUuid() + '-otp-' + Utilities.getUuid() + '-' + Date.now();
    props.setProperty('OTP_SECRET', randomOtpSecret);
    updated.push('OTP_SECRET generated');
  }
  
  Logger.log(updated.length > 0 ? updated.join(', ') : 'All security properties already configured.');
}

/**
 * Runtime initialization barrier for security properties.
 * Fast path is lock-free after initialization. The slow path is serialized with ScriptLock,
 * preventing concurrent first requests from generating different secrets.
 */
var _cneAuthSettings = null;
function ensureRuntimeSecurityState_() {
  var props = PropertiesService.getScriptProperties();
  var settings = props.getProperties();
  var secretsReady = Boolean(
    String(settings.SESSION_SECRET || '').trim() &&
    String(settings.PASSWORD_PEPPER || '').trim() &&
    String(settings.OTP_SECRET || '').trim()
  );
  if (secretsReady) { _cneAuthSettings=settings; return; }

  var initLock = LockService.getScriptLock();
  try {
    initLock.waitLock(10000);
  } catch (e) {
    throw new Error('Server is busy initializing security state. Please try again.');
  }

  try {
    props = PropertiesService.getScriptProperties();
    settings = props.getProperties();
    secretsReady = Boolean(
      String(settings.SESSION_SECRET || '').trim() &&
      String(settings.PASSWORD_PEPPER || '').trim() &&
      String(settings.OTP_SECRET || '').trim()
    );
    if (!secretsReady) {
      setupSecurityProperties();
    }

    _cneAuthSettings=props.getProperties();
  } finally {
    initLock.releaseLock();
  }
}

// Authentication V2.1 final: Noble Hashes is the sole adaptive password engine.
// Pinned bundle, initialized lazily; password encoding and work factor unchanged.
var CNE_PASSWORD_ITERATIONS_ = 600000;
var _cneNoblePasswordEngine = null;
function cneNoblePasswordEngine_() {
  if (_cneNoblePasswordEngine) return _cneNoblePasswordEngine;
  // CNE_NOBLE_BUNDLE_START_V21
  /* @noble/hashes 1.8.0; registry integrity sha512-jCs9ldd7NwzpgXDIf6P3+NrHh9/sD6CQdxHyjQI+h/6rDNo88ypBxxz45UDuZHz9r3tNz7N/VInSVoVdtXEI4A==; bundle SHA-256 63192fdca7ef78be2c1927e47a9a4bd6cc373f1e0ed6e6de58be472b5bf93270
The MIT License (MIT)

Copyright (c) 2022 Paul Miller (https://paulmillr.com)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the “Software”), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
  */
var CneNobleBundle=(()=>{var F=Object.defineProperty;var q=Object.getOwnPropertyDescriptor;var z=Object.getOwnPropertyNames;var Q=Object.prototype.hasOwnProperty;var Y=(e,t)=>{for(var s in t)F(e,s,{get:t[s],enumerable:!0})},Z=(e,t,s,n)=>{if(t&&typeof t=="object"||typeof t=="function")for(let o of z(t))!Q.call(e,o)&&o!==s&&F(e,o,{get:()=>t[o],enumerable:!(n=q(t,o))||n.enumerable});return e};var $=e=>Z(F({},"__esModule",{value:!0}),e);var ct={};Y(ct,{derive:()=>it});/*! noble-hashes - MIT License (c) 2022 Paul Miller (paulmillr.com) */function tt(e){return e instanceof Uint8Array||ArrayBuffer.isView(e)&&e.constructor.name==="Uint8Array"}function m(e){if(!Number.isSafeInteger(e)||e<0)throw new Error("positive integer expected, got "+e)}function w(e,...t){if(!tt(e))throw new Error("Uint8Array expected");if(t.length>0&&!t.includes(e.length))throw new Error("Uint8Array expected of length "+t+", got length="+e.length)}function _(e){if(typeof e!="function"||typeof e.create!="function")throw new Error("Hash should be wrapped by utils.createHasher");m(e.outputLen),m(e.blockLen)}function B(e,t=!0){if(e.destroyed)throw new Error("Hash instance has been destroyed");if(t&&e.finished)throw new Error("Hash#digest() has already been called")}function W(e,t){w(e);let s=t.outputLen;if(e.length<s)throw new Error("digestInto() expects output buffer of length at least "+s)}function p(...e){for(let t=0;t<e.length;t++)e[t].fill(0)}function I(e){return new DataView(e.buffer,e.byteOffset,e.byteLength)}function u(e,t){return e<<32-t|e>>>t}var R=typeof Uint8Array.from([]).toHex=="function"&&typeof Uint8Array.fromHex=="function",et=Array.from({length:256},(e,t)=>t.toString(16).padStart(2,"0"));function j(e){if(w(e),R)return e.toHex();let t="";for(let s=0;s<e.length;s++)t+=et[e[s]];return t}var l={_0:48,_9:57,A:65,F:70,a:97,f:102};function O(e){if(e>=l._0&&e<=l._9)return e-l._0;if(e>=l.A&&e<=l.F)return e-(l.A-10);if(e>=l.a&&e<=l.f)return e-(l.a-10)}function C(e){if(typeof e!="string")throw new Error("hex string expected, got "+typeof e);if(R)return Uint8Array.fromHex(e);let t=e.length,s=t/2;if(t%2)throw new Error("hex string expected, got unpadded hex of length "+t);let n=new Uint8Array(s);for(let o=0,i=0;o<s;o++,i+=2){let r=O(e.charCodeAt(i)),c=O(e.charCodeAt(i+1));if(r===void 0||c===void 0){let f=e[i]+e[i+1];throw new Error('hex string expected, got non-hex character "'+f+'" at index '+i)}n[o]=r*16+c}return n}function K(e){if(typeof e!="string")throw new Error("string expected");return new Uint8Array(new TextEncoder().encode(e))}function U(e){return typeof e=="string"&&(e=K(e)),w(e),e}function D(e){return typeof e=="string"&&(e=K(e)),w(e),e}function M(e,t){if(t!==void 0&&{}.toString.call(t)!=="[object Object]")throw new Error("options should be object or undefined");return Object.assign(e,t)}var L=class{};function P(e){let t=n=>e().update(U(n)).digest(),s=e();return t.outputLen=s.outputLen,t.blockLen=s.blockLen,t.create=()=>e(),t}var k=class extends L{constructor(t,s){super(),this.finished=!1,this.destroyed=!1,_(t);let n=U(s);if(this.iHash=t.create(),typeof this.iHash.update!="function")throw new Error("Expected instance of class which extends utils.Hash");this.blockLen=this.iHash.blockLen,this.outputLen=this.iHash.outputLen;let o=this.blockLen,i=new Uint8Array(o);i.set(n.length>o?t.create().update(n).digest():n);for(let r=0;r<i.length;r++)i[r]^=54;this.iHash.update(i),this.oHash=t.create();for(let r=0;r<i.length;r++)i[r]^=106;this.oHash.update(i),p(i)}update(t){return B(this),this.iHash.update(t),this}digestInto(t){B(this),w(t,this.outputLen),this.finished=!0,this.iHash.digestInto(t),this.oHash.update(t),this.oHash.digestInto(t),this.destroy()}digest(){let t=new Uint8Array(this.oHash.outputLen);return this.digestInto(t),t}_cloneInto(t){t||(t=Object.create(Object.getPrototypeOf(this),{}));let{oHash:s,iHash:n,finished:o,destroyed:i,blockLen:r,outputLen:c}=this;return t=t,t.finished=o,t.destroyed=i,t.blockLen=r,t.outputLen=c,t.oHash=s._cloneInto(t.oHash),t.iHash=n._cloneInto(t.iHash),t}clone(){return this._cloneInto()}destroy(){this.destroyed=!0,this.oHash.destroy(),this.iHash.destroy()}},T=(e,t,s)=>new k(e,t).update(s).digest();T.create=(e,t)=>new k(e,t);function st(e,t,s,n){_(e);let o=M({dkLen:32,asyncTick:10},n),{c:i,dkLen:r,asyncTick:c}=o;if(m(i),m(r),m(c),i<1)throw new Error("iterations (c) should be >= 1");let f=D(t),a=D(s),d=new Uint8Array(r),h=T.create(e,f),x=h._cloneInto().update(a);return{c:i,dkLen:r,asyncTick:c,DK:d,PRF:h,PRFSalt:x}}function nt(e,t,s,n,o){return e.destroy(),t.destroy(),n&&n.destroy(),p(o),s}function N(e,t,s,n){let{c:o,dkLen:i,DK:r,PRF:c,PRFSalt:f}=st(e,t,s,n),a,d=new Uint8Array(4),h=I(d),x=new Uint8Array(c.outputLen);for(let b=1,A=0;A<i;b++,A+=c.outputLen){let g=r.subarray(A,A+c.outputLen);h.setInt32(0,b,!1),(a=f._cloneInto(a)).update(d).digestInto(x),g.set(x.subarray(0,g.length));for(let V=1;V<o;V++){c._cloneInto(a).update(x).digestInto(x);for(let E=0;E<g.length;E++)g[E]^=x[E]}}return nt(c,f,r,a,x)}function ot(e,t,s,n){if(typeof e.setBigUint64=="function")return e.setBigUint64(t,s,n);let o=BigInt(32),i=BigInt(4294967295),r=Number(s>>o&i),c=Number(s&i),f=n?4:0,a=n?0:4;e.setUint32(t+f,r,n),e.setUint32(t+a,c,n)}function v(e,t,s){return e&t^~e&s}function J(e,t,s){return e&t^e&s^t&s}var S=class extends L{constructor(t,s,n,o){super(),this.finished=!1,this.length=0,this.pos=0,this.destroyed=!1,this.blockLen=t,this.outputLen=s,this.padOffset=n,this.isLE=o,this.buffer=new Uint8Array(t),this.view=I(this.buffer)}update(t){B(this),t=U(t),w(t);let{view:s,buffer:n,blockLen:o}=this,i=t.length;for(let r=0;r<i;){let c=Math.min(o-this.pos,i-r);if(c===o){let f=I(t);for(;o<=i-r;r+=o)this.process(f,r);continue}n.set(t.subarray(r,r+c),this.pos),this.pos+=c,r+=c,this.pos===o&&(this.process(s,0),this.pos=0)}return this.length+=t.length,this.roundClean(),this}digestInto(t){B(this),W(t,this),this.finished=!0;let{buffer:s,view:n,blockLen:o,isLE:i}=this,{pos:r}=this;s[r++]=128,p(this.buffer.subarray(r)),this.padOffset>o-r&&(this.process(n,0),r=0);for(let h=r;h<o;h++)s[h]=0;ot(n,o-8,BigInt(this.length*8),i),this.process(n,0);let c=I(t),f=this.outputLen;if(f%4)throw new Error("_sha2: outputLen should be aligned to 32bit");let a=f/4,d=this.get();if(a>d.length)throw new Error("_sha2: outputLen bigger than state");for(let h=0;h<a;h++)c.setUint32(4*h,d[h],i)}digest(){let{buffer:t,outputLen:s}=this;this.digestInto(t);let n=t.slice(0,s);return this.destroy(),n}_cloneInto(t){t||(t=new this.constructor),t.set(...this.get());let{blockLen:s,buffer:n,length:o,finished:i,destroyed:r,pos:c}=this;return t.destroyed=r,t.finished=i,t.length=o,t.pos=c,o%s&&t.buffer.set(n),t}clone(){return this._cloneInto()}},y=Uint32Array.from([1779033703,3144134277,1013904242,2773480762,1359893119,2600822924,528734635,1541459225]);var rt=Uint32Array.from([1116352408,1899447441,3049323471,3921009573,961987163,1508970993,2453635748,2870763221,3624381080,310598401,607225278,1426881987,1925078388,2162078206,2614888103,3248222580,3835390401,4022224774,264347078,604807628,770255983,1249150122,1555081692,1996064986,2554220882,2821834349,2952996808,3210313671,3336571891,3584528711,113926993,338241895,666307205,773529912,1294757372,1396182291,1695183700,1986661051,2177026350,2456956037,2730485921,2820302411,3259730800,3345764771,3516065817,3600352804,4094571909,275423344,430227734,506948616,659060556,883997877,958139571,1322822218,1537002063,1747873779,1955562222,2024104815,2227730452,2361852424,2428436474,2756734187,3204031479,3329325298]),H=new Uint32Array(64),G=class extends S{constructor(t=32){super(64,t,8,!1),this.A=y[0]|0,this.B=y[1]|0,this.C=y[2]|0,this.D=y[3]|0,this.E=y[4]|0,this.F=y[5]|0,this.G=y[6]|0,this.H=y[7]|0}get(){let{A:t,B:s,C:n,D:o,E:i,F:r,G:c,H:f}=this;return[t,s,n,o,i,r,c,f]}set(t,s,n,o,i,r,c,f){this.A=t|0,this.B=s|0,this.C=n|0,this.D=o|0,this.E=i|0,this.F=r|0,this.G=c|0,this.H=f|0}process(t,s){for(let h=0;h<16;h++,s+=4)H[h]=t.getUint32(s,!1);for(let h=16;h<64;h++){let x=H[h-15],b=H[h-2],A=u(x,7)^u(x,18)^x>>>3,g=u(b,17)^u(b,19)^b>>>10;H[h]=g+H[h-7]+A+H[h-16]|0}let{A:n,B:o,C:i,D:r,E:c,F:f,G:a,H:d}=this;for(let h=0;h<64;h++){let x=u(c,6)^u(c,11)^u(c,25),b=d+x+v(c,f,a)+rt[h]+H[h]|0,g=(u(n,2)^u(n,13)^u(n,22))+J(n,o,i)|0;d=a,a=f,f=c,c=r+b|0,r=i,i=o,o=n,n=b+g|0}n=n+this.A|0,o=o+this.B|0,i=i+this.C|0,r=r+this.D|0,c=c+this.E|0,f=f+this.F|0,a=a+this.G|0,d=d+this.H|0,this.set(n,o,i,r,c,f,a,d)}roundClean(){p(H)}destroy(){this.set(0,0,0,0,0,0,0,0),p(this.buffer)}};var X=P(()=>new G);function it(e,t,s){return j(N(X,C(e),C(t),{c:s,dkLen:32}))}return $(ct);})();
  // CNE_NOBLE_BUNDLE_END_V21
  if (typeof CneNobleBundle === 'undefined' || typeof CneNobleBundle.derive !== 'function') {
    throw new Error('Password hashing engine unavailable.');
  }
  _cneNoblePasswordEngine = CneNobleBundle;
  return _cneNoblePasswordEngine;
}
function cnePbkdf2_(keyHex, saltHex, iterations) {
  // Exact bytes: the HMAC-peppered password is 32 bytes, salt is 16 bytes, output is 32 bytes.
  if (typeof keyHex !== 'string' || typeof saltHex !== 'string' ||
      !/^[0-9a-f]{64}$/.test(keyHex) || !/^[0-9a-f]{32}$/.test(saltHex) ||
      !Number.isSafeInteger(iterations) || iterations < 1 || iterations > CNE_PASSWORD_ITERATIONS_) {
    throw new Error('Invalid PBKDF2 input.');
  }
  return cneNoblePasswordEngine_().derive(keyHex, saltHex, iterations);
}
function cnePasswordKey_(password) {
  var pepper = PropertiesService.getScriptProperties().getProperty('PASSWORD_PEPPER');
  if (!pepper || !pepper.trim()) throw new Error('PASSWORD_PEPPER is not configured.');
  return Utilities.computeHmacSha256Signature('CNE-password-v2:' + password, pepper.trim())
    .map(function(b){return ('0'+(b&255).toString(16)).slice(-2);}).join('');
}
function cneAdaptivePasswordHash_(password,salt) {
  if (!/^[0-9a-f]{32}$/.test(salt)) throw new Error('Invalid password salt.');
  return 'pbkdf2-sha256$'+CNE_PASSWORD_ITERATIONS_+'$'+cnePbkdf2_(cnePasswordKey_(password),salt,CNE_PASSWORD_ITERATIONS_);
}
// Only the current password format is supported. Unsupported records require OTP setup/reset.
function cneHasCurrentPassword_(record) {
  return !!(record && typeof record.passwordHash === 'string' && typeof record.passwordSalt === 'string' &&
    /^pbkdf2-sha256\$600000\$[0-9a-f]{64}$/.test(record.passwordHash) && /^[0-9a-f]{32}$/.test(record.passwordSalt));
}
function cneVerifyPassword_(password,record) {
  if (!cneHasCurrentPassword_(record)) return false;
  return timingSafeEqual(cneAdaptivePasswordHash_(password,record.passwordSalt),record.passwordHash);
}
function cnePreparePassword_(password) {
  var salt=Utilities.getUuid().replace(/-/g,'').toLowerCase();
  return {salt:salt,hash:cneAdaptivePasswordHash_(password,salt)};
}
function cneSameCredential_(a,b) {
  return a && b && a.passwordVersion===b.passwordVersion && a.passwordHash===b.passwordHash && a.passwordSalt===b.passwordSalt && a.accountStatus===b.accountStatus;
}
// Login-only key and revocation state; QR and OTP signing keys are not changed.
var CNE_AUTH_SESSION_AGE_=24*60*60*1000;
function cneAuthState_(fresh) {
  if (fresh || !_cneAuthSettings) _cneAuthSettings=PropertiesService.getScriptProperties().getProperties();
  return _cneAuthSettings;
}
function cneAuthEmployeeKey_(id) {return 'CNE_AUTH_EMP_V2_'+encodeURIComponent(normalizeEmpId(id));}
function cneAuthNonceKey_(nonce) {return 'CNE_AUTH_NONCE_V2_'+String(nonce).split('~')[0];}
function cneSessionAllowed_(session,settings) {
  if (!settings.LOGIN_SESSION_SECRET_V2 || !session || !session.issuedAt || !session.sessionNonce) return false;
  var now=Date.now();
  if (now-session.issuedAt>=CNE_AUTH_SESSION_AGE_ || session.issuedAt>now+300000) return false;
  var globalMarker=String(settings.CNE_AUTH_GLOBAL_V2||'0'), employeeMarker=settings[cneAuthEmployeeKey_(session.employeeId)];
  return session.globalGeneration===globalMarker &&
    (!employeeMarker || session.employeeGeneration===String(employeeMarker)) &&
    !Object.prototype.hasOwnProperty.call(settings,cneAuthNonceKey_(session.sessionNonce));
}
// Must be called while holding ScriptLock. No cache-only revocation state.
function cneRevokeLoginSessions_(mode,employeeId,session) {
  var props=PropertiesService.getScriptProperties(), state=props.getProperties(), now=Date.now();
  // Future issuance is never more than five minutes; retain markers until all affected tokens expire.
  Object.keys(state).forEach(function(key){
    if (key.indexOf('CNE_AUTH_EMP_V2_')===0 && Number(state[key])+CNE_AUTH_SESSION_AGE_+300000<now) props.deleteProperty(key);
    if (key.indexOf('CNE_AUTH_NONCE_V2_')===0 && Number(state[key])<now) props.deleteProperty(key);
  });
  if(mode==='EMPLOYEES') {
    var updates={}; (employeeId||[]).forEach(function(id){if(normalizeEmpId(id)){var k=cneAuthEmployeeKey_(id);updates[k]=String(Math.max(now,Number(state[k]||0)+1));}});
    if(Object.keys(updates).length)props.setProperties(updates); _cneAuthSettings=null;return;
  }
  var key=mode==='ALL'?'CNE_AUTH_GLOBAL_V2':mode==='EMPLOYEE'?cneAuthEmployeeKey_(employeeId):cneAuthNonceKey_(session.sessionNonce);
  var value=mode==='CURRENT'?session.issuedAt+CNE_AUTH_SESSION_AGE_+300000:Math.max(now,Number(state[key]||0)+1);
  // Fail closed on property write failure; never silently evict a live revocation.
  props.setProperty(key,String(value)); _cneAuthSettings=null;
}
function handleSessionSecurityAction_(params,session,mode) {
  if (!session) return {success:false,errorCode:'UNAUTHORIZED',message:'Please sign in again.'};
  if (mode!=='CURRENT') {var denied=requireAdmin(session);if(denied)return denied;}
  var target=normalizeEmpId(params.targetEmployeeId);
  if (mode==='EMPLOYEE' && (!target || target.length>100 || !/^[A-Z0-9_.\/-]+$/.test(target))) return {success:false,message:'Enter a valid Employee ID.'};
  if (mode==='ALL' && params.confirmation!=='LOG OUT ALL') return {success:false,message:'Explicit confirmation is required.'};
  var lock=LockService.getScriptLock();try{lock.waitLock(10000);}catch(e){return {success:false,errorCode:'SERVER_BUSY',message:'Server is busy. Please retry.'};}
  try {
    var check=refreshMutationSession(session);if(!check.success)return check;
    if (mode==='EMPLOYEE' && !findOfficerByIdFresh_(target)) return {success:false,message:'Employee ID not found.'};
    cneRevokeLoginSessions_(mode,target,session);
    logAuditAction('SESSION_REVOKE_'+mode,session.employeeId,mode==='EMPLOYEE'?'Target employee: '+target:'Login sessions only','SUCCESS');
    return {success:true,message:'Login session revocation completed.'};
  } finally {lock.releaseLock();}
}

function generateSessionToken(employeeId, credentialRecord, roleSnapshot) {
  var normId = normalizeEmpId(employeeId);
  // Login already holds an authoritative credential row under ScriptLock.
  // Reuse it when supplied instead of scanning Auth_Credentials a second time.
  var credential = credentialRecord && normalizeEmpId(credentialRecord.employeeId) === normId
    ? credentialRecord
    : getAuthCredentialRecord(normId);
  if (!credential || credential.accountStatus === 'INACTIVE' || !credential.passwordHash || !credential.passwordSalt) {
    throw new Error('Active credentials are required before a session can be issued.');
  }
  var passwordVersion = parseInt(credential.passwordVersion || '0', 10);
  if (!passwordVersion || passwordVersion < 1) throw new Error('Password version is unavailable for this account.');
  var securityState=cneAuthState_(true);
  if (!securityState.LOGIN_SESSION_SECRET_V2) {
    var loginSecret=Utilities.getUuid()+'-'+Utilities.getUuid();
    PropertiesService.getScriptProperties().setProperty('LOGIN_SESSION_SECRET_V2',loginSecret);
    securityState.LOGIN_SESSION_SECRET_V2=loginSecret;
  }
  var timestamp = Date.now();
  // The role snapshot is validated once at login. Encoding is not encryption;
  // the signature prevents a browser from changing the embedded role/areas.
  var roleInfo = roleSnapshot || getUserRoleInfo(normId, true);
  var role = String(roleInfo.role || 'EMPLOYEE').trim().toUpperCase();
  if (['ADMIN', 'AREA_INCHARGE', 'EMPLOYEE'].indexOf(role) < 0) throw new Error('Invalid session role.');
  var assignedAreas = Array.isArray(roleInfo.assignedAreas) ? roleInfo.assignedAreas :
    String(roleInfo.assignedArea || '').split(/[,;\n]+/);
  assignedAreas = role === 'ADMIN' ? [] : assignedAreas.map(function(a) { return String(a || '').trim(); }).filter(Boolean).slice(0, 100);
  var claims = JSON.stringify({ role: role, assignedAreas: assignedAreas, globalGeneration:String(securityState.CNE_AUTH_GLOBAL_V2||'0'), employeeGeneration:String(securityState[cneAuthEmployeeKey_(normId)]||'0') });
  if (claims.length > 4096) throw new Error('Session role snapshot is too large.');
  var encodedClaims = Utilities.base64EncodeWebSafe(claims, Utilities.Charset.UTF_8);
  var nonce = Utilities.getUuid().replace(/-/g, '') + '~' + encodedClaims;
  var secret = securityState.LOGIN_SESSION_SECRET_V2;
  if (!secret || !secret.trim()) throw new Error('Login signing key is not configured.');
  var payload = normId + ':' + timestamp + ':' + nonce + ':' + passwordVersion;
  var sigBytes = Utilities.computeHmacSha256Signature(payload, secret.trim());
  var signature = sigBytes.map(function(b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
  return payload + ':' + signature;
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length) return false;
  var result = 0;
  for (var i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

function verifySession(token, employeeId) {
  var startedAt = Date.now();
  if (!token || String(token).length > 8192) return null;
  var parts = String(token).split(':');
  if (parts.length !== 5) return null;
  var verifiedEmpId = normalizeEmpId(parts[0]);
  var timestamp = Number(parts[1]);
  var nonce = String(parts[2] || '');
  var tokenPasswordVersion = Number(parts[3]);
  var receivedSig = String(parts[4] || '');
  if (!verifiedEmpId || (employeeId && verifiedEmpId !== normalizeEmpId(employeeId))) return null;
  var now = Date.now();
  var SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;
  if (!Number.isSafeInteger(timestamp) || !Number.isSafeInteger(tokenPasswordVersion) || tokenPasswordVersion < 1 ||
      now - timestamp >= SESSION_MAX_AGE_MS || timestamp > now + 300000) return null;
  if (!/^[0-9a-f]{32}~[A-Za-z0-9_\-=]+$/.test(nonce)) return null;
  var securityState=cneAuthState_(false);
  var secret=securityState.LOGIN_SESSION_SECRET_V2;
  if (!secret || !secret.trim()) return null;
  var expectedPayload = parts[0] + ':' + parts[1] + ':' + nonce + ':' + parts[3];
  var sigBytes = Utilities.computeHmacSha256Signature(expectedPayload, secret.trim());
  var expectedSig = sigBytes.map(function(b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
  if (!timingSafeEqual(receivedSig, expectedSig)) return null;
  try {
    var encodedClaims = nonce.split('~')[1];
    var claimsText = Utilities.newBlob(Utilities.base64DecodeWebSafe(encodedClaims)).getDataAsString('UTF-8');
    var claims = JSON.parse(claimsText);
    var authClaims={employeeId:verifiedEmpId,issuedAt:timestamp,sessionNonce:nonce,globalGeneration:claims.globalGeneration,employeeGeneration:claims.employeeGeneration};
    if (!cneSessionAllowed_(authClaims,securityState)) return null;
    var role = String(claims.role || '').trim().toUpperCase();
    if (['ADMIN', 'AREA_INCHARGE', 'EMPLOYEE'].indexOf(role) < 0 || !Array.isArray(claims.assignedAreas)) return null;
    if (claims.assignedAreas.length > 100 || claims.assignedAreas.some(function(a) { return typeof a !== 'string' || a.length > 200; })) return null;
    var assignedAreas = role === 'ADMIN' ? [] : claims.assignedAreas;
    try { logPerf('verifySession [stateless]', startedAt, 'id: ' + verifiedEmpId); } catch (logError) {}
    return {
      employeeId: verifiedEmpId,
      role: role,
      assignedArea: assignedAreas.join(', '),
      assignedAreas: assignedAreas,
      passwordVersion: tokenPasswordVersion, issuedAt:timestamp, sessionNonce:nonce, globalGeneration:claims.globalGeneration, employeeGeneration:claims.employeeGeneration
    };
  } catch (e) {
    return null;
  }
}

/**
 * 1. Reusable ADMIN Authorization Helper
 * Enforces strict server-side ADMIN authorization checking.
 */
function requireAdmin(session) {
  if (!session) {
    return {
      success: false,
      errorCode: 'UNAUTHORIZED',
      message: 'Authentication required. Please sign in.'
    };
  }

  if (String(session.role || '').toUpperCase() !== 'ADMIN') {
    return {
      success: false,
      errorCode: 'FORBIDDEN',
      message: 'Administrator privileges are required for this action.'
    };
  }

  return null;
}

/**
 * Option A: reuse verified stateless session claims for protected mutations.
 * The request already passed signed-token validation in verifySession().
 * Reuse those verified claims in mutation handlers too: no repeat Officers,
 * Auth_Credentials or Role reads until the user signs in again.
 * Credential-change handlers still independently check current passwords.
 * Login revocation is enforced without authentication sheet reads. Direct sheet edits
 * require a manual emergency revocation or fresh login.
 */
function refreshMutationSession(session) {
  if (!session || !session.employeeId ||
      ['ADMIN', 'AREA_INCHARGE', 'EMPLOYEE'].indexOf(String(session.role || '').toUpperCase()) < 0) {
    return { success: false, errorCode: 'UNAUTHORIZED', message: 'Please sign in again.' };
  }
  if (session.issuedAt && !cneSessionAllowed_(session,cneAuthState_(true))) return {success:false,errorCode:'UNAUTHORIZED',message:'Your session was revoked. Please sign in again.'};
  return { success: true, session: session };
}

function requireFreshAdminMutation(session) {
  var refreshed = refreshMutationSession(session);
  if (!refreshed.success) return refreshed;
  var adminError = requireAdmin(refreshed.session);
  if (adminError) return adminError;
  return { success: true, session: refreshed.session };
}

function revalidateCneMutation_(session, cneId, authorizationMode, allowClosed) {
  var refreshed = refreshMutationSession(session);
  if (!refreshed.success) return refreshed;
  var freshSession = refreshed.session;
  var record = getCNEScheduleRecord(cneId);
  if (!record) return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };

  var authErr = null;
  if (authorizationMode === 'QUESTION') {
    authErr = checkQuestionManagementAuthorized(freshSession, record);
  } else if (authorizationMode === 'ACTION') {
    authErr = checkCNEActionAuthorized(freshSession, record);
  } else {
    authErr = checkCNEAuthorized(freshSession, record.area, record.cneType);
  }
  if (authErr) return authErr;

  var status = normalizeCNEStatus(record.status);
  if (!allowClosed && (status === 'Completed' || status === 'Canceled')) {
    return {
      success: false,
      errorCode: 'CNE_CLOSED',
      message: status === 'Canceled'
        ? 'This CNE has been canceled. This operation is disabled.'
        : 'This CNE has already been finalized. This operation is disabled.'
    };
  }
  return { success: true, session: freshSession, record: record, status: status };
}

/**
 * Audit Logger (Strictly Non-Destructive to Data Sheets)
 */
function logAuditAction(action, employeeId, details, status, executionContext) {
  try {
    var auditLayout={},auditSheet;
    if(executionContext&&executionContext.aiAuditLayout63){auditSheet=executionContext.aiAuditLayout63.sheet;auditLayout.value=executionContext.aiAuditLayout63.layout;}
    else {auditSheet=getOrCreateSheet('Audit_Log',null,auditLayout);if(executionContext&&auditLayout.value)executionContext.aiAuditLayout63={sheet:auditSheet,layout:auditLayout.value};}
    cneAppendHeaderRows_(auditSheet,CNE_SHEET_HEADERS['Audit_Log'],[[
      new Date().toISOString(),action||'',normalizeEmpId(employeeId),
      sanitizeCellInput(details||''),status||'SUCCESS'
    ]],auditLayout.value);
  } catch (e) {
    console.warn('Audit log write error: ' + e.message);
  }
}

/**
 * Batch Audit Logger (Writes all audit records in one setValues call)
 */
function logAuditActionsBatch(entries, executionContext) {
  if (!entries || !entries.length) return;
  try {
    var auditLayout={},auditSheet;
    if(executionContext&&executionContext.aiAuditLayout63){auditSheet=executionContext.aiAuditLayout63.sheet;auditLayout.value=executionContext.aiAuditLayout63.layout;}
    else {auditSheet=getOrCreateSheet('Audit_Log',null,auditLayout);if(executionContext&&auditLayout.value)executionContext.aiAuditLayout63={sheet:auditSheet,layout:auditLayout.value};}
    var nowIso = new Date().toISOString();
    var rows = [];
    for (var a = 0; a < entries.length; a++) {
      var entry = entries[a] || {};
      rows.push([
        entry.timestamp || nowIso,
        entry.action || '',
        normalizeEmpId(entry.employeeId),
        sanitizeCellInput(entry.details || ''),
        entry.status || 'SUCCESS'
      ]);
    }
    if (rows.length > 0) {
      cneAppendHeaderRows_(auditSheet,CNE_SHEET_HEADERS['Audit_Log'],rows,auditLayout.value);
    }
  } catch (e) {
    console.warn('Batch audit log write error: ' + e.message);
  }
}

/**
 * Performance/concurrency helpers.
 * These helpers never replace authoritative mutation-time ScriptLock checks.
 * They only reduce the amount of work performed while the global lock is held.
 */
function findExactRowInColumn_(sheet, zeroBasedColumnIndex, value, startRow) {
  if (!sheet || zeroBasedColumnIndex === undefined || zeroBasedColumnIndex < 0) return -1;
  var firstRow = Math.max(1, Number(startRow) || 2);
  var lastRow = sheet.getLastRow();
  if (lastRow < firstRow) return -1;
  var needle = String(value === null || value === undefined ? '' : value).trim();
  if (!needle) return -1;
  var range = sheet.getRange(firstRow, zeroBasedColumnIndex + 1, lastRow - firstRow + 1, 1);
  if (range && typeof range.createTextFinder === 'function') {
    try {
      var match = range
        .createTextFinder(needle)
        .matchEntireCell(true)
        .matchCase(false)
        .findNext();
      return match ? match.getRow() : -1;
    } catch (e) {
      // Fall through to values scan
    }
  }
  var vals = range.getValues();
  var upperNeedle = needle.toUpperCase();
  for (var vi = 0; vi < vals.length; vi++) {
    if (String(vals[vi][0] || '').trim().toUpperCase() === upperNeedle) {
      return firstRow + vi;
    }
  }
  return -1;
}

function findExactRowsInColumn_(sheet, zeroBasedColumnIndex, value, startRow) {
  if (!sheet || zeroBasedColumnIndex === undefined || zeroBasedColumnIndex < 0) return [];
  var firstRow = Math.max(1, Number(startRow) || 2);
  var lastRow = sheet.getLastRow();
  if (lastRow < firstRow) return [];
  var needle = String(value === null || value === undefined ? '' : value).trim();
  if (!needle) return [];
  var range = sheet.getRange(firstRow, zeroBasedColumnIndex + 1, lastRow - firstRow + 1, 1);
  if (range && typeof range.createTextFinder === 'function') {
    try {
      var matches = range
        .createTextFinder(needle)
        .matchEntireCell(true)
        .matchCase(false)
        .findAll();
      return (matches || []).map(function(m) { return m.getRow(); });
    } catch (e) {
      // Fall through to values scan
    }
  }
  var vals = range.getValues();
  var upperNeedle = needle.toUpperCase();
  var rowIndices = [];
  for (var vi = 0; vi < vals.length; vi++) {
    if (String(vals[vi][0] || '').trim().toUpperCase() === upperNeedle) {
      rowIndices.push(firstRow + vi);
    }
  }
  return rowIndices;
}

/**
 * Read rows for one CNE without downloading an entire participant/question sheet.
 * Search only the CNE ID column, then read bounded blocks of matched rows.
 * Nearby matches are fetched together; widely separated records are not joined
 * into one enormous data range. Read-only: no ScriptLock is necessary.
 *
 * Returns row arrays starting at firstColumn (1-based), in physical row order.
 * Callers must still perform their normal authorization and business filtering.
 */
function readMatchedCneRows_(sheet, cneIdColumn, cneId, firstColumn, columnCount) {
  var matches = findExactRowsInColumn_(sheet, cneIdColumn, cneId, 2);
  if (!matches.length) return [];
  matches.sort(function(a, b) { return a - b; });
  var target = String(cneId || '').trim().toUpperCase();
  var result = [];
  var start = matches[0];
  var end = start;
  var matched = {};
  var normalizedColumn = Number(cneIdColumn) + 1;
  var columnOffset = normalizedColumn - firstColumn;
  if (columnOffset < 0 || columnOffset >= columnCount) {
    throw new Error('CNE ID column must be included in bounded row read.');
  }

  function flushWindow_() {
    var block = sheet.getRange(start, firstColumn, end - start + 1, columnCount).getValues();
    for (var offset = 0; offset < block.length; offset++) {
      if (!matched[start + offset]) continue;
      var row = block[offset];
      if (String(row[columnOffset] || '').trim().toUpperCase() === target) result.push(row);
    }
  }

  matched[start] = true;
  for (var i = 1; i < matches.length; i++) {
    var index = matches[i];
    if (index === end) continue;
    // Avoid a large sparse rectangular read or very many individual cell reads.
    if (index - end > 16 || index - start >= 250) {
      flushWindow_();
      start = index;
      end = index;
      matched = {};
    } else {
      end = index;
    }
    matched[index] = true;
  }
  flushWindow_();
  return result;
}

function markCNEQuestionsLockedCache_(cneId) {
  var norm = normalizeCneId(cneId);
  if (!norm) return;
  try {
    CacheService.getScriptCache().put('cne_questions_locked_' + norm, 'YES', 21600);
  } catch (e) {}
}

function isCNEQuestionsLockedCached_(cneId) {
  var norm = normalizeCneId(cneId);
  if (!norm) return false;
  try {
    return CacheService.getScriptCache().get('cne_questions_locked_' + norm) === 'YES';
  } catch (e) {
    return false;
  }
}

function findActiveQrTokenForCne_(cneId) {
  var target = normalizeCneId(cneId);
  if (!target) return null;
  var sheet = getQRTokensSheet();
  if (!sheet || sheet.getLastRow() <= 1) return null;
  var layout=cneHeaderLayout_(sheet,CNE_SHEET_HEADERS['QR_Tokens']);
  var rows = findExactRowsInColumn_(sheet, layout.positions[1], target, 2);
  for (var i = 0; i < rows.length; i++) {
    var row=cneReadHeaderRows_(sheet,layout.names,rows[i],1,layout)[0];
    var status = String(row[4] || 'ACTIVE').trim().toUpperCase();
    if (status === 'ACTIVE') {
      return { qrToken: String(row[0] || '').trim(), cneId: String(row[1] || '').trim() };
    }
  }
  return null;
}

function getPostTestAnswerSnapshot_(cneId) {
  var target = normalizeCneId(cneId);
  var qSheet = getQuestionsSheet();
  var cols = getQuestionColIndexes(qSheet);
  if (!target || !qSheet || qSheet.getLastRow() <= 1) {
    return { qSheet: qSheet, cols: cols, answerKeys: [], questionRowsToLock: [] };
  }

  // Find the CNE's rows first, then read one bounded block instead of the entire question sheet.
  var matchingRows = findExactRowsInColumn_(qSheet, cols.cneId, target, 2);
  if (!matchingRows.length) {
    return { qSheet: qSheet, cols: cols, answerKeys: [], questionRowsToLock: [] };
  }
  var minRow = Math.min.apply(null, matchingRows);
  var maxRow = Math.max.apply(null, matchingRows);
  var width = qSheet.getLastColumn();
  var qData = qSheet.getRange(minRow, 1, maxRow - minRow + 1, width).getValues();
  var answerKeys = [];
  var questionRowsToLock = [];

  for (var offset = 0; offset < qData.length; offset++) {
    var sheetRow = minRow + offset;
    var row = qData[offset];
    var qCne = String(row[cols.cneId] || '').trim().toUpperCase();
    var isFin = String(row[cols.isFinalized] || 'NO').toUpperCase() === 'YES';
    var qStatus = String(row[cols.status] || 'ACTIVE').trim().toUpperCase();
    if (qCne === target && isFin && qStatus !== 'INACTIVE' && qStatus !== 'REPLACED' && qStatus !== 'INCOMPLETE') {
      if(!cnePostRowValid111_(row,cols)||!String(row[cols.qId]||'').trim()||!String(row[cols.question]||'').trim()||['TEXT','IMAGE'].indexOf(String(row[cols.questionType]||'').trim().toUpperCase())<0||answerKeys.some(function(q){return q.id===String(row[cols.qId]||'');}))return {qSheet:qSheet,cols:cols,answerKeys:[],questionRowsToLock:[]};
      answerKeys.push({
        id: String(row[cols.qId] || ''),
        question: String(row[cols.question] || ''),
        correctOption:cnePostKey111_(row[cols.correctOption],row[cols.responseFormat],cnePostOptions111_(row,cols),false),
        responseFormat:cnePostFormat111_(row[cols.responseFormat]),
        explanation: String(row[cols.explanation] || ''),
        options:cnePostOptions111_(row,cols),
        questionType: String(row[cols.questionType]||'').trim().toUpperCase()==='IMAGE'?'IMAGE':'TEXT',
        imageFileId: String(row[cols.questionType]||'').trim().toUpperCase()==='IMAGE'?String(row[cols.imageFileId]||'').trim():''
      });
      questionRowsToLock.push(sheetRow);
    }
  }
  return { qSheet: qSheet, cols: cols, answerKeys: answerKeys, questionRowsToLock: questionRowsToLock };
}

function scorePostTestAnswers_(answerKeys, answers) {
  var score = 0;
  var detailedReview = [];
  for (var i = 0; i < answerKeys.length; i++) {
    var item = answerKeys[i];
    var submittedAns = String((answers || {})[item.id] || '').trim().toUpperCase();
    var format=cnePostFormat111_(item.responseFormat),key=cnePostKey111_(item.correctOption,format,item.options,false),normalized=cnePostKey111_(submittedAns,format,item.options,true);
    var isCorrect=key!==null&&normalized===key;
    if(normalized!==null)submittedAns=normalized;
    if (isCorrect) score++;
    detailedReview.push({
      questionId: item.id,
      question: item.question,
      userAnswer: submittedAns,
      correctAnswer: key||item.correctOption,
      responseFormat:format,
      isCorrect: isCorrect,
      explanation: item.explanation,
      options: item.options,
      questionType: item.questionType,
      imageFileId: item.imageFileId
    });
  }
  var total = answerKeys.length;
  var percentage = total > 0 ? Math.round((score / total) * 100) : 0;
  var passed = percentage >= 60;
  return {
    score: score,
    total: total,
    percentage: percentage,
    passed: passed,
    status: passed ? 'PASSED' : 'NEEDS_IMPROVEMENT',
    detailedReview: detailedReview
  };
}

function lockQuestionRowsBatch_(qSheet, questionRowsToLock, zeroBasedLockColumn) {
  if (!qSheet || !questionRowsToLock || !questionRowsToLock.length) return;
  var colLetter = cneColumnLetter_(Number(zeroBasedLockColumn) + 1);
  if (!colLetter) return;
  var a1 = questionRowsToLock.map(function(rowNum) { return colLetter + rowNum; });
  qSheet.getRangeList(a1).setValue('YES');
}

function hasCoordinatorContentRows_(sheet) {
  if (!sheet || sheet.getLastRow() <= 1) return false;
  var map = getHeaderMap(sheet);
  if (map['section'] === undefined) return false;
  var values = sheet.getRange(2, map['section'] + 1, sheet.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][0] || '').trim().toUpperCase() === 'COORDINATOR') return true;
  }
  return false;
}

/**
 * Handle HTTP GET / POST Requests
 */
function doGet(e) {
  // Public liveness only: do not enter the authenticated request router.
  var hasParameters = e && (e.queryString || (e.parameter && Object.keys(e.parameter).length));
  var result = hasParameters
    ? {success:false,errorCode:'METHOD_NOT_ALLOWED',message:'Use POST with a JSON request body.'}
    : {success:true,data:{service:'CNE',status:'reachable'}};
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  // The frontend already sends text/plain JSON. Reject URL-based credentials/actions.
  var valid = false;
  try {
    var body = JSON.parse(e && e.postData && e.postData.contents || '');
    valid = !!body && typeof body === 'object' && !Array.isArray(body) &&
      typeof body.action === 'string' && !!body.action.trim() &&
      !(e.queryString || (e.parameter && Object.keys(e.parameter).length));
  } catch (ignored) {}
  if (!valid) return ContentService.createTextOutput(JSON.stringify({success:false,
    errorCode:'INVALID_REQUEST',message:'POST requires a JSON action body without query parameters.'})).setMimeType(ContentService.MimeType.JSON);
  return handleRequest(e, 'POST');
}

/**
 * Main Request Router with Strict Server-Side Role Enforcement
 */
var _cnePerf53Stages = null;
var CNE_PERF53_TAGS_ = ["getCNEScheduleSnapshot [raw values]","getCNEScheduleSnapshot [duration display]","handleGetCNERecords [schedule snapshot]","handleGetCNERecords [officer name map]","handleGetCNERecords [participant projected read]","handleGetCNERecords [participant index]","handleGetCNERecords [authorized record assembly]","handleGetCNEAnalytics [schedule read]","handleGetCNEAnalytics [schedule aggregation]","handleGetCNEAnalytics [participant projected read]","handleGetCNEAnalytics [participant aggregation and output]","Quiz [dashboard summary]","Quiz [dashboard leaderboard]","Quiz [dashboard progress]","Quiz [dashboard insight]","Update CNE [input validation]","Update CNE [lock wait]","Update CNE [live validation and coverage]","Update CNE [record validation and assembly]","Update CNE [write]","Update CNE [audit]","Update CNE [projection]","Ward publish [input validation]","Ward publish [staffing master]","Ward publish [lock wait]","Ward publish [live validation]","Ward publish [receipt lookup]","Ward publish [ID allocation and row build]","Ward publish [write and flush]","Ward publish [receipt confirmation]","Ward publish [audit]","Ward publish [record projection]","Attendance remove [lock wait]","Attendance remove [live validation]","Attendance remove [roster and evidence]","Attendance remove [write and totals]","Attendance remove [audit]","Attendance add [input and employee validation]","Attendance add [lock wait]","Attendance add [live validation]","Attendance add [roster and duplicates]","Attendance add [write and totals]","Attendance add [audit]","handleGetHomeDashboard [impact]","handleGetHomeDashboard [today schedule]","handleGetHomeDashboard [CMS reads]","Ward publish [fresh session]","Ward publish [employee batch preparation]","Ward publish [fresh Area]","Ward publish [fresh Teaching Mode]","Ward publish [live employee and area authorization]","Create CNE [input validation]","Create CNE [staffing master]","Create CNE [lock wait]","Create CNE [live validation]","Create CNE [employee validation]","Create CNE [row preparation]","Create CNE [write and attendance]","Create CNE [audit]","Create CNE [receipt projection]","Finalize CNE [input validation]","Finalize CNE [lock wait]","Finalize CNE [live validation]","Finalize CNE [attendance and scores]","Finalize CNE [write and QR closure]","Finalize CNE [audit]","Finalize CNE [receipt projection]","Reference import [input validation]","Reference import [source lookup and validation]","Reference import [lock wait]","Reference import [live validation]","Reference import [question rows and duplicates]","Reference import [write confirmation]","Reference import [audit]","Ward counts [Area master]","Ward counts [staff master]","Program Impact [schedule snapshot]","Program Impact [participant projection]","Employee names [execution cache]","Employee names [server cache]","Employee names [cold projection]","Employee directory [server cache]","Employee directory [projection]","AI save [audit and review]","AI save [input and lock wait]","AI save [live validation]","AI save [persisted verification]","AI save [question preparation and write]","AI save [quota commit]","AI save [quota retrieval]","CNE ID [batch snapshot]","CNE ID [collision checks]","CNE ID [entropy]","Home CMS [coordinator]","Home CMS [news]","Home CMS [quick links]","Material upload [Drive creation]","Material upload [audit and review]","Material upload [file validation]","Material upload [input access]","Material upload [lock wait]","Material upload [metadata commit]","Material upload [preflight and identity]","Question save [audit]","Question save [input access]","Question save [live validation]","Question save [lock wait]","Question save [payload validation]","Question save [review]","Question save [row preparation]","Question save [write]","Update CNE [physical row]","Quiz [active attempt]","Quiz [active attempt employee search]","Quiz [active attempt layout]","Quiz [active attempt record lookup]","Quiz [start active check]","Quiz [start approved pool]","Quiz [start attempt write]","Quiz [start fresh session]","Quiz [start lock wait]","Quiz [start selection and eligibility]"];
var _cnePerf52 = null; // request-local observed value-operation attempts
function handleRequest(e, method) {
  _cnePerf52 = {reads:0,writes:0};
  /*ZIP53_STAGE*/ _cnePerf53Stages = Object.create(null);
  var requestStart = Date.now();
  _inMemoryRoleCache = {};
  _inMemoryOfficerMap = null;
  _executionRosterData = null;
  _officerHeaderMeta = null;
  _executionSpreadsheetCache = {};
  _executionQuizApprovedPool_ = null;
  _executionQuizScopedPools_ = Object.create(null);
  _executionCredentialCache = {};
  _cneAuthSettings = null;
  _executionOfficerById = {};
  _executionCneScheduleSnapshot = null;
  _executionScheduleParticipantRows = null;
  _roleHeaderMeta = null;
  _areaInchargeHeaderMeta = null;

  var output = { success: false, message: 'Invalid request' };
  
  try {
    // Serialize first-run secret creation before any handler locks.
    ensureRuntimeSecurityState_();

    var params = {};
    if (e && e.postData && e.postData.contents) {
      try {
        params = JSON.parse(e.postData.contents);
      } catch (err) {
        params = e.parameter || {};
      }
    } else if (e && e.parameter) {
      params = e.parameter;
    }
    
    var action = params.action || '';
    var PUBLIC_NO_SESSION_ACTIONS_ = {
      login: true,
      requestPasswordOtp: true,
      verifyPasswordOtp: true,
      setPasswordWithOtp: true,
      getAreas: true,
      getTeachingModes: true,
      getKayakalpModules: true,
      getNewsEvents: true,
      getQuickLinks: true,
      getChairpersonPhoto: true,
      getCoordinatorDesk: true,
      requestPostTestOtp: true,
      verifyPostTestOtp: true
    };
    
    // Authenticate session if token is provided and the action uses session identity
    var session = null;
    if (params.token && params.loggedInEmployeeId && !PUBLIC_NO_SESSION_ACTIONS_[action]) {
      session = verifySession(params.token, params.loggedInEmployeeId);
    }
    
    // Never downgrade an invalid staff token to a guest response. QR participant
    // endpoints authenticate separately and must not depend on login revocation.
    var qrParticipantAction=['getPostTestQuestions','submitPostTest','getPostTestSubmissionResult'].indexOf(action)>=0;
    if (params.token && !PUBLIC_NO_SESSION_ACTIONS_[action] && !session && !qrParticipantAction) {
      _cnePerf52 = null;
      /*ZIP53_STAGE*/ _cnePerf53Stages = null;
      return ContentService.createTextOutput(JSON.stringify({success:false,errorCode:'UNAUTHORIZED',message:'Session expired or revoked. Please sign in again.',_perfMs:Date.now()-requestStart})).setMimeType(ContentService.MimeType.JSON);
    }
    switch (action) {
      case 'logoutSession': output=handleSessionSecurityAction_(params,session,'CURRENT'); break;
      case 'revokeEmployeeSessions': output=handleSessionSecurityAction_(params,session,'EMPLOYEE'); break;
      case 'revokeAllLoginSessions': output=handleSessionSecurityAction_(params,session,'ALL'); break;
      // Public & Authentication Endpoints
      case 'login':
        output = handleLogin(params);
        break;
        
      case 'changePassword':
        output = handleChangePassword(params, session);
        break;
        
      case 'requestPasswordOtp':
        output = handleRequestPasswordOtp(params);
        break;

      case 'verifyPasswordOtp':
        output = handleVerifyPasswordOtp(params);
        break;

      case 'setPasswordWithOtp':
        output = handleSetPasswordWithOtp(params);
        break;

        
      case 'getAreas':
        output = handleGetAreas(params);
        break;

      case 'getTeachingModes':
        output = handleGetTeachingModes(params);
        break;
      case 'getKayakalpModules':
        output = handleGetKayakalpModules(params);
        break;
      case 'addKayakalpModule':
        output = handleAddKayakalpModule(params, session);
        break;
      case 'updateKayakalpModule':
        output = handleUpdateKayakalpModule(params, session);
        break;
        
      case 'getQuizHomeCore':
        output = handleGetQuizHomeCore(params, session);
        break;
      case 'getQuizHomeDashboard':
        output = handleGetQuizHomeDashboard(params, session);
        break;

      case 'getClinicalInsightsAdmin':
        output = handleGetClinicalInsightsAdmin(params, session);
        break;
      case 'getClinicalInsightImage':
        output = handleGetClinicalInsightImage(params, session);
        break;
      case 'uploadClinicalInsightImage':
        output = handleUploadClinicalInsightImage(params, session);
        break;
      case 'saveClinicalInsight':
        output = handleSaveClinicalInsight(params, session);
        break;
      case 'syncClinicalInsightFolder':
        output = handleSyncClinicalInsightFolder(params, session);
        break;
      case 'quizLearningTools':
        output = handleQuizLearningTools3_(params, session);
        break;
      case 'learningFeedback':
        output = handleLearningFeedback3_(params, session);
        break;
      case 'getQuizMyHistory':
        output = handleGetQuizMyHistory(params, session);
        break;

      case 'startQuizScored':
        output = handleStartQuizScored(params, session);
        break;

      case 'getQuizScoredBatch':
        output = handleGetQuizScoredBatch(params, session);
        break;

      case 'saveQuizScoredBatch':
        output = handleSaveQuizScoredBatch(params, session);
        break;

      case 'completeQuizScored':
        output = handleCompleteQuizScored(params, session);
        break;

      case 'getQuizScoredResult':
        output = handleGetQuizScoredResult(params, session);
        break;

      case 'cancelQuizScored':
        output = handleCancelQuizScored(params, session);
        break;
      case 'getQuizPracticeBatch':
        output = handleGetQuizPracticeBatch(params, session);
        break;

      case 'getQuizImage':
        output = handleGetQuizImage(params, session);
        break;

      case 'saveAiModelConfiguration':
      case 'getAiModelPerformance':
      case 'listAiAvailableModels':
      case 'testAiConfiguredModel':
      case 'resetAiModelHealth':
      case 'clearAiExpiredCooldown':
        output = handleAi39Admin_(action, params, session);
        break;

      case 'getAiRejectedQuestions':
        output = handleGetAiRejectedQuestions_(params, session);
        break;

      case 'getSystemHealth':
        output = handleGetSystemHealth_(params, session);
        break;

      case 'getCNEAnalytics':
        output = handleGetCNEAnalytics(params, session);
        break;

      case 'getDeletedCNEArchivePage':
        output = handleGetDeletedCNEArchivePage(params, session);
        break;
      case 'getDeletedCNEArchiveDetails':
        output = handleGetDeletedCNEArchiveDetails(params, session);
        break;

      case 'getWardStaffCounts':
        output = handleGetWardStaffCounts(params, session);
        break;

      case 'getCNERecords':
        output = handleGetCNERecords(params, session);
        break;

      case 'getMyCNERecordsPage':
        output = handleGetMyCNERecordsPage(params, session);
        break;


      case 'getCNEScheduleAll':
        output = handleGetCNEScheduleAll(params, session);
        break;

      case 'getCNEScheduleById':
        output = handleGetCNEScheduleById(params, session);
        break;
        
      case 'getGallery':
        output = handleGetGallery(params, session);
        break;
        
      case 'getNewsEvents':
        output = handleGetNewsEvents(params);
        break;
        
      case 'getQuickLinks':
        output = handleGetQuickLinks(params);
        break;

      case 'getChairpersonPhoto':
        output = handleGetChairpersonPhoto();
        break;
        
      case 'getCoordinatorDesk':
        output = handleGetCoordinatorDesk(params);
        break;

      case 'getHomeDashboard':
        output = handleGetHomeDashboard(params, session);
        break;
        
      case 'getProgramImpact':
        output = handleGetProgramImpact(params, session);
        break;
        
      // Authenticated User Endpoints
      case 'getOfficersDropdown':
        output = handleGetOfficersDropdown(params, session);
        break;

      // Administrative Endpoints (Strictly requireAdmin verified)
      case 'addArea':
        output = handleAdminAction(params, session, handleAddArea, 'ADD_AREA');
        break;
        
      case 'updateArea':
        output = handleAdminAction(params, session, handleUpdateArea, 'UPDATE_AREA');
        break;

      case 'addTeachingMode':
        output = handleAdminAction(params, session, handleAddTeachingMode, 'ADD_TEACHING_MODE');
        break;

      case 'updateTeachingMode':
        output = handleAdminAction(params, session, handleUpdateTeachingMode, 'UPDATE_TEACHING_MODE');
        break;
        
      case 'getRoles':
        output = handleAdminAction(params, session, handleGetRoles, 'GET_ROLES');
        break;
        
      case 'updateRole':
        output = handleAdminAction(params, session, handleUpdateRole, 'UPDATE_ROLE');
        break;

      case 'getWardLevelCneOutcomeReport':
        output = handleAdminAction(params, session, handleGetWardLevelCneOutcomeReport, 'GET_WARD_LEVEL_CNE_OUTCOME_REPORT');
        break;
        
      case 'createCNE':
      case 'addUnscheduledCNE':
        if (!session) {
          output = { success: false, errorCode: 'UNAUTHORIZED', message: 'Authentication required. Please sign in.' };
        } else {
          output = handleCreateCNE(params, session);
        }
        break;
        
      case 'updateCNE':
        if (!session) {
          output = { success: false, errorCode: 'UNAUTHORIZED', message: 'Authentication required. Please sign in.' };
        } else {
          output = handleUpdateCNE(params, session);
        }
        break;
        
      case 'getWardLevelScheduleSubmissionStatus':
        output = handleGetWardLevelSubmissionStatus(params, session);
        break;

      case 'addWardLevelSchedule':
        if (!session) {
          output = { success: false, errorCode: 'UNAUTHORIZED', message: 'Authentication required. Please sign in.' };
        } else {
          output = handleAddWardLevelSchedule(params, session);
        }
        break;

      case 'setupAndVerifyCNESheets':
        output = handleAdminAction(params, session, handleSetupAndVerifyCNESheets, 'SETUP_AND_VERIFY_SHEETS');
        break;

      case 'uploadImage':
        output = handleAdminAction(params, session, handleUploadImage, 'UPLOAD_IMAGE');
        break;
        
      case 'updateGalleryItem':
        output = handleAdminAction(params, session, handleUpdateGalleryItem, 'UPDATE_GALLERY');
        break;
        
      case 'deleteGalleryItem':
        output = handleAdminAction(params, session, handleDeleteGalleryItem, 'DELETE_GALLERY');
        break;
        
      case 'addNewsEvent':
        output = handleAdminAction(params, session, handleAddNewsEvent, 'ADD_NEWS');
        break;
        
      case 'updateNewsEvent':
        output = handleAdminAction(params, session, handleUpdateNewsEvent, 'UPDATE_NEWS');
        break;
        
      case 'deleteNewsEvent':
        output = handleAdminAction(params, session, handleDeleteNewsEvent, 'DELETE_NEWS');
        break;
        
      case 'updateCoordinatorDesk':
        output = handleAdminAction(params, session, handleUpdateCoordinatorDesk, 'UPDATE_COORDINATOR_DESK');
        break;
        
      case 'addQuickLink':
        output = handleAdminAction(params, session, handleAddQuickLink, 'ADD_QUICK_LINK');
        break;
        
      case 'updateQuickLink':
        output = handleAdminAction(params, session, handleUpdateQuickLink, 'UPDATE_QUICK_LINK');
        break;
        
      case 'deleteQuickLink':
        output = handleAdminAction(params, session, handleDeleteQuickLink, 'DELETE_QUICK_LINK');
        break;
        
      case 'adminResetPassword':
        output = handleAdminAction(params, session, handleAdminResetPassword, 'ADMIN_RESET_PASSWORD');
        break;
        
      // Part 2: Reference Material, AI Questions, QR, Post-Test, Participants & Completion
      case 'saveReferenceMaterial':
        output = handleSaveReferenceMaterial(params, session);
        break;

      case 'uploadLearningResource':
        output = handleUploadLearningResource(params, session);
        break;

      case 'deleteLearningResource':
        output = handleDeleteLearningResource(params, session);
        break;


      case 'listLearningResources':
        output = handleListLearningResources(params, session);
        break;

      case 'downloadLearningResource':
        output = handleDownloadLearningResource(params, session);
        break;

      case 'listNursingReferenceResources':
        output = handleListNursingReferenceResources(params, session);
        break;

      case 'deleteNursingReferenceResource':
        output = handleDeleteNursingReferenceResource(params, session);
        break;

      case 'downloadNursingReferenceResource':
        output = handleDownloadNursingReferenceResource(params, session);
        break;

      case 'getReferenceMaterial':
        output = handleGetReferenceMaterial(params, session);
        break;

      case 'getCNEActivityProgress':
        output = handleGetCNEActivityProgress(params, session);
        break;

      case 'getAiQuota':
        output = handleGetAiQuota(params, session);
        break;

      case 'getCNEAiJobStatus':
        output = handleGetCNETopicJobStatus_(params, session);
        break;

      case 'getCNEAiGenerationProgress':
        output = handleGetCNEAiGenerationProgress(params, session);
        break;

      case 'searchCNEReferenceQuestions':
        output = handleSearchCNEReferenceQuestions(params, session);
        break;
      case 'importCNEReferenceQuestion':
        output = handleImportCNEReferenceQuestion(params, session);
        break;
      case 'uploadCNEQuestionImage':
        output = handleUploadCNEQuestionImage(params, session);
        break;
      case 'getCNEQuestionImage':
        output = handleGetCNEQuestionImage(params, session);
        break;
      case 'generateCNEQuestions':
        output = handleGenerateCNETopicQuestions_(params, session);
        break;

      case 'saveCNEQuestions':
        output = handleSaveCNEQuestions(params, session);
        break;

      case 'getCNEQuestionWorkspace':
        output = handleGetCNEQuestionWorkspace_(params, session);
        break;

      case 'getCNEQuestions':
        output = handleGetCNEQuestions(params, session);
        break;

      case 'getQRToken':
        output = handleGetQRToken(params, session);
        break;

      case 'requestPostTestOtp':
        output = handleRequestPostTestOtp(params, session);
        break;

      case 'verifyPostTestOtp':
        output = handleVerifyPostTestOtp(params, session);
        break;

      case 'getPostTestQuestions':
        output = handleGetPostTestQuestions(params, session);
        break;

      case 'getPostTestSubmissionResult':
        output = handleGetPostTestSubmissionResult(params, session);
        break;

      case 'submitPostTest':
        output = handleSubmitPostTest(params, session);
        break;

      case 'addManualParticipants':
        output = handleAddManualParticipants(params, session);
        break;

      case 'removeManualParticipant':
        output = handleRemoveManualParticipant(params, session);
        break;

      case 'getCNEParticipants':
        output = handleGetCNEParticipants(params, session);
        break;

      case 'finalizeCNE':
        output = handleFinalizeCNE(params, session);
        break;

      case 'cancelCNE':
        output = handleCancelCNE(params, session);
        break;

      case 'deleteCNE':
        output = handleAdminAction(params, session, handleDeleteCNE, 'DELETE_CNE');
        break;

      case 'registerCneInterest':
        if (!session) {
          output = { success: false, errorCode: 'UNAUTHORIZED', message: 'Authentication required. Please sign in.' };
        } else {
          output = handleRegisterCneInterest(params, session);
        }
        break;

      case 'withdrawCneInterest':
        if (!session) {
          output = { success: false, errorCode: 'UNAUTHORIZED', message: 'Authentication required. Please sign in.' };
        } else {
          output = handleWithdrawCneInterest(params, session);
        }
        break;

      case 'getMyCneInterestStatus':
        output = handleGetMyCneInterestStatus(params, session);
        break;

      case 'getCneInterestedParticipants':
        if (!session) {
          output = { success: false, errorCode: 'UNAUTHORIZED', message: 'Authentication required. Please sign in.' };
        } else {
          output = handleGetCneInterestedParticipants(params, session);
        }
        break;
        
      default:
        output = { success: false, message: 'Unknown action requested: ' + action };
    }
  } catch (error) {
    var failureText=String(error && error.message ? error.message : error);
    var sheetFailure=/^(MISSING_SHEET|MISSING_HEADER|DUPLICATE_HEADER|HEADER_SHEET_MISSING|INVALID_HEADER_COLUMN|INDEX_SCHEMA_MISMATCH|SCHEMA_MUTATION_FORBIDDEN)(?::|$)/.exec(failureText);
    output = {
      success: false,
      errorCode: sheetFailure ? sheetFailure[1] : 'SERVER_EXECUTION_ERROR',
      message: sheetFailure ? failureText : 'Server execution error: ' + failureText
    };
  }
  
  cneReportInvalidateAfterMutation_(action,output);
  if (output && typeof output === 'object') {
    output._perfMs = Date.now() - requestStart;
    if (_cnePerf52 && (_cnePerf52.reads || _cnePerf52.writes)) output._perfSheet = _cnePerf52;
    /*ZIP53_STAGE*/ if (_cnePerf53Stages && Object.keys(_cnePerf53Stages).length) output._perfStages = _cnePerf53Stages;
  }
  _cnePerf52 = null;
  /*ZIP53_STAGE*/ _cnePerf53Stages = null;
  logPerf('handleRequest [' + (action || 'unknown') + ']', requestStart);

  return ContentService.createTextOutput(JSON.stringify(output))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Administrative Dispatch Wrapper with Server-Side Session Verification & Audit
 */
function handleAdminAction(params, session, handlerFn, actionName) {
  if (!session) {
    logAuditAction(actionName, params.loggedInEmployeeId || '', 'Unauthorized access attempt - No valid session', 'FORBIDDEN');
    return {
      success: false,
      errorCode: 'UNAUTHORIZED',
      message: 'Authentication required. Please sign in.'
    };
  }
  
  var forbidden = requireAdmin(session);
  if (forbidden) {
    logAuditAction(actionName, session.employeeId, 'Forbidden - Non-admin attempted administrative action', 'FORBIDDEN');
    return forbidden;
  }
  
  return handlerFn(params, session);
}

/**
 * Comprehensive User Role & Assigned Area Resolution
 * Supports ADMIN, AREA_INCHARGE, and EMPLOYEE roles with server-side caching (TTL 60s)
 */
function getRoleHeaderMeta_() {
  if (_roleHeaderMeta && _roleHeaderMeta.sheet) return _roleHeaderMeta;
  var ss = getSpreadsheet('CNE');
  var sheet = ss.getSheetByName('Role');
  if (!sheet || sheet.getLastColumn() < 1) {
    _roleHeaderMeta = { sheet: sheet, empIdCol: 0, roleCol: 3, areaCol: -1, lastCol: 0 };
    return _roleHeaderMeta;
  }

  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
  var empIdCol = 0;
  var roleCol = 3;
  var areaCol = -1;
  for (var i = 0; i < headers.length; i++) {
    var h = String(headers[i] || '').toLowerCase().trim();
    var normalized = h.replace(/[^a-z0-9]/g, '');
    if ((h.indexOf('emp') !== -1 && h.indexOf('id') !== -1) || normalized === 'employeeid' || normalized === 'employeeidno' || normalized === 'empid') empIdCol = i;
    if (h === 'role' || normalized === 'assignedrole' || normalized === 'userrole') roleCol = i;
    if (areaCol === -1 && (h.indexOf('area') !== -1 || h.indexOf('department') !== -1 || h.indexOf('ward') !== -1)) areaCol = i;
  }

  _roleHeaderMeta = { sheet: sheet, empIdCol: empIdCol, roleCol: roleCol, areaCol: areaCol, lastCol: headers.length };
  return _roleHeaderMeta;
}

/**
 * Comprehensive User Role & Assigned Area Resolution.
 * Normal reads use a 60-second server cache. Authoritative forceFresh reads still
 * bypass CacheService, but now locate only the requested employee row instead of
 * scanning the complete Role sheet on every authenticated request.
 */
function getUserRoleInfo(employeeId, forceFresh) {
  var normId = normalizeEmpId(employeeId);
  var result = { role: 'EMPLOYEE', assignedArea: '', assignedAreas: [] };
  if (!normId) return result;

  if (!forceFresh && _inMemoryRoleCache[normId]) {
    return _inMemoryRoleCache[normId];
  }

  var startedAt = Date.now();
  var cacheKey = 'cne_user_role_' + normId + '_explicit_role_v2';
  try {
    var cached = forceFresh ? null : CacheService.getScriptCache().get(cacheKey);
    if (cached) {
      var parsed = JSON.parse(cached);
      if (parsed && parsed.role) {
        _inMemoryRoleCache[normId] = parsed;
        logPerf('getUserRoleInfo [cache-hit]', startedAt, 'id: ' + normId);
        return parsed;
      }
    }
  } catch (e) {}

  try {
    var roleMeta = getRoleHeaderMeta_();
    if (roleMeta.sheet && roleMeta.sheet.getLastRow() > 1) {
      var roleRowIndex = findExactEmployeeRow_(roleMeta.sheet, roleMeta.empIdCol + 1, normId, 2);
      if (roleRowIndex >= 2) {
        var width = Math.max(1, roleMeta.lastCol || roleMeta.sheet.getLastColumn());
        var row = roleMeta.sheet.getRange(roleRowIndex, 1, 1, width).getValues()[0];
        var rVal = String(row[roleMeta.roleCol] || '').toUpperCase().trim();
        if (rVal === 'ADMIN') {
          result.role = 'ADMIN';
        } else if (rVal === 'AREA_INCHARGE') {
          result.role = 'AREA_INCHARGE';
        }
        if (roleMeta.areaCol !== -1 && row[roleMeta.areaCol]) {
          var rawArea = String(row[roleMeta.areaCol]).trim();
          result.assignedArea = rawArea;
          result.assignedAreas = rawArea.split(/[,;\n]+/).map(function(v) { return v.trim(); }).filter(Boolean);
        }
        try { CacheService.getScriptCache().put(cacheKey, JSON.stringify(result), 60); } catch (ce) {}
        _inMemoryRoleCache[normId] = result;
        logPerf('getUserRoleInfo [targeted-role-row]', startedAt, 'id: ' + normId);
        return result;
      }
    }

    // The Role sheet's explicit Role cell is the ONLY authority for AREA_INCHARGE.
    // Being listed as an Area-sheet Incharge or having an assigned ward never
    // elevates an employee. Missing Role rows default to EMPLOYEE.
  } catch (e) {
    console.warn('Error reading role info: ' + e.message);
  }

  try { CacheService.getScriptCache().put(cacheKey, JSON.stringify(result), 60); } catch (ce) {}
  _inMemoryRoleCache[normId] = result;
  logPerf('getUserRoleInfo [targeted-default]', startedAt, 'id: ' + normId);
  return result;
}

function invalidateUserRoleCache(employeeId) {
  if (employeeId) {
    var rawId = String(employeeId).trim();
    var normId = normalizeEmpId(rawId);
    var cache = CacheService.getScriptCache();
    if (normId) {
      try {
        cache.remove('cne_user_role_' + normId);
        cache.remove('cne_user_role_' + normId + '_explicit_role_v2');
      } catch (e) {}
      delete _inMemoryRoleCache[normId];
    }
    if (rawId && rawId.toLowerCase() !== normId) {
      try {
        cache.remove('cne_user_role_' + rawId.toLowerCase());
        cache.remove('cne_user_role_' + rawId.toLowerCase() + '_explicit_role_v2');
      } catch (e) {}
      delete _inMemoryRoleCache[rawId.toLowerCase()];
    }
  }
}

/**
 * Authorization Helper for CNE Management
 * Admin = full control over both Central and Ward-Level CNE
 * Area Incharge = Ward-Level CNE only within assigned Area(s)/Department(s)
 * Normal users = no administrative controls
 */
function checkCNEAuthorized(session, cneArea, cneType) {
  if (!session) {
    return {
      success: false,
      errorCode: 'UNAUTHORIZED',
      message: 'Authentication required. Please sign in.'
    };
  }
  
  var role = String(session.role || '').toUpperCase();
  if (role === 'ADMIN') {
    return null; // Admin has full control
  }
  
  if (role === 'AREA_INCHARGE') {
    var type = normalizeCNEType(cneType);
    // FAIL CLOSED: Only strictly valid WARD_LEVEL CNE is manageable by Area Incharge
    if (type === 'WARD_LEVEL') {
      var assignedAreas = [];
      if (session.assignedAreas && Array.isArray(session.assignedAreas)) {
        for (var i = 0; i < session.assignedAreas.length; i++) {
          var a = String(session.assignedAreas[i] || '').trim();
          if (a) assignedAreas.push(a);
        }
      }
      if (assignedAreas.length === 0) {
        var rawAssigned = String(session.assignedArea || (Array.isArray(session.assignedAreas) ? session.assignedAreas.join(', ') : '') || '').trim();
        if (rawAssigned) {
          var parts = rawAssigned.split(/[,;\n]+/);
          for (var p = 0; p < parts.length; p++) {
            var trimmed = parts[p].trim();
            if (trimmed) assignedAreas.push(trimmed);
          }
        }
      }

      var targetArea = String(cneArea || '').trim().toLowerCase();
      if (targetArea && assignedAreas.length > 0) {
        for (var j = 0; j < assignedAreas.length; j++) {
          if (String(assignedAreas[j]).trim().toLowerCase() === targetArea) {
            return null; // Authorized for this Ward-Level CNE
          }
        }
      }
    }
  }
  
  return {
    success: false,
    errorCode: 'FORBIDDEN',
    message: 'Permission denied. Only an Administrator or the designated Area Incharge for this department may manage this CNE.'
  };
}

/**
 * Check authorization for operational CNE actions:
 * Material, Questions, QR Code, Take Post Test, Participants.
 *
 * Allowed:
 * 1. Admin
 * 2. Responsible Area Incharge (Ward-Level CNE within their assigned area)
 * 3. Resource Person ONLY when the authenticated user is actually assigned as a Resource Person for THIS PARTICULAR CNE.
 *
 * Forbidden:
 * - Other Resource Persons not assigned to this CNE
 * - Ordinary staff
 */
function checkCNEActionAuthorized(session, record) {
  if (!session || !session.employeeId) {
    return {
      success: false,
      errorCode: 'UNAUTHORIZED',
      message: 'Authentication required. Please sign in.'
    };
  }

  var role = String(session.role || '').toUpperCase();
  if (role === 'ADMIN') {
    return null; // Admin has full operational authority
  }

  if (record) {
    // 1. Check if authenticated user is an assigned Resource Person for THIS PARTICULAR CNE.
    var loggedInId = normalizeEmpId(session.employeeId);
    var rawRp = record.instructor || record.resourcePersonEmpId || '';
    var rpList = String(rawRp).split(/[,;\n]+/).map(function(s) {
      return normalizeEmpId(s);
    }).filter(Boolean);

    var assignedCneType = normalizeCNEType(record.cneType);
    if ((assignedCneType === 'CENTRAL' || assignedCneType === 'WARD_LEVEL') && loggedInId && rpList.indexOf(loggedInId) !== -1) {
      return null; // Assigned Resource Person for this specific CNE
    }

    // 2. Operational Progress actions are allowed to the concerned Area/Ward Incharge
    // ONLY for WARD_LEVEL CNEs within their assigned areas. CENTRAL CNE
    // operations are Admin or explicitly assigned Resource Person only; External
    // CNE types never grant Area Incharge authority. Lifecycle rules are stricter.
    var actionCneType = normalizeCNEType(record.cneType);
    if (
      (role === 'AREA_INCHARGE') &&
      actionCneType === 'WARD_LEVEL' && normalizeCNEStatus(record.status) === 'Scheduled'
    ) {
      var assignedAreas = [];
      if (session.assignedAreas && Array.isArray(session.assignedAreas)) {
        for (var a = 0; a < session.assignedAreas.length; a++) {
          var assigned = String(session.assignedAreas[a] || '').trim();
          if (assigned) assignedAreas.push(assigned);
        }
      }
      if (assignedAreas.length === 0) {
        var rawAssigned = String(session.assignedArea || (Array.isArray(session.assignedAreas) ? session.assignedAreas.join(', ') : '') || '').trim();
        if (rawAssigned) {
          var assignedParts = rawAssigned.split(/[,;\n]+/);
          for (var ap = 0; ap < assignedParts.length; ap++) {
            var assignedTrimmed = assignedParts[ap].trim();
            if (assignedTrimmed) assignedAreas.push(assignedTrimmed);
          }
        }
      }

      var targetArea = String(record.area || '').trim().toLowerCase();
      if (targetArea) {
        for (var ai = 0; ai < assignedAreas.length; ai++) {
          if (String(assignedAreas[ai] || '').trim().toLowerCase() === targetArea) {
            return null; // Concerned Area/Ward Incharge for this Ward-Level CNE
          }
        }
      }
    }
  }

  return {
    success: false,
    errorCode: 'FORBIDDEN',
    message: 'Permission denied. Only Administrators, the concerned Area/Ward Incharge, or assigned Resource Persons for this CNE may perform this action.'
  };
}

/**
 * Safe Header Detection for the authoritative 'Officers data' tab.
 * Reads ONLY columns A:L.
 * Expected positions: B Employee ID, D Name, H Type of employment, I Designation,
 * J Date of Joining, K Contact No., L EmailID.
 */
function normalizeOfficerHeader_(value) {
  // Normalize punctuation, Unicode spacing and line breaks, not row data.
  var valueText = String(value === null || value === undefined ? '' : value);
  try { if (typeof valueText.normalize === 'function') valueText = valueText.normalize('NFKC'); } catch (e) {}
  return valueText.replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Detect Officers data by header name, without any positional fallback. */
function findOfficerHeaders(headers) {
  var map={empCol:-1,nameCol:-1,desigCol:-1,empTypeCol:-1,contactCol:-1,dojCol:-1,emailCol:-1};
  if (!headers || !headers.length) return map;
  var aliases={
    empCol:['employee id no','employee id number','employee id','employee number','employee no','employee code','emp id no','emp id number','emp id','emp code','staff id'],
    nameCol:['name of the officers','name of the officer','name of officers','name of officer','officer name','officers name','name of employee','name of the employee','employee name','staff name','full name','name'],
    desigCol:['designation','employee designation','staff designation','designation of officers'],
    empTypeCol:['type of employment','employment type','employee type'],
    contactCol:['contact no','contact number','phone no','phone number','mobile no','mobile number','contact'],
    dojCol:['date of joining','joining date','doj','d o j'],
    emailCol:['emailid','email id','email address','email','e mail','e mail id','e mail address','official email','official email id','official email address','official e mail','official e mail id','email id official','email address official']
  };
  var fields=Object.keys(aliases);
  for (var c=0;c<headers.length;c++) {
    var h=normalizeOfficerHeader_(headers[c]);
    if (!h) continue;
    for (var i=0;i<fields.length;i++) {
      var key=fields[i];
      if (aliases[key].indexOf(h)!==-1 ||
          (key==='desigCol' && /^designation(?: of (?:the )?officers)?$/.test(h))) {
        // Ambiguous duplicate matching headers are unsafe: require manual review.
        if (map[key]!==-1) throw new Error('Officers data has duplicate '+key+' headers. Keep exactly one matching column.');
        map[key]=c;
      }
    }
  }
  return map;
}

/**
 * Calendar validation helper for date parts (leap year aware)
 */
function isValidDateParts(year, month, day) {
  if (isNaN(year) || isNaN(month) || isNaN(day)) return false;
  if (year < 1920 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  var isLeap = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
  var daysInMonth = [31, (isLeap ? 29 : 28), 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysInMonth[month - 1];
}

function padTwo(n) {
  return n < 10 ? '0' + n : String(n);
}

/**
 * Canonical current calendar date for CNE scheduling rules in India.
 * Uses an explicit Asia/Kolkata timezone so backend validation does not depend
 * on the Apps Script project/server timezone.
 */
function getIndiaTodayString() {
  try {
    if (typeof Utilities !== 'undefined' && Utilities.formatDate) {
      return Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
    }
  } catch (e) {}

  // Deterministic fallback for non-Apps-Script verification environments.
  var indiaNow = new Date(Date.now() + (330 * 60 * 1000));
  return indiaNow.getUTCFullYear() + '-' + padTwo(indiaNow.getUTCMonth() + 1) + '-' + padTwo(indiaNow.getUTCDate());
}

/**
 * Extract a canonical YYYY-MM-DD day from CNE date/date-time input.
 */
function getCNECanonicalDay(value) {
  if (value === null || value === undefined || value === '') return '';
  // An instant with an explicit timezone belongs to its Asia/Kolkata calendar day,
  // not necessarily to the calendar day written in the source offset.
  var text = String(value).trim();
  if (value instanceof Date || /[T\s]\d{1,2}:\d{2}.*(?:Z|[+-]\d{1,2}:?\d{2})$/i.test(text)) {
    var ms = parseCneStartTimestamp_(value);
    if (!isFinite(ms)) return '';
    var india = new Date(ms + 330 * 60000);
    return india.getUTCFullYear() + '-' + padTwo(india.getUTCMonth() + 1) + '-' + padTwo(india.getUTCDate());
  }
  return normalizeDateForComparison(value);
}

/**
 * Robust Canonical Date Normalizer
 * Converts any valid date representation into standard canonical format: YYYY-MM-DD
 * Supports:
 *  - Google Sheets Date objects
 *  - DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY (e.g. 15/08/2020, 15-08-2020, 15.08.2020)
 *  - YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD (e.g. 2020-08-15)
 *  - Textual months: 15-Aug-2020, 15 August 2020, Aug 15 2020
 * Returns canonical 'YYYY-MM-DD', or '' if invalid/unparseable.
 */
function normalizeDateForComparison(val) {
  if (val === null || val === undefined || val === '') return '';
  
  // 1. Google Sheets Date object
  if (val instanceof Date || Object.prototype.toString.call(val) === '[object Date]') {
    if (isNaN(val.getTime())) return '';
    try {
      if (typeof Utilities !== 'undefined' && Utilities.formatDate && typeof Session !== 'undefined' && Session.getScriptTimeZone) {
        return Utilities.formatDate(val, 'Asia/Kolkata', 'yyyy-MM-dd');
      }
    } catch (e) {}
    var y = val.getFullYear();
    var m = val.getMonth() + 1;
    var d = val.getDate();
    return isValidDateParts(y, m, d) ? (y + '-' + padTwo(m) + '-' + padTwo(d)) : '';
  }
  
  var str = String(val).trim();
  if (!str) return '';
  
  // 2. Textual month format: 15-Aug-2020, 15 August 2020, Aug 15 2020 (parse BEFORE whitespace splitting)
  var monthsMap = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
    apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
    aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10,
    nov: 11, november: 11, dec: 12, december: 12
  };
  
  // DD-MMM-YYYY or DD MMM YYYY (e.g. 15-Aug-2020, 15 August 2020, 15.Aug.2020)
  var matchTextMonth = str.match(/^(\d{1,2})[-/.\s]+([a-zA-Z]+)[-/.\s,]+(\d{4})(?:[T\s].*)?$/);
  if (matchTextMonth) {
    var day = parseInt(matchTextMonth[1], 10);
    var mStr = matchTextMonth[2].toLowerCase();
    var year = parseInt(matchTextMonth[3], 10);
    var month = monthsMap[mStr];
    if (month && isValidDateParts(year, month, day)) {
      return year + '-' + padTwo(month) + '-' + padTwo(day);
    }
    return '';
  }
  
  // MMM DD YYYY (e.g. Aug 15 2020, August 15 2020, Aug 15, 2020)
  var matchMonthText = str.match(/^([a-zA-Z]+)[-/.\s]+(\d{1,2})[-/.\s,]+(\d{4})(?:[T\s].*)?$/);
  if (matchMonthText) {
    var mStr = matchMonthText[1].toLowerCase();
    var day = parseInt(matchMonthText[2], 10);
    var year = parseInt(matchMonthText[3], 10);
    var month = monthsMap[mStr];
    if (month && isValidDateParts(year, month, day)) {
      return year + '-' + padTwo(month) + '-' + padTwo(day);
    }
    return '';
  }

  // YYYY-MMM-DD (e.g. 2020-Aug-15, 2020 August 15)
  var matchYearText = str.match(/^(\d{4})[-/.\s]+([a-zA-Z]+)[-/.\s]+(\d{1,2})(?:[T\s].*)?$/);
  if (matchYearText) {
    var year = parseInt(matchYearText[1], 10);
    var mStr = matchYearText[2].toLowerCase();
    var day = parseInt(matchYearText[3], 10);
    var month = monthsMap[mStr];
    if (month && isValidDateParts(year, month, day)) {
      return year + '-' + padTwo(month) + '-' + padTwo(day);
    }
    return '';
  }
  
  // 3. Strip time portion for purely numeric formats (e.g. "2020-08-15T00:00:00.000Z" or "15/08/2020 00:00:00")
  var dateOnly = str.split(/[T\s]/)[0].trim();
  
  // 4. YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
  var matchYMD = dateOnly.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (matchYMD) {
    var year = parseInt(matchYMD[1], 10);
    var month = parseInt(matchYMD[2], 10);
    var day = parseInt(matchYMD[3], 10);
    if (isValidDateParts(year, month, day)) {
      return year + '-' + padTwo(month) + '-' + padTwo(day);
    }
    return '';
  }
  
  // 5. DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  var matchDMY = dateOnly.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (matchDMY) {
    var p1 = parseInt(matchDMY[1], 10);
    var p2 = parseInt(matchDMY[2], 10);
    var year = parseInt(matchDMY[3], 10);
    var day, month;
    if (p1 > 12 && p2 <= 12) {
      day = p1;
      month = p2;
    } else if (p2 > 12 && p1 <= 12) {
      day = p2;
      month = p1;
    } else {
      // Preferred standard: DD/MM/YYYY
      day = p1;
      month = p2;
    }
    if (isValidDateParts(year, month, day)) {
      return year + '-' + padTwo(month) + '-' + padTwo(day);
    }
    return '';
  }
  
  return '';
}

/**
 * Helper: Format Date for display in preferred DD/MM/YYYY format
 */
function formatDateDisplay(val) {
  if (!val) return '';
  var canon = normalizeDateForComparison(val);
  if (canon) {
    var parts = canon.split('-');
    return parts[2] + '/' + parts[1] + '/' + parts[0];
  }
  return String(val).trim();
}

/**
 * Retrieve the authoritative employee master sheet: Officers data.
 */
function getRosterSheet() {
  var ss=getSpreadsheet('OFFICERS');
  var sheet=ss.getSheetByName('Officers data');
  if (!sheet) throw new Error('Officers data sheet not found in spreadsheet configured by DROPDOWN_SPREADSHEET_ID.');
  return sheet;
}

/**
 * Resolve and cache the Officers-data A:L header map for this request.
 * This reads only the header row and is safe to reuse within one Apps Script execution.
 */
function getOfficerHeaderMeta_() {
  if (_officerHeaderMeta && _officerHeaderMeta.colMap) return _officerHeaderMeta;
  var sheet=getRosterSheet();
  var width=Math.max(1,sheet.getLastColumn());
  var lastRow=sheet.getLastRow();
  if (lastRow<1) throw new Error('Officers data sheet is empty; required column headers were not found.');
  var first=sheet.getRange(1,1,1,width).getDisplayValues()[0];
  var colMap=findOfficerHeaders(first);
  var headerRow=1;
  function hasRequired(map) { return map.empCol>=0 && map.nameCol>=0 && map.emailCol>=0; }
  // Some institute rosters contain title/notes rows above the actual header.
  // Search only a small bounded prefix of this external read-only master.
  if (!hasRequired(colMap) && lastRow>1) {
    var rowsToInspect=Math.min(lastRow-1,9);
    var candidates=sheet.getRange(2,1,rowsToInspect,width).getDisplayValues();
    for (var i=0;i<candidates.length;i++) {
      var candidate=findOfficerHeaders(candidates[i]);
      if (hasRequired(candidate)) { colMap=candidate; headerRow=i+2; break; }
    }
  }
  if (!hasRequired(colMap)) {
    throw new Error('System configuration error: Officers data header matching failed. Required: Employee ID No., Name of the Officers, EmailID. Check header spellings and DROPDOWN_SPREADSHEET_ID; headers can be in rows 1-10. No employee records were changed.');
  }
  _officerHeaderMeta={sheet:sheet,colMap:colMap,width:width,headerRow:headerRow};
  return _officerHeaderMeta;
}

/**
 * Find one row by exact normalized Employee ID while reading only the ID column.
 * TextFinder is attempted first; a single-column display-value scan is the safe fallback
 * for numeric/formatted IDs whose displayed value differs from the raw stored value.
 */
function findExactEmployeeRow_(sheet, columnNumber, employeeId, firstDataRow) {
  var cleanId = normalizeEmpId(employeeId);
  if (!cleanId) return -1;
  var firstRow = firstDataRow || 2;
  var lastRow = sheet.getLastRow();
  if (lastRow < firstRow) return -1;
  var idRange = sheet.getRange(firstRow, columnNumber, lastRow - firstRow + 1, 1);

  try {
    var match = idRange.createTextFinder(cleanId)
      .matchEntireCell(true)
      .matchCase(false)
      .findNext();
    if (match && normalizeEmpId(match.getDisplayValue()) === cleanId) {
      return match.getRow();
    }
  } catch (finderErr) {
    // Fall through to the one-column display scan below.
  }

  var displayIds = idRange.getDisplayValues();
  for (var i = 0; i < displayIds.length; i++) {
    if (normalizeEmpId(displayIds[i][0]) === cleanId) return firstRow + i;
  }
  return -1;
}

/** Build the standard officer object from one authoritative A:L row. */
function buildOfficerFromRosterRow_(dataRow, displayRow, colMap) {
  if (!dataRow || !displayRow || !colMap) return null;
  var cellVal=dataRow[colMap.empCol];
  var dispVal=displayRow[colMap.empCol];
  var rowEmpId=normalizeEmpId(dispVal||cellVal);
  if (!rowEmpId) rowEmpId=normalizeEmpId(cellVal);
  if (!rowEmpId) return null;
  var rawDoj=colMap.dojCol!==-1?dataRow[colMap.dojCol]:'';
  var dispDoj=colMap.dojCol!==-1?String(displayRow[colMap.dojCol]||'').trim():'';
  var rawName=colMap.nameCol!==-1?String(displayRow[colMap.nameCol]||dataRow[colMap.nameCol]||'').trim():'';
  var rawDesig=colMap.desigCol!==-1?String(displayRow[colMap.desigCol]||dataRow[colMap.desigCol]||'').trim():'';
  var rawEmpType=colMap.empTypeCol!==-1?String(displayRow[colMap.empTypeCol]||dataRow[colMap.empTypeCol]||'').trim():'';
  var rawContact=colMap.contactCol!==-1?String(displayRow[colMap.contactCol]||dataRow[colMap.contactCol]||'').trim():'';
  var rawEmail=colMap.emailCol!==-1?String(displayRow[colMap.emailCol]||dataRow[colMap.emailCol]||'').trim().toLowerCase():'';
  return {
    employeeId:String(dispVal||cellVal||'').trim(),
    name:rawName,
    designation:rawDesig,
    employmentType:rawEmpType,
    typeOfEmployment:rawEmpType,
    contactNo:rawContact,
    email:rawEmail,
    doj:rawDoj,
    dojFormatted:dispDoj||formatDateDisplay(rawDoj),
    dojColMissing:(colMap.dojCol===-1),
    emailColMissing:(colMap.emailCol===-1)
  };
}

/**
 * Targeted one-employee Officers-data lookup used by authentication/session revalidation.
 * Reads the header, Employee-ID column, and only the matching A:L row instead of the full roster.
 */
function findOfficerByIdTargeted_(employeeId, forceFresh) {
  var normId = normalizeEmpId(employeeId);
  if (!normId) return null;
  if (!forceFresh) {
    if (_executionOfficerById[normId] !== undefined) {
      return _executionOfficerById[normId];
    }
    if (_executionRosterData && _executionRosterData.byNormId) {
      var fromRoster = _executionRosterData.byNormId[normId] || null;
      _executionOfficerById[normId] = fromRoster;
      return fromRoster;
    }
  }
  var meta = getOfficerHeaderMeta_();
  var rowIndex = findExactEmployeeRow_(meta.sheet, meta.colMap.empCol + 1, normId, meta.headerRow + 1);
  if (rowIndex <= meta.headerRow) {
    _executionOfficerById[normId] = null;
    return null;
  }
  var rowRange = meta.sheet.getRange(rowIndex, 1, 1, meta.width);
  var dataRow = rowRange.getValues()[0];
  var displayRow = rowRange.getDisplayValues()[0];
  var officer = buildOfficerFromRosterRow_(dataRow, displayRow, meta.colMap);
  var resolved = officer && normalizeEmpId(officer.employeeId) === normId ? officer : null;
  _executionOfficerById[normId] = resolved;
  return resolved;
}

/** Execution employee-directory cache. Reads ONLY A:L. */
function getExecutionRosterData() {
  if (_executionRosterData) return _executionRosterData;
  var meta=getOfficerHeaderMeta_();
  var sheet=meta.sheet;
  var lastRow=sheet.getLastRow();
  if (lastRow<=meta.headerRow) return null;
  var range=sheet.getRange(meta.headerRow,1,lastRow-meta.headerRow+1,meta.width);
  var data=range.getValues();
  var displayData=range.getDisplayValues();
  var colMap=meta.colMap;
  _executionRosterData={sheetName:sheet.getName(),data:data,displayData:displayData,colMap:colMap,byNormId:{},orderedOfficers:[]};
  for (var r=1;r<data.length;r++) {
    var officer=buildOfficerFromRosterRow_(data[r],displayData[r]||[],colMap);
    if (!officer) continue;
    var rowEmpId=normalizeEmpId(officer.employeeId);
    if (!rowEmpId || _executionRosterData.byNormId[rowEmpId]) continue;
    _executionRosterData.byNormId[rowEmpId]=officer;
    _executionRosterData.orderedOfficers.push(officer);
  }
  return _executionRosterData;
}

function prepareMutationOfficerBatch55_(ids) {
  var unique=Object.create(null);
  (ids||[]).forEach(function(id){var key=normalizeEmpId(id);if(key)unique[key]=true;});
  var keys=Object.keys(unique);
  if(keys.length<12 || _executionRosterData)return;
  var meta=getOfficerHeaderMeta_();
  // Two full value operations can replace >=24 targeted row operations. Bound data volume.
  if((meta.sheet.getLastRow()-meta.headerRow+1)*meta.width<=50000)getExecutionRosterData();
}

function findOfficerById(employeeId) {
  var normId=normalizeEmpId(employeeId); if (!normId) return null;
  if (!_executionRosterData) return findOfficerByIdTargeted_(normId);
  var roster=getExecutionRosterData(); if (!roster||!roster.byNormId) return null;
  return roster.byNormId[normId]||null;
}

/**
 * Fresh commit-time identity revalidation without rebuilding the complete Officers map.
 * The Officers spreadsheet may be edited by an external workflow that ScriptLock cannot serialize.
 */
function findOfficerByIdFresh_(employeeId) {
  var normId = normalizeEmpId(employeeId);
  if (normId) delete _executionOfficerById[normId];
  return findOfficerByIdTargeted_(employeeId, true);
}

/**
 * Cache Limits & Chunking Constants
 */
var MAX_SAFE_CACHE_BYTES = 400000; // 400KB maximum payload ceiling
var MAX_SAFE_CHUNKS = 5;          // Maximum 5 chunks (up to 425KB total)
var CACHE_CHUNK_SIZE = 85000;     // 85KB per chunk, safely below CacheService 100KB limit

/**
 * Helper: Store data in ScriptCache with automatic chunking for payloads > 90KB.
 * Ensures large roster/map datasets never get discarded by CacheService's 100KB limit.
 * Hardened with defensive bounds against operational limits and sensitive data.
 */
function putToScriptCache(baseKey, dataObj, ttlSeconds) {
  try {
    if (!baseKey) return;

    // Security check: Never cache credentials, secrets, tokens, answers, or sensitive data
    var sensitiveKeywords = ['pass', 'salt', 'token', 'secret', 'credential', 'response', 'answer'];
    var lowerKey = String(baseKey).toLowerCase();
    for (var sk = 0; sk < sensitiveKeywords.length; sk++) {
      if (lowerKey.indexOf(sensitiveKeywords[sk]) !== -1) {
        Logger.log('[Cache Security Guard] Refusing to cache sensitive key: ' + baseKey);
        return;
      }
    }

    var jsonStr = typeof dataObj === 'string' ? dataObj : JSON.stringify(dataObj);
    var ttl = ttlSeconds || 60;
    var cache = CacheService.getScriptCache();

    // Defensive check: If payload is too large to cache safely, skip caching gracefully
    if (jsonStr.length > MAX_SAFE_CACHE_BYTES) {
      Logger.log('[Cache Put Notice] Payload for ' + baseKey + ' (' + jsonStr.length + ' bytes) exceeds safe cache threshold (' + MAX_SAFE_CACHE_BYTES + ' bytes). Skipping cache without failure; using authoritative sheet.');
      try {
        cache.remove(baseKey);
        cache.remove(baseKey + '_chunks');
      } catch (cleanErr) {}
      return;
    }

    if (jsonStr.length < 90000) {
      cache.put(baseKey, jsonStr, ttl);
      cache.remove(baseKey + '_chunks');
    } else {
      var chunks = [];
      for (var i = 0; i < jsonStr.length; i += CACHE_CHUNK_SIZE) {
        chunks.push(jsonStr.substring(i, i + CACHE_CHUNK_SIZE));
      }

      // Defensive check: Ensure chunk count does not exceed safe operational bounds
      if (chunks.length > MAX_SAFE_CHUNKS) {
        Logger.log('[Cache Put Notice] Chunk count (' + chunks.length + ') for ' + baseKey + ' exceeds safe max (' + MAX_SAFE_CHUNKS + '). Skipping caching safely.');
        try {
          cache.remove(baseKey);
          cache.remove(baseKey + '_chunks');
        } catch (cleanErr) {}
        return;
      }

      var chunkMap = {};
      chunkMap[baseKey + '_chunks'] = String(chunks.length);
      for (var c = 0; c < chunks.length; c++) {
        chunkMap[baseKey + '_p' + c] = chunks[c];
      }
      cache.putAll(chunkMap, ttl);
      cache.remove(baseKey);
    }
  } catch (e) {
    Logger.log('[Cache Put Notice] ' + e.message);
  }
}

/**
 * Helper: Retrieve data from ScriptCache with automatic reassembly of chunked payloads.
 * Hardened with defensive chunk boundary validation.
 */
function getFromScriptCache(baseKey) {
  try {
    if (!baseKey) return null;
    var cache = CacheService.getScriptCache();
    var single = cache.get(baseKey);
    if (single) {
      return JSON.parse(single);
    }
    var chunkCountStr = cache.get(baseKey + '_chunks');
    if (chunkCountStr) {
      var count = parseInt(chunkCountStr, 10) || 0;
      if (count > 0 && count <= MAX_SAFE_CHUNKS) {
        var keys = [];
        for (var i = 0; i < count; i++) {
          keys.push(baseKey + '_p' + i);
        }
        var parts = cache.getAll(keys);
        var fullJson = '';
        for (var j = 0; j < count; j++) {
          var part = parts[baseKey + '_p' + j];
          if (!part) return null; // Missing chunk, treat as cache miss
          fullJson += part;
        }
        return JSON.parse(fullJson);
      }
    }
  } catch (e) {
    Logger.log('[Cache Get Notice] ' + e.message);
  }
  return null;
}

/**
 * Officers Dropdown (Restricted to ADMIN, AREA_INCHARGE, or CNE-authorized Resource Person; Sanitized: ONLY employeeId, name, designation returned)
 * Uses CacheService (TTL 60s) with chunking protection to eliminate repeated full-roster sheet reads.
 */
function handleGetOfficersDropdown(params, session) {
  if (!session) return { success:false,errorCode:'UNAUTHORIZED',message:'Authentication required. Please sign in.' };
  var role=String(session.role||'').trim().toUpperCase();
  var isDirectoryRole=(role==='ADMIN'||role==='AREA_INCHARGE');
  if (!isDirectoryRole) {
    var cneId=(params&&params.cneId)?sanitizeCellInput(params.cneId):''; var ok=false;
    if (cneId) { var rec=getCNEScheduleRecord(cneId); if (rec&&checkCNEActionAuthorized(session,rec)===null) ok=true; }
    if (!ok) return { success:false,errorCode:'FORBIDDEN',message:'You are not authorized to access the officer directory.' };
  }
  var startedAt=Date.now(),cacheKey='cne_officers_dropdown_sheet_order_v1';
  try { var cached=getFromScriptCache(cacheKey); if (Array.isArray(cached)&&cached.length>0) {logPerf("Employee directory [server cache]",startedAt);return {success:true,data:cached,_cached:true};} } catch(e) {}
  var roster; try {
    roster=_executionRosterData;
    if(!roster){
      var meta=getOfficerHeaderMeta_(), cm=meta.colMap, first=Math.min(cm.empCol,cm.nameCol,cm.desigCol>=0?cm.desigCol:cm.empCol), last=Math.max(cm.empCol,cm.nameCol,cm.desigCol), n=meta.sheet.getLastRow()-meta.headerRow;
      // Raw fallback is part of the directory contract. Two value reads, narrower columns.
      if(n>0&&last-first+1<meta.width){
        var rg=meta.sheet.getRange(meta.headerRow+1,first+1,n,last-first+1),raw=rg.getValues(),disp=rg.getDisplayValues();
        var projectedMap={empCol:cm.empCol-first,nameCol:cm.nameCol-first,desigCol:cm.desigCol<0?-1:cm.desigCol-first,dojCol:-1,empTypeCol:-1,contactCol:-1,emailCol:-1};
        roster={byNormId:{},orderedOfficers:[],displayData:[[]].concat(disp),colMap:projectedMap};
        for(var pi=0;pi<raw.length;pi++){var po=buildOfficerFromRosterRow_(raw[pi],disp[pi],projectedMap);if(po){var pk=normalizeEmpId(po.employeeId);if(pk&&!roster.byNormId[pk]){roster.byNormId[pk]=po;roster.orderedOfficers.push(po);}}}
      }else roster=getExecutionRosterData();
    }
  } catch(err) { return {success:false,message:err.message}; }
  var list=[];
  // Use the ordered row projection, not object-key enumeration (numeric IDs can reorder).
  if (roster&&roster.orderedOfficers) for (var oi=0;oi<roster.orderedOfficers.length;oi++) { var o=roster.orderedOfficers[oi]; if (o&&o.employeeId) list.push({employeeId:o.employeeId,name:o.name||'',designation:o.designation||''}); }
  putToScriptCache(cacheKey,list,300);
  if (roster && roster.byNormId) {
    var names={}, cm=roster.colMap;
    for(var ri=1;ri<roster.displayData.length;ri++){var rr=roster.displayData[ri], rid=normalizeEmpId(rr[cm.empCol]), rn=String(rr[cm.nameCol]||'').trim();if(rid&&rn&&!names[rid])names[rid]=rn;}
    _inMemoryOfficerMap=names;putToScriptCache('cne_officer_name_map',names,900);
  }
  logPerf('handleGetOfficersDropdown [Officers data A:L]',startedAt,'count: '+list.length);
  logPerf('Employee directory [projection]',startedAt);
  return {success:true,data:list};
}

/**
 * Helper: Build an in-memory map of { [employeeId]: officerName }
 * from the authoritative 'Officers data' tab in DROPDOWN_SPREADSHEET_ID.
 * Uses execution context, CacheService (TTL 60s), and chunking protection.
 */
function getOfficerNameMap() {
  var startedAt = Date.now();
  if (_inMemoryOfficerMap) {logPerf("Employee names [execution cache]",startedAt);return _inMemoryOfficerMap;}
  var cacheKey = 'cne_officer_name_map';
  try {
    var cached = getFromScriptCache(cacheKey);
    if (cached && typeof cached === 'object') {
      _inMemoryOfficerMap = cached;
      logPerf("Employee names [server cache]",startedAt);return cached;
    }
  } catch (e) {}

  var map = {};
  try {
    if (_executionRosterData && _executionRosterData.displayData) {
      var rd=_executionRosterData, cm=rd.colMap;
      for(var ri=1;ri<rd.displayData.length;ri++){var rr=rd.displayData[ri], rid=normalizeEmpId(rr[cm.empCol]), rn=String(rr[cm.nameCol]||'').trim();if(rid&&rn&&!map[rid])map[rid]=rn;}
      _inMemoryOfficerMap=map;putToScriptCache(cacheKey,map,900);return map;
    }
    var meta = getOfficerHeaderMeta_();
    var sheet = meta.sheet;
    var lastRow = sheet.getLastRow();
    if (lastRow > meta.headerRow) {
      var empCol = meta.colMap.empCol + 1;
      var nameCol = meta.colMap.nameCol + 1;
      var minCol = Math.min(empCol, nameCol);
      var maxCol = Math.max(empCol, nameCol);
      var width = maxCol - minCol + 1;
      // Names need only Employee ID + Name, not the full A:L roster. One compact
      // display-value read is substantially cheaper on cold Apps Script executions.
      var rows = sheet.getRange(meta.headerRow+1, minCol, lastRow-meta.headerRow, width).getDisplayValues();
      var empOffset = empCol - minCol;
      var nameOffset = nameCol - minCol;
      for (var r = 0; r < rows.length; r++) {
        var id = normalizeEmpId(rows[r][empOffset]);
        var name = String(rows[r][nameOffset] || '').trim();
        if (id && name && !map[id]) map[id] = name;
      }
    }
    putToScriptCache(cacheKey, map, 900);
    _inMemoryOfficerMap = map;
    logPerf('getOfficerNameMap [ID+Name columns only]', startedAt, 'count: ' + Object.keys(map).length);
    logPerf('Employee names [cold projection]',startedAt);
  } catch (e) {
    Logger.log('[Officers data Map Warning] ' + e.message);
  }
  return map;
}

/**
 * ============================================================================
 * AUTHENTICATION V2 — OFFICERS DATA + EMAIL OTP PASSWORD CREATE/RESET
 * ============================================================================
 */

var AUTH_CREDENTIALS_SHEET = 'Auth_Credentials';
var OTP_VERIFICATION_SHEET = 'OTP_Verification';
var OTP_PURPOSE_PASSWORD = 'PASSWORD_CREATE_RESET';
var OTP_TTL_MS = 10 * 60 * 1000;
var OTP_VERIFY_TOKEN_TTL_MS = 15 * 60 * 1000;
var OTP_RESEND_COOLDOWN_SECONDS = 60;
var OTP_MAX_ATTEMPTS = 5;
var OTP_MAX_SENDS_PER_HOUR = 5;

function getAuthCredentialsSheet() {
  return getOrCreateSheet(AUTH_CREDENTIALS_SHEET);
}

function getOtpVerificationSheet() {
  return getOrCreateSheet(OTP_VERIFICATION_SHEET);
}

function isValidEmailAddress(email) {
  var normalized = String(email || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized);
}

function maskEmailAddress(email) {
  var normalized = String(email || '').trim().toLowerCase();
  var parts = normalized.split('@');
  if (parts.length !== 2) return '';
  var local = parts[0];
  var visible = local.length <= 2 ? local.charAt(0) : local.substring(0, 2);
  return visible + '******@' + parts[1];
}

function validateNewPassword(password) {
  var value = String(password || '');
  if (value.length < 8) {
    return { valid: false, message: 'Password must contain at least 8 characters.' };
  }
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) {
    return { valid: false, message: 'Password must contain at least one letter and one number.' };
  }
  return { valid: true };
}

function getOrCreateOtpSecret() {
  var secret = PropertiesService.getScriptProperties().getProperty('OTP_SECRET');
  if (!secret || !String(secret).trim()) {
    throw new Error('OTP_SECRET is not configured. Run Verify/Create Google Sheet setup and try again.');
  }
  return String(secret).trim();
}

function computeOtpHash(challengeId, otp) {
  var payload = String(challengeId || '') + ':' + String(otp || '');
  var sig = Utilities.computeHmacSha256Signature(payload, getOrCreateOtpSecret());
  return sig.map(function(b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
}

function generateSixDigitOtp() {
  var seed = Utilities.getUuid() + ':' + Date.now() + ':' + Math.random();
  var sig = Utilities.computeHmacSha256Signature(seed, getOrCreateOtpSecret());
  var hex = sig.slice(0, 6).map(function(b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
  var num = parseInt(hex, 16) % 1000000;
  return ('000000' + num).slice(-6);
}

function generateOtpVerificationToken(challengeId, purpose, principalId) {
  var expiry = Date.now() + OTP_VERIFY_TOKEN_TTL_MS;
  var principal = normalizeEmpId(principalId) || String(principalId || '').trim().toLowerCase();
  var payload = 'OTPV1:' + challengeId + ':' + purpose + ':' + principal + ':' + expiry;
  var sig = Utilities.computeHmacSha256Signature(payload, getOrCreateOtpSecret());
  var signature = sig.map(function(b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
  return payload + ':' + signature;
}

function verifyOtpVerificationToken(token, expectedPurpose, expectedPrincipalId) {
  if (!token) return null;
  var parts = String(token).split(':');
  if (parts.length !== 6 || parts[0] !== 'OTPV1') return null;

  var challengeId = parts[1];
  var purpose = parts[2];
  var principalId = parts[3];
  var expiry = parseInt(parts[4], 10);
  var receivedSig = parts[5];

  if (purpose !== expectedPurpose || isNaN(expiry) || Date.now() > expiry) return null;

  var expectedPrincipal = normalizeEmpId(expectedPrincipalId) || String(expectedPrincipalId || '').trim().toLowerCase();
  if (principalId !== expectedPrincipal) return null;

  var payload = parts.slice(0, 5).join(':');
  var sig = Utilities.computeHmacSha256Signature(payload, getOrCreateOtpSecret());
  var expectedSig = sig.map(function(b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
  if (!timingSafeEqual(receivedSig, expectedSig)) return null;

  return { challengeId: challengeId, purpose: purpose, principalId: principalId, expiry: expiry };
}

function getAuthCredentialRecord(employeeId, forceFresh) {
  var cleanId = normalizeEmpId(employeeId);
  if (!cleanId) return null;

  // Request-local reuse only. This cache is reset at the start of every doGet/doPost,
  // so account/password changes are still authoritative on the very next request.
  if (!forceFresh && Object.prototype.hasOwnProperty.call(_executionCredentialCache, cleanId)) {
    return _executionCredentialCache[cleanId];
  }

  var sheet = getAuthCredentialsSheet();
  var layout = cneHeaderLayout_(sheet, CNE_SHEET_HEADERS[AUTH_CREDENTIALS_SHEET]);
  var rowIndex = findExactEmployeeRow_(sheet, layout.positions[0] + 1, cleanId, 2);
  if (rowIndex < 2) {
    _executionCredentialCache[cleanId] = null;
    return null;
  }

  var row = cneReadHeaderRows_(sheet, CNE_SHEET_HEADERS[AUTH_CREDENTIALS_SHEET], rowIndex, 1, layout)[0];
  if (normalizeEmpId(row[0]) !== cleanId) {
    _executionCredentialCache[cleanId] = null;
    return null;
  }
  var record = {
    rowIndex: rowIndex,
    employeeId: cleanId,
    passwordHash: String(row[1] || '').trim(),
    passwordSalt: String(row[2] || '').trim(),
    passwordVersion: Math.max(1, parseInt(row[3] || '1', 10) || 1),
    passwordCreatedAt: String(row[4] || '').trim(),
    passwordChangedAt: String(row[5] || '').trim(),
    lastLoginAt: String(row[6] || '').trim(),
    accountStatus: String(row[7] || '').trim().toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    failedLoginCount: parseInt(row[8] || '0', 10) || 0,
    lockedUntil: String(row[9] || '').trim(),
    createdAt: String(row[10] || '').trim(),
    updatedAt: String(row[11] || '').trim()
  };
  _executionCredentialCache[cleanId] = record;
  return record;
}

function clearCredentialSecurityCache(employeeId) {
  var cleanId = normalizeEmpId(employeeId);
  if (cleanId) {
    CacheService.getScriptCache().remove('cred_sec_' + cleanId);
    delete _executionCredentialCache[cleanId];
  }
}

function upsertPasswordCredential(employeeId, newPassword, prepared) {
  var cleanId = normalizeEmpId(employeeId);
  var validation = validateNewPassword(newPassword);
  if (!cleanId || !validation.valid) {
    throw new Error(validation.message || 'Valid Employee ID and password are required.');
  }

  var sheet = getAuthCredentialsSheet();
  var record = getAuthCredentialRecord(cleanId);
  if (record && record.accountStatus === 'INACTIVE') {
    var inactiveError = new Error('Your CNE account is inactive. Please contact Nursing Administration.');
    inactiveError.code = 'ACCOUNT_INACTIVE';
    throw inactiveError;
  }

  if (!prepared) throw new Error('Prepared adaptive password hash required.');
  var salt=prepared.salt, hash=prepared.hash;
  var nowIso = new Date().toISOString();
  var nextVersion = record ? Math.max(1, record.passwordVersion + 1) : 1;
  var passwordCreatedAt = record && record.passwordCreatedAt ? record.passwordCreatedAt : nowIso;
  var createdAt = record && record.createdAt ? record.createdAt : nowIso;
  var lastLoginAt = record ? record.lastLoginAt : '';
  var accountStatus = record ? record.accountStatus : 'ACTIVE';

  var row = [
    cleanId, hash, salt, nextVersion, passwordCreatedAt, nowIso,
    lastLoginAt, accountStatus, 0, '', createdAt, nowIso
  ];

  var headers = CNE_SHEET_HEADERS[AUTH_CREDENTIALS_SHEET];
  var layout = cneHeaderLayout_(sheet, headers);
  cneRevokeLoginSessions_('EMPLOYEE',cleanId,null);
  if (record) {
    var changes = {};
    headers.forEach(function(header, index) { changes[header] = row[index]; });
    cneUpdateHeaderFields_(sheet, record.rowIndex, changes, layout);
  } else {
    cneWriteHeaderRows_(sheet, headers, [row], sheet.getLastRow() + 1, layout);
  }

  clearCredentialSecurityCache(cleanId);
  invalidateUserRoleCache(cleanId);
  return { passwordVersion: nextVersion, accountStatus: accountStatus, created: !record || !record.passwordHash };
}

function handleLogin(params) {
  var employeeId = normalizeEmpId(params.employeeId);
  var password = String(params.password || '');
  if (!employeeId || !password) {
    return { success: false, message: 'Employee ID and password are required.' };
  }

  // Fast public-directory check before waiting for the auth transaction lock.
  var officer;
  try {
    officer = findOfficerByIdTargeted_(employeeId);
  } catch (err) {
    return { success: false, message: err.message || 'Error accessing Officers data.' };
  }
  if (!officer) {
    logAuditAction('LOGIN_FAILED', employeeId, 'Employee ID not found in Officers data', 'FAILED');
    return { success: false, message: 'Invalid Employee ID or password.' };
  }

  var snapshot=getAuthCredentialRecord(employeeId,true);
  // Do not spend the adaptive work factor on locked/inactive/unconfigured accounts.
  var prechecked=!!(cneHasCurrentPassword_(snapshot) && snapshot.accountStatus!=='INACTIVE' &&
    !(snapshot.lockedUntil && Date.now()<new Date(snapshot.lockedUntil).getTime()));
  var passwordMatches=prechecked && cneVerifyPassword_(password,snapshot);

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (e) {
    return { success: false, errorCode: 'SERVER_BUSY', message: 'Server is busy. Please try again.' };
  }

  try {
    // Re-resolve the employee and credential while serialized. This prevents concurrent
    // failures from losing counter increments and prevents login against stale employee data.
    officer = findOfficerByIdFresh_(employeeId);
    if (!officer) {
      logAuditAction('LOGIN_FAILED', employeeId, 'Employee ID no longer present in Officers data', 'FAILED');
      return { success: false, message: 'Invalid Employee ID or password.' };
    }

    var record = getAuthCredentialRecord(employeeId,true);
    if (record && record.accountStatus === 'INACTIVE') {
      logAuditAction('LOGIN_FAILED', employeeId, 'Inactive account login attempt', 'BLOCKED');
      return { success: false, errorCode: 'ACCOUNT_INACTIVE', message: 'Your CNE account is inactive. Please contact Nursing Administration.' };
    }

    if (!cneHasCurrentPassword_(record)) {
      return {
        success: false,
        errorCode: 'PASSWORD_NOT_SET',
        message: 'No supported personal password is set for this Employee ID. Use Create / Reset Password to verify your registered email and create a password.'
      };
    }

    var nowMs = Date.now();
    var lockedUntilMs = record.lockedUntil ? new Date(record.lockedUntil).getTime() : 0;
    if (lockedUntilMs && !isNaN(lockedUntilMs) && nowMs < lockedUntilMs) {
      return { success: false, errorCode: 'RATE_LIMITED', message: 'Too many failed login attempts. Please try again after 15 minutes.' };
    }

    if (!prechecked || !cneSameCredential_(snapshot,record)) return {success:false,errorCode:'AUTH_STATE_CHANGED',message:'Account state changed. Please sign in again.'};
    if (!passwordMatches) {
      var failures = (lockedUntilMs && nowMs >= lockedUntilMs) ? 1 : (record.failedLoginCount + 1);
      var newLockedUntil = '';
      if (failures >= 5) {
        failures = 5;
        newLockedUntil = new Date(nowMs + 15 * 60 * 1000).toISOString();
      }
      var authSheet = getAuthCredentialsSheet();
      cneUpdateHeaderFields_(authSheet, record.rowIndex, {
        'Failed_Login_Count': failures, 'Locked_Until': newLockedUntil,
        'Updated_At': new Date().toISOString()
      });
      clearCredentialSecurityCache(employeeId);
      logAuditAction('LOGIN_FAILED', employeeId, 'Invalid credentials attempt', 'FAILED');
      return {
        success: false,
        errorCode: failures >= 5 ? 'RATE_LIMITED' : 'INVALID_CREDENTIALS',
        message: failures >= 5 ? 'Too many failed login attempts. Please try again after 15 minutes.' : 'Invalid Employee ID or password.'
      };
    }

    var authSheet = getAuthCredentialsSheet();
    var nowIso = new Date().toISOString();
    var loginChanges={'Last_Login_At': nowIso, 'Failed_Login_Count': 0, 'Locked_Until': '', 'Updated_At': nowIso};
    cneUpdateHeaderFields_(authSheet,record.rowIndex,loginChanges);
    clearCredentialSecurityCache(employeeId);

    var roleInfo = getUserRoleInfo(employeeId, true);
    var token = generateSessionToken(employeeId, record, roleInfo);
    logAuditAction('LOGIN_SUCCESS', employeeId, 'Role: ' + roleInfo.role, 'SUCCESS');

    return {
      success: true,
      message: 'Login successful',
      data: {
        employeeId: officer.employeeId,
        name: officer.name,
        designation: officer.designation,
        role: roleInfo.role,
        assignedArea: roleInfo.assignedArea,
        assignedAreas: roleInfo.assignedAreas,
        token: token
      }
    };
  } finally {
    lock.releaseLock();
  }
}

function handleChangePassword(params, session) {
  if (!session) {
    return { success: false, errorCode: 'UNAUTHORIZED', message: 'Invalid or expired session. Please log in again.' };
  }

  var empId = normalizeEmpId(session.employeeId);
  var currentPassword = String(params.currentPassword || '');
  var newPassword = String(params.newPassword || '');

  if (!currentPassword) {
    return {
      success: false,
      errorCode: 'CURRENT_PASSWORD_REQUIRED',
      message: 'Current password is required.'
    };
  }

  var validation = validateNewPassword(newPassword);
  if (!validation.valid) return { success: false, message: validation.message };

  var snapshot=getAuthCredentialRecord(empId,true);
  var currentMatches=!!(cneHasCurrentPassword_(snapshot) && snapshot.accountStatus!=='INACTIVE' && cneVerifyPassword_(currentPassword,snapshot));
  var prepared=currentMatches && !timingSafeEqual(newPassword,currentPassword)?cnePreparePassword_(newPassword):null;
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (e) {
    return { success: false, message: 'Server is busy. Please try again.' };
  }

  try {
    var freshSessionCheck = refreshMutationSession(session);
    if (!freshSessionCheck.success) return freshSessionCheck;
    session = freshSessionCheck.session;

    // Re-read the credential while holding the lock. A valid authenticated session
    // should always have a personal password, but fail closed if the account state
    // changed after the session was issued.
    var record = getAuthCredentialRecord(empId,true);
    if (!cneHasCurrentPassword_(record)) {
      return {
        success: false,
        errorCode: 'PASSWORD_NOT_SET',
        message: 'No personal password is currently set. Please use Create / Reset Password.'
      };
    }
    if (record.accountStatus === 'INACTIVE') {
      return {
        success: false,
        errorCode: 'ACCOUNT_INACTIVE',
        message: 'Your CNE account is inactive. Please contact Nursing Administration.'
      };
    }

    if (!cneSameCredential_(snapshot,record)) return {success:false,errorCode:'AUTH_STATE_CHANGED',message:'Account state changed. Please retry.'};
    if (!currentMatches) {
      logAuditAction('PASSWORD_CHANGE_FAILED', empId, 'Incorrect current password', 'FAILED');
      return {
        success: false,
        errorCode: 'INVALID_CURRENT_PASSWORD',
        message: 'Current password is incorrect.'
      };
    }

    if (!prepared) {
      return {
        success: false,
        errorCode: 'PASSWORD_UNCHANGED',
        message: 'New password must be different from your current password.'
      };
    }

    var result = upsertPasswordCredential(empId, newPassword, prepared);
    var officer = findOfficerById(empId);
    var roleInfo = getUserRoleInfo(empId);
    var newToken = generateSessionToken(empId, null, roleInfo);
    logAuditAction('PASSWORD_CHANGED', empId, 'User changed personal password after current-password verification; version ' + result.passwordVersion, 'SUCCESS');

    return {
      success: true,
      message: 'Password updated successfully.',
      data: {
        employeeId: officer ? officer.employeeId : empId,
        name: officer ? officer.name : '',
        designation: officer ? officer.designation : '',
        role: roleInfo.role,
        assignedArea: roleInfo.assignedArea,
        assignedAreas: roleInfo.assignedAreas,
        token: newToken
      }
    };
  } finally {
    lock.releaseLock();
  }
}

function getOtpChallengeById(challengeId) {
  var clean = String(challengeId || '').trim();
  if (!clean) return null;
  var sheet = getOtpVerificationSheet();
  if (sheet.getLastRow() <= 1) return null;
  var layout = cneHeaderLayout_(sheet, CNE_SHEET_HEADERS[OTP_VERIFICATION_SHEET]);
  var rowIndex = findExactRowInColumn_(sheet, layout.positions[0], clean, 2);
  if (rowIndex < 2) return null;
  var row = cneReadHeaderRows_(sheet, CNE_SHEET_HEADERS[OTP_VERIFICATION_SHEET], rowIndex, 1, layout)[0];
  return {
    rowIndex: rowIndex,
    challengeId: clean,
    purpose: String(row[1] || '').trim(),
    principalType: String(row[2] || '').trim(),
    principalId: String(row[3] || '').trim(),
    email: String(row[4] || '').trim().toLowerCase(),
    otpHash: String(row[5] || '').trim(),
    expiresAt: String(row[6] || '').trim(),
    attempts: parseInt(row[7] || '0', 10) || 0,
    maxAttempts: parseInt(row[8] || String(OTP_MAX_ATTEMPTS), 10) || OTP_MAX_ATTEMPTS,
    resendAvailableAt: String(row[9] || '').trim(),
    verifiedAt: String(row[10] || '').trim(),
    consumedAt: String(row[11] || '').trim(),
    status: String(row[12] || '').trim().toUpperCase(),
    createdAt: String(row[13] || '').trim(),
    updatedAt: String(row[14] || '').trim()
  };
}

function invalidateOpenOtpChallenges(purpose, principalId) {
  var sheet = getOtpVerificationSheet();
  if (sheet.getLastRow() <= 1) return;
  var normalizedPrincipal = normalizeEmpId(principalId) || String(principalId || '').trim().toLowerCase();
  var layout = cneHeaderLayout_(sheet, CNE_SHEET_HEADERS[OTP_VERIFICATION_SHEET]);
  var matchingRows = findExactRowsInColumn_(sheet, layout.positions[3], normalizedPrincipal, 2);
  var statusRanges = [];
  var updatedRanges = [];
  for (var i = 0; i < matchingRows.length; i++) {
    var row = cneReadHeaderRows_(sheet, CNE_SHEET_HEADERS[OTP_VERIFICATION_SHEET], matchingRows[i], 1, layout)[0];
    var rowPurpose = String(row[1] || '').trim();
    var status = String(row[12] || '').trim().toUpperCase();
    if (rowPurpose === purpose && (status === 'PENDING' || status === 'VERIFIED')) {
      statusRanges.push(cneColumnLetter_(layout.positions[12] + 1) + matchingRows[i]);
      updatedRanges.push(cneColumnLetter_(layout.positions[14] + 1) + matchingRows[i]);
    }
  }
  if (statusRanges.length > 0) {
    sheet.getRangeList(statusRanges).setValue('SUPERSEDED');
    sheet.getRangeList(updatedRanges).setValue(new Date().toISOString());
  }
}

function countRecentOtpSends(purpose, principalId, sinceMs) {
  var sheet = getOtpVerificationSheet();
  if (sheet.getLastRow() <= 1) return 0;
  var normalizedPrincipal = normalizeEmpId(principalId) || String(principalId || '').trim().toLowerCase();
  var layout = cneHeaderLayout_(sheet, CNE_SHEET_HEADERS[OTP_VERIFICATION_SHEET]);
  var matchingRows = findExactRowsInColumn_(sheet, layout.positions[3], normalizedPrincipal, 2);
  var count = 0;
  for (var i = 0; i < matchingRows.length; i++) {
    var row = cneReadHeaderRows_(sheet, CNE_SHEET_HEADERS[OTP_VERIFICATION_SHEET], matchingRows[i], 1, layout)[0];
    var rowPurpose = String(row[1] || '').trim();
    if (rowPurpose !== purpose) continue;
    var createdMs = new Date(row[13]).getTime();
    if (!isNaN(createdMs) && createdMs >= sinceMs) count++;
  }
  return count;
}

function getLatestOtpChallengeForPrincipal_(purpose, principalId) {
  var sheet = getOtpVerificationSheet();
  if (sheet.getLastRow() <= 1) return null;
  var normalizedPrincipal = normalizeEmpId(principalId) || String(principalId || '').trim().toLowerCase();
  var layout = cneHeaderLayout_(sheet, CNE_SHEET_HEADERS[OTP_VERIFICATION_SHEET]);
  var matchingRows = findExactRowsInColumn_(sheet, layout.positions[3], normalizedPrincipal, 2);
  var latest = null;
  var latestMs = -1;
  for (var i = 0; i < matchingRows.length; i++) {
    var row = cneReadHeaderRows_(sheet, CNE_SHEET_HEADERS[OTP_VERIFICATION_SHEET], matchingRows[i], 1, layout)[0];
    var rowPurpose = String(row[1] || '').trim();
    if (rowPurpose !== purpose) continue;
    var createdMs = new Date(row[13]).getTime();
    if (isNaN(createdMs)) createdMs = 0;
    if (!latest || createdMs >= latestMs) {
      latestMs = createdMs;
      latest = {
        rowIndex: matchingRows[i],
        challengeId: String(row[0] || '').trim(),
        purpose: rowPurpose,
        principalId: String(row[3] || '').trim(),
        status: String(row[12] || '').trim().toUpperCase(),
        resendAvailableAt: String(row[9] || '').trim(),
        createdAt: String(row[13] || '').trim()
      };
    }
  }
  return latest;
}

function getOtpCooldownRemainingSeconds_(purpose, principalId) {
  var latest = getLatestOtpChallengeForPrincipal_(purpose, principalId);
  if (!latest) return 0;
  // A delivery failure is intentionally retryable immediately. Superseded/invalidated
  // rows are historical and must never block the current request.
  if (latest.status === 'SEND_FAILED' || latest.status === 'SUPERSEDED' || latest.status === 'INVALIDATED') return 0;
  var resendMs = new Date(latest.resendAvailableAt).getTime();
  if (isNaN(resendMs)) return 0;
  return Math.max(0, Math.ceil((resendMs - Date.now()) / 1000));
}

function handleRequestPasswordOtp(params) {
  var employeeId = normalizeEmpId(params.employeeId);
  if (!employeeId) return { success: false, message: 'Employee ID is required.' };

  var cooldownKey = 'otp_cd_' + employeeId;
  var cache = CacheService.getScriptCache();
  if (cache.get(cooldownKey)) {
    return { success: false, errorCode: 'OTP_COOLDOWN', message: 'Please wait 60 seconds before requesting another verification code.' };
  }

  var officer;
  try {
    officer = findOfficerById(employeeId);
  } catch (e) {
    return { success: false, message: e.message || 'Unable to access Officers data.' };
  }
  if (!officer) return { success: false, message: 'Employee ID was not found in Officers data.' };

  var email = String(officer.email || '').trim().toLowerCase();
  if (!isValidEmailAddress(email)) {
    return {
      success: false,
      errorCode: 'EMAIL_NOT_AVAILABLE',
      message: 'A valid registered email address is not available for this Employee ID. Please contact the CNE administrator to update Officers data.'
    };
  }

  var credential = getAuthCredentialRecord(employeeId);
  if (credential && credential.accountStatus === 'INACTIVE') {
    return { success: false, errorCode: 'ACCOUNT_INACTIVE', message: 'Your CNE account is inactive. Please contact Nursing Administration.' };
  }

  if (countRecentOtpSends(OTP_PURPOSE_PASSWORD, employeeId, Date.now() - 60 * 60 * 1000) >= OTP_MAX_SENDS_PER_HOUR) {
    return { success: false, errorCode: 'OTP_RATE_LIMITED', message: 'Too many verification-code requests. Please try again later.' };
  }

  var remainingQuota = MailApp.getRemainingDailyQuota();
  if (remainingQuota < 1) {
    return {
      success: false,
      errorCode: 'EMAIL_QUOTA_EXHAUSTED',
      message: 'Email verification is temporarily unavailable because the daily email quota has been reached. Please contact the CNE administrator.'
    };
  }

  // Reserve OTP creation atomically. The cooldown is written BEFORE releasing the lock,
  // so two simultaneous requests for the same employee cannot both create active challenges.
  var challengeId = '';
  var otp = '';
  var otpSheet = null;
  var otpCreationLock = LockService.getScriptLock();
  try {
    otpCreationLock.waitLock(10000);
  } catch (lockErr) {
    return { success: false, errorCode: 'SERVER_BUSY', message: 'Server is busy processing another verification request. Please try again.' };
  }

  try {
    // Re-check mutable controls while holding the lock. The checks above are only fast rejects.
    if (cache.get(cooldownKey)) {
      return { success: false, errorCode: 'OTP_COOLDOWN', message: 'Please wait 60 seconds before requesting another verification code.' };
    }
    var authoritativeCooldownSeconds = getOtpCooldownRemainingSeconds_(OTP_PURPOSE_PASSWORD, employeeId);
    if (authoritativeCooldownSeconds > 0) {
      return { success: false, errorCode: 'OTP_COOLDOWN', message: 'Please wait ' + authoritativeCooldownSeconds + ' seconds before requesting another verification code.' };
    }
    if (countRecentOtpSends(OTP_PURPOSE_PASSWORD, employeeId, Date.now() - 60 * 60 * 1000) >= OTP_MAX_SENDS_PER_HOUR) {
      return { success: false, errorCode: 'OTP_RATE_LIMITED', message: 'Too many verification-code requests. Please try again later.' };
    }

    // Re-read authoritative identity/account state while serialized. The registered
    // email may have changed between the fast pre-check and challenge creation.
    officer = findOfficerByIdFresh_(employeeId);
    if (!officer) return { success: false, message: 'Employee ID was not found in Officers data.' };
    email = String(officer.email || '').trim().toLowerCase();
    if (!isValidEmailAddress(email)) {
      return { success: false, errorCode: 'EMAIL_NOT_AVAILABLE', message: 'A valid registered email address is not available for this Employee ID. Please contact the CNE administrator to update Officers data.' };
    }
    credential = getAuthCredentialRecord(employeeId);
    if (credential && credential.accountStatus === 'INACTIVE') {
      return { success: false, errorCode: 'ACCOUNT_INACTIVE', message: 'Your CNE account is inactive. Please contact Nursing Administration.' };
    }

    // A newly-created challenge supersedes every older open challenge for this purpose/principal.
    invalidateOpenOtpChallenges(OTP_PURPOSE_PASSWORD, employeeId);

    challengeId = Utilities.getUuid().replace(/-/g, '');
    otp = generateSixDigitOtp();
    var otpHash = computeOtpHash(challengeId, otp);
    var now = new Date();
    var nowIso = now.toISOString();
    var expiresAt = new Date(now.getTime() + OTP_TTL_MS).toISOString();
    var resendAt = new Date(now.getTime() + OTP_RESEND_COOLDOWN_SECONDS * 1000).toISOString();

    otpSheet = getOtpVerificationSheet();
    cneWriteHeaderRows_(otpSheet, CNE_SHEET_HEADERS[OTP_VERIFICATION_SHEET], [[
      challengeId, OTP_PURPOSE_PASSWORD, 'INTERNAL', employeeId, email, otpHash,
      expiresAt, 0, OTP_MAX_ATTEMPTS, resendAt, '', '', 'PENDING', nowIso, nowIso
    ]], otpSheet.getLastRow()+1);

    // Set cooldown before releasing the lock to close the concurrent-request race window.
    cache.put(cooldownKey, '1', OTP_RESEND_COOLDOWN_SECONDS);
  } finally {
    otpCreationLock.releaseLock();
  }

  try {
    MailApp.sendEmail({
      to: email,
      subject: 'CNE Management System verification code',
      body:
        'CNE Management System Verification Code\n\n' +
        'Your 6-digit verification code is: ' + otp + '\n\n' +
        'This code expires in 10 minutes and can be used only once.\n' +
        'If you did not request this code, please ignore this email.\n\n' +
        'AIIMS Rishikesh - CNE Management System'
    });
  } catch (sendErr) {
    var sendFailLock = LockService.getScriptLock();
    try {
      sendFailLock.waitLock(10000);
      var challenge = getOtpChallengeById(challengeId);
      var latestChallenge = getLatestOtpChallengeForPrincipal_(OTP_PURPOSE_PASSWORD, employeeId);
      var failedChallengeIsLatest = Boolean(latestChallenge && latestChallenge.challengeId === challengeId);
      if (challenge && challenge.status === 'PENDING' && otpSheet && failedChallengeIsLatest) {
        cneUpdateHeaderFields_(otpSheet, challenge.rowIndex, {'Status':'SEND_FAILED','Updated_At':new Date().toISOString()});
        // Remove cooldown only for the challenge whose email actually failed. Never
        // erase a newer request's cooldown if this older email completes/fails late.
        try { cache.remove(cooldownKey); } catch (cacheErr) {}
      }
    } finally {
      try { sendFailLock.releaseLock(); } catch (releaseErr) {}
    }
    logAuditAction('PASSWORD_OTP_SEND_FAILED', employeeId, 'Email delivery failed', 'FAILED');
    return { success: false, errorCode: 'OTP_EMAIL_FAILED', message: 'The verification email could not be sent. Please try again or contact the CNE administrator.' };
  }

  logAuditAction('PASSWORD_OTP_SENT', employeeId, 'OTP sent to registered email ' + maskEmailAddress(email), 'SUCCESS');

  return {
    success: true,
    message: 'A 6-digit verification code has been sent to your registered email.',
    data: {
      challengeId: challengeId,
      maskedEmail: maskEmailAddress(email),
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      resendAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      employeeName: officer.name || ''
    }
  };
}

function handleVerifyPasswordOtp(params) {
  var employeeId = normalizeEmpId(params.employeeId);
  var challengeId = String(params.challengeId || '').trim();
  var otp = String(params.otp || '').trim();

  if (!employeeId || !challengeId || !/^\d{6}$/.test(otp)) {
    return { success: false, message: 'Employee ID, challenge, and a valid 6-digit verification code are required.' };
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (e) {
    return { success: false, message: 'Server is busy. Please try again.' };
  }

  try {
    var challenge = getOtpChallengeById(challengeId);
    if (!challenge || challenge.purpose !== OTP_PURPOSE_PASSWORD || normalizeEmpId(challenge.principalId) !== employeeId) {
      return { success: false, errorCode: 'OTP_INVALID', message: 'Verification code is invalid or expired.' };
    }
    if (challenge.status !== 'PENDING') {
      return { success: false, errorCode: 'OTP_INVALID', message: 'Verification code is no longer active. Request a new code.' };
    }

    var liveOfficer = findOfficerByIdFresh_(employeeId);
    var liveCredential = getAuthCredentialRecord(employeeId);
    var liveEmail = liveOfficer ? String(liveOfficer.email || '').trim().toLowerCase() : '';
    if (!liveOfficer || !isValidEmailAddress(liveEmail) || liveEmail !== String(challenge.email || '').trim().toLowerCase()) {
      var changedSheet = getOtpVerificationSheet();
      cneUpdateHeaderFields_(changedSheet, challenge.rowIndex, {'Status':'INVALIDATED','Updated_At':new Date().toISOString()});
      return { success: false, errorCode: 'OTP_IDENTITY_CHANGED', message: 'Registered employee/email details changed. Request a new verification code.' };
    }
    if (liveCredential && liveCredential.accountStatus === 'INACTIVE') {
      return { success: false, errorCode: 'ACCOUNT_INACTIVE', message: 'Your CNE account is inactive. Please contact Nursing Administration.' };
    }

    var expiresMs = new Date(challenge.expiresAt).getTime();
    if (isNaN(expiresMs) || Date.now() > expiresMs) {
      var otpSheet = getOtpVerificationSheet();
      cneUpdateHeaderFields_(otpSheet, challenge.rowIndex, {'Status':'EXPIRED','Updated_At':new Date().toISOString()});
      return { success: false, errorCode: 'OTP_EXPIRED', message: 'Verification code has expired. Request a new code.' };
    }

    if (challenge.attempts >= challenge.maxAttempts) {
      return { success: false, errorCode: 'OTP_LOCKED', message: 'Too many incorrect verification attempts. Request a new code.' };
    }

    var suppliedHash = computeOtpHash(challengeId, otp);
    if (!timingSafeEqual(suppliedHash, challenge.otpHash)) {
      var attempts = challenge.attempts + 1;
      var otpSheet2 = getOtpVerificationSheet();
      cneUpdateHeaderFields_(otpSheet2, challenge.rowIndex, {'Attempts':attempts,'Status':attempts >= challenge.maxAttempts ? 'LOCKED' : 'PENDING','Updated_At':new Date().toISOString()});
      logAuditAction('PASSWORD_OTP_FAILED', employeeId, 'Incorrect OTP attempt ' + attempts, 'FAILED');
      return {
        success: false,
        errorCode: attempts >= challenge.maxAttempts ? 'OTP_LOCKED' : 'OTP_INVALID',
        message: attempts >= challenge.maxAttempts ? 'Too many incorrect verification attempts. Request a new code.' : 'Incorrect verification code.'
      };
    }

    var verifiedAt = new Date().toISOString();
    var otpSheet3 = getOtpVerificationSheet();
    cneUpdateHeaderFields_(otpSheet3, challenge.rowIndex, {'OTP_Hash':'','Verified_At':verifiedAt,'Status':'VERIFIED','Updated_At':verifiedAt});

    var verificationToken = generateOtpVerificationToken(challengeId, OTP_PURPOSE_PASSWORD, employeeId);
    logAuditAction('PASSWORD_OTP_VERIFIED', employeeId, 'Registered email verified', 'SUCCESS');

    return {
      success: true,
      message: 'Email verification successful. You can now create your password.',
      data: { verificationToken: verificationToken, expiresInSeconds: Math.floor(OTP_VERIFY_TOKEN_TTL_MS / 1000) }
    };
  } finally {
    lock.releaseLock();
  }
}

function handleSetPasswordWithOtp(params) {
  var employeeId = normalizeEmpId(params.employeeId);
  var verificationToken = String(params.verificationToken || '').trim();
  var newPassword = String(params.newPassword || '');
  var passwordValidation = validateNewPassword(newPassword);

  if (!employeeId || !verificationToken || !passwordValidation.valid) {
    return { success: false, message: passwordValidation.message || 'Employee ID, verification token, and new password are required.' };
  }

  var tokenData = verifyOtpVerificationToken(verificationToken, OTP_PURPOSE_PASSWORD, employeeId);
  if (!tokenData) {
    return { success: false, errorCode: 'VERIFICATION_EXPIRED', message: 'Email verification has expired or is invalid. Please request a new verification code.' };
  }

  var preliminaryChallenge=getOtpChallengeById(tokenData.challengeId);
  if(!preliminaryChallenge || preliminaryChallenge.status!=='VERIFIED' || preliminaryChallenge.consumedAt || normalizeEmpId(preliminaryChallenge.principalId)!==employeeId) return {success:false,errorCode:'VERIFICATION_ALREADY_USED',message:'This verification has already been used or is no longer valid.'};
  var prepared=cnePreparePassword_(newPassword);
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (e) {
    return { success: false, message: 'Server is busy. Please try again.' };
  }

  try {
    if (!verifyOtpVerificationToken(verificationToken,OTP_PURPOSE_PASSWORD,employeeId)) return {success:false,errorCode:'VERIFICATION_EXPIRED',message:'Email verification has expired.'};
    var challenge = getOtpChallengeById(tokenData.challengeId);
    if (!challenge || challenge.status !== 'VERIFIED' || challenge.consumedAt || normalizeEmpId(challenge.principalId) !== employeeId) {
      return { success: false, errorCode: 'VERIFICATION_ALREADY_USED', message: 'This verification has already been used or is no longer valid.' };
    }

    var officer = findOfficerByIdFresh_(employeeId);
    if (!officer) return { success: false, message: 'Employee ID was not found in Officers data.' };
    var currentRegisteredEmail = String(officer.email || '').trim().toLowerCase();
    if (!isValidEmailAddress(currentRegisteredEmail) || currentRegisteredEmail !== String(challenge.email || '').trim().toLowerCase()) {
      return { success: false, errorCode: 'OTP_IDENTITY_CHANGED', message: 'Registered employee/email details changed. Please request a new verification code.' };
    }

    // Consume the verified challenge BEFORE changing credentials. If the password write
    // later fails, the OTP remains non-replayable and the user must request a fresh code.
    var consumedAt = new Date().toISOString();
    var otpSheet = getOtpVerificationSheet();
    cneUpdateHeaderFields_(otpSheet, challenge.rowIndex, {'Consumed_At':consumedAt,'Status':'CONSUMED','Updated_At':consumedAt});

    var result = upsertPasswordCredential(employeeId, newPassword, prepared);

    logAuditAction(
      result.created ? 'PASSWORD_CREATED' : 'PASSWORD_RESET_SUCCESS',
      employeeId,
      'Password established after registered-email OTP verification; version ' + result.passwordVersion,
      'SUCCESS'
    );

    return {
      success: true,
      message: result.created ? 'Password created successfully. You can now log in.' : 'Password reset successfully. You can now log in with your new password.',
      data: { passwordVersion: result.passwordVersion }
    };
  } catch (err) {
    if (err && err.code === 'ACCOUNT_INACTIVE') {
      return { success: false, errorCode: 'ACCOUNT_INACTIVE', message: err.message };
    }
    return { success: false, message: err && err.message ? err.message : 'Unable to update password.' };
  } finally {
    lock.releaseLock();
  }
}
/**
 * Admin reset no longer assigns a shared/default password.
 * It clears the password, increments Password Version, invalidates existing sessions,
 * and requires the employee to complete the registered-email OTP flow.
 */
function handleAdminResetPassword(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  var targetEmpId = normalizeEmpId(params.targetEmployeeId || params.employeeId);
  if (!targetEmpId) return { success: false, message: 'Target Employee ID is required.' };

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (e) {
    return { success: false, errorCode: 'SERVER_BUSY', message: 'Server is busy. Please try again.' };
  }

  try {
    var freshAdmin = requireFreshAdminMutation(session);
    if (!freshAdmin.success) return freshAdmin;
    session = freshAdmin.session;

    var targetOfficer = findOfficerByIdFresh_(targetEmpId);
    if (!targetOfficer) return { success: false, message: 'Employee ID (' + targetEmpId + ') not found in Officers data.' };

    var sheet = getAuthCredentialsSheet();
    var record = getAuthCredentialRecord(targetEmpId);
    var nowIso = new Date().toISOString();

    if (record && record.accountStatus === 'INACTIVE') {
      return { success: false, errorCode: 'ACCOUNT_INACTIVE', message: 'The target CNE account is inactive.' };
    }

    cneRevokeLoginSessions_('EMPLOYEE',targetEmpId,null);
    if (record) {
      var nextVersion = Math.max(1, record.passwordVersion + 1);
      cneUpdateHeaderFields_(sheet, record.rowIndex, {'Password_Hash':'','Password_Salt':'','Password_Version':nextVersion,'Password_Changed_At':nowIso,'Failed_Login_Count':0,'Locked_Until':'','Updated_At':nowIso});
    } else {
      cneWriteHeaderRows_(sheet, CNE_SHEET_HEADERS[AUTH_CREDENTIALS_SHEET], [[targetEmpId, '', '', 1, '', nowIso, '', 'ACTIVE', 0, '', nowIso, nowIso]], sheet.getLastRow()+1);
    }

    clearCredentialSecurityCache(targetEmpId);
    invalidateUserRoleCache(targetEmpId);
    invalidateOpenOtpChallenges(OTP_PURPOSE_PASSWORD, targetEmpId);

    logAuditAction(
      'ADMIN_PASSWORD_RESET_REQUIRED',
      session.employeeId,
      'Password cleared for ' + targetEmpId + '; employee must verify registered email to create/reset password.',
      'SUCCESS'
    );

    return {
      success: true,
      message: 'Password access has been reset for ' + targetOfficer.name + ' (' + targetEmpId + '). The employee must now use Create / Reset Password and verify the registered email.'
    };
  } finally {
    lock.releaseLock();
  }
}

