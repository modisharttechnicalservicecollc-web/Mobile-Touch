import { useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "./lib/api";
import { TableSkeleton } from "./components/ui/Skeleton";
import {
  PAYMENT_METHOD_LABELS,
  SALE_PAYMENT_METHODS,
} from "./constants/paymentMethods";

function AnimatedKpiValue({
  target,
  format,
}: {
  target: number;
  format: (value: number) => string;
}) {
  const hasAnimatedRef = useRef(false);
  const [animatedValue, setAnimatedValue] = useState<number | null>(null);

  useEffect(() => {
    if (hasAnimatedRef.current) return;
    hasAnimatedRef.current = true;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (prefersReducedMotion || target === 0) return;

    const durationMs = 480;
    let rafId = 0;
    let startTime = 0;

    const step = (now: number) => {
      if (!startTime) startTime = now;
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      if (progress < 1) {
        setAnimatedValue(target * eased);
        rafId = window.requestAnimationFrame(step);
      } else {
        setAnimatedValue(null);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [target]);

  return <h2>{format(animatedValue ?? target)}</h2>;
}

type SaleItem = {
  quantity: number;
  products: { product_name: string } | null;
};

type Sale = {
  id: string;
  invoice_number: string | null;
  customer_name: string | null;
  customer_mobile: string | null;
  payment_method?: string | null;
  grand_total: number | string;
  status: "completed" | "cancelled";
  invoice_date: string;
  sale_items: SaleItem[];
};

type LowStockItem = {
  branch_id: string;
  branch_code: string;
  branch_name: string;
  product_id: string;
  product_code: string;
  product_name: string;
  quantity: number;
  low_stock_level: number;
};

type ChartPoint = { label: string; sales: number; bills: number };
type BranchComparisonRow = {
  branch_id: string;
  branch_code: string;
  branch_name: string;
  sales: number;
  bills: number;
  cash_collected: number;
};

type DashboardData = {
  todaySales: number;
  todayBills: number;
  todayCashCollected: number;
  todayGrossProfit: number | null;
  excludedProfitItemCount: number;
  yesterdayComparison: {
    salesPct: number | null;
    billsPct: number | null;
    cashPct: number | null;
    profitPct: number | null;
  };
  paymentSplit: Record<string, number>;
  salesChart: {
    daily: ChartPoint[];
    weekly: ChartPoint[];
    monthly: ChartPoint[];
  };
  branchComparison: BranchComparisonRow[];
  alerts: {
    latestCashVariance: { closing_date: string; variance: number } | null;
  };
  products: number;
  customers: number;
  recentSales: Sale[];
  outOfStockCount: number;
  lowStockCount: number;
  lowStockItems: LowStockItem[];
};

const initialData: DashboardData = {
  todaySales: 0,
  todayBills: 0,
  todayCashCollected: 0,
  todayGrossProfit: null,
  excludedProfitItemCount: 0,
  yesterdayComparison: { salesPct: 0, billsPct: 0, cashPct: 0, profitPct: null },
  paymentSplit: { cash: 0, upi: 0, card: 0, other: 0 },
  salesChart: { daily: [], weekly: [], monthly: [] },
  branchComparison: [],
  alerts: { latestCashVariance: null },
  products: 0,
  customers: 0,
  recentSales: [],
  outOfStockCount: 0,
  lowStockCount: 0,
  lowStockItems: [],
};

const money = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount);

function PctBadge({ pct }: { pct: number | null }) {
  if (pct === null) {
    return <span className="pct-pill pct-up">New</span>;
  }
  const cls = pct > 0 ? "pct-up" : pct < 0 ? "pct-down" : "pct-flat";
  const prefix = pct > 0 ? "+" : "";
  return (
    <span className={`pct-pill ${cls}`}>
      {prefix}
      {pct}% vs yesterday
    </span>
  );
}

export default function Dashboard({
  role,
  branchId,
  selectedBranchId = "",
  shopName = "Mobile Touch",
  onNavigate,
  onReorder,
}: {
  role: "owner" | "admin" | "staff";
  branchId: string | null;
  selectedBranchId?: string;
  shopName?: string;
  onNavigate: (page: string) => void;
  onReorder?: (productId: string, targetBranchId: string) => void;
}) {
  const [data, setData] = useState<DashboardData>(initialData);
  const [chartTab, setChartTab] = useState<"daily" | "weekly" | "monthly">("daily");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadDashboard() {
      await Promise.resolve();
      if (!active) return;
      setLoading(true);
      setError("");

      try {
        if (role !== "owner" && !branchId) {
          throw new Error("No branch is assigned to this account.");
        }

        const params = new URLSearchParams();
        if (role === "owner" && selectedBranchId) {
          params.set("branch_id", selectedBranchId);
        }
        const query = params.toString() ? `?${params.toString()}` : "";
        const result = await apiFetch<Partial<DashboardData>>(`/api/dashboard${query}`);

        if (!active) return;

        setData({
          todaySales: Number(result.todaySales || 0),
          todayBills: Number(result.todayBills || 0),
          todayCashCollected: Number(result.todayCashCollected || 0),
          todayGrossProfit:
            result.todayGrossProfit === null || result.todayGrossProfit === undefined
              ? null
              : Number(result.todayGrossProfit),
          excludedProfitItemCount: Number(result.excludedProfitItemCount || 0),
          yesterdayComparison: result.yesterdayComparison || initialData.yesterdayComparison,
          paymentSplit: result.paymentSplit || initialData.paymentSplit,
          salesChart: result.salesChart || initialData.salesChart,
          branchComparison: result.branchComparison || [],
          alerts: result.alerts || { latestCashVariance: null },
          products: Number(result.products || 0),
          customers: Number(result.customers || 0),
          recentSales: (result.recentSales || []) as Sale[],
          outOfStockCount: Number(result.outOfStockCount || 0),
          lowStockCount: Number(result.lowStockCount || 0),
          lowStockItems: (result.lowStockItems || []) as LowStockItem[],
        });
      } catch (loadError) {
        if (!active) return;
        setError(
          loadError instanceof Error ? loadError.message : "Unable to load dashboard data."
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadDashboard();
    return () => {
      active = false;
    };
  }, [branchId, role, selectedBranchId]);

  const stats = useMemo(() => {
    const formatInt = (n: number) => Math.round(n).toLocaleString("en-IN");
    const base = [
      {
        title: "Today's Sales",
        numericValue: data.todaySales,
        format: money,
        pct: data.yesterdayComparison.salesPct,
        icon: "₹",
        color: "blue",
        note: "",
      },
      {
        title: "Bills",
        numericValue: data.todayBills,
        format: formatInt,
        pct: data.yesterdayComparison.billsPct,
        icon: "▣",
        color: "green",
        note: "",
      },
      {
        title: "Cash Collected",
        numericValue: data.todayCashCollected,
        format: money,
        pct: data.yesterdayComparison.cashPct,
        icon: "₹",
        color: "orange",
        note: "",
      },
    ];

    if (role === "owner" && data.todayGrossProfit !== null) {
      base.push({
        title: "Gross Profit",
        numericValue: data.todayGrossProfit,
        format: money,
        pct: data.yesterdayComparison.profitPct,
        icon: "↗",
        color: "purple",
        note:
          data.excludedProfitItemCount > 0
            ? `Profit excludes ${data.excludedProfitItemCount} ${
                data.excludedProfitItemCount === 1 ? "item" : "items"
              } with no cost price`
            : "",
      });
    }

    return base;
  }, [data, role]);

  const chartSeries = data.salesChart[chartTab] || [];
  const maxChartSales = Math.max(1, ...chartSeries.map((pt) => pt.sales));
  const totalSplit = Math.max(
    1,
    SALE_PAYMENT_METHODS.reduce((sum, m) => sum + Number(data.paymentSplit[m] || 0), 0)
  );

  return (
    <>
      <div className="welcome-banner">
        <div>
          <h1>Welcome to {shopName}</h1>
          <p>
            {data.products.toLocaleString("en-IN")}{" "}
            {data.products === 1 ? "product" : "products"} ·{" "}
            {data.customers.toLocaleString("en-IN")}{" "}
            {data.customers === 1 ? "customer" : "customers"}
          </p>
        </div>
        <div className="live-alerts-row">
          {data.outOfStockCount > 0 && (
            <button
              type="button"
              className="live-alert-pill"
              onClick={() => onNavigate("Inventory & Stock")}
            >
              {data.outOfStockCount} Out of stock
            </button>
          )}
          {data.lowStockCount > 0 && (
            <button
              type="button"
              className="live-alert-pill"
              onClick={() => onNavigate("Inventory & Stock")}
            >
              {data.lowStockCount} Low stock
            </button>
          )}
          {data.alerts.latestCashVariance && (
            <button
              type="button"
              className="live-alert-pill"
              onClick={() => onNavigate("Cash Closing")}
            >
              Cash variance ({data.alerts.latestCashVariance.closing_date}):{" "}
              {money(data.alerts.latestCashVariance.variance)}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="dashboard-error" role="alert">
          {error}
        </div>
      )}

      <div className="stats-grid" aria-busy={loading}>
        {stats.map((stat) => (
          <div className="stat-card" key={stat.title}>
            <div className={`stat-icon ${stat.color}`}>{stat.icon}</div>
            <p>{stat.title}</p>
            {loading ? (
              <div className="skeleton" style={{ margin: "8px 0" }} />
            ) : (
              <AnimatedKpiValue target={stat.numericValue} format={stat.format} />
            )}
            <PctBadge pct={stat.pct} />
            {stat.note && (
              <small style={{ display: "block", marginTop: "6px", fontSize: "11px" }}>
                {stat.note}
              </small>
            )}
          </div>
        ))}
      </div>

      <div className="dashboard-two-col">
        <section className="card">
          <div className="card-header">
            <div>
              <h2>Sales Trend</h2>
              <p>Completed sales in Indian Rupees (₹)</p>
            </div>
            <div style={{ display: "flex", gap: "6px" }}>
              {(["daily", "weekly", "monthly"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  className={chartTab === tab ? "module-primary" : "module-secondary"}
                  style={{ padding: "5px 10px", fontSize: "12px" }}
                  onClick={() => setChartTab(tab)}
                >
                  {tab.charAt(0).toUpperCase() + tab.slice(1)}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="skeleton" style={{ height: "160px" }} />
          ) : chartSeries.length === 0 ? (
            <div className="empty-state">No sales history for this period yet.</div>
          ) : (
            <div className="chart-bars">
              {chartSeries.map((point) => {
                const heightPct = Math.max(
                  4,
                  Math.round((point.sales / maxChartSales) * 100)
                );
                return (
                  <div
                    key={point.label}
                    className="chart-bar-col"
                    title={`${point.label}: ${money(point.sales)} (${point.bills} bills)`}
                  >
                    <div
                      className="chart-bar-fill"
                      style={{ height: `${heightPct}%` }}
                    />
                    <span className="chart-bar-label">{point.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-header">
            <div>
              <h2>Payment Split</h2>
              <p>Today&apos;s completed bills</p>
            </div>
          </div>

          {loading ? (
            <div className="skeleton" style={{ height: "140px" }} />
          ) : (
            <div>
              {SALE_PAYMENT_METHODS.map((method) => {
                const amount = Number(data.paymentSplit[method] || 0);
                const pct = Math.round((amount / totalSplit) * 100);
                return (
                  <div className="payment-split-row" key={method}>
                    <div className="payment-split-meta">
                      <span>{PAYMENT_METHOD_LABELS[method]}</span>
                      <strong>{money(amount)}</strong>
                    </div>
                    <div className="payment-split-track">
                      <div
                        className="payment-split-fill"
                        style={{ width: `${amount > 0 ? Math.max(4, pct) : 0}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {role === "owner" && data.branchComparison.length > 0 && (
        <section className="card" style={{ marginBottom: "18px" }}>
          <div className="card-header">
            <div>
              <h2>Branch Comparison (Today)</h2>
              <p>Live sales and cash collection by branch</p>
            </div>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Branch</th>
                  <th>Bills</th>
                  <th>Sales</th>
                  <th>Cash Collected</th>
                </tr>
              </thead>
              <tbody>
                {data.branchComparison.map((b) => (
                  <tr key={b.branch_id}>
                    <td>
                      <strong>{b.branch_name}</strong> ({b.branch_code})
                    </td>
                    <td>{b.bills.toLocaleString("en-IN")}</td>
                    <td>
                      <strong>{money(b.sales)}</strong>
                    </td>
                    <td>{money(b.cash_collected)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="dashboard-two-col">
        <section className="card">
          <div className="card-header">
            <div>
              <h2>Recent Bills</h2>
              <p>Latest invoices across your permitted branches</p>
            </div>
            <button
              type="button"
              className="module-secondary"
              onClick={() => onNavigate("Sales Reports")}
            >
              View All
            </button>
          </div>

          {loading ? (
            <TableSkeleton rows={4} />
          ) : data.recentSales.length === 0 ? (
            <div className="empty-state">No bills recorded yet.</div>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Customer</th>
                    <th>Total</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentSales.map((sale) => {
                    const isCancelled = sale.status === "cancelled";
                    return (
                      <tr key={sale.id}>
                        <td>
                          <strong>{sale.invoice_number || "—"}</strong>
                        </td>
                        <td>{sale.customer_name || "Walk-in"}</td>
                        <td>
                          <strong>{money(Number(sale.grand_total || 0))}</strong>
                        </td>
                        <td>
                          <span
                            className={`status-badge ${
                              isCancelled ? "badge-cancelled" : "badge-completed"
                            }`}
                          >
                            {isCancelled ? "Cancelled" : "Completed"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-header">
            <div>
              <h2>Low Stock Alerts</h2>
              <p>Products at or below threshold</p>
            </div>
          </div>

          {loading ? (
            <div className="skeleton" style={{ height: "140px" }} />
          ) : data.lowStockItems.length === 0 ? (
            <div className="empty-state">All stocked items are healthy.</div>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Product</th>
                    {role === "owner" && <th>Branch</th>}
                    <th>Qty</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {data.lowStockItems.map((item) => {
                    const isOut = item.quantity <= 0;
                    return (
                      <tr key={`${item.branch_id}-${item.product_id}`}>
                        <td>
                          <strong>{item.product_name}</strong>
                          <div style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                            {item.product_code}
                          </div>
                        </td>
                        {role === "owner" && <td>{item.branch_name || item.branch_code}</td>}
                        <td>{item.quantity}</td>
                        <td>
                          <span
                            className={`status-badge ${
                              isOut ? "badge-out-of-stock" : "badge-low-stock"
                            }`}
                          >
                            {isOut ? "Out of stock" : "Low stock"}
                          </span>
                        </td>
                        <td>
                          {onReorder && (
                            <button
                              type="button"
                              className="module-primary"
                              style={{ padding: "4px 10px", fontSize: "12px" }}
                              onClick={() => onReorder(item.product_id, item.branch_id)}
                            >
                              Reorder
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
