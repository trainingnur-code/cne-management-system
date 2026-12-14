# Historical test retirement record

This is historical provenance, not the current application version.

# ZIP36 test migration

Retired legacy source-bound material extraction, index, visual-evidence, blueprint, answer-repair and partial-batch behaviors; these named assertions are no longer part of the supported runtime contract. Mixed tests were updated to check retained file validation, access, five-question atomic commit and schema protection. The old material-AI dedicated script and same-model transport retry smoke checks were replaced by ZIP35 and ZIP36 dedicated checks. Existing general Quiz, authentication, reporting and timezone checks are retained. These changes do not certify AI-generated clinical content.

## Explicitly retired named cases
- Material_Index header guard accepts extra or reordered columns by name
- Reordered Material_Index writes match named headers and preserve extra columns
- Separated indexes use only current CNE-uploaded material, never library citations
- Server recognizes only stable original AI objective identifiers
- Partial AI save persists one verified Draft without deducting quota
- Replayed partial AI response is idempotent and does not add rows
- Conflicting second answer for same AI objective fails closed
- Four validated AI Drafts do not deduct generation quota
- Fifth validated objective commits exactly one quota allowance with readback
- Existing AI partial session retains source token and missing slot map
- Edited partial AI Drafts retain immutable provenance and resume remaining objectives exactly once
- Partial recovery does not request fresh PLAN or a new reservation token
- Supplementary material rebinds only missing objective evidence to screened active source
- Unrelated supplementary passage cannot replace missing original clinical source
- Previously approved blueprint evidence stays stable across additional-material upload
- Material verification occurs in backend after Generate click, not popup open
- PDF stream text extraction correctly extracts text operands
- Office conversion uses structured Docs/Slides without unsafe ZIP parsers; PDF OCR remains
- Scanned PDFs use automatic OCR fallback and fail closed if OCR is unavailable
- OCR converted Doc is cleaned up and content quality is checked before SUCCESS
- Replacement and duplicate handling selectively manage index rows without clearContents()
- passesClinicalRelevanceGate and CLINICAL_PROCEDURAL_TAXONOMY are present in Code.gs
- Clinical relevance gate filters generic terms and prevents cross-procedural contamination
- BLS relevance requires the question stem to test paediatric resuscitation
- AI source excerpt must exist in the cited section and support the clinical answer
- Clinical contradiction gate rejects answer instructions that reverse cited evidence
- Clinical polarity keeps do-not-delay CPR positive and screens conflicting compression ratios
- Clinical quantity evidence rejects mismatched medication, oxygen and compression values
- Clinical evidence qualifiers reject contrary indications, sequence and speed
- Clinical quantities bind to the correct treatment within mixed-source excerpts
- Clinical prerequisite sequence reversal is rejected
- Failed clinical evidence generation releases reservation without saving or committing quota
- AI prompt and validation require real source excerpts before any persistence
- No uploaded material requires explicit consent before any reservation
- Generation persists through commit once, returns 5 unfinalized questions
- IV synonym: peripheral intravenous catheter insertion accepted
- IV synonym: venous access, vein selection and catheter gauge accepted
- IV unrelated question rejected despite relevant rationale
- Existing BLS question-stem specificity preserved
- Index readability accepts clinical text and refuses noise
- Readable OpenRN passage with isolated PDF artefacts stays eligible
- Index keywords must derive from actual passage only
- Bounded evidence selection preserves primary-source ordering
- Old damaged SUCCESS chunks excluded from retrieval before AI
- Reference reindex verifies replacement and refuses false SUCCESS
- Material-only prompt explicitly prohibits library sources
- Evidence IDs bind a real quote to the exact indexed section
- PDF apostrophe glyph artefacts normalize only for actual quoted passages
- Synonymous clinical phrasing is permitted only with verified indexed evidence
- Clinical contradiction and unsupported doses still fail after source ID matches
- Five-objective plan is source-bound and reserves an evidence ID for every clinical objective
- Uploaded CNE teaching material is the only Gemini generation path
- Exact duplicate question is repaired with one-question schema, not another five-question prompt
- Wrong evidence quotation is replaced without saving an unsupported question
- Repair never accepts incorrect objective-to-source binding
- Nonexistent blueprint evidence ID prevents all generation and persistence
- Duplicated learning objectives are rejected before any MCQ generation
- Repeated unsupported evidence discards invalid objective but retains other validated Drafts
- Clinical contradiction and unsupported quantities still fail against actual cited passage
- New generation preserves evidence validation and quota reservation without library consent
- Short paraphrases of an IV question are rejected, but distinct complications remain separate
- New structured output uses objective binding and a separate one-question repair schema
- Gemini correctOption enum constrains all four accepted answer keys
- Correct-option formatting is normalized only when unambiguous
- Authoritative library citation can use indexed title alone, but not a false title/section
- Formatting-only answer correction and title-only source succeed without a Gemini repair
- Latest audit sequence: fabricated source rejected and corrected answer letter accepted
- Invalid correctOption rejected while retaining separately verified objectives
- Backend repair guidance is issue-specific for all five logged failure codes
- Unsupported clinical quantities and fabricated quotations still fail closed
- Answer-key-only Gemini schema has no writable clinical stem or source fields
- Safe answer-field normalization accepts labels but never guesses ambiguous answers
- Invalid answer-key is repaired without modifying question, options, rationale or source
- Answer-key-only repair cannot force invalid objective into partial validated set
- Gemini overload during a question repair preserves the technical error code
- Exact quote IDs resolve only to literal spans in approved evidence
- Fabricated quote IDs fail closed
- Existing exact verified quotations remain backward compatible
- Verified quote must still support the actual clinical answer
- Planning and generation do not expose blueprint or token in job status
- Completed AI job property is removed; saved status remains briefly available in cache
- Two-stage quota reservation commits once, even after a resume or second finish
- Initial PLAN selects evidence only from indexed current CNE material
- Objective expansion is capped at ten extra passages, never a whole textbook
- All twelve initial evidence IDs remain eligible through FINISH
- Duplicate source IDs and copied source text cannot pad the retrieval budget
- Weak one-word lexical overlap does not qualify as objective evidence
- Better objective evidence may be rebound but unknown evidence never is
- Source diversity favors a second reference when objective score is comparable
- Objective expansion retains clinical passage gate on uploaded material
- Objective search excludes other CNE uploads and stale Drive files
- PLAN remains 12 chunks; FINISH performs one enhanced index retrieval
- Evidence-related validation failures may trigger one bounded alternate-source repair
- Question-repair evidence switch preserves original four-repair budget
- Original clinical citation and answer checks still precede question staging
- Quota and draft-first commit require material and never allow library consent
- Material-only lookup scans CNE IDs, batches relevant rows and avoids loading unrelated passage text
- No current indexed CNE source fails closed without consulting Library_Index
- Unindexed current file fails closed before reading topic passages
- Semantic clinical windows are bounded and preserve complete sentences
- V3 index preserves distinct CKD sections and excludes References/THANK YOU
- V3 index detects actual specialty keywords and no invented unrelated topic
- V3 quality requires more than long generic or single-section text
- V3 reindex never reuses earlier chunk count as a quality shortcut
- V3 index fingerprint and version marker are deterministic
- Evidence selection covers distinct sections before extra passages
- AI retrieval never falls back to library and prioritizes clinical passage
- V3 indexing writes then verifies replacement; failed OCR preserves prior rows
- CNE index uses clinical keywords and narrowed retrieval
- Current successfully indexed material is ready
- Legacy SUCCESS without uploader responsibility cannot bypass indexing guard
- Evidence excludes a different Drive file even for the same CNE
- Legacy false-SUCCESS index requires an explicit V3 rebuild
- Material replacement invalidates old index
- Failed indexing disables AI generation
- Missing successful index prevents AI generation
- Corrupt PDF bytes cannot be accepted as a successful clinical index
- Extraction success without completed Gemini review cannot ground Post-Test questions
- Valid indexed passages remain usable after screening
- OCR fallback converts scanned PDF and deletes temporary Google Doc
- OCR fallback refuses unreadable text without leaving temp Docs
- Shuffled Material_Index cleanup deletes only the matching CNE ID
- Recovery slot lookup uses target CNE rows and retains duplicate-slot protection
- Word table extraction preserves drug-to-property pairing and explicit headings
- Source data rows are retained when a clinical Word/PPT table has no header
- PowerPoint extraction preserves slide order, tables and named treatments
- Significant image-only slides fail closed instead of creating misleading clinical evidence
- Temporary Google Docs conversion is trashed after successful extraction and after errors
- AI evidence is available after technically successful indexing and uploader attribution
- Earlier administrator reviewed and unattributed SUCCESS metadata cannot bypass uploader responsibility
- Responsibility marker binds exact current source and authenticated employee identity
- Reindex requires authorization and uploader confirmation before reading or writing Sheets
- Closed CNE cannot be reindexed even with uploader declaration
- Fail closed when any same-file chunk is unapproved, legacy, or unreadable
- Duplicate chunk IDs, conflicting fingerprints and incorrect counts disable AI evidence
- Auto indexing writes successful chunk status, source-bound attribution and preserves slide table pairs
- Real index commit writes SUCCESS chunks and uploader provenance without admin action
- Index extraction failure never becomes AI ready and preserves prior rows
- Burn teaching OCR: orphan Rule of Nines numeric diagram is blocked
- Burn teaching OCR: drug, soak and dressing tables with detached descriptions are blocked
- Burn teaching OCR: unpaired graft illustration ratios are blocked
- Valid editable DOCX/PPTX row-to-property pairs remain safe
- Screen removes only suspect chunks and reports bounded uploader warnings
- PowerPoint partial image/chart content creates uploader warnings without fabricated OCR
- Current SUCCESS index with legacy OCR table ambiguity becomes non-AI-ready
- Reindex excludes ambiguous chunks, preserves other CNE rows and sends warning to uploader
- Long flattened tables remain excluded after semantic-window splitting
- Image folders use existing CNE Material Images root and source IDs remain metadata only
- Image selection is bounded and empty selection keeps existing text-only generation
- Manifest-scoped visual selection requires actual matching file bytes
- Structured Gemini request includes image bytes only for explicitly provided selected images
- AI image questions remain source-constrained and satisfy existing private image authorization
- Image extraction demands authenticated uploader responsibility and open CNE
- CNE image preview denies unauthorized sessions and unknown source images
- Validated selected material image is copied privately, and copy failure trashes the orphan
- Selected images retain source authorization without a second consent checkbox
- Optional explicit fallback changes model only after two overloads and never increases attempts
- Deterministic text chunking respects 1,000-1,500 character boundaries and word limits
- Generation cannot resubmit unfinished plan or claim without ScriptLock
- Generation plan pins the current material file and indexing version
- Gemini blueprint requires clinical topic diversity using indexed passages only
- Backend progress reports blueprint retries and actual MCQ generation stage

## Replacement suites
- scripts/zip35-topic-checks.cjs: topic-only generation, blind verification and five-draft quota safeguards.
- scripts/zip36-cleanup-checks.cjs: storage-only upload with both physical header layouts; absence of old schema; six-model provider rotation; protected cache progress; frontend cleanup.


---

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
