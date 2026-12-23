import { getGoogleConfig } from "./env";
import { AppError } from "./errors";
import {
  buildSheetFormattingRequests,
  columnIndexToLetter,
  quoteSheetName,
} from "./sheet-format";
import {
  GoogleSheetTab,
  GoogleSpreadsheetSummary,
  OAuthSession,
} from "./types";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo";
const DRIVE_API_BASE = "https://www.googleapis.com/drive/v3";
const SHEETS_API_BASE = "https://sheets.googleapis.com/v4";

/**
 * Minimal permissions required:
 * - spreadsheets: create, read, write, format, filter spreadsheets
 * - drive.metadata.readonly: list accessible spreadsheets in the user's Drive
 * - openid + userinfo.email: display the connected Google account email
 */
const GOOGLE_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/drive.metadata.readonly",
].join(" ");

const EXPIRY_BUFFER_MS = 60_000;

interface GoogleTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
}

export function buildGoogleAuthorizeUrl(state: string): string {
  const cfg = getGoogleConfig();
  if (!cfg) {
    throw new AppError(
      "Google OAuth is not configured on the server. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI.",
      500,
      "CONFIG_ERROR"
    );
  }
  const params = new URLSearchParams({
    response_type: "code",
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    scope: GOOGLE_SCOPES,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export async function exchangeGoogleCode(code: string): Promise<OAuthSession> {
  const cfg = getGoogleConfig();
  if (!cfg) {
    throw new AppError("Google OAuth is not configured.", 500, "CONFIG_ERROR");
  }

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: cfg.redirectUri,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
  });

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new AppError(
      "Google connection failed. Please reconnect your Google account.",
      401,
      "GOOGLE_AUTH_ERROR"
    );
  }

  const tokens = (await res.json()) as GoogleTokenResponse;
  if (!tokens.access_token) {
    throw new AppError(
      "Google connection failed. Please reconnect your Google account.",
      401,
      "GOOGLE_AUTH_ERROR"
    );
  }

  const expiresInSec = typeof tokens.expires_in === "number" ? tokens.expires_in : 3600;
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: Date.now() + expiresInSec * 1000,
  };
}

export async function refreshGoogleSession(session: OAuthSession): Promise<OAuthSession> {
  const cfg = getGoogleConfig();
  if (!cfg) {
    throw new AppError("Google OAuth is not configured.", 500, "CONFIG_ERROR");
  }
  if (!session.refreshToken) {
    throw new AppError(
      "Your Google session has expired. Please reconnect your Google account.",
      401,
      "GOOGLE_AUTH_ERROR"
    );
  }

  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: session.refreshToken,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
  });

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new AppError(
      "Google connection expired. Please reconnect your Google account.",
      401,
      "GOOGLE_AUTH_ERROR"
    );
  }

  const tokens = (await res.json()) as GoogleTokenResponse;
  if (!tokens.access_token) {
    throw new AppError(
      "Google connection expired. Please reconnect your Google account.",
      401,
      "GOOGLE_AUTH_ERROR"
    );
  }

  const expiresInSec = typeof tokens.expires_in === "number" ? tokens.expires_in : 3600;
  return {
    ...session,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? session.refreshToken,
    expiresAt: Date.now() + expiresInSec * 1000,
  };
}

async function googleFetchJson<T>(
  initialSession: OAuthSession,
  url: string,
  init: RequestInit = {},
  errorMessage = "Google Sheets request failed. Please try again."
): Promise<{ data: T; session: OAuthSession; didRefresh: boolean }> {
  let session = initialSession;
  let didRefresh = false;

  if (Date.now() >= session.expiresAt - EXPIRY_BUFFER_MS) {
    session = await refreshGoogleSession(session);
    didRefresh = true;
  }

  const makeRequest = (accessToken: string) =>
    fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
      cache: "no-store",
    });

  let res = await makeRequest(session.accessToken);

  if (res.status === 401 && session.refreshToken && !didRefresh) {
    session = await refreshGoogleSession(session);
    didRefresh = true;
    res = await makeRequest(session.accessToken);
  }

  if (res.status === 401) {
    throw new AppError(
      "Google connection failed. Please reconnect your Google account.",
      401,
      "GOOGLE_AUTH_ERROR"
    );
  }

  if (res.status === 403) {
    throw new AppError(
      "Google denied access to this spreadsheet. Verify your account has edit permissions and required API scopes.",
      403,
      "SHEETS_ERROR"
    );
  }

  if (!res.ok) {
    throw new AppError(errorMessage, res.status === 404 ? 404 : 502, "SHEETS_ERROR");
  }

  const data = (await res.json()) as T;
  return { data, session, didRefresh };
}

export async function fetchGoogleUserInfo(session: OAuthSession): Promise<{
  email?: string;
  name?: string;
  session: OAuthSession;
  didRefresh: boolean;
}> {
  const result = await googleFetchJson<{ email?: string; name?: string }>(
    session,
    GOOGLE_USERINFO_URL,
    {},
    "Unable to read Google account details."
  );

  return {
    email: result.data.email || undefined,
    name: result.data.name || undefined,
    session: {
      ...result.session,
      userEmail: result.data.email || undefined,
      userName: result.data.name || undefined,
    },
    didRefresh: result.didRefresh,
  };
}

export async function listGoogleSpreadsheets(
  session: OAuthSession,
  searchQuery?: string
): Promise<{
  spreadsheets: GoogleSpreadsheetSummary[];
  session: OAuthSession;
  didRefresh: boolean;
}> {
  const clauses = [
    "mimeType='application/vnd.google-apps.spreadsheet'",
    "trashed=false",
  ];
  if (searchQuery && searchQuery.trim()) {
    const escaped = searchQuery.trim().replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    clauses.push(`name contains '${escaped}'`);
  }

  const params = new URLSearchParams({
    q: clauses.join(" and "),
    pageSize: "50",
    orderBy: "modifiedTime desc",
    fields: "files(id,name,modifiedTime,webViewLink)",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });

  const result = await googleFetchJson<{
    files?: GoogleSpreadsheetSummary[];
  }>(
    session,
    `${DRIVE_API_BASE}/files?${params.toString()}`,
    {},
    "Unable to list your Google Spreadsheets. Please try again."
  );

  return {
    spreadsheets: result.data.files ?? [],
    session: result.session,
    didRefresh: result.didRefresh,
  };
}

export async function createGoogleSpreadsheet(
  session: OAuthSession,
  title: string,
  tabName = "BOM"
): Promise<{
  spreadsheet: GoogleSpreadsheetSummary;
  tab: GoogleSheetTab;
  session: OAuthSession;
  didRefresh: boolean;
}> {
  const safeTitle = title.trim() || "Robot BOM";
  const safeTab = tabName.trim() || "BOM";

  const result = await googleFetchJson<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{
      properties: {
        sheetId: number;
        title: string;
        index: number;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  }>(
    session,
    `${SHEETS_API_BASE}/spreadsheets`,
    {
      method: "POST",
      body: JSON.stringify({
        properties: { title: safeTitle },
        sheets: [
          {
            properties: {
              title: safeTab,
              gridProperties: {
                rowCount: 200,
                columnCount: 20,
              },
            },
          },
        ],
      }),
    },
    "Unable to create the Google Sheet. Please try again."
  );

  const firstSheet = result.data.sheets?.[0]?.properties;
  return {
    spreadsheet: {
      id: result.data.spreadsheetId,
      name: result.data.properties?.title ?? safeTitle,
      webViewLink: result.data.spreadsheetUrl,
    },
    tab: {
      sheetId: firstSheet?.sheetId ?? 0,
      title: firstSheet?.title ?? safeTab,
      index: firstSheet?.index ?? 0,
      rowCount: firstSheet?.gridProperties?.rowCount ?? 200,
      columnCount: firstSheet?.gridProperties?.columnCount ?? 20,
    },
    session: result.session,
    didRefresh: result.didRefresh,
  };
}

export async function listSpreadsheetTabs(
  session: OAuthSession,
  spreadsheetId: string
): Promise<{
  title: string;
  spreadsheetUrl?: string;
  tabs: GoogleSheetTab[];
  session: OAuthSession;
  didRefresh: boolean;
}> {
  const params = new URLSearchParams({
    fields: "properties.title,spreadsheetUrl,sheets.properties(sheetId,title,index,gridProperties)",
  });

  const result = await googleFetchJson<{
    properties?: { title?: string };
    spreadsheetUrl?: string;
    sheets?: Array<{
      properties: {
        sheetId: number;
        title: string;
        index: number;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  }>(
    session,
    `${SHEETS_API_BASE}/spreadsheets/${encodeURIComponent(spreadsheetId)}?${params.toString()}`,
    {},
    "Unable to read worksheet tabs for the selected Google Sheet."
  );

  const tabs: GoogleSheetTab[] = (result.data.sheets ?? []).map((s) => ({
    sheetId: s.properties.sheetId,
    title: s.properties.title,
    index: s.properties.index,
    rowCount: s.properties.gridProperties?.rowCount ?? 1000,
    columnCount: s.properties.gridProperties?.columnCount ?? 26,
  }));

  return {
    title: result.data.properties?.title ?? "Untitled Spreadsheet",
    spreadsheetUrl: result.data.spreadsheetUrl,
    tabs,
    session: result.session,
    didRefresh: result.didRefresh,
  };
}

export async function ensureSpreadsheetTab(
  initialSession: OAuthSession,
  spreadsheetId: string,
  tabName: string
): Promise<{
  tab: GoogleSheetTab;
  spreadsheetTitle: string;
  spreadsheetUrl?: string;
  session: OAuthSession;
  didRefresh: boolean;
}> {
  const info = await listSpreadsheetTabs(initialSession, spreadsheetId);
  let session = info.session;
  let didRefresh = info.didRefresh;

  const existing = info.tabs.find(
    (t) => t.title.toLowerCase() === tabName.trim().toLowerCase()
  );
  if (existing) {
    return {
      tab: existing,
      spreadsheetTitle: info.title,
      spreadsheetUrl: info.spreadsheetUrl,
      session,
      didRefresh,
    };
  }

  const createRes = await googleFetchJson<{
    replies?: Array<{
      addSheet?: {
        properties: {
          sheetId: number;
          title: string;
          index: number;
          gridProperties?: { rowCount?: number; columnCount?: number };
        };
      };
    }>;
  }>(
    session,
    `${SHEETS_API_BASE}/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    {
      method: "POST",
      body: JSON.stringify({
        requests: [
          {
            addSheet: {
              properties: {
                title: tabName.trim(),
                gridProperties: { rowCount: 200, columnCount: 20 },
              },
            },
          },
        ],
      }),
    },
    "Unable to create the requested worksheet tab."
  );

  session = createRes.session;
  didRefresh = didRefresh || createRes.didRefresh;

  const props = createRes.data.replies?.[0]?.addSheet?.properties;
  return {
    tab: {
      sheetId: props?.sheetId ?? 0,
      title: props?.title ?? tabName.trim(),
      index: props?.index ?? info.tabs.length,
      rowCount: props?.gridProperties?.rowCount ?? 200,
      columnCount: props?.gridProperties?.columnCount ?? 20,
    },
    spreadsheetTitle: info.title,
    spreadsheetUrl: info.spreadsheetUrl,
    session,
    didRefresh,
  };
}

export async function readSheetValues(
  session: OAuthSession,
  spreadsheetId: string,
  tabName: string
): Promise<{
  values: string[][];
  session: OAuthSession;
  didRefresh: boolean;
}> {
  const range = `${quoteSheetName(tabName)}!A1:ZZ2000`;
  const params = new URLSearchParams({
    valueRenderOption: "FORMULA",
  });

  const result = await googleFetchJson<{ values?: Array<Array<string | number | boolean>> }>(
    session,
    `${SHEETS_API_BASE}/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(range)}?${params.toString()}`,
    {},
    "Unable to read the destination worksheet. Verify it still exists and try again."
  );

  const values = (result.data.values ?? []).map((row) =>
    row.map((cell) => (cell === undefined || cell === null ? "" : String(cell)))
  );

  return {
    values,
    session: result.session,
    didRefresh: result.didRefresh,
  };
}

/**
 * Safely updates a Google Sheet tab with the reconciled BOM grid:
 * 1. Writes the complete new range in a single `values.update` call first
 *    (so an upstream failure never blanks out existing data).
 * 2. Only clears leftover trailing rows if the new table is shorter than before.
 * 3. Applies header/filter/column/freeze formatting via `spreadsheets.batchUpdate`.
 */
export async function writeAndFormatSheet(params: {
  session: OAuthSession;
  spreadsheetId: string;
  tab: GoogleSheetTab;
  values: Array<Array<string | number>>;
  headerRowNumber: number;
  dataRowCount: number;
  totalColumns: number;
  previousRowCount: number;
  previousColCount: number;
}): Promise<{ session: OAuthSession; didRefresh: boolean }> {
  let session = params.session;
  let didRefresh = false;

  const lastColLetter = columnIndexToLetter(Math.max(params.totalColumns - 1, 0));
  const writeRange = `${quoteSheetName(params.tab.title)}!A1:${lastColLetter}${Math.max(
    params.values.length,
    1
  )}`;

  // Step 1: Write reconciled values atomically over the managed range
  const updateRes = await googleFetchJson<Record<string, unknown>>(
    session,
    `${SHEETS_API_BASE}/spreadsheets/${encodeURIComponent(
      params.spreadsheetId
    )}/values/${encodeURIComponent(writeRange)}?valueInputOption=USER_ENTERED`,
    {
      method: "PUT",
      body: JSON.stringify({
        range: writeRange,
        majorDimension: "ROWS",
        values: params.values,
      }),
    },
    "Failed to write BOM changes to Google Sheets. Your existing spreadsheet was not cleared."
  );
  session = updateRes.session;
  didRefresh = didRefresh || updateRes.didRefresh;

  // Step 2: Clear leftover trailing rows only after the write succeeded
  if (params.previousRowCount > params.values.length) {
    const clearLastCol = columnIndexToLetter(
      Math.max(params.totalColumns, params.previousColCount, 1) - 1
    );
    const clearRange = `${quoteSheetName(params.tab.title)}!A${
      params.values.length + 1
    }:${clearLastCol}${params.previousRowCount}`;

    const clearRes = await googleFetchJson<Record<string, unknown>>(
      session,
      `${SHEETS_API_BASE}/spreadsheets/${encodeURIComponent(
        params.spreadsheetId
      )}/values/${encodeURIComponent(clearRange)}:clear`,
      { method: "POST" },
      "BOM rows were updated, but trailing old rows could not be cleared."
    );
    session = clearRes.session;
    didRefresh = didRefresh || clearRes.didRefresh;
  }

  // Step 3: Apply clean engineering formatting (best-effort; do not fail written data if minor format rejected)
  try {
    const requests = buildSheetFormattingRequests({
      sheetId: params.tab.sheetId,
      headerRowNumber: params.headerRowNumber,
      dataRowCount: params.dataRowCount,
      totalColumns: params.totalColumns,
    });

    const formatRes = await googleFetchJson<Record<string, unknown>>(
      session,
      `${SHEETS_API_BASE}/spreadsheets/${encodeURIComponent(
        params.spreadsheetId
      )}:batchUpdate`,
      {
        method: "POST",
        body: JSON.stringify({ requests }),
      },
      "Unable to apply spreadsheet formatting."
    );
    session = formatRes.session;
    didRefresh = didRefresh || formatRes.didRefresh;
  } catch (err) {
    if (err instanceof AppError && err.code === "GOOGLE_AUTH_ERROR") {
      throw err;
    }
    // Formatting failure should not mislead the user into thinking data wasn't saved
  }

  return { session, didRefresh };
}
