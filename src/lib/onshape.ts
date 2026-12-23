import {
  RawOnshapeBomResponse,
  computeBomTotals,
  normalizeOnshapeBom,
} from "./bom-normalizer";
import { getOnshapeConfig } from "./env";
import { AppError } from "./errors";
import {
  BomResponse,
  OAuthSession,
  OnshapeDocument,
  OnshapeElement,
  OnshapeRef,
  WvmType,
} from "./types";

const ONSHAPE_SCOPES = "OAuth2Read";
const EXPIRY_BUFFER_MS = 60_000;

interface OnshapeTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  token_type?: string;
}

export function buildOnshapeAuthorizeUrl(state: string): string {
  const cfg = getOnshapeConfig();
  if (!cfg) {
    throw new AppError(
      "Onshape OAuth is not configured on the server. Set ONSHAPE_CLIENT_ID, ONSHAPE_CLIENT_SECRET, and ONSHAPE_REDIRECT_URI.",
      500,
      "CONFIG_ERROR"
    );
  }
  const params = new URLSearchParams({
    response_type: "code",
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    scope: ONSHAPE_SCOPES,
    state,
  });
  return `${cfg.oauthUrl}/oauth/authorize?${params.toString()}`;
}

export async function exchangeOnshapeCode(code: string): Promise<OAuthSession> {
  const cfg = getOnshapeConfig();
  if (!cfg) {
    throw new AppError("Onshape OAuth is not configured.", 500, "CONFIG_ERROR");
  }

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: cfg.redirectUri,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
  });

  const res = await fetch(`${cfg.oauthUrl}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new AppError(
      "Unable to connect to Onshape. Please authenticate again.",
      401,
      "ONSHAPE_AUTH_ERROR"
    );
  }

  const tokens = (await res.json()) as OnshapeTokenResponse;
  if (!tokens.access_token) {
    throw new AppError(
      "Unable to connect to Onshape. Please authenticate again.",
      401,
      "ONSHAPE_AUTH_ERROR"
    );
  }

  const expiresInSec = typeof tokens.expires_in === "number" ? tokens.expires_in : 3600;
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: Date.now() + expiresInSec * 1000,
  };
}

export async function refreshOnshapeSession(session: OAuthSession): Promise<OAuthSession> {
  const cfg = getOnshapeConfig();
  if (!cfg) {
    throw new AppError("Onshape OAuth is not configured.", 500, "CONFIG_ERROR");
  }
  if (!session.refreshToken) {
    throw new AppError(
      "Your Onshape session has expired. Please authenticate again.",
      401,
      "ONSHAPE_AUTH_ERROR"
    );
  }

  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: session.refreshToken,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
  });

  const res = await fetch(`${cfg.oauthUrl}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new AppError(
      "Unable to refresh your Onshape session. Please authenticate again.",
      401,
      "ONSHAPE_AUTH_ERROR"
    );
  }

  const tokens = (await res.json()) as OnshapeTokenResponse;
  if (!tokens.access_token) {
    throw new AppError(
      "Unable to refresh your Onshape session. Please authenticate again.",
      401,
      "ONSHAPE_AUTH_ERROR"
    );
  }

  const expiresInSec = typeof tokens.expires_in === "number" ? tokens.expires_in : 3600;
  return {
    ...session,
    accessToken: tokens.access_token,
    // Onshape rotates refresh tokens on every refresh
    refreshToken: tokens.refresh_token ?? session.refreshToken,
    expiresAt: Date.now() + expiresInSec * 1000,
  };
}

export async function onshapeFetchJson<T>(
  initialSession: OAuthSession,
  path: string
): Promise<{ data: T; session: OAuthSession; didRefresh: boolean }> {
  const cfg = getOnshapeConfig();
  if (!cfg) {
    throw new AppError("Onshape OAuth is not configured.", 500, "CONFIG_ERROR");
  }

  let session = initialSession;
  let didRefresh = false;

  if (Date.now() >= session.expiresAt - EXPIRY_BUFFER_MS) {
    session = await refreshOnshapeSession(session);
    didRefresh = true;
  }

  const makeRequest = (accessToken: string) =>
    fetch(`${cfg.apiBaseUrl}${path}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });

  let res = await makeRequest(session.accessToken);

  if (res.status === 401 && session.refreshToken && !didRefresh) {
    session = await refreshOnshapeSession(session);
    didRefresh = true;
    res = await makeRequest(session.accessToken);
  }

  if (res.status === 401 || res.status === 403) {
    throw new AppError(
      "Unable to connect to Onshape. Please authenticate again.",
      401,
      "ONSHAPE_AUTH_ERROR"
    );
  }

  if (!res.ok) {
    if (path.includes("/bom")) {
      throw new AppError(
        "The Bill of Materials could not be retrieved for this assembly. Confirm the assembly exists and you have read permission.",
        res.status === 404 ? 404 : 502,
        "BOM_UNAVAILABLE"
      );
    }
    throw new AppError(
      "Onshape returned an error while loading your CAD data. Please try again.",
      res.status === 404 ? 404 : 502,
      "EXTERNAL_API_ERROR"
    );
  }

  const data = (await res.json()) as T;
  return { data, session, didRefresh };
}

export async function fetchOnshapeUserInfo(session: OAuthSession): Promise<{
  name?: string;
  email?: string;
  session: OAuthSession;
  didRefresh: boolean;
}> {
  const result = await onshapeFetchJson<{
    name?: string;
    email?: string;
    firstName?: string;
    lastName?: string;
  }>(session, "/api/v6/users/sessioninfo");

  const fullName =
    result.data.name ||
    [result.data.firstName, result.data.lastName].filter(Boolean).join(" ").trim() ||
    undefined;

  return {
    name: fullName,
    email: result.data.email || undefined,
    session: {
      ...result.session,
      userName: fullName,
      userEmail: result.data.email || undefined,
    },
    didRefresh: result.didRefresh,
  };
}

interface RawDocumentsPage {
  items?: Array<{
    id: string;
    name: string;
    description?: string;
    modifiedAt?: string;
    owner?: { name?: string };
    defaultWorkspace?: { id: string; name: string };
  }>;
}

export async function listOnshapeDocuments(
  session: OAuthSession,
  query?: string
): Promise<{ documents: OnshapeDocument[]; session: OAuthSession; didRefresh: boolean }> {
  const params = new URLSearchParams({
    ownerType: "1",
    offset: "0",
    limit: "20",
    sortColumn: "modifiedAt",
    sortOrder: "desc",
  });
  if (query && query.trim()) {
    params.set("q", query.trim());
  }

  const result = await onshapeFetchJson<RawDocumentsPage>(
    session,
    `/api/v6/documents?${params.toString()}`
  );

  const documents: OnshapeDocument[] = (result.data.items ?? []).map((doc) => ({
    id: doc.id,
    name: doc.name,
    description: doc.description || undefined,
    modifiedAt: doc.modifiedAt || undefined,
    ownerName: doc.owner?.name || undefined,
    defaultWorkspace: doc.defaultWorkspace
      ? { id: doc.defaultWorkspace.id, name: doc.defaultWorkspace.name }
      : undefined,
  }));

  return { documents, session: result.session, didRefresh: result.didRefresh };
}

interface RawWorkspaceOrVersion {
  id: string;
  name: string;
  description?: string;
  createdAt?: string;
  modifiedAt?: string;
}

export async function listOnshapeRefs(
  initialSession: OAuthSession,
  did: string
): Promise<{ refs: OnshapeRef[]; session: OAuthSession; didRefresh: boolean }> {
  const safeDid = encodeURIComponent(did);
  const wsResult = await onshapeFetchJson<RawWorkspaceOrVersion[]>(
    initialSession,
    `/api/v6/documents/d/${safeDid}/workspaces`
  );

  let session = wsResult.session;
  let didRefresh = wsResult.didRefresh;

  let versions: RawWorkspaceOrVersion[] = [];
  try {
    const verResult = await onshapeFetchJson<RawWorkspaceOrVersion[]>(
      session,
      `/api/v6/documents/d/${safeDid}/versions`
    );
    versions = verResult.data ?? [];
    session = verResult.session;
    didRefresh = didRefresh || verResult.didRefresh;
  } catch (err) {
    // Some documents/permissions may not expose versions; rethrow auth errors only
    if (err instanceof AppError && err.code === "ONSHAPE_AUTH_ERROR") {
      throw err;
    }
  }

  const workspaces: OnshapeRef[] = (wsResult.data ?? []).map((w) => ({
    id: w.id,
    name: w.name,
    type: "w",
    description: w.description || undefined,
    createdAt: w.createdAt || undefined,
    modifiedAt: w.modifiedAt || undefined,
  }));

  const versionRefs: OnshapeRef[] = versions
    .slice()
    .reverse()
    .slice(0, 30)
    .map((v) => ({
      id: v.id,
      name: v.name,
      type: "v",
      description: v.description || undefined,
      createdAt: v.createdAt || undefined,
      modifiedAt: v.modifiedAt || undefined,
    }));

  return {
    refs: [...workspaces, ...versionRefs],
    session,
    didRefresh,
  };
}

interface RawElement {
  id: string;
  name: string;
  type: string;
  elementType?: string;
}

export async function listOnshapeAssemblies(
  session: OAuthSession,
  did: string,
  wvm: WvmType,
  wvmId: string
): Promise<{ assemblies: OnshapeElement[]; session: OAuthSession; didRefresh: boolean }> {
  const safeDid = encodeURIComponent(did);
  const safeWvmId = encodeURIComponent(wvmId);

  const result = await onshapeFetchJson<RawElement[]>(
    session,
    `/api/v6/documents/d/${safeDid}/${wvm}/${safeWvmId}/elements?elementType=ASSEMBLY`
  );

  const assemblies: OnshapeElement[] = (result.data ?? [])
    .filter((el) => {
      const kind = (el.elementType ?? el.type ?? "").toUpperCase();
      return kind === "ASSEMBLY";
    })
    .map((el) => ({
      id: el.id,
      name: el.name,
      type: el.type,
      elementType: el.elementType,
    }));

  return { assemblies, session: result.session, didRefresh: result.didRefresh };
}

export async function fetchOnshapeBom(params: {
  session: OAuthSession;
  did: string;
  documentName?: string;
  wvm: WvmType;
  wvmId: string;
  refName?: string;
  eid: string;
  assemblyName?: string;
}): Promise<{ bom: BomResponse; session: OAuthSession; didRefresh: boolean }> {
  const cfg = getOnshapeConfig();
  const apiBaseUrl = cfg?.apiBaseUrl ?? "https://cad.onshape.com";

  const safeDid = encodeURIComponent(params.did);
  const safeWvmId = encodeURIComponent(params.wvmId);
  const safeEid = encodeURIComponent(params.eid);

  const query = new URLSearchParams({
    // Request the complete flattened component list, including nested subassemblies.
    indented: "true",
    multiLevel: "true",
    generateIfAbsent: "true",
    includeExcluded: "false",
  });

  const result = await onshapeFetchJson<RawOnshapeBomResponse>(
    params.session,
    `/api/v6/assemblies/d/${safeDid}/${params.wvm}/${safeWvmId}/e/${safeEid}/bom?${query.toString()}`
  );

  const items = normalizeOnshapeBom(result.data, {
    apiBaseUrl,
    documentId: params.did,
    wvm: params.wvm,
    wvmId: params.wvmId,
    elementId: params.eid,
  });

  let finalItems = items;

  // Onshape can return an empty BOM table for assemblies that still contain
  // valid instances. Use the documented assembly-definition endpoint as a
  // fallback so those assemblies are not incorrectly shown as empty.
  if (finalItems.length === 0) {
    interface AssemblyInstance {
      isStandardContent?: boolean;
      type?: string;
      name?: string;
      suppressed?: boolean;
      id?: string;
      partId?: string;
      fullConfiguration?: string;
      configuration?: string;
      documentId?: string;
      elementId?: string;
      partNumber?: string;
      revision?: string;
      description?: string;
    }

    interface AssemblyDefinition {
      rootAssembly?: {
        instances?: AssemblyInstance[];
      };
    }

    const definition = await onshapeFetchJson<AssemblyDefinition>(
      result.session,
      `/api/v6/assemblies/d/${safeDid}/${params.wvm}/${safeWvmId}/e/${safeEid}?includeMateFeatures=false&includeNonSolids=false&includeMateConnectors=false&excludeSuppressed=false`
    );

    const instances = definition.data.rootAssembly?.instances ?? [];
    const grouped = new Map<string, AssemblyInstance & { count: number }>();

    for (const instance of instances) {
      if (instance.suppressed || !instance.id || !instance.name) continue;

      const type = (instance.type ?? "").toLowerCase();
      if (type && type !== "part" && type !== "assembly") continue;

      const cleanName = instance.name.replace(/\\s*<\\d+>\\s*$/, "");
      const key = [
        instance.documentId ?? "",
        instance.elementId ?? "",
        instance.partId ?? "",
        instance.configuration ?? instance.fullConfiguration ?? "",
        instance.partNumber ?? "",
        cleanName,
      ].join(":");

      const existing = grouped.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        grouped.set(key, { ...instance, name: cleanName, count: 1 });
      }
    }

    interface PartSummary {
      name?: string;
      description?: string;
      partNumber?: string;
      revision?: string;
      partId?: string;
      elementId?: string;
    }

    // The assembly-instance fallback does not reliably include part metadata.
    // Resolve the source Part Studio once per document/element so Part Number,
    // Description and Revision remain populated even when the BOM endpoint
    // returns an empty table.
    const partMetadata = new Map<string, PartSummary>();
    let fallbackSession = result.session;

    const sourceGroups = new Map<string, {
      documentId: string;
      elementId: string;
    }>();

    for (const instance of grouped.values()) {
      if (!instance.partId || !instance.documentId || !instance.elementId) continue;
      const key = `${instance.documentId}:${instance.elementId}`;
      if (!sourceGroups.has(key)) {
        sourceGroups.set(key, {
          documentId: instance.documentId,
          elementId: instance.elementId,
        });
      }
    }

    for (const [sourceKey, source] of sourceGroups) {
      try {
        const partsResult = await onshapeFetchJson<PartSummary[]>(
          fallbackSession,
          `/api/v6/parts/d/${encodeURIComponent(source.documentId)}/${params.wvm}/${safeWvmId}/e/${encodeURIComponent(source.elementId)}?withThumbnails=false&includePropertyDefaults=false`
        );
        fallbackSession = partsResult.session;
        for (const part of partsResult.data ?? []) {
          if (part.partId) {
            partMetadata.set(`${sourceKey}:${part.partId}`, part);
          }
        }
      } catch {
        // The assembly instances are still useful if a source Part Studio
        // cannot be queried, so keep the fallback non-fatal.
      }
    }

    finalItems = Array.from(grouped.values()).map((instance, index) => {
      const metadata =
        instance.partId && instance.documentId && instance.elementId
          ? partMetadata.get(`${instance.documentId}:${instance.elementId}:${instance.partId}`)
          : undefined;

      return {
      stableKey: instance.partId
        ? `src:${instance.documentId ?? params.did}:${instance.elementId ?? params.eid}:${instance.partId}:${instance.configuration ?? instance.fullConfiguration ?? ""}`
        : `name:${instance.name}`,
      sourceId: instance.partId
        ? [instance.documentId ?? params.did, instance.elementId ?? params.eid, instance.partId].join(":")
        : undefined,
      itemNumber: String(index + 1),
      partNumber: instance.partNumber ?? metadata?.partNumber,
      name: instance.name ?? metadata?.name ?? "Unnamed Component",
      description: instance.description ?? metadata?.description,
      quantity: instance.count,
      revision: instance.revision ?? metadata?.revision,
      partType: instance.type,
        onshapeUrl: instance.documentId && instance.elementId
          ? `${apiBaseUrl}/documents/${encodeURIComponent(instance.documentId)}/${params.wvm}/${encodeURIComponent(safeWvmId)}/e/${encodeURIComponent(instance.elementId)}`
          : undefined,
      };
    });

    // Keep any refreshed OAuth session obtained while resolving part metadata.
    result.session = fallbackSession;

    if (definition.didRefresh) {
      // The refreshed session is returned by the outer function below.
    }
  }

  const totals = computeBomTotals(finalItems);
  const sourceUrl = `${apiBaseUrl}/documents/${safeDid}/${params.wvm}/${safeWvmId}/e/${safeEid}`;

  const bom: BomResponse = {
    documentId: params.did,
    documentName: params.documentName ?? "Onshape Document",
    wvm: params.wvm,
    wvmId: params.wvmId,
    refName: params.refName ?? (params.wvm === "w" ? "Workspace" : "Version"),
    elementId: params.eid,
    assemblyName: params.assemblyName ?? result.data.bomTable?.name ?? "Assembly",
    items: finalItems,
    retrievedAt: new Date().toISOString(),
    totalComponents: totals.totalComponents,
    totalQuantity: totals.totalQuantity,
    sourceUrl,
    isDemo: false,
  };

  return { bom, session: result.session, didRefresh: result.didRefresh };
}
