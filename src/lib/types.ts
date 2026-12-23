/**
 * Core domain types for Onshape BOM -> Google Sheets Sync.
 * Designed to stay lean for MVP while leaving clean extension points
 * for FRC/robotics workflows (cost, purchasing, inventory, subsystems, notes).
 */

export type WvmType = "w" | "v" | "m";

/**
 * Optional robotics/manufacturing extension fields reserved for future sync columns
 * and custom column mappings without changing the core BOM item contract.
 */
export interface BomExtensionFields {
  unitCost?: number;
  totalCost?: number;
  purchased?: boolean;
  inStock?: number;
  manufacturingMethod?: string;
  subsystem?: string;
  robot?: string;
  notes?: string;
}

export interface BomItem {
  /** Deterministic key used for row matching across syncs (never displayed to end users). */
  stableKey: string;
  /** Onshape source identifier when available (documentId:elementId:partId[:config]). */
  sourceId?: string;
  itemNumber: string;
  partNumber?: string;
  name: string;
  description?: string;
  quantity: number;
  material?: string;
  revision?: string;
  mass?: string;
  vendor?: string;
  partType?: string;
  onshapeUrl?: string;
  /** Values from any additional columns configured in the Onshape BOM template. */
  customFields?: Record<string, string>;
  /** Extension slot for future FRC purchasing/inventory fields. */
  extensions?: BomExtensionFields;
}

export interface BomColumnDefinition {
  key: keyof Pick<
    BomItem,
    | "itemNumber"
    | "partNumber"
    | "name"
    | "description"
    | "quantity"
    | "material"
    | "revision"
    | "mass"
    | "vendor"
    | "partType"
    | "onshapeUrl"
  >;
  header: string;
  shortLabel: string;
  defaultVisible: boolean;
  align: "left" | "right";
  mono?: boolean;
}

export const BOM_COLUMNS: BomColumnDefinition[] = [
  { key: "itemNumber", header: "Item", shortLabel: "Item", defaultVisible: true, align: "left", mono: true },
  { key: "partNumber", header: "Part Number", shortLabel: "Part No.", defaultVisible: true, align: "left", mono: true },
  { key: "name", header: "Name", shortLabel: "Name", defaultVisible: false, align: "left" },
  { key: "description", header: "Description", shortLabel: "Description", defaultVisible: true, align: "left" },
  { key: "quantity", header: "Quantity", shortLabel: "Qty", defaultVisible: true, align: "right", mono: true },
  { key: "material", header: "Material", shortLabel: "Material", defaultVisible: true, align: "left" },
  { key: "revision", header: "Revision", shortLabel: "Rev", defaultVisible: true, align: "left", mono: true },
  { key: "mass", header: "Mass", shortLabel: "Mass", defaultVisible: true, align: "right", mono: true },
  { key: "vendor", header: "Vendor", shortLabel: "Vendor", defaultVisible: true, align: "left" },
  { key: "partType", header: "Part Type", shortLabel: "Type", defaultVisible: false, align: "left" },
  { key: "onshapeUrl", header: "Onshape URL", shortLabel: "Link", defaultVisible: true, align: "left" },
];

export interface OnshapeDocument {
  id: string;
  name: string;
  description?: string;
  modifiedAt?: string;
  ownerName?: string;
  defaultWorkspace?: {
    id: string;
    name: string;
  };
}

export interface OnshapeRef {
  id: string;
  name: string;
  type: WvmType;
  description?: string;
  createdAt?: string;
  modifiedAt?: string;
}

export interface OnshapeElement {
  id: string;
  name: string;
  type: string;
  elementType?: string;
  thumbnailInfo?: string;
}

export interface BomResponse {
  documentId: string;
  documentName: string;
  wvm: WvmType;
  wvmId: string;
  refName: string;
  elementId: string;
  assemblyName: string;
  items: BomItem[];
  retrievedAt: string;
  totalComponents: number;
  totalQuantity: number;
  sourceUrl: string;
  isDemo?: boolean;
}

export interface GoogleSpreadsheetSummary {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface GoogleSheetTab {
  sheetId: number;
  title: string;
  rowCount: number;
  columnCount: number;
  index: number;
}

export interface SyncFieldChange {
  field: keyof BomItem;
  label: string;
  before: string;
  after: string;
}

export type MatchStrategy =
  | "source_id"
  | "part_number"
  | "item_and_part_number"
  | "name";

export interface ExistingSheetRow {
  /** 1-indexed spreadsheet row number where this item currently lives. */
  sheetRowNumber: number;
  syncKey?: string;
  item: BomItem;
  /** Raw values for any extra user-managed columns beyond the managed BOM headers. */
  extraCells: Array<{ colIndex: number; value: string }>;
}

export interface ModifiedBomRow {
  incoming: BomItem;
  existing: ExistingSheetRow;
  matchStrategy: MatchStrategy;
  changes: SyncFieldChange[];
}

export interface SyncDiff {
  added: BomItem[];
  modified: ModifiedBomRow[];
  removed: ExistingSheetRow[];
  unchanged: Array<{
    incoming: BomItem;
    existing: ExistingSheetRow;
    matchStrategy: MatchStrategy;
  }>;
  summary: {
    addedCount: number;
    modifiedCount: number;
    removedCount: number;
    unchangedCount: number;
  };
  /** True when the destination tab has no recognized BOM header yet. */
  isInitialSync: boolean;
  headerRowIndex: number;
  /** Preserved unrelated user rows located below the managed BOM table. */
  preservedBottomRowCount: number;
  /** Preserved user-added custom columns to the right of the managed BOM table. */
  preservedExtraColumns: string[];
}

export interface SyncHistoryEntry {
  id: string;
  timestamp: string;
  status: "success" | "error";
  documentName: string;
  assemblyName: string;
  spreadsheetId: string;
  spreadsheetName: string;
  tabName: string;
  spreadsheetUrl?: string;
  addedCount: number;
  modifiedCount: number;
  removedCount: number;
  unchangedCount: number;
  errorMessage?: string;
  changesPreview?: string[];
}

export interface AuthProviderStatus {
  configured: boolean;
  connected: boolean;
  user?: {
    name?: string;
    email?: string;
  };
  missingEnvVars: string[];
}

export interface AppStatusResponse {
  onshape: AuthProviderStatus;
  google: AuthProviderStatus;
  sessionConfigured: boolean;
  demoModeAllowed: boolean;
}

export interface OAuthSession {
  accessToken: string;
  refreshToken?: string;
  /** Epoch milliseconds when accessToken expires. */
  expiresAt: number;
  userName?: string;
  userEmail?: string;
}
