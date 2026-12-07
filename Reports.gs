// @cne-report-section ward-outcomes
/**
 * Admin-Only: Ward-Level CNE Outcome Report
 * Batched, single-call report generator:
 * - Authoritative Area master (ACTIVE areas drive the table; empty placeholder if no CNE)
 * - CNE Schedule (normally scheduled WARD_LEVEL CNEs only; excludes Central, External, Unscheduled)
 * - Inactive Areas appear ONLY if they have historical Ward-Level CNEs in the selected period
 * - Officers data (resolves creator names only; never exposes Employee ID)
 * - Remarks ONLY for Cancelled CNEs (never shows finalization summary)
 */
/**
 * Read only date-column values first. Then read full fields for just the matching
 * schedule rows, coalescing adjacent rows into a single Sheets API read.
 * For dense/scattered matches an ordinary bulk read is cheaper than many small
 * calls; fall back only in that case. Never changes the CNE Schedule sheet.
 * A date-scoped report excludes undated/unparseable CNEs (fail closed).
 */
function readWardLevelOutcomeScheduleRows_(sheet, dateCol, fromDay, toDay, reportDurationCol) {
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];
  var count = lastRow - 1;
  if (!fromDay && !toDay) {
    return sheet.getRange(2, 1, count, lastCol).getValues();
  }

  var dateCells = sheet.getRange(2, dateCol + 1, count, 1).getValues();
  var matched = [];
  for (var i = 0; i < dateCells.length; i++) {
    var day = getCNECanonicalDay(dateCells[i][0]);
    if (!day || (fromDay && day < fromDay) || (toDay && day > toDay)) continue;
    matched.push(i);
  }
  if (!matched.length) return [];

  // Sparse reporting periods must never download the entire historic schedule.
  // Dates are index-only; full details are read in bounded selected-row windows.
  var rowNumbers = matched.map(function(index) { return index + 2; });
  return cneReadSelectedRowsBounded_(sheet, rowNumbers, lastCol, false, reportDurationCol)
    .map(function(item) { return item.data; });
}

function handleGetWardLevelCneOutcomeReport(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  params = params || {};
  var useAllDates = params.allDates === true;
  if (useAllDates && (params.fromDate || params.toDate)) {
    return { success: false, message: 'All Dates cannot be combined with a date range.' };
  }
  var fromDateFilter = params.fromDate ? getCNECanonicalDay(params.fromDate) : '';
  var toDateFilter = params.toDate ? getCNECanonicalDay(params.toDate) : '';
  if ((params.fromDate && !fromDateFilter) || (params.toDate && !toDateFilter)) {
    return { success: false, message: 'Invalid report date range.' };
  }
  if (!useAllDates && !fromDateFilter && !toDateFilter) {
    var today = getIndiaTodayString();
    var yearMonth = today.substring(0, 7);
    fromDateFilter = yearMonth + '-01';
    var year = Number(today.substring(0, 4)), month = Number(today.substring(5, 7));
    toDateFilter = yearMonth + '-' + padTwo(new Date(Date.UTC(year, month, 0)).getUTCDate());
  }
  if (fromDateFilter && toDateFilter && fromDateFilter > toDateFilter) {
    return { success: false, message: 'From Date cannot be later than To Date.' };
  }

  // 1. Read Area master to collect all currently ACTIVE areas
  var areaSheet = getOrCreateSheet('Area');
  var areaData = cneCanonicalSheetData_(areaSheet,CNE_SHEET_HEADERS['Area']);
  var activeAreas = [];
  for (var ar = 1; ar < areaData.length; ar++) {
    var aName = String(areaData[ar][0] || '').trim();
    var aStatus = String(areaData[ar][1] || 'ACTIVE').trim().toUpperCase();
    if (aName && aStatus !== 'INACTIVE') {
      activeAreas.push(aName);
    }
  }

  var activeAreaKeys = {};
  for (var ak = 0; ak < activeAreas.length; ak++) activeAreaKeys[normalizeAreaMatchingKey_(activeAreas[ak])] = true;

  // 2. Read CNE Schedule sheet
  var cneSheet = getOrCreateSheet('CNE_Schedule');
  var cneColMap = getHeaderMap(cneSheet);

  var idCol = cneColMap['cneid'];
  if (idCol === undefined) throw new Error('CNE Schedule is missing required CNE ID header. Run Verify Sheets.');
  // Fail closed on missing outcome columns; numeric fallbacks could report the
  // wrong ward or silently change the outcome after a column rearrangement.
  cneRequireMutationHeaders_(cneSheet,'CNE_Schedule');
  var required=function(header){return cneRequireMappedColumn_(cneColMap,header,'CNE_Schedule');};
  var topicCol = required('Topic');
  var areaCol = required('Area');
  var fromDateCol = required('From_Date');
  var cneData = readWardLevelOutcomeScheduleRows_(cneSheet, fromDateCol, fromDateFilter, toDateFilter);
  var statusCol = required('Status');
  var typeCol = required('CNE_Type');
  var adminRemarksCol = required('Admin_Remarks');
  var proposedByCol = required('Created_By');
  var createdByCol = required('Created_By');
  var allottedCol = required('Total_Allotted_Staff');
  var internalAttCol = required('Internal_Attendance_Count');
  var attPctCol = required('Attendance_Percentage');
  var outcomeCol = required('Post_Test_Outcome_Percentage');

  // Resolve officer names only when at least one matching ward-level CNE needs it.
  var officerMap = null;

  // 4. Filter CNE Schedule records for normally scheduled WARD_LEVEL CNEs
  var cnesByAreaKey = {};
  for (var r = 0; r < cneData.length; r++) {
    var row = cneData[r];
    var cneId = String(row[idCol] || '').trim();
    if (!cneId) continue;

    var rawType = row[typeCol];
    var cneType = normalizeCNEType(rawType);
    // Exclude Central, External, and unscheduled CNEs
    if (cneType !== 'WARD_LEVEL') continue;
    // Exact Type of CNE alone determines Ward-Level Outcome eligibility.

    var rawDate = row[fromDateCol];
    var canonicalDay = getCNECanonicalDay(rawDate);
    // Apply date range filters if provided
    if ((fromDateFilter || toDateFilter) && !canonicalDay) continue;
    if (fromDateFilter && canonicalDay < fromDateFilter) continue;
    if (toDateFilter && canonicalDay > toDateFilter) continue;

    var cneArea = String(row[areaCol] || '').trim();
    var cneTopic = String(row[topicCol] || '').trim();
    var cneStatus = normalizeCNEStatus(row[statusCol]);

    // Remarks: ONLY for Cancelled/Canceled CNE (use cancellation reason)
    var cneRemarks = '';
    if (cneStatus === 'Canceled' || cneStatus === 'Cancelled') {
      cneRemarks = String(row[adminRemarksCol] || '').trim();
    }

    // Created By: Name only (never expose Employee ID)
    var creatorEmpId = normalizeEmpId(proposedByCol !== undefined ? row[proposedByCol] : '');
    if (creatorEmpId && officerMap === null) officerMap = getOfficerNameMap();
    var createdByName = creatorEmpId ? (officerMap[creatorEmpId] || '') : '';

    var totalAllotted = null;
    if (allottedCol !== undefined) {
      var rawAllotted = row[allottedCol];
      if (rawAllotted !== '' && rawAllotted !== null && rawAllotted !== undefined && !isNaN(Number(rawAllotted))) {
        totalAllotted = Number(rawAllotted);
      }
    }

    var internalAttCount = null;
    var attendancePct = null;
    var outcomePct = null;
    if (cneStatus === 'Completed') {
      if (internalAttCol !== undefined) {
        var rawInt = row[internalAttCol];
        if (rawInt !== '' && rawInt !== null && rawInt !== undefined && !isNaN(Number(rawInt))) {
          internalAttCount = Number(rawInt);
        }
      }
      if (attPctCol !== undefined) {
        var rawPct = row[attPctCol];
        if (rawPct !== '' && rawPct !== null && rawPct !== undefined && !isNaN(Number(rawPct))) {
          attendancePct = Number(rawPct);
        }
      }
      if (outcomeCol !== undefined) {
        var rawOut = row[outcomeCol];
        if (rawOut !== '' && rawOut !== null && rawOut !== undefined && !isNaN(Number(rawOut))) {
          outcomePct = Number(rawOut);
        }
      }
    }

    var areaKey = normalizeAreaMatchingKey_(cneArea);
    if (!cnesByAreaKey[areaKey]) {
      cnesByAreaKey[areaKey] = [];
    }

    cnesByAreaKey[areaKey].push({
      area: cneArea,
      cneId: cneId,
      topic: cneTopic,
      status: cneStatus,
      remarks: cneRemarks,
      createdByName: createdByName,
      totalAllottedStaff: totalAllotted,
      internalAttendanceCount: internalAttCount,
      attendancePercentage: attendancePct,
      postTestOutcomePercentage: outcomePct,
      date: formatDateValue(rawDate),
      activeArea: Boolean(activeAreaKeys[areaKey])
    });
  }

  // 5. Build report rows:
  // A. Every currently ACTIVE Area must appear (with CNEs if any, or empty placeholder row)
  var rows = [];
  var processedAreaKeys = {};

  for (var a = 0; a < activeAreas.length; a++) {
    var actName = activeAreas[a];
    var actKey = normalizeAreaMatchingKey_(actName);
    processedAreaKeys[actKey] = true;

    var areaCnes = cnesByAreaKey[actKey] || [];
    if (areaCnes.length === 0) {
      rows.push({
        area: actName,
        cneId: '',
        topic: '',
        status: '',
        remarks: '',
        createdByName: '',
        totalAllottedStaff: null,
        internalAttendanceCount: null,
        attendancePercentage: null,
        postTestOutcomePercentage: null,
        date: '',
        activeArea: true
      });
    } else {
      for (var ac = 0; ac < areaCnes.length; ac++) {
        rows.push(areaCnes[ac]);
      }
    }
  }

  // B. INACTIVE Areas that have real historical Ward-Level CNEs in the period
  Object.keys(cnesByAreaKey).forEach(function(key) {
    if (!processedAreaKeys[key]) {
      var inactCnes = cnesByAreaKey[key];
      for (var ic = 0; ic < inactCnes.length; ic++) {
        rows.push(inactCnes[ic]);
      }
    }
  });

  return { success: true, data: rows };
}

// @cne-report-section analytics-attendance
/**
 * Reports response optimization: scan only CNE IDs first, then fetch bounded
 * response rows when a short reporting period touches a small fraction of history.
 * Dense and highly scattered selections retain the single-read fast path.
 * Output is always B:J; Answers JSON (L) is never read.
 */
/**
 * Admin-only reporting aggregation, scoped to a selected CNE start-date interval.
 * One read of filtered schedule rows and one B:J scan of response history; it never
 * fetches answer JSON or performs a per-CNE spreadsheet request. No writes/locks.
 * Unfinalized CNEs contribute status counts only, never verified training hours.
 */
/** Admin-only CNE Attendance Analysis. Live, read-only, based on existing sheets.
 * Never inspect assessment answers, and never merge name-only people across sessions.
 */
var CNE_ATTENDANCE_ANALYSIS_MAX_SELECT_ = 150;
var CNE_ATTENDANCE_SESSION_SNAPSHOT_LIMIT_ = 5000;
var CNE_ATTENDANCE_ANALYSIS_SNAPSHOT_MAX_PEOPLE_ = 2000;
var CNE_ATTENDANCE_ANALYSIS_SNAPSHOT_MAX_VISITS_ = 20000;

function cneAttendanceAnalysisScheduleRows_() {
  var sh=getSpreadsheet('CNE').getSheetByName('CNE_Schedule');
  if(!sh)throw new Error('CNE_Schedule is missing. Run Verify Sheets.');
  var names=['CNE_ID','Topic','CNE_Type','Area','From_Date','Status','Mode_of_Teaching','Internal_Resource_Person_IDs'];
  var count=sh.getLastRow()-1;
  if(count<1)return [];
  var rows=cneReadNamedColumns_(sh,names,2,count);
  var result=[],seen=Object.create(null);
  rows.forEach(function(r){
    var id=String(r[0]||'').trim();if(!id)return;
    var key=id.toUpperCase();if(seen[key])return;
    var status=normalizeCNEStatus(r[5]);
    // The archive is not in CNE_Schedule. Cancelled sessions are never eligible.
    if(status!=='Completed')return;
    seen[key]=true;
    result.push({
      cneId:id,topic:String(r[1]||'').trim(),cneType:normalizeCNEType(r[2])||'',
      area:String(r[3]||'').trim(),fromDate:getCNECanonicalDay(r[4])||'',status:status,
      modeOfTeaching:String(r[6]||'').trim(),resourcePersons:String(r[7]||'').trim()
    });
  });
  return result;
}

function handleGetCNEAttendanceSessions(params,session) {
  var adminError=requireAdmin(session);if(adminError)return adminError;
  params=params||{};
  var from=params.fromDate?getCNECanonicalDay(params.fromDate):'';
  var to=params.toDate?getCNECanonicalDay(params.toDate):'';
  if((params.fromDate&&!from)||(params.toDate&&!to)||(from&&to&&from>to))
    return {success:false,errorCode:'INVALID_DATE_RANGE',message:'Choose a valid From/To date range.'};
  var q=String(params.search||'').trim().toLowerCase().slice(0,120);
  var area=String(params.area||'').trim().toLowerCase().slice(0,120);
  var mode=String(params.mode||'').trim().toLowerCase().slice(0,120);
  var type=String(params.cneType||'ALL').trim().toUpperCase();
  // Completed is the only eligible lifecycle, regardless of caller-supplied status.
  // Search, dates, and other legacy filter parameters remain optional for older clients.
  var status='Completed';
  if(type!=='ALL'&&!normalizeCNEType(type))
    return {success:false,errorCode:'INVALID_CNE_TYPE',message:'Unknown CNE type.'};
  var rp=String(params.resourcePerson||'').trim().toLowerCase().slice(0,120);
  var namesById=rp?getOfficerNameMap():{};
  var filtered=cneAttendanceAnalysisScheduleRows_().filter(function(c){
    if(status!=='ALL'&&c.status!==status)return false;
    if(type!=='ALL'&&c.cneType!==type)return false;
    if(area&&c.area.toLowerCase().indexOf(area)<0)return false;
    if(mode&&c.modeOfTeaching.toLowerCase().indexOf(mode)<0)return false;
    if(from&&(!c.fromDate||c.fromDate<from))return false;
    if(to&&(!c.fromDate||c.fromDate>to))return false;
    if(q&&[c.cneId,c.topic,c.area].join(' ').toLowerCase().indexOf(q)<0)return false;
    if(rp){
      var ids=c.resourcePersons.split(/[,;\n]+/);
      var terms=ids.map(function(id){return String(namesById[normalizeEmpId(id)]||'');});
      if(ids.join(' ').toLowerCase().indexOf(rp)<0&&terms.join(' ').toLowerCase().indexOf(rp)<0)return false;
    }
    return true;
  });
  // Resolve Resource Person display names once for browser-side search.
  // Attendance analysis itself does not need names or an officer-sheet read.
  var officerNames=getOfficerNameMap();
  filtered.forEach(function(c){
    c.resourcePersonNames=String(c.resourcePersons||'').split(/[,;\n]+/).map(function(id){
      return officerNames[normalizeEmpId(id)]||'';
    }).filter(Boolean).join(', ');
  });
  // A single complete metadata snapshot lets the Admin search and filter locally.
  // If an unusually large archive exceeds this bounded response, the UI fetches
  // stable pages once when opening the page; never on each search keystroke.
  if(params.snapshot===true){
    if(filtered.length>CNE_ATTENDANCE_SESSION_SNAPSHOT_LIMIT_)
      return {success:false,errorCode:'CNE_SESSION_SNAPSHOT_TOO_LARGE',
        message:'Too many completed CNE sessions for a single snapshot. Load the paginated list.'};
    return {success:true,data:{records:filtered,total:filtered.length,truncated:false,
      hasMore:false,page:1,pageSize:filtered.length,maxSelectable:CNE_ATTENDANCE_ANALYSIS_MAX_SELECT_}};
  }
  var page=Math.max(1,Math.min(100000,Math.floor(Number(params.page)||1)));
  var pageSize=Math.max(1,Math.min(1000,Math.floor(Number(params.pageSize)||1000)));
  var offset=(page-1)*pageSize;
  return {success:true,data:{records:filtered.slice(offset,offset+pageSize),total:filtered.length,
    truncated:offset+pageSize<filtered.length,hasMore:offset+pageSize<filtered.length,
    page:page,pageSize:pageSize,maxSelectable:CNE_ATTENDANCE_ANALYSIS_MAX_SELECT_}};
}

function handleGetCNEAttendanceAnalysis(params,session) {
  var authError=requireAdmin(session);if(authError)return authError;
  params=params||{};
  var ids=params.cneIds;
  if(!Array.isArray(ids)||ids.length<1||ids.length>CNE_ATTENDANCE_ANALYSIS_MAX_SELECT_)
    return {success:false,errorCode:'INVALID_CNE_SELECTION',message:'Select between 1 and 150 CNE sessions.'};
  var selected=Object.create(null),ordered=[];
  for(var s=0;s<ids.length;s++){
    if(typeof ids[s]!=='string'||ids[s].length>100)
      return {success:false,errorCode:'INVALID_CNE_ID',message:'Invalid selected CNE ID.'};
    var key=ids[s].trim().toUpperCase();
    if(!key||selected[key])
      return {success:false,errorCode:'DUPLICATE_CNE',message:'Duplicate or empty CNE ID in selection.'};
    selected[key]=true;ordered.push(key);
  }
  var all=cneAttendanceAnalysisScheduleRows_(),map=Object.create(null);
  all.forEach(function(c){map[c.cneId.toUpperCase()]=c;});
  var sessions=[];
  ordered.forEach(function(key){if(map[key])sessions.push(map[key]);});
  // Enforce lifecycle on the server: no canceled/deleted/archive-only sessions.
  if(sessions.length!==ordered.length)
    return {success:false,errorCode:'CNE_UNAVAILABLE',message:'One or more selected CNEs are no longer active. Refresh the selection.'};
  var page=Math.max(1,Math.min(100000,Math.floor(Number(params.page)||1)));
  var pageSize=Math.max(10,Math.min(200,Math.floor(Number(params.pageSize)||40)));
  var search=String(params.participantSearch||'').trim().toLowerCase().slice(0,120);
  var min=Math.max(0,Math.floor(Number(params.minAttended)||0));
  var max=Math.max(0,Math.floor(Number(params.maxAttended)||0));
  var source=String(params.attendanceSource||'ALL').trim().toUpperCase();
  if(['ALL','MANUAL','QR','POST_TEST','RETROSPECTIVE'].indexOf(source)<0)
    return {success:false,errorCode:'INVALID_ATTENDANCE_SOURCE',message:'Invalid attendance-source filter.'};
  var people=Object.create(null),pairSeen=Object.create(null);
  var pSheet=cneParticipantSheet_();
  if(pSheet.getLastRow()>1){
    // One batched read only; explicitly excludes answers, questions, email and scores.
    var rows=cneParticipantAllRows_(pSheet,['Participant_ID','CNE_ID','Employee_ID',
      'Participant_Name','Participant_Type','Attendance_Status','Attendance_Source',
      'Post_Test_Status','Post_Test_Response_ID']);
    rows.forEach(function(row,index){
      var cneId=String(row[1]||'').trim().toUpperCase();
      if(!selected[cneId]||!cneParticipantHasConfirmedAttendance_(row))return;
      var ptype=String(row[4]||'').trim().toUpperCase();
      var employeeId=normalizeEmpId(row[2]);
      var name=String(row[3]||'').trim();
      var verified=!!employeeId;
      // Identity is trusted across sessions ONLY when an ID is available.
      // Name-only records remain session/row-scoped and cannot imply attendance in other sessions.
      var identity=verified?((ptype==='EXTERNAL'?'E:':'I:')+employeeId):
        ('U:'+cneId+':'+String(row[0]||index).trim());
      var sourceName=String(row[7]||'').trim().toUpperCase();
      var completed=String(row[8]||'').trim().toUpperCase()==='COMPLETED';
      if(!people[identity])people[identity]={key:identity,employeeId:verified?employeeId:'',
        name:name||(employeeId||'Unidentified participant'),participantType:ptype||'UNSPECIFIED',
        verifiedIdentity:verified,visits:Object.create(null),sourceSeen:Object.create(null)};
      var person=people[identity];
      var visit=person.visits[cneId];
      if(!visit){
        visit={cneId:cneId,attended:true,attendanceSource:sourceName,postTestCompleted:completed};
        person.visits[cneId]=visit;
      }else{
        // Duplicate rows must never inflate attendance. Retain stronger evidence.
        if(completed)visit.postTestCompleted=true;
        if(sourceName==='POST_TEST'||(sourceName==='QR'&&visit.attendanceSource==='MANUAL'))
          visit.attendanceSource=sourceName;
      }
      person.sourceSeen[sourceName]=true;
    });
  }
  var persons=Object.keys(people).map(function(key){
    var p=people[key],visits=Object.keys(p.visits),count=visits.length;
    var postTestCount=visits.filter(function(v){return p.visits[v].postTestCompleted;}).length;
    return {key:p.key,employeeId:p.employeeId,name:p.name,participantType:p.participantType,
      verifiedIdentity:p.verifiedIdentity,attendedCount:count,
      percentage:Math.round(count*10000/sessions.length)/100,
      postTestCompletedCount:postTestCount,attendanceSources:Object.keys(p.sourceSeen),
      _visits:p.visits};
  });
  var summary={uniqueParticipants:persons.length,attendanceVisits:0,attendedAll:0,postTestCompletions:0};
  var freq=Array.from({length:sessions.length},function(_,i){return {attendedCount:i+1,participants:0};});
  persons.forEach(function(p){
    summary.attendanceVisits+=p.attendedCount;
    summary.postTestCompletions+=p.postTestCompletedCount;
    if(p.attendedCount===sessions.length)summary.attendedAll++;
    if(p.attendedCount>0)freq[p.attendedCount-1].participants++;
  });
  var filtered=persons.filter(function(p){
    if(search&&[p.name,p.employeeId].join(' ').toLowerCase().indexOf(search)<0)return false;
    if(min&&p.attendedCount<min)return false;
    if(max&&p.attendedCount>max)return false;
    if(source!=='ALL'&&p.attendanceSources.indexOf(source)<0)return false;
    return true;
  });
  filtered.sort(function(a,b){return b.attendedCount-a.attendedCount||a.name.localeCompare(b.name)||a.key.localeCompare(b.key);});
  var total=filtered.length,start=(page-1)*pageSize;
  // Snapshot mode is a single, bounded server calculation. A browser can then
  // paginate, switch views and export without repeatedly reading the Sheet.
  // Sparse visit details avoid sending absent-session placeholders per person.
  var snapshot=params.snapshot===true;
  if(snapshot && (filtered.length>CNE_ATTENDANCE_ANALYSIS_SNAPSHOT_MAX_PEOPLE_ ||
     summary.attendanceVisits>CNE_ATTENDANCE_ANALYSIS_SNAPSHOT_MAX_VISITS_))
    return {success:false,errorCode:'CNE_ANALYSIS_SNAPSHOT_TOO_LARGE',
      message:'This analysis is too large for a single safe browser snapshot (2,000 people / 20,000 attendance visits). Select fewer CNE sessions and generate again.'};
  if(snapshot){page=1;pageSize=filtered.length;start=0;}
  var paginated=(snapshot?filtered:filtered.slice(start,start+pageSize)).map(function(p){
    var details=snapshot ? sessions.filter(function(c){return !!p._visits[c.cneId.toUpperCase()];})
      .map(function(c){return p._visits[c.cneId.toUpperCase()];}) :
      sessions.map(function(c){return p._visits[c.cneId.toUpperCase()] || {cneId:c.cneId,attended:false};});
    return {key:p.key,employeeId:p.employeeId,name:p.name,participantType:p.participantType,
      verifiedIdentity:p.verifiedIdentity,attendedCount:p.attendedCount,percentage:p.percentage,
      postTestCompletedCount:p.postTestCompletedCount,attendanceSources:p.attendanceSources,details:details};
  });
  return {success:true,data:{selectedSessions:sessions,selectedCount:sessions.length,
    summary:summary,frequency:freq,people:paginated,total:total,page:page,pageSize:pageSize,
    hasMore:!snapshot&&start+pageSize<total}};
}

// Report-specific read-only helpers. No new Sheet columns, Script Properties or persistence.
function cneReportCacheGeneration_() {
  try {
    var cache=CacheService.getScriptCache(), key='cne_reports_generation_v2';
    var value=cache.get(key);
    if(!value){value=Utilities.getUuid();cache.put(key,value,21600);}
    return value;
  } catch(e){return '';}
}
function cneReportInvalidateAfterMutation_(action, output) {
  if(!output || !output.success || ['createCNE','addUnscheduledCNE','updateCNE','addWardLevelSchedule','addManualParticipants','removeManualParticipant','finalizeCNE','cancelCNE','deleteCNE','submitPostTest','saveCNEQuestions','importCNEReferenceQuestion','setupAndVerifyCNESheets','addArea','updateArea','addTeachingMode','updateTeachingMode','addKayakalpModule','updateKayakalpModule'].indexOf(action)<0)return;
  try {CacheService.getScriptCache().put('cne_reports_generation_v2',Utilities.getUuid(),21600);} catch(e) { /* Short register TTL bounds failure. */ }
}
function cneReportRoster_(employeeRows,to) {
  var info={available:false,postingAvailable:false,eligible:0,trained:0,zeroAttendance:0,unknownJoining:0,missingFromRoster:0,joinedLater:0};
  var map=Object.create(null), postings=Object.create(null), valid=Object.create(null), result=employeeRows.map(function(e){return Object.assign({},e,{inCoverage:false,posting:null,joiningUnknown:false,rosterKnown:false,joiningDay:null});});
  result.forEach(function(e){map[e.employeeId]=e;});
  try {
    var roster=getExecutionRosterData();
    if(!roster || !roster.byNormId || !roster.displayData || !roster.displayData.length)return {rows:result,coverage:info,postings:[]};
    var headers=roster.displayData[0], candidates=[];
    headers.forEach(function(h,i){if(['currentposting','currentward','currentdepartment','currentarea','currentplaceofposting','presentposting','presentward'].indexOf(String(h||'').toLowerCase().replace(/[^a-z0-9]/g,''))>=0)candidates.push(i);});
    // Explicit current-posting headers only. Ambiguous or generic fields are not authoritative.
    var postingCol=candidates.length===1?candidates[0]:-1;
    info.postingAvailable=postingCol>=0;
    var postingMap=Object.create(null), postingConflict=Object.create(null);
    if(postingCol>=0)roster.displayData.slice(1).forEach(function(row){var id=normalizeEmpId(row[roster.colMap.empCol]), p=String(row[postingCol]||'').trim();if(!id)return;if(Object.prototype.hasOwnProperty.call(postingMap,id)&&postingMap[id]!==p)postingConflict[id]=true;else postingMap[id]=p;});
    Object.keys(roster.byNormId).forEach(function(id){
      var officer=roster.byNormId[id];if(!id||!String(officer.name||'').trim())return;
      valid[id]=true;
      var day=getCNECanonicalDay(officer.doj)||getCNECanonicalDay(officer.dojFormatted);
      if(day && day>to){info.joinedLater++;if(map[id]){map[id].rosterKnown=true;map[id].joiningDay=day;}return;}
      var e=map[id];if(!e){e={employeeId:id,name:officer.name,participantHours:0,cnesAttended:0,postTestCount:0,scoredPostTests:0,averageScore:null,unknownDurationCount:0,visits:[],inCoverage:true,posting:null,joiningUnknown:!day};result.push(e);map[id]=e;}
      e.name=officer.name;e.designation=String(officer.designation||'').trim()||null;e.inCoverage=true;e.rosterKnown=true;e.joiningDay=day||null;e.joiningUnknown=!day;e.posting=postingCol>=0&&!postingConflict[id]?(postingMap[id]||null):null;
      info.eligible++;if(!day)info.unknownJoining++;if(e.cnesAttended>0)info.trained++;else info.zeroAttendance++;
      if(info.postingAvailable){var p=e.posting||'Unknown current posting';if(!postings[p])postings[p]={name:p,eligible:0,trained:0,attendance:0,participantHours:0};var g=postings[p];g.eligible++;g.trained+=e.cnesAttended>0?1:0;g.attendance+=e.cnesAttended;g.participantHours+=e.participantHours;}
    });
    info.available=true;info.missingFromRoster=employeeRows.filter(function(e){return !valid[e.employeeId];}).length;
  }catch(e){return {rows:employeeRows.map(function(e){return Object.assign({},e,{inCoverage:false,posting:null,joiningUnknown:false});}),coverage:{available:false,postingAvailable:false,eligible:0,trained:0,zeroAttendance:0,unknownJoining:0,missingFromRoster:0,joinedLater:0},postings:[]};}
  return {rows:result,coverage:info,postings:Object.keys(postings).sort().map(function(k){return postings[k];})};
}
function cneReportApplicableTests_(sheet,selected,quality) {
  var result=Object.create(null);if(!sheet)throw new Error('MISSING_SHEET: Post_Test_Questions');if(sheet.getLastRow()<2)return result;
  // Verify a stored applicable question set (5–10 distinct active finalized questions).
  // Read the minimal question metadata and answer option for structural validity; never return answer keys or retrieve Drive images.
  var names=['CNE_ID','Question_ID','Question_Text','Is_Finalized','Status','Question_Type','Option_A','Option_B','Option_C','Option_D','Correct_Option','Image_Drive_File_ID'];
  var rows=cneReadNamedColumns_(sheet,names,2,sheet.getLastRow()-1), counts=Object.create(null), seen=Object.create(null), invalid=Object.create(null);
  rows.forEach(function(r){var id=String(r[0]||'').trim().toUpperCase(),qid=String(r[1]||'').trim(),status=String(r[4]||'ACTIVE').trim().toUpperCase(),type=String(r[5]||'').trim().toUpperCase();
    if(!selected[id]||selected[id].status!=='Completed'||String(r[3]||'').trim().toUpperCase()!=='YES'||status==='INACTIVE'||status==='REPLACED')return;
    // Historical applicability is based on valid stored metadata, not live Drive accessibility.
    if(status!=='ACTIVE'||!qid||!String(r[2]||'').trim()||(type!=='TEXT'&&(type!=='IMAGE'||!cneQuestionImageFileId_(r[11])))||!r.slice(6,10).every(function(v){return !!String(v||'').trim();})||!/^[ABCD]$/.test(String(r[10]||'').trim().toUpperCase())){invalid[id]=true;return;}
    var pair=JSON.stringify([id,qid]);if(seen[pair]){invalid[id]=true;return;}seen[pair]=true;counts[id]=(counts[id]||0)+1;
  });
  Object.keys(counts).forEach(function(k){if(!invalid[k]&&counts[k]>=5&&counts[k]<=10)result[k]=true;else invalid[k]=true;});Object.keys(invalid).forEach(function(id){if(selected[id])selected[id].unverifiedPostTest=true;});if(quality)quality.unverifiedPostTestSessions=Object.keys(invalid).length;return result;
}
// Report transport V2: positional object shapes and dictionary-coded strings.
// The logical V1 model, including optional fields and search text, is lossless.
function cneReportPackV2_(value) {
  var strings=[], shapes=[], stringIds=Object.create(null), shapeIds=Object.create(null);
  function encode(v) {
    if(v===null||typeof v==='boolean')return v;
    if(typeof v==='number')return v<0?[-2,v]:v;
    if(typeof v==='string'){if(!Object.prototype.hasOwnProperty.call(stringIds,v)){stringIds[v]=strings.length;strings.push(v);}return -1-stringIds[v];}
    if(Array.isArray(v))return [-1].concat(v.map(function(x){return encode(x===undefined?null:x);}));
    var keys=Object.keys(v).filter(function(k){return v[k]!==undefined;}), signature=JSON.stringify(keys);
    if(!Object.prototype.hasOwnProperty.call(shapeIds,signature)){shapeIds[signature]=shapes.length;shapes.push(keys);}
    return [shapeIds[signature]].concat(keys.map(function(k){return encode(v[k]);}));
  }
  var root=encode(value);return {strings:strings,shapes:shapes,root:root};
}
function cneReportUnpackV2_(packed) {
  // Server only decodes its own short-lived cache entries, never client data.
  var nodes=0;
  function decode(v,depth){
    if(++nodes>4000000||depth>40)throw new Error('Invalid report cache');
    if(v===null||typeof v==='boolean')return v;
    if(typeof v==='number'&&isFinite(v)){if(v>=0)return v;var i=-1-v;if(!Number.isSafeInteger(i)||typeof packed.strings[i]!=='string')throw new Error('Invalid report string');return packed.strings[i];}
    if(!Array.isArray(v)||!Number.isInteger(v[0]))throw new Error('Invalid report row');
    if(v[0]===-1)return v.slice(1).map(function(x){return decode(x,depth+1);});
    if(v[0]===-2&&v.length===2&&typeof v[1]==='number'&&isFinite(v[1])&&v[1]<0)return v[1];
    var keys=packed.shapes[v[0]],result=Object.create(null);if(!Array.isArray(keys)||keys.length!==v.length-1)throw new Error('Invalid report shape');
    keys.forEach(function(k,i){if(typeof k!=='string'||['__proto__','constructor','prototype'].indexOf(k)>=0||Object.prototype.hasOwnProperty.call(result,k))throw new Error('Invalid report field');result[k]=decode(v[i+1],depth+1);});return result;
  }
  if(!packed||!Array.isArray(packed.strings)||!Array.isArray(packed.shapes))throw new Error('Invalid report cache');return decode(packed.root,0);
}
// Escape surrogate code units so fixed-size cache chunks cannot split a UTF-8
// character at a boundary. All Unicode strings round-trip through JSON.
function cneReportJsonV2_(value){return JSON.stringify(value).replace(/[\uD800-\uDFFF]/g,function(c){return '\\u'+('0000'+c.charCodeAt(0).toString(16)).slice(-4);});}
// Report-only cache budget. 20k UTF-16 units fit below the 100k-byte value limit,
// even for non-ASCII text. Unique immutable chunks prevent mixed generations.
function cneReportStoreChunks_(key,body,ttl) {
  if(!key||!body||body.length>4000000)return null;
  try{
    var cache=CacheService.getScriptCache(), token=Utilities.getUuid(), parts={}, count=Math.ceil(body.length/20000);
    for(var i=0;i<count;i++)parts[key+'_'+token+'_'+i]=body.slice(i*20000,(i+1)*20000);
    cache.putAll(parts,ttl);
    var manifest={token:token,count:count,length:body.length};
    cache.put(key+'_'+token,JSON.stringify(manifest),ttl);
    return manifest;
  }catch(e){return null;}
}
function cneReportReadChunks_(key,manifest,start,end){
  if(!manifest||typeof manifest.token!=='string'||!/^[0-9a-f-]{36}$/i.test(manifest.token)||!Number.isInteger(manifest.count)||manifest.count<1||manifest.count>200||!Number.isInteger(manifest.length)||manifest.length<1||manifest.length>4000000||manifest.count!==Math.ceil(manifest.length/20000)||start<0||end>manifest.count||start>=end)return null;
  try{var keys=[],cache=CacheService.getScriptCache();for(var i=start;i<end;i++)keys.push(key+'_'+manifest.token+'_'+i);var parts=cache.getAll(keys),body='';for(var j=0;j<keys.length;j++){var part=parts[keys[j]],index=start+j,expected=Math.min(20000,manifest.length-index*20000);if(typeof part!=='string'||part.length!==expected)return null;body+=part;}return body;}catch(e){return null;}
}
// A flat attendance table shares identity/name/type tuples across repeat visits.
// Exactly seven values per visit and four per person, in original visit order.
function cneReportCompactAttendance_(rows){
  var people=[], visits=[], ids=Object.create(null);
  rows.forEach(function(a){var person=a.slice(1,5),key=JSON.stringify(person);if(!Object.prototype.hasOwnProperty.call(ids,key)){ids[key]=people.length/4;person.forEach(function(v){people.push(v);});}visits.push(a[0],ids[key],a[5],a[6],a[7],a[8],a[9]);});
  return {people:people,visits:visits};
}
function cneReportExpandAttendance_(packed){
  if(!packed||!Array.isArray(packed.people)||packed.people.length%4||!packed.people.every(function(v){return typeof v==='string';})||!Array.isArray(packed.visits)||packed.visits.length%7)throw new Error('Invalid report attendance cache');
  var rows=[];for(var i=0;i<packed.visits.length;i+=7){var a=packed.visits,person=a[i+1],p=person*4;if(!Number.isSafeInteger(person)||p<0||p+3>=packed.people.length||typeof a[i]!=='string'||typeof a[i+2]!=='string'||(a[i+3]!==0&&a[i+3]!==1)||!a.slice(i+4,i+7).every(function(v){return v===null||typeof v==='number'&&isFinite(v);}))throw new Error('Invalid report attendance row');rows.push([a[i],packed.people[p],packed.people[p+1],packed.people[p+2],packed.people[p+3],a[i+2],a[i+3],a[i+4],a[i+5],a[i+6]]);}return rows;
}
function cneReportPutRegisterV2_(key,value){
  if(!key)return;try{var compact=Object.assign({},value,{attendancePacked:cneReportCompactAttendance_(value.attendancePacked)}),manifest=cneReportStoreChunks_(key,cneReportJsonV2_(cneReportPackV2_(compact)),45);if(manifest)CacheService.getScriptCache().put(key,JSON.stringify(manifest),45);}catch(e){}
}
function cneReportGetRegisterV2_(key){
  if(!key)return null;try{var raw=CacheService.getScriptCache().get(key);if(!raw)return null;var m=JSON.parse(raw),body=cneReportReadChunks_(key,m,0,m.count);if(body===null)return null;var value=cneReportUnpackV2_(JSON.parse(body));value.attendancePacked=cneReportExpandAttendance_(value.attendancePacked);return value;}catch(e){return null;}
}
function cneReportTransferError_(){return {success:false,errorCode:'REPORT_TRANSFER_EXPIRED',message:'Report data could not be transferred completely. Use Retrieve Data or Refresh to retry; if the period is very large, select a shorter date range.'};}
function cneReportTransferPage_(key,token,index){
  if(!key||typeof token!=='string'||!/^[0-9a-f-]{36}$/i.test(token)||!Number.isInteger(index)||index<0)return cneReportTransferError_();
  try{var raw=CacheService.getScriptCache().get(key+'_'+token);if(!raw)return cneReportTransferError_();var m=JSON.parse(raw),pages=Math.ceil(m.count/22);if(m.token!==token||index>=pages)return cneReportTransferError_();var chunk=cneReportReadChunks_(key,m,index*22,Math.min((index+1)*22,m.count));if(chunk===null)return cneReportTransferError_();return {success:true,data:{reportTransfer:{token:token,index:index,pages:pages,length:m.length,chunk:chunk}}};}catch(e){return cneReportTransferError_();}
}
// Strip only fields with provably identical reconstruction. The generic shape
// codec preserves all remaining fields and arbitrary Unicode without rounding.
function cneReportWireModel_(data){
  var result=Object.assign({},data), derivedVisits=false, searchSuffix=false, compactAttendance=false;
  if(Array.isArray(data.attendancePacked)&&Array.isArray(data.employeeRows)){
    compactAttendance=true;result.attendancePacked=cneReportCompactAttendance_(data.attendancePacked);
    var byEmployee=Object.create(null);
    data.attendancePacked.forEach(function(a){if(a[4]==='INTERNAL'&&a[2]){if(!byEmployee[a[2]])byEmployee[a[2]]=[];byEmployee[a[2]].push({id:a[0],postTestCompleted:a[6]===1,score:a[7]});}});
    if(data.employeeRows.every(function(e){return JSON.stringify(e.visits)===JSON.stringify(byEmployee[e.employeeId]||[]);})){
      derivedVisits=true;result.employeeRows=data.employeeRows.map(function(e){var row=Object.assign({},e);delete row.visits;return row;});
    }
  }else if(Array.isArray(data.sessions)){
    function prefix(s){return [s.id,s.topic,s.area,s.mode,s.type,s.module].join(' ').toLowerCase()+' ';}
    if(data.sessions.every(function(s){return typeof s.searchText==='string'&&s.searchText.indexOf(prefix(s))===0;})){
      searchSuffix=true;result.sessions=data.sessions.map(function(s){return Object.assign({},s,{searchText:s.searchText.slice(prefix(s).length)});});
    }
  }
  return {model:result,derivedVisits:derivedVisits,searchSuffix:searchSuffix,compactAttendance:compactAttendance};
}
function cneReportWireResponse_(response,key){
  if(!response.success)return response;
  var data=response.data;if(!/^[0-9a-f]{64}$/.test(data.snapshotRevision||''))return {success:false,errorCode:'REPORT_REVISION_UNAVAILABLE',message:'Unable to verify report revision. Refresh and retry.'};
  var packed=cneReportWireModel_(data),counts=packed.compactAttendance?[data.employeeRows.length,data.attendancePacked.length]:[data.sessions.length,data.resourceHours.length],wire={snapshotVersion:2,snapshotRevision:data.snapshotRevision,recordCounts:counts,derivedVisits:packed.derivedVisits,searchSuffix:packed.searchSuffix,compactAttendance:packed.compactAttendance,reportPacked:cneReportPackV2_(packed.model)},body=cneReportJsonV2_(wire);
  // Keep the existing 1M response ceiling. Only exceptional reports need continuation requests.
  if(body.length<=950000)return {success:true,data:wire};
  if(body.length>4000000)return {success:false,errorCode:'REPORT_SNAPSHOT_TOO_LARGE',message:'Report exceeds the safe multi-part size. Select a shorter reporting period; no records were returned.'};
  var m=cneReportStoreChunks_(key,body,180);return m?cneReportTransferPage_(key,m.token,0):cneReportTransferError_();
}

function handleGetCNEAnalytics(params, session) {
  var authError=requireAdmin(session);if(authError)return authError;
  params=params||{};
  var from=getCNECanonicalDay(params.fromDate),to=getCNECanonicalDay(params.toDate);
  function validDay(d){return /^\d{4}-\d{2}-\d{2}$/.test(d)&&isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;}
  if(!validDay(from)||!validDay(to)||from>to)return {success:false,errorCode:'INVALID_DATE_RANGE',message:'Select a valid From and To date.'};
  var query=String(params.search||'').trim().toLowerCase().slice(0,120),type=String(params.cneType||'').trim().slice(0,120),areaFilter=String(params.area||'').trim().slice(0,250),modeFilter=String(params.mode||'').trim().slice(0,250);
  var period={fromDate:from,toDate:to,search:query,cneType:type,area:areaFilter,mode:modeFilter};
  var include=params.includeEmployees===true, wireV2=params.reportWireVersion===2, startedAt=Date.now(), cacheKey='';
  try {var generation=cneReportCacheGeneration_();if(generation){var digest=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify([normalizeEmpId(session.employeeId),String(session.passwordVersion||0),generation,period]));cacheKey=(wireV2?'cne_analytics_v5_':'cne_analytics_v4_')+digest.map(function(b){return ('0'+(b&255).toString(16)).slice(-2);}).join('');}}catch(e){}
  var transferKey=cacheKey?cacheKey+(include?'_employee_transfer':'_summary_transfer'):'';
  if(wireV2&&params.reportTransferToken!==undefined)return cneReportTransferPage_(transferKey,params.reportTransferToken,params.reportTransferIndex);
  function finish(response){
    if(wireV2){if(generation&&cneReportCacheGeneration_()!==generation)return cneReportTransferError_();return cneReportWireResponse_(response,transferKey);}
    if(JSON.stringify(response).length>1000000)return {success:false,errorCode:'REPORT_SNAPSHOT_TOO_LARGE',message:include?'Employee register is too large. Select a shorter date range.':'Report period is too large for a safe browser snapshot. Select a shorter date range.'};return response;
  }
  function packAttendance(rows){return rows.map(function(v){return [v.sessionId,v.identity,v.employeeId,v.name,v.participantType,v.source,v.postTestCompleted?1:0,v.score,v.earned,v.possible];});}
  function unpackAttendance(rows){return rows.map(function(v){return {sessionId:v[0],identity:v[1],employeeId:v[2],name:v[3],participantType:v[4],source:v[5],postTestCompleted:!!v[6],score:v[7],earned:v[8],possible:v[9]};});}
  function packEmployees(rows){return rows.map(function(e){return [e.employeeId,e.name,e.participantHours,e.cnesAttended,e.postTestCount,e.scoredPostTests,e.averageScore,e.unknownDurationCount];});}
  function unpackEmployees(rows,attendanceRows){var visits=Object.create(null);attendanceRows.forEach(function(v){if(v.participantType==='INTERNAL'&&v.employeeId){if(!visits[v.employeeId])visits[v.employeeId]=[];visits[v.employeeId].push({id:v.sessionId,postTestCompleted:v.postTestCompleted,score:v.score});}});return rows.map(function(e){return {employeeId:e[0],name:e[1],participantHours:e[2],cnesAttended:e[3],postTestCount:e[4],scoredPostTests:e[5],averageScore:e[6],unknownDurationCount:e[7],visits:visits[e[0]]||[]};});}
  function register(rows,revision,attendanceRows){var merged=cneReportRoster_(rows,to);var response={success:true,data:{period:period,employeeRows:merged.rows,coverage:merged.coverage,postings:merged.postings,attendancePacked:packAttendance(attendanceRows),snapshotVersion:1,snapshotRevision:revision}};return finish(response);}
  if(include&&params.fresh!==true&&cacheKey){var cached=wireV2?cneReportGetRegisterV2_(cacheKey):getFromScriptCache(cacheKey);if(cached&&Array.isArray(cached.employeePacked)&&Array.isArray(cached.attendancePacked)){logPerf('handleGetCNEAnalytics [register cache]',startedAt);var cachedAttendance=unpackAttendance(cached.attendancePacked);return register(unpackEmployees(cached.employeePacked,cachedAttendance),cached.snapshotRevision||'',cachedAttendance);}}
  var ss=getSpreadsheet('CNE'), sheet=ss.getSheetByName('CNE_Schedule');
  if(!sheet)throw new Error('MISSING_SHEET: CNE_Schedule');
  var map=getHeaderMap(sheet);
  function col(key,required){if(map[key]===undefined){if(required)throw new Error('MISSING_HEADER: CNE_Schedule '+key);return -1;}return map[key];}
  var cId=col('cneid',true),cDate=col('fromdate',true),cDuration=col('duration',true),cTopic=col('topic',true),cArea=col('area',true),cStatus=col('status',true),cMode=col('modeofteaching',true),cRp=col('internalresourcepersonids',true),cType=col('cnetype',false),cExternal=col('externalresourcepersons',false),cModule=col('kayakalpmodule',false);
  var rows=readWardLevelOutcomeScheduleRows_(sheet,cDate,from,to,cDuration);
  logPerf('handleGetCNEAnalytics [schedule read]',startedAt,'rows:'+rows.length);
  var names=rows.length?getOfficerNameMap():{}, selected=Object.create(null),seen=Object.create(null),sessions=[],employees=Object.create(null),resources=Object.create(null), pairs=Object.create(null), attendanceRows=[];
  var groups={areas:Object.create(null),topics:Object.create(null),modes:Object.create(null),types:Object.create(null),categories:Object.create(null),modules:Object.create(null)};
  var options={types:Object.create(null),areas:Object.create(null),modes:Object.create(null)};
  var months=Object.create(null),statuses={Scheduled:0,Completed:0,Canceled:0},quality={invalidStatus:0,missingDuration:0,invalidType:0,duplicateSessions:0,duplicateAttendance:0,unknownParticipantType:0,internalMissingId:0,invalidScore:0,missingSessionId:0,unverifiedPostTestSessions:0};
  var k={total:0,completed:0,scheduled:0,canceled:0,overdueScheduled:0,deliveredHours:0,participantHours:0,resourceHours:0,attendanceVisits:0,internalVisits:0,externalVisits:0,unknownVisits:0,uniqueParticipants:0,postTestCount:0,scoredPostTests:0,averagePostTestPercent:null,weightedPostTestPercent:null,activeAreas:0,postTestEligibleAttendance:0,applicableCompletions:0,postTestCompletionRate:null};
  var scoreSum=0,earned=0,possible=0;
  function text(v,fallback){return String(v===null||v===undefined?'':v).trim()||fallback||'';}
  function group(obj,key){if(!obj[key])obj[key]={name:key,completed:0,attendance:0,deliveredHours:0,participantHours:0,postTestCount:0,scoredPostTests:0,postTestEligibleAttendance:0,applicableCompletions:0,scoreSum:0,avgPostTestPercent:null};return obj[key];}
  function month(key){if(!months[key])months[key]={month:key,Scheduled:0,Completed:0,Canceled:0,attendance:0,participantHours:0,deliveredHours:0,postTestCount:0};return months[key];}
  // Fill all calendar months (bounded by the validated four-digit date range).
  var y=Number(from.slice(0,4)),m=Number(from.slice(5,7)),endMonth=to.slice(0,7);
  while(('0000'+y).slice(-4)+'-'+('0'+m).slice(-2)<=endMonth&&y<=9999){month(('0000'+y).slice(-4)+'-'+('0'+m).slice(-2));if(++m===13){m=1;y++;}}
  var canonical=['CENTRAL','WARD_LEVEL','UNSCHEDULED_CENTRAL','UNSCHEDULED_WARD_LEVEL','EXTERNAL_OFFSITE','EXTERNAL_ONSITE','DEPARTMENTAL'];
  canonical.forEach(function(t){group(groups.types,t);options.types[t]=true;});['Common','Area-specific','External'].forEach(function(t){group(groups.categories,t);});
  function category(t){return ['CENTRAL','UNSCHEDULED_CENTRAL'].indexOf(t)>=0?'Common':['WARD_LEVEL','UNSCHEDULED_WARD_LEVEL','DEPARTMENTAL'].indexOf(t)>=0?'Area-specific':t==='EXTERNAL_ONSITE'||t==='EXTERNAL_OFFSITE'?'External':'Unclassified';}
  rows.forEach(function(r){
    var id=text(r[cId]),day=getCNECanonicalDay(r[cDate]);if(!day||day<from||day>to)return;
    if(!id){quality.missingSessionId++;return;}
    var topic=text(r[cTopic],'Untitled CNE'),area=text(r[cArea],'Unspecified'),mode=text(r[cMode],'Unspecified'),kind=text(r[cType],'Unspecified'),module=text(r[cModule],'Unclassified'),rp=text(r[cRp]),ext=text(r[cExternal]);
    options.types[kind]=true;options.areas[area]=true;options.modes[mode]=true;
    if(type&&kind!==type||areaFilter&&area!==areaFilter||modeFilter&&mode!==modeFilter)return;
    var rpNames=rp.split(/[,;\n]+/).map(function(v){return names[normalizeEmpId(v)]||'';}).join(' ');
    if(query&&[id,topic,area,mode,kind,module,rp,ext,rpNames].join(' ').toLowerCase().indexOf(query)<0)return;
    var key=id.toUpperCase();if(seen[key]){quality.duplicateSessions++;return;}seen[key]=true;
    var status=normalizeCNEStatus(r[cStatus]);if(['Scheduled','Completed','Canceled'].indexOf(status)<0){quality.invalidStatus++;return;}
    var normalizedDuration=formatDurationValue(r[cDuration],r._reportDuration||'');
    // Raw Date fallback is timezone-dependent. Require an authoritative display value for Dates.
    var seconds=Object.prototype.toString.call(r[cDuration])==='[object Date]'&&!/^\d+:[0-5]?\d(?::[0-5]?\d)?$/.test(String(r._reportDuration||'').trim())?null:parseDurationToSeconds(normalizedDuration||'');
    if(!isFinite(seconds)||seconds===null||seconds<=0)seconds=null;
    var s={id:id,day:day,topic:topic,area:area,mode:mode,type:kind,category:category(kind),module:module,status:status,durationHours:seconds===null?null:seconds/3600,attendance:0,internalVisits:0,externalVisits:0,participantHours:0,postTestCount:0,scoredPostTests:0,avgPostTestPercent:null,applicablePostTest:false,scoreSum:0,weightedEarned:0,weightedPossible:0,applicableCompletions:0,internalKeys:[],searchText:[id,topic,area,mode,kind,module,rp,ext,rpNames].join(' ').toLowerCase(),moduleAssigned:!!text(r[cModule]),reportQuality:{duplicateAttendance:0,internalMissingId:0,unknownParticipantType:0,invalidScore:0}};
    selected[key]=s;sessions.push(s);statuses[status]++;month(day.slice(0,7))[status]++;
    if(status==='Scheduled'&&day<getIndiaTodayString())k.overdueScheduled++;
    if(canonical.indexOf(kind)<0)quality.invalidType++;
    if(status!=='Completed')return;
    if(seconds===null)quality.missingDuration++;
    var hrs=s.durationHours||0;k.deliveredHours+=hrs;month(day.slice(0,7)).deliveredHours+=hrs;
    s.groupRefs=[group(groups.areas,area),group(groups.topics,topic),group(groups.modes,mode),group(groups.types,kind),group(groups.categories,s.category)].concat((s.moduleAssigned?cneKayakalpNames_(module):[module]).map(function(name){return group(groups.modules,name);}));
    s.groupRefs.forEach(function(g){g.completed++;g.deliveredHours+=hrs;});
    var perSession=Object.create(null);
    function addRp(id,name,external){if(!id)return;var rk=(external?'E:':'I:')+id;if(perSession[rk])return;perSession[rk]=true;
      if(!resources[rk])resources[rk]={employeeId:external?'':id,name:name,external:external,resourceHours:0,sessions:0,unknownDurationCount:0,sessionIds:[]};
      var v=resources[rk];v.sessions++;v.resourceHours+=hrs;if(seconds===null)v.unknownDurationCount++;v.sessionIds.push(s.id);if(!external)k.resourceHours+=hrs;
    }
    rp.split(/[,;\n]+/).forEach(function(v){var id=normalizeEmpId(v);addRp(id,names[id]||id,false);});
    ext.split(/[,;\n]+/).forEach(function(v){var name=text(v);addRp(name.toLowerCase(),name,true);});
  });
  k.completed=statuses.Completed;k.scheduled=statuses.Scheduled;k.canceled=statuses.Canceled;k.total=sessions.length;
  logPerf('handleGetCNEAnalytics [schedule aggregation]',startedAt);
  if(k.completed>0){
    var applicable=Object.create(null);
    try {applicable=cneReportApplicableTests_(ss.getSheetByName('Post_Test_Questions'),selected,quality);}catch(e){quality.unverifiedPostTestSessions=k.completed;sessions.forEach(function(s){if(s.status==='Completed')s.unverifiedPostTest=true;});}
    Object.keys(applicable).forEach(function(id){selected[id].applicablePostTest=true;});
    var registerLayout={},pSheet=cneParticipantSheet_(registerLayout);
    var people=cneParticipantAllRows_(pSheet,['Participant_ID','CNE_ID','Employee_ID','Participant_Name','Participant_Type','Attendance_Status','Attendance_Source','Post_Test_Status','Post_Test_Score','Post_Test_Total','Post_Test_Percentage'],registerLayout.value);
    logPerf('handleGetCNEAnalytics [participant projected read]',startedAt,'rows:'+people.length);
    function numeric(v){return v!==''&&v!==null&&v!==undefined&&typeof v!=='boolean'&&String(v).trim()!==''&&isFinite(Number(v));}
    people.forEach(function(row,index){var cid=text(row[1]).toUpperCase(),s=selected[cid];if(!s||s.status!=='Completed'||!cneParticipantHasConfirmedAttendance_(row))return;
      var eid=normalizeEmpId(row[2]),ptype=text(row[4]).toUpperCase(),name=text(row[3],eid||'Unidentified participant');
      var identity=eid?((ptype==='EXTERNAL'?'E:':ptype==='INTERNAL'?'I:':'X:')+eid):'U:'+cid+':'+text(row[0],String(index));
      var pairKey=JSON.stringify([cid,identity]),p=pairs[pairKey];
      if(!p)pairs[pairKey]=p={session:s,eid:eid,ptype:ptype,name:name,identity:identity,source:text(row[7]).toUpperCase(),complete:false,score:null,earned:null,possible:null};else {quality.duplicateAttendance++;s.reportQuality.duplicateAttendance++;var nextSource=text(row[7]).toUpperCase();if(nextSource==='POST_TEST'||nextSource==='QR'&&p.source==='MANUAL')p.source=nextSource;}
      if(text(row[8]).toUpperCase()!=='COMPLETED')return;
      p.complete=true;var pct=row[13],score=row[11],total=row[12];
      var validMarks=numeric(score)&&numeric(total)&&Number(total)>0&&Number(score)>=0&&Number(score)<=Number(total);
      var noMarks=!numeric(score)&&!numeric(total)&&text(score)===''&&text(total)==='';
      if(!numeric(pct)||Number(pct)<0||Number(pct)>100||(!validMarks&&!noMarks)||validMarks&&Math.abs(Number(pct)-100*Number(score)/Number(total))>1)return;
      if(p.score===null){p.score=Number(pct);if(validMarks){p.earned=Number(score);p.possible=Number(total);}}
      else if(p.earned===null&&validMarks&&p.score===Number(pct)){p.earned=Number(score);p.possible=Number(total);}
    });
    Object.keys(pairs).forEach(function(key){var p=pairs[key],s=p.session,mo=month(s.day.slice(0,7)),hours=s.durationHours||0,e=null;
      attendanceRows.push({sessionId:s.id,identity:p.identity,employeeId:p.eid,name:p.ptype==='INTERNAL'&&p.eid?(names[p.eid]||p.name):p.name,participantType:p.ptype||'UNKNOWN',source:p.source,postTestCompleted:p.complete,score:p.score,earned:p.earned,possible:p.possible});
      k.attendanceVisits++;s.attendance++;mo.attendance++;s.groupRefs.forEach(function(g){g.attendance++;});
      if(p.ptype==='INTERNAL'){k.internalVisits++;s.internalVisits++;if(!p.eid){quality.internalMissingId++;s.reportQuality.internalMissingId++;}}
      else if(p.ptype==='EXTERNAL'){k.externalVisits++;s.externalVisits++;}else{k.unknownVisits++;quality.unknownParticipantType++;s.reportQuality.unknownParticipantType++;}
      if(p.ptype==='INTERNAL'&&p.eid){e=employees[p.eid];if(!e)e=employees[p.eid]={employeeId:p.eid,name:names[p.eid]||p.name,participantHours:0,cnesAttended:0,postTestCount:0,scoredPostTests:0,scoreSum:0,averageScore:null,unknownDurationCount:0,visits:[]};
        s.internalKeys.push(p.eid);e.cnesAttended++;e.participantHours+=hours;if(s.durationHours===null)e.unknownDurationCount++;k.participantHours+=hours;s.participantHours+=hours;mo.participantHours+=hours;s.groupRefs.forEach(function(g){g.participantHours+=hours;});
        e.visits.push({id:s.id,postTestCompleted:p.complete,score:p.score});
      }
      if(s.applicablePostTest){k.postTestEligibleAttendance++;if(p.complete){k.applicableCompletions++;s.applicableCompletions++;}s.groupRefs.forEach(function(g){g.postTestEligibleAttendance++;if(p.complete)g.applicableCompletions++;});}
      if(!p.complete)return;k.postTestCount++;s.postTestCount++;mo.postTestCount++;s.groupRefs.forEach(function(g){g.postTestCount++;});if(e)e.postTestCount++;
      if(p.score===null){quality.invalidScore++;s.reportQuality.invalidScore++;return;}k.scoredPostTests++;s.scoredPostTests++;scoreSum+=p.score;s.scoreSum+=p.score;
      s.groupRefs.forEach(function(g){g.scoredPostTests++;g.scoreSum+=p.score;});if(e){e.scoredPostTests++;e.scoreSum+=p.score;}
      if(p.possible!==null){earned+=p.earned;possible+=p.possible;s.weightedEarned+=p.earned;s.weightedPossible+=p.possible;}
    });
  }
  var employeeRows=Object.keys(employees).map(function(id){var e=employees[id];e.averageScore=e.scoredPostTests?e.scoreSum/e.scoredPostTests:null;delete e.scoreSum;return e;});
  k.uniqueParticipants=employeeRows.length;k.averagePostTestPercent=k.scoredPostTests?scoreSum/k.scoredPostTests:null;k.weightedPostTestPercent=possible?100*earned/possible:null;k.postTestCompletionRate=k.postTestEligibleAttendance?100*k.applicableCompletions/k.postTestEligibleAttendance:null;
  function groupRows(key){return Object.keys(groups[key]).sort().map(function(n){var g=groups[key][n];g.avgPostTestPercent=g.scoredPostTests?g.scoreSum/g.scoredPostTests:null;delete g.scoreSum;return g;});}
  var areaRows=groupRows('areas'),topicRows=groupRows('topics');k.activeAreas=areaRows.length;
  var ordinal=Object.create(null);employeeRows.forEach(function(e,i){ordinal[e.employeeId]=i;});
  sessions.forEach(function(s){s.internalKeys=s.internalKeys.map(function(id){return ordinal[id];});s.avgPostTestPercent=s.scoredPostTests?s.scoreSum/s.scoredPostTests:null;delete s.groupRefs;});
  // Compare the same attendance/session generation before combining the independently cached register and overview.
  var revision='';try{revision=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify([sessions,employeeRows,resources,attendanceRows])).map(function(b){return ('0'+(b&255).toString(16)).slice(-2);}).join('');}catch(e){}
  if(cacheKey){var registerCache={employeePacked:packEmployees(employeeRows),snapshotRevision:revision,attendancePacked:packAttendance(attendanceRows)};if(wireV2){if(cneReportCacheGeneration_()===generation)cneReportPutRegisterV2_(cacheKey,registerCache);}else putToScriptCache(cacheKey,registerCache,45);}
  logPerf('handleGetCNEAnalytics [participant aggregation and output]',startedAt,'CNEs:'+sessions.length+', visits:'+k.attendanceVisits);
  if(include)return register(employeeRows,revision,attendanceRows);
  var response={success:true,data:{period:period,kpis:k,status:Object.keys(statuses).map(function(n){return {name:n,value:statuses[n]};}),months:Object.keys(months).sort().map(function(n){return months[n];}),areas:areaRows,topics:topicRows,modes:groupRows('modes'),types:groupRows('types'),categories:groupRows('categories'),modules:groupRows('modules'),sessions:sessions,snapshotVersion:1,snapshotRevision:revision,resourceHours:Object.keys(resources).map(function(n){return resources[n];}),quality:quality,options:{types:Object.keys(options.types).sort(),areas:Object.keys(options.areas).sort(),modes:Object.keys(options.modes).sort()},employeeTotal:employeeRows.length,employeeRows:[]}};
  return finish(response);
}

// @cne-report-section deleted-archive
/**
 * Admin-only, read-only Deleted CNE Archive viewer.
 * Reads the existing Deleted_Archive and CNE_Participants sheets. Never creates,
 * updates, restores, or purges either sheet. Post-Test answers are NOT returned.
 */
function cneArchiveViewValue_(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return isNaN(value.getTime()) ? '' : value.toISOString();
  return String(value);
}
function cneArchiveViewSheet_() {
  var ss=getSpreadsheet('CNE');
  if (!ss) throw new Error('CNE spreadsheet is unavailable.');
  // Despite its historical name this accessor NEVER creates or repairs a tab.
  return getOrCreateDeletedArchiveSheet_(ss, null);
}
function cneArchiveViewField_(row, map, name) {
  var col=map[normalizeHeaderKey_(name)];
  return col===undefined ? '' : cneArchiveViewValue_(row[col]);
}
function cneArchiveViewRecord_(row, map) {
  var get=function(name){return cneArchiveViewField_(row,map,name);};
  return {
    cneId:get('CNE_ID'),topic:get('Topic'),cneType:get('CNE_Type'),area:get('Area'),
    fromDate:get('From_Date'),toDate:get('To_Date'),status:get('Status'),
    deletedAt:get('Deleted_At'),deletedBy:get('Deleted_By'),deleteReason:get('Delete_Reason'),
    teachingMode:get('Mode_of_Teaching'),kayakalpModule:get('Kayakalp_Module'),
    internalResourcePersons:get('Internal_Resource_Person_IDs'),
    externalResourcePersons:get('External_Resource_Persons')
  };
}
/** Paged list; archive metadata is returned only after server-side Admin validation. */
function handleGetDeletedCNEArchivePage(params, session) {
  var denied=requireAdmin(session); if(denied) return denied;
  params=params||{};
  var wantSnapshot=params.snapshot===true;
  var page=Math.floor(Number(params.page)||1),pageSize=Math.floor(Number(params.pageSize)||20);
  if(page<1||page>100000||pageSize<1||pageSize>100)
    return {success:false,errorCode:'INVALID_PAGE',message:'Invalid archive page or page size.'};
  var text=String(params.search||'').trim().toLowerCase().slice(0,120);
  var type=String(params.cneType||'ALL').trim().toUpperCase();
  var area=String(params.area||'').trim().toLowerCase().slice(0,120);
  var status=String(params.originalStatus||'ALL').trim();
  var from=String(params.deletedFrom||'').trim(),to=String(params.deletedTo||'').trim();
  if(type!=='ALL'&&!normalizeCNEType(type))
    return {success:false,errorCode:'INVALID_CNE_TYPE',message:'Unknown CNE type.'};
  if(['ALL','Scheduled','Completed','Canceled'].indexOf(status)<0)
    return {success:false,errorCode:'INVALID_STATUS',message:'Invalid original status.'};
  if((from&&!/^\d{4}-\d{2}-\d{2}$/.test(from))||(to&&!/^\d{4}-\d{2}-\d{2}$/.test(to))||(from&&to&&from>to))
    return {success:false,errorCode:'INVALID_DATE_RANGE',message:'Select a valid deletion date range.'};
  try {
    var sh=cneArchiveViewSheet_(),map=getHeaderMap(sh);
    ['cneid','deletedat','deletedby','deletereason'].forEach(function(key){
      if(map[key]===undefined)throw new Error('Deleted_Archive is missing required '+key+' header. Run Admin Verify Sheets.');
    });
    // Decline oversized snapshots before reading the Sheet; the browser falls back to paging.
    if(wantSnapshot&&sh.getLastRow()-1>5000)return {success:false,errorCode:'ARCHIVE_SNAPSHOT_TOO_LARGE',
      message:'Archive exceeds single-response limit; load in batches.'};
    var rows=sh.getLastRow()>1?sh.getRange(2,1,sh.getLastRow()-1,sh.getLastColumn()).getValues():[];
    var filtered=[],totals={Completed:0,Scheduled:0,Canceled:0};
    rows.forEach(function(row){
      var c=cneArchiveViewRecord_(row,map);
      if(!c.cneId)return;
      var normalized=normalizeCNEStatus(c.status)||c.status;
      if(type!=='ALL'&&String(c.cneType||'').toUpperCase()!==type)return;
      if(status!=='ALL'&&normalized!==status)return;
      if(area&&c.area.toLowerCase().indexOf(area)<0)return;
      if(text&&[c.cneId,c.topic,c.area,c.deleteReason].join(' ').toLowerCase().indexOf(text)<0)return;
      var day=c.deletedAt.slice(0,10);
      if(from&&day<from)return;
      if(to&&day>to)return;
      c.status=normalized;
      if(totals[normalized]!==undefined)totals[normalized]++;
      filtered.push(c);
    });
    filtered.sort(function(a,b){return b.deletedAt.localeCompare(a.deletedAt)||a.cneId.localeCompare(b.cneId);});
    if(wantSnapshot)return {success:true,data:{records:filtered,total:filtered.length,
      page:1,pageSize:filtered.length,hasMore:false,statusCounts:totals}};
    var offset=(page-1)*pageSize;
    return {success:true,data:{records:filtered.slice(offset,offset+pageSize),total:filtered.length,
      page:page,pageSize:pageSize,hasMore:offset+pageSize<filtered.length,statusCounts:totals}};
  } catch(err) {
    return {success:false,errorCode:'ARCHIVE_READ_FAILED',message:'Unable to read Deleted CNE Archive: '+String(err.message||err)};
  }
}
/** Read-only CNE metadata and paged attendance/results; never returns raw answers. */
function handleGetDeletedCNEArchiveDetails(params, session) {
  var denied=requireAdmin(session); if(denied) return denied;
  params=params||{};
  var cneId=String(params.cneId||'').trim();
  if(!cneId||cneId.length>120)return {success:false,errorCode:'INVALID_CNE_ID',message:'A valid CNE ID is required.'};
  var page=Math.floor(Number(params.participantPage)||1),pageSize=Math.floor(Number(params.participantPageSize)||50);
  if(page<1||page>100000||pageSize<1||pageSize>100)
    return {success:false,errorCode:'INVALID_PAGE',message:'Invalid participant page.'};
  try {
    var sh=cneArchiveViewSheet_(),map=getHeaderMap(sh),idCol=map['cneid'];
    if(idCol===undefined)throw new Error('Deleted_Archive is missing CNE_ID header.');
    var matched=findExactRowsInColumn_(sh,idCol,cneId,2);
    if(!matched.length)return {success:false,errorCode:'ARCHIVE_NOT_FOUND',message:'Archived CNE not found.'};
    if(matched.length!==1)return {success:false,errorCode:'ARCHIVE_INCONSISTENT',message:'Duplicate archived CNE IDs require administrative review.'};
    var headers=sh.getRange(1,1,1,sh.getLastColumn()).getValues()[0];
    var row=sh.getRange(matched[0],1,1,sh.getLastColumn()).getValues()[0];
    var record=cneArchiveViewRecord_(row,map);
    var originalFields=[];
    headers.forEach(function(header,idx){
      var key=normalizeHeaderKey_(header);
      if(!key||key==='deletedat'||key==='deletedby'||key==='deletereason')return;
      originalFields.push({label:String(header),value:cneArchiveViewValue_(row[idx])});
    });
    var raw=cneParticipantRows_(cneId),unique=Object.create(null),people=[];
    raw.forEach(function(r,idx){
      var id=String(r[0]||'').trim(),internalId=String(r[2]||'').trim(),name=String(r[3]||'').trim();
      var external=String(r[4]||'').trim().toUpperCase()==='EXTERNAL';
      // Name-only external participants are not merged with unrelated people.
      var identity=external?(internalId?'E:'+internalId:(id?'P:'+id:'ROW:'+idx)):
        (internalId?'I:'+normalizeEmpId(internalId):(id?'P:'+id:'ROW:'+idx));
      var attended=cneParticipantHasConfirmedAttendance_(r),completed=cnePostTestCompleted_(r);
      var person={participantId:id,employeeId:external?'':internalId,externalParticipantId:external?internalId:'',
        name:name,designation:String(r[5]||''),participantType:external?'EXTERNAL':'INTERNAL',
        attendanceStatus:String(r[6]||''),attendanceSource:String(r[7]||''),
        attended:attended,postTestCompleted:completed,
        postTestScore:completed&&r[11]!==''&&r[11]!=null?Number(r[11]):null,
        postTestTotal:completed&&r[12]!==''&&r[12]!=null?Number(r[12]):null,
        postTestPercentage:completed&&r[13]!==''&&r[13]!=null?Number(r[13]):null,
        submittedAt:completed?cneArchiveViewValue_(r[14]):''};
      if(unique[identity]===undefined){unique[identity]=people.length;people.push(person);}
      else {
        var pos=unique[identity],old=people[pos];
        if((attended&&!old.attended)||(completed&&!old.postTestCompleted))people[pos]=person;
      }
    });
    people.sort(function(a,b){return a.name.localeCompare(b.name)||a.employeeId.localeCompare(b.employeeId);});
    var totalConfirmed=0,completedCount=0,manualCount=0,scoreTotal=0,scoreCount=0;
    people.forEach(function(p){
      if(p.attended){totalConfirmed++;if(!p.postTestCompleted)manualCount++;}
      if(p.postTestCompleted){completedCount++;
        if(p.postTestPercentage!==null&&Number.isFinite(p.postTestPercentage)){
          scoreTotal+=p.postTestPercentage;scoreCount++;
        }
      }
    });
    var offset=(page-1)*pageSize;
    return {success:true,data:{record:record,originalFields:originalFields,
      summary:{totalParticipants:people.length,confirmedAttendance:totalConfirmed,
        manualAttendance:manualCount,postTestCompleted:completedCount,
        averagePostTestPercentage:scoreCount?Math.round(scoreTotal/scoreCount*10)/10:null},
      participants:people.slice(offset,offset+pageSize),participantTotal:people.length,
      participantPage:page,participantPageSize:pageSize,hasMore:offset+pageSize<people.length}};
  } catch(err) {
    return {success:false,errorCode:'ARCHIVE_DETAILS_FAILED',message:'Unable to retrieve archived CNE details: '+String(err.message||err)};
  }
}
