import { describe, expect, it } from "vitest";
import {
  RawOnshapeBomResponse,
  computeBomTotals,
  normalizeOnshapeBom,
} from "../bom-normalizer";

describe("normalizeOnshapeBom", () => {
  it("normalizes standard Onshape headerIdToValue rows with itemSource", () => {
    const payload: RawOnshapeBomResponse = {
      bomTable: {
        headers: [
          { id: "h-item", propertyName: "item", name: "Item" },
          { id: "h-pn", propertyName: "partNumber", name: "Part number" },
          { id: "h-desc", propertyName: "description", name: "Description" },
          { id: "h-name", propertyName: "name", name: "Name" },
          { id: "h-qty", propertyName: "quantity", name: "QTY" },
          { id: "h-mat", propertyName: "material", name: "Material" },
          { id: "h-rev", propertyName: "revision", name: "Revision" },
          { id: "h-mass", propertyName: "mass", name: "Mass" },
          { id: "h-vendor", propertyName: "vendor", name: "Vendor" },
          { id: "h-type", propertyName: "partType", name: "Part Type" },
        ],
        rows: [
          {
            rowId: "r1",
            itemSource: {
              documentId: "doc1",
              wvmType: "w",
              wvmId: "ws1",
              elementId: "el1",
              partId: "p1",
            },
            headerIdToValue: {
              "h-item": "1",
              "h-pn": "7426-001",
              "h-desc": "Drive Plate",
              "h-name": "Drive Plate",
              "h-qty": 4,
              "h-mat": { displayName: "6061-T6" },
              "h-rev": "B",
              "h-mass": "0.84 lb",
              "h-vendor": "In-House CNC",
              "h-type": "Part",
            },
          },
        ],
      },
    };

    const items = normalizeOnshapeBom(payload, { apiBaseUrl: "https://cad.onshape.com" });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      stableKey: "src:doc1:el1:p1",
      sourceId: "doc1:el1:p1",
      itemNumber: "1",
      partNumber: "7426-001",
      name: "Drive Plate",
      description: "Drive Plate",
      quantity: 4,
      material: "6061-T6",
      revision: "B",
      mass: "0.84 lb",
      vendor: "In-House CNC",
      partType: "Part",
      onshapeUrl: "https://cad.onshape.com/documents/doc1/w/ws1/e/el1",
    });
  });

  it("handles missing fields gracefully and falls back to name/itemNumber defaults", () => {
    const payload: RawOnshapeBomResponse = {
      bomTable: {
        headers: [
          { id: "h1", propertyName: "name", name: "Name" },
          { id: "h2", propertyName: "quantity", name: "Quantity" },
        ],
        rows: [
          {
            headerIdToValue: {
              h1: "Custom Spacer",
              h2: "2",
            },
          },
          {
            headerIdToValue: {
              h1: null,
              h2: undefined,
            },
          },
        ],
      },
    };

    const items = normalizeOnshapeBom(payload);
    expect(items).toHaveLength(2);
    expect(items[0].name).toBe("Custom Spacer");
    expect(items[0].quantity).toBe(2);
    expect(items[0].partNumber).toBeUndefined();
    expect(items[0].material).toBeUndefined();
    expect(items[0].revision).toBeUndefined();
    expect(items[0].itemNumber).toBe("1");

    expect(items[1].name).toBe("Unnamed Component");
    expect(items[1].quantity).toBe(1);
    expect(items[1].itemNumber).toBe("2");
  });

  it("supports entries/propertyValues format and skips excluded rows", () => {
    const payload: RawOnshapeBomResponse = {
      bomTable: {
        headers: [
          { id: "pn", name: "Part number" },
          { id: "qty", name: "Qty" },
          { id: "desc", name: "Description" },
        ],
        rows: [
          {
            excluded: true,
            entries: [
              { propertyId: "pn", value: "EXCL-1" },
              { propertyId: "qty", value: 10 },
            ],
          },
          {
            entries: [
              { propertyId: "pn", value: "7426-009" },
              { propertyId: "qty", value: { value: 3 } },
              { propertyId: "desc", value: "Bearing Block" },
            ],
          },
        ],
      },
    };

    const items = normalizeOnshapeBom(payload);
    expect(items).toHaveLength(1);
    expect(items[0].partNumber).toBe("7426-009");
    expect(items[0].quantity).toBe(3);
    expect(items[0].description).toBe("Bearing Block");
  });

  it("merges duplicate parts sharing the same stable key by summing quantities", () => {
    const payload: RawOnshapeBomResponse = {
      bomTable: {
        headers: [
          { id: "pn", propertyName: "partNumber" },
          { id: "desc", propertyName: "description" },
          { id: "qty", propertyName: "quantity" },
          { id: "mat", propertyName: "material" },
        ],
        rows: [
          {
            itemSource: { documentId: "d1", elementId: "e1", partId: "p1" },
            headerIdToValue: {
              pn: "7426-003",
              desc: "Spacer",
              qty: 3,
            },
          },
          {
            itemSource: { documentId: "d1", elementId: "e1", partId: "p1" },
            headerIdToValue: {
              pn: "7426-003",
              desc: "Spacer",
              qty: 5,
              mat: "7075",
            },
          },
        ],
      },
    };

    const items = normalizeOnshapeBom(payload);
    expect(items).toHaveLength(1);
    expect(items[0].quantity).toBe(8);
    expect(items[0].material).toBe("7075");

    const totals = computeBomTotals(items);
    expect(totals).toEqual({ totalComponents: 1, totalQuantity: 8 });
  });

  it("returns empty array for missing or empty bomTable", () => {
    expect(normalizeOnshapeBom({})).toEqual([]);
    expect(normalizeOnshapeBom({ bomTable: { headers: [], rows: [] } })).toEqual([]);
  });
});
