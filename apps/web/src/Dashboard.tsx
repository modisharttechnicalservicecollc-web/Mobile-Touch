import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { IndianRupee, Receipt, TrendingUp, Wallet } from "lucide-react";

const LazyAreaTrendChart = lazy(() =>
  import("./components/charts/Charts").then((m) => ({ default: m.AreaTrendChart }))
);
const LazyDonutChart = lazy(() =>
  import("./components/charts/Charts").then((m) => ({ default: m.DonutChart }))
);
const LazyRoundedBarChart = lazy(() =>
  import("./components/charts/Charts").then((m) => ({ default: m.RoundedBarChart }))
);
const LazyProgressRing = lazy(() =>
  import("./components/charts/Charts").then((m) => ({ default: m.ProgressRing }))
);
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
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (hasAnimatedRef.current || prefersReducedMotion || target === 0) {
      setAnimatedValue(null);
      return;
    }
    hasAnimatedRef.current = true;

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
    return () => {
      window.cancelAnimationFrame(rafId);
      setAnimatedValue(null);
    };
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
  branches?: { branch_code: string; branch_name: string } | null;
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
type TopProductRow = {
  product_id: string;
  product_code: string;
  product_name: string;
  quantity: number;
  amount: number;
};
type SalesVsProfitPoint = {
  key: string;
  label: string;
  sales: number;
  profit: number;
  excludedItemCount: number;
};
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
  monthlySalesTarget?: {
    target: number | null;
    achieved: number;
    pct: number | null;
  };
  kpiSparklines: {
    sales: number[];
    bills: number[];
    cash: number[];
    profit: number[] | null;
  };
  topProducts: {
    today: TopProductRow[];
    week: TopProductRow[];
  };
  salesVsProfit: SalesVsProfitPoint[];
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
  gstChangesToday?: number | null;
  pendingResetRequestsCount?: number | null;
};

const initialData: DashboardData = {
  todaySales: 0,
  todayBills: 0,
  todayCashCollected: 0,
  todayGrossProfit: null,
  excludedProfitItemCount: 0,
  yesterdayComparison: { salesPct: 0, billsPct: 0, cashPct: 0, profitPct: null },
  paymentSplit: { cash: 0, upi: 0, card: 0, other: 0 },
  kpiSparklines: { sales: [], bills: [], cash: [], profit: null },
  topProducts: { today: [], week: [] },
  salesVsProfit: [],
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

function KpiSparkline({ values, color }: { values: number[]; color: string }) {
  if (!values || values.length < 2) return null;
  const min = Math.min(...values, 0);
  const max = Math.max(...values, min + 1);
  const span = Math.max(1, max - min);
  const coords = values.map((val, idx) => {
    const x = (idx / (values.length - 1)) * 100;
    const y = 24 - ((val - min) / span) * 20;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const linePoints = coords.join(" ");
  const areaPoints = `0,27 ${linePoints} 100,27`;
  return (
    <svg
      className="kpi-sparkline"
      viewBox="0 0 100 28"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <polygon points={areaPoints} fill={color} fillOpacity="0.14" />
      <polyline
        points={linePoints}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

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
  selectedBranchName,
  shopName = "Mobile Touch",
  onNavigate,
  onReorder,
}: {
  role: "owner" | "admin" | "staff";
  branchId: string | null;
  selectedBranchId?: string;
  selectedBranchName?: string;
  shopName?: string;
  onNavigate: (page: string) => void;
  onReorder?: (productId: string, targetBranchId: string) => void;
}) {
  const [data, setData] = useState<DashboardData>(initialData);
  const [chartTab, setChartTab] = useState<"daily" | "weekly" | "monthly">("daily");
  const [topTab, setTopTab] = useState<"today" | "week">("today");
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
          monthlySalesTarget: result.monthlySalesTarget,
          kpiSparklines: result.kpiSparklines || initialData.kpiSparklines,
          topProducts: result.topProducts || initialData.topProducts,
          salesVsProfit: result.salesVsProfit || [],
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
        icon: <IndianRupee size={18} strokeWidth={2} />,
        color: "green",
        sparkColor: "#22C55E",
        sparkline: data.kpiSparklines.sales || [],
        note: "",
      },
      {
        title: "Bills",
        numericValue: data.todayBills,
        format: formatInt,
        pct: data.yesterdayComparison.billsPct,
        icon: <Receipt size={18} strokeWidth={2} />,
        color: "blue",
        sparkColor: "#2563EB",
        sparkline: data.kpiSparklines.bills || [],
        note: "",
      },
      {
        title: "Cash Collected",
        numericValue: data.todayCashCollected,
        format: money,
        pct: data.yesterdayComparison.cashPct,
        icon: <Wallet size={18} strokeWidth={2} />,
        color: "orange",
        sparkColor: "#F97316",
        sparkline: data.kpiSparklines.cash || [],
        note: "",
      },
    ];

    if (role === "owner" && data.todayGrossProfit !== null) {
      base.push({
        title: "Gross Profit",
        numericValue: data.todayGrossProfit,
        format: money,
        pct: data.yesterdayComparison.profitPct,
        icon: <TrendingUp size={18} strokeWidth={2} />,
        color: "purple",
        sparkColor: "#8B5CF6",
        sparkline: data.kpiSparklines.profit || [],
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

  const topProductsList = data.topProducts[topTab] || [];
  const maxSalesVsProfit = Math.max(
    1,
    ...(data.salesVsProfit || []).flatMap((pt) => [pt.sales, Math.max(0, pt.profit)])
  );
  const totalExcludedMonthlyProfit = (data.salesVsProfit || []).reduce(
    (sum, pt) => sum + Number(pt.excludedItemCount || 0),
    0
  );

  const chartSeries = data.salesChart[chartTab] || [];

  return (
    <>
      <div className="welcome-banner">
        <div>
          <h1>
            Welcome to{" "}
            {role === "owner"
              ? selectedBranchName || (selectedBranchId ? shopName : "All Branches")
              : selectedBranchName || shopName}
          </h1>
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
          {role === "owner" && (data.pendingResetRequestsCount || 0) > 0 && (
            <button
              type="button"
              className="live-alert-pill"
              onClick={() => onNavigate("Staff & Users")}
            >
              {data.pendingResetRequestsCount} pending password reset
              {data.pendingResetRequestsCount === 1 ? "" : "s"}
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
            {!loading && <KpiSparkline values={stat.sparkline} color={stat.sparkColor} />}
            {stat.note && (
              <small style={{ display: "block", marginTop: "6px", fontSize: "11px" }}>
                {stat.note}
              </small>
            )}
          </div>
        ))}
      </div>

      {role === "owner" && !loading && (
        <div
          className="dashboard-card"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            flexWrap: "wrap",
            marginBottom: "16px",
            padding: "12px 16px",
          }}
        >
          <div>
            <strong style={{ fontSize: "14px" }}>GST changes today</strong>
            <span style={{ marginLeft: "10px", fontSize: "18px", fontWeight: 700, color: "var(--brand-primary, #2563eb)" }}>
              {data.gstChangesToday ?? 0}
            </span>
          </div>
          <button
            type="button"
            className="view-all-link"
            onClick={() => onNavigate("Audit Logs:gst_override")}
          >
            View GST changes →
          </button>
        </div>
      )}

      {!loading && data.monthlySalesTarget && (
        data.monthlySalesTarget.target && data.monthlySalesTarget.target > 0 ? (
          <section className="monthly-target-card">
            <div>
              <h3>Monthly Sales Target</h3>
              <p>
                {money(data.monthlySalesTarget.achieved)} achieved of{" "}
                {money(data.monthlySalesTarget.target)} this month
              </p>
            </div>
            <Suspense fallback={<div style={{ width: 84, height: 84 }} />}>
              <LazyProgressRing percent={data.monthlySalesTarget.pct ?? 0} />
            </Suspense>
          </section>
        ) : role === "owner" ? (
          <section className="monthly-target-card">
            <div>
              <h3>Monthly Sales Target</h3>
              <p>Track how close each branch is to its monthly revenue goal.</p>
            </div>
            <button
              type="button"
              className="monthly-target-btn"
              onClick={() => {
                try {
                  sessionStorage.setItem("mt_tab_settings", "branches");
                } catch {
                  // ignore storage restrictions
                }
                onNavigate("Settings");
              }}
            >
              Set a monthly target
            </button>
          </section>
        ) : null
      )}

      <div className="dashboard-two-col">
        <section className="card">
          <div className="card-header">
            <div>
              <h2>Sales Trend</h2>
              <p>Completed sales in Indian Rupees (₹)</p>
            </div>
            <div className="segmented-control" role="tablist" aria-label="Sales trend period">
              {(["daily", "weekly", "monthly"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={chartTab === tab}
                  className={`segmented-btn ${chartTab === tab ? "active" : ""}`}
                  onClick={() => setChartTab(tab)}
                >
                  {tab.charAt(0).toUpperCase() + tab.slice(1)}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="skeleton" style={{ height: "190px" }} />
          ) : chartSeries.length === 0 ? (
            <div className="empty-state">No sales history for this period yet.</div>
          ) : (
            <Suspense fallback={<div className="skeleton" style={{ height: "190px" }} />}>
              <LazyAreaTrendChart
                labels={chartSeries.map((p) => p.label)}
                series={[
                  {
                    name: "Sales",
                    color: "#2563EB",
                    values: chartSeries.map((p) => p.sales),
                  },
                ]}
              />
            </Suspense>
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
            <div className="skeleton" style={{ height: "180px" }} />
          ) : (
            <Suspense fallback={<div className="skeleton" style={{ height: "180px" }} />}>
              <LazyDonutChart
                centerLabel="Today"
                centerValue={money(
                  SALE_PAYMENT_METHODS.reduce(
                    (sum, m) => sum + Number(data.paymentSplit[m] || 0),
                    0
                  )
                )}
                segments={[
                  { label: PAYMENT_METHOD_LABELS.cash, value: Number(data.paymentSplit.cash || 0), color: "#22C55E" },
                  { label: PAYMENT_METHOD_LABELS.upi, value: Number(data.paymentSplit.upi || 0), color: "#2563EB" },
                  { label: PAYMENT_METHOD_LABELS.card, value: Number(data.paymentSplit.card || 0), color: "#F97316" },
                  { label: PAYMENT_METHOD_LABELS.other, value: Number(data.paymentSplit.other || 0), color: "#8B5CF6" },
                ]}
              />
            </Suspense>
          )}
        </section>
      </div>

      <section className="card">
        <div className="card-header">
          <div>
            <h2>Bills per Day</h2>
            <p>Last 14 days</p>
          </div>
        </div>
        {loading ? (
          <div className="skeleton" style={{ height: "180px" }} />
        ) : data.salesChart.daily.length === 0 ? (
          <div className="empty-state">No bills recorded in the last 14 days.</div>
        ) : (
          <Suspense fallback={<div className="skeleton" style={{ height: "180px" }} />}>
            <LazyRoundedBarChart
              color="#2563EB"
              data={data.salesChart.daily.slice(-14).map((d) => ({
                label: d.label,
                value: d.bills,
              }))}
            />
          </Suspense>
        )}
      </section>

      {role === "owner" && (
        <section className="card" style={{ marginBottom: "18px" }}>
          <div className="card-header">
            <div>
              <h2>Sales vs Profit (Last 6 Months)</h2>
              <p>
                Monthly completed sales vs gross profit in business timezone
                {totalExcludedMonthlyProfit > 0
                  ? ` · excludes ${totalExcludedMonthlyProfit} ${
                      totalExcludedMonthlyProfit === 1 ? "item" : "items"
                    } without cost price`
                  : ""}
              </p>
            </div>
            <div className="svp-legend">
              <span><i className="svp-dot svp-dot-sales" />Sales</span>
              <span><i className="svp-dot svp-dot-profit" />Gross Profit</span>
            </div>
          </div>

          {loading ? (
            <div className="skeleton" style={{ height: "160px" }} />
          ) : data.salesVsProfit.length === 0 ? (
            <div className="empty-state">No monthly sales history yet.</div>
          ) : (
            <div className="chart-bars svp-bars">
              {data.salesVsProfit.map((pt) => {
                const salesH = Math.max(4, Math.round((pt.sales / maxSalesVsProfit) * 100));
                const profitH = Math.max(
                  4,
                  Math.round((Math.max(0, pt.profit) / maxSalesVsProfit) * 100)
                );
                return (
                  <div
                    key={pt.key}
                    className="chart-bar-col"
                    title={`${pt.label}: Sales ${money(pt.sales)} · Profit ${money(pt.profit)}`}
                  >
                    <div className="svp-pair">
                      <div className="svp-bar-sales" style={{ height: `${salesH}%` }} />
                      <div className="svp-bar-profit" style={{ height: `${profitH}%` }} />
                    </div>
                    <span className="chart-bar-label">{pt.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      <section className="card" style={{ marginBottom: "18px" }}>
        <div className="card-header">
          <div>
            <h2>Top Selling Products</h2>
            <p>Top 5 items by quantity sold</p>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
            <div className="segmented-control" role="tablist" aria-label="Top products range">
              {(["today", "week"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={topTab === tab}
                  className={`segmented-btn ${topTab === tab ? "active" : ""}`}
                  onClick={() => setTopTab(tab)}
                >
                  {tab === "today" ? "Today" : "This Week"}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                try {
                  sessionStorage.setItem("mt_tab_reports", "products");
                } catch {
                  // ignore storage errors
                }
                onNavigate("Reports");
              }}
            >
              View All →
            </button>
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={4} />
        ) : topProductsList.length === 0 ? (
          <div className="empty-state">
            No product sales recorded for {topTab === "today" ? "today" : "this week"}.
          </div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Code</th>
                  <th>Qty Sold</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {topProductsList.slice(0, 5).map((item) => (
                  <tr key={item.product_id}>
                    <td><strong>{item.product_name}</strong></td>
                    <td>{item.product_code || "—"}</td>
                    <td>{item.quantity.toLocaleString("en-IN")}</td>
                    <td><strong>{money(item.amount)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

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
              className="link-btn"
              onClick={() => onNavigate("Sales Reports")}
            >
              View All →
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
                    <th>Branch</th>
                    <th>Customer</th>
                    <th>Total</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentSales.slice(0, 5).map((sale) => {
                    const isCancelled = sale.status === "cancelled";
                    return (
                      <tr key={sale.id}>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <strong>{sale.invoice_number || "—"}</strong>
                        </td>
                        <td>{sale.branches?.branch_code || "—"}</td>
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
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                try {
                  sessionStorage.setItem("mt_tab_inventory", "low_stock");
                } catch {
                  // ignore storage errors
                }
                onNavigate("Inventory & Stock");
              }}
            >
              View All →
            </button>
          </div>

          {loading ? (
            <div className="skeleton" style={{ height: "140px" }} />
          ) : data.lowStockItems.length === 0 ? (
            <div className="empty-state">All stocked items are healthy.</div>
          ) : (
            <div className="table-scroll">
              <table className="mobile-stack-table">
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
                  {data.lowStockItems.slice(0, 5).map((item) => {
                    const isOut = item.quantity <= 0;
                    return (
                      <tr key={`${item.branch_id}-${item.product_id}`}>
                        <td data-label="Product">
                          <div>
                            <strong>{item.product_name}</strong>
                            <div style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                              {item.product_code}
                            </div>
                          </div>
                        </td>
                        {role === "owner" && (
                          <td data-label="Branch">{item.branch_name || item.branch_code}</td>
                        )}
                        <td data-label="Qty">{item.quantity}</td>
                        <td data-label="Status">
                          <span
                            className={`status-badge ${
                              isOut ? "badge-out-of-stock" : "badge-low-stock"
                            }`}
                          >
                            {isOut ? "Out of stock" : "Low stock"}
                          </span>
                        </td>
                        <td data-label="">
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
