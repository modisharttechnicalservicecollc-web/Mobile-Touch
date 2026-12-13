import { useEffect, useState } from "react";
import { apiFetch } from "./lib/api";
import { formatPaymentMethod } from "./constants/paymentMethods";
import { formatBusinessLongDate } from "./lib/dateTime";
import { BrandLogo } from "./components/ui/BrandLogo";
import { groupGstSummaryRows } from "./components/billing/billingMath";
import type { BrandingInfo } from "./lib/branding";

type SharedSale = {
  invoice_number: string;
  invoice_date: string;
  customer_name: string | null;
  customer_mobile: string | null;
  payment_method: string | null;
  subtotal: number;
  discount_amount: number;
  gst_enabled: boolean;
  gst_rate: number | null;
  gst_amount: number;
  grand_total: number;
  status: string;
  cancellation_reason: string | null;
};

type SharedItem = {
  quantity: number;
  selling_price: number;
  gst_rate?: number | null;
  price_includes_gst?: boolean | null;
  taxable_amount?: number | null;
  gst_amount?: number | null;
  line_total: number | null;
  warranty_enabled: boolean;
  serial_number: string | null;
  serial_numbers: string[] | null;
  products: { product_name?: string; product_code?: string } | null;
};

type SharedBranch = {
  branch_name: string;
  branch_code: string;
  invoice_shop_name?: string | null;
  address: string | null;
  phone: string | null;
  gst_number: string | null;
  gst_registration_type?: "regular" | "composition" | "unregistered" | null;
  logo_url: string | null;
  instagram_url?: string | null;
  invoice_settings?: {
    title?: string;
    subtitle?: string;
    show_logo?: boolean;
    show_gst_number?: boolean;
    show_warranty_serial?: boolean;
    footer?: string;
  } | null;
};

const money = (value: number | string) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

export default function PublicBillView({
  token,
  branding,
}: {
  token: string;
  branding: BrandingInfo;
}) {
  const [loading, setLoading] = useState(true);
  const [expired, setExpired] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [retryTick, setRetryTick] = useState(0);
  const [sale, setSale] = useState<SharedSale | null>(null);
  const [items, setItems] = useState<SharedItem[]>([]);
  const [branch, setBranch] = useState<SharedBranch | null>(null);

  useEffect(() => {
    const robotsMeta = document.createElement("meta");
    robotsMeta.name = "robots";
    robotsMeta.content = "noindex,nofollow";
    const referrerMeta = document.createElement("meta");
    referrerMeta.name = "referrer";
    referrerMeta.content = "no-referrer";
    document.head.appendChild(robotsMeta);
    document.head.appendChild(referrerMeta);
    return () => {
      robotsMeta.remove();
      referrerMeta.remove();
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        setLoading(true);
        setExpired(false);
        setLoadError("");
        const res = await apiFetch<{
          sale: SharedSale;
          items: SharedItem[];
          branch: SharedBranch | null;
        }>(`/api/public/bill/${encodeURIComponent(token)}`, { skipAuth: true });

        if (!active) return;
        setSale(res.sale);
        setItems(res.items || []);
        setBranch(res.branch || null);
      } catch (err) {
        if (!active) return;
        const apiErr = err as Error & { status?: number };
        if (apiErr.status === 410) {
          setExpired(true);
        } else {
          setLoadError("Unable to load bill, please try again.");
        }
        setSale(null);
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [retryTick, token]);

  if (loading) {
    return (
      <div className="auth-loading">
        Loading invoice…
      </div>
    );
  }

  if (expired) {
    return (
      <div className="auth-page">
        <div className="auth-card" style={{ textAlign: "center" }}>
          <div style={{ display: "flex", justifyContent: "center", marginBottom: "14px" }}>
            <BrandLogo logoUrl={branding.logo_url} shopName={branding.shop_name} size={52} />
          </div>
          <h1>{branding.shop_name}</h1>
          <h2 style={{ marginTop: "12px" }}>This link has expired</h2>
          <p className="auth-subtitle" style={{ marginBottom: 0 }}>
            This invoice link is no longer active or has been revoked. Please contact the store for a new copy.
          </p>
        </div>
      </div>
    );
  }

  if (loadError || !sale) {
    return (
      <div className="auth-page">
        <div className="auth-card" style={{ textAlign: "center" }}>
          <div style={{ display: "flex", justifyContent: "center", marginBottom: "14px" }}>
            <BrandLogo logoUrl={branding.logo_url} shopName={branding.shop_name} size={52} />
          </div>
          <h1>{branding.shop_name}</h1>
          <h2 style={{ marginTop: "12px" }}>Unable to load bill</h2>
          <p className="auth-subtitle">
            {loadError || "Unable to load bill, please try again."}
          </p>
          <button
            type="button"
            className="auth-submit"
            onClick={() => setRetryTick((t) => t + 1)}
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  const isCancelled = sale.status?.toLowerCase() === "cancelled";
  const settings = branch?.invoice_settings || {};
  const showWarranty = settings.show_warranty_serial !== false;
  const hasSavedGstRate =
    sale.gst_rate !== null &&
    sale.gst_rate !== undefined &&
    Number.isFinite(Number(sale.gst_rate));

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#f4f7fb",
        color: "#172033",
        padding: "20px 12px",
      }}
    >
      <div
        style={{
          maxWidth: "760px",
          margin: "0 auto",
          background: "#ffffff",
          borderRadius: "12px",
          padding: "24px",
          boxShadow: "0 4px 18px rgba(15, 23, 42, 0.08)",
        }}
      >
        <div
          className="no-print"
          style={{
            display: "flex",
            justifyContent: "flex-end",
            marginBottom: "12px",
          }}
        >
          <button
            type="button"
            className="module-primary"
            onClick={() => window.print()}
          >
            Print / Save as PDF
          </button>
        </div>

        {isCancelled && (
          <div
            style={{
              marginBottom: "14px",
              padding: "10px 14px",
              border: "2px solid #b91c1c",
              background: "#fef2f2",
              color: "#b91c1c",
              borderRadius: "8px",
              textAlign: "center",
              fontWeight: 700,
              letterSpacing: "0.05em",
            }}
          >
            CANCELLED INVOICE
            {sale.cancellation_reason && (
              <div style={{ fontWeight: 400, fontSize: "12px", marginTop: "4px" }}>
                Reason: {sale.cancellation_reason}
              </div>
            )}
          </div>
        )}

        <header
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: "16px",
            borderBottom: "2px solid var(--brand-primary, #243e70)",
            paddingBottom: "14px",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
            {settings.show_logo !== false && (
              <BrandLogo
                logoUrl={branch?.logo_url || branding.logo_url}
                shopName={branch?.branch_name || branding.shop_name}
                size={48}
              />
            )}
            <div>
              <h1 style={{ margin: 0, fontSize: "20px" }}>
                {branch?.invoice_shop_name?.trim() || branch?.branch_name || branding.shop_name}
              </h1>
              {settings.subtitle && (
                <p style={{ margin: "2px 0", fontSize: "12px", color: "#526277" }}>
                  {settings.subtitle}
                </p>
              )}
              {(branch?.invoice_shop_name?.trim() || branch?.address) && (
                <div style={{ fontSize: "12px", color: "#334155" }}>
                  {[
                    branch?.invoice_shop_name?.trim() ? branch.branch_name : "",
                    branch?.address || "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              )}
              {branch?.phone && (
                <div style={{ fontSize: "12px", color: "#334155" }}>
                  Phone: {branch.phone}
                </div>
              )}
              {settings.show_gst_number !== false && branch?.gst_number && (
                <div style={{ fontSize: "12px", color: "#334155" }}>
                  GSTIN: {branch.gst_number}
                </div>
              )}
            </div>
          </div>

          <div style={{ textAlign: "right", fontSize: "13px" }}>
            <h2 style={{ margin: "0 0 6px", fontSize: "16px" }}>
              {(branch?.gst_registration_type || "regular") === "regular"
                ? settings.title || "Retail Invoice"
                : "Bill of Supply"}
            </h2>
            <div>
              <strong>Invoice:</strong> {sale.invoice_number}
            </div>
            <div>
              <strong>Date:</strong>{" "}
              {formatBusinessLongDate(sale.invoice_date)}
            </div>
            <div>
              <strong>Payment:</strong> {formatPaymentMethod(sale.payment_method)}
            </div>
          </div>
        </header>

        <section
          style={{
            margin: "14px 0",
            padding: "10px 12px",
            background: "#f8fafc",
            border: "1px solid #e2e8f0",
            borderRadius: "8px",
            fontSize: "13px",
          }}
        >
          <strong>Bill To:</strong> {sale.customer_name || "Customer"}{" "}
          {sale.customer_mobile ? `· ${sale.customer_mobile}` : ""}
        </section>

        <div className="table-scroll">
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
            <thead>
              <tr style={{ background: "#f1f5f9", textAlign: "left" }}>
                <th style={{ padding: "8px", border: "1px solid #cbd5e1" }}>Product</th>
                <th style={{ padding: "8px", border: "1px solid #cbd5e1", textAlign: "center" }}>
                  Qty
                </th>
                <th style={{ padding: "8px", border: "1px solid #cbd5e1", textAlign: "right" }}>
                  Rate
                </th>
                <th style={{ padding: "8px", border: "1px solid #cbd5e1", textAlign: "right" }}>
                  Amount
                </th>
                {showWarranty && (
                  <th style={{ padding: "8px", border: "1px solid #cbd5e1" }}>
                    Warranty / Serial
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {items.map((item, idx) => {
                const qty = Number(item.quantity || 0);
                const rate = Number(item.selling_price || 0);
                const lineAmt =
                  item.line_total !== null && item.line_total !== undefined
                    ? Number(item.line_total)
                    : rate * qty;
                const serials = Array.isArray(item.serial_numbers)
                  ? item.serial_numbers.filter(Boolean)
                  : item.serial_number
                  ? [item.serial_number]
                  : [];

                return (
                  <tr key={idx}>
                    <td style={{ padding: "8px", border: "1px solid #cbd5e1" }}>
                      <strong>{item.products?.product_name || "Product"}</strong>
                      {item.products?.product_code && (
                        <div style={{ fontSize: "11px", color: "#64748b" }}>
                          {item.products.product_code}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: "8px", border: "1px solid #cbd5e1", textAlign: "center" }}>
                      {qty}
                    </td>
                    <td style={{ padding: "8px", border: "1px solid #cbd5e1", textAlign: "right" }}>
                      {money(rate)}
                    </td>
                    <td style={{ padding: "8px", border: "1px solid #cbd5e1", textAlign: "right" }}>
                      {money(lineAmt)}
                    </td>
                    {showWarranty && (
                      <td style={{ padding: "8px", border: "1px solid #cbd5e1", fontSize: "12px" }}>
                        {item.warranty_enabled
                          ? serials.length > 0
                            ? `Yes (${serials.join(", ")})`
                            : "Yes"
                          : "No"}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div style={{ maxWidth: "260px", margin: "16px 0 0 auto", fontSize: "13px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0" }}>
            <span>Subtotal</span>
            <strong>{money(sale.subtotal)}</strong>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0" }}>
            <span>Discount</span>
            <strong>- {money(sale.discount_amount)}</strong>
          </div>
          {sale.gst_enabled && (branch?.gst_registration_type || "regular") === "regular" && (
            <div style={{ display: "flex", justifyContent: "space-between", padding: "4px 0" }}>
              <span>{hasSavedGstRate ? `GST (${Number(sale.gst_rate)}%)` : "Total GST"}</span>
              <strong>{money(sale.gst_amount)}</strong>
            </div>
          )}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              padding: "8px 0 0",
              marginTop: "4px",
              borderTop: "2px solid #172033",
              fontSize: "16px",
              fontWeight: 700,
            }}
          >
            <span>Grand Total</span>
            <span>{money(sale.grand_total)}</span>
          </div>
        </div>

        {branch?.gst_registration_type === "composition" && (
          <p style={{ margin: "10px 0 0", fontSize: "12px", color: "#526277" }}>
            Composition taxable person, not eligible to collect tax on supplies
          </p>
        )}

        {sale.gst_enabled && (branch?.gst_registration_type || "regular") === "regular" && (() => {
          const gstLines = items
            .filter(
              (item) =>
                item.taxable_amount !== null &&
                item.taxable_amount !== undefined &&
                item.gst_amount !== null &&
                item.gst_amount !== undefined &&
                Number(item.gst_rate || 0) > 0
            )
            .map((item) => ({
              gstRate: Number(item.gst_rate || 0),
              taxableAmount: Number(item.taxable_amount || 0),
              gstAmount: Number(item.gst_amount || 0),
            }));
          const summaryRows = groupGstSummaryRows(gstLines);
          if (summaryRows.length === 0) return null;
          const hasInclusive = items.some((item) => item.price_includes_gst === true);
          return (
            <div style={{ marginTop: "14px", fontSize: "12px" }}>
              <strong style={{ display: "block", marginBottom: "6px" }}>GST Summary</strong>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                  <thead>
                    <tr style={{ background: "#f0f3f8", textAlign: "left" }}>
                      <th style={{ padding: "6px 8px", border: "1px solid #cbd5e1" }}>GST %</th>
                      <th style={{ padding: "6px 8px", border: "1px solid #cbd5e1", textAlign: "right" }}>Taxable</th>
                      <th style={{ padding: "6px 8px", border: "1px solid #cbd5e1", textAlign: "right" }}>CGST</th>
                      <th style={{ padding: "6px 8px", border: "1px solid #cbd5e1", textAlign: "right" }}>SGST</th>
                      <th style={{ padding: "6px 8px", border: "1px solid #cbd5e1", textAlign: "right" }}>Total GST</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summaryRows.map((r) => (
                      <tr key={r.rate}>
                        <td style={{ padding: "6px 8px", border: "1px solid #cbd5e1" }}>{r.rate}%</td>
                        <td style={{ padding: "6px 8px", border: "1px solid #cbd5e1", textAlign: "right" }}>{money(r.taxableAmount)}</td>
                        <td style={{ padding: "6px 8px", border: "1px solid #cbd5e1", textAlign: "right" }}>
                          {money(r.cgstAmount)} ({r.cgstRate}%)
                        </td>
                        <td style={{ padding: "6px 8px", border: "1px solid #cbd5e1", textAlign: "right" }}>
                          {money(r.sgstAmount)} ({r.sgstRate}%)
                        </td>
                        <td style={{ padding: "6px 8px", border: "1px solid #cbd5e1", textAlign: "right" }}>{money(r.totalGst)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {hasInclusive && (
                <p style={{ margin: "4px 0 0", fontSize: "11px", color: "#526277" }}>
                  Prices inclusive of GST
                </p>
              )}
            </div>
          );
        })()}

        {branch?.instagram_url && (
          <div style={{ marginTop: "20px", textAlign: "center" }}>
            <a
              href={branch.instagram_url}
              target="_blank"
              rel="noopener noreferrer"
              className="instagram-follow-btn"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <defs>
                  <linearGradient id="ig-btn-grad" x1="0" y1="24" x2="24" y2="0" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#f58529" />
                    <stop offset="50%" stopColor="#dd2a7b" />
                    <stop offset="100%" stopColor="#515bd4" />
                  </linearGradient>
                </defs>
                <rect x="2" y="2" width="20" height="20" rx="6" fill="url(#ig-btn-grad)" stroke="#ffffff" strokeWidth="1.6" />
                <circle cx="12" cy="12" r="4.2" stroke="#ffffff" strokeWidth="1.8" />
                <circle cx="17.5" cy="6.5" r="1.2" fill="#ffffff" />
              </svg>
              <span>Follow us on Instagram</span>
            </a>
          </div>
        )}

        {settings.footer && (
          <footer
            style={{
              marginTop: "20px",
              paddingTop: "10px",
              borderTop: "1px solid #e2e8f0",
              textAlign: "center",
              fontSize: "12px",
              color: "#526277",
            }}
          >
            {settings.footer}
          </footer>
        )}
      </div>
    </div>
  );
}
