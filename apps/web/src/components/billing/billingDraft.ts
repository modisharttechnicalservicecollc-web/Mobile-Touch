import type { CartItem, Product } from "./types";
import type { SalePaymentMethod } from "../../constants/paymentMethods";

export const BILLING_DRAFT_PREFIX = "mt_billing_draft_v1";
export const BILLING_DRAFT_TTL_MS = 12 * 60 * 60 * 1000;

export type BillingDraft = {
  savedAt?: number;
  cart: CartItem[];
  customerName: string;
  customerMobile: string;
  alternate: string;
  address: string;
  customerId: string | null;
  customerStatus: "empty" | "existing" | "new" | "walkin";
  paymentMethod: SalePaymentMethod;
  discountMode: "percent" | "amount";
  discountValue: string;
  discountApplied: boolean;
  gstEnabled: boolean;
  gstRate: string;
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem"> & {
  length?: number;
  key?: (index: number) => string | null;
};

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function getBillingDraftKey(userId: string, branchId: string): string {
  return `${BILLING_DRAFT_PREFIX}:${userId}:${branchId}`;
}

export function saveBillingDraft(
  key: string,
  draft: BillingDraft,
  storage: StorageLike | null = getDefaultStorage(),
  nowMs: number = Date.now()
): void {
  if (!storage || !key) return;
  try {
    const hasContent =
      draft.cart.length > 0 ||
      Boolean(draft.customerMobile.trim()) ||
      Boolean(draft.customerName.trim()) ||
      Boolean(draft.discountValue.trim()) ||
      draft.paymentMethod !== "cash";

    if (!hasContent) {
      storage.removeItem(key);
      return;
    }

    storage.setItem(key, JSON.stringify({ ...draft, savedAt: nowMs }));
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

export function loadBillingDraft(
  key: string,
  storage: StorageLike | null = getDefaultStorage(),
  nowMs: number = Date.now()
): BillingDraft | null {
  if (!storage || !key) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BillingDraft>;
    if (!parsed || typeof parsed !== "object") return null;

    if (
      typeof parsed.savedAt !== "number" ||
      !Number.isFinite(parsed.savedAt) ||
      nowMs - parsed.savedAt > BILLING_DRAFT_TTL_MS
    ) {
      storage.removeItem(key);
      return null;
    }

    return {
      savedAt: parsed.savedAt,
      cart: Array.isArray(parsed.cart) ? parsed.cart : [],
      customerName: typeof parsed.customerName === "string" ? parsed.customerName : "",
      customerMobile: typeof parsed.customerMobile === "string" ? parsed.customerMobile : "",
      alternate: typeof parsed.alternate === "string" ? parsed.alternate : "",
      address: typeof parsed.address === "string" ? parsed.address : "",
      customerId: typeof parsed.customerId === "string" ? parsed.customerId : null,
      customerStatus:
        parsed.customerStatus === "existing" || parsed.customerStatus === "new"
          ? parsed.customerStatus
          : "empty",
      paymentMethod:
        parsed.paymentMethod === "upi" ||
        parsed.paymentMethod === "card" ||
        parsed.paymentMethod === "other"
          ? parsed.paymentMethod
          : "cash",
      discountMode: parsed.discountMode === "amount" ? "amount" : "percent",
      discountValue: typeof parsed.discountValue === "string" ? parsed.discountValue : "",
      discountApplied: Boolean(parsed.discountApplied),
      gstEnabled: Boolean(parsed.gstEnabled),
      gstRate: typeof parsed.gstRate === "string" ? parsed.gstRate : "18",
    };
  } catch {
    return null;
  }
}

export function clearBillingDraft(
  key: string,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage || !key) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

export function clearAllBillingDrafts(
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage || typeof storage.length !== "number" || typeof storage.key !== "function") {
    return;
  }
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith(BILLING_DRAFT_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      storage.removeItem(k);
    }
  } catch {
    // Ignore storage errors
  }
}

export type CartBranchConflict = {
  productId: string;
  productName: string;
  productCode: string;
  requestedQty: number;
  availableQty: number;
};

export function reconcileCartWithBranchProducts(
  cart: CartItem[],
  nextProducts: Product[]
): {
  conflicts: CartBranchConflict[];
  adjustedCart: CartItem[];
} {
  const byId = new Map(nextProducts.map((p) => [p.id, p]));
  const conflicts: CartBranchConflict[] = [];
  const adjustedCart: CartItem[] = [];

  for (const item of cart) {
    const matched = byId.get(item.product.id);
    const availableQty = matched ? Math.max(0, Number(matched.stock || 0)) : 0;
    if (!matched || availableQty < item.quantity) {
      conflicts.push({
        productId: item.product.id,
        productName: item.product.name,
        productCode: item.product.code,
        requestedQty: item.quantity,
        availableQty,
      });
    }
    if (matched && availableQty > 0) {
      const nextQty = Math.min(item.quantity, availableQty);
      const nextSerials = item.warranty
        ? Array.from({ length: nextQty }, (_, idx) => item.serialNumbers[idx] || "")
        : [];
      adjustedCart.push({
        ...item,
        product: matched,
        quantity: nextQty,
        serialNumbers: nextSerials,
      });
    }
  }

  return { conflicts, adjustedCart };
}
