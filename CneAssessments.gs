/**
 * Get Secure QR Token for CNE Post-Test
 * Rejects if fewer than 5 active finalized questions
 */

/**
 * Post-Test participant verification helpers.
 * Public QR participants are verified server-side before questions/submission.
 * Internal: Employee ID + Date of Joining (DOJ).
 * External: Name + Email verified by OTP, then matched using the stable
 * email-derived external participant ID. OTP verification never writes attendance.
 */
function normalizeExternalEmail(email) {
  var value = String(email || '').trim().toLowerCase();
  if (!value || value.length > 254) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return '';
  return value;
}

function cneExternalName1_(name){return String(name||'').trim().replace(/\s+/g,' ').toLowerCase();}
function makeExternalParticipantId(email, name) {
  var normalized = normalizeExternalEmail(email);
  if (!normalized) return '';
  var canonicalName=cneExternalName1_(name);
  if(name!==undefined&&!canonicalName)return '';
  var material=name===undefined?normalized:JSON.stringify(['EXTERNAL_NAME_EMAIL_V1',normalized,canonicalName]);
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, material, Utilities.Charset.UTF_8);
  var hex = digest.map(function(b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
  return 'EXT-' + hex.slice(0, 24).toUpperCase();
}

// Legacy identity resolution is intentionally CNE-scoped. A different name on
// an old email-only ID, or a matching name-only row, needs explicit review.
function cneResolveExternalIdentity1_(email,name,rows){
  var id=makeExternalParticipantId(email,name),legacy=makeExternalParticipantId(email),norm=cneExternalName1_(name),matching=[],old=[],nameOnly=false;
  if(!id)return {success:false,errorCode:'INVALID_EXTERNAL_IDENTITY',message:'Name and valid email are required.'};
  (rows||[]).forEach(function(r){if(String(r[4]).toUpperCase()!=='EXTERNAL')return;var rid=normalizeEmpId(r[2]);if(rid===id)matching.push(r);else if(rid===legacy)old.push(r);else if(!rid&&cneExternalName1_(r[3])===norm)nameOnly=true;});
  if(matching.length>1||old.length>1||(matching.length&&old.length)||(!matching.length&&!old.length&&nameOnly)||(old.length&&cneExternalName1_(old[0][3])!==norm)||(matching.length&&cneExternalName1_(matching[0][3])!==norm))return {success:false,errorCode:'EXTERNAL_IDENTITY_REVIEW',message:'A historical or conflicting external identity needs administrator review. No new attendance was created.'};
  return {success:true,id:old.length?legacy:id};
}
function cneExternalEntries1_(entries){
  if(entries===undefined||entries===null)return [];
  if(!Array.isArray(entries))return null;
  var result=[],seen=Object.create(null);
  for(var i=0;i<entries.length;i++){var e=entries[i]||{},name=sanitizeCellInput(e.name||''),email=normalizeExternalEmail(e.email);if(name.length<2||!email)return null;var id=makeExternalParticipantId(email,name);if(seen[id])return null;seen[id]=true;result.push({name:name,email:email});}
  return result;
}
function isExternalParticipantId(participantId) {
  return /^EXT-[A-F0-9]{24}$/i.test(String(participantId || '').trim());
}

function isCNEClosedForParticipantAccess(record) {
  if (!record) return true;
  var status = normalizeCNEStatus(record.status);
  return status === 'Completed' || status === 'Canceled';
}

function resolveActiveQrToken(qrToken) {
  var token = sanitizeCellInput(qrToken || '');
  if (!token) return null;
  var qrSheet = getQRTokensSheet();
  if (!qrSheet || qrSheet.getLastRow() <= 1) return null;
  var layout=cneHeaderLayout_(qrSheet,CNE_SHEET_HEADERS['QR_Tokens']);
  var rowIndex = findExactRowInColumn_(qrSheet, layout.positions[0], token, 2);
  if (rowIndex < 2) return null;
  var row=cneReadHeaderRows_(qrSheet,layout.names,rowIndex,1,layout)[0];
  var rowTok = String(row[0] || '').trim();
  var rowStatus = String(row[4] || 'ACTIVE').trim().toUpperCase();
  if (rowTok === token && rowStatus === 'ACTIVE') {
    return { qrToken: rowTok, cneId: String(row[1] || '').trim() };
  }
  return null;
}

function deactivateQRTokensForCNE(cneId, qrColMap) {
  var target = String(cneId || '').trim().toUpperCase();
  if (!target) return;
  var qrSheet = getQRTokensSheet();
  if (!qrSheet || qrSheet.getLastRow() <= 1) return;
  var cneCol = -1;
  var statusCol = -1;
  if (!qrColMap) {
    var colMap = getHeaderMap(qrSheet);
    if (colMap['cneid'] === undefined) throw new Error('QR Tokens sheet is missing the required CNE ID header.');
    cneCol = colMap['cneid'];
    if (colMap['status'] === undefined) throw new Error('QR Tokens sheet is missing required Status header.');
    statusCol=colMap['status'];
  } else {
    if (qrColMap['cneid'] === undefined) throw new Error('QR Tokens sheet is missing the required CNE ID header.');
    cneCol = qrColMap['cneid'];
    if (qrColMap['status'] === undefined) throw new Error('QR Tokens sheet is missing required Status header.');
    statusCol=qrColMap['status'];
  }
  var rows = findExactRowsInColumn_(qrSheet, cneCol, target, 2);
  var statusRanges = [];
  var colLetter = getColumnLetter_(statusCol + 1);
  for (var i = 0; i < rows.length; i++) {
    var status = String(qrSheet.getRange(rows[i], statusCol + 1).getValue() || 'ACTIVE').trim().toUpperCase();
    if (status === 'ACTIVE') statusRanges.push(colLetter + rows[i]);
  }
  if (statusRanges.length > 0) {
    if (typeof qrSheet.getRangeList === 'function') {
      qrSheet.getRangeList(statusRanges).setValue('INACTIVE');
    } else {
      for (var j = 0; j < rows.length; j++) {
        qrSheet.getRange(rows[j], statusCol + 1).setValue('INACTIVE');
      }
    }
  }
}

function generatePostTestParticipantVerificationToken(cneId, participantId, participantType, participantName) {
  var secret = PropertiesService.getScriptProperties().getProperty('SESSION_SECRET');
  if (!secret || !secret.trim()) throw new Error('SESSION_SECRET is not configured in Script Properties.');
  var type = String(participantType || '').trim().toUpperCase();
  var cne = String(cneId || '').trim().toUpperCase();
  var pid = String(participantId || '').trim().toUpperCase();
  var timestamp = Date.now();
  var nonce = Utilities.getUuid().replace(/-/g, '');
  if(type==='EXTERNAL') {
    var verifiedName=String(participantName||'').trim();
    if(verifiedName.length<2 || verifiedName.length>200) throw new Error('INVALID_EXTERNAL_NAME');
    nonce+='~'+Utilities.base64EncodeWebSafe(verifiedName,Utilities.Charset.UTF_8);
  }
  var payload = 'PT|' + type + '|' + cne + '|' + pid + '|' + timestamp + '|' + nonce;
  var sigBytes = Utilities.computeHmacSha256Signature(payload, secret.trim());
  var signature = sigBytes.map(function(b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
  return payload + '|' + signature;
}

function verifyPostTestParticipantVerificationToken(token, expectedCneId) {
  var raw = String(token || '').trim();
  var parts = raw.split('|');
  if (parts.length !== 7 || parts[0] !== 'PT') return null;
  var type = String(parts[1] || '').toUpperCase();
  var cneId = String(parts[2] || '').toUpperCase();
  var participantId = String(parts[3] || '').toUpperCase();
  var timestamp = parseInt(parts[4], 10);
  var nonce = String(parts[5] || '');
  var receivedSig = String(parts[6] || '');
  if ((type !== 'INTERNAL' && type !== 'EXTERNAL') || !cneId || !participantId || !nonce || !receivedSig) return null;
  if (expectedCneId && cneId !== String(expectedCneId).trim().toUpperCase()) return null;
  var now = Date.now();
  // Verification token is intentionally short-lived: 6 hours.
  if (isNaN(timestamp) || timestamp > now + 300000 || now - timestamp > 6 * 60 * 60 * 1000) return null;
  var secret = PropertiesService.getScriptProperties().getProperty('SESSION_SECRET');
  if (!secret || !secret.trim()) return null;
  var payload = 'PT|' + type + '|' + cneId + '|' + participantId + '|' + timestamp + '|' + nonce;
  var sigBytes = Utilities.computeHmacSha256Signature(payload, secret.trim());
  var expectedSig = sigBytes.map(function(b) { return ('0' + (b & 0xFF).toString(16)).slice(-2); }).join('');
  if (!timingSafeEqual(receivedSig, expectedSig)) return null;
  var verifiedName='';
  if(type==='EXTERNAL') {
    var encoded=nonce.split('~');
    if(encoded.length!==2 || !encoded[1]) return null;
    try {verifiedName=Utilities.newBlob(Utilities.base64DecodeWebSafe(encoded[1])).getDataAsString('UTF-8').trim();}
    catch(e) {return null;}
    if(verifiedName.length<2 || verifiedName.length>200)return null;
  }
  return { participantType:type, cneId:cneId, participantId:participantId,participantName:verifiedName };
}

/** Find a confirmed external attendee by exact email-derived ID for one CNE.
 * No unverified name-based lookup and no pending-registration dependency.
 */
function findConfirmedExternalParticipantById_(cneId, participantId) {
  var id=String(participantId||'').trim().toUpperCase();
  if(!isExternalParticipantId(id)) return null;
  var rows=cneParticipantRows_(cneId),found=null;
  for(var i=0;i<rows.length;i++) {
    if(String(rows[i][4]||'').toUpperCase()!=='EXTERNAL' ||
       String(rows[i][2]||'').trim().toUpperCase()!==id) continue;
    if(!cneParticipantHasConfirmedAttendance_(rows[i])) continue;
    // Ambiguous duplicate identifiers are not safe to authorize for OTP.
    if(found) throw new Error('DUPLICATE_EXTERNAL_IDENTITY');
    found={participantId:id,name:String(rows[i][3]||''),
      designation:String(rows[i][5]||'External Participant')};
  }
  return found;
}

var OTP_PURPOSE_POSTTEST_INTERNAL = 'POSTTEST_INTERNAL';
var OTP_PURPOSE_POSTTEST_EXTERNAL = 'POSTTEST_EXTERNAL';

function buildPostTestOtpPrincipal(cneId, identity) {
  var cne = String(cneId || '').trim().toUpperCase();
  var id = String(identity || '').trim().toUpperCase();
  return cne && id ? (cne + '#' + id) : '';
}

function findExistingPostTestSubmission(cneId, participantId) {
  var lookup=cnePostTestIdentityRows_(cneId,participantId),pid=normalizeEmpId(participantId);
  for(var i=0;i<lookup.rows.length;i++) {
    var row=lookup.rows[i].values;
    if(!cnePostTestCompleted_(row))continue;
    return {responseId:String(row[9]||''),participantId:pid,participantName:String(row[3]||''),
      designation:String(row[5]||''),score:row[11],totalQuestions:row[12],percentage:row[13],
      submittedAt:row[14] instanceof Date && isFinite(row[14].getTime())?row[14].toISOString():String(row[14]||''),answersJson:String(row[10]||''),
      attendanceConfirmed:cneParticipantHasConfirmedAttendance_(row),
      questionsJson:String(row[15]||''),status:String(row[16]||'')};
  }
  return null;
}
/**
 * Reconstruct the original, immutable post-test review from a saved response.
 * Original score/timestamp always come from CNE_Responses; never regrade or overwrite it.
 * A locked CNE question set supplies the correct answers and clinical explanations.
 * Fail closed if records are incomplete or an edited/missing bank changes the result.
 * Called ONLY after participant authorization, never by raw employee ID alone.
 */
function postTestRecoveredResult_(cneId, participantId, participantType, existing) {
  var saved = existing || findExistingPostTestSubmission(cneId, participantId);
  if (!saved) return { success: false, errorCode: 'POST_TEST_NOT_SUBMITTED', message: 'No completed Post-Test submission was found.' };
  var storedAnswers;
  try { storedAnswers = JSON.parse(saved.answersJson || '{}'); } catch (e) {
    return { success: false, errorCode: 'POST_TEST_REVIEW_UNAVAILABLE', message: 'Saved answers could not be read safely. Please contact the CNE administrator.' };
  }
  if (!storedAnswers || typeof storedAnswers !== 'object' || Array.isArray(storedAnswers)) {
    return { success: false, errorCode: 'POST_TEST_REVIEW_UNAVAILABLE', message: 'Saved answers are invalid. Please contact the CNE administrator.' };
  }
  var snapshot = getPostTestAnswerSnapshot_(cneId);
  var total = Number(saved.totalQuestions);
  var score = Number(saved.score);
  var percentage = Number(saved.percentage);
  if (!snapshot || !snapshot.answerKeys || snapshot.answerKeys.length < 5 ||
      snapshot.answerKeys.length !== total || !isFinite(score) || !isFinite(percentage)) {
    return { success: false, errorCode: 'POST_TEST_REVIEW_UNAVAILABLE', message: 'The original Post-Test question set is unavailable. Your saved score remains unchanged; please contact the CNE administrator for review.' };
  }
  var savedQuestionSet;
  try {savedQuestionSet=JSON.parse(saved.questionsJson||'[]');} catch(e){savedQuestionSet=[];}
  if(!Array.isArray(savedQuestionSet) || savedQuestionSet.length!==snapshot.answerKeys.length ||
    savedQuestionSet.some(function(q,i){return String(q.id)!==String(snapshot.answerKeys[i].id) ||
      cnePostFormat111_(q.responseFormat)!==cnePostFormat111_(snapshot.answerKeys[i].responseFormat)||(!Array.isArray(q.optionKeys)||JSON.stringify(q.optionKeys)!==JSON.stringify(Object.keys(snapshot.answerKeys[i].options||{})))||cnePostKey111_(q.correctOption,q.responseFormat,snapshot.answerKeys[i].options,false)!==snapshot.answerKeys[i].correctOption;})) {
    return {success:false,errorCode:'POST_TEST_REVIEW_UNAVAILABLE',message:'Question snapshot mismatch. Saved score was not changed.'};
  }
  var reconstructed = scorePostTestAnswers_(snapshot.answerKeys, storedAnswers);
  if (reconstructed.score !== score || reconstructed.percentage !== percentage) {
    return { success: false, errorCode: 'POST_TEST_REVIEW_UNAVAILABLE', message: 'The saved result does not match the current question snapshot. Your original score was not changed. Please contact the CNE administrator.' };
  }
  var passed = percentage >= 60;
  return {
    success: true,
    message: 'Previously saved Post-Test result retrieved.',
    data: {
      participantId: saved.responseId,
      cneId: cneId,
      participantType: participantType,
      participantName: saved.participantName,
      score: score,
      totalQuestions: total,
      percentage: percentage,
      passed: passed,
      status: saved.status || (passed ? 'PASSED' : 'NEEDS_IMPROVEMENT'),
      submittedAt: saved.submittedAt,
      recovered: true,
      attendanceConfirmed: saved.attendanceConfirmed === true,
      review: reconstructed.detailedReview
    }
  };
}

/**
 * Secure on-demand recovery after an uncertain network result.
 * QR users require the OTP-issued, signed participant token; staff session users
 * can see ONLY their own previous submission. No search by raw employee ID.
 * Neither this endpoint nor any recovery path can create a second submission.
 */
function handleGetPostTestSubmissionResult(params, session) {
  var qr = resolveActiveQrToken(params.qrToken || params.token);
  var cneId = qr ? qr.cneId : '';
  var participantId = '';
  var participantType = '';
  if (qr) {
    var verified = verifyPostTestParticipantVerificationToken(params.participantVerificationToken, cneId);
    if (!verified) return { success: false, errorCode: 'PARTICIPANT_VERIFICATION_REQUIRED', message: 'Please verify your identity again to view your Post-Test result.' };
    participantId = verified.participantId;
    participantType = verified.participantType;
  } else if (params.cneId) {
    cneId = sanitizeCellInput(params.cneId);
    var candidate = getCNEScheduleRecord(cneId);
    if (!candidate) return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };
    var refreshed = refreshMutationSession(session);
    if (!refreshed.success) return refreshed;
    session = refreshed.session;
    var auth = checkCNEActionAuthorized(session, candidate);
    if (auth) return auth;
    participantId = normalizeEmpId(session.employeeId);
    participantType = 'INTERNAL';
    // This endpoint deliberately does not use params.employeeId for staff sessions.
  }
  if (!cneId || !participantId) return { success: false, errorCode: 'PARTICIPANT_VERIFICATION_REQUIRED', message: 'Verified participant identity and CNE are required.' };
  return postTestRecoveredResult_(cneId, participantId, participantType);
}

function sendPostTestOtpEmail(email, otp, record, participantType) {
  var topic = record && record.topic ? String(record.topic).trim() : 'CNE Post-Test';
  var typeLabel = participantType === 'EXTERNAL' ? 'external participant' : 'internal participant';
  MailApp.sendEmail({
    to: email,
    subject: 'CNE Post-Test verification code',
    body:
      'CNE Management System - Post-Test Verification\n\n' +
      'Your 6-digit verification code is: ' + otp + '\n\n' +
      'CNE: ' + topic + '\n' +
      'Verification type: ' + typeLabel + '\n\n' +
      'This code expires in 10 minutes and can be used only once.\n' +
      'If you did not request this code, please ignore this email.\n\n' +
      'AIIMS Rishikesh - CNE Management System'
  });
}

/**
 * Request a Post-Test OTP.
 * INTERNAL: Employee ID is resolved only from Officers data and OTP is sent to its registered EmailID.
 * EXTERNAL: Name + email are supplied by the participant and OTP is sent to that email.
 * The challenge is bound to both CNE ID and participant identity, so it cannot be reused for another CNE.
 */
function handleRequestPostTestOtp(params, session) {
  var resolvedQr = resolveActiveQrToken(params.qrToken || params.token);
  if (!resolvedQr || !resolvedQr.cneId) {
    return { success: false, errorCode: 'INVALID_OR_MISSING_QR_TOKEN', message: 'A valid active QR token is required for Post-Test verification.' };
  }

  var cneId = resolvedQr.cneId;
  var record = getCNEScheduleRecord(cneId);
  if (!record) return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };
  if (isCNEClosedForParticipantAccess(record)) {
    return { success: false, errorCode: 'CNE_CLOSED', message: 'This CNE has been finalized or canceled. Post-Test verification is closed.' };
  }

  var participantType = String(params.participantType || 'INTERNAL').trim().toUpperCase();
  var participantId = '';
  var principal = '';
  var purpose = '';
  var email = '';

  if (participantType === 'INTERNAL') {
    var employeeId = normalizeEmpId(params.employeeId);
    if (!employeeId) return { success: false, errorCode: 'EMPLOYEE_ID_REQUIRED', message: 'Employee ID is required.' };

    var officer;
    try {
      officer = findOfficerById(employeeId);
    } catch (e) {
      return { success: false, message: e.message || 'Unable to access Officers data.' };
    }
    if (!officer || !officer.name) {
      return { success: false, errorCode: 'INVALID_EMPLOYEE_ID', message: 'Employee ID was not found in Officers data.' };
    }
    email = String(officer.email || '').trim().toLowerCase();
    if (!isValidEmailAddress(email)) {
      return { success: false, errorCode: 'EMAIL_NOT_AVAILABLE', message: 'A valid registered email address is not available for this Employee ID. Please contact the CNE administrator to update Officers data.' };
    }
    participantId = employeeId;
    purpose = OTP_PURPOSE_POSTTEST_INTERNAL;
    principal = buildPostTestOtpPrincipal(cneId, participantId);
  } else if (participantType === 'EXTERNAL') {
    var externalName = sanitizeCellInput(params.name || params.externalName || '');
    var externalEmail = normalizeExternalEmail(params.email || params.externalEmail || '');
    if (!externalName || externalName.length < 2) {
      return { success: false, errorCode: 'INVALID_EXTERNAL_NAME', message: 'Please enter the external participant name.' };
    }
    if (!externalEmail) {
      return { success: false, errorCode: 'INVALID_EXTERNAL_EMAIL', message: 'Please enter a valid email address.' };
    }
    var resolvedExternal=cneResolveExternalIdentity1_(externalEmail,externalName,cneParticipantRows_(cneId));
    if(!resolvedExternal.success)return resolvedExternal;
    participantId = resolvedExternal.id;
    purpose = OTP_PURPOSE_POSTTEST_EXTERNAL;
    principal = buildPostTestOtpPrincipal(cneId, participantId);
    email = externalEmail;
  } else {
    return { success: false, errorCode: 'INVALID_PARTICIPANT_TYPE', message: 'Participant type must be INTERNAL or EXTERNAL.' };
  }

  // Refresh the external Officers roster BEFORE taking the script-wide lock.
  // The Officers spreadsheet is outside this script's transactional boundary, so holding
  // ScriptLock during that remote read adds contention without making the roster read atomic.
  if (participantType === 'INTERNAL') {
    try {
      officer = findOfficerByIdFresh_(participantId);
    } catch (freshRosterErr) {
      return { success: false, message: freshRosterErr.message || 'Unable to access Officers data.' };
    }
    if (!officer || !officer.name) {
      return { success: false, errorCode: 'INVALID_EMPLOYEE_ID', message: 'Employee ID was not found in Officers data.' };
    }
    email = String(officer.email || '').trim().toLowerCase();
    if (!isValidEmailAddress(email)) {
      return { success: false, errorCode: 'EMAIL_NOT_AVAILABLE', message: 'A valid registered email address is not available for this Employee ID.' };
    }
  }

  // Previously submitted participants may obtain a fresh OTP to VIEW their original result.
  // This never permits a second submission; handleSubmitPostTest still checks duplicates.
  cneParticipantSheet_(); // Retain fail-closed participant schema check without scanning submission rows.

  var cooldownKey = 'ptotp_cd_' + purpose + '_' + principal;
  var cache = CacheService.getScriptCache();
  if (cache.get(cooldownKey)) {
    return { success: false, errorCode: 'OTP_COOLDOWN', message: 'Please wait 60 seconds before requesting another verification code.' };
  }

  if (countRecentOtpSends(purpose, principal, Date.now() - 60 * 60 * 1000) >= OTP_MAX_SENDS_PER_HOUR) {
    return { success: false, errorCode: 'OTP_RATE_LIMITED', message: 'Too many verification-code requests. Please try again later.' };
  }

  if (MailApp.getRemainingDailyQuota() < 1) {
    return { success: false, errorCode: 'EMAIL_QUOTA_EXHAUSTED', message: 'Email verification is temporarily unavailable because the daily email quota has been reached. Please contact the CNE administrator.' };
  }

  // Reserve Post-Test OTP creation atomically. This guarantees that concurrent resend
  // requests cannot both survive the cooldown check and create multiple active challenges.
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
    var authoritativeCooldownSeconds = getOtpCooldownRemainingSeconds_(purpose, principal);
    if (authoritativeCooldownSeconds > 0) {
      return { success: false, errorCode: 'OTP_COOLDOWN', message: 'Please wait ' + authoritativeCooldownSeconds + ' seconds before requesting another verification code.' };
    }
    if (countRecentOtpSends(purpose, principal, Date.now() - 60 * 60 * 1000) >= OTP_MAX_SENDS_PER_HOUR) {
      return { success: false, errorCode: 'OTP_RATE_LIMITED', message: 'Too many verification-code requests. Please try again later.' };
    }

    var liveQr = resolveActiveQrToken(params.qrToken || params.token);
    if (!liveQr || String(liveQr.cneId || '').trim().toUpperCase() !== cneId.toUpperCase()) {
      return { success: false, errorCode: 'INVALID_OR_MISSING_QR_TOKEN', message: 'The QR token is no longer active.' };
    }
    var liveOtpRecord = getCNEScheduleRecord(cneId);
    if (!liveOtpRecord || isCNEClosedForParticipantAccess(liveOtpRecord)) {
      return { success: false, errorCode: 'CNE_CLOSED', message: 'This CNE has been finalized or canceled. Post-Test verification is closed.' };
    }
    // An already-completed Post-Test still permits OTP identity verification for
    // read-only result recovery. handleSubmitPostTest remains idempotent/locked.
    record = liveOtpRecord;

    // A newly-created challenge supersedes every older open challenge for this CNE/participant.
    invalidateOpenOtpChallenges(purpose, principal);

    challengeId = Utilities.getUuid().replace(/-/g, '');
    otp = generateSixDigitOtp();
    var otpHash = computeOtpHash(challengeId, otp);
    var now = new Date();
    var nowIso = now.toISOString();
    var expiresAt = new Date(now.getTime() + OTP_TTL_MS).toISOString();
    var resendAt = new Date(now.getTime() + OTP_RESEND_COOLDOWN_SECONDS * 1000).toISOString();
    otpSheet = getOtpVerificationSheet();
    cneWriteHeaderRows_(otpSheet, CNE_SHEET_HEADERS[OTP_VERIFICATION_SHEET], [[
      challengeId, purpose, participantType, principal, email, otpHash,
      expiresAt, 0, OTP_MAX_ATTEMPTS, resendAt, '', '', 'PENDING', nowIso, nowIso
    ]], otpSheet.getLastRow()+1);

    // Set cooldown before releasing the lock to close the concurrent-request race window.
    cache.put(cooldownKey, '1', OTP_RESEND_COOLDOWN_SECONDS);
  } finally {
    otpCreationLock.releaseLock();
  }

  try {
    sendPostTestOtpEmail(email, otp, record, participantType);
  } catch (sendErr) {
    var postSendFailLock = LockService.getScriptLock();
    try {
      postSendFailLock.waitLock(10000);
      var failedChallenge = getOtpChallengeById(challengeId);
      var latestPostTestChallenge = getLatestOtpChallengeForPrincipal_(purpose, principal);
      var failedPostTestChallengeIsLatest = Boolean(latestPostTestChallenge && latestPostTestChallenge.challengeId === challengeId);
      if (failedChallenge && failedChallenge.status === 'PENDING' && otpSheet && failedPostTestChallengeIsLatest) {
        cneUpdateHeaderFields_(otpSheet,failedChallenge.rowIndex,{'Status':'SEND_FAILED','Updated_At':new Date().toISOString()});
        try { cache.remove(cooldownKey); } catch (cacheErr) {}
      }
    } finally {
      try { postSendFailLock.releaseLock(); } catch (releaseErr) {}
    }
    logAuditAction('POST_TEST_OTP_SEND_FAILED', participantId, 'CNE: ' + cneId + ', email delivery failed', 'FAILED');
    return { success: false, errorCode: 'OTP_EMAIL_FAILED', message: 'The verification email could not be sent. Please try again or contact the CNE administrator.' };
  }

  logAuditAction('POST_TEST_OTP_SENT', participantId, 'CNE: ' + cneId + ', type: ' + participantType + ', email: ' + maskEmailAddress(email), 'SUCCESS');

  return {
    success: true,
    message: 'A 6-digit verification code has been sent to the registered email address.',
    data: {
      challengeId: challengeId,
      participantType: participantType,
      maskedEmail: maskEmailAddress(email),
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      resendAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS
    }
  };
}

/**
 * Verify Post-Test OTP and issue the short-lived CNE-bound participant token.
 * External registration is written only AFTER email ownership is successfully verified.
 */
function handleVerifyPostTestOtp(params, session) {
  var resolvedQr = resolveActiveQrToken(params.qrToken || params.token);
  if (!resolvedQr || !resolvedQr.cneId) {
    return { success: false, errorCode: 'INVALID_OR_MISSING_QR_TOKEN', message: 'A valid active QR token is required for Post-Test verification.' };
  }

  var cneId = resolvedQr.cneId;
  var record = getCNEScheduleRecord(cneId);
  if (!record) return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };
  if (isCNEClosedForParticipantAccess(record)) {
    return { success: false, errorCode: 'CNE_CLOSED', message: 'This CNE has been finalized or canceled. Post-Test verification is closed.' };
  }

  var participantType = String(params.participantType || 'INTERNAL').trim().toUpperCase();
  var challengeId = String(params.challengeId || '').trim();
  var otp = String(params.otp || '').trim();
  if (!challengeId || !/^\d{6}$/.test(otp)) {
    return { success: false, errorCode: 'OTP_REQUIRED', message: 'Challenge ID and a valid 6-digit verification code are required.' };
  }

  var participantId = '';
  var principal = '';
  var purpose = '';
  var expectedEmail = '';
  var participantName = '';
  var designation = '';
  var externalName = '';
  var externalEmail = '';

  if (participantType === 'INTERNAL') {
    var employeeId = normalizeEmpId(params.employeeId);
    if (!employeeId) return { success: false, errorCode: 'EMPLOYEE_ID_REQUIRED', message: 'Employee ID is required.' };
    var officer = findOfficerById(employeeId);
    if (!officer || !officer.name) return { success: false, errorCode: 'INVALID_EMPLOYEE_ID', message: 'Employee ID was not found in Officers data.' };
    expectedEmail = String(officer.email || '').trim().toLowerCase();
    if (!isValidEmailAddress(expectedEmail)) return { success: false, errorCode: 'EMAIL_NOT_AVAILABLE', message: 'A valid registered email address is not available for this Employee ID.' };
    participantId = employeeId;
    participantName = officer.name;
    designation = officer.designation || '';
    purpose = OTP_PURPOSE_POSTTEST_INTERNAL;
    principal = buildPostTestOtpPrincipal(cneId, participantId);
  } else if (participantType === 'EXTERNAL') {
    externalName = sanitizeCellInput(params.name || params.externalName || '');
    externalEmail = normalizeExternalEmail(params.email || params.externalEmail || '');
    if (!externalName || externalName.length < 2) return { success: false, errorCode: 'INVALID_EXTERNAL_NAME', message: 'Please enter the external participant name.' };
    if (!externalEmail) return { success: false, errorCode: 'INVALID_EXTERNAL_EMAIL', message: 'Please enter a valid email address.' };
    var resolvedExternal=cneResolveExternalIdentity1_(externalEmail,externalName,cneParticipantRows_(cneId));
    if(!resolvedExternal.success)return resolvedExternal;
    participantId = resolvedExternal.id;
    participantName = externalName;
    designation = 'External Participant';
    expectedEmail = externalEmail;
    purpose = OTP_PURPOSE_POSTTEST_EXTERNAL;
    principal = buildPostTestOtpPrincipal(cneId, participantId);
  } else {
    return { success: false, errorCode: 'INVALID_PARTICIPANT_TYPE', message: 'Participant type must be INTERNAL or EXTERNAL.' };
  }

  // Refresh the external Officers roster BEFORE taking the global mutation lock.
  // The challenge email is still compared inside the lock, so a stale/mismatched roster
  // value cannot authorize verification. This keeps the critical section short.
  if (participantType === 'INTERNAL') {
    try {
      officer = findOfficerByIdFresh_(participantId);
    } catch (freshRosterErr) {
      return { success: false, message: freshRosterErr.message || 'Unable to access Officers data.' };
    }
    if (!officer || !officer.name) {
      return { success: false, errorCode: 'INVALID_EMPLOYEE_ID', message: 'Employee ID was not found in Officers data.' };
    }
    expectedEmail = String(officer.email || '').trim().toLowerCase();
    if (!isValidEmailAddress(expectedEmail)) {
      return { success: false, errorCode: 'EMAIL_NOT_AVAILABLE', message: 'A valid registered email address is not available for this Employee ID.' };
    }
    participantName = officer.name;
    designation = officer.designation || '';
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (e) {
    return { success: false, errorCode: 'SERVER_BUSY', message: 'Server is busy. Please try again.' };
  }

  try {
    var liveQr = resolveActiveQrToken(params.qrToken || params.token);
    if (!liveQr || String(liveQr.cneId || '').trim().toUpperCase() !== cneId.toUpperCase()) {
      return { success: false, errorCode: 'INVALID_OR_MISSING_QR_TOKEN', message: 'The QR token is no longer active.' };
    }
    var liveRecord = getCNEScheduleRecord(cneId);
    if (!liveRecord || isCNEClosedForParticipantAccess(liveRecord)) {
      return { success: false, errorCode: 'CNE_CLOSED', message: 'This CNE has been finalized or canceled. Post-Test verification is closed.' };
    }
    // Existing submission is not a reason to deny OTP ownership verification.
    // The verified identity may view its own result; duplicate submission remains locked.
    cneParticipantSheet_(); // Retain schema check; submission/review reads remain authoritative.

    if(participantType==='EXTERNAL'){
      var liveExternal=cneResolveExternalIdentity1_(externalEmail,externalName,cneParticipantRows_(cneId));
      if(!liveExternal.success)return liveExternal;
      if(liveExternal.id!==participantId)return {success:false,errorCode:'EXTERNAL_IDENTITY_REVIEW',message:'Participant identity changed. Request a new verification code.'};
    }
    var challenge = getOtpChallengeById(challengeId);
    if (!challenge || challenge.purpose !== purpose ||
        String(challenge.principalType || '').toUpperCase() !== participantType ||
        String(challenge.principalId || '').toUpperCase() !== String(principal || '').toUpperCase() ||
        String(challenge.email || '').toLowerCase() !== expectedEmail) {
      return { success: false, errorCode: 'OTP_INVALID', message: 'Verification code is invalid or does not belong to this participant/CNE.' };
    }
    if (challenge.status !== 'PENDING') {
      return { success: false, errorCode: 'OTP_INVALID', message: 'Verification code is no longer active. Request a new code.' };
    }

    var otpSheet = getOtpVerificationSheet();
    var expiresMs = new Date(challenge.expiresAt).getTime();
    if (isNaN(expiresMs) || Date.now() > expiresMs) {
      cneUpdateHeaderFields_(otpSheet, challenge.rowIndex, {'Status':'EXPIRED','Updated_At':new Date().toISOString()});
      return { success: false, errorCode: 'OTP_EXPIRED', message: 'Verification code has expired. Request a new code.' };
    }
    if (challenge.attempts >= challenge.maxAttempts) {
      cneUpdateHeaderFields_(otpSheet, challenge.rowIndex, {'Status':'LOCKED','Updated_At':new Date().toISOString()});
      return { success: false, errorCode: 'OTP_LOCKED', message: 'Too many incorrect verification attempts. Request a new code.' };
    }

    var submittedHash = computeOtpHash(challengeId, otp);
    if (!timingSafeEqual(submittedHash, challenge.otpHash)) {
      var newAttempts = challenge.attempts + 1;
      var otpChanges={'Attempts':newAttempts,'Updated_At':new Date().toISOString()};
      if(newAttempts >= challenge.maxAttempts)otpChanges['Status']='LOCKED';
      cneUpdateHeaderFields_(otpSheet, challenge.rowIndex, otpChanges);
      return {
        success: false,
        errorCode: newAttempts >= challenge.maxAttempts ? 'OTP_LOCKED' : 'OTP_MISMATCH',
        message: newAttempts >= challenge.maxAttempts ? 'Too many incorrect verification attempts. Request a new code.' : 'Incorrect verification code.',
        data: { attemptsRemaining: Math.max(0, challenge.maxAttempts - newAttempts) }
      };
    }

    // Before consuming the OTP, ensure this email-derived ID is not already
    // bound to another person's confirmed attendance for the same CNE.
    if(participantType==='EXTERNAL') {
      var prior=findConfirmedExternalParticipantById_(cneId,participantId);
      if(prior && prior.name && cneExternalName1_(prior.name)!==cneExternalName1_(externalName))
        return {success:false,errorCode:'EXTERNAL_IDENTITY_NAME_MISMATCH',
          message:'This verified email is linked to a different attendee name for this CNE. Contact the coordinator.'};
    }

    // Consume the challenge only after all identity checks succeed. OTP
    // verification proves email ownership but never creates attendance.
    var verifiedAt = new Date().toISOString();
    cneUpdateHeaderFields_(otpSheet, challenge.rowIndex, {'OTP_Hash':'','Verified_At':verifiedAt,'Consumed_At':verifiedAt,'Status':'CONSUMED','Updated_At':verifiedAt});

    var verificationToken = generatePostTestParticipantVerificationToken(cneId, participantId, participantType, participantName);
    logAuditAction('POST_TEST_OTP_VERIFIED', participantId, 'CNE: ' + cneId + ', type: ' + participantType, 'SUCCESS');

    return {
      success: true,
      message: 'Email verification successful.',
      data: {
        cneId: cneId,
        participantType: participantType,
        participantId: participantId,
        employeeId: participantType === 'INTERNAL' ? participantId : '',
        participantName: participantName,
        designation: designation,
        email: participantType === 'EXTERNAL' ? externalEmail : '',
        maskedEmail: maskEmailAddress(expectedEmail),
        verificationToken: verificationToken
      }
    };
  } finally {
    lock.releaseLock();
  }
}
function handleGetQRToken(params, session) {
  var cneId = sanitizeCellInput(params.cneId);
  if (!cneId) return { success: false, message: 'CNE ID is required.' };

  var record = getCNEScheduleRecord(cneId);
  if (!record) return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };

  var authErr = checkQuestionManagementAuthorized(session, record);
  if (authErr) return authErr;

  if (isCNEClosedForParticipantAccess(record)) {
    return { success: false, errorCode: 'CNE_CLOSED', message: 'QR Code is unavailable because this CNE has been finalized or canceled.' };
  }

  var isCheckOnly = params.checkOnly === true || params.createIfMissing === false;

  // Read-only QR status no longer takes the global ScriptLock. Creation remains serialized.
  if (isCheckOnly) {
    // Dispatcher and the checks above already validated this read; creation still revalidates under lock.
    var readFinalizedCount = countActiveCNEQuestions(cneId, true);
    var activeReadToken = findActiveQrTokenForCne_(cneId);
    return {
      success: true,
      data: {
        hasQR: Boolean(activeReadToken && activeReadToken.qrToken),
        qrToken: activeReadToken ? activeReadToken.qrToken : '',
        cneId: cneId,
        topic: record.topic,
        area: record.area,
        finalizedCount: readFinalizedCount
      }
    };
  }

  var finalizedCount = countActiveCNEQuestions(cneId);
  var existingQr = findActiveQrTokenForCne_(cneId);
  var existingToken = existingQr ? existingQr.qrToken : null;

  if (finalizedCount > 10) return {success:false,errorCode:'POST_TEST_MAXIMUM_EXCEEDED',message:'A maximum of 10 finalized Post-Test questions is allowed.'};
  if (!existingToken && finalizedCount < 5) {
    return { success: false, errorCode: 'INSUFFICIENT_QUESTIONS', message: 'At least 5 active finalized questions must be present before QR Code and Post-Test can be generated. Currently active & finalized: ' + finalizedCount };
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (e) {
    return { success: false, errorCode: 'SERVER_BUSY', message: 'Server is busy. Please try again.' };
  }

  try {
    var liveQrMutation = revalidateCneMutation_(session, cneId, 'QUESTION', false);
    if (!liveQrMutation.success) return liveQrMutation;
    session = liveQrMutation.session;
    record = liveQrMutation.record;
    finalizedCount = countActiveCNEQuestions(cneId, true);

    var liveActiveQr = findActiveQrTokenForCne_(cneId);
    var qrToken = liveActiveQr ? liveActiveQr.qrToken : null;

    if (!qrToken && finalizedCount < 5) {
      return { success: false, errorCode: 'INSUFFICIENT_QUESTIONS', message: 'At least 5 active finalized questions must be present before QR Code and Post-Test can be generated. Currently active & finalized: ' + finalizedCount };
    }

    if (!qrToken) {
      qrToken = Utilities.getUuid().replace(/-/g, '');
      var qrSheet = getQRTokensSheet();
      cneAppendHeaderRows_(qrSheet,CNE_SHEET_HEADERS['QR_Tokens'],[[qrToken,cneId,new Date().toISOString(),session.employeeId,'ACTIVE']]);
      logAuditAction('GENERATE_QR', session.employeeId, 'Generated secure QR token for CNE: ' + cneId, 'SUCCESS');
    }

    return {
      success: true,
      data: { hasQR: true, qrToken: qrToken, cneId: cneId, topic: record.topic, area: record.area, finalizedCount: finalizedCount }
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Resolve QR Token to CNE Session Details (Public for participants)
 * Resolves CNE ID authoritatively on the server from the opaque token.
 * Prevents CNE enumeration and strips all answers/explanations.
 */

/**
 * Get Post-Test Questions for Participant
 * Public post-test access MUST require a valid opaque QR token.
 * Does NOT allow public access using CNE ID alone.
 * Legacy QRT token fallback parsing is completely removed.
 * Token must be resolved through CNE_QR_Tokens.
 * Strips correctOption and explanation!
 * Checks if participant has already submitted.
 */
function handleGetPostTestQuestions(params, session) {
  // Security compatibility marker: resolveActiveQrToken authoritatively requires rowStatus === 'ACTIVE' in CNE_QR_Tokens.
  var resolvedQr = resolveActiveQrToken(params.qrToken || params.token);
  var isPublicQrAccess = Boolean(resolvedQr && resolvedQr.cneId);
  var cneId = resolvedQr ? resolvedQr.cneId : null;
  var participantId = '';
  var participantType = '';
  var participantName = '';

  if (cneId) {
    var verification = verifyPostTestParticipantVerificationToken(params.participantVerificationToken, cneId);
    if (!verification) {
      return { success: false, errorCode: 'PARTICIPANT_VERIFICATION_REQUIRED', message: 'Please verify the participant before opening the post-test.' };
    }
    participantId = verification.participantId;
    participantType = verification.participantType;
  } else if (params.cneId) {
    var candidateId = sanitizeCellInput(params.cneId);
    var candidateRecord = getCNEScheduleRecord(candidateId);
    if (!candidateRecord) return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };
    var actionAuthErr = checkCNEActionAuthorized(session, candidateRecord);
    if (actionAuthErr) return actionAuthErr;
    cneId = candidateId;
    participantId = normalizeEmpId(params.employeeId || (session ? session.employeeId : ''));
    participantType = 'INTERNAL';
  }

  if (!cneId) return { success: false, errorCode: 'INVALID_OR_MISSING_QR_TOKEN', message: 'A valid opaque QR token is required for public post-test access.' };
  if (!participantId) return { success: false, message: 'Verified participant identity is required.' };

  // This endpoint is read-only. A participant may receive a snapshot just before a CNE closes,
  // but submission always re-checks QR status, CNE lifecycle and duplicate state under ScriptLock.
  if (isPublicQrAccess) {
    var liveQr = resolveActiveQrToken(params.qrToken || params.token);
    if (!liveQr || String(liveQr.cneId || '').trim().toUpperCase() !== String(cneId).trim().toUpperCase()) {
      return { success: false, errorCode: 'INVALID_OR_MISSING_QR_TOKEN', message: 'The QR token is no longer active.' };
    }
    var liveVerification = verifyPostTestParticipantVerificationToken(params.participantVerificationToken, cneId);
    if (!liveVerification || liveVerification.participantId !== participantId || liveVerification.participantType !== participantType) {
      return { success: false, errorCode: 'PARTICIPANT_VERIFICATION_REQUIRED', message: 'Participant verification expired or changed. Please verify again.' };
    }
  } else {
    var freshReadSession = refreshMutationSession(session);
    if (!freshReadSession.success) return freshReadSession;
    session = freshReadSession.session;
  }

  var record = getCNEScheduleRecord(cneId);
  if (!record) return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };
  if (!isPublicQrAccess) {
    var liveActionAuthErr = checkCNEActionAuthorized(session, record);
    if (liveActionAuthErr) return liveActionAuthErr;
  }
  if (isCNEClosedForParticipantAccess(record)) {
    return { success: false, errorCode: 'CNE_CLOSED', message: 'This CNE has been finalized or canceled. The post-test is closed.' };
  }

  if (participantType === 'INTERNAL') {
    var officer = findOfficerByIdFresh_(participantId);
    if (!officer || !officer.name) return { success: false, errorCode: 'INVALID_EMPLOYEE_ID', message: 'Verified employee is no longer present in the Officers data.' };
    participantName = officer.name;
  } else {
    participantName = isPublicQrAccess && verification ? String(verification.participantName||'') : '';
    if(!participantName)return {success:false,errorCode:'PARTICIPANT_VERIFICATION_REQUIRED',message:'External identity verification is required.'};
  }

  var existingSubmission = findExistingPostTestSubmission(cneId, participantId);
  if (existingSubmission) {
    if (!isPublicQrAccess && (!session || normalizeEmpId(session.employeeId) !== participantId)) {
      return { success: false, errorCode: 'FORBIDDEN', message: 'You may view only your own Post-Test result.' };
    }
    var recovered = postTestRecoveredResult_(cneId, participantId, participantType, existingSubmission);
    if (!recovered.success) return recovered;
    return {
      success: true,
      data: {
        alreadySubmitted: true,
        recoveredResult: recovered.data,
        cneId: cneId,
        topic: record.topic,
        area: record.area,
        participantType: participantType,
        participantName: participantName,
        submission: {
          participantId: existingSubmission.responseId || '',
          cneId: cneId,
          employeeId: participantType === 'INTERNAL' ? participantId : '',
          externalParticipantId: participantType === 'EXTERNAL' ? participantId : '',
          name: existingSubmission.participantName || participantName,
          designation: existingSubmission.designation || '',
          department: existingSubmission.department || '',
          score: Number(existingSubmission.score || 0),
          totalQuestions: Number(existingSubmission.totalQuestions || 0),
          percentage: Number(existingSubmission.percentage || 0),
          status: existingSubmission.status || '',
          submittedAt: existingSubmission.submittedAt || ''
        }
      }
    };
  }

  var sanitizedQuestions = getCachedSanitizedQuestions(cneId);
  if (sanitizedQuestions.length > 10) return {success:false,errorCode:'POST_TEST_MAXIMUM_EXCEEDED',message:'This Post-Test has more than 10 finalized questions. Ask an authorized educator to correct the question set.'};
  var imageMetaById=null;
  for(var imageIndex=0;imageIndex<sanitizedQuestions.length;imageIndex++){
    var sq=sanitizedQuestions[imageIndex];
    if(String(sq.questionType||'').toUpperCase()==='IMAGE'){
      if(!imageMetaById){
        imageMetaById={};
        var imageSheet=getQuestionsSheet(),imageCols=getQuestionColIndexes(imageSheet);
        // Image provenance is authoritative: refresh from this CNE only, even on a sanitized cache hit.
        var imageRows=cneQuestionRowsByCne_(imageSheet,imageCols.cneId,cneId).rows;
        for(var ir=0;ir<imageRows.length;ir++)
          imageMetaById[String(imageRows[ir][imageCols.qId]||'')]=String(imageRows[ir][imageCols.createdBy]||'').indexOf('[QB:')!==-1?'BANK':'MANUAL';
      }
      var imageSource=imageMetaById[sq.id];
      if(!imageSource)return {success:false,errorCode:'POST_TEST_IMAGE_UNAVAILABLE',message:'A finalized question image could not be verified.'};
      var checkedImage=cneQuestionImageCheck_(sq.imageFileId,imageSource,imageSource==='MANUAL'?cneId:'');
      if(!checkedImage.success)return {success:false,errorCode:'POST_TEST_IMAGE_UNAVAILABLE',message:'A finalized clinical image is missing or inaccessible. Contact your educator before taking the post-test.'};
    }
  }
  if (sanitizedQuestions.length < 5) {
    return { success: false, errorCode: 'POST_TEST_NOT_READY', message: 'Post-test is not ready yet. At least 5 questions must be finalized by the coordinator.' };
  }

  return {
    success: true,
    data: {
      alreadySubmitted: false,
      cneId: cneId,
      topic: record.topic,
      area: record.area,
      participantType: participantType,
      participantName: participantName,
      questions: sanitizedQuestions
    }
  };
}

/**
 * Submit Participant Post-Test
 * Protected by LockService for strict concurrency:
 * duplicate check -> question retrieval -> scoring -> response write -> question locking.
 * Enforces:
 * 1. Opaque QR token resolution via CNE_QR_Tokens (no CNE ID only access)
 * 2. Authoritative employee validation against Officers data
 * 3. Server-side scoring (never trust browser score)
 * 4. Rejection of duplicate submissions per employee per CNE
 * 5. A failed submission does NOT lock questions.
 * 6. Only the first successful submission locks the question set.
 * 7. Returns correct answers and explanations ONLY after successful submission
 */
function handleSubmitPostTest(params, session) {
  var stageStart=Date.now();
  var resolvedQr = resolveActiveQrToken(params.qrToken || params.token);
  var isPublicQrSubmission = Boolean(resolvedQr && resolvedQr.cneId);
  var cneId = resolvedQr ? resolvedQr.cneId : null;
  var participantId = '';
  var participantType = '';

  if (cneId) {
    var verification = verifyPostTestParticipantVerificationToken(params.participantVerificationToken, cneId);
    if (!verification) {
      return { success: false, errorCode: 'PARTICIPANT_VERIFICATION_REQUIRED', message: 'Participant verification expired or is invalid. Please verify again.' };
    }
    participantId = verification.participantId;
    participantType = verification.participantType;
  } else if (params.cneId) {
    var candidateId = sanitizeCellInput(params.cneId);
    var candidateRecord = getCNEScheduleRecord(candidateId);
    if (!candidateRecord) return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };
    var actionAuthErr = checkCNEActionAuthorized(session, candidateRecord);
    if (actionAuthErr) return actionAuthErr;
    cneId = candidateId;
    participantId = normalizeEmpId(params.employeeId || (session ? session.employeeId : ''));
    participantType = 'INTERNAL';
  }

  if (!cneId) return { success: false, errorCode: 'INVALID_OR_MISSING_QR_TOKEN', message: 'A valid opaque QR token is required for public post-test submission.' };
  if (!participantId) return { success: false, message: 'Verified participant identity is required.' };

  var answers = params.answers;
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return { success: false, message: 'Answers object is required.' };

  var record = getCNEScheduleRecord(cneId);
  if (!record) return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };
  if (isCNEClosedForParticipantAccess(record)) {
    return { success: false, errorCode: 'CNE_CLOSED', message: 'This CNE has been finalized or canceled. Post-test submission is closed.' };
  }

  var participantName = '';
  var designation = '';
  var department = record.area || '';

  // Officers data is an external authoritative spreadsheet and is not protected by this script's
  // ScriptLock. Perform its fresh read before taking the global CNE lock so one roster read cannot
  // block every other Post-Test submission.
  if (participantType === 'INTERNAL') {
    var liveParticipantOfficer = findOfficerByIdFresh_(participantId);
    if (!liveParticipantOfficer || !liveParticipantOfficer.name) {
      return { success: false, errorCode: 'INVALID_EMPLOYEE_ID', message: 'Verified employee is no longer present in the Officers data.' };
    }
    participantName = liveParticipantOfficer.name;
    designation = String(liveParticipantOfficer.designation || '').trim();
    department = liveParticipantOfficer.department || record.area || '';
  } else if (participantType === 'EXTERNAL') {
    participantName = verification ? String(verification.participantName||'') : '';
    if(!participantName)return {success:false,errorCode:'PARTICIPANT_VERIFICATION_REQUIRED',message:'External identity verification is required.'};
    designation = 'External Participant';
    department = record.area || 'External';
  } else {
    return { success: false, errorCode: 'INVALID_PARTICIPANT_TYPE', message: 'Verified participant type is invalid.' };
  }

  // After the first successful Post-Test submission, questions are permanently immutable.
  // From then on answer-key reading/scoring can safely happen outside the global lock.
  logPerf("QR submit [identity and roster]",stageStart);
  stageStart=Date.now();
  var questionsAlreadyLocked = isCNEQuestionsLocked(cneId, record);
  var preparedSnapshot = null;
  var preparedScore = null;
  if (questionsAlreadyLocked) {
    preparedSnapshot = getPostTestAnswerSnapshot_(cneId);
    if (!preparedSnapshot || preparedSnapshot.answerKeys.length < 5) {
      return { success: false, message: 'Cannot submit: CNE post-test does not have at least 5 finalized questions.' };
    }
    preparedScore = scorePostTestAnswers_(preparedSnapshot.answerKeys, answers);
  }

  logPerf("QR submit [question preparation]",stageStart);
  var lock = LockService.getScriptLock();
  var lockWaitStart=Date.now();
  try {
    lock.waitLock(5000);
  } catch (e) {
    logPerf('QR submit [lock busy]',lockWaitStart);
    return { success: false, errorCode: 'SERVER_BUSY', message: 'Server is busy processing submissions. Please try again.' };
  }

  var lockHeldStart=Date.now(), flushPending=false;
  var successPayload = null;
  var auditDetails = '';
  try {
    logPerf('QR submit [lock wait]',lockWaitStart);
    stageStart=Date.now();
    if (isPublicQrSubmission) {
      var liveSubmitQr = resolveActiveQrToken(params.qrToken || params.token);
      if (!liveSubmitQr || String(liveSubmitQr.cneId || '').trim().toUpperCase() !== cneId.toUpperCase()) {
        return { success: false, errorCode: 'INVALID_OR_MISSING_QR_TOKEN', message: 'The QR token is no longer active.' };
      }
    }

    var liveRecord = getCNEScheduleRecord(cneId);
    if (!liveRecord) {
      return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };
    }
    if (isCNEClosedForParticipantAccess(liveRecord)) {
      return { success: false, errorCode: 'CNE_CLOSED', message: 'This CNE has been finalized or canceled. Post-test submission is closed.' };
    }
    if (!isPublicQrSubmission) {
      var freshSubmitSession = refreshMutationSession(session);
      if (!freshSubmitSession.success) return freshSubmitSession;
      session = freshSubmitSession.session;
      var liveSubmitAuth = checkCNEActionAuthorized(session, liveRecord);
      if (liveSubmitAuth) return liveSubmitAuth;
    }
    record = liveRecord;

    if (isPublicQrSubmission) {
      // Recheck the signed identity and expiry; external names come from the token.
      var liveVerification=verifyPostTestParticipantVerificationToken(params.participantVerificationToken,cneId);
      if(!liveVerification || liveVerification.participantId!==participantId || liveVerification.participantType!==participantType ||
        (participantType==='EXTERNAL' && !liveVerification.participantName))
        return {success:false,errorCode:'PARTICIPANT_VERIFICATION_REQUIRED',message:'Please verify the participant again.'};
      if(participantType==='EXTERNAL')participantName=liveVerification.participantName;
    }

    logPerf('QR submit [live authorization]',stageStart);
    stageStart=Date.now();

    var snapshot = preparedSnapshot;
    var scored = preparedScore;

    // Conservative first-submission path: questions may still be editable, so take the
    // authoritative answer snapshot only after acquiring the same global lock used by question mutations.
    if (!questionsAlreadyLocked) {
      snapshot = getPostTestAnswerSnapshot_(cneId);
      if (!snapshot || snapshot.answerKeys.length < 5) {
        return { success: false, message: 'Cannot submit: CNE post-test does not have at least 5 finalized questions.' };
      }
      scored = scorePostTestAnswers_(snapshot.answerKeys, answers);
    }

    // Reject malformed or stale answer payloads before any participant write.
    var normalizedAnswers=Object.create(null),badAnswer=Object.keys(answers).some(function(id){var item=snapshot.answerKeys.find(function(q){return q.id===id;});if(!item||typeof answers[id]!=='string')return true;var raw=answers[id].trim();if(!raw)return false;var key=cnePostKey111_(raw,item.responseFormat,item.options,true);if(key===null)return true;normalizedAnswers[id]=key;return false;});
    if(badAnswer)return {success:false,errorCode:'INVALID_ANSWER',message:'An answer is invalid or the question set changed. Reload the Post-Test before submitting.'};
    answers=normalizedAnswers;
    logPerf('QR submit [locked question preparation]',stageStart);
    stageStart=Date.now();
    // One participant-row write persists attendance, individual answers and score.
    var now = new Date().toISOString();
    var responseId = 'RESP-' + Date.now() + '-' + Utilities.getUuid().substring(0, 8);
    flushPending=true; // A write may have succeeded even if the service throws.
    var committed=saveUnifiedPostTest_(cneId,participantId,participantType,participantName,
      designation,answers,snapshot,scored,
      session && session.employeeId ? session.employeeId : 'POST_TEST',now,responseId);
    if(committed.alreadySubmitted) {
      flushPending=false;
      return { success: false, errorCode: 'ALREADY_SUBMITTED', message: 'You have already submitted the post-test for this CNE.' };
    }

    logPerf('QR submit [identity lookup and row write]',stageStart);
    stageStart=Date.now();
    // Only the first-submission path needs to persist question-row lock markers.
    // Logical locking is also guaranteed by the POST_TEST response row itself.
    if (!questionsAlreadyLocked && !isCNEQuestionsLockedCached_(cneId) && snapshot.questionRowsToLock.length > 0) {
      lockQuestionRowsBatch_(snapshot.qSheet, snapshot.questionRowsToLock, snapshot.cols.isLocked);
    }
    // Flush the authoritative row and any question lock markers before publishing
    // the cache marker or allowing the next writer into the critical section.
    SpreadsheetApp.flush();
    flushPending=false;
    markCNEQuestionsLockedCache_(cneId);
    logPerf('QR submit [commit flush]',stageStart);

    auditDetails = 'CNE: ' + cneId + ', Score: ' + scored.score + '/' + scored.total + ' (' + scored.percentage + '%)';
    successPayload = {
      success: true,
      message: 'Post-test submitted successfully!',
      data: {
        participantId: responseId,
        cneId: cneId,
        participantType: participantType,
        participantName: participantName,
        score: scored.score,
        totalQuestions: scored.total,
        percentage: scored.percentage,
        passed: scored.passed,
        status: scored.status,
        submittedAt: now,
        attendanceConfirmed: Boolean(committed.row && cneParticipantHasConfirmedAttendance_(committed.row)),
        review: scored.detailedReview
      }
    };
  } finally {
    try {
      // Also flush on an ambiguous write/marker failure; never return success
      // in that case. The verified result-recovery path checks the saved row.
      if(flushPending)SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
      logPerf('QR submit [lock held]',lockHeldStart);
    }
  }

  // Audit logging is intentionally outside the global mutation lock.
  if (successPayload) logAuditAction('SUBMIT_POST_TEST', participantId, auditDetails, 'SUCCESS');
  return successPayload || { success: false, errorCode: 'SUBMISSION_FAILED', message: 'Post-test submission could not be completed.' };
}

/**
 * Add Manual Participant(s) (Admin, Area Incharge, or Authorized Resource Person)
 * Manual attendees receive Participant Source = MANUAL.
 * They have no score and are NOT treated as failed or assigned 0%.
 * Supports both single participant and batch participant addition with ONE ScriptLock and ONE setValues write.
 */
/** Participant mutation policy, separate from broader resource/quiz permissions.
 * Server-authoritative on every write. Canceled CNEs stay read-only;
 * completed CNEs permit Admin correction only with a nonempty reason.
 */
function checkCNEParticipantMutationAuthorized_(session, record, reason) {
  if (!record) return {success:false,errorCode:'CNE_NOT_FOUND',message:'CNE not found.'};
  if(record.creationPending)return {success:false,errorCode:'CREATION_PENDING',message:'Complete original retrospective submission before changing attendance.'};
  var status=normalizeCNEStatus(record.status);
  if (status==='Canceled') return {success:false,errorCode:'CNE_CANCELED',message:'Canceled CNE attendance is read-only.'};
  if (status!=='Scheduled' && status!=='Completed') return {success:false,errorCode:'INVALID_CNE_STATUS',message:'Attendance cannot be changed in this CNE state.'};
  if (status==='Completed') {
    var admin=requireAdmin(session);
    if(admin)return {success:false,errorCode:'FORBIDDEN',message:'Only Admin can correct completed CNE attendance.'};
    if(!String(reason||'').trim()) return {success:false,errorCode:'CORRECTION_REASON_REQUIRED',message:'A correction reason is required for a completed CNE.'};
    return null;
  }
  // Scheduled: Admin, concerned Area Incharge, or specifically assigned Resource Person.
  return checkCNEActionAuthorized(session,record);
}

/** Recompute derived completed Ward-Level summary fields from the authoritative
 * remaining attendance register; never recreate a deleted participant record.
 * Caller holds ScriptLock and has already validated Admin correction permission.
 */
function cneRefreshCompletedAttendanceTotals_(cneId, record, confirmedRows, rawSnapshot) {
  if (normalizeCNEStatus(record.status)!=='Completed')return;
  if (normalizeCNEType(record.cneType)!=='WARD_LEVEL')return;
  var sheet=getSpreadsheet('CNE').getSheetByName('CNE_Schedule');
  var names=['Internal_Attendance_Count','Attendance_Percentage','Post_Test_Outcome_Percentage'];
  var layout=cneHeaderLayout_(sheet,names);
  var reuse=rawSnapshot&&rawSnapshot.sheet===sheet&&rawSnapshot.rowIndex===record.rowIndex&&Array.isArray(rawSnapshot.row);
  var row=reuse?rawSnapshot.row.slice():sheet.getRange(record.rowIndex,1,1,sheet.getLastColumn()).getValues()[0];
  var headers=reuse?rawSnapshot.colMap:getHeaderMap(sheet), allottedCol=headers['totalallottedstaff'];
  if(allottedCol===undefined)throw new Error('Missing Total_Allotted_Staff');
  var roster=confirmedRows||cneParticipantRows_(cneId),unique={},scored={};
  roster.forEach(function(pr){
    if(!cneParticipantHasConfirmedAttendance_(pr))return;
    var identity=cneParticipantIdentity_(pr[4],pr[2],pr[3]);
    if(!identity)return;
    unique[identity]={internal:identity.slice(0,2)==='I:'};
    if(cnePostTestCompleted_(pr) && cneValidPostTestPercentage1_(pr)!==null && !Object.prototype.hasOwnProperty.call(scored,identity))
      scored[identity]=cneValidPostTestPercentage1_(pr);
  });
  var internalCount=Object.keys(unique).filter(function(id){return unique[id].internal;}).length;
  var allotted=Number(row[allottedCol]);
  var attendancePct=row[allottedCol]!==''&&isFinite(allotted)&&allotted>0?
    Math.round(internalCount/allotted*1000)/10:'';
  var scoreValues=Object.keys(scored).map(function(id){return scored[id];});
  var avg=scoreValues.length?Math.round(scoreValues.reduce(function(a,b){return a+b;},0)/scoreValues.length*10)/10:'';
  var values=[internalCount,attendancePct,avg];
  for(var i=0;i<layout.positions.length;i++)row[layout.positions[i]]=values[i];
  sheet.getRange(record.rowIndex,1,1,row.length).setValues([row]);
  if(reuse)rawSnapshot.row=row;
}

/** Permanently delete ONLY a manual or Admin-authorized retrospective, non-assessed participant row. Never keep
 * a per-person deleted roster or allow removing Post-Test evidence.
 */
function cneAttendanceRecord55_(cneId,record,session,rows,rawSnapshot) {
  try {if(!rawSnapshot||!rawSnapshot.row)return null;
    var dcol=rawSnapshot.colMap.duration,display=[];
    display[dcol]=rawSnapshot.sheet.getRange(record.rowIndex,dcol+1,1,1).getDisplayValues()[0][0];
    var snap={sheet:rawSnapshot.sheet,colMap:rawSnapshot.colMap,data:[[],rawSnapshot.row],displayValues:[[],display]};
    var projected=handleGetCNERecords({},session,snap,rows);
    return projected.success&&projected.data.length===1&&projected.data[0].cneId===cneId?projected.data[0]:null;
  }catch(ignore){return null;}
}
function cneAttendanceProgressCounts55_(cneId,record,rows) {
  var identities=Object.create(null);
  rows.forEach(function(row){if(!cneParticipantHasConfirmedAttendance_(row))return;var key=cneParticipantIdentity_(row[4],row[2],row[3]);if(!key||key==='N:')return;if(!identities[key])identities[key]={completed:false};if(cnePostTestCompleted_(row))identities[key].completed=true;});
  var keys=Object.keys(identities);
  return {cneId:cneId,lifecycleStatus:normalizeCNEStatus(record.status),participantsCount:keys.length,postTestCompletedCount:keys.filter(function(key){return identities[key].completed;}).length};
}
function handleRemoveManualParticipant(params, session) {
  params=params||{};
  var cneId=String(params.cneId||'').trim();
  var participantId=String(params.participantId||'').trim();
  var reason=sanitizeCellInput(String(params.reason||'')).trim();
  if(!cneId || !participantId) return {success:false,errorCode:'INVALID_REQUEST',message:'CNE and participant ID are required.'};
  var zip55Stage=Date.now();
  var lock=LockService.getScriptLock();
  try {lock.waitLock(15000);}catch(e){return {success:false,errorCode:'SERVER_BUSY',message:'Please try again.'};}
  try {
    logPerf("Attendance remove [lock wait]",zip55Stage);zip55Stage=Date.now();
    var refreshed=refreshMutationSession(session);
    if(!refreshed.success)return refreshed;
    session=refreshed.session;
    var rawSnapshot={};var record=getCNEScheduleRecord(cneId,rawSnapshot);
    var auth=checkCNEParticipantMutationAuthorized_(session,record,reason);
    if(auth)return auth;
    var sheet=cneParticipantSheet_(),layout=cneParticipantLayout_(sheet);
    logPerf("Attendance remove [live validation]",zip55Stage);zip55Stage=Date.now();
    var matches=cneLockedParticipantSnapshot55_(sheet,layout,cneId);
    var targetRow=0,target=null,roster=[],targetMatches=0;
    matches.forEach(function(item){
      var rowNum=item.row,row=item.values;
      if(String(row[1]||'').trim().toUpperCase()!==cneId.toUpperCase())return;
      roster.push(row);
      if(String(row[0]||'').trim()===participantId){targetRow=rowNum;target=row;targetMatches++;}
    });
    if(!target) return {success:false,errorCode:'PARTICIPANT_NOT_FOUND',message:'Participant record was not found.'};
    if(targetMatches!==1) return {success:false,errorCode:'AMBIGUOUS_PARTICIPANT',message:'Duplicate participant IDs prevent safe removal.'};
    var source=String(target[7]||'').trim().toUpperCase();
    if(source!=='MANUAL' && source!=='RETROSPECTIVE')
      return {success:false,errorCode:'PROTECTED_PARTICIPANT',message:'Only manually entered participants can be deleted.'};
    if(source==='RETROSPECTIVE' && requireAdmin(session))
      return {success:false,errorCode:'FORBIDDEN',message:'Only Admin can remove retrospective attendance.'};
    if(!reason)return {success:false,errorCode:'CORRECTION_REASON_REQUIRED',message:'A correction reason is required.'};
    var identity=cneParticipantIdentity_(target[4],target[2],target[3]);
    if(!identity) return {success:false,errorCode:'PROTECTED_PARTICIPANT',message:'Participant identity cannot be verified.'};
    // Fail closed for any linked assessment, including matching duplicate identity rows.
    var linked=roster.some(function(row){
      if(cneParticipantIdentity_(row[4],row[2],row[3])!==identity)return false;
      var postTestState=String(row[8]||'').trim().toUpperCase();
      return (postTestState!=='' && postTestState!=='NOT_TAKEN' && postTestState!=='NOT ATTEMPTED') ||
        cnePostTestCompleted_(row) || !!String(row[9]||'').trim() ||
        !!String(row[10]||'').trim() || row[11]!=='' || row[12]!=='' || row[13]!=='' ||
        !!String(row[14]||'').trim() || !!String(row[15]||'').trim() || !!String(row[16]||'').trim();
    });
    if(linked)return {success:false,errorCode:'PROTECTED_POST_TEST',message:'This participant has Post-Test evidence and cannot be removed.'};
    // The UI warns using its loaded roster; recheck the live roster under lock.
    if(cneParticipantHasConfirmedAttendance_(target) && !roster.some(function(row){return row!==target && cneParticipantHasConfirmedAttendance_(row);}) && params.confirmLast!==true)
      return {success:false,errorCode:'LAST_PARTICIPANT_CONFIRMATION_REQUIRED',message:'This is the last confirmed attendee. Confirm removal; the CNE status will not change.'};
    // Confirm required summary headers before the irreversible row deletion.
    if(normalizeCNEStatus(record.status)==='Completed'&&normalizeCNEType(record.cneType)==='WARD_LEVEL')
      cneHeaderLayout_(getSpreadsheet('CNE').getSheetByName('CNE_Schedule'),
        ['Total_Allotted_Staff','Internal_Attendance_Count','Attendance_Percentage','Post_Test_Outcome_Percentage']);
    logPerf("Attendance remove [roster and evidence]",zip55Stage);zip55Stage=Date.now();
    var correctionIntent=cneAttendanceCorrectionIntent1_(cneId,[target],'REMOVE',reason,session.employeeId);
    sheet.deleteRow(targetRow);
    SpreadsheetApp.flush();
    if(findExactRowInColumn_(sheet,layout.positions[0],participantId,2)>=2)throw new Error('ATTENDANCE_REMOVAL_UNCONFIRMED');
    cneAttendanceCorrectionCommit1_(correctionIntent);
    var remaining=roster.filter(function(row){return row!==target;});
    if(normalizeCNEStatus(record.status)==='Completed') cneRefreshCompletedAttendanceTotals_(cneId,record,remaining,rawSnapshot);
    logPerf("Attendance remove [write and totals]",zip55Stage);zip55Stage=Date.now();
    // General audit remains; the dedicated administrator history preserves correction evidence.
    logAuditAction('REMOVE_MANUAL_PARTICIPANT',session.employeeId,'Manual attendance corrected for CNE '+cneId+
      (reason?' | Reason: '+reason:''),'SUCCESS');
    logPerf("Attendance remove [audit]",zip55Stage);
    return {success:true,message:'Manual participant permanently removed.',data:{cneId:cneId,participantSummary:cneParticipantReview_(cneId,record,remaining).data,record:params.returnRecord===true?cneAttendanceRecord55_(cneId,record,session,remaining,rawSnapshot):null,progressCounts:cneAttendanceProgressCounts55_(cneId,record,remaining)}};
  } finally {lock.releaseLock();}
}

function handleAddManualParticipants(params, session) {
  var zip55Stage=Date.now();
  var cneId = sanitizeCellInput(params.cneId);
  if (!cneId) return { success: false, message: 'CNE ID is required.' };
  
  var record = getCNEScheduleRecord(cneId);
  if (!record) return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };
  
  var correctionReason=sanitizeCellInput(String(params.reason||'')).trim();
  var authErr = checkCNEParticipantMutationAuthorized_(session, record, correctionReason);
  if (authErr) return authErr;

  var submittedList = [];
  if (params.participants && Array.isArray(params.participants)) {
    submittedList = params.participants;
    if (submittedList.length === 0) {
      return { success: false, message: 'At least one participant is required.' };
    }
  } else if (params.employeeId || params.name) {
    submittedList = [{
      employeeId: params.employeeId,
      name: params.name,
      designation: params.designation,
      department: params.department,
      remarks: params.remarks,
      email: params.email || params.externalEmail
    }];
  } else {
    return { success: false, message: 'Employee ID or Participant Name is required.' };
  }

  prepareMutationOfficerBatch55_(submittedList.filter(function(item){return item&&typeof item==='object'&&!item.email&&!item.externalEmail&&!isExternalParticipantId(normalizeEmpId(item.employeeId));}).map(function(item){return item.employeeId;}));
  var validatedList = [];
  var seenBatchEmpIds = {};
  var seenBatchNames = {};

  for (var i = 0; i < submittedList.length; i++) {
    var rawItem = submittedList[i];
    if (!rawItem || typeof rawItem !== 'object') {
      return { success: false, message: 'Invalid participant entry at position ' + (i + 1) + '.' };
    }

    var empId = normalizeEmpId(rawItem.employeeId);
    var emailInput=String(rawItem.email||rawItem.externalEmail||'').trim();
    var externalEmail=normalizeExternalEmail(emailInput);
    if(emailInput && !externalEmail) return {success:false,errorCode:'INVALID_EXTERNAL_EMAIL',
      message:'Enter a valid external participant email address for participant #'+(i+1)+'.'};
    if(empId && externalEmail) return {success:false,errorCode:'AMBIGUOUS_PARTICIPANT_IDENTITY',
      message:'Enter either an employee ID or an external email, not both.'};
    if(isExternalParticipantId(empId)) return {success:false,errorCode:'EXTERNAL_IDENTITY_MUST_USE_EMAIL',
      message:'External participant IDs cannot be entered directly. Supply the email address.'};
    var manualName = sanitizeCellInput(rawItem.name || '');
    if(externalEmail) empId=makeExternalParticipantId(externalEmail,manualName);
    var designation = 'External Participant';
    var department = sanitizeCellInput(rawItem.department || record.area);
    var remarks = sanitizeCellInput(rawItem.remarks || 'Manual Attendance Recorded');

    if (!empId && !manualName) {
      return { success: false, message: 'Employee ID or Participant Name is required for participant #' + (i + 1) + '.' };
    }

    if (empId && !externalEmail) {
      var officer = findOfficerById(empId);
      if (!officer) {
        return {
          success: false,
          errorCode: 'INVALID_EMPLOYEE_ID',
          message: 'Employee ID ' + empId + ' not found in official staff roster.'
        };
      }
      manualName = officer.name;
      designation = String(officer.designation || '').trim();
      department = officer.department || department;

      if (seenBatchEmpIds[empId]) {
        return {
          success: false,
          errorCode: 'DUPLICATE_PARTICIPANT',
          message: 'Employee ID ' + empId + ' appears more than once in the submitted list.'
        };
      }
      seenBatchEmpIds[empId] = true;
    } else if (externalEmail) {
      if(!manualName) return {success:false,errorCode:'INVALID_EXTERNAL_NAME',
        message:'An external participant name is required along with the email.'};
      if(seenBatchEmpIds[empId])return {success:false,errorCode:'DUPLICATE_PARTICIPANT',
        message:'The same external name and email appear more than once in the submitted list.'};
      seenBatchEmpIds[empId]=true;
    } else if (manualName) {
      var lowerName = manualName.toLowerCase();
      if (seenBatchNames[lowerName]) {
        return {
          success: false,
          errorCode: 'DUPLICATE_PARTICIPANT',
          message: 'Participant ' + manualName + ' appears more than once in the submitted list.'
        };
      }
      seenBatchNames[lowerName] = true;
    }

    validatedList.push({
      empId: empId,
      externalEmail:externalEmail,
      manualName: manualName,
      designation: designation,
      department: department,
      remarks: remarks
    });
  }

  logPerf("Attendance add [input and employee validation]",zip55Stage);zip55Stage=Date.now();
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (e) {
    return { success: false, errorCode: 'SERVER_BUSY', message: 'Server is busy. Please try again.' };
  }

  try {
    logPerf("Attendance add [lock wait]",zip55Stage);zip55Stage=Date.now();
    var freshParticipantSession = refreshMutationSession(session);
    if (!freshParticipantSession.success) return freshParticipantSession;
    session = freshParticipantSession.session;

    // Re-read lifecycle state while holding the lock so finalization/cancellation
    // cannot race a manual attendance write.
    var rawSnapshot={};var liveParticipantRecord = getCNEScheduleRecord(cneId,rawSnapshot);
    if (!liveParticipantRecord) {
      return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };
    }

    // Re-authorize against the live CNE record while holding the lock. Area, CNE
    // type, or RP assignment may have changed after the pre-lock authorization
    // check, so manual attendance must never rely on stale authorization state.
    var liveParticipantAuthErr = checkCNEParticipantMutationAuthorized_(session, liveParticipantRecord, correctionReason);
    if (liveParticipantAuthErr) return liveParticipantAuthErr;

    logPerf("Attendance add [live validation]",zip55Stage);zip55Stage=Date.now();
    var participantSheet=cneParticipantSheet_(),participantLayout=cneParticipantLayout_(participantSheet);
    var lockedRows=cneLockedParticipantSnapshot55_(participantSheet,participantLayout,cneId);
    var existingEmpIds = {}, existingNames = {};
    // One CNE-scoped register read of confirmed attendance.
    lockedRows.forEach(function(item) {var pr=item.values;
      if(!cneParticipantHasConfirmedAttendance_(pr))return;
      var id=normalizeEmpId(pr[2]);
      var nm=String(pr[3]||'').trim().toLowerCase();
      if(id)existingEmpIds[id]=true;
      if(nm)existingNames[nm]=true;
    });

    var resolvedBatchIds=Object.create(null);
    for (var v = 0; v < validatedList.length; v++) {
      var vItem = validatedList[v];
      if(vItem.externalEmail){var resolvedExternal=cneResolveExternalIdentity1_(vItem.externalEmail,vItem.manualName,lockedRows.map(function(x){return x.values;}));if(!resolvedExternal.success)return resolvedExternal;vItem.empId=resolvedExternal.id;}
      if(vItem.empId&&resolvedBatchIds[vItem.empId])return {success:false,errorCode:'DUPLICATE_PARTICIPANT',message:'Duplicate participant identity.'};
      if(vItem.empId)resolvedBatchIds[vItem.empId]=true;
      var itemName = vItem.manualName.toLowerCase();
      // Never infer an external email identity from someone's name. Enter an
      // optional external email in the manual form to enable exact OTP matching.
      if (vItem.empId && existingEmpIds[vItem.empId]) {
        return {
          success: false,
          errorCode: 'DUPLICATE_PARTICIPANT',
          message: isExternalParticipantId(vItem.empId)
            ? 'This external name and email are already recorded for this CNE.'
            : 'Employee ID ' + vItem.empId + ' is already recorded as a participant for this CNE.'
        };
      }
      if (!vItem.empId && existingNames[itemName]) {
        return {
          success: false,
          errorCode: 'DUPLICATE_PARTICIPANT',
          message: 'Participant ' + vItem.manualName + ' is already recorded for this CNE.'
        };
      }
    }

    // One append block for new confirmed attendees. Email values are never
    // written to CNE_Participants; only the deterministic email-derived ID is.
    var incoming=validatedList.map(function(item){
      return {employeeId:item.empId,name:item.manualName,
        type:item.empId && !isExternalParticipantId(item.empId)?'INTERNAL':'EXTERNAL',
        designation:item.designation,status:'ATTENDED',source:'MANUAL'};
    });
    logPerf("Attendance add [roster and duplicates]",zip55Stage);zip55Stage=Date.now();
    var addIntent=null;
    if(normalizeCNEStatus(liveParticipantRecord.status)==='Completed'){
      var correctionRows=incoming.map(function(person){
        var key=cneParticipantIdentity_(person.type,person.employeeId,person.name),existing=lockedRows.filter(function(item){return cneParticipantIdentity_(item.values[4],item.values[2],item.values[3])===key;});
        if(existing.length>1)throw new Error('AMBIGUOUS_PARTICIPANT');
        person.participantId=existing.length?existing[0].values[0]:'PART-'+Utilities.getUuid();
        return [person.participantId,cneId,person.employeeId,person.name];
      });
      addIntent=cneAttendanceCorrectionIntent1_(cneId,correctionRows,'ADD',correctionReason,session.employeeId);
    }
    var saved=cneRecordConfirmedAttendanceBatch_(cneId,incoming,session.employeeId,participantSheet,true,lockedRows,participantLayout);
    if(addIntent){SpreadsheetApp.flush();var persisted=cneParticipantRows_(cneId,participantSheet);if(!addIntent.events.every(function(ev){return persisted.filter(function(r){return r[0]===ev[3]&&cneParticipantHasConfirmedAttendance_(r);}).length===1;}))throw new Error('ATTENDANCE_ADDITION_UNCONFIRMED');cneAttendanceCorrectionCommit1_(addIntent);}
    if(normalizeCNEStatus(liveParticipantRecord.status)==='Completed')
      cneRefreshCompletedAttendanceTotals_(cneId,liveParticipantRecord,saved.rows,rawSnapshot);
    logPerf("Attendance add [write and totals]",zip55Stage);zip55Stage=Date.now();
    var auditEntries=validatedList.map(function(item){return {
      action:'ADD_MANUAL_PARTICIPANT',employeeId:session.employeeId,
      details:'Recorded manual attendee for CNE: '+cneId+(correctionReason?' | Correction reason: '+correctionReason:''),status:'SUCCESS'
    };});
    var allRows=validatedList;

    logAuditActionsBatch(auditEntries);
    logPerf("Attendance add [audit]",zip55Stage);

    return {
      success: true,
      message: allRows.length === 1 ? 'Participant added successfully.' : 'Successfully recorded ' + allRows.length + ' participants.',
      count: allRows.length,
      addedCount: allRows.length,
      data: {count:allRows.length,addedCount:allRows.length,participantSummary:saved&&Array.isArray(saved.rows)?cneParticipantReview_(cneId,liveParticipantRecord,saved.rows).data:null,record:params.returnRecord===true&&saved&&Array.isArray(saved.rows)?cneAttendanceRecord55_(cneId,liveParticipantRecord,session,saved.rows,rawSnapshot):null,progressCounts:saved&&Array.isArray(saved.rows)?cneAttendanceProgressCounts55_(cneId,liveParticipantRecord,saved.rows):null}
    };
  } finally {
    lock.releaseLock();
  }
}
/**
 * Get All Participants for CNE & Calculate Pure Average Score
 * Note: Average Score is computed EXCLUSIVELY from POST_TEST participants!
 * If no post-test submissions exist, averageScore is null (never 0).
 */

/**
 * Finalize CNE Session and Update CNE Schedule Record
 * Atomic & In-place lifecycle update via ScriptLock
 */
// Intent is persisted before mutation, and marked COMMITTED only after confirmation.
// Interrupted intents remain visible as unconfirmed, not as successful corrections.
function cneAttendanceCorrectionIntent1_(cneId,rows,action,reason,actor){
  var sh=getOrCreateSheet('Attendance_Corrections'),names=CNE_SHEET_HEADERS.Attendance_Corrections,layout=cneHeaderLayout_(sh,names);
  var first=sh.getLastRow()+1,now=new Date().toISOString();
  var events=rows.map(function(r){return ['COR-'+Utilities.getUuid(),now,cneId,r[0],sanitizeCellInput(r[3]),r[2],action,action==='REMOVE'?'ATTENDED':'NOT_RECORDED',action==='REMOVE'?'REMOVED':'ATTENDED',sanitizeCellInput(reason),actor,'PENDING'];});
  cneAppendHeaderRows_(sh,names,events,layout);SpreadsheetApp.flush();
  return {sheet:sh,layout:layout,first:first,events:events};
}
function cneAttendanceCorrectionCommit1_(intent){
  if(!intent)return;
  try{var col=intent.layout.positions[11]+1;
    intent.sheet.getRange(intent.first,col,intent.events.length,1).setValues(intent.events.map(function(){return ['COMMITTED'];}));SpreadsheetApp.flush();
  }catch(e){console.warn('Attendance correction confirmation pending: '+e.message);}
}
function cneAttendanceCorrectionHistory1_(cneId){
  var sh=getOrCreateSheet('Attendance_Corrections'),names=CNE_SHEET_HEADERS.Attendance_Corrections,layout=cneHeaderLayout_(sh,names);
  var rows=readMatchedCneRows_(sh,layout.positions[2],cneId,1,layout.width).map(function(r){return layout.positions.map(function(i){return r[i];});});
  return {success:true,data:{items:rows.map(function(r){return {id:String(r[0]),timestamp:String(r[1]),name:String(r[4]),identity:String(r[5]),action:String(r[6]),previousStatus:String(r[7]),newStatus:String(r[8]),reason:String(r[9]),correctedBy:String(r[10]),commitState:String(r[11])};}).reverse()}};
}
function handleGetCNEParticipants(params, session) {
  var cneId = sanitizeCellInput(params.cneId);
  if (!cneId) return { success: false, message: 'CNE ID is required.' };
  var record = getCNEScheduleRecord(cneId);
  if (!record) return { success: false, message: 'CNE record not found.' };
  // Reading historical or canceled attendance is allowed for the concerned
  // Area Incharge, while all modifications remain restricted separately.
  var authErr = checkCNEActionAuthorized(session, record);
  if (authErr) authErr = checkCNEAuthorized(session, record.area, record.cneType);
  if (authErr) return authErr;

  if(params.correctionHistoryOnly===true){var admin=requireAdmin(session);if(admin)return admin;return cneAttendanceCorrectionHistory1_(cneId);}
  if(params.questionAnalysisOnly===true){var analysisAuth=checkQuestionManagementAuthorized(session,record);if(analysisAuth)return analysisAuth;return cneGetPostTestAnalysis2_(cneId);}
  return cneParticipantReview_(cneId,record,cneParticipantRows_(cneId));
}
function cneValidScoreNumber1_(v){return v!==null&&v!==undefined&&typeof v!=='boolean'&&String(v).trim()!==''&&isFinite(Number(v));}
function cneValidPostTestPercentage1_(row){
  var pct=row[13],score=row[11],total=row[12];
  if(!cneValidScoreNumber1_(pct)||Number(pct)<0||Number(pct)>100)return null;
  var marks=cneValidScoreNumber1_(score)&&cneValidScoreNumber1_(total)&&Number(total)>0&&Number(score)>=0&&Number(score)<=Number(total);
  var noMarks=String(score==null?'':score).trim()===''&&String(total==null?'':total).trim()==='';
  if(!marks&&!noMarks||marks&&Math.abs(Number(pct)-100*Number(score)/Number(total))>1)return null;
  return Number(pct);
}
function cneParticipantReview_(cneId,record,rosterEntries){
  var participantsReadStartedAt = Date.now();
  var participants=[];
  // Merge duplicate rows for the same CNE-scoped identity without altering
  // data. Prefer confirmed attendance, then a completed Post-Test.
  var uniqueEntries={}, entryOrder=[];
  for(var ri=0;ri<rosterEntries.length;ri++) {
    var row=rosterEntries[ri];
    var identity=cneParticipantIdentity_(row[4],row[2],row[3]);
    if(!identity || identity==='N:')continue;
    if(!Object.prototype.hasOwnProperty.call(uniqueEntries,identity)) {
      uniqueEntries[identity]=row;entryOrder.push(identity);
    } else {
      var prior=uniqueEntries[identity];
      var newAttend=cneParticipantHasConfirmedAttendance_(row),oldAttend=cneParticipantHasConfirmedAttendance_(prior);
      if((newAttend && !oldAttend) || (newAttend===oldAttend && cnePostTestCompleted_(row) && (!cnePostTestCompleted_(prior)||(cneValidPostTestPercentage1_(prior)===null&&cneValidPostTestPercentage1_(row)!==null))))
        uniqueEntries[identity]=row;
    }
  }
  for(var ri=0;ri<entryOrder.length;ri++) {
    var rr=uniqueEntries[entryOrder[ri]],pid=String(rr[2]||'').trim(),name=String(rr[3]||'').trim();
    var external=String(rr[4]||'').toUpperCase()==='EXTERNAL';
    var attended=cneParticipantHasConfirmedAttendance_(rr);
    if(!attended)continue; // Never display unconfirmed/invalid records as attendees.
    var postTest=cnePostTestCompleted_(rr);
    participants.push({
      id:String(rr[0]||''),cneId:cneId,employeeId:external?'':pid,
      externalParticipantId:external?pid:'',name:name,designation:String(rr[5]||''),department:'',
      participantType:postTest?'POST_TEST':(external?'EXTERNAL':'MANUAL'),
      score:postTest&&cneValidScoreNumber1_(rr[11])?Number(rr[11]):null,totalQuestions:postTest&&cneValidScoreNumber1_(rr[12])?Number(rr[12]):null,
      percentage:postTest?cneValidPostTestPercentage1_(rr):null,source:String(rr[7]||''),
      submittedAt:postTest?String(rr[14]||''):String(rr[17]||''),
      answersJson:postTest?String(rr[10]||''):'',status:'ATTENDED',remarks:''
    });
  }
  var postTestCount = 0;
  var manualCount = 0;
  var attendedCount = 0;
  var totalScorePercent = 0;
  var scoredPostTests = 0, passedPostTests=0;
  for (var i = 0; i < participants.length; i++) {
    var item = participants[i];
    attendedCount++;
    if (item.participantType === 'POST_TEST') {
      postTestCount++;
      if (item.percentage !== null && item.percentage !== undefined && !isNaN(Number(item.percentage))) {
        totalScorePercent += Number(item.percentage);
        scoredPostTests++;if(item.percentage>=60)passedPostTests++;
      }
    } else {
      manualCount++;
    }
  }
  var avgScore = scoredPostTests > 0 ? Math.round((totalScorePercent / scoredPostTests) * 10) / 10 : null;
  logPerf('handleGetCNEParticipants [read-only]', participantsReadStartedAt, 'register rows: ' + rosterEntries.length);
  return {
    success: true,
    data: {
      cneId: cneId,
      topic: record.topic,
      area: record.area,
      status: record.status,
      totalParticipants: attendedCount,
      attendedCount: attendedCount,
      postTestCount: postTestCount,
      manualCount: manualCount,
      averageScore: avgScore,
      scoredPostTests:scoredPostTests,missingScoreCount:postTestCount-scoredPostTests,
      passedPostTests:passedPostTests,passPercentage:scoredPostTests?Math.round(passedPostTests/scoredPostTests*1000)/10:null,
      // No eligibility read is added. This denominator is explicitly all confirmed attendees.
      attendeeCompletionPercentage:attendedCount&&postTestCount?Math.round(postTestCount/attendedCount*1000)/10:null,
      participants: participants
    }
  };
}
function handleFinalizeCNE(params, session) {
  var cneId = sanitizeCellInput(params.cneId);
  if (!cneId) return { success: false, message: 'CNE ID is required.' };
  
  var zip56Stage=Date.now();
  // 1. Resolve CNE
  var record = getCNEScheduleRecord(cneId);
  if (!record) return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };
  
  // 2. Validate CNE type
  var cneType = normalizeCNEType(record.cneType);
  if (!cneType) {
    return {
      success: false,
      errorCode: 'INVALID_CNE_TYPE',
      message: 'Cannot finalize CNE: Session record has an invalid or missing Type of CNE (must be one of the seven supported CNE types).'
    };
  }

  // 3. Validate current authorization
  var authErr = checkCNEAuthorized(session, record.area, cneType);
  if (authErr) return authErr;

  // A canceled CNE cannot later be finalized.
  if (normalizeCNEStatus(record.status) === 'Canceled') {
    return {
      success: false,
      errorCode: 'CNE_ALREADY_CANCELED',
      message: 'Cannot finalize a CNE that has already been canceled.'
    };
  }
  
  logPerf("Finalize CNE [input validation]",zip56Stage);zip56Stage=Date.now();
  // 4. Acquire ScriptLock
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (e) {
    return { success: false, errorCode: 'SERVER_BUSY', message: 'Server is busy processing another operation. Please try again.' };
  }
  
  try {
    logPerf("Finalize CNE [lock wait]",zip56Stage);zip56Stage=Date.now();
    var freshFinalizeSession = refreshMutationSession(session);
    if (!freshFinalizeSession.success) return freshFinalizeSession;
    session = freshFinalizeSession.session;
    var ss = getSpreadsheet('CNE');
    var cneSheet = ss.getSheetByName('CNE_Schedule');
    if (!cneSheet) {
      return { success: false, message: 'CNE Schedule sheet not found.' };
    }
    
    // 5. Re-read the authoritative row while holding the lock
    var finalSnapshot={};
    var liveRecord = getCNEScheduleRecord(cneId,finalSnapshot);
    if (!liveRecord) {
      return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found upon re-reading CNE Schedule.' };
    }

    // Re-authorize against the live record while holding the lock. The CNE Area or
    // Type may have changed after the initial pre-lock check, so lifecycle actions
    // must never rely on stale authorization state.
    var liveFinalizeType = normalizeCNEType(liveRecord.cneType);
    if (!liveFinalizeType) {
      return {
        success: false,
        errorCode: 'INVALID_CNE_TYPE',
        message: 'Cannot finalize CNE: Session record has an invalid or missing Type of CNE (must be one of the seven supported CNE types).'
      };
    }
    var liveFinalizeAuthErr = checkCNEAuthorized(session, liveRecord.area, liveFinalizeType);
    if (liveFinalizeAuthErr) return liveFinalizeAuthErr;
    
    // 6. Confirm the CNE is not already Completed or Canceled.
    var liveFinalizeStatus = normalizeCNEStatus(liveRecord.status);
    if (liveFinalizeStatus === 'Completed') {
      return {
        success: true,
        alreadyFinalized: true,
        message: 'This CNE has already been marked as Completed.',
        data: {
          cneId: cneId
        },
        cneId: cneId
      };
    }
    if (liveFinalizeStatus === 'Canceled') {
      return {
        success: false,
        errorCode: 'CNE_ALREADY_CANCELED',
        message: 'Cannot finalize a CNE that has already been canceled.'
      };
    }
    
    logPerf("Finalize CNE [live validation]",zip56Stage);zip56Stage=Date.now();
    // 7. Confirm attendance from the unified register; scores remain in responses.
    var participantMap = {}, postTestScores=[];
    var registered=cneParticipantRows_(cneId);
    for(var pi=0;pi<registered.length;pi++) {
      var pr=registered[pi];
      if(!cneParticipantHasConfirmedAttendance_(pr))continue;
      var emp=String(pr[2]||'').trim(),nm=String(pr[3]||'').trim();
      var key=emp?('ID:'+emp.toUpperCase()):('NAME:'+nm.toLowerCase());
      if(key==='NAME:')continue;
      participantMap[key]={empId:emp,name:nm,source:String(pr[7]||''),percentage:null};
    }
    for(var p=0;p<registered.length;p++) {
      var scoredRow=registered[p];if(!cnePostTestCompleted_(scoredRow))continue;
      var rawEmp=String(scoredRow[2]||'').trim().toUpperCase(),pName=String(scoredRow[3]||'').trim();
      var k=rawEmp?('ID:'+rawEmp):('NAME:'+pName.toLowerCase());
      if(!participantMap[k])continue;
      var pct=cneValidPostTestPercentage1_(scoredRow);
      if(pct!==null && participantMap[k].percentage===null) {
        participantMap[k].percentage=pct;participantMap[k].postTestCompleted=true;
      }
    }
    // Average is based on one eligible Post-Test score per unique attendee.
    Object.keys(participantMap).forEach(function(key) {
      var item = participantMap[key];
      if (item.postTestCompleted && item.percentage !== null) {
        postTestScores.push(item.percentage);
      }
    });

    var internalEmpIds = [];
    var externalParticipants = [];
    Object.keys(participantMap).forEach(function(key) {
      var item = participantMap[key];
      if (item.empId && !isExternalParticipantId(item.empId)) {
        internalEmpIds.push(item.empId);
      } else if (item.name) {
        externalParticipants.push(item.name);
      }
    });

    var totalParticipantsCount = Object.keys(participantMap).length;
    if (totalParticipantsCount <= 0) {
      return {
        success: false,
        errorCode: 'NO_PARTICIPANTS',
        message: 'Cannot finalize CNE: No confirmed participant attendance was found. Registration alone is not considered attendance.'
      };
    }

    var avg = postTestScores.length > 0 ? Math.round((postTestScores.reduce(function(a, b) { return a + b; }, 0) / postTestScores.length) * 10) / 10 : null;
    var remarksSummary = 'Finalized CNE Session [' + cneId + ']. Total Attendees: ' + totalParticipantsCount + (avg !== null ? ' (Avg Post-Test Score: ' + avg + '%)' : '') + (params.remarks ? '. ' + sanitizeCellInput(params.remarks) : '');
    
    logPerf("Finalize CNE [attendance and scores]",zip56Stage);zip56Stage=Date.now();
    // 8. One bounded row read + one setValues() call for all finalization
    // fields. Avoid multiple per-column round trips inside ScriptLock.
    var isWardFinalize = liveFinalizeType === 'WARD_LEVEL';
    // Require every field this finalization actually writes/reads by header name.
    // Never append missing columns or guess a physical offset.
    var finalizeNames=['Status','Admin_Remarks'];
    if (isWardFinalize) finalizeNames=finalizeNames.concat([
      'Total_Allotted_Staff','Internal_Attendance_Count','Attendance_Percentage',
      'Post_Test_Outcome_Percentage','Coverage_Finalized_At']);
    cneHeaderLayout_(cneSheet,finalizeNames);
    var colMap = getHeaderMap(cneSheet);
    var rowWidth=cneSheet.getLastColumn();
    var finalRow=finalSnapshot.sheet===cneSheet&&finalSnapshot.rowIndex===liveRecord.rowIndex&&Array.isArray(finalSnapshot.row)&&finalSnapshot.row.length===rowWidth&&String(finalSnapshot.row[colMap.cneid])===cneId ? finalSnapshot.row.slice() : cneSheet.getRange(liveRecord.rowIndex,1,1,rowWidth).getValues()[0];
    function setFinalField_(headerKey,value) {
      var ix=colMap[headerKey];
      if(ix===undefined) throw new Error('Missing CNE_Schedule header: '+headerKey+'. Run Verify Sheets.');
      finalRow[ix]=value;
    }
    setFinalField_('status','Completed');
    // Preserve original Admin_Remarks exactly; finalization summary belongs in the audit log.
    if(isWardFinalize) {
      var rawAllotted=finalRow[colMap['totalallottedstaff']];
      var allotted=(rawAllotted!=='' && rawAllotted!==null && rawAllotted!==undefined &&
        isFinite(Number(rawAllotted))) ? Number(rawAllotted):null;
      var attendedInternal=internalEmpIds.length;
      var attendancePercentage=allotted!==null&&allotted>0?
        Math.round((attendedInternal/allotted)*1000)/10:'';
      var averageOutcome=postTestScores.length?
        Math.round((postTestScores.reduce(function(a,b){return a+b;},0)/postTestScores.length)*10)/10:'';
      setFinalField_('internalattendancecount',attendedInternal);
      setFinalField_('attendancepercentage',attendancePercentage);
      setFinalField_('posttestoutcomepercentage',averageOutcome);
      setFinalField_('coveragefinalizedat',new Date().toISOString());
    }
    cneSheet.getRange(liveRecord.rowIndex,1,1,rowWidth).setValues([finalRow]);
    deactivateQRTokensForCNE(cneId);
    logPerf("Finalize CNE [write and QR closure]",zip56Stage);zip56Stage=Date.now();

    // 9. Write audit log
    logAuditAction('FINALIZE_CNE', session.employeeId, remarksSummary + ' (status updated to Completed in CNE Schedule)', 'SUCCESS');
    
    logPerf("Finalize CNE [audit]",zip56Stage);zip56Stage=Date.now();
    var finalizedRecord=params.returnRecord===true?cneAttendanceRecord55_(cneId,liveRecord,session,registered,{sheet:cneSheet,colMap:colMap,row:finalRow}):null;
    var finalCounts=params.returnRecord===true?cneAttendanceProgressCounts55_(cneId,{status:'Completed'},registered):null;
    logPerf("Finalize CNE [receipt projection]",zip56Stage);zip56Stage=Date.now();
    return {
      success: true,
      message: 'CNE finalized successfully.' ,
      data: {
        cneId: cneId, record:finalizedRecord, progressCounts:finalCounts
      },
      cneId: cneId,
      cneId: cneId
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Cancel CNE Session
 */
function handleCancelCNE(params, session) {
  var cneId = sanitizeCellInput(params.cneId);
  if (!cneId) return { success: false, message: 'CNE ID is required.' };
  
  var record = getCNEScheduleRecord(cneId);
  if (!record) return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };
  
  var preCancelType = normalizeCNEType(record.cneType);
  if (!preCancelType) {
    return {
      success: false,
      errorCode: 'INVALID_CNE_TYPE',
      message: 'Cannot cancel CNE: Session record has an invalid or missing Type of CNE (must be one of the seven supported CNE types).'
    };
  }

  var authErr = checkCNEAuthorized(session, record.area, preCancelType);
  if (authErr) return authErr;

  // Keep cancellation idempotent and avoid rewriting remarks/audit entries.
  if (normalizeCNEStatus(record.status) === 'Canceled') {
    return {
      success: true,
      alreadyCanceled: true,
      message: 'This CNE has already been canceled.'
    };
  }
  
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (e) {
    return { success: false, message: 'Server is busy. Please try again.' };
  }
  
  try {
    var freshCancelSession = refreshMutationSession(session);
    if (!freshCancelSession.success) return freshCancelSession;
    session = freshCancelSession.session;
    var liveRecord = getCNEScheduleRecord(cneId);
    if(liveRecord&&liveRecord.creationPending)return {success:false,errorCode:'CREATION_PENDING',message:'Complete original retrospective submission before cancellation.'};
    if (!liveRecord) return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };

    // Re-authorize against the live record while holding the lock. This closes the
    // same stale-authorization window as Edit/Finalize when Area or CNE Type changes
    // between the initial check and the lifecycle write.
    var liveCancelType = normalizeCNEType(liveRecord.cneType);
    if (!liveCancelType) {
      return {
        success: false,
        errorCode: 'INVALID_CNE_TYPE',
        message: 'Cannot cancel CNE: Session record has an invalid or missing Type of CNE (must be one of the seven supported CNE types).'
      };
    }
    var liveCancelAuthErr = checkCNEAuthorized(session, liveRecord.area, liveCancelType);
    if (liveCancelAuthErr) return liveCancelAuthErr;

    var liveCancelStatus = normalizeCNEStatus(liveRecord.status);
    if (liveCancelStatus === 'Completed') {
      return { success: false, errorCode: 'CNE_ALREADY_FINALIZED', message: 'Cannot cancel a CNE that has already been finalized/completed.' };
    }
    if (liveCancelStatus === 'Canceled') {
      return {
        success: true,
        alreadyCanceled: true,
        message: 'This CNE has already been canceled.'
      };
    }
    
    var reason = sanitizeCellInput(params.remarks || 'Cancelled by coordinator');
    var ss = getSpreadsheet('CNE');
    var upcomingSheet = ss.getSheetByName('CNE_Schedule');
    if (upcomingSheet) {
      cneUpdateHeaderFields_(upcomingSheet,liveRecord.rowIndex,{Status:'Canceled',Admin_Remarks:reason});
      deactivateQRTokensForCNE(cneId);
    }
    
    logAuditAction('CANCEL_CNE', session.employeeId, 'Cancelled CNE: ' + cneId + '. Reason: ' + reason, 'SUCCESS');
    return { success: true, message: 'CNE cancelled successfully.' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Normalizes header string to lowercase alphanumeric key
 */
function normalizeHeaderKey_(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Resolves the existing Deleted_Archive schema without creating or editing headers.
 * Admin Verify Sheets is the only schema initialization and repair workflow.
 */
function getOrCreateDeletedArchiveSheet_(ss, scheduleSheet) {
  // Historical name retained for consumers. Deletion must NEVER create a tab,
  // repair a header, or modify row 1; Verify Sheets owns those operations.
  var sheet=ss.getSheetByName('Deleted_Archive');
  if(!sheet) throw new Error('MISSING_SHEET: Deleted_Archive. Run Admin Verify Sheets before deleting a CNE.');
  cneHeaderLayout_(sheet,CNE_SHEET_HEADERS['Deleted_Archive']);
  if(scheduleSheet) cneHeaderLayout_(scheduleSheet,CNE_SHEET_HEADERS['CNE_Schedule']);
  return sheet;
}

/**
 * Checks if a CNE ID is already in use in active CNE Schedule or CNE Deleted Archive.
 * Used during ID generation to guarantee deleted CNE IDs are never reused.
 */
function isCneIdInUse_(cneId) {
  if (!cneId) return false;
  var target = String(cneId).trim().toUpperCase();
  var ss = getSpreadsheet('CNE');
  if (!ss) {
    throw new Error('CNE spreadsheet is unavailable to verify CNE ID uniqueness.');
  }

  // 1. Check active CNE Schedule
  var sched = ss.getSheetByName('CNE_Schedule');
  if (sched && sched.getLastRow() >= 1) {
    var sColMap;
    try {
      sColMap = getHeaderMap(sched);
    } catch (schedMapErr) {
      throw new Error('CNE Schedule sheet headers could not be read: ' + schedMapErr.message);
    }
    var sCol = sColMap['cneid'];
    if (sCol === undefined) throw new Error('CNE Schedule is missing required CNE ID header. Run Verify Sheets.');
    if (sCol < 0) {
      throw new Error('CNE Schedule sheet is missing mandatory CNE ID header.');
    }
    if (sched.getLastRow() > 1) {
      try {
        if (findExactRowInColumn_(sched, sCol, target, 2) >= 2) return true;
      } catch (schedReadErr) {
        throw new Error('Failed to read CNE Schedule data: ' + schedReadErr.message);
      }
    }
  }

  // 2. Check CNE Deleted Archive
  var arch = ss.getSheetByName('Deleted_Archive');
  if (arch && arch.getLastRow() >= 1) {
    var aColMap;
    try {
      aColMap = getHeaderMap(arch);
    } catch (archMapErr) {
      throw new Error('CNE Deleted Archive headers could not be read: ' + archMapErr.message);
    }
    var aCol = aColMap['cneid'] !== undefined ? aColMap['cneid'] : -1;
    if (aCol < 0) {
      throw new Error('CNE Deleted Archive sheet is missing mandatory CNE ID header.');
    }
    if (arch.getLastRow() > 1) {
      try {
        if (findExactRowInColumn_(arch, aCol, target, 2) >= 2) return true;
      } catch (archReadErr) {
        throw new Error('Failed to read CNE Deleted Archive data: ' + archReadErr.message);
      }
    }
  }

  return false;
}

/**
 * Safe audit logger that never throws and cannot interrupt state reconciliation.
 */
function safeLogAuditAction_(action, employeeId, details, status) {
  try {
    logAuditAction(action, employeeId, details, status);
  } catch (auditErr) {
    console.error('Audit logging failed for ' + action + ': ' + (auditErr && auditErr.message ? auditErr.message : auditErr));
  }
}

/**
 * Value equivalency comparator for archive row readback verification.
 * Accurately compares blanks, numbers, dates, and strings across Google Sheets type conversions.
 */
function areValuesEquivalent_(v1, v2) {
  var isBlank1 = (v1 === null || v1 === undefined || String(v1).trim() === '');
  var isBlank2 = (v2 === null || v2 === undefined || String(v2).trim() === '');
  if (isBlank1 && isBlank2) return true;
  if (isBlank1 || isBlank2) return false;
  if (v1 === v2) return true;

  // Date comparison
  var isDate1 = v1 instanceof Date || (typeof v1 === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v1.trim()));
  var isDate2 = v2 instanceof Date || (typeof v2 === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v2.trim()));
  if (isDate1 && isDate2) {
    var t1 = v1 instanceof Date ? v1.getTime() : new Date(v1).getTime();
    var t2 = v2 instanceof Date ? v2.getTime() : new Date(v2).getTime();
    if (!isNaN(t1) && !isNaN(t2)) {
      return t1 === t2;
    }
  }

  // Numeric comparison
  var num1 = Number(v1);
  var num2 = Number(v2);
  var isNum1 = typeof v1 === 'number' || (!isNaN(num1) && String(v1).trim() !== '');
  var isNum2 = typeof v2 === 'number' || (!isNaN(num2) && String(v2).trim() !== '');
  if (isNum1 && isNum2) {
    return Math.abs(num1 - num2) < 0.00001;
  }

  // String comparison
  return String(v1).trim() === String(v2).trim();
}

/**
 * Helper to convert 1-based column index to A1 column letter (e.g. 1 -> A, 5 -> E, 27 -> AA).
 */
function getColumnLetter_(colIndex) {
  var temp = colIndex;
  var letter = '';
  while (temp > 0) {
    var mod = (temp - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    temp = Math.floor((temp - mod) / 26);
  }
  return letter;
}

/**
 * Exception-safe storage state inspection for deletion recovery.
 * Catches all read exceptions and independently determines schedule, archive, and QR state.
 * Never assumes a failed read means absence.
 */
function inspectStorageStateSafely_(cneSheet, cneColMap, archiveSheet, archIdCol, qrSheet, qrCneCol, qrStatusCol, cneId) {
  var result = {
    schedState: 'UNKNOWN', // 'PRESENT', 'ABSENT', 'UNKNOWN'
    schedRowIndex: -1,
    archState: 'UNKNOWN',  // 'PRESENT', 'ABSENT', 'UNKNOWN'
    archRows: [],
    qrState: 'UNKNOWN'     // 'ACTIVE', 'INACTIVE', 'ABSENT', 'UNKNOWN'
  };

  try {
    var sCol = cneRequireMappedColumn_(cneColMap,'CNE_ID','CNE_Schedule');
    var sRow = findExactRowInColumn_(cneSheet, sCol, cneId, 2);
    result.schedRowIndex = sRow;
    result.schedState = (sRow >= 2) ? 'PRESENT' : 'ABSENT';
  } catch (sErr) {
    result.schedState = 'UNKNOWN';
  }

  try {
    if (!Number.isInteger(archIdCol) || archIdCol<0) throw new Error('MISSING_HEADER: Deleted_Archive: CNE_ID');
    var aCol = archIdCol;
    var aRows = (archiveSheet && archiveSheet.getLastRow() > 1) ? findExactRowsInColumn_(archiveSheet, aCol, cneId, 2) : [];
    result.archRows = aRows || [];
    result.archState = (result.archRows.length > 0) ? 'PRESENT' : 'ABSENT';
  } catch (aErr) {
    result.archState = 'UNKNOWN';
  }

  try {
    if (qrSheet && qrSheet.getLastRow() > 1 && qrCneCol !== undefined && qrCneCol >= 0 && qrStatusCol !== undefined && qrStatusCol >= 0) {
      var qRows = findExactRowsInColumn_(qrSheet, qrCneCol, cneId, 2);
      if (!qRows || qRows.length === 0) {
        result.qrState = 'ABSENT';
      } else {
        var anyActive = false;
        for (var qi = 0; qi < qRows.length; qi++) {
          var st = String(qrSheet.getRange(qRows[qi], qrStatusCol + 1).getValue() || '').trim().toUpperCase();
          if (st === 'ACTIVE') anyActive = true;
        }
        result.qrState = anyActive ? 'ACTIVE' : 'INACTIVE';
      }
    } else {
      result.qrState = 'ABSENT';
    }
  } catch (qErr) {
    result.qrState = 'UNKNOWN';
  }

  return result;
}

/**
 * Secure ADMIN-Only Delete CNE with Audit Archive
 * Removes an eligible Scheduled or Canceled CNE from the active CNE Schedule,
 * deactivates associated QR tokens, and archives the full row with deletion metadata.
 */
function handleDeleteCNE(params, session) {
  if (!params) {
    return { success: false, message: 'Request parameters are required.' };
  }
  var cneId = String(params.cneId || '').trim();
  var confirmationCneId = String(params.confirmationCneId || '').trim();
  var reason = sanitizeCellInput(params.reason || '').trim();

  if (!cneId) {
    return { success: false, message: 'CNE ID is required for deletion.' };
  }
  if (!confirmationCneId || confirmationCneId !== cneId) {
    return { success: false, message: 'Exact confirmation CNE ID is required and must match.' };
  }
  if (!reason) {
    return { success: false, message: 'A mandatory deletion reason must be provided.' };
  }

  // Initial session check
  var initialAdminErr = requireAdmin(session);
  if (initialAdminErr) {
    return { success: false, errorCode: 'PERMISSION_DENIED', message: initialAdminErr.message || 'Permission denied: Administrator privileges required.' };
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (e) {
    return { success: false, errorCode: 'SERVER_BUSY', message: 'Server is busy. Please try again.' };
  }

  try {
    // 1. Reauthenticate and refresh mutation session under lock
    var freshSession = refreshMutationSession(session);
    if (!freshSession.success) return freshSession;
    session = freshSession.session;

    var adminErr = requireAdmin(session);
    if (adminErr) {
      return { success: false, errorCode: 'PERMISSION_DENIED', message: adminErr.message || 'Permission denied: Administrator privileges required.' };
    }

    // 2. Re-read active CNE record under lock
    var ss = getSpreadsheet('CNE');
    var cneSheet = ss.getSheetByName('CNE_Schedule');
    if (!cneSheet) {
      return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE Schedule sheet is unavailable.' };
    }

    var liveRecord = getCNEScheduleRecord(cneId);
    if(liveRecord&&liveRecord.creationPending)return {success:false,errorCode:'CREATION_PENDING',message:'Complete original retrospective submission before deletion.'};
    if (!liveRecord) {
      // A lost response after committed archival may be retried. Only report
      // success for a single matching archive receipt from the same administrator.
      var receiptSheet = ss.getSheetByName('Deleted_Archive');
      if (receiptSheet && receiptSheet.getLastRow()>1) {
        var receiptMap = getHeaderMap(receiptSheet);
        var idIndex = cneRequireMappedColumn_(receiptMap,'CNE_ID','Deleted_Archive');
        var actorIndex = cneRequireMappedColumn_(receiptMap,'Deleted_By','Deleted_Archive');
        var reasonIndex = cneRequireMappedColumn_(receiptMap,'Delete_Reason','Deleted_Archive');
        var receiptRows = findExactRowsInColumn_(receiptSheet,idIndex,cneId,2);
        if (receiptRows.length===1) {
          var receipt = receiptSheet.getRange(receiptRows[0],1,1,receiptSheet.getLastColumn()).getValues()[0];
          if (normalizeEmpId(receipt[actorIndex])===normalizeEmpId(session.employeeId) &&
              String(receipt[reasonIndex]||'').trim()===reason) {
            return {success:true,alreadyDeleted:true,cneId:cneId,message:'CNE was already archived by this request.'};
          }
        }
      }
      return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found in active schedule or has already been deleted.' };
    }

    // 3. Recheck lifecycle state
    var liveStatus = normalizeCNEStatus(liveRecord.status);
    if (['Scheduled','Completed','Canceled'].indexOf(liveStatus) === -1) {
      return {success:false,errorCode:'CANNOT_DELETE_LIFECYCLE',
        message:'Only Scheduled, Completed or Canceled CNEs can be archived.'};
    }

    // 4. Fail-closed attendance validation across authoritative data sources
    var cneColMap;
    try {
      cneColMap = getHeaderMap(cneSheet);
    } catch (cneHdrErr) {
      return {
        success: false,
        errorCode: 'ATTENDANCE_CHECK_FAILED',
        message: 'Failed to read headers from CNE Schedule: ' + cneHdrErr.message
      };
    }

    // Schedule no longer duplicates the participant roster. Validate register below.

    // Linked participant and Post-Test rows are intentionally retained unchanged.
    // Archived CNE IDs are absent from active Schedule/My Records/report queries.
    // Never remove participant rows as part of whole-CNE archival.
    try { cneParticipantSheet_(); } catch(registerErr) {
      return {success:false,errorCode:'PARTICIPANT_REGISTER_ERROR',message:String(registerErr.message||registerErr)};
    }

    // 5. Check Deleted Archive for existing entry (prevent duplicate archive rows / inconsistency)
    var archiveSheet;
    try {
      archiveSheet = getOrCreateDeletedArchiveSheet_(ss, cneSheet);
    } catch (archInitErr) {
      return {
        success: false,
        errorCode: 'ARCHIVE_SCHEMA_INVALID',
        message: 'Failed to initialize CNE Deleted Archive: ' + archInitErr.message
      };
    }

    var archColMap = getHeaderMap(archiveSheet);
    var archIdCol = archColMap['cneid'] !== undefined ? archColMap['cneid'] : -1;
    if (archIdCol < 0) {
      return {
        success: false,
        errorCode: 'ARCHIVE_SCHEMA_INVALID',
        message: 'CNE Deleted Archive is missing mandatory CNE ID column.'
      };
    }

    var existingArchRows = (archiveSheet.getLastRow() > 1)
      ? findExactRowsInColumn_(archiveSheet, archIdCol, cneId, 2)
      : [];
    if (existingArchRows && existingArchRows.length > 0) {
      safeLogAuditAction_('DELETE_CNE_INCONSISTENCY', session.employeeId, 'CNE ' + cneId + ' already present in CNE Deleted Archive at row ' + existingArchRows[0], 'FAILED');
      return {
        success: false,
        errorCode: 'ARCHIVE_INCONSISTENCY',
        message: 'This CNE is already recorded in the Deleted Archive. Inconsistent state requires administrative review.'
      };
    }

    // 6. Snapshot original row values and active QR tokens with fail-closed schema validation
    var cneLastCol = cneSheet.getLastColumn();
    var cneHeaders = cneSheet.getRange(1, 1, 1, cneLastCol).getValues()[0];
    var originalRowValues = cneSheet.getRange(liveRecord.rowIndex, 1, 1, cneLastCol).getValues()[0];

    var qrSheet;
    try {
      qrSheet = getQRTokensSheet();
    } catch (qrGetErr) {
      return {
        success: false,
        errorCode: 'QR_STATE_CHECK_FAILED',
        message: 'Failed to access QR tokens sheet: ' + qrGetErr.message
      };
    }

    if (!qrSheet) {
      return {
        success: false,
        errorCode: 'QR_STATE_CHECK_FAILED',
        message: 'QR tokens sheet is unavailable.'
      };
    }

    var qrColMap = {};
    var qrCneCol = -1;
    var qrStatusCol = -1;
    var activeQrRowsToRestore = [];

    try {
      var qrLastCol = qrSheet.getLastColumn();
      if (qrLastCol < 1) {
        return {
          success: false,
          errorCode: 'QR_STATE_CHECK_FAILED',
          message: 'QR tokens sheet has no columns or headers.'
        };
      }
      var qrHeaders = qrSheet.getRange(1, 1, 1, qrLastCol).getValues()[0];
      var seenQrKeys = {};
      for (var qh = 0; qh < qrHeaders.length; qh++) {
        var qHdrName = String(qrHeaders[qh] || '').trim();
        if (!qHdrName) {
          return {
            success: false,
            errorCode: 'QR_STATE_CHECK_FAILED',
            message: 'QR tokens sheet contains a blank header at column ' + (qh + 1) + '.'
          };
        }
        var qKey = normalizeHeaderKey_(qHdrName);
        if (seenQrKeys[qKey]) {
          return {
            success: false,
            errorCode: 'QR_STATE_CHECK_FAILED',
            message: 'QR tokens sheet contains duplicate or conflicting header: "' + qHdrName + '".'
          };
        }
        seenQrKeys[qKey] = true;
        qrColMap[qKey] = qh;
      }

      qrCneCol = qrColMap['cneid'] !== undefined ? qrColMap['cneid'] : -1;
      qrStatusCol = qrColMap['status'] !== undefined ? qrColMap['status'] : -1;

      if (qrCneCol < 0) {
        return {
          success: false,
          errorCode: 'QR_STATE_CHECK_FAILED',
          message: 'Mandatory CNE ID column missing from QR tokens sheet.'
        };
      }
      if (qrStatusCol < 0) {
        return {
          success: false,
          errorCode: 'QR_STATE_CHECK_FAILED',
          message: 'Mandatory Status column missing from QR tokens sheet.'
        };
      }

      // Snapshot active QR tokens using validated column indexes
      if (qrSheet.getLastRow() > 1) {
        var qrRows = findExactRowsInColumn_(qrSheet, qrCneCol, cneId, 2);
        for (var qi = 0; qi < qrRows.length; qi++) {
          var qStatus = String(qrSheet.getRange(qrRows[qi], qrStatusCol + 1).getValue() || 'ACTIVE').trim().toUpperCase();
          if (qStatus === 'ACTIVE') {
            activeQrRowsToRestore.push({
              row: qrRows[qi],
              col: qrStatusCol + 1
            });
          }
        }
      }
    } catch (qrSnapErr) {
      return {
        success: false,
        errorCode: 'QR_STATE_CHECK_FAILED',
        message: 'Failed to inspect or validate QR token states before deletion: ' + qrSnapErr.message
      };
    }

    // 7. Construct dynamic archive row aligned with archive sheet headers
    var archiveHeaders = archiveSheet.getRange(1, 1, 1, archiveSheet.getLastColumn()).getValues()[0];
    var archiveRow = [];
    var deletedAtTimestamp = (typeof Utilities !== 'undefined' && Utilities.formatDate)
      ? Utilities.formatDate(new Date(), 'Asia/Kolkata', "yyyy-MM-dd'T'HH:mm:ssXXX")
      : new Date().toISOString();

    var seenArchKeys = {};
    for (var h = 0; h < archiveHeaders.length; h++) {
      var hName = String(archiveHeaders[h] || '').trim();
      if (!hName) {
        return {
          success: false,
          errorCode: 'ARCHIVE_SCHEMA_INVALID',
          message: 'CNE Deleted Archive contains a blank header at column ' + (h + 1) + '.'
        };
      }
      var hKey = normalizeHeaderKey_(hName);
      if (seenArchKeys[hKey]) {
        return {
          success: false,
          errorCode: 'ARCHIVE_SCHEMA_INVALID',
          message: 'CNE Deleted Archive contains duplicate or conflicting header: "' + hName + '".'
        };
      }
      seenArchKeys[hKey] = true;

      if (hKey === 'deletedat') {
        archiveRow.push(deletedAtTimestamp);
      } else if (hKey === 'deletedby') {
        archiveRow.push(session.employeeId);
      } else if (hKey === 'deletereason') {
        archiveRow.push(reason);
      } else {
        var schedIdx = cneColMap[hKey];
        if (schedIdx !== undefined && schedIdx < originalRowValues.length) {
          archiveRow.push(originalRowValues[schedIdx]);
        } else {
          archiveRow.push('');
        }
      }
    }

    // Verify mandatory metadata columns are present
    if (!seenArchKeys['deletedat'] || !seenArchKeys['deletedby'] || !seenArchKeys['deletereason']) {
      return {
        success: false,
        errorCode: 'ARCHIVE_SCHEMA_INVALID',
        message: 'CNE Deleted Archive is missing required deletion metadata headers (Deleted At, Deleted By, Delete Reason).'
      };
    }

    // Never discard data from a Schedule extension column during deletion.
    // Only Admin Verify Sheets may synchronize these headers to Deleted_Archive.
    for (var sc=0;sc<cneHeaders.length;sc++) {
      var sHdrName=String(cneHeaders[sc]||'').trim();
      if (!sHdrName || !seenArchKeys[normalizeHeaderKey_(sHdrName)]) {
        return {success:false,errorCode:'ARCHIVE_SCHEMA_INVALID',
          message:'Deleted_Archive is missing Schedule header '+(sHdrName||'(blank column '+(sc+1)+')')+
            '. Run Admin Verify Sheets before deleting this CNE.'};
      }
    }

    // The ScriptLock serializes application mutations. Capture the expected append
    // position before writing. Never use CNE ID alone as proof of row ownership.
    var deletionArchiveExpectedRow = archiveSheet.getLastRow() + 1;

    // Returns REMOVED, ABSENT, or UNCERTAIN. Removes only the exact row written
    // by THIS deletion attempt, and only while the parent CNE is confirmed active.
    function cleanupThisDeletionArchiveRow_() {
      try {
        var activeRows = findExactRowsInColumn_(
          cneSheet, cneColMap['cneid'], cneId, 2
        );
        if (activeRows.length !== 1) return 'UNCERTAIN';
        // No physical row at the expected append position means our append did
        // not persist. An occupied position requires strict ownership checks.
        if (archiveSheet.getLastRow() < deletionArchiveExpectedRow) return 'ABSENT';
        var matches = findExactRowsInColumn_(archiveSheet, archIdCol, cneId, 2);
        // Never delete a row solely because it occupies our expected position.
        // A missing, duplicate, shifted or mismatched ID is uncertain.
        if (matches.length !== 1 || matches[0] !== deletionArchiveExpectedRow) return 'UNCERTAIN';
        var actual = archiveSheet.getRange(deletionArchiveExpectedRow, 1, 1, archiveRow.length).getValues()[0];
        if (actual.length !== archiveRow.length) return 'UNCERTAIN';
        for (var ci = 0; ci < archiveRow.length; ci++) {
          if (!areValuesEquivalent_(actual[ci], archiveRow[ci])) return 'UNCERTAIN';
        }
        archiveSheet.deleteRow(deletionArchiveExpectedRow);
        SpreadsheetApp.flush();
        // A thrown read/flush means cleanup is not confirmed.
        if (findExactRowsInColumn_(archiveSheet, archIdCol, cneId, 2).length !== 0) return 'UNCERTAIN';
        return 'REMOVED';
      } catch (cleanupError) {
        console.error('Archive attempt-specific cleanup unverified: ' + cleanupError);
        return 'UNCERTAIN';
      }
    }

    // 8. Append to archive and reconcile if append or flush throws
    try {
      archiveSheet.appendRow(archiveRow);
      SpreadsheetApp.flush();
    } catch (appendErr) {
      var insp1 = inspectStorageStateSafely_(cneSheet, cneColMap, archiveSheet, archIdCol, qrSheet, qrCneCol, qrStatusCol, cneId);
      if (insp1.schedState === 'PRESENT') {
        var appendCleanup = cleanupThisDeletionArchiveRow_();
        if (appendCleanup === 'UNCERTAIN') {
          return { success: false, errorCode: 'DELETE_COMPLETION_UNCERTAIN',
            message: 'Archive append failed; this attempt\'s archive row could not be safely reconciled. Manual review required.', cneId: cneId };
        }
        safeLogAuditAction_('DELETE_CNE_FAILED', session.employeeId, 'Failed to append to archive: ' + appendErr.message, 'FAILED');
        return {
          success: false,
          errorCode: 'ARCHIVE_WRITE_FAILED',
          message: 'Failed to write CNE record to Deleted Archive: ' + appendErr.message
        };
      } else {
        safeLogAuditAction_('DELETE_CNE_UNCERTAIN', session.employeeId, 'Archive append failed and schedule state is ' + insp1.schedState + ': ' + appendErr.message, 'WARNING');
        return {
          success: false,
          errorCode: 'DELETE_COMPLETION_UNCERTAIN',
          message: 'Archive append error occurred and active schedule row cannot be verified. Manual review required: ' + appendErr.message,
          cneId: cneId
        };
      }
    }

    var verifiedArchRow = -1;
    try {
      verifiedArchRow = findExactRowInColumn_(archiveSheet, archIdCol, cneId, 2);
    } catch (findArchErr) {
      var insp2a = inspectStorageStateSafely_(cneSheet, cneColMap, archiveSheet, archIdCol, qrSheet, qrCneCol, qrStatusCol, cneId);
      if (insp2a.schedState === 'PRESENT') {
        // The append may have committed even though the first lookup failed.
        // Reconcile only THIS attempt's archive row; never leave an orphaned
        // record while claiming the active CNE was safely preserved.
        var lookupCleanup = cleanupThisDeletionArchiveRow_();
        if (lookupCleanup === 'UNCERTAIN') {
          safeLogAuditAction_('DELETE_CNE_UNCERTAIN', session.employeeId,
            'Archive lookup failed and attempt-specific cleanup is unverified for ' + cneId + ': ' + findArchErr.message, 'WARNING');
          return {
            success: false,
            errorCode: 'DELETE_COMPLETION_UNCERTAIN',
            message: 'Archive verification lookup failed and the appended archive row could not be safely reconciled. Active CNE remains; manual review required.',
            cneId: cneId
          };
        }
        safeLogAuditAction_('DELETE_CNE_FAILED', session.employeeId, 'Archive verification lookup failed; attempt-specific archive cleanup confirmed: ' + findArchErr.message, 'FAILED');
        return {
          success: false,
          errorCode: 'ARCHIVE_VERIFICATION_FAILED',
          message: 'Failed to verify archive entry; attempt-specific cleanup confirmed: ' + findArchErr.message
        };
      } else {
        return {
          success: false,
          errorCode: 'DELETE_COMPLETION_UNCERTAIN',
          message: 'Archive lookup failed and active schedule state could not be confirmed: ' + findArchErr.message,
          cneId: cneId
        };
      }
    }

    if (verifiedArchRow >= 2 && verifiedArchRow !== deletionArchiveExpectedRow) {
      return { success: false, errorCode: 'DELETE_COMPLETION_UNCERTAIN',
        message: 'Archive record is not at the current deletion attempt\'s append position. Manual review required.', cneId: cneId };
    }

    if (verifiedArchRow < 2) {
      return {
        success: false,
        errorCode: 'ARCHIVE_WRITE_FAILED',
        message: 'Failed to write CNE record to Deleted Archive.'
      };
    }

    // Validate EVERY original schedule column against archived value
    var readArchRowValues;
    try {
      readArchRowValues = archiveSheet.getRange(verifiedArchRow, 1, 1, archiveHeaders.length).getValues()[0];
    } catch (readArchErr) {
      var insp2b = inspectStorageStateSafely_(cneSheet, cneColMap, archiveSheet, archIdCol, qrSheet, qrCneCol, qrStatusCol, cneId);
      if (insp2b.schedState === 'PRESENT') {
        var readCleanup = cleanupThisDeletionArchiveRow_();
        if (readCleanup === 'UNCERTAIN') {
          return { success: false, errorCode: 'DELETE_COMPLETION_UNCERTAIN',
            message: 'Archive readback failed and attempt-specific cleanup could not be verified.', cneId: cneId };
        }
        safeLogAuditAction_('DELETE_CNE_FAILED', session.employeeId, 'Could not read back archived row for verification: ' + readArchErr.message, 'FAILED');
        return {
          success: false,
          errorCode: 'ARCHIVE_VERIFICATION_FAILED',
          message: 'Could not read back archived row for verification: ' + readArchErr.message
        };
      } else {
        return {
          success: false,
          errorCode: 'DELETE_COMPLETION_UNCERTAIN',
          message: 'Could not read back archived row and active schedule state is uncertain: ' + readArchErr.message,
          cneId: cneId
        };
      }
    }

    var verificationFailed = false;
    var failDetail = '';

    // Verify CNE ID
    if (String(readArchRowValues[archIdCol] || '').trim().toUpperCase() !== cneId.toUpperCase()) {
      verificationFailed = true;
      failDetail = 'CNE ID mismatch in archive';
    }

    // Verify EVERY original schedule column
    if (!verificationFailed) {
      for (var colI = 0; colI < cneHeaders.length; colI++) {
        var origH = String(cneHeaders[colI] || '').trim();
        if (!origH) continue;
        var normH = normalizeHeaderKey_(origH);
        var targetArchCol = archColMap[normH];
        if (targetArchCol === undefined) {
          verificationFailed = true;
          failDetail = 'Archive column missing for ' + origH;
          break;
        }
        var origVal = originalRowValues[colI];
        var archVal = readArchRowValues[targetArchCol];
        if (!areValuesEquivalent_(origVal, archVal)) {
          verificationFailed = true;
          failDetail = 'Column value mismatch for "' + origH + '" (expected: ' + origVal + ', got: ' + archVal + ')';
          break;
        }
      }
    }

    // Verify metadata columns
    if (!verificationFailed) {
      var delAtIdx = archColMap['deletedat'];
      var delByIdx = archColMap['deletedby'];
      var delRsnIdx = archColMap['deletereason'];
      if (delAtIdx !== undefined && String(readArchRowValues[delAtIdx] || '').trim() !== deletedAtTimestamp) {
        verificationFailed = true;
        failDetail = 'Deleted At timestamp mismatch';
      }
      if (delByIdx !== undefined && String(readArchRowValues[delByIdx] || '').trim().toUpperCase() !== session.employeeId.toUpperCase()) {
        verificationFailed = true;
        failDetail = 'Deleted By mismatch';
      }
      if (delRsnIdx !== undefined && String(readArchRowValues[delRsnIdx] || '').trim() !== reason) {
        verificationFailed = true;
        failDetail = 'Delete Reason mismatch';
      }
    }

    if (verificationFailed) {
      var insp2c = inspectStorageStateSafely_(cneSheet, cneColMap, archiveSheet, archIdCol, qrSheet, qrCneCol, qrStatusCol, cneId);
      if (insp2c.schedState === 'PRESENT') {
        var mismatchCleanup = cleanupThisDeletionArchiveRow_();
        if (mismatchCleanup === 'UNCERTAIN') {
          return { success: false, errorCode: 'DELETE_COMPLETION_UNCERTAIN',
            message: 'Archive verification failed and attempt-specific cleanup could not be verified.', cneId: cneId };
        }
        safeLogAuditAction_('DELETE_CNE_FAILED', session.employeeId, 'Archive verification failed (' + failDetail + ')', 'FAILED');
        return {
          success: false,
          errorCode: 'ARCHIVE_VERIFICATION_FAILED',
          message: 'Archived record verification failed (' + failDetail + '). Active CNE was preserved.'
        };
      } else {
        return {
          success: false,
          errorCode: 'DELETE_COMPLETION_UNCERTAIN',
          message: 'Archived record verification failed and active schedule row cannot be verified: ' + failDetail,
          cneId: cneId
        };
      }
    }

    // 9. Deactivate QR tokens, verify deactivation, and remove schedule row with state-aware compensation
    try {
      deactivateQRTokensForCNE(cneId, qrColMap);

      // Verify QR deactivation using the same validated column indexes
      if (qrSheet && qrSheet.getLastRow() > 1) {
        var verifyQrRows = findExactRowsInColumn_(qrSheet, qrCneCol, cneId, 2);
        for (var vi = 0; vi < verifyQrRows.length; vi++) {
          var postStatus = String(qrSheet.getRange(verifyQrRows[vi], qrStatusCol + 1).getValue() || '').trim().toUpperCase();
          if (postStatus === 'ACTIVE') {
            throw new Error('QR token could not be deactivated.');
          }
        }
      }

      var freshRowIndex = findExactRowInColumn_(cneSheet, cneRequireMappedColumn_(cneColMap,'CNE_ID','CNE_Schedule'), cneId, 2);
      if (freshRowIndex >= 2) {
        cneSheet.deleteRow(freshRowIndex);
        SpreadsheetApp.flush();

        // Do not equate a successful deleteRow()/flush() return with a
        // committed deletion. Read the authoritative schedule again under
        // the ScriptLock and require the target ID to be completely absent.
        // An exception or a residual row enters state-aware compensation below.
        var scheduleIdColumn = cneColMap['cneid'];
        if (scheduleIdColumn === undefined) throw new Error('CNE Schedule is missing required CNE ID header. Run Verify Sheets.');
        if (scheduleIdColumn === undefined || scheduleIdColumn < 0) {
          throw new Error('CNE Schedule ID column is unavailable for final deletion verification.');
        }
        var remainingScheduleRows = findExactRowsInColumn_(cneSheet, scheduleIdColumn, cneId, 2);
        if (remainingScheduleRows.length !== 0) {
          throw new Error('CNE Schedule still contains the target CNE after deletion.');
        }
      } else {
        throw new Error('CNE Schedule row was not found for deletion.');
      }
    } catch (deleteError) {
      var recoveryState = inspectStorageStateSafely_(cneSheet, cneColMap, archiveSheet, archIdCol, qrSheet, qrCneCol, qrStatusCol, cneId);

      if (recoveryState.schedState === 'PRESENT') {
        // Original CNE row still exists in CNE Schedule: safely compensate
        var mutationCleanup = cleanupThisDeletionArchiveRow_();
        if (mutationCleanup !== 'REMOVED') {
          safeLogAuditAction_('DELETE_CNE_UNCERTAIN', session.employeeId,
            'Archive cleanup unverified for CNE ' + cneId + ' after mutation error: ' + deleteError.message, 'WARNING');
          return { success: false, errorCode: 'DELETE_COMPLETION_UNCERTAIN',
            message: 'Schedule remains active, but deletion rollback could not confirm removal of this attempt\'s archive row. QR tokens were not reactivated automatically. Manual review required.', cneId: cneId };
        }

        // Restore QR token statuses ONLY if active schedule row still exists
        if (qrSheet && activeQrRowsToRestore.length > 0) {
          try {
            for (var r = 0; r < activeQrRowsToRestore.length; r++) {
              qrSheet.getRange(activeQrRowsToRestore[r].row, activeQrRowsToRestore[r].col).setValue('ACTIVE');
            }
            SpreadsheetApp.flush();
          } catch (qrRestoreErr) {
            console.error('Failed to restore QR token status: ' + qrRestoreErr);
          }
        }

        safeLogAuditAction_('DELETE_CNE_FAILED', session.employeeId, 'Failed to delete CNE: ' + cneId + '. Error: ' + deleteError.message, 'FAILED');
        return {
          success: false,
          errorCode: 'DELETE_MUTATION_FAILED',
          message: 'Failed to delete CNE from active schedule. Operation was safely rolled back: ' + deleteError.message
        };
      } else if (recoveryState.schedState === 'ABSENT') {
        // Schedule row has already been removed from CNE Schedule!
        // DO NOT delete the archive record! DO NOT restore QR tokens!
        safeLogAuditAction_('DELETE_CNE_PARTIAL', session.employeeId, 'CNE ' + cneId + ' schedule row removed but error occurred during post-deletion steps: ' + deleteError.message, 'WARNING');
        try {
          var cache = CacheService.getScriptCache();
          if (cache) {
            cache.remove('cne_schedule_snapshot');
            cache.remove('cne_schedule_all');
            cache.remove('active_cne_records');
            cache.remove('cne_record_' + cneId);
            cache.remove('dept_cne_outcome_report');
            cache.remove('home_schedule_snapshot');
          }
        } catch (ce) {}

        return {
          success: false,
          errorCode: 'DELETE_COMPLETION_UNCERTAIN',
          message: 'CNE was removed from active schedule and archived, but an error occurred during post-deletion finalization: ' + deleteError.message,
          cneId: cneId
        };
      } else {
        // Schedule state is UNKNOWN: do not perform destructive rollback or restore QR
        safeLogAuditAction_('DELETE_CNE_UNCERTAIN', session.employeeId, 'CNE ' + cneId + ' state could not be verified after failure: ' + deleteError.message, 'WARNING');
        return {
          success: false,
          errorCode: 'DELETE_COMPLETION_UNCERTAIN',
          message: 'Storage state could not be conclusively verified during recovery (' + deleteError.message + '). All existing records and archives were preserved for administrative review.',
          cneId: cneId
        };
      }
    }

    // 10. Invalidate server-side caches
    try {
      var cache = CacheService.getScriptCache();
      if (cache) {
        cache.remove('cne_schedule_snapshot');
        cache.remove('cne_schedule_all');
        cache.remove('active_cne_records');
        cache.remove('cne_record_' + cneId);
        cache.remove('dept_cne_outcome_report');
        cache.remove('home_schedule_snapshot');
      }
    } catch (ce) {
      console.warn('Cache removal failed: ' + ce);
    }

        // 11. Authoritative audit logging (guarded: failure does not roll back committed deletion)
    try {
      logAuditAction('DELETE_CNE', session.employeeId, 'Deleted and archived CNE: ' + cneId + ' (' + liveRecord.topic + '). Reason: ' + reason, 'SUCCESS');
    } catch (auditErr) {
      console.error('Primary audit log failed after committed deletion: ' + auditErr);
      try {
        logAuditAction('DELETE_CNE_AUDIT_WARNING', session.employeeId, 'CNE deletion committed for ' + cneId + ' but primary audit logging failed: ' + auditErr.message, 'WARNING');
      } catch (fallbackAuditErr) {}
    }

    return {
      success: true,
      message: 'CNE deleted from active schedule and archived successfully.',
      cneId: cneId
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * ============================================================================
 * CNE EXPRESSION OF INTEREST — PHASE 1 BACKEND IMPLEMENTATION
 * ============================================================================
 */

/**
 * Existing-sheet accessor for Interest_Registrations.
 * Fails closed until Admin Verify Sheets has initialized the canonical schema.
 */
function getInterestRegistrationsSheet() {
  var sheet=getSpreadsheet('CNE').getSheetByName('Interest_Registrations');
  if(!sheet) throw new Error('MISSING_SHEET: Interest_Registrations. Run Admin Verify Sheets first.');
  // The registration handlers call validateInterestSheetSchema_ and return
  // INTEREST_SHEET_INVALID with a precise missing/duplicate-header message.
  return sheet;
}

/**
 * Validates mandatory headers for CNE Interest Registrations tab.
 * Rejects missing, blank, duplicate or conflicting normalized headers.
 * Resolves exact dynamic column positions to support rearranged columns.
 */
function validateInterestSheetSchema_(sheet) {
  if (!sheet) {
    return {
      isValid: false,
      errorCode: 'INTEREST_SHEET_INVALID',
      message: 'CNE Interest Registrations sheet is missing or unavailable.'
    };
  }

  var lastCol = sheet.getLastColumn();
  var lastRow = sheet.getLastRow();
  if (lastCol < 1 || lastRow < 1) {
    return {
      isValid: false,
      errorCode: 'INTEREST_SHEET_INVALID',
      message: 'CNE Interest Registrations sheet has no header row.'
    };
  }

  var rawHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var colMap = {};
  var seenKeys = {};

  for (var c = 0; c < rawHeaders.length; c++) {
    var raw = String(rawHeaders[c] || '').trim();
    if (!raw) {
      return {
        isValid: false,
        errorCode: 'INTEREST_SHEET_INVALID',
        message: 'CNE Interest Registrations sheet contains a blank column header at position ' + (c + 1) + '.'
      };
    }
    var normKey = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (seenKeys[normKey] !== undefined) {
      return {
        isValid: false,
        errorCode: 'INTEREST_SHEET_INVALID',
        message: 'CNE Interest Registrations sheet contains duplicate header "' + raw + '" at column ' + (c + 1) + '.'
      };
    }
    seenKeys[normKey] = c;
    colMap[normKey] = c;
  }

  var required = [
    { key: 'cneid', name: 'CNE_ID' },
    { key: 'employeeid', name: 'Employee_ID' },
    { key: 'employeename', name: 'Employee_Name' },
    { key: 'designation', name: 'Designation' },
    { key: 'intereststatus', name: 'Interest_Status' },
    { key: 'interestedat', name: 'Interested_At' },
    { key: 'updatedat', name: 'Updated_At' }
  ];

  var missing = [];
  var resolvedCols = {};
  for (var i = 0; i < required.length; i++) {
    var req = required[i];
    var colIdx = colMap[req.key];
    if (colIdx === undefined) {
      missing.push(req.name);
    } else {
      resolvedCols[req.key] = colIdx;
    }
  }

  if (missing.length > 0) {
    return {
      isValid: false,
      errorCode: 'INTEREST_SHEET_INVALID',
      message: 'CNE Interest Registrations sheet is missing mandatory header(s): ' + missing.join(', ') + '.'
    };
  }

  return {
    isValid: true,
    colMap: resolvedCols,
    totalCols: lastCol
  };
}

/**
 * Strict calendar date validator.
 * Validates 4-digit year, 1-indexed month (1-12), and day (1-31) accounting for
 * the exact number of days in each month and leap years.
 * Rejects roll-overs, day 00, month 00, month 13, April 31, Feb 29 (non-leap), etc.
 */
function isValidCalendarDate_(year, month, day) {
  if (isNaN(year) || isNaN(month) || isNaN(day)) return false;
  if (year < 1970 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;

  var daysInMonth;
  if (month === 2) {
    var isLeap = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
    daysInMonth = isLeap ? 29 : 28;
  } else if (month === 4 || month === 6 || month === 9 || month === 11) {
    daysInMonth = 30;
  } else {
    daysInMonth = 31;
  }

  if (day > daysInMonth) return false;

  // Strict JS Date comparison to ensure no normalization / rollover occurred
  var utcCheck = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    utcCheck.getUTCFullYear() !== year ||
    utcCheck.getUTCMonth() !== month - 1 ||
    utcCheck.getUTCDate() !== day
  ) {
    return false;
  }

  return true;
}

/**
 * Strict time validator.
 * Validates 24-hour ("14:00", "09:30:15", "08:30:00Z", "14:00:00+05:30", "03:30:00-05:00", "08:30:00.500Z")
 * and 12-hour AM/PM ("02:30 PM", "9:00 am") formats.
 * Rejects malformed strings ("bogus", "abc"), hour overflows ("24:00", "25:00", "99:99"),
 * minute overflows ("10:60", "14:60:00Z"), invalid AM/PM combinations ("13:00 PM", "0:00 AM"),
 * and invalid timezone offsets ("+25:00", "-25:00", "+05:60").
 * Returns { hour, min, sec, millis, hasExplicitOffset, offsetMinutesTotal } or null if invalid.
 */
function parseStrictTime_(timeVal) {
  if (timeVal === null || timeVal === undefined) return null;

  if (timeVal instanceof Date) {
    if (isNaN(timeVal.getTime())) return null;
    if (typeof Utilities !== 'undefined' && Utilities.formatDate) {
      try {
        var formattedTime = Utilities.formatDate(timeVal, 'Asia/Kolkata', 'HH:mm:ss');
        return parseStrictTime_(formattedTime);
      } catch (e) {}
    }
    var th = timeVal.getHours();
    var tm = timeVal.getMinutes();
    var ts = timeVal.getSeconds();
    var tms = timeVal.getMilliseconds();
    if (th >= 0 && th <= 23 && tm >= 0 && tm <= 59 && ts >= 0 && ts <= 59) {
      return { hour: th, min: tm, sec: ts, millis: tms, hasExplicitOffset: false, offsetMinutesTotal: 0 };
    }
    return null;
  }

  var s = String(timeVal).trim();
  if (!s) return null;

  // 12-hour AM/PM format: e.g. "02:30 PM", "2:30pm", "12:00 AM", "09:15:30 am"
  var ampmMatch = s.match(/^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?\s*([ap]m)$/i);
  if (ampmMatch) {
    var h12 = parseInt(ampmMatch[1], 10);
    var mn12 = parseInt(ampmMatch[2], 10);
    var sc12 = ampmMatch[3] !== undefined ? parseInt(ampmMatch[3], 10) : 0;
    var ap = ampmMatch[4].toLowerCase();
    if (h12 < 1 || h12 > 12) return null;
    var h24 = h12;
    if (ap === 'pm') {
      h24 = (h12 === 12) ? 12 : h12 + 12;
    } else {
      h24 = (h12 === 12) ? 0 : h12;
    }
    return { hour: h24, min: mn12, sec: sc12, millis: 0, hasExplicitOffset: false, offsetMinutesTotal: 0 };
  }

  // 24-hour format with optional seconds, fractional seconds, and ISO 8601 timezone offset (Z, +HH:MM, -HH:MM):
  // e.g. "14:00", "09:30", "14:00:00", "08:30:00Z", "14:00:00+05:30", "03:30:00-05:00", "08:30:00.500Z", "14:00:00.123+05:30"
  // Rejects 24:00, 25:00, 99:99, 10:60, +25:00, -25:00, +05:60, +14:60, 14:60:00Z, bogus strings
  var h24Match = s.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d+))?)?(?:\s*(?:([Zz])|([+-])(\d{1,2}):?(\d{2})))?$/);
  if (h24Match) {
    var h = parseInt(h24Match[1], 10);
    var m = parseInt(h24Match[2], 10);
    var sec = h24Match[3] !== undefined ? parseInt(h24Match[3], 10) : 0;
    if (h < 0 || h > 23) return null;
    if (m < 0 || m > 59) return null;
    if (sec < 0 || sec > 59) return null;

    var millis = 0;
    if (h24Match[4] !== undefined) {
      var fractionStr = h24Match[4];
      if (!/^\d+$/.test(fractionStr)) return null;
      millis = Math.floor(parseFloat('0.' + fractionStr) * 1000);
      if (isNaN(millis) || millis < 0 || millis > 999) return null;
    }

    var hasExplicitOffset = false;
    var offsetMinutesTotal = 0;

    if (h24Match[5]) {
      // 'Z' or 'z' (UTC)
      hasExplicitOffset = true;
      offsetMinutesTotal = 0;
    } else if (h24Match[6]) {
      // [+-]HH:MM or [+-]HHMM
      var sign = h24Match[6] === '-' ? -1 : 1;
      var offH = parseInt(h24Match[7], 10);
      var offM = parseInt(h24Match[8], 10);
      // Validate timezone offset hours and minutes against supported ISO 8601 range (00-23 hours, 00-59 minutes)
      // Rejects +25:00, -25:00, +05:60, +14:60, etc.
      if (isNaN(offH) || isNaN(offM) || offH < 0 || offH > 23 || offM < 0 || offM > 59) {
        return null;
      }
      hasExplicitOffset = true;
      offsetMinutesTotal = sign * (offH * 60 + offM);
    }

    return {
      hour: h,
      min: m,
      sec: sec,
      millis: millis,
      hasExplicitOffset: hasExplicitOffset,
      offsetMinutesTotal: offsetMinutesTotal
    };
  }

  return null;
}

/**
 * Parse CNE start date and time into UTC epoch milliseconds.
 * Strictly validates calendar dates (leap years, month days, no silent rollover)
 * and time components (00-23 hours, 00-59 minutes, rejects bogus time strings).
 * Fully supports ISO 8601 explicit timezone offsets (Z, +HH:MM, -HH:MM, fractional seconds).
 * For timestamps without an explicit timezone offset, authoritatively uses Asia/Kolkata (+05:30).
 * Supports combined date/time strings, separate date + time fields, and Date objects.
 * Rejects unparseable, malformed, or contradictory dates/times by returning NaN.
 */
function parseCneStartTimestamp_(dateVal, timeVal) {
  if (!dateVal) return NaN;

  if (typeof dateVal === 'object' && !(dateVal instanceof Date)) {
    var rec = dateVal;
    dateVal = rec.fromDate || rec.date;
    timeVal = (timeVal !== undefined && timeVal !== null && String(timeVal).trim() !== '')
      ? timeVal
      : (rec.fromTime || rec.startTime || rec.time);
    if (!dateVal) return NaN;
  }

  if (dateVal instanceof Date) {
    if (isNaN(dateVal.getTime())) return NaN;
    if (typeof Utilities !== 'undefined' && Utilities.formatDate) {
      try {
        var formatted = Utilities.formatDate(dateVal, 'Asia/Kolkata', "yyyy-MM-dd'T'HH:mm:ss");
        return parseCneStartTimestamp_(formatted, timeVal);
      } catch (e) {}
    }
    try {
      var dtf = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      });
      var parts = dtf.formatToParts(dateVal);
      var p = {};
      for (var i = 0; i < parts.length; i++) {
        p[parts[i].type] = parts[i].value;
      }
      var iso = p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute + ':' + p.second;
      return parseCneStartTimestamp_(iso, timeVal);
    } catch (e2) {
      var y = dateVal.getFullYear();
      var m = String(dateVal.getMonth() + 1);
      var d = String(dateVal.getDate());
      var hr = String(dateVal.getHours());
      var mn = String(dateVal.getMinutes());
      var sc = String(dateVal.getSeconds());
      var iso2 = y + '-' + (m.length === 1 ? '0' + m : m) + '-' + (d.length === 1 ? '0' + d : d) + 'T' +
                 (hr.length === 1 ? '0' + hr : hr) + ':' + (mn.length === 1 ? '0' + mn : mn) + ':' + (sc.length === 1 ? '0' + sc : sc);
      return parseCneStartTimestamp_(iso2, timeVal);
    }
  }

  var s = String(dateVal).trim();
  if (!s) return NaN;

  var year = NaN, month = NaN, day = NaN;
  var embeddedTimeStr = null;

  // 1. ISO format: YYYY-MM-DD or YYYY/MM/DD with optional time
  var isoMatch = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[T\s](.+))?$/);
  if (isoMatch) {
    year = parseInt(isoMatch[1], 10);
    month = parseInt(isoMatch[2], 10);
    day = parseInt(isoMatch[3], 10);
    embeddedTimeStr = isoMatch[4] || null;
  } else {
    // 2. DD-MMM-YYYY format: e.g. 15-Oct-2026, 15 Oct 2026, 15/Oct/2026 with optional time
    var dmmmMatch = s.match(/^(\d{1,2})[-\s\/]([A-Za-z]{3})[-\s\/](\d{4})(?:[T\s](.+))?$/);
    if (dmmmMatch) {
      var monthMap = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
      var mKey = dmmmMatch[2].toLowerCase();
      if (!monthMap[mKey]) return NaN;
      day = parseInt(dmmmMatch[1], 10);
      month = monthMap[mKey];
      year = parseInt(dmmmMatch[3], 10);
      embeddedTimeStr = dmmmMatch[4] || null;
    } else {
      // 3. DD-MM-YYYY format: e.g. 15-10-2026, 15/10/2026, 15.10.2026 with optional time
      var dmyMatch = s.match(/^(\d{1,2})[-\/\.]([0-9]{1,2})[-\/\.](\d{4})(?:[T\s](.+))?$/);
      if (dmyMatch) {
        day = parseInt(dmyMatch[1], 10);
        month = parseInt(dmyMatch[2], 10);
        year = parseInt(dmyMatch[3], 10);
        embeddedTimeStr = dmyMatch[4] || null;
      } else {
        return NaN;
      }
    }
  }

  // Strict calendar date validation (leap year, days per month, range)
  if (!isValidCalendarDate_(year, month, day)) {
    return NaN;
  }

  // Parse time components
  var hour = 0, min = 0, sec = 0, millis = 0;
  var hasExplicitOffset = false;
  var offsetMinutesTotal = 0;

  var parsedEmbedded = null;
  if (embeddedTimeStr !== null) {
    parsedEmbedded = parseStrictTime_(embeddedTimeStr);
    if (!parsedEmbedded) return NaN;
  }

  var parsedExplicit = null;
  if (timeVal !== undefined && timeVal !== null && String(timeVal).trim() !== '') {
    parsedExplicit = parseStrictTime_(timeVal);
    if (!parsedExplicit) return NaN;
  }

  if (parsedEmbedded && parsedExplicit) {
    if (parsedEmbedded.hasExplicitOffset) {
      // If a combined ISO date/time includes an explicit timezone, its embedded time
      // and offset must define the instant. Do not silently override it with a separate time field.
      // If contradictory date/time fields are supplied, reject the input with NaN.
      if (
        parsedExplicit.hour !== parsedEmbedded.hour ||
        parsedExplicit.min !== parsedEmbedded.min ||
        (parsedExplicit.sec !== undefined && parsedEmbedded.sec !== undefined && parsedExplicit.sec !== parsedEmbedded.sec)
      ) {
        return NaN;
      }
      hour = parsedEmbedded.hour;
      min = parsedEmbedded.min;
      sec = parsedEmbedded.sec;
      millis = parsedEmbedded.millis;
      hasExplicitOffset = true;
      offsetMinutesTotal = parsedEmbedded.offsetMinutesTotal;
    } else {
      // Embedded time had no explicit offset; explicit separate timeVal takes precedence
      hour = parsedExplicit.hour;
      min = parsedExplicit.min;
      sec = parsedExplicit.sec;
      millis = parsedExplicit.millis;
      hasExplicitOffset = parsedExplicit.hasExplicitOffset;
      offsetMinutesTotal = parsedExplicit.offsetMinutesTotal;
    }
  } else if (parsedEmbedded) {
    hour = parsedEmbedded.hour;
    min = parsedEmbedded.min;
    sec = parsedEmbedded.sec;
    millis = parsedEmbedded.millis;
    hasExplicitOffset = parsedEmbedded.hasExplicitOffset;
    offsetMinutesTotal = parsedEmbedded.offsetMinutesTotal;
  } else if (parsedExplicit) {
    hour = parsedExplicit.hour;
    min = parsedExplicit.min;
    sec = parsedExplicit.sec;
    millis = parsedExplicit.millis;
    hasExplicitOffset = parsedExplicit.hasExplicitOffset;
    offsetMinutesTotal = parsedExplicit.offsetMinutesTotal;
  }

  // If no explicit timezone offset was supplied in the timestamp, authoritatively use Asia/Kolkata (+05:30)
  if (!hasExplicitOffset) {
    offsetMinutesTotal = 5 * 60 + 30; // 330 minutes
  }

  // Strict time range check & prevent Date roll-over
  var utcCheck = new Date(Date.UTC(year, month - 1, day, hour, min, sec, millis));
  if (
    utcCheck.getUTCFullYear() !== year ||
    utcCheck.getUTCMonth() !== month - 1 ||
    utcCheck.getUTCDate() !== day ||
    utcCheck.getUTCHours() !== hour ||
    utcCheck.getUTCMinutes() !== min ||
    utcCheck.getUTCSeconds() !== sec ||
    utcCheck.getUTCMilliseconds() !== millis
  ) {
    return NaN;
  }

  // Calculate the absolute epoch milliseconds: UTC = local instant - timezone offset
  return utcCheck.getTime() - (offsetMinutesTotal * 60 * 1000);
}

/**
 * Resolves combined start timestamp for a CNE Schedule record.
 */
function getCneStartTimestamp_(cneRecord) {
  if (!cneRecord) return NaN;
  var dateStr = cneRecord.fromDate || cneRecord.date || '';
  var timeStr = cneRecord.fromTime || cneRecord.startTime || cneRecord.time || '';
  return parseCneStartTimestamp_(dateStr, timeStr);
}

/**
 * Register employee interest in an upcoming Scheduled CNE.
 * Protected by ScriptLock and authoritative session revalidation.
 * Identity is derived strictly from the authenticated session and roster.
 */
function handleRegisterCneInterest(params, session) {
  var cneId = sanitizeCellInput(params ? params.cneId : '');
  if (!cneId) {
    return { success: false, errorCode: 'INVALID_REQUEST', message: 'CNE ID is required.' };
  }

  if (!session || !session.employeeId) {
    return { success: false, errorCode: 'UNAUTHORIZED', message: 'Authentication required. Please sign in.' };
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (lockErr) {
    return {
      success: false,
      errorCode: 'SERVER_BUSY',
      message: 'Server is busy processing another request. Please retry in a moment.'
    };
  }

  try {
    // 1. Authoritative session & eligibility revalidation inside lock
    var sessionRefresh = refreshMutationSession(session);
    if (!sessionRefresh.success) {
      return sessionRefresh;
    }
    var activeSession = sessionRefresh.session;
    var empId = normalizeEmpId(activeSession.employeeId);
    if (!empId) {
      return { success: false, errorCode: 'UNAUTHORIZED', message: 'Valid employee identity could not be verified from session.' };
    }

    // 2. Re-read authoritative CNE Schedule record fresh from sheet
    var record = getCNEScheduleRecord(cneId);
    if (!record) {
      return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found or has been deleted.' };
    }

    // 3. Verify status is Scheduled
    var cneStatus = String(record.status || '').trim().toLowerCase();
    if (cneStatus !== 'scheduled') {
      return { success: false, errorCode: 'REGISTRATION_CLOSED', message: 'Interest registration is closed because this CNE is ' + record.status + '.' };
    }

    // 4. Verify start date/time is valid and strictly in future
    var startMs = getCneStartTimestamp_(record);
    if (isNaN(startMs)) {
      return {
        success: false,
        errorCode: 'REGISTRATION_CLOSED',
        message: 'Interest registration cannot be completed because the CNE schedule date is missing or invalid.'
      };
    }
    if (Date.now() >= startMs) {
      return {
        success: false,
        errorCode: 'REGISTRATION_CLOSED',
        message: 'Interest registration is closed because this CNE has already started.'
      };
    }

    // 5. Authoritatively derive employee details (server-derived ONLY)
    var officer = null;
    try {
      officer = findOfficerByIdFresh_(empId);
    } catch (oe) {}

    var empName = (officer && officer.name) ? officer.name : (activeSession.name || '');
    var designation = officer ? String(officer.designation || '').trim() : ''; 

    // Interest records intentionally do not contain Department/Area.
    // Only the authenticated employee's identity and designation are saved.

    // Access and strictly validate the seven required interest sheet headers.
    var sheet = getInterestRegistrationsSheet();
    var schema = validateInterestSheetSchema_(sheet);
    if (!schema.isValid) {
      return {
        success: false,
        errorCode: schema.errorCode,
        message: schema.message
      };
    }

    var colMap = schema.colMap;
    var cneCol = colMap['cneid'];
    var empCol = colMap['employeeid'];
    var nameCol = colMap['employeename'];
    var desigCol = colMap['designation'];
    var statusCol = colMap['intereststatus'];
    var intAtCol = colMap['interestedat'];
    var updAtCol = colMap['updatedat'];

    var nowTimestamp = (typeof Utilities !== 'undefined' && Utilities.formatDate)
      ? Utilities.formatDate(new Date(), 'Asia/Kolkata', "yyyy-MM-dd'T'HH:mm:ssXXX")
      : new Date().toISOString();

    var existingRowIndex = -1;
    var currentStatus = '';

    var lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      var width = Math.max(schema.totalCols, 7);
      var data = sheet.getRange(2, 1, lastRow - 1, width).getValues();
      for (var r = 0; r < data.length; r++) {
        var rowCneId = String(data[r][cneCol] || '').trim().toUpperCase();
        var rowEmpId = normalizeEmpId(data[r][empCol]);
        if (rowCneId === cneId.toUpperCase() && rowEmpId === empId) {
          existingRowIndex = r + 2;
          currentStatus = String(data[r][statusCol] || '').trim().toUpperCase();
          break;
        }
      }
    }

    if (existingRowIndex > 1) {
      if (currentStatus === 'INTERESTED') {
        return {
          success: true,
          message: 'Your interest in this CNE has been recorded successfully.',
          data: {
            cneId: cneId,
            employeeId: empId,
            status: 'INTERESTED',
            alreadyRegistered: true
          }
        };
      }
      // Re-registering after withdrawal: update existing row
      var changes={};changes[statusCol]='INTERESTED';changes[updAtCol]=nowTimestamp;
      if(empName)changes[nameCol]=empName;if(designation&&!String(data[existingRowIndex-2][desigCol]||'').trim())changes[desigCol]=sanitizeCellInput(designation);
      cneWriteAdjacentFields_(sheet,existingRowIndex,changes);
      SpreadsheetApp.flush();
    } else {
      // New registration: respect dynamic column mapping (support rearranged columns)
      var maxCols = Math.max(schema.totalCols, 7);
      var newRow = [];
      for (var c = 0; c < maxCols; c++) newRow.push('');
      newRow[cneCol] = cneId;
      newRow[empCol] = empId;
      newRow[nameCol] = empName;
      newRow[desigCol] = sanitizeCellInput(designation);
      newRow[statusCol] = 'INTERESTED';
      newRow[intAtCol] = nowTimestamp;
      newRow[updAtCol] = nowTimestamp;
      sheet.appendRow(newRow);
      SpreadsheetApp.flush();
    }

    return {
      success: true,
      message: 'Your interest in this CNE has been recorded successfully.',
      data: {
        cneId: cneId,
        employeeId: empId,
        status: 'INTERESTED'
      }
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Withdraw employee interest from an upcoming Scheduled CNE.
 * Withdrawal is permitted only before the CNE starts and while Scheduled.
 */
function handleWithdrawCneInterest(params, session) {
  var cneId = sanitizeCellInput(params ? params.cneId : '');
  if (!cneId) {
    return { success: false, errorCode: 'INVALID_REQUEST', message: 'CNE ID is required.' };
  }

  if (!session || !session.employeeId) {
    return { success: false, errorCode: 'UNAUTHORIZED', message: 'Authentication required. Please sign in.' };
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (lockErr) {
    return {
      success: false,
      errorCode: 'SERVER_BUSY',
      message: 'Server is busy processing another request. Please retry in a moment.'
    };
  }

  try {
    // 1. Authoritative session revalidation
    var sessionRefresh = refreshMutationSession(session);
    if (!sessionRefresh.success) {
      return sessionRefresh;
    }
    var activeSession = sessionRefresh.session;
    var empId = normalizeEmpId(activeSession.employeeId);
    if (!empId) {
      return { success: false, errorCode: 'UNAUTHORIZED', message: 'Valid employee identity could not be verified from session.' };
    }

    // 2. Re-read authoritative CNE record fresh from sheet
    var record = getCNEScheduleRecord(cneId);
    if (!record) {
      return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found or has been deleted.' };
    }

    var cneStatus = String(record.status || '').trim().toLowerCase();
    if (cneStatus !== 'scheduled') {
      return { success: false, errorCode: 'REGISTRATION_CLOSED', message: 'Interest cannot be withdrawn because this CNE is ' + record.status + '.' };
    }

    var startMs = getCneStartTimestamp_(record);
    if (isNaN(startMs) || Date.now() >= startMs) {
      return { success: false, errorCode: 'REGISTRATION_CLOSED', message: 'Interest cannot be withdrawn after the CNE has started or if the schedule date is invalid.' };
    }

    var sheet = getInterestRegistrationsSheet();
    var schema = validateInterestSheetSchema_(sheet);
    if (!schema.isValid) {
      return {
        success: false,
        errorCode: schema.errorCode,
        message: schema.message
      };
    }

    var colMap = schema.colMap;
    var cneCol = colMap['cneid'];
    var empCol = colMap['employeeid'];
    var statusCol = colMap['intereststatus'];
    var updAtCol = colMap['updatedat'];

    var lastRow = sheet.getLastRow();
    if (lastRow <= 1) {
      return {
        success: true,
        message: 'You have withdrawn your interest in this CNE.',
        data: { cneId: cneId, employeeId: empId, status: 'WITHDRAWN' }
      };
    }

    var nowTimestamp = (typeof Utilities !== 'undefined' && Utilities.formatDate)
      ? Utilities.formatDate(new Date(), 'Asia/Kolkata', "yyyy-MM-dd'T'HH:mm:ssXXX")
      : new Date().toISOString();

    var width = Math.max(schema.totalCols, 7);
    var data = sheet.getRange(2, 1, lastRow - 1, width).getValues();
    for (var r = 0; r < data.length; r++) {
      var rowCneId = String(data[r][cneCol] || '').trim().toUpperCase();
      var rowEmpId = normalizeEmpId(data[r][empCol]);
      if (rowCneId === cneId.toUpperCase() && rowEmpId === empId) {
        var sheetRow = r + 2;
        var changes={};changes[statusCol]='WITHDRAWN';changes[updAtCol]=nowTimestamp;
        cneWriteAdjacentFields_(sheet,sheetRow,changes);
        SpreadsheetApp.flush();
        break;
      }
    }

    return {
      success: true,
      message: 'You have withdrawn your interest in this CNE.',
      data: { cneId: cneId, employeeId: empId, status: 'WITHDRAWN' }
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Get current authenticated employee's interest status for a specific CNE.
 */
function handleGetMyCneInterestStatus(params, session) {
  var cneId = sanitizeCellInput(params ? params.cneId : '');
  if (!cneId) {
    return { success: false, message: 'CNE ID is required.' };
  }

  if (!session || !session.employeeId) {
    return { success: true, data: { status: null, isInterested: false } };
  }

  var empId = normalizeEmpId(session.employeeId);
  if (!empId) {
    return { success: true, data: { status: null, isInterested: false } };
  }

  var ss = getSpreadsheet('CNE');
  var sheet = ss.getSheetByName('Interest_Registrations');
  if (!sheet || sheet.getLastRow() <= 1) {
    return { success: true, data: { status: null, isInterested: false } };
  }

  var schema = validateInterestSheetSchema_(sheet);
  if (!schema.isValid) {
    return { success: false, errorCode: schema.errorCode, message: schema.message };
  }

  var colMap = schema.colMap;
  var cneCol = colMap['cneid'];
  var empCol = colMap['employeeid'];
  var statusCol = colMap['intereststatus'];
  var intAtCol = colMap['interestedat'];
  var updAtCol = colMap['updatedat'];

  var lastRow = sheet.getLastRow();
  var width = Math.max(schema.totalCols, 7);
  var data = sheet.getRange(2, 1, lastRow - 1, width).getValues();

  for (var r = 0; r < data.length; r++) {
    var rowCneId = String(data[r][cneCol] || '').trim().toUpperCase();
    var rowEmpId = normalizeEmpId(data[r][empCol]);
    if (rowCneId === cneId.toUpperCase() && rowEmpId === empId) {
      var st = String(data[r][statusCol] || '').trim().toUpperCase();
      return {
        success: true,
        data: {
          status: st || 'INTERESTED',
          isInterested: st === 'INTERESTED',
          registeredAt: formatDateValue(data[r][intAtCol]),
          updatedAt: formatDateValue(data[r][updAtCol])
        }
      };
    }
  }

  return { success: true, data: { status: null, isInterested: false } };
}

/**
 * Retrieve interested participants list for authorized organizers:
 * ADMIN: All CNEs
 * AREA_INCHARGE: Only CNEs within their authorized area/scope
 * Assigned Resource Person: Only assigned CNEs
 * Ordinary Employee: Access denied (FORBIDDEN)
 */
function handleGetCneInterestedParticipants(params, session) {
  var cneId = sanitizeCellInput(params ? params.cneId : '');
  if (!cneId) {
    return { success: false, message: 'CNE ID is required.' };
  }

  var record = getCNEScheduleRecord(cneId);
  if (!record) {
    return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };
  }

  var authErr = checkCNEActionAuthorized(session, record);
  if (authErr) {
    return {
      success: false,
      errorCode: 'FORBIDDEN',
      message: 'Access denied. Only Admins, concerned Area Incharges, and assigned Resource Persons can view interested staff.'
    };
  }

  var ss = getSpreadsheet('CNE');
  var sheet = ss.getSheetByName('Interest_Registrations');
  if (!sheet || sheet.getLastRow() <= 1) {
    return {
      success: true,
      data: {
        cneId: cneId,
        topic: record.topic,
        date: record.date,
        totalInterested: 0,
        participants: []
      }
    };
  }

  var schema = validateInterestSheetSchema_(sheet);
  if (!schema.isValid) {
    return { success: false, errorCode: schema.errorCode, message: schema.message };
  }

  var colMap = schema.colMap;
  var cneCol = colMap['cneid'];
  var empCol = colMap['employeeid'];
  var nameCol = colMap['employeename'];
  var desigCol = colMap['designation'];
  var statusCol = colMap['intereststatus'];
  var intAtCol = colMap['interestedat'];
  var updAtCol = colMap['updatedat'];

  var lastRow = sheet.getLastRow();
  var width = Math.max(schema.totalCols, 7);
  var data = sheet.getRange(2, 1, lastRow - 1, width).getValues();
  var participants = [];
  var totalInterested = 0;

  for (var r = 0; r < data.length; r++) {
    var rowCneId = String(data[r][cneCol] || '').trim().toUpperCase();
    if (rowCneId !== cneId.toUpperCase()) continue;

    var st = String(data[r][statusCol] || 'INTERESTED').trim().toUpperCase();
    if (st === 'INTERESTED') {
      totalInterested++;
    }

    participants.push({
      cneId: cneId,
      employeeId: String(data[r][empCol] || '').trim(),
      employeeName: String(data[r][nameCol] || '').trim(),
      designation: String(data[r][desigCol] || '').trim(),
      status: st,
      interestedAt: formatDateValue(data[r][intAtCol]),
      updatedAt: formatDateValue(data[r][updAtCol])
    });
  }

  return {
    success: true,
    data: {
      cneId: cneId,
      topic: record.topic,
      date: record.date,
      totalInterested: totalInterested,
      participants: participants
    }
  };
}















// @cne-report-insert analytics-attendance
// TEXT / IMAGE MCQ support (manual and Question Bank images).
function cneQuestionImageFileId_(value) {
  var id=String(value||'').trim();
  return /^[a-zA-Z0-9_-]{20,128}$/.test(id)?id:'';
}
function cneQuestionImageFolder_(kind) {
  if (kind!=='BANK' && kind!=='MANUAL') throw new Error('Invalid clinical question image category.');
  return cneRootDriveChildFolder_(kind==='BANK'?'Question Bank Images':'Manual Question Images');
}
function cneQuestionImageMime_(bytes) {
  if(bytes.length>=8 && [137,80,78,71,13,10,26,10].every(function(x,i){return (bytes[i]&255)===x;}))return 'image/png';
  if(bytes.length>=3 && (bytes[0]&255)===255 && (bytes[1]&255)===216 && (bytes[2]&255)===255)return 'image/jpeg';
  if(bytes.length>=12 && String.fromCharCode.apply(null,bytes.slice(0,4))==='RIFF' && String.fromCharCode.apply(null,bytes.slice(8,12))==='WEBP')return 'image/webp';
  return '';
}
function cneQuestionImageCheck_(fileId,kind,cneId) {
  var id=cneQuestionImageFileId_(fileId);
  if(!id)return {success:false,errorCode:'IMAGE_ID_INVALID',message:'A valid Google Drive image file ID is required.'};
  try {
    var file=DriveApp.getFileById(id);
    if(file.isTrashed())return {success:false,errorCode:'IMAGE_MISSING',message:'Referenced image is in Drive trash.'};
    var root=cneQuestionImageFolder_(kind);
    var parents=file.getParents(),approved=false,folderName='CNE_'+String(cneId||'').replace(/[^a-zA-Z0-9_-]/g,'_');
    while(parents.hasNext()) {
      var parent=parents.next();
      if(kind==='BANK'&&parent.getId()===root.getId())approved=true;
      if(kind==='MANUAL'&&parent.getName()===folderName){
        var upper=parent.getParents();while(upper.hasNext())if(upper.next().getId()===root.getId())approved=true;
      }
    }
    if(!approved)return {success:false,errorCode:'IMAGE_FOLDER_MISMATCH',message:'Image must be in its approved Question Bank or CNE manual-image folder.'};
    if(file.getSize()>5*1024*1024||file.getSize()<1)return {success:false,errorCode:'IMAGE_SIZE_INVALID',message:'Image must be between 1 byte and 5 MB.'};
    var declared=String(file.getMimeType()||'').toLowerCase();
    if(['image/png','image/jpeg','image/webp'].indexOf(declared)<0)return {success:false,errorCode:'IMAGE_TYPE_INVALID',message:'Only JPG, PNG and WebP images are supported.'};
    // File signatures are validated on upload and retrieval, not merely extensions.
    var bytes=file.getBlob().getBytes();
    if(cneQuestionImageMime_(bytes)!==declared)return {success:false,errorCode:'IMAGE_CONTENT_INVALID',message:'File contents do not match its image format.'};
    return {success:true,file:file,mimeType:declared,bytes:bytes};
  }catch(e){return {success:false,errorCode:'IMAGE_NOT_ACCESSIBLE',message:'Image cannot be accessed using the configured private Drive folder.'};}
}
function handleUploadCNEQuestionImage(params,session) {
  var cneId=sanitizeCellInput(params.cneId||'');
  var record=cneId?getCNEScheduleRecord(cneId):null;
  if(!record)return {success:false,errorCode:'CNE_NOT_FOUND'};
  var auth=checkQuestionManagementAuthorized(session,record);if(auth)return auth;
  if(isCNEClosedForParticipantAccess(record)||isCNEQuestionsLocked(cneId, record))return {success:false,errorCode:'QUESTIONS_LOCKED'};
  var raw=String(params.base64Data||'').replace(/^data:[^,]+,/,'');
  if(!raw||raw.length>4.1*1024*1024)return {success:false,errorCode:'IMAGE_TOO_LARGE',message:'New question images must not exceed 3 MB.'};
  var bytes;
  try{bytes=Utilities.base64Decode(raw);}catch(e){return {success:false,errorCode:'IMAGE_INVALID',message:'Could not decode the image.'};}
  if(bytes.length<1||bytes.length>3*1024*1024)return {success:false,errorCode:'IMAGE_TOO_LARGE',message:'New question images must not exceed 3 MB.'};
  var mime=cneQuestionImageMime_(bytes);
  if(!mime||String(params.mimeType||'').toLowerCase()!==mime)return {success:false,errorCode:'IMAGE_INVALID',message:'Only genuine JPG, PNG and WebP images are allowed.'};
  var lock=LockService.getScriptLock();
  if(!lock.tryLock(10000))return {success:false,errorCode:'SERVER_BUSY'};
  try{
    var fresh=revalidateCneMutation_(session,cneId,'QUESTION',false);if(!fresh.success)return fresh;
    if(isCNEQuestionsLocked(cneId, fresh.record))return {success:false,errorCode:'QUESTIONS_LOCKED'};
    var root=cneQuestionImageFolder_('MANUAL');
    var dirname='CNE_'+String(cneId).replace(/[^a-zA-Z0-9_-]/g,'_');
    var found=root.getFoldersByName(dirname),folder=found.hasNext()?found.next():root.createFolder(dirname);
    var ext=mime==='image/png'?'png':(mime==='image/webp'?'webp':'jpg');
    var name='MCQ_'+Utilities.getUuid().replace(/-/g,'')+'.'+ext;
    var file=folder.createFile(Utilities.newBlob(bytes,mime,name));
    try{file.setSharing(DriveApp.Access.PRIVATE,DriveApp.Permission.NONE);}catch(e){file.setTrashed(true);throw e;}
    logAuditAction('UPLOAD_MCQ_IMAGE',fresh.session.employeeId,'Private manual question image for CNE '+cneId,'SUCCESS');
    return {success:true,data:{imageFileId:file.getId(),mimeType:mime}};
  }finally{lock.releaseLock();}
}
function handleGetCNEQuestionImage(params,session) {
  var cneId=sanitizeCellInput(params.cneId||''),questionId=sanitizeCellInput(params.questionId||''),sourceId=sanitizeCellInput(params.sourceQuestionId||'');
  if(!cneId||(!questionId&&!sourceId))return {success:false,errorCode:'INVALID_PARAMS'};
  var record=getCNEScheduleRecord(cneId);
  if(!record)return {success:false,errorCode:'CNE_NOT_FOUND'};
  var qr=resolveActiveQrToken(params.qrToken||'');
  var isParticipant=Boolean(qr&&String(qr.cneId||'').toUpperCase()===cneId.toUpperCase());
  if(isParticipant){
    var pv=verifyPostTestParticipantVerificationToken(params.participantVerificationToken,cneId);
    if(!pv||sourceId||isCNEClosedForParticipantAccess(record))return {success:false,errorCode:'PARTICIPANT_VERIFICATION_REQUIRED'};
  }else{
    var auth=checkQuestionManagementAuthorized(session,record);if(auth)return auth;
  }
  var id='',kind='MANUAL';
  if(sourceId){
    if(isParticipant)return {success:false,errorCode:'FORBIDDEN'};
    var bank=cneHybridQuestionBankSheet_(),fields=bank?cneHybridBankFields_(bank):null;
    if(!fields||!fields.success)return {success:false,errorCode:'QUESTION_BANK_SCHEMA_INVALID'};
    var matches=bank.getRange(2,fields.cols.questionId+1,Math.max(1,bank.getLastRow()-1),1).createTextFinder(sourceId).matchEntireCell(true).findAll();
    if(matches.length!==1)return {success:false,errorCode:'SOURCE_QUESTION_NOT_UNIQUE'};
    var row=bank.getRange(matches[0].getRow(),1,1,bank.getLastColumn()).getValues()[0];
    if(String(row[fields.cols.type]||'').toUpperCase()!=='IMAGE')return {success:false,errorCode:'IMAGE_NOT_REQUIRED'};
    id=String(row[fields.cols.imageId]||'').trim();kind='BANK';
  }else{
    var sheet=getQuestionsSheet(),cols=getQuestionColIndexes(sheet),data=sheet.getDataRange().getValues(),found=null;
    for(var i=1;i<data.length;i++)if(String(data[i][cols.cneId]||'').toUpperCase()===cneId.toUpperCase()&&String(data[i][cols.qId]||'')===questionId){found=data[i];break;}
    if(!found)return {success:false,errorCode:'QUESTION_NOT_FOUND'};
    if(isParticipant && (String(found[cols.isFinalized]||'').toUpperCase()!=='YES'||String(found[cols.status]||'ACTIVE').toUpperCase()!=='ACTIVE'))return {success:false,errorCode:'QUESTION_NOT_AVAILABLE'};
    if(String(found[cols.questionType]||'').toUpperCase()!=='IMAGE')return {success:false,errorCode:'IMAGE_NOT_REQUIRED'};
    id=String(found[cols.imageFileId]||'').trim();
    kind=String(found[cols.createdBy]||'').indexOf('[QB:')!==-1?'BANK':'MANUAL';
  }
  var checked=cneQuestionImageCheck_(id,kind,kind==='MANUAL'?cneId:'');
  if(!checked.success)return checked;
  return {success:true,data:{mimeType:checked.mimeType,base64Data:Utilities.base64Encode(checked.bytes)}};
}

/**
 * CNE Quiz (2026-11) - scored assessments and unsaved practice.
 * Only structurally valid CLINICALLY_APPROVED items of three response formats are eligible.
 * Monthly outreach is deliberately DISABLED; no email action or trigger is installed.
 * Employee identity is ALWAYS taken from the verified session, never from request data.
 */
var CNE_QUIZ_ATTEMPTS_HEADERS_ = ['Attempt_ID','Employee_ID','Employee_Name','Units_JSON','Question_IDs_JSON','Question_Count','Status','Started_At','Updated_At','Completed_At','Correct_Count','Wrong_Count','Percentage','Result_JSON','Answers_Encoded','Committed_Count'];
var CNE_QUIZ_BATCH_SIZE_ = 10;
var CNE_QUIZ_FORMATS_ = ['SINGLE_SELECT','MULTI_SELECT','ORDERED_RESPONSE'];

function cneQuizSheet_(name) {
  return getOrCreateSheet(name, CNE_SHEET_HEADERS[name]);
}
function cneQuizResponseError_(code, message) { return {success:false,errorCode:code,message:message}; }
function cneQuizSession_(session) { return session && session.employeeId ? '' : 'Sign in with Employee ID to use Quiz.'; }
function cneQuizCell_(value) { return String(value === null || value === undefined ? '' : value).trim(); }
function cneQuizParseJson_(text, fallback) { try { return JSON.parse(String(text || '')); } catch(e) { return fallback; } }
function cneQuizIsClinicallyApproved_(q){return cneQuestionBankClinicallyApproved_(q&&q.verificationStatus);}
/** Question Bank columns 22 (Response Format) and 23 (Scoring Method) are the
 * only additional Quiz metadata. The canonical Correct Answer supplies the
 * exact answer key and, for ORDERED_RESPONSE, the ordered subset of A-F.
 * No response metadata tab, immutable question snapshot, or column-index
 * assumptions are needed. Explicit response format is required for all bank rows.
 */
function cneQuizTokens_(value){
  var x=String(value||'').toUpperCase().trim();
  if(!x||!/^[A-F](?:\s*[,;|]\s*[A-F])*$/i.test(x))return [];
  return x.split(/\s*[,;|]\s*/);
}
function cneQuizFormat_(value){
  var f=cneQuizCell_(value).toUpperCase();return f||'SINGLE_SELECT';
}
function cneQuizValidate_(q,detail){
  var fail=function(code){return {valid:false,reason:code};};
  var d=detail||{},rawFormat=cneQuizCell_(d.format!==undefined?d.format:q.responseFormat),
      f=cneQuizFormat_(rawFormat),scoring=cneQuizCell_(d.scoring!==undefined?d.scoring:q.scoringMethod).toUpperCase(),
      answers=cneQuizTokens_(q.correctOption),o=q.options||{};
  // V1.0.10 requires an explicit response format for every bank item.
  if(!rawFormat)
    return fail('Response Format is required for this source item');
  if(CNE_QUIZ_FORMATS_.indexOf(f)<0)return fail('Unsupported response format');
  if(scoring&&scoring!=='EXACT_MATCH')return fail('Only EXACT_MATCH scoring is active');
  if(!cneQuizCell_(q.question)||cneQuizCell_(q.question).length<8)return fail('Missing or short question stem');
  if(!cneQuizCell_(q.unit)||!cneQuizCell_(q.topic))return fail('Unit or Topic missing');
  if(cneQuizCell_(q.explanation).length<5)return fail('Explanation / Rationale missing');
  if(q.questionType!=='TEXT'&&q.questionType!=='IMAGE')return fail('Invalid Question Type');
  if(q.questionType==='IMAGE'&&!cneQuestionImageFileId_(q.imageFileId))return fail('Image Drive File ID missing or invalid');
  var present=Object.keys(o).filter(function(k){return /^[A-F]$/.test(k)&&cneQuizCell_(o[k]);});
  var distinct=present.map(function(k){return cneQuizCell_(o[k]).toLowerCase();});
  if(present.length<2||new Set(distinct).size!==distinct.length)return fail('Insufficient or duplicate answer options');
  if(!answers.length||new Set(answers).size!==answers.length||answers.some(function(a){return present.indexOf(a)<0;}))return fail('Malformed answer or answer references blank option');
  var ordered=[];
  if(f==='SINGLE_SELECT'){
    if(answers.length!==1)return fail('Single Select requires exactly one correct option');
  }else if(f==='MULTI_SELECT'){
    if(answers.length<2)return fail('Multiple Select requires at least two correct options');
    if(answers.length>=present.length)return fail('Multiple Select requires at least one incorrect option');
  }else{
    if(answers.length<2)return fail('Ordered Response requires at least two steps');
    // The key itself defines the ordered subset. Populated distractors are not
    // forced into the sequence (A-F may contain unused steps).
    ordered=answers.slice();
    if(!/\b(first|next|then|before|after|sequence|order|step|initial|finally|priority|followed)\b/i.test(q.explanation))
      return fail('Rationale must explain the clinical sequence');
  }
  return {valid:true,format:f,orderedItems:ordered};
}
function cneQuizCorrect_(q,response){
  var f=q.responseFormat||'SINGLE_SELECT',expected=cneQuizTokens_(q.correctOption),actual=cneQuizTokens_(response);
  if(!expected.length||!actual.length||actual.length!==expected.length||new Set(actual).size!==actual.length)return false;
  if(f==='MULTI_SELECT')return expected.slice().sort().join(',')===actual.slice().sort().join(',');
  return expected.join(',')===actual.join(',');
}
/** Central server-side scoring entry point. Future scoring strategies may be
 * added here without changing Quiz submissions, history or client responses.
 * Phase 1 is always EXACT_MATCH with one point maximum per item.
 */
function cneQuizScore_(question,response){
  var correct=cneQuizCorrect_(question,response);
  return {scoringMethod:'EXACT_MATCH',maxPoints:1,points:correct?1:0,correct:correct};
}
function cneQuizResponseValid_(q,response){
  var a=cneQuizTokens_(response),f=q.responseFormat||'SINGLE_SELECT';
  if(!a.length||new Set(a).size!==a.length)return false;
  if(f==='SINGLE_SELECT')return a.length===1&&Boolean(q.options[a[0]]);
  if(f==='MULTI_SELECT')return a.every(function(x){return Boolean(q.options[x]);});
  var required=q.orderedItems||cneQuizTokens_(q.correctOption);
  return a.length===required.length&&a.every(function(x){return required.indexOf(x)!==-1;});
}
function cneQuizFormatParam_(value){var f=String(value||'ALL').toUpperCase();return ['ALL'].concat(CNE_QUIZ_FORMATS_).indexOf(f)>=0?f:'';}
function cneQuizAttemptConfig_(row){
  var obj=cneQuizParseJson_(row[3],[]);
  return Array.isArray(obj)?{units:obj,responseFormat:'ALL'}:{units:Array.isArray(obj.units)?obj.units:[],responseFormat:cneQuizFormatParam_(obj.responseFormat)||'ALL'};
}
function cneQuizEncode_(answers){return 'J2:'+JSON.stringify(answers);}
function cneQuizDecode_(value,count){
  var txt=cneQuizCell_(value),out=[];
  if(txt.slice(0,3)==='J2:'){
    out=cneQuizParseJson_(txt.slice(3),null);
    if(!Array.isArray(out)||out.length!==count||out.some(function(x){return typeof x!=='string'||x.length>24;}))throw new Error('Corrupt quiz response record.');
    return out;
  }
  if(!/^[A-D]*$/.test(txt)||txt.length!==count)throw new Error('Corrupt legacy quiz response record.');
  return txt.split('');
}
function cneQuizKeyHash_(questions){
  // Stable *change detector* (not a secret) for unsnapshotted question keys and
  // options. Any changed key, image ID, format or answer choices invalidates an
  // unfinished quiz rather than silently regrading the attempt.
  var s=JSON.stringify(questions.map(function(q){return [q.questionId,q.responseFormat,q.correctOption,q.options,q.orderedItems,q.imageFileId];}));
  var h=2166136261;for(var i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}
  return (h>>>0).toString(16)+':'+s.length;
}
function cneQuizAttemptKeysValid_(a,byId){
  var state=cneQuizParseJson_(a.row[13],null);
  if(!state||typeof state!=='object'||!state.keyHash)return true; // legacy unfinished attempts
  var questions=a.ids.map(function(id){return byId[id];});
  return questions.every(Boolean)&&state.keyHash===cneQuizKeyHash_(questions);
}
function cneQuizImageEligible_(q){
  if(q.questionType!=='IMAGE')return true;
  return cneQuestionImageCheck_(q.imageFileId,'BANK').success===true;
}
/** ZIP50: Attempt follow-ups need only the live rows for their stored IDs.
 * Scan the entire ID column (including duplicates), retain Sheet order, and
 * hydrate a bounded shortlist. Small/dense banks keep the one-read path.
 * No cross-request row locations or answer keys are retained. */
function cneQuizLiveAttemptRows_(sheet,wanted) {
  var count=sheet.getLastRow()-1;
  if(count<100)return (/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,sheet.getDataRange().getValues());
  var width=sheet.getLastColumn(),header=(/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,sheet.getRange(1,1,1,width).getValues())[0];
  var fields=cneHybridBankFields_(sheet,header);
  if(!fields.success)return [header]; // Caller reports the existing schema error.
  var idCol=fields.cols.questionId,ids=(/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,sheet.getRange(2,idCol+1,count,1).getValues()),indices=[];
  ids.forEach(function(row,i){if(wanted[cneQuizCell_(row[0])])indices.push(i);});
  var selected=cneBankReadShortlist_(sheet,indices,width,count);
  if(!selected||sheet.getLastRow()!==count+1||sheet.getLastColumn()!==width||
    JSON.stringify((/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,sheet.getRange(1,1,1,width).getValues())[0])!==JSON.stringify(header)||
    !indices.every(function(i){return cneQuizCell_(selected[i][idCol])===cneQuizCell_(ids[i][0]);}))
    return (/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,sheet.getDataRange().getValues());
  return [header].concat(indices.map(function(i){return selected[i];}));
}
/** Read approved Quiz questions from the live Question_Index.
 * Full mode validates the bank for selection, practice and dashboard counts.
 * Attempt-scoped mode validates only the IDs in that attempt (up to 50),
 * while reading live matching rows and checking IDs across ALL rows.
 * No cross-request answer-key caching: edits invalidate in-progress attempts.
 */
function cneQuizApprovedPool_(questionIds,selectedUnits,extraIds) {
  var scoped=Array.isArray(questionIds),unitScoped=!scoped&&Array.isArray(selectedUnits)&&selectedUnits.length>0;
  var unitSet=new Set(unitScoped?selectedUnits:[]),extraSet=new Set(unitScoped&&Array.isArray(extraIds)?extraIds:[]);
  if(!scoped && _executionQuizApprovedPool_){
    if(!unitScoped)return _executionQuizApprovedPool_;
    return {success:true,questions:_executionQuizApprovedPool_.questions.filter(function(q){return unitSet.has(cneQuizCell_(q.unit))||extraSet.has(q.questionId);})};
  }
  var wanted=null,cacheKey='';
  if(scoped){
    wanted=Object.create(null);
    questionIds.forEach(function(id){id=cneQuizCell_(id);if(id)wanted[id]=true;});
    cacheKey=questionIds.join('\u001f');
    if(_executionQuizScopedPools_[cacheKey])return _executionQuizScopedPools_[cacheKey];
    // A full validated pool from this exact request also satisfies a scoped lookup.
    if(_executionQuizApprovedPool_){
      var subset=_executionQuizApprovedPool_.questions.filter(function(q){return wanted[q.questionId];});
      return (_executionQuizScopedPools_[cacheKey]={success:true,questions:subset});
    }
  }
  var sh=cneHybridQuestionBankSheet_();
  if(!sh || sh.getLastRow()<2)return {success:true,questions:[]};
  var readStarted=Date.now(),rows=scoped?cneQuizLiveAttemptRows_(sh,wanted):sh.getDataRange().getValues();
  var fields=cneHybridBankFields_(sh,rows[0]);
  if(!fields.success)return cneQuizResponseError_('QUIZ_BANK_SCHEMA','Question Bank missing: '+fields.missing.join(', '));
  var cols=fields.cols,list=[],counts=Object.create(null);
  cneQuizPerf_('bank live read',readStarted,'rows='+Math.max(0,rows.length-1));
  var validateStarted=Date.now(),validated=0;
  // Preserve duplicate-ID rejection even when only a few attempt IDs are needed.
  for(var n=1;n<rows.length;n++){
    var id=cneQuizCell_(rows[n][cols.questionId]);
    if(id && (!scoped||wanted[id]))counts[id]=(counts[id]||0)+1;
  }
  for(var i=1;i<rows.length;i++){
    var row=rows[i],id=cneQuizCell_(row[cols.questionId]);
    if(scoped&&!wanted[id])continue; // Do not parse/validate thousands of irrelevant rows.
    // Check raw metadata before allocating full question/option objects. Keep
    // global ID counts so duplicates outside the selected unit still fail closed.
    if(unitScoped&&!unitSet.has(cneQuizCell_(row[cols.unit]))&&!extraSet.has(id))continue;
    if(!cneQuestionBankClinicallyApproved_(row[cols.status]))continue;
    var q=cneHybridBankCandidate_(row,cols,0);
    q.options.E=cols.extraE!==undefined?cneQuizCell_(row[cols.extraE]):'';
    q.options.F=cols.extraF!==undefined?cneQuizCell_(row[cols.extraF]):'';
    if(!cneQuizIsClinicallyApproved_(q))continue;
    validated++;var chk=cneQuizValidate_(q);
    if(!id||counts[id]!==1)chk={valid:false,reason:'Question ID missing or duplicate'};
    if(!chk.valid)continue;
    q.responseFormat=chk.format;q.orderedItems=chk.orderedItems;
    list.push(q);
  }
  var result={success:true,questions:list};
  cneQuizPerf_('bank validation',validateStarted,'validated='+validated+' eligible='+list.length);
  if(scoped)return (_executionQuizScopedPools_[cacheKey]=result);
  if(unitScoped)return result; // Never publish a partial pool as full.
  return (_executionQuizApprovedPool_=result);
}
function cneQuizPerf_(stage,started,extra){
  try{logPerf('Quiz ['+stage+']',started,extra);}catch(e){} // Diagnostics must not affect Quiz availability.
}
function cneQuizShuffle_(items) {
  for (var i=items.length-1;i>0;i--) {
    var j=Math.floor(Math.random()*(i+1)),temp=items[i];items[i]=items[j];items[j]=temp;
  }
  return items;
}
/** Equal allocation among selected units, with shortage redistribution and image spacing. */
function cneQuizPick_(pool,units,count,responseFormat){
  responseFormat=responseFormat||'ALL';
  var filtered=pool.filter(function(q){return (!units.length||units.indexOf(cneQuizCell_(q.unit))>=0)&&
    (responseFormat==='ALL'||(q.responseFormat||'SINGLE_SELECT')===responseFormat);});
  var formats=CNE_QUIZ_FORMATS_,weights={SINGLE_SELECT:0.5,MULTI_SELECT:0.3,ORDERED_RESPONSE:0.2};
  var total=Math.min(count,filtered.length),quotas={},available={},picked=[],taken=Object.create(null),byUnit=Object.create(null);
  formats.forEach(function(f){available[f]=filtered.filter(function(q){return (q.responseFormat||'SINGLE_SELECT')===f;});cneQuizShuffle_(available[f]);quotas[f]=0;});
  if(responseFormat!=='ALL'){quotas[responseFormat]=total;}
  else{
    // Weighted deficit allocation with automatic shortage redistribution.
    for(var i=0;i<total;i++){
      var possible=formats.filter(function(f){return quotas[f]<available[f].length;});if(!possible.length)break;
      possible.sort(function(a,b){return (quotas[a]/weights[a])-(quotas[b]/weights[b]);});
      quotas[possible[0]]++;
    }
  }
  var needed=Object.assign({},quotas);
  // Across formats, prefer the unit with the least current allocation.
  for(var n=0;n<total;n++){
    var fCandidates=formats.filter(function(f){return needed[f]>0;});if(!fCandidates.length)break;
    cneQuizShuffle_(fCandidates);fCandidates.sort(function(a,b){return (quotas[a]-needed[a])/Math.max(1,quotas[a])-
      (quotas[b]-needed[b])/Math.max(1,quotas[b]);});
    var chosenFormat=fCandidates[0],list=available[chosenFormat];
    // A minimum scan selects the least represented unit without re-sorting
    // the entire candidate list on each draw. Initial shuffle supplies random ties.
    var best=0,min=Infinity;
    for(var j=0;j<list.length;j++){var weight=byUnit[list[j].unit]||0;if(weight<min){best=j;min=weight;if(min===0)break;}}
    var q=list.splice(best,1)[0];if(!q||taken[q.questionId])continue;
    picked.push(q);taken[q.questionId]=true;byUnit[q.unit]=(byUnit[q.unit]||0)+1;needed[chosenFormat]--;
  }
  // Spread image questions without grouping by response format.
  var images=cneQuizShuffle_(picked.filter(function(q){return q.questionType==='IMAGE';}));
  var textItems=cneQuizShuffle_(picked.filter(function(q){return q.questionType!=='IMAGE';}));
  if(!images.length)return cneQuizShuffle_(picked);
  var spread=new Array(picked.length),k;
  for(k=0;k<images.length;k++){
    var slot=Math.floor((k+0.5)*picked.length/images.length);
    while(spread[slot]!==undefined)slot=(slot+1)%picked.length;
    spread[slot]=images[k];
  }
  for(k=0;k<spread.length;k++)if(!spread[k])spread[k]=textItems.shift();
  return spread;
}
function cneQuizSafeQuestion_(q,includeAnswer){
  var output={questionId:q.questionId,unit:q.unit,topic:q.topic,questionType:q.questionType,
    responseFormat:q.responseFormat||'SINGLE_SELECT',orderedItems:q.orderedItems||[],
    question:q.question,options:q.options,imageFileId:q.questionType==='IMAGE'?q.imageFileId:''};
  if(includeAnswer){output.correctOption=q.correctOption;output.explanation=q.explanation;}
  return output;
}
function cneQuizFindQuestion_(id){
  var sh=cneHybridQuestionBankSheet_();if(!sh||sh.getLastRow()<2)return null;
  var fields=cneHybridBankFields_(sh);if(!fields.success)return null;
  var hits=sh.getRange(2,fields.cols.questionId+1,sh.getLastRow()-1,1).createTextFinder(String(id)).matchEntireCell(true).findAll();
  if(hits.length!==1)return null;
  var row=sh.getRange(hits[0].getRow(),1,1,sh.getLastColumn()).getValues()[0],q=cneHybridBankCandidate_(row,fields.cols,0);
  q.options.E=fields.cols.extraE!==undefined?cneQuizCell_(row[fields.cols.extraE]):'';
  q.options.F=fields.cols.extraF!==undefined?cneQuizCell_(row[fields.cols.extraF]):'';
  if(!cneQuizIsClinicallyApproved_(q))return null;
  var check=cneQuizValidate_(q);if(!check.valid)return null;
  q.responseFormat=check.format;q.orderedItems=check.orderedItems;return q;
}
function cneQuizFindAttempt_(id,employeeId) {
  var sh=cneQuizSheet_('Quiz_Attempts');
  if(sh.getLastRow()<2)return null;
  var layout=cneHeaderLayout_(sh,CNE_QUIZ_ATTEMPTS_HEADERS_);
  var hits=sh.getRange(2,layout.positions[0]+1,sh.getLastRow()-1,1).createTextFinder(String(id)).matchEntireCell(true).findAll();
  if(hits.length!==1)return null;
  var rowNum=hits[0].getRow(),row=cneReadHeaderRows_(sh,CNE_QUIZ_ATTEMPTS_HEADERS_,rowNum,1,layout)[0];
  if(cneQuizCell_(row[1])!==cneQuizCell_(employeeId))return null;
  return {sheet:sh,rowNum:rowNum,row:row,ids:cneQuizParseJson_(row[4],[]),layout:layout};
}
/** Scored Quiz answer storage: one compact sequence in the attempt row.
 * Character at position n corresponds to Question IDs JSON[n]. No questions, keys,
 * images or explanations are duplicated. Strictly committed prefix only.
 */
function cneQuizSavedAnswers_(a){
  var count=Number(a.row[15]);
  if(!Number.isInteger(count)||count<0||count>a.ids.length)throw new Error('Quiz committed count is inconsistent.');
  var encoded=cneQuizDecode_(a.row[14],count),out={};
  for(var i=0;i<count;i++)out[a.ids[i]]=encoded[i];return out;
}
function cneQuizAttemptPayload_(a){
  var saved=cneQuizSavedAnswers_(a),count=Number(a.row[15])||0,config=cneQuizAttemptConfig_(a.row);
  return {attemptId:cneQuizCell_(a.row[0]),units:config.units,responseFormat:config.responseFormat,questionIds:a.ids,
    questionCount:Number(a.row[5])||a.ids.length,answeredCount:count,committedCount:count,answers:saved,
    status:cneQuizCell_(a.row[6]),startedAt:String(a.row[7]||'')};
}
function cneQuizUnitSummary_(){
  // Include the configured source ID before consulting the existing summary cache;
  // no spreadsheet is opened on a cache hit and answer keys remain live.
  var key='cne_quiz_unit_summary_v4_'+getQuestionBankSpreadsheetId_(),cache=null,cached=null;
  try{cache=CacheService.getScriptCache();cached=cache.get(key);if(cached)return JSON.parse(cached);}catch(e){}
  var pool=cneQuizApprovedPool_();if(!pool.success)return pool;
  var units=Object.create(null),images=0,formatCounts={SINGLE_SELECT:0,MULTI_SELECT:0,ORDERED_RESPONSE:0};
  pool.questions.forEach(function(q){
    var unit=cneQuizCell_(q.unit)||'Unspecified Unit',fmt=q.responseFormat||'SINGLE_SELECT';
    if(!units[unit])units[unit]={name:unit,available:0,formats:{SINGLE_SELECT:0,MULTI_SELECT:0,ORDERED_RESPONSE:0}};
    units[unit].available++;units[unit].formats[fmt]++;formatCounts[fmt]++;
    if(q.questionType==='IMAGE')images++;
  });
  var summary={success:true,data:{units:Object.keys(units).sort().map(function(u){return units[u];}),
    total:pool.questions.length,imageCount:images,formatCounts:formatCounts}};
  try{if(cache)cache.put(key,JSON.stringify(summary),40);}catch(e){}
  return summary;
}

function cneQuizClearHomeCaches_(){
  try{CacheService.getScriptCache().remove('cne_quiz_leaderboard_30_v2');}catch(e){}
}
function cneQuizLeaderboard_(days) {
  var cache=null,key='cne_quiz_leaderboard_'+days+'_v2';
  try{cache=CacheService.getScriptCache();var cached=cache.get(key);if(cached)return JSON.parse(cached);}catch(e){}
  var sh=cneQuizSheet_('Quiz_Attempts'); if(sh.getLastRow()<2)return [];
  var now=Date.now(),since=now-days*86400000,bucket={};
  var count=sh.getLastRow()-1,layout=cneHeaderLayout_(sh,CNE_QUIZ_ATTEMPTS_HEADERS_),rows=null;
  if(count>=100){
    var projected=cneBankReadProjection_(sh,[layout.positions[6],layout.positions[9]],count),indices=[];
    projected.forEach(function(row,i){if(cneQuizCell_(row[0])==='COMPLETED'&&new Date(row[1]).getTime()>=since)indices.push(i);});
    var shortlist=cneBankReadShortlist_(sh,indices,layout.width,count);
    if(shortlist&&sh.getLastRow()===count+1&&sh.getLastColumn()===layout.width&&
       JSON.stringify(sh.getRange(1,1,1,layout.width).getValues()[0])===JSON.stringify(layout.headerRow)&&indices.every(function(i){
         return cneQuizCell_(shortlist[i][layout.positions[6]])===cneQuizCell_(projected[i][0])&&
           new Date(shortlist[i][layout.positions[9]]).getTime()===new Date(projected[i][1]).getTime();
       }))rows=indices.map(function(i){return layout.positions.map(function(col){return shortlist[i][col];});});
  }
  if(rows===null){layout=cneHeaderLayout_(sh,CNE_QUIZ_ATTEMPTS_HEADERS_);rows=cneReadHeaderRows_(sh,CNE_QUIZ_ATTEMPTS_HEADERS_,2,sh.getLastRow()-1,layout);}
  rows.filter(function(r){return cneQuizCell_(r[6])==='COMPLETED' && new Date(r[9]).getTime()>=since;})
    .sort(function(a,b){return new Date(a[9]).getTime()-new Date(b[9]).getTime();})
    .forEach(function(r){
      var employee=cneQuizCell_(r[1]); if(!employee)return;
      if(!bucket[employee])bucket[employee]={employeeId:employee,name:cneQuizCell_(r[2]),questions:{}};
      var saved=cneQuizParseJson_(r[13],{}),results=saved.results||saved;
      Object.keys(results).forEach(function(qid){
        if(bucket[employee].questions[qid]===undefined)bucket[employee].questions[qid]=Boolean(results[qid]);
      });
    });
  var ranked=Object.keys(bucket).map(function(key){
    var b=bucket[key],ids=Object.keys(b.questions),correct=ids.filter(function(q){return b.questions[q];}).length;
    return {name:b.name||'Staff Member',answered:ids.length,correct:correct,accuracy:ids.length?Math.round(correct/ids.length*1000)/10:0};
  }).sort(function(a,b){return b.answered-a.answered || b.accuracy-a.accuracy || b.correct-a.correct || a.name.localeCompare(b.name);}).slice(0,5)
    .map(function(row,index){row.rank=index+1;return row;});
  try{if(cache)cache.put(key,JSON.stringify(ranked),25);}catch(e){}
  return ranked;
}
/** Build bounded physical spans from identity hits; no persistent row indexes. */
function cneQuizAttemptSpans_(cells){
  var hits=cells.map(function(cell){return cell.getRow();}).sort(function(a,b){return a-b;}),spans=[];
  for(var i=0;i<hits.length;){
    var start=hits[i],end=start,rows=[start];i++;
    while(i<hits.length&&hits[i]-end<=8&&hits[i]-start<100){end=hits[i++];rows.push(end);}
    spans.push({start:start,end:end,rows:rows});
  }
  return spans;
}
/** CNE Quiz dashboard: completed scored attempts only, never Practice Quiz records. */
function cneQuizMyCompleted_(employeeId) {
  var sheet=cneQuizSheet_('Quiz_Attempts'),rows=[];
  if(sheet.getLastRow()>1) {
    var layout=cneHeaderLayout_(sheet,CNE_QUIZ_ATTEMPTS_HEADERS_);
    var matches=sheet.getRange(2,layout.positions[1]+1,sheet.getLastRow()-1,1)
      .createTextFinder(String(employeeId)).matchEntireCell(true).findAll();
    var started=Date.now(),spans=cneQuizAttemptSpans_(matches);
    // History and progress need only these canonical fields. One bounding range
    // per span avoids N service calls and omits answer/result JSON in canonical layout.
    var needed=[0,1,5,6,9,10,11],positions=needed.map(function(i){return layout.positions[i];});
    var first=Math.min.apply(null,positions),last=Math.max.apply(null,positions);
    spans.forEach(function(span){
      var values=sheet.getRange(span.start,first+1,span.end-span.start+1,last-first+1).getValues();
      span.rows.forEach(function(number){
        var physical=values[number-span.start],row=Array(CNE_QUIZ_ATTEMPTS_HEADERS_.length).fill('');
        needed.forEach(function(i){row[i]=physical[layout.positions[i]-first];});
        if(cneQuizCell_(row[1])===cneQuizCell_(employeeId)&&cneQuizCell_(row[6])==='COMPLETED')rows.push(row);
      });
    });
    cneQuizPerf_('completed history',started,'matches='+matches.length+' spans='+spans.length);
  }
  rows.sort(function(a,b){return new Date(b[9]).getTime()-new Date(a[9]).getTime();});
  return rows;
}
function cneQuizMyProgress_(employeeId){
  var rows=cneQuizMyCompleted_(employeeId),answered=0,correct=0;
  rows.forEach(function(r){answered+=Math.max(0,(Number(r[10])||0)+(Number(r[11])||0));correct+=Math.max(0,Number(r[10])||0);});
  return {completedTests:rows.length,questionsAnswered:answered,
    accuracy:answered?Math.round(1000*correct/answered)/10:0,
    recent:rows.slice(0,5).map(cneQuizHistoryRow_)};
}
function cneQuizHistoryRow_(r){
  var correct=Number(r[10])||0,wrong=Number(r[11])||0;
  return {attemptId:cneQuizCell_(r[0]),completedAt:r[9] instanceof Date?r[9].toISOString():String(r[9]||''),
    total:Math.max(correct+wrong,Number(r[5])||0),correct:correct,wrong:wrong,
    percentage:correct+wrong?Math.round(1000*correct/(correct+wrong))/10:0};
}
function handleGetQuizMyHistory(params,session){
  if(cneQuizSession_(session))return cneQuizResponseError_('UNAUTHORIZED','Login required.');
  var offset=Math.max(0,Math.min(100000,Math.floor(Number(params.offset)||0)));
  var records=cneQuizMyCompleted_(session.employeeId);
  return {success:true,data:{items:records.slice(offset,offset+20).map(cneQuizHistoryRow_),hasMore:records.length>offset+20}};
}

/** Daily clinical infographic: one private Drive image with its clinical explanation embedded. */
function cneClinicalInsightsRead_(){
  var sh=cneQuizSheet_('Clinical_Insights');
  if(!sh||sh.getLastRow()<2)return [];
  return cneReadHeaderRows_(sh,CNE_SHEET_HEADERS['Clinical_Insights'],2,sh.getLastRow()-1)
    .filter(function(r){return cneQuizCell_(r[0])&&cneQuizCell_(r[1]);})
    .map(function(r){return {insightId:cneQuizCell_(r[0]),imageFileId:cneQuizCell_(r[1]),
      displayOrder:Number(r[2])||0,active:['YES','TRUE'].indexOf(cneQuizCell_(r[3]).toUpperCase())>=0,
      overrideDate:r[4] instanceof Date?Utilities.formatDate(r[4],'Asia/Kolkata','yyyy-MM-dd'):cneQuizCell_(r[4]),
      createdAt:r[5] instanceof Date?r[5].toISOString():String(r[5]||''),
      createdBy:cneQuizCell_(r[6]),updatedAt:r[7] instanceof Date?r[7].toISOString():String(r[7]||'')};});
}
function cneClinicalInsightToday_(){
  var data=cneClinicalInsightsRead_().filter(function(i){return i.active&&cneQuestionImageFileId_(i.imageFileId);});
  var day=getIndiaTodayString();
  var overrides=data.filter(function(i){return i.overrideDate===day;});
  if(overrides.length){
    overrides.sort(function(a,b){return b.updatedAt.localeCompare(a.updatedAt)||b.insightId.localeCompare(a.insightId);});
    return overrides[0];
  }
  var regular=data.filter(function(i){return !i.overrideDate&&i.displayOrder>0;});
  regular.sort(function(a,b){return a.displayOrder-b.displayOrder||a.insightId.localeCompare(b.insightId);});
  if(!regular.length)return null;
  // Stable daily selection, independent of employee and time within the day.
  var todayUtc=Date.parse(day+'T00:00:00Z');
  var baseUtc=Date.parse('2026-01-01T00:00:00Z');
  var idx=Math.floor((todayUtc-baseUtc)/86400000);
  return regular[((idx%regular.length)+regular.length)%regular.length];
}
function cneClinicalInsightAdmin_(session){return requireAdmin(session);}
function handleGetClinicalInsightsAdmin(params,session){
  var denied=cneClinicalInsightAdmin_(session);if(denied)return denied;
  return {success:true,data:{insights:cneClinicalInsightsRead_().sort(function(a,b){return a.displayOrder-b.displayOrder;})}};
}
function cneClinicalImageCheck_(fileId){
  var id=cneQuestionImageFileId_(fileId);
  if(!id)return cneQuizResponseError_('IMAGE_ID_INVALID','A valid Drive File ID is required.');
  try{
    var folder=cneRootDriveChildFolder_('Clinical Insight Images'),file=DriveApp.getFileById(id);
    if(file.isTrashed())return cneQuizResponseError_('IMAGE_MISSING','The clinical insight image is in Drive trash.');
    var parents=file.getParents(),allowed=false;
    while(parents.hasNext())if(parents.next().getId()===folder.getId())allowed=true;
    if(!allowed)return cneQuizResponseError_('IMAGE_FOLDER_INVALID','Image must be directly inside Clinical Insight Images.');
    var mime=String(file.getMimeType()||'').toLowerCase();
    if(['image/png','image/jpeg','image/webp'].indexOf(mime)<0||file.getSize()<1||file.getSize()>3*1024*1024)
      return cneQuizResponseError_('IMAGE_TYPE_OR_SIZE','Use a PNG, JPG or WebP image up to 3 MB.');
    return {success:true,file:file,mimeType:mime};
  }catch(e){return cneQuizResponseError_('IMAGE_ACCESS_FAILED','Cannot access the image in the private Clinical Insight Images folder.');}
}
function handleGetClinicalInsightImage(params,session){
  if(cneQuizSession_(session))return cneQuizResponseError_('UNAUTHORIZED','Login required.');
  var chosen=cneClinicalInsightToday_(),id=cneQuizCell_(params.insightId);
  if(!id)return cneQuizResponseError_('INSIGHT_ID_REQUIRED','Select a clinical insight.');
  var approved=chosen&&chosen.insightId===id;
  if(!approved){
    if(requireAdmin(session))return cneQuizResponseError_('FORBIDDEN','Only today\'s insight is available.');
    var entries=cneClinicalInsightsRead_().filter(function(i){return i.insightId===id;});
    if(entries.length!==1)return cneQuizResponseError_('NOT_FOUND','Insight not found.');
    chosen=entries[0];
  }
  var valid=cneClinicalImageCheck_(chosen.imageFileId);if(!valid.success)return valid;
  var bytes=valid.file.getBlob().getBytes();
  if(cneQuestionImageMime_(bytes)!==valid.mimeType)return cneQuizResponseError_('IMAGE_INVALID','Image contents do not match its file type.');
  return {success:true,data:{insightId:chosen.insightId,mimeType:valid.mimeType,base64Data:Utilities.base64Encode(bytes)}};
}
function handleUploadClinicalInsightImage(params,session){
  var denied=cneClinicalInsightAdmin_(session);if(denied)return denied;
  var raw=String(params.base64Data||'').replace(/^data:[^,]+,/,'');
  if(!raw||raw.length>4.1*1024*1024)return cneQuizResponseError_('IMAGE_SIZE','Clinical insight image must not exceed 3 MB.');
  var bytes;
  try{bytes=Utilities.base64Decode(raw);}catch(e){return cneQuizResponseError_('IMAGE_INVALID','Invalid image encoding.');}
  if(!bytes.length||bytes.length>3*1024*1024)return cneQuizResponseError_('IMAGE_SIZE','Clinical insight image must not exceed 3 MB.');
  var mime=cneQuestionImageMime_(bytes);
  if(!mime||mime!==String(params.mimeType||'').toLowerCase())return cneQuizResponseError_('IMAGE_INVALID','Use a genuine PNG, JPG or WebP image.');
  var lock=LockService.getScriptLock();if(!lock.tryLock(10000))return cneQuizResponseError_('SERVER_BUSY','Try again.');
  try{
    var fresh=refreshMutationSession(session);if(!fresh.success)return fresh;
    if(requireAdmin(fresh.session))return requireAdmin(fresh.session);
    var folder=cneRootDriveChildFolder_('Clinical Insight Images');
    var ext=mime==='image/png'?'png':mime==='image/webp'?'webp':'jpg';
    var name='CI_MANUAL_'+Utilities.getUuid().replace(/-/g,'')+'.'+ext;
    var file=folder.createFile(Utilities.newBlob(bytes,mime,name));
    try{file.setSharing(DriveApp.Access.PRIVATE,DriveApp.Permission.NONE);}catch(e){file.setTrashed(true);throw e;}
    return {success:true,data:{imageFileId:file.getId()}};
  }finally{lock.releaseLock();}
}
function handleSaveClinicalInsight(params,session){
  var denied=cneClinicalInsightAdmin_(session);if(denied)return denied;
  var id=cneQuizCell_(params.insightId),fileId=cneQuizCell_(params.imageFileId),mode=cneQuizCell_(params.mode).toUpperCase();
  var valid=cneClinicalImageCheck_(fileId);if(!valid.success)return valid;
  var order=Math.floor(Number(params.displayOrder));
  if(!Number.isFinite(order)||order<1||order>100000)return cneQuizResponseError_('INVALID_ORDER','Display order must be a positive number.');
  var override=mode==='TODAY'?getIndiaTodayString():cneQuizCell_(params.overrideDate);
  if(override&&!/^\d{4}-\d{2}-\d{2}$/.test(override))return cneQuizResponseError_('INVALID_DATE','Use YYYY-MM-DD for override date.');
  if(override&&Number.isNaN(Date.parse(override+'T00:00:00Z')))return cneQuizResponseError_('INVALID_DATE','Invalid override date.');
  var active=params.active===true||cneQuizCell_(params.active).toUpperCase()==='YES';
  var lock=LockService.getScriptLock();if(!lock.tryLock(10000))return cneQuizResponseError_('SERVER_BUSY','Try again.');
  try{
    var fresh=refreshMutationSession(session);if(!fresh.success)return fresh;
    if(requireAdmin(fresh.session))return requireAdmin(fresh.session);
    var sh=cneQuizSheet_('Clinical_Insights'),now=new Date();
    if(id){
      var row=cneClinicalInsightFind_(id);if(!row)return cneQuizResponseError_('NOT_FOUND','Insight not found.');
      cneUpdateHeaderFields_(sh,row.rowNum,{'Image_Drive_File_ID':fileId,'Display_Order':order,'Status':active?'YES':'NO','Override_Date':override,'Updated_At':now},row.layout);
    }else{
      id='CI-'+Utilities.getUuid();
      cneWriteHeaderRows_(sh,CNE_SHEET_HEADERS['Clinical_Insights'],[[id,fileId,order,active?'YES':'NO',override,now,fresh.session.employeeId,now]],sh.getLastRow()+1);
    }
    return {success:true,data:{insightId:id,saved:true}};
  }finally{lock.releaseLock();}
}
function cneClinicalInsightFind_(id){
  var sh=cneQuizSheet_('Clinical_Insights');if(!sh||sh.getLastRow()<2)return null;
  var layout=cneHeaderLayout_(sh,CNE_SHEET_HEADERS['Clinical_Insights']);
  var matches=sh.getRange(2,layout.positions[0]+1,sh.getLastRow()-1,1).createTextFinder(id).matchEntireCell(true).findAll();
  if(matches.length!==1)return null;
  return {sheet:sh,layout:layout,rowNum:matches[0].getRow()};
}
/** Sync numbered CI_001.png ... CI_370.png images from the private Drive folder. New rows remain INACTIVE until admin review. */
function handleSyncClinicalInsightFolder(params,session){
  var denied=cneClinicalInsightAdmin_(session);if(denied)return denied;
  var lock=LockService.getScriptLock();if(!lock.tryLock(10000))return cneQuizResponseError_('SERVER_BUSY','Try again.');
  try{
    var fresh=refreshMutationSession(session);if(!fresh.success)return fresh;
    if(requireAdmin(fresh.session))return requireAdmin(fresh.session);
    var folder=cneRootDriveChildFolder_('Clinical Insight Images'),files=folder.getFiles(),newRows=[],seen={};
    var existing=cneClinicalInsightsRead_(),orders={};
    existing.forEach(function(item){seen[item.imageFileId]=true;if(!item.overrideDate&&item.displayOrder>0)orders[item.displayOrder]=true;});
    var candidates=[],scanned=0,foundNumbers={};
    while(files.hasNext()&&scanned<1000){
      var file=files.next();scanned++;
      if(file.isTrashed())continue;
      var match=/^CI_(\d{3,4})\.(png|jpe?g|webp)$/i.exec(file.getName());if(!match)continue;
      var n=Number(match[1]);if(n<1||n>370)continue;
      if(foundNumbers[n])return cneQuizResponseError_('DUPLICATE_NUMBERED_IMAGE','Multiple files with order '+n+' exist in the Clinical Insight Images folder. Keep only one CI_'+match[1]+' file.');
      foundNumbers[n]=true;
      if(seen[file.getId()]||orders[n])continue;
      if(['image/png','image/jpeg','image/webp'].indexOf(String(file.getMimeType()||'').toLowerCase())<0||file.getSize()<1||file.getSize()>3*1024*1024)continue;
      candidates.push({id:file.getId(),n:n});orders[n]=true;
    }
    if(files.hasNext())return cneQuizResponseError_('FOLDER_TOO_LARGE','Folder contains over 1,000 files. Contact the administrator.');
    candidates.sort(function(a,b){return a.n-b.n;});
    var sh=cneQuizSheet_('Clinical_Insights'),now=new Date();
    candidates.forEach(function(v){newRows.push(['CI-'+Utilities.getUuid(),v.id,v.n,'NO','',now,fresh.session.employeeId,now]);});
    if(newRows.length)cneWriteHeaderRows_(sh,CNE_SHEET_HEADERS['Clinical_Insights'],newRows,sh.getLastRow()+1);
    return {success:true,data:{added:newRows.length,scanned:scanned,requiresReview:true}};
  }finally{lock.releaseLock();}
}
// Two priority tiers: resume-state is small and fast, while the dashboard
// aggregates Question Bank + leaderboard + progress + insight in the background.
// Both endpoints check the authenticated session server-side.
function handleGetQuizHomeCore(params,session){
  if(cneQuizSession_(session))return cneQuizResponseError_('UNAUTHORIZED',cneQuizSession_(session));
  var activeRecord=cneQuizFindActiveAttempt_(session.employeeId);
  return {success:true,data:{activeAttempt:activeRecord?cneQuizAttemptPayload_(activeRecord):null}};
}
function handleGetQuizHomeDashboard(params,session){
  if(cneQuizSession_(session))return cneQuizResponseError_('UNAUTHORIZED',cneQuizSession_(session));
  var started=Date.now(),summary=cneQuizUnitSummary_();if(!summary.success)return summary;
  cneQuizPerf_('dashboard summary',started);started=Date.now();
  var leaderboard=cneQuizLeaderboard_(30);cneQuizPerf_('dashboard leaderboard',started);started=Date.now();
  var progress=cneQuizMyProgress_(session.employeeId);cneQuizPerf_('dashboard progress',started);started=Date.now();
  var insight=cneClinicalInsightToday_();cneQuizPerf_('dashboard insight',started);
  return {success:true,data:{units:summary.data.units,total:summary.data.total,imageCount:summary.data.imageCount,formatCounts:summary.data.formatCounts,
    leaderboard:leaderboard,myProgress:progress,clinicalInsight:insight}};
}
function handleStartQuizScored(params,session){
  if(cneQuizSession_(session))return cneQuizResponseError_('UNAUTHORIZED','Sign in to start a scored quiz.');
  var count=Number(params.questionCount),units=Array.isArray(params.units)?params.units.map(cneQuizCell_):[];
  var responseFormat=cneQuizFormatParam_(params.responseFormat||'ALL');
  if(!responseFormat)return cneQuizResponseError_('INVALID_FORMAT','Invalid response format.');
  if(!Number.isInteger(count)||count<1||count>50)return cneQuizResponseError_('INVALID_COUNT','Select 1 to 50 questions.');
  if(units.length>100||units.some(function(u){return u.length>150;}))return cneQuizResponseError_('INVALID_UNIT','Invalid unit selection.');
  var quizStart57=Date.now();
  var pool=cneQuizApprovedPool_(null,units);if(!pool.success)return pool;
  cneQuizPerf_('start approved pool',quizStart57);quizStart57=Date.now();
  var valid=Object.create(null);pool.questions.forEach(function(q){valid[cneQuizCell_(q.unit)]=true;});
  if(units.some(function(u){return !valid[u];}))return cneQuizResponseError_('INVALID_UNIT','Selected unit is no longer available.');
  var candidates=pool.questions.filter(function(q){return (!units.length||units.indexOf(q.unit)>=0)&&(responseFormat==='ALL'||q.responseFormat===responseFormat);});
  // Check real private Drive availability only on the shortlisted IMAGE candidates,
  // avoiding one Drive API request per Question Bank row.
  var selectionStarted=Date.now(),chosen=cneQuizPick_(candidates,units,count,responseFormat);
  cneQuizPerf_('scored selection',selectionStarted,'candidates='+candidates.length);
  var checked=Object.create(null),usable=[];
  function addQuestion(q){if(checked[q.questionId])return;checked[q.questionId]=true;if(cneQuizImageEligible_(q))usable.push(q);}
  chosen.forEach(addQuestion);
  if(usable.length<count){var others=cneQuizShuffle_(candidates.slice());for(var k=0;k<others.length&&usable.length<count;k++)addQuestion(others[k]);}
  if(usable.length<count)return cneQuizResponseError_('NOT_ENOUGH_QUESTIONS','Only '+usable.length+' valid approved questions are available for this selection. Select fewer questions.');
  var picked=cneQuizPick_(usable,units,count,responseFormat),ids=picked.map(function(q){return q.questionId;});
  cneQuizPerf_('start selection and eligibility',quizStart57);quizStart57=Date.now();
  var lock=LockService.getScriptLock();if(!lock.tryLock(10000))return cneQuizResponseError_('SERVER_BUSY','Try again.');
  try{
    cneQuizPerf_('start lock wait',quizStart57);quizStart57=Date.now();
    var fresh=refreshMutationSession(session);if(!fresh.success)return fresh;
    cneQuizPerf_('start fresh session',quizStart57);quizStart57=Date.now();
    var sh=cneQuizSheet_('Quiz_Attempts');
    if(cneQuizFindActiveAttempt_(session.employeeId))return cneQuizResponseError_('QUIZ_ACTIVE','You have an unfinished scored quiz. Resume or cancel it first.');
    cneQuizPerf_('start active check',quizStart57);quizStart57=Date.now();
    var now=new Date(),id='QUIZ-'+Utilities.getUuid();
    cneWriteHeaderRows_(sh,CNE_QUIZ_ATTEMPTS_HEADERS_,[[id,session.employeeId,cneQuizEmployeeName_(session.employeeId),
      JSON.stringify({units:units,responseFormat:responseFormat}),JSON.stringify(ids),picked.length,'IN_PROGRESS',now,now,'','','','',
      JSON.stringify({keyHash:cneQuizKeyHash_(picked)}),cneQuizEncode_([]),0]],sh.getLastRow()+1);
    cneQuizPerf_('start attempt write',quizStart57);
    return {success:true,data:{attemptId:id,units:units,responseFormat:responseFormat,questionCount:picked.length,
      questionIds:ids,answeredCount:0,committedCount:0,answers:{},status:'IN_PROGRESS'}};
  }finally{lock.releaseLock();}
}
function cneQuizEmployeeName_(employeeId){
  try{var officer=findOfficerByIdFresh_(employeeId);return String((officer&&(officer.name||officer.fullName||officer.officerName))||employeeId);}catch(e){return employeeId;}
}
/** Load a whole scored batch in one request. Next batch can be preloaded while
 * answering current batch; never exposes keys or explanations.
 */
function handleGetQuizScoredBatch(params,session){
  if(cneQuizSession_(session))return cneQuizResponseError_('UNAUTHORIZED','Login required.');
  var a=cneQuizFindAttempt_(params.attemptId,session.employeeId);
  if(!a)return cneQuizResponseError_('NOT_FOUND','Quiz attempt not found.');
  if(cneQuizCell_(a.row[6])!=='IN_PROGRESS')return cneQuizResponseError_('QUIZ_CLOSED','Quiz is no longer active.');
  var start=Number(params.start),committed=Number(a.row[15])||0;
  if(!Number.isInteger(start)||start<0||start>=a.ids.length||start%CNE_QUIZ_BATCH_SIZE_!==0)
    return cneQuizResponseError_('INVALID_BATCH','Invalid question batch.');
  // One future batch may be prefetched, but not a full quiz in one unaudited request.
  if(start<committed || start>committed+CNE_QUIZ_BATCH_SIZE_)
    return cneQuizResponseError_('INVALID_BATCH','Finish the current batch before loading another.');
  var ids=a.ids.slice(start,Math.min(start+CNE_QUIZ_BATCH_SIZE_,a.ids.length));
  var pool=cneQuizApprovedPool_(a.ids);if(!pool.success)return pool;
  var lookup={};pool.questions.forEach(function(q){lookup[q.questionId]=q;});
  if(!cneQuizAttemptKeysValid_(a,lookup))return cneQuizResponseError_('QUESTION_CHANGED','Question keys changed during this quiz. Contact the administrator.');
  var items=[];
  for(var i=0;i<ids.length;i++){
    var q=lookup[ids[i]];
    if(!q)return cneQuizResponseError_('QUESTION_UNAVAILABLE','An approved question is unavailable. Contact the administrator.');
    if(!cneQuizImageEligible_(q))return cneQuizResponseError_('IMAGE_UNAVAILABLE','Required clinical image is not accessible: '+q.questionId);
    items.push(cneQuizSafeQuestion_(q,false));
  }
  return {success:true,data:{start:start,total:a.ids.length,questions:items}};
}
/** Commit precisely the next batch, not editable individual responses. Safe retry
 * of identical batch is idempotent and never creates extra rows.
 */
function handleSaveQuizScoredBatch(params,session){
  if(cneQuizSession_(session))return cneQuizResponseError_('UNAUTHORIZED','Login required.');
  var start=Number(params.start),choices=params.answers;
  if(!Number.isInteger(start)||start<0||start%CNE_QUIZ_BATCH_SIZE_!==0||!Array.isArray(choices)||!choices.length||choices.length>CNE_QUIZ_BATCH_SIZE_||
    choices.some(function(c){return typeof c!=='string'||c.length>24;}))return cneQuizResponseError_('INVALID_BATCH','Invalid batch response.');
  var lock=LockService.getScriptLock();if(!lock.tryLock(10000))return cneQuizResponseError_('SERVER_BUSY','Try again.');
  try{
    var fresh=refreshMutationSession(session);if(!fresh.success)return fresh;
    var a=cneQuizFindAttempt_(params.attemptId,session.employeeId);if(!a)return cneQuizResponseError_('NOT_FOUND','Attempt not found.');
    var status=cneQuizCell_(a.row[6]),committed=Number(a.row[15])||0,old;
    try{old=cneQuizDecode_(a.row[14],committed);}catch(e){return cneQuizResponseError_('INVALID_STATE',e.message);}
    if(start>=a.ids.length||choices.length!==Math.min(CNE_QUIZ_BATCH_SIZE_,a.ids.length-start))return cneQuizResponseError_('INVALID_BATCH','Submit every question in the batch.');
    if(status==='CANCELLED')return cneQuizResponseError_('QUIZ_CLOSED','Quiz was cancelled.');
    var newChoices=choices.map(function(c){return c.toUpperCase().replace(/\s+/g,'');});
    if(start<committed){
      if(start+newChoices.length<=committed&&old.slice(start,start+newChoices.length).join('|')===newChoices.join('|'))
        return {success:true,data:{saved:true,committedCount:committed,alreadySaved:true}};
      return cneQuizResponseError_('BATCH_LOCKED','This batch is already submitted.');
    }
    if(status!=='IN_PROGRESS'||start!==committed)return cneQuizResponseError_('OUT_OF_ORDER','Finish the earlier batch first.');
    var pool=cneQuizApprovedPool_(a.ids);if(!pool.success)return pool;
    var byId={};pool.questions.forEach(function(q){byId[q.questionId]=q;});
    if(!cneQuizAttemptKeysValid_(a,byId))return cneQuizResponseError_('QUESTION_CHANGED','Question answer keys or options changed during this quiz. Contact administrator.');
    for(var i=0;i<newChoices.length;i++){
      var q=byId[a.ids[start+i]];
      if(!q||!cneQuizResponseValid_(q,newChoices[i]))return cneQuizResponseError_('INVALID_ANSWER','Invalid response for '+a.ids[start+i]);
    }
    var combined=old.concat(newChoices);
    cneUpdateHeaderFields_(a.sheet,a.rowNum,{'Answers_Encoded':cneQuizEncode_(combined),'Committed_Count':combined.length,'Updated_At':new Date()},a.layout);
    return {success:true,data:{saved:true,committedCount:combined.length,alreadySaved:false}};
  }finally{lock.releaseLock();}
}
function handleCompleteQuizScored(params,session){
  if(cneQuizSession_(session))return cneQuizResponseError_('UNAUTHORIZED','Login required.');
  var lock=LockService.getScriptLock();if(!lock.tryLock(10000))return cneQuizResponseError_('SERVER_BUSY','Try again.');
  try{
    var fresh=refreshMutationSession(session);if(!fresh.success)return fresh;
    var a=cneQuizFindAttempt_(params.attemptId,session.employeeId);if(!a)return cneQuizResponseError_('NOT_FOUND','Quiz attempt not found.');
    if(cneQuizCell_(a.row[6])==='COMPLETED')return handleGetQuizScoredResult(params,session);
    if(cneQuizCell_(a.row[6])!=='IN_PROGRESS')return cneQuizResponseError_('QUIZ_CLOSED','Attempt not open.');
    var answers=cneQuizSavedAnswers_(a),pool=cneQuizApprovedPool_(a.ids);if(!pool.success)return pool;
    var byId={};pool.questions.forEach(function(q){byId[q.questionId]=q;});
    if(!cneQuizAttemptKeysValid_(a,byId))return cneQuizResponseError_('QUESTION_CHANGED','Question keys changed during this quiz. Contact administrator.');
    var invalid=a.ids.filter(function(id){return !byId[id]||!cneQuizResponseValid_(byId[id],answers[id]||'');});
    if(invalid.length)return cneQuizResponseError_('INCOMPLETE','Please answer all '+a.ids.length+' questions before completing.');
    var scoreStarted=Date.now(),results={},correct=0;
    a.ids.forEach(function(id){var scored=cneQuizScore_(byId[id],answers[id]);results[id]=scored.correct;correct+=scored.points;});
    cneQuizPerf_('scored calculation',scoreStarted,'questions='+a.ids.length);
    var now=new Date(),n=a.ids.length;
    cneUpdateHeaderFields_(a.sheet,a.rowNum,{'Status':'COMPLETED','Updated_At':now,'Completed_At':now,'Correct_Count':correct,
      'Wrong_Count':n-correct,'Percentage':Math.round(correct/n*1000)/10,'Result_JSON':JSON.stringify({results:results,keyHash:cneQuizKeyHash_(a.ids.map(function(id){return byId[id];})),learningTopics:a.ids.map(function(id){return [String(byId[id].unit||'').slice(0,150),String(byId[id].topic||'').slice(0,150)];})})},a.layout);
    cneQuizClearHomeCaches_();
    // Read back the committed row while still under the shared lock. Avoid a
    // second TextFinder and header discovery, but retain commit/identity checks.
    var saved=cneReadHeaderRows_(a.sheet,CNE_QUIZ_ATTEMPTS_HEADERS_,a.rowNum,1,a.layout)[0];
    if(cneQuizCell_(saved[0])!==cneQuizCell_(a.row[0])||cneQuizCell_(saved[1])!==cneQuizCell_(session.employeeId)||cneQuizCell_(saved[6])!=='COMPLETED')
      return cneQuizResponseError_('INVALID_STATE','Could not confirm the completed quiz. Reopen your saved result.');
    return cneQuizBuildResult_({row:saved,ids:cneQuizParseJson_(saved[4],[])},pool);
  }finally{lock.releaseLock();}
}
function handleGetQuizScoredResult(params,session){
  if(cneQuizSession_(session))return cneQuizResponseError_('UNAUTHORIZED','Login required.');
  var a=cneQuizFindAttempt_(params.attemptId,session.employeeId);
  if(!a)return cneQuizResponseError_('NOT_FOUND','Attempt not found.');
  if(cneQuizCell_(a.row[6])!=='COMPLETED')return cneQuizResponseError_('QUIZ_NOT_COMPLETED','Results are available after completion.');
  var pool=cneQuizApprovedPool_(a.ids);if(!pool.success)return pool;
  return cneQuizBuildResult_(a,pool);
}
/** Internal only: called after owner and completion checks. */
function cneQuizBuildResult_(a,pool){
  var byId=Object.create(null);pool.questions.forEach(function(q){byId[q.questionId]=q;});
  var stored=cneQuizParseJson_(a.row[13],{});
  if(stored.keyHash&&!cneQuizAttemptKeysValid_(a,byId))return cneQuizResponseError_('QUESTION_CHANGED','Question Bank has changed since scoring; contact administrator for historical review.');
  var answers=cneQuizSavedAnswers_(a),review=[],unitScores={},formatScores={};
  for(var i=0;i<a.ids.length;i++){
    var id=a.ids[i],q=byId[id];if(!q)return cneQuizResponseError_('QUESTION_UNAVAILABLE','A completed quiz question is no longer available.');
    var answer=answers[id]||'',unit=cneQuizCell_(q.unit)||'Unspecified Unit',f=q.responseFormat||'SINGLE_SELECT';
    if(!unitScores[unit])unitScores[unit]={unit:unit,total:0,correct:0,wrong:0};
    if(!formatScores[f])formatScores[f]={responseFormat:f,total:0,correct:0,wrong:0};
    var yes=cneQuizScore_(q,answer).correct;
    [unitScores[unit],formatScores[f]].forEach(function(x){x.total++;if(yes)x.correct++;else x.wrong++;});
    review.push({question:cneQuizSafeQuestion_(q,true),selectedOption:answer,correct:yes});
  }
  return {success:true,data:{attemptId:a.row[0],correct:Number(a.row[10])||0,wrong:Number(a.row[11])||0,total:a.ids.length,
    percentage:Number(a.row[12])||0,review:review,
    unitScores:Object.keys(unitScores).sort().map(function(x){return unitScores[x];}),
    formatScores:CNE_QUIZ_FORMATS_.filter(function(x){return formatScores[x];}).map(function(x){return formatScores[x];})}};
}
function cneQuizFindActiveAttempt_(employeeId){
  var activeStarted57=Date.now();
  var sh=cneQuizSheet_('Quiz_Attempts');if(sh.getLastRow()<2)return null;
  // Find only this employee's entries, rather than transferring the full attempts table.
  var layout=cneHeaderLayout_(sh,CNE_QUIZ_ATTEMPTS_HEADERS_);
  cneQuizPerf_('active attempt layout',activeStarted57);activeStarted57=Date.now();
  var cells=sh.getRange(2,layout.positions[1]+1,sh.getLastRow()-1,1).createTextFinder(String(employeeId)).matchEntireCell(true).findAll();
  cneQuizPerf_('active attempt employee search',activeStarted57);
  var started=Date.now(),spans=cneQuizAttemptSpans_(cells);
  for(var i=spans.length-1;i>=0;i--){
    var span=spans[i],statuses=sh.getRange(span.start,layout.positions[6]+1,span.end-span.start+1,1).getValues();
    for(var j=span.rows.length-1;j>=0;j--){
      var row=span.rows[j];
      if(cneQuizCell_(statuses[row-span.start][0])==='IN_PROGRESS'){
        var activeLookup57=Date.now();
        var found=cneQuizFindAttempt_(sh.getRange(row,layout.positions[0]+1).getValue(),employeeId);
        cneQuizPerf_('active attempt record lookup',activeLookup57);
        cneQuizPerf_('active attempt',started,'matches='+cells.length);
        return found&&cneQuizCell_(found.row[6])==='IN_PROGRESS'?found:null;
      }
    }
  }
  cneQuizPerf_('active attempt',started,'matches='+cells.length);
  return null;
}
function cneQuizHasActiveScored_(employeeId){return Boolean(cneQuizFindActiveAttempt_(employeeId));}
function handleCancelQuizScored(params,session){
  if(cneQuizSession_(session))return cneQuizResponseError_('UNAUTHORIZED','Login required.');
  var lock=LockService.getScriptLock();if(!lock.tryLock(10000))return cneQuizResponseError_('SERVER_BUSY','Try again.');
  try{
    var fresh=refreshMutationSession(session);if(!fresh.success)return fresh;
    var a=cneQuizFindAttempt_(params.attemptId,session.employeeId);
    if(!a)return cneQuizResponseError_('NOT_FOUND','Quiz attempt not found.');
    var status=cneQuizCell_(a.row[6]);
    if(status==='COMPLETED')return cneQuizResponseError_('QUIZ_CLOSED','A completed quiz cannot be cancelled.');
    if(status==='CANCELLED')return {success:true,data:{cancelled:true}};
    if(status!=='IN_PROGRESS')return cneQuizResponseError_('QUIZ_CLOSED','Attempt is no longer open.');
    cneUpdateHeaderFields_(a.sheet,a.rowNum,{'Status':'CANCELLED','Updated_At':new Date()},a.layout);
    // Retain the cancelled attempt for audit; cancelled answers never enter rankings.
    return {success:true,data:{cancelled:true}};
  }finally{lock.releaseLock();}
}
/** Fetch up to ten independent practice questions in one authenticated request.
 * No attempt, answer, score or practice history is written to Google Sheets.
 * Return the rolling unit counts and image position so the client can prefetch
 * the next group while maintaining balanced unit selection and image spacing.
 */
function handleGetQuizPracticeBatch(params,session){
  if(cneQuizSession_(session))return cneQuizResponseError_('UNAUTHORIZED','Login required.');
  if(cneQuizHasActiveScored_(session.employeeId))return cneQuizResponseError_('QUIZ_ACTIVE','Complete or cancel your scored quiz before opening Practice Quiz.');
  params=params||{};
  var units=Array.isArray(params.units)?params.units.map(cneQuizCell_):[];
  var responseFormat=cneQuizFormatParam_(params.responseFormat||'ALL');if(!responseFormat)return cneQuizResponseError_('INVALID_FORMAT','Invalid response format.');
  var exclude=Array.isArray(params.exclude)?params.exclude.map(cneQuizCell_):[];
  if(units.length>100||exclude.length>400||units.some(function(u){return u.length>150;})||exclude.some(function(id){return id.length>150;}))
    return cneQuizResponseError_('INVALID_PARAMS','Invalid practice question selection.');
  var requested=Number(params.answeredCount);
  if(!Number.isInteger(requested)||requested<0||requested>100000)return cneQuizResponseError_('INVALID_PARAMS','Invalid practice position.');
  var lastImageAt=Number(params.lastImageAt)||0;
  if(!Number.isInteger(lastImageAt)||lastImageAt<0||lastImageAt>requested)return cneQuizResponseError_('INVALID_PARAMS','Invalid image spacing position.');
  var supplied=params.unitCounts&&typeof params.unitCounts==='object'&&!Array.isArray(params.unitCounts)?params.unitCounts:{};
  var counts=Object.create(null);
  Object.keys(supplied).forEach(function(key){
    var value=Number(supplied[key]);
    if(key.length<=150&&Number.isInteger(value)&&value>=0&&value<=100000)counts[key]=value;
  });
  var pool=cneQuizApprovedPool_(null,units,exclude);if(!pool.success)return pool;
  var excluded=Object.create(null);exclude.forEach(function(id){if(id)excluded[id]=true;});
  var remaining=pool.questions.filter(function(q){return (!units.length||units.indexOf(cneQuizCell_(q.unit)||'Unspecified Unit')!==-1)&&!excluded[q.questionId]&&(responseFormat==='ALL'||q.responseFormat===responseFormat);});
  var seenFormats={SINGLE_SELECT:0,MULTI_SELECT:0,ORDERED_RESPONSE:0};
  if(responseFormat==='ALL')pool.questions.forEach(function(q){if(excluded[q.questionId])seenFormats[q.responseFormat||'SINGLE_SELECT']++;});
  var formatWeights={SINGLE_SELECT:0.5,MULTI_SELECT:0.3,ORDERED_RESPONSE:0.2};
  var items=[],limit=10;
  for(var i=0;i<limit&&remaining.length;i++){
    var candidates=remaining;
    // Prefer a clinical image after seven question positions without one.
    if(requested+i-lastImageAt>=7){
      var images=remaining.filter(function(q){return q.questionType==='IMAGE';});
      if(images.length)candidates=images;
    }
    if(responseFormat==='ALL'){
      var formatsAvailable=CNE_QUIZ_FORMATS_.filter(function(f){return candidates.some(function(q){return q.responseFormat===f;});});
      formatsAvailable.sort(function(a,b){return seenFormats[a]/formatWeights[a]-seenFormats[b]/formatWeights[b];});
      if(formatsAvailable.length)candidates=candidates.filter(function(q){return q.responseFormat===formatsAvailable[0];});
    }
    var byUnit=Object.create(null),names=[];
    candidates.forEach(function(q){
      var u=cneQuizCell_(q.unit)||'Unspecified Unit';
      if(!Object.prototype.hasOwnProperty.call(byUnit,u)){byUnit[u]=[];names.push(u);}
      byUnit[u].push(q);
    });
    var lowest=Math.min.apply(null,names.map(function(name){return counts[name]||0;}));
    var least=names.filter(function(name){return (counts[name]||0)===lowest;});
    var chosenUnit=least[Math.floor(Math.random()*least.length)];
    var group=byUnit[chosenUnit];
    var q=group[Math.floor(Math.random()*group.length)];
    if(!cneQuizImageEligible_(q)){remaining=remaining.filter(function(x){return x.questionId!==q.questionId;});i--;continue;}
    items.push(cneQuizSafeQuestion_(q,true));
    seenFormats[q.responseFormat||'SINGLE_SELECT']++;
    remaining=remaining.filter(function(candidate){return candidate.questionId!==q.questionId;});
    counts[chosenUnit]=(counts[chosenUnit]||0)+1;
    if(q.questionType==='IMAGE')lastImageAt=requested+i+1;
  }
  return {success:true,data:{questions:items,exhausted:items.length<limit,
    lastImageAt:lastImageAt,unitCounts:counts}};
}
function handleGetQuizImage(params,session){
  if(cneQuizSession_(session))return cneQuizResponseError_('UNAUTHORIZED','Login required.');
  var q=cneQuizFindQuestion_(cneQuizCell_(params.questionId));
  if(!q||q.questionType!=='IMAGE')return cneQuizResponseError_('NOT_FOUND','Approved image question not available.');
  if(params.attemptId){
    var a=cneQuizFindAttempt_(params.attemptId,session.employeeId);
    if(!a||a.ids.indexOf(q.questionId)===-1)return cneQuizResponseError_('FORBIDDEN','Image is not part of your scored quiz.');
  }
  var checked=cneQuestionImageCheck_(q.imageFileId,'BANK');
  if(!checked.success)return checked;
  return {success:true,data:{mimeType:checked.mimeType,base64Data:Utilities.base64Encode(checked.bytes)}};
}
/** No MailApp call, daily trigger, scheduled job, or dispatch endpoint until admin approval. */


// ZIP58C: isolated, admin-only archive. Never part of the operational question bank.
var CNE_AI_REJECTED_HEADERS_=['Archive_ID','Archived_UTC','Run_ID','CNE_ID','Topic','Slot','Question','Option_A','Option_B','Option_C','Option_D','Generator_Key','Verifier_Key','Rationale_A','Rationale_B','Rationale_C','Rationale_D','Objective','Generator_Level','Verifier_Level','Item_Verdict','Category','Severity','Item_Findings','Verifier_Reason','Batch_Reason','Batch_Findings','Batch_Category','Batch_Severity','Rejection_Type','Generation_Model','Verification_Model','Prompt_Version','Reference_Revision','Reference_Sources','Rejection_Stage','Attempt_ID'];
function cneAi58cArchiveRows_(ctx,review,issues,meta,key){
  // Only structured model data, never HTTP body, prompt, credential or session.
  var generated=Array.isArray(ctx.items)?ctx.items:[],reviews=review&&Array.isArray(review.questions)?review.questions:[],isVerification=meta.stage==='TOPIC_VERIFICATION';
  if(!isVerification)generated=reviews;
  if(isVerification&&cne61Version_(meta.promptVersion))generated=generated.filter(function(q){return reviews.some(function(v){return v&&v.slot===q.slot&&v.verdict==='REJECT';});});
  var stamp=new Date().toISOString(),all=Array.isArray(issues)?issues:[],sources=ctx.reference&&ctx.reference.sources||[];
  function clean(v,limit){if(v===null||v===undefined||typeof v==='object')return '';var s=String(v);if(key)s=s.split(key).join('[redacted]');return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,' ').slice(0,limit||3000);}
  function findingText(list){return list.map(function(f){return clean(f.code,80)+': '+clean(f.detail,1000);}).join('\n');}
  function category(f){var c=String(f.code||'');if(c==='KEY_MISMATCH')return 'ANSWER_KEY_MISMATCH';if(c==='COGNITIVE_MIX_FAIL'||c==='TOPIC_COGNITIVE_MIX')return 'COGNITIVE_LEVEL';if(c==='TOPIC_DUPLICATE_QUESTION'||c==='TOPIC_DUPLICATE_OPTIONS')return 'DUPLICATE';if(c==='EDUCATIONAL_REJECT'){if(/recall|cognitive|knowledge.level/i.test(f.detail||''))return 'COGNITIVE_LEVEL';if(/overlap|duplicate|same (clinical|rule|objective)|repetit/i.test(f.detail||''))return 'DUPLICATE_OBJECTIVE';if(/distractor/i.test(f.detail||''))return 'DISTRACTOR_QUALITY';if(/relevan|off.topic|coverage/i.test(f.detail||''))return 'TOPIC_COVERAGE';return 'EDUCATIONAL_REJECT';}if(c==='CLINICAL_REJECT'||c==='CLINICAL_OR_EDUCATIONAL_REJECT'){if(/outdated|obsolete|supersed/i.test(f.detail||''))return 'OUTDATED_GUIDANCE';if(/rationale.*(inconsisten|conflict|contradict)|answer.*rationale.*(mismatch|disagree)/i.test(f.detail||''))return 'RATIONALE_INCONSISTENCY';if(/ambigu|multiple (correct|defensible)|no unique/i.test(f.detail||''))return 'AMBIGUITY';if(/unsafe|harm|contraindicat/i.test(f.detail||''))return 'PATIENT_SAFETY';return c;}return c||'VALIDATION_REJECT';}
  var batchIssues=all.filter(function(f){return Number(f.slot)===0;}),batchCategories=Array.from(new Set(batchIssues.map(category))),batchRank=['NONE','MINOR','UNKNOWN','MAJOR','CRITICAL'],batchSeverity=batchIssues.reduce(function(v,f){return batchRank.indexOf(f.severity)>batchRank.indexOf(v)?f.severity:v;},'');
  return generated.slice(0,5).map(function(q,i){q=q&&typeof q==='object'?q:{};var slot=Number(q.slot),v=isVerification?reviews.filter(function(r){return r&&Number(r.slot)===slot;})[0]||{}:{},opts=q.options||{},r=v.rationales||{},m=String(v.reason||'').match(/^LEVEL=(KNOWLEDGE|APPLICATION|ANALYSIS)\s*;\s*SEVERITY=(NONE|MINOR|MAJOR|CRITICAL)/i),item=all.filter(function(f){return Number(f.slot)===slot&&slot>0;}),cats=item.map(category),rank=['NONE','MINOR','UNKNOWN','MAJOR','CRITICAL'],severity=item.reduce(function(s,f){return rank.indexOf(f.severity)>rank.indexOf(s)?f.severity:s;},m?m[2].toUpperCase():'');
    if(!item.length&&!isVerification)cats=['GENERATION_VALIDATION'];else if(!item.length&&v.verdict==='PASS')cats=['BATCH_ONLY'];else if(!item.length)cats=[meta.validation==='EDUCATIONAL_REJECT'?'EDUCATIONAL_UNSPECIFIED':'UNSPECIFIED_REVIEW'];
    var row=[meta.runId+':'+(cne61Version_(meta.promptVersion)?q.slot:i+1),stamp,meta.runId,ctx.cneId,ctx.topic,q.slot===undefined?'':q.slot,q.question,opts.A,opts.B,opts.C,opts.D,q.correctOption,v.correctOption,r.A,r.B,r.C,r.D,q.objective,cne61Version_(meta.promptVersion)?'':q.cognitiveLevel,cne61Version_(meta.promptVersion)?'':(m?m[1].toUpperCase():''),v.verdict||'',Array.from(new Set(cats)).join(' | '),severity,findingText(item),v.reason,meta.reason,findingText(all),batchCategories.join(' | '),batchSeverity,meta.validation,isVerification?ctx.generator:meta.model,isVerification?meta.model:'',meta.promptVersion,meta.referenceRevision,sources.join(' | '),meta.stage,meta.attemptId];
    return row.map(function(x){return clean(x,12000);});
  });
}
function cneAi58cArchiveReject_(ctx,review,issues,meta,key){
  if(!ctx||!ctx.cneId||!ctx.topic||!/^[a-f0-9]{32}$/.test(String(meta.runId||'')))return 'NOT_CAPTURED';
  var lock=null,locked=false;
  try{
    var rows=cneAi58cArchiveRows_(ctx,review,issues,meta,key);if(!rows.length)return 'NO_QUESTIONS';
    lock=LockService.getScriptLock();lock.waitLock(2500);locked=true;
    var ss=getSpreadsheet('CNE'),sheet=ss.getSheetByName('AI_Rejected_Questions'),headers=CNE_AI_REJECTED_HEADERS_;
    if(!sheet){sheet=ss.insertSheet('AI_Rejected_Questions');if(sheet.getMaxColumns()<headers.length)sheet.insertColumnsAfter(sheet.getMaxColumns(),headers.length-sheet.getMaxColumns());sheet.getRange(1,1,1,headers.length).setValues([headers]);sheet.setFrozenRows(1);}
    if(sheet.getLastRow()<1||sheet.getMaxColumns()<headers.length||JSON.stringify(sheet.getRange(1,1,1,headers.length).getValues()[0])!==JSON.stringify(headers))return 'ARCHIVE_SCHEMA_MISMATCH';
    var last=sheet.getLastRow();if(last>1&&sheet.getRange(2,3,last-1,1).createTextFinder(meta.runId).matchEntireCell(true).findNext())return 'ALREADY_ARCHIVED';
    if(last+rows.length>sheet.getMaxRows())sheet.insertRowsAfter(sheet.getMaxRows(),last+rows.length-sheet.getMaxRows());
    // Plain text, including AI-generated strings beginning with formula characters.
    var range=sheet.getRange(last+1,1,rows.length,headers.length);range.setNumberFormat('@');range.setValues(rows.map(function(row){return row.map(sanitizeCellInput);}));SpreadsheetApp.flush();return 'ARCHIVED';
  }catch(ignore){return 'ARCHIVE_WRITE_FAILED';}finally{if(locked)try{lock.releaseLock();}catch(ignore){}}
}
function handleGetAiRejectedQuestions_(params,session){
  var denied=requireAdmin(session);if(denied)return denied;
  var now=Date.now(),range=cneAi39Range_(params||{},now);if(!range)return {success:false,errorCode:'INVALID_RANGE',message:'Choose a valid date range of up to 366 days.'};
  try{var headers=CNE_AI_REJECTED_HEADERS_,sheet=getSpreadsheet('CNE').getSheetByName('AI_Rejected_Questions'),data={headers:headers,rows:[],startDate:range.startDate,endDate:range.endDate,retrievedAt:new Date(now).toISOString(),scannedRows:0,matchedRows:0,truncated:false};
    if(!sheet)return {success:true,data:data};
    if(sheet.getLastRow()<1||sheet.getMaxColumns()<headers.length||JSON.stringify(sheet.getRange(1,1,1,headers.length).getValues()[0])!==JSON.stringify(headers))return {success:false,errorCode:'ARCHIVE_SCHEMA_MISMATCH',message:'Archive headers do not match the installed schema.'};
    var last=sheet.getLastRow(),count=Math.min(25000,Math.max(0,last-1)),first=last-count+1;data.scannedRows=count;data.truncated=last-1>count;
    if(!count)return {success:true,data:data};
    var times=sheet.getRange(first,2,count,1).getValues(),matches=[];for(var i=0;i<count;i++){var at=new Date(times[i][0]).getTime();if(at>=range.from&&at<range.to)matches.push(first+i);}
    data.matchedRows=matches.length;data.truncated=data.truncated||matches.length>500;matches=matches.slice(-500);
    // Read selected contiguous blocks only; no scans of the operational question bank.
    for(var j=0;j<matches.length;){var begin=matches[j],end=begin;while(j+1<matches.length&&matches[j+1]===end+1&&end-begin<99){j++;end++;}var block=sheet.getRange(begin,1,end-begin+1,headers.length).getValues();block.forEach(function(row){data.rows.push(row.map(function(v){return v instanceof Date?v.toISOString():String(v==null?'':v);}));});j++;}
    data.rows.reverse();return {success:true,data:data};
  }catch(ignore){return {success:false,errorCode:'ARCHIVE_UNAVAILABLE',message:'Could not retrieve rejected questions. Check the archive Sheet and retry.'};}
}

// @cne-report-insert deleted-archive

// Version 1 Stage 3: opt-in learning projections and feedback. No automatic retrieval.
function cneLearningAggregate3_(rows) {
  var seen=Object.create(null),duplicates=Object.create(null),units=Object.create(null),topics=Object.create(null),questions=Object.create(null),trend=Object.create(null),valid=0,excluded=0,answered=0,correct=0;
  rows.forEach(function(r){var id=String(r[0]||'');if(seen[id])duplicates[id]=true;seen[id]=true;});
  function add(map,key,label,yes){if(!map[key])map[key]={label:label,total:0,correct:0,wrong:0};map[key].total++;map[key][yes?'correct':'wrong']++;}
  rows.forEach(function(r){
    var id=String(r[0]||''),ids=cneQuizParseJson_(r[4],null),state=cneQuizParseJson_(r[13],null),result=state&&state.results;
    if(!id||duplicates[id]||String(r[6])!=='COMPLETED'||!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||!result||typeof result!=='object'||Array.isArray(result)||ids.length!==Number(r[5])||ids.some(function(q){return typeof q!=='string'||!Object.prototype.hasOwnProperty.call(result,q)||typeof result[q]!=='boolean';})){excluded++;return;}
    var yesCount=ids.filter(function(q){return result[q];}).length;
    if(!cneValidScoreNumber1_(r[10])||!cneValidScoreNumber1_(r[11])||yesCount!==Number(r[10])||ids.length-yesCount!==Number(r[11])){excluded++;return;}
    valid++;var day=new Date(r[9]),month=isFinite(day.getTime())?Utilities.formatDate(day,'Asia/Kolkata','yyyy-MM'):'Unspecified date';
    ids.forEach(function(q,i){var yes=result[q],meta=Array.isArray(state.learningTopics)&&Array.isArray(state.learningTopics[i])?state.learningTopics[i]:[],unit=String(meta[0]||'Unspecified unit'),topic=String(meta[1]||'Unspecified topic');answered++;if(yes)correct++;
      add(units,unit,unit,yes);add(topics,JSON.stringify([unit,topic]),unit+' / '+topic,yes);add(questions,q,q,yes);add(trend,month,month,yes);});
  });
  function list(map){return Object.keys(map).map(function(k){return map[k];});}
  var items=list(questions).sort(function(a,b){return b.wrong-a.wrong||b.total-a.total;});
  return {validAttempts:valid,excludedAttempts:excluded,answered:answered,correct:correct,units:list(units),topics:list(topics),questions:items,trend:list(trend).sort(function(a,b){return a.label.localeCompare(b.label);})};
}
function cneLearningHistory3_(employeeId){
  var sh=cneQuizSheet_('Quiz_Attempts'),names=CNE_QUIZ_ATTEMPTS_HEADERS_,layout=cneHeaderLayout_(sh,names),rows=[];
  var hits=findExactRowsInColumn_(sh,layout.positions[1],employeeId,2).sort(function(a,b){return b-a;}),limit=500,selected=hits.slice(0,limit),spans=cneQuizAttemptSpans_(selected.map(function(n){return {getRow:function(){return n;}};}));
  spans.forEach(function(span){var block=cneReadHeaderRows_(sh,names,span.start,span.end-span.start+1,layout);span.rows.forEach(function(n){var r=block[n-span.start];if(normalizeEmpId(r[1])===normalizeEmpId(employeeId)&&String(r[6])==='COMPLETED')rows.push(r);});});
  var out=cneLearningAggregate3_(rows);out.truncated=hits.length>limit;out.scannedAttempts=selected.length;return out;
}
function handleQuizLearningTools3_(params,session){
  if(cneQuizSession_(session))return cneQuizResponseError_('UNAUTHORIZED','Login required.');
  if(cneQuizHasActiveScored_(session.employeeId))return cneQuizResponseError_('QUIZ_ACTIVE','Finish or cancel your scored quiz first.');
  if(params.mode==='ANALYSIS')return {success:true,data:cneLearningHistory3_(session.employeeId)};
  if(params.mode==='PRACTICE'){
    var ids=Array.isArray(params.ids)?Array.from(new Set(params.ids.map(cneQuizCell_))):[];
    if(!ids.length||ids.length>50||ids.some(function(id){return !id||id.length>150;}))return cneQuizResponseError_('INVALID_INPUT','Select 1–50 question IDs.');
    var pool=cneQuizApprovedPool_(ids);if(!pool.success)return pool;
    var byId=Object.create(null);pool.questions.forEach(function(q){byId[q.questionId]=q;});
    var questions=ids.filter(function(id){return byId[id]&&cneQuizImageEligible_(byId[id]);}).map(function(id){return cneQuizSafeQuestion_(byId[id],true);});
    return {success:true,data:{questions:questions,unavailable:ids.length-questions.length}};
  }
  return cneQuizResponseError_('INVALID_INPUT','Unknown learning operation.');
}
function handleLearningFeedback3_(p,session){
  if(cneQuizSession_(session))return cneQuizResponseError_('UNAUTHORIZED','Login required.');
  var question=p.kind==='QUESTION',app=p.kind==='APP';if(!question&&!app)return cneQuizResponseError_('INVALID_INPUT','Unknown feedback kind.');
  var name=question?'Question_Feedback':'App_Suggestions',names=CNE_SHEET_HEADERS[name];
  if(p.mode==='QUESTION_DETAIL'||p.mode==='CORRECT'){
    var reviewDenied=requireAdmin(session);if(reviewDenied)return reviewDenied;
    if(!question)return cneQuizResponseError_('INVALID_INPUT','Question report required.');
    return cneQuestionFeedbackReview109_(p,session);
  }
  if(p.mode==='LIST'){
    var denied=requireAdmin(session);if(denied)return denied;
    var sh=getOrCreateSheet(name),layout=cneHeaderLayout_(sh,names),last=sh.getLastRow(),offset=Math.max(0,Math.floor(Number(p.offset)||0)),end=last-offset,count=Math.max(0,Math.min(50,end-1));
    return {success:true,data:{headers:names,rows:count?cneReadHeaderRows_(sh,names,end-count+1,count,layout).reverse().map(function(r){return r.map(function(v){return v instanceof Date?v.toISOString():String(v==null?'':v);});}):[],hasMore:end-count>1}};
  }
  if(p.mode!=='SUBMIT'&&p.mode!=='REVIEW')return cneQuizResponseError_('INVALID_INPUT','Unknown feedback operation.');
  var id=String(p.id||'');if(!/^[a-zA-Z0-9_-]{16,100}$/.test(id))return cneQuizResponseError_('INVALID_INPUT','Invalid submission ID.');
  if(p.mode==='REVIEW'){var denied2=requireAdmin(session);if(denied2)return denied2;}
  var lock=LockService.getScriptLock();if(!lock.tryLock(10000))return cneQuizResponseError_('SERVER_BUSY','Try again.');
  try{
    var fresh=refreshMutationSession(session);if(!fresh.success)return fresh;
    if(p.mode==='REVIEW'){var admin=requireAdmin(fresh.session);if(admin)return admin;}
    var actor=normalizeEmpId(session.employeeId),sheet=getOrCreateSheet(name),m=cneHeaderLayout_(sheet,names),matches=findExactRowsInColumn_(sheet,m.positions[0],id,2),existing=matches.length===1?cneReadHeaderRows_(sheet,names,matches[0],1,m)[0]:null;
    if(matches.length>1)return cneQuizResponseError_('INVALID_STATE','Duplicate feedback ID.');
    if(p.mode==='REVIEW'){
      var allowed=question?['Pending','Under review','Accepted','Rejected','Resolved']:['New','Under review','Planned','Completed','Closed'],status=String(p.status||''),response=String(p.response||'').trim();
      if(!existing||allowed.indexOf(status)<0||response.length>4000||((status==='Rejected'||status==='Resolved'||status==='Closed')&&!response))return cneQuizResponseError_('INVALID_INPUT','Select a valid status and provide a response for closed/rejected/resolved items.');
      cneUpdateHeaderFields_(sheet,matches[0],{'Status':status,'Admin_Response':sanitizeCellInput(response),'Reviewed_By':actor,'Reviewed_At':new Date()},m);return {success:true,data:{id:id}};
    }
    if(existing)return normalizeEmpId(existing[2])===actor?{success:true,data:{id:id,alreadySaved:true}}:cneQuizResponseError_('FORBIDDEN','Feedback ID already used.');
    var category=String(p.category||''),comments=String(p.comments||'').trim(),categories=question?['Incorrect answer','Incorrect rationale','Outdated clinical guidance','Ambiguous question','Spelling or formatting','Other suggestion']:['Feature suggestion','Application problem','User interface improvement','General feedback'];
    if(categories.indexOf(category)<0||!comments||comments.length>4000)return cneQuizResponseError_('INVALID_INPUT','Select a category and enter 1–4000 characters.');
    var row;
    if(question){
      if(cneQuizHasActiveScored_(actor))return cneQuizResponseError_('QUIZ_ACTIVE','Submit feedback after the scored quiz.');
      var qid=String(p.questionId||''),source=String(p.source||''),attemptId=String(p.attemptId||''),version=String(p.version||''),url=String(p.referenceUrl||'').trim();
      if(!qid||qid.length>150||!/^[a-f0-9]+:[0-9]+$/.test(version)||url.length>1000||(url&&!/^https?:\/\/[^\s]+$/i.test(url))||['PRACTICE','SCORED'].indexOf(source)<0)return cneQuizResponseError_('INVALID_INPUT','Invalid question report.');
      if(source==='SCORED'){var a=cneQuizFindAttempt_(attemptId,actor);if(!a||String(a.row[6])!=='COMPLETED'||a.ids.indexOf(qid)<0)return cneQuizResponseError_('FORBIDDEN','Completed question not found in your attempt.');}
      else {attemptId='';if(!cneQuizFindQuestion_(qid))return cneQuizResponseError_('QUESTION_UNAVAILABLE','Question is no longer approved or available.');}
      row=[id,new Date().toISOString(),actor,qid,version,source,attemptId,category,comments,url,'Pending','','',''];
    }else row=[id,new Date().toISOString(),actor,category,String(p.page||'').slice(0,100),comments,'New','','',''];
    cneAppendHeaderRows_(sheet,names,[row.map(sanitizeCellInput)],m);SpreadsheetApp.flush();
    var confirmed=findExactRowsInColumn_(sheet,m.positions[0],id,2);if(confirmed.length!==1)return cneQuizResponseError_('SAVE_UNCERTAIN','Retry the same submission.');
    return {success:true,data:{id:id}};
  }finally{lock.releaseLock();}
}

// V1.0.9: administrator-only, targeted Question_Index corrections. No new route or sheet.
function cneQuestionReviewEditable109_(){
  return ['Question_Text','Option_A','Option_B','Option_C','Option_D','Option_E','Option_F','Correct_Answer','Explanation_Rationale'];
}
function cneQuestionReviewContent109_(fields){
  var out={};cneQuestionReviewEditable109_().forEach(function(k){out[k]=fields[k];});return out;
}
function cneQuestionReviewRecord109_(sheet,id){
  if(!sheet||!id||id.length>150)return null;
  var names=CNE_SHEET_HEADERS.Question_Index,m=cneHeaderLayout_(sheet,names);if(!cneHybridBankFields_(sheet,m.headerRow).success)return null;var hits=findExactRowsInColumn_(sheet,m.positions[0],id,2);
  if(hits.length!==1)return null;
  var row=cneReadHeaderRows_(sheet,names,hits[0],1,m)[0],fields={};
  names.forEach(function(n,i){var v=row[i];fields[n]=v instanceof Date?v.toISOString():String(v==null?'':v);});
  if(cneQuizCell_(fields.Question_ID)!==id)return null;
  return {fields:fields,version:wardLevelSubmissionDigest_(fields),layout:m,rowNum:hits[0]};
}
function cneQuestionReviewCandidate109_(fields){
  var names=CNE_SHEET_HEADERS.Question_Index,row=names.map(function(n){return fields[n]||'';}),cols=cneHybridBankFields_(null,names).cols;
  var q=cneHybridBankCandidate_(row,cols,0);q.options.E=String(fields.Option_E||'');q.options.F=String(fields.Option_F||'');
  var check=cneQuizValidate_(q);if(check.valid){q.responseFormat=check.format;q.orderedItems=check.orderedItems;}
  return {question:q,check:check};
}
function cneQuestionFeedbackReview109_(p,session){
  var denied=requireAdmin(session);if(denied)return denied;
  var id=String(p.id||''),questionId=String(p.questionId||'');
  if(!/^[a-zA-Z0-9_-]{16,100}$/.test(id)||!questionId||questionId.length>150)return cneQuizResponseError_('INVALID_INPUT','Invalid feedback or question identity.');
  var correcting=p.mode==='CORRECT',lock=null;
  if(correcting){lock=LockService.getScriptLock();if(!lock.tryLock(10000))return cneQuizResponseError_('SERVER_BUSY','Try again.');}
  try{
    if(correcting){var fresh=refreshMutationSession(session);if(!fresh.success)return fresh;var denied2=requireAdmin(fresh.session);if(denied2)return denied2;}
    var names=CNE_SHEET_HEADERS.Question_Feedback,feedback=getOrCreateSheet('Question_Feedback'),fm=cneHeaderLayout_(feedback,names),matches=findExactRowsInColumn_(feedback,fm.positions[0],id,2);
    if(matches.length!==1)return cneQuizResponseError_('NOT_FOUND','Feedback is missing or duplicated.');
    var report=cneReadHeaderRows_(feedback,names,matches[0],1,fm)[0];
    if(String(report[3])!==questionId)return cneQuizResponseError_('INVALID_INPUT','Feedback does not belong to this question.');
    var bank=cneHybridQuestionBankSheet_(),rec=cneQuestionReviewRecord109_(bank,questionId);
    if(!rec)return cneQuizResponseError_('QUESTION_UNAVAILABLE','Question ID missing or duplicated in the bank. You can still save a feedback review.');
    if(!correcting){
      var related=findExactRowsInColumn_(feedback,fm.positions[3],questionId,2).map(function(n){return cneReadHeaderRows_(feedback,names,n,1,fm)[0];}).filter(function(r){return String(r[3])===questionId;}).map(function(r){return r.map(function(v){return v instanceof Date?v.toISOString():String(v==null?'':v);});});
      var image=null,imageError='';
      if(String(rec.fields.Question_Type).trim().toUpperCase()==='IMAGE'){
        var checked=cneQuestionImageCheck_(rec.fields.Image_Drive_File_ID,'BANK');
        if(checked.success)image={mimeType:checked.mimeType,base64Data:Utilities.base64Encode(checked.bytes)};else imageError=checked.message||'Image unavailable.';
      }
      return {success:true,data:{fields:cneQuestionReviewContent109_(rec.fields),version:rec.version,related:related,image:image,imageError:imageError}};
    }
    if(p.version!==rec.version)return cneQuizResponseError_('QUESTION_CHANGED','Question changed since retrieval. Reload and review the current version.');
    var edits=p.edits,editable=cneQuestionReviewEditable109_(),next=Object.assign({},rec.fields),changes={};
    if(!edits||typeof edits!=='object'||Array.isArray(edits)||Object.keys(edits).some(function(k){return editable.indexOf(k)<0||typeof edits[k]!=='string'||edits[k].length>12000;}))return cneQuizResponseError_('INVALID_INPUT','Only supported question fields can be corrected (maximum 12,000 characters per field).');
    Object.keys(edits).forEach(function(k){var value=edits[k].trim();if(value!==String(rec.fields[k]).trim()){next[k]=value;changes[k]=sanitizeCellInput(value);}});
    if(!Object.keys(changes).length)return cneQuizResponseError_('INVALID_INPUT','No question changes. Use Save review only.');
    if(Object.prototype.hasOwnProperty.call(changes,'Correct_Answer')){next.Correct_Answer=cneQuizTokens_(next.Correct_Answer).join(',');changes.Correct_Answer=next.Correct_Answer;}
    var candidate=cneQuestionReviewCandidate109_(next);
    if(!candidate.check.valid)return cneQuizResponseError_('INVALID_INPUT',candidate.check.reason);
    // Preserve formula cells rather than silently replacing an imported formula.
    var range=bank.getRange(rec.rowNum,1,1,rec.layout.width),formulas=range.getFormulas()[0];
    if(Object.keys(changes).some(function(k){return Boolean(formulas[rec.layout.positions[rec.layout.names.indexOf(k)]]);}))return cneQuizResponseError_('INVALID_STATE','A corrected field contains a formula. Correction refused to preserve source data.');
    var response=String(p.response||'').trim(),resolve=p.resolve===true;
    if(response.length>4000||(resolve&&!response))return cneQuizResponseError_('INVALID_INPUT','Enter an administrator response to resolve feedback.');
    var actor=normalizeEmpId(session.employeeId),now=new Date(),revisionId='REV-'+Utilities.getUuid();
    // Preserve all classification fields. Revision time is stored in Audit_Log only.
    var detail=JSON.stringify({revisionId:revisionId,questionId:questionId,feedbackId:id,before:cneQuestionReviewContent109_(rec.fields),after:cneQuestionReviewContent109_(next)});
    if(detail.length>45000)return cneQuizResponseError_('INVALID_INPUT','Revision is too large to archive safely in the existing Audit Log. No changes saved.');
    // Strict write-ahead archive. If archival fails, the bank is not changed.
    var auditNames=CNE_SHEET_HEADERS.Audit_Log,audit=getOrCreateSheet('Audit_Log'),am=cneHeaderLayout_(audit,auditNames),auditRow=audit.getLastRow()+1;
    cneAppendHeaderRows_(audit,auditNames,[[now.toISOString(),'QUESTION_BANK_REVISION_109',actor,detail,'PREPARED']],am);SpreadsheetApp.flush();
    var proof=cneReadHeaderRows_(audit,auditNames,auditRow,1,am)[0];
    if(String(proof[3])!==detail)return cneQuizResponseError_('SAVE_UNCERTAIN','Could not confirm revision archive. Bank was not changed.');
    // Serialize administrator writes; do not inspect or modify quiz attempts.
    try{cneUpdateHeaderFields_(bank,rec.rowNum,changes,rec.layout);SpreadsheetApp.flush();}
    finally{_executionQuizApprovedPool_=null;_executionQuizScopedPools_=Object.create(null);try{CacheService.getScriptCache().remove('cne_quiz_unit_summary_v4_'+getQuestionBankSpreadsheetId_());}catch(ignore){}}
    var saved=cneQuestionReviewRecord109_(bank,questionId);
    if(!saved||Object.keys(changes).some(function(k){return String(saved.fields[k])!==String(next[k])&&String(saved.fields[k])!==String(changes[k]);}))return cneQuizResponseError_('SAVE_UNCERTAIN','Question save could not be confirmed. Reload the current question before retrying.');
    var warning='';try{cneUpdateHeaderFields_(audit,auditRow,{'Status':'SUCCESS'},am);SpreadsheetApp.flush();}catch(e){warning='Correction saved; revision archive remains PREPARED. ';}
    var reviewSaved=false;
    if(resolve){try{cneUpdateHeaderFields_(feedback,matches[0],{'Status':'Resolved','Admin_Response':sanitizeCellInput(response),'Reviewed_By':actor,'Reviewed_At':now},fm);SpreadsheetApp.flush();reviewSaved=true;}catch(e){warning+='Correction saved; feedback resolution could not be confirmed. Refresh and use Save review only.';}}
    return {success:true,data:{id:id,revisionId:revisionId,reviewSaved:reviewSaved,warning:warning,fields:cneQuestionReviewContent109_(saved.fields),version:saved.version,reviewedBy:actor,reviewedAt:now.toISOString()}};
  }catch(e){return cneQuizResponseError_(correcting?'SAVE_UNCERTAIN':'RETRIEVAL_FAILED',correcting?'Correction could not be confirmed. Reload the question and feedback before retrying.':'Could not retrieve question details. Retry or save feedback review only.');}
  finally{if(lock)lock.releaseLock();}
}
