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


