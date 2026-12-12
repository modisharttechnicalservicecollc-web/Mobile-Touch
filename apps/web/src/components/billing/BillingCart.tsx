import type { CartItem } from "./types";

type BillingCartProps = {
  cart: CartItem[];
  editingQuantities: Record<string, string>;
  onQuantityDraftChange: (productCode: string, value: string) => void;
  onUpdateCartQuantity: (productCode: string) => void;
  onUpdateWarranty: (productCode: string, warranty: boolean) => void;
  onUpdateSerialNumber: (productCode: string, index: number, value: string) => void;
  onRemoveFromBill: (productCode: string) => void;
};

export function BillingCart({
  cart,
  editingQuantities,
  onQuantityDraftChange,
  onUpdateCartQuantity,
  onUpdateWarranty,
  onUpdateSerialNumber,
  onRemoveFromBill,
}: BillingCartProps) {
  if (cart.length === 0) {
    return <p>No products added to bill yet.</p>;
  }

  return (
    <div className="cart-items">
      {cart.map((item) => (
        <div className="cart-item" key={item.product.code}>
          <h3>{item.product.name}</h3>
          <p>Code: {item.product.code}</p>
          <p>Price: &#8377;{item.product.price}</p>

          <label>Quantity</label>
          <input
            type="number"
            min="1"
            max={item.product.stock}
            value={editingQuantities[item.product.code] ?? String(item.quantity)}
            onChange={(e) => onQuantityDraftChange(item.product.code, e.target.value)}
          />

          <button
            className="add-button"
            onClick={() => onUpdateCartQuantity(item.product.code)}
          >
            Update Quantity
          </button>

          <p>
            Amount:{" "}
            {new Intl.NumberFormat("en-IN", {
              style: "currency",
              currency: "INR",
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            }).format(item.product.price * item.quantity)}
          </p>

          <div className="warranty-control">
            <label className="warranty-toggle">
              <input
                type="checkbox"
                checked={item.warranty}
                onChange={(e) => onUpdateWarranty(item.product.code, e.target.checked)}
              />
              <span>Warranty</span>
            </label>

            {item.warranty && (
              <div className="serial-field">
                {Array.from({ length: item.quantity }, (_, index) => (
                  <div key={index}>
                    <label>Serial Number {index + 1} *</label>
                    <input
                      value={item.serialNumbers?.[index] ?? ""}
                      onChange={(e) =>
                        onUpdateSerialNumber(item.product.code, index, e.target.value)
                      }
                      placeholder={`Enter serial number ${index + 1}`}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            className="remove-button"
            onClick={() => onRemoveFromBill(item.product.code)}
          >
            Remove Product
          </button>
        </div>
      ))}
    </div>
  );
}
