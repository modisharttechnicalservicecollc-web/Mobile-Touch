import { useCallback, useEffect, useRef, useState } from "react";
import "./Billing.css";
import { apiFetch } from "./lib/api";
import { invalidateCache } from "./lib/clientCache";
import { isAssignedBranchForbidden, readLastSingleBranch } from "./lib/branchSelection";
import { formatBusinessLongDate } from "./lib/dateTime";
import { type SalePaymentMethod } from "./constants/paymentMethods";
import { printInvoice } from "./components/billing/invoicePrint";
import { reprintSavedInvoice } from "./components/billing/reprintInvoice";
import {
  findProductByScanCode,
  playScanBeep,
} from "./components/billing/barcodeScanner";
import { shareSaleOnWhatsApp } from "./components/billing/whatsappShare";
import {
  clearBillingDraft,
  getBillingDraftKey,
  loadBillingDraft,
  reconcileCartWithBranchProducts,
  saveBillingDraft,
  type CartBranchConflict,
} from "./components/billing/billingDraft";
import { useFeedback } from "./components/ui/feedbackContext";

const moneyInr = (value: number | string) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
import {
  calculateBillBreakdown,
  calculateDiscountAmount,
  calculateSubtotal,
} from "./components/billing/billingMath";
import { BillingCart } from "./components/billing/BillingCart";
import { BillingTotals } from "./components/billing/BillingTotals";
import { ShinyButton } from "./components/ui/ShinyButton";
import { CustomerLookupCard } from "./components/billing/CustomerLookupCard";
import { ProductSelectorPanel } from "./components/billing/ProductSelectorPanel";
import type {
  Branch,
  CartItem,
  GstModeOverride,
  InvoiceBranch,
  OtherBranchAvailability,
  Product,
  SavedSaleTotals,
} from "./components/billing/types";

type BillingCatalogResponse = {
  role?: string;
  full_name?: string;
  branch_id?: string;
  branches?: Branch[];
  products?: Product[];
  quick_add_product_ids?: string[];
  invoice_branch?: InvoiceBranch | null;
};

type RecentBill = {
  id: string;
  invoice_number: string;
  customer_name: string | null;
  customer_mobile: string | null;
  grand_total: number;
  status: string;
  invoice_date: string;
};

export default function Billing({
  userId = "default",
  selectedBranchId,
  onSelectBranchId,
  onAddProductByBarcode,
}: {
  userId?: string;
  selectedBranchId?: string;
  onSelectBranchId?: (branchId: string) => void;
  onAddProductByBarcode?: (barcode: string) => void;
}) {
  const { toast, confirm } = useFeedback();
  const [search, setSearch] = useState("");
  const [brand, setBrand] = useState("");
  const [model, setModel] = useState("");
  const [category, setCategory] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [editingQuantities, setEditingQuantities] = useState<Record<string, string>>({});

  const [products, setProducts] = useState<Product[]>([]);
  const [quickAddProductIds, setQuickAddProductIds] = useState<string[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranch, setSelectedBranch] = useState("");
  const [invoiceBranch, setInvoiceBranch] = useState<InvoiceBranch | null>(null);
  const [cashierName, setCashierName] = useState("");
  const [productsLoading, setProductsLoading] = useState(true);
  const [userRole, setUserRole] = useState("");
  const [productLoadError, setProductLoadError] = useState("");
  const [savingBill, setSavingBill] = useState(false);

  const [customerMobile, setCustomerMobile] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [alternate, setAlternate] = useState("");
  const [address, setAddress] = useState("");
  const [customerStatus, setCustomerStatus] = useState<"empty" | "existing" | "new" | "walkin">("empty");
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [customerLookupLoading, setCustomerLookupLoading] = useState(false);
  const [customerSaving, setCustomerSaving] = useState(false);

  const [discountMode, setDiscountMode] = useState<"percent" | "amount">("percent");
  const [discountValue, setDiscountValue] = useState("");
  const [discountApplied, setDiscountApplied] = useState(false);
  const [previousDiscount, setPreviousDiscount] = useState(0);

  const [gstEnabled, setGstEnabled] = useState(true);
  const [gstRate, setGstRate] = useState("18");
  const [paymentMethod, setPaymentMethod] = useState<SalePaymentMethod>("cash");
  const [recentBills, setRecentBills] = useState<RecentBill[]>([]);
  const [recentBillsLoading, setRecentBillsLoading] = useState(false);
  const [reprintingId, setReprintingId] = useState("");
  const [sharingId, setSharingId] = useState("");
  const [lastSavedSale, setLastSavedSale] = useState<{
    id: string;
    invoice_number: string;
    hasMobile: boolean;
  } | null>(null);
  const [requestingTransferKey, setRequestingTransferKey] = useState("");
  const [branchSwitchCheck, setBranchSwitchCheck] = useState<{
    branchName: string;
    conflicts: CartBranchConflict[];
    adjustedCart: CartItem[];
  } | null>(null);
  const scanInputRef = useRef<HTMLInputElement | null>(null);
  const draftReadyRef = useRef(false);
  const cartRef = useRef<CartItem[]>([]);
  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);
  const [restoredDraftBanner, setRestoredDraftBanner] = useState(false);
  const [scanFeedback, setScanFeedback] = useState<{
    kind: "success" | "error";
    message: string;
    notFoundBarcode?: string;
  } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const active = document.activeElement;
      const isEditingControl =
        active instanceof HTMLElement &&
        (["INPUT", "SELECT", "TEXTAREA", "BUTTON", "A"].includes(active.tagName) ||
          active.isContentEditable);
      if (isEditingControl) return;
      if (e.key === "Enter" || e.key.length === 1) {
        scanInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const [billDate] = useState(() => formatBusinessLongDate(new Date()));

  const billNumber = "PENDING";

  const loadProducts = useCallback(async (branchId: string, options?: { clearCart?: boolean }) => {
    setProductsLoading(true);
    setProductLoadError("");
    if (options?.clearCart) {
      setCart([]);
      setEditingQuantities({});
    }
    setInvoiceBranch(null);

    try {
      const result = await apiFetch<BillingCatalogResponse>(
        `/api/billing/catalog?branch_id=${encodeURIComponent(branchId)}`
      );

      const nextProducts = result.products || [];
      const nextBranches = result.branches || [];
      setProducts(nextProducts);
      setQuickAddProductIds(result.quick_add_product_ids || []);
      setBranches(nextBranches);
      setInvoiceBranch(result.invoice_branch || null);
      setUserRole(result.role || "");
      setCashierName(result.full_name || "");

      if (!options?.clearCart && cartRef.current.length > 0) {
        const { conflicts, adjustedCart } = reconcileCartWithBranchProducts(
          cartRef.current,
          nextProducts
        );
        if (conflicts.length > 0) {
          const targetBranchName =
            nextBranches.find((b) => b.id === branchId)?.branch_name ||
            result.invoice_branch?.branch_name ||
            "selected branch";
          setBranchSwitchCheck({
            branchName: targetBranchName,
            conflicts,
            adjustedCart,
          });
        } else {
          setCart(adjustedCart);
          setEditingQuantities({});
        }
      }
    } catch (error) {
      console.error("Product loading error:", error);
      setProductLoadError(
        error instanceof Error ? error.message : "Unable to load products."
      );
    } finally {
      setProductsLoading(false);
    }
  }, []);

  useEffect(() => {
    async function loadBillingData() {
      try {
        const isOwnerView = selectedBranchId !== undefined;
        const preferredBranch = isOwnerView
          ? selectedBranchId || readLastSingleBranch()
          : "";
        const url = preferredBranch
          ? `/api/billing/catalog?branch_id=${encodeURIComponent(preferredBranch)}`
          : "/api/billing/catalog";
        let result: BillingCatalogResponse;
        try {
          result = await apiFetch<BillingCatalogResponse>(url);
        } catch (err) {
          if (preferredBranch && isAssignedBranchForbidden(err)) {
            result = await apiFetch<BillingCatalogResponse>("/api/billing/catalog");
          } else {
            throw err;
          }
        }
        const branchId = result.branch_id;

        if (!branchId) {
          throw new Error("No branch assigned or available.");
        }

        setSelectedBranch(branchId);
        setUserRole(result.role || "");
        setCashierName(result.full_name || "");
        setBranches(result.branches || []);
        setProducts(result.products || []);
        setQuickAddProductIds(result.quick_add_product_ids || []);
        setInvoiceBranch(result.invoice_branch || null);
        setProductLoadError("");

        const savedDraft = loadBillingDraft(getBillingDraftKey(userId, branchId));
        if (savedDraft) {
          const loadedProducts = result.products || [];
          const { conflicts, adjustedCart } = reconcileCartWithBranchProducts(
            savedDraft.cart,
            loadedProducts
          );
          setCart(conflicts.length === 0 ? adjustedCart : savedDraft.cart);
          setCustomerName(savedDraft.customerName);
          setCustomerMobile(savedDraft.customerMobile);
          setAlternate(savedDraft.alternate);
          setAddress(savedDraft.address);
          setCustomerId(savedDraft.customerId);
          setCustomerStatus(savedDraft.customerStatus);
          setPaymentMethod(savedDraft.paymentMethod);
          setDiscountMode(savedDraft.discountMode);
          setDiscountValue(savedDraft.discountValue);
          setDiscountApplied(savedDraft.discountApplied);
          setGstEnabled(savedDraft.gstEnabled);
          setGstRate(savedDraft.gstRate);
          setRestoredDraftBanner(true);
          if (conflicts.length > 0) {
            const targetBranchName =
              (result.branches || []).find((b) => b.id === branchId)?.branch_name ||
              result.invoice_branch?.branch_name ||
              "current branch";
            setBranchSwitchCheck({
              branchName: targetBranchName,
              conflicts,
              adjustedCart,
            });
          }
        }
        draftReadyRef.current = true;
        setProductsLoading(false);
      } catch (error) {
        console.error("Billing initialization error:", error);
        setProductLoadError(
          error instanceof Error ? error.message : "Unable to initialize billing."
        );
        setProductsLoading(false);
      }
    }

    void loadBillingData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  useEffect(() => {
    if (
      userRole === "owner" &&
      selectedBranchId &&
      branches.some((b) => b.id === selectedBranchId) &&
      selectedBranchId !== selectedBranch
    ) {
      const timer = window.setTimeout(() => {
        setSelectedBranch(selectedBranchId);
        void loadProducts(selectedBranchId);
      }, 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [userRole, selectedBranchId, branches, selectedBranch, loadProducts]);

  useEffect(() => {
    if (!draftReadyRef.current || !selectedBranch) return;
    saveBillingDraft(getBillingDraftKey(userId, selectedBranch), {
      cart,
      customerName,
      customerMobile,
      alternate,
      address,
      customerId,
      customerStatus,
      paymentMethod,
      discountMode,
      discountValue,
      discountApplied,
      gstEnabled,
      gstRate,
    });
  }, [
    address,
    alternate,
    cart,
    customerId,
    customerMobile,
    customerName,
    customerStatus,
    discountApplied,
    discountMode,
    discountValue,
    gstEnabled,
    gstRate,
    paymentMethod,
    selectedBranch,
    userId,
  ]);

  const loadRecentBills = useCallback(async (branchId: string) => {
    if (!branchId) {
      setRecentBills([]);
      return;
    }
    try {
      await Promise.resolve();
      setRecentBillsLoading(true);
      const result = await apiFetch<{ sales?: RecentBill[] }>(
        `/api/sales?today=true&limit=20&branch_id=${encodeURIComponent(branchId)}`
      );
      setRecentBills(result.sales || []);
    } catch (error) {
      console.error("Recent bills load error:", error);
    } finally {
      setRecentBillsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedBranch) return undefined;
    const timer = window.setTimeout(() => {
      void loadRecentBills(selectedBranch);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [selectedBranch, loadRecentBills]);

  const filteredProducts = products.filter((product) => {
    const term = search.toLowerCase().trim();

    return (
      (!term ||
        product.code.toLowerCase().includes(term) ||
        product.name.toLowerCase().includes(term) ||
        product.brand.toLowerCase().includes(term) ||
        product.model.toLowerCase().includes(term) ||
        (product.compatible_models || "").toLowerCase().includes(term) ||
        product.barcode.toLowerCase().includes(term)) &&
      (!brand || product.brand === brand || product.brand === "Universal") &&
      (!model || product.model === model || product.model === "All Models") &&
      (!category || product.category === category)
    );
  });

  const brands = Array.from(
    new Set(products.map((product) => product.brand).filter(Boolean))
  ).sort();

  const models = Array.from(
    new Set(
      products
        .filter((product) => !brand || product.brand === brand)
        .map((product) => product.model)
        .filter((item) => item && item !== "All Models")
    )
  ).sort();

  const categories = Array.from(
    new Set(products.map((product) => product.category).filter(Boolean))
  ).sort();

  const subtotal = calculateSubtotal(cart);
  const enteredDiscount = Number(discountValue) || 0;
  const previewDiscount = calculateDiscountAmount(
    subtotal,
    true,
    discountMode,
    enteredDiscount
  );
  const effectiveDiscountPercent =
    subtotal > 0 ? (previewDiscount / subtotal) * 100 : 0;
  const branchGstType =
    invoiceBranch?.gst_registration_type ||
    branches.find((b) => b.id === selectedBranch)?.gst_registration_type ||
    "regular";
  const effectiveGstEnabled = gstEnabled && branchGstType === "regular";
  const canOverrideGst =
    userRole === "owner" || userRole === "admin" || userRole === "staff";

  const discountAmount = calculateDiscountAmount(
    subtotal,
    discountApplied,
    discountMode,
    enteredDiscount
  );
  const billBreakdown = calculateBillBreakdown(cart, discountAmount, effectiveGstEnabled);
  const gstAmount = billBreakdown.gstTotal;
  const finalTotal = billBreakdown.grandTotal;

  function selectWalkInCustomer() {
    setCustomerMobile("");
    setCustomerId(null);
    setCustomerName("Walk-in customer");
    setAlternate("");
    setAddress("");
    setCustomerStatus("walkin");
    setCustomerLookupLoading(false);
  }

  async function findCustomer(mobile: string) {
    const cleanNumber = mobile.replace(/\D/g, "").slice(0, 10);

    setCustomerMobile(cleanNumber);
    setCustomerId(null);
    setCustomerName("");
    setAlternate("");
    setAddress("");
    setCustomerStatus("empty");

    if (cleanNumber.length !== 10) {
      setCustomerLookupLoading(false);
      return;
    }

    try {
      setCustomerLookupLoading(true);
      const result = await apiFetch<{
        customer: {
          id: string;
          customer_name?: string;
          alternate_mobile?: string;
          address?: string;
        } | null;
      }>(`/api/customers/lookup?mobile=${cleanNumber}`);

      if (result.customer) {
        setCustomerId(result.customer.id);
        setCustomerName(result.customer.customer_name || "");
        setAlternate(result.customer.alternate_mobile || "");
        setAddress(result.customer.address || "");
        setCustomerStatus("existing");
      } else {
        setCustomerStatus("new");
      }
    } catch (error) {
      console.error("Customer lookup error:", error);
      toast.error(
        error instanceof Error ? error.message : "Unable to search customer."
      );
      setCustomerStatus("empty");
    } finally {
      setCustomerLookupLoading(false);
    }
  }

  async function registerCustomer() {
    if (customerMobile.length !== 10) {
      toast.error("Please enter a valid 10-digit mobile number.");
      return;
    }

    if (!customerName.trim()) {
      toast.error("Please enter customer name.");
      return;
    }

    if (alternate.trim() && alternate.trim().length !== 10) {
      toast.error("Alternate mobile must contain exactly 10 digits.");
      return;
    }

    try {
      setCustomerSaving(true);
      const result = await apiFetch<{
        customer?: {
          id: string;
          customer_name?: string;
          alternate_mobile?: string;
          address?: string;
        };
      }>("/api/customers", {
        method: "POST",
        body: JSON.stringify({
          mobile: customerMobile,
          customer_name: customerName.trim(),
          alternate_mobile: alternate.trim(),
          address: address.trim(),
        }),
      });

      if (!result.customer?.id) {
        throw new Error("Customer saved but customer ID was not returned.");
      }

      setCustomerId(result.customer.id);
      setCustomerName(result.customer.customer_name || customerName.trim());
      setAlternate(result.customer.alternate_mobile || alternate.trim());
      setAddress(result.customer.address || address.trim());
      setCustomerStatus("existing");

      toast.success("Customer registered successfully.");
    } catch (error) {
      console.error("Customer registration error:", error);
      toast.error(
        error instanceof Error ? error.message : "Unable to register customer."
      );
    } finally {
      setCustomerSaving(false);
    }
  }

  async function handleRequestTransfer(
    product: Product,
    fromBranch: OtherBranchAvailability
  ) {
    if (!selectedBranch) {
      toast.error("Select a billing branch first.");
      return;
    }
    const reqKey = `${product.id}:${fromBranch.branch_id}`;
    const inCartQty = cart.find((c) => c.product.id === product.id)?.quantity || 0;
    const neededQty = Math.max(1, inCartQty - Math.max(0, product.stock));
    const requestQty = Math.min(neededQty, fromBranch.quantity);

    try {
      setRequestingTransferKey(reqKey);
      await apiFetch("/api/billing/transfer-request", {
        method: "POST",
        body: JSON.stringify({
          from_branch_id: fromBranch.branch_id,
          to_branch_id: selectedBranch,
          product_id: product.id,
          quantity: requestQty,
          notes: "Requested from Billing",
        }),
      });
      toast.success(
        `Requested ${requestQty} × ${product.name} from ${fromBranch.branch_name}.`
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to send transfer request."
      );
    } finally {
      setRequestingTransferKey("");
    }
  }

  function quickAddProduct(product: Product) {
    if (product.stock < 1) {
      toast.error(`Out of stock: ${product.name}`);
      return;
    }

    const existing = cart.find((item) => item.product.code === product.code);
    if (existing && existing.quantity + 1 > product.stock) {
      toast.error(`Available stock is not sufficient for ${product.name}.`);
      return;
    }

    if (existing) {
      setCart((previous) =>
        previous.map((item) =>
          item.product.code === product.code
            ? {
                ...item,
                quantity: item.quantity + 1,
                serialNumbers: Array.from(
                  { length: item.quantity + 1 },
                  (_, index) =>
                    item.serialNumbers?.[index] ??
                    (index === 0 ? item.serialNumber : "")
                ),
              }
            : item
        )
      );
    } else {
      setCart((previous) => [
        ...previous,
        {
          product,
          quantity: 1,
          warranty: false,
          serialNumber: "",
          serialNumbers: [],
        },
      ]);
    }

    setDiscountApplied(false);
  }

  function handleBarcodeScan(rawCode: string) {
    const product = findProductByScanCode(products, rawCode);
    const showFeedback = (kind: "success" | "error", message: string, notFoundBarcode?: string) => {
      setScanFeedback({ kind, message, notFoundBarcode });
      playScanBeep(kind === "success");
      window.setTimeout(() => {
        setScanFeedback((current) =>
          current?.message === message ? null : current
        );
      }, notFoundBarcode ? 6000 : 2600);
      window.setTimeout(() => {
        const active = document.activeElement;
        const hasOpenDialog = Boolean(document.querySelector('[role="dialog"]'));
        const isEditingOtherControl =
          active instanceof HTMLElement &&
          active !== scanInputRef.current &&
          (["INPUT", "SELECT", "TEXTAREA"].includes(active.tagName) ||
            active.isContentEditable);

        if (!hasOpenDialog && !isEditingOtherControl) {
          scanInputRef.current?.focus();
        }
      }, 0);
    };

    if (!product) {
      const trimmed = rawCode.trim();
      showFeedback(
        "error",
        onAddProductByBarcode
          ? `Not found (${trimmed}) — add product?`
          : `No product found for code "${trimmed}".`,
        trimmed
      );
      return;
    }

    const existing = cart.find((item) => item.product.code === product.code);
    const nextQty = (existing?.quantity || 0) + 1;

    if (product.stock < 1 || nextQty > product.stock) {
      showFeedback("error", `Insufficient stock for ${product.name} (available: ${product.stock}).`);
      return;
    }

    if (existing) {
      setCart((previous) =>
        previous.map((item) =>
          item.product.code === product.code
            ? {
                ...item,
                quantity: item.quantity + 1,
                serialNumbers: Array.from(
                  { length: item.quantity + 1 },
                  (_, index) =>
                    item.serialNumbers?.[index] ??
                    (index === 0 ? item.serialNumber : "")
                ),
              }
            : item
        )
      );
    } else {
      setCart((previous) => [
        ...previous,
        {
          product,
          quantity: 1,
          warranty: false,
          serialNumber: "",
          serialNumbers: [],
        },
      ]);
    }

    setSearch("");
    setDiscountApplied(false);
    showFeedback("success", `Added ${product.name} (${product.code})`);
  }

  function applyCartQuantity(code: string, newQuantity: number) {
    setCart((previous) =>
      previous.map((cartItem) =>
        cartItem.product.code === code
          ? {
              ...cartItem,
              quantity: newQuantity,
              serialNumbers: Array.from(
                { length: newQuantity },
                (_, index) =>
                  cartItem.serialNumbers?.[index] ??
                  (index === 0 ? cartItem.serialNumber : "")
              ),
            }
          : cartItem
      )
    );
    setDiscountApplied(false);
  }

  function handleStepQuantity(code: string, delta: number) {
    const item = cart.find((cartItem) => cartItem.product.code === code);
    if (!item) return;
    const next = item.quantity + delta;
    if (next < 1) return;
    if (next > item.product.stock) {
      toast.error(`Only ${item.product.stock} in stock for ${item.product.name}.`);
      return;
    }
    setEditingQuantities((previous) => {
      const updated = { ...previous };
      delete updated[code];
      return updated;
    });
    applyCartQuantity(code, next);
  }

  function handleQuantityInput(code: string, rawValue: string) {
    const item = cart.find((cartItem) => cartItem.product.code === code);
    if (!item) return;

    const trimmed = rawValue.trim();
    const parsed = Number(trimmed);
    if (
      trimmed !== "" &&
      Number.isInteger(parsed) &&
      parsed >= 1 &&
      parsed <= item.product.stock
    ) {
      setEditingQuantities((previous) => {
        const updated = { ...previous };
        delete updated[code];
        return updated;
      });
      applyCartQuantity(code, parsed);
      return;
    }

    setEditingQuantities((previous) => ({
      ...previous,
      [code]: rawValue,
    }));
  }

  function updateWarranty(code: string, warranty: boolean) {
    setCart((previous) =>
      previous.map((item) =>
        item.product.code === code
          ? {
              ...item,
              warranty,
              serialNumber: warranty ? item.serialNumber : "",
              serialNumbers: warranty
                ? Array.from(
                    { length: item.quantity },
                    (_, index) =>
                      item.serialNumbers?.[index] ??
                      (index === 0 ? item.serialNumber : "")
                  )
                : [],
            }
          : item
      )
    );
  }

  function updateSerialNumber(code: string, index: number, serialNumber: string) {
    setCart((previous) =>
      previous.map((item) => {
        if (item.product.code !== code) return item;

        const serialNumbers = [...(item.serialNumbers ?? [])];
        serialNumbers[index] = serialNumber;

        return {
          ...item,
          serialNumbers,
          serialNumber: serialNumbers[0] ?? "",
        };
      })
    );
  }

  function updateGstOverride(
    code: string,
    modeOverride: GstModeOverride | null,
    rateOverride: number | null
  ) {
    setCart((previous) =>
      previous.map((item) =>
        item.product.code === code
          ? {
              ...item,
              gst_mode_override: modeOverride,
              gst_rate_override: rateOverride,
            }
          : item
      )
    );
  }

  function removeFromBill(code: string) {
    setCart((previous) => previous.filter((item) => item.product.code !== code));

    setEditingQuantities((previous) => {
      const updated = { ...previous };
      delete updated[code];
      return updated;
    });

    setDiscountApplied(false);
  }

  async function applyDiscount() {
    if (subtotal <= 0) {
      toast.error("Please add products before applying discount.");
      return;
    }

    if (!discountValue || enteredDiscount <= 0) {
      toast.error("Please enter a valid discount.");
      return;
    }

    if (
      !Number.isFinite(enteredDiscount) ||
      (discountMode === "percent" && enteredDiscount > 100)
    ) {
      toast.error("Please enter a valid discount value.");
      return;
    }

    if (previewDiscount > subtotal) {
      toast.error("Discount cannot be greater than the bill amount.");
      return;
    }

    if (effectiveDiscountPercent >= 10) {
      const confirmed = await confirm({
        title: "Confirm high discount",
        message: `You are applying ${effectiveDiscountPercent.toFixed(2)}% discount (${moneyInr(previewDiscount)}). Continue?`,
        confirmLabel: "Apply Discount",
      });

      if (!confirmed) return;
    }

    setDiscountApplied(true);
  }

  function clearDiscount() {
    setDiscountValue("");
    setDiscountApplied(false);
  }

  function validateBill() {
    if (!selectedBranch) {
      toast.error("Please select a branch.");
      return false;
    }

    if (cart.length === 0) {
      toast.error("Please add products before printing.");
      return false;
    }

    for (const item of cart) {
      const draft = editingQuantities[item.product.code];
      const checkQty = draft !== undefined ? Number(draft) : item.quantity;
      if (!Number.isInteger(checkQty) || checkQty < 1) {
        toast.error(`Enter a valid quantity for ${item.product.name}.`);
        return false;
      }
      if (checkQty > item.product.stock) {
        toast.error(`Only ${item.product.stock} in stock for ${item.product.name}.`);
        return false;
      }
    }

    const isWalkIn = customerStatus === "walkin";
    if (
      !isWalkIn &&
      (customerMobile.length !== 10 ||
        !customerName.trim() ||
        !customerId ||
        customerLookupLoading ||
        customerSaving)
    ) {
      toast.error("Select a customer by mobile number or tap Walk-in customer.");
      return false;
    }

    const invalidWarranty = cart.find(
      (item) =>
        item.warranty &&
        (!item.serialNumbers ||
          item.serialNumbers.length !== item.quantity ||
          item.serialNumbers.some((serial) => !serial.trim()) ||
          new Set(item.serialNumbers.map((serial) => serial.trim())).size !==
            item.quantity)
    );

    if (invalidWarranty) {
      toast.error(
        `Please enter all ${invalidWarranty.quantity} serial numbers for ${invalidWarranty.product.name}.`
      );
      return false;
    }

    if (
      gstEnabled &&
      (!Number.isFinite(Number(gstRate)) ||
        Number(gstRate) < 0 ||
        Number(gstRate) > 100)
    ) {
      toast.error("Please enter a valid GST rate.");
      return false;
    }

    return true;
  }

  async function saveAndPrintBill() {
    if (!validateBill()) return;

    const snapshotCart = cart.map((item, idx) => {
      const calc = billBreakdown.lines[idx];
      return {
        ...item,
        gst_rate:
          calc?.gstRate ??
          (gstEnabled
            ? Number(item.gst_rate_override ?? item.product.gst_rate ?? 18)
            : 0),
        price_includes_gst: calc?.priceIncludesGst ?? (item.product.price_includes_gst !== false),
        taxable_amount: calc?.taxableAmount,
        gst_amount: calc?.gstAmount,
        lineTotal: calc?.lineTotal,
      };
    });
    const snapshotCustomerName = customerName;
    const snapshotCustomerMobile = customerMobile;
    const snapshotAddress = address;
    const snapshotPaymentMethod = paymentMethod;
    const snapshotGstEnabled = effectiveGstEnabled;
    const snapshotGstRate = gstRate;
    const snapshotSubtotal = subtotal;
    const snapshotDiscountAmount = discountAmount;
    const snapshotGstAmount = gstAmount;
    const snapshotFinalTotal = finalTotal;

    setSavingBill(true);

    try {
      const result = await apiFetch<
        SavedSaleTotals & { invoice_number?: string; sale_id?: string }
      >("/api/sales", {
        method: "POST",
        body: JSON.stringify({
          branch_id: selectedBranch,
          invoice_number: billNumber,
          customer_id: customerId,
          customer_name: snapshotCustomerName.trim(),
          customer_mobile: snapshotCustomerMobile,
          payment_method: snapshotPaymentMethod,
          discount_type: discountApplied
            ? discountMode === "percent"
              ? "percentage"
              : "fixed"
            : null,
          discount_value: discountApplied ? enteredDiscount : 0,
          gst_enabled: snapshotGstEnabled,
          gst_rate: snapshotGstEnabled ? Number(snapshotGstRate) : 0,
          items: snapshotCart.map((item) => ({
            product_id: item.product.id,
            quantity: item.quantity,
            warranty_enabled: item.warranty,
            serial_number: item.warranty
              ? item.serialNumbers[0]?.trim() || null
              : null,
            serial_numbers: item.warranty
              ? item.serialNumbers.map((serial) => serial.trim())
              : [],
            ...(canOverrideGst && item.gst_mode_override
              ? { gst_mode_override: item.gst_mode_override }
              : {}),
            ...(canOverrideGst &&
            item.gst_rate_override !== undefined &&
            item.gst_rate_override !== null
              ? { gst_rate_override: item.gst_rate_override }
              : {}),
          })),
        }),
      });

      const savedInvoiceNumber = result.invoice_number;

      if (
        typeof savedInvoiceNumber !== "string" ||
        !/^[A-Z0-9]+-\d{4,}$/i.test(savedInvoiceNumber)
      ) {
        throw new Error(
          "Bill was saved, but the database invoice number was not returned. Please check bill history before retrying."
        );
      }

      invalidateCache("products");
      invalidateCache("inventory");
      invalidateCache("dashboard");

      setPreviousDiscount(Number(result.discount_amount ?? snapshotDiscountAmount));
      setPaymentMethod("cash");
      setCustomerName("");
      setCustomerMobile("");
      setAlternate("");
      setAddress("");
      setCustomerId(null);
      setCustomerStatus("empty");
      setDiscountMode("percent");
      setDiscountValue("");
      setDiscountApplied(false);
      setGstEnabled(true);
      setGstRate("18");
      setRestoredDraftBanner(false);
      if (selectedBranch) {
        clearBillingDraft(getBillingDraftKey(userId, selectedBranch));
      }
      if (result.sale_id) {
        setLastSavedSale({
          id: result.sale_id,
          invoice_number: savedInvoiceNumber,
          hasMobile: snapshotCustomerMobile.replace(/\D/g, "").length === 10,
        });
      }

      const printWindow = window.open("", "_blank");
      if (!printWindow) {
        toast.info(`Bill ${savedInvoiceNumber} saved. Pop-up blocked, tap Re-print`);
      } else {
        printInvoice({
          printWindow,
          savedInvoiceNumber,
          invoiceBranch,
          customerName: snapshotCustomerName,
          customerMobile: snapshotCustomerMobile,
          address: snapshotAddress,
          cashierName,
          billDate,
          paymentMethod: snapshotPaymentMethod,
          cart: snapshotCart,
          gstEnabled: snapshotGstEnabled,
          gstRate: snapshotGstRate,
          fallbackTotals: {
            subtotal: snapshotSubtotal,
            discountAmount: snapshotDiscountAmount,
            gstAmount: snapshotGstAmount,
            finalTotal: snapshotFinalTotal,
          },
          serverTotals: result,
        });
        toast.success(
          `Bill ${savedInvoiceNumber} saved (${moneyInr(Number(result.grand_total ?? snapshotFinalTotal))}).`
        );
      }

      await Promise.all([loadProducts(selectedBranch), loadRecentBills(selectedBranch)]);
    } catch (error) {
      console.error("Bill save error:", error);
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to save bill. Please try again."
      );
    } finally {
      setSavingBill(false);
    }
  }

  return (
    <div className="billing-page">
      <div className="billing-header">
        <div>
          <h1>New Bill</h1>
          <p>Create customer invoice</p>
          <p>
            <strong>Bill Date:</strong> {billDate}
          </p>
          <p>
            <strong>Invoice Number:</strong> Generated automatically when bill is saved.
          </p>

          <p>
            <strong>Billing Branch:</strong>{" "}
            {(() => {
              const b = branches.find((branch) => branch.id === selectedBranch);
              return b ? `${b.branch_name} (${b.branch_code})` : "Loading…";
            })()}
          </p>

          {branches.length > 0 && userRole !== "staff" && (
            <div>
              <label>Billing Branch</label>
              <select
                value={selectedBranch}
                disabled={savingBill}
                onChange={async (e) => {
                  const branchId = e.target.value;
                  setSelectedBranch(branchId);
                  onSelectBranchId?.(branchId);
                  await loadProducts(branchId);
                }}
              >
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.branch_code} - {branch.branch_name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {userRole === "staff" && (
            <p>
              <strong>Staff Branch:</strong>{" "}
              {branches.find((branch) => branch.id === selectedBranch)?.branch_name ||
                "Assigned Branch"}
            </p>
          )}
        </div>

        <span className="demo-label">LIVE PRODUCTS</span>
      </div>

      {productLoadError && (
        <div className="selected-details">
          <p style={{ color: "red" }}>
            <strong>Loading Error:</strong> {productLoadError}
          </p>
          <button
            className="add-button"
            onClick={() => selectedBranch && loadProducts(selectedBranch)}
          >
            Retry Loading
          </button>
        </div>
      )}

      {restoredDraftBanner && (
        <div
          role="status"
          style={{
            marginBottom: "14px",
            padding: "10px 14px",
            background: "#eff6ff",
            border: "1px solid #93c5fd",
            borderRadius: "8px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "10px",
            flexWrap: "wrap",
            color: "#1e3a8a",
          }}
        >
          <span>
            <strong>Unsaved bill restored.</strong> Prices and stock are re-checked by the server on save.
          </span>
          <button
            type="button"
            className="remove-button"
            onClick={() => {
              setCart([]);
              setCustomerName("");
              setCustomerMobile("");
              setAlternate("");
              setAddress("");
              setCustomerId(null);
              setCustomerStatus("empty");
              setPaymentMethod("cash");
              setDiscountMode("percent");
              setDiscountValue("");
              setDiscountApplied(false);
              setGstEnabled(false);
              setGstRate("18");
              setRestoredDraftBanner(false);
              if (selectedBranch) {
                clearBillingDraft(getBillingDraftKey(userId, selectedBranch));
              }
            }}
          >
            Discard
          </button>
        </div>
      )}

      {lastSavedSale && (
        <div
          style={{
            marginBottom: "14px",
            padding: "10px 14px",
            background: "#dcfce7",
            border: "1px solid #86efac",
            borderRadius: "8px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "10px",
            flexWrap: "wrap",
          }}
        >
          <span>
            Last saved bill: <strong>{lastSavedSale.invoice_number}</strong>
          </span>
          {lastSavedSale.hasMobile && (
            <button
              type="button"
              className="add-button"
              disabled={sharingId === lastSavedSale.id}
              onClick={async () => {
                try {
                  setSharingId(lastSavedSale.id);
                  await shareSaleOnWhatsApp(lastSavedSale.id);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Unable to share bill.");
                } finally {
                  setSharingId("");
                }
              }}
            >
              {sharingId === lastSavedSale.id ? "Preparing..." : "Share on WhatsApp"}
            </button>
          )}
        </div>
      )}

      <div className="billing-layout">
        <ProductSelectorPanel
          search={search}
          scanInputRef={scanInputRef}
          scanFeedback={scanFeedback}
          brand={brand}
          model={model}
          category={category}
          brands={brands}
          models={models}
          categories={categories}
          products={products}
          filteredProducts={filteredProducts}
          quickAddProductIds={quickAddProductIds}
          cartQuantities={Object.fromEntries(cart.map((c) => [c.product.id, c.quantity]))}
          requestingTransferKey={requestingTransferKey}
          productsLoading={productsLoading}
          savingBill={savingBill}
          onSearchChange={setSearch}
          onScanSubmit={handleBarcodeScan}
          onBrandChange={setBrand}
          onModelChange={setModel}
          onCategoryChange={setCategory}
          onQuickAddProduct={quickAddProduct}
          onRequestTransfer={(product, fromBranch) => void handleRequestTransfer(product, fromBranch)}
          onAddProductByBarcode={userRole !== "staff" ? onAddProductByBarcode : undefined}
        />

        <section className="cart-panel" id="billing-cart-panel">
          <h2>Current Bill</h2>

          <CustomerLookupCard
            customerMobile={customerMobile}
            customerName={customerName}
            alternate={alternate}
            address={address}
            customerStatus={customerStatus}
            customerLookupLoading={customerLookupLoading}
            customerSaving={customerSaving}
            savingBill={savingBill}
            onMobileChange={findCustomer}
            onWalkInCustomer={selectWalkInCustomer}
            onNameChange={setCustomerName}
            onAlternateChange={setAlternate}
            onAddressChange={setAddress}
            onRegisterCustomer={registerCustomer}
          />

          <BillingCart
            cart={cart}
            editingQuantities={editingQuantities}
            gstEnabled={effectiveGstEnabled}
            canOverrideGst={canOverrideGst}
            onQuantityInput={handleQuantityInput}
            onStepQuantity={handleStepQuantity}
            onUpdateWarranty={updateWarranty}
            onUpdateSerialNumber={updateSerialNumber}
            onUpdateGstOverride={updateGstOverride}
            onRemoveFromBill={removeFromBill}
          />

          <BillingTotals
            previousDiscount={previousDiscount}
            discountMode={discountMode}
            discountValue={discountValue}
            discountApplied={discountApplied}
            discountAmount={discountAmount}
            effectiveDiscountPercent={effectiveDiscountPercent}
            gstEnabled={effectiveGstEnabled}
            branchGstType={branchGstType}
            gstAmount={gstAmount}
            taxableTotal={billBreakdown.taxableTotal}
            hasInclusiveItems={billBreakdown.hasInclusiveItems}
            rateSummary={billBreakdown.rateSummary}
            paymentMethod={paymentMethod}
            subtotal={subtotal}
            finalTotal={finalTotal}
            canSaveBill={
              cart.length > 0 &&
              !productsLoading &&
              !savingBill &&
              !customerLookupLoading &&
              !customerSaving
            }
            savingBill={savingBill}
            onDiscountModeChange={(mode) => {
              setDiscountMode(mode);
              setDiscountApplied(false);
            }}
            onDiscountValueChange={(value) => {
              setDiscountValue(value);
              setDiscountApplied(false);
            }}
            onApplyDiscount={applyDiscount}
            onClearDiscount={clearDiscount}
            onGstEnabledChange={setGstEnabled}
            onPaymentMethodChange={setPaymentMethod}
            onSaveAndPrint={saveAndPrintBill}
          />
        </section>
      </div>

      <section className="cart-panel" id="billing-recent-bills" style={{ marginTop: "20px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <h2 style={{ margin: 0 }}>Today&apos;s Recent Bills</h2>
          <button
            type="button"
            className="add-button"
            onClick={() => selectedBranch && void loadRecentBills(selectedBranch)}
            disabled={recentBillsLoading || !selectedBranch}
          >
            {recentBillsLoading ? "Refreshing..." : "Refresh"}
          </button>
        </div>
        {recentBills.length === 0 ? (
          <p style={{ marginTop: "10px", color: "#526277" }}>
            {recentBillsLoading ? "Loading today's bills..." : "No bills created today for this branch."}
          </p>
        ) : (
          <div style={{ overflowX: "auto", marginTop: "12px" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
              <thead>
                <tr style={{ background: "#f1f5f9", textAlign: "left" }}>
                  <th style={{ padding: "8px 10px" }}>Invoice</th>
                  <th style={{ padding: "8px 10px" }}>Customer</th>
                  <th style={{ padding: "8px 10px" }}>Total</th>
                  <th style={{ padding: "8px 10px" }}>Status</th>
                  <th style={{ padding: "8px 10px" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {recentBills.map((bill) => (
                  <tr key={bill.id} style={{ borderTop: "1px solid #e2e8f0" }}>
                    <td style={{ padding: "8px 10px" }}><strong>{bill.invoice_number}</strong></td>
                    <td style={{ padding: "8px 10px" }}>{bill.customer_name || "-"}</td>
                    <td style={{ padding: "8px 10px" }}>{moneyInr(bill.grand_total || 0)}</td>
                    <td style={{ padding: "8px 10px" }}>{bill.status}</td>
                    <td style={{ padding: "8px 10px" }}>
                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="add-button"
                          disabled={reprintingId === bill.id}
                          onClick={async () => {
                            try {
                              setReprintingId(bill.id);
                              await reprintSavedInvoice(bill.id);
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : "Unable to reprint invoice.");
                            } finally {
                              setReprintingId("");
                            }
                          }}
                        >
                          {reprintingId === bill.id ? "Loading..." : "Re-print"}
                        </button>
                        {String(bill.status || "").toLowerCase() !== "cancelled" &&
                          Boolean(bill.customer_mobile && bill.customer_mobile.replace(/\D/g, "").length >= 10) && (
                          <button
                            type="button"
                            className="add-button"
                            disabled={sharingId === bill.id}
                            onClick={async () => {
                              try {
                                setSharingId(bill.id);
                                await shareSaleOnWhatsApp(bill.id);
                              } catch (err) {
                                toast.error(err instanceof Error ? err.message : "Unable to share bill.");
                              } finally {
                                setSharingId("");
                              }
                            }}
                          >
                            {sharingId === bill.id ? "Sharing..." : "WhatsApp"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {cart.length > 0 && (
        <div className="billing-mobile-sticky-bar">
          <div>
            <small>
              {cart.reduce((sum, item) => sum + item.quantity, 0)} items
            </small>
            <strong>{moneyInr(finalTotal)}</strong>
          </div>
          <ShinyButton
            type="button"
            style={{ width: "auto", minWidth: "150px" }}
            disabled={
              productsLoading ||
              savingBill ||
              customerLookupLoading ||
              customerSaving
            }
            onClick={() => void saveAndPrintBill()}
          >
            {savingBill ? "Saving..." : "Save & Print"}
          </ShinyButton>
        </div>
      )}
      {branchSwitchCheck && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Branch stock check"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.55)",
            zIndex: 90,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
        >
          <div
            style={{
              width: "min(480px, 100%)",
              background: "var(--bg-card, #ffffff)",
              color: "var(--text-primary)",
              borderRadius: "12px",
              padding: "20px",
              boxShadow: "0 20px 50px rgba(15, 23, 42, 0.22)",
              display: "grid",
              gap: "12px",
            }}
          >
            <h3 style={{ margin: 0 }}>Stock changed for {branchSwitchCheck.branchName}</h3>
            <p style={{ margin: 0, fontSize: "13px", color: "var(--text-secondary)" }}>
              Some items in the current bill are out of stock or have lower stock at{" "}
              <strong>{branchSwitchCheck.branchName}</strong>:
            </p>
            <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "13px", display: "grid", gap: "4px" }}>
              {branchSwitchCheck.conflicts.map((c) => (
                <li key={c.productId}>
                  <strong>{c.productName}</strong> ({c.productCode}): wanted {c.requestedQty}, available{" "}
                  <strong style={{ color: c.availableQty <= 0 ? "#dc2626" : "#b45309" }}>
                    {c.availableQty}
                  </strong>
                </li>
              ))}
            </ul>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", flexWrap: "wrap", marginTop: "4px" }}>
              <button
                type="button"
                className="module-secondary"
                onClick={() => {
                  setCart([]);
                  setEditingQuantities({});
                  setBranchSwitchCheck(null);
                  toast.info("Cart cleared for the selected branch.");
                }}
              >
                Clear cart
              </button>
              <button
                type="button"
                className="module-primary"
                onClick={() => {
                  setCart(branchSwitchCheck.adjustedCart);
                  setEditingQuantities({});
                  setBranchSwitchCheck(null);
                  toast.info("Cart adjusted to available branch stock.");
                }}
              >
                Keep and adjust
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
