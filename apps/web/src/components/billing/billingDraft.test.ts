import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BILLING_DRAFT_TTL_MS,
  clearAllBillingDrafts,
  clearBillingDraft,
  getBillingDraftKey,
  loadBillingDraft,
  reconcileCartWithBranchProducts,
  saveBillingDraft,
  type BillingDraft,
} from "./billingDraft.ts";

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

const sampleDraft: BillingDraft = {
  cart: [
    {
      product: {
        id: "p1",
        code: "C-1",
        barcode: "8901",
        name: "Case",
        brand: "Spigen",
        model: "iPhone",
        category: "Cases",
        price: 500,
        stock: 10,
      },
      quantity: 2,
      warranty: false,
      serialNumber: "",
      serialNumbers: [],
    },
  ],
  customerName: "Riya",
  customerMobile: "9876543210",
  alternate: "",
  address: "MG Road",
  customerId: "cust-1",
  customerStatus: "existing",
  paymentMethod: "upi",
  discountMode: "percent",
  discountValue: "10",
  discountApplied: true,
  gstEnabled: true,
  gstRate: "18",
};

describe("billingDraft sessionStorage helpers", () => {
  it("scopes drafts by userId and branchId", () => {
    const storage = createMemoryStorage();
    const keyUserABr1 = getBillingDraftKey("user-a", "branch-1");
    const keyUserBBr1 = getBillingDraftKey("user-b", "branch-1");
    const keyUserABr2 = getBillingDraftKey("user-a", "branch-2");

    saveBillingDraft(keyUserABr1, sampleDraft, storage, 1_000_000);
    assert.ok(loadBillingDraft(keyUserABr1, storage, 1_001_000));
    assert.equal(loadBillingDraft(keyUserBBr1, storage, 1_001_000), null);
    assert.equal(loadBillingDraft(keyUserABr2, storage, 1_001_000), null);

    clearBillingDraft(keyUserABr1, storage);
    assert.equal(loadBillingDraft(keyUserABr1, storage, 1_001_000), null);
  });

  it("ignores and deletes drafts older than 12 hours", () => {
    const storage = createMemoryStorage();
    const key = getBillingDraftKey("user-a", "branch-1");
    const t0 = 1_700_000_000_000;

    saveBillingDraft(key, sampleDraft, storage, t0);
    assert.ok(loadBillingDraft(key, storage, t0 + BILLING_DRAFT_TTL_MS - 1000));
    assert.equal(loadBillingDraft(key, storage, t0 + BILLING_DRAFT_TTL_MS + 1), null);
    assert.equal(storage.getItem(key), null);
  });

  it("clearAllBillingDrafts removes all billing drafts on sign-out without touching other keys", () => {
    const storage = createMemoryStorage();
    storage.setItem("unrelated_key", "keep-me");
    saveBillingDraft(getBillingDraftKey("user-a", "branch-1"), sampleDraft, storage, 1_000_000);
    saveBillingDraft(getBillingDraftKey("user-a", "branch-2"), sampleDraft, storage, 1_000_000);

    clearAllBillingDrafts(storage);
    assert.equal(storage.getItem(getBillingDraftKey("user-a", "branch-1")), null);
    assert.equal(storage.getItem(getBillingDraftKey("user-a", "branch-2")), null);
    assert.equal(storage.getItem("unrelated_key"), "keep-me");
  });

  it("reconcileCartWithBranchProducts detects out/short stock and adjusts cart safely", () => {
    const prodA = {
      id: "p1",
      code: "P1",
      barcode: "",
      name: "Cable",
      brand: "",
      model: "",
      category: "",
      price: 500,
      stock: 5,
    };
    const prodB = {
      id: "p2",
      code: "P2",
      barcode: "",
      name: "Charger",
      brand: "",
      model: "",
      category: "",
      price: 1000,
      stock: 4,
    };
    const cart = [
      {
        product: prodA,
        quantity: 3,
        warranty: true,
        serialNumber: "S1,S2,S3",
        serialNumbers: ["S1", "S2", "S3"],
      },
      {
        product: prodB,
        quantity: 2,
        warranty: false,
        serialNumber: "",
        serialNumbers: [],
      },
    ];

    const nextProducts = [
      { ...prodA, stock: 2, price: 550 },
      { ...prodB, stock: 0 },
    ];

    const { conflicts, adjustedCart } = reconcileCartWithBranchProducts(cart, nextProducts);
    assert.equal(conflicts.length, 2);
    assert.deepEqual(
      conflicts.map((c) => [c.productId, c.requestedQty, c.availableQty]),
      [
        ["p1", 3, 2],
        ["p2", 2, 0],
      ]
    );
    assert.equal(adjustedCart.length, 1);
    assert.equal(adjustedCart[0].product.id, "p1");
    assert.equal(adjustedCart[0].product.price, 550);
    assert.equal(adjustedCart[0].quantity, 2);
    assert.deepEqual(adjustedCart[0].serialNumbers, ["S1", "S2"]);
  });
});
