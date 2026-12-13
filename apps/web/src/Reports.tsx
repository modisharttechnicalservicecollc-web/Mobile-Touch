import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { BarChart3, IndianRupee, Receipt, RefreshCw, Smartphone, TrendingUp, Wallet } from "lucide-react";

const LazyAreaTrendChart = lazy(() =>
  import("./components/charts/Charts").then((m) => ({ default: m.AreaTrendChart }))
);
const LazyRoundedBarChart = lazy(() =>
  import("./components/charts/Charts").then((m) => ({ default: m.RoundedBarChart }))
);
const LazyProfitMarginGauge = lazy(() =>
  import("./components/charts/Charts").then((m) => ({ default: m.ProfitMarginGauge }))
);
import { apiFetch } from "./lib/api";
import { downloadXlsxWorkbook, type XlsxSheet } from "./accountingExport";
import { CardSkeleton, TableSkeleton } from "./components/ui/Skeleton";
import {
  EmptyState,
  PageHeader,
  StatCard,
  Tabs,
} from "./components/ui/DesignSystem";
import { useRememberedTab } from "./components/ui/useRememberedTab";
import "./Modules.css";

type Preset = "today" | "7d" | "30d" | "month" | "custom";
type ReportTab = "sales" | "profit" | "expenses" | "products";

type ReportResponse = {
  from: string;
  to: string;
  summary: {
    totalSales: number;
    totalBills: number;
    grossProfit?: number;
    excludedProfitItemCount?: number;
    totalExpenses: number;
    totalGstCollected?: number;
  };
  gstSummary?: {
    totalGstCollected: number;
    byRate: Array<{
      rate: number;
      taxableAmount: number;
      cgstAmount: number;
      sgstAmount: number;
      gstAmount: number;
    }>;
  };
  dailySeries: Array<{
    date: string;
    label: string;
    sales: number;
    bills: number;
    expenses?: number;
    profit?: number;
  }>;
  expensesByCategory: Array<{
    category_name: string;
    amount: number;
    count: number;
  }>;
  topProducts?: Array<{
    product_id: string;
    product_name: string;
    product_code: string;
    quantity: number;
    amount: number;
  }>;
  topCategories?: Array<{
    category_name: string;
    quantity: number;
    amount: number;
  }>;
  topBrands?: Array<{
    brand: string;
    quantity: number;
    amount: number;
  }>;
  branches: Array<{ id: string; branch_code: string; branch_name: string }>;
};

const money = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value || 0));

function localIsoDate(offsetDays = 0) {
  const dt = new Date();
  dt.setDate(dt.getDate() + offsetDays);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export default function Reports({
  role = "admin",
  selectedBranchId,
  onSelectBranchId,
}: {
  role?: string;
  selectedBranchId?: string;
  onSelectBranchId?: (branchId: string) => void;
}) {
  const isOwner = role === "owner";
  const [activeTab, setActiveTab] = useRememberedTab<ReportTab>(
    "mt_tab_reports",
    "sales",
    ["sales", "profit", "expenses", "products"]
  );
  const effectiveTab: ReportTab = !isOwner && activeTab === "profit" ? "sales" : activeTab;
  const [preset, setPreset] = useState<Preset>("7d");
  const [fromDate, setFromDate] = useState(() => localIsoDate(-6));
  const [toDate, setToDate] = useState(() => localIsoDate(0));
  const [branchId, setBranchId] = useState("");
  const effectiveBranchId =
    isOwner && selectedBranchId !== undefined ? selectedBranchId : branchId;
  const [data, setData] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  function applyPreset(next: Preset) {
    setPreset(next);
    const today = localIsoDate(0);
    if (next === "today") {
      setFromDate(today);
      setToDate(today);
    } else if (next === "7d") {
      setFromDate(localIsoDate(-6));
      setToDate(today);
    } else if (next === "30d") {
      setFromDate(localIsoDate(-29));
      setToDate(today);
    } else if (next === "month") {
      setFromDate(`${today.slice(0, 8)}01`);
      setToDate(today);
    }
  }

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ from: fromDate, to: toDate });
      if (role === "owner" && effectiveBranchId) {
        params.set("branch_id", effectiveBranchId);
      }
      const res = await apiFetch<ReportResponse>(`/api/reports/overview?${params.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load reports.");
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, effectiveBranchId, role]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadReport();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadReport]);

  function exportExcel() {
    if (!data) return;
    const summaryRows: Array<Array<string | number>> = [
      ["Mobile Touch Business Report", `${data.from} to ${data.to}`],
      ["Total Sales", data.summary.totalSales],
      ["Total Bills", data.summary.totalBills],
    ];
    if (isOwner) {
      summaryRows.push(["Gross Profit", data.summary.grossProfit ?? 0]);
    }
    summaryRows.push(["Total Expenses", data.summary.totalExpenses]);

    const sheets: XlsxSheet[] = [
      {
        name: "Summary",
        rows: summaryRows,
      },
      {
        name: "Daily Breakdown",
        rows: [
          isOwner
            ? ["Date", "Bills", "Sales", "Gross Profit"]
            : ["Date", "Bills", "Sales"],
          ...data.dailySeries.map((d) =>
            isOwner
              ? [d.date, d.bills, d.sales, d.profit ?? 0]
              : [d.date, d.bills, d.sales]
          ),
        ],
      },
      {
        name: "Expenses by Category",
        rows: [
          ["Category", "Entries", "Amount"],
          ...data.expensesByCategory.map((c) => [c.category_name, c.count, c.amount]),
        ],
      },
    ];
    downloadXlsxWorkbook(sheets, `Mobile_Touch_Report_${data.from}_to_${data.to}.xlsx`);
  }

  const maxDailySales = Math.max(
    1,
    ...(data?.dailySeries || []).flatMap((d) => [d.sales, Math.max(0, d.profit || 0)])
  );
  const maxExpense = Math.max(1, ...(data?.expensesByCategory || []).map((c) => c.amount));

  return (
    <div className="module-page">
      <PageHeader
        icon={<BarChart3 size={20} strokeWidth={2} />}
        title="Business Reports"
        subtitle={
          isOwner
            ? "Sales, bills, gross profit, expenses and top products"
            : "Sales, bills, expenses and top products"
        }
        secondaryActions={
          <button
            type="button"
            className="module-secondary"
            disabled={loading}
            onClick={() => void loadReport()}
            style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
          >
            <RefreshCw size={15} strokeWidth={2} />
            <span>{loading ? "Loading..." : "Refresh"}</span>
          </button>
        }
        primaryAction={
          <button
            type="button"
            className="module-primary"
            disabled={loading || !data}
            onClick={exportExcel}
          >
            Export to Excel
          </button>
        }
      />

      <div className="module-card">
        <div className="module-filters" style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "end" }}>
          <div className="segmented-control" role="tablist" aria-label="Date range presets">
            {(
              [
                ["today", "Today"],
                ["7d", "7 days"],
                ["30d", "30 days"],
                ["month", "This month"],
                ["custom", "Custom"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={preset === key}
                className={`segmented-btn ${preset === key ? "active" : ""}`}
                onClick={() => applyPreset(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <label style={{ display: "grid", gap: "6px", fontSize: "13px" }}>
            From
            <input
              type="date"
              className="module-input"
              value={fromDate}
              onChange={(e) => {
                setPreset("custom");
                setFromDate(e.target.value);
              }}
            />
          </label>

          <label style={{ display: "grid", gap: "6px", fontSize: "13px" }}>
            To
            <input
              type="date"
              className="module-input"
              value={toDate}
              onChange={(e) => {
                setPreset("custom");
                setToDate(e.target.value);
              }}
            />
          </label>

          {role === "owner" && (data?.branches || []).length > 0 && (
            <label style={{ display: "grid", gap: "6px", fontSize: "13px" }}>
              Branch
              <select
                className="module-select"
                value={effectiveBranchId}
                onChange={(e) => {
                  const next = e.target.value;
                  setBranchId(next);
                  onSelectBranchId?.(next);
                }}
              >
                <option value="">All Branches</option>
                {data?.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.branch_name} ({b.branch_code})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>

      {error && <div className="module-alert module-error">{error}</div>}

      {loading ? (
        <div className="stats-grid">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
      ) : data && (
        <>
          <div className="stats-grid">
            <StatCard
              icon={<IndianRupee size={18} strokeWidth={2} />}
              tone="green"
              label="Total Sales"
              value={money(data.summary.totalSales)}
            />
            <StatCard
              icon={<Receipt size={18} strokeWidth={2} />}
              tone="blue"
              label="Total Bills"
              value={data.summary.totalBills.toLocaleString("en-IN")}
            />
            {isOwner && (
              <StatCard
                icon={<TrendingUp size={18} strokeWidth={2} />}
                tone="purple"
                label="Gross Profit"
                value={money(data.summary.grossProfit ?? 0)}
                note={
                  (data.summary.excludedProfitItemCount || 0) > 0
                    ? `Excludes ${data.summary.excludedProfitItemCount} ${data.summary.excludedProfitItemCount === 1 ? "item" : "items"} without cost`
                    : undefined
                }
              />
            )}
            <StatCard
              icon={<Wallet size={18} strokeWidth={2} />}
              tone="orange"
              label="Total Expenses"
              value={money(data.summary.totalExpenses)}
            />
          </div>

          <Tabs<ReportTab>
            ariaLabel="Report sections"
            activeKey={effectiveTab}
            onChange={setActiveTab}
            items={[
              { key: "sales", label: "Sales" },
              ...(isOwner ? [{ key: "profit" as const, label: "Profit" }] : []),
              {
                key: "expenses",
                label: "Expenses",
                count: data.expensesByCategory.reduce(
                  (sum, cat) => sum + Number(cat.count || 0),
                  0
                ),
              },
              { key: "products", label: "Products", count: (data.topProducts || []).length },
            ]}
          />

          {effectiveTab === "sales" && (
            <>
              <section className="card" style={{ marginBottom: "16px" }}>
                <div className="card-header">
                  <div>
                    <h2>Sales vs Expenses</h2>
                    <p>Overlapping daily trend in ₹</p>
                  </div>
                  <div className="svp-legend">
                    <span><i className="svp-dot" style={{ background: "#8B5CF6" }} />Sales</span>
                    <span><i className="svp-dot" style={{ background: "#FDBA74" }} />Expenses</span>
                  </div>
                </div>
                {data.dailySeries.length === 0 ? (
                  <EmptyState icon={<IndianRupee size={28} strokeWidth={1.8} />} message="No sales or expenses recorded for this range." />
                ) : (
                  <Suspense fallback={<div className="skeleton" style={{ height: "200px" }} />}>
                    <LazyAreaTrendChart
                      labels={data.dailySeries.slice(-21).map((d) => d.label)}
                      series={[
                        {
                          name: "Sales",
                          color: "#8B5CF6",
                          values: data.dailySeries.slice(-21).map((d) => d.sales),
                        },
                        {
                          name: "Expenses",
                          color: "#FDBA74",
                          values: data.dailySeries.slice(-21).map((d) => d.expenses || 0),
                        },
                      ]}
                    />
                  </Suspense>
                )}
              </section>

              <div className="dashboard-two-col">
                <section className="card">
                  <div className="card-header">
                    <div>
                      <h2>Bills Count</h2>
                      <p>Completed bills per day</p>
                    </div>
                  </div>
                  {data.dailySeries.length === 0 ? (
                    <EmptyState icon={<Receipt size={28} strokeWidth={1.8} />} message="No bills recorded for this range." />
                  ) : (
                    <Suspense fallback={<div className="skeleton" style={{ height: "180px" }} />}>
                      <LazyRoundedBarChart
                        color="#2563EB"
                        data={data.dailySeries.slice(-14).map((d) => ({
                          label: d.label,
                          value: d.bills,
                        }))}
                      />
                    </Suspense>
                  )}
                </section>

                <section className="card">
                  <div className="card-header">
                    <div>
                      <h2>Daily Sales</h2>
                      <p>Revenue in ₹</p>
                    </div>
                  </div>
                  {data.dailySeries.length === 0 ? (
                    <EmptyState icon={<IndianRupee size={28} strokeWidth={1.8} />} message="No sales recorded for this range." />
                  ) : (
                    <div style={{ overflowX: "auto" }}>
                      <table className="mobile-stack-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                        <thead>
                          <tr style={{ background: "var(--bg-muted)", textAlign: "left" }}>
                            <th style={{ padding: "10px" }}>Date</th>
                            <th style={{ padding: "10px" }}>Bills</th>
                            <th style={{ padding: "10px" }}>Sales</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.dailySeries.map((d) => (
                            <tr key={d.date} style={{ borderTop: "1px solid var(--border-color)" }}>
                              <td data-label="Date" style={{ padding: "10px" }}>{d.date}</td>
                              <td data-label="Bills" style={{ padding: "10px" }}>{d.bills}</td>
                              <td data-label="Sales" style={{ padding: "10px", fontWeight: 700 }}>{money(d.sales)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>

              {isOwner && data.gstSummary && (
                <section className="card" style={{ marginTop: "16px" }}>
                  <div className="card-header">
                    <div>
                      <h2>GST Collected</h2>
                      <p>Tax collected on completed bills for the selected range, grouped by rate</p>
                    </div>
                    <strong style={{ fontSize: "18px" }}>{money(data.gstSummary.totalGstCollected)}</strong>
                  </div>
                  {data.gstSummary.byRate.length === 0 ? (
                    <EmptyState icon={<Receipt size={28} strokeWidth={1.8} />} message="No GST collected in this date range." />
                  ) : (
                    <div style={{ overflowX: "auto" }}>
                      <table className="mobile-stack-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                        <thead>
                          <tr style={{ background: "var(--bg-muted)", textAlign: "left" }}>
                            <th style={{ padding: "10px" }}>GST Rate</th>
                            <th style={{ padding: "10px" }}>Taxable Value</th>
                            <th style={{ padding: "10px" }}>CGST</th>
                            <th style={{ padding: "10px" }}>SGST</th>
                            <th style={{ padding: "10px" }}>Total GST</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.gstSummary.byRate.map((row) => (
                            <tr key={row.rate} style={{ borderTop: "1px solid var(--border-color)" }}>
                              <td data-label="GST Rate" style={{ padding: "10px" }}>{row.rate}%</td>
                              <td data-label="Taxable Value" style={{ padding: "10px" }}>{money(row.taxableAmount)}</td>
                              <td data-label="CGST" style={{ padding: "10px" }}>{money(row.cgstAmount)}</td>
                              <td data-label="SGST" style={{ padding: "10px" }}>{money(row.sgstAmount)}</td>
                              <td data-label="Total GST" style={{ padding: "10px", fontWeight: 700 }}>{money(row.gstAmount)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}
            </>
          )}

          {isOwner && effectiveTab === "profit" && (
            <>
              <section className="card" style={{ marginBottom: "16px" }}>
                <div className="card-header">
                  <div>
                    <h2>Profit Margin</h2>
                    <p>Gross profit as % of completed sales (Owner only)</p>
                  </div>
                </div>
                <Suspense fallback={<div className="skeleton" style={{ height: "110px" }} />}>
                  <LazyProfitMarginGauge
                    grossProfit={data.summary.grossProfit ?? 0}
                    totalSales={data.summary.totalSales}
                  />
                </Suspense>
              </section>
              <div className="dashboard-two-col">
              <section className="card">
                <div className="card-header">
                  <div>
                    <h2>Sales & Gross Profit</h2>
                    <p>Daily comparison in ₹</p>
                  </div>
                  <div className="svp-legend">
                    <span><i className="svp-dot svp-dot-sales" />Sales</span>
                    <span><i className="svp-dot svp-dot-profit" />Profit</span>
                  </div>
                </div>
                {data.dailySeries.length === 0 ? (
                  <EmptyState icon={<TrendingUp size={28} strokeWidth={1.8} />} message="No sales recorded for this range." />
                ) : (
                  <div className="chart-bars svp-bars">
                    {data.dailySeries.slice(-14).map((d) => {
                      const salesH = Math.max(4, Math.round((d.sales / maxDailySales) * 100));
                      const profitH = Math.max(4, Math.round((Math.max(0, d.profit || 0) / maxDailySales) * 100));
                      return (
                        <div key={d.date} className="chart-bar-col" title={`${d.date}: Sales ${money(d.sales)} · Profit ${money(d.profit || 0)}`}>
                          <div className="svp-pair">
                            <div className="svp-bar-sales" style={{ height: `${salesH}%` }} />
                            <div className="svp-bar-profit" style={{ height: `${profitH}%` }} />
                          </div>
                          <span className="chart-bar-label">{d.label}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="card">
                <div className="card-header">
                  <div>
                    <h2>Daily Profit Breakdown</h2>
                    <p>Sales vs gross profit</p>
                  </div>
                </div>
                {data.dailySeries.length === 0 ? (
                  <EmptyState icon={<TrendingUp size={28} strokeWidth={1.8} />} message="No profit data for this range." />
                ) : (
                  <div style={{ overflowX: "auto" }}>
                    <table className="mobile-stack-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                      <thead>
                        <tr style={{ background: "var(--bg-muted)", textAlign: "left" }}>
                          <th style={{ padding: "10px" }}>Date</th>
                          <th style={{ padding: "10px" }}>Sales</th>
                          <th style={{ padding: "10px" }}>Gross Profit</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.dailySeries.map((d) => (
                          <tr key={d.date} style={{ borderTop: "1px solid var(--border-color)" }}>
                            <td data-label="Date" style={{ padding: "10px" }}>{d.date}</td>
                            <td data-label="Sales" style={{ padding: "10px" }}>{money(d.sales)}</td>
                            <td data-label="Gross Profit" style={{ padding: "10px", fontWeight: 700 }}>{money(d.profit || 0)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
            </>
          )}

          {effectiveTab === "expenses" && (
            <section className="card">
              <div className="card-header">
                <div>
                  <h2>Expenses by Category</h2>
                  <p>Breakdown for {data.from} to {data.to}</p>
                </div>
              </div>
              {data.expensesByCategory.length === 0 ? (
                <EmptyState icon={<Wallet size={28} strokeWidth={1.8} />} message="No expenses recorded in this date range." />
              ) : (
                <div className="split-list">
                  {data.expensesByCategory.map((cat) => {
                    const pct = Math.round((cat.amount / maxExpense) * 100);
                    return (
                      <div className="split-row" key={cat.category_name}>
                        <div className="split-row-top">
                          <span>{cat.category_name} ({cat.count})</span>
                          <strong>{money(cat.amount)}</strong>
                        </div>
                        <div className="split-track">
                          <div className="split-fill" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {effectiveTab === "products" && (
            <>
              <div className="dashboard-two-col" style={{ marginBottom: "16px" }}>
                <section className="card">
                  <div className="card-header">
                    <div>
                      <h2>Top Categories</h2>
                      <p>Sales share by category</p>
                    </div>
                  </div>
                  {(data.topCategories || []).length === 0 ? (
                    <EmptyState icon={<Smartphone size={28} strokeWidth={1.8} />} message="No category sales in this date range." />
                  ) : (
                    <div className="split-list">
                      {(data.topCategories || []).map((cat, idx) => {
                        const maxCat = Math.max(1, ...(data.topCategories || []).map((c) => c.amount));
                        const colors = ["#2563EB", "#22C55E", "#F97316", "#8B5CF6", "#FDBA74", "#94A3B8"];
                        return (
                          <div className="split-row" key={cat.category_name}>
                            <div className="split-row-top">
                              <span>{cat.category_name} ({cat.quantity})</span>
                              <strong>{money(cat.amount)}</strong>
                            </div>
                            <div className="split-track" style={{ height: "6px" }}>
                              <div
                                className="split-fill"
                                style={{
                                  width: `${Math.round((cat.amount / maxCat) * 100)}%`,
                                  background: colors[idx % colors.length],
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="card">
                  <div className="card-header">
                    <div>
                      <h2>Top Brands</h2>
                      <p>Sales share by brand</p>
                    </div>
                  </div>
                  {(data.topBrands || []).length === 0 ? (
                    <EmptyState icon={<Smartphone size={28} strokeWidth={1.8} />} message="No brand sales in this date range." />
                  ) : (
                    <div className="split-list">
                      {(data.topBrands || []).map((b, idx) => {
                        const maxBrand = Math.max(1, ...(data.topBrands || []).map((x) => x.amount));
                        const colors = ["#8B5CF6", "#2563EB", "#22C55E", "#F97316", "#FDBA74", "#94A3B8"];
                        return (
                          <div className="split-row" key={b.brand}>
                            <div className="split-row-top">
                              <span>{b.brand} ({b.quantity})</span>
                              <strong>{money(b.amount)}</strong>
                            </div>
                            <div className="split-track" style={{ height: "6px" }}>
                              <div
                                className="split-fill"
                                style={{
                                  width: `${Math.round((b.amount / maxBrand) * 100)}%`,
                                  background: colors[idx % colors.length],
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>

              <section className="card">
              <div className="card-header">
                <div>
                  <h2>Top Selling Products</h2>
                  <p>By quantity sold from {data.from} to {data.to}</p>
                </div>
              </div>
              {(data.topProducts || []).length === 0 ? (
                <EmptyState icon={<Smartphone size={28} strokeWidth={1.8} />} message="No products sold in this date range." />
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table className="mobile-stack-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                    <thead>
                      <tr style={{ background: "var(--bg-muted)", textAlign: "left" }}>
                        <th style={{ padding: "10px" }}>Product</th>
                        <th style={{ padding: "10px" }}>Code</th>
                        <th style={{ padding: "10px" }}>Qty Sold</th>
                        <th style={{ padding: "10px" }}>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(data.topProducts || []).map((item) => (
                        <tr key={item.product_id} style={{ borderTop: "1px solid var(--border-color)" }}>
                          <td data-label="Product" style={{ padding: "10px" }}>
                            <strong>{item.product_name}</strong>
                          </td>
                          <td data-label="Code" style={{ padding: "10px" }}>{item.product_code || "—"}</td>
                          <td data-label="Qty Sold" style={{ padding: "10px", fontWeight: 700 }}>{item.quantity}</td>
                          <td data-label="Amount" style={{ padding: "10px", fontWeight: 700 }}>{money(item.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            </>
          )}
        </>
      )}

      {!loading && !data && <TableSkeleton rows={4} />}
    </div>
  );
}
