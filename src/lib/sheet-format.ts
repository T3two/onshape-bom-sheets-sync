import { BomItem } from "./types";

/**
 * Managed spreadsheet layout:
 * Rows 1-4: Metadata header block (Source, Document, Assembly, Last Synced)
 * Row 5:    Blank separator row
 * Row 6:    Table header row (frozen!)
 * Row 7+:   BOM line items
 *
 * Extra user-created columns to the right of managed headers (col M+)
 * and unrelated rows below a blank separator after the BOM are preserved on sync.
 */
export const METADATA_ROW_COUNT = 4;
export const DEFAULT_HEADER_ROW_NUMBER = 6; // 1-indexed
export const SYNC_KEY_HEADER = "_sync_key";

export const MANAGED_SHEET_HEADERS = [
  "Item",
  "Part Number",
  "Description",
  "Quantity",
  "Material",
  "Revision",
  "Mass",
  "Vendor",
  "Part Type",
  "Onshape URL",
  "Name",
  SYNC_KEY_HEADER,
] as const;

export const MANAGED_COLUMN_COUNT = MANAGED_SHEET_HEADERS.length;
export const SYNC_KEY_COL_INDEX = MANAGED_COLUMN_COUNT - 1; // 0-indexed (col L)
export const QUANTITY_COL_INDEX = 3; // 0-indexed (col D)
export const ONSHAPE_URL_COL_INDEX = 9; // 0-indexed (col J)

/**
 * Converts a 0-indexed column number to A1 column letters (0 -> "A", 25 -> "Z", 26 -> "AA").
 */
export function columnIndexToLetter(index: number): string {
  let col = "";
  let n = index;
  while (n >= 0) {
    col = String.fromCharCode((n % 26) + 65) + col;
    n = Math.floor(n / 26) - 1;
  }
  return col;
}

/**
 * Safely quotes a Google Sheets tab name for A1 notation.
 */
export function quoteSheetName(tabName: string): string {
  const escaped = tabName.replace(/'/g, "''");
  return `'${escaped}'`;
}

/**
 * Prevents spreadsheet formula injection on plain-text user values.
 */
export function escapeSheetText(value: string | undefined): string {
  if (!value) return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

/**
 * Builds a clickable Google Sheets =HYPERLINK formula when the URL is http(s).
 */
export function formatOnshapeUrlCell(url: string | undefined): string {
  if (!url) return "";
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    return "";
  }
  const safeUrl = trimmed.replace(/"/g, '""');
  return `=HYPERLINK("${safeUrl}", "Open in Onshape")`;
}

/**
 * Formats a timestamp cleanly for spreadsheet metadata display.
 */
export function formatSyncTimestamp(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export function buildMetadataRows(params: {
  documentName: string;
  assemblyName: string;
  syncedAtIso: string;
}): string[][] {
  return [
    ["Source:", "Onshape"],
    ["Document:", escapeSheetText(params.documentName)],
    ["Assembly:", escapeSheetText(params.assemblyName)],
    ["Last Synced:", formatSyncTimestamp(params.syncedAtIso)],
    [""],
  ];
}

export function bomItemToSheetRow(
  item: BomItem,
  extraCells: Array<{ colIndex: number; value: string }> = [],
  totalColumns: number = MANAGED_COLUMN_COUNT,
  customCells: Array<{ colIndex: number; value: string }> = []
): Array<string | number> {
  const width = Math.max(
    totalColumns,
    MANAGED_COLUMN_COUNT,
    ...extraCells.map((c) => c.colIndex + 1)
  );
  const row: Array<string | number> = new Array(width).fill("");

  row[0] = escapeSheetText(item.itemNumber);
  row[1] = escapeSheetText(item.partNumber);
  row[2] = escapeSheetText(item.description ?? item.name);
  row[3] = item.quantity;
  row[4] = escapeSheetText(item.material);
  row[5] = escapeSheetText(item.revision);
  row[6] = escapeSheetText(item.mass);
  row[7] = escapeSheetText(item.vendor);
  row[8] = escapeSheetText(item.partType);
  row[9] = formatOnshapeUrlCell(item.onshapeUrl);
  row[10] = escapeSheetText(item.name);
  row[SYNC_KEY_COL_INDEX] = item.stableKey;

  for (const extra of extraCells) {
    if (extra.colIndex >= MANAGED_COLUMN_COUNT) {
      row[extra.colIndex] = extra.value;
    }
  }

  for (const custom of customCells) {
    if (custom.colIndex >= MANAGED_COLUMN_COUNT) {
      row[custom.colIndex] = custom.value;
    }
  }

  return row;
}

/**
 * Generates Google Sheets `spreadsheets.batchUpdate` requests to give the
 * synced worksheet clean engineering formatting:
 * - Bold, lightly shaded header row
 * - Frozen rows through the header row
 * - Basic filter across the managed BOM columns
 * - Right-aligned number formatting for Quantity
 * - Subtle metadata label styling
 * - Hidden `_sync_key` column
 * - Auto-resized visible columns
 */
export function buildSheetFormattingRequests(params: {
  sheetId: number;
  headerRowNumber: number; // 1-indexed
  dataRowCount: number;
  totalColumns: number;
}): Array<Record<string, unknown>> {
  const { sheetId, headerRowNumber, dataRowCount, totalColumns } = params;
  const headerRowIndex = headerRowNumber - 1; // 0-indexed
  const endRowIndex = Math.max(headerRowIndex + 1, headerRowIndex + 1 + dataRowCount);
  const managedEndCol = Math.min(totalColumns, MANAGED_COLUMN_COUNT);

  const requests: Array<Record<string, unknown>> = [
    // Freeze through header row
    {
      updateSheetProperties: {
        properties: {
          sheetId,
          gridProperties: {
            frozenRowCount: headerRowNumber,
          },
        },
        fields: "gridProperties.frozenRowCount",
      },
    },
    // Metadata labels bold + muted slate
    ...(headerRowIndex >= METADATA_ROW_COUNT
      ? [
          {
            repeatCell: {
              range: {
                sheetId,
                startRowIndex: 0,
                endRowIndex: METADATA_ROW_COUNT,
                startColumnIndex: 0,
                endColumnIndex: 1,
              },
              cell: {
                userEnteredFormat: {
                  textFormat: {
                    bold: true,
                    fontSize: 10,
                    foregroundColor: { red: 0.28, green: 0.33, blue: 0.41 },
                  },
                },
              },
              fields: "userEnteredFormat.textFormat",
            },
          },
          {
            repeatCell: {
              range: {
                sheetId,
                startRowIndex: 0,
                endRowIndex: METADATA_ROW_COUNT,
                startColumnIndex: 1,
                endColumnIndex: 4,
              },
              cell: {
                userEnteredFormat: {
                  textFormat: {
                    fontSize: 10,
                    foregroundColor: { red: 0.07, green: 0.09, blue: 0.15 },
                  },
                },
              },
              fields: "userEnteredFormat.textFormat",
            },
          },
        ]
      : []),
    // Header row styling: bold, subtle engineering blue-gray fill, bottom border
    {
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: headerRowIndex,
          endRowIndex: headerRowIndex + 1,
          startColumnIndex: 0,
          endColumnIndex: managedEndCol,
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.94, green: 0.96, blue: 0.98 },
            textFormat: {
              bold: true,
              fontSize: 10,
              foregroundColor: { red: 0.07, green: 0.09, blue: 0.15 },
            },
            horizontalAlignment: "LEFT",
            verticalAlignment: "MIDDLE",
            borders: {
              top: {
                style: "SOLID",
                color: { red: 0.8, green: 0.83, blue: 0.88 },
              },
              bottom: {
                style: "SOLID_MEDIUM",
                color: { red: 0.2, green: 0.25, blue: 0.33 },
              },
            },
          },
        },
        fields:
          "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,borders)",
      },
    },
    // Header row height
    {
      updateDimensionProperties: {
        range: {
          sheetId,
          dimension: "ROWS",
          startIndex: headerRowIndex,
          endIndex: headerRowIndex + 1,
        },
        properties: { pixelSize: 34 },
        fields: "pixelSize",
      },
    },
    // Right-align Quantity header
    {
      repeatCell: {
        range: {
          sheetId,
          startRowIndex: headerRowIndex,
          endRowIndex: headerRowIndex + 1,
          startColumnIndex: QUANTITY_COL_INDEX,
          endColumnIndex: QUANTITY_COL_INDEX + 1,
        },
        cell: {
          userEnteredFormat: {
            horizontalAlignment: "RIGHT",
          },
        },
        fields: "userEnteredFormat.horizontalAlignment",
      },
    },
    // Quantity column number format
    ...(dataRowCount > 0
      ? [
          {
            repeatCell: {
              range: {
                sheetId,
                startRowIndex: headerRowIndex + 1,
                endRowIndex: endRowIndex,
                startColumnIndex: QUANTITY_COL_INDEX,
                endColumnIndex: QUANTITY_COL_INDEX + 1,
              },
              cell: {
                userEnteredFormat: {
                  horizontalAlignment: "RIGHT",
                  numberFormat: {
                    type: "NUMBER",
                    pattern: "#,##0.##",
                  },
                },
              },
              fields: "userEnteredFormat(horizontalAlignment,numberFormat)",
            },
          },
          // Subtle borders & vertical centering on data rows
          {
            repeatCell: {
              range: {
                sheetId,
                startRowIndex: headerRowIndex + 1,
                endRowIndex: endRowIndex,
                startColumnIndex: 0,
                endColumnIndex: managedEndCol,
              },
              cell: {
                userEnteredFormat: {
                  verticalAlignment: "MIDDLE",
                  textFormat: {
                    fontSize: 10,
                    foregroundColor: { red: 0.12, green: 0.16, blue: 0.23 },
                  },
                  borders: {
                    bottom: {
                      style: "SOLID",
                      color: { red: 0.9, green: 0.92, blue: 0.95 },
                    },
                  },
                },
              },
              fields: "userEnteredFormat(verticalAlignment,textFormat,borders)",
            },
          },
        ]
      : []),
    // Basic filter across the managed table
    {
      setBasicFilter: {
        filter: {
          range: {
            sheetId,
            startRowIndex: headerRowIndex,
            endRowIndex: endRowIndex,
            startColumnIndex: 0,
            endColumnIndex: Math.max(managedEndCol - 1, 1),
          },
        },
      },
    },
    // Hide the internal `_sync_key` column
    {
      updateDimensionProperties: {
        range: {
          sheetId,
          dimension: "COLUMNS",
          startIndex: SYNC_KEY_COL_INDEX,
          endIndex: SYNC_KEY_COL_INDEX + 1,
        },
        properties: {
          hiddenByUser: true,
        },
        fields: "hiddenByUser",
      },
    },
    // Auto-resize visible managed columns
    {
      autoResizeDimensions: {
        dimensions: {
          sheetId,
          dimension: "COLUMNS",
          startIndex: 0,
          endIndex: SYNC_KEY_COL_INDEX,
        },
      },
    },
    // Slightly widen Description (col C) if auto-resize is tight
    {
      updateDimensionProperties: {
        range: {
          sheetId,
          dimension: "COLUMNS",
          startIndex: 2,
          endIndex: 3,
        },
        properties: { pixelSize: 260 },
        fields: "pixelSize",
      },
    },
  ];

  return requests;
}
