# CNE Management System — Version 1.0.2

Version 1.0.2 improves navigation, action feedback and retry handling; Version 1.0.1 was a frontend UI consistency release. Attendance tools use a More menu; AI versions open in a comparison dialog; My Progress includes learning tools; question controls are compact header icons; Feedback & Suggestions is a navigation item; Admin Content contains a Feedback tab; saved reports and data quality use existing report controls. No Apps Script business-logic, Sheet schema, dependency or scoring changes. Maintenance split: the former Code.gs is now four physical source modules with an exactly reproducible combined body. The frontend API transport retains the same timeouts and retry policy, extending the abort timer through response-body parsing.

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

All files share the Apps Script global scope. Functions and globals are not duplicated; do not add imports, exports or another copy of the old Code.gs. The split follows existing complete declaration boundaries, so some shared helpers remain alongside their original neighbours. `scripts/apps-script-source.cjs` is the sole assembly order for development and tests. `npm run sync:gas` regenerates the mirror after an edit. No change to the live application release number, API, cache policy, schema or deployment URL is required for this maintenance-only split. No need to run Verify Sheets again if Version 1.0 is already initialized. Keep a backup of the original complete backend for rollback; to roll back, remove the three newly added modules and restore the original monolith before redeploying.

## Configuration and dependencies

Keep the existing production Script Properties, deployment URL, permissions, database and linked Drive resources. Never publish API keys, secrets, Sheet contents or local `.env` files. The checked-in `.env.example` intentionally contains only `VITE_APPS_SCRIPT_URL=`. Set that frontend endpoint to the existing deployed Apps Script web-app URL; do not put Gemini keys in frontend environment variables.

| Property | Purpose |
| --- | --- |
| `CNE_SPREADSHEET_ID` | Operational database; `SPREADSHEET_ID` is a legacy fallback |
| `DROPDOWN_SPREADSHEET_ID` | Authoritative employee roster and dropdown source |
| `CNE_STAFF_COUNT_SPREADSHEET_ID` | Staff-count source where configured |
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
- Question feedback and application suggestions require explicit user submission; authorized review never automatically changes clinical answers. Review data is retrieved on request. Bookmarks (500 IDs) and named report presets (30) are account-specific browser storage; no cross-device sync. Presets save configuration rather than report rows; employee-specific searches and drill-down selections are excluded.
- Report Explorer keeps its existing rules: valid employees and relevant employment period, separate teaching and participant credit, full credit for each resource person, verified posting when available, completion versus valid scoring, and user-supplied target hours when used. Multiple Kayakalp assignments receive full per-module credit while overall totals deduplicate. Quality indicators describe only the loaded reporting period; unavailable data is not zero.

## AI pipeline and runtime performance

The existing V2.7/V2.7R clinical generation protocol and reference revision are independent of the application version. PREPARE → GENERATE → VERIFY → SAVE remains the workflow. Separate credentials, independent verifier, blind payload, partial acceptance, educator review, existing quota/fallback behavior and rejected-question archive are unchanged. Model priorities are configured through System Health → AI Models; compatibility tests and provider limits remain authoritative. Do not reset quotas, disable thinking, change prompts or add provider requests solely for version numbering. AI-generated content requires educator review; automated checks are not clinical certification.

The existing short-lived and shared browser/cache policies are retained. No new ordinary page API calls, periodic polling, automatic detailed analytics, or routine Sheet reads were added for optional Version 1.0 features. Open history, comparison, learning analysis, feedback review and Full Diagnostics explicitly to retrieve details. Report quality uses the loaded snapshot. Full Diagnostics is read-only and bounded (25,000 rows per examined table and up to 20 example findings); Quick Check keeps its existing scan behavior. External changes may require explicit refresh or TTL expiry. Use the existing System Health timing panel to compare live cold/warm requests; local tests do not measure production latency.

## Verification and maintenance

Three verification files remain in `scripts/`:

- `verify-app.js`: full core/focused regression runner, isolated embedded checks, performance/auth/timezone checks and dispatch to consolidated suites.
- `verify-suites.cjs`: readable individual test factories; their stable historical names identify coverage, not the application release. All existing cases are retained. Each formerly standalone suite still runs in a separate Node process. `--list` shows named suites. The optional historical benchmark is retained but is not run by normal verification.
- `verify-build.cjs`: validates the actual Vite build manifest, release marker, reachable chunks, Quiz contract and installer exclusion.

The source assembly, UI style source, build attachment exclusion and sync utilities are separate because they are dependencies/tooling rather than verification suites. Three independent test fixtures and the test-retirement history are retained. The registry preserves the independent historical scorer oracle. Version 1.0 does not remove assertions simply because they have old release labels.

Run in order; stop on failure:

```sh
npm run sync:gas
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

## Final production deployment checklist

1. Confirm the exact final installer manifest and all AI Studio lint, build and regression checks. Keep a copy of the currently deployed backend/frontend, the accepted project archive and an administrator-controlled database backup before migration. This is a manual precaution; Version 1.0 does not introduce an automated backup feature. Preserve existing Script Properties separately and linked Drive assets where needed.
2. In the existing Apps Script project replace the old monolithic `Code.gs` with the new smaller `Code.gs`; create `CneOperations.gs`, `CneQuestions.gs` and `CneAssessments.gs` and paste their corresponding complete contents. Retain unchanged `Reports.gs`. Save all five together before deploying; never deploy an incomplete set or leave a duplicate copy of the old monolith. Do not paste the generated combined mirror as an additional file. Deploy a new version of the existing web-app deployment (preserve the endpoint and execution/access settings).
3. Use the compatible Version 1.0 frontend with the same Apps Script endpoint. Before reopening ordinary use, sign in as admin and run Admin Content → Verify Sheets once. Inspect the schema report; it should create the four new tabs if absent and retain existing rows and extra columns. Do not manually delete or reorder data. Stop if schema verification reports an error. `AI_Rejected_Questions` is an existing supported tab, not one of the four new tabs.
4. Smoke-test login/logout, Central and Ward-Level CNE creation, retrospective recovery, external OTP/identity, attendance correction history, CNE post-test, individual question cards, original comparison, Quiz scored submission/recovery, practice, learning analysis, feedback and suggestions, report presets, report retrieval/exports, Quick Check and Full Diagnostics. Use an isolated test record and test account where feasible. Test desktop and mobile. Verify cache behavior and cold/warm timings without increasing routine requests.
5. Publish the verified frontend `dist/` on Cloudflare Pages in coordination with the backend update; if using a preview deployment for migration/testing, move to the normal production URL after acceptance. Avoid intermediate mixed-version usage. Retain previous source/deployment for rollback; if rollback is necessary, coordinate the frontend and backend. New schema tabs and records must not be deleted automatically. A source rollback is not a data rollback.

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
| `Question_Index` | `Question_ID`, `Unit`, `Topic`, `Subtopic`, `Clinical_Keywords`, `Question_Type`, `Question_Text`, `Option_A`, `Option_B`, `Option_C`, `Option_D`, `Option_E`, `Option_F`, `Correct_Answer`, `Explanation_Rationale`, `Question_PDF_Page`, `Image_Table_Reference`, `Verification_Status`, `Updated_At`, `Image_Drive_File_ID`, `Original_Question_Format`, `Response_Format`, `Scoring_Method` |
| `Gallery` | `Image_ID`, `Title`, `Description`, `Date`, `Drive_File_ID`, `Image_URL`, `Uploaded_By`, `Uploaded_At`, `Status` |
| `News_Events` | `Event_ID`, `Title`, `Category`, `Date`, `Summary`, `Full_Content`, `Status`, `Created_At`, `Created_By`, `Is_Important`, `Blink_Attention` |
| `OTP_Verification` | `Challenge_ID`, `Purpose`, `Principal_Type`, `Principal_ID`, `Email`, `OTP_Hash`, `Expires_At`, `Attempts`, `Max_Attempts`, `Resend_Available_At`, `Verified_At`, `Consumed_At`, `Status`, `Created_At`, `Updated_At` |
| `Portal_Content` | `Section`, `Key`, `Value`, `Updated_At`, `Updated_By` |
| `Quick_Links` | `ID`, `Title`, `Description`, `Icon_Name`, `Target`, `Badge`, `Action_Type`, `URL`, `Modal_Title`, `Modal_Body`, `Status`, `Sort_Order`, `Updated_At`, `Updated_By` |
| `Role` | `Employee_ID_No`, `Name_of_the_Officers`, `Designation`, `Role`, `Department_Area` |
| `Teaching_Mode` | `Mode_Name`, `Status`, `Updated_At` |
| `Kayakalp_Modules` | `Module_ID`, `Module_Name`, `Status`, `Display_Order`, `Updated_At` |
| `AI_Rejected_Questions` | `Archive_ID`, `Archived_UTC`, `Run_ID`, `CNE_ID`, `Topic`, `Slot`, `Question`, `Option_A`, `Option_B`, `Option_C`, `Option_D`, `Generator_Key`, `Verifier_Key`, `Rationale_A`, `Rationale_B`, `Rationale_C`, `Rationale_D`, `Objective`, `Generator_Level`, `Verifier_Level`, `Item_Verdict`, `Category`, `Severity`, `Item_Findings`, `Verifier_Reason`, `Batch_Reason`, `Batch_Findings`, `Batch_Category`, `Batch_Severity`, `Rejection_Type`, `Generation_Model`, `Verification_Model`, `Prompt_Version`, `Reference_Revision`, `Reference_Sources`, `Rejection_Stage`, `Attempt_ID` |

For historical test removals and retained coverage, see `scripts/TEST_RETIREMENT_HISTORY.md`.
