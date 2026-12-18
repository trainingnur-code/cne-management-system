# CNE Management System — Version 1.0.8

Version 1.0.6 is a frontend production-stabilization release. It retains Version 1.0.5 visual reports, Version 1.0.4 administrator access, Version 1.0.3 popup behavior and the five-file backend. Production never substitutes local demo responses for a missing endpoint. Post-test and dirty-workspace confirmation use themed in-app dialogs. Dashboard layouts are saved and loaded only for a signed-in account. Legacy unscoped layouts are deliberately not imported; recreate them under the correct account. No backend, schema, authentication, model roster, dependency or scoring changes.

Version 1.0.7 preserves the Version 1.0.6 stabilization and corrects authoritative designations in retrospective creation/recovery, manual and Post-Test attendance; preserves existing nonblank designations and original Admin_Remarks. Finalization summary and any supplied finalization remarks are written to the existing Audit_Log. No routine API/Sheet reads, routes, schema, authentication, AI roster or report calculation changes.

Clinical Nursing Education and Clinical Learning portal. Version 1.0 is the first consolidated production release. Future application releases use semantic versioning (1.0.1 for fixes, 1.1.0 for compatible features). Internal protocol, prompt, cache, audit and test identifiers are not application release versions and must not be mechanically renamed.

## Architecture and authoritative source

- Static React/Vite SPA on Cloudflare Pages; publish `dist/`. `public/_redirects` provides SPA routing and `public/_headers` provides existing cache-control policy. No additional Cloudflare backend is required.
- Google Apps Script is the authoritative API: `Code.gs`, `CneOperations.gs`, `CneQuestions.gs`, `CneAssessments.gs` and `Reports.gs` belong to the same project. Google Sheets stores application records; Google Drive stores linked files; Gemini is used for clinical MCQ generation/verification.
- `src/backend/googleAppsScript.ts` is a generated combined source export, not an additional Apps Script file. Keep the report section/insertion markers in the authoritative GAS modules. Run `npm run sync:gas` after any backend edit.
- `server.ts` is the local development server, not a replacement for Apps Script. `src/services/api.ts` handles backend transport, session and caching. Report and learning calculations use existing records and on-demand paths.

## Apps Script maintenance map

| Source | Main responsibilities |
| --- | --- |
| `Code.gs` | API entrypoints/router, shared access/session/authentication, OTP password flow, roster/cache helpers |
| `CneOperations.gs` | Areas, roles, CNE scheduling and recovery, home/admin content, schema setup, system health |
| `CneQuestions.gs` | CNE record/material helpers, AI generation and verification, quota, question storage and comparison, shared participant helpers |
| `CneAssessments.gs` | External identity, QR/post-test, attendance and finalization, delete/interest, Quiz, feedback, rejected-question archive |
| `Reports.gs` | Existing reporting, analytics and deleted archive reporting |

All files share the Apps Script global scope. Functions and globals are not duplicated; do not add imports, exports or another copy of the old Code.gs. The split follows existing complete declaration boundaries, so some shared helpers remain alongside their original neighbours. `scripts/apps-script-source.cjs` is the sole assembly order for development and tests. `npm run sync:gas` regenerates the mirror after an edit. For an existing Version 1.0.7 deployment, Version 1.0.8 requires replacing only CneOperations.gs and updating the existing Web App deployment to a new version. No schema initialization is required. Retain Code.gs, Reports.gs, Script Properties and the existing endpoint.

## Configuration and dependencies

Keep the existing production Script Properties, deployment URL, permissions, database and linked Drive resources. Never publish API keys, secrets, Sheet contents or local `.env` files. The checked-in `.env.example` intentionally contains only `VITE_APPS_SCRIPT_URL=`. Set that frontend endpoint to the existing deployed Apps Script web-app URL; do not put Gemini keys in frontend environment variables.

| Property | Purpose |
| --- | --- |
| `CNE_SPREADSHEET_ID` | Operational database; `SPREADSHEET_ID` is a legacy fallback |
| `QUESTION_BANK_SPREADSHEET_ID` | Required separate spreadsheet containing Question_Index; no fallback |
| `DROPDOWN_SPREADSHEET_ID` | Authoritative employee roster and dropdown source |
| `LEARNING_RESOURCES_ROOT_FOLDER_ID` | Configured root for learning resources |
| `SESSION_SECRET`, `LOGIN_SESSION_SECRET_V2`, `PASSWORD_PEPPER`, `OTP_SECRET` | Existing session, credential and OTP configuration; preserve existing values |
| `GEMINI_GENERATION_API_KEY`, `GEMINI_VERIFICATION_API_KEY` | Separate distinct credentials for the two clinical MCQ stages |
| `GEMINI_API_KEY` | Existing credential for other supported workflows and compatibility paths |
| `GEMINI_MODEL_CONFIG_V3` and related model/health/quota properties | Managed by the existing AI Models interface; do not hand-edit or reset counters during release |

Keep `bun.lock` exactly as verified. Do not regenerate it or change dependency versions as part of this release. Use the project dependency manager and frozen lockfile where supported. The existing React, Vite and TypeScript dependencies are unchanged. Use the same Node/toolchain as the accepted build.

## Business rules and data integrity

- Permanent CNE IDs; canonical seven CNE types and Scheduled/Completed/Canceled states. Retry a single logical creation using its original receipt. Retrospective partial saves resume attendance against the original ID. Pending creation recovery is scoped to the initiating account/browser; do not create another CNE blindly when a response is uncertain.
- Internal employee identity is unchanged. New external participants use normalized name plus email; preserve historical IDs and reject ambiguous historical matches. External resource-person names remain plain strings.
- Confirmed attendance and post-test completion are separate measures. Valid percentages are finite numbers from 0 to 100; blank/invalid scores are excluded, genuine zero is included. Use eligible attendance for completion only where eligibility is available. Pass rate uses valid scored assessments and the existing assessment rules. Do not rewrite historical scores. Finalization rules are unchanged.
- Attendance corrections require an authorized operation and reason. `Attendance_Corrections` records correction state and participant details; pending writes must not be shown as confirmed. Ordinary QR attendance does not add correction history.
- CNE question cards are individually collapsed; the My Questions section stays visible. Preserve the verified AI original before the first content edit, keep the latest saved version in `Post_Test_Questions`, and do not create a new copy for each edit. Unmodified AI questions retain one copy. Historical missing originals cannot be reconstructed. Existing non-AI question version behaviour is retained.
- Historical question-level analysis uses recorded answer keys and excludes ambiguous or incomplete submissions. CNE question wording is available only when the historical key matches a locked question record. Quiz analysis uses recorded correctness, not the current bank key; latest 500 attempt records are examined, with truncation disclosed. Older topic metadata may be unspecified. Practice does not alter scored history, rankings or institutional reports.
- Question feedback and application suggestions require explicit user submission; authorized review never automatically changes clinical answers. Review data is retrieved on request. Bookmarks (500 IDs) and named report presets (30) are account-specific browser storage; no cross-device sync. Presets save configuration rather than report rows; account-specific employee searches and session selections may be retained; transient drill-down scopes and raw records are excluded.
- Report Explorer keeps its existing rules: valid employees and relevant employment period, separate teaching and participant credit, full credit for each resource person, verified posting when available, completion versus valid scoring, and user-supplied target hours when used. Multiple Kayakalp assignments receive full per-module credit while overall totals deduplicate. Quality indicators describe only the loaded reporting period; unavailable data is not zero.

## AI pipeline and runtime performance

The existing V2.7/V2.7R clinical generation protocol and reference revision are independent of the application version. PREPARE → GENERATE → VERIFY → SAVE remains the workflow. Separate credentials, independent verifier, blind payload, partial acceptance, educator review, existing quota/fallback behavior and rejected-question archive are unchanged. The fixed effective roster in CneQuestions.gs is retained. System Health → AI Models displays separate generation/verification eligibility; run the existing compatibility checks with each credential. Discovery alone does not prove eligibility or successful generation. Do not select or introduce an outside-roster model without a reviewed backend change supported by live evidence. Do not reset quotas, disable thinking, change prompts or add provider requests solely for version numbering. AI-generated content requires educator review; automated checks are not clinical certification.

The existing short-lived and shared browser/cache policies are retained. No new ordinary page API calls, periodic polling, automatic detailed analytics, or routine Sheet reads were added for optional Version 1.0 features. Open history, comparison, learning analysis, feedback review and Full Diagnostics explicitly to retrieve details. Report quality uses the loaded snapshot. Full Diagnostics is read-only and bounded (25,000 rows per examined table and up to 20 example findings); Quick Check keeps its existing scan behavior. External changes may require explicit refresh or TTL expiry. Use the existing System Health timing panel to compare live cold/warm requests; local tests do not measure production latency.

## Verification and maintenance

Principal verification files in `scripts/`:

- `verify-app.js`: full core/focused regression runner, isolated embedded checks, performance/auth/timezone checks and dispatch to consolidated suites.
- `verify-suites.cjs`: readable individual test factories; their stable historical names identify coverage, not the application release. All existing cases are retained. Each formerly standalone suite still runs in a separate Node process. `--list` shows named suites. The optional historical benchmark is retained but is not run by normal verification.
- `verify-build.cjs`: validates the actual Vite build manifest, release marker, reachable chunks, Quiz contract and installer exclusion.

The source assembly, UI style source, build attachment exclusion and sync utilities are separate because they are dependencies/tooling rather than verification suites. Three independent test fixtures and the test-retirement history are retained. The registry preserves the independent historical scorer oracle. Version 1.0 does not remove assertions simply because they have old release labels.

Run in order; stop on failure:

```sh
npm run verify:stabilization
npm run verify:popup
npm run verify:visual
npm run verify:stage1
npm run verify:stage2
npm run verify:stage3
npm run verify:stage4
npm run lint
npm run build
npm run verify
npm run verify:cleanup -- --dist
```

Use `npm run verify:suites` to list consolidated named checks, `node scripts/verify-suites.cjs <suite-key>` to run one, or existing `npm run verify:timezone`, `npm run verify:security`, `npm run verify:performance`, etc. The optional historical AI benchmark uses synthetic cases; never pass `--live` unless deliberately authorizing provider calls and cost. Do not run it as part of normal verification.

## Version 1.0.8 production runbook — manual acceptance, not automatic deployment

### Configuration and onboarding

- [ ] Confirm the exact installer manifest, lint, stabilization, complete regression and build commands all pass; archive the verified source and built `dist/`.
- [ ] Confirm `VITE_APPS_SCRIPT_URL` is the existing production `/exec` endpoint with correct deployment access. Missing/invalid configuration is an error, not a successful empty dataset. Test development preview separately. Verify a real successful Home retrieval, failure, Retry, and previously cached data with its retrieval/freshness indication. Do not use an intentionally broken production endpoint for real users.
- [ ] Confirm both spreadsheet IDs, `Officers data` tab in the separate roster spreadsheet, active staff identifiers, roles and ward assignments. Review existing schema via System Health. Do not create new tabs, rerun setup, migrate accounts or change existing IDs unless a genuine missing configuration is established and the administrator authorizes it.
- [ ] Preserve session secrets, pepper, password versions, and other existing Script Properties. Do not expose keys in logs or frontend config. Check the configured Drive root and actual access to linked files using the deploying account. Check available email quota and OTP delivery; phase onboarding within actual quota. Never send real user OTPs or seed shared passwords for testing.
- [ ] For AI generation, confirm distinct generation and verification credentials in the existing Script Properties. In System Health → AI Models, inspect the effective fixed roster and run discovery/compatibility for both stages separately; test a small generation and independent verification on an authorized test CNE. Check accepted/rejected counts, clinical accuracy, keys and rationales with educator review. Do not change model roster, downgrade models or reset quota based on assumptions; model availability remains unverified until live tests.
- [ ] Institutional content review: `src/services/initialData.ts` and `CneOperations.gs` contain default policy text (20 annual CNE hours, double resource-person credit, certificate/annual-summary availability and attendance/leave conditions). Review actual Quick Links/Portal Content displayed in production against approved institutional rules and correct through existing admin content controls if needed. This release does not overwrite approved content or change reporting calculations. Do not imply these defaults constitute approved institutional policy.

### Backup, restore and rollback

- [ ] Before rollout, make dated administrator-controlled backups of the operational spreadsheet and separate roster, Apps Script project/version and linked Drive resources (including permissions/file mappings). Preserve Script Properties securely, separately from source archives. Keep existing deployment identifiers and a copy of the last working frontend artifact. A source ZIP alone is not a data backup.
- [ ] Schedule or manually perform daily database backups according to institutional policy; retain a bounded set of daily/weekly copies. Verify backups are readable, access-restricted, complete and reconciled against record counts/IDs. Do not include credentials in public archives. This release adds no backup job, polling or routine Sheet reads.
- [ ] Test restoration to an isolated copy using test configuration only. Validate tabs, header mappings, CNE IDs, participant counts, sample scores, audit/correction records and linked files. Never restore over a working production database merely to test recovery.
- [ ] Deploy verified `dist/` to a preview or controlled pilot first, using the existing compatible endpoint. Version 1.0.8 requires the matching backend modules before pilot acceptance (only CneOperations.gs changes relative to Version 1.0.7); retain the prior frontend and backend version for rollback. If a critical issue occurs, stop rollout, preserve evidence and revert the frontend to the previous verified artifact. Do not roll back database writes or delete records automatically. Coordinate any future backend rollback separately; source rollback is not data rollback.

### System Health and live acceptance (record actual outcome and device)

- [ ] Full Diagnostics: required tabs/headers, duplicate active CNE/participant IDs, active/archive overlap, orphan participants, invalid scores, incomplete creation receipts and pending corrections. Review every warning or `NOT_CHECKED`; the scan is bounded at 25,000 rows per examined table and a limited number of examples. Independently review unsampled data when necessary. Check email availability and existing timing diagnostics, not fabricated success.
- [ ] Desktop, Android Chrome and iPhone Safari: login/admin/ordinary staff/area-incharge permissions, logout across tabs, password recovery, navigation and Back/Escape. Check partial-answer Post-Test Review/Confirm, repeated taps and slow submission, busy/uncertain response recovery, and correct final result. For dirty workspace test Continue editing, Discard & Leave, nested popup, mobile/browser Back, pending mutation guard and focus. Native tab/window close uses existing browser unload guard where supported; no claim of custom dialog control over browser shutdown.
- [ ] Test account only: Central, Ward-Level and retrospective scheduling, duplicate creation protection and retry/recovery, Calendar/Schedule consistency, attendance correction, QR internal and external participant workflows, finalization and archive. Verify actual rows and IDs. Test concurrent submissions with 5–10 users, then 25/representative class size; reconcile every record and investigate lock/timeouts before scaling.
- [ ] Quiz practice/scored attempts, mobile Save & Submit result, interrupted attempt recovery, ordered-response up/down controls, images, My Records and feedback. Test mobile touch targets, Schedule filters and compact Home leadership expansion. Record reproducible problems, not speculative redesign.
- [ ] Reports: compare known date range totals to actual Sheet sample; test staff/resource charts, Smart Fit after Custom Stretch, all chart modes, saved layout isolated to each account, table swipe, column resize, exports, split layout, fullscreen and nested Close/Back. Recreate old shared layouts under the correct account. Existing account-specific named reports remain supported.
- [ ] Use timing diagnostics to compare cold/warm navigation, retrieval, submission and AI stage durations. No new polling or performance thresholds assumed. Record actual failures and retriable errors. Review employee feedback after a small controlled pilot. Open institutional access only after responsible administrator signs off; freeze features and correct reproducible defects.

## Canonical operational Sheet schema

The following list is derived from `CNE_SHEET_HEADERS` plus `CNE_AI_REJECTED_HEADERS_` (28 supported tabs). Header matching is canonical; the administrator Verify Sheets workflow is the authority for supported schema changes. The independent dropdown/roster and staff-count sources are not included here. Extra live tabs may exist and are not automatically deleted. The application release does not change the Stage 4 schema.

| Sheet | Canonical columns |
| --- | --- |
| `Area` | `Area`, `Status`, `Created_At` |
| `Audit_Log` | `Timestamp`, `Action`, `Employee_ID`, `Details`, `Status` |
| `Question_Feedback` | `Feedback_ID`, `Timestamp`, `Employee_ID`, `Question_ID`, `Question_Version`, `Source`, `Attempt_ID`, `Category`, `Comments`, `Reference_URL`, `Status`, `Admin_Response`, `Reviewed_By`, `Reviewed_At` |
| `App_Suggestions` | `Suggestion_ID`, `Timestamp`, `Employee_ID`, `Category`, `Page`, `Suggestion`, `Status`, `Admin_Response`, `Reviewed_By`, `Reviewed_At` |
| `AI_Question_Originals` | `CNE_ID`, `Question_ID`, `Original_JSON`, `Preserved_At`, `Preserved_By` |
| `Attendance_Corrections` | `Correction_ID`, `Timestamp`, `CNE_ID`, `Participant_ID`, `Participant_Name`, `Employee_or_External_ID`, `Action`, `Previous_Status`, `New_Status`, `Reason`, `Corrected_By`, `Commit_State` |
| `Auth_Credentials` | `Employee_ID`, `Password_Hash`, `Password_Salt`, `Password_Version`, `Password_Created_At`, `Password_Changed_At`, `Last_Login_At`, `Account_Status`, `Failed_Login_Count`, `Locked_Until`, `Created_At`, `Updated_At` |
| `Clinical_Insights` | `Insight_ID`, `Image_Drive_File_ID`, `Display_Order`, `Status`, `Override_Date`, `Created_At`, `Created_By`, `Updated_At` |
| `Deleted_Archive` | `CNE_ID`, `Topic`, `Area`, `From_Date`, `To_Date`, `Duration`, `Internal_Resource_Person_IDs`, `Mode_of_Teaching`, `Description`, `Status`, `CNE_Type`, `External_Resource_Persons`, `Admin_Remarks`, `Remarks`, `Created_At`, `Created_By`, `Coverage_Areas_Snapshot`, `Total_Allotted_Staff`, `Internal_Attendance_Count`, `Attendance_Percentage`, `Post_Test_Outcome_Percentage`, `Coverage_Finalized_At`, `Deleted_At`, `Deleted_By`, `Delete_Reason`, `Participating_Wards`, `Ward_Level_Submission_ID`, `Ward_Level_Submission_Digest`, `Ward_Level_Submission_Count`, `Kayakalp_Module` |
| `Interest_Registrations` | `CNE_ID`, `Employee_ID`, `Employee_Name`, `Designation`, `Interest_Status`, `Interested_At`, `Updated_At` |
| `Post_Test_Questions` | `CNE_ID`, `Question_ID`, `Question_Text`, `Option_A`, `Option_B`, `Option_C`, `Option_D`, `Correct_Option`, `Explanation`, `Is_Finalized`, `Is_Locked`, `Created_At`, `Created_By`, `Authoritative_Source`, `Status`, `Question_Type`, `Image_Drive_File_ID` |
| `CNE_Participants` | `Participant_ID`, `CNE_ID`, `Employee_ID`, `Participant_Name`, `Participant_Type`, `Designation`, `Attendance_Status`, `Attendance_Source`, `Post_Test_Status`, `Post_Test_Response_ID`, `Post_Test_Answers_JSON`, `Post_Test_Score`, `Post_Test_Total`, `Post_Test_Percentage`, `Post_Test_Submitted_At`, `Post_Test_Questions_JSON`, `Post_Test_Result`, `Created_At`, `Created_By` |
| `Quiz_Attempts` | `Attempt_ID`, `Employee_ID`, `Employee_Name`, `Units_JSON`, `Question_IDs_JSON`, `Question_Count`, `Status`, `Started_At`, `Updated_At`, `Completed_At`, `Correct_Count`, `Wrong_Count`, `Percentage`, `Result_JSON`, `Answers_Encoded`, `Committed_Count` |
| `CNE_Schedule` | `CNE_ID`, `Topic`, `Area`, `From_Date`, `To_Date`, `Duration`, `Internal_Resource_Person_IDs`, `Mode_of_Teaching`, `Description`, `Status`, `CNE_Type`, `External_Resource_Persons`, `Admin_Remarks`, `Remarks`, `Created_At`, `Created_By`, `Coverage_Areas_Snapshot`, `Total_Allotted_Staff`, `Internal_Attendance_Count`, `Attendance_Percentage`, `Post_Test_Outcome_Percentage`, `Coverage_Finalized_At`, `Participating_Wards`, `Ward_Level_Submission_ID`, `Ward_Level_Submission_Digest`, `Ward_Level_Submission_Count`, `Kayakalp_Module` |
| `AI_Quota` | `CNE_ID`, `Topic`, `Attempts_Used`, `Max_Quota`, `Last_Attempt_At`, `Last_Generated_By`, `Reservation_Token`, `Reserved_Until`, `Last_Committed_Token` |
| `QR_Tokens` | `QR_Token`, `CNE_ID`, `Created_At`, `Created_By`, `Status` |
| `Material_List` | `CNE_ID`, `Topic`, `Reference_Text_Clinical_Guides`, `Updated_At`, `Updated_By`, `Drive_File_ID`, `File_Name`, `File_Type`, `Resource_Person_Name`, `File_Size` |
| `Library` | `Resource_ID`, `Source_Type`, `Resource_Title`, `Drive_File_ID`, `Author_Organization`, `License`, `Version`, `File_Type`, `Active`, `Indexed_At`, `Updated_At` |
| `Question_Index` | `Question_ID`, `Unit`, `Topic`, `Clinical_Search_Tags`, `Question_Type`, `Question_Text`, `Option_A`, `Option_B`, `Option_C`, `Option_D`, `Option_E`, `Option_F`, `Correct_Answer`, `Explanation_Rationale`, `Verification_Status`, `Image_Drive_File_ID`, `Response_Format` |
| `Gallery` | `Image_ID`, `Title`, `Description`, `Date`, `Drive_File_ID`, `Image_URL`, `Uploaded_By`, `Uploaded_At`, `Status` |
| `News_Events` | `Event_ID`, `Title`, `Category`, `Date`, `Summary`, `Full_Content`, `Status`, `Created_At`, `Created_By`, `Is_Important`, `Blink_Attention` |
| `OTP_Verification` | `Challenge_ID`, `Purpose`, `Principal_Type`, `Principal_ID`, `Email`, `OTP_Hash`, `Expires_At`, `Attempts`, `Max_Attempts`, `Resend_Available_At`, `Verified_At`, `Consumed_At`, `Status`, `Created_At`, `Updated_At` |
| `Portal_Content` | `Section`, `Key`, `Value`, `Updated_At`, `Updated_By` |
| `Quick_Links` | `ID`, `Title`, `Description`, `Icon_Name`, `Target`, `Badge`, `Action_Type`, `URL`, `Modal_Title`, `Modal_Body`, `Status`, `Sort_Order`, `Updated_At`, `Updated_By` |
| `Role` | `Employee_ID_No`, `Name_of_the_Officers`, `Designation`, `Role`, `Department_Area` |
| `Teaching_Mode` | `Mode_Name`, `Status`, `Updated_At` |
| `Kayakalp_Modules` | `Module_ID`, `Module_Name`, `Status`, `Display_Order`, `Updated_At` |
| `AI_Rejected_Questions` | `Archive_ID`, `Archived_UTC`, `Run_ID`, `CNE_ID`, `Topic`, `Slot`, `Question`, `Option_A`, `Option_B`, `Option_C`, `Option_D`, `Generator_Key`, `Verifier_Key`, `Rationale_A`, `Rationale_B`, `Rationale_C`, `Rationale_D`, `Objective`, `Generator_Level`, `Verifier_Level`, `Item_Verdict`, `Category`, `Severity`, `Item_Findings`, `Verifier_Reason`, `Batch_Reason`, `Batch_Findings`, `Batch_Category`, `Batch_Severity`, `Rejection_Type`, `Generation_Model`, `Verification_Model`, `Prompt_Version`, `Reference_Revision`, `Reference_Sources`, `Rejection_Stage`, `Attempt_ID` |

Historical test retirement documentation is retained in the archived Version 1.0.8 TESTFIX source backup.

### Historical designation maintenance retired

Version 1.0.8 removes the three optional editor-only designation backfill functions; existing records were corrected manually. No historical migration or property changes are performed. Preserve the Version 1.0.7 participant and finalization fixes. If a previous approval property exists, remove only that obsolete property manually.

Manual acceptance: create a Central and Ward-Level CNE, enter internal/external manual attendance, verify Post-Test completion, then finalize with original Admin_Remarks intact and finalization summary in Audit_Log. Create an Unscheduled CNE using employees with different actual designations and one with no recorded designation; test recovery on a separate copy. Confirm all 27 schedule and 19 participant fields, unique IDs, scores, attendance sources, no extra routine calls and no new columns.

### Version 1.0.9 — In-app question feedback correction
Administrator Review retrieves only the reported question content, options, answer, explanation and existing image (read-only). Edit only these text fields; metadata, source, ID and format/scoring remain fixed. Save Review Only, Save Correction, or Save & Resolve. A confirmed correction stores before/after content in Audit_Log and advances the system Updated_At timestamp. Existing Quiz_Attempts and CNE Post-Test rows are untouched, with no new attempt/history checks. Existing key-hash checks can reject an active attempt or a historical detailed review after keys/options change; recorded scores remain intact. No automatic AI calls. Verify with an isolated test bank and feedback report before deployment.

### Version 1.0.10 — 17-column Question Bank
Clinical_Search_Tags is a JSON array of exactly two strings: [subtopic, clinical keywords]. Preserve independent search weights. EXACT_MATCH is fixed. Explicit Response_Format is required. Back up and migrate offline before Verify Sheets; mixed legacy/new schemas are rejected. PDF pages, figure references, legacy formats and timestamps belong in offline QA. Question corrections retain IDs and use Audit_Log. No live data migration is performed by the installer.

### Version 1.0.11 — Post-Test format expansion
Append Option_E, Option_F, Response_Format to Post_Test_Questions (20 columns). Question_Index remains 17 columns. Historical blank response format is SINGLE_SELECT; bank format must be explicit. Post-Test supports A–F, SINGLE_SELECT and MULTI_SELECT, exact-set one-point scoring, 60% pass threshold; ordered response is excluded. Gemini generation remains V2.7/V2.7R four-option single-select. Back up and add headers before deploying. No historical score rewrite.

### Version 1.0.12 — Clean Production Edition (Post-Test)
For an undeployed installation with no pre-1.0.11 Post-Test records. Run Admin Verify Sheets on the updated backend; it safely creates or appends the required headers. No manual Post_Test_Questions header edits or migration scripts. Strict explicit SINGLE_SELECT/MULTI_SELECT is required, including stored review snapshots; missing/unsupported formats and old snapshots are rejected, not inferred. AI saves explicitly set SINGLE_SELECT without altering Gemini V2.7/V2.7R prompts. Only current 13-field AI original snapshots are supported. Preserve first verified originals, immutable submitted scores, locking, identity, recovery, and question analysis. No live writes/deployment by installer; Question_Index remains 17 columns and Post_Test_Questions remains 20 columns. If any legacy records actually exist, stop and use a compatible migration instead of clearing data.

### Version 1.0.13 — Dedicated Question Bank Database
Create a separate private Google spreadsheet and set QUESTION_BANK_SPREADSHEET_ID (ID only) in Apps Script Project Settings. The executing account needs edit access. Keep all other properties unchanged. Admin Verify Sheets preflights both spreadsheets and creates/verifies Question_Index only in the separate spreadsheet. Copy existing 17-column records, IDs, status, tags and image IDs without changing values; do not delete the old main tab until validation and backup. Verify Sheets never moves or deletes records. Old main Question_Index is ignored and reported for review. Quiz and post-test import share the external bank; quiz attempts, post-test questions and results, feedback and audit logs remain operational. Summary cache is source-specific; answer keys are read live. Full System Health checks the bank separately; routine health does not open it. No added routes, polling, dependencies or question data reads. No automatic deployment.

### Version 1.0.14 — Staff Count Database Simplification
The sole staff-count source is the main `CNE_SPREADSHEET_ID`, tab `Emp_Count`, columns A:B. Column A is the exact ward name (case/whitespace-normalized), B is the non-negative whole-number allotted staff count. Recommended headers A1=Area, B1=Final Total; recognized headers or headerless rows are accepted. No external staff-count spreadsheet fallback. Completely blank rows are ignored; no valid rows, duplicate ward names, formula errors, or partially missing/invalid data rows make the snapshot unavailable and block fresh staffing-dependent scheduling. A ward entirely absent from an otherwise valid master retains the existing individual missing-count zero policy. Existing totals and reports are not recalculated. Admin Verify Sheets reports the manually managed tab read-only (no creation or header changes); full System Health checks the same source. Retain existing 60-second display cache, new source-specific key and fresh save-time validation. After user-controlled deployment and live acceptance, remove the obsolete `CNE_STAFF_COUNT_SPREADSHEET_ID` property; leave all other properties unchanged.
