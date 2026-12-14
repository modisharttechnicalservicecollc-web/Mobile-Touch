import { useMemo, useState, type RefObject } from "react";
import type { OtherBranchAvailability, Product } from "./types";

type ProductSelectorPanelProps = {
  search: string;
  scanInputRef?: RefObject<HTMLInputElement | null>;
  scanFeedback?: { kind: "success" | "error"; message: string; notFoundBarcode?: string } | null;
  brand: string;
  model: string;
  category: string;
  brands: string[];
  models: string[];
  categories: string[];
  products: Product[];
  filteredProducts: Product[];
  quickAddProductIds?: string[];
  cartQuantities?: Record<string, number>;
  requestingTransferKey?: string;
  productsLoading: boolean;
  savingBill: boolean;
  onSearchChange: (value: string) => void;
  onScanSubmit?: (code: string) => void;
  onBrandChange: (value: string) => void;
  onModelChange: (value: string) => void;
  onCategoryChange: (value: string) => void;
  onQuickAddProduct: (product: Product) => void;
  onRequestTransfer?: (product: Product, fromBranch: OtherBranchAvailability) => void;
  onAddProductByBarcode?: (barcode: string) => void;
};

const moneyInr = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

function productGstChip(product: Product): string {
  const rate = Number(product.gst_rate ?? 18);
  return product.price_includes_gst !== false ? `${rate}% Incl.` : `${rate}% +GST`;
}

export function ProductSelectorPanel({
  search,
  scanInputRef,
  scanFeedback,
  brand,
  model,
  category,
  brands,
  models,
  categories,
  products,
  filteredProducts,
  quickAddProductIds = [],
  cartQuantities = {},
  requestingTransferKey = "",
  productsLoading,
  savingBill,
  onSearchChange,
  onScanSubmit,
  onBrandChange,
  onModelChange,
  onCategoryChange,
  onQuickAddProduct,
  onRequestTransfer,
  onAddProductByBarcode,
}: ProductSelectorPanelProps) {
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [browsePage, setBrowsePage] = useState(1);

  const searchMatches = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return [];
    return products
      .filter((p) =>
        [p.name, p.code, p.barcode, p.brand, p.model, p.compatible_models, p.category].some(
          (v) => (v || "").toLowerCase().includes(term)
        )
      )
      .slice(0, 10);
  }, [products, search]);

  const quickAddProducts = useMemo(() => {
    if (quickAddProductIds.length > 0) {
      const byId = new Map(products.map((p) => [p.id, p]));
      const ordered = quickAddProductIds
        .map((id) => byId.get(id))
        .filter((p): p is Product => Boolean(p));
      if (ordered.length > 0) return ordered.slice(0, 8);
    }
    return products.slice(0, 8);
  }, [products, quickAddProductIds]);

  const browsePageSize = 20;
  const browseTotalPages = Math.max(1, Math.ceil(filteredProducts.length / browsePageSize));
  const safeBrowsePage = Math.min(browsePage, browseTotalPages);
  const browsePageItems = filteredProducts.slice(
    (safeBrowsePage - 1) * browsePageSize,
    safeBrowsePage * browsePageSize
  );

  function addIfInStock(product: Product) {
    if (savingBill || product.stock <= 0) return;
    onQuickAddProduct(product);
    onSearchChange("");
    setHighlightIndex(0);
  }

  function renderOtherBranches(product: Product) {
    const wantedQty = Math.max(1, cartQuantities[product.id] || 0);
    const shortHere = product.stock <= 0 || product.stock < wantedQty;
    const otherBranches = (product.other_branches || []).filter((b) => b.quantity > 0);
    if (!shortHere || otherBranches.length === 0) return null;

    return (
      <div
        style={{
          marginTop: "6px",
          paddingTop: "6px",
          borderTop: "1px dashed var(--border-color, #e2e8f0)",
          fontSize: "11px",
          color: "var(--text-secondary)",
          display: "grid",
          gap: "5px",
        }}
      >
        <span>
          <strong style={{ color: "#b91c1c" }}>
            {product.stock <= 0 ? "Out of stock here" : `Only ${product.stock} here`}
          </strong>{" "}
          · Available at:{" "}
          {otherBranches.map((b) => `${b.branch_name} (${b.quantity})`).join(", ")}
        </span>
        {onRequestTransfer && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
            {otherBranches.map((b) => {
              const reqKey = `${product.id}:${b.branch_id}`;
              return (
                <button
                  key={b.branch_id}
                  type="button"
                  disabled={savingBill || requestingTransferKey === reqKey}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRequestTransfer(product, b);
                  }}
                  style={{
                    padding: "4px 8px",
                    fontSize: "11px",
                    fontWeight: 600,
                    borderRadius: "6px",
                    border: "1px solid var(--brand-primary, #2563eb)",
                    background: "var(--bg-surface, #ffffff)",
                    color: "var(--brand-primary, #2563eb)",
                    cursor: "pointer",
                  }}
                >
                  {requestingTransferKey === reqKey
                    ? "Requesting..."
                    : `Request from ${b.branch_code || b.branch_name}`}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <section className="product-panel">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap", marginBottom: "8px" }}>
        <h2 style={{ margin: 0 }}>Add Products</h2>
        <button
          type="button"
          className="module-secondary"
          disabled={productsLoading}
          onClick={() => {
            setBrowsePage(1);
            setBrowseOpen(true);
          }}
        >
          Browse all products ({products.length})
        </button>
      </div>

      <div style={{ position: "relative" }}>
        <label htmlFor="billing-barcode-search" style={{ fontWeight: 600, fontSize: "13px" }}>
          Search or Scan Barcode / Name / Code / Brand / Model
        </label>
        <input
          id="billing-barcode-search"
          ref={scanInputRef}
          autoFocus
          value={search}
          onChange={(e) => {
            onSearchChange(e.target.value);
            setHighlightIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && searchMatches.length > 0) {
              e.preventDefault();
              setHighlightIndex((prev) => Math.min(searchMatches.length - 1, prev + 1));
              return;
            }
            if (e.key === "ArrowUp" && searchMatches.length > 0) {
              e.preventDefault();
              setHighlightIndex((prev) => Math.max(0, prev - 1));
              return;
            }
            if (e.key === "Enter" && search.trim()) {
              e.preventDefault();
              const exactBarcodeOrCode = products.find(
                (p) =>
                  (p.barcode && p.barcode.toLowerCase() === search.trim().toLowerCase()) ||
                  p.code.toLowerCase() === search.trim().toLowerCase()
              );
              if (exactBarcodeOrCode && onScanSubmit) {
                onScanSubmit(search);
                return;
              }
              const highlighted = searchMatches[highlightIndex] || searchMatches[0];
              if (highlighted && highlighted.stock > 0) {
                addIfInStock(highlighted);
              } else if (onScanSubmit) {
                onScanSubmit(search);
              }
            }
          }}
          placeholder="Scan barcode + Enter, or type product name, code, brand, model..."
          style={{
            fontSize: "15px",
            padding: "12px 14px",
            minHeight: "46px",
            ...(scanFeedback
              ? {
                  borderColor: scanFeedback.kind === "success" ? "#16a34a" : "#dc2626",
                  boxShadow:
                    scanFeedback.kind === "success"
                      ? "0 0 0 3px rgba(22, 163, 74, 0.25)"
                      : "0 0 0 3px rgba(220, 38, 38, 0.25)",
                }
              : undefined),
          }}
        />

        {search.trim().length > 0 && (
          <div
            role="listbox"
            aria-label="Matching products"
            style={{
              marginTop: "6px",
              border: "1px solid var(--border-color, #cbd5e1)",
              borderRadius: "10px",
              background: "var(--bg-card, #ffffff)",
              boxShadow: "0 10px 25px rgba(15, 23, 42, 0.12)",
              maxHeight: "340px",
              overflowY: "auto",
            }}
          >
            {searchMatches.length === 0 ? (
              <div style={{ padding: "12px 14px", fontSize: "13px", color: "var(--text-secondary)" }}>
                No matching products found.
              </div>
            ) : (
              searchMatches.map((product, idx) => {
                const outOfStock = product.stock <= 0;
                const isHighlighted = idx === highlightIndex;
                return (
                  <div
                    key={product.id}
                    style={{
                      borderTop: idx > 0 ? "1px solid var(--border-color, #e2e8f0)" : "none",
                      background: outOfStock
                        ? "var(--bg-muted, #f8fafc)"
                        : isHighlighted
                          ? "var(--brand-soft, #eff6ff)"
                          : "transparent",
                      padding: "10px 12px",
                    }}
                  >
                    <button
                      type="button"
                      role="option"
                      aria-selected={isHighlighted}
                      disabled={outOfStock || savingBill}
                      onMouseEnter={() => setHighlightIndex(idx)}
                      onClick={() => addIfInStock(product)}
                      style={{
                        width: "100%",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "10px",
                        padding: 0,
                        border: "none",
                        background: "transparent",
                        color: outOfStock ? "var(--text-secondary, #94a3b8)" : "var(--text-primary)",
                        opacity: outOfStock ? 0.72 : 1,
                        cursor: outOfStock ? "not-allowed" : "pointer",
                        textAlign: "left",
                      }}
                    >
                      <span style={{ minWidth: 0, flex: 1 }}>
                        <strong style={{ display: "block", fontSize: "14px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {product.name}
                        </strong>
                        <small style={{ display: "block", fontSize: "12px", color: "var(--text-secondary)" }}>
                          {product.code}
                          {product.brand ? ` · ${product.brand}` : ""}
                          {product.model ? ` ${product.model}` : ""}
                          {" · "}
                          <span style={{ fontWeight: 600 }}>
                            {outOfStock ? "Out of stock here" : `Stock: ${product.stock}`}
                          </span>
                        </small>
                      </span>
                      <span style={{ textAlign: "right", flexShrink: 0 }}>
                        <strong style={{ display: "block", fontSize: "14px" }}>{moneyInr(product.price)}</strong>
                        <small
                          style={{
                            display: "inline-block",
                            fontSize: "11px",
                            padding: "1px 6px",
                            borderRadius: "999px",
                            background: "var(--bg-muted, #f1f5f9)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          {productGstChip(product)}
                        </small>
                      </span>
                    </button>
                    {renderOtherBranches(product)}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {scanFeedback && (
        <div
          role="status"
          style={{
            marginTop: "8px",
            padding: "8px 12px",
            borderRadius: "8px",
            fontSize: "13px",
            fontWeight: 600,
            background: scanFeedback.kind === "success" ? "#dcfce7" : "#fee2e2",
            color: scanFeedback.kind === "success" ? "#166534" : "#991b1b",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            flexWrap: "wrap",
          }}
        >
          <span>{scanFeedback.message}</span>
          {scanFeedback.kind === "error" &&
            scanFeedback.notFoundBarcode &&
            onAddProductByBarcode && (
              <button
                type="button"
                className="module-primary"
                style={{ padding: "5px 10px", fontSize: "12px" }}
                onClick={() => onAddProductByBarcode(scanFeedback.notFoundBarcode!)}
              >
                Add product?
              </button>
            )}
        </div>
      )}

      <div style={{ marginTop: "16px" }}>
        <h3 style={{ margin: "0 0 10px", fontSize: "14px" }}>Quick add</h3>
        {productsLoading ? (
          <p style={{ fontSize: "13px", color: "var(--text-secondary)" }}>Loading products…</p>
        ) : quickAddProducts.length === 0 ? (
          <p style={{ fontSize: "13px", color: "var(--text-secondary)" }}>No active products available.</p>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
              gap: "10px",
            }}
          >
            {quickAddProducts.map((product) => {
              const outOfStock = product.stock <= 0;
              return (
                <div
                  key={product.id}
                  style={{
                    padding: "10px",
                    borderRadius: "10px",
                    border: "1px solid var(--border-color, #e2e8f0)",
                    background: outOfStock ? "var(--bg-muted, #f8fafc)" : "var(--bg-card, #ffffff)",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    gap: "6px",
                    minHeight: "86px",
                  }}
                >
                  <button
                    type="button"
                    disabled={outOfStock || savingBill}
                    onClick={() => addIfInStock(product)}
                    style={{
                      padding: 0,
                      border: "none",
                      background: "transparent",
                      opacity: outOfStock ? 0.65 : 1,
                      cursor: outOfStock ? "not-allowed" : "pointer",
                      textAlign: "left",
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      justifyContent: "space-between",
                      width: "100%",
                    }}
                  >
                    <div>
                      <strong style={{ display: "block", fontSize: "13px", lineHeight: 1.3, color: "var(--text-primary)" }}>
                        {product.name}
                      </strong>
                      <small style={{ fontSize: "11px", color: "var(--text-secondary)" }}>{product.code}</small>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px", width: "100%" }}>
                      <strong style={{ fontSize: "13px", color: "var(--brand-primary, #2563eb)" }}>
                        {moneyInr(product.price)}
                      </strong>
                      <small style={{ fontSize: "11px", color: outOfStock ? "#b91c1c" : "var(--text-secondary)" }}>
                        {outOfStock ? "Out of stock here" : `${product.stock} left`}
                      </small>
                    </div>
                  </button>
                  {renderOtherBranches(product)}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {browseOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Browse all products"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.55)",
            zIndex: 80,
            display: "flex",
            justifyContent: "flex-end",
          }}
          onClick={() => setBrowseOpen(false)}
        >
          <div
            style={{
              width: "min(560px, 100vw)",
              height: "100%",
              background: "var(--bg-card, #ffffff)",
              color: "var(--text-primary)",
              padding: "18px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
              overflowY: "auto",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
              <h3 style={{ margin: 0 }}>Browse All Products ({filteredProducts.length})</h3>
              <button
                type="button"
                className="module-secondary"
                onClick={() => setBrowseOpen(false)}
              >
                Close
              </button>
            </div>

            <div className="filter-grid">
              <div>
                <label>Brand</label>
                <select
                  value={brand}
                  onChange={(e) => {
                    onBrandChange(e.target.value);
                    onModelChange("");
                    setBrowsePage(1);
                  }}
                >
                  <option value="">All Brands</option>
                  {brands.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label>Model</label>
                <select
                  value={model}
                  onChange={(e) => {
                    onModelChange(e.target.value);
                    setBrowsePage(1);
                  }}
                >
                  <option value="">All Models</option>
                  {models.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label>Category</label>
                <select
                  value={category}
                  onChange={(e) => {
                    onCategoryChange(e.target.value);
                    setBrowsePage(1);
                  }}
                >
                  <option value="">All Categories</option>
                  {categories.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ flex: 1, overflowY: "auto", display: "grid", gap: "8px", alignContent: "start" }}>
              {browsePageItems.length === 0 ? (
                <p style={{ color: "var(--text-secondary)", fontSize: "13px" }}>
                  No products match these filters.
                </p>
              ) : (
                browsePageItems.map((product) => {
                  const outOfStock = product.stock <= 0;
                  return (
                    <div
                      key={product.id}
                      style={{
                        padding: "10px 12px",
                        borderRadius: "8px",
                        border: "1px solid var(--border-color, #e2e8f0)",
                        background: outOfStock ? "var(--bg-muted, #f8fafc)" : "var(--bg-card, #ffffff)",
                      }}
                    >
                      <button
                        type="button"
                        disabled={outOfStock || savingBill}
                        onClick={() => {
                          addIfInStock(product);
                          setBrowseOpen(false);
                        }}
                        style={{
                          width: "100%",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "10px",
                          padding: 0,
                          border: "none",
                          background: "transparent",
                          opacity: outOfStock ? 0.65 : 1,
                          cursor: outOfStock ? "not-allowed" : "pointer",
                          textAlign: "left",
                        }}
                      >
                        <span style={{ minWidth: 0 }}>
                          <strong style={{ display: "block", fontSize: "14px" }}>{product.name}</strong>
                          <small style={{ color: "var(--text-secondary)", fontSize: "12px" }}>
                            {product.code}
                            {product.brand ? ` · ${product.brand}` : ""}
                            {product.category ? ` · ${product.category}` : ""}
                          </small>
                        </span>
                        <span style={{ textAlign: "right", flexShrink: 0 }}>
                          <strong style={{ display: "block" }}>{moneyInr(product.price)}</strong>
                          <small style={{ color: outOfStock ? "#b91c1c" : "var(--text-secondary)", fontSize: "12px" }}>
                            {outOfStock ? "Out of stock here" : `Stock: ${product.stock}`} · {productGstChip(product)}
                          </small>
                        </span>
                      </button>
                      {renderOtherBranches(product)}
                    </div>
                  );
                })
              )}
            </div>

            {browseTotalPages > 1 && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: "8px", borderTop: "1px solid var(--border-color)" }}>
                <button
                  type="button"
                  className="module-secondary"
                  disabled={safeBrowsePage <= 1}
                  onClick={() => setBrowsePage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <span style={{ fontSize: "13px" }}>
                  Page {safeBrowsePage} of {browseTotalPages}
                </span>
                <button
                  type="button"
                  className="module-secondary"
                  disabled={safeBrowsePage >= browseTotalPages}
                  onClick={() => setBrowsePage((p) => Math.min(browseTotalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
