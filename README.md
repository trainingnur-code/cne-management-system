# AIIMS CNE Management System

## Target Production Architecture

```
User Browser
   ↓
Cloudflare Pages (Hosts React/Vite Web App Only)
   ↓
Google Apps Script Backend (Single Authoritative Backend)
   ↓
Google Sheets / Google Drive / Gemini API
```

### Production Platform: Cloudflare Pages
* **Frontend**: Pure client-side React/Vite Single Page Application (SPA) compiled to `dist/`, hosted directly on Cloudflare Pages.
* **Routing**: Configured via `public/_redirects` (`/* /index.html 200`) for seamless client-side SPA routing.
* **No Edge Functions**: Cloudflare Pages hosts static assets only. No serverless functions or proxy layers on Cloudflare.

### Authoritative Backend: Google Apps Script (`Code.gs` + `Reports.gs`)
* **Single Authoritative Backend**: All API actions route directly to Google Apps Script.
* **Direct Gemini AI MCQ Generation**: Google Apps Script handles clinical question generation directly via `UrlFetchApp` calling the Google Gemini API. Quota reservation, validation, Drive content extraction, and question persistence are authoritatively managed in Apps Script.
* **Database & Persistence**: Google Sheets (14 authoritative tabs).
* **Storage**: Google Drive (Learning Resources & CNO photo).

### Backend source organization (ZIP 22)
* `Code.gs`: API router, authentication, roles, CNE lifecycle, Quiz/QR, shared Sheet/cache utilities and other core features.
* `Reports.gs`: Ward-Level CNE Outcome, legacy attendance analysis handlers, Report Explorer analytics/roster/cache-generation helpers, and read-only Deleted CNE Archive.
* Both files belong to the **same Apps Script project**. Do not paste the generated combined mirror into that project alongside these files; that would duplicate functions. Keep the same deployment URL, properties, and Sheets. No deployment is performed by this update.
* `scripts/apps-script-source.cjs` reconstructs the combined source at the original section positions for the TypeScript mirror and regression runner. Preserve the three matching `@cne-report-insert` / `@cne-report-section` comments. Place new report-specific functions inside the appropriate section; keep shared utilities in `Code.gs`. These comments have no runtime role in Apps Script.
* Run `npm run sync:gas` whenever either script file changes, then lint, build and verify. The generated mirror is not authoritative.

### Report transport V2 (ZIP 23)
* `getCNEAnalytics` retains the legacy logical V1 model. The frontend requests `reportWireVersion: 2`; `reportTransport.ts` validates and reconstructs the same sessions, employee histories, metrics and attendance rows. Older deployed backends may continue returning V1 until a coordinated update.
* Repeated strings and object keys are dictionary/shape encoded; attendance shares a person tuple table and uses flat visit records. Search prefixes and employee visit histories are omitted only when they can be reconstructed exactly. No rounding or aggregation change occurs.
* Report-only register cache retains the existing 45-second TTL. Immutable 20,000-character chunks are indexed by administrator, password version, period and reporting generation. Generic cache limits and other API caches are unchanged. Cache eviction is treated as a miss, not an empty report.
* A single response stays below the original 1,000,000-character limit. Large V2 payloads (up to 4,000,000 serialized characters) use bounded continuation requests with a 180-second cache TTL. Each continuation is admin-protected and generation-scoped; it performs no Sheet scans. Missing, expired or mismatched pages fail the entire retrieval. Above the bounded limit, use a shorter reporting period; no partial data is published.
* The existing browser memory budget is unchanged; compact wire responses are cached in memory only and decoded for display. Oversized responses may not be retained between page visits. Use `npm run verify` to run the synthetic scale, equivalence and transfer-failure checks; no live Sheets are required. Actual Apps Script latency and cache retention require deployment-time testing.

### Local Development: Express + Vite
* **Local Development Server**: `server.ts` executed via `npm run dev`.
* Serves the local development frontend via Vite middleware on port 3000.

## Key Build & Validation Commands

* `npm install`: Installs dependencies.
* `npm run sync:gas`: Synchronizes authoritative `Code.gs` and `Reports.gs` into `src/backend/googleAppsScript.ts`.
* `npm run lint`: Performs full TypeScript static verification (`tsc --noEmit`).
* `npm run build`: Builds the production bundle (`dist/`).
* `npm run dev`: Boots local development server (`tsx server.ts`).

## Backend Configuration (Google Apps Script Script Properties)

The backend is configured entirely in Apps Script via Project Settings > Script Properties:
* **CNE_SPREADSHEET_ID**: ID of the primary CNE Google Sheet.
* **DROPDOWN_SPREADSHEET_ID**: ID of the Dropdowns and Configuration Google Sheet.
* **DRIVE_FOLDER_ID**: Google Drive folder for uploaded CNE learning materials and resources.
* **SESSION_SECRET**: Secret key used for HMAC session token verification.
* **PASSWORD_PEPPER**: Pepper string used for SHA-256 password hashing.
* **GEMINI_API_KEY**: API key for Google Gemini API access.
* **GEMINI_MODEL**: AI model configuration (defaults to `gemini-2.5-flash`). Paid-tier models are strictly prohibited.

## Frontend Configuration (.env)

* **VITE_APPS_SCRIPT_URL**: Google Apps Script web app endpoint for production backend connectivity.



## ZIP 25 — shared page headers and Kayakalp assignment

All active page headers use the Quiz masthead style (directly or through FilterBarShell). Existing controls and permissions are retained. Kayakalp assignments keep the existing `Kayakalp_Module` Sheet column and string API field: blank means none, a single name remains a plain string, and multiple names are a JSON array of names. Existing inactive or renamed selections can be retained or removed; newly selected names require active master entries. Names that are themselves JSON arrays are reserved. Module filters select matching sessions and grouped reports show all co-assigned modules; each assigned module receives full session/attendance credit and the overall totals deduplicate session/attendance identities. Pie/donut and shares are guarded by the existing additivity test. The compact V2 reporting transport is unchanged. Deploy both Apps Script files and compatible frontend together only after acceptance.

## ZIP 26 — Browser Cache & Data Reuse

Browser RAM uses separate 4 MiB general and 12 MiB desktop / 6 MiB mobile reporting serialized-response budgets (100 entries per bucket, 50 progress and 20 detail caps). This is an estimate, not total browser heap. Protected data never enters persistent browser storage. Scope includes signed session identity; no new session/authentication checks, polling, or persistence. Public CMS fallback uses timestamped allowlisted metadata only. Common stable lists and masters use 15–60 minute TTLs; dynamic Quiz, attendance and progress retain short TTLs. Schedule/Calendar share one authorized 30-minute response. Reports use 15 minutes for current and 30 for historical periods; explicit fresh retrieval invalidates only the selected period. Mutations invalidate dependent data locally and in same-origin tabs; external edits/devices remain TTL- or explicit-retrieval driven. Already-open views are not automatically refreshed.

My Records requests a complete bounded snapshot (up to 1,000 rows and 900,000 serialized characters), with revision-checked 100-row fallback if needed. Oversized results can be displayed without being retained in the cache. Archive cache retains only complete snapshots; unusually large archives still use existing bounded pagination. Both fallback paths may require additional reads. System Health cache metrics and clear controls are local-only. This update changes Code.gs and the generated mirror; deploy compatible frontend/backend together after acceptance. Reports.gs and V2 transport schema are unchanged.
