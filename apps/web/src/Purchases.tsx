import { useCallback, useEffect, useMemo, useState } from "react";
import { PackagePlus } from "lucide-react";
import { apiFetch } from "./lib/api";
import { getCached, setCached, invalidateCache } from "./lib/clientCache";
import { resolveSingleBranchId } from "./lib/branchSelection";
import { formatBusinessDate, formatBusinessDateTime } from "./lib/dateTime";
import { downloadXlsxWorkbook } from "./accountingExport";
import { CardSkeleton, TableSkeleton } from "./components/ui/Skeleton";
import {
  EmptyState,
  PageHeader,
  StatusBadge,
  Tabs,
} from "./components/ui/DesignSystem";
import { useRememberedTab } from "./components/ui/useRememberedTab";
import {
  findProductByScanCode,
  playScanBeep,
} from "./components/billing/barcodeScanner";
import { useFeedback } from "./components/ui/feedbackContext";
import { ShinyButton } from "./components/ui/ShinyButton";
import "./Modules.css";
import "./Purchases.css";

const money = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

type Branch = {
  id: string;
  branch_code: string;
  branch_name: string;
};

type Supplier = {
  id: string;
  supplier_name: string;
};

type Product = {
  id: string;
  product_code: string;
  product_name: string;
  barcode: string | null;
  brand: string | null;
  model: string | null;
  selling_price: number;
  stock: number;
};

type PurchaseItem = {
  product: Product;
  quantity: number;
  purchase_price: number;
  is_free?: boolean;
};

type PurchaseHistoryRecord = {
  id: string;
  purchase_number: string;
  branch_id: string;
  branch: { branch_code: string; branch_name: string } | null;
  supplier_name: string;
  purchase_date: string;
  total_amount: number;
  notes: string;
  status: string;
  created_by_name: string;
  created_at: string;
  items_count: number;
  items: Array<{
    id: string;
    product_id: string;
    product_code: string;
    product_name: string;
    quantity: number;
    purchase_price: number;
    line_total: number;
  }>;
};

type PurchaseTab = "entry" | "history";

function createPurchaseNumber() {
  return `PUR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

export default function Purchases({
  prefillReorder,
  onConsumePrefill,
  selectedBranchId,
  onSelectBranchId,
}: {
  prefillReorder?: { productId: string; branchId: string } | null;
  onConsumePrefill?: () => void;
  selectedBranchId?: string;
  onSelectBranchId?: (branchId: string) => void;
}) {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [activeTab, setActiveTab] = useRememberedTab<PurchaseTab>(
    "mt_tab_purchases",
    "entry",
    ["entry", "history"]
  );
  const [history, setHistory] = useState<PurchaseHistoryRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyFrom, setHistoryFrom] = useState("");
  const [historyTo, setHistoryTo] = useState("");
  const [historySearch, setHistorySearch] = useState("");
  const [localHistoryBranchId, setLocalHistoryBranchId] = useState("");
  const historyBranchId =
    selectedBranchId !== undefined ? selectedBranchId : localHistoryBranchId;
  const [selectedPurchase, setSelectedPurchase] = useState<PurchaseHistoryRecord | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [items, setItems] = useState<PurchaseItem[]>([]);

  const [role, setRole] = useState("");
  const [branchId, setBranchId] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [unregisteredSupplierName, setUnregisteredSupplierName] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(
    new Date().toLocaleDateString("en-CA")
  );
  const [purchaseNumber, setPurchaseNumber] = useState(createPurchaseNumber);
  const [notes, setNotes] = useState("");
  const [search, setSearch] = useState("");
  const [barcodeInput, setBarcodeInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const { toast, confirm } = useFeedback();

  type ProductCatalogResponse = {
    products?: (Product & { is_active?: boolean })[];
    branches?: Branch[];
    role?: string;
    branch_id?: string;
  };

  async function fetchProductCatalog(selectedBranch?: string) {
    const query = selectedBranch ? `?branch_id=${encodeURIComponent(selectedBranch)}` : "";
    return apiFetch<ProductCatalogResponse>(`/api/products${query}`);
  }

  function applyProductCatalog(result: ProductCatalogResponse) {
    setProducts(
      (result.products || [])
        .filter((product) => product.is_active !== false)
        .map((product) => ({
          ...product,
          selling_price: Number(product.selling_price),
          stock: Number(product.stock || 0),
        }))
    );
    setBranches(result.branches || []);
    setRole(result.role || "");
    setBranchId(result.branch_id || "");
  }

  async function loadProducts(selectedBranch?: string) {
    const result = await fetchProductCatalog(selectedBranch);
    applyProductCatalog(result);
  }

  useEffect(() => {
    async function initialize() {
      try {
        await Promise.resolve();
        const cachedProducts = getCached<ProductCatalogResponse>("products:default");
        const cachedSuppliers = getCached<{ suppliers?: (Supplier & { is_active?: boolean })[] }>("suppliers:list");

        if (cachedProducts && cachedSuppliers) {
          const loadedCached = (cachedProducts.products || [])
            .filter((product) => product.is_active !== false)
            .map((product) => ({
              ...product,
              selling_price: Number(product.selling_price),
              stock: Number(product.stock || 0),
            }));
          setProducts(loadedCached);
          setBranches(cachedProducts.branches || []);
          setRole(cachedProducts.role || "");
          setSuppliers((cachedSuppliers.suppliers || []).filter((s) => s.is_active !== false));
          if (cachedProducts.branch_id) setBranchId(cachedProducts.branch_id);
          setLoading(false);
        } else {
          setLoading(true);
        }
        setError("");

        const [productResult, supplierResult] = await Promise.all([
          apiFetch<ProductCatalogResponse>("/api/products"),
          apiFetch<{ suppliers?: (Supplier & { is_active?: boolean })[] }>("/api/suppliers"),
        ]);
        setCached("products:default", productResult);
        setCached("suppliers:list", supplierResult);

        const availableBranches = productResult.branches || [];
        const targetBranch =
          productResult.role === "owner" && prefillReorder?.branchId
            ? prefillReorder.branchId
            : availableBranches.length > 0
              ? resolveSingleBranchId(availableBranches, selectedBranchId, productResult.branch_id)
              : productResult.branch_id;

        const catalogForBranch =
          targetBranch && targetBranch !== productResult.branch_id
            ? await apiFetch<ProductCatalogResponse>(
                `/api/products?branch_id=${encodeURIComponent(targetBranch)}`
              )
            : productResult;

        const loadedProducts = (catalogForBranch.products || [])
          .filter((product) => product.is_active !== false)
          .map((product) => ({
            ...product,
            selling_price: Number(product.selling_price),
            stock: Number(product.stock || 0),
          }));

        setProducts(loadedProducts);
        setBranches(catalogForBranch.branches || productResult.branches || []);
        setRole(productResult.role || "");
        setSuppliers((supplierResult.suppliers || []).filter((supplier) => supplier.is_active !== false));

        if (!targetBranch) {
          throw new Error("No branch assigned or available.");
        }

        setBranchId(targetBranch);

        if (prefillReorder?.productId) {
          const targetProduct = loadedProducts.find((p) => p.id === prefillReorder.productId);
          if (targetProduct) {
            setItems([{ product: targetProduct, quantity: 1, purchase_price: 0, is_free: false }]);
          }
          onConsumePrefill?.();
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Unable to load purchase data."
        );
      } finally {
        setLoading(false);
      }
    }

    void initialize();
  }, [onConsumePrefill, prefillReorder, selectedBranchId]);

  async function changeBranch(id: string) {
    try {
      setError("");
      setBranchId(id);
      onSelectBranchId?.(id);
      setItems([]);
      setLoading(true);
      await loadProducts(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load stock.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (
      selectedBranchId &&
      branches.some((b) => b.id === selectedBranchId) &&
      selectedBranchId !== branchId &&
      !prefillReorder?.branchId
    ) {
      const timer = window.setTimeout(() => {
        setBranchId(selectedBranchId);
        setItems([]);
        void fetchProductCatalog(selectedBranchId).then(applyProductCatalog).catch(() => {});
      }, 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBranchId]);

  function addProduct(product: Product) {
    setError("");
    setItems((current) => {
      const existing = current.find(
        (item) => item.product.id === product.id
      );

      if (existing) {
        return current.map((item) =>
          item.product.id === product.id
            ? { ...item, quantity: item.quantity + 1 }
            : item
        );
      }

      return [
        ...current,
        { product, quantity: 1, purchase_price: 0 },
      ];
    });
  }
function handleBarcodeScan(value: string) {
  const code = value.trim();
  if (!code) return;

  const matched = findProductByScanCode(
    products.map((p) => ({
      id: p.id,
      code: p.product_code,
      barcode: p.barcode || "",
      name: p.product_name,
      brand: p.brand || "",
      model: p.model || "",
      category: "",
      price: p.selling_price,
      stock: p.stock,
    })),
    code
  );
  const product = matched ? products.find((p) => p.id === matched.id) : undefined;

  if (!product) {
    playScanBeep(false);
    const msg = `Barcode or code "${code}" not found.`;
    setError(msg);
    toast.error(msg);
    setBarcodeInput("");
    return;
  }

  playScanBeep(true);
  addProduct(product);
  toast.success(`Added ${product.product_name}`);
  setBarcodeInput("");
}
  function updateItem(
    productId: string,
    field: "quantity" | "purchase_price",
    value: string
  ) {
    setItems((current) =>
      current.map((item) =>
        item.product.id === productId
          ? {
              ...item,
              [field]: value === "" ? 0 : Number(value),
              ...(field === "purchase_price" && Number(value) > 0 ? { is_free: false } : {}),
            }
          : item
      )
    );
  }

  function toggleFreeItem(productId: string, isFree: boolean) {
    setItems((current) =>
      current.map((item) =>
        item.product.id === productId
          ? { ...item, is_free: isFree, ...(isFree ? { purchase_price: 0 } : {}) }
          : item
      )
    );
  }

  function removeItem(productId: string) {
    setItems((current) =>
      current.filter((item) => item.product.id !== productId)
    );
  }

  const totalAmount = items.reduce(
    (total, item) => total + item.quantity * item.purchase_price,
    0
  );

  const filteredProducts = products.filter((product) => {
    const term = search.toLowerCase();

    return (
      product.product_name.toLowerCase().includes(term) ||
      product.product_code.toLowerCase().includes(term) ||
      (product.brand || "").toLowerCase().includes(term) ||
      (product.model || "").toLowerCase().includes(term)
    );
  });

  async function savePurchase() {
    try {
      setError("");
      setSuccess("");

      if (!branchId) throw new Error("Please select a branch.");
      if (items.length === 0) throw new Error("Please add at least one product.");
      if (supplierId === "other" && !unregisteredSupplierName.trim()) {
        throw new Error("Enter the unregistered supplier name.");
      }
      if (unregisteredSupplierName.trim().length > 150) {
        throw new Error("Supplier name cannot exceed 150 characters.");
      }

      let allFree = true;
      for (const item of items) {
        if (!item.is_free) allFree = false;
        if (
          !Number.isInteger(item.quantity) ||
          item.quantity <= 0 ||
          !Number.isFinite(item.purchase_price) ||
          item.purchase_price < 0
        ) {
          throw new Error("Check product quantities and purchase prices.");
        }
        if (item.purchase_price <= 0 && !item.is_free) {
          throw new Error(
            `Enter a purchase price above ₹0 for ${item.product.product_name}, or mark it as a Free item.`
          );
        }
      }

      if (totalAmount <= 0 && !allFree) {
        throw new Error("Purchase total cannot be ₹0.00 unless every item is marked Free.");
      }

      const confirmed = await confirm({
        title: "Save this purchase?",
        message: `Products: ${items.length} · Total: ${money(totalAmount)}. Stock will increase after saving.`,
        confirmLabel: "Save Purchase",
      });

      if (!confirmed) return;

      setSaving(true);

      await apiFetch("/api/purchases", {
        method: "POST",
        body: JSON.stringify({
          branch_id: branchId,
          purchase_number: purchaseNumber,
          supplier_id: supplierId === "other" ? "other" : supplierId || null,
          supplier_name: supplierId === "other" ? unregisteredSupplierName.trim() : null,
          purchase_date: purchaseDate,
          notes,
          items: items.map((item) => ({
            product_id: item.product.id,
            quantity: item.quantity,
            purchase_price: item.purchase_price,
            is_free: Boolean(item.is_free),
          })),
        }),
      });

      invalidateCache("products");
      invalidateCache("inventory");
      invalidateCache("dashboard");

      const okMsg = `Purchase ${purchaseNumber} saved successfully. Branch stock has been updated.`;
      setSuccess(okMsg);
      toast.success(okMsg);
      setItems([]);
      setNotes("");
      setSupplierId("");
      setUnregisteredSupplierName("");
      setPurchaseNumber(createPurchaseNumber());

      await loadProducts(branchId);
      void loadPurchaseHistory();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save purchase."
      );
    } finally {
      setSaving(false);
    }
  }

  const loadPurchaseHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const params = new URLSearchParams();
      if (historyFrom) params.set("from", historyFrom);
      if (historyTo) params.set("to", historyTo);
      if (role === "owner" && historyBranchId) {
        params.set("branch_id", historyBranchId);
      }
      const qs = params.toString();
      const res = await apiFetch<{ purchases?: PurchaseHistoryRecord[] }>(
        `/api/purchases${qs ? `?${qs}` : ""}`
      );
      setHistory(res.purchases || []);
    } catch (err) {
      setHistoryError(
        err instanceof Error ? err.message : "Unable to load purchase history."
      );
    } finally {
      setHistoryLoading(false);
    }
  }, [historyFrom, historyTo, historyBranchId, role]);

  useEffect(() => {
    if (activeTab === "history") {
      void loadPurchaseHistory();
    }
  }, [activeTab, loadPurchaseHistory]);

  useEffect(() => {
    if (prefillReorder) {
      setActiveTab("entry");
    }
  }, [prefillReorder, setActiveTab]);

  const filteredHistory = useMemo(() => {
    const term = historySearch.trim().toLowerCase();
    if (!term) return history;
    return history.filter((p) =>
      [
        p.purchase_number,
        p.supplier_name,
        p.branch?.branch_name,
        p.branch?.branch_code,
        p.created_by_name,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(term)
    );
  }, [history, historySearch]);

  function exportPurchaseHistoryExcel() {
    if (filteredHistory.length === 0) return;
    downloadXlsxWorkbook(
      [
        {
          name: "Purchases",
          rows: [
            [
              "Date",
              "Purchase No.",
              "Branch",
              "Supplier",
              "Items",
              "Total (INR)",
              "Created By",
              "Notes",
            ],
            ...filteredHistory.map((p) => [
              formatBusinessDate(p.purchase_date),
              p.purchase_number,
              p.branch ? `${p.branch.branch_name} (${p.branch.branch_code})` : "—",
              p.supplier_name,
              p.items_count,
              Number(p.total_amount || 0),
              p.created_by_name,
              p.notes || "",
            ]),
          ],
        },
      ],
      `purchase-history-${new Date().toISOString().slice(0, 10)}.xlsx`
    );
  }

  return (
    <div className="purchase-page">
      <PageHeader
        icon={<PackagePlus size={20} strokeWidth={2} />}
        title="Purchases"
        subtitle="Record supplier purchases and review purchase history."
        secondaryActions={
          <StatusBadge variant="info">{role.toUpperCase()}</StatusBadge>
        }
      />

      <Tabs<PurchaseTab>
        ariaLabel="Purchase sections"
        activeKey={activeTab}
        onChange={setActiveTab}
        items={[
          { key: "entry", label: "New Purchase" },
          {
            key: "history",
            label: "Purchase History",
            count: history.length > 0 ? history.length : undefined,
          },
        ]}
      />

      {activeTab === "history" ? (
        <div>
          <div className="purchase-card" style={{ marginBottom: "16px" }}>
            <div
              style={{
                display: "flex",
                gap: "10px",
                flexWrap: "wrap",
                alignItems: "end",
              }}
            >
              <label style={{ flex: "1 1 200px", display: "grid", gap: "6px", fontSize: "13px" }}>
                Search
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Purchase no., supplier, branch..."
                  className="module-input"
                />
              </label>

              <label style={{ display: "grid", gap: "6px", fontSize: "13px" }}>
                From
                <input
                  type="date"
                  value={historyFrom}
                  onChange={(e) => setHistoryFrom(e.target.value)}
                  className="module-input"
                />
              </label>

              <label style={{ display: "grid", gap: "6px", fontSize: "13px" }}>
                To
                <input
                  type="date"
                  value={historyTo}
                  onChange={(e) => setHistoryTo(e.target.value)}
                  className="module-input"
                />
              </label>

              {role === "owner" && branches.length > 0 && (
                <label style={{ display: "grid", gap: "6px", fontSize: "13px" }}>
                  Branch
                  <select
                    value={historyBranchId}
                    onChange={(e) => {
                      const next = e.target.value;
                      setLocalHistoryBranchId(next);
                      onSelectBranchId?.(next);
                    }}
                    className="module-select"
                  >
                    <option value="">All Branches</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.branch_name} ({b.branch_code})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <button
                type="button"
                className="module-secondary"
                disabled={historyLoading}
                onClick={() => void loadPurchaseHistory()}
              >
                {historyLoading ? "Loading..." : "Refresh"}
              </button>

              <button
                type="button"
                className="module-primary"
                disabled={historyLoading || filteredHistory.length === 0}
                onClick={exportPurchaseHistoryExcel}
              >
                Export Excel
              </button>
            </div>
          </div>

          {historyError && <div className="purchase-error">{historyError}</div>}

          {historyLoading ? (
            <div className="purchase-card">
              <TableSkeleton rows={5} />
            </div>
          ) : filteredHistory.length === 0 ? (
            <EmptyState
              icon={<PackagePlus size={28} strokeWidth={1.8} />}
              message="No purchases found for the selected filters."
              action={
                historyFrom || historyTo || historySearch || historyBranchId ? (
                  <button
                    type="button"
                    className="module-secondary"
                    onClick={() => {
                      setHistoryFrom("");
                      setHistoryTo("");
                      setHistorySearch("");
                      setLocalHistoryBranchId("");
                      onSelectBranchId?.("");
                    }}
                  >
                    Clear Filters
                  </button>
                ) : (
                  <button
                    type="button"
                    className="module-primary"
                    onClick={() => setActiveTab("entry")}
                  >
                    + New Purchase
                  </button>
                )
              }
            />
          ) : (
            <div className="purchase-card" style={{ padding: 0, overflow: "hidden" }}>
              <div style={{ overflowX: "auto" }}>
                <table className="mobile-stack-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                  <thead>
                    <tr style={{ background: "var(--bg-muted)", textAlign: "left" }}>
                      <th style={{ padding: "12px" }}>Date</th>
                      <th style={{ padding: "12px" }}>Purchase No.</th>
                      <th style={{ padding: "12px" }}>Branch</th>
                      <th style={{ padding: "12px" }}>Supplier</th>
                      <th style={{ padding: "12px" }}>Items</th>
                      <th style={{ padding: "12px" }}>Total</th>
                      <th style={{ padding: "12px" }}>Created By</th>
                      <th style={{ padding: "12px" }}>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHistory.map((p) => (
                      <tr key={p.id} style={{ borderTop: "1px solid var(--border-color)" }}>
                        <td data-label="Date" style={{ padding: "12px", whiteSpace: "nowrap" }}>
                          {formatBusinessDate(p.purchase_date)}
                        </td>
                        <td data-label="Purchase No." style={{ padding: "12px", fontWeight: 700, whiteSpace: "nowrap" }}>
                          {p.purchase_number}
                        </td>
                        <td data-label="Branch" style={{ padding: "12px" }}>
                          {p.branch ? `${p.branch.branch_name} (${p.branch.branch_code})` : "—"}
                        </td>
                        <td data-label="Supplier" style={{ padding: "12px" }}>
                          {p.supplier_name}
                        </td>
                        <td data-label="Items" style={{ padding: "12px" }}>
                          {p.items_count} {p.items_count === 1 ? "item" : "items"}
                        </td>
                        <td data-label="Total" style={{ padding: "12px", fontWeight: 700 }}>
                          {money(p.total_amount)}
                        </td>
                        <td data-label="Created By" style={{ padding: "12px" }}>
                          {p.created_by_name}
                        </td>
                        <td data-label="Action" style={{ padding: "12px" }}>
                          <button
                            type="button"
                            className="module-secondary"
                            onClick={() => setSelectedPurchase(p)}
                          >
                            View details
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {selectedPurchase && (
            <div className="settings-reset-backdrop" role="presentation" onClick={() => setSelectedPurchase(null)}>
              <section
                className="settings-reset-dialog"
                role="dialog"
                aria-modal="true"
                aria-label={`Purchase ${selectedPurchase.purchase_number}`}
                style={{ maxWidth: "680px", width: "94vw", maxHeight: "86vh", overflowY: "auto" }}
                onClick={(e) => e.stopPropagation()}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", marginBottom: "12px" }}>
                  <div>
                    <h2 style={{ margin: 0 }}>{selectedPurchase.purchase_number}</h2>
                    <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--text-secondary)" }}>
                      {formatBusinessDate(selectedPurchase.purchase_date)} · Created {formatBusinessDateTime(selectedPurchase.created_at)}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="module-secondary"
                    onClick={() => setSelectedPurchase(null)}
                  >
                    Close
                  </button>
                </div>

                <div className="settings-account-summary" style={{ marginBottom: "14px" }}>
                  <span>
                    <small>Branch</small>
                    <strong>
                      {selectedPurchase.branch
                        ? `${selectedPurchase.branch.branch_name} (${selectedPurchase.branch.branch_code})`
                        : "—"}
                    </strong>
                  </span>
                  <span>
                    <small>Supplier</small>
                    <strong>{selectedPurchase.supplier_name}</strong>
                  </span>
                  <span>
                    <small>Created By</small>
                    <strong>{selectedPurchase.created_by_name}</strong>
                  </span>
                  <span>
                    <small>Total</small>
                    <strong>{money(selectedPurchase.total_amount)}</strong>
                  </span>
                </div>

                {selectedPurchase.notes && (
                  <p style={{ margin: "0 0 14px", fontSize: "13px", color: "var(--text-secondary)" }}>
                    <strong>Notes:</strong> {selectedPurchase.notes}
                  </p>
                )}

                <table className="mobile-stack-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                  <thead>
                    <tr style={{ background: "var(--bg-muted)", textAlign: "left" }}>
                      <th style={{ padding: "10px" }}>Product</th>
                      <th style={{ padding: "10px" }}>Qty</th>
                      <th style={{ padding: "10px" }}>Unit Cost</th>
                      <th style={{ padding: "10px" }}>Line Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedPurchase.items.map((item) => (
                      <tr key={item.id} style={{ borderTop: "1px solid var(--border-color)" }}>
                        <td data-label="Product" style={{ padding: "10px" }}>
                          <strong>{item.product_name}</strong>
                          {item.product_code && (
                            <div style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                              {item.product_code}
                            </div>
                          )}
                        </td>
                        <td data-label="Qty" style={{ padding: "10px" }}>{item.quantity}</td>
                        <td data-label="Unit Cost" style={{ padding: "10px" }}>{money(item.purchase_price)}</td>
                        <td data-label="Line Total" style={{ padding: "10px", fontWeight: 700 }}>{money(item.line_total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </div>
          )}
        </div>
      ) : (
      <>
      <div className="purchase-guide">
        <strong>How to record a purchase</strong>
        <ol>
          <li>Select the branch and supplier, then confirm the purchase date.</li>
          <li>Scan a product barcode or search for a product and click <b>+ Add</b>.</li>
          <li>In Purchase Items, enter the received quantity and unit purchase price.</li>
          <li>Review the total, then click <b>Save Purchase &amp; Update Stock</b>.</li>
        </ol>
        <span>Stock increases only after the purchase is saved successfully.</span>
      </div>

      {error && <div className="purchase-error">{error}</div>}
      {success && <div className="purchase-success">{success}</div>}

      <div className="purchase-card">
        <h2>Purchase Details</h2>
<div className="purchase-barcode-section">
  <label>Scan Product Barcode (USB / Bluetooth)</label>
  <input
    type="text"
    value={barcodeInput}
    onChange={(e) => setBarcodeInput(e.target.value)}
    onKeyDown={(e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        handleBarcodeScan(barcodeInput);
      }
    }}
    placeholder="Scan barcode here or enter barcode manually..."
    autoComplete="off"
  />
  <small>
    Scan a product barcode. Matching product will be added automatically.
  </small>
</div>
        <div className="purchase-form-grid">
          <label>
            Purchase Number (auto-generated)
            <input value={purchaseNumber} readOnly />
          </label>

          <label>
            Purchase Date
            <input
              type="date"
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
            />
          </label>

          <label>
            Branch
            <select
              value={branchId}
              disabled={role === "admin"}
              onChange={(e) => changeBranch(e.target.value)}
            >
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.branch_code} - {branch.branch_name}
                </option>
              ))}
            </select>
          </label>

          <label>
            Supplier
            <select
              value={supplierId}
              onChange={(e) => {
                setSupplierId(e.target.value);
                if (e.target.value !== "other") setUnregisteredSupplierName("");
              }}
            >
              <option value="">Select supplier</option>
              <option value="other">Other (Not Registered)</option>
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.supplier_name}
                </option>
              ))}
            </select>
          </label>
          {supplierId === "other" && (
            <label>
              Unregistered Supplier Name
              <input
                type="text"
                value={unregisteredSupplierName}
                onChange={(event) => setUnregisteredSupplierName(event.target.value)}
                maxLength={150}
                placeholder="Enter supplier name"
                required
                disabled={saving}
              />
            </label>
          )}
        </div>
      </div>

      <div className="purchase-card">
        <h2>Select Products</h2>

        <input
          className="purchase-search"
          placeholder="Search product name, code, brand or model..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <div className="purchase-product-list">
          {loading && products.length === 0 ? (
            <div style={{ display: "grid", gap: "10px", padding: "8px 0" }}>
              <CardSkeleton />
              <TableSkeleton rows={3} />
            </div>
          ) : (
            <>
              {filteredProducts.map((product) => (
                <div className="purchase-product" key={product.id}>
                  <div>
                    <strong>{product.product_name}</strong>
                    <small>
                      {product.product_code} · {product.brand || "No brand"}
                      {product.model ? ` · ${product.model}` : ""}
                    </small>
                    <small>Current stock: {product.stock}</small>
                  </div>
                  <button
                    type="button"
                    onClick={() => addProduct(product)}
                    disabled={saving}
                  >
                    + Add
                  </button>
                </div>
              ))}

              {filteredProducts.length === 0 && (
                <p>No matching products found.</p>
              )}
            </>
          )}
        </div>
      </div>

      <div className="purchase-card">
        <h2>Purchase Items</h2>

        {items.length === 0 ? (
          <p>No products added yet.</p>
        ) : (
          <div className="purchase-table-wrap">
            <table className="purchase-table mobile-stack-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Quantity</th>
                  <th>Purchase Price (₹)</th>
                  <th>Free item</th>
                  <th>Total (₹)</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.product.id}>
                    <td data-label="Product">
                      <div>
                        <strong>{item.product.product_name}</strong>
                        <small style={{ display: "block" }}>{item.product.product_code}</small>
                      </div>
                    </td>
                    <td data-label="Quantity">
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={item.quantity}
                        disabled={saving}
                        onChange={(e) =>
                          updateItem(
                            item.product.id,
                            "quantity",
                            e.target.value
                          )
                        }
                      />
                    </td>
                    <td data-label="Purchase Price (₹)">
                      <input
                        type="number"
                        min={item.is_free ? "0" : "0.01"}
                        step="0.01"
                        value={item.purchase_price}
                        disabled={saving || Boolean(item.is_free)}
                        onChange={(e) =>
                          updateItem(
                            item.product.id,
                            "purchase_price",
                            e.target.value
                          )
                        }
                      />
                    </td>
                    <td data-label="Free item">
                      <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={Boolean(item.is_free)}
                          disabled={saving}
                          onChange={(e) => toggleFreeItem(item.product.id, e.target.checked)}
                        />
                        Free
                      </label>
                    </td>
                    <td data-label="Line Total">
                      <strong>{money(item.quantity * item.purchase_price)}</strong>
                    </td>
                    <td data-label="">
                      <button
                        type="button"
                        className="purchase-remove"
                        disabled={saving}
                        onClick={() => removeItem(item.product.id)}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <label className="purchase-notes">
          Notes (optional)
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Invoice reference, supplier details or other notes..."
          />
        </label>

        <div className="purchase-total">
          <span>Purchase Total</span>
          <strong>{money(totalAmount)}</strong>
        </div>

        <ShinyButton
          type="button"
          onClick={savePurchase}
          disabled={saving || items.length === 0}
          style={{ width: "100%" }}
        >
          {saving ? "Saving Purchase..." : "Save Purchase & Update Stock"}
        </ShinyButton>
      </div>
      </>
      )}
    </div>
  );
}
