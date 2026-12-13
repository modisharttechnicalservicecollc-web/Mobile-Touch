import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "./lib/api";
import { downloadXlsxWorkbook, type XlsxSheet } from "./accountingExport";
import { CardSkeleton, TableSkeleton } from "./components/ui/Skeleton";

type Preset = "today" | "7d" | "30d" | "month" | "custom";

type ReportResponse = {
  from: string;
  to: string;
  summary: {
    totalSales: number;
    totalBills: number;
    grossProfit: number;
    excludedProfitItemCount: number;
    totalExpenses: number;
  };
  dailySeries: Array<{
    date: string;
    label: string;
    sales: number;
    bills: number;
    profit: number;
  }>;
  expensesByCategory: Array<{
    category_name: string;
    amount: number;
    count: number;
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

export default function Reports({ role = "admin" }: { role?: string }) {
  const [preset, setPreset] = useState<Preset>("7d");
  const [fromDate, setFromDate] = useState(() => localIsoDate(-6));
  const [toDate, setToDate] = useState(() => localIsoDate(0));
  const [branchId, setBranchId] = useState("");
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
      if (role === "owner" && branchId) {
        params.set("branch_id", branchId);
      }
      const res = await apiFetch<ReportResponse>(`/api/reports/overview?${params.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load reports.");
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, branchId, role]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadReport();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadReport]);

  function exportExcel() {
    if (!data) return;
    const sheets: XlsxSheet[] = [
      {
        name: "Summary",
        rows: [
          ["Mobile Touch Business Report", `${data.from} to ${data.to}`],
          ["Total Sales", data.summary.totalSales],
          ["Total Bills", data.summary.totalBills],
          ["Gross Profit", data.summary.grossProfit],
          ["Total Expenses", data.summary.totalExpenses],
        ],
      },
      {
        name: "Daily Breakdown",
        rows: [
          ["Date", "Bills", "Sales", "Gross Profit"],
          ...data.dailySeries.map((d) => [d.date, d.bills, d.sales, d.profit]),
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
    ...(data?.dailySeries || []).flatMap((d) => [d.sales, Math.max(0, d.profit)])
  );
  const maxBills = Math.max(1, ...(data?.dailySeries || []).map((d) => d.bills));
  const maxExpense = Math.max(1, ...(data?.expensesByCategory || []).map((c) => c.amount));

  return (
    <div className="module-page">
      <div className="module-card">
        <div className="module-heading" style={{ flexWrap: "wrap" }}>
          <div>
            <h2>Business Reports</h2>
            <p>Sales, bills, gross profit, and expenses by category</p>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="module-secondary"
              disabled={loading}
              onClick={() => void loadReport()}
            >
              {loading ? "Loading..." : "↻ Refresh"}
            </button>
            <button
              type="button"
              className="module-primary"
              disabled={loading || !data}
              onClick={exportExcel}
            >
              Export to Excel
            </button>
          </div>
        </div>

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

          <label>
            From
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setPreset("custom");
                setFromDate(e.target.value);
              }}
            />
          </label>

          <label>
            To
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setPreset("custom");
                setToDate(e.target.value);
              }}
            />
          </label>

          {role === "owner" && (data?.branches || []).length > 0 && (
            <label>
              Branch
              <select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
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
            <div className="stat-card">
              <p>Total Sales</p>
              <h2>{money(data.summary.totalSales)}</h2>
            </div>
            <div className="stat-card">
              <p>Total Bills</p>
              <h2>{data.summary.totalBills.toLocaleString("en-IN")}</h2>
            </div>
            <div className="stat-card">
              <p>Gross Profit</p>
              <h2>{money(data.summary.grossProfit)}</h2>
              {data.summary.excludedProfitItemCount > 0 && (
                <small>
                  Excludes {data.summary.excludedProfitItemCount}{" "}
                  {data.summary.excludedProfitItemCount === 1 ? "item" : "items"} without cost
                </small>
              )}
            </div>
            <div className="stat-card">
              <p>Total Expenses</p>
              <h2>{money(data.summary.totalExpenses)}</h2>
            </div>
          </div>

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
                <div className="empty-state">No sales recorded for this range.</div>
              ) : (
                <div className="chart-bars svp-bars">
                  {data.dailySeries.slice(-14).map((d) => {
                    const salesH = Math.max(4, Math.round((d.sales / maxDailySales) * 100));
                    const profitH = Math.max(4, Math.round((Math.max(0, d.profit) / maxDailySales) * 100));
                    return (
                      <div key={d.date} className="chart-bar-col" title={`${d.date}: Sales ${money(d.sales)} · Profit ${money(d.profit)}`}>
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
                  <h2>Bills Count</h2>
                  <p>Completed bills per day</p>
                </div>
              </div>
              {data.dailySeries.length === 0 ? (
                <div className="empty-state">No bills recorded for this range.</div>
              ) : (
                <div className="chart-bars">
                  {data.dailySeries.slice(-14).map((d) => {
                    const isEmpty = d.bills <= 0;
                    return (
                      <div key={d.date} className="chart-bar-col" title={`${d.date}: ${d.bills} bills`}>
                        <div
                          className={`chart-bar-fill ${isEmpty ? "chart-bar-empty" : ""}`}
                          style={isEmpty ? undefined : { height: `${Math.max(4, Math.round((d.bills / maxBills) * 100))}%` }}
                        />
                        <span className="chart-bar-label">{d.label}</span>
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
                <h2>Expenses by Category</h2>
                <p>Breakdown for {data.from} to {data.to}</p>
              </div>
            </div>
            {data.expensesByCategory.length === 0 ? (
              <div className="empty-state">No expenses recorded in this date range.</div>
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
        </>
      )}

      {!loading && !data && <TableSkeleton rows={4} />}
    </div>
  );
}
