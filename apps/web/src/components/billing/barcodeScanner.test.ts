import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { findProductByScanCode } from "./barcodeScanner.ts";
import type { Product } from "./types.ts";

const sampleProducts: Product[] = [
  {
    id: "p1",
    code: "CASE-001",
    barcode: "8901234567890",
    name: "iPhone 15 Case",
    brand: "Spigen",
    model: "iPhone 15",
    category: "Cases",
    price: 999,
    stock: 10,
  },
  {
    id: "p2",
    code: "CHG-020",
    barcode: "",
    name: "20W USB-C Charger",
    brand: "Anker",
    model: "Universal",
    category: "Chargers",
    price: 1299,
    stock: 5,
  },
];

describe("findProductByScanCode", () => {
  it("matches by barcode or product code (case-insensitive, trimmed)", () => {
    assert.equal(findProductByScanCode(sampleProducts, "8901234567890")?.id, "p1");
    assert.equal(findProductByScanCode(sampleProducts, "  case-001 ")?.id, "p1");
    assert.equal(findProductByScanCode(sampleProducts, "CHG-020")?.id, "p2");
  });

  it("returns null for unknown or empty codes", () => {
    assert.equal(findProductByScanCode(sampleProducts, "UNKNOWN-999"), null);
    assert.equal(findProductByScanCode(sampleProducts, "   "), null);
  });
});
