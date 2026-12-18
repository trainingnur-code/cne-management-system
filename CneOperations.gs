/**
 * Areas Management
 * Uses CacheService (TTL 60s) to avoid repeated sheet reads for frequent UI dropdowns.
 */
function handleGetAreas(params) {
  var startedAt = Date.now();
  var cacheKey = 'cne_areas_list';
  try {
    var cached = !params || !params.forceFresh ? CacheService.getScriptCache().get(cacheKey) : null;
    if (cached) {
      var parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) {
        logPerf('handleGetAreas [cache-hit]', startedAt);
        return { success: true, data: parsed, _cached: true };
      }
    }
  } catch (e) {}

  var sheet = getOrCreateSheet('Area');
  var data = cneCanonicalSheetData_(sheet,CNE_SHEET_HEADERS['Area']);
  var areas = [];
  
  for (var r = 1; r < data.length; r++) {
    var name = String(data[r][0] || '').trim();
    var status = String(data[r][1] || 'ACTIVE').trim().toUpperCase();
    if (name) {
      areas.push({
        id: 'AREA-' + r,
        name: name,
        status: (status === 'INACTIVE') ? 'INACTIVE' : 'ACTIVE',
        createdAt: data[r][2] ? String(data[r][2]) : ''
      });
    }
  }
  
  try {
    CacheService.getScriptCache().put(cacheKey, JSON.stringify(areas), 60);
  } catch (ce) {}

  logPerf('handleGetAreas [sheet-read]', startedAt, 'count: ' + areas.length);
  return { success: true, data: areas };
}

/**
 * Authoritative Area Status Helpers
 * Normalizes area names: String(areaName || '').trim().toUpperCase()
 * Uses existing Area cache (cne_areas_list) when safe, or performs authoritative sheet read when forceFresh is true.
 */
function getAreaStatusMap_(forceFresh) {
  var map = {};
  var areas = [];
  var cacheKey = 'cne_areas_list';
  if (!forceFresh) {
    try {
      var cached = CacheService.getScriptCache().get(cacheKey);
      if (cached) {
        var parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          areas = parsed;
        }
      }
    } catch (e) {}
  }
  if (areas.length === 0) {
    var sheet = getOrCreateSheet('Area');
    var data = cneCanonicalSheetData_(sheet,CNE_SHEET_HEADERS['Area']);
    for (var r = 1; r < data.length; r++) {
      var name = String(data[r][0] || '').trim();
      var status = String(data[r][1] || 'ACTIVE').trim().toUpperCase();
      if (name) {
        areas.push({
          id: 'AREA-' + r,
          name: name,
          status: (status === 'INACTIVE') ? 'INACTIVE' : 'ACTIVE',
          createdAt: data[r][2] ? String(data[r][2]) : ''
        });
      }
    }
    try {
      CacheService.getScriptCache().put(cacheKey, JSON.stringify(areas), 60);
    } catch (ce) {}
  }
  for (var i = 0; i < areas.length; i++) {
    var normName = String(areas[i].name || '').trim().toUpperCase();
    if (normName) {
      map[normName] = (areas[i].status === 'INACTIVE') ? 'INACTIVE' : 'ACTIVE';
    }
  }
  return map;
}

function isAreaActive_(areaName, forceFresh) {
  var norm = String(areaName || '').trim().toUpperCase();
  if (!norm) return false;
  var map = getAreaStatusMap_(forceFresh);
  return map[norm] === 'ACTIVE';
}

function requireActiveArea_(areaName, forceFresh) {
  // CNE Cell is a reserved administrative primary area. It is NOT an employee ward
  // and is deliberately excluded from allocated-staff calculations.
  if (String(areaName || '').trim().toUpperCase() === 'CNE CELL') return null;
  if (!isAreaActive_(areaName, forceFresh)) {
    return {
      success: false,
      errorCode: 'AREA_INACTIVE',
      message: 'The selected ward/area is inactive. Please select an active area.'
    };
  }
  return null;
}

/**
 * Normalized Area Matching Key for CNE Staff Count lookup
 * Performs normalized exact matching only: trim, collapse whitespace, lowercase.
 * Strict exact matching prevents false matches (e.g., 424A vs 424B).
 */
function normalizeAreaMatchingKey_(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Staff counts are managed in the main CNE database. No alternate tab,
 * spreadsheet or property is consulted. The existing execution handle is reused.
 */
function getCneStaffCountSheet_() {
  return getCNESpreadsheet().getSheetByName('Emp_Count');
}

/**
 * Read only the two authoritative columns, never the rest of this tab.
 * Accept recognizable headers in the first nonblank row, or headerless data.
 * A fully blank row is harmless; a partially empty/error/duplicate data row
 * is not a reliable staffing snapshot. Never silently publish its count as 0.
 * This helper is strictly read-only and is also used by manual diagnostics.
 */
function readCneStaffCountMaster114_() {
  var fail=function(message){return {success:false,message:message};};
  try {
    var sheet=getCneStaffCountSheet_();
    if (!sheet) return fail('Emp_Count tab is missing in the main CNE database.');
    var last=sheet.getLastRow();
    if(last<1)return fail('Emp_Count!A:B has no staff-count records.');
    var data=sheet.getRange(1,1,last,2).getValues();
    var map=Object.create(null),count=0,first=true;
    var error=/^#(?:REF!|N\/A|DIV\/0!|VALUE!|NAME\?|NUM!|NULL!|ERROR!|SPILL!|CALC!|GETTING_DATA|LOADING(?:\.\.\.)?)$/i;
    var normalizeHeader=function(v){return String(v).trim().toLowerCase().replace(/[^a-z0-9]/g,'');};
    for(var i=0;i<data.length;i++){
      var rawArea=data[i][0],rawTotal=data[i][1];
      var area=String(rawArea==null?'':rawArea).trim(),total=String(rawTotal==null?'':rawTotal).trim();
      if(!area&&!total)continue;
      if(error.test(area)||error.test(total))return fail('Formula error in Emp_Count!A:B at row '+(i+1)+'.');
      if(first){
        first=false;
        var ah=normalizeHeader(area),th=normalizeHeader(total);
        var areaHeader=ah==='area'||ah==='ward'||ah==='department'||ah==='areaward'||ah==='wardarea'||ah==='name'||ah==='wardname'||ah==='areaname'||ah==='departmentname'||ah.indexOf('ipdopd')>=0;
        var totalHeader=th==='total'||th==='count'||th==='staff'||th==='staffcount'||th==='employeecount'||th==='empcount'||th==='allottedstaff'||th==='totalallottedstaff'||th==='totalstaff'||th==='staffstrength'||th.indexOf('finaltotal')>=0;
        if(areaHeader&&totalHeader)continue;
      }
      var key=normalizeAreaMatchingKey_(area);
      if(!key||key==='__staff_master_unavailable__'||!total||
         (typeof rawTotal!=='number'&&typeof rawTotal!=='string')||
         (typeof rawTotal==='string'&&!/^\d+(?:\.0+)?$/.test(total))){
        return fail('Missing or invalid ward/count in Emp_Count!A:B at row '+(i+1)+'.');
      }
      var num=Number(rawTotal);
      if(!Number.isSafeInteger(num)||num<0)return fail('Staff count must be a non-negative whole number in Emp_Count!B'+(i+1)+'.');
      if(Object.prototype.hasOwnProperty.call(map,key))return fail('Duplicate normalized ward name in Emp_Count!A'+(i+1)+'.');
      map[key]=num;count++;
    }
    if(!count)return fail('Emp_Count!A:B has no valid staff-count records.');
    return {success:true,map:map,validRows:count,lastRow:last};
  } catch(err) {
    return fail('Unable to read Emp_Count!A:B from the main CNE database.');
  }
}

/**
 * Retain the existing 60-second display cache. Fresh scheduling always
 * validates the source, and an unsuccessful refresh never caches 0s.
 * A new key prevents reuse of the pre-V1.0.14 external-master cache.
 */
function getCneStaffCountMap_(forceFresh) {
  var cacheKey = 'cne_staff_count_map_emp_count_v114';
  if (!forceFresh) {
    try {
      var cached = CacheService.getScriptCache().get(cacheKey);
      if (cached) {
        var parsed = JSON.parse(cached);
        if (parsed && typeof parsed === 'object' && Object.keys(parsed).length>0) return parsed;
      }
    } catch (e) {}
  }

  var source = readCneStaffCountMaster114_();
  if(!source.success){
    try{CacheService.getScriptCache().remove(cacheKey);}catch(ignore){}
    console.warn('Staff-count master unavailable: '+source.message);
    return { __staff_master_unavailable__: true };
  }
  var map=source.map;
  try {
    CacheService.getScriptCache().put(cacheKey, JSON.stringify(map), 60);
  } catch (ce) {}
  return map;
}

/**
 * Returns allotted staff count for an Area name using normalized exact matching.
 * Returns 0 if missing, blank, or invalid. Never throws.
 */
function getStaffCountForArea_(areaName, staffMap) {
  if (!areaName) return 0;
  var map = staffMap || getCneStaffCountMap_(false);
  var key = normalizeAreaMatchingKey_(areaName);
  var val = map[key];
  if (val !== undefined && val !== null && !isNaN(val)) {
    return Number(val);
  }
  return 0;
}

/**
 * Canonical participating wards for a Ward-Level CNE. The primary/reporting
 * ward remains in the existing Area column: only that column grants authority
 * and drives statistics. Other selected wards affect display and staffing only.
 * Uses exact active-name matching and rejects duplicate/unknown/inactive wards.
 */
function resolveWardLevelWards_(wardInput, primaryArea, session, staffMap, statusMap) {
  if (!Array.isArray(wardInput) || wardInput.length === 0 || wardInput.length > 100) {
    return { success: false, errorCode: 'WARD_SELECTION_INVALID', message: 'Select at least one active participating ward.' };
  }
  var status = statusMap || getAreaStatusMap_(true);
  // Reserve CNE Cell for explicit ADMIN-led cross-ward selection.
  if (String(session && session.role || '').toUpperCase() === 'ADMIN') {
    status = Object.assign({}, status, { 'CNE CELL': 'ACTIVE' });
  }
  var staff = staffMap || getCneStaffCountMap_(true);
  if (staff.__staff_master_unavailable__) return {success: false, errorCode: 'WARD_STAFF_MASTER_UNAVAILABLE', message: 'CNE staff count master is unavailable. Please retry or contact Admin.'};
  var wards = [];
  var seen = {};
  for (var i = 0; i < wardInput.length; i++) {
    if (typeof wardInput[i] !== 'string') return { success: false, errorCode: 'WARD_SELECTION_INVALID', message: 'Invalid participating ward.' };
    var ward = sanitizeCellInput(wardInput[i]);
    var key = ward.trim().toUpperCase();
    if (!ward || ward.length > 160 || seen[key] || status[key] !== 'ACTIVE') {
      return { success: false, errorCode: 'WARD_SELECTION_INVALID', message: 'A participating ward is duplicated, invalid or inactive: ' + ward };
    }
    seen[key] = true;
    wards.push(ward);
  }
  var primary = String(primaryArea || '').trim();
  if (!seen[primary.toUpperCase()]) {
    return { success: false, errorCode: 'WARD_PRIMARY_INVALID', message: 'The Primary Ward must be included in the selected wards.' };
  }
  // Only Admin may select every active ward or use the reserved CNE Cell primary.
  // Enforce server-side; hiding Select All in React is insufficient.
  if (String(session && session.role || '').toUpperCase() !== 'ADMIN') {
    var activeKeys = Object.keys(status).filter(function(k) { return status[k] === 'ACTIVE' && k !== 'CNE CELL'; });
    if (seen['CNE CELL'] || (activeKeys.length > 0 && activeKeys.every(function(k){return !!seen[k];}))) {
      return { success:false,errorCode:'FORBIDDEN_ALL_WARDS',message:'Only Admin may select all active wards or use CNE Cell.' };
    }
  }
  var authorized = checkCNEAuthorized(session, primary, 'WARD_LEVEL');
  if (authorized) return { success: false, errorCode: 'FORBIDDEN', message: 'Primary Ward must be one of your authorized wards.' };
  var total = 0;
  // Each unique selected ward contributes its valid allotted count or zero.
  // Allotment is a planning denominator, not an attendance registration.
  for (var k = 0; k < wards.length; k++) {
    if (wards[k].trim().toUpperCase() !== 'CNE CELL') total += getStaffCountForArea_(wards[k], staff);
  }
  return { success: true, wards: wards, coverageAreasSnapshot: wards.join(', '), totalAllottedStaff: total };
}

/**
 * Common explicit ward validation. Reuses the Ward-Level resolver's strict
 * active-ward, deduplication and ownership rules. Only scheduled Central and
 * Ward-Level CNEs record an allotted-staff snapshot; completed unscheduled
 * CNEs only store ward names and the single reporting Area.
 */
function resolveCneParticipatingWards_(input, primary, session, staffMap, statusMap, countAllotted) {
  var result = resolveWardLevelWards_(input, primary, session,
    countAllotted ? staffMap : {}, statusMap);
  if (!result.success) return result;
  if (!countAllotted) {
    result.coverageAreasSnapshot = '';
    result.totalAllottedStaff = null;
  }
  return result;
}

/** Management-only read endpoint for exact ward staff counts (not employee rosters). */
function handleGetWardStaffCounts(params, session) {
  if (!session || (session.role !== 'ADMIN' && session.role !== 'AREA_INCHARGE')) {
    return { success: false, errorCode: 'FORBIDDEN', message: 'Only CNE schedulers may access allotted staff counts.' };
  }
  var fresh=Boolean(params&&params.forceFresh);
  var zip56Stage=Date.now();
  var names = getAreaStatusMap_(fresh);
  logPerf("Ward counts [Area master]",zip56Stage);zip56Stage=Date.now();
  var counts = getCneStaffCountMap_(fresh);
  logPerf("Ward counts [staff master]",zip56Stage);zip56Stage=Date.now();
  if (counts.__staff_master_unavailable__) return {success: false, errorCode: 'WARD_STAFF_MASTER_UNAVAILABLE', message: 'CNE staff count master is currently unavailable.'};
  var result = {};
  Object.keys(names).forEach(function(name) {
    if (names[name] === 'ACTIVE') {
      var key = normalizeAreaMatchingKey_(name);
      result[name] = (typeof counts[key] === 'number' && isFinite(counts[key])) ? counts[key] : 0;
    }
  });
  return { success: true, data: result };
}

function parseParticipatingWards_(raw, primary) {
  if (typeof raw === 'string' && raw.trim()) {
    try {
      var decoded = JSON.parse(raw);
      if (Array.isArray(decoded) && decoded.length > 0 && decoded.every(function(w){return typeof w === 'string' && w.trim();})) {
        return decoded;
      }
    } catch (ignored) {}
  }
  return primary ? [primary] : [];
}

function handleAddArea(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  var areaName = sanitizeCellInput(params.name);
  if (!areaName) return { success: false, message: 'Area name is required.' };
  
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var freshAdminCheck = requireFreshAdminMutation(session);
    if (!freshAdminCheck.success) return freshAdminCheck;
    session = freshAdminCheck.session;
  } catch (e) {
    return { success: false, message: 'Server is busy processing another request. Please try again.' };
  }
  
  try {
    var sheet = getOrCreateSheet('Area');
    var data = cneCanonicalSheetData_(sheet,CNE_SHEET_HEADERS['Area']);
    
    for (var r = 1; r < data.length; r++) {
      if (String(data[r][0]).trim().toLowerCase() === areaName.toLowerCase()) {
        return { success: false, message: 'An area with this name already exists.' };
      }
    }
    
    var createdAt = new Date().toISOString();
    cneAppendHeaderRows_(sheet,CNE_SHEET_HEADERS['Area'],[[areaName,'ACTIVE',createdAt]]);
    var updatedAreas = [];
    for (var ar = 1; ar < data.length; ar++) {
      var exName = String(data[ar][0] || '').trim();
      if (exName) {
        updatedAreas.push({
          id: 'AREA-' + ar,
          name: exName,
          status: String(data[ar][1] || 'ACTIVE').trim().toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
          createdAt: data[ar][2] ? String(data[ar][2]) : ''
        });
      }
    }
    updatedAreas.push({ id: 'AREA-' + data.length, name: areaName, status: 'ACTIVE', createdAt: createdAt });
    try {
      CacheService.getScriptCache().remove('cne_areas_list');
      CacheService.getScriptCache().put('cne_areas_list', JSON.stringify(updatedAreas), 60);
    } catch (e) {}
    if (params.inchargeEmpId || params.inchargeId || params.employeeId) {
      invalidateUserRoleCache(params.inchargeEmpId || params.inchargeId || params.employeeId);
    }
    logAuditAction('ADD_AREA', session.employeeId, 'Added area: ' + areaName, 'SUCCESS');
    return { success: true, message: 'Area added successfully.', data: updatedAreas };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Group exact-cell rename changes into vertical runs in the same physical column.
 * Only contiguous target cells are batched: unrelated columns and rows are never
 * rewritten. Preflight rejects duplicate coordinates before any mutation.
 * Callers register each original cell in their existing rollback journal BEFORE
 * attempting setValues(), since a failed Sheets call may have partially applied.
 */
function cneContiguousRenameRuns_(changes) {
  var sorted = (changes || []).slice().sort(function(a, b) {
    return (a.col - b.col) || (a.row - b.row);
  });
  var runs = [], current = [], previous = null;
  for (var i = 0; i < sorted.length; i++) {
    var item = sorted[i];
    if (!item || !Number.isInteger(item.row) || item.row < 2 ||
        !Number.isInteger(item.col) || item.col < 1) {
      throw new Error('INVALID_RENAME_COORDINATE');
    }
    if (previous && item.col === previous.col && item.row === previous.row) {
      throw new Error('DUPLICATE_RENAME_COORDINATE');
    }
    if (current.length && (item.col !== previous.col || item.row !== previous.row + 1)) {
      runs.push(current);
      current = [];
    }
    current.push(item);
    previous = item;
  }
  if (current.length) runs.push(current);
  return runs;
}

function handleUpdateArea(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  var oldName = String(params.oldName || '').trim();
  var newName = sanitizeCellInput(params.name);
  var rawStatus = params.status !== undefined ? String(params.status).trim().toUpperCase() : '';
  var status = (rawStatus === 'INACTIVE' || rawStatus === 'ACTIVE') ? rawStatus : 'ACTIVE';
  
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var freshAdminCheck = requireFreshAdminMutation(session);
    if (!freshAdminCheck.success) {lock.releaseLock();return freshAdminCheck;}
    session = freshAdminCheck.session;
  } catch (e) {
    return { success: false, message: 'Server is busy. Please try again.' };
  }
  
  try {
    var ss = getSpreadsheet('CNE');
    var sheet = ss.getSheetByName('Area');
    if (!sheet) return { success: false, message: 'Area sheet not found.' };
    
    var data = cneCanonicalSheetData_(sheet,CNE_SHEET_HEADERS['Area']);
    var isRename = Boolean(newName && newName.toLowerCase() !== oldName.toLowerCase());
    var oldNorm = oldName.toUpperCase();

    // Validate duplicate name if renaming
    if (isRename) {
      for (var dr = 1; dr < data.length; dr++) {
        if (String(data[dr][0]).trim().toLowerCase() === newName.toLowerCase()) {
          return { success: false, message: 'An area with this name already exists.' };
        }
      }
    }

    var targetAreaRow = -1;
    var currentStatus = 'ACTIVE';
    for (var r = 1; r < data.length; r++) {
      if (String(data[r][0]).trim().toLowerCase() === oldName.toLowerCase()) {
        targetAreaRow = r + 1;
        currentStatus = String(data[r][1] || 'ACTIVE').trim().toUpperCase();
        break;
      }
    }

    if (targetAreaRow === -1) {
      return { success: false, message: 'Area not found.' };
    }

    var targetStatus = rawStatus ? status : currentStatus;

    // If NOT renaming (status update only), perform simple atomic master update
    if (!isRename) {
      if(targetStatus!==currentStatus){
        var statusRoleSheet=ss.getSheetByName('Role'),affected=[];
        if(statusRoleSheet&&statusRoleSheet.getLastRow()>1){
          var statusRoleLayout=cneHeaderLayout_(statusRoleSheet,['Employee_ID_No','Department_Area']);
          var statusRoleRows=statusRoleSheet.getDataRange().getValues();
          for(var sri=1;sri<statusRoleRows.length;sri++){
            var raw=String(statusRoleRows[sri][statusRoleLayout.positions[1]]||'').trim(),areas;
            try{areas=JSON.parse(raw);if(!Array.isArray(areas))throw new Error('not array');}catch(ignored){areas=raw.split(/[,;\n]+/);}
            if(areas.some(function(a){return String(a||'').trim().toUpperCase()===oldNorm;}))affected.push(normalizeEmpId(statusRoleRows[sri][statusRoleLayout.positions[0]]));
          }
        }
        if(affected.length)cneRevokeLoginSessions_('EMPLOYEES',affected,null);
      }
      cneUpdateHeaderFields_(sheet,targetAreaRow,{Status:targetStatus});
      data[targetAreaRow - 1][1] = targetStatus;
      var statusUpdatedAreas = [];
      for (var sr = 1; sr < data.length; sr++) {
        var sName = String(data[sr][0] || '').trim();
        if (sName) {
          statusUpdatedAreas.push({
            id: 'AREA-' + sr,
            name: sName,
            status: String(data[sr][1] || 'ACTIVE').trim().toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
            createdAt: data[sr][2] ? String(data[sr][2]) : ''
          });
        }
      }
      try {
        CacheService.getScriptCache().remove('cne_areas_list');
        CacheService.getScriptCache().put('cne_areas_list', JSON.stringify(statusUpdatedAreas), 60);
      } catch (e) {}

      // Invalidate incharge cached role if incharge column is present in Area sheet
      var inchargeCol = -1;
      for (var c = 0; c < data[0].length; c++) {
        var ah = String(data[0][c]).toLowerCase().trim();
        if (ah.indexOf('incharge') !== -1 && ah.indexOf('id') !== -1) inchargeCol = c;
      }
      if (inchargeCol !== -1 && data[targetAreaRow - 1][inchargeCol]) {
        invalidateUserRoleCache(data[targetAreaRow - 1][inchargeCol]);
      }
      if (params.inchargeEmpId || params.inchargeId || params.employeeId) {
        invalidateUserRoleCache(params.inchargeEmpId || params.inchargeId || params.employeeId);
      }

      logAuditAction('UPDATE_AREA', session.employeeId, 'Updated area: ' + oldName + ' status: ' + targetStatus, 'SUCCESS');
      return { success: true, message: 'Area updated successfully.', data: statusUpdatedAreas };
    }

    // ---------------------------------------------------------
    // RENAME FLOW: Prepare dependent updates in memory first
    // ---------------------------------------------------------
    var roleUpdates = [];
    var roleAffectedEmpIds = [];
    var roleSheet = ss.getSheetByName('Role');
    if (roleSheet) {
      var rData = roleSheet.getDataRange().getValues();
      if (rData.length > 1) {
        var roleColumns=cneHeaderLayout_(roleSheet,['Employee_ID_No','Department_Area']);
        var rEmpCol=roleColumns.positions[0],rAreaCol=roleColumns.positions[1];

        for (var ri = 1; ri < rData.length; ri++) {
          var rawEmpArea = String(rData[ri][rAreaCol] || '').trim();
          if (!rawEmpArea) continue;

          var isJson = false;
          var tokens = [];
          if (rawEmpArea.charAt(0) === '[' && rawEmpArea.charAt(rawEmpArea.length - 1) === ']') {
            try {
              var parsedJson = JSON.parse(rawEmpArea);
              if (Array.isArray(parsedJson)) {
                tokens = parsedJson;
                isJson = true;
              }
            } catch (pe) {}
          }
          if (!isJson) {
            tokens = rawEmpArea.split(/[,;\n]+/).map(function(s) { return String(s).trim(); }).filter(Boolean);
          }

          var rowChanged = false;
          var updatedTokens = [];
          for (var ti = 0; ti < tokens.length; ti++) {
            var tokenStr = String(tokens[ti] || '').trim();
            if (tokenStr.toUpperCase() === oldNorm) {
              updatedTokens.push(newName);
              rowChanged = true;
            } else {
              updatedTokens.push(tokenStr);
            }
          }

          if (rowChanged) {
            var serializedArea = isJson ? JSON.stringify(updatedTokens) : updatedTokens.join(', ');
            var rEmpId = normalizeEmpId(rData[ri][rEmpCol]);
            if (rEmpId && roleAffectedEmpIds.indexOf(rEmpId) === -1) {
              roleAffectedEmpIds.push(rEmpId);
            }
            roleUpdates.push({
              row: ri + 1,
              col: rAreaCol + 1,
              oldVal: rawEmpArea,
              newVal: serializedArea
            });
          }
        }
      }
    }

    var cneUpdates = [];
    var cneSheet = ss.getSheetByName('CNE_Schedule');
    if (cneSheet) {
      var cneData = cneSheet.getDataRange().getValues();
      if (cneData.length > 1) {
        var cneColMap = getHeaderMap(cneSheet);
        var cneAreaCol=cneHeaderLayout_(cneSheet,['Area']).positions[0];
        for (var ci = 1; ci < cneData.length; ci++) {
          var cneAreaVal = String(cneData[ci][cneAreaCol] || '').trim();
          if (cneAreaVal.toUpperCase() === oldNorm) {
            cneUpdates.push({
              row: ci + 1,
              col: cneAreaCol + 1,
              oldVal: cneData[ci][cneAreaCol],
              newVal: newName
            });
          }
          // New explicit participating-ward lists follow Area rename transactionally.
          // Old legacy coverage snapshots are NOT interpreted as user selections.
          var selectedCol = cneColMap['participatingwards'];
          if (selectedCol !== undefined && String(cneData[ci][selectedCol] || '').trim()) {
            var originalJson = String(cneData[ci][selectedCol]);
            var currentWards;
            try {
              currentWards = JSON.parse(originalJson);
              if (!Array.isArray(currentWards) || !currentWards.every(function(w){return typeof w === 'string';})) throw new Error('Invalid list');
            } catch (invalidWardData) {
              return { success: false, errorCode: 'WARD_SELECTION_INVALID', message: 'Ward rename stopped because a saved participating-ward list is malformed.' };
            }
            var renamedSelection = currentWards.map(function(w) { return w.trim().toUpperCase() === oldNorm ? newName : w; });
            if (renamedSelection.join('\u0001') !== currentWards.join('\u0001')) {
              cneUpdates.push({row:ci+1, col:selectedCol+1, oldVal:cneData[ci][selectedCol], newVal:JSON.stringify(renamedSelection)});
              var snapCol = cneColMap['coverageareassnapshot'];
              if (snapCol !== undefined) {
                cneUpdates.push({row:ci+1, col:snapCol+1, oldVal:cneData[ci][snapCol], newVal:renamedSelection.join(', ')});
              }
            }
          }
        }
      }
    }

    // ---------------------------------------------------------
    // EXECUTE WRITES WITH ROLLBACK TRACKING
    // Preferred order:
    // 1. Role references (only affected cells, rollback registered BEFORE write)
    // 2. CNE Schedule references (only affected cells, rollback registered BEFORE write)
    // 3. Area master name and status last (atomically with setValues, rollback registered BEFORE write)
    // ---------------------------------------------------------
    var executedRollbacks = [];
    try {
      if(roleAffectedEmpIds.length)cneRevokeLoginSessions_('EMPLOYEES',roleAffectedEmpIds,null);
      // 1. Update dependent Role references (only affected cells)
      if (roleSheet && roleUpdates.length > 0) {
        var roleRuns = cneContiguousRenameRuns_(roleUpdates);
        for (var ru = 0; ru < roleRuns.length; ru++) {
          var roleRun = roleRuns[ru];
          if (roleRun.length === 1) {
            var rItem = roleRun[0];
            executedRollbacks.push({ sheet: roleSheet, row: rItem.row, col: rItem.col, oldVal: rItem.oldVal });
            roleSheet.getRange(rItem.row, rItem.col).setValue(rItem.newVal);
          } else {
            for (var rx = 0; rx < roleRun.length; rx++) {
              var roleCell = roleRun[rx];
              executedRollbacks.push({ sheet: roleSheet, row: roleCell.row, col: roleCell.col, oldVal: roleCell.oldVal });
            }
            roleSheet.getRange(roleRun[0].row, roleRun[0].col, roleRun.length, 1)
              .setValues(roleRun.map(function(cell) { return [cell.newVal]; }));
          }
        }
      }

      // 2. Update dependent CNE Schedule references (only affected cells)
      if (cneSheet && cneUpdates.length > 0) {
        var cneRuns = cneContiguousRenameRuns_(cneUpdates);
        for (var cu = 0; cu < cneRuns.length; cu++) {
          var cneRun = cneRuns[cu];
          if (cneRun.length === 1) {
            var cItem = cneRun[0];
            executedRollbacks.push({ sheet: cneSheet, row: cItem.row, col: cItem.col, oldVal: cItem.oldVal });
            cneSheet.getRange(cItem.row, cItem.col).setValue(cItem.newVal);
          } else {
            for (var cx = 0; cx < cneRun.length; cx++) {
              var cneCell = cneRun[cx];
              executedRollbacks.push({ sheet: cneSheet, row: cneCell.row, col: cneCell.col, oldVal: cneCell.oldVal });
            }
            cneSheet.getRange(cneRun[0].row, cneRun[0].col, cneRun.length, 1)
              .setValues(cneRun.map(function(cell) { return [cell.newVal]; }));
          }
        }
      }

      // 3. Update Area master name + status together.
      // Register BOTH rollback values BEFORE attempting the grouped write.
      var oldAreaMasterName = String(data[targetAreaRow - 1][0] || '').trim();
      var oldAreaMasterStatus = String(data[targetAreaRow - 1][1] || 'ACTIVE').trim().toUpperCase();

      executedRollbacks.push({sheet:sheet,row:targetAreaRow,col:cneHeaderColumn_(sheet,'Area'),oldVal:oldAreaMasterName});
      executedRollbacks.push({sheet:sheet,row:targetAreaRow,col:cneHeaderColumn_(sheet,'Status'),oldVal:oldAreaMasterStatus});
      // One header-directed mutation: column positions may be rearranged.
      cneUpdateHeaderFields_(sheet,targetAreaRow,{Area:newName,Status:targetStatus});
    } catch (writeErr) {
      // Propagation failure encountered: Attempt rollback
      var rollbackSucceeded = true;
      for (var rb = executedRollbacks.length - 1; rb >= 0; rb--) {
        try {
          var rbItem = executedRollbacks[rb];
          rbItem.sheet.getRange(rbItem.row, rbItem.col).setValue(rbItem.oldVal);
        } catch (rbErr) {
          rollbackSucceeded = false;
          console.error('Rollback step failed at row ' + rbItem.row + ', col ' + rbItem.col + ': ' + (rbErr.message || rbErr));
        }
      }

      // Invalidate caches even on failure to avoid serving stale data
      try { CacheService.getScriptCache().remove('cne_areas_list'); } catch (e) {}
      _inMemoryRoleCache = {};
      for (var fa = 0; fa < roleAffectedEmpIds.length; fa++) {
        invalidateUserRoleCache(roleAffectedEmpIds[fa]);
      }

      logAuditAction(
        'AREA_RENAME_FAILED',
        session.employeeId,
        'Failed renaming ' + oldName + ' -> ' + newName + ': ' + (writeErr.message || writeErr) + (rollbackSucceeded ? ' (Rollback completed)' : ' (Rollback partial/failed)'),
        'FAILURE'
      );

      if (!rollbackSucceeded) {
        return {
          success: false,
          errorCode: 'AREA_RENAME_RECONCILIATION_REQUIRED',
          message: 'Ward/area rename encountered an unexpected error and requires administrator review.'
        };
      }

      return {
        success: false,
        errorCode: 'AREA_RENAME_FAILED',
        message: 'Ward/area rename could not be completed safely. No changes were finalized. Please try again.'
      };
    }

    // ---------------------------------------------------------
    // SUCCESS: Invalidate caches & audit log
    // ---------------------------------------------------------
    data[targetAreaRow - 1][0] = newName;
    data[targetAreaRow - 1][1] = targetStatus;
    var renamedAreas = [];
    for (var rr = 1; rr < data.length; rr++) {
      var rName = String(data[rr][0] || '').trim();
      if (rName) {
        renamedAreas.push({
          id: 'AREA-' + rr,
          name: rName,
          status: String(data[rr][1] || 'ACTIVE').trim().toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
          createdAt: data[rr][2] ? String(data[rr][2]) : ''
        });
      }
    }
    try {
      CacheService.getScriptCache().remove('cne_areas_list');
      CacheService.getScriptCache().put('cne_areas_list', JSON.stringify(renamedAreas), 60);
    } catch (e) {}
    _inMemoryRoleCache = {};

    for (var sa = 0; sa < roleAffectedEmpIds.length; sa++) {
      invalidateUserRoleCache(roleAffectedEmpIds[sa]);
    }

    if (params.inchargeEmpId || params.inchargeId || params.employeeId) {
      invalidateUserRoleCache(params.inchargeEmpId || params.inchargeId || params.employeeId);
    }

    logAuditAction(
      'AREA_RENAMED',
      session.employeeId,
      'Renamed area: ' + oldName + ' -> ' + newName + ' (Role rows updated: ' + roleUpdates.length + ', CNE rows updated: ' + cneUpdates.length + ')',
      'SUCCESS'
    );

    return { success: true, message: 'Area updated successfully.', data: renamedAreas };
  } finally {
    lock.releaseLock();
  }
}

/** Admin-managed Kayakalp dropdown master. IDs are internal to master administration; CNEs store only the name. */
var DEFAULT_KAYAKALP_MODULES_ = [
  'Biomedical waste management',
  'Infection prevention and control',
  'Patient safety and incident reporting',
  'Disaster preparedness and fire safety',
  'Spill management',
  'Hand hygiene and PPE',
  'Needle-stick injury prevention and management',
  '3 Rs (Reduce, Reuse, Recycle) Training',
  'Mock drills for Fire Safety',
  'Mock drills for climate disasters',
  'Others'
];

function readKayakalpModules_() {
  // Read only. If not initialized, prompt Admin Verify Sheets; no implicit mutation.
  var sh = getOrCreateSheet('Kayakalp_Modules');
  var data = cneCanonicalSheetData_(sh, CNE_SHEET_HEADERS['Kayakalp_Modules']);
  var list = [], ids = Object.create(null);
  for (var r=1; r<data.length; r++) {
    var id=String(data[r][0]||'').trim(), name=String(data[r][1]||'').trim();
    if(!id || !name) continue;
    if(ids[id.toUpperCase()]) throw new Error('Duplicate Kayakalp Module ID: '+id);
    ids[id.toUpperCase()]=true;
    list.push({id:id,name:name,status:String(data[r][2]||'ACTIVE').trim().toUpperCase()==='INACTIVE'?'INACTIVE':'ACTIVE',
      displayOrder:Number(data[r][3])||r,updatedAt:String(data[r][4]||'')});
  }
  list.sort(function(a,b){return a.displayOrder-b.displayOrder||a.name.localeCompare(b.name);});
  return list;
}
function handleGetKayakalpModules() {
  try { return {success:true,data:readKayakalpModules_()}; }
  catch(e){return {success:false,errorCode:'KAYAKALP_MASTER_UNAVAILABLE',message:'Kayakalp modules are not initialized. Ask Admin to run Verify Sheets. '+String(e.message||e)};}
}
/** Validate the optional displayed module name against the Admin-managed master.
 * Only names are written to each CNE (JSON array for multiple selections). Unchanged historical names remain valid
 * even if an Admin later deactivates or renames the master option.
 */
function resolveKayakalpModule_(moduleName, allowedExistingName, moduleList) {
  var raw=String(moduleName||'').trim(), previous=String(allowedExistingName||'').trim();
  if(!raw)return {success:true,name:''};
  if(raw.length>50000)return {success:false,errorCode:'INVALID_KAYAKALP_MODULE',message:'Too many Kayakalp modules.'};
  var names=cneKayakalpNames_(raw,true), old=cneKayakalpNames_(previous), seen=Object.create(null), result=[], list=moduleList;
  // Historical literal names are still accepted; all new names must resolve against the master.
  for(var i=0;i<names.length;i++){
    var name=sanitizeCellInput(names[i]).trim();
    if(!name||name.length>120)return {success:false,errorCode:'INVALID_KAYAKALP_MODULE',message:'Invalid Kayakalp module name.'};
    var foundName=name;
    if(old.indexOf(name)<0){
      try{if(!list)list=readKayakalpModules_();}catch(e){return {success:false,errorCode:'KAYAKALP_MASTER_UNAVAILABLE',message:'Ask Admin to run Verify Sheets before selecting a Kayakalp module.'};}
      var found=list.filter(function(item){return item.name.toLowerCase()===name.toLowerCase();})[0];
      if(!found)return {success:false,errorCode:'INVALID_KAYAKALP_MODULE',message:'Select a valid Kayakalp Training Module.'};
      if(found.status!=='ACTIVE')return {success:false,errorCode:'KAYAKALP_MODULE_INACTIVE',message:'The selected Kayakalp module is inactive.'};
      foundName=found.name;
    }
    var key=foundName.toLowerCase();if(seen[key])return {success:false,errorCode:'INVALID_KAYAKALP_MODULE',message:'Duplicate Kayakalp module.'};seen[key]=true;result.push(foundName);
  }
  return {success:true,name:result.length===1?result[0]:JSON.stringify(result)};
}
function cneKayakalpNames_(value,keepDuplicates){
  var text=String(value||'').trim();if(!text)return [];
  if(text.charAt(0)==='['){try{var a=JSON.parse(text);if(Array.isArray(a)&&a.length&&a.every(function(x){return typeof x==='string'&&x.trim();})){return a.map(function(x){return x.trim();}).filter(function(x,i,all){return keepDuplicates||all.indexOf(x)===i;});}}catch(e){}}
  return [text];
}
function handleAddKayakalpModule(params,session) {
  var denied=requireAdmin(session);if(denied)return denied;
  var name=sanitizeCellInput(params&&params.name||'').trim();
  if(name.charAt(0)==='['&&cneKayakalpNames_(name)[0]!==name)return {success:false,errorCode:'INVALID_MODULE_NAME',message:'A module name cannot itself be a JSON array.'};
  if(name.length<2 || name.length>120) return {success:false,errorCode:'INVALID_MODULE_NAME',message:'Enter a module name of 2–120 characters.'};
  var lock=LockService.getScriptLock();
  try {lock.waitLock(15000);}catch(e){return {success:false,errorCode:'BUSY',message:'Server busy. Retry.'};}
  try {
    var fresh=requireFreshAdminMutation(session);if(!fresh.success)return fresh;session=fresh.session;
    var list=readKayakalpModules_();
    if(list.some(function(m){return m.name.toLowerCase()===name.toLowerCase();}))
      return {success:false,errorCode:'DUPLICATE_MODULE',message:'That Kayakalp module already exists.'};
    var id='KAYA_'+Utilities.getUuid().replace(/-/g,'').slice(0,16).toUpperCase();
    var maxOrder=list.reduce(function(max,m){return Math.max(max,m.displayOrder);},0);
    var sheet=getOrCreateSheet('Kayakalp_Modules');
    cneAppendHeaderRows_(sheet,CNE_SHEET_HEADERS['Kayakalp_Modules'],[[id,name,'ACTIVE',maxOrder+1,new Date().toISOString()]]);
    logAuditAction('ADD_KAYAKALP_MODULE',session.employeeId,'Added Kayakalp module ID '+id,'SUCCESS');
    return {success:true,data:readKayakalpModules_()};
  }finally{lock.releaseLock();}
}
function handleUpdateKayakalpModule(params,session) {
  var denied=requireAdmin(session);if(denied)return denied;
  var id=String(params&&params.id||'').trim(),name=sanitizeCellInput(params&&params.name||'').trim();
  var status=String(params&&params.status||'').trim().toUpperCase();
  var order=Number(params&&params.displayOrder);
  if(!id||name.length<2||name.length>120||(name.charAt(0)==='['&&cneKayakalpNames_(name)[0]!==name)||['ACTIVE','INACTIVE'].indexOf(status)<0||!Number.isInteger(order)||order<1||order>100000)
    return {success:false,errorCode:'INVALID_MODULE_UPDATE',message:'Supply a module ID, name, valid status and positive display order.'};
  var lock=LockService.getScriptLock();
  try{lock.waitLock(15000);}catch(e){return {success:false,errorCode:'BUSY',message:'Server busy. Retry.'};}
  try{
    var fresh=requireFreshAdminMutation(session);if(!fresh.success)return fresh;session=fresh.session;
    var sh=getOrCreateSheet('Kayakalp_Modules');
    var data=cneCanonicalSheetData_(sh,CNE_SHEET_HEADERS['Kayakalp_Modules']);
    var rowIndex=-1;
    for(var r=1;r<data.length;r++){
      if(String(data[r][0]||'').toUpperCase()===id.toUpperCase())rowIndex=r+1;
      if(String(data[r][1]||'').toLowerCase()===name.toLowerCase() && String(data[r][0]||'').toUpperCase()!==id.toUpperCase())
        return {success:false,errorCode:'DUPLICATE_MODULE',message:'That Kayakalp module name already exists.'};
    }
    if(rowIndex<2)return {success:false,errorCode:'MODULE_NOT_FOUND',message:'Kayakalp module not found.'};
    // 'Others' is a special dropdown sentinel: keep its label stable for legacy sessions.
    if(id.toUpperCase()==='KAYA_011' && name!=='Others')return {success:false,errorCode:'RESERVED_MODULE',message:'The Others option can be reordered or deactivated but not renamed.'};
    cneUpdateHeaderFields_(sh,rowIndex,{Module_Name:name,Status:status,Display_Order:order,Updated_At:new Date().toISOString()});
    logAuditAction('UPDATE_KAYAKALP_MODULE',session.employeeId,'Updated Kayakalp module ID '+id+' / '+status,'SUCCESS');
    return {success:true,data:readKayakalpModules_()};
  }finally{lock.releaseLock();}
}

/**
 * Teaching Mode Master Management
 * Admin controls only Name + ACTIVE/INACTIVE. Updated At is backend metadata.
 */
var DEFAULT_TEACHING_MODES_ = [
  'Lecture Cum Discussion',
  'Demonstration',
  'Hands-on Training',
  'Workshop',
  'Case Study Presentation',
  'Simulation'
];

function ensureTeachingModeSheet_() {
  var sheet = getOrCreateSheet('Teaching_Mode', ['Mode_Name', 'Status', 'Updated_At']);
  if (sheet.getLastRow() <= 1) {
    var now = new Date().toISOString();
    var rows = DEFAULT_TEACHING_MODES_.map(function(name) {
      return [name, 'ACTIVE', now];
    });
    if (rows.length > 0) {
      // Fixed-range idempotent seeding prevents duplicate defaults on concurrent first reads.
      cneWriteHeaderRows_(sheet,CNE_SHEET_HEADERS['Teaching_Mode'],rows,2);
    }
  }
  return sheet;
}

function readTeachingModesFromSheet_() {
  var sheet = ensureTeachingModeSheet_();
  var data = cneCanonicalSheetData_(sheet,CNE_SHEET_HEADERS['Teaching_Mode']);
  var modes = [];
  for (var r = 1; r < data.length; r++) {
    var name = String(data[r][0] || '').trim();
    if (!name) continue;
    var status = String(data[r][1] || 'ACTIVE').trim().toUpperCase();
    modes.push({
      name: name,
      status: status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      updatedAt: data[r][2] ? String(data[r][2]) : ''
    });
  }
  modes.sort(function(a, b) {
    return String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
  });
  return modes;
}

function handleGetTeachingModes(params) {
  var startedAt = Date.now();
  var cacheKey = 'cne_teaching_modes_list';
  try {
    var cached = CacheService.getScriptCache().get(cacheKey);
    if (cached) {
      var parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) {
        logPerf('handleGetTeachingModes [cache-hit]', startedAt);
        return { success: true, data: parsed, _cached: true };
      }
    }
  } catch (e) {}

  var modes = readTeachingModesFromSheet_();
  try {
    CacheService.getScriptCache().put(cacheKey, JSON.stringify(modes), 60);
  } catch (cacheErr) {}
  logPerf('handleGetTeachingModes [sheet-read]', startedAt, 'count: ' + modes.length);
  return { success: true, data: modes };
}

function getTeachingModeStatusMap_(forceFresh) {
  var cacheKey = 'cne_teaching_modes_list';
  var modes = [];
  if (!forceFresh) {
    try {
      var cached = CacheService.getScriptCache().get(cacheKey);
      if (cached) {
        var parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) modes = parsed;
      }
    } catch (e) {}
  }
  if (modes.length === 0) {
    modes = readTeachingModesFromSheet_();
    try {
      CacheService.getScriptCache().put(cacheKey, JSON.stringify(modes), 60);
    } catch (cacheErr) {}
  }

  var map = {};
  for (var i = 0; i < modes.length; i++) {
    var key = String(modes[i].name || '').trim().toUpperCase();
    if (!key) continue;
    map[key] = String(modes[i].status || 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
  }
  return map;
}

function isTeachingModeActive_(modeName, forceFresh) {
  var normalized = String(modeName || '').trim().toUpperCase();
  if (!normalized) return false;
  return getTeachingModeStatusMap_(forceFresh)[normalized] === 'ACTIVE';
}

function requireActiveTeachingMode_(modeName, forceFresh) {
  if (!String(modeName || '').trim()) {
    return {
      success: false,
      errorCode: 'TEACHING_MODE_REQUIRED',
      message: 'Teaching Mode is required. Please select a Teaching Mode explicitly.'
    };
  }
  if (!isTeachingModeActive_(modeName, forceFresh)) {
    return {
      success: false,
      errorCode: 'TEACHING_MODE_INACTIVE',
      message: 'The selected Teaching Mode is inactive. Please select an active Teaching Mode.'
    };
  }
  return null;
}

function handleAddTeachingMode(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  var modeName = sanitizeCellInput(params.name);
  if (!modeName) return { success: false, message: 'Teaching Mode name is required.' };

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var freshAdminCheck = requireFreshAdminMutation(session);
    if (!freshAdminCheck.success) return freshAdminCheck;
    session = freshAdminCheck.session;
  } catch (e) {
    return { success: false, message: 'Server is busy processing another request. Please try again.' };
  }

  try {
    var sheet = ensureTeachingModeSheet_();
    var data = cneCanonicalSheetData_(sheet,CNE_SHEET_HEADERS['Teaching_Mode']);
    var normalized = modeName.toUpperCase();
    for (var r = 1; r < data.length; r++) {
      if (String(data[r][0] || '').trim().toUpperCase() === normalized) {
        return { success: false, message: 'A Teaching Mode with this name already exists.' };
      }
    }

    var addedAt = new Date().toISOString();
    cneAppendHeaderRows_(sheet,CNE_SHEET_HEADERS['Teaching_Mode'],[[modeName,'ACTIVE',addedAt]]);
    var addedModes = [];
    for (var mr = 1; mr < data.length; mr++) {
      var mName = String(data[mr][0] || '').trim();
      if (mName) {
        addedModes.push({
          name: mName,
          status: String(data[mr][1] || 'ACTIVE').trim().toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
          updatedAt: data[mr][2] ? String(data[mr][2]) : ''
        });
      }
    }
    addedModes.push({ name: modeName, status: 'ACTIVE', updatedAt: addedAt });
    addedModes.sort(function(a, b) {
      return String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
    });
    try {
      CacheService.getScriptCache().remove('cne_teaching_modes_list');
      CacheService.getScriptCache().put('cne_teaching_modes_list', JSON.stringify(addedModes), 60);
    } catch (cacheErr) {}
    logAuditAction('ADD_TEACHING_MODE', session.employeeId, 'Added Teaching Mode: ' + modeName, 'SUCCESS');
    return { success: true, message: 'Teaching Mode added successfully.', data: addedModes };
  } finally {
    lock.releaseLock();
  }
}

function handleUpdateTeachingMode(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  var oldName = String(params.oldName || '').trim();
  var newName = sanitizeCellInput(params.name);
  var rawStatus = params.status !== undefined ? String(params.status || '').trim().toUpperCase() : '';
  var requestedStatus = rawStatus === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
  if (!oldName || !newName) return { success: false, message: 'Teaching Mode name is required.' };

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var freshAdminCheck = requireFreshAdminMutation(session);
    if (!freshAdminCheck.success) return freshAdminCheck;
    session = freshAdminCheck.session;
  } catch (e) {
    return { success: false, message: 'Server is busy. Please try again.' };
  }

  try {
    var ss = getSpreadsheet('CNE');
    var sheet = ensureTeachingModeSheet_();
    var data = cneCanonicalSheetData_(sheet,CNE_SHEET_HEADERS['Teaching_Mode']);
    var oldNorm = oldName.toUpperCase();
    var newNorm = newName.toUpperCase();
    var targetRow = -1;
    var currentStatus = 'ACTIVE';
    var oldUpdatedAt = '';

    for (var r = 1; r < data.length; r++) {
      var candidate = String(data[r][0] || '').trim();
      if (candidate.toUpperCase() === oldNorm) {
        targetRow = r + 1;
        currentStatus = String(data[r][1] || 'ACTIVE').trim().toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
        oldUpdatedAt = data[r][2] || '';
      }
      if (newNorm !== oldNorm && candidate.toUpperCase() === newNorm) {
        return { success: false, message: 'A Teaching Mode with this name already exists.' };
      }
    }

    if (targetRow === -1) return { success: false, message: 'Teaching Mode not found.' };

    var targetStatus = rawStatus ? requestedStatus : currentStatus;
    var isRename = newNorm !== oldNorm;
    var updatedAt = new Date().toISOString();

    if (!isRename) {
      cneUpdateHeaderFields_(sheet,targetRow,{Status:targetStatus,Updated_At:updatedAt});
      data[targetRow - 1][1] = targetStatus;
      data[targetRow - 1][2] = updatedAt;
      var updatedModesList = [];
      for (var umr = 1; umr < data.length; umr++) {
        var umName = String(data[umr][0] || '').trim();
        if (umName) {
          updatedModesList.push({
            name: umName,
            status: String(data[umr][1] || 'ACTIVE').trim().toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
            updatedAt: data[umr][2] ? String(data[umr][2]) : ''
          });
        }
      }
      updatedModesList.sort(function(a, b) {
        return String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
      });
      try {
        CacheService.getScriptCache().remove('cne_teaching_modes_list');
        CacheService.getScriptCache().put('cne_teaching_modes_list', JSON.stringify(updatedModesList), 60);
      } catch (cacheErr) {}
      logAuditAction('UPDATE_TEACHING_MODE', session.employeeId, 'Updated Teaching Mode: ' + oldName + ' status: ' + targetStatus, 'SUCCESS');
      return { success: true, message: 'Teaching Mode updated successfully.', data: updatedModesList };
    }

    // Prepare exact-match CNE Schedule references before the first mutation.
    var cneUpdates = [];
    var cneSheet = ss.getSheetByName('CNE_Schedule');
    if (cneSheet && cneSheet.getLastRow() > 1) {
      var cneMap = getHeaderMap(cneSheet);
      var modeColumns = [];
      if (cneMap['modeofteaching'] !== undefined) modeColumns.push(cneMap['modeofteaching']);
      if (cneMap['mode'] !== undefined && modeColumns.indexOf(cneMap['mode']) === -1) modeColumns.push(cneMap['mode']);
      if (modeColumns.length === 0) throw new Error('CNE Schedule missing Mode_of_Teaching header. Run Verify Sheets.');

      // Read only the authoritative Mode columns, not every Schedule field.
      var modeRowCount = cneSheet.getLastRow() - 1;
      for (var mc = 0; mc < modeColumns.length; mc++) {
        var modeCol = modeColumns[mc];
        var modeValues = cneSheet.getRange(2, modeCol + 1, modeRowCount, 1).getValues();
        for (var ci = 0; ci < modeValues.length; ci++) {
          var oldCell = modeValues[ci][0];
          if (String(oldCell || '').trim().toUpperCase() === oldNorm) {
            cneUpdates.push({ row: ci + 2, col: modeCol + 1, oldVal: oldCell, newVal: newName });
          }
        }
      }
    }

    var executedRollbacks = [];
    try {
      if (cneSheet && cneUpdates.length > 0) {
        var modeRuns = cneContiguousRenameRuns_(cneUpdates);
        for (var cu = 0; cu < modeRuns.length; cu++) {
          var modeRun = modeRuns[cu];
          if (modeRun.length === 1) {
            var cItem = modeRun[0];
            executedRollbacks.push({ sheet: cneSheet, row: cItem.row, col: cItem.col, oldVal: cItem.oldVal });
            cneSheet.getRange(cItem.row, cItem.col).setValue(cItem.newVal);
          } else {
            for (var mx = 0; mx < modeRun.length; mx++) {
              var modeCell = modeRun[mx];
              executedRollbacks.push({ sheet: cneSheet, row: modeCell.row, col: modeCell.col, oldVal: modeCell.oldVal });
            }
            cneSheet.getRange(modeRun[0].row, modeRun[0].col, modeRun.length, 1)
              .setValues(modeRun.map(function(cell) { return [cell.newVal]; }));
          }
        }
      }

      // Register all master rollback metadata before the grouped master write.
      executedRollbacks.push({sheet:sheet,row:targetRow,col:cneHeaderColumn_(sheet,'Mode_Name'),oldVal:data[targetRow-1][0]});
      executedRollbacks.push({sheet:sheet,row:targetRow,col:cneHeaderColumn_(sheet,'Status'),oldVal:currentStatus});
      executedRollbacks.push({sheet:sheet,row:targetRow,col:cneHeaderColumn_(sheet,'Updated_At'),oldVal:oldUpdatedAt});
      cneUpdateHeaderFields_(sheet,targetRow,{Mode_Name:newName,Status:targetStatus,Updated_At:updatedAt});
    } catch (writeErr) {
      var rollbackSucceeded = true;
      for (var rb = executedRollbacks.length - 1; rb >= 0; rb--) {
        try {
          var rbItem = executedRollbacks[rb];
          rbItem.sheet.getRange(rbItem.row, rbItem.col).setValue(rbItem.oldVal);
        } catch (rbErr) {
          rollbackSucceeded = false;
          console.error('Teaching Mode rollback failed at row ' + rbItem.row + ', col ' + rbItem.col + ': ' + (rbErr.message || rbErr));
        }
      }
      try { CacheService.getScriptCache().remove('cne_teaching_modes_list'); } catch (cacheErr) {}
      logAuditAction(
        'TEACHING_MODE_RENAME_FAILED',
        session.employeeId,
        'Failed Teaching Mode rename ' + oldName + ' -> ' + newName + ': ' + (writeErr.message || writeErr) + (rollbackSucceeded ? ' (Rollback completed)' : ' (Rollback partial/failed)'),
        'FAILURE'
      );
      if (!rollbackSucceeded) {
        return {
          success: false,
          errorCode: 'TEACHING_MODE_RENAME_RECONCILIATION_REQUIRED',
          message: 'Teaching Mode rename encountered an unexpected error and requires administrator review.'
        };
      }
      return {
        success: false,
        errorCode: 'TEACHING_MODE_RENAME_FAILED',
        message: 'Teaching Mode rename could not be completed safely. No changes were finalized. Please try again.'
      };
    }

    data[targetRow - 1][0] = newName;
    data[targetRow - 1][1] = targetStatus;
    data[targetRow - 1][2] = updatedAt;
    var renamedModesList = [];
    for (var rmr = 1; rmr < data.length; rmr++) {
      var rmName = String(data[rmr][0] || '').trim();
      if (rmName) {
        renamedModesList.push({
          name: rmName,
          status: String(data[rmr][1] || 'ACTIVE').trim().toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
          updatedAt: data[rmr][2] ? String(data[rmr][2]) : ''
        });
      }
    }
    renamedModesList.sort(function(a, b) {
      return String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
    });
    try {
      CacheService.getScriptCache().remove('cne_teaching_modes_list');
      CacheService.getScriptCache().put('cne_teaching_modes_list', JSON.stringify(renamedModesList), 60);
    } catch (cacheErr) {}
    logAuditAction(
      'TEACHING_MODE_RENAMED',
      session.employeeId,
      'Renamed Teaching Mode: ' + oldName + ' -> ' + newName + ' (CNE cells updated: ' + cneUpdates.length + ')',
      'SUCCESS'
    );
    return { success: true, message: 'Teaching Mode updated successfully.', data: renamedModesList };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Helper: Safely normalize Duration to standard HH:MM:SS duration string.
 * Duration in Google Sheets can be returned as:
 * 1. Formatted display string from getDisplayValues() (e.g. "1:00:00", "1:30:00", "0:30:00", "15:00:00")
 * 2. Numeric serial fraction of a day (e.g. 1/24 = 0.041666... for 1 hr, 1.5/24 = 0.0625 for 1.5 hrs, 25/24 for 25 hrs)
 * 3. Formatted duration string (e.g. "1:30:00", "25:00:00")
 * 4. Date object from getValues() (e.g. Sat Dec 30 1899 01:30:00 GMT+...)
 * Note: Duration can exceed 24 hours (e.g. 25:00:00, 120:00:00). It must NEVER be converted to a JavaScript Date object.
 */
function formatDurationValue(rawValue, displayValue) {
  function secondsToDuration_(totalSeconds) {
    if (!isFinite(totalSeconds) || totalSeconds < 0) return '';
    totalSeconds = Math.round(totalSeconds);
    var hours = Math.floor(totalSeconds / 3600);
    var minutes = Math.floor((totalSeconds % 3600) / 60);
    var seconds = totalSeconds % 60;
    var hh = hours < 10 ? '0' + hours : String(hours);
    var mm = minutes < 10 ? '0' + minutes : String(minutes);
    var ss = seconds < 10 ? '0' + seconds : String(seconds);
    return hh + ':' + mm + ':' + ss;
  }

  function parseColonDuration_(value) {
    if (value === null || value === undefined) return '';
    var str = String(value).trim();
    if (!str) return '';
    var match = str.match(/^(\d+):([0-5]?\d)(?::([0-5]?\d))?$/);
    if (!match) return '';
    var hours = Number(match[1]);
    var minutes = Number(match[2]);
    var seconds = match[3] === undefined ? 0 : Number(match[3]);
    if (!isFinite(hours) || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) return '';
    return secondsToDuration_((hours * 3600) + (minutes * 60) + seconds);
  }

  // 1. Prefer a valid Google Sheets display value when it is already a duration string.
  // Do not interpret a plain decimal display value here because a numeric Sheet cell may
  // be a day fraction (e.g. 0.0625 = 1.5 hours); the raw numeric value below handles that safely.
  var displayDuration = parseColonDuration_(displayValue);
  if (displayDuration) return displayDuration;

  // 2. Google Sheets stores time/duration-formatted numeric cells as day fractions.
  if (typeof rawValue === 'number' && isFinite(rawValue) && rawValue >= 0) {
    return secondsToDuration_(rawValue * 86400);
  }

  // 3. Strings may be HH:MM[:SS] or decimal hours (e.g. "1.5" = 01:30:00).
  if (typeof rawValue === 'string') {
    var str = rawValue.trim();
    if (!str) return '';

    var stringDuration = parseColonDuration_(str);
    if (stringDuration) return stringDuration;

    var decimalHoursMatch = str.match(/^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)?$/i);
    if (decimalHoursMatch) {
      var decimalHours = Number(decimalHoursMatch[1]);
      if (isFinite(decimalHours) && decimalHours >= 0) {
        return secondsToDuration_(decimalHours * 3600);
      }
    }

    // Google Sheets/Apps Script can sometimes serialize time cells as 1899/GMT date strings.
    if (str.indexOf('1899') !== -1 || str.indexOf('GMT') !== -1) {
      var parsedDate = new Date(str);
      if (!isNaN(parsedDate.getTime())) {
        return secondsToDuration_(
          (parsedDate.getHours() * 3600) +
          (parsedDate.getMinutes() * 60) +
          parsedDate.getSeconds()
        );
      }
    }
  }

  // 4. Google Sheets can also return an actual Date object for time-formatted cells under 24 hours.
  if (Object.prototype.toString.call(rawValue) === '[object Date]' || (rawValue instanceof Date)) {
    if (!isNaN(rawValue.getTime())) {
      return secondsToDuration_(
        (rawValue.getHours() * 3600) +
        (rawValue.getMinutes() * 60) +
        rawValue.getSeconds()
      );
    }
  }

  // Missing or invalid duration must never fabricate training time.
  return '';
}

/**
 * Helper: Convert duration input (string "HH:MM:SS" or "HH:MM", or numeric day fraction) to day-fraction number.
 * e.g. "1:00:00" -> 1/24 (0.041666666666666664)
 *      "1:30:00" -> 1.5/24 (0.0625)
 *      "0:30:00" -> 0.5/24 (0.020833333333333332)
 *      "25:00:00" -> 25/24 (1.0416666666666667)
 * Returns number (day fraction), or null if unparseable.
 */

function buildHeaderMapFromRow_(headers) {
  var map = {};
  var row = Array.isArray(headers) ? headers : [];
  for (var c = 0; c < row.length; c++) {
    var key = String(row[c] || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (key) {
      if (Object.prototype.hasOwnProperty.call(map, key)) {
        throw new Error('DUPLICATE_HEADER: ' + String(row[c] || '') + '. Run Verify Sheets.');
      }
      map[key] = c;
    }
  }
  return map;
}

/**
 * Request-local CNE Schedule snapshot. A homepage request needs both the upcoming
 * schedule and Program Impact; sharing this snapshot avoids reading the same sheet
 * twice (and avoids a second getDisplayValues call) in one Apps Script execution.
 */
function getCNEScheduleSnapshot_() {
  if (_executionCneScheduleSnapshot) return _executionCneScheduleSnapshot;
  var startedAt = Date.now();
  var ss = getSpreadsheet('CNE');
  var sheet = ss.getSheetByName('CNE_Schedule');
  if (!sheet || sheet.getLastRow() < 1) {
    _executionCneScheduleSnapshot = { sheet: sheet, data: [], displayValues: [], colMap: {} };
    return _executionCneScheduleSnapshot;
  }
  var range = sheet.getDataRange();
  var data = range.getValues();
  logPerf('getCNEScheduleSnapshot [raw values]', startedAt);
  var headers = data.length ? data[0] : [];
  var colMap = buildHeaderMapFromRow_(headers);
  // Only Duration uses formatted values in Schedule, Home and Impact. Keep
  // canonical row indexes, but avoid formatting every cell in the dataset.
  var displayValues = data.map(function() { return []; });
  var durationCol = colMap['duration'];
  var displayStarted = Date.now();
  if (durationCol !== undefined && data.length > 1) {
    var durations = sheet.getRange(2, durationCol + 1, data.length - 1, 1).getDisplayValues();
    for (var i = 0; i < durations.length; i++) displayValues[i+1][durationCol] = durations[i][0];
  }
  logPerf('getCNEScheduleSnapshot [duration display]', displayStarted);
  _executionCneScheduleSnapshot = {
    sheet: sheet,
    data: data,
    displayValues: displayValues,
    colMap: colMap
  };
  logPerf('getCNEScheduleSnapshot [single read]', startedAt, 'rows: ' + data.length);
  return _executionCneScheduleSnapshot;
}

/** Request-local projection shared only by read handlers (Schedule and Home Impact).
 * No mutation or persistent cache uses these rows. handleRequest resets the value.
 * The strict full layout is validated before any projected register read.
 */
function getScheduleParticipantRows_() {
  if (_executionScheduleParticipantRows !== null) return _executionScheduleParticipantRows;
  var layout = {};
  var sheet = cneParticipantSheet_(layout);
  var rows = cneParticipantAllRows_(sheet,['CNE_ID','Employee_ID','Participant_Name','Participant_Type','Attendance_Status','Attendance_Source'],layout.value);
  _executionScheduleParticipantRows = rows;
  return rows;
}

/**
 * Personal-history page: score lookup reads only selected CNE responses when sparse.
 * Never read answer JSON. The old getCNERecords contract remains unchanged for
 * callers that do not explicitly opt in to bounded personal score lookup.
 */
function cnePersonalPageScores_(employeeId, cneIds, participantRows) {
  var scores={},wanted={};
  (cneIds||[]).forEach(function(id){wanted[String(id||'').trim().toUpperCase()]=true;});
  var values=participantRows;
  if(!values){var layout={};var sheet=cneParticipantSheet_(layout);values=cneParticipantAllRows_(sheet,['CNE_ID','Employee_ID','Post_Test_Status','Post_Test_Percentage'],layout.value);}
  values.forEach(function(row){
    var cne=String(row[1]||'').trim().toUpperCase(),id=normalizeEmpId(row[2]);
    if(!wanted[cne]||id!==employeeId||String(row[8]||'')!=='COMPLETED')return;
    var percentage=cneValidPostTestPercentage1_(row);if(percentage!==null)scores[cne]=percentage;
  });
  return scores;
}

/**
 * 6. CNE Records Retrieval with Strict Server-Side Role and Privacy Filtering
 */
function handleGetCNERecords(params, session, scheduleSnapshot, participantRows) {
  var isMyRecordsOnly = Boolean(params && (params.myRecordsOnly || params.scope === 'my-cne-records'));
  if (isMyRecordsOnly && !session) {
    return { success: false, errorCode: 'UNAUTHORIZED', message: 'Unauthorized session.' };
  }

  var startedAt = Date.now();
  var sessionRole = session ? String(session.role || '').toUpperCase() : '';
  var isAdmin = sessionRole === 'ADMIN';
  var loggedInId = session ? normalizeEmpId(session.employeeId) : '';

  var stageStart = Date.now();
  var snapshot = scheduleSnapshot || getCNEScheduleSnapshot_();
  logPerf('handleGetCNERecords [schedule snapshot]', stageStart);
  var sheet = snapshot.sheet;
  var data = snapshot.data || [];
  var displayValues = snapshot.displayValues || [];
  if (!sheet || data.length <= 1) return { success: true, data: [] };
  stageStart = Date.now();
  var officerMap = getOfficerNameMap();
  logPerf('handleGetCNERecords [officer name map]', stageStart);
  var colMap = snapshot.colMap || buildHeaderMapFromRow_(data[0] || []);

  var idCol = colMap['cneid'];
  if (idCol === undefined) throw new Error('CNE Schedule is missing required CNE ID header. Run Verify Sheets.');
  var areaCol = colMap['area'];
  var fromDateCol = cneRequireMappedColumn_(colMap,'From_Date','CNE_Schedule');
  var toDateCol = cneRequireMappedColumn_(colMap,'To_Date','CNE_Schedule');
  var durCol = cneRequireMappedColumn_(colMap,'Duration','CNE_Schedule');
  var topicCol = cneRequireMappedColumn_(colMap,'Topic','CNE_Schedule');
  var rpCol = colMap['internalresourcepersonids'];
  var modeCol = cneRequireMappedColumn_(colMap,'Mode_of_Teaching','CNE_Schedule');
  var descCol = cneRequireMappedColumn_(colMap,'Description','CNE_Schedule');
  // Participant identities are maintained exclusively in CNE_Participants.
  var adminRemarksCol = colMap['adminremarks'] !== undefined ? colMap['adminremarks'] : cneRequireMappedColumn_(colMap,'Admin_Remarks','CNE_Schedule');
  var remarksCol = colMap['remarks'] !== undefined ? colMap['remarks'] : cneRequireMappedColumn_(colMap,'Remarks','CNE_Schedule');
  var typeCol = cneRequireMappedColumn_(colMap,'CNE_Type','CNE_Schedule');
  var extRpCol = cneRequireMappedColumn_(colMap,'External_Resource_Persons','CNE_Schedule');
  var proposedByCol = colMap['createdby'];
  var statusCol = cneRequireMappedColumn_(colMap,'Status','CNE_Schedule');
  if ([areaCol, rpCol, proposedByCol].some(function(v) { return v === undefined; })) {
    throw new Error('CNE_Schedule is missing a required canonical header. Run Verify Sheets.');
  }

  var myPostTestScores = {};
  if (isMyRecordsOnly && loggedInId && params && params.boundedPersonalScores) {
    var personalIds = data.slice(1).map(function(row) { return row[idCol]; });
    myPostTestScores = cnePersonalPageScores_(loggedInId, personalIds, participantRows);
  } else if (isMyRecordsOnly && loggedInId) {
    myPostTestScores=cnePersonalPageScores_(loggedInId,data.slice(1).map(function(row){return row[idCol];}),participantRows);
  }

  // Single register read for the entire schedule page, never one read per CNE.
  stageStart = Date.now();
  var participantIndex = Object.create(null);
  // The selected snapshot may contain only today's / one page's CNEs.
  // Ignore unrelated participants during indexing, while retaining all matching
  // pending/confirmed rows for existing visibility and management semantics.
  var wantedCneIds = Object.create(null);
  for (var w = 1; w < data.length; w++) {
    var wanted = String(data[w][idCol] || '').trim().toUpperCase();
    if (wanted) wantedCneIds[wanted] = true;
  }
  var allParticipants=participantRows || getScheduleParticipantRows_();
  logPerf('handleGetCNERecords [participant projected read]', stageStart, 'rows:' + allParticipants.length);
  stageStart = Date.now();
  if(allParticipants.length) {
    allParticipants.forEach(function(pr){
      var id=String(pr[1]||'').trim().toUpperCase();if(!id||!wantedCneIds[id])return;
      if(!participantIndex[id])participantIndex[id]={staff:[],external:[],seen:Object.create(null),confirmedSeen:Object.create(null),participantCount:0};
      var pi=participantIndex[id],emp=normalizeEmpId(pr[2]),name=String(pr[3]||'').trim();
      var confirmedKey=cneParticipantIdentity_(pr[4],pr[2],pr[3]);
      if(cneParticipantHasConfirmedAttendance_(pr) && confirmedKey && !pi.confirmedSeen[confirmedKey]) {
        pi.confirmedSeen[confirmedKey]=true; pi.participantCount++;
      }
      var identity=String(pr[4]||'')==='EXTERNAL'?('E:'+(emp||name.toLowerCase())):('I:'+emp);
      if(!identity||pi.seen[identity])return;pi.seen[identity]=true;
      if(String(pr[4]||'')==='EXTERNAL')pi.external.push(name); else pi.staff.push(emp);
    });
  }
  logPerf('handleGetCNERecords [participant index]', stageStart, 'CNEs:' + Object.keys(participantIndex).length);
  stageStart = Date.now();
  var records = [];
  for (var r = 1; r < data.length; r++) {
    var row = data[r];
    var dataId = String(row[idCol] || '').trim();
    if (!dataId) continue;

    var area = String(row[areaCol] || '').trim();
    var fromDate = formatDateValue(row[fromDateCol]);
    var toDate = formatDateValue(row[toDateCol] || row[fromDateCol]);
    var durationDisplay = displayValues[r] ? displayValues[r][durCol] : '';
    var duration = formatDurationValue(row[durCol], durationDisplay);
    var topic = String(row[topicCol] || '').trim();
    var resourcePersonEmpId = String(row[rpCol] || '').trim();
    var mode = String(row[modeCol] || 'Lecture Cum Discussion').trim();
    var description = descCol !== -1 ? String(row[descCol] || '').trim() : '';
    var pRoster=participantIndex[dataId.toUpperCase()] || {staff:[],external:[]};
    var staffCount = 0;
    var participantCount=pRoster.participantCount||0;
    var adminRemarks = adminRemarksCol !== -1 ? String(row[adminRemarksCol] || '').trim() : '';
    var remarks = remarksCol !== -1 ? String(row[remarksCol] || '').trim() : '';
    var rawType = row[typeCol];
    var cneType = normalizeCNEType(rawType);
    var status = statusCol !== -1 ? normalizeCNEStatus(row[statusCol]) : 'Scheduled';
    var proposedBy = proposedByCol !== undefined ? normalizeEmpId(row[proposedByCol]) : '';

    var staffArray=pRoster.staff;
    staffCount=pRoster.staff.length+pRoster.external.length;

    var rpArray = resourcePersonEmpId.split(/[,;\n]+/).map(function(s) {
      return normalizeEmpId(s);
    }).filter(Boolean);

    var isResourcePerson = loggedInId ? (rpArray.indexOf(loggedInId) !== -1) : false;
    var isStaffParticipant = loggedInId ? (staffArray.indexOf(loggedInId) !== -1) : false;

    // All authenticated employees may VIEW Scheduled, Completed and Canceled CNEs.
    // Unauthenticated homepage previews remain Scheduled-only. This row policy
    // is separate from write authorization and never exposes private admin fields.
    var isHistoricalScheduleRecord = status === 'Completed' || status === 'Canceled';
    if (!isMyRecordsOnly && isHistoricalScheduleRecord && !session) continue;

    // My CNE Records is always personal, regardless of role.
    // Admins and Incharges see only CNEs where they personally participated
    // or were assigned as a Resource Person.
    if (isMyRecordsOnly && !isResourcePerson && !isStaffParticipant) {
      continue;
    }

    if (params) {
      if (params.status && params.status !== 'ALL' && status.toLowerCase() !== String(params.status).toLowerCase()) {
        continue;
      }
      if (params.cneType && params.cneType !== 'ALL' && cneType !== normalizeCNEType(params.cneType)) {
        continue;
      }
      if (params.area && params.area !== 'ALL' && area.toLowerCase() !== String(params.area).toLowerCase()) {
        continue;
      }
    }

    var extRp = extRpCol !== -1 && row[extRpCol] ? String(row[extRpCol]).split(',').map(function(s) { return s.trim(); }).filter(Boolean) : [];
    var extStaff = pRoster.external;

    // Names are safe display fields and may be shown to everyone.
    // Raw Employee IDs remain restricted to authorized management/dropdown workflows.
    var rpNames = rpArray.map(function(id) {
      return officerMap[id] || 'Resource Person';
    }).filter(Boolean);
    var rpNameString = rpNames.join(', ');

    var staffNameList = staffArray.map(function(id) {
      return officerMap[id] || 'Staff Member';
    }).filter(Boolean);

    var proposedByName = proposedBy ? (officerMap[proposedBy] || 'Staff Member') : '';

    // Management fields are available only to Admin or the responsible Area Incharge/Incharge.
    var canSeeInternalManagementFields = isAdmin;
    if (!canSeeInternalManagementFields && session && (sessionRole === 'AREA_INCHARGE')) {
      canSeeInternalManagementFields = (checkCNEAuthorized(session, area, cneType) === null);
    }

    // An assigned Resource Person receives only their own ID so the frontend can recognize
    // their CNE-specific management permission without exposing co-resource-person IDs.
    var resourcePersonEmpIdForResponse = '';
    if (session) {
      if (canSeeInternalManagementFields) {
        resourcePersonEmpIdForResponse = rpArray.join(', ');
      } else if (isResourcePerson) {
        resourcePersonEmpIdForResponse = loggedInId;
      }
    }

    // Participant IDs are similarly minimized; names remain visible to everyone.
    var staffEmpIdsForResponse = [];
    if (session) {
      if (canSeeInternalManagementFields) {
        staffEmpIdsForResponse = staffArray;
      } else if (isStaffParticipant) {
        staffEmpIdsForResponse = [loggedInId];
      }
    }

    records.push({
      cneId: dataId,
      area: area,
      fromDate: fromDate,
      date: fromDate,
      toDate: toDate,
      duration: duration,
      topic: topic,
      resourcePersonEmpId: resourcePersonEmpIdForResponse,
      resourcePersonName: rpNameString,
      externalResourcePersons: extRp,
      externalStaffParticipants: extStaff,
      modeOfTeaching: mode,
      kayakalpModule:colMap['kayakalpmodule'] !== undefined ? String(row[colMap['kayakalpmodule']]||'').trim() : '',
      description: description,
      staffEmpIds: staffEmpIdsForResponse,
      staffNames: staffNameList,
      staffCount: staffCount,
      participantCount: participantCount,
      status: status,
      remarks: remarks,
      adminRemarks: canSeeInternalManagementFields ? adminRemarks : '',
      cneType: cneType,
      proposedByEmpId: canSeeInternalManagementFields ? proposedBy : '',
      proposedByName: proposedByName,
      coverageAreasSnapshot: colMap['coverageareassnapshot'] !== undefined ? String(row[colMap['coverageareassnapshot']] || '').trim() : '',
      participatingWards: parseParticipatingWards_(colMap['participatingwards'] !== undefined ? row[colMap['participatingwards']] : '', area),
      totalAllottedStaff: (colMap['totalallottedstaff'] !== undefined && row[colMap['totalallottedstaff']] !== '' && row[colMap['totalallottedstaff']] !== null && !isNaN(Number(row[colMap['totalallottedstaff']]))) ? Number(row[colMap['totalallottedstaff']]) : null,
      internalAttendanceCount: (colMap['internalattendancecount'] !== undefined && row[colMap['internalattendancecount']] !== '' && row[colMap['internalattendancecount']] !== null && !isNaN(Number(row[colMap['internalattendancecount']]))) ? Number(row[colMap['internalattendancecount']]) : null,
      attendancePercentage: (colMap['attendancepercentage'] !== undefined && row[colMap['attendancepercentage']] !== '' && row[colMap['attendancepercentage']] !== null && !isNaN(Number(row[colMap['attendancepercentage']]))) ? Number(row[colMap['attendancepercentage']]) : null,
      postTestOutcomePercentage: (colMap['posttestoutcomepercentage'] !== undefined && row[colMap['posttestoutcomepercentage']] !== '' && row[colMap['posttestoutcomepercentage']] !== null && !isNaN(Number(row[colMap['posttestoutcomepercentage']]))) ? Number(row[colMap['posttestoutcomepercentage']]) : null,
      coverageFinalizedAt: colMap['coveragefinalizedat'] !== undefined ? String(row[colMap['coveragefinalizedat']] || '').trim() : '',
      myPostTestScore: (isMyRecordsOnly && Object.prototype.hasOwnProperty.call(myPostTestScores, String(dataId).trim().toUpperCase()))
        ? myPostTestScores[String(dataId).trim().toUpperCase()]
        : null
    });
  }

  logPerf('handleGetCNERecords [authorized record assembly]', stageStart, 'records:' + records.length);
  logPerf('handleGetCNERecords', startedAt, 'records: ' + records.length);
  return { success: true, data: records };
}

/**
 * Authenticated employee-only completed CNE history. Filters and pagination run
 * BEFORE record enrichment, officer-name resolution and post-test score lookup.
 * Full-filter totals are calculated from the same authoritative matching rows.
 * The caller-supplied employee ID/role are never trusted.
 */
function handleGetMyCNERecordsPage(params, session) {
  if (!session || !normalizeEmpId(session.employeeId))
    return {success:false,errorCode:'UNAUTHORIZED',message:'Sign in to view your records.'};
  params = params || {};
  var snapshotRequested=params.snapshot===true;
  var consistent=params.historyConsistency===true;
  var historyGeneration=consistent?cneReportCacheGeneration_():'';
  if(consistent&&!historyGeneration)return {success:false,errorCode:'PERSONAL_HISTORY_CHANGED',message:'Unable to verify personal history consistency. Retrieve again.'};
  var page = Math.max(1, Math.min(100000, parseInt(params.page,10) || 1));
  var pageSize = Math.max(1, Math.min(100, parseInt(params.pageSize,10) || 25));
  var search = String(params.search || '').trim().toLowerCase().slice(0,120);
  var from = String(params.fromDate || '').trim(), to = String(params.toDate || '').trim();
  if ((from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) ||
      (to && !/^\d{4}-\d{2}-\d{2}$/.test(to)) || (from && to && from > to))
    return {success:false,errorCode:'INVALID_DATE_RANGE',message:'Select a valid date range.'};
  var employeeId = normalizeEmpId(session.employeeId);
  var sheet = getSpreadsheet('CNE').getSheetByName('CNE_Schedule');
  var empty = {records:[],total:0,page:page,pageSize:pageSize,hasMore:false,participantSeconds:0,resourcePersonSeconds:0};
  if (!sheet || sheet.getLastRow() < 2) return {success:true,data:empty};
  var headers = sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0];
  var cols = buildHeaderMapFromRow_(headers);
  var pick = function(keys, fallback) {for(var c=0;c<keys.length;c++)if(cols[keys[c]]!==undefined)return cols[keys[c]];return fallback;};
  var statusCol=pick(['status'],-1),fromCol=pick(['fromdate','date'],2),
    rpCol=pick(['internalresourcepersonids'],-1),
    durationCol=pick(['duration'],5),idCol=cols['cneid'];
    if (idCol === undefined) throw new Error('CNE Schedule is missing required CNE ID header. Run Verify Sheets.');
  // No matching identities or status field means no defensible personal history.
  if(statusCol<0 || rpCol<0) return {success:true,data:empty};
  var n=sheet.getLastRow()-1;
  // Narrow column scans: avoid full getDataRange/getDisplayValues for personal history.
  var columnCache={};
  var column=function(col){if(!columnCache[col])columnCache[col]=getCneScheduleColumnValues_(sheet,col,sheet.getLastRow());return columnCache[col];};
  var statuses=column(statusCol), rp=column(rpCol), dates=column(fromCol);
  var ids=column(idCol), durations=column(durationCol);
  // One bounded registry read for personal attendance; PENDING is not attendance.
  var personalAttendedCneIds={};
  var participantLayout={};
  var ps=cneParticipantSheet_(participantLayout);
  var personRows=cneParticipantAllRows_(ps,['CNE_ID','Employee_ID','Participant_Name','Participant_Type','Attendance_Status','Attendance_Source','Post_Test_Status','Post_Test_Percentage'],participantLayout.value);
  if(personRows.length) {
    personRows.forEach(function(row) {
      if(normalizeEmpId(row[2])===employeeId && cneParticipantHasConfirmedAttendance_(row))
        personalAttendedCneIds[String(row[1]||'').trim().toUpperCase()]=true;
    });
  }
  var candidate=[];
  var containsId=function(raw, delimiter) {
    return String(raw || '').split(delimiter).map(normalizeEmpId).indexOf(employeeId)!==-1;
  };
  for(var i=0;i<n;i++){
    if(normalizeCNEStatus(statuses[i])!=='Completed')continue;
    var isParticipant=Boolean(personalAttendedCneIds[String(ids[i]||'').trim().toUpperCase()]),isRP=containsId(rp[i], /[,;\n]+/);
    if(!isParticipant&&!isRP)continue;
    var day=getCNECanonicalDay(dates[i]);
    if((from&&(!day||day<from))||(to&&(!day||day>to)))continue;
    candidate.push({row:i+2,day:day,isParticipant:isParticipant,isRP:isRP,duration:durations[i],id:String(ids[i]||'')});
  }
  if(search && candidate.length){
    var topicCol=pick(['topic'],1),areaCol=pick(['area','area'],2),
      modeCol=pick(['modeofteaching'],7),extRpCol=pick(['externalresourcepersons'],-1);
    var names=getOfficerNameMap();
    var topics=column(topicCol),areas=column(areaCol),modes=column(modeCol);
    var extRps=extRpCol>=0?column(extRpCol):[];
    var rpSearchName=function(raw){return String(raw||'').split(/[,;\n]+/).map(function(v){return names[normalizeEmpId(v)]||'';}).join(' ');};
    candidate=candidate.filter(function(c){var k=c.row-2;return [topics[k],areas[k],modes[k],rp[k],rpSearchName(rp[k]),extRps[k]].join(' ').toLowerCase().indexOf(search)!==-1;});
  }
  candidate.sort(function(a,b){return b.day.localeCompare(a.day)||b.row-a.row;});
  // Duration-formatted Google Sheets dates can carry a misleading runtime timezone.
  // Use the authoritative displayed HH:MM:SS alongside raw values when totalling
  // ALL filtered sessions, exactly like the existing record formatter does.
  var durationDisplays = candidate.length ? sheet.getRange(2,durationCol+1,n,1).getDisplayValues() : [];
  var participantSeconds=0,resourcePersonSeconds=0;
  candidate.forEach(function(c){var shown=durationDisplays[c.row-2] ? durationDisplays[c.row-2][0] : '';
    var duration=formatDurationValue(c.duration,shown);var sec=parseDurationToSeconds(duration)||0;
    if(c.isParticipant)participantSeconds+=sec;if(c.isRP)resourcePersonSeconds+=sec;});
  var total=candidate.length,offset=(page-1)*pageSize;
  var historyRevision='';
  if(consistent){
    try{historyRevision=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify([historyGeneration,employeeId,search,from,to,candidate,participantSeconds,resourcePersonSeconds])).map(function(b){return ('0'+(b&255).toString(16)).slice(-2);}).join('');}
    catch(e){return {success:false,errorCode:'PERSONAL_HISTORY_CHANGED',message:'Unable to verify personal history consistency. Retrieve again.'};}
    if(params.historyRevision&&params.historyRevision!==historyRevision)return {success:false,errorCode:'PERSONAL_HISTORY_CHANGED',message:'Personal history changed. Retrieve again.'};
  }
  if(snapshotRequested){if(total>1000)return {success:false,errorCode:'PERSONAL_SNAPSHOT_TOO_LARGE',message:'Personal history requires paged retrieval.'};page=1;pageSize=Math.max(1,total);offset=0;}
  var pageRows=candidate.slice(offset,offset+pageSize).map(function(c){return c.row;});
  if(!pageRows.length)return {success:true,data:{records:[],total:total,page:page,pageSize:pageSize,hasMore:false,participantSeconds:participantSeconds,resourcePersonSeconds:resourcePersonSeconds}};
  var snapshot=cneScheduleSelectedSnapshot_(sheet,headers,cols,pageRows);
  // Authoritative renderer enforces personal ownership again and minimizes IDs.
  var result=handleGetCNERecords({myRecordsOnly:true,scope:'my-cne-records',status:'Completed',boundedPersonalScores:true},session,snapshot,personRows);
  if(!result.success)return result;
  var response={success:true,data:{records:result.data,total:total,page:page,pageSize:pageSize,
    hasMore:offset+pageSize<total,participantSeconds:participantSeconds,resourcePersonSeconds:resourcePersonSeconds}};
  if(consistent){if(cneReportCacheGeneration_()!==historyGeneration)return {success:false,errorCode:'PERSONAL_HISTORY_CHANGED',message:'Personal history changed. Retrieve again.'};response.data.historyRevision=historyRevision;}
  if(snapshotRequested && (result.data.length!==total || JSON.stringify(response).length>900000))return {success:false,errorCode:'PERSONAL_SNAPSHOT_TOO_LARGE',message:'Personal history requires paged retrieval.'};
  return response;
}

/**
 * Schedule-only read endpoints. Do not modify getCNERecords: Calendar, dashboard,
 * personal records and reporting still depend on its existing response contract.
 * Authentication comes from the same verifySession() path as getCNERecords.
 *
 * Important: authorization is applied BEFORE slicing history into pages. The
 * selected rows are then passed through the authoritative handler to preserve
 * its field-level sanitization and its defense-in-depth access checks.
 */
function getCneScheduleColumnValues_(sheet, column, lastRow) {
  if (column < 0 || lastRow < 2) return [];
  return sheet.getRange(2, column + 1, lastRow - 1, 1).getValues().map(function(row) { return row[0]; });
}

function cneScheduleDateKey_(value) {
  var v = formatDateValue(value);
  var iso = /^\d{4}-\d{2}-\d{2}/.exec(v);
  if (iso) return iso[0];
  var dmy = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/.exec(v);
  return dmy ? (dmy[3] + '-' + ('0' + dmy[2]).slice(-2) + '-' + ('0' + dmy[1]).slice(-2)) : '';
}

/**
 * Bounded, sparse worksheet reads. Do not download the full CNE history merely
 * because selected rows are dispersed. Sparse windows span <= 160 rows;
 * remote rows are read independently. The result preserves the requested order.
 *
 * Tradeoff: dispersed records may require several small Spreadsheet RPCs, but
 * large sheets avoid massive getValues/getDisplayValues payloads. No writes.
 */
function cneReadSelectedRowsBounded_(sheet, rowNumbers, columnCount, withDisplay, reportDurationCol) {
  if (!rowNumbers.length) return [];
  var ordered = rowNumbers.slice();
  var sorted = rowNumbers.slice().sort(function(a, b) { return a - b; });
  var unique = [];
  for (var i = 0; i < sorted.length; i++) {
    if (!unique.length || unique[unique.length - 1] !== sorted[i]) unique.push(sorted[i]);
  }
  var windows = [], start = unique[0], end = start;
  var totalSpan = unique[unique.length - 1] - start + 1;
  if (unique.length >= 100 && unique.length / totalSpan >= 0.85) {
    // Dense selections are cheaper as one read; these rows are mostly requested.
    windows.push([start, unique[unique.length - 1]]);
  } else {
    for (var j = 1; j < unique.length; j++) {
      var next = unique[j];
      if (next - end <= 8 && next - start < 160) end = next;
      else { windows.push([start, end]); start = end = next; }
    }
    windows.push([start, end]);
  }
  var wanted = {};
  unique.forEach(function(r) { wanted[r] = true; });
  var resultByRow = {};
  windows.forEach(function(window) {
    var range = sheet.getRange(window[0], 1, window[1] - window[0] + 1, columnCount);
    var values = (/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,range.getValues());
    var display = withDisplay ? (/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,range.getDisplayValues()) : null;
    var durations = reportDurationCol === undefined ? null : (/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,sheet.getRange(window[0], reportDurationCol + 1, window[1] - window[0] + 1, 1).getDisplayValues());
    for (var k = 0; k < values.length; k++) {
      if(durations)values[k]._reportDuration=durations[k][0];
      var number = window[0] + k;
      if (wanted[number]) resultByRow[number] = { data: values[k], display: display ? display[k] : null };
    }
  });
  return ordered.filter(function(r) { return !!resultByRow[r]; })
    .map(function(r) { return resultByRow[r]; });
}

function cneScheduleSelectedSnapshot_(sheet, headers, colMap, rowNumbers) {
  var data = [headers];
  var displayValues = [headers.map(function(v) { return String(v || ''); })];
  if (!rowNumbers.length) return {sheet:sheet, data:data, displayValues:displayValues, colMap:colMap};
  var selected = cneReadSelectedRowsBounded_(sheet, rowNumbers, sheet.getLastColumn(), true);
  selected.forEach(function(item) { data.push(item.data); displayValues.push(item.display); });
  return {sheet:sheet, data:data, displayValues:displayValues, colMap:colMap};
}

/**
 * Page-scoped CNE Schedule entry point. Return the complete authorized dataset
 * in one call. The existing CNE Records handler enforces both historical row
 * visibility and field-level redaction before anything is sent to the browser.
 * Status/search/date/pagination happen only in the mounted Schedule component.
 * No shared or persisted Schedule cache is created here.
 */
function handleGetCNEScheduleAll(params, session) {
  if (!session || !session.employeeId) {
    return { success: false, errorCode: 'UNAUTHORIZED', message: 'Authentication required.' };
  }
  var startedAt = Date.now();
  var result = handleGetCNERecords({}, session);
  if (!result.success) return result;
  var records = result.data || [];
  // Preserve existing Schedule ordering: From Date newest first and later
  // worksheet rows first when dates tie. Stable sort indexes represent rows.
  var sortStarted = Date.now();
  records = records.map(function(record, index) { return { record: record, index: index, dateKey: cneScheduleDateKey_(record.fromDate || record.date) }; });
  records.sort(function(a, b) {
    return b.dateKey.localeCompare(a.dateKey) || b.index - a.index;
  });
  logPerf('handleGetCNEScheduleAll [sort]', sortStarted);
  var authorized = records.map(function(item) { return item.record; });
  logPerf('handleGetCNEScheduleAll', startedAt, 'authorized:' + authorized.length);
  return { success: true, data: { records: authorized, total: authorized.length } };
}

function handleGetCNEScheduleById(params, session) {
  if(!session || !session.employeeId) return {success:false,errorCode:'UNAUTHORIZED',message:'Authentication required.'};
  var wanted=String(params && params.cneId||'').trim();
  if(!wanted || wanted.length>128) return {success:false,errorCode:'INVALID_CNE_ID',message:'Invalid CNE ID.'};
  var sheet=getSpreadsheet('CNE').getSheetByName('CNE_Schedule');
  if(!sheet || sheet.getLastRow()<2) return {success:false,errorCode:'NOT_FOUND',message:'CNE not found or not authorized.'};
  var headers=sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0];
  var cols=buildHeaderMapFromRow_(headers);
  var idCol=cols['cneid'];
  if (idCol === undefined) throw new Error('CNE Schedule is missing required CNE ID header. Run Verify Sheets.');
  var ids=getCneScheduleColumnValues_(sheet,idCol,sheet.getLastRow());
  var rowNumber=-1;
  for(var i=0;i<ids.length;i++) if(String(ids[i]||'').trim()===wanted){ rowNumber=i+2;break; }
  if(rowNumber===-1) return {success:false,errorCode:'NOT_FOUND',message:'CNE not found or not authorized.'};
  var subset=cneScheduleSelectedSnapshot_(sheet,headers,cols,[rowNumber]);
  var res=handleGetCNERecords({},session,subset,cneParticipantAttendanceRows_(wanted,true));
  if(!res.success) return res;
  var one=(res.data||[]).find(function(c){return String(c.cneId||'').trim()===wanted;});
  return one?{success:true,data:one}:{success:false,errorCode:'NOT_FOUND',message:'CNE not found or not authorized.'};
}

/** Generate a permanent, collision-checked, year-free CNE identifier.
 * Prefix describes the type at CREATION; current Type of CNE is authoritative thereafter.
 * Caller MUST hold ScriptLock; reservedIds handles not-yet-written batch siblings.
 */
function cneBatchExistingIds55_(ss,batchSize) {
  if(batchSize<4)return null;
  var sheets=['CNE_Schedule','Deleted_Archive'].map(function(name){return ss.getSheetByName(name);});
  if(sheets.some(function(sh){return sh&&sh.getLastRow()>50001;}))return null;
  var ids=Object.create(null);
  sheets.forEach(function(sh){if(!sh||sh.getLastRow()<1)return;
    var cols=getHeaderMap(sh),col=cneRequireMappedColumn_(cols,'CNE_ID','CNE ID register');
    if(sh.getLastRow()>1)sh.getRange(2,col+1,sh.getLastRow()-1,1).getValues().forEach(function(row){var id=String(row[0]||'').trim().toUpperCase();if(id)ids[id]=true;});
  });
  return ids;
}
function cnePerfAccumulate57_(tag,started) {
  var elapsed=Math.max(0,Date.now()-started);
  if(typeof _cnePerf53Stages!=='undefined'&&_cnePerf53Stages&&CNE_PERF53_TAGS_.indexOf(tag)>=0)_cnePerf53Stages[tag]=(_cnePerf53Stages[tag]||0)+elapsed;
}
function generateUniqueCneId_(cneType, reservedIds, existingIds) {
  var type = normalizeCNEType(cneType);
  var prefix = type ? CNE_TYPE_CONFIG[type].prefix : null;
  if (!prefix) throw new Error('INVALID_CNE_TYPE');
  var alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var reserved = reservedIds || {};
  for (var attempt = 0; attempt < 50; attempt++) {
    var entropyStarted57=Date.now();
    var code = '';
    // Utilities.getUuid is provided by Google Apps Script. Entropy from two independent
    // UUIDs avoids reliance on Math.random and prevents timestamp/year leakage.
    var seed = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').toUpperCase();
    for (var k = 0; k < 12; k++) {
      var pair = seed.slice(k*2, k*2+2);
      code += alphabet.charAt(parseInt(pair, 16) % alphabet.length);
    }
    var candidate = 'CNE-' + prefix + '-' + code;
    cnePerfAccumulate57_('CNE ID [entropy]',entropyStarted57);
    var collisionStarted57=Date.now();
    var available57=!reserved[candidate] && !(existingIds ? existingIds[candidate] : isCneIdInUse_(candidate));
    cnePerfAccumulate57_('CNE ID [collision checks]',collisionStarted57);
    if (available57) {
      reserved[candidate] = true;
      return candidate;
    }
  }
  throw new Error('Unable to allocate a unique CNE ID. Retry.');
}

// Version 1.0 stage 1: single-create receipts reuse the existing Ward_Level_Submission
// columns, with a separate CREATE: namespace. Count 0 means attendance is pending,
// count 1 means the original request is complete. Never re-add attendees after commitment.
function cneCreateReceiptSpec1_(params) {
  if(params.creationRequestId===undefined || params.creationRequestId==='')return null; // older clients
  if(!isValidWardLevelSubmissionId_(params.creationRequestId))throw new Error('INVALID_CREATION_REQUEST_ID');
  var fields=['topic','area','participatingWards','cneType','fromDate','toDate','date','duration','resourcePersonEmpId','resourcePersonEmpIds','externalResourcePersons','modeOfTeaching','kayakalpModule','description','adminRemarks','remarks','staffEmpIds','staffEmpId','externalStaffParticipants','externalParticipants','status','isUnscheduled'];
  return {id:'CREATE:'+String(params.creationRequestId).toLowerCase(),digest:wardLevelSubmissionDigest_(fields.map(function(k){return params[k]===undefined?null:params[k];}))};
}
function cneCreateReceiptLookup1_(sheet,spec,session,archived,layout) {
  if(!sheet)throw new Error('MISSING_SHEET: '+(archived?'Deleted_Archive':'CNE_Schedule'));
  var names=['Ward_Level_Submission_ID','Ward_Level_Submission_Digest','Ward_Level_Submission_Count','CNE_ID','Created_By','Status','CNE_Type','Topic','Area'];
  var map=layout?buildHeaderMapFromRow_(layout.headerRow):getHeaderMap(sheet);
  var cols=names.map(function(n){return cneRequireMappedColumn_(map,n,sheet.getName());});
  var hits=findExactRowsInColumn_(sheet,cols[0],spec.id,2);
  if(!hits.length)return null;
  if(hits.length!==1)return {error:{success:false,errorCode:'CREATION_RECEIPT_UNCERTAIN',message:'Duplicate creation receipts require administrator review.'}};
  var row=sheet.getRange(hits[0],1,1,sheet.getLastColumn()).getValues()[0];
  if(normalizeEmpId(row[cols[4]])!==normalizeEmpId(session.employeeId))return {error:{success:false,errorCode:'FORBIDDEN',message:'This creation receipt belongs to another user.'}};
  if(String(row[cols[1]])!==spec.digest)return {error:{success:false,errorCode:'CREATION_ID_REUSED',message:'The original submission must be retried without changes.'}};
  var count=row[cols[2]],id=String(row[cols[3]]||'');
  if(!id || (String(count)!=='0'&&String(count)!=='1'))return {error:{success:false,errorCode:'CREATION_RECEIPT_UNCERTAIN',message:'Invalid creation receipt. Do not submit a new copy.'}};
  if(archived)return {error:{success:false,errorCode:'CREATION_ARCHIVED',message:'The original CNE was deleted and archived. It will not be recreated.',data:{cneId:id}}};
  return {cneId:id,count:Number(count),rowIndex:hits[0],countCol:cols[2],status:String(row[cols[5]]),type:String(row[cols[6]]),topic:String(row[cols[7]]),area:String(row[cols[8]])};
}
function cneCreateReceipt1_(sheet,spec,session,layout) {
  var active=cneCreateReceiptLookup1_(sheet,spec,session,false,layout);
  var archived=cneCreateReceiptLookup1_(getSpreadsheet('CNE').getSheetByName('Deleted_Archive'),spec,session,true);
  if(active&&archived)return {error:{success:false,errorCode:'CREATION_RECEIPT_UNCERTAIN',message:'Receipt exists in active and archive storage. Administrator review required.'}};
  return active||archived;
}
function cneConfirmCreationAttendance1_(sheet,receipt,people,session,participantSheet) {
  try {
    var saved=cneRecordConfirmedAttendanceBatch_(receipt.cneId,people,session.employeeId,participantSheet,true);
    SpreadsheetApp.flush();
    // Re-read only the affected CNE. Confirmation is based on persisted identities,
    // not just the in-memory return from setValues. A failed write may have committed.
    var actual=cneParticipantRows_(receipt.cneId,participantSheet),seen=Object.create(null);
    actual.forEach(function(r){if(cneParticipantHasConfirmedAttendance_(r)){var k=cneParticipantIdentity_(r[4],r[2],r[3]);seen[k]=(seen[k]||0)+1;}});
    if(!people.length||!people.every(function(p){return seen[cneParticipantIdentity_(p.type,p.employeeId,p.name)]===1;}))throw new Error('ATTENDANCE_CONFIRMATION_FAILED');
    sheet.getRange(receipt.rowIndex,receipt.countCol+1,1,1).setValues([[1]]);
    SpreadsheetApp.flush();
    if(String(sheet.getRange(receipt.rowIndex,receipt.countCol+1,1,1).getValues()[0][0])!=='1')throw new Error('RECEIPT_CONFIRMATION_FAILED');
    return {success:true,rows:actual};
  } catch(e) {return {success:false,errorCode:'PARTICIPANT_COMMIT_UNCERTAIN',data:{cneId:receipt.cneId},cneId:receipt.cneId,message:'CNE saved. Attendance confirmation is incomplete. Use Resume original submission; do not create a new CNE.'};}
}
function cneCreationReceiptResponse1_(receipt) {
  return {success:true,message:'Original CNE submission already saved.',data:{cneId:receipt.cneId,status:receipt.status,cneType:receipt.type,record:null,recovered:true}};
}
function handleCreateCNE(params, session) {
  var state={attempted:false};
  var result=cneCreateCneCommit1_(params,session,state);
  if(result&&!result.success&&!state.attempted&&params.creationRetry!==true)result.creationNotCommitted=true;
  return result;
}
function cneCreateCneCommit1_(params,session,creationState) {
  if (!session) {
    return { success: false, errorCode: 'UNAUTHORIZED', message: 'Authentication required. Please sign in.' };
  }

  var creationSpec=params.creationRequestId===undefined||params.creationRequestId===''?null:cneCreateReceiptSpec1_(params);
  // On explicit retry, reconcile before date/active-master validation: the original
  // CNE may now be in the past. No extra lock or lookup on ordinary page reads.
  if(creationSpec&&params.creationRetry===true){
    var retryLock=LockService.getScriptLock();try{retryLock.waitLock(10000);}catch(e){return {success:false,errorCode:'SERVER_BUSY',message:'Retry original submission when the server is available.'};}
    try{
      var retrySession=refreshMutationSession(session);if(!retrySession.success)return retrySession;
      var retrySheet=getOrCreateSheet('CNE_Schedule'),receipt=cneCreateReceipt1_(retrySheet,creationSpec,retrySession.session);
      if(receipt){
        if(receipt.error)return receipt.error;
        var auth=checkCNEAuthorized(retrySession.session,receipt.area,receipt.type);if(auth)return auth;
        if(receipt.count===1)return cneCreationReceiptResponse1_(receipt);
        if(requireAdmin(retrySession.session)||receipt.status!=='Completed'||!CNE_TYPE_CONFIG[receipt.type]||CNE_TYPE_CONFIG[receipt.type].workflow!=='RETROSPECTIVE'||receipt.topic!==sanitizeCellInput(params.topic)||receipt.area!==sanitizeCellInput(params.area))return {success:false,errorCode:'CREATION_RECEIPT_UNCERTAIN',message:'Original retrospective record changed. Review before recovery.'};
        var retryRaw=params.staffEmpIds!==undefined?params.staffEmpIds:params.staffEmpId;var retryStaff=Array.isArray(retryRaw)?retryRaw.join(', '):(retryRaw||'');
        var retryIds=String(retryStaff).split(/[,;\n]+/).map(normalizeEmpId).filter(Boolean),retryNames={};
        prepareMutationOfficerBatch55_(retryIds);
        for(var ri=0;ri<retryIds.length;ri++){var ro=findOfficerById(retryIds[ri]);if(!ro)return {success:false,errorCode:'CREATION_RECOVERY_ROSTER_CHANGED',message:'An original attendee is no longer in the staff master. Administrator review required.'};retryNames[retryIds[ri]]={name:String(ro.name||'').trim(),designation:String(ro.designation||'').trim()};}
        var retryPeople=cneBuildRetrospectiveAttendees_(retryStaff,Array.isArray(params.externalStaffParticipants)?params.externalStaffParticipants.join(', '):params.externalStaffParticipants,retryNames,params.externalParticipants);
        var confirmed=cneConfirmCreationAttendance1_(retrySheet,receipt,retryPeople,retrySession.session,cneParticipantSheet_());
        if(!confirmed.success)return confirmed;
        logAuditAction('CREATE_CNE_RECOVERED',retrySession.session.employeeId,'Recovered original CNE '+receipt.cneId,'SUCCESS');
        return cneCreationReceiptResponse1_(receipt);
      }
    }finally{retryLock.releaseLock();}
  }
  var zip56Stage=Date.now();
  // Validate canonical lifecycle state before deciding the creation workflow.
  var requestedCreateStatus = normalizeCNEStatus(params.status === undefined ? 'Scheduled' : params.status);
  if (!requestedCreateStatus) return { success: false, errorCode: 'INVALID_STATUS', message: 'Invalid CNE lifecycle status.' };
  var explicitlyUnscheduled = Boolean(
    params.isUnscheduled === true ||
    params.isUnscheduled === 'true' ||
    params.action === 'addUnscheduledCNE'
  );
  var isUnscheduled = Boolean(
    explicitlyUnscheduled ||
    requestedCreateStatus === 'Completed'
  );

  // A CNE must never be born in the Canceled state. Cancellation is a separate,
  // authorized lifecycle action against an existing scheduled CNE.
  if (requestedCreateStatus === 'Canceled') {
    return {
      success: false,
      errorCode: 'INVALID_INITIAL_STATUS',
      message: 'A new CNE cannot be created directly in Canceled status.'
    };
  }

  var cneType = normalizeCNEType(params.cneType);
  if (!cneType) return { success:false, errorCode:'INVALID_CNE_TYPE', message:'Please select one of the seven valid CNE types.' };
  var retrospectiveType = !!(cneType && CNE_TYPE_CONFIG[cneType].workflow === 'RETROSPECTIVE');
  if (isUnscheduled !== retrospectiveType) {
    return { success:false, errorCode:'CNE_TYPE_WORKFLOW_MISMATCH',
      message: retrospectiveType ? 'This CNE type must be recorded through Unscheduled CNE.' : 'Regular Central/Ward-Level CNEs must be created using Schedule CNE.' };
  }

  var isAdmin = session.role === 'ADMIN';
  var isAreaIncharge = session.role === 'AREA_INCHARGE';

  // Retrospective Record & Finalize is an Admin-only lifecycle operation.
  if (isUnscheduled && !isAdmin) {
    return {
      success: false,
      errorCode: 'FORBIDDEN',
      message: 'Permission denied. Only Administrators can record and finalize an unscheduled CNE.'
    };
  }

  // Authorization check: Central CNE requires Admin; Ward-Level requires Admin or Area Incharge; External requires Admin
  if (cneType === 'CENTRAL' && !isAdmin) {
    return {
      success: false,
      errorCode: 'FORBIDDEN',
      message: 'Permission denied. Only Administrators can create Central CNE programs.'
    };
  }
  if (cneType === 'WARD_LEVEL' && !isAdmin && !isAreaIncharge) {
    return {
      success: false,
      errorCode: 'FORBIDDEN',
      message: 'Permission denied. Only Administrators or designated Area Incharges can create Ward-Level CNE programs.'
    };
  }
  if (retrospectiveType && !isAdmin) {
    return {
      success: false,
      errorCode: 'FORBIDDEN',
      message: 'Permission denied. Only Administrators can record retrospective CNE programs, including Unscheduled Departmental CNE.'
    };
  }

  var topic = sanitizeCellInput(params.topic);
  var area = sanitizeCellInput(params.area);
  var modeOfTeaching = sanitizeCellInput(params.modeOfTeaching || '');
  var fromDate = String(params.fromDate || params.date || '').trim();
  var toDate = String(params.toDate || fromDate).trim();

  if (!topic || !area || !fromDate) {
    return { success: false, message: 'Topic, Area, and Date are required.' };
  }
  if (!toDate) {
    return { success: false, message: 'To Date & Time is required and cannot be blank.' };
  }

  // FIX 1: Enforce server-side authoritative area/ward authorization for Ward-Level CNE creation
  var areaAuthErr = checkCNEAuthorized(session, area, cneType);
  if (areaAuthErr) {
    return areaAuthErr;
  }

  var preActiveAreaErr = requireActiveArea_(area, false);
  if (preActiveAreaErr) {
    return preActiveAreaErr;
  }

  var preTeachingModeErr = requireActiveTeachingMode_(modeOfTeaching, false);
  if (preTeachingModeErr) {
    return preTeachingModeErr;
  }
  var preKayakalp = cneType === 'WARD_LEVEL' ? {success:true,name:''} : resolveKayakalpModule_(params.kayakalpModule, '');
  if (!preKayakalp.success) return preKayakalp;

  var dFrom = parseCneStartTimestamp_(fromDate);
  var dTo = parseCneStartTimestamp_(toDate);
  if (!isFinite(dFrom) || !isFinite(dTo)) {
    return { success: false, message: 'Invalid Date & Time format.' };
  }
  if (dTo < dFrom) {
    return { success: false, message: 'To Date & Time must be equal to or later than From Date & Time.' };
  }

  var fromDay = getCNECanonicalDay(fromDate);
  var todayIndia = getIndiaTodayString();
  if (!fromDay) {
    return { success: false, message: 'Invalid From Date.' };
  }
  if (!isUnscheduled) {
    if (fromDay < todayIndia) {
      return { success: false, message: 'Past dates are not allowed. Please select today or a future date.' };
    }
  } else if (fromDay > todayIndia) {
    return { success: false, message: 'A completed unscheduled CNE cannot be recorded for a future date.' };
  }

  // Duration is authoritative data and must never be fabricated.
  var duration = String(params.duration || '').trim();
  if (!duration) {
    return { success: false, message: 'Duration is required.' };
  }
  var durValidation = validateCneDuration(duration, fromDate, toDate);
  if (!durValidation.isValid) {
    return { success: false, message: durValidation.message };
  }

  // Validate internal Resource Person IDs individually
  var rawRp = params.resourcePersonEmpIds !== undefined ? params.resourcePersonEmpIds : params.resourcePersonEmpId;
  var listRp = Array.isArray(rawRp) ? rawRp : (rawRp || '').split(',');
  var inputRp = [];
  for (var k = 0; k < listRp.length; k++) {
    var splitParts = String(listRp[k] || '').split(/[,;\n]+/);
    for (var sp = 0; sp < splitParts.length; sp++) {
      var trimmed = splitParts[sp].trim();
      if (trimmed) inputRp.push(trimmed);
    }
  }
  var cleanRpMap = {};
  var rpClean = [];
  var invalidRpIds = [];

  for (var i = 0; i < inputRp.length; i++) {
    var rpid = normalizeEmpId(inputRp[i]);
    if (!rpid) continue;
    if (rpid.toLowerCase().indexOf('ext:') === 0) continue;
    if (!cleanRpMap[rpid]) {
      cleanRpMap[rpid] = true;
      rpClean.push(rpid); // Validate once using the fresh locked roster below.
    }
  }

  if (invalidRpIds.length > 0) {
    return {
      success: false,
      message: 'Invalid Resource Person Employee ID(s) not found in Officers data: ' + invalidRpIds.join(', ')
    };
  }

  // External Resource Persons
  var extRp = Array.isArray(params.externalResourcePersons)
    ? params.externalResourcePersons
    : (params.externalResourcePersons || '').split(',');
  var extRpClean = extRp.map(function(s) { return sanitizeCellInput(String(s).trim()); }).filter(Boolean);

  if (rpClean.length === 0 && extRpClean.length === 0) {
    return { success: false, message: 'At least one Resource Person (Internal or External) is required.' };
  }

  // Staff Participants validation (for unscheduled CNE or pre-enrolled sessions)
  var rawStaff = params.staffEmpIds !== undefined ? params.staffEmpIds : params.staffEmpId;
  var listStaff = Array.isArray(rawStaff) ? rawStaff : (rawStaff || '').split(',');
  var inputStaff = [];
  for (var sk = 0; sk < listStaff.length; sk++) {
    var sParts = String(listStaff[sk] || '').split(/[,;\n]+/);
    for (var ssp = 0; ssp < sParts.length; ssp++) {
      var sTrimmed = sParts[ssp].trim();
      if (sTrimmed) inputStaff.push(sTrimmed);
    }
  }
  var cleanStaffMap = {};
  var staffClean = [];
  var invalidStaffIds = [];

  for (var si = 0; si < inputStaff.length; si++) {
    var sid = normalizeEmpId(inputStaff[si]);
    if (!sid) continue;
    if (!cleanStaffMap[sid]) {
      cleanStaffMap[sid] = true;
      staffClean.push(sid); // Validate once using the fresh locked roster below.
    }
  }

  if (invalidStaffIds.length > 0) {
    return {
      success: false,
      message: 'Invalid participant Employee ID(s) not found in Officers data: ' + invalidStaffIds.join(', ')
    };
  }

  var extStaff = Array.isArray(params.externalStaffParticipants)
    ? params.externalStaffParticipants
    : (params.externalStaffParticipants || '').split(',');
  var extStaffClean = extStaff.map(function(s) { return sanitizeCellInput(String(s).trim()); }).filter(Boolean);

  var structuredExternal=cneExternalEntries1_(params.externalParticipants);
  if(structuredExternal===null || (structuredExternal.length&&extStaffClean.length))return {success:false,errorCode:'INVALID_EXTERNAL_PARTICIPANTS',message:'Supply a valid name and email for each external participant, without duplicate identities.'};
  var staffString = staffClean.join(', ');
  var totalStaffCount = staffClean.length + extStaffClean.length + structuredExternal.length;

  if (isUnscheduled && totalStaffCount < 1) {
    return { success: false, message: 'At least one participant is required before an unscheduled CNE can be recorded as Completed.' };
  }

  // Retrospective records are Completed; the scheduled workflow starts Scheduled.
  var status = isUnscheduled ? 'Completed' : normalizeCNEStatus(params.status || 'Scheduled');

  // Read the staff-count master before entering ScriptLock. The resulting map is
  // the scheduling-time staffing snapshot source; commit-time role/Area authorization is still
  // revalidated under the lock below.
  logPerf("Create CNE [input validation]",zip56Stage);zip56Stage=Date.now();
  var schedulingStaffMap = null;
  if (!isUnscheduled && (cneType === 'WARD_LEVEL' || cneType === 'CENTRAL')) {
    schedulingStaffMap = getCneStaffCountMap_(true);
  }

  logPerf("Create CNE [staffing master]",zip56Stage);zip56Stage=Date.now();
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (e) {
    return { success: false, message: 'Server is busy processing another update. Please try again.' };
  }

  try {
    logPerf("Create CNE [lock wait]",zip56Stage);zip56Stage=Date.now();
    var freshCreateSession = refreshMutationSession(session);
    if (!freshCreateSession.success) return freshCreateSession;
    session = freshCreateSession.session;

    // Re-run role/area authorization after waiting for the lock. A role or assigned
    // area can change while the request is queued.
    isAdmin = session.role === 'ADMIN';
    isAreaIncharge = session.role === 'AREA_INCHARGE';
    if (isUnscheduled && !isAdmin) {
      return { success: false, errorCode: 'FORBIDDEN', message: 'Permission denied. Only Administrators can record and finalize an unscheduled CNE.' };
    }
    if (cneType === 'CENTRAL' && !isAdmin) {
      return { success: false, errorCode: 'FORBIDDEN', message: 'Permission denied. Only Administrators can create Central CNE programs.' };
    }
    if (cneType === 'WARD_LEVEL' && !isAdmin && !isAreaIncharge) {
      return { success: false, errorCode: 'FORBIDDEN', message: 'Permission denied. Only Administrators or designated Area Incharges can create Ward-Level CNE programs.' };
    }
    if (retrospectiveType && !isAdmin) {
      return { success: false, errorCode: 'FORBIDDEN', message: 'Permission denied. Only Administrators can record retrospective CNE programs, including Unscheduled Departmental CNE.' };
    }
    var liveAreaAuthErr = checkCNEAuthorized(session, area, cneType);
    if (liveAreaAuthErr) return liveAreaAuthErr;

    var activeAreaErr = requireActiveArea_(area, true);
    if (activeAreaErr) return activeAreaErr;
    // requireActiveArea_(..., true) refreshes the Area cache, so reuse that authoritative
    // snapshot without another spreadsheet read when building the staffing coverage snapshot.
    var liveAreaStatusMap = getAreaStatusMap_(false);
    var createWards = resolveCneParticipatingWards_(
      params.participatingWards !== undefined ? params.participatingWards : [area],
      area, session, schedulingStaffMap || {}, liveAreaStatusMap, !isUnscheduled);
    if (!createWards.success) return createWards;

    var activeTeachingModeErr = requireActiveTeachingMode_(modeOfTeaching, true);
    if (activeTeachingModeErr) return activeTeachingModeErr;
    var liveKayakalp = cneType === 'WARD_LEVEL' ? {success:true,name:''} : resolveKayakalpModule_(params.kayakalpModule, '');
    if (!liveKayakalp.success) return liveKayakalp;

    // Revalidate internal identities against a fresh Officers-data snapshot at commit time.
    _executionRosterData = null;
    _inMemoryOfficerMap = null;
    _executionOfficerById = {};
    logPerf("Create CNE [live validation]",zip56Stage);zip56Stage=Date.now();
    prepareMutationOfficerBatch55_(rpClean.concat(staffClean));
    for (var rpIdx = 0; rpIdx < rpClean.length; rpIdx++) {
      if (!findOfficerById(rpClean[rpIdx])) {
        return { success: false, errorCode: 'OFFICER_DATA_CHANGED', message: 'Resource Person Employee ID is no longer present in Officers data: ' + rpClean[rpIdx] };
      }
    }
    var retrospectiveNames57={};
    for (var staffIdx = 0; staffIdx < staffClean.length; staffIdx++) {
      var validatedStaff57=findOfficerById(staffClean[staffIdx]);
      if (!validatedStaff57) {
        return { success: false, errorCode: 'OFFICER_DATA_CHANGED', message: 'Participant Employee ID is no longer present in Officers data: ' + staffClean[staffIdx] };
      }
      retrospectiveNames57[normalizeEmpId(staffClean[staffIdx])]={name:String(validatedStaff57.name||'').trim(),designation:String(validatedStaff57.designation||'').trim()};
    }

    logPerf("Create CNE [employee validation]",zip56Stage);zip56Stage=Date.now();
    var participantSheetForCreate=cneParticipantSheet_();
    var sheet = getOrCreateSheet('CNE_Schedule');
    var createLayout=cneRequireMutationHeaders_(sheet,'CNE_Schedule');
    if(creationSpec){
      var existingReceipt=cneCreateReceipt1_(sheet,creationSpec,session,createLayout);
      if(existingReceipt){creationState.attempted=true;if(existingReceipt.error)return existingReceipt.error;if(existingReceipt.count===1)return cneCreationReceiptResponse1_(existingReceipt);
        return {success:false,errorCode:'PARTICIPANT_COMMIT_UNCERTAIN',data:{cneId:existingReceipt.cneId},message:'Use Resume original submission to confirm outstanding attendance.'};}
    }
    var cneId = generateUniqueCneId_(cneType);

    var colMap = getHeaderMap(sheet,createLayout.headerRow);
    var maxCol = sheet.getLastColumn();
    var rowData = [];
    for (var col = 0; col < maxCol; col++) rowData.push('');

    var setCell = function(key, fallbackCol, val) {
      var idx = cneRequireMappedColumn_(colMap,key,'CNE_Schedule');
      rowData[idx] = val;
    };

    var idCol = colMap['cneid'];
    if (idCol === undefined) throw new Error('CNE Schedule is missing required CNE ID header. Run Verify Sheets.');
    while (rowData.length <= idCol) rowData.push('');
    rowData[idCol] = cneId;

    var coverageAreasSnapshot = '';
    var totalAllottedStaff = null;
    if (!isUnscheduled) {
      coverageAreasSnapshot = createWards.coverageAreasSnapshot;
      totalAllottedStaff = createWards.totalAllottedStaff;
    }

    setCell('topic', 1, topic);
    setCell('area', 2, area);
    setCell('fromdate', 3, fromDate);
    setCell('todate', 4, toDate);
    setCell('duration', 5, sanitizeCellInput(duration));
    setCell('internalresourcepersonids', 7, rpClean.join(', '));
    setCell('modeofteaching', 8, modeOfTeaching);
    setCell('kayakalpmodule', -1, liveKayakalp.name);
    setCell('description', 9, sanitizeCellInput(params.description || ''));
    setCell('status', 11, status);
    setCell('cnetype', 12, cneType);
    setCell('externalresourcepersons', 13, extRpClean.join(', '));
    setCell('adminremarks', 15, sanitizeCellInput(params.adminRemarks || params.remarks || ''));
    setCell('createdat', 19, new Date().toISOString());
    setCell('createdby', 20, session.employeeId || '');
    if(creationSpec){setCell('wardlevelsubmissionid',-1,creationSpec.id);setCell('wardlevelsubmissiondigest',-1,creationSpec.digest);setCell('wardlevelsubmissioncount',-1,isUnscheduled?0:1);}
    // The reduced CNE_Schedule schema has no Finalized_At/Finalized_By.
    // Do not silently skip or create noncanonical columns for retrospective CNEs.

    // Every CNE type retains the explicitly selected wards for Schedule display.
    // Unscheduled records deliberately have no allocated-staff denominator.
    setCell('participatingwards', -1, JSON.stringify(createWards.wards));
    if (!isUnscheduled) {
      setCell('coverageareassnapshot', 23, coverageAreasSnapshot);
      setCell('totalallottedstaff', 24, totalAllottedStaff !== null ? totalAllottedStaff : 0);
      setCell('internalattendancecount', 25, '');
      setCell('attendancepercentage', 26, '');
      setCell('posttestoutcomepercentage', 27, '');
      setCell('coveragefinalizedat', 28, '');
    }

    // Scheduling does not establish attendance. Only retrospective sessions
    // create confirmed participant rows at the time they are recorded.
    var retrospectiveAttendees=isUnscheduled ? cneBuildRetrospectiveAttendees_(
      staffString,extStaffClean.join(', '),retrospectiveNames57,structuredExternal) : [];
    logPerf("Create CNE [row preparation]",zip56Stage);zip56Stage=Date.now();
    var createdRowNumber=(params.returnRecord===true||creationSpec)?sheet.getLastRow()+1:0, createdParticipants=[];
    creationState.attempted=true;
    sheet.appendRow(rowData);
    if(creationSpec){
      SpreadsheetApp.flush();
      var persistedCreate=sheet.getRange(createdRowNumber,1,1,maxCol).getValues()[0];
      if(String(persistedCreate[idCol])!==cneId||String(persistedCreate[colMap.wardlevelsubmissionid])!==creationSpec.id)return {success:false,errorCode:'CREATION_RECEIPT_UNCERTAIN',message:'Original CNE write could not be confirmed. Retry the original submission.'};
    }
    if(retrospectiveAttendees.length&&creationSpec){
      var checked=cneConfirmCreationAttendance1_(sheet,{cneId:cneId,rowIndex:createdRowNumber,countCol:colMap.wardlevelsubmissioncount},retrospectiveAttendees,session,participantSheetForCreate);
      if(!checked.success)return checked;createdParticipants=checked.rows;
    }else if(retrospectiveAttendees.length) {
      try {
        var createdAttendance=cneRecordConfirmedAttendanceBatch_(cneId,retrospectiveAttendees,session.employeeId,participantSheetForCreate,params.returnRecord===true);
        if(createdAttendance&&Array.isArray(createdAttendance.rows))createdParticipants=createdAttendance.rows;
      } catch (participantWriteError) {
        return {success:false,errorCode:'PARTICIPANT_COMMIT_UNCERTAIN',
          cneId:cneId,message:'CNE created, but confirmed attendees could not be saved. Review CNE_Participants before retrying.'};
      }
    }

    logPerf("Create CNE [write and attendance]",zip56Stage);zip56Stage=Date.now();
    logAuditAction('CREATE_CNE', session.employeeId, 'Created ' + (isUnscheduled ? 'Unscheduled ' : '') + cneType + ' CNE: ' + cneId + ' (' + topic + ') Status: ' + status, 'SUCCESS');
    logPerf("Create CNE [audit]",zip56Stage);zip56Stage=Date.now();
    var createdRecord=null;
    if(params.returnRecord===true)try{
      SpreadsheetApp.flush();
      var confirmedRow=sheet.getRange(createdRowNumber,1,1,maxCol).getValues()[0];
      if(String(confirmedRow[colMap.cneid])===cneId&&(!retrospectiveAttendees.length||createdParticipants.length)){
        createdRecord=cneAttendanceRecord55_(cneId,{rowIndex:createdRowNumber},session,createdParticipants,{sheet:sheet,colMap:colMap,row:confirmedRow});
      }
    }catch(ignoreProjection){}
    logPerf("Create CNE [receipt projection]",zip56Stage);zip56Stage=Date.now();
    return {
      success: true,
      message: isUnscheduled ? 'Unscheduled CNE activity recorded successfully.' : ((cneType === 'WARD_LEVEL' ? 'Ward-Level' : 'Central') + ' CNE class scheduled successfully.'),
      data: { cneId: cneId, status: status, cneType: cneType, record:createdRecord }
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 2. Secure CNE Activity Update with Concurrency Locking & Server-Side Roster Validation
 */
// ZIP57: reuse only a physical row read under the same mutation lock.
function cneLockedEditRow57_(sheet,layout,snapshot,rowNum,cneId) {
  var map=buildHeaderMapFromRow_(layout.headerRow),idCol=cneRequireMappedColumn_(map,'CNE_ID','CNE_Schedule');
  var norm=function(v){return String(v==null?'':v).trim().toUpperCase();};
  var reusable=snapshot&&snapshot.sheet===sheet&&snapshot.rowIndex===rowNum&&Array.isArray(snapshot.row)&&snapshot.row.length===layout.width&&snapshot.colMap&&Object.keys(map).length===Object.keys(snapshot.colMap).length&&Object.keys(map).every(function(k){return map[k]===snapshot.colMap[k];})&&norm(snapshot.row[idCol])===norm(cneId);
  if(reusable){
    var currentId=(/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,sheet.getRange(rowNum,idCol+1,1,1).getValues())[0][0];
    return norm(currentId)===norm(cneId)?snapshot.row.slice():null;
  }
  var row=(/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,sheet.getRange(rowNum,1,1,layout.width).getValues())[0];
  return row&&norm(row[idCol])===norm(cneId)?row:null;
}

function handleUpdateCNE(params, session) {
  if (!session) {
    return { success: false, errorCode: 'UNAUTHORIZED', message: 'Unauthorized session.' };
  }

  var zip55Stage=Date.now();
  var cneId = String(params.cneId || '').trim();
  if (!cneId) return { success: false, message: 'CNE ID is required.' };

  // Strict CNE ID immutability: Backend must reject any attempt to modify an existing CNE ID
  if (
    params.newClassId ||
    params.newCneId ||
    params.updatedClassId ||
    params.updatedCneId ||
    (params.id && String(params.id).trim().toLowerCase() !== cneId.toLowerCase())
  ) {
    return {
      success: false,
      errorCode: 'IMMUTABLE_CNE_ID',
      message: 'CNE ID is permanently immutable and cannot be modified.'
    };
  }

  var record = getCNEScheduleRecord(cneId);
  if (!record) return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };

  var authErr = checkCNEAuthorized(session, record.area, record.cneType);
  if (authErr) return authErr;
  var requestedNewType = params.cneType !== undefined ? normalizeCNEType(params.cneType) : normalizeCNEType(record.cneType);
  if (!requestedNewType) return { success:false, errorCode:'INVALID_CNE_TYPE', message:'Invalid CNE Type.' };
  if (requestedNewType !== normalizeCNEType(record.cneType) && session.role !== 'ADMIN') {
    return { success:false, errorCode:'FORBIDDEN_CNE_TYPE_EDIT', message:'Only Administrators may change CNE Type.' };
  }

  // Completed CNE historical details may be corrected by ADMIN only.
  // This does not reopen the CNE, permit status changes, or unlock participants/tests.
  var normalizedRecordStatus = normalizeCNEStatus(record.status);
  if (normalizedRecordStatus === 'Completed' && String(session.role || '').toUpperCase() !== 'ADMIN') {
    return {
      success: false,
      errorCode: 'COMPLETED_CNE_ADMIN_ONLY',
      message: 'Only an administrator can edit details of a Completed CNE.'
    };
  }
  if (normalizedRecordStatus === 'Canceled' && String(session.role || '').toUpperCase() !== 'ADMIN') {
    return { success:false, errorCode:'CANCELED_CNE_ADMIN_ONLY', message:'Only an administrator can correct canceled CNE details.' };
  }

  // Prevent updateCNE from bypassing official Finalize or Cancel lifecycle
  if (params.status !== undefined) {
    var proposedStatus = normalizeCNEStatus(params.status);
    if (!proposedStatus) return { success: false, errorCode: 'INVALID_STATUS', message: 'Invalid CNE lifecycle status.' };
    var currentStatus = normalizeCNEStatus(record.status);
    if (proposedStatus !== currentStatus) {
      return {
        success: false,
        errorCode: 'INVALID_STATUS_TRANSITION',
        message: 'CNE status cannot be changed through Edit CNE. Use the official Finalize or Cancel workflow.'
      };
    }
  }

  // Fix 1: Prevent Area Incharge from transferring a Ward-Level CNE to another ward/area
  if (session.role === 'AREA_INCHARGE') {
    if (params.area !== undefined) {
      var proposedArea = String(params.area || '').trim().toLowerCase();
      var currentArea = String(record.area || '').trim().toLowerCase();
      if (proposedArea !== currentArea) {
        return {
          success: false,
          errorCode: 'FORBIDDEN_WARD_TRANSFER',
          message: 'Permission denied. Area Incharge cannot transfer a Ward-Level CNE to another area/ward.'
        };
      }
    }
  }

  if (params.area !== undefined) {
    var preOldArea = String(record.area || '').trim().toUpperCase();
    var preNewArea = String(params.area || '').trim().toUpperCase();
    if (preNewArea && preNewArea !== preOldArea) {
      var preAreaActiveErr = requireActiveArea_(params.area, false);
      if (preAreaActiveErr) return preAreaActiveErr;
    }
  }

  if (params.modeOfTeaching !== undefined) {
    var preOldTeachingMode = String(record.modeOfTeaching || '').trim().toUpperCase();
    var preNewTeachingMode = String(params.modeOfTeaching || '').trim().toUpperCase();
    if (preNewTeachingMode && preNewTeachingMode !== preOldTeachingMode) {
      var preTeachingModeActiveErr = requireActiveTeachingMode_(params.modeOfTeaching, false);
      if (preTeachingModeActiveErr) return preTeachingModeActiveErr;
    }
  }

  logPerf("Update CNE [input validation]",zip55Stage);zip55Stage=Date.now();
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (e) {
    return { success: false, message: 'Server is busy processing another request. Please try again.' };
  }

  try {
    logPerf("Update CNE [lock wait]",zip55Stage);zip55Stage=Date.now();
    var freshUpdateSession = refreshMutationSession(session);
    if (!freshUpdateSession.success) return freshUpdateSession;
    session = freshUpdateSession.session;
    _executionRosterData = null;
    _inMemoryOfficerMap = null;
    _executionOfficerById = {};

    // Re-read the authoritative CNE while holding the lock. The record may have
    // been finalized, canceled, or administratively changed after the initial
    // pre-lock validation above. Never write using stale authorization/lifecycle
    // state.
    var lockedEditSnapshot={};
    var liveUpdateRecord = getCNEScheduleRecord(cneId,lockedEditSnapshot);
    if (!liveUpdateRecord) {
      return { success: false, errorCode: 'CNE_NOT_FOUND', message: 'CNE record not found.' };
    }

    if(liveUpdateRecord.creationPending)return {success:false,errorCode:'CREATION_PENDING',message:'Complete original retrospective submission before editing.'};
    var liveUpdateAuthErr = checkCNEAuthorized(session, liveUpdateRecord.area, liveUpdateRecord.cneType);
    if (liveUpdateAuthErr) return liveUpdateAuthErr;

    var liveUpdateStatus = normalizeCNEStatus(liveUpdateRecord.status);
    // Authoritative role and lifecycle are checked again after acquiring the lock.
    if (liveUpdateStatus === 'Completed' && String(session.role || '').toUpperCase() !== 'ADMIN') {
      return {
        success: false,
        errorCode: 'COMPLETED_CNE_ADMIN_ONLY',
        message: 'Only an administrator can edit details of a Completed CNE.'
      };
    }
    // Admin may correct Completed/Canceled records without reopening their lifecycle.
    // No linked materials, attendance records, question rows or IDs are mutated here.
    if (liveUpdateStatus === 'Canceled' && session.role !== 'ADMIN') {
      return { success:false, errorCode:'CANCELED_CNE_ADMIN_ONLY', message:'Only an administrator can correct canceled CNE details.' };
    }
    var liveTargetType = params.cneType !== undefined ? normalizeCNEType(params.cneType) : normalizeCNEType(liveUpdateRecord.cneType);
    if (!liveTargetType) return { success:false, errorCode:'INVALID_CNE_TYPE', message:'Invalid CNE Type.' };
    if (liveTargetType !== normalizeCNEType(liveUpdateRecord.cneType) && session.role !== 'ADMIN') {
      return { success:false, errorCode:'FORBIDDEN_CNE_TYPE_EDIT', message:'Only Administrators may change CNE Type.' };
    }

    // Re-check Area Incharge scope against the live authoritative area.
    if (session.role === 'AREA_INCHARGE') {
      if (params.area !== undefined) {
        var liveProposedArea = String(params.area || '').trim().toLowerCase();
        var liveCurrentArea = String(liveUpdateRecord.area || '').trim().toLowerCase();
        if (liveProposedArea !== liveCurrentArea) {
          return {
            success: false,
            errorCode: 'FORBIDDEN_WARD_TRANSFER',
            message: 'Permission denied. Area Incharge cannot transfer a Ward-Level CNE to another area/ward.'
          };
        }
      }
    }

    if (params.area !== undefined) {
      var liveOldArea = String(liveUpdateRecord.area || '').trim().toUpperCase();
      var liveNewArea = String(params.area || '').trim().toUpperCase();
      if (liveNewArea && liveNewArea !== liveOldArea) {
        var liveAreaActiveErr = requireActiveArea_(params.area, true);
        if (liveAreaActiveErr) return liveAreaActiveErr;
      }
    }

    if (params.modeOfTeaching !== undefined) {
      var liveOldTeachingMode = String(liveUpdateRecord.modeOfTeaching || '').trim().toUpperCase();
      var liveNewTeachingMode = String(params.modeOfTeaching || '').trim().toUpperCase();
      if (liveNewTeachingMode && liveNewTeachingMode !== liveOldTeachingMode) {
        var liveTeachingModeActiveErr = requireActiveTeachingMode_(params.modeOfTeaching, true);
        if (liveTeachingModeActiveErr) return liveTeachingModeActiveErr;
      }
    }

    if (params.status !== undefined) {
      var liveProposedStatus = normalizeCNEStatus(params.status);
      if (!liveProposedStatus) return { success: false, errorCode: 'INVALID_STATUS', message: 'Invalid CNE lifecycle status.' };
      if (liveProposedStatus !== liveUpdateStatus) {
        return {
          success: false,
          errorCode: 'INVALID_STATUS_TRANSITION',
          message: 'CNE status cannot be changed through Edit CNE. Use the official Finalize or Cancel workflow.'
        };
      }
    }

    var ss = getSpreadsheet('CNE');
    var sheet = lockedEditSnapshot.sheet || ss.getSheetByName('CNE_Schedule');
    if (!sheet) return { success: false, message: 'CNE Schedule sheet not found.' };
    // The complete strict layout below validates Participating_Wards too.

    var editedCoverage = null;
    if (params.participatingWards !== undefined) {
      var targetPrimary = params.area !== undefined ? String(params.area).trim() : liveUpdateRecord.area;
      if (session.role === 'ADMIN') {
        // Admin corrections are classification/ward metadata only: preserve existing
        // allotted staffing, confirmed attendance, materials and outcome figures.
        var correctedWards = resolveCneParticipatingWards_(params.participatingWards,
          targetPrimary, session, {}, getAreaStatusMap_(true), false);
        if (!correctedWards.success) return correctedWards;
        editedCoverage = { wards: correctedWards.wards, metadataOnly: true };
      } else {
        if (liveUpdateStatus !== 'Scheduled' || liveTargetType !== 'WARD_LEVEL') {
          return {success:false,errorCode:'FORBIDDEN',message:'Only Admin can change wards outside scheduled Ward-Level CNEs.'};
        }
        var proposedStaffMap = getCneStaffCountMap_(true);
        editedCoverage = resolveWardLevelWards_(params.participatingWards, targetPrimary, session,
          proposedStaffMap, getAreaStatusMap_(true));
        if (!editedCoverage.success) return editedCoverage;
        // Existing attendance history still blocks non-admin ward changes.
        var previousWards = liveUpdateRecord.participatingWards || [liveUpdateRecord.area];
        var wardsChanged = editedCoverage.wards.join('\u0001').toUpperCase() !== previousWards.join('\u0001').toUpperCase() || targetPrimary.toUpperCase() !== String(liveUpdateRecord.area || '').trim().toUpperCase();
        if (wardsChanged) {
          var hasAttendance = cneParticipantRows_(cneId).some(cneParticipantHasConfirmedAttendance_);
          // Only a legitimate attendance source may lock ward assignment changes.
          if (hasAttendance) return {success:false,errorCode:'WARD_EDIT_LOCKED',message:'Cannot change participating wards after attendance activity.'};
        }
      }
    }

    logPerf("Update CNE [live validation and coverage]",zip55Stage);zip55Stage=Date.now();
    var editLayout = cneRequireMutationHeaders_(sheet,'CNE_Schedule');
    var headerRow = editLayout.headerRow;
    var colMap = getHeaderMap(sheet, headerRow);
    var idCol = colMap['cneid'];
    if (idCol === undefined) throw new Error('CNE Schedule is missing required CNE ID header. Run Verify Sheets.');
    var rowNum = liveUpdateRecord.rowIndex;
    if (!rowNum || rowNum < 2 || rowNum > sheet.getLastRow()) return {success:false,errorCode:'CNE_ROW_CHANGED',message:'CNE row changed. Refresh and retry.'};
    var editRowStarted=Date.now();
    var lockedRow=cneLockedEditRow57_(sheet,editLayout,lockedEditSnapshot,rowNum,cneId);
    logPerf('Update CNE [physical row]',editRowStarted);
    if(!lockedRow)return {success:false,errorCode:'CNE_ROW_CHANGED',message:'CNE row changed. Refresh and retry.'};
    var data = [headerRow, lockedRow];
    for (var r = 1; r < data.length; r++) {
      if (String(data[r][idCol]).trim().toLowerCase() === cneId.toLowerCase()) {
        var updatedRow = data[r].slice();
        var rowDirty = false;
        var setColVal = function(key, fallbackCol, val) {
          var c = cneRequireMappedColumn_(colMap,key,'CNE_Schedule');
          updatedRow[c] = val;
          rowDirty = true;
        };

        if (params.topic !== undefined) setColVal('topic', 1, sanitizeCellInput(params.topic));
        if (params.area !== undefined) setColVal('area', 2, sanitizeCellInput(params.area));
        if (editedCoverage) {
          if (!editedCoverage.metadataOnly) {
            setColVal('coverageareassnapshot', 23, editedCoverage.coverageAreasSnapshot);
            setColVal('totalallottedstaff', 24, editedCoverage.totalAllottedStaff);
          }
          setColVal('participatingwards', -1, JSON.stringify(editedCoverage.wards));
        }

        var effDate = params.date !== undefined ? String(params.date).trim() : (params.fromDate !== undefined ? String(params.fromDate).trim() : String(data[r][colMap['fromdate']] || ''));
        var effToDate = params.toDate !== undefined ? String(params.toDate).trim() : String(data[r][colMap['todate']] || effDate);
        var effDuration = params.duration !== undefined ? String(params.duration).trim() : String(data[r][colMap['duration']] || '');

        if (params.date !== undefined || params.fromDate !== undefined || params.toDate !== undefined) {
          if (!effDate) {
            return { success: false, message: 'From Date & Time is required and cannot be blank.' };
          }
          if (!effToDate) {
            return { success: false, message: 'To Date & Time is required and cannot be blank.' };
          }
          var dFrom = parseCneStartTimestamp_(effDate);
          var dTo = parseCneStartTimestamp_(effToDate);
          if (!isFinite(dFrom) || !isFinite(dTo)) {
            return { success: false, message: 'Invalid Date & Time format.' };
          }
          if (dTo < dFrom) {
            return { success: false, message: 'To Date & Time must be equal to or later than From Date & Time.' };
          }
          var editFromDay = getCNECanonicalDay(effDate);
          if (!editFromDay || (session.role !== 'ADMIN' && liveUpdateStatus === 'Scheduled' && editFromDay < getIndiaTodayString())) {
            return { success: false, message: 'Scheduled CNE date cannot be in the past.' };
          }
          if (liveUpdateStatus === 'Completed' && getCNECanonicalDay(effToDate) > getIndiaTodayString()) {
            return { success: false, errorCode: 'COMPLETED_CNE_FUTURE_DATE',
              message: 'Completed CNE dates may be corrected only to dates up to today.' };
          }
        }

        if (params.duration !== undefined || params.date !== undefined || params.fromDate !== undefined || params.toDate !== undefined) {
          if (!effDuration) {
            return { success: false, message: 'Duration is required and cannot be blank.' };
          }
          var durVal = validateCneDuration(effDuration, effDate, effToDate);
          if (!durVal.isValid) {
            return { success: false, message: durVal.message };
          }
        }

        if (params.date !== undefined || params.fromDate !== undefined) {
          setColVal('fromdate', 3, effDate);
        }
        if (params.toDate !== undefined) setColVal('todate', 4, effToDate);
        if (params.duration !== undefined) setColVal('duration', 5, effDuration);

        // Resource person update
        var existingRp = data[r][colMap['internalresourcepersonids']]
          ? String(data[r][colMap['internalresourcepersonids']]).split(',').map(function(s) { return s.trim(); }).filter(Boolean) : [];
        var existingExtRp = data[r][colMap['externalresourcepersons']]
          ? String(data[r][colMap['externalresourcepersons']]).split(',').map(function(s) { return s.trim(); }).filter(Boolean) : [];
        var rpClean = existingRp;
        var extRpClean = existingExtRp;

        if (params.resourcePersonEmpId !== undefined || params.resourcePersonEmpIds !== undefined) {
          var rawRp = params.resourcePersonEmpIds !== undefined ? params.resourcePersonEmpIds : params.resourcePersonEmpId;
          var listRp = Array.isArray(rawRp) ? rawRp : (rawRp || '').split(',');
          var inputRp = [];
          for (var k = 0; k < listRp.length; k++) {
            var splitParts = String(listRp[k] || '').split(/[,;\n]+/);
            for (var sp = 0; sp < splitParts.length; sp++) {
              var trimmed = splitParts[sp].trim();
              if (trimmed) inputRp.push(trimmed);
            }
          }
          var cleanRpMap = {};
          rpClean = [];
          var invalidRpIds = [];

          prepareMutationOfficerBatch55_(inputRp);
          for (var i = 0; i < inputRp.length; i++) {
            var rpid = normalizeEmpId(inputRp[i]);
            if (!rpid) continue;
            if (rpid.toLowerCase().indexOf('ext:') === 0) continue;
            if (!cleanRpMap[rpid]) {
              cleanRpMap[rpid] = true;
              var rpOfficerCheck = findOfficerById(rpid);
              if (!rpOfficerCheck) {
                invalidRpIds.push(rpid);
              } else {
                rpClean.push(rpid);
              }
            }
          }

          if (invalidRpIds.length > 0) {
            return {
              success: false,
              message: 'Invalid Resource Person Employee ID(s) not found in roster: ' + invalidRpIds.join(', ')
            };
          }
        }

        if (params.externalResourcePersons !== undefined) {
          var extRp = Array.isArray(params.externalResourcePersons)
            ? params.externalResourcePersons
            : (params.externalResourcePersons || '').split(',');
          extRpClean = extRp.map(function(s) { return sanitizeCellInput(String(s).trim()); }).filter(Boolean);
        }

        if (params.resourcePersonEmpId !== undefined || params.resourcePersonEmpIds !== undefined || params.externalResourcePersons !== undefined) {
          if (rpClean.length === 0 && extRpClean.length === 0) {
            return { success: false, message: 'At least one Resource Person (Internal or External) is required.' };
          }
          setColVal('internalresourcepersonids', 7, rpClean.join(', '));
          setColVal('externalresourcepersons', 13, extRpClean.join(', '));
        }

        if (params.modeOfTeaching !== undefined) {
          setColVal('modeofteaching', 8, sanitizeCellInput(params.modeOfTeaching));
        }
        if (liveTargetType === 'WARD_LEVEL' && !(liveUpdateStatus === 'Completed' && session.role === 'ADMIN')) {
          // Regular Ward-Level scheduling remains unclassified. Only a freshly
          // authorized Admin correcting a completed CNE may assign modules.
          setColVal('kayakalpmodule', -1, '');
        } else if (params.kayakalpModule !== undefined) {
          var existingKayakalpName = colMap['kayakalpmodule'] !== undefined
            ? String(data[r][colMap['kayakalpmodule']] || '').trim() : '';
          var updateKayakalp = resolveKayakalpModule_(params.kayakalpModule, existingKayakalpName);
          if (!updateKayakalp.success) return updateKayakalp;
          setColVal('kayakalpmodule', -1, updateKayakalp.name);
        }
        if (params.description !== undefined) setColVal('description', 9, sanitizeCellInput(params.description));

        // Edit CNE cannot add, remove, or infer attendance from a planned roster.
        // Staff become attendees only through manual/QR/Post-Test confirmation.
        if(params.staffEmpIds!==undefined || params.staffEmpId!==undefined ||
            params.externalStaffParticipants!==undefined) {
          return {success:false,errorCode:'ATTENDANCE_REQUIRES_CONFIRMATION',
            message:'Scheduled roster editing is retired. Use Attendance & Completion to record confirmed participants.'};
        }

        var currentCneType = normalizeCNEType(liveUpdateRecord.cneType);

        // Status transitions cannot be performed through handleUpdateCNE; identical status is safely ignored
        if (params.status !== undefined) {
          var proposedStatus = normalizeCNEStatus(params.status);
          if (!proposedStatus) return { success: false, errorCode: 'INVALID_STATUS', message: 'Invalid CNE lifecycle status.' };
          var currentStatus = normalizeCNEStatus(liveUpdateRecord.status);
          if (proposedStatus !== currentStatus) {
            return {
              success: false,
              errorCode: 'INVALID_STATUS_TRANSITION',
              message: 'CNE status cannot be changed through Edit CNE. Use the official Finalize or Cancel workflow.'
            };
          }
        }

        // The administrator may reclassify between all seven types. This writes ONLY
        // the Type cell: no CNE ID or linked materials/participants are rewritten.
        if (params.cneType !== undefined && liveTargetType !== currentCneType) {
          if (session.role !== 'ADMIN') return {success:false,errorCode:'FORBIDDEN_CNE_TYPE_EDIT',message:'Admin only.'};
          setColVal('cnetype', 12, liveTargetType);
        }

        if (params.remarks !== undefined || params.adminRemarks !== undefined) {
          setColVal('adminremarks', 15, sanitizeCellInput(params.adminRemarks || params.remarks || ''));
        }

        logPerf("Update CNE [record validation and assembly]",zip55Stage);zip55Stage=Date.now();
        var changedFields = [];
        if (rowDirty) {
          for (var changedIndex = 0; changedIndex < updatedRow.length; changedIndex++) {
            if (String(updatedRow[changedIndex] == null ? '' : updatedRow[changedIndex]) !==
                String(data[r][changedIndex] == null ? '' : data[r][changedIndex])) {
              changedFields.push(String(data[0][changedIndex] || 'Column ' + (changedIndex + 1)));
            }
          }
          if (changedFields.length) sheet.getRange(rowNum, 1, 1, updatedRow.length).setValues([updatedRow]);
        }

        logPerf("Update CNE [write]",zip55Stage);zip55Stage=Date.now();
        logAuditAction(liveUpdateStatus === 'Completed' ? 'ADMIN_CORRECT_COMPLETED_CNE' : 'UPDATE_CNE',
          session.employeeId, 'Updated CNE ID: ' + cneId + '; changed fields: ' + (changedFields.join(', ') || 'none') +
          '; CNE Type: ' + currentCneType + ' -> ' + liveTargetType + '; Area: ' + liveUpdateRecord.area + ' -> ' + (params.area !== undefined ? params.area : liveUpdateRecord.area) +
          '; lifecycle status preserved: ' + liveUpdateStatus, 'SUCCESS');
        logPerf("Update CNE [audit]",zip55Stage);zip55Stage=Date.now();
        var editReceipt=editedCoverage ? { participatingWards: editedCoverage.wards, ...(editedCoverage.metadataOnly ? {} : { coverageAreasSnapshot: editedCoverage.coverageAreasSnapshot, totalAllottedStaff: editedCoverage.totalAllottedStaff }) } : null;
        if(params.returnRecord===true){
          try{
            var updatedProjection=handleGetCNERecords({},session,cneScheduleSelectedSnapshot_(sheet,data[0],colMap,[rowNum]),cneParticipantRows_(cneId));
            if(updatedProjection.success&&updatedProjection.data.length===1)editReceipt=Object.assign({},editReceipt||{},{record:updatedProjection.data[0]});
          }catch(ignoreEditReview){}
        }
        logPerf("Update CNE [projection]",zip55Stage);
        return { success: true, message: 'CNE record updated successfully.', data: editReceipt };
      }
    }
    return { success: false, message: 'CNE record with ID ' + cneId + ' not found.' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Helper: Parse duration string (HH:MM:SS or HH:MM or decimal hours) into total seconds.
 */
function parseDurationToSeconds(str) {
  if (!str) return null;
  var trimmed = String(str).trim();
  var parts = trimmed.split(':');
  if (parts.length >= 2 && parts.length <= 3) {
    var h = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10);
    var s = parts.length === 3 ? parseInt(parts[2], 10) : 0;
    if (isNaN(h) || isNaN(m) || isNaN(s) || m < 0 || m >= 60 || s < 0 || s >= 60 || h < 0) {
      return null;
    }
    return h * 3600 + m * 60 + s;
  }
  var num = parseFloat(trimmed);
  if (!isNaN(num) && num > 0) {
    return Math.round(num * 3600);
  }
  return null;
}

/**
 * Helper: Format total seconds into standard HH:MM:SS (e.g. 08:00:00).
 */
function formatSecondsToDuration(totalSeconds) {
  var s = Math.max(0, Math.round(totalSeconds));
  var hours = Math.floor(s / 3600);
  var minutes = Math.floor((s % 3600) / 60);
  var seconds = s % 60;
  var pad = function(n) { return (n < 10 ? '0' : '') + n; };
  return pad(hours) + ':' + pad(minutes) + ':' + pad(seconds);
}

/**
 * Compact homepage duration label, e.g. 150 Hrs+.
 * Keeps raw second-based calculation internal while exposing only a simple display metric.
 */
function formatDurationAsHoursPlus(totalSeconds) {
  var safeSeconds = Math.max(0, Number(totalSeconds) || 0);
  if (safeSeconds === 0) return '0 Hrs';
  var hours = Math.floor(safeSeconds / 3600);
  if (hours === 0) return '<1 Hr';
  return hours === 1 ? '1 Hr+' : hours + ' Hrs+';
}

/**
 * Helper: Calculate distinct calendar days touched between fromDt and toDt inclusive.
 */
function getCalendarDaysTouched(fromDtStr, toDtStr) {
  var fromMs = parseCneStartTimestamp_(fromDtStr);
  var toMs = parseCneStartTimestamp_(toDtStr);
  if (!isFinite(fromMs) || !isFinite(toMs) || toMs < fromMs) return 0;
  // Compare Indian civil days, independent of the Apps Script runtime timezone.
  var oneDay = 86400000;
  return Math.floor((toMs + 330 * 60000) / oneDay) -
    Math.floor((fromMs + 330 * 60000) / oneDay) + 1;
}

/**
 * CNE classroom duration: count only 08:00–17:00 Asia/Kolkata on each
 * calendar day. First/last dates contribute their actual overlap and each
 * intermediate date contributes nine hours (including weekends and holidays).
 */
function calculateCneDuration_(fromDtStr, toDtStr) {
  var start = parseCneStartTimestamp_(fromDtStr);
  var end = parseCneStartTimestamp_(toDtStr);
  if (!isFinite(start) || !isFinite(end) || end < start) return '00:00:00';
  var daysTouched = getCalendarDaysTouched(fromDtStr, toDtStr);
  if (!daysTouched) return '00:00:00';
  var open = 8 * 3600;
  var close = 17 * 3600;
  var timeOfDay = function(epoch) {
    var d = new Date(epoch + 330 * 60000); // India civil time, not runtime timezone
    return d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds();
  };
  var clamp = function(s) { return Math.max(open, Math.min(close, s)); };
  var first = clamp(timeOfDay(start));
  var last = clamp(timeOfDay(end));
  if (daysTouched === 1) return formatSecondsToDuration(Math.max(0, last - first));
  var seconds = (close - first) + Math.max(0, daysTouched - 2) * (close - open) + (last - open);
  return formatSecondsToDuration(seconds);
}

/**
 * Authoritative duration validator for Central, Ward-Level and Unscheduled
 * scheduling, including edits. Accept a manual duration >= 5 minutes only up
 * to the actual classroom-hours maximum between the selected dates/times.
 */
function validateCneDuration(durationStr, fromDtStr, toDtStr) {
  var start = parseCneStartTimestamp_(fromDtStr);
  var end = parseCneStartTimestamp_(toDtStr);
  if (!isFinite(start) || !isFinite(end) || end < start) {
    return { isValid: false, message: 'Please enter a valid From Date & Time and To Date & Time.', maxDurationStr: '00:00:00' };
  }
  var open = 8 * 3600;
  var close = 17 * 3600;
  var timeOfDay = function(epoch) {
    var d = new Date(epoch + 330 * 60000);
    return d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds();
  };
  if (timeOfDay(start) < open || timeOfDay(start) > close || timeOfDay(end) < open || timeOfDay(end) > close) {
    return { isValid: false, message: 'CNE start and end times must be between 08:00 AM and 05:00 PM.', maxDurationStr: '00:00:00' };
  }
  var maxDurationStr = calculateCneDuration_(fromDtStr, toDtStr);
  var maxSeconds = parseDurationToSeconds(maxDurationStr) || 0;
  var sec = parseDurationToSeconds(durationStr);
  if (sec === null) {
    return { isValid: false, message: 'Invalid duration format. Please enter as HH:MM:SS (e.g. 01:30:00 or 09:00:00).', maxDurationStr: maxDurationStr };
  }
  if (sec < 300 || sec > maxSeconds) {
    return { isValid: false, message: 'Duration must be between 00:05:00 and ' + maxDurationStr + ' for this CNE.', maxDurationStr: maxDurationStr };
  }
  return { isValid: true, maxDurationStr: maxDurationStr };
}

/**
 * Ward-Level scheduling idempotency. A submission ID belongs to one intended
 * Publish operation, not to a CNE topic/date. Multiple legitimate batches may
 * therefore share all teaching details without being blocked.
 *
 * The receipt lives on the authoritative CNE Schedule rows. The entire batch
 * is written in one setValues(), so a response lost after that write can be
 * recovered without allocating more IDs. All receipt reads/writes by the
 * mutation handler occur under ScriptLock.
 */
function ensureWardLevelSubmissionHeaders_(sheet) {
  cneAssertVerifySchemaMutation_();
  if (!sheet) throw new Error('CNE Schedule is unavailable.');
  var fields = [
    { key: 'wardlevelsubmissionid', name: 'Ward_Level_Submission_ID', legacy: 'Ward-Level Submission ID' },
    { key: 'wardlevelsubmissiondigest', name: 'Ward_Level_Submission_Digest', legacy: 'Ward-Level Submission Digest' },
    { key: 'wardlevelsubmissioncount', name: 'Ward_Level_Submission_Count', legacy: 'Ward-Level Submission Count' }
  ];
  var width = sheet.getLastColumn();
  var raw = width ? sheet.getRange(1, 1, 1, width).getValues()[0] : [];
  var existing = {};
  for (var i = 0; i < raw.length; i++) {
    var name = String(raw[i] || '').trim();
    if (!name) continue;
    if (existing[name] !== undefined) {
      throw new Error('Duplicate CNE Schedule header "' + name + '". Fix the duplicate before continuing.');
    }
    existing[name] = i + 1;
  }
  var missing = [];
  for (var j = 0; j < fields.length; j++) {
    var f = fields[j];
    var hasCanonical = existing[f.name] !== undefined;
    var hasLegacy = existing[f.legacy] !== undefined;
    // Never create a second receipt column or silently disregard saved receipts.
    if (hasCanonical && hasLegacy) {
      throw new Error('Conflicting CNE Schedule submission headers: "' + f.legacy + '" and "' + f.name + '". Merge data manually before verifying.');
    }
    if (hasLegacy) {
      sheet.getRange(1, existing[f.legacy]).setValue(f.name);
    } else if (!hasCanonical) {
      missing.push(f.name);
    }
  }
  if (missing.length) {
    var startCol = sheet.getLastColumn() + 1;
    var finalCol = startCol + missing.length - 1;
    if (sheet.getMaxColumns() < finalCol) {
      sheet.insertColumnsAfter(sheet.getMaxColumns(), finalCol - sheet.getMaxColumns());
    }
    sheet.getRange(1, startCol, 1, missing.length).setValues([missing]);
    sheet.getRange(1, startCol, 1, missing.length).setFontWeight('bold');
  }
}

function isValidWardLevelSubmissionId_(raw) {
  return typeof raw === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(raw);
}

function wardLevelSubmissionDigest_(validatedList) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(validatedList));
  return bytes.map(function(v) { return ('0' + (v & 255).toString(16)).slice(-2); }).join('');
}

/** Read all matching rows, fail closed on partial/ambiguous receipts. */
function readWardLevelSubmissionReceipt_(sheet, submissionId, employeeId, expectedDigest, verifiedRows) {
  var cols = getHeaderMap(sheet);
  var needed = ['wardlevelsubmissionid', 'wardlevelsubmissiondigest', 'wardlevelsubmissioncount', 'cneid', 'createdby'];
  if (needed.some(function(k) { return cols[k] === undefined; })) {
    return { success: false, errorCode: 'SUBMISSION_RECEIPT_UNAVAILABLE', message: 'Cannot verify ward-level submission columns.' };
  }
  var hits = findExactRowsInColumn_(sheet, cols.wardlevelsubmissionid, submissionId, 2);
  if (!hits.length) return { success: true, status: 'NOT_FOUND', data: { status: 'NOT_FOUND' } };
  var ids = [];
  var expectedCount = -1;
  var actualDigest = '';
  hits.sort(function(a,b){return a-b;});
  var receiptRows=[];
  for(var at=0;at<hits.length;){var first=hits[at],last=first;at++;
    while(at<hits.length&&hits[at]===last+1&&last-first<49){last=hits[at++];}
    var block=sheet.getRange(first,1,last-first+1,sheet.getLastColumn()).getValues();
    for(var bi=0;bi<block.length;bi++)receiptRows.push({row:first+bi,values:block[bi]});
  }
  for (var h = 0; h < receiptRows.length; h++) {
    var values = receiptRows[h].values;
    var owner = normalizeEmpId(values[cols.createdby]);
    // Never allow one staff member to query or reuse another's submission ID.
    if (owner !== normalizeEmpId(employeeId)) {
      return { success: false, errorCode: 'FORBIDDEN', message: 'This scheduling submission belongs to another account.' };
    }
    var rowDigest = String(values[cols.wardlevelsubmissiondigest] || '').trim();
    var rowCount = Number(values[cols.wardlevelsubmissioncount]);
    if (!rowDigest || !Number.isInteger(rowCount) || rowCount < 1 || rowCount > 50 ||
        (expectedCount !== -1 && expectedCount !== rowCount) ||
        (actualDigest && actualDigest !== rowDigest)) {
      return { success: false, errorCode: 'SUBMISSION_COMMIT_UNCERTAIN', message: 'An inconsistent scheduling receipt needs administrator review. No additional records were created.' };
    }
    expectedCount = rowCount;
    actualDigest = rowDigest;
    var id = String(values[cols.cneid] || '').trim();
    if (!id || ids.indexOf(id) !== -1) {
      return { success: false, errorCode: 'SUBMISSION_COMMIT_UNCERTAIN', message: 'The scheduling receipt is incomplete or inconsistent. No additional records were created.' };
    }
    ids.push(id);
  }
  if (expectedDigest && expectedDigest !== actualDigest) {
    return { success: false, errorCode: 'SUBMISSION_ID_REUSED', message: 'This submission ID was already used for different schedule details. Refresh before publishing a new batch.' };
  }
  if (ids.length !== expectedCount) {
    return { success: false, errorCode: 'SUBMISSION_COMMIT_UNCERTAIN', message: 'Only part of the original scheduling batch could be verified. No additional CNE records were created.' };
  }
  if(verifiedRows)receiptRows.forEach(function(item){verifiedRows.push(item);});
  return {
    success: true,
    status: 'COMMITTED',
    message: 'This scheduling submission was already saved. No duplicate was created.',
    data: { status: 'COMMITTED', createdIds: ids, createdClasses: ids, count: ids.length, recovered: true }
  };
}

/** Status check has no write side effects and is scoped to the submitting user. */
function handleGetWardLevelSubmissionStatus(params, session) {
  if (!session) return { success: false, errorCode: 'UNAUTHORIZED', message: 'Sign in to check scheduling status.' };
  var submissionId = String(params.submissionId || '').trim();
  if (!isValidWardLevelSubmissionId_(submissionId)) {
    return { success: false, errorCode: 'INVALID_SUBMISSION_ID', message: 'Invalid scheduling submission ID.' };
  }
  var lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(12000)) {
      return { success: true, data: { status: 'IN_PROGRESS' }, message: 'The original scheduling request may still be running.' };
    }
  } catch (e) {
    return { success: true, data: { status: 'IN_PROGRESS' }, message: 'Scheduling status is temporarily unavailable.' };
  }
  try {
    var sheet = getSpreadsheet('CNE').getSheetByName('CNE_Schedule');
    if (!sheet) return { success: true, data: { status: 'NOT_FOUND' } };
    var cols = getHeaderMap(sheet);
    if (cols.wardlevelsubmissionid === undefined) {
      return { success: true, data: { status: 'NOT_FOUND' } };
    }
    return readWardLevelSubmissionReceipt_(sheet, submissionId, session.employeeId, '');
  } catch (e) {
    return { success: false, errorCode: 'SUBMISSION_STATUS_UNAVAILABLE', message: 'Cannot verify the original scheduling result. Do not publish a new batch yet.' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Batch Schedule Ward-Level CNEs (Admin and Area Incharge)
 * Creates separate, independent records in CNE Schedule for each schedule row.
 */
function handleAddWardLevelSchedule(params, session) {
  if (!session) {
    return { success: false, errorCode: 'UNAUTHORIZED', message: 'Authentication required. Please sign in.' };
  }

  var submissionId = String(params.submissionId || '').trim();
  if (!isValidWardLevelSubmissionId_(submissionId)) {
    return { success: false, errorCode: 'INVALID_SUBMISSION_ID', message: 'A valid scheduling submission ID is required to prevent duplicate CNE creation.' };
  }

  var rawClasses = params.schedules || params.classes;
  if (!rawClasses || !Array.isArray(rawClasses) || rawClasses.length === 0) {
    return { success: false, message: 'At least one ward-level CNE schedule row is required.' };
  }

  var isAdmin = session.role === 'ADMIN';
  var isAreaIncharge = session.role === 'AREA_INCHARGE';
  if (!isAdmin && !isAreaIncharge) {
    return { success: false, errorCode: 'FORBIDDEN', message: 'Only an Administrator or designated Area Incharge can schedule Ward-Level CNEs.' };
  }

  var zip55Stage=Date.now();
  var todayStr = getIndiaTodayString();
  var validatedList = [];

  for (var i = 0; i < rawClasses.length; i++) {
    var c = rawClasses[i];
    var topic = sanitizeCellInput(c.topic);
    var area = sanitizeCellInput(c.area);
    var date = (c.date || '').trim();
    var toDate = (c.toDate || date).trim();

    if (!topic || !area || !date) {
      return { success: false, message: 'Session #' + (i + 1) + ': Topic, Area, and From Date & Time are required.' };
    }
    if (!toDate) {
      return { success: false, message: 'Session #' + (i + 1) + ': To Date & Time is required and cannot be blank.' };
    }

    var dFrom = parseCneStartTimestamp_(date);
    var dTo = parseCneStartTimestamp_(toDate);
    if (!isFinite(dFrom)) {
      return { success: false, message: 'Session #' + (i + 1) + ': Invalid From Date & Time format.' };
    }
    if (!isFinite(dTo)) {
      return { success: false, message: 'Session #' + (i + 1) + ': Invalid To Date & Time format.' };
    }
    if (dTo < dFrom) {
      return { success: false, message: 'Session #' + (i + 1) + ': To Date & Time must be equal to or later than From Date & Time.' };
    }

    var rowDay = getCNECanonicalDay(date);
    if (!rowDay || rowDay < todayStr) {
      return { success: false, message: 'Session #' + (i + 1) + ': Scheduled date cannot be in the past.' };
    }

    var duration = (c.duration || '').trim();
    if (!duration) {
      return { success: false, message: 'Session #' + (i + 1) + ': Duration is required.' };
    }
    var durVal = validateCneDuration(duration, date, toDate);
    if (!durVal.isValid) {
      return { success: false, message: 'Session #' + (i + 1) + ': ' + durVal.message };
    }

    var teachingMode = sanitizeCellInput(c.modeOfTeaching || '');
    var rowTeachingModeErr = requireActiveTeachingMode_(teachingMode, false);
    if (rowTeachingModeErr) {
      return { success: false, errorCode: 'TEACHING_MODE_INACTIVE', message: 'Session #' + (i + 1) + ': ' + rowTeachingModeErr.message };
    }

    // Check authorization for this department
    var authErr = checkCNEAuthorized(session, area, 'WARD_LEVEL');
    if (authErr) {
      return { success: false, errorCode: 'FORBIDDEN', message: 'Session #' + (i + 1) + ' (' + area + '): ' + authErr.message };
    }

    var rowActiveAreaErr = requireActiveArea_(area, false);
    if (rowActiveAreaErr) {
      return { success: false, errorCode: 'AREA_INACTIVE', message: 'Session #' + (i + 1) + ' (' + area + '): ' + rowActiveAreaErr.message };
    }

    // Internal RP validation
    var rawRp = c.resourcePersonEmpIds !== undefined ? c.resourcePersonEmpIds : c.resourcePersonEmpId;
    var listRp = Array.isArray(rawRp) ? rawRp : (rawRp || '').split(',');
    var cleanRpMap = {};
    var rpClean = [];
    var invalidRpIds = [];

    for (var k = 0; k < listRp.length; k++) {
      var splitParts = String(listRp[k] || '').split(/[,;\n]+/);
      for (var sp = 0; sp < splitParts.length; sp++) {
        var rpid = normalizeEmpId(splitParts[sp]);
        if (!rpid || rpid.toLowerCase().indexOf('ext:') === 0) continue;
        if (!cleanRpMap[rpid]) {
          cleanRpMap[rpid] = true;
          rpClean.push(rpid); // Validate once, against authoritative roster under lock.
        }
      }
    }

    if (invalidRpIds.length > 0) {
      return { success: false, message: 'Session #' + (i + 1) + ': Invalid Resource Person Employee ID(s): ' + invalidRpIds.join(', ') };
    }

    // External RP
    var extRp = Array.isArray(c.externalResourcePersons)
      ? c.externalResourcePersons
      : (c.externalResourcePersons || '').split(',');
    var extRpClean = extRp.map(function(s) { return sanitizeCellInput(String(s).trim()); }).filter(Boolean);

    if (rpClean.length === 0 && extRpClean.length === 0) {
      return { success: false, message: 'Session #' + (i + 1) + ': At least one Resource Person (Internal or External) is required.' };
    }

    validatedList.push({
      topic: topic,
      area: area,
      participatingWards: c.participatingWards,
      date: date,
      toDate: toDate,
      duration: sanitizeCellInput(duration),
      rpClean: rpClean,
      extRpClean: extRpClean,
      mode: teachingMode,
      description: sanitizeCellInput(c.description || ''),
      adminRemarks: sanitizeCellInput(c.adminRemarks || '')
    });
  }

  // Snapshot the staff-count master before entering ScriptLock to avoid holding the
  // global mutation lock during the staffing-sheet read.
  logPerf("Ward publish [input validation]",zip55Stage);zip55Stage=Date.now();
  var schedulingStaffMap = getCneStaffCountMap_(true);
  logPerf("Ward publish [staffing master]",zip55Stage);zip55Stage=Date.now();

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (e) {
    return { success: false, message: 'Server is busy. Please try again.' };
  }

  try {
    logPerf("Ward publish [lock wait]",zip55Stage);zip55Stage=Date.now();
    var freshWardLevelSession = refreshMutationSession(session);
    logPerf("Ward publish [fresh session]",zip55Stage);zip55Stage=Date.now();
    if (!freshWardLevelSession.success) return freshWardLevelSession;
    session = freshWardLevelSession.session;
    isAdmin = session.role === 'ADMIN';
    isAreaIncharge = session.role === 'AREA_INCHARGE';
    if (!isAdmin && !isAreaIncharge) {
      return { success: false, errorCode: 'FORBIDDEN', message: 'Only an Administrator or designated Area Incharge can schedule Ward-Level CNEs.' };
    }
    _executionRosterData = null;
    _inMemoryOfficerMap = null;
    _executionOfficerById = {};
    prepareMutationOfficerBatch55_(validatedList.reduce(function(ids,item){return ids.concat(item.rpClean);},[]));
    logPerf("Ward publish [employee batch preparation]",zip55Stage);zip55Stage=Date.now();
    var liveAreaStatusMap = getAreaStatusMap_(true);
    logPerf("Ward publish [fresh Area]",zip55Stage);zip55Stage=Date.now();
    var liveTeachingModeStatusMap = getTeachingModeStatusMap_(true);
    logPerf("Ward publish [fresh Teaching Mode]",zip55Stage);zip55Stage=Date.now();
    for (var liveIdx = 0; liveIdx < validatedList.length; liveIdx++) {
      var liveItem = validatedList[liveIdx];
      var liveDeptAuth = checkCNEAuthorized(session, liveItem.area, 'WARD_LEVEL');
      if (liveDeptAuth) return { success: false, errorCode: 'FORBIDDEN', message: 'Session #' + (liveIdx + 1) + ' (' + liveItem.area + '): ' + liveDeptAuth.message };
      var normLiveArea = String(liveItem.area || '').trim().toUpperCase();
      if (liveAreaStatusMap[normLiveArea] !== 'ACTIVE') {
        return {
          success: false,
          errorCode: 'AREA_INACTIVE',
          message: 'The selected ward/area is inactive. Please select an active area.'
        };
      }
      var normLiveTeachingMode = String(liveItem.mode || '').trim().toUpperCase();
      if (liveTeachingModeStatusMap[normLiveTeachingMode] !== 'ACTIVE') {
        return {
          success: false,
          errorCode: 'TEACHING_MODE_INACTIVE',
          message: 'The selected Teaching Mode is inactive. Please select an active Teaching Mode.'
        };
      }
      for (var liveRpIdx = 0; liveRpIdx < liveItem.rpClean.length; liveRpIdx++) {
        if (!findOfficerById(liveItem.rpClean[liveRpIdx])) {
          return { success: false, errorCode: 'OFFICER_DATA_CHANGED', message: 'Session #' + (liveIdx + 1) + ': Resource Person Employee ID is no longer present in Officers data: ' + liveItem.rpClean[liveRpIdx] };
        }
      }
    }

    logPerf("Ward publish [live employee and area authorization]",zip55Stage);zip55Stage=Date.now();
    var sheet = getOrCreateSheet('CNE_Schedule');
    var wardLayout=cneRequireMutationHeaders_(sheet,'CNE_Schedule');

    // Recover a successful previous write before allocating any new CNE IDs.
    var requestDigest = wardLevelSubmissionDigest_(validatedList);
    var previousReceipt = readWardLevelSubmissionReceipt_(sheet, submissionId, session.employeeId, requestDigest);
    if (!previousReceipt.success) return previousReceipt;
    if (previousReceipt.status === 'COMMITTED') return previousReceipt;

    logPerf("Ward publish [receipt lookup]",zip55Stage);zip55Stage=Date.now();
    var colMap = getHeaderMap(sheet,wardLayout.headerRow);
    var createdIds = [];
    var allRows = [];
    var targetCols = sheet.getLastColumn();

    // All rows in one scheduling popup must share an identical CNE-level selection.
    var batchWards = null;
    for (var bw = 0; bw < validatedList.length; bw++) {
      var v = validatedList[bw];
      var selection = v.participatingWards !== undefined ? v.participatingWards : [v.area];
      var checked = resolveWardLevelWards_(selection, v.area, session, schedulingStaffMap || {}, liveAreaStatusMap);
      if (!checked.success) return checked;
      if (batchWards && (batchWards.wards.join('\u0001') !== checked.wards.join('\u0001') || validatedList[0].area.toUpperCase() !== v.area.toUpperCase())) {
        return { success: false, errorCode: 'WARD_SELECTION_MISMATCH', message: 'Every session in this batch must use the same selected wards and Primary Ward.' };
      }
      batchWards = checked;
    }

    var reservedBatchCneIds = {};
    var idsStarted57=Date.now();
    var existingBatchIds=cneBatchExistingIds55_(getSpreadsheet('CNE'),validatedList.length);
    logPerf('CNE ID [batch snapshot]',idsStarted57);
    for (var j = 0; j < validatedList.length; j++) {
      var item = validatedList[j];
      var cneId = generateUniqueCneId_('WARD_LEVEL', reservedBatchCneIds,existingBatchIds);

      var rowData = [];
      for (var col = 0; col < targetCols; col++) rowData.push('');

      var setCell = function(key, fallbackCol, val) {
        var idx = cneRequireMappedColumn_(colMap,key,'CNE_Schedule');
        rowData[idx] = val;
      };

      var idCol = colMap['cneid'];
      if (idCol === undefined) throw new Error('CNE Schedule is missing required CNE ID header. Run Verify Sheets.');
      while (rowData.length <= idCol) rowData.push('');
      rowData[idCol] = cneId;

      var rowCoverage = batchWards;
      var rowCoverageSnapshot = rowCoverage ? rowCoverage.coverageAreasSnapshot : '';
      var rowAllottedStaff = rowCoverage ? rowCoverage.totalAllottedStaff : 0;

      setCell('topic', 1, item.topic);
      setCell('area', 2, item.area);
      setCell('fromdate', 3, item.date);
      setCell('todate', 4, item.toDate);
      setCell('duration', 5, item.duration);
      setCell('internalresourcepersonids', 7, item.rpClean.join(', '));
      setCell('modeofteaching', 8, item.mode);
      setCell('kayakalpmodule', -1, ''); // New Ward-Level schedules remain unclassified; Admin may classify after completion.
      setCell('description', 9, item.description);
      setCell('status', 11, 'Scheduled');
      setCell('cnetype', 12, 'WARD_LEVEL');
      setCell('externalresourcepersons', 13, item.extRpClean.join(', '));
      setCell('adminremarks', 15, item.adminRemarks);
      setCell('coverageareassnapshot', 23, rowCoverageSnapshot);
      setCell('totalallottedstaff', 24, rowAllottedStaff !== null ? rowAllottedStaff : 0);
      setCell('participatingwards', 29, JSON.stringify(batchWards.wards));
      setCell('createdby', -1, session.employeeId || '');
      setCell('createdat', -1, new Date().toISOString());
      setCell('wardlevelsubmissionid', -1, submissionId);
      setCell('wardlevelsubmissiondigest', -1, requestDigest);
      setCell('wardlevelsubmissioncount', -1, validatedList.length);
      setCell('internalattendancecount', 25, '');
      setCell('attendancepercentage', 26, '');
      setCell('posttestoutcomepercentage', 27, '');
      setCell('coveragefinalizedat', 28, '');

      allRows.push(rowData);
      createdIds.push(cneId);
    }

    logPerf("Ward publish [ID allocation and row build]",zip55Stage);zip55Stage=Date.now();
    var verifiedRows=[];
    if (allRows.length > 0) {
      var numColumns = targetCols;
      for (var r = 0; r < allRows.length; r++) {
        if (allRows[r].length > numColumns) {
          numColumns = allRows[r].length;
        }
      }
      for (var r = 0; r < allRows.length; r++) {
        while (allRows[r].length < numColumns) {
          allRows[r].push('');
        }
      }

      var startRow = sheet.getLastRow() + 1;
      var numRows = allRows.length;

      var maxRows = sheet.getMaxRows();
      if (startRow + numRows - 1 > maxRows) {
        sheet.insertRowsAfter(maxRows, (startRow + numRows - 1) - maxRows);
      }
      var maxCols = sheet.getMaxColumns();
      if (numColumns > maxCols) {
        return {success:false,errorCode:'MISSING_HEADER',
          message:'CNE_Schedule needs additional columns. Run Admin Verify Sheets; scheduling did not modify the schema.'};
      }

      try {
        sheet.getRange(startRow, 1, numRows, numColumns).setValues(allRows);
        SpreadsheetApp.flush();
        logPerf("Ward publish [write and flush]",zip55Stage);zip55Stage=Date.now();
      } catch (writeErr) {
        // A thrown write/flush is NOT proof that no rows were committed.
        return { success: false, errorCode: 'SUBMISSION_COMMIT_UNCERTAIN', message: 'Scheduling may have been saved but confirmation failed. Check this submission before retrying.' };
      }
      var confirmed;
      try {
        confirmed = readWardLevelSubmissionReceipt_(sheet, submissionId, session.employeeId, requestDigest,verifiedRows);
      } catch (readErr) {
        return { success: false, errorCode: 'SUBMISSION_COMMIT_UNCERTAIN', message: 'Scheduling was sent to the sheet, but its receipt could not be verified. Check status before retrying.' };
      }
      if (!confirmed.success || confirmed.status !== 'COMMITTED') {
        return { success: false, errorCode: 'SUBMISSION_COMMIT_UNCERTAIN', message: 'Scheduling receipt did not verify; no further rows will be created automatically.' };
      }
    }

    logPerf("Ward publish [receipt confirmation]",zip55Stage);zip55Stage=Date.now();
    logAuditAction('ADD_WARD_LEVEL_SCHEDULE', session.employeeId, 'Submission ' + submissionId + ' scheduled ' + createdIds.length + ' ward-level CNE(s): ' + createdIds.join(', '), 'SUCCESS');

    logPerf("Ward publish [audit]",zip55Stage);zip55Stage=Date.now();
    // Reuse verified raw receipt rows, retrieve duration display in one contiguous block.
    // Only return a complete projection for a fresh, fully verified contiguous commit.
    var createdRecords=null;
    try {
      if(params.returnRecords===true&&verifiedRows.length===createdIds.length&&verifiedRows.every(function(item,i){return item.row===verifiedRows[0].row+i&&String(item.values[colMap.cneid])===createdIds[i];})){
        var dcol=colMap.duration, displays=sheet.getRange(verifiedRows[0].row,dcol+1,verifiedRows.length,1).getDisplayValues();
        var header=[]; // colMap already obtained from live Schedule headers.
        var snap={sheet:sheet,colMap:colMap,data:[header].concat(verifiedRows.map(function(item){return item.values;})),displayValues:[header].concat(displays.map(function(d){var row=[];row[dcol]=d[0];return row;}))};
        var projection=handleGetCNERecords({},session,snap,[]);
        if(projection.success&&projection.data.length===createdIds.length)createdRecords=projection.data;
      }
    }catch(ignoreProjection){}
    logPerf("Ward publish [record projection]",zip55Stage);
    return {
      success: true,
      message: 'Scheduled ' + createdIds.length + ' Ward-Level CNE session(s) successfully.',
      data: { createdIds: createdIds, createdClasses: createdIds, count: createdIds.length, status: 'COMMITTED', recovered: false, createdRecords:createdRecords }
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 9 & 10. Gallery & Drive Image Storage (Isolated Public View, Strict Image MIME Validation & 5MB Limit)
 */
function handleGetGallery(params, session) {
  var sheet = getOrCreateSheet('Gallery');
  
  var isAdmin = session && String(session.role || '').toUpperCase() === 'ADMIN';
  var data = cneCanonicalSheetData_(sheet,CNE_SHEET_HEADERS['Gallery']);
  var list = [];
  
  for (var r = 1; r < data.length; r++) {
    var id = String(data[r][0] || '').trim();
    var status = String(data[r][8] || 'ACTIVE').toUpperCase().trim();
    if (!id || status === 'INACTIVE') continue;
    
    var item = {
      id: id,
      title: String(data[r][1] || ''),
      description: String(data[r][2] || ''),
      date: formatDateValue(data[r][3]),
      imageUrl: String(data[r][5] || ''),
      isActive: true
    };
    
    // Privacy protection: only expose management metadata to verified administrators
    if (isAdmin) {
      item.driveFileId = String(data[r][4] || '');
      item.uploadedBy = String(data[r][6] || '');
      item.uploadedAt = String(data[r][7] || '');
    }
    
    list.push(item);
  }
  
  return { success: true, data: list };
}

function handleUploadImage(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  var base64Data = params.base64Image;
  var title = sanitizeCellInput(params.title || 'CNE Activity');
  var description = sanitizeCellInput(params.description || '');
  var date = params.date || getIndiaTodayString();
  
  if (!base64Data) return { success: false, message: 'Image data is required.' };
  
  var folder;
  try {
    folder = cneRootDriveChildFolder_('Gallery');
  } catch (e) {
    return { success: false, message: 'Google Drive upload error: ' + (e && e.message ? e.message : String(e)) };
  }
  
  var contentType = 'image/jpeg';
  var rawBase64 = base64Data;
  if (base64Data.indexOf(';base64,') !== -1) {
    var parts = base64Data.split(';base64,');
    contentType = parts[0].replace('data:', '').toLowerCase().trim();
    rawBase64 = parts[1];
  }
  
  // Strict MIME Type Validation
  var allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
  if (allowedMimes.indexOf(contentType) === -1) {
    return { success: false, message: 'Invalid file format. Only JPEG, PNG, and WebP images are allowed.' };
  }
  
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    var freshAdminCheck = requireFreshAdminMutation(session);
    if (!freshAdminCheck.success) return freshAdminCheck;
    session = freshAdminCheck.session;
  } catch (e) {
    return { success: false, message: 'Server is busy uploading images. Please try again.' };
  }
  
  try {
    var decoded = Utilities.base64Decode(rawBase64);
    // 5MB maximum upload size check
    if (decoded.length > 5 * 1024 * 1024) {
      return { success: false, message: 'Image exceeds maximum allowed size of 5MB.' };
    }
    
    var ext = (contentType === 'image/png') ? '.png' : ((contentType === 'image/webp') ? '.webp' : '.jpg');
    var blob = Utilities.newBlob(decoded, contentType, 'CNE_' + new Date().getTime() + ext);
    var file = folder.createFile(blob);
    
    // Public view-only permission granted strictly for institutional CNE display in the portal
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    
    var fileId = file.getId();
    var imageUrl = 'https://lh3.googleusercontent.com/d/' + fileId;
    var curYear = new Date().getFullYear();
    var imageId = 'IMG-' + curYear + '-' + Date.now().toString().slice(-4) + ('000' + Math.floor(Math.random() * 1000)).slice(-3);
    
    var sheet = getOrCreateSheet('Gallery');
    
    cneAppendHeaderRows_(sheet,CNE_SHEET_HEADERS['Gallery'],[[
      imageId,
      title,
      description,
      date,
      fileId,
      imageUrl,
      session.employeeId || '',
      new Date().toISOString(),
      'ACTIVE'
    ]]);
    
    logAuditAction('UPLOAD_IMAGE', session.employeeId, 'Uploaded Image: ' + imageId + ' (' + title + ')', 'SUCCESS');
    
    return {
      success: true,
      message: 'Image uploaded successfully to Google Drive.',
      data: { id: imageId, imageUrl: imageUrl, fileId: fileId }
    };
  } catch (err) {
    return { success: false, message: 'Failed to upload photo to Google Drive: ' + err.message };
  } finally {
    lock.releaseLock();
  }
}

function handleUpdateGalleryItem(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  var id = (params.id || '').trim();
  if (!id) return { success: false, message: 'Item ID is required.' };
  
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var freshAdminCheck = requireFreshAdminMutation(session);
    if (!freshAdminCheck.success) return freshAdminCheck;
    session = freshAdminCheck.session;
  } catch (e) {
    return { success: false, message: 'Server is busy. Please try again.' };
  }
  
  try {
    var ss = getSpreadsheet('CNE');
    var sheet = ss.getSheetByName('Gallery');
    if (!sheet) return { success: false, message: 'Gallery sheet not found.' };
    
    var data = cneCanonicalSheetData_(sheet,CNE_SHEET_HEADERS['Gallery']);
    for (var r = 1; r < data.length; r++) {
      if (String(data[r][0]).trim().toLowerCase() === id.toLowerCase()) {
        var changes={};
        if(params.title!==undefined)changes.Title=sanitizeCellInput(params.title);
        if(params.description!==undefined)changes.Description=sanitizeCellInput(params.description);
        if(params.date!==undefined)changes.Date=params.date;
        if(params.isActive!==undefined)changes.Status=params.isActive?'ACTIVE':'INACTIVE';
        cneUpdateHeaderFields_(sheet,r+1,changes);
        
        logAuditAction('UPDATE_GALLERY', session.employeeId, 'Updated Gallery ID: ' + id, 'SUCCESS');
        return { success: true, message: 'Gallery item updated.' };
      }
    }
    return { success: false, message: 'Item not found.' };
  } finally {
    lock.releaseLock();
  }
}

function handleDeleteGalleryItem(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  var id = (params.id || '').trim();
  if (!id) return { success: false, message: 'Item ID is required.' };
  
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var freshAdminCheck = requireFreshAdminMutation(session);
    if (!freshAdminCheck.success) return freshAdminCheck;
    session = freshAdminCheck.session;
  } catch (e) {
    return { success: false, message: 'Server is busy. Please try again.' };
  }
  
  try {
    var ss = getSpreadsheet('CNE');
    var sheet = ss.getSheetByName('Gallery');
    if (!sheet) return { success: false, message: 'Gallery sheet not found.' };
    
    var data = cneCanonicalSheetData_(sheet,CNE_SHEET_HEADERS['Gallery']);
    for (var r = 1; r < data.length; r++) {
      if (String(data[r][0]).trim().toLowerCase() === id.toLowerCase()) {
        cneUpdateHeaderFields_(sheet,r+1,{Status:'INACTIVE'});
        logAuditAction('DELETE_GALLERY', session.employeeId, 'Deactivated Gallery Photo ID: ' + id, 'SUCCESS');
        return { success: true, message: 'Photo deactivated from gallery successfully.' };
      }
    }
    return { success: false, message: 'Gallery item not found.' };
  } finally {
    lock.releaseLock();
  }
}

// @cne-report-insert ward-outcomes
/**
 * 7. Secure Role Management (With Last Administrator Protection)
 */
function handleGetRoles(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  var sheet = getOrCreateSheet('Role');
  // Canonical logical rows are independent of the physical columns in Role.
  var data = cneCanonicalSheetData_(sheet,CNE_SHEET_HEADERS['Role']);
  if (data.length < 2) return { success: true, data: [] };
  var empIdCol=0, nameCol=1, desigCol=2, roleCol=3, areaCol=4;

  var roles = [];
  for (var r = 1; r < data.length; r++) {
    var empId = normalizeEmpId(data[r][empIdCol]);
    if (empId) {
      var rawArea = areaCol !== -1 ? String(data[r][areaCol] || '').trim() : '';
      var assignedAreas = rawArea
        ? rawArea.split(/[,;\n]+/).map(function(s) { return String(s).trim(); }).filter(Boolean)
        : [];
      
      var rawRole = String(data[r][roleCol] || 'EMPLOYEE').toUpperCase().trim();
      var normalizedRole = 'EMPLOYEE';
      if (rawRole === 'ADMIN') {
        normalizedRole = 'ADMIN';
      } else if (rawRole === 'AREA_INCHARGE') {
        normalizedRole = 'AREA_INCHARGE';
      }

      roles.push({
        employeeId: empId,
        name: String(data[r][nameCol] || ''),
        designation: String(data[r][desigCol] || ''),
        role: normalizedRole,
        area: rawArea,
        departmentarea: rawArea,
        department: rawArea,
        assignedAreas: assignedAreas
      });
    }
  }
  
  return { success: true, data: roles };
}

function handleUpdateRole(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  var employeeId = normalizeEmpId(params.employeeId);
  if (!employeeId) return { success: false, message: 'Employee ID is required.' };
  
  var targetRole = String(params.role || 'EMPLOYEE').toUpperCase().trim();
  if (['EMPLOYEE', 'AREA_INCHARGE', 'ADMIN'].indexOf(targetRole) === -1) {
    return { success: false, errorCode: 'INVALID_ROLE', message: 'Select an explicit valid Role.' };
  }

  var rawArea = '';
  if (Array.isArray(params.assignedAreas)) {
    rawArea = params.assignedAreas.map(function(a) { return String(a).trim(); }).filter(Boolean).join(', ');
  } else if (params.area || params.department) {
    rawArea = String(params.area || params.department || '').trim();
  }
  var area = sanitizeCellInput(rawArea);
  
  // Area assignment alone cannot grant AREA_INCHARGE authority. An explicit
  // AREA_INCHARGE role must have at least one assigned clinical area.
  if (targetRole === 'AREA_INCHARGE' && !rawArea.trim()) {
    return { success: false, errorCode: 'AREA_REQUIRED', message: 'Assign at least one area before setting AREA_INCHARGE.' };
  }
  
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var freshAdminCheck = requireFreshAdminMutation(session);
    if (!freshAdminCheck.success) {lock.releaseLock();return freshAdminCheck;}
    session = freshAdminCheck.session;
  } catch (e) {
    return { success: false, message: 'Server is busy. Please try again.' };
  }
  
  try {
    var sheet = getOrCreateSheet('Role');
    var data = sheet.getDataRange().getValues();
    var adminCount = 0;
    var targetRow = -1;
    var currentRole = 'EMPLOYEE';

    // Named, canonical Role columns; missing/duplicate headers fail closed.
    var roleLayout=cneHeaderLayout_(sheet,CNE_SHEET_HEADERS['Role']);
    var empIdCol=roleLayout.positions[0];
    var roleCol=roleLayout.positions[3];
    var areaCol=roleLayout.positions[4];

    for (var r = 1; r < data.length; r++) {
      var rowEmpId = normalizeEmpId(data[r][empIdCol]);
      var rVal = String(data[r][roleCol] || 'EMPLOYEE').toUpperCase().trim();
      if (rVal === 'ADMIN') {
        adminCount++;
      }
      if (rowEmpId === employeeId) {
        targetRow = r + 1;
        currentRole = rVal;
      }
    }
    
    // Prevent accidental removal of the last administrator
    if (currentRole === 'ADMIN' && targetRole !== 'ADMIN' && adminCount <= 1) {
      return {
        success: false,
        message: 'Cannot remove the last administrator account. Please assign another administrator first.'
      };
    }
    
    // Authoritatively enforce active area for newly added Area Incharge assignments
    // Existing historical assignments may remain or be removed without reactivation.
    var prevAreas = [];
    if (targetRow > 0) {
      var rawPrevArea = String(data[targetRow - 1][areaCol] || '');
      prevAreas = rawPrevArea.split(/[,;\n]+/).map(function(s) {
        return String(s || '').trim().toUpperCase();
      }).filter(Boolean);
    }

    var reqAreas = String(area || '').split(/[,;\n]+/).map(function(s) {
      return String(s || '').trim().toUpperCase();
    }).filter(Boolean);

    var newlyAddedAreas = [];
    for (var rqa = 0; rqa < reqAreas.length; rqa++) {
      if (prevAreas.indexOf(reqAreas[rqa]) === -1) {
        newlyAddedAreas.push(reqAreas[rqa]);
      }
    }

    if (newlyAddedAreas.length > 0) {
      var roleAreaStatusMap = getAreaStatusMap_(true);
      for (var naIdx = 0; naIdx < newlyAddedAreas.length; naIdx++) {
        var naNorm = newlyAddedAreas[naIdx];
        if (roleAreaStatusMap[naNorm] !== 'ACTIVE') {
          return {
            success: false,
            errorCode: 'AREA_INACTIVE',
            message: 'The selected ward/area is inactive. Please select an active area.'
          };
        }
      }
    }
    
    var roleColNumber = roleCol + 1;
    var areaColNumber = areaCol + 1;
    if(currentRole!==targetRole || prevAreas.slice().sort().join('|')!==reqAreas.slice().sort().join('|')) cneRevokeLoginSessions_('EMPLOYEE',employeeId,null);

    if (targetRow > 0) {
      sheet.getRange(targetRow, roleColNumber).setValue(targetRole);
      sheet.getRange(targetRow, areaColNumber).setValue(area);
    } else {
      var officer = findOfficerById(employeeId);
      var name = officer ? officer.name : (params.name || '');
      var desig = officer ? officer.designation : (params.designation || '');
      var maxCol = sheet.getLastColumn();
      var newRow = [];
      for (var i = 0; i < maxCol; i++) newRow.push('');
      newRow[empIdCol] = employeeId;
      newRow[roleLayout.positions[1]] = name;
      newRow[roleLayout.positions[2]] = desig;
      newRow[roleCol] = targetRole;
      newRow[areaCol] = area;
      sheet.appendRow(newRow);
    }
    
    invalidateUserRoleCache(employeeId);
    if (params.targetEmployeeId && params.targetEmployeeId !== employeeId) {
      invalidateUserRoleCache(params.targetEmployeeId);
    }
    if (params.empId && params.empId !== employeeId) {
      invalidateUserRoleCache(params.empId);
    }
    logAuditAction('UPDATE_ROLE', session.employeeId, 'Set role for ' + employeeId + ' -> ' + targetRole + (area ? ' (Area: ' + area + ')' : ''), 'SUCCESS');
    return { success: true, message: 'Role assigned successfully.' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Lightweight public/home read caches. These contain display-only data and never
 * replace authoritative mutation-time reads. Cache misses/failures safely fall
 * back to Google Sheets/Drive.
 */
function removeScriptCacheEntry_(baseKey) {
  if (!baseKey) return;
  try {
    var cache = CacheService.getScriptCache();
    var chunkCount = parseInt(cache.get(baseKey + '_chunks'), 10) || 0;
    var keys = [baseKey, baseKey + '_chunks'];
    for (var i = 0; i < chunkCount && i < MAX_SAFE_CHUNKS; i++) {
      keys.push(baseKey + '_p' + i);
    }
    cache.removeAll(keys);
  } catch (e) {}
}

function getPublicHomeCache_(key) {
  try { return getFromScriptCache(key); } catch (e) { return null; }
}

function putPublicHomeCache_(key, data, ttlSeconds) {
  try { putToScriptCache(key, data, ttlSeconds || 300); } catch (e) {}
}

var HOME_CACHE_NEWS = 'cne_public_news_v1';
var HOME_CACHE_QUICK_LINKS = 'cne_public_quicklinks_v1';
var HOME_CACHE_COORDINATOR = 'cne_public_coordinator_v1';
var HOME_CACHE_CHAIR_PHOTO = 'cne_public_chairphoto_v1';

/**
 * 11. News & Events Management (Public Read, Admin Write)
 */
// News flags are canonical required headers. Missing flags must be repaired
// exclusively through Admin Verify Sheets, never a read or edit action.
function newsFlagEnabled_(value) {
  return value === true || value === 1 || String(value || '').trim().toUpperCase() === 'TRUE' || String(value || '').trim() === '1';
}

function handleGetNewsEvents(params) {
  var cachedNews = getPublicHomeCache_(HOME_CACHE_NEWS);
  if (Array.isArray(cachedNews)) return { success: true, data: cachedNews, _cached: true };

  var sheet = getOrCreateSheet('News_Events');
  var data=sheet.getDataRange().getValues();
  var flagMap=getHeaderMap(sheet);
  var fields=CNE_SHEET_HEADERS['News_Events'].slice(0,9);
  var basic=cneHeaderLayout_(sheet,fields);
  var projected=[fields].concat(data.slice(1).map(function(row){return basic.positions.map(function(k){return row[k];});}));
  var list = [];

  // Newest published records first (rows append chronologically).
  for (var r = projected.length - 1; r >= 1; r--) {
    var id = String(projected[r][0] || '').trim();
    var status = String(projected[r][6] || 'ACTIVE').toUpperCase().trim();
    if (!id || status === 'INACTIVE') continue;
    
    list.push({
      id: id,
      title: String(projected[r][1] || ''),
      category: String(projected[r][2] || 'Circular'),
      date: formatDateValue(projected[r][3]),
      summary: String(projected[r][4] || ''),
      content: String(projected[r][5] || ''),
      isImportant: flagMap.isimportant!==undefined && newsFlagEnabled_(data[r][flagMap.isimportant]),
      blinkAttention: flagMap.blinkattention!==undefined && newsFlagEnabled_(data[r][flagMap.blinkattention]),
      createdAt: formatDateValue(projected[r][7])
    });
  }
  
  // Fallback institutional default news if sheet has no custom rows
  if (list.length === 0) {
    list = [
      {
        id: 'NEWS-INIT-01',
        title: 'Mandatory Continuing Nursing Education (CNE) Guidelines 2026',
        category: 'Circular',
        date: getIndiaTodayString(),
        summary: 'All Nursing Officers are directed to complete minimum 30 verified CNE training hours for annual APAR compliance.',
        content: 'As per the directives of the Nursing Services Committee and AIIMS Rishikesh Academic Cell, all registered Nursing Officers must participate in accredited CNE programs.',
        createdAt: getIndiaTodayString()
      }
    ];
  }
  
  putPublicHomeCache_(HOME_CACHE_NEWS, list, 900);
  return { success: true, data: list };
}

function handleAddNewsEvent(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  var title = sanitizeCellInput(params.title);
  var summary = sanitizeCellInput(params.summary);
  var content = sanitizeCellInput(params.content || params.summary);
  var category = sanitizeCellInput(params.category || 'Circular');
  var date = (params.date || getIndiaTodayString()).trim();
  
  if (!title || !summary) {
    return { success: false, message: 'Title and Summary are required.' };
  }
  
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var freshAdminCheck = requireFreshAdminMutation(session);
    if (!freshAdminCheck.success) return freshAdminCheck;
    session = freshAdminCheck.session;
  } catch (e) {
    return { success: false, message: 'Server is busy. Please try again.' };
  }
  
  try {
    var sheet = getOrCreateSheet('News_Events');
    cneRequireMutationHeaders_(sheet,'News_Events');

    var curYear = new Date().getFullYear();
    var eventId = 'NEWS-' + curYear + '-' + Date.now().toString().slice(-4) + ('000' + Math.floor(Math.random() * 1000)).slice(-3);
    
    cneAppendHeaderRows_(sheet,CNE_SHEET_HEADERS['News_Events'],[[
      eventId,title,category,date,summary,content,'ACTIVE',new Date().toISOString(),session.employeeId||'',
      newsFlagEnabled_(params.isImportant)?'TRUE':'FALSE',newsFlagEnabled_(params.blinkAttention)?'TRUE':'FALSE'
    ]]);
    
    removeScriptCacheEntry_(HOME_CACHE_NEWS);
    logAuditAction('ADD_NEWS', session.employeeId, 'Published News: ' + eventId + ' (' + title + ')', 'SUCCESS');
    return { success: true, message: 'News and Event published successfully.', data: { id: eventId } };
  } finally {
    lock.releaseLock();
  }
}

function handleUpdateNewsEvent(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  var id = (params.id || '').trim();
  if (!id) return { success: false, message: 'Event ID is required.' };
  
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var freshAdminCheck = requireFreshAdminMutation(session);
    if (!freshAdminCheck.success) return freshAdminCheck;
    session = freshAdminCheck.session;
  } catch (e) {
    return { success: false, message: 'Server is busy. Please try again.' };
  }
  
  try {
    var ss = getSpreadsheet('CNE');
    var sheet = ss.getSheetByName('News_Events');
    if (!sheet) return { success: false, message: 'News and Events sheet not found.' };
    cneRequireMutationHeaders_(sheet,'News_Events');

    var data = cneCanonicalSheetData_(sheet,CNE_SHEET_HEADERS['News_Events']);
    for (var r = 1; r < data.length; r++) {
      if (String(data[r][0]).trim().toLowerCase() === id.toLowerCase()) {
        var changes={};
        if(params.title!==undefined)changes.Title=sanitizeCellInput(params.title);
        if(params.category!==undefined)changes.Category=sanitizeCellInput(params.category);
        if(params.date!==undefined)changes.Date=params.date;
        if(params.summary!==undefined)changes.Summary=sanitizeCellInput(params.summary);
        if(params.content!==undefined)changes.Full_Content=sanitizeCellInput(params.content);
        if(params.status!==undefined)changes.Status=params.status;
        if(params.isImportant!==undefined)changes.Is_Important=newsFlagEnabled_(params.isImportant)?'TRUE':'FALSE';
        if(params.blinkAttention!==undefined)changes.Blink_Attention=newsFlagEnabled_(params.blinkAttention)?'TRUE':'FALSE';
        cneUpdateHeaderFields_(sheet,r+1,changes);

        removeScriptCacheEntry_(HOME_CACHE_NEWS);
        logAuditAction('UPDATE_NEWS', session.employeeId, 'Updated News ID: ' + id, 'SUCCESS');
        return { success: true, message: 'News event updated successfully.' };
      }
    }
    return { success: false, message: 'News item not found.' };
  } finally {
    lock.releaseLock();
  }
}

function handleDeleteNewsEvent(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  var id = (params.id || '').trim();
  if (!id) return { success: false, message: 'Event ID is required.' };
  
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var freshAdminCheck = requireFreshAdminMutation(session);
    if (!freshAdminCheck.success) return freshAdminCheck;
    session = freshAdminCheck.session;
  } catch (e) {
    return { success: false, message: 'Server is busy. Please try again.' };
  }
  
  try {
    var ss = getSpreadsheet('CNE');
    var sheet = ss.getSheetByName('News_Events');
    if (!sheet) return { success: false, message: 'News and Events sheet not found.' };
    cneRequireMutationHeaders_(sheet,'News_Events');
    
    var data = cneCanonicalSheetData_(sheet,CNE_SHEET_HEADERS['News_Events'].slice(0,9));
    for (var r = 1; r < data.length; r++) {
      if (String(data[r][0]).trim().toLowerCase() === id.toLowerCase()) {
        cneUpdateHeaderFields_(sheet,r+1,{Status:'INACTIVE'});
        removeScriptCacheEntry_(HOME_CACHE_NEWS);
        logAuditAction('DELETE_NEWS', session.employeeId, 'Deactivated News ID: ' + id, 'SUCCESS');
        return { success: true, message: 'News event deactivated successfully.' };
      }
    }
    return { success: false, message: 'News item not found.' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 12a. Chairperson Photo (Public Read-Only)
 *
 * Name, designation and message remain static in the frontend. Only the photo
 * is configurable via the CHAIRPERSON_PHOTO Script Property.
 *
 * Supported values:
 * - Google Drive / googleusercontent URL containing /d/<fileId>
 * - Google Drive URL containing ?id=<fileId>
 * - Raw Google Drive file ID
 * - Other publicly fetchable HTTPS image URL
 *
 * The response uses a data URL so the Cloudflare frontend does not depend on
 * direct Google Drive hotlinking behavior.
 */
function extractChairpersonPhotoDriveId(value) {
  var text = String(value || '').trim();
  if (!text) return '';

  var directId = text.match(/^[A-Za-z0-9_-]{20,}$/);
  if (directId) return directId[0];

  var slashMatch = text.match(/\/d\/([A-Za-z0-9_-]{20,})/);
  if (slashMatch && slashMatch[1]) return slashMatch[1];

  var queryMatch = text.match(/[?&]id=([A-Za-z0-9_-]{20,})/);
  if (queryMatch && queryMatch[1]) return queryMatch[1];

  return '';
}

function handleGetChairpersonPhoto() {
  var cachedPhoto = getPublicHomeCache_(HOME_CACHE_CHAIR_PHOTO);
  if (cachedPhoto && typeof cachedPhoto.photoUrl === 'string') {
    return { success: true, data: cachedPhoto, _cached: true };
  }

  var configured = String(
    PropertiesService.getScriptProperties().getProperty('CHAIRPERSON_PHOTO') || ''
  ).trim();

  if (!configured) {
    return { success: true, data: { photoUrl: '' } };
  }

  try {
    var blob = null;
    var driveFileId = extractChairpersonPhotoDriveId(configured);

    if (driveFileId) {
      var file = DriveApp.getFileById(driveFileId);
      blob = file.getBlob();
    } else if (/^https:\/\//i.test(configured)) {
      var response = UrlFetchApp.fetch(configured, {
        muteHttpExceptions: true,
        followRedirects: true
      });
      var statusCode = response.getResponseCode();
      if (statusCode < 200 || statusCode >= 300) {
        return {
          success: false,
          errorCode: 'CHAIRPERSON_PHOTO_FETCH_FAILED',
          message: 'Chairperson photo could not be loaded from the configured URL.'
        };
      }
      blob = response.getBlob();
    } else {
      return {
        success: false,
        errorCode: 'CHAIRPERSON_PHOTO_INVALID',
        message: 'CHAIRPERSON_PHOTO must contain a Google Drive file ID or HTTPS image URL.'
      };
    }

    var contentType = String(blob.getContentType() || '').toLowerCase();
    if (contentType.indexOf('image/') !== 0) {
      return {
        success: false,
        errorCode: 'CHAIRPERSON_PHOTO_INVALID_TYPE',
        message: 'The configured Chairperson photo is not a valid image file.'
      };
    }

    var bytes = blob.getBytes();
    // Keep the public homepage response lightweight and predictable.
    if (bytes.length > 2 * 1024 * 1024) {
      return {
        success: false,
        errorCode: 'CHAIRPERSON_PHOTO_TOO_LARGE',
        message: 'Chairperson photo must be 2 MB or smaller.'
      };
    }

    var dataUrl = 'data:' + contentType + ';base64,' + Utilities.base64Encode(bytes);
    var photoData = { photoUrl: dataUrl };
    // putToScriptCache safely skips oversized payloads, so large photos still work
    // without risking CacheService quota errors.
    putPublicHomeCache_(HOME_CACHE_CHAIR_PHOTO, photoData, 300);
    return { success: true, data: photoData };
  } catch (e) {
    console.warn('Chairperson photo load error: ' + e.message);
    return {
      success: false,
      errorCode: 'CHAIRPERSON_PHOTO_UNAVAILABLE',
      message: 'Chairperson photo is currently unavailable.'
    };
  }
}

/**
 * 13. Institutional Quick Links (Public Read, Admin Write)
 * Stored in the CNE spreadsheet tab: "Quick_Links".
 * Existing rows remain authoritative. A new/empty sheet is populated with
 * built-in defaults, without relying on legacy Script Properties.
 */
function getDefaultQuickLinks_() {
  return [
    {
      id: 'ql-cne-schedule',
      title: 'Upcoming CNE Schedule',
      description: 'Browse open classes, curriculum topics, venue allocations, and secure your registration.',
      iconName: 'Sparkles',
      target: 'cne-schedule',
      badge: 'Open for Enrollment',
      actionType: 'navigate'
    },
    {
      id: 'ql-calendar',
      title: 'CNE Interactive Calendar',
      description: 'View monthly training schedules, ward-level rotations, and upcoming skill sessions.',
      iconName: 'Calendar',
      target: 'calendar',
      badge: 'Monthly View',
      actionType: 'navigate'
    },
    {
      id: 'ql-guidelines',
      title: 'CNE Guidelines & Policy',
      description: 'Institutional policy document outlining attendance requirements, credits, and speaker recognition.',
      iconName: 'ShieldCheck',
      target: 'guidelines',
      badge: 'Official Norms',
      actionType: 'modal',
      modalContent: {
        title: 'AIIMS Rishikesh CNE Guidelines & Attendance Norms',
        body: [
          '1. Minimum Attendance: All Nursing Officers (N.O) and Senior Nursing Officers (S.N.O) should aim to complete at least 20 documented CNE hours per academic year.',
          '2. Punctuality & Verification: Attendance is digitally signed and logged through the Area Incharge and verified against Officers data.',
          '3. Faculty / Resource Person Recognition: Serving as an approved resource person or instructor carries double CNE credits and is recognized as institutional academic leadership.',
          '4. Certificate of Completion: Certificates and annual summary records can be downloaded directly from the portal once logged in with verified credentials.',
          '5. Leave & Excusal: Prior written notification to the CNE Coordinator is required if unable to attend a class for which registration was confirmed.'
        ]
      }
    },
    {
      id: 'ql-main-portal',
      title: 'AIIMS Rishikesh Main Portal',
      description: 'Official institutional hospital & academic portal',
      iconName: 'Building',
      target: 'https://aiimsrishikesh.edu.in',
      badge: 'Portal',
      actionType: 'external',
      url: 'https://aiimsrishikesh.edu.in'
    },
    {
      id: 'ql-inc',
      title: 'Indian Nursing Council (INC)',
      description: 'National statutory body for nurses and nurse education',
      iconName: 'Award',
      target: 'https://indiannursingcouncil.org',
      badge: 'Council',
      actionType: 'external',
      url: 'https://indiannursingcouncil.org'
    }
  ];
}

function writeQuickLinkRow_(sheet, link, sortOrder, updatedBy) {
  var modal = link && link.modalContent ? link.modalContent : null;
  var modalBody = modal && Array.isArray(modal.body) ? modal.body.join('\n') : '';
  cneAppendHeaderRows_(sheet,CNE_SHEET_HEADERS['Quick_Links'],[[
    sanitizeCellInput(link.id || ('ql-' + Date.now())),
    sanitizeCellInput(link.title || ''),
    sanitizeCellInput(link.description || ''),
    sanitizeCellInput(link.iconName || 'Link'),
    sanitizeCellInput(link.target || link.url || ''),
    sanitizeCellInput(link.badge || ''),
    sanitizeCellInput(link.actionType || 'navigate'),
    sanitizeCellInput(link.url || ''),
    sanitizeCellInput(modal && modal.title ? modal.title : ''),
    sanitizeCellInput(modalBody),
    'ACTIVE',
    Number(sortOrder) || 0,
    new Date().toISOString(),
    sanitizeCellInput(updatedBy || 'SYSTEM')
  ]]);
}

function ensureQuickLinksSheetSeeded_() {
  var ss = getSpreadsheet('CNE');
  var existing = ss.getSheetByName('Quick_Links');
  var sheet = getOrCreateSheet('Quick_Links');

  // An existing sheet with any data rows is already authoritative, including
  // rows marked INACTIVE after Admin deletions. Never re-seed it automatically.
  if (existing && sheet.getLastRow() > 1) return sheet;

  if (sheet.getLastRow() <= 1) {
    var seedLinks = getDefaultQuickLinks_();
    for (var i = 0; i < seedLinks.length; i++) {
      writeQuickLinkRow_(sheet, seedLinks[i], i + 1, 'SYSTEM_DEFAULT');
    }
  }
  return sheet;
}

function readQuickLinksFromSheet_(sourceSheet) {
  var sheet = sourceSheet || ensureQuickLinksSheetSeeded_();
  var data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];
  var map = getHeaderMap(sheet);
  var links = [];

  for (var r = 1; r < data.length; r++) {
    var row = data[r];
    var id = String(row[map['id']] || '').trim();
    var status = String(row[map['status']] || 'ACTIVE').toUpperCase().trim();
    if (!id || status !== 'ACTIVE') continue;

    var actionType = String(row[map['actiontype']] || 'navigate').trim();
    var modalTitle = String(row[map['modaltitle']] || '').trim();
    var modalBodyRaw = String(row[map['modalbody']] || '').trim();
    var item = {
      id: id,
      title: String(row[map['title']] || ''),
      description: String(row[map['description']] || ''),
      iconName: String(row[map['iconname']] || 'Link'),
      target: String(row[map['target']] || ''),
      badge: String(row[map['badge']] || ''),
      actionType: actionType,
      url: String(row[map['url']] || '')
    };
    if (modalTitle || modalBodyRaw) {
      item.modalContent = {
        title: modalTitle,
        body: modalBodyRaw ? modalBodyRaw.split(/\r?\n/).map(function(v) { return v.trim(); }).filter(Boolean) : []
      };
    }
    links.push({ item: item, sortOrder: Number(row[map['sortorder']]) || (r + 1) });
  }

  links.sort(function(a, b) { return a.sortOrder - b.sortOrder; });
  return links.map(function(entry) { return entry.item; });
}

function handleGetQuickLinks(params) {
  var cachedLinks = getPublicHomeCache_(HOME_CACHE_QUICK_LINKS);
  if (Array.isArray(cachedLinks)) return { success: true, data: cachedLinks, _cached: true };

  var ss = getSpreadsheet('CNE');
  var sheet = ss.getSheetByName('Quick_Links');

  // Only first-use seeding needs serialization. Normal public reads are lock-free.
  if (!sheet || sheet.getLastRow() <= 1) {
    var initLock = LockService.getScriptLock();
    if (!initLock.tryLock(3000)) {
      sheet = ss.getSheetByName('Quick_Links');
      if (!sheet || sheet.getLastRow() <= 1) {
        return { success: true, data: getDefaultQuickLinks_(), message: 'Loaded default Quick Links while initialization is completing.' };
      }
    } else {
      try {
        sheet = ensureQuickLinksSheetSeeded_();
      } finally {
        initLock.releaseLock();
      }
    }
  }

  var links = readQuickLinksFromSheet_(sheet);
  putPublicHomeCache_(HOME_CACHE_QUICK_LINKS, links, 900);
  return { success: true, data: links };
}

function handleAddQuickLink(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  var title = sanitizeCellInput(params.title || '');
  if (!title) return { success: false, message: 'Link title is required.' };

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var freshAdminCheck = requireFreshAdminMutation(session);
    if (!freshAdminCheck.success) return freshAdminCheck;
    session = freshAdminCheck.session;
  } catch (e) {
    return { success: false, message: 'Server is busy. Please try again.' };
  }

  try {
    var sheet = ensureQuickLinksSheetSeeded_();
    // Every admin write validates all canonical headers before changing cells.
    cneRequireMutationHeaders_(sheet,'Quick_Links');
    var map = getHeaderMap(sheet);
    var data = sheet.getDataRange().getValues();
    var maxSort = 0;
    for (var r = 1; r < data.length; r++) {
      maxSort = Math.max(maxSort, Number(data[r][map['sortorder']]) || 0);
    }

    var newId = 'ql-' + Date.now();
    var newLink = {
      id: newId,
      title: title,
      description: sanitizeCellInput(params.description || ''),
      iconName: sanitizeCellInput(params.iconName || 'Link'),
      target: sanitizeCellInput(params.target || params.url || ''),
      badge: sanitizeCellInput(params.badge || ''),
      actionType: params.actionType || (params.target && params.target.startsWith('http') ? 'external' : 'navigate'),
      url: sanitizeCellInput(params.url || (params.target && params.target.startsWith('http') ? params.target : ''))
    };
    writeQuickLinkRow_(sheet, newLink, maxSort + 1, session.employeeId);

    removeScriptCacheEntry_(HOME_CACHE_QUICK_LINKS);
    logAuditAction('ADD_QUICK_LINK', session.employeeId, 'Added Quick Link: ' + title, 'SUCCESS');
    return { success: true, message: 'Quick Link added successfully.', data: { id: newId } };
  } finally {
    lock.releaseLock();
  }
}

function handleUpdateQuickLink(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  var id = (params.id || '').trim();
  if (!id) return { success: false, message: 'Link ID is required.' };

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var freshAdminCheck = requireFreshAdminMutation(session);
    if (!freshAdminCheck.success) return freshAdminCheck;
    session = freshAdminCheck.session;
  } catch (e) {
    return { success: false, message: 'Server is busy. Please try again.' };
  }

  try {
    var sheet = ensureQuickLinksSheetSeeded_();
    // Every admin write validates all canonical headers before changing cells.
    cneRequireMutationHeaders_(sheet,'Quick_Links');
    var map = getHeaderMap(sheet);
    var data = sheet.getDataRange().getValues();
    var foundRow = -1;
    for (var r = 1; r < data.length; r++) {
      if (String(data[r][map['id']] || '').trim() === id) {
        foundRow = r + 1;
        break;
      }
    }
    if (foundRow < 0) return { success: false, message: 'Quick link not found.' };

    var changes={Updated_At:new Date().toISOString(),Updated_By:session.employeeId};
    var editable={title:'Title',description:'Description',iconName:'Icon_Name',
      target:'Target',badge:'Badge',actionType:'Action_Type',url:'URL'};
    Object.keys(editable).forEach(function(paramName){
      if(params[paramName]!==undefined) changes[editable[paramName]]=sanitizeCellInput(params[paramName]);
    });
    // One header-directed row update: no skipped required field or partial changes.
    cneUpdateHeaderFields_(sheet,foundRow,changes);

    removeScriptCacheEntry_(HOME_CACHE_QUICK_LINKS);
    logAuditAction('UPDATE_QUICK_LINK', session.employeeId, 'Updated Quick Link ID: ' + id, 'SUCCESS');
    return { success: true, message: 'Quick link updated successfully.' };
  } finally {
    lock.releaseLock();
  }
}

function handleDeleteQuickLink(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  var id = (params.id || '').trim();
  if (!id) return { success: false, message: 'Link ID is required.' };

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var freshAdminCheck = requireFreshAdminMutation(session);
    if (!freshAdminCheck.success) return freshAdminCheck;
    session = freshAdminCheck.session;
  } catch (e) {
    return { success: false, message: 'Server is busy. Please try again.' };
  }

  try {
    var sheet = ensureQuickLinksSheetSeeded_();
    // Every admin write validates all canonical headers before changing cells.
    cneRequireMutationHeaders_(sheet,'Quick_Links');
    var map = getHeaderMap(sheet);
    var data = sheet.getDataRange().getValues();
    for (var r = 1; r < data.length; r++) {
      if (String(data[r][map['id']] || '').trim() === id) {
        cneUpdateHeaderFields_(sheet,r+1,{Status:'INACTIVE',
          Updated_At:new Date().toISOString(),Updated_By:session.employeeId});
        removeScriptCacheEntry_(HOME_CACHE_QUICK_LINKS);
        logAuditAction('DELETE_QUICK_LINK', session.employeeId, 'Deactivated Quick Link ID: ' + id, 'SUCCESS');
        return { success: true, message: 'Quick link removed successfully.' };
      }
    }
    return { success: false, message: 'Quick link not found.' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 13a. Coordinator Desk (Public Read, Admin Write)
 * Stored in the CNE spreadsheet tab: "Portal_Content".
 * Existing Coordinator rows remain authoritative. Missing Coordinator rows
 * are seeded with built-in defaults, without relying on Script Properties.
 */
function ensureCoordinatorContentSeeded_() {
  var sheet = getOrCreateSheet('Portal_Content');

  var map = getHeaderMap(sheet);
  var data = sheet.getDataRange().getValues();
  var hasCoordinatorRows = false;
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][map['section']] || '').toUpperCase().trim() === 'COORDINATOR') {
      hasCoordinatorRows = true;
      break;
    }
  }
  if (hasCoordinatorRows) return sheet;

  // If the sheet already existed with unrelated content, adding only missing
  // Coordinator keys is safe and non-destructive.
  var email = 'training.nur@aiimsrishikesh.edu.in';
  var names = ['Ms. Ramya T', 'Ms. Suman Choudhary'];
  cneAppendHeaderRows_(sheet,CNE_SHEET_HEADERS['Portal_Content'],[
    ['COORDINATOR','NAMES',names.join('\n'),new Date().toISOString(),'SYSTEM_DEFAULT'],
    ['COORDINATOR','EMAIL',sanitizeCellInput(email),new Date().toISOString(),'SYSTEM_DEFAULT']
  ]);
  return sheet;
}

function getPortalContentValue_(sheet, section, key) {
  var map = getHeaderMap(sheet);
  var data = sheet.getDataRange().getValues();
  section = String(section || '').toUpperCase().trim();
  key = String(key || '').toUpperCase().trim();
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][map['section']] || '').toUpperCase().trim() === section &&
        String(data[r][map['key']] || '').toUpperCase().trim() === key) {
      return String(data[r][map['value']] || '');
    }
  }
  return '';
}

function upsertPortalContentValue_(sheet, section, key, value, updatedBy) {
  var map = getHeaderMap(sheet);
  var data = sheet.getDataRange().getValues();
  section = String(section || '').toUpperCase().trim();
  key = String(key || '').toUpperCase().trim();
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][map['section']] || '').toUpperCase().trim() === section &&
        String(data[r][map['key']] || '').toUpperCase().trim() === key) {
      cneUpdateHeaderFields_(sheet,r+1,{Value:value,Updated_At:new Date().toISOString(),Updated_By:updatedBy||'SYSTEM'});
      return;
    }
  }
  cneAppendHeaderRows_(sheet,CNE_SHEET_HEADERS['Portal_Content'],[[section,key,value,new Date().toISOString(),updatedBy||'SYSTEM']]);
}

function handleGetCoordinatorDesk(params) {
  var cachedCoordinator = getPublicHomeCache_(HOME_CACHE_COORDINATOR);
  if (cachedCoordinator && typeof cachedCoordinator === 'object') {
    return { success: true, data: cachedCoordinator, _cached: true };
  }

  var ss = getSpreadsheet('CNE');
  var sheet = ss.getSheetByName('Portal_Content');

  if (!sheet || !hasCoordinatorContentRows_(sheet)) {
    var initLock = LockService.getScriptLock();
    if (!initLock.tryLock(3000)) {
      sheet = ss.getSheetByName('Portal_Content');
      if (!sheet || !hasCoordinatorContentRows_(sheet)) {
        return { success: false, errorCode: 'SERVER_BUSY', message: 'Coordinator content is being initialized. Please try again.' };
      }
    } else {
      try {
        sheet = ensureCoordinatorContentSeeded_();
      } finally {
        initLock.releaseLock();
      }
    }
  }

  var coordinatorResponse = buildCoordinatorDeskResponse_(sheet);
  if (coordinatorResponse && coordinatorResponse.success) {
    putPublicHomeCache_(HOME_CACHE_COORDINATOR, coordinatorResponse.data, 900);
  }
  return coordinatorResponse;
}

// Versioned, structured desk content in existing Portal Content rows; no additional sheet required.
var DEFAULT_CNE_COORDINATOR_PEOPLE_ = [{"name": "Mr. Jino Jacob", "designation": "Deputy Nursing Superintendent"}, {"name": "Mr. Arun Ravi", "designation": "Deputy Nursing Superintendent"}];
var DEFAULT_CNE_MEMBERS_ = [{"name": "Ms. Vandana", "designation": "Deputy Nursing Superintendent"}, {"name": "Mr. Hemanthkumar K", "designation": "Assistant Nursing Superintendent"}, {"name": "Mr. Chandu Raj B", "designation": "Assistant Nursing Superintendent"}, {"name": "Mr. Girraj Saini", "designation": "Assistant Nursing Superintendent"}, {"name": "Ms. Priyanka Patiyal", "designation": "Senior Nursing Officer"}, {"name": "Mr. Alwin T. Varghese", "designation": "Senior Nursing Officer"}, {"name": "Mr. Robi Kuldeep", "designation": "Senior Nursing Officer"}, {"name": "Mr. Pankaj Punjot", "designation": "Nursing Officer"}, {"name": "Ms. Deepika Kandpal", "designation": "Nursing Officer"}, {"name": "Ms. Anjani Dobhal", "designation": "Nursing Officer"}, {"name": "Ms. Suman Choudhary", "designation": "Nursing Officer"}, {"name": "Ms. Ramya T", "designation": "Nursing Officer"}];

function parseDeskPeople_(raw, defaults) {
  if (!raw) return defaults.map(function(p) { return { name: p.name, designation: p.designation }; });
  try {
    var value = JSON.parse(raw);
    if (!Array.isArray(value)) throw new Error('Invalid roster');
    return value.filter(function(p) { return p && typeof p.name === 'string' && typeof p.designation === 'string' && p.name.trim() && p.designation.trim(); })
      .map(function(p) { return { name: p.name.trim(), designation: p.designation.trim() }; });
  } catch (e) {
    return defaults.map(function(p) { return { name: p.name, designation: p.designation }; });
  }
}

function cleanDeskPeopleForSave_(people, maximum) {
  if (!Array.isArray(people) || people.length > maximum) return null;
  var result = [];
  var seen = {};
  for (var i = 0; i < people.length; i++) {
    var person = people[i];
    if (!person || typeof person.name !== 'string' || typeof person.designation !== 'string') return null;
    var name = person.name.trim();
    var designation = person.designation.trim();
    if (!name || !designation || name.length > 120 || designation.length > 150) return null;
    var key = name.toLowerCase();
    if (seen[key]) return null;
    seen[key] = true;
    result.push({ name: String(sanitizeCellInput(name)), designation: String(sanitizeCellInput(designation)) });
  }
  return result;
}

function buildCoordinatorDeskResponse_(sheet) {
  var coordinatorPeople = parseDeskPeople_(getPortalContentValue_(sheet, 'COORDINATOR', 'COORDINATORS_V2'), DEFAULT_CNE_COORDINATOR_PEOPLE_);
  var members = parseDeskPeople_(getPortalContentValue_(sheet, 'COORDINATOR', 'MEMBERS_V2'), DEFAULT_CNE_MEMBERS_);
  var email = getPortalContentValue_(sheet, 'COORDINATOR', 'EMAIL') || 'training.nur@aiimsrishikesh.edu.in';
  return {
    success: true,
    data: {
      coordinators: coordinatorPeople.map(function(p) { return p.name; }),
      coordinatorPeople: coordinatorPeople,
      members: members,
      email: email
    }
  };
}

function handleUpdateCoordinatorDesk(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  // Validate all roster fields before acquiring the mutation lock.
  var coordinatorPeople = params.coordinatorPeople !== undefined ? cleanDeskPeopleForSave_(params.coordinatorPeople, 20) : undefined;
  var members = params.members !== undefined ? cleanDeskPeopleForSave_(params.members, 100) : undefined;
  if ((coordinatorPeople !== undefined && (!coordinatorPeople || coordinatorPeople.length === 0)) ||
      (members !== undefined && !members)) {
    return { success: false, errorCode: 'INVALID_DESK_ROSTER', message: 'Provide valid, unique names and designations for the CNE Desk.' };
  }
  if (params.email !== undefined && (typeof params.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(params.email.trim()))) {
    return { success: false, errorCode: 'INVALID_EMAIL', message: 'Provide a valid coordinator email address.' };
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var freshAdminCheck = requireFreshAdminMutation(session);
    if (!freshAdminCheck.success) return freshAdminCheck;
    session = freshAdminCheck.session;
  } catch (e) {
    return { success: false, message: 'Server is busy. Please try again.' };
  }

  try {
    var sheet = ensureCoordinatorContentSeeded_();
    if (params.email !== undefined) {
      upsertPortalContentValue_(sheet, 'COORDINATOR', 'EMAIL', sanitizeCellInput(params.email), session.employeeId);
    }
    if (coordinatorPeople !== undefined) {
      upsertPortalContentValue_(sheet, 'COORDINATOR', 'COORDINATORS_V2', JSON.stringify(coordinatorPeople), session.employeeId);
    }
    if (members !== undefined) {
      upsertPortalContentValue_(sheet, 'COORDINATOR', 'MEMBERS_V2', JSON.stringify(members), session.employeeId);
    }
    // Preserve old NAMES / NOTE rows for backwards compatibility; the updated UI does not display the note.

    removeScriptCacheEntry_(HOME_CACHE_COORDINATOR);
    logAuditAction('UPDATE_COORDINATOR_DESK', session.employeeId, 'Updated Coordinator Desk info', 'SUCCESS');
    var response = buildCoordinatorDeskResponse_(sheet);
    if (response && response.success) putPublicHomeCache_(HOME_CACHE_COORDINATOR, response.data, 900);
    return response;
  } finally {
    lock.releaseLock();
  }
}

/**
 * 13b. Institutional & User CNE Program Impact
 * Retrieves live impact metrics calculated from the 'CNE_Schedule' sheet.
 * - Unauthenticated (session is null): Returns institutional/global metrics across all completed classes.
 * - Authenticated (session exists): Returns personalized impact metrics for the authenticated user (RP or participant).
 * Uses server-side session identity exclusively; does not accept unverified client-supplied employee IDs.
 */
function handleGetProgramImpact(params, session, scheduleSnapshot) {
  var isUserLoggedIn = Boolean(session && session.employeeId);
  var loggedInId = isUserLoggedIn ? normalizeEmpId(session.employeeId) : null;
  var impactCacheKey = (isUserLoggedIn ? ('cne_impact_user_' + loggedInId) : 'cne_impact_public') + '_' + cneReportCacheGeneration_();
  var forceFreshImpact = Boolean(params && params.forceFresh);
  if (!forceFreshImpact) {
    var cachedImpact = getFromScriptCache(impactCacheKey);
    if (cachedImpact && typeof cachedImpact === 'object') {
      return { success: true, data: cachedImpact, _cached: true };
    }
  }

  var zip56Stage=Date.now();
  var snapshot = scheduleSnapshot || getCNEScheduleSnapshot_();
  logPerf("Program Impact [schedule snapshot]",zip56Stage);zip56Stage=Date.now();
  var dataSheet = snapshot.sheet;
  
  if (!dataSheet) {
    return {
      success: true,
      data: {
        totalCompletedClasses: 0,
        cneDuration: '0 Hrs',
        uniqueStaffTrained: 0,
        scope: isUserLoggedIn ? 'user' : 'institutional'
      }
    };
  }
  
  var data = snapshot.data || [];
  if (data.length <= 1) {
    return {
      success: true,
      data: {
        totalCompletedClasses: 0,
        cneDuration: '0 Hrs',
        uniqueStaffTrained: 0,
        scope: isUserLoggedIn ? 'user' : 'institutional'
      }
    };
  }
  
  var colMap = snapshot.colMap || buildHeaderMapFromRow_(data[0] || []);
  var idCol = colMap['cneid'];
  if (idCol === undefined) throw new Error('CNE Schedule is missing required CNE ID header. Run Verify Sheets.');
  var durCol = cneRequireMappedColumn_(colMap,'Duration','CNE_Schedule');
  var rpCol = colMap['internalresourcepersonids'];
  var statusCol = cneRequireMappedColumn_(colMap,'Status','CNE_Schedule');
  if ([rpCol].some(function(v) { return v === undefined; })) {
    throw new Error('CNE_Schedule is missing a required participant header. Run Verify Sheets.');
  }

  var displayValues = snapshot.displayValues || [];
  var completedClasses = 0;
  var totalDurationSeconds = 0;
  var uniqueStaffMap = {};
  var userTrainedOthersMap = {};
  var anonymousStaffCount = 0;
  var anonymousStaffTrainedByRp = 0;
  // One register read per report, not one Google Sheets call per CNE.
  var impactPeople = {};
  var impactRows = getScheduleParticipantRows_();
  logPerf("Program Impact [participant projection]",zip56Stage);zip56Stage=Date.now();
  if (impactRows.length) {
    impactRows.forEach(function(pr) {
      if (!cneParticipantHasConfirmedAttendance_(pr)) return;
      var cne = String(pr[1]||'').trim().toUpperCase();if(!cne)return;
      if(!impactPeople[cne])impactPeople[cne]={staff:[],external:[],seen:{}};
      var item=impactPeople[cne],emp=normalizeEmpId(pr[2]);
      var key=String(pr[4]||'')==='EXTERNAL'?('E:'+(emp||String(pr[3]||'').toLowerCase())):('I:'+emp);
      if(item.seen[key])return;item.seen[key]=true;
      if(String(pr[4]||'')==='EXTERNAL')item.external.push(String(pr[3]||''));
      else if(emp)item.staff.push(emp);
    });
  }

  
  for (var r = 1; r < data.length; r++) {
    var row = data[r];
    var dataId = String(row[idCol] || '').trim();
    if (!dataId) continue;

    // In unified CNE Schedule, only count Completed sessions for program impact
    if (statusCol !== -1) {
      var rowStatus = normalizeCNEStatus(row[statusCol]);
      if (rowStatus !== 'Completed') continue;
    }
    
    var displayDur = (displayValues && displayValues[r]) ? displayValues[r][durCol] : '';
    var duration = formatDurationValue(row[durCol], displayDur);
    var durSec = parseDurationToSeconds(duration) || 0;
    var rpEmpId = normalizeEmpId(row[rpCol]);
    var roster=impactPeople[dataId.toUpperCase()]||{staff:[],external:[]};
    var staffArray=roster.staff;
    var staffCount=roster.staff.length+roster.external.length;

    if (!isUserLoggedIn) {
      // INSTITUTIONAL: All valid completed classes in CNE Schedule
      completedClasses++;
      totalDurationSeconds += durSec;
      if (staffArray.length > 0) {
        for (var s = 0; s < staffArray.length; s++) {
          uniqueStaffMap[staffArray[s]] = true;
        }
      } else if (staffCount > 0) {
        anonymousStaffCount += staffCount;
      }
    } else {
      // USER-SPECIFIC: Only records associated with authenticated user
      var isResourcePerson = (rpEmpId === loggedInId);
      var isParticipant = (staffArray.indexOf(loggedInId) !== -1);
      
      if (isResourcePerson || isParticipant) {
        completedClasses++;
        totalDurationSeconds += durSec;
        if (isResourcePerson) {
          if (staffArray.length > 0) {
            for (var sp = 0; sp < staffArray.length; sp++) {
              if (staffArray[sp] !== loggedInId) {
                userTrainedOthersMap[staffArray[sp]] = true;
              }
            }
          } else if (staffCount > 0) {
            anonymousStaffTrainedByRp += staffCount;
          }
        }
      }
    }
  }
  
  var totalStaff = 0;
  if (!isUserLoggedIn) {
    var uniqueCount = Object.keys(uniqueStaffMap).length;
    totalStaff = uniqueCount > 0 ? uniqueCount : anonymousStaffCount;
  } else {
    // For logged-in Resource Person, Officers Trained = unique participants trained by RP (excluding themselves)
    var trainedOthers = Object.keys(userTrainedOthersMap).length;
    if (trainedOthers === 0 && anonymousStaffTrainedByRp > 0) {
      trainedOthers = anonymousStaffTrainedByRp;
    }
    totalStaff = trainedOthers;
  }
  
  var impactData = {
    totalCompletedClasses: completedClasses,
    cneDuration: formatDurationAsHoursPlus(totalDurationSeconds),
    uniqueStaffTrained: totalStaff,
    scope: isUserLoggedIn ? 'user' : 'institutional'
  };
  // Impact metrics are display-only. A short cache removes repeated full CNE Schedule
  // scans during navigation while limiting any staleness to a small window.
  putToScriptCache(impactCacheKey, impactData, 30);
  return { success: true, data: impactData };
}

/**
 * Optimized homepage bootstrap. One client request replaces multiple Apps Script
 * executions while preserving session-aware personal impact metrics. Public CNE
 * schedule data is deliberately fetched without a session to avoid exposing
 * management-only identifiers in the homepage payload.
 */

/** Read-only diagnostics. Called only from the admin page; no scheduled scanning. */
/** ZIP39 monitoring: read-only bounded historical scan; no full audit text leaves server. */
function cneAi39Number_(v){return typeof v==='number'&&isFinite(v)&&v>=0?v:null;}
function cneAi39ModelId_(v){return typeof v==='string'&&/^gemini-[a-z0-9][a-z0-9._-]{0,99}$/i.test(v);}
function cneAi39Range_(p,now){
  var today=new Date(now+19800000).toISOString().slice(0,10),end=String(p.endDate||today),start=String(p.startDate||'');
  function parse(v){if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return NaN;var n=Date.parse(v+'T00:00:00Z');return isFinite(n)&&new Date(n).toISOString().slice(0,10)===v?n-19800000:NaN;}
  if(!start){var days=Number(p.days||30);if([7,30,90].indexOf(days)<0)return null;start=new Date(parse(today)+19800000-(days-1)*86400000).toISOString().slice(0,10);end=today;}
  var a=parse(start),b=parse(end)+86400000;if(!isFinite(a)||!isFinite(b)||b<=a||b-a>366*86400000||end>today)return null;
  return {from:a,to:b,startDate:start,endDate:end};
}
function cneAi39Summarize_(rows,range,now){
  var attempts=Object.create(null),workflows=Object.create(null),archiveEvents=Object.create(null),legacy=[],bad=0;
  function validId(x){return typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);}
  rows.forEach(function(row){var action=String(row.action||''),detail=String(row.details||''),ts=Date.parse(row.timestamp);if(action==='AI_REJECTED_ARCHIVE'){try{var ar=JSON.parse(detail);if(ar&&validId(ar.attemptId)&&validId(ar.runId)&&isFinite(ts)&&ts>=range.from&&ts<range.to&&['ARCHIVED','ALREADY_ARCHIVED','NO_QUESTIONS','NOT_CAPTURED','ARCHIVE_SCHEMA_MISMATCH','ARCHIVE_WRITE_FAILED'].indexOf(ar.status)>=0)archiveEvents[ar.attemptId]=ar.status;}catch(ignore){}return;}if(!action.trim()&&detail.indexOf('AI39 ')===0){try{var legacy63=JSON.parse(detail.slice(5));if(legacy63&&legacy63.v===2&&validId(legacy63.runId)){if(legacy63.kind==='workflow')action='AI_TOPIC_WORKFLOW_V2';else if(legacy63.kind==='attempt'&&validId(legacy63.attemptId))action='AI_QUESTION_GEMINI_ATTEMPT';}}catch(ignore){}}if(!/^AI_(?:QUESTION_GEMINI_|TOPIC_WORKFLOW_V2|TOPIC_GENERATION_SUCCESS)/.test(action))return;
    if(detail.indexOf('AI39 ')===0){var x;try{x=JSON.parse(detail.slice(5));}catch(e){bad++;return;}
      if(!x||x.v!==2||!validId(x.runId)||!isFinite(x.at)){bad++;return;}
      if(x.kind==='attempt'&&validId(x.attemptId)&&cneAi39ModelId_(x.model)&&['TOPIC_GENERATION','TOPIC_VERIFICATION','COMPATIBILITY_TEST'].indexOf(x.stage)>=0&&['STARTED','SUCCESS','FAILED'].indexOf(x.outcome)>=0){var prev=attempts[x.attemptId];if(!prev||prev.outcome==='STARTED'&&x.outcome!=='STARTED')attempts[x.attemptId]=x;}
      else if(x.kind==='workflow'&&['STARTED','SAVED','FAILED','UNCERTAIN','RESUMED','PAUSED'].indexOf(x.outcome)>=0){var w=workflows[x.runId]||{};if(x.outcome==='STARTED')w.start=x.at;else if(x.outcome==='RESUMED'){w.resumed=(w.resumed||0)+1;w.avoided=Math.max(w.avoided||0,Number(x.avoidedCalls||0));if(w.terminal&&w.terminal.outcome==='PAUSED'&&w.terminal.at<=x.at)delete w.terminal;}else if(!w.terminal||w.terminal.at<=x.at)w.terminal=x;workflows[x.runId]=w;}else bad++;return;
    }
    if(!isFinite(ts)||ts<range.from||ts>=range.to)return;
    var m=/stage (TOPIC_GENERATION|TOPIC_VERIFICATION|MATERIAL_REVIEW|[A-Z_]+): model=(gemini-[a-z0-9._-]+)(?:,|$)/i.exec(detail);if(!m)return;
    var outcome=action==='AI_QUESTION_GEMINI_ATTEMPT'?'STARTED':action==='AI_QUESTION_GEMINI_SUCCESS'?'SUCCESS':action==='AI_QUESTION_GEMINI_ATTEMPT_RESULT'||action==='AI_QUESTION_GEMINI_ATTEMPT_FAILED'&&/durationMs=\d+/.test(detail)?'FAILED':'';if(!outcome)return;
    var dur=/durationMs=(\d+)/.exec(detail),http=/HTTP (\d+)/.exec(detail);legacy.push({at:ts,model:m[2],stage:m[1],outcome:outcome,durationMs:dur?Number(dur[1]):null,httpStatus:http?Number(http[1]):outcome==='SUCCESS'?200:0});
  });
  function metric(){return {attempts:0,success:0,failed:0,pending:0,interrupted:0,providerSuccess:0,providerFailed:0,clinicalRejected:0,educationalRejected:0,modelSuccess:0,modelFailed:0,healthWriteMisses:0,successMs:0,failedMs:0,successTimes:[],failedTimes:[],inputTokens:0,outputTokens:0,thinkingTokens:0,totalTokens:0,tokenSamples:0,thinkingSamples:0,errors:{},stages:{},lastSuccess:0};}
  function add(m,x){m.attempts++;if(x.outcome==='STARTED'){m[now-x.at>600000?'interrupted':'pending']++;return;}var ok=x.outcome==='SUCCESS',d=cneAi39Number_(x.providerMs);m[ok?'success':'failed']++;if(x.providerOk)m.providerSuccess++;else m.providerFailed++;if(x.validation==='CLINICAL_REJECT')m.clinicalRejected++;if(x.validation==='EDUCATIONAL_REJECT')m.educationalRejected++;if(ok)m.modelSuccess++;else if(['CLINICAL_REJECT','EDUCATIONAL_REJECT'].indexOf(x.validation)<0&&x.failureScope!=='PROJECT'&&!x.quotaKind&&x.reason!=='AI_GENERATION_DEADLINE')m.modelFailed++;if(x.healthRecorded===false)m.healthWriteMisses++;if(d!==null){m[ok?'successMs':'failedMs']+=d;m[ok?'successTimes':'failedTimes'].push(d);}if(ok)m.lastSuccess=Math.max(m.lastSuccess,x.at);else{var err=String(x.httpStatus||0)+' / '+String(x.reason||'UNKNOWN').slice(0,80)+(x.failureScope==='PROJECT'?' (project/request scope)':'');m.errors[err]=(m.errors[err]||0)+1;}if(x.tokens&&[x.tokens.input,x.tokens.output,x.tokens.total].some(function(v){return cneAi39Number_(v)!==null;})){m.tokenSamples++;if(cneAi39Number_(x.tokens.thinking)!==null)m.thinkingSamples++;['input','output','thinking','total'].forEach(function(k){m[k+'Tokens']+=cneAi39Number_(x.tokens[k])||0;});}}
  function finish(m){var a=m.successTimes.sort(function(a,b){return a-b;}),b=m.failedTimes,completed=m.success+m.failed,n=a.length;m.successRate=completed?100*m.success/completed:null;m.modelReliability=m.modelSuccess+m.modelFailed?100*m.modelSuccess/(m.modelSuccess+m.modelFailed):null;m.failureRate=completed?100*m.failed/completed:null;m.avgMs=n?m.successMs/n:null;m.avgFailedMs=b.length?m.failedMs/b.length:null;m.medianMs=n?(a[Math.floor((n-1)/2)]+a[Math.floor(n/2)])/2:null;m.p95Ms=n>=20?a[Math.ceil(n*.95)-1]:null;m.timingSamples=n;delete m.successTimes;delete m.failedTimes;return m;}
  var reviewFindings=[],stageTimings={},attemptTimings={},archiveOutcomes={},versions={},by=Object.create(null),weeks=Object.create(null),total=metric(),tests=metric(),stages={},runStages=Object.create(null);
  Object.keys(attempts).forEach(function(k){var x=attempts[k];if(x.at<range.from||x.at>=range.to)return;if(x.stage==='COMPATIBILITY_TEST'){add(tests,x);return;}if(x.archiveStatus)archiveOutcomes[x.archiveStatus]=(archiveOutcomes[x.archiveStatus]||0)+1;if(x.timing&&x.outcome!=='STARTED'){Object.keys(x.timing).forEach(function(k){if(['reserveMs','beforeProviderMs','quotaFinishMs','healthMs','postProviderMs'].indexOf(k)<0||cneAi39Number_(x.timing[k])===null)return;var name=x.stage+' / '+k,t=attemptTimings[name]||(attemptTimings[name]={samples:0,totalMs:0});t.samples++;t.totalMs+=x.timing[k];});}var version=['V2.0','V2.2','V2.3','V2.3R','V2.4','V2.4R','V2.5','V2.5R','V2.6','V2.6R','V2.7','V2.7R'].indexOf(x.promptVersion)>=0?x.promptVersion:'V1.0';add(versions[version]||(versions[version]=metric()),x);if(Array.isArray(x.reviewIssues)&&(x.validation==='CLINICAL_REJECT'||x.validation==='EDUCATIONAL_REJECT'||x.validation==='PASS'||x.validation==='PARTIAL_ACCEPT'||x.validation==='INVALID')){x.reviewIssues.slice(0,10).forEach(function(f){if(f&&['NONE','MINOR','MAJOR','CRITICAL','UNKNOWN'].indexOf(f.severity)>=0)reviewFindings.push({at:x.at,model:x.model,slot:Number(f.slot)||0,severity:f.severity,code:String(f.code||'').slice(0,80),detail:String(f.detail||'').slice(0,300)});});}var m=by[x.model]||(by[x.model]=metric());add(m,x);add(total,x);add(m.stages[x.stage]||(m.stages[x.stage]=metric()),x);add(stages[x.stage]||(stages[x.stage]=metric()),x);
    var day=Math.floor((x.at+19800000)/86400000),week=day-((day+3)%7),label=new Date(week*86400000).toISOString().slice(0,10);add(weeks[label]||(weeks[label]=metric()),x);var key=x.runId+':'+x.stage;runStages[key]=(runStages[key]||0)+1;});
  Object.keys(archiveEvents).forEach(function(k){var status=archiveEvents[k];archiveOutcomes[status]=(archiveOutcomes[status]||0)+1;});
  var wf={started:0,saved:0,failed:0,uncertain:0,paused:0,pending:0,interrupted:0,missingStart:0,resumed:0,avoidedCalls:0,fallbackStages:Object.keys(runStages).filter(function(k){return runStages[k]>1;}).length};
  Object.keys(workflows).forEach(function(k){var w=workflows[k],t=w.start||(w.terminal&&w.terminal.at);if(t<range.from||t>=range.to)return;if(w.start)wf.started++;else wf.missingStart++;if(w.resumed){wf.resumed++;wf.avoidedCalls+=w.avoided||0;}if(w.terminal){wf[w.terminal.outcome.toLowerCase()]++;if(w.terminal.stageTiming)Object.keys(w.terminal.stageTiming).forEach(function(k){var ms=w.terminal.stageTiming[k];if(['PREPARE','GENERATE','VERIFY','SAVE'].indexOf(k)<0||cneAi39Number_(ms)===null)return;var label=w.terminal.outcome+' / '+k,t=stageTimings[label]||(stageTimings[label]={samples:0,totalMs:0});t.samples++;t.totalMs+=ms;});if(w.terminal.outcome==='SAVED'){[['Save detail',w.terminal.saveTiming],['Boundary gap (incl. resume)',w.terminal.transitionTiming]].forEach(function(pair){Object.keys(pair[1]||{}).forEach(function(k){var ms=pair[1][k];if(cneAi39Number_(ms)===null)return;if(pair[0]==='Save detail'?!/^AI save \[(input and lock wait|live validation|quota retrieval|question preparation and write|persisted verification|quota commit|audit and review)\]$/.test(k):['GENERATE','VERIFY','SAVE'].indexOf(k)<0)return;var label=pair[0]+' / '+k,t=stageTimings[label]||(stageTimings[label]={samples:0,totalMs:0});t.samples++;t.totalMs+=ms;});});}}else wf[now-t>600000?'interrupted':'pending']++;});
  // ZIP59: first recorded verification attempt per started workflow, not per API request.
  var firstVerify=Object.create(null),firstGen=Object.create(null);
  Object.keys(attempts).forEach(function(k){var x=attempts[k],w=workflows[x.runId];if(!w||!w.start||w.start<range.from||w.start>=range.to||x.at<w.start||x.at>=range.to)return;
    if(x.stage==='TOPIC_VERIFICATION'){var v=firstVerify[x.runId];if(!v||x.at<v.at)firstVerify[x.runId]=x;}
    if(x.stage==='TOPIC_GENERATION'&&x.outcome==='SUCCESS'){var g=firstGen[x.runId];if(!g||x.at<g.at)firstGen[x.runId]=x;}
  });
  var quality={started:0,withoutVerification:0,unknownFirst:0,total:{assessed:0,accepted:0,clinical:0,educational:0,unassessed:0},groups:[]},qualityGroups=Object.create(null);
  function qualityAdd(m,x){if(x.outcome==='SUCCESS'&&x.validation==='PARTIAL_ACCEPT'){m.assessed++;m.partial=(m.partial||0)+1;}else if(x.outcome==='SUCCESS'&&x.validation==='PASS'){m.assessed++;m.accepted++;}else if(x.validation==='CLINICAL_REJECT'||x.validation==='EDUCATIONAL_REJECT'){m.assessed++;m[x.validation==='CLINICAL_REJECT'?'clinical':'educational']++;}else m.unassessed++;}
  function qualityGroup(kind,label,x){var key=JSON.stringify([kind,label]),m=qualityGroups[key]||(qualityGroups[key]={kind:kind,label:label,assessed:0,accepted:0,clinical:0,educational:0,unassessed:0});qualityAdd(m,x);}
  Object.keys(workflows).forEach(function(k){var w=workflows[k];if(!w.start||w.start<range.from||w.start>=range.to)return;quality.started++;var x=firstVerify[k];if(!x){quality.withoutVerification++;return;}if(x.attempt!==1){quality.unknownFirst++;return;}
    qualityAdd(quality.total,x);qualityGroup('Prompt',String(x.promptVersion||'Unknown').slice(0,30),x);qualityGroup('Verifier',x.model,x);qualityGroup('Topic',typeof x.topic==='string'&&x.topic.trim()?x.topic.slice(0,500):'Unknown (older audit)',x);if(firstGen[k])qualityGroup('Model pair',firstGen[k].model+' → '+x.model,x);
  });
  var qAll=Object.keys(qualityGroups).map(function(k){return qualityGroups[k];}).sort(function(a,b){return ['Prompt','Verifier','Model pair','Topic'].indexOf(a.kind)-['Prompt','Verifier','Model pair','Topic'].indexOf(b.kind)||(b.assessed+b.unassessed)-(a.assessed+a.unassessed)||a.label.localeCompare(b.label);});quality.groups=qAll.slice(0,200);quality.groupsTruncated=qAll.length>quality.groups.length;
  var legacyBy=Object.create(null);legacy.forEach(function(x){var key=x.model+'|'+x.stage,m=legacyBy[key]||(legacyBy[key]={model:x.model,stage:x.stage,started:0,success:0,failed:0,successMs:0,failedMs:0,successTimed:0,failedTimed:0});if(x.outcome==='STARTED')m.started++;else{var k=x.outcome==='SUCCESS'?'success':'failed';m[k]++;if(x.durationMs!==null){m[k+'Ms']+=x.durationMs;m[k+'Timed']++;}}});
  Object.keys(by).forEach(function(k){Object.keys(by[k].stages).forEach(function(s){finish(by[k].stages[s]);});finish(by[k]);});Object.keys(stages).forEach(function(k){finish(stages[k]);});
  Object.keys(versions).forEach(function(k){finish(versions[k]);});return {quality:quality,versions:versions,stageTimings:stageTimings,attemptTimings:attemptTimings,archiveOutcomes:archiveOutcomes,reviewFindings:reviewFindings.sort(function(a,b){return b.at-a.at;}).slice(0,100),total:finish(total),tests:finish(tests),models:Object.keys(by).sort().map(function(k){return Object.assign({model:k},by[k]);}),stages:stages,weeks:Object.keys(weeks).sort().map(function(k){return Object.assign({week:k},finish(weeks[k]));}),workflows:wf,legacy:Object.keys(legacyBy).sort().map(function(k){return legacyBy[k];}),invalidEvents:bad};
}
/** ZIP40: latest synthetic test result, scoped to the active credential. Existing successful-test markers remain authoritative for the ZIP39 activation guard. */
function cneAi40TestStore_(props,scope){var t;try{t=JSON.parse(props.getProperty('GEMINI_MODEL_TESTS_V3')||'null');}catch(ignore){}if(!t||t.scope!==scope)return {scope:scope,models:{},latest:{}};if(!t.models||typeof t.models!=='object'||Array.isArray(t.models))t.models={};if(!t.latest||typeof t.latest!=='object'||Array.isArray(t.latest))t.latest={};return t;}
function cneAi40LatestTests_(props,models){var t=cneAi40TestStore_(props,cneAi39Scope_(props)),out={};models.forEach(function(m){var x=t.latest[m];if(x&&['PASS','FAIL','UNCONFIRMED'].indexOf(x.state)>=0&&Number.isFinite(x.at)){out[m]={state:x.state,at:x.at,httpStatus:Number(x.httpStatus)||0,durationMs:typeof x.durationMs==='number'&&Number.isFinite(x.durationMs)?x.durationMs:null,reason:String(x.reason||'').slice(0,80),recorded:true};}else if(Number.isFinite(t.models[m])&&t.models[m]>0){out[m]={state:'PASS',at:t.models[m],durationMs:null,reason:'Earlier successful compatibility test; duration not recorded',recorded:true};}});return out;}
function cneAi40RecordTest_(props,model,scope,detail,attemptId){var lock=LockService.getScriptLock();try{lock.waitLock(2000);}catch(e){return false;}try{if(cneAi39Scope_(props)!==scope)return false;var configured=cneAi39Configured_(props).models;if(configured.indexOf(model)<0)return false;var t=cneAi40TestStore_(props,scope);[t.models,t.latest].forEach(function(map){Object.keys(map).forEach(function(m){if(configured.indexOf(m)<0)delete map[m];});});var prior=t.latest[model];if(prior&&(prior.at>detail.at||prior.at===detail.at&&prior.attemptId!==attemptId&&detail.state!=='UNCONFIRMED'))return false;if(detail.state==='PASS')t.models[model]=detail.at;t.latest[model]=Object.assign({},detail,{attemptId:attemptId});props.setProperty('GEMINI_MODEL_TESTS_V3',JSON.stringify(t));return true;}catch(e){return false;}finally{lock.releaseLock();}}

function handleAi39Admin_(action,params,session){
  var denied=requireAdmin(session);if(denied)return denied;params=params||{};var rawProps=PropertiesService.getScriptProperties(),role=params.credentialRole==='GENERATION'?'GENERATION':'VERIFICATION',stage=role==='GENERATION'?'TOPIC_GENERATION':'TOPIC_VERIFICATION',props=cneAi58StageProps_(rawProps,stage),key=String(props.getProperty('GEMINI_API_KEY')||'').trim(),cfg=cneAi39Order_(props,null,undefined,stage),model=String(params.model||'');
  function err(code,msg){return {success:false,errorCode:code,message:msg};}
  if(action==='saveAiModelConfiguration'){var order=cneAi58CommonModels_();if(!Array.isArray(params.slots)||params.slots.some(function(x){return !x||order.indexOf(x.model)<0;}))return err('INVALID_MODEL','Only the six approved models may be configured.');params=Object.assign({},params,{mode:'MANUAL',slots:params.slots.map(function(x){var rank=order.indexOf(x.model)+1;return Object.assign({},x,{generationPriority:rank,verificationPriority:rank});})});return cneAi39SaveConfig_(props,params,session);}
  function config(){var settings=cneAi39ConfigV3_(props);if(!key)cfg.eligible=[];return {credentialRole:role,generationKeyConfigured:!!String(rawProps.getProperty('GEMINI_GENERATION_API_KEY')||'').trim(),verificationKeyConfigured:!!String(rawProps.getProperty('GEMINI_VERIFICATION_API_KEY')||'').trim(),distinctKeys:cneAi58KeysReady_(rawProps),latestTests:cneAi40LatestTests_(props,cfg.configured),mode:settings?settings.mode:'AUTO',revision:settings?settings.revision:0,quota:cneAi39Slots_(props).map(function(s){return cneAi39QuotaView_(props,s,Date.now());}),nextReset:cneAi39QuotaReset_(Date.now()),configured:cfg.configured,eligible:cfg.eligible,generationEligible:role==='GENERATION'?cfg.eligible:[],verificationEligible:role==='VERIFICATION'?cfg.eligible:[],invalid:cfg.invalid,keyConfigured:!!key,health:cfg.configured.map(function(m){var h=cfg.health.models[m]||{};return {model:m,lastSuccess:Number(h.lastSuccess||0),lastFailure:Number(h.lastFailure||0),failures:Number(h.failures||0),lastError:String(h.lastError||'').slice(0,80),cooldownUntil:Number(h.cooldownUntil||0)};})};}
  if(action==='getAiModelPerformance'){
    var now=Date.now(),range=cneAi39Range_(params,now);if(!range)return err('INVALID_RANGE','Choose a valid date range of up to 366 days.');
    try{var sheet=getSpreadsheet('CNE').getSheetByName('Audit_Log');if(!sheet)return err('AUDIT_UNAVAILABLE','Audit_Log is missing.');var map=getHeaderMap(sheet),ix=['Timestamp','Action','Details'].map(function(k){return cneRequireMappedColumn_(map,k,'Audit_Log');}),last=sheet.getLastRow(),count=Math.max(0,Math.min(25000,last-1)),first=last-count+1,rows=[],left=Math.min.apply(null,ix),width=Math.max.apply(null,ix)-left+1;
      for(var r=first;r<=last&&count;r+=1000){var chunk=sheet.getRange(r,left+1,Math.min(1000,last-r+1),width).getValues();chunk.forEach(function(v){rows.push({timestamp:v[ix[0]-left],action:v[ix[1]-left],details:v[ix[2]-left]});});}
      var data=cneAi39Summarize_(rows,range,now);return {success:true,data:Object.assign(data,{configuration:config(),startDate:range.startDate,endDate:range.endDate,retrievedAt:new Date(now).toISOString(),scannedRows:count,truncated:last-1>count})};
    }catch(e){return err('AUDIT_UNAVAILABLE','Could not retrieve audit statistics. Check Audit_Log headers and try again.');}
  }
  if(action==='listAiAvailableModels'){
    if(!key)return err('AI_CONFIGURATION_ERROR','Gemini API key is not configured.');
    try{var found=[],page='',pages=0;do{var url='https://generativelanguage.googleapis.com/v1beta/models?pageSize=100'+(page?'&pageToken='+encodeURIComponent(page):'');var res=UrlFetchApp.fetch(url,{method:'get',headers:{'x-goog-api-key':key},muteHttpExceptions:true});var code=res.getResponseCode();if(code!==200)return err(cneAiGeminiFailureType_(code,''),'Model discovery failed (HTTP '+code+').');var body=JSON.parse(res.getContentText());(body.models||[]).forEach(function(m){var id=String(m.name||'').replace(/^models\//,'');if(cneAi39TextModel_(id)&&Array.isArray(m.supportedGenerationMethods)&&m.supportedGenerationMethods.indexOf('generateContent')>=0&&found.indexOf(id)<0)found.push(id);});page=String(body.nextPageToken||'');pages++;}while(page&&pages<5);return {success:true,data:{models:found.sort(),truncated:!!page}};}catch(e){return err('AI_DISCOVERY_FAILED','Could not retrieve model availability.');}
  }
  if(cfg.configured.indexOf(model)<0)return err('INVALID_MODEL','Select a currently configured model.');
  var fresh=requireFreshAdminMutation(session);if(!fresh.success)return fresh;
  if(action==='resetAiModelHealth'||action==='clearAiExpiredCooldown'){
    if(params.confirmation!==model)return err('CONFIRMATION_REQUIRED','Confirm the selected model.');
    if(action==='clearAiExpiredCooldown'&&Number((cfg.health.models[model]||{}).cooldownUntil||0)>Date.now())return err('COOLDOWN_ACTIVE','Active cooldown cannot be cleared using this action.');
    var done=cneAi39ChangeHealth_(props,function(h){if(action==='resetAiModelHealth')delete h.models[model];else if(h.models[model]&&Number(h.models[model].cooldownUntil||0)<=Date.now())h.models[model].cooldownUntil=0;});
    if(!done)return err('AI_HEALTH_BUSY','Health change not confirmed. Refresh before retrying.');
    logAuditAction('AI_MODEL_HEALTH_ADMIN',session.employeeId,action+' '+model,'SUCCESS');return {success:true,data:{model:model}};
  }
  if(action==='testAiConfiguredModel'){
    if(!key)return err('AI_CONFIGURATION_ERROR','Gemini API key is not configured.');if(params.confirmation!==model)return err('CONFIRMATION_REQUIRED','Confirm the selected model and possible usage charges.');
    if(Number((cfg.health.models[model]||{}).cooldownUntil||0)>Date.now())return err('COOLDOWN_ACTIVE','Wait for the active model cooldown before testing.');var testPrompt='Return JSON with ok=true, no other content.',reservation=cneAi39ReserveRequest_(props,model,testPrompt,cneAi39Scope_({getProperty:function(){return key;}}),true);if(!reservation.ok)return err('AI_QUOTA_LIMITED','Local quota or model configuration prevents this test.');
    var at=Date.now(),meta={v:2,kind:'attempt',runId:cneAi39Id_(),attemptId:cneAi39Id_(),model:model,stage:'COMPATIBILITY_TEST',credentialRole:role,attempt:1,maxAttempts:1,at:at};
    cneAi40RecordTest_(props,model,reservation.scope,{state:'UNCONFIRMED',at:at,httpStatus:0,durationMs:null,reason:'Test started; final outcome not yet confirmed'},meta.attemptId);
    cneAi39Audit_('AI_QUESTION_GEMINI_ATTEMPT',session,Object.assign({},meta,{outcome:'STARTED'}),'INFO');
    var result=cneAiGeminiStructured_('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent?key='+encodeURIComponent(key),'Return JSON with ok=true, no other content.',{type:'OBJECT',properties:{ok:{type:'BOOLEAN'}},required:['ok']},1,{stage:'COMPATIBILITY_TEST',deadlineMs:at+90000,deferAudit:true});
    cneAi39FinishRequest_(props,model,reservation,result);
    var pass=!!(result.success&&result.data&&result.data.ok===true);
    var detail={state:pass?'PASS':'FAIL',at:at,httpStatus:result.httpStatus||0,durationMs:result.providerMs==null?null:result.providerMs,reason:pass?'':String(result.errorCode||'AI_INVALID_RESPONSE').slice(0,80)};
    var recorded=cneAi40RecordTest_(props,model,reservation.scope,detail,meta.attemptId);
    cneAi39Audit_(pass?'AI_QUESTION_GEMINI_SUCCESS':'AI_QUESTION_GEMINI_ATTEMPT_FAILED',session,Object.assign({},meta,{outcome:pass?'SUCCESS':'FAILED',providerOk:!!result.success,validation:result.success?(pass?'PASS':'INVALID'):'NOT_RUN',httpStatus:detail.httpStatus,reason:detail.reason,providerMs:detail.durationMs,durationMs:Date.now()-at,tokens:result.tokens||null}),pass?'SUCCESS':'WARNING');
    return {success:true,data:{model:model,passed:pass,httpStatus:detail.httpStatus,reason:detail.reason,durationMs:detail.durationMs,at:at,recorded:recorded}};
  }
  return err('INVALID_ACTION','Unknown AI administration action.');
}

// Version 1.0 Stage 4: manual, read-only integrity checks. No routine request invokes this helper.
function cneExtendedDiagnostics4_(ss,check) {
  var limit=25000, cache=Object.create(null);
  function cols(sheet,names){
    var sh=ss.getSheetByName(sheet);if(!sh)throw Error('Missing tab');
    var n=sh.getLastRow()-1;if(n>limit)throw Error('Scan limit');
    var meta=cache[sheet]||(cache[sheet]={map:buildHeaderMapFromRow_(cneHeaderLayout_(sh,CNE_SHEET_HEADERS[sheet]).headerRow),values:Object.create(null)});
    names.forEach(function(name){if(!Object.prototype.hasOwnProperty.call(meta.values,name)){var idx=cneRequireMappedColumn_(meta.map,name,sheet);meta.values[name]=n>0?sh.getRange(2,idx+1,n,1).getValues().map(function(r){return r[0];}):[];}});
    return names.length?meta.values[names[0]].map(function(_,i){return names.map(function(name){return meta.values[name][i];});}):[];
  }
  function text(v){return String(v==null?'':v).trim();}
  function key(v){return text(v).toUpperCase();}
  function set(rows){var x=Object.create(null);rows.forEach(function(r){if(key(r[0]))x[key(r[0])]=true;});return x;}
  function parents(){var a=set(cols('CNE_Schedule',['CNE_ID'])),b=set(cols('Deleted_Archive',['CNE_ID']));return Object.assign(Object.create(null),a,b);}
  function run(name,fn){try{var issues=fn(), ids=issues.filter(Boolean).slice(0,20);check(name,issues.length?'WARNING':'OK',issues.length+' finding(s)'+(ids.length?'; IDs / rows: '+ids.join(', '):'')+(issues.length>20?' (first 20 shown)':'')+'. Review only; no records changed.');}catch(e){check(name,'NOT_CHECKED','Missing or invalid data/header, or '+limit.toLocaleString()+'-row scan limit. No changes made.');}}
  run('Duplicate confirmed participant identity',function(){var seen=Object.create(null),out=[];cols('CNE_Participants',['CNE_ID','Participant_ID','Employee_ID','Participant_Name','Participant_Type','Attendance_Status','Attendance_Source']).forEach(function(r){if(key(r[5])!=='ATTENDED'||['MANUAL','QR','POST_TEST','RETROSPECTIVE'].indexOf(key(r[6]))<0)return;var id=cneParticipantIdentity_(r[4],r[2],r[3]);if(!key(r[0])||!id||id==='N:')return;var k=JSON.stringify([key(r[0]),id]);if(seen[k])out.push(text(r[1])||key(r[0]));seen[k]=true;});return out;});
  run('Orphan post-test questions',function(){var p=parents();return cols('Post_Test_Questions',['CNE_ID','Question_ID']).filter(function(r){return !p[key(r[0])];}).map(function(r){return text(r[1])||'(missing question ID)';});});
  run('Orphan QR tokens',function(){var p=parents();return cols('QR_Tokens',['CNE_ID']).map(function(r,i){return p[key(r[0])]?null:'row '+(i+2)+' / '+(text(r[0])||'missing CNE');}).filter(Boolean);});
  run('Missing or invalid completed post-test scores',function(){return cols('CNE_Participants',['Participant_ID','Post_Test_Status','Post_Test_Score','Post_Test_Total','Post_Test_Percentage']).filter(function(r){if(key(r[1])!=='COMPLETED')return false;var row=[];row[11]=r[2];row[12]=r[3];row[13]=r[4];return cneValidPostTestPercentage1_(row)===null;}).map(function(r){return text(r[0])||'(missing participant ID)';});});
  run('Completed CNE without confirmed attendance',function(){var attended=Object.create(null);cols('CNE_Participants',['CNE_ID','Attendance_Status','Attendance_Source']).forEach(function(r){if(key(r[1])==='ATTENDED'&&['MANUAL','QR','POST_TEST','RETROSPECTIVE'].indexOf(key(r[2]))>=0)attended[key(r[0])]=true;});return cols('CNE_Schedule',['CNE_ID','Status']).filter(function(r){return key(r[1])==='COMPLETED'&&!attended[key(r[0])];}).map(function(r){return text(r[0])||'(missing CNE ID)';});});
  run('Completed CNE with active QR',function(){var completed=set(cols('CNE_Schedule',['CNE_ID','Status']).filter(function(r){return key(r[1])==='COMPLETED';}));return cols('QR_Tokens',['CNE_ID','Status']).filter(function(r){return completed[key(r[0])]&&(!key(r[1])||key(r[1])==='ACTIVE');}).map(function(r){return text(r[0]);});});
  run('Invalid active post-test answer keys',function(){return cols('Post_Test_Questions',['Question_ID','Correct_Option','Option_A','Option_B','Option_C','Option_D','Status','Option_E','Option_F','Response_Format']).filter(function(r){if(['INACTIVE','REPLACED','INCOMPLETE'].indexOf(key(r[6]))>=0)return false;return !cnePostValid111_(r[9],{A:r[2],B:r[3],C:r[4],D:r[5],E:r[7],F:r[8]},r[1]);}).map(function(r){return text(r[0])||'(missing question ID)';});});
  run('Incomplete single-CNE creation receipts',function(){return cols('CNE_Schedule',['CNE_ID','Ward_Level_Submission_ID','Ward_Level_Submission_Count']).filter(function(r){return key(r[1]).indexOf('CREATE:')===0&&text(r[2])!=='1';}).map(function(r){return text(r[0]);});});
  run('Audit_Log action consistency',function(){var sh=ss.getSheetByName('Audit_Log');if(!sh)throw Error('Missing audit');cneHeaderLayout_(sh,CNE_SHEET_HEADERS.Audit_Log);return cols('Audit_Log',['Action','Details']).map(function(r,i){return !text(r[0])&&/^AI39\s/.test(text(r[1]))?'row '+(i+2):null;}).filter(Boolean);});
  run('Duplicate question feedback IDs',function(){var seen=Object.create(null),out=[];cols('Question_Feedback',['Feedback_ID']).forEach(function(r,i){var k=key(r[0]);if(!k||seen[k])out.push(k||'row '+(i+2));if(k)seen[k]=true;});return out;});
  run('External identity conflicts (review)',function(){var names=Object.create(null),out=[];cols('CNE_Participants',['Participant_ID','Employee_ID','Participant_Name','Participant_Type','CNE_ID']).forEach(function(r){if(key(r[3])!=='EXTERNAL')return;var id=key(r[1]),name=cneExternalName1_(r[2]);if(!id||!name){out.push(text(r[0])||text(r[4]));return;}if(names[id]&&names[id]!==name)out.push(text(r[0])||text(r[4]));names[id]=name;});return out;});
  run('Incomplete attendance correction history',function(){return cols('Attendance_Corrections',['Correction_ID','CNE_ID','Participant_ID','Action','Reason','Corrected_By','Commit_State']).filter(function(r){return !text(r[0])||!text(r[1])||!text(r[2])||['ADD','REMOVE'].indexOf(key(r[3]))<0||!text(r[4])||!text(r[5])||key(r[6])!=='COMMITTED';}).map(function(r){return text(r[0])||text(r[1])||'(missing correction ID)';});});
}

function handleGetSystemHealth_(params,session) {
  var denied=requireAdmin(session); if(denied)return denied;
  var full=!!(params&&params.full===true), checks=[];
  function check(name,status,detail){checks.push({name:name,status:status,detail:detail});}
  check('Backend','OK','Authenticated Apps Script response');
  var ss;
  try { ss=getSpreadsheet('CNE'); check('Database','OK','Spreadsheet opened (read only)'); }
  catch(e){ check('Database','ERROR','Unable to open configured spreadsheet'); }
  if(!full){
    ['Schema','Question Bank','Staff Count','Attendance references','Material processing','Email quota','Gemini configuration','Backup status'].forEach(function(n){check(n,'NOT_CHECKED','Run full diagnostics');});
    return {success:true,data:{checkedAt:new Date().toISOString(),full:false,checks:checks}};
  }
  // Full diagnostics only: no question rows, credentials or answer keys read.
  try {
    var bank=cneHybridQuestionBankSheet_();
    var bankLayout=cneHeaderLayout_(bank,CNE_SHEET_HEADERS.Question_Index);
    if(!cneHybridBankFields_(bank,bankLayout.headerRow).success)throw new Error('Question Bank schema invalid');
    check('Question Bank','OK','Separate spreadsheet opened; Question_Index headers verified (read only)');
  } catch(bankError) {
    var bankDetail=String(bankError.message || bankError);
    check('Question Bank','ERROR',/^QUESTION_BANK_(CONFIG|UNAVAILABLE|MISSING):/.test(bankDetail)?bankDetail:'Question_Index schema or spreadsheet access invalid. Run Admin Verify Sheets.');
  }
  var staffHealth=readCneStaffCountMaster114_();
  check('Staff Count',staffHealth.success?'OK':'ERROR',staffHealth.success?'Emp_Count!A:B: '+staffHealth.validRows+' valid unique ward counts (read only)':staffHealth.message);
  if(ss){
    var missing=0, invalid=0, expected=Object.keys(CNE_SHEET_HEADERS).filter(function(n){return n!=='Question_Index';});
    expected.forEach(function(n){try{var sh=ss.getSheetByName(n);if(!sh){missing++;return;}cneHeaderLayout_(sh,CNE_SHEET_HEADERS[n]);}catch(e){invalid++;}});
    check('Schema',missing||invalid?'WARNING':'OK',expected.length+' expected tabs; '+missing+' missing; '+invalid+' invalid header sets');
    // Read only narrow identity and status columns; never read credentials, answer keys or source text.
    function column(sheetName,header){var sh=ss.getSheetByName(sheetName);if(!sh)throw new Error('MISSING');var map=getHeaderMap(sh),idx=cneRequireMappedColumn_(map,header,sheetName),n=sh.getLastRow()-1;
      if(n>25000)throw new Error('SCAN_LIMIT');return n>0?sh.getRange(2,idx+1,n,1).getValues().map(function(r){return String(r[0]||'').trim().toUpperCase();}):[];}
    try{
      var active=column('CNE_Schedule','CNE_ID'),archived=column('Deleted_Archive','CNE_ID');
      var ids=Object.create(null), archives=Object.create(null),duplicates=0,overlap=0;
      active.forEach(function(id){if(!id)return;if(ids[id])duplicates++;ids[id]=true;});
      archived.forEach(function(id){if(!id)return;if(archives[id])duplicates++;if(ids[id])overlap++;archives[id]=true;});
      var participants=column('CNE_Participants','CNE_ID'),participantIds=column('CNE_Participants','Participant_ID'),seen=Object.create(null),orphans=0,participantDup=0;
      participants.forEach(function(id){if(!id||(!ids[id]&&!archives[id]))orphans++;});
      participantIds.forEach(function(id){if(!id)return;if(seen[id])participantDup++;seen[id]=true;});
      check('Attendance references',duplicates||overlap||orphans||participantDup?'WARNING':'OK','Duplicate CNE IDs: '+duplicates+'; active/archive overlap: '+overlap+'; orphan participants: '+orphans+'; duplicate participant IDs: '+participantDup);
      check('Material processing','OK','Learning resource storage only.');
    }catch(e){check('Attendance integrity','NOT_CHECKED','Unavailable, invalid headers or 25,000-row scan limit reached');}
    cneExtendedDiagnostics4_(ss,check);
  }
  try{check('Email quota','OK',String(MailApp.getRemainingDailyQuota())+' recipients remaining today (Apps Script account)');}catch(e){check('Email quota','NOT_CHECKED','Quota unavailable');}
  try{var configured=cneAi58KeysReady_(PropertiesService.getScriptProperties());check('Gemini configuration',configured?'OK':'WARNING',configured?'Distinct generation and verification keys configured; provider usage not checked':'Configure distinct GEMINI_GENERATION_API_KEY and GEMINI_VERIFICATION_API_KEY');}catch(e){check('Gemini configuration','NOT_CHECKED','Configuration unavailable');}
  check('Backup status','NOT_CHECKED','No verified backup-status integration configured');
  return {success:true,data:{checkedAt:new Date().toISOString(),full:true,checks:checks}};
}

function handleGetHomeDashboard(params, session) {
  var startedAt = Date.now();
  // Program Impact needs all completed CNEs on a cache miss; reuse that same
  // request-local snapshot. On a cache HIT avoid a broad schedule read entirely:
  // scan just today's start/status columns and enrich matching rows only.
  // Explicit Home Refresh must bypass the 30-second Program Impact ScriptCache.
  // Routine Home visits retain the existing cached fast path.
  var impactRes = handleGetProgramImpact({forceFresh: Boolean(params && params.forceFresh)}, session);
  logPerf('handleGetHomeDashboard [impact]', startedAt);
  var stageStart=Date.now();
  var scheduleSnapshot = _executionCneScheduleSnapshot;
  var today = getIndiaTodayString();
  var todaySnapshot;
  if (scheduleSnapshot && scheduleSnapshot.data && scheduleSnapshot.data.length) {
    var allRows = scheduleSnapshot.data;
    var cols = scheduleSnapshot.colMap || {};
    var fromCol = cols['fromdate'] !== undefined ? cols['fromdate'] : cneRequireMappedColumn_(cols,'From_Date','CNE_Schedule');
    var statusCol = cols['status'] !== undefined ? cols['status'] : cneRequireMappedColumn_(cols,'Status','CNE_Schedule');
    var todaysData = [allRows[0]];
    var todaysDisplay = scheduleSnapshot.displayValues && scheduleSnapshot.displayValues.length
      ? [scheduleSnapshot.displayValues[0]] : [[]];
    for (var h = 1; h < allRows.length; h++) {
      var currentRow = allRows[h];
      if (statusCol < 0 || !String(currentRow[statusCol] || '').trim() ||
          normalizeCNEStatus(currentRow[statusCol]) !== 'Scheduled') continue;
      if (getCNECanonicalDay(currentRow[fromCol]) !== today) continue;
      todaysData.push(currentRow);
      todaysDisplay.push(scheduleSnapshot.displayValues[h] || []);
    }
    todaySnapshot = {sheet:scheduleSnapshot.sheet, data:todaysData,
      displayValues:todaysDisplay, colMap:cols};
  } else {
    var sheet = getSpreadsheet('CNE').getSheetByName('CNE_Schedule');
    if (!sheet || sheet.getLastRow() < 2) {
      todaySnapshot = {sheet:sheet,data:[],displayValues:[],colMap:{}};
    } else {
      var headers = sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0];
      var cols = buildHeaderMapFromRow_(headers);
      var fromCol = cols['fromdate'] !== undefined ? cols['fromdate'] : cneRequireMappedColumn_(cols,'From_Date','CNE_Schedule');
      var statusCol = cols['status'] !== undefined ? cols['status'] : cneRequireMappedColumn_(cols,'Status','CNE_Schedule');
      var selected = [];
      if (statusCol >= 0) {
        var n = sheet.getLastRow() - 1;
        var starts = getCneScheduleColumnValues_(sheet,fromCol,sheet.getLastRow());
        var statuses = getCneScheduleColumnValues_(sheet,statusCol,sheet.getLastRow());
        for (var i = 0; i < n; i++) {
          if (String(statuses[i] || '').trim() && normalizeCNEStatus(statuses[i]) === 'Scheduled' &&
              getCNECanonicalDay(starts[i]) === today) selected.push(i+2);
        }
      }
      todaySnapshot = cneScheduleSelectedSnapshot_(sheet,headers,cols,selected);
    }
  }
  var scheduleRes = handleGetCNERecords({ status: 'Scheduled' }, null, todaySnapshot);
  if (scheduleRes.success && Array.isArray(scheduleRes.data)) {
    scheduleRes.data.sort(function(a,b) {
      return String(a.fromDate || '').localeCompare(String(b.fromDate || '')) ||
        String(a.cneId || '').localeCompare(String(b.cneId || ''));
    });
  }
  logPerf('handleGetHomeDashboard [today schedule]', stageStart);
  stageStart=Date.now();
  var cmsPart57=Date.now();
  var newsRes = handleGetNewsEvents({});logPerf('Home CMS [news]',cmsPart57);cmsPart57=Date.now();
  var linksRes = handleGetQuickLinks({});logPerf('Home CMS [quick links]',cmsPart57);cmsPart57=Date.now();
  var coordinatorRes = handleGetCoordinatorDesk({});logPerf('Home CMS [coordinator]',cmsPart57);
  logPerf('handleGetHomeDashboard [CMS reads]', stageStart);
  var response = {
    success: true,
    data: {
      upcomingClasses: scheduleRes && scheduleRes.success && Array.isArray(scheduleRes.data) ? scheduleRes.data : [],
      cmsFresh: {getNewsEvents:!!(newsRes&&newsRes.success),getQuickLinks:!!(linksRes&&linksRes.success),getCoordinatorDesk:!!(coordinatorRes&&coordinatorRes.success)},
      newsEvents: newsRes && newsRes.success ? newsRes.data : [],
      quickLinks: linksRes && linksRes.success ? linksRes.data : [],
      coordinatorDesk: coordinatorRes && coordinatorRes.success && coordinatorRes.data
        ? coordinatorRes.data : { coordinators: DEFAULT_CNE_COORDINATOR_PEOPLE_.map(function(p) { return p.name; }), coordinatorPeople: DEFAULT_CNE_COORDINATOR_PEOPLE_, members: DEFAULT_CNE_MEMBERS_, email: 'training.nur@aiimsrishikesh.edu.in' },
      impactStats: impactRes && impactRes.success && impactRes.data
        ? impactRes.data : { totalCompletedClasses: 0, cneDuration: '0 Hrs', uniqueStaffTrained: 0, scope: session && session.employeeId ? 'user' : 'institutional' }
    }
  };
  logPerf('handleGetHomeDashboard', startedAt, 'today-only CNE preview with cached-impact narrow-read fast path');
  return response;
}

/**
 * Format Date Helper (Asia/Kolkata consistent)
 */
function formatDateValue(val) {
  if (!val) return '';
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return '';
    // Evaluate midnight using the same India timezone as the displayed value.
    // getHours() would depend on the Apps Script project's timezone.
    try {
      var indiaDate = Utilities.formatDate(val, 'Asia/Kolkata', 'yyyy-MM-dd');
      var indiaTime = Utilities.formatDate(val, 'Asia/Kolkata', 'HH:mm:ss');
      return indiaTime === '00:00:00'
        ? indiaDate
        : Utilities.formatDate(val, 'Asia/Kolkata', "yyyy-MM-dd'T'HH:mm:ssXXX");
    } catch (e) {
      return val.toISOString(); // Explicit UTC offset, never ambiguous local time.
    }
  }
  return String(val).trim();
}

/**
 * Header Normalization Map Helper
 * Maps all headers to lowercase alphanumeric keys for resilient column lookups
 */
function getHeaderMap(sheet, headerRow) {
  if (headerRow) return buildHeaderMapFromRow_(headerRow);
  if (!sheet) return {};
  var lastCol = sheet.getLastColumn();
  if (lastCol < 1) return {};
  return buildHeaderMapFromRow_((/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,sheet.getRange(1, 1, 1, lastCol).getValues())[0]);
}

/** Fail closed when a physical Sheets column cannot be resolved by header name.
 * The argument `map` is derived from the actual sheet's first row; never use
 * legacy physical offsets for missing canonical headers. */
function cneRequireMappedColumn_(map, header, sheetName) {
  var key=String(header||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if (!map || !Object.prototype.hasOwnProperty.call(map,key)) {
    throw new Error('MISSING_HEADER: '+String(sheetName||'Sheet')+': '+header+'. Run Verify Sheets.');
  }
  var column=map[key];
  if (!Number.isInteger(column) || column<0) throw new Error('INVALID_HEADER_COLUMN: '+header);
  return column;
}
/** Validate the complete approved schema before committing a frontend mutation. */
function cneRequireMutationHeaders_(sheet, sheetName) {
  var canonical=CNE_SHEET_HEADERS[sheetName];
  if (!canonical) throw new Error('UNKNOWN_SHEET_SCHEMA: '+sheetName);
  return cneHeaderLayout_(sheet,canonical);
}

/**
 * ============================================================================
 * AUTHORITATIVE CNE SPREADSHEET INITIALIZATION & HEADER ARCHITECTURE
 * ============================================================================
 */

/**
 * Authoritative Centralized CNE Spreadsheet Headers
 * Defines the standard header structure for all required CNE tabs.
 */
var CNE_SHEET_HEADERS = {
  'Area': ['Area', 'Status', 'Created_At'],
  'Audit_Log': ['Timestamp', 'Action', 'Employee_ID', 'Details', 'Status'],
  'Question_Feedback': ['Feedback_ID','Timestamp','Employee_ID','Question_ID','Question_Version','Source','Attempt_ID','Category','Comments','Reference_URL','Status','Admin_Response','Reviewed_By','Reviewed_At'],
  'App_Suggestions': ['Suggestion_ID','Timestamp','Employee_ID','Category','Page','Suggestion','Status','Admin_Response','Reviewed_By','Reviewed_At'],
  'AI_Question_Originals': ['CNE_ID','Question_ID','Original_JSON','Preserved_At','Preserved_By'],
  'Attendance_Corrections': ['Correction_ID','Timestamp','CNE_ID','Participant_ID','Participant_Name','Employee_or_External_ID','Action','Previous_Status','New_Status','Reason','Corrected_By','Commit_State'],
  'Auth_Credentials': ['Employee_ID', 'Password_Hash', 'Password_Salt', 'Password_Version', 'Password_Created_At', 'Password_Changed_At', 'Last_Login_At', 'Account_Status', 'Failed_Login_Count', 'Locked_Until', 'Created_At', 'Updated_At'],
  'Clinical_Insights': ['Insight_ID', 'Image_Drive_File_ID', 'Display_Order', 'Status', 'Override_Date', 'Created_At', 'Created_By', 'Updated_At'],
  'Deleted_Archive': ['CNE_ID', 'Topic', 'Area', 'From_Date', 'To_Date', 'Duration', 'Internal_Resource_Person_IDs', 'Mode_of_Teaching', 'Description', 'Status', 'CNE_Type', 'External_Resource_Persons', 'Admin_Remarks', 'Remarks', 'Created_At', 'Created_By', 'Coverage_Areas_Snapshot', 'Total_Allotted_Staff', 'Internal_Attendance_Count', 'Attendance_Percentage', 'Post_Test_Outcome_Percentage', 'Coverage_Finalized_At', 'Deleted_At', 'Deleted_By', 'Delete_Reason', 'Participating_Wards', 'Ward_Level_Submission_ID', 'Ward_Level_Submission_Digest', 'Ward_Level_Submission_Count', 'Kayakalp_Module'],
  'Interest_Registrations': ['CNE_ID', 'Employee_ID', 'Employee_Name', 'Designation', 'Interest_Status', 'Interested_At', 'Updated_At'],
  'Post_Test_Questions': ['CNE_ID', 'Question_ID', 'Question_Text', 'Option_A', 'Option_B', 'Option_C', 'Option_D', 'Correct_Option', 'Explanation', 'Is_Finalized', 'Is_Locked', 'Created_At', 'Created_By', 'Authoritative_Source', 'Status', 'Question_Type', 'Image_Drive_File_ID', 'Option_E', 'Option_F', 'Response_Format'],
  'CNE_Participants': ['Participant_ID', 'CNE_ID', 'Employee_ID', 'Participant_Name', 'Participant_Type', 'Designation', 'Attendance_Status', 'Attendance_Source', 'Post_Test_Status', 'Post_Test_Response_ID', 'Post_Test_Answers_JSON', 'Post_Test_Score', 'Post_Test_Total', 'Post_Test_Percentage', 'Post_Test_Submitted_At', 'Post_Test_Questions_JSON', 'Post_Test_Result', 'Created_At', 'Created_By'],
  'Quiz_Attempts': ['Attempt_ID', 'Employee_ID', 'Employee_Name', 'Units_JSON', 'Question_IDs_JSON', 'Question_Count', 'Status', 'Started_At', 'Updated_At', 'Completed_At', 'Correct_Count', 'Wrong_Count', 'Percentage', 'Result_JSON', 'Answers_Encoded', 'Committed_Count'],
  'CNE_Schedule': ['CNE_ID', 'Topic', 'Area', 'From_Date', 'To_Date', 'Duration', 'Internal_Resource_Person_IDs', 'Mode_of_Teaching', 'Description', 'Status', 'CNE_Type', 'External_Resource_Persons', 'Admin_Remarks', 'Remarks', 'Created_At', 'Created_By', 'Coverage_Areas_Snapshot', 'Total_Allotted_Staff', 'Internal_Attendance_Count', 'Attendance_Percentage', 'Post_Test_Outcome_Percentage', 'Coverage_Finalized_At', 'Participating_Wards', 'Ward_Level_Submission_ID', 'Ward_Level_Submission_Digest', 'Ward_Level_Submission_Count', 'Kayakalp_Module'],
  'AI_Quota': ['CNE_ID', 'Topic', 'Attempts_Used', 'Max_Quota', 'Last_Attempt_At', 'Last_Generated_By', 'Reservation_Token', 'Reserved_Until', 'Last_Committed_Token'],
  'QR_Tokens': ['QR_Token', 'CNE_ID', 'Created_At', 'Created_By', 'Status'],
  'Material_List': ['CNE_ID', 'Topic', 'Reference_Text_Clinical_Guides', 'Updated_At', 'Updated_By', 'Drive_File_ID', 'File_Name', 'File_Type', 'Resource_Person_Name', 'File_Size'],
  'Library': ['Resource_ID', 'Source_Type', 'Resource_Title', 'Drive_File_ID', 'Author_Organization', 'License', 'Version', 'File_Type', 'Active', 'Indexed_At', 'Updated_At'],
  'Question_Index': ['Question_ID', 'Unit', 'Topic', 'Clinical_Search_Tags', 'Question_Type', 'Question_Text', 'Option_A', 'Option_B', 'Option_C', 'Option_D', 'Option_E', 'Option_F', 'Correct_Answer', 'Explanation_Rationale', 'Verification_Status', 'Image_Drive_File_ID', 'Response_Format'],
  'Gallery': ['Image_ID', 'Title', 'Description', 'Date', 'Drive_File_ID', 'Image_URL', 'Uploaded_By', 'Uploaded_At', 'Status'],
  'News_Events': ['Event_ID', 'Title', 'Category', 'Date', 'Summary', 'Full_Content', 'Status', 'Created_At', 'Created_By', 'Is_Important', 'Blink_Attention'],
  'OTP_Verification': ['Challenge_ID', 'Purpose', 'Principal_Type', 'Principal_ID', 'Email', 'OTP_Hash', 'Expires_At', 'Attempts', 'Max_Attempts', 'Resend_Available_At', 'Verified_At', 'Consumed_At', 'Status', 'Created_At', 'Updated_At'],
  'Portal_Content': ['Section', 'Key', 'Value', 'Updated_At', 'Updated_By'],
  'Quick_Links': ['ID', 'Title', 'Description', 'Icon_Name', 'Target', 'Badge', 'Action_Type', 'URL', 'Modal_Title', 'Modal_Body', 'Status', 'Sort_Order', 'Updated_At', 'Updated_By'],
  'Role': ['Employee_ID_No', 'Name_of_the_Officers', 'Designation', 'Role', 'Department_Area'],
  'Teaching_Mode': ['Mode_Name', 'Status', 'Updated_At'],
  'Kayakalp_Modules': ['Module_ID', 'Module_Name', 'Status', 'Display_Order', 'Updated_At']
};

/**
 * Header alias normalization map to prevent duplicate or mismatched headers
 */
var CNE_HEADER_ALIASES = {}; // Migrated headers are authoritative; do not accept historical aliases.

/** Only the Admin Verify Sheets workflow may create tabs or change header row 1.
 * Reset in setupAndVerifyCNESheets finally, even on an exception.
 */
var _cneVerifySchemaActive_ = false;
function cneAssertVerifySchemaMutation_() {
  if (!_cneVerifySchemaActive_) {
    throw new Error('SCHEMA_MUTATION_FORBIDDEN: Only Admin Verify Sheets may create or change sheet headers.');
  }
}

/**
 * Header-directed Sheets I/O (read one header row and map data in memory).
 * Uses strict normalized header names and rejects missing / duplicate required
 * headers. No dependence on physical column positions; extra columns survive.
 * Indexes inside returned canonical arrays are logical, NOT sheet coordinates.
 * Do not use a fallback physical column for a required field.
 */
function cneHeaderLayout_(sheet, names) {
  if (!sheet) throw new Error('HEADER_SHEET_MISSING');
  var width=Math.max(1,sheet.getLastColumn());
  var row=(/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,sheet.getRange(1,1,1,width).getValues())[0];
  var keys={},duplicates={};
  for(var i=0;i<row.length;i++){
    var key=String(row[i]===null||row[i]===undefined?'':row[i]).trim().toLowerCase().replace(/[^a-z0-9]/g,'');
    if(!key)continue;
    if(Object.prototype.hasOwnProperty.call(keys,key))duplicates[key]=true;
    else keys[key]=i;
  }
  var physical=names.map(function(name){
    var key=String(name).trim().toLowerCase().replace(/[^a-z0-9]/g,'');
    if(duplicates[key])throw new Error('DUPLICATE_HEADER: '+sheet.getName()+': '+name);
    if(Object.prototype.hasOwnProperty.call(keys,key))return keys[key];
    throw new Error('MISSING_HEADER: '+sheet.getName()+': '+name+'. Run Verify Sheets.');
  });
  return {width:width,positions:physical,names:names,headerRow:row};
}
/** Project actual physical values to canonical header order in memory. */
function cneReadHeaderRows_(sheet,names,startRow,rowCount,layout){
  if(!rowCount)return [];
  var m=layout||cneHeaderLayout_(sheet,names);
  return (/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,sheet.getRange(startRow,1,rowCount,m.width).getValues()).map(function(row){
    return m.positions.map(function(col){return row[col];});
  });
}
/** Read one canonical CNE row, preserving the original trimmed case-insensitive first-match rule.
 * Scan only the ID column, then fetch the matching row. No material/answer payloads
 * from unrelated records; one strict header validation. Read-only, never used for commits.
 */
/** Targeted physical record read for mutation validation; strict layout belongs to this phase. */
function cnePhysicalRowById_(sheet, layout, id) {
  var wanted=String(id||'').trim().toUpperCase(), idCol=layout.positions[0], last=sheet.getLastRow();
  if(last<2)return null;
  var ids=(/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,sheet.getRange(2,idCol+1,last-1,1).getValues());
  for(var i=0;i<ids.length;i++)if(String(ids[i][0]||'').trim().toUpperCase()===wanted){
    var row=(/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,sheet.getRange(i+2,1,1,layout.width).getValues())[0];
    if(String(row[idCol]||'').trim().toUpperCase()!==wanted)throw new Error('CNE_ROW_CHANGED: Refresh and retry.');
    return {rowIndex:i+2,row:row};
  }
  return null;
}
/** Batch adjacent changed cells only; never overwrite unrelated columns or formulas. */
function cneWriteAdjacentFields_(sheet,row,changes) {
  var cols=Object.keys(changes).map(Number).sort(function(a,b){return a-b;});
  for(var i=0;i<cols.length;){
    var start=cols[i], values=[changes[start]],last=start;i++;
    while(i<cols.length&&cols[i]===last+1){last=cols[i++];values.push(changes[last]);}
    if(values.length===1)(/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.writes++,sheet.getRange(row,start+1).setValue(values[0]));
    else (/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.writes++,sheet.getRange(row,start+1,1,values.length).setValues([values]));
  }
}
function cneReadCanonicalById_(sheetName,cneId,locationOut){
  var sheet=getSpreadsheet('CNE').getSheetByName(sheetName),names=CNE_SHEET_HEADERS[sheetName];
  if(!sheet)throw new Error('MISSING_SHEET: '+sheetName+'. Run Admin Verify Sheets to create it.');
  var layout=cneHeaderLayout_(sheet,names),last=sheet.getLastRow();
  if(last<2)return null;
  var ids=(/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,sheet.getRange(2,layout.positions[0]+1,last-1,1).getValues());
  var wanted=String(cneId||'').trim().toUpperCase();
  for(var i=0;i<ids.length;i++){
    if(String(ids[i][0]||'').trim().toUpperCase()!==wanted)continue;
    var row=cneReadHeaderRows_(sheet,names,i+2,1,layout)[0];
    if(String(row[0]||'').trim().toUpperCase()!==wanted)throw new Error('CNE_ROW_CHANGED: Retry retrieval.');
    if(locationOut){locationOut.sheet=sheet;locationOut.row=i+2;}
    return row;
  }
  return null;
}

/** Header-projected full data for compatibility with quota/status loops. */
function cneCanonicalSheetData_(sheet,names,knownLayout){
  var layout=knownLayout||cneHeaderLayout_(sheet,names);
  var count=sheet.getLastRow();
  return [names.slice()].concat(count>1?cneReadHeaderRows_(sheet,names,2,count-1,layout):[]);
}
/** Batch insert canonical rows in actual header order. One Sheets write call. */
function cneWriteHeaderRows_(sheet,names,canonicalRows,startRow,layout){
  if(!canonicalRows.length)return;
  var m=layout||cneHeaderLayout_(sheet,names),rows=canonicalRows.map(function(row){
    if(row.length!==names.length)throw new Error('HEADER_ROW_WIDTH: '+sheet.getName());
    var physical=Array(m.width).fill('');
    m.positions.forEach(function(col,i){physical[col]=row[i];});
    return physical;
  });
  (/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.writes++,sheet.getRange(startRow,1,rows.length,m.width).setValues(rows));
}
/** Reproject canonical rows onto physical headers, preserving extra columns and formulas.
 * A contiguous setValues() call remains the single participant transaction write.
 */
function cneUpdateHeaderRows_(sheet,names,startRow,canonicalRows,layout){
  if(!canonicalRows.length)return;
  var m=layout||cneHeaderLayout_(sheet,names);
  var range=sheet.getRange(startRow,1,canonicalRows.length,m.width);
  var physical=(/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,range.getValues());
  var formulas=typeof range.getFormulas==='function'?(/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,range.getFormulas()):[];
  for(var i=0;i<canonicalRows.length;i++){
    if(canonicalRows[i].length!==names.length)throw new Error('HEADER_ROW_WIDTH: '+sheet.getName());
    var formulaRow=formulas[i]||[];
    for(var f=0;f<formulaRow.length;f++)if(formulaRow[f])physical[i][f]=formulaRow[f];
    for(var c=0;c<m.positions.length;c++)physical[i][m.positions[c]]=canonicalRows[i][c];
  }
  (/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.writes++,range.setValues(physical));
}
/** Canonical 19-column participant row projection, regardless of physical order. */
function cneParticipantLayout_(sheet){return cneHeaderLayout_(sheet,CNE_SHEET_HEADERS['CNE_Participants']);}
/** Read only named physical columns, merging adjacent columns into a Sheets batch.
 * No fixed positions, and aggregate reports avoid loading answer JSON payloads.
 */
function cneReadNamedColumns_(sheet,names,startRow,count,validatedLayout){
  if(!count)return [];
  // An optional full, strictly validated layout belongs to this same sheet read.
  var m=validatedLayout?{positions:names.map(function(name){
    var index=validatedLayout.names.indexOf(name);
    if(index<0)throw new Error('MISSING_HEADER: '+name);
    return validatedLayout.positions[index];
  })}:cneHeaderLayout_(sheet,names),pairs=m.positions.map(function(col,i){return {column:col,index:i};});
  pairs.sort(function(a,b){return a.column-b.column;});
  var result=Array.from({length:count},function(){return Array(names.length).fill('');});
  for(var k=0;k<pairs.length;){
    var start=k,first=pairs[k].column,last=first;k++;
    while(k<pairs.length&&pairs[k].column===last+1){last=pairs[k].column;k++;}
    var values=(/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,sheet.getRange(startRow,first+1,count,last-first+1).getValues());
    for(var r=0;r<count;r++)for(var c=start;c<k;c++)result[r][pairs[c].index]=values[r][pairs[c].column-first];
  }
  return result;
}
/** Canonical participant arrays, optionally projecting only the requested fields. */
function cneParticipantAllRows_(sheet,needed,validatedLayout){
  var sh=sheet||cneParticipantSheet_(),all=CNE_SHEET_HEADERS['CNE_Participants'];
  var names=needed||all;
  var count=sh.getLastRow()-1;
  if(count<=0)return [];
  var projected=cneReadNamedColumns_(sh,names,2,count,validatedLayout);
  if(!needed)return projected;
  var indexes=names.map(function(name){return all.indexOf(name);});
  return projected.map(function(row){var out=Array(all.length).fill('');indexes.forEach(function(idx,i){out[idx]=row[i];});return out;});
}
/**
 * Centralized attendance eligibility for canonical 19-column CNE_Participants rows.
 * Attendance requires both ATTENDED status and a trusted source.
 * The four accepted sources are the real write paths, including unscheduled CNEs.
 * Fail closed on blank or unknown sources; never use Post_Test_Status as a substitute.
 */
function cneParticipantHasConfirmedAttendance_(row) {
  if (!row || String(row[6] || '').trim().toUpperCase() !== 'ATTENDED') return false;
  var source = String(row[7] || '').trim().toUpperCase();
  return source === 'MANUAL' || source === 'QR' ||
    source === 'POST_TEST' || source === 'RETROSPECTIVE';
}
/** Attendance and assessment-status CNE progress lookup without loading scores or answer JSON. */
function cneParticipantAttendanceRows_(cneId,trimmedScan){
  var layoutOut={},sheet=cneParticipantSheet_(layoutOut),all=CNE_SHEET_HEADERS['CNE_Participants'];
  var names=['CNE_ID','Employee_ID','Participant_Name','Participant_Type','Attendance_Status','Attendance_Source','Post_Test_Status'];
  // Reuse the already-validated full header map in every bounded read window.
  var layout=layoutOut.value;
  var idCol=layout.positions[all.indexOf('CNE_ID')],matches=[];
  if(trimmedScan){
    var count=sheet.getLastRow()-1,wanted=String(cneId||'').trim().toUpperCase();
    if(count>0)sheet.getRange(2,idCol+1,count,1).getValues().forEach(function(row,i){if(String(row[0]||'').trim().toUpperCase()===wanted)matches.push(i+2);});
  }else matches=findExactRowsInColumn_(sheet,idCol,cneId,2);
  if(!matches.length)return [];
  matches.sort(function(a,b){return a-b;});
  var result=[],start=matches[0],last=start,selected={};selected[start]=true;
  function flush_(){
    var rows=cneReadNamedColumns_(sheet,names,start,last-start+1,layout);
    rows.forEach(function(row,i){if(!selected[start+i])return;
      if(String(row[0]||'').trim().toUpperCase()!==String(cneId||'').trim().toUpperCase())return;
      var out=Array(all.length).fill('');
      out[1]=row[0];out[2]=row[1];out[3]=row[2];out[4]=row[3];
      out[6]=row[4];out[7]=row[5];out[8]=row[6];result.push(out);
    });
  }
  for(var i=1;i<matches.length;i++){
    var rowNum=matches[i];if(rowNum===last)continue;
    if(rowNum-last>16||rowNum-start>=250){flush_();start=rowNum;last=rowNum;selected={};}
    else last=rowNum;
    selected[rowNum]=true;
  }
  flush_();return result;
}
function cneParticipantMatchedRows_(sheet,cneId,layout){
  var sh=sheet||cneParticipantSheet_(),m=layout||cneParticipantLayout_(sh);
  return readMatchedCneRows_(sh,m.positions[1],cneId,1,m.width).map(function(row){
    return m.positions.map(function(index){return row[index];});
  });
}
/** Append canonical rows without relying on sheet column order. */
function cneAppendHeaderRows_(sheet,names,rows,layout){
  if(!rows.length)return;
  var start=sheet.getLastRow()+1;
  var allocated=typeof sheet.getMaxRows==='function'?sheet.getMaxRows():Math.max(sheet.getLastRow(),start+rows.length-1);
  if(start+rows.length-1>allocated)sheet.insertRowsAfter(allocated,start+rows.length-1-allocated);
  cneWriteHeaderRows_(sheet,names,rows,start,layout);
}
/** Update only named fields while preserving extra columns and other data. */
function cneUpdateHeaderFields_(sheet,rowNum,changes,layout,contiguousOnlyFastPath){
  var names=Object.keys(changes);
  if(!names.length)return;
  var m=layout||cneHeaderLayout_(sheet,names);
  // ZIP62: AI quota writes can update one contiguous physical range atomically.
  // Do not read untouched cells/formulas or overwrite them. Reordered/nonadjacent
  // fields retain the original single full-row transaction, not multiple writes.
  if(contiguousOnlyFastPath){
    var fields=names.map(function(name){var i=m.names.indexOf(name);if(i<0)throw new Error('HEADER_NOT_REQUESTED: '+name);return {col:m.positions[i],value:changes[name]};}).sort(function(a,b){return a.col-b.col;});
    if(fields.every(function(f,i){return f.col===fields[0].col+i;})){
      (/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.writes++,sheet.getRange(rowNum,fields[0].col+1,1,fields.length).setValues([fields.map(function(f){return f.value;})]));
      return;
    }
  }
  var rowRange=sheet.getRange(rowNum,1,1,m.width);
  var existing=(/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,rowRange.getValues())[0];
  // Reinsert formulas in untouched columns rather than replacing them with
  // their evaluated values when a full-row batch update is used.
  if(typeof rowRange.getFormulas==='function'){
    var formulas=(/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.reads++,rowRange.getFormulas())[0]||[];
    formulas.forEach(function(formula,index){if(formula)existing[index]=formula;});
  }
  names.forEach(function(name){
    var i=m.names.indexOf(name);
    if(i<0)throw new Error('HEADER_NOT_REQUESTED: '+name);
    existing[m.positions[i]]=changes[name];
  });
  (/*ZIP52*/typeof _cnePerf52!=='undefined'&&_cnePerf52&&_cnePerf52.writes++,rowRange.setValues([existing]));
}
/** 1-based column number to A1 notation, for header-directed range lists. */
function cneColumnLetter_(number){
  if(!Number.isInteger(number)||number<1)throw new Error('INVALID_COLUMN');
  var text='';
  while(number>0){number--;text=String.fromCharCode(65+number%26)+text;number=Math.floor(number/26);}
  return text;
}
function cneHeaderColumn_(sheet,name,layout){
  var m=layout||cneHeaderLayout_(sheet,[name]);
  var idx=m.names.indexOf(name);
  if(idx<0)throw new Error('HEADER_NOT_REQUESTED: '+name);
  return m.positions[idx]+1;
}

/**
 * Historical accessor name retained for existing callers, but it is now strictly
 * READ-ONLY. Only setupAndVerifyCNESheets may create a missing tab or row-1 headers.
 * Validate the complete canonical schema before allowing application data access.
 */
function getOrCreateSheet(sheetName, defaultHeaders, layoutOut) {
  var ss = getSpreadsheet(sheetName === 'Question_Index' ? 'QUESTION_BANK' : 'CNE');
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error('MISSING_SHEET: ' + sheetName + '. Run Admin Verify Sheets to create it.');
  var headers = defaultHeaders || CNE_SHEET_HEADERS[sheetName] || [];
  if (headers.length) {var layout=cneHeaderLayout_(sheet,headers);if(layoutOut)layoutOut.value=layout;}
  return sheet;
}

/**
 * One-time, non-destructive header adoption for the approved reduced CNE schema.
 * Only changes row-1 header cells; NEVER moves participant values or deletes a column.
 * Rejects old+new duplicates before making any change.
 */
function adoptCneReducedSchemaHeaders_(sheet) {
  cneAssertVerifySchemaMutation_();
  if (!sheet || sheet.getLastRow() < 1 || sheet.getLastColumn() < 1) return [];
  var renames = [
    ['Ward_Name_Area', 'Area'],
    ['Resource_Person_Emp_ID', 'Internal_Resource_Person_IDs'],
    ['Staff_Emp_ID', 'Internal_Participants'],
    ['External_Staff_Participants', 'External_Participants']
  ];
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var positions = {};
  for (var i = 0; i < headers.length; i++) {
    var key = String(headers[i] || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!key) continue;
    if (positions[key] !== undefined) throw new Error('Duplicate header in ' + sheet.getName() + ': ' + headers[i]);
    positions[key] = i + 1;
  }
  var toRename = [];
  for (var j = 0; j < renames.length; j++) {
    var pair = renames[j];
    var oldKey = pair[0].toLowerCase().replace(/[^a-z0-9]/g, '');
    var newKey = pair[1].toLowerCase().replace(/[^a-z0-9]/g, '');
    var oldCol = positions[oldKey];
    var newCol = positions[newKey];
    if (oldCol !== undefined && newCol !== undefined) {
      throw new Error('Conflicting old/new headers in ' + sheet.getName() + ': ' + pair[0] + ' and ' + pair[1] + '. Resolve before verifying.');
    }
    if (oldCol !== undefined) toRename.push({column:oldCol,oldName:pair[0],newName:pair[1]});
  }
  for (var k = 0; k < toRename.length; k++) {
    sheet.getRange(1, toRename[k].column).setValue(toRename[k].newName);
  }
  return toRename;
}

/**
 * Single Authoritative Sheet Initializer & Header Verifier (Idempotent & Non-Destructive)
 * Verifies all required CNE tabs and their headers.
 * Never deletes or clears existing sheets or rows. Appends missing headers if needed.
 */
function setupAndVerifyCNESheets(executorEmpId, session) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(20000); }
  catch (e) { return {success:false,message:'Server is busy verifying sheets. Please try again.'}; }

  try {
    _cneVerifySchemaActive_ = true;
    if (session) {
      var fresh = requireFreshAdminMutation(session);
      if (!fresh.success) return fresh;
      session = fresh.session;
      executorEmpId = session.employeeId;
    }
    // No password migration, column deletion, or one-time index conversion here.
    var ss = getSpreadsheet('CNE');
    // Preflight the separate database before any schema write in either file.
    var bankSS;
    try { bankSS = getSpreadsheet('QUESTION_BANK'); }
    catch (bankError) {
      var detail=String(bankError.message || bankError);
      return {success:false,message:detail,auditReport:[{tab:'Question_Index',status:'Question Bank connection unavailable',error:detail}],createdTabs:0,addedHeaders:0,extraItems:0,unsafeTabs:['Question_Index']};
    }
    var required = Object.keys(CNE_SHEET_HEADERS).concat(['AI_Rejected_Questions']);
    var report = [];
    var unsafe = [];
    var addedHeaders = 0;
    var createdTabs = 0;
    var extras = 0;
    var normalize = function(h) { return String(h || '').trim().toLowerCase().replace(/[^a-z0-9]/g,''); };

    for (var i = 0; i < required.length; i++) {
      var tabName = required[i];
      var expected = tabName==='AI_Rejected_Questions'?CNE_AI_REJECTED_HEADERS_:CNE_SHEET_HEADERS[tabName] || [];
      var targetSS = tabName === 'Question_Index' ? bankSS : ss;
      var sheet = targetSS.getSheetByName(tabName);
      if ((tabName === 'CNE_Schedule' || tabName === 'Deleted_Archive') && sheet && sheet.getLastRow() > 0) {
        try { adoptCneReducedSchemaHeaders_(sheet); }
        catch (schemaError) {
          unsafe.push(tabName);
          report.push({tab:tabName,status:'Needs manual review: renamed CNE headers',error:String(schemaError.message || schemaError),rowCount:sheet.getLastRow()});
          continue;
        }
      }
      // Adopt existing Ward-Level submission receipts in place before comparing
      // schema headers; the values in existing data rows are preserved.
      if (tabName === 'CNE_Schedule' && sheet && sheet.getLastRow() > 0) {
        try { ensureWardLevelSubmissionHeaders_(sheet); }
        catch (schemaError) {
          unsafe.push(tabName);
          report.push({tab:tabName,status:'Needs manual review: Ward-Level submission headers',error:String(schemaError.message || schemaError),rowCount:sheet.getLastRow()});
          continue;
        }
      }
      if (!sheet) {
        // Header/table creation is permitted ONLY within this verified Admin workflow.
        cneAssertVerifySchemaMutation_();
        sheet = targetSS.insertSheet(tabName);
        if (sheet.getMaxColumns() < expected.length) {
          sheet.insertColumnsAfter(sheet.getMaxColumns(),expected.length-sheet.getMaxColumns());
        }
        sheet.getRange(1,1,1,expected.length).setValues([expected]).setFontWeight('bold');
        createdTabs++;
        report.push({tab:tabName,status:'Created missing tab with required headers',rowCount:sheet.getLastRow(),addedHeaders:expected.slice()});
        continue;
      }
      if (sheet.getLastRow() === 0) {
        if (sheet.getMaxColumns() < expected.length) sheet.insertColumnsAfter(sheet.getMaxColumns(),expected.length-sheet.getMaxColumns());
        if (expected.length) {
          sheet.getRange(1,1,1,expected.length).setValues([expected]);
          sheet.getRange(1,1,1,expected.length).setFontWeight('bold');
          addedHeaders += expected.length;
        }
        report.push({tab:tabName,status:'Added headers to empty tab',rowCount:sheet.getLastRow(),addedHeaders:expected.slice()});
        continue;
      }

      var width = Math.max(1,sheet.getLastColumn());
      var actual = sheet.getRange(1,1,1,width).getDisplayValues()[0].map(function(h){return String(h||'').trim();});
      if(tabName==='AI_Rejected_Questions'&&JSON.stringify(actual.slice(0,expected.length))!==JSON.stringify(expected)){unsafe.push(tabName);report.push({tab:tabName,status:'Needs manual review: archive header order',rowCount:sheet.getLastRow(),error:'Preserve archive column names and order; no automatic reordering.'});continue;}
      var actualKeys = actual.map(normalize);
      // Never manufacture empty merged search metadata on an existing legacy bank.
      if(tabName==='Question_Index' &&
        ((sheet.getLastRow()>1 && actualKeys.indexOf('clinicalsearchtags')<0) || ['subtopic','clinicalkeywords','originalquestionformat','scoringmethod','questionpdfpage','imagetablereference','updatedat'].some(function(k){return actualKeys.indexOf(k)>=0;}))){
        unsafe.push(tabName);report.push({tab:tabName,status:'Needs manual migration: Question Bank V1.0.10',rowCount:sheet.getLastRow(),error:'Back up and convert the complete bank to the 17-column contract before verifying. No bank headers changed.'});continue;
      }
      var expectedKeys = expected.map(normalize);
      var missing = [];
      var duplicateHeaders = [];
      var blankHeaders = [];
      var matchedColumnIndexes = {};
      var matchedExisting = {};
      var headerUses = {};
      for (var c=0;c<actual.length;c++) {
        var key=actualKeys[c];
        if (!key) {blankHeaders.push(c+1);continue;}
        if (headerUses[key]) duplicateHeaders.push(actual[c]+' (column '+(c+1)+')');
        headerUses[key]=true;
      }
      for (var h=0;h<expected.length;h++) {
        var reqKey=expectedKeys[h];
        var aliasList=(CNE_HEADER_ALIASES && CNE_HEADER_ALIASES[reqKey]) || [];
        var col = actualKeys.indexOf(reqKey);
        if (col < 0) {
          for (var a=0;a<aliasList.length;a++) {
            var alternative=actualKeys.indexOf(aliasList[a]);
            if (alternative>=0 && !matchedExisting[alternative]) {col=alternative;break;}
          }
        }
        if (col>=0 && !matchedExisting[col]) {matchedExisting[col]=true;matchedColumnIndexes[h]=col;}
        else missing.push(expected[h]);
      }
      var extraColumns=[];
      for (var k=0;k<actual.length;k++) {
        if (!matchedExisting[k] && actual[k]) extraColumns.push(actual[k]+' (column '+(k+1)+')');
      }
      extras+=extraColumns.length;

      if (duplicateHeaders.length) {
        unsafe.push(tabName);
        report.push({tab:tabName,status:'Needs manual review: duplicate header names',rowCount:sheet.getLastRow(),error:'Duplicate headers can cause ambiguous reads. No headers added.',missingHeaders:missing,extraColumns:extraColumns,duplicateHeaders:duplicateHeaders,blankHeaderColumns:blankHeaders});
        continue;
      }

      if (missing.length) {
        var target=width+1;
        var available=sheet.getMaxColumns()-width;
        if (available<missing.length) sheet.insertColumnsAfter(sheet.getMaxColumns(),missing.length-available);
        sheet.getRange(1,target,1,missing.length).setValues([missing]);
        sheet.getRange(1,target,1,missing.length).setFontWeight('bold');
        addedHeaders+=missing.length;
      }
      report.push({tab:tabName,status:missing.length?'Added '+missing.length+' missing required header(s)':(extraColumns.length||blankHeaders.length?'Verified with extra/blank columns to review':'Verified required headers'),rowCount:sheet.getLastRow(),addedHeaders:missing,extraColumns:extraColumns,duplicateHeaders:duplicateHeaders,blankHeaderColumns:blankHeaders});
    }

    // Seed the optional Kayakalp module master only inside the Admin Verify Sheets
    // transaction. Never create master tabs or modify row 1 from a GET or mutation.
    if (unsafe.indexOf('Kayakalp_Modules') < 0) {
      var kayaSheet = ss.getSheetByName('Kayakalp_Modules');
      if (kayaSheet && kayaSheet.getLastRow() === 1) {
        var seededAt = new Date().toISOString();
        var defaults = DEFAULT_KAYAKALP_MODULES_.map(function(name, index) {
          return ['KAYA_' + ('00' + (index + 1)).slice(-3), name, 'ACTIVE', index + 1, seededAt];
        });
        cneAppendHeaderRows_(kayaSheet, CNE_SHEET_HEADERS['Kayakalp_Modules'], defaults);
        report.push({tab:'Kayakalp_Modules',status:'Seeded '+defaults.length+' default modules',rowCount:defaults.length+1});
      }
    }

    // Lossless archival: synchronize any *named extra* Schedule fields into
    // Deleted_Archive ONLY when Admin Verify Sheets is explicitly run.
    // Normal CNE deletion is read-only for headers and fails if these are absent.
    var scheduleForArchive=ss.getSheetByName('CNE_Schedule');
    var archiveForSchedule=ss.getSheetByName('Deleted_Archive');
    if (scheduleForArchive && archiveForSchedule &&
        unsafe.indexOf('CNE_Schedule')<0 && unsafe.indexOf('Deleted_Archive')<0) {
      try {
        cneAssertVerifySchemaMutation_();
        var scheduleWidth=scheduleForArchive.getLastColumn();
        var archiveWidth=archiveForSchedule.getLastColumn();
        var scheduleHeaders=scheduleForArchive.getRange(1,1,1,scheduleWidth).getValues()[0];
        var archiveHeaders=archiveForSchedule.getRange(1,1,1,archiveWidth).getValues()[0];
        // Duplicate normalized names are never guessed or silently merged.
        var knownArchive=buildHeaderMapFromRow_(archiveHeaders);
        buildHeaderMapFromRow_(scheduleHeaders);
        var missingExtensions=[];
        for (var sx=0;sx<scheduleHeaders.length;sx++) {
          var extra=String(scheduleHeaders[sx]||'').trim();
          if(!extra)continue;
          var key=extra.toLowerCase().replace(/[^a-z0-9]/g,'');
          if (!Object.prototype.hasOwnProperty.call(knownArchive,key)) {
            missingExtensions.push(extra);
            knownArchive[key]=archiveWidth+missingExtensions.length-1;
          }
        }
        if(missingExtensions.length) {
          var total=archiveWidth+missingExtensions.length;
          if(archiveForSchedule.getMaxColumns()<total) {
            archiveForSchedule.insertColumnsAfter(archiveForSchedule.getMaxColumns(),
              total-archiveForSchedule.getMaxColumns());
          }
          archiveForSchedule.getRange(1,archiveWidth+1,1,missingExtensions.length)
            .setValues([missingExtensions]).setFontWeight('bold');
          addedHeaders+=missingExtensions.length;
          report.push({tab:'Deleted_Archive',status:'Added '+missingExtensions.length+
            ' Schedule extension header(s) for lossless CNE archival',
            addedHeaders:missingExtensions,rowCount:archiveForSchedule.getLastRow()});
        }
      } catch (archiveVerifyError) {
        unsafe.push('Deleted_Archive');
        report.push({tab:'Deleted_Archive',status:'Needs manual review: Schedule-to-archive headers',
          error:String(archiveVerifyError.message||archiveVerifyError),
          rowCount:archiveForSchedule.getLastRow()});
      }
    }

    // Report unrelated tabs; never delete a tab, including a backup sheet.
    var allSheets=ss.getSheets();
    for (var j=0;j<allSheets.length;j++) {
      var other=allSheets[j];
      if (other.getName()==='Emp_Count') continue; // Manually maintained, verified below without writes.
      if (other.getName()==='Question_Index') {
        extras++;
        report.push({tab:'Question_Index (main CNE database)',status:'Unused old Question Bank tab — review only; not read or modified by the app',rowCount:other.getLastRow(),extraTab:true});
      } else if (required.indexOf(other.getName())<0) {
        extras++;
        report.push({tab:other.getName(),status:'Extra tab (not listed in CNE_SHEET_HEADERS) — review only',rowCount:other.getLastRow(),extraTab:true});
      }
    }
    // The bank has exactly one required tab. All other tabs are review-only.
    var bankTabs=bankSS.getSheets();
    for (var bk=0;bk<bankTabs.length;bk++) {
      if(bankTabs[bk].getName()==='Question_Index')continue;
      extras++;
      report.push({tab:bankTabs[bk].getName()+' (Question Bank database)',status:'Extra tab in Question Bank — review only',rowCount:bankTabs[bk].getLastRow(),extraTab:true});
    }
    for(var br=0;br<report.length;br++) {
      if(report[br].tab==='Question_Index')report[br].status='Separate Question Bank — '+report[br].status;
    }
    // Manual verification may follow bank import or configuration changes.
    try{CacheService.getScriptCache().remove('cne_quiz_unit_summary_v4_'+getQuestionBankSpreadsheetId_());}catch(ignore){}

    // Emp_Count is manually maintained; never create it, write headers,
    // modify formulas or inspect unrelated columns. Report a warning without
    // blocking the already-authorized operational schema setup.
    var staffCheck=readCneStaffCountMaster114_();
    if(staffCheck.success){
      report.push({tab:'Emp_Count',status:'Staff counts verified in A:B (read-only): '+staffCheck.validRows+' valid ward rows',rowCount:staffCheck.lastRow});
    }else{
      report.push({tab:'Emp_Count',status:'Staff count needs attention (read-only)',error:staffCheck.message});
    }

    // Officers is an external, read-only master. Validate the same detected
    // header row used by login, without assuming the first 12 columns.
    try {
      var officerMeta=getOfficerHeaderMeta_();
      var officerCols=officerMeta.colMap;
      if (officerCols.desigCol<0 || officerCols.dojCol<0) {
        report.push({tab:'Officers data',status:'External master optional headers need attention',error:'Designation and/or Date of Joining could not be matched.',headerRow:officerMeta.headerRow});
      } else {
        report.push({tab:'Officers data',status:'External master headers verified (read-only)',rowCount:officerMeta.sheet.getLastRow(),headerRow:officerMeta.headerRow});
      }
    } catch(e) {
      report.push({tab:'Officers data',status:'External master check unavailable',error:String(e.message||e)});
    }

    var msg=unsafe.length
      ? 'Verification needs attention in fixed-position or duplicate-header tabs: '+unsafe.join(', ')+'. No existing data were deleted or reordered.'
      : 'Verification completed. Added '+addedHeaders+' missing header(s), created '+createdTabs+' tab(s), and reported '+extras+' extra column(s)/tab(s). No existing data were deleted or reordered.';
    logAuditAction('SETUP_AND_VERIFY_SHEETS', executorEmpId||'SYSTEM',msg,unsafe.length?'WARNING':'SUCCESS');
    return {success:unsafe.length===0,message:msg,auditReport:report,createdTabs:createdTabs,addedHeaders:addedHeaders,extraItems:extras,unsafeTabs:unsafe};
  } finally {
    _cneVerifySchemaActive_ = false;
    lock.releaseLock();
  }
}

/**
 * 8 & 24. Auto-Initialize / Verify Sheets Action Handlers (Strictly NON-DESTRUCTIVE, Requires ADMIN)
 */
function handleSetupAndVerifyCNESheets(params, session) {
  var adminError = requireAdmin(session);
  if (adminError) return adminError;

  return setupAndVerifyCNESheets(session ? session.employeeId : 'ADMIN', session);
}


