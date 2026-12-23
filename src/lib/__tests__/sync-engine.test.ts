import { describe, expect, it } from "vitest";
import {
  MANAGED_SHEET_HEADERS,
  escapeSheetText,
  formatOnshapeUrlCell,
} from "../sheet-format";
import { buildSyncedSheetValues, computeSyncDiff } from "../sync-engine";
import { BomItem } from "../types";

function makeItem(overrides: Partial<BomItem> & Pick<BomItem, "name">): BomItem {
  const partNumber = overrides.partNumber;
  const itemNumber = overrides.itemNumber ?? "1";
  const sourceId = overrides.sourceId;
  return {
    stableKey:
      overrides.stableKey ??
      (sourceId
        ? `src:${sourceId}`
        : partNumber
        ? `pn:${partNumber.toLowerCase()}`
        : `name:${overrides.name.toLowerCase()}`),
    sourceId,
    itemNumber,
    partNumber,
    name: overrides.name,
    description: overrides.description ?? overrides.name,
    quantity: overrides.quantity ?? 1,
    material: overrides.material,
    revision: overrides.revision,
    mass: overrides.mass,
    vendor: overrides.vendor,
    partType: overrides.partType,
    onshapeUrl: overrides.onshapeUrl,
  };
}

function makeManagedSheet(rows: Array<Array<string | number>>): string[][] {
  return [
    ["Source:", "Onshape"],
    ["Document:", "Competition Robot"],
    ["Assembly:", "Competition Robot"],
    ["Last Synced:", "2026-12-23 11:30 AM"],
    [""],
    [...MANAGED_SHEET_HEADERS],
    ...rows.map((r) => r.map(String)),
  ];
}

describe("computeSyncDiff", () => {
  it("matches spec test case: A unchanged, B modified 3 -> 4, C removed", () => {
    const onshapeBom: BomItem[] = [
      makeItem({ itemNumber: "1", partNumber: "PN-A", name: "Part A", quantity: 2 }),
      makeItem({ itemNumber: "2", partNumber: "PN-B", name: "Part B", quantity: 4 }),
    ];

    const existingSheet = makeManagedSheet([
      ["1", "PN-A", "Part A", 2, "", "", "", "", "", "", "Part A", "pn:pn-a"],
      ["2", "PN-B", "Part B", 3, "", "", "", "", "", "", "Part B", "pn:pn-b"],
      ["3", "PN-C", "Part C", 1, "", "", "", "", "", "", "Part C", "pn:pn-c"],
    ]);

    const { diff } = computeSyncDiff(onshapeBom, existingSheet);

    expect(diff.isInitialSync).toBe(false);
    expect(diff.summary).toEqual({
      addedCount: 0,
      modifiedCount: 1,
      removedCount: 1,
      unchangedCount: 1,
    });
    expect(diff.unchanged[0].incoming.partNumber).toBe("PN-A");
    expect(diff.modified[0].incoming.partNumber).toBe("PN-B");
    expect(diff.modified[0].changes).toEqual([
      { field: "quantity", label: "Quantity", before: "3", after: "4" },
    ]);
    expect(diff.removed[0].item.partNumber).toBe("PN-C");
  });

  it("handles initial sync on an empty sheet", () => {
    const bom = [
      makeItem({ itemNumber: "1", partNumber: "7426-001", name: "Drive Plate", quantity: 4 }),
      makeItem({ itemNumber: "2", partNumber: "7426-002", name: "Motor Mount", quantity: 2 }),
    ];

    const { diff } = computeSyncDiff(bom, []);
    expect(diff.isInitialSync).toBe(true);
    expect(diff.summary).toEqual({
      addedCount: 2,
      modifiedCount: 0,
      removedCount: 0,
      unchangedCount: 0,
    });
  });

  it("detects added, modified (quantity + revision), removed, and unchanged items", () => {
    const onshapeBom: BomItem[] = [
      makeItem({
        itemNumber: "1",
        partNumber: "7426-001",
        name: "Drive Plate",
        quantity: 4,
        material: "6061-T6",
        revision: "B",
        onshapeUrl: "https://cad.onshape.com/documents/d1/w/w1/e/e1",
      }),
      makeItem({
        itemNumber: "2",
        partNumber: "7426-004",
        name: "Motor Mount",
        quantity: 4,
        material: "6061-T6",
        revision: "C",
      }),
      makeItem({
        itemNumber: "3",
        partNumber: "7426-018",
        name: "Encoder Mount",
        quantity: 2,
        material: "6061-T6",
        revision: "A",
      }),
    ];

    const sheet = makeManagedSheet([
      [
        "1",
        "7426-001",
        "Drive Plate",
        4,
        "6061-T6",
        "B",
        "",
        "",
        "",
        formatOnshapeUrlCell("https://cad.onshape.com/documents/d1/w/w1/e/e1"),
        "Drive Plate",
        "pn:7426-001",
      ],
      [
        "2",
        "7426-004",
        "Motor Mount",
        2,
        "6061-T6",
        "B",
        "",
        "",
        "",
        "",
        "Motor Mount",
        "pn:7426-004",
      ],
      [
        "3",
        "7426-007",
        "Old Bracket",
        1,
        "6061-T6",
        "A",
        "",
        "",
        "",
        "",
        "Old Bracket",
        "pn:7426-007",
      ],
    ]);

    const { diff } = computeSyncDiff(onshapeBom, sheet);
    expect(diff.summary).toEqual({
      addedCount: 1,
      modifiedCount: 1,
      removedCount: 1,
      unchangedCount: 1,
    });
    expect(diff.added[0].partNumber).toBe("7426-018");
    expect(diff.removed[0].item.partNumber).toBe("7426-007");
    expect(diff.modified[0].changes).toEqual([
      { field: "quantity", label: "Quantity", before: "2", after: "4" },
      { field: "revision", label: "Revision", before: "B", after: "C" },
    ]);
  });

  it("prefers Onshape sourceId over changed part number", () => {
    const incoming = [
      makeItem({
        sourceId: "d1:e1:part-abc",
        itemNumber: "1",
        partNumber: "7426-NEW",
        name: "Renamed Bracket",
        quantity: 2,
      }),
    ];

    const sheet = makeManagedSheet([
      [
        "1",
        "7426-OLD",
        "Old Bracket Name",
        2,
        "",
        "",
        "",
        "",
        "",
        "",
        "Old Bracket Name",
        "src:d1:e1:part-abc",
      ],
    ]);

    const { diff } = computeSyncDiff(incoming, sheet);
    expect(diff.summary.addedCount).toBe(0);
    expect(diff.summary.removedCount).toBe(0);
    expect(diff.summary.modifiedCount).toBe(1);
    expect(diff.modified[0].matchStrategy).toBe("source_id");
    expect(diff.modified[0].changes.map((c) => c.field)).toContain("partNumber");
  });

  it("disambiguates duplicate part numbers using itemNumber + partNumber", () => {
    const incoming = [
      makeItem({
        stableKey: "item:1|bracket",
        itemNumber: "1",
        partNumber: "DUP-1",
        name: "Bracket",
        quantity: 2,
      }),
      makeItem({
        stableKey: "item:2|bracket",
        itemNumber: "2",
        partNumber: "DUP-1",
        name: "Bracket",
        quantity: 6,
      }),
    ];

    const sheet = makeManagedSheet([
      ["1", "DUP-1", "Bracket", 2, "", "", "", "", "", "", "Bracket", "item:1|bracket"],
      ["2", "DUP-1", "Bracket", 4, "", "", "", "", "", "", "Bracket", "item:2|bracket"],
    ]);

    const { diff } = computeSyncDiff(incoming, sheet);
    expect(diff.summary).toEqual({
      addedCount: 0,
      modifiedCount: 1,
      removedCount: 0,
      unchangedCount: 1,
    });
    expect(diff.modified[0].matchStrategy).toBe("item_and_part_number");
    expect(diff.modified[0].incoming.itemNumber).toBe("2");
    expect(diff.modified[0].changes).toEqual([
      { field: "quantity", label: "Quantity", before: "4", after: "6" },
    ]);
  });

  it("preserves user custom columns and unrelated bottom rows across sync", () => {
    const headers = [...MANAGED_SHEET_HEADERS, "Unit Cost", "Purchased", "Notes"];
    const existingSheet: string[][] = [
      ["Source:", "Onshape"],
      ["Document:", "Competition Robot"],
      ["Assembly:", "Drivetrain"],
      ["Last Synced:", "2026-12-22 09:00 AM"],
      [""],
      headers,
      [
        "1",
        "7426-001",
        "Drive Rail",
        "2",
        "6061-T6",
        "A",
        "",
        "",
        "",
        "",
        "Drive Rail",
        "pn:7426-001",
        "$18.50",
        "Yes",
        "Machined in-house",
      ],
      [""],
      ["Team Notes:", "Order spare rails before Week 1"],
    ];

    const incoming = [
      makeItem({
        itemNumber: "1",
        partNumber: "7426-001",
        name: "Drive Rail",
        quantity: 4,
        material: "6061-T6",
        revision: "A",
      }),
    ];

    const { diff, parsed } = computeSyncDiff(incoming, existingSheet);
    expect(diff.preservedExtraColumns).toEqual(["Unit Cost", "Purchased", "Notes"]);
    expect(diff.preservedBottomRowCount).toBe(1);

    const payload = buildSyncedSheetValues({
      incomingItems: incoming,
      parsed,
      diff,
      documentName: "Competition Robot",
      assemblyName: "Drivetrain",
      syncedAtIso: "2026-12-23T19:30:00.000Z",
    });

    const headerRow = payload.values[payload.headerRowNumber - 1];
    expect(headerRow.slice(12)).toEqual(["Unit Cost", "Purchased", "Notes"]);

    const syncedRow = payload.values[payload.headerRowNumber];
    expect(syncedRow[3]).toBe(4);
    expect(syncedRow[12]).toBe("$18.50");
    expect(syncedRow[13]).toBe("Yes");
    expect(syncedRow[14]).toBe("Machined in-house");

    // Bottom unrelated note row preserved after blank separator
    expect(payload.values[payload.values.length - 1]).toEqual([
      "Team Notes:",
      "Order spare rails before Week 1",
    ]);
  });

  it("escapes formula-like text values to prevent spreadsheet formula injection", () => {
    expect(escapeSheetText("=SUM(A1:A5)")).toBe("'=SUM(A1:A5)");
    expect(escapeSheetText("+123")).toBe("'+123");
    expect(escapeSheetText("@cmd")).toBe("'@cmd");
    expect(escapeSheetText("6061-T6")).toBe("6061-T6");
    expect(formatOnshapeUrlCell("javascript:alert(1)")).toBe("");
    expect(formatOnshapeUrlCell("https://cad.onshape.com/documents/123")).toBe(
      '=HYPERLINK("https://cad.onshape.com/documents/123", "Open in Onshape")'
    );
  });
});
