import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "./lib/api";
import { invalidateCache } from "./lib/clientCache";
import { TableSkeleton } from "./components/ui/Skeleton";
import "./Suppliers.css";

type Supplier = {
  id: string;
  supplier_name: string;
  contact_person: string | null;
  phone: string | null;
  alternate_phone: string | null;
  address: string | null;
  gst_number: string | null;
  is_active: boolean;
};

const emptyForm = {
  supplier_name: "",
  contact_person: "",
  phone: "",
  alternate_phone: "",
  address: "",
  gst_number: "",
};

export default function Suppliers() {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadSuppliers = useCallback(async () => {
    try {
      await Promise.resolve();
      setLoading(true);
      setError("");

      const result = await apiFetch<{ suppliers: Supplier[] }>("/api/suppliers");
      setSuppliers(result.suppliers || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load suppliers.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSuppliers();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadSuppliers]);

  function openAddForm() {
    setEditingId(null);
    setForm(emptyForm);
    setError("");
    setSuccess("");
    setShowForm(true);
  }

  function openEditForm(supplier: Supplier) {
    setEditingId(supplier.id);

    setForm({
      supplier_name: supplier.supplier_name || "",
      contact_person: supplier.contact_person || "",
      phone: supplier.phone || "",
      alternate_phone: supplier.alternate_phone || "",
      address: supplier.address || "",
      gst_number: supplier.gst_number || "",
    });

    setError("");
    setSuccess("");
    setShowForm(true);
  }

  function updateField(field: keyof typeof emptyForm, value: string) {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  }

  async function saveSupplier(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (form.supplier_name.trim().length < 2) {
      setError("Supplier name must contain at least 2 characters.");
      return;
    }

    try {
      setSaving(true);
      setError("");
      setSuccess("");

      const url = editingId
        ? `/api/suppliers/${editingId}`
        : "/api/suppliers";

      await apiFetch(url, {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify(form),
      });

      setShowForm(false);
      setForm(emptyForm);
      setEditingId(null);

      setSuccess(
        editingId
          ? "Supplier updated successfully."
          : "Supplier added successfully."
      );

      await loadSuppliers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save supplier.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleSupplier(supplier: Supplier) {
    const action = supplier.is_active ? "deactivate" : "reactivate";

    if (!window.confirm(`Are you sure you want to ${action} this supplier?`)) {
      return;
    }

    try {
      setError("");
      setSuccess("");

      await apiFetch(`/api/suppliers/${supplier.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          is_active: !supplier.is_active,
        }),
      });

      setSuccess(
        supplier.is_active
          ? "Supplier deactivated successfully."
          : "Supplier reactivated successfully."
      );

      await loadSuppliers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update status.");
    }
  }

  const filteredSuppliers = suppliers.filter((supplier) => {
    const matchesStatus = showInactive
      ? true
      : supplier.is_active;

    const term = search.toLowerCase();

    const matchesSearch = [
      supplier.supplier_name,
      supplier.contact_person,
      supplier.phone,
      supplier.gst_number,
    ].some((value) => (value || "").toLowerCase().includes(term));

    return matchesStatus && matchesSearch;
  });

  return (
    <div className="suppliers-page">
      <div className="suppliers-header">
        <div>
          <h1>Suppliers</h1>
          <p>Manage your shop suppliers and contact details.</p>
        </div>

        <button className="supplier-add-btn" onClick={openAddForm}>
          + Add Supplier
        </button>
      </div>

      {error && <div className="supplier-error">{error}</div>}
      {success && <div className="supplier-success">{success}</div>}

      {showForm && (
        <div className="supplier-form-card">
          <div className="supplier-form-heading">
            <h2>{editingId ? "Edit Supplier" : "Add New Supplier"}</h2>
            <button
              type="button"
              className="supplier-close-btn"
              onClick={() => {
                setShowForm(false);
                setForm(emptyForm);
                setEditingId(null);
                setError("");
              }}
            >
              Cancel
            </button>
          </div>

          <form onSubmit={saveSupplier}>
            <div className="supplier-form-grid">
              <div className="supplier-field">
                <label>Supplier Name *</label>
                <input
                  value={form.supplier_name}
                  onChange={(e) => updateField("supplier_name", e.target.value)}
                  placeholder="Enter supplier name"
                  required
                  minLength={2}
                />
              </div>

              <div className="supplier-field">
                <label>Contact Person</label>
                <input
                  value={form.contact_person}
                  onChange={(e) => updateField("contact_person", e.target.value)}
                  placeholder="Contact person name"
                />
              </div>

              <div className="supplier-field">
                <label>Mobile Number</label>
                <input
                  value={form.phone}
                  onChange={(e) => updateField("phone", e.target.value)}
                  placeholder="Supplier mobile number"
                  inputMode="tel"
                />
              </div>

              <div className="supplier-field">
                <label>Alternate Mobile</label>
                <input
                  value={form.alternate_phone}
                  onChange={(e) => updateField("alternate_phone", e.target.value)}
                  placeholder="Alternate mobile number"
                  inputMode="tel"
                />
              </div>

              <div className="supplier-field">
                <label>GST Number (Optional)</label>
                <input
                  value={form.gst_number}
                  onChange={(e) => updateField("gst_number", e.target.value)}
                  placeholder="Enter GST number if available"
                />
              </div>

              <div className="supplier-field supplier-full-width">
                <label>Address</label>
                <textarea
                  value={form.address}
                  onChange={(e) => updateField("address", e.target.value)}
                  placeholder="Enter supplier address"
                  rows={3}
                />
              </div>
            </div>

            <div className="supplier-form-actions">
              <button
                type="submit"
                className="supplier-save-btn"
                disabled={saving}
              >
                {saving
                  ? "Saving..."
                  : editingId
                    ? "Update Supplier"
                    : "Save Supplier"}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="supplier-list-card">
        <div className="supplier-list-toolbar">
          <input
            className="supplier-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search supplier name, mobile or GST..."
          />

          <label className="supplier-inactive-toggle">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
            />
            Show inactive suppliers
          </label>
        </div>

        {loading ? (
          <TableSkeleton rows={5} />
        ) : filteredSuppliers.length === 0 ? (
          <p className="supplier-empty">
            No suppliers found. Click Add Supplier to create one.
          </p>
        ) : (
          <div className="supplier-table-wrap">
            <table className="supplier-table mobile-stack-table">
              <thead>
                <tr>
                  <th>Supplier</th>
                  <th>Contact</th>
                  <th>Mobile</th>
                  <th>GST Number</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {filteredSuppliers.map((supplier) => (
                  <tr key={supplier.id}>
                    <td data-label="Supplier">
                      <div>
                        <strong>{supplier.supplier_name}</strong>
                        {supplier.address && (
                          <small>{supplier.address}</small>
                        )}
                      </div>
                    </td>
                    <td data-label="Contact">{supplier.contact_person || "—"}</td>
                    <td data-label="Mobile">
                      <div>
                        {supplier.phone || "—"}
                        {supplier.alternate_phone && (
                          <small>{supplier.alternate_phone}</small>
                        )}
                      </div>
                    </td>
                    <td data-label="GST">{supplier.gst_number || "—"}</td>
                    <td data-label="Status">
                      <span
                        className={
                          supplier.is_active
                            ? "supplier-status-active"
                            : "supplier-status-inactive"
                        }
                      >
                        {supplier.is_active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td data-label="">
                      <div className="supplier-actions">
                        <button
                          className="supplier-edit-btn"
                          onClick={() => openEditForm(supplier)}
                        >
                          Edit
                        </button>

                        <button
                          className="supplier-toggle-btn"
                          onClick={() => {
                            invalidateCache("suppliers");
                            void toggleSupplier(supplier);
                          }}
                        >
                          {supplier.is_active ? "Deactivate" : "Reactivate"}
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
    </div>
  );
}
