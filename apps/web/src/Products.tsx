import { useCallback, useEffect, useMemo, useState } from "react";
import { Smartphone, Tag } from "lucide-react";
import { apiFetch } from "./lib/api";
import { invalidateCache } from "./lib/clientCache";
import {
  isAssignedBranchForbidden,
  resolveSingleBranchId,
  readLastSingleBranch,
} from "./lib/branchSelection";
import { CardSkeleton, TableSkeleton } from "./components/ui/Skeleton";
import {
  EmptyState,
  PageHeader,
  StatusBadge,
  Tabs,
} from "./components/ui/DesignSystem";
import { useRememberedTab } from "./components/ui/useRememberedTab";
import { ShinyButton } from "./components/ui/ShinyButton";
import { downloadProductGstTemplate, parseProductGstUpload } from "./stockExcel";
import { ProductImportModal } from "./components/products/ProductImportModal";
import { PrintLabelsModal } from "./components/products/PrintLabelsModal";
import "./Products.css";

type Branch = {
  id: string;
  branch_code: string;
  branch_name: string;
};

type Category = {
  id: string;
  category_name: string;
  is_active: boolean;
  created_at?: string;
};

type Product = {
  id: string;
  product_code: string;
  product_name: string;
  barcode: string | null;
  brand: string | null;
  model: string | null;
  compatible_models?: string | null;
  photo_path?: string | null;
  photo_url?: string | null;
  category_id: string | null;
  selling_price: number;
  gst_rate?: number;
  price_includes_gst?: boolean;
  is_active: boolean;
  stock: number;
  has_branch_stock?: boolean;
  low_stock_level: number;
};

const emptyForm = {
  product_code: "",
  product_name: "",
  barcode: "",
  brand: "",
  model: "",
  compatible_models: "",
  category_id: "",
  selling_price: "",
  gst_rate: "18",
  price_includes_gst: true,
  low_stock_level: "5",
};

type ProductTab = "all" | "active" | "inactive" | "categories";

export default function Products({
  selectedBranchId,
  onSelectBranchId,
  prefillBarcode = "",
  onConsumePrefillBarcode,
  shopName = "Mobile Touch",
}: {
  selectedBranchId?: string;
  onSelectBranchId?: (branchId: string) => void;
  prefillBarcode?: string;
  onConsumePrefillBarcode?: () => void;
  shopName?: string;
}) {
  const [importOpen, setImportOpen] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [generatingBarcodes, setGeneratingBarcodes] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryName, setCategoryName] = useState("");
  const [categorySaving, setCategorySaving] = useState(false);
  const [branchId, setBranchId] = useState("");
  const [role, setRole] = useState("");

  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingPhotoUrl, setEditingPhotoUrl] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");

  useEffect(() => {
    if (!prefillBarcode) return;
    const timer = window.setTimeout(() => {
      setEditingId(null);
      setEditingPhotoUrl(null);
      setPhotoFile(null);
      setForm({ ...emptyForm, barcode: prefillBarcode });
      setShowForm(true);
      onConsumePrefillBarcode?.();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [prefillBarcode, onConsumePrefillBarcode]);
  const [activeTab, setActiveTab] = useRememberedTab<ProductTab>(
    "mt_tab_products",
    "active",
    ["all", "active", "inactive", "categories"]
  );
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<10 | 25 | 50>(10);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkGstRate, setBulkGstRate] = useState("18");
  const [bulkIncludesGst, setBulkIncludesGst] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadProducts = useCallback(async (selectedBranch?: string) => {
    const isOwnerView = selectedBranchId !== undefined;
    const requested = isOwnerView
      ? selectedBranch || selectedBranchId || readLastSingleBranch()
      : "";
    const query = requested ? `?branch_id=${encodeURIComponent(requested)}` : "";
    let result: {
      products: Product[];
      branches: Branch[];
      categories: Category[];
      branch_id: string;
      role: string;
    };
    try {
      result = await apiFetch(`/api/products${query}`);
    } catch (err) {
      if (query && isAssignedBranchForbidden(err)) {
        result = await apiFetch("/api/products");
      } else {
        throw err;
      }
    }

    setProducts(result.products || []);
    setBranches(result.branches || []);
    setCategories(result.categories || []);
    const resolved =
      result.role === "owner" && result.branches?.length
        ? resolveSingleBranchId(result.branches, requested, result.branch_id)
        : result.branch_id || result.branches?.[0]?.id || "";
    setBranchId(resolved);
    setRole(result.role || "");
  }, [selectedBranchId]);

  const loadAllCategories = useCallback(async () => {
    try {
      const result = await apiFetch<{ categories: Category[] }>("/api/products/categories");
      setCategories(result.categories || []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load categories."
      );
    }
  }, []);

  async function addCategory(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const name = categoryName.trim();

    if (!name) {
      setError("Please enter a category name.");
      return;
    }

    try {
      setCategorySaving(true);
      setError("");
      setSuccess("");

      await apiFetch("/api/products/categories", {
        method: "POST",
        body: JSON.stringify({ category_name: name }),
      });

      setCategoryName("");
      await loadProducts(branchId);
      await loadAllCategories();

      setSuccess("Category added successfully.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to add category."
      );
    } finally {
      setCategorySaving(false);
    }
  }

  async function updateCategory(
    category: Category,
    updates: { category_name?: string; is_active?: boolean }
  ) {
    try {
      setCategorySaving(true);
      setError("");
      setSuccess("");

      await apiFetch(`/api/products/categories/${category.id}`, {
        method: "PATCH",
        body: JSON.stringify(updates),
      });

      await loadProducts(branchId);
      await loadAllCategories();

      setSuccess("Category updated successfully.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update category."
      );
    } finally {
      setCategorySaving(false);
    }
  }
  useEffect(() => {
    const timer = window.setTimeout(async () => {
      try {
        setLoading(true);
        setError("");
        await loadProducts();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error("Products loading error:", err);
        setError(message);
      } finally {
        setLoading(false);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadProducts]);

  useEffect(() => {
    if (activeTab !== "categories") return;
    const timer = window.setTimeout(() => {
      void loadAllCategories().catch((err) =>
        setError(err instanceof Error ? err.message : "Unable to load categories.")
      );
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeTab, loadAllCategories]);

  function updateField<K extends keyof typeof emptyForm>(field: K, value: (typeof emptyForm)[K]) {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  }

  function openAddForm() {
    setEditingId(null);
    setEditingPhotoUrl(null);
    setPhotoFile(null);
    setForm(emptyForm);
    setError("");
    setSuccess("");
    setShowForm(true);
  }

  function openEditForm(product: Product) {
    setEditingId(product.id);
    setEditingPhotoUrl(product.photo_url || null);
    setPhotoFile(null);

    setForm({
      product_code: product.product_code || "",
      product_name: product.product_name || "",
      barcode: product.barcode || "",
      brand: product.brand || "",
      model: product.model || "",
      compatible_models: product.compatible_models || "",
      category_id: product.category_id || "",
      selling_price: String(product.selling_price),
      gst_rate: String(product.gst_rate ?? 18),
      price_includes_gst: product.price_includes_gst !== false,
      low_stock_level: String(product.low_stock_level ?? 5),
    });

    setError("");
    setSuccess("");
    setShowForm(true);
  }

  async function saveProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!form.product_code.trim()) {
      setError("Product code is required.");
      return;
    }

    if (!form.product_name.trim()) {
      setError("Product name is required.");
      return;
    }

    if (
      form.selling_price.trim() === "" ||
      !Number.isFinite(Number(form.selling_price)) ||
      Number(form.selling_price) < 0
    ) {
      setError("Please enter a valid selling price.");
      return;
    }

    if (!branchId) {
      setError("Please select a branch.");
      return;
    }

    try {
      setSaving(true);
      setError("");
      setSuccess("");

      const payload = {
        ...form,
        product_code: form.product_code.trim(),
        product_name: form.product_name.trim(),
        barcode: form.barcode.trim() || null,
        brand: form.brand.trim() || null,
        model: form.model.trim() || null,
        compatible_models: form.compatible_models.trim() || null,
        category_id: form.category_id || null,
        selling_price: Number(form.selling_price),
        gst_rate: Number(form.gst_rate || 18),
        price_includes_gst: Boolean(form.price_includes_gst),
        low_stock_level: Math.max(0, Math.floor(Number(form.low_stock_level || 5))),
        branch_id: branchId,
      };

      const url = editingId
        ? `/api/products/${editingId}`
        : "/api/products";

      const saved = await apiFetch<{ product?: { id?: string } }>(url, {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      });

      const targetProductId = editingId || saved?.product?.id;
      if (photoFile && targetProductId) {
        const fd = new FormData();
        fd.append("photo", photoFile);
        await apiFetch(`/api/products/${targetProductId}/photo`, {
          method: "POST",
          body: fd,
        });
      }

      setShowForm(false);
      setEditingId(null);
      setEditingPhotoUrl(null);
      setPhotoFile(null);
      setForm(emptyForm);

      setSuccess(
        editingId
          ? "Product updated successfully."
          : "Product added successfully."
      );

      await loadProducts(branchId);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save product."
      );
    } finally {
      setSaving(false);
    }
  }

  async function toggleProduct(product: Product) {
    const action = product.is_active ? "deactivate" : "reactivate";

    if (
      !window.confirm(
        `Are you sure you want to ${action} "${product.product_name}"?`
      )
    ) {
      return;
    }

    try {
      setError("");
      setSuccess("");

      await apiFetch(`/api/products/${product.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          is_active: !product.is_active,
        }),
      });

      setSuccess(
        product.is_active
          ? "Product deactivated successfully."
          : "Product reactivated successfully."
      );

      await loadProducts(branchId);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update product status."
      );
    }
  }

  async function changeBranch(id: string) {
    try {
      setLoading(true);
      setError("");
      setSuccess("");
      setShowForm(false);
      setBranchId(id);
      onSelectBranchId?.(id);

      await loadProducts(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to change branch.");
    } finally {
      setLoading(false);
    }
  }

  async function applyBulkGst() {
    if (selectedIds.length === 0) return;
    try {
      setBulkBusy(true);
      setError("");
      setSuccess("");
      await apiFetch("/api/products/bulk-gst", {
        method: "POST",
        body: JSON.stringify({
          product_ids: selectedIds,
          gst_rate: Number(bulkGstRate),
          price_includes_gst: bulkIncludesGst,
        }),
      });
      const count = selectedIds.length;
      setSelectedIds([]);
      await loadProducts(branchId);
      setSuccess(`Updated GST settings for ${count} ${count === 1 ? "product" : "products"}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to bulk update GST settings.");
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleProductGstImport(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      setBulkBusy(true);
      setError("");
      setSuccess("");
      const rows = await parseProductGstUpload(file);
      if (rows.length === 0) {
        setError("No product rows found in the uploaded Excel file.");
        return;
      }
      await apiFetch("/api/products/bulk-gst", {
        method: "POST",
        body: JSON.stringify({ items: rows }),
      });
      await loadProducts(branchId);
      setSuccess(`Imported GST settings for ${rows.length} ${rows.length === 1 ? "product" : "products"}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to import product GST Excel.");
    } finally {
      setBulkBusy(false);
    }
  }

  const activeCount = useMemo(
    () => products.filter((p) => p.is_active).length,
    [products]
  );
  const inactiveCount = products.length - activeCount;

  const filteredProducts = useMemo(() => {
    const term = search.toLowerCase().trim();

    return products.filter((product) => {
      const matchesStatus =
        activeTab === "all" ||
        (activeTab === "active" && product.is_active) ||
        (activeTab === "inactive" && !product.is_active);

      const category = categories.find(
        (item) => item.id === product.category_id
      );

      const matchesCategory =
        !categoryFilter || product.category_id === categoryFilter;

      const matchesSearch = [
        product.product_code,
        product.product_name,
        product.barcode,
        product.brand,
        product.model,
        product.compatible_models,
        category?.category_name,
      ].some((value) => (value || "").toLowerCase().includes(term));

      return matchesStatus && matchesCategory && matchesSearch;
    });
  }, [products, search, categoryFilter, activeTab, categories]);

  if (loading) {
    return (
      <div className="products-page" style={{ display: "grid", gap: "16px" }}>
        <CardSkeleton />
        <TableSkeleton rows={6} />
      </div>
    );
  }

  return (
    <div className="products-page">
      <PageHeader
        icon={<Smartphone size={20} strokeWidth={2} />}
        title="Products & Inventory"
        subtitle="Manage your product catalogue and branch stock."
        secondaryActions={
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <StatusBadge variant="info">{role.toUpperCase()}</StatusBadge>
            <button
              type="button"
              className="module-secondary"
              onClick={() => setImportOpen(true)}
            >
              Import Excel
            </button>
            <button
              type="button"
              className="module-secondary"
              onClick={() => setLabelsOpen(true)}
              disabled={products.length === 0}
            >
              Print Labels
            </button>
            {role === "owner" && (
              <button
                type="button"
                className="module-secondary"
                disabled={generatingBarcodes}
                onClick={async () => {
                  try {
                    setGeneratingBarcodes(true);
                    setError("");
                    const res = await apiFetch<{ updated_count: number }>(
                      "/api/products/generate-barcodes",
                      { method: "POST" }
                    );
                    setSuccess(
                      `Generated internal barcodes for ${res.updated_count} ${
                        res.updated_count === 1 ? "product" : "products"
                      }.`
                    );
                    invalidateCache("products");
                    await loadProducts(branchId);
                  } catch (err) {
                    setError(
                      err instanceof Error ? err.message : "Unable to generate barcodes."
                    );
                  } finally {
                    setGeneratingBarcodes(false);
                  }
                }}
              >
                {generatingBarcodes ? "Generating..." : "Generate Missing Barcodes"}
              </button>
            )}
          </div>
        }
        primaryAction={
          <ShinyButton type="button" onClick={openAddForm}>
            + Add Product
          </ShinyButton>
        }
      />

      <Tabs<ProductTab>
        ariaLabel="Product catalogue sections"
        activeKey={activeTab}
        onChange={(tab) => {
          setActiveTab(tab);
          setPage(1);
          setError("");
          setSuccess("");
          if (tab === "categories") {
            loadAllCategories().catch((err) =>
              setError(err.message || "Unable to load categories.")
            );
          }
        }}
        items={[
          { key: "all", label: "All", count: products.length },
          { key: "active", label: "Active", count: activeCount },
          { key: "inactive", label: "Inactive", count: inactiveCount },
          { key: "categories", label: "Categories", count: categories.length },
        ]}
      />

      {error && <div className="product-error">{error}</div>}
      {success && <div className="product-success">{success}</div>}

      {activeTab !== "categories" && (
        <div className="product-toolbar">
          <label className="product-branch-field">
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

          <label className="product-search-field">
            Search Products
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Code, name, barcode, brand or model..."
            />
          </label>

          <label className="product-category-field">
            Category
            <select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Categories</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.category_name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
{activeTab === "categories" && (
  <div className="product-form-card">
    <div className="product-form-heading">
      <h2>Manage Categories</h2>
      <span>{categories.length} categories</span>
    </div>

    <form onSubmit={addCategory} className="category-add-form">
      <label>
        New Category Name
        <input
          value={categoryName}
          onChange={(e) => setCategoryName(e.target.value)}
          placeholder="Enter new category name"
          maxLength={100}
          required
        />
      </label>

      <button
        type="submit"
        className="product-save-btn"
        disabled={categorySaving}
      >
        {categorySaving ? "Saving..." : "+ Add Category"}
      </button>
    </form>

    {categories.length === 0 ? (
      <EmptyState
        icon={<Tag size={28} strokeWidth={1.8} />}
        message="No product categories yet. Add your first category above."
      />
    ) : (
    <div className="products-table-wrap">
      <table className="products-table mobile-stack-table">
        <thead>
          <tr>
            <th>Category Name</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>

        <tbody>
          {categories.map((category) => (
            <tr key={category.id}>
              <td data-label="Category">{category.category_name}</td>

              <td data-label="Status">
                <StatusBadge variant={category.is_active ? "success" : "danger"}>
                  {category.is_active ? "Active" : "Inactive"}
                </StatusBadge>
              </td>

              <td data-label="Actions">
                <div className="product-row-actions">
                  <button
                    type="button"
                    disabled={categorySaving}
                    onClick={() => {
                      const newName = window.prompt(
                        "Enter new category name:",
                        category.category_name
                      );

                      if (
                        newName !== null &&
                        newName.trim() &&
                        newName.trim() !== category.category_name
                      ) {
                        updateCategory(category, {
                          category_name: newName.trim(),
                        });
                      }
                    }}
                  >
                    Rename
                  </button>

                  <button
                    type="button"
                    disabled={categorySaving}
                    onClick={() => {
                      const action = category.is_active
                        ? "deactivate"
                        : "activate";

                      if (
                        window.confirm(
                          `Are you sure you want to ${action} "${category.category_name}"?`
                        )
                      ) {
                        updateCategory(category, {
                          is_active: !category.is_active,
                        });
                      }
                    }}
                  >
                    {category.is_active ? "Deactivate" : "Activate"}
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    )}
  </div>
)}
      {showForm && (
        <div className="product-form-card">
          <div className="product-form-heading">
            <h2>{editingId ? "Edit Product" : "Add New Product"}</h2>

            <button
              type="button"
              className="product-close-btn"
              onClick={() => {
                setShowForm(false);
                setEditingId(null);
                setForm(emptyForm);
                setError("");
              }}
            >
              Cancel
            </button>
          </div>

          <form onSubmit={saveProduct}>
            <div className="product-form-grid">
              <label>
                Product Code *
                <input
                  value={form.product_code}
                  onChange={(e) => updateField("product_code", e.target.value)}
                  placeholder="e.g. MT-00010"
                  required
                />
              </label>

              <label>
                Product Name *
                <input
                  value={form.product_name}
                  onChange={(e) => updateField("product_name", e.target.value)}
                  placeholder="Enter product name"
                  required
                />
              </label>

              <label>
                Barcode (Optional — auto-generated if empty)
                <input
                  value={form.barcode}
                  onChange={(e) => updateField("barcode", e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                    }
                  }}
                  placeholder="Scan or enter barcode"
                />
                {(() => {
                  const clean = form.barcode.trim().toLowerCase();
                  if (!clean) return null;
                  const dup = products.find(
                    (p) =>
                      p.id !== editingId &&
                      String(p.barcode || "").trim().toLowerCase() === clean
                  );
                  if (!dup) return null;
                  return (
                    <small style={{ color: "#b91c1c", fontWeight: 600 }}>
                      Warning: barcode already used by {dup.product_name} ({dup.product_code})
                    </small>
                  );
                })()}
              </label>

              <label>
                Brand
                <input
                  value={form.brand}
                  onChange={(e) => updateField("brand", e.target.value)}
                  placeholder="e.g. Samsung"
                />
              </label>

              <label>
                Phone Model
                <input
                  value={form.model}
                  onChange={(e) => updateField("model", e.target.value)}
                  placeholder="e.g. Galaxy A15"
                />
              </label>

              <label>
                Compatible Models (Optional)
                <input
                  value={form.compatible_models}
                  onChange={(e) => updateField("compatible_models", e.target.value)}
                  placeholder="e.g. iPhone 14, iPhone 15, iPhone 15 Pro"
                  maxLength={300}
                />
              </label>

              <label>
                Product Photo (JPEG/PNG/WebP, max 1 MB)
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    if (f && f.size > 1024 * 1024) {
                      setError("Product photo must be 1 MB or smaller.");
                      e.target.value = "";
                      setPhotoFile(null);
                      return;
                    }
                    setPhotoFile(f);
                  }}
                />
                {editingPhotoUrl && !photoFile && (
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "6px" }}>
                    <img
                      src={editingPhotoUrl}
                      alt="Current product"
                      style={{ width: "44px", height: "44px", borderRadius: "8px", objectFit: "cover" }}
                    />
                    <button
                      type="button"
                      className="module-secondary"
                      onClick={async () => {
                        if (!editingId) return;
                        await apiFetch(`/api/products/${editingId}/photo`, { method: "DELETE" });
                        setEditingPhotoUrl(null);
                        await loadProducts(branchId);
                      }}
                    >
                      Remove Photo
                    </button>
                  </div>
                )}
              </label>

              <label>
                Category
                <select
                  value={form.category_id}
                  onChange={(e) => updateField("category_id", e.target.value)}
                >
                  <option value="">Select category (Optional)</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.category_name}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Selling Price (₹) *
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.selling_price}
                  onChange={(e) =>
                    updateField("selling_price", e.target.value)
                  }
                  placeholder="0.00"
                  required
                />
              </label>

              <label>
                GST Rate (%)
                <select
                  value={form.gst_rate}
                  onChange={(e) => updateField("gst_rate", e.target.value)}
                >
                  <option value="0">0% (Exempt / Nil)</option>
                  <option value="5">5%</option>
                  <option value="12">12%</option>
                  <option value="18">18% (Standard)</option>
                  <option value="28">28%</option>
                </select>
              </label>

              <label className="invoice-setting-toggle" style={{ alignSelf: "end", paddingBottom: "8px" }}>
                <input
                  type="checkbox"
                  checked={form.price_includes_gst}
                  onChange={(e) => updateField("price_includes_gst", e.target.checked)}
                />
                Selling price already includes GST
              </label>

              <label>
                Low Stock Alert Level
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={form.low_stock_level}
                  onChange={(e) =>
                    updateField("low_stock_level", e.target.value)
                  }
                  placeholder="5"
                />
              </label>

              <div className="product-stock-note">
                <strong>Opening Stock: 0</strong>
                <small>
                  Stock will be added through Purchases to maintain purchase
                  history and stock records.
                </small>
              </div>
            </div>

            <div className="product-form-actions">
              <button
                type="submit"
                className="product-save-btn"
                disabled={saving}
              >
                {saving
                  ? "Saving..."
                  : editingId
                    ? "Update Product"
                    : "Save Product"}
              </button>
            </div>
          </form>
        </div>
      )}

      {activeTab !== "categories" && (
      <div className="products-table-card">
        <div className="products-table-heading">
          <h2>Product Catalogue</h2>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="module-secondary"
              disabled={products.length === 0 || bulkBusy}
              onClick={() =>
                downloadProductGstTemplate(
                  products.map((p) => ({
                    product_code: p.product_code,
                    barcode: p.barcode,
                    product_name: p.product_name,
                    selling_price: p.selling_price,
                    gst_rate: Number(p.gst_rate ?? 18),
                    price_includes_gst: p.price_includes_gst !== false,
                  }))
                )
              }
            >
              Export GST Excel
            </button>
            <label className="module-secondary" style={{ cursor: "pointer", display: "inline-flex", alignItems: "center" }}>
              Import GST Excel
              <input
                type="file"
                accept=".xlsx"
                disabled={bulkBusy}
                onChange={handleProductGstImport}
                style={{ display: "none" }}
              />
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "13px" }}>
              Show
              <select
                aria-label="Products per page"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value) as 10 | 25 | 50);
                  setPage(1);
                }}
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
            </label>
            <span>
              {filteredProducts.length} {filteredProducts.length === 1 ? "product" : "products"}
            </span>
          </div>
        </div>

        {selectedIds.length > 0 && (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "10px",
              padding: "10px 14px",
              marginBottom: "12px",
              borderRadius: "10px",
              background: "var(--brand-soft, #eff6ff)",
              border: "1px solid var(--border-color)",
            }}
          >
            <strong style={{ fontSize: "13px" }}>{selectedIds.length} selected</strong>
            <select
              aria-label="Bulk GST Rate"
              value={bulkGstRate}
              onChange={(e) => setBulkGstRate(e.target.value)}
            >
              <option value="0">0% GST</option>
              <option value="5">5% GST</option>
              <option value="12">12% GST</option>
              <option value="18">18% GST</option>
              <option value="28">28% GST</option>
            </select>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "13px" }}>
              <input
                type="checkbox"
                checked={bulkIncludesGst}
                onChange={(e) => setBulkIncludesGst(e.target.checked)}
              />
              Price includes GST
            </label>
            <button
              type="button"
              className="module-primary"
              disabled={bulkBusy}
              onClick={applyBulkGst}
            >
              {bulkBusy ? "Updating…" : "Apply GST to Selected"}
            </button>
            <button
              type="button"
              className="module-secondary"
              disabled={bulkBusy}
              onClick={() => setSelectedIds([])}
            >
              Clear
            </button>
          </div>
        )}

        {filteredProducts.length === 0 ? (
          <EmptyState
            icon={<Smartphone size={28} strokeWidth={1.8} />}
            message="No products match the selected tab or search filters."
            action={
              search || categoryFilter ? (
                <button
                  type="button"
                  className="product-add-btn"
                  onClick={() => {
                    setSearch("");
                    setCategoryFilter("");
                    setPage(1);
                  }}
                >
                  Clear Filters
                </button>
              ) : (
                <ShinyButton type="button" onClick={openAddForm}>
                  + Add Product
                </ShinyButton>
              )
            }
          />
        ) : (
        <div className="products-table-wrap">
          <table className="products-table mobile-stack-table">
            <thead>
              <tr>
                <th style={{ width: "36px" }}>
                  <input
                    type="checkbox"
                    aria-label="Select all visible products"
                    checked={
                      filteredProducts.length > 0 &&
                      filteredProducts
                        .slice(
                          (Math.min(page, Math.max(1, Math.ceil(filteredProducts.length / pageSize))) - 1) * pageSize,
                          Math.min(page, Math.max(1, Math.ceil(filteredProducts.length / pageSize))) * pageSize
                        )
                        .every((p) => selectedIds.includes(p.id))
                    }
                    onChange={(e) => {
                      const visible = filteredProducts
                        .slice(
                          (Math.min(page, Math.max(1, Math.ceil(filteredProducts.length / pageSize))) - 1) * pageSize,
                          Math.min(page, Math.max(1, Math.ceil(filteredProducts.length / pageSize))) * pageSize
                        )
                        .map((p) => p.id);
                      if (e.target.checked) {
                        setSelectedIds((prev) => Array.from(new Set([...prev, ...visible])));
                      } else {
                        setSelectedIds((prev) => prev.filter((id) => !visible.includes(id)));
                      }
                    }}
                  />
                </th>
                <th>Product Code</th>
                <th>Product Details</th>
                <th>Barcode</th>
                <th>Category</th>
                <th>Selling Price</th>
                <th>Stock</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>
              {filteredProducts
                  .slice(
                    (Math.min(page, Math.max(1, Math.ceil(filteredProducts.length / pageSize))) - 1) * pageSize,
                    Math.min(page, Math.max(1, Math.ceil(filteredProducts.length / pageSize))) * pageSize
                  )
                  .map((product) => {
                  const category = categories.find(
                    (item) => item.id === product.category_id
                  );

                  return (
                    <tr key={product.id}>
                      <td data-label="Select">
                        <input
                          type="checkbox"
                          aria-label={`Select ${product.product_name}`}
                          checked={selectedIds.includes(product.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedIds((prev) => [...prev, product.id]);
                            } else {
                              setSelectedIds((prev) => prev.filter((id) => id !== product.id));
                            }
                          }}
                        />
                      </td>
                      <td data-label="Code">{product.product_code}</td>

                      <td data-label="Product">
                        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                          {product.photo_url ? (
                            <img
                              src={product.photo_url}
                              alt={product.product_name}
                              style={{
                                width: "38px",
                                height: "38px",
                                borderRadius: "8px",
                                objectFit: "cover",
                                flexShrink: 0,
                              }}
                            />
                          ) : (
                            <div
                              style={{
                                width: "38px",
                                height: "38px",
                                borderRadius: "8px",
                                background: "var(--brand-soft)",
                                color: "var(--brand-primary)",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontSize: "16px",
                                flexShrink: 0,
                              }}
                            >
                              <Smartphone size={18} strokeWidth={1.8} />
                            </div>
                          )}
                          <div>
                            <strong>{product.product_name}</strong>
                            <small>
                              {[product.brand, product.model, product.compatible_models]
                                .filter(Boolean)
                                .join(" • ") || "—"}
                            </small>
                          </div>
                        </div>
                      </td>

                      <td data-label="Barcode">{product.barcode || "—"}</td>
                      <td data-label="Category">{category?.category_name || "—"}</td>
                      <td data-label="Price">
                        <div>₹{Number(product.selling_price || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
                        <small style={{ display: "inline-block", marginTop: "2px" }}>
                          <StatusBadge variant={product.price_includes_gst !== false ? "info" : "warning"}>
                            {Number(product.gst_rate ?? 18)}% {product.price_includes_gst !== false ? "Incl. GST" : "+GST"}
                          </StatusBadge>
                        </small>
                      </td>

                      <td data-label="Stock">
                        <strong>{product.stock}</strong>
                        {product.has_branch_stock === false ? (
                          <small className="product-low-stock" style={{ color: "var(--text-secondary)" }}>
                            Not stocked
                          </small>
                        ) : product.stock <= 0 ? (
                          <small className="product-low-stock" style={{ color: "#b91c1c" }}>
                            Out of stock
                          </small>
                        ) : product.stock <= product.low_stock_level ? (
                          <small className="product-low-stock">
                            Low stock
                          </small>
                        ) : null}
                      </td>

                      <td data-label="Status">
                        <StatusBadge variant={product.is_active ? "success" : "danger"}>
                          {product.is_active ? "Active" : "Inactive"}
                        </StatusBadge>
                      </td>

                      <td data-label="Actions">
                        <div className="product-row-actions">
                          <button
                            type="button"
                            onClick={() => openEditForm(product)}
                          >
                            Edit
                          </button>

                          <button
                            type="button"
                            className={
                              product.is_active
                                ? "product-deactivate-btn"
                                : "product-reactivate-btn"
                            }
                            onClick={() => toggleProduct(product)}
                          >
                            {product.is_active ? "Deactivate" : "Reactivate"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
        )}

        {filteredProducts.length > 0 && (() => {
          const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
          const safePage = Math.min(page, totalPages);
          return (
            <div className="pagination-bar">
              <span>
                Page {safePage} of {totalPages}
              </span>
              <div className="pagination-controls">
                <button
                  type="button"
                  className="module-secondary"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="module-secondary"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          );
        })()}
      </div>
      )}

      <ProductImportModal
        open={importOpen}
        branches={branches}
        categories={categories}
        onClose={() => setImportOpen(false)}
        onImported={(msg) => {
          setSuccess(msg);
          invalidateCache("products");
          invalidateCache("inventory");
          invalidateCache("dashboard");
          void loadProducts(branchId);
        }}
      />

      <PrintLabelsModal
        open={labelsOpen}
        products={products}
        categories={categories}
        shopName={shopName}
        onClose={() => setLabelsOpen(false)}
      />
    </div>
  );
}
