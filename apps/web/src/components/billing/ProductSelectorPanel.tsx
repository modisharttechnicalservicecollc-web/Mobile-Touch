import type { Branch, BranchStock, Product } from "./types";

type ProductSelectorPanelProps = {
  search: string;
  brand: string;
  model: string;
  category: string;
  brands: string[];
  models: string[];
  categories: string[];
  filteredProducts: Product[];
  selected: Product | null;
  quantity: string;
  productsLoading: boolean;
  savingBill: boolean;
  branches: Branch[];
  branchStock: BranchStock[];
  branchStockLoadError: string;
  selectedBranch: string;
  onSearchChange: (value: string) => void;
  onBrandChange: (value: string) => void;
  onModelChange: (value: string) => void;
  onCategoryChange: (value: string) => void;
  onSelectProduct: (product: Product) => void;
  onQuantityChange: (value: string) => void;
  onAddToBill: () => void;
};

export function ProductSelectorPanel({
  search,
  brand,
  model,
  category,
  brands,
  models,
  categories,
  filteredProducts,
  selected,
  quantity,
  productsLoading,
  savingBill,
  branches,
  branchStock,
  branchStockLoadError,
  selectedBranch,
  onSearchChange,
  onBrandChange,
  onModelChange,
  onCategoryChange,
  onSelectProduct,
  onQuantityChange,
  onAddToBill,
}: ProductSelectorPanelProps) {
  return (
    <section className="product-panel">
      <h2>Select Products</h2>

      <label>Product Code / Name / Barcode</label>
      <input
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
        placeholder="Search code, product name or scan barcode..."
      />

      <div className="selection-divider">OR SELECT PRODUCT</div>

      <div className="filter-grid">
        <div>
          <label>Brand</label>
          <select
            value={brand}
            onChange={(e) => {
              onBrandChange(e.target.value);
              onModelChange("");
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
          <label>Mobile Model</label>
          <select value={model} onChange={(e) => onModelChange(e.target.value)}>
            <option value="">All Models</option>
            {models.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
            {brand === "Universal" && <option>All Models</option>}
          </select>
        </div>

        <div>
          <label>Category</label>
          <select value={category} onChange={(e) => onCategoryChange(e.target.value)}>
            <option value="">All Categories</option>
            {categories.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="demo-results">
        <h3>
          {productsLoading
            ? "Loading Products..."
            : `Available Products (${filteredProducts.length})`}
        </h3>

        {productsLoading ? (
          <p>Please wait, loading products from database...</p>
        ) : filteredProducts.length === 0 ? (
          <p>No matching products found.</p>
        ) : (
          filteredProducts.map((product) => (
            <button
              className={`demo-product ${
                selected?.code === product.code ? "selected-product" : ""
              }`}
              key={product.id}
              disabled={savingBill}
              onClick={() => onSelectProduct(product)}
            >
              <span>
                <strong>{product.name}</strong>
                <small>
                  {product.brand} &#8226; {product.model} &#8226; {product.code}
                </small>

                <span
                  className="branch-availability"
                  style={{
                    display: "block",
                    marginTop: "8px",
                    textAlign: "left",
                  }}
                >
                  <strong style={{ display: "block", marginBottom: "4px" }}>
                    Branch-wise Stock:
                  </strong>

                  {branchStockLoadError ? (
                    <small style={{ color: "red", display: "block" }}>
                      Availability unavailable
                    </small>
                  ) : branches.length === 0 ? (
                    <small style={{ display: "block" }}>
                      Branch availability is not available.
                    </small>
                  ) : (
                    branches.map((branch) => {
                      const stockRow = branchStock.find(
                        (row) =>
                          row.branch_id === branch.id &&
                          row.product_id === product.id
                      );

                      return (
                        <small key={branch.id} style={{ display: "block" }}>
                          {branch.branch_code}: {stockRow?.quantity ?? 0}
                          {branch.id === selectedBranch ? " (Billing Branch)" : ""}
                        </small>
                      );
                    })
                  )}
                </span>
              </span>

              <span className="product-price">
                &#8377;{product.price}
                <small>Billing Stock: {product.stock}</small>
              </span>
            </button>
          ))
        )}
      </div>

      {selected && (
        <div className="selected-details">
          <h3>Selected Product</h3>
          <p>
            <strong>{selected.name}</strong>
          </p>
          <p>Product Code: {selected.code}</p>
          <p>Price: &#8377;{selected.price}</p>
          <p>
            <strong>Available Stock in Billing Branch:</strong> {selected.stock}
          </p>

          <div className="branch-availability">
            <p>
              <strong>Branch-wise Availability:</strong>
            </p>
            {branchStockLoadError ? (
              <p style={{ color: "red" }}>{branchStockLoadError}</p>
            ) : branches.length === 0 ? (
              <p>Branch availability is not available.</p>
            ) : (
              branches.map((branch) => {
                const stockRow = branchStock.find(
                  (row) =>
                    row.branch_id === branch.id && row.product_id === selected.id
                );

                return (
                  <p key={branch.id}>
                    {branch.branch_code} - {branch.branch_name}:{" "}
                    <strong>{stockRow?.quantity ?? 0} available</strong>
                  </p>
                );
              })
            )}
          </div>

          <label>Quantity</label>
          <input
            type="number"
            min="1"
            max={selected.stock}
            value={quantity}
            onChange={(e) => onQuantityChange(e.target.value)}
          />

          <button
            className="add-button"
            onClick={onAddToBill}
            disabled={
              quantity === "" ||
              !Number.isInteger(Number(quantity)) ||
              Number(quantity) < 1 ||
              Number(quantity) > selected.stock ||
              savingBill
            }
          >
            Add to Bill
          </button>
        </div>
      )}
    </section>
  );
}
