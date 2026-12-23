import { deriveStableKey } from "./bom-normalizer";
import {
  DEFAULT_HEADER_ROW_NUMBER,
  MANAGED_COLUMN_COUNT,
  MANAGED_SHEET_HEADERS,
  SYNC_KEY_HEADER,
  bomItemToSheetRow,
  buildMetadataRows,
} from "./sheet-format";
import {
  BomItem,
  ExistingSheetRow,
  MatchStrategy,
  ModifiedBomRow,
  SyncDiff,
  SyncFieldChange,
} from "./types";

const COMPARED_FIELDS: Array<{ key: keyof BomItem; label: string }> = [
  { key: "itemNumber", label: "Item" },
  { key: "partNumber", label: "Part Number" },
  { key: "description", label: "Description" },
  { key: "quantity", label: "Quantity" },
  { key: "material", label: "Material" },
  { key: "revision", label: "Revision" },
  { key: "mass", label: "Mass" },
  { key: "vendor", label: "Vendor" },
  { key: "partType", label: "Part Type" },
  { key: "onshapeUrl", label: "Onshape URL" },
];

type SheetHeaderMapping = {
  headerRowIndex: number; // 0-indexed
  columns: {
    itemNumber?: number;
    partNumber?: number;
    description?: number;
    quantity?: number;
    material?: number;
    revision?: number;
    mass?: number;
    vendor?: number;
    partType?: number;
    onshapeUrl?: number;
    name?: number;
    syncKey?: number;
  };
  managedIndices: Set<number>;
  extraHeaders: Array<{ colIndex: number; name: string }>;
  rawHeaderRow: string[];
};

const HEADER_ALIASES: Record<keyof SheetHeaderMapping["columns"], string[]> = {
  itemNumber: ["item", "itemno", "itemnumber"],
  partNumber: ["partnumber", "partno", "pn"],
  description: ["description", "desc"],
  quantity: ["quantity", "qty"],
  material: ["material", "mat"],
  revision: ["revision", "rev"],
  mass: ["mass", "weight"],
  vendor: ["vendor", "supplier"],
  partType: ["parttype", "type"],
  onshapeUrl: ["onshapeurl", "url", "link", "onshapelink"],
  name: ["name", "partname"],
  syncKey: ["synckey", "onshapesynckey", "syncid"],
};

function normalizeHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function unescapeSheetText(raw: string | undefined): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  const trimmed = String(raw).trim();
  if (!trimmed) return undefined;
  return trimmed;
}

/**
 * Extracts raw URL from either plain text or a Google Sheets =HYPERLINK("url", "label") formula.
 */
function extractUrlFromCell(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const match = trimmed.match(/^=HYPERLINK\("((?:[^"]|"")*)"/i);
  if (match) {
    return match[1].replace(/""/g, '"').trim();
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

function parseSheetQuantity(raw: string | undefined): number {
  if (!raw) return 0;
  const num = Number(String(raw).replace(/,/g, "").trim());
  return Number.isFinite(num) ? num : 0;
}

/**
 * Scans the top 15 rows of a sheet to locate the BOM header row (even if the
 * user has a metadata block above it or started the table at row 1).
 */
export function detectSheetHeader(rows: string[][]): SheetHeaderMapping | null {
  const maxScan = Math.min(rows.length, 15);
  let best: SheetHeaderMapping | null = null;
  let bestScore = 0;

  for (let r = 0; r < maxScan; r++) {
    const row = rows[r] ?? [];
    const columns: SheetHeaderMapping["columns"] = {};
    const managedIndices = new Set<number>();
    let score = 0;

    row.forEach((cell, c) => {
      const normalized = normalizeHeader(String(cell ?? ""));
      if (!normalized) return;

      for (const [key, aliases] of Object.entries(HEADER_ALIASES) as Array<
        [keyof SheetHeaderMapping["columns"], string[]]
      >) {
        if (aliases.includes(normalized) && columns[key] === undefined) {
          columns[key] = c;
          managedIndices.add(c);
          score += key === "syncKey" || key === "partNumber" || key === "quantity" ? 2 : 1;
          break;
        }
      }
    });

    // Require at least two recognized BOM columns including either quantity, partNumber, or description
    const hasCore =
      columns.quantity !== undefined ||
      columns.partNumber !== undefined ||
      columns.description !== undefined;

    if (hasCore && score >= 3 && score > bestScore) {
      const extraHeaders: Array<{ colIndex: number; name: string }> = [];
      row.forEach((cell, c) => {
        if (!managedIndices.has(c) && String(cell ?? "").trim().length > 0) {
          extraHeaders.push({ colIndex: c, name: String(cell).trim() });
        }
      });

      best = {
        headerRowIndex: r,
        columns,
        managedIndices,
        extraHeaders,
        rawHeaderRow: row.map((v) => String(v ?? "")),
      };
      bestScore = score;
    }
  }

  return best;
}

export interface ParsedSheetState {
  isInitialSync: boolean;
  headerMapping: SheetHeaderMapping | null;
  existingRows: ExistingSheetRow[];
  /** Non-BOM rows found below a blank separator after the managed BOM region. */
  bottomRows: string[][];
}

export function parseExistingSheet(rows: string[][]): ParsedSheetState {
  if (!rows || rows.length === 0) {
    return {
      isInitialSync: true,
      headerMapping: null,
      existingRows: [],
      bottomRows: [],
    };
  }

  const headerMapping = detectSheetHeader(rows);
  if (!headerMapping) {
    // Sheet has no recognized BOM header yet; preserve any unrelated rows below
    const hasContent = rows.some((r) => r.some((cell) => String(cell ?? "").trim().length > 0));
    return {
      isInitialSync: true,
      headerMapping: null,
      existingRows: [],
      bottomRows: hasContent ? rows : [],
    };
  }

  const { headerRowIndex, columns, managedIndices } = headerMapping;
  const existingRows: ExistingSheetRow[] = [];
  let bottomStartIndex = rows.length;

  for (let r = headerRowIndex + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const hasManagedContent = Array.from(managedIndices).some(
      (idx) => String(row[idx] ?? "").trim().length > 0
    );

    if (!hasManagedContent) {
      // First blank row in the managed columns marks the end of the BOM table;
      // anything after this row is preserved untouched as unrelated content.
      const remainingHasContent = rows
        .slice(r + 1)
        .some((subRow) => subRow.some((cell) => String(cell ?? "").trim().length > 0));
      if (remainingHasContent) {
        bottomStartIndex = r + 1;
      }
      break;
    }

    const getCell = (colIdx: number | undefined): string | undefined =>
      colIdx !== undefined ? row[colIdx] : undefined;

    const itemNumber = unescapeSheetText(getCell(columns.itemNumber)) ?? "";
    const partNumber = unescapeSheetText(getCell(columns.partNumber));
    const description = unescapeSheetText(getCell(columns.description));
    const name =
      unescapeSheetText(getCell(columns.name)) ??
      description ??
      partNumber ??
      "Unnamed Component";
    const quantity = parseSheetQuantity(getCell(columns.quantity));
    const material = unescapeSheetText(getCell(columns.material));
    const revision = unescapeSheetText(getCell(columns.revision));
    const mass = unescapeSheetText(getCell(columns.mass));
    const vendor = unescapeSheetText(getCell(columns.vendor));
    const partType = unescapeSheetText(getCell(columns.partType));
    const onshapeUrl = extractUrlFromCell(getCell(columns.onshapeUrl));
    const syncKey = unescapeSheetText(getCell(columns.syncKey));

    const sourceId = syncKey?.startsWith("src:") ? syncKey.slice(4) : undefined;
    const stableKey =
      syncKey ?? deriveStableKey({ sourceId, partNumber, itemNumber, name });

    const extraCells: Array<{ colIndex: number; value: string }> = [];
    for (let c = 0; c < row.length; c++) {
      if (!managedIndices.has(c) && row[c] !== undefined && String(row[c]).length > 0) {
        extraCells.push({ colIndex: c, value: String(row[c]) });
      }
    }

    existingRows.push({
      sheetRowNumber: r + 1,
      syncKey,
      item: {
        stableKey,
        sourceId,
        itemNumber,
        partNumber,
        name,
        description,
        quantity,
        material,
        revision,
        mass,
        vendor,
        partType,
        onshapeUrl,
      },
      extraCells,
    });
  }

  const bottomRows =
    bottomStartIndex < rows.length ? rows.slice(bottomStartIndex) : [];

  return {
    isInitialSync: false,
    headerMapping,
    existingRows,
    bottomRows,
  };
}

function normKey(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

function formatComparable(field: keyof BomItem, value: unknown): string {
  if (value === undefined || value === null) return "";
  if (field === "quantity") {
    const num = Number(value);
    if (!Number.isFinite(num)) return "";
    return String(Number(num.toFixed(4)));
  }
  return String(value).trim();
}

export function diffBomItems(existing: BomItem, incoming: BomItem): SyncFieldChange[] {
  const changes: SyncFieldChange[] = [];

  for (const { key, label } of COMPARED_FIELDS) {
    // Don't treat an empty existing URL or auto-shifted item number from unrelated edits
    // differently when values genuinely differ — report every meaningful change clearly.
    const before = formatComparable(key, existing[key]);
    const after = formatComparable(key, incoming[key]);

    if (before !== after) {
      // Avoid noisy URL-only churn if both point to empty string; otherwise include.
      changes.push({
        field: key,
        label,
        before: before || "—",
        after: after || "—",
      });
    }
  }

  return changes;
}

/**
 * Matches incoming Onshape BOM items against existing Google Sheet rows using
 * the required priority order:
 * 1. Onshape source identifier / `_sync_key`
 * 2. Part Number (trimmed, case-insensitive)
 * 3. Item Number + Part Number
 * 4. Normalized Name (only when unique on both sides)
 */
function matchRows(
  incomingItems: BomItem[],
  existingRows: ExistingSheetRow[]
): {
  matched: Array<{
    incoming: BomItem;
    existing: ExistingSheetRow;
    strategy: MatchStrategy;
  }>;
  unmatchedIncoming: BomItem[];
  unmatchedExisting: ExistingSheetRow[];
} {
  const matched: Array<{
    incoming: BomItem;
    existing: ExistingSheetRow;
    strategy: MatchStrategy;
  }> = [];

  const remainingIncoming = new Set(incomingItems.map((_, i) => i));
  const remainingExisting = new Set(existingRows.map((_, i) => i));

  function takeMatch(inIdx: number, exIdx: number, strategy: MatchStrategy) {
    remainingIncoming.delete(inIdx);
    remainingExisting.delete(exIdx);
    matched.push({
      incoming: incomingItems[inIdx],
      existing: existingRows[exIdx],
      strategy,
    });
  }

  // Pass 1: Onshape source identifier / _sync_key
  for (const inIdx of Array.from(remainingIncoming)) {
    const incoming = incomingItems[inIdx];
    const inSrc = normKey(incoming.sourceId);
    const inKey = normKey(incoming.stableKey);

    for (const exIdx of Array.from(remainingExisting)) {
      const existing = existingRows[exIdx];
      const exSrc = normKey(existing.item.sourceId);
      const exKey = normKey(existing.syncKey);

      if (
        (inSrc && exSrc && inSrc === exSrc) ||
        (inKey && exKey && inKey.startsWith("src:") && inKey === exKey)
      ) {
        takeMatch(inIdx, exIdx, "source_id");
        break;
      }
    }
  }

  // Pass 2: Item Number + Part Number (checked before lone Part Number only when duplicate part numbers exist;
  // check unique Part Number first to match spec ordering cleanly).
  const incomingPnCounts = new Map<string, number>();
  for (const idx of remainingIncoming) {
    const pn = normKey(incomingItems[idx].partNumber);
    if (pn) incomingPnCounts.set(pn, (incomingPnCounts.get(pn) ?? 0) + 1);
  }
  const existingPnCounts = new Map<string, number>();
  for (const idx of remainingExisting) {
    const pn = normKey(existingRows[idx].item.partNumber);
    if (pn) existingPnCounts.set(pn, (existingPnCounts.get(pn) ?? 0) + 1);
  }

  // Pass 2: Unique Part Number
  for (const inIdx of Array.from(remainingIncoming)) {
    const pn = normKey(incomingItems[inIdx].partNumber);
    if (!pn || incomingPnCounts.get(pn) !== 1 || existingPnCounts.get(pn) !== 1) continue;

    for (const exIdx of Array.from(remainingExisting)) {
      if (normKey(existingRows[exIdx].item.partNumber) === pn) {
        takeMatch(inIdx, exIdx, "part_number");
        break;
      }
    }
  }

  // Pass 3: Item Number + Part Number (handles cases where PN appears more than once)
  for (const inIdx of Array.from(remainingIncoming)) {
    const incoming = incomingItems[inIdx];
    const pn = normKey(incoming.partNumber);
    const itemNo = normKey(incoming.itemNumber);
    if (!pn || !itemNo) continue;

    for (const exIdx of Array.from(remainingExisting)) {
      const existing = existingRows[exIdx].item;
      if (normKey(existing.partNumber) === pn && normKey(existing.itemNumber) === itemNo) {
        takeMatch(inIdx, exIdx, "item_and_part_number");
        break;
      }
    }
  }

  // Pass 3b: Remaining single Part Number fallback (e.g. if duplicates collapsed)
  for (const inIdx of Array.from(remainingIncoming)) {
    const pn = normKey(incomingItems[inIdx].partNumber);
    if (!pn) continue;

    for (const exIdx of Array.from(remainingExisting)) {
      if (normKey(existingRows[exIdx].item.partNumber) === pn) {
        takeMatch(inIdx, exIdx, "part_number");
        break;
      }
    }
  }

  // Pass 4: Fallback on unique normalized name / description
  const inNameCounts = new Map<string, number>();
  for (const idx of remainingIncoming) {
    const key = normKey(incomingItems[idx].name || incomingItems[idx].description);
    if (key) inNameCounts.set(key, (inNameCounts.get(key) ?? 0) + 1);
  }
  const exNameCounts = new Map<string, number>();
  for (const idx of remainingExisting) {
    const key = normKey(
      existingRows[idx].item.name || existingRows[idx].item.description
    );
    if (key) exNameCounts.set(key, (exNameCounts.get(key) ?? 0) + 1);
  }

  for (const inIdx of Array.from(remainingIncoming)) {
    const key = normKey(incomingItems[inIdx].name || incomingItems[inIdx].description);
    if (!key || inNameCounts.get(key) !== 1 || exNameCounts.get(key) !== 1) continue;

    for (const exIdx of Array.from(remainingExisting)) {
      const exKey = normKey(
        existingRows[exIdx].item.name || existingRows[exIdx].item.description
      );
      if (exKey === key) {
        takeMatch(inIdx, exIdx, "name");
        break;
      }
    }
  }

  return {
    matched,
    unmatchedIncoming: Array.from(remainingIncoming).map((i) => incomingItems[i]),
    unmatchedExisting: Array.from(remainingExisting).map((i) => existingRows[i]),
  };
}

/**
 * Computes the smart synchronization diff between incoming Onshape BOM items
 * and the current state of a Google Sheet tab.
 */
export function computeSyncDiff(
  incomingItems: BomItem[],
  sheetRows: string[][]
): { diff: SyncDiff; parsed: ParsedSheetState } {
  const parsed = parseExistingSheet(sheetRows);

  if (parsed.isInitialSync) {
    return {
      parsed,
      diff: {
        added: incomingItems,
        modified: [],
        removed: [],
        unchanged: [],
        summary: {
          addedCount: incomingItems.length,
          modifiedCount: 0,
          removedCount: 0,
          unchangedCount: 0,
        },
        isInitialSync: true,
        headerRowIndex: DEFAULT_HEADER_ROW_NUMBER - 1,
        preservedBottomRowCount: parsed.bottomRows.length,
        preservedExtraColumns: [],
      },
    };
  }

  const { matched, unmatchedIncoming, unmatchedExisting } = matchRows(
    incomingItems,
    parsed.existingRows
  );

  const modified: ModifiedBomRow[] = [];
  const unchanged: SyncDiff["unchanged"] = [];

  for (const entry of matched) {
    const changes = diffBomItems(entry.existing.item, entry.incoming);
    if (changes.length > 0) {
      modified.push({
        incoming: entry.incoming,
        existing: entry.existing,
        matchStrategy: entry.strategy,
        changes,
      });
    } else {
      unchanged.push({
        incoming: entry.incoming,
        existing: entry.existing,
        matchStrategy: entry.strategy,
      });
    }
  }

  return {
    parsed,
    diff: {
      added: unmatchedIncoming,
      modified,
      removed: unmatchedExisting,
      unchanged,
      summary: {
        addedCount: unmatchedIncoming.length,
        modifiedCount: modified.length,
        removedCount: unmatchedExisting.length,
        unchangedCount: unchanged.length,
      },
      isInitialSync: false,
      headerRowIndex: parsed.headerMapping?.headerRowIndex ?? DEFAULT_HEADER_ROW_NUMBER - 1,
      preservedBottomRowCount: parsed.bottomRows.length,
      preservedExtraColumns:
        parsed.headerMapping?.extraHeaders.map((h) => h.name) ?? [],
    },
  };
}

/**
 * Builds the complete reconciled worksheet grid while preserving:
 * - User-added custom columns (e.g., Unit Cost, Purchased, In Stock, Notes)
 * - Unrelated rows below the managed BOM table
 */
export function buildSyncedSheetValues(params: {
  incomingItems: BomItem[];
  parsed: ParsedSheetState;
  diff: SyncDiff;
  documentName: string;
  assemblyName: string;
  syncedAtIso: string;
}): {
  values: Array<Array<string | number>>;
  headerRowNumber: number;
  totalColumns: number;
  dataRowCount: number;
} {
  const { incomingItems, parsed, diff, documentName, assemblyName, syncedAtIso } = params;

  // Columns configured in the Onshape BOM are first-class managed columns.
  // Their names are taken directly from the BOM data instead of maintaining
  // another hard-coded list in this app.
  const dynamicNames: string[] = [];
  const seenDynamic = new Set<string>();
  for (const item of incomingItems) {
    for (const name of Object.keys(item.customFields ?? {})) {
      const trimmed = name.trim();
      const key = normalizeHeader(trimmed);
      if (!trimmed || seenDynamic.has(key)) continue;
      seenDynamic.add(key);
      dynamicNames.push(trimmed);
    }
  }

  const extraHeaders = parsed.headerMapping?.extraHeaders ?? [];
  const dynamicStart = MANAGED_COLUMN_COUNT;
  const dynamicIndexByName = new Map<string, number>();
  dynamicNames.forEach((name, index) => {
    dynamicIndexByName.set(normalizeHeader(name), dynamicStart + index);
  });

  // Preserve user-created columns, but don't duplicate a column that is now
  // sourced directly from Onshape.
  const preservedExtras = extraHeaders.filter(
    (extra) => !dynamicIndexByName.has(normalizeHeader(extra.name))
  );

  const remappedExtras = new Map<number, number>();
  let nextExtraCol = dynamicStart + dynamicNames.length;
  for (const extra of preservedExtras) {
    const target = nextExtraCol++;
    remappedExtras.set(extra.colIndex, target);
  }

  const finalTotalColumns = Math.max(
    MANAGED_COLUMN_COUNT,
    dynamicStart + dynamicNames.length,
    nextExtraCol
  );

  const headerRow: string[] = new Array(finalTotalColumns).fill("");
  MANAGED_SHEET_HEADERS.forEach((h, i) => {
    headerRow[i] = h;
  });
  dynamicNames.forEach((name, index) => {
    headerRow[dynamicStart + index] = name;
  });
  preservedExtras.forEach((extra) => {
    const target = remappedExtras.get(extra.colIndex);
    if (target !== undefined) headerRow[target] = extra.name;
  });

  const extraCellsByIncomingKey = new Map<
    string,
    Array<{ colIndex: number; value: string }>
  >();
  for (const entry of [...diff.unchanged, ...diff.modified]) {
    if (entry.existing.extraCells.length > 0) {
      extraCellsByIncomingKey.set(entry.incoming.stableKey, entry.existing.extraCells);
    }
  }

  const metadataRows = buildMetadataRows({ documentName, assemblyName, syncedAtIso });

  const dataRows: Array<Array<string | number>> = incomingItems.map((item) => {
    const rawExtras = extraCellsByIncomingKey.get(item.stableKey) ?? [];
    const mappedExtras = rawExtras
      .map((cell) => {
        const targetIndex = remappedExtras.get(cell.colIndex);
        return targetIndex !== undefined
          ? { colIndex: targetIndex, value: cell.value }
          : null;
      })
      .filter((cell): cell is { colIndex: number; value: string } => cell !== null);

    const dynamicCells = Object.entries(item.customFields ?? {})
      .map(([name, value]) => {
        const targetIndex = dynamicIndexByName.get(normalizeHeader(name));
        return targetIndex !== undefined
          ? { colIndex: targetIndex, value }
          : null;
      })
      .filter((cell): cell is { colIndex: number; value: string } => cell !== null);

    return bomItemToSheetRow(
      item,
      mappedExtras,
      finalTotalColumns,
      dynamicCells
    );
  });

  const values: Array<Array<string | number>> = [
    ...metadataRows,
    headerRow,
    ...dataRows,
  ];

  if (parsed.bottomRows.length > 0) {
    values.push([""]);
    for (const row of parsed.bottomRows) values.push(row);
  }

  return {
    values,
    headerRowNumber: metadataRows.length + 1,
    totalColumns: finalTotalColumns,
    dataRowCount: dataRows.length,
  };
}

/**
 * Helper used in tests/metadata previews to describe changes cleanly.
 */
export function buildHumanChangeSummary(diff: SyncDiff, limit = 10): string[] {
  const lines: string[] = [];
  for (const item of diff.added.slice(0, limit)) {
    const label = item.partNumber ? `${item.partNumber} ${item.name}` : item.name;
    lines.push(`+ ${label}`);
  }
  for (const mod of diff.modified.slice(0, limit)) {
    const label = mod.incoming.partNumber
      ? `${mod.incoming.partNumber} ${mod.incoming.name}`
      : mod.incoming.name;
    const summary = mod.changes
      .map((c) => `${c.label}: ${c.before} → ${c.after}`)
      .join(", ");
    lines.push(`~ ${label} (${summary})`);
  }
  for (const rem of diff.removed.slice(0, limit)) {
    const label = rem.item.partNumber
      ? `${rem.item.partNumber} ${rem.item.name}`
      : rem.item.name;
    lines.push(`- ${label}`);
  }
  return lines;
}

export { SYNC_KEY_HEADER };
