# ZIP 51 cleanup and test migration

Baseline: independently verified ZIP 50 (164 tracked files). Scope is removal of demonstrably retired production implementations, not a rewrite or performance architecture change.

## Removed runtime contracts

- `getCNECalendarMonth` and `getCNESchedulePage`: superseded by shared `getCNEScheduleAll`; retain `getCNEScheduleById`, local date/status/search/pagination, and field redaction.
- `getLearningResource`: superseded by `getReferenceMaterial`, which returns notes and file metadata. Upload, download, listing and deletion remain.
- `getQuizHome`: superseded by `getQuizHomeCore` and `getQuizHomeDashboard`.
- `getQuizPracticeQuestion`: superseded by `getQuizPracticeBatch`.
- `getCNEAttendanceSessions` and `getCNEAttendanceAnalysis`: belonged only to the retired standalone Attendance Analysis component. Retain the active Reports & Statistics Attendance Analysis preset and the admin-protected legacy bookmark redirect.
- Retired clinical material relevance taxonomy and two scoring functions. ZIP 36 already retired their requirements. Retain active topic-based AI workflows and clinical terminology.
- Old Question Bank scorer is preserved unchanged in `scripts/fixtures/zip48-bank-scorer.js.txt` solely as an independent ZIP 49 ranking oracle; it is not deployed.

## Verification changes

The security/public-cache and material authorization checks now target the active combined material endpoint. Six embedded Schedule/Calendar cases exercise the shared dataset instead of obsolete server-side page/month endpoints; existing actual frontend local filtering and sorting tests remain. Two focused tests for retired server sorting/pagination helpers were retired because the existing actual local memo tests cover current ordering/filtering/pagination. The older Quiz scenario composes the actual split Home responses and checks the first question returned by Practice Batch. Existing batch behavior tests remain. Two focused standalone Attendance Analysis UI/backend tests were retired; the navigation/protected replacement test now asserts removal and retains the legacy bookmark checks. Active report transport, aggregation, identity, archive and time zone tests are unchanged. Historical integrity hashes and test file lists are updated only for approved cleanup. Embedded suite SHA-256 values updated for changed source. No tests assert that removed endpoints are still supported.

## Dependency and housekeeping review

AST audit: 15 named backend functions removed (12 Code.gs, 3 Reports.gs), 115 remaining routed actions, 496 remaining named backend functions (470 Code.gs, 26 Reports.gs), 495 non-router bodies byte-identical to ZIP 50, 103 directly named frontend executeAction/cachedRead actions all routed. No duplicate top-level backend function definitions. Only entry points doGet/doPost and the manually callable cleanupCompletedCneAiJobs lack inbound function calls; all retained. No claim of observing externally configured triggers or old frontend clients. Manual maintenance and live legacy Gemini property compatibility remain.

Frontend lexical audit: 39 candidate unused imported bindings (mainly retired icons), 47 exported names without direct cross-file references (many used locally or by tests), zero top-level non-exported named function declarations with no other lexical occurrence. TopToolbar is not mounted but is still a historical test reference. These are not proof of safe removal of all candidates; no broad unrelated deletions or refactors. Duplicate bounded-read helpers serve different access patterns (display-value selection vs at-most-four Question Bank ranges with density fallback), so no consolidation forced. Source size is not evidence of latency improvement.

Production Vite build hook strips only known installation TXT filename pattern from output assets/aistudio, leaves originals and unrelated files untouched. Test helper with temporary fixture; run `node scripts/zip51-cleanup-checks.cjs --dist` after actual build to verify the generated production output. Local preview and private workspace assets are not removed. No advanced security, schema, settings, or deployment URL changes.

Deploy both authoritative Apps Script files together as a new version of existing Web App. Do not leave an old Reports.gs or deploy the old combined mirror as an extra GAS file. Older clients calling intentionally removed API actions must refresh/update; external callers or triggers cannot be verified from an archive.
