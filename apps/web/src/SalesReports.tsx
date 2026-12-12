
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "./lib/api";
import { formatPaymentMethod } from "./constants/paymentMethods";
import { reprintSavedInvoice } from "./components/billing/reprintInvoice";
import { shareSaleOnWhatsApp } from "./components/billing/whatsappShare";
import { useFeedback } from "./components/ui/feedbackContext";
import { TableSkeleton } from "./components/ui/Skeleton";

type Sale = {
  id: string;
  invoice_number: string;
  branch_id: string;
  invoice_date: string;
  customer_name: string | null;
  customer_mobile: string | null;
  payment_method: string | null;
  subtotal: number;
  discount_type: string | null;
  discount_value: number;
  discount_amount: number;
  gst_enabled: boolean;
  gst_amount: number;
  grand_total: number;
  status: string;
  cancellation_reason: string | null;
};

const money = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value || 0));

export default function SalesReports({ role = "" }: { role?: string }) {
  const canCancelBills = role === "owner" || role === "admin";
  const { toast, confirm, prompt } = useFeedback();
  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [cancellingId, setCancellingId] = useState("");
  const [printingId, setPrintingId] = useState("");
  const [sharingId, setSharingId] = useState("");
  const [revokingId, setRevokingId] = useState("");

  async function shareBill(sale: Sale) {
    try {
      setSharingId(sale.id);
      await shareSaleOnWhatsApp(sale.id);
      toast.success(`WhatsApp share link created for ${sale.invoice_number}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to share bill.");
    } finally {
      setSharingId("");
    }
  }

  async function revokeShareLinks(sale: Sale) {
    const ok = await confirm({
      title: "Revoke share links?",
      message: `All existing WhatsApp bill links for ${sale.invoice_number} will stop working immediately.`,
      confirmLabel: "Revoke Links",
      danger: true,
    });
    if (!ok) return;

    try {
      setRevokingId(sale.id);
      await apiFetch(`/api/sales/${sale.id}/revoke-share`, { method: "POST" });
      toast.success(`Share links revoked for ${sale.invoice_number}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to revoke share links.");
    } finally {
      setRevokingId("");
    }
  }

  const loadSales = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError("");

    try {
      const result = await apiFetch<{ sales: Sale[] }>("/api/sales");
      setSales(result.sales || []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSales();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadSales]);

  const cancelBill = async (sale: Sale) => {
    const reason = await prompt({
      title: `Cancel bill ${sale.invoice_number}?`,
      message: "Enter the cancellation reason. Stock will be restored to the branch.",
      placeholder: "Reason for cancellation...",
      confirmLabel: "Cancel Bill",
      required: true,
      danger: true,
    });

    if (!reason || !reason.trim()) {
      return;
    }

    setCancellingId(sale.id);
    setError("");

    try {
      await apiFetch(`/api/sales/${sale.id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: reason.trim() }),
      });

      toast.success(`Bill ${sale.invoice_number} cancelled.`);
      await loadSales();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Cancellation failed.";
      setError(msg);
      toast.error(msg);
    } finally {
      setCancellingId("");
    }
  };

  const reprintBill = async (sale: Sale) => {
    setPrintingId(sale.id);
    setError("");
    try {
      await reprintSavedInvoice(sale.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load invoice for printing.");
    } finally {
      setPrintingId("");
    }
  };

  const filteredSales = sales.filter((sale) => {
    const matchesSearch = [
      sale.invoice_number,
      sale.customer_name || "",
      sale.customer_mobile || "",
    ]
      .join(" ")
      .toLowerCase()
      .includes(search.toLowerCase());

    const matchesStatus =
      filter === "all" ||
      sale.status?.toLowerCase() === filter;

    return matchesSearch && matchesStatus;
  });

  const completedTotal = sales
    .filter((sale) => sale.status?.toLowerCase() === "completed")
    .reduce((sum, sale) => sum + Number(sale.grand_total || 0), 0);

  const cancelledCount = sales.filter(
    (sale) => sale.status?.toLowerCase() === "cancelled"
  ).length;

  const cardStyle: React.CSSProperties = {
    padding: "20px",
    background: "var(--bg-surface, #ffffff)",
    border: "1px solid var(--border-color, #e2e8f0)",
    borderRadius: "12px",
    flex: "1 1 180px",
    minWidth: "0",
    boxShadow: "0 2px 6px rgba(15, 23, 42, 0.04)",
  };

  const labelStyle: React.CSSProperties = {
    color: "var(--text-secondary, #526277)",
    fontSize: "14px",
    fontWeight: 500,
    margin: "0 0 12px",
  };

  const valueStyle: React.CSSProperties = {
    color: "var(--text-primary, #172033)",
    fontSize: "25px",
    fontWeight: 700,
    margin: 0,
    lineHeight: 1.3,
  };

  const inputStyle: React.CSSProperties = {
    padding: "12px 14px",
    border: "1px solid var(--border-color, #cbd5e1)",
    borderRadius: "8px",
    background: "var(--bg-muted, #ffffff)",
    color: "var(--text-primary, #172033)",
    fontSize: "14px",
    outline: "none",
  };

  return (
    <div style={{ padding: "24px", width: "100%", boxSizing: "border-box" }}>
      {/* Page heading */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "16px",
          marginBottom: "30px",
        }}
      >
        <div>
          <h2
            style={{
              margin: 0,
              color: "var(--text-primary, #172033)",
              fontSize: "25px",
              fontWeight: 700,
            }}
          >
            Sales Reports / Bill History
          </h2>

          <p
            style={{
              color: "var(--text-secondary, #526277)",
              marginTop: "14px",
              fontSize: "14px",
              lineHeight: "20px",
            }}
          >
            View bills and manage bill cancellations.
          </p>
        </div>

        <button
          type="button"
          onClick={loadSales}
          disabled={loading}
          style={{
            padding: "10px 18px",
            border: "1px solid var(--border-color, #cbd5e1)",
            borderRadius: "8px",
            background: "var(--bg-surface, #ffffff)",
            color: "var(--text-primary, #174c75)",
            fontWeight: 600,
            fontSize: "14px",
            cursor: loading ? "not-allowed" : "pointer",
          }}
        >
          {loading ? "Loading..." : "↻ Refresh"}
        </button>
      </div>

      {/* Error message */}
      {error && (
        <div
          style={{
            padding: "14px",
            marginBottom: "20px",
            background: "#fee2e2",
            color: "#991b1b",
            border: "1px solid #fecaca",
            borderRadius: "8px",
          }}
        >
          {error}
        </div>
      )}

      {/* Summary cards */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
          gap: "16px",
          marginBottom: "24px",
        }}
      >
        <div style={cardStyle}>
          <p style={labelStyle}>Bills Loaded</p>
          <h3 style={valueStyle}>{sales.length}</h3>
          <p style={{ color: "#64748b", fontSize: "12px", marginTop: "8px" }}>
            Latest bills available
          </p>
        </div>

        <div style={cardStyle}>
          <p style={labelStyle}>Completed Bill Value</p>
          <h3 style={{ ...valueStyle, color: "#15803d" }}>
            {money(completedTotal)}
          </h3>
          <p style={{ color: "#64748b", fontSize: "12px", marginTop: "8px" }}>
            Completed sales total
          </p>
        </div>

        <div style={cardStyle}>
          <p style={labelStyle}>Cancelled Bills</p>
          <h3 style={{ ...valueStyle, color: "#b91c1c" }}>
            {cancelledCount}
          </h3>
          <p style={{ color: "#64748b", fontSize: "12px", marginTop: "8px" }}>
            Cancelled bills in history
          </p>
        </div>
      </div>

      {/* Search and filter */}
      <div
        style={{
          display: "flex",
          gap: "12px",
          flexWrap: "wrap",
          padding: "16px",
          marginBottom: "18px",
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "10px",
        }}
      >
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search invoice, customer or mobile..."
          style={{
            ...inputStyle,
            minWidth: "240px",
            flex: 1,
          }}
        />

        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{
            ...inputStyle,
            minWidth: "150px",
            cursor: "pointer",
          }}
        >
          <option value="all">All Bills</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      {/* Bill history table */}
      <div
        style={{
          background: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "12px",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            padding: "16px 18px",
            borderBottom: "1px solid #e2e8f0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "10px",
            flexWrap: "wrap",
          }}
        >
          <h3
            style={{
              margin: 0,
              color: "#172033",
              fontSize: "16px",
              fontWeight: 700,
            }}
          >
            Bill History
          </h3>

          <span style={{ color: "#526277", fontSize: "13px" }}>
            Showing {filteredSales.length} bills
          </span>
        </div>

        {loading ? (
          <div style={{ padding: "12px 20px" }}>
            <TableSkeleton rows={5} />
          </div>
        ) : filteredSales.length === 0 ? (
          <p style={{ padding: "24px", color: "#526277", textAlign: "center" }}>
            No bills found.
          </p>
        ) : (
          <div style={{ overflowX: "auto", width: "100%" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                minWidth: "1050px",
                fontSize: "13px",
                textAlign: "left",
              }}
            >
              <thead>
                <tr style={{ background: "#f1f5f9" }}>
                  {[
                    "Invoice",
                    "Date",
                    "Customer",
                    "Mobile",
                    "Subtotal",
                    "Discount",
                    "GST",
                    "Grand Total",
                    "Payment",
                    "Status",
                    "Action",
                  ].map((heading) => (
                    <th
                      key={heading}
                      style={{
                        padding: "14px 10px",
                        color: "#334155",
                        fontWeight: 700,
                        whiteSpace: "nowrap",
                        borderBottom: "1px solid #e2e8f0",
                      }}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {filteredSales.map((sale) => {
                  const isCancelled =
                    sale.status?.toLowerCase() === "cancelled";

                  return (
                    <tr
                      key={sale.id}
                      style={{ borderBottom: "1px solid #e2e8f0" }}
                    >
                      <td style={{ padding: "14px 10px", color: "#172033", fontWeight: 600 }}>
                        {sale.invoice_number}
                      </td>

                      <td style={{ padding: "14px 10px", color: "#526277", whiteSpace: "nowrap" }}>
                        {new Date(sale.invoice_date).toLocaleString("en-IN")}
                      </td>

                      <td style={{ padding: "14px 10px", color: "#334155" }}>
                        {sale.customer_name || "Walk-in"}
                      </td>

                      <td style={{ padding: "14px 10px", color: "#526277" }}>
                        {sale.customer_mobile || "-"}
                      </td>

                      <td style={{ padding: "14px 10px", color: "#334155" }}>
                        {money(sale.subtotal)}
                      </td>

                      <td style={{ padding: "14px 10px", color: "#334155" }}>
                        {money(sale.discount_amount)}
                        {Number(sale.discount_amount) > 0 && (
                          <div style={{ color: "#526277", fontSize: "11px", marginTop: "4px" }}>
                            {sale.discount_type || ""}: {sale.discount_value}
                          </div>
                        )}
                      </td>

                      <td style={{ padding: "14px 10px", color: "#334155" }}>
                        {sale.gst_enabled ? money(sale.gst_amount) : "-"}
                      </td>

                      <td style={{ padding: "14px 10px", color: "#172033", fontWeight: 700 }}>
                        {money(sale.grand_total)}
                      </td>

                      <td style={{ padding: "14px 10px", color: "#334155" }}>
                        {formatPaymentMethod(sale.payment_method)}
                      </td>

                      <td style={{ padding: "14px 10px", minWidth: "130px" }}>
                        <span
                          style={{
                            display: "inline-block",
                            padding: "5px 10px",
                            borderRadius: "20px",
                            fontSize: "12px",
                            fontWeight: 700,
                            background: isCancelled ? "#fee2e2" : "#dcfce7",
                            color: isCancelled ? "#991b1b" : "#166534",
                          }}
                        >
                          {sale.status}
                        </span>

                        {sale.cancellation_reason && (
                          <div
                            style={{
                              color: "#526277",
                              maxWidth: "160px",
                              fontSize: "11px",
                              marginTop: "7px",
                              lineHeight: 1.4,
                            }}
                          >
                            Reason: {sale.cancellation_reason}
                          </div>
                        )}
                      </td>

                      <td style={{ padding: "14px 10px" }}>
                        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                          <button
                            type="button"
                            onClick={() => void reprintBill(sale)}
                            disabled={printingId === sale.id}
                            style={{
                              background: "#243e70",
                              color: "#ffffff",
                              border: "none",
                              borderRadius: "6px",
                              padding: "8px 11px",
                              fontSize: "12px",
                              fontWeight: 600,
                              cursor: printingId === sale.id ? "not-allowed" : "pointer",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {printingId === sale.id ? "Loading..." : "Re-print"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void shareBill(sale)}
                            disabled={sharingId === sale.id}
                            style={{
                              background: "#15803d",
                              color: "#ffffff",
                              border: "none",
                              borderRadius: "6px",
                              padding: "8px 11px",
                              fontSize: "12px",
                              fontWeight: 600,
                              cursor: sharingId === sale.id ? "not-allowed" : "pointer",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {sharingId === sale.id ? "Sharing..." : "WhatsApp"}
                          </button>
                          {canCancelBills && (
                            <button
                              type="button"
                              onClick={() => void revokeShareLinks(sale)}
                              disabled={revokingId === sale.id}
                              style={{
                                background: "#475569",
                                color: "#ffffff",
                                border: "none",
                                borderRadius: "6px",
                                padding: "8px 11px",
                                fontSize: "12px",
                                fontWeight: 600,
                                cursor: revokingId === sale.id ? "not-allowed" : "pointer",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {revokingId === sale.id ? "Revoking..." : "Revoke Links"}
                            </button>
                          )}
                          {canCancelBills && sale.status?.toLowerCase() === "completed" && (
                            <button
                              type="button"
                              onClick={() => cancelBill(sale)}
                              disabled={cancellingId === sale.id}
                              style={{
                                background: "#dc2626",
                                color: "#ffffff",
                                border: "none",
                                borderRadius: "6px",
                                padding: "8px 11px",
                                fontSize: "12px",
                                fontWeight: 600,
                                cursor:
                                  cancellingId === sale.id
                                    ? "not-allowed"
                                    : "pointer",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {cancellingId === sale.id
                                ? "Cancelling..."
                                : "Cancel Bill"}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p
        style={{
          color: "#526277",
          fontSize: "12px",
          marginTop: "14px",
        }}
      >
        Showing up to 200 latest bills. Cancelled bills remain in history.
      </p>
    </div>
  );
}
