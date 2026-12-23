import { BomItem, WvmType } from "./types";

/**
 * Raw Onshape BOM API response types (kept permissive because tenants can
 * define custom metadata properties and omit standard columns).
 */
export interface RawOnshapeBomHeader {
  id?: string;
  headerId?: string;
  name?: string;
  propertyName?: string;
  valueType?: string;
  visible?: boolean;
}

export interface RawOnshapeItemSource {
  documentId?: string;
  wvmType?: string;
  wvmId?: string;
  documentMicroversionId?: string;
  versionId?: string;
  elementId?: string;
  partId?: string;
  configuration?: string;
  viewHref?: string;
  isStandardContent?: boolean;
}

export interface RawOnshapeBomEntry {
  propertyId?: string;
  headerId?: string;
  value?: unknown;
}

export interface RawOnshapeBomRow {
  rowId?: string;
  itemNumber?: string | number;
  itemSequence?: string | number;
  indentLevel?: number;
  excluded?: boolean;
  headerIdToValue?: Record<string, unknown>;
  entries?: RawOnshapeBomEntry[];
  propertyValues?: RawOnshapeBomEntry[];
  itemSource?: RawOnshapeItemSource;
}

export interface RawOnshapeBomResponse {
  bomTable?: {
    id?: string;
    name?: string;
    formatVersion?: string;
    headers?: RawOnshapeBomHeader[];
    // Onshape's current BOM JSON uses "items" for the non-header rows.
    // Keep "rows" as a compatibility fallback for older payload shapes.
    items?: RawOnshapeBomRow[];
    rows?: RawOnshapeBomRow[];
  };
}

export interface NormalizeBomContext {
  apiBaseUrl?: string;
  documentId?: string;
  wvm?: WvmType;
  wvmId?: string;
  elementId?: string;
}

type CanonicalField =
  | "itemNumber"
  | "partNumber"
  | "name"
  | "description"
  | "quantity"
  | "material"
  | "revision"
  | "mass"
  | "vendor"
  | "partType";

const FIELD_ALIASES: Record<CanonicalField, string[]> = {
  itemNumber: ["item", "itemnumber", "itemno", "itemsequence", "balloon", "findnumber"],
  partNumber: ["partnumber", "partno", "pn", "number", "sku"],
  name: ["name", "partname", "title", "component", "componentname"],
  description: ["description", "desc", "partdescription"],
  quantity: ["quantity", "qty", "count", "amount"],
  material: ["material", "mat", "alloy"],
  revision: ["revision", "rev", "version"],
  mass: ["mass", "weight", "partmass"],
  vendor: ["vendor", "supplier", "manufacturer", "mfg"],
  partType: ["parttype", "type", "category", "state", "appearance"],
};

function normalizeToken(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function resolveCanonicalField(header: RawOnshapeBomHeader): CanonicalField | null {
  const candidates = [header.propertyName, header.name, header.id, header.headerId]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map(normalizeToken);

  for (const candidate of candidates) {
    for (const [field, aliases] of Object.entries(FIELD_ALIASES) as Array<
      [CanonicalField, string[]]
    >) {
      if (aliases.includes(candidate)) {
        return field;
      }
    }
  }
  return null;
}

/**
 * Safely extracts a human-readable string from Onshape cell values, which may
 * be primitives or structured objects (e.g. `{ displayName: "6061-T6" }`, `{ value: 4 }`).
 */
export function extractCellString(raw: unknown): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (typeof raw === "number" || typeof raw === "boolean") {
    return String(raw);
  }
  if (typeof raw === "object") {
    const record = raw as Record<string, unknown>;
    if (typeof record.displayName === "string" && record.displayName.trim()) {
      return record.displayName.trim();
    }
    if (record.value !== undefined) {
      return extractCellString(record.value);
    }
    if (typeof record.name === "string" && record.name.trim()) {
      return record.name.trim();
    }
    if (typeof record.href === "string" && record.href.trim()) {
      return record.href.trim();
    }
  }
  return undefined;
}

export function parseQuantity(raw: unknown): number {
  const str = extractCellString(raw);
  if (!str) return 1;
  const cleaned = str.replace(/,/g, "").trim();
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return 1;
  return num;
}

function buildSourceId(source?: RawOnshapeItemSource): string | undefined {
  if (!source) return undefined;
  if (!source.documentId && !source.elementId && !source.partId) return undefined;
  const parts = [
    source.documentId ?? "",
    source.elementId ?? "",
    source.partId ?? "",
  ];
  if (source.configuration && source.configuration !== "default") {
    parts.push(source.configuration);
  }
  const joined = parts.join(":");
  return joined.replace(/:+$/, "").length > 0 ? joined : undefined;
}

function buildOnshapeUrl(
  source: RawOnshapeItemSource | undefined,
  context: NormalizeBomContext
): string | undefined {
  const base = (context.apiBaseUrl ?? "https://cad.onshape.com").replace(/\/+$/, "");

  const did = source?.documentId ?? context.documentId;
  const eid = source?.elementId ?? context.elementId;
  const wvmRaw = source?.wvmType ?? (source?.versionId ? "v" : undefined) ?? context.wvm ?? "w";
  const wvm = wvmRaw === "v" || wvmRaw === "m" ? wvmRaw : "w";
  const wvmId =
    source?.wvmId ??
    (wvm === "v" ? source?.versionId : undefined) ??
    source?.documentMicroversionId ??
    context.wvmId;

  if (did && wvmId && eid) {
    return `${base}/documents/${encodeURIComponent(did)}/${wvm}/${encodeURIComponent(
      wvmId
    )}/e/${encodeURIComponent(eid)}`;
  }

  if (source?.viewHref && /^https?:\/\//i.test(source.viewHref)) {
    return source.viewHref;
  }

  return undefined;
}

export function deriveStableKey(item: {
  sourceId?: string;
  partNumber?: string;
  itemNumber?: string;
  name: string;
}): string {
  if (item.sourceId && item.sourceId.trim()) {
    return `src:${item.sourceId.trim().toLowerCase()}`;
  }
  if (item.partNumber && item.partNumber.trim()) {
    return `pn:${item.partNumber.trim().toLowerCase()}`;
  }
  if (item.itemNumber && item.itemNumber.trim() && item.name.trim()) {
    return `item:${item.itemNumber.trim().toLowerCase()}|${item.name.trim().toLowerCase()}`;
  }
  return `name:${item.name.trim().toLowerCase()}`;
}

function readRowFieldMap(
  row: RawOnshapeBomRow,
  headerIdToField: Map<string, CanonicalField>,
  customHeaderIdToName: Map<string, string>
): { fields: Partial<Record<CanonicalField, unknown>>; customFields: Record<string, string> } {
  const result: Partial<Record<CanonicalField, unknown>> = {};
  const customFields: Record<string, string> = {};
  const assign = (canonical: CanonicalField | undefined, value: unknown) => {
    if (canonical && result[canonical] === undefined && value !== undefined) {
      result[canonical] = value;
    }
  };

  if (row.headerIdToValue && typeof row.headerIdToValue === "object") {
    for (const [headerId, value] of Object.entries(row.headerIdToValue)) {
      const canonical = headerIdToField.get(headerId);
      assign(canonical, value);
      if (!canonical) {
        const name = customHeaderIdToName.get(headerId);
        const text = extractCellString(value);
        if (name && text !== undefined) customFields[name] = text;
      }
    }
  }

  const entryList = row.entries ?? row.propertyValues ?? [];
  for (const entry of entryList) {
    const key = entry.propertyId ?? entry.headerId;
    if (!key) continue;
    const canonical = headerIdToField.get(key);
    assign(canonical, entry.value);
    if (!canonical) {
      const name = customHeaderIdToName.get(key);
      const text = extractCellString(entry.value);
      if (name && text !== undefined) customFields[name] = text;
    }
  }

  // Current Onshape BOM JSON can expose standard/custom BOM properties directly
  // on each item rather than through headerIdToValue/entries.
  const raw = row as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(raw)) {
    const normalized = normalizeToken(key);
    const directField = (Object.entries(FIELD_ALIASES) as Array<
      [CanonicalField, string[]]
    >).find(([, aliases]) => aliases.includes(normalized))?.[0];
    assign(directField, value);
  }

  // Some payloads put property cells under a generic properties object.
  for (const containerKey of ["properties", "propertyValues", "cells", "values"]) {
    const container = raw[containerKey];
    if (!container || typeof container !== "object" || Array.isArray(container)) continue;
    for (const [key, value] of Object.entries(container as Record<string, unknown>)) {
      const normalized = normalizeToken(key);
      const directField = (Object.entries(FIELD_ALIASES) as Array<
        [CanonicalField, string[]]
      >).find(([, aliases]) => aliases.includes(normalized))?.[0];
      assign(directField, value);

      if (headerIdToField.has(key)) {
        assign(headerIdToField.get(key), value);
      }
    }
  }

  return { fields: result, customFields };
}

function mergeDuplicateBomItems(existing: BomItem, incoming: BomItem): BomItem {
  return {
    ...existing,
    sourceId: existing.sourceId ?? incoming.sourceId,
    partNumber: existing.partNumber ?? incoming.partNumber,
    description: existing.description ?? incoming.description,
    material: existing.material ?? incoming.material,
    revision: existing.revision ?? incoming.revision,
    mass: existing.mass ?? incoming.mass,
    vendor: existing.vendor ?? incoming.vendor,
    partType: existing.partType ?? incoming.partType,
    onshapeUrl: existing.onshapeUrl ?? incoming.onshapeUrl,
    customFields: {
      ...(existing.customFields ?? {}),
      ...(incoming.customFields ?? {}),
    },
    quantity: Number((existing.quantity + incoming.quantity).toFixed(4)),
    name:
      existing.name && existing.name !== "Unnamed Component"
        ? existing.name
        : incoming.name,
  };
}

/**
 * Normalizes a raw Onshape BOM JSON payload into clean `BomItem[]`.
 * - Gracefully handles missing/null/custom headers and properties.
 * - Excludes rows marked `excluded: true`.
 * - Merges duplicate entries sharing the same stable key by summing quantities.
 * - Preserves deterministic ordering and assigns fallback item numbers when absent.
 */
export function normalizeOnshapeBom(
  payload: RawOnshapeBomResponse,
  context: NormalizeBomContext = {}
): BomItem[] {
  const bomTable = payload?.bomTable;
  if (!bomTable) {
    return [];
  }

  const rows = Array.isArray(bomTable.items)
    ? bomTable.items
    : Array.isArray(bomTable.rows)
      ? bomTable.rows
      : [];

  if (rows.length === 0) {
    return [];
  }

  const headers = Array.isArray(bomTable.headers) ? bomTable.headers : [];
  const headerIdToField = new Map<string, CanonicalField>();
  const customHeaderIdToName = new Map<string, string>();

  for (const header of headers) {
    const field = resolveCanonicalField(header);
    if (!field) {
      const customName = [header.name, header.propertyName]
        .find((v): v is string => typeof v === "string" && v.trim().length > 0);
      if (customName) {
        if (header.id) customHeaderIdToName.set(header.id, customName.trim());
        if (header.headerId) customHeaderIdToName.set(header.headerId, customName.trim());
        if (header.propertyName) customHeaderIdToName.set(header.propertyName, customName.trim());
      }
      continue;
    }
    if (header.id) headerIdToField.set(header.id, field);
    if (header.headerId) headerIdToField.set(header.headerId, field);
    if (header.propertyName) headerIdToField.set(header.propertyName, field);
  }

  const mergedByKey = new Map<string, BomItem>();
  const orderedKeys: string[] = [];

  rows.forEach((row, index) => {
    if (row.excluded) return;

    const fieldMapResult = readRowFieldMap(row, headerIdToField, customHeaderIdToName);
    const fieldMap = fieldMapResult.fields;
    const rawItemNumber =
      extractCellString(fieldMap.itemNumber) ??
      extractCellString(row.itemNumber) ??
      extractCellString(row.itemSequence);

    const partNumber = extractCellString(fieldMap.partNumber);
    const description = extractCellString(fieldMap.description);
    const rawName = extractCellString(fieldMap.name);
    const name = rawName ?? description ?? partNumber ?? "Unnamed Component";
    const material = extractCellString(fieldMap.material);
    const revision = extractCellString(fieldMap.revision);
    const mass = extractCellString(fieldMap.mass);
    const vendor = extractCellString(fieldMap.vendor);
    const partType = extractCellString(fieldMap.partType);
    const quantity = parseQuantity(fieldMap.quantity);
    const sourceId = buildSourceId(row.itemSource);
    const onshapeUrl = buildOnshapeUrl(row.itemSource, context);

    const itemNumber = rawItemNumber ?? String(index + 1);
    const stableKey = deriveStableKey({ sourceId, partNumber, itemNumber, name });

    const normalized: BomItem = {
      stableKey,
      sourceId,
      itemNumber,
      partNumber,
      name,
      description: description ?? rawName,
      quantity,
      material,
      revision,
      mass,
      vendor,
      partType,
      onshapeUrl,
      customFields: fieldMapResult.customFields,
    };

    const existing = mergedByKey.get(stableKey);
    if (existing) {
      mergedByKey.set(stableKey, mergeDuplicateBomItems(existing, normalized));
    } else {
      mergedByKey.set(stableKey, normalized);
      orderedKeys.push(stableKey);
    }
  });

  return orderedKeys.map((key, idx) => {
    const item = mergedByKey.get(key)!;
    return {
      ...item,
      itemNumber: item.itemNumber || String(idx + 1),
    };
  });
}

export function computeBomTotals(items: BomItem[]): {
  totalComponents: number;
  totalQuantity: number;
} {
  const totalQuantity = items.reduce((sum, item) => sum + (Number.isFinite(item.quantity) ? item.quantity : 0), 0);
  return {
    totalComponents: items.length,
    totalQuantity: Number(totalQuantity.toFixed(4)),
  };
}
