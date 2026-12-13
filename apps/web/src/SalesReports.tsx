
import { useCallback, useEffect, useState } from "react";
import { Receipt } from "lucide-react";
import { apiFetch } from "./lib/api";
import { invalidateCache } from "./lib/clientCache";
import {
  BUSINESS_TIMEZONE,
  formatBusinessDateTime,
  todayInBusinessTimeZone,
} from "./lib/dateTime";
import { formatPaymentMethod } from "./constants/paymentMethods";
import { reprintSavedInvoice } from "./components/billing/reprintInvoice";
import { shareSaleOnWhatsApp } from "./components/billing/whatsappShare";
import { useFeedback } from "./components/ui/feedbackContext";
import { TableSkeleton } from "./components/ui/Skeleton";
import {
  EmptyState,
  PageHeader,
  StatusBadge,
  Tabs,
} from "./components/ui/DesignSystem";
import { useRememberedTab } from "./components/ui/useRememberedTab";
import { downloadXlsxWorkbook } from "./accountingExport";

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
  branches?: { branch_code: string; branch_name: string } | null;
};

type BillDetailData = {
  sale: {
    id: string;
    invoice_number: string;
    branch_id: string;
    customer_name: string | null;
    customer_mobile: string | null;
    payment_method: string | null;
    invoice_date: string;
    subtotal: number;
    discount_type: string | null;
    discount_value: number | null;
    discount_amount: number;
    gst_enabled: boolean;
    gst_rate: number | null;
    gst_amount: number;
    grand_total: number;
    status: string;
    cancellation_reason: string | null;
  };
  items: Array<{
    id: string;
    product_id: string;
    quantity: number;
    selling_price: number;
    warranty_enabled: boolean;
    serial_number: string | null;
    serial_numbers: string[] | null;
    line_total: number;
    products: {
      product_name: string;
      product_code: string;
      photo_url?: string | null;
      compatible_models?: string | null;
    } | null;
  }>;
  branch: {
    branch_code: string;
    branch_name: string;
    address: string | null;
    phone: string | null;
  } | null;
  cashier_name: string;
  customer_address: string;
};

function maskMobileForStaff(mobile: string | null | undefined, role: string) {
  const raw = String(mobile || "").trim();
  if (!raw) return "—";
  if (role !== "staff") return raw;
  return raw.length > 4 ? `${"*".repeat(raw.length - 4)}${raw.slice(-4)}` : raw;
}

const money = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value || 0));

type SalesTab = "all" | "completed" | "cancelled" | "today";

export default function SalesReports({
  role = "",
  selectedBranchId = "",
  onNavigate,
  onBreadcrumbSubChange,
}: {
  role?: string;
  selectedBranchId?: string;
  onNavigate?: (page: string) => void;
  onBreadcrumbSubChange?: (sub: string) => void;
}) {
  const canCancelBills = role === "owner" || role === "admin";
  const { toast, confirm, prompt } = useFeedback();
  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useRememberedTab<SalesTab>(
    "mt_tab_sales",
    "all",
    ["all", "completed", "cancelled", "today"]
  );
  const [exportFromDate, setExportFromDate] = useState("");
  const [exportToDate, setExportToDate] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<10 | 25 | 50>(10);
  const [detailData, setDetailData] = useState<BillDetailData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [cancellingId, setCancellingId] = useState("");
  const [printingId, setPrintingId] = useState("");
  const [sharingId, setSharingId] = useState("");
  const [revokingId, setRevokingId] = useState("");

  async function openBillDetail(sale: Sale) {
    try {
      setDetailLoading(true);
      const res = await apiFetch<BillDetailData>(`/api/sales/${sale.id}/invoice`);
      setDetailData(res);
      onBreadcrumbSubChange?.(`Bill ${res.sale.invoice_number}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to load bill details.");
    } finally {
      setDetailLoading(false);
    }
  }

  function closeBillDetail() {
    setDetailData(null);
    onBreadcrumbSubChange?.("");
  }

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
      const query =
        role === "owner" && selectedBranchId
          ? `?branch_id=${encodeURIComponent(selectedBranchId)}`
          : "";
      const result = await apiFetch<{ sales: Sale[] }>(`/api/sales${query}`);
      setSales(result.sales || []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
    } finally {
      setLoading(false);
    }
  }, [role, selectedBranchId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSales();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadSales]);

  async function cancelBill(sale: Sale) {
    if (!canCancelBills) return;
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

      invalidateCache("products");
      invalidateCache("inventory");
      invalidateCache("dashboard");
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

  const todayIst = todayInBusinessTimeZone();
  const toIstDate = (iso: string | null | undefined) =>
    iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: BUSINESS_TIMEZONE }) : "";

  const completedCount = sales.filter(
    (s) => s.status?.toLowerCase() === "completed"
  ).length;
  const todayCount = sales.filter((s) => toIstDate(s.invoice_date) === todayIst).length;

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
      (filter === "today"
        ? toIstDate(sale.invoice_date) === todayIst
        : sale.status?.toLowerCase() === filter);

    const saleDay = sale.invoice_date ? String(sale.invoice_date).slice(0, 10) : "";
    const matchesFrom = !exportFromDate || (saleDay && saleDay >= exportFromDate);
    const matchesTo = !exportToDate || (saleDay && saleDay <= exportToDate);

    return matchesSearch && matchesStatus && matchesFrom && matchesTo;
  });

  function exportBillsExcel() {
    if (filteredSales.length === 0) {
      toast.info("No bills match the current filter/date range.");
      return;
    }
    downloadXlsxWorkbook(
      [
        {
          name: "Sales Bills",
          rows: [
            [
              "Invoice",
              "Date",
              "Customer",
              "Mobile",
              "Payment Method",
              "Subtotal",
              "Discount",
              "GST",
              "Grand Total",
              "Status",
            ],
            ...filteredSales.map((s) => [
              s.invoice_number,
              formatBusinessDateTime(s.invoice_date),
              s.customer_name || "Walk-in",
              s.customer_mobile || "",
              formatPaymentMethod(s.payment_method),
              Number(s.subtotal || 0),
              Number(s.discount_amount || 0),
              Number(s.gst_amount || 0),
              Number(s.grand_total || 0),
              s.status,
            ]),
          ],
        },
      ],
      `Mobile_Touch_Bills_${exportFromDate || "all"}_to_${exportToDate || "latest"}.xlsx`
    );
  }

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

  const totalPages = Math.max(1, Math.ceil(filteredSales.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedSales = filteredSales.slice((safePage - 1) * pageSize, safePage * pageSize);

  if (detailData) {
    const s = detailData.sale;
    const isCancelled = s.status?.toLowerCase() === "cancelled";
    const summarySale: Sale = {
      id: s.id,
      invoice_number: s.invoice_number,
      branch_id: s.branch_id,
      customer_name: s.customer_name,
      customer_mobile: s.customer_mobile,
      payment_method: s.payment_method,
      invoice_date: s.invoice_date,
      subtotal: s.subtotal,
      discount_type: s.discount_type,
      discount_value: Number(s.discount_value || 0),
      discount_amount: s.discount_amount,
      gst_enabled: s.gst_enabled,
      gst_amount: s.gst_amount,
      grand_total: s.grand_total,
      status: s.status,
      cancellation_reason: s.cancellation_reason,
    };

    return (
      <div className="module-page">
        <div className="module-card">
          <div className="module-heading" style={{ marginBottom: 0 }}>
            <div>
              <h2>Bill {s.invoice_number}</h2>
              <p>
                {formatBusinessDateTime(s.invoice_date)} ·{" "}
                {detailData.branch?.branch_name || "Branch"}
              </p>
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                className="module-secondary"
                onClick={closeBillDetail}
              >
                ← Back to Sales Reports
              </button>
              <button
                type="button"
                className="module-primary"
                disabled={printingId === s.id}
                onClick={() => void reprintBill(summarySale)}
              >
                {printingId === s.id ? "Loading..." : "Re-print"}
              </button>
              {!isCancelled && Boolean(s.customer_mobile && s.customer_mobile.replace(/\D/g, "").length >= 10) && (
                <button
                  type="button"
                  className="module-secondary"
                  disabled={sharingId === s.id}
                  onClick={() => void shareBill(summarySale)}
                >
                  {sharingId === s.id ? "Sharing..." : "WhatsApp"}
                </button>
              )}
              {canCancelBills && !isCancelled && (
                <button
                  type="button"
                  className="mt-btn-danger"
                  disabled={cancellingId === s.id}
                  onClick={() => void cancelBill(summarySale)}
                >
                  {cancellingId === s.id ? "Cancelling..." : "Cancel Bill"}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="bill-detail-grid">
          <div className="module-card">
            <div className="module-heading">
              <div>
                <h2>Line Items ({detailData.items.length})</h2>
                <p>Sold products, serial numbers, and warranty status</p>
              </div>
            </div>
            <div className="module-table-wrap">
              <table className="module-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Qty</th>
                    <th>Rate</th>
                    <th>Serials / Warranty</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {detailData.items.map((item) => {
                    const serials =
                      item.serial_numbers && item.serial_numbers.length > 0
                        ? item.serial_numbers
                        : item.serial_number
                          ? [item.serial_number]
                          : [];
                    return (
                      <tr key={item.id}>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                            {item.products?.photo_url && (
                              <img
                                src={item.products.photo_url}
                                alt={item.products.product_name}
                                style={{
                                  width: "36px",
                                  height: "36px",
                                  borderRadius: "6px",
                                  objectFit: "cover",
                                  flexShrink: 0,
                                }}
                              />
                            )}
                            <div>
                              <strong>{item.products?.product_name || "Product"}</strong>
                              <div style={{ fontSize: "12px", color: "var(--text-secondary)" }}>
                                {item.products?.product_code || "—"}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>{item.quantity}</td>
                        <td>{money(item.selling_price)}</td>
                        <td>
                          {serials.length > 0 ? serials.join(", ") : "—"}
                          {item.warranty_enabled && (
                            <div style={{ fontSize: "11px", color: "#15803d", fontWeight: 600 }}>
                              Warranty enabled
                            </div>
                          )}
                        </td>
                        <td><strong>{money(item.line_total)}</strong></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bill-detail-side">
            <div className="module-card">
              <h3 style={{ margin: "0 0 12px" }}>Summary</h3>
              <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
                <div><strong>Invoice:</strong> {s.invoice_number}</div>
                <div><strong>Date:</strong> {formatBusinessDateTime(s.invoice_date)}</div>
                <div>
                  <strong>Branch:</strong> {detailData.branch?.branch_name || "—"} (
                  {detailData.branch?.branch_code || "—"})
                </div>
                <div><strong>Cashier:</strong> {detailData.cashier_name || "—"}</div>
              </div>
            </div>

            <div className="module-card">
              <h3 style={{ margin: "0 0 12px" }}>Customer</h3>
              <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
                <div><strong>Name:</strong> {s.customer_name || "Walk-in Customer"}</div>
                <div><strong>Mobile:</strong> {maskMobileForStaff(s.customer_mobile, role)}</div>
                <div><strong>Address:</strong> {detailData.customer_address || "—"}</div>
              </div>
            </div>

            <div className="module-card">
              <h3 style={{ margin: "0 0 12px" }}>Payment & Status</h3>
              <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
                <div><strong>Method:</strong> {formatPaymentMethod(s.payment_method)}</div>
                <div>
                  <strong>Status:</strong>{" "}
                  <span className={isCancelled ? "cancelled-status" : "status"}>
                    {s.status}
                  </span>
                </div>
                {isCancelled && s.cancellation_reason && (
                  <div style={{ color: "#b91c1c" }}>
                    <strong>Reason:</strong> {s.cancellation_reason}
                  </div>
                )}
              </div>
            </div>

            <div className="module-card">
              <h3 style={{ margin: "0 0 12px" }}>Totals</h3>
              <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>Subtotal</span>
                  <strong>{money(s.subtotal)}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>Discount</span>
                  <strong>-{money(s.discount_amount)}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>
                    GST{s.gst_rate !== null && s.gst_rate !== undefined ? ` (${s.gst_rate}%)` : ""}
                  </span>
                  <strong>{money(s.gst_amount)}</strong>
                </div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    paddingTop: "8px",
                    borderTop: "1px solid var(--border-color, #e2e8f0)",
                    fontSize: "16px",
                  }}
                >
                  <strong>Grand Total</strong>
                  <strong>{money(s.grand_total)}</strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ padding: "24px", width: "100%", boxSizing: "border-box" }}>
      <PageHeader
        icon={<Receipt size={20} strokeWidth={2} />}
        title="Sales Reports / Bill History"
        subtitle="View bills, reprints, WhatsApp shares and cancellations."
        secondaryActions={
          <button
            type="button"
            className="module-secondary"
            onClick={loadSales}
            disabled={loading}
          >
            {loading ? "Loading..." : "Refresh"}
          </button>
        }
        primaryAction={
          onNavigate ? (
            <button
              type="button"
              className="module-primary"
              onClick={() => onNavigate("Billing")}
            >
              + New Bill
            </button>
          ) : undefined
        }
      />

      <Tabs<SalesTab>
        ariaLabel="Sales bill filters"
        activeKey={filter}
        onChange={(tab) => {
          setFilter(tab);
          setPage(1);
        }}
        items={[
          { key: "all", label: "All", count: sales.length },
          { key: "completed", label: "Completed", count: completedCount },
          { key: "cancelled", label: "Cancelled", count: cancelledCount },
          { key: "today", label: "Today", count: todayCount },
        ]}
      />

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
          background: "var(--bg-surface, #ffffff)",
          border: "1px solid var(--border-color, #e2e8f0)",
          borderRadius: "10px",
        }}
      >
        <input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search invoice, customer or mobile..."
          style={{
            ...inputStyle,
            minWidth: "240px",
            flex: 1,
          }}
        />

        <input
          type="date"
          aria-label="From date"
          value={exportFromDate}
          onChange={(e) => {
            setExportFromDate(e.target.value);
            setPage(1);
          }}
          style={inputStyle}
        />

        <input
          type="date"
          aria-label="To date"
          value={exportToDate}
          onChange={(e) => {
            setExportToDate(e.target.value);
            setPage(1);
          }}
          style={inputStyle}
        />

        <button
          type="button"
          className="module-secondary"
          onClick={exportBillsExcel}
          disabled={loading || filteredSales.length === 0}
        >
          Export Bills
        </button>
      </div>

      {/* Bill history table */}
      <div
        style={{
          background: "var(--bg-surface, #ffffff)",
          border: "1px solid var(--border-color, #e2e8f0)",
          borderRadius: "12px",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            padding: "16px 18px",
            borderBottom: "1px solid var(--border-color, #e2e8f0)",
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
              color: "var(--text-primary, #172033)",
              fontSize: "16px",
              fontWeight: 700,
            }}
          >
            Bill History
          </h3>

          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "13px", color: "var(--text-secondary)" }}>
              Show
              <select
                aria-label="Sales per page"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value) as 10 | 25 | 50);
                  setPage(1);
                }}
                style={{ ...inputStyle, padding: "5px 8px" }}
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
            </label>
            <span style={{ color: "var(--text-secondary)", fontSize: "13px" }}>
              Showing {pagedSales.length} of {filteredSales.length} bills
            </span>
          </div>
        </div>

        {loading ? (
          <div style={{ padding: "12px 20px" }}>
            <TableSkeleton rows={5} />
          </div>
        ) : filteredSales.length === 0 ? (
          <div style={{ padding: "16px" }}>
            <EmptyState
              icon={<Receipt size={28} strokeWidth={1.8} />}
              message="No bills match the current tab or search filters."
              action={
                search || filter !== "all" || exportFromDate || exportToDate ? (
                  <button
                    type="button"
                    className="module-secondary"
                    onClick={() => {
                      setSearch("");
                      setFilter("all");
                      setExportFromDate("");
                      setExportToDate("");
                      setPage(1);
                    }}
                  >
                    Clear Filters
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div style={{ overflowX: "auto", width: "100%" }}>
            <table
              className="mobile-stack-table"
              style={{
                width: "100%",
                borderCollapse: "collapse",
                minWidth: "1050px",
                fontSize: "13px",
                textAlign: "left",
              }}
            >
              <thead>
                <tr style={{ background: "var(--bg-muted, #f1f5f9)" }}>
                  {[
                    "Invoice",
                    "Branch",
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
                        color: "var(--text-secondary, #334155)",
                        fontWeight: 700,
                        whiteSpace: "nowrap",
                        borderBottom: "1px solid var(--border-color, #e2e8f0)",
                      }}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {pagedSales.map((sale) => {
                  const isCancelled =
                    sale.status?.toLowerCase() === "cancelled";

                  return (
                    <tr key={sale.id} style={{ borderTop: "1px solid var(--border-color, #e2e8f0)" }}>
                      <td data-label="Invoice" style={{ padding: "14px 10px", color: "var(--text-primary, #172033)", fontWeight: 600, whiteSpace: "nowrap" }}>
                        {sale.invoice_number}
                      </td>

                      <td data-label="Branch" style={{ padding: "14px 10px", color: "var(--text-secondary, #526277)", whiteSpace: "nowrap" }}>
                        {sale.branches?.branch_code || "—"}
                      </td>

                      <td data-label="Date" style={{ padding: "14px 10px", color: "var(--text-secondary, #526277)", whiteSpace: "nowrap" }}>
                        {formatBusinessDateTime(sale.invoice_date)}
                      </td>

                      <td data-label="Customer" style={{ padding: "14px 10px", color: "var(--text-primary, #334155)" }}>
                        {sale.customer_name || "Walk-in"}
                      </td>

                      <td data-label="Mobile" style={{ padding: "14px 10px", color: "var(--text-secondary, #526277)" }}>
                        {sale.customer_mobile || "-"}
                      </td>

                      <td data-label="Subtotal" style={{ padding: "14px 10px", color: "var(--text-primary, #334155)" }}>
                        {money(sale.subtotal)}
                      </td>

                      <td data-label="Discount" style={{ padding: "14px 10px", color: "var(--text-primary, #334155)" }}>
                        <div>
                          {money(sale.discount_amount)}
                          {Number(sale.discount_amount) > 0 && (
                            <div style={{ color: "var(--text-secondary, #526277)", fontSize: "11px", marginTop: "4px" }}>
                              {sale.discount_type || ""}: {sale.discount_value}
                            </div>
                          )}
                        </div>
                      </td>

                      <td data-label="GST" style={{ padding: "14px 10px", color: "var(--text-primary, #334155)" }}>
                        {sale.gst_enabled ? money(sale.gst_amount) : "-"}
                      </td>

                      <td data-label="Grand Total" style={{ padding: "14px 10px", color: "var(--text-primary, #172033)", fontWeight: 700 }}>
                        {money(sale.grand_total)}
                      </td>

                      <td data-label="Payment" style={{ padding: "14px 10px", color: "var(--text-primary, #334155)" }}>
                        {formatPaymentMethod(sale.payment_method)}
                      </td>

                      <td data-label="Status" style={{ padding: "14px 10px", minWidth: "130px" }}>
                        <div>
                          <StatusBadge variant={isCancelled ? "danger" : "success"}>
                            {sale.status}
                          </StatusBadge>

                          {sale.cancellation_reason && (
                            <div
                              style={{
                                color: "var(--text-secondary, #526277)",
                                maxWidth: "160px",
                                fontSize: "11px",
                                marginTop: "7px",
                                lineHeight: 1.4,
                              }}
                            >
                              Reason: {sale.cancellation_reason}
                            </div>
                          )}
                        </div>
                      </td>

                      <td data-label="" style={{ padding: "14px 10px" }}>
                        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                          <button
                            type="button"
                            onClick={() => void openBillDetail(sale)}
                            disabled={detailLoading}
                            style={{
                              background: "#0f766e",
                              color: "#ffffff",
                              border: "none",
                              borderRadius: "6px",
                              padding: "8px 11px",
                              fontSize: "12px",
                              fontWeight: 600,
                              cursor: detailLoading ? "not-allowed" : "pointer",
                              whiteSpace: "nowrap",
                            }}
                          >
                            View
                          </button>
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
                          {!isCancelled && Boolean(sale.customer_mobile && sale.customer_mobile.replace(/\D/g, "").length >= 10) && (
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
                          )}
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

        {filteredSales.length > 0 && (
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
