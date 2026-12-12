type CustomerLookupCardProps = {
  customerMobile: string;
  customerName: string;
  alternate: string;
  address: string;
  customerStatus: "empty" | "existing" | "new";
  customerLookupLoading: boolean;
  customerSaving: boolean;
  savingBill: boolean;
  onMobileChange: (value: string) => void;
  onNameChange: (value: string) => void;
  onAlternateChange: (value: string) => void;
  onAddressChange: (value: string) => void;
  onRegisterCustomer: () => void;
};

export function CustomerLookupCard({
  customerMobile,
  customerName,
  alternate,
  address,
  customerStatus,
  customerLookupLoading,
  customerSaving,
  savingBill,
  onMobileChange,
  onNameChange,
  onAlternateChange,
  onAddressChange,
  onRegisterCustomer,
}: CustomerLookupCardProps) {
  return (
    <div className="customer-field">
      <h3>Customer Details</h3>

      <label>Mobile Number *</label>
      <input
        type="tel"
        value={customerMobile}
        maxLength={10}
        disabled={customerSaving || savingBill}
        onChange={(e) => onMobileChange(e.target.value)}
        placeholder="Enter 10-digit mobile number"
      />

      {customerLookupLoading && <p>Searching customer...</p>}

      {customerStatus === "existing" && (
        <div className="selected-details">
          <p><strong>Existing Customer Found</strong></p>
          <p>Customer Name: {customerName}</p>
          <p>Mobile: {customerMobile}</p>
          {alternate && <p>Alternate Number: {alternate}</p>}
          {address && <p>Address: {address}</p>}
        </div>
      )}

      {customerStatus === "new" && (
        <div className="selected-details">
          <p><strong>New Customer Registration</strong></p>

          <label>Customer Name *</label>
          <input
            value={customerName}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder="Enter customer name"
          />

          <label>Alternate Number</label>
          <input
            value={alternate}
            maxLength={10}
            onChange={(e) =>
              onAlternateChange(e.target.value.replace(/\D/g, "").slice(0, 10))
            }
            placeholder="Alternate mobile number"
          />

          <label>Address</label>
          <textarea
            value={address}
            onChange={(e) => onAddressChange(e.target.value)}
            placeholder="Enter customer address"
          />

          <button
            className="add-button"
            onClick={onRegisterCustomer}
            disabled={customerSaving || customerLookupLoading || savingBill}
          >
            {customerSaving ? "Registering Customer..." : "Register Customer"}
          </button>
        </div>
      )}
    </div>
  );
}
