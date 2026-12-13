import { useEffect, useState } from "react";
import { apiFetch } from "./lib/api";
import { getCached, setCached, invalidateCache } from "./lib/clientCache";
import { CardSkeleton, TableSkeleton } from "./components/ui/Skeleton";
import {
  findProductByScanCode,
  playScanBeep,
} from "./components/billing/barcodeScanner";
import { useFeedback } from "./components/ui/feedbackContext";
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

function createPurchaseNumber() {
  return `PUR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

export default function Purchases({
  prefillReorder,
  onConsumePrefill,
}: {
  prefillReorder?: { productId: string; branchId: string } | null;
  onConsumePrefill?: () => void;
}) {
  const [branches, setBranches] = useState<Branch[]>([]);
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

        const targetBranch =
          productResult.role === "owner" && prefillReorder?.branchId
            ? prefillReorder.branchId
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
  }, [onConsumePrefill, prefillReorder]);

  async function changeBranch(id: string) {
    try {
      setError("");
      setBranchId(id);
      setItems([]);
      setLoading(true);
      await loadProducts(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load stock.");
    } finally {
      setLoading(false);
    }
  }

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
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save purchase."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="purchase-page">
      <div className="purchase-heading">
        <div>
          <h1>Purchase Entry</h1>
          <p>Record new stock purchases from suppliers.</p>
        </div>
        <span className="purchase-role">{role.toUpperCase()}</span>
      </div>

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

        <button
          type="button"
          className="purchase-save"
          onClick={savePurchase}
          disabled={saving || items.length === 0}
        >
          {saving ? "Saving Purchase..." : "Save Purchase & Update Stock"}
        </button>
      </div>
    </div>
  );
}
