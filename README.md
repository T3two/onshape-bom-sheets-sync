# Onshape BOM → Google Sheets Sync

A production-oriented Next.js + TypeScript web application that connects directly to the **Onshape REST API** and **Google Sheets API** via server-side **OAuth2**. Select an Onshape assembly, preview its normalized Bill of Materials, inspect row-level changes, and synchronize intelligently into Google Sheets without duplicating rows.

---

## Key Features

- **Onshape OAuth2 Integration**: Read-only scopes (`OAuth2Read OAuth2ReadPII`), automatic refresh token rotation, document search, workspace/version selector, assembly picker, and live BOM retrieval.
- **BOM Normalization & Preview**: Gracefully handles missing/custom Onshape properties, merges duplicate parts, sorts and filters columns, toggles column visibility, exports CSV, and shows total parts/quantities/retrieval timestamp.
- **Google OAuth2 Integration**: Minimal permissions (`spreadsheets`, `drive.metadata.readonly`, `openid`, `userinfo.email`) to list existing spreadsheets, create a new spreadsheet (e.g., `Robot BOM`), select or create worksheet tabs.
- **Smart Synchronization Engine**:
  - Matches existing rows by:
    1. Onshape source identifier (`_sync_key` hidden column)
    2. Part Number
    3. Item Number + Part Number
    4. Unique normalized Name fallback
  - Updates changed rows, adds new rows, and removes deleted rows — **never blindly duplicates**.
  - Preserves user-added custom columns (e.g., `Unit Cost`, `Purchased`, `In Stock`, `Notes`) to the right of the BOM table and unrelated rows placed below a blank separator.
- **Sync Preview Modal**: Shows exact `added`, `modified`, `removed`, and `unchanged` counts with per-field diffs (`Quantity: 2 → 4`, `Revision: B → C`) before modifying Google Sheets.
- **Formatted Engineering Sheets**: Metadata block (`Source`, `Document`, `Assembly`, `Last Synced`), bold frozen header row, auto-sized columns, basic filter, number formatting, clickable Onshape URLs, and hidden `_sync_key` column.
- **Security**: All OAuth tokens live inside AES-256-GCM encrypted `HttpOnly`, `SameSite=Lax`, `Secure` (production) cookies. Zero secrets or refresh tokens ever reach client-side JS or `localStorage`. CSRF `state` verification on both OAuth callbacks. Formula-injection protection on plain-text cells.

---

## 1. Install

Requires **Node.js 20+** and `npm`.

```bash
npm install
```

Copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

Generate a strong session encryption secret (at least 32 random bytes):

```bash
openssl rand -base64 32
```

Paste it into `NEXTAUTH_SECRET` in `.env.local`.

---

## 2. Run Locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Run typechecking, unit tests, and production build:

```bash
npm run typecheck
npm test
npm run build
```

---

## 3. Create an Onshape OAuth Application

1. Sign in to the [Onshape Developer Portal](https://dev-portal.onshape.com/).
2. Create a new **OAuth application**.
3. Set the **Redirect URL** to:
   - Local: `http://localhost:3000/api/auth/onshape/callback`
   - Production: `https://your-domain.vercel.app/api/auth/onshape/callback`
4. Enable permissions/scopes:
   - `OAuth2Read` (required to list documents, assemblies, and BOMs)
   - `OAuth2ReadPII` (optional, displays your connected name/email)
5. Copy the **Client ID** and **Client Secret** into `.env.local`:
   ```env
   ONSHAPE_CLIENT_ID=your_client_id
   ONSHAPE_CLIENT_SECRET=your_client_secret
   ONSHAPE_REDIRECT_URI=http://localhost:3000/api/auth/onshape/callback
   ```

---

## 4. Create a Google Cloud Project & Enable APIs

1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Create a new project (e.g., `Onshape BOM Sync`).
3. Navigate to **APIs & Services → Library** and enable:
   - **Google Sheets API**
   - **Google Drive API** (used with `drive.metadata.readonly` solely to list your spreadsheets)
4. Go to **APIs & Services → OAuth consent screen**:
   - Configure External (or Internal for Google Workspace teams).
   - Add scopes:
     - `openid`
     - `.../auth/userinfo.email`
     - `.../auth/spreadsheets`
     - `.../auth/drive.metadata.readonly`
   - Add your Google account as a Test User while in testing mode.
5. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application**
   - Authorized redirect URIs:
     - Local: `http://localhost:3000/api/auth/google/callback`
     - Production: `https://your-domain.vercel.app/api/auth/google/callback`
6. Copy the **Client ID** and **Client Secret** into `.env.local`:
   ```env
   GOOGLE_CLIENT_ID=your_google_client_id
   GOOGLE_CLIENT_SECRET=your_google_client_secret
   GOOGLE_REDIRECT_URI=http://localhost:3000/api/auth/google/callback
   ```

---

## 5. Required Environment Variables

| Variable | Required | Description |
|---|---|---|
| `ONSHAPE_CLIENT_ID` | Yes | Onshape OAuth2 client ID |
| `ONSHAPE_CLIENT_SECRET` | Yes | Onshape OAuth2 client secret |
| `ONSHAPE_REDIRECT_URI` | Yes | Must match the Onshape app redirect URI exactly |
| `ONSHAPE_OAUTH_URL` | No | Defaults to `https://oauth.onshape.com` |
| `ONSHAPE_API_BASE_URL` | No | Defaults to `https://cad.onshape.com` |
| `GOOGLE_CLIENT_ID` | Yes | Google OAuth2 client ID |
| `GOOGLE_CLIENT_SECRET` | Yes | Google OAuth2 client secret |
| `GOOGLE_REDIRECT_URI` | Yes | Must match Google Cloud redirect URI exactly |
| `NEXTAUTH_SECRET` | Yes | Server-side AES-256-GCM cookie encryption secret (32+ chars) |
| `ENABLE_DEMO_MODE` | No | Set `true` to expose the clearly labeled dev sample BOM button in production |

---

## 6. Deploy to Vercel

1. Push the repository to GitHub/GitLab/Bitbucket (never commit `.env.local`).
2. Import the repository into [Vercel](https://vercel.com/).
3. Add all environment variables listed above in **Project Settings → Environment Variables**.
4. Update `ONSHAPE_REDIRECT_URI` and `GOOGLE_REDIRECT_URI` to your Vercel domain:
   - `https://<your-app>.vercel.app/api/auth/onshape/callback`
   - `https://<your-app>.vercel.app/api/auth/google/callback`
5. Add those exact production callback URLs in both the Onshape Developer Portal and Google Cloud Console.
6. Deploy.

---

## 7. Project Structure

```text
src/
├── app/
│   ├── api/
│   │   ├── auth/onshape/{login,callback,logout}/route.ts
│   │   ├── auth/google/{login,callback,logout}/route.ts
│   │   ├── onshape/documents/route.ts
│   │   ├── onshape/documents/[did]/refs/route.ts
│   │   ├── onshape/documents/[did]/assemblies/route.ts
│   │   ├── onshape/bom/route.ts
│   │   ├── google/spreadsheets/route.ts
│   │   ├── google/spreadsheets/[id]/tabs/route.ts
│   │   ├── sync/{preview,execute}/route.ts
│   │   ├── demo/bom/route.ts
│   │   └── status/route.ts
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx
├── components/
│   ├── BomSyncWorkspace.tsx
│   ├── BomTable.tsx
│   ├── SyncHistoryPanel.tsx
│   ├── SyncPreviewModal.tsx
│   └── TopBar.tsx
└── lib/
    ├── __tests__/
    │   ├── bom-normalizer.test.ts
    │   └── sync-engine.test.ts
    ├── bom-normalizer.ts
    ├── crypto.ts
    ├── demo-data.ts
    ├── env.ts
    ├── errors.ts
    ├── google.ts
    ├── onshape.ts
    ├── session.ts
    ├── sheet-format.ts
    ├── sync-engine.ts
    └── types.ts
```

---

## 8. Extensibility (FRC / Robotics & Future Features)

- `BomItem.extensions` in `src/lib/types.ts` reserves optional fields for `unitCost`, `totalCost`, `purchased`, `inStock`, `manufacturingMethod`, `subsystem`, `robot`, and `notes`.
- Extra user columns added to the right of the managed columns in Google Sheets are already preserved across syncs, so teams can track purchasing/inventory directly beside live Onshape quantities right away.
- Clean extension points exist for scheduled syncing, webhooks, custom column mappings, multi-assembly syncing, and server-side multi-user persistence (e.g., Postgres/Supabase).
