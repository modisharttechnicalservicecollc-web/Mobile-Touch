
import { useCallback, useEffect, useState } from "react";
import type { FormEvent, CSSProperties } from "react";
import { apiFetch } from "./lib/api";

type Customer = {
  id: string;
  mobile: string;
  customer_name: string;
  alternate_mobile: string | null;
  address: string | null;
  created_at: string | null;
  is_active: boolean;
};

type CustomerForm = {
  customer_name: string;
  mobile: string;
  alternate_mobile: string;
  address: string;
};

const emptyForm: CustomerForm = {
  customer_name: "",
  mobile: "",
  alternate_mobile: "",
  address: "",
};

function Customers() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [editingCustomer, setEditingCustomer] =
    useState<Customer | null>(null);
  const [form, setForm] = useState<CustomerForm>(emptyForm);

  const loadCustomers = useCallback(async () => {
    try {
      await Promise.resolve();
      setLoading(true);
      setError("");

      const params = new URLSearchParams();

      if (search.trim()) {
        params.set("search", search.trim());
      }

      if (includeInactive) {
        params.set("include_inactive", "true");
      }

      const result = await apiFetch<{ customers: Customer[] }>(
        `/api/customers?${params.toString()}`
      );

      setCustomers(result.customers || []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load customers."
      );
    } finally {
      setLoading(false);
    }
  }, [search, includeInactive]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadCustomers();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadCustomers]);

  function openAddForm() {
    setEditingCustomer(null);
    setForm(emptyForm);
    setMessage("");
    setError("");
    setShowForm(true);
  }

  function openEditForm(customer: Customer) {
    setEditingCustomer(customer);

    setForm({
      customer_name: customer.customer_name,
      mobile: customer.mobile,
      alternate_mobile: customer.alternate_mobile || "",
      address: customer.address || "",
    });

    setMessage("");
    setError("");
    setShowForm(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const mobile = form.mobile.replace(/\D/g, "");
    const alternate = form.alternate_mobile.replace(/\D/g, "");

    if (mobile.length !== 10) {
      setError("Mobile number must contain exactly 10 digits.");
      return;
    }

    if (alternate && alternate.length !== 10) {
      setError("Alternate mobile must contain exactly 10 digits.");
      return;
    }

    if (!form.customer_name.trim()) {
      setError("Customer name is required.");
      return;
    }

    try {
      setSaving(true);
      setError("");
      setMessage("");

      const payload = {
        customer_name: form.customer_name.trim(),
        mobile,
        alternate_mobile: alternate,
        address: form.address.trim(),
      };

      const url = editingCustomer
        ? `/api/customers/${editingCustomer.id}`
        : "/api/customers";

      await apiFetch(url, {
        method: editingCustomer ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      });

      setShowForm(false);
      setForm(emptyForm);
      setEditingCustomer(null);

      setMessage(
        editingCustomer
          ? "Customer details updated successfully."
          : "Customer registered successfully."
      );

      await loadCustomers();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to save customer."
      );
    } finally {
      setSaving(false);
    }
  }

  async function toggleCustomer(customer: Customer) {
    const action = customer.is_active ? "deactivate" : "activate";

    const confirmed = window.confirm(
      `Are you sure you want to ${action} ${customer.customer_name}?`
    );

    if (!confirmed) return;

    try {
      setError("");
      setMessage("");

      await apiFetch(`/api/customers/${customer.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          is_active: !customer.is_active,
        }),
      });

      setMessage(
        customer.is_active
          ? "Customer deactivated successfully."
          : "Customer activated successfully."
      );

      await loadCustomers();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to update customer."
      );
    }
  }

  const activeCount = customers.filter(
    (customer) => customer.is_active
  ).length;

  const inactiveCount = customers.length - activeCount;

  const inputStyle: CSSProperties = {
    width: "100%",
    padding: "11px 12px",
    border: "1px solid #cbd5e1",
    borderRadius: "7px",
    fontSize: "14px",
    color: "#172033",
    background: "#ffffff",
    boxSizing: "border-box",
    outline: "none",
  };

  const labelStyle: CSSProperties = {
    display: "block",
    marginBottom: "7px",
    color: "#334155",
    fontSize: "13px",
    fontWeight: 600,
  };

  const buttonStyle: CSSProperties = {
    border: "none",
    borderRadius: "7px",
    padding: "10px 16px",
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
  };

  return (
    <div style={{ color: "#172033" }}>
      {/* Page heading */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "14px",
          marginBottom: "22px",
        }}
      >
        <div>
          <h1
            style={{
              fontSize: "25px",
              fontWeight: 700,
              margin: 0,
              color: "#172033",
            }}
          >
            Customers
          </h1>

          <p
            style={{
              color: "#526277",
              marginTop: "12px",
              fontSize: "14px",
            }}
          >
            Manage customer information and contact details.
          </p>
        </div>

        <button
          type="button"
          onClick={openAddForm}
          style={{
            ...buttonStyle,
            background: "#2563eb",
            color: "#ffffff",
            padding: "12px 18px",
          }}
        >
          + Add Customer
        </button>
      </div>

      {message && (
        <div
          style={{
            padding: "12px 14px",
            marginBottom: "16px",
            background: "#dcfce7",
            color: "#166534",
            borderRadius: "8px",
            fontSize: "13px",
          }}
        >
          {message}
        </div>
      )}

      {error && (
        <div
          style={{
            padding: "12px 14px",
            marginBottom: "16px",
            background: "#fee2e2",
            color: "#991b1b",
            borderRadius: "8px",
            fontSize: "13px",
          }}
        >
          {error}
        </div>
      )}

      {/* Summary cards */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
          gap: "15px",
          marginBottom: "20px",
        }}
      >
        {[
          {
            title: "Customers Shown",
            value: customers.length,
            note: "Based on current filter",
          },
          {
            title: "Active Customers",
            value: activeCount,
            note: "Available for billing",
          },
          {
            title: "Inactive Customers",
            value: inactiveCount,
            note: "Archived records",
          },
        ].map((item) => (
          <div
            key={item.title}
            style={{
              background: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: "11px",
              padding: "18px",
              boxShadow: "0 2px 7px rgba(15,23,42,0.04)",
            }}
          >
            <p
              style={{
                color: "#526277",
                fontSize: "13px",
                margin: 0,
                fontWeight: 600,
              }}
            >
              {item.title}
            </p>

            <h2
              style={{
                color: "#172033",
                fontSize: "25px",
                margin: "10px 0 5px",
                fontWeight: 700,
              }}
            >
              {item.value}
            </h2>

            <small style={{ color: "#64748b" }}>
              {item.note}
            </small>
          </div>
        ))}
      </div>

      {/* Search and filters */}
      <div
        style={{
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "11px",
          padding: "17px",
          marginBottom: "18px",
          display: "flex",
          alignItems: "center",
          gap: "15px",
          flexWrap: "wrap",
        }}
      >
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search customer name or mobile number..."
          style={{
            ...inputStyle,
            flex: "1 1 280px",
          }}
        />

        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            color: "#334155",
            fontSize: "13px",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={includeInactive}
            onChange={(event) =>
              setIncludeInactive(event.target.checked)
            }
          />
          Show inactive customers
        </label>

        <button
          type="button"
          onClick={loadCustomers}
          disabled={loading}
          style={{
            ...buttonStyle,
            background: "#e2e8f0",
            color: "#334155",
          }}
        >
          {loading ? "Loading..." : "Refresh"}
        </button>
      </div>

      {/* Customer table */}
      <div
        style={{
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "11px",
          overflow: "hidden",
          boxShadow: "0 2px 7px rgba(15,23,42,0.04)",
        }}
      >
        <div
          style={{
            padding: "17px 18px",
            borderBottom: "1px solid #e2e8f0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "10px",
          }}
        >
          <h2
            style={{
              margin: 0,
              fontSize: "17px",
              color: "#172033",
            }}
          >
            Customer Records
          </h2>

          <span style={{ color: "#64748b", fontSize: "12px" }}>
            {customers.length} records
          </span>
        </div>

        {loading ? (
          <p style={{ padding: "25px", color: "#526277" }}>
            Loading customers...
          </p>
        ) : customers.length === 0 ? (
          <p style={{ padding: "25px", color: "#526277" }}>
            No customer records found.
          </p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                minWidth: "850px",
              }}
            >
              <thead>
                <tr style={{ background: "#f1f5f9" }}>
                  {[
                    "Customer Name",
                    "Mobile",
                    "Alternate Mobile",
                    "Address",
                    "Created Date",
                    "Status",
                    "Actions",
                  ].map((heading) => (
                    <th
                      key={heading}
                      style={{
                        textAlign: "left",
                        padding: "13px 14px",
                        fontSize: "12px",
                        color: "#334155",
                        fontWeight: 700,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {customers.map((customer) => (
                  <tr
                    key={customer.id}
                    style={{
                      borderTop: "1px solid #e2e8f0",
                    }}
                  >
                    <td style={{ padding: "14px", fontSize: "13px" }}>
                      <strong>{customer.customer_name}</strong>
                    </td>

                    <td style={{ padding: "14px", fontSize: "13px" }}>
                      {customer.mobile}
                    </td>

                    <td style={{ padding: "14px", fontSize: "13px" }}>
                      {customer.alternate_mobile || "—"}
                    </td>

                    <td
                      style={{
                        padding: "14px",
                        fontSize: "13px",
                        maxWidth: "190px",
                        color: "#526277",
                      }}
                    >
                      {customer.address || "—"}
                    </td>

                    <td
                      style={{
                        padding: "14px",
                        fontSize: "13px",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {customer.created_at
                        ? new Date(customer.created_at).toLocaleDateString("en-IN")
                        : "—"}
                    </td>

                    <td style={{ padding: "14px" }}>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "5px 9px",
                          borderRadius: "20px",
                          fontSize: "11px",
                          fontWeight: 700,
                          background: customer.is_active
                            ? "#dcfce7"
                            : "#fee2e2",
                          color: customer.is_active
                            ? "#166534"
                            : "#991b1b",
                        }}
                      >
                        {customer.is_active ? "Active" : "Inactive"}
                      </span>
                    </td>

                    <td style={{ padding: "14px" }}>
                      <div
                        style={{
                          display: "flex",
                          gap: "7px",
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => openEditForm(customer)}
                          style={{
                            ...buttonStyle,
                            background: "#dbeafe",
                            color: "#1d4ed8",
                            padding: "7px 10px",
                          }}
                        >
                          Edit
                        </button>

                        <button
                          type="button"
                          onClick={() => toggleCustomer(customer)}
                          style={{
                            ...buttonStyle,
                            background: customer.is_active
                              ? "#fee2e2"
                              : "#dcfce7",
                            color: customer.is_active
                              ? "#991b1b"
                              : "#166534",
                            padding: "7px 10px",
                          }}
                        >
                          {customer.is_active ? "Deactivate" : "Activate"}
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

      {/* Add/Edit form */}
      {showForm && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15,23,42,0.55)",
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            padding: "16px",
            zIndex: 1000,
            overflowY: "auto",
          }}
        >
          <form
            onSubmit={handleSubmit}
            style={{
              background: "#ffffff",
              width: "100%",
              maxWidth: "510px",
              borderRadius: "12px",
              padding: "23px",
              boxShadow: "0 15px 45px rgba(15,23,42,0.2)",
              margin: "auto",
            }}
          >
            <h2
              style={{
                margin: "0 0 20px",
                color: "#172033",
                fontSize: "20px",
              }}
            >
              {editingCustomer ? "Edit Customer" : "Add New Customer"}
            </h2>

            <div style={{ marginBottom: "15px" }}>
              <label style={labelStyle}>
                Customer Name *
              </label>
              <input
                required
                maxLength={150}
                value={form.customer_name}
                onChange={(event) =>
                  setForm({
                    ...form,
                    customer_name: event.target.value,
                  })
                }
                placeholder="Enter customer name"
                style={inputStyle}
              />
            </div>

            <div style={{ marginBottom: "15px" }}>
              <label style={labelStyle}>
                Mobile Number *
              </label>
              <input
                required
                type="tel"
                maxLength={10}
                value={form.mobile}
                onChange={(event) =>
                  setForm({
                    ...form,
                    mobile: event.target.value.replace(/\D/g, "").slice(0, 10),
                  })
                }
                placeholder="10-digit mobile number"
                style={inputStyle}
              />
            </div>

            <div style={{ marginBottom: "15px" }}>
              <label style={labelStyle}>
                Alternate Mobile
              </label>
              <input
                type="tel"
                maxLength={10}
                value={form.alternate_mobile}
                onChange={(event) =>
                  setForm({
                    ...form,
                    alternate_mobile: event.target.value
                      .replace(/\D/g, "")
                      .slice(0, 10),
                  })
                }
                placeholder="Optional alternate number"
                style={inputStyle}
              />
            </div>

            <div style={{ marginBottom: "20px" }}>
              <label style={labelStyle}>
                Address
              </label>
              <textarea
                rows={3}
                maxLength={1000}
                value={form.address}
                onChange={(event) =>
                  setForm({
                    ...form,
                    address: event.target.value,
                  })
                }
                placeholder="Enter customer address"
                style={{
                  ...inputStyle,
                  resize: "vertical",
                }}
              />
            </div>

            {error && (
              <p
                style={{
                  color: "#b91c1c",
                  fontSize: "13px",
                  marginBottom: "15px",
                }}
              >
                {error}
              </p>
            )}

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: "10px",
              }}
            >
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowForm(false)}
                style={{
                  ...buttonStyle,
                  background: "#e2e8f0",
                  color: "#334155",
                }}
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={saving}
                style={{
                  ...buttonStyle,
                  background: "#2563eb",
                  color: "#ffffff",
                  opacity: saving ? 0.7 : 1,
                }}
              >
                {saving
                  ? "Saving..."
                  : editingCustomer
                    ? "Update Customer"
                    : "Save Customer"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default Customers;
