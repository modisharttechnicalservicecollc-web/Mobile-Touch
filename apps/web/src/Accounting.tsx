import { useEffect, useState } from "react";
import { apiFetch } from "./lib/api";
import { accountingFilterLabel, downloadAccountingExcel, printAccountingPdf } from "./accountingExport";
import "./Accounting.css";

type Branch = {
  branch_id: string;
  branch_code: string;
  branch_name: string;
  is_active: boolean;
  completed_bills: number;
  cancelled_bills: number;
  sales_total: number;
  expenses_total: number;
  pre_cost_balance: number;
};
type CategoryTotal = { category_id: string | null; category_name: string; total: number; count: number };
type Report = {
  summary: {
    completed_sales: number;
    completed_bills: number;
    cancelled_bills: number;
    expenses: number;
    pre_cost_balance: number;
  };
  available_branches: Array<{ id: string; branch_code: string; branch_name: string; is_active: boolean }>;
  branches: Branch[];
  expense_categories: CategoryTotal[];
};

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
const monthStart = () => `${today().slice(0, 8)}01`;
const money = (value: number) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", maximumFractionDigits: 2,
}).format(Number(value) || 0);

export default function Accounting() {
  const [report, setReport] = useState<Report | null>(null);
  const [branches, setBranches] = useState<Report["available_branches"]>([]);
  const [branchId, setBranchId] = useState("");
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function loadReport() {
      await Promise.resolve();
      if (!active) return;
      setLoading(true);
      setError("");
      try {
        if (!from || !to) throw new Error("Choose both a start date and an end date.");
        if (from > to) throw new Error("Start date must be on or before end date.");
        const params = new URLSearchParams({ from, to });
        if (branchId) params.set("branch_id", branchId);
        const result = await apiFetch<Report>(
          `/api/accounting?${params.toString()}`
        );
        if (!active) return;
        setReport(result);
        setBranches(result.available_branches || []);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Unable to load accounting report.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadReport();
    return () => { active = false; };
  }, [branchId, from, to]);

  const summary = report?.summary;
  const selectedBranch = branches.find((branch) => branch.id === branchId);
  const branchLabel = accountingFilterLabel(selectedBranch?.branch_name || "", selectedBranch?.branch_code || "");

  function exportExcel() {
    if (!report) return;
    downloadAccountingExcel(report, { from, to, branchLabel });
  }

  function exportPdf() {
    if (!report) return;
    try {
      setError("");
      printAccountingPdf(report, { from, to, branchLabel });
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : "Unable to prepare the PDF report.");
    }
  }

  const cards = [
    { label: "Completed Sales", value: money(summary?.completed_sales || 0), tone: "accounting-blue" },
    { label: "Recorded Expenses", value: money(summary?.expenses || 0), tone: "accounting-orange" },
    { label: "Profit / Loss*", value: money(summary?.pre_cost_balance || 0), tone: "accounting-green" },
    { label: "Completed Bills", value: (summary?.completed_bills || 0).toLocaleString("en-IN"), tone: "accounting-purple" },
    { label: "Cancelled Bills", value: (summary?.cancelled_bills || 0).toLocaleString("en-IN"), tone: "accounting-red" },
  ];

  return (
    <div className="accounting-page">
      <div className="accounting-heading">
        <div><h1>Accounting</h1><p>Review sales and recorded expenses across your branches.</p></div>
        <span className="accounting-owner-badge">OWNER ACCESS</span>
      </div>

      <section className="accounting-panel accounting-filters">
        <label>Branch
          <select value={branchId} onChange={(event) => setBranchId(event.target.value)}>
            <option value="">All branches</option>
            {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.branch_name} ({branch.branch_code})</option>)}
          </select>
        </label>
        <label>From date<input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} /></label>
        <label>To date<input type="date" value={to} min={from || undefined} max={today()} onChange={(event) => setTo(event.target.value)} /></label>
        <div className="accounting-period">Report period: <strong>{from} to {to}</strong></div>
      </section>

      <div className="accounting-export-actions">
        <p>Export the report using the selected date range and branch.</p>
        <div>
          <button type="button" className="accounting-export-secondary" disabled={loading || !report} onClick={exportPdf}>Print / Save PDF</button>
          <button type="button" className="accounting-export-primary" disabled={loading || !report} onClick={exportExcel}>Download Excel</button>
        </div>
        <small>For PDF, choose “Save as PDF” in your browser’s print window.</small>
      </div>

      {error && <div className="accounting-alert" role="alert">{error}</div>}

      <section className="accounting-cards" aria-busy={loading}>
        {cards.map((card) => <div className={`accounting-stat ${card.tone}`} key={card.label}>
          <span>{card.label}</span><strong>{loading ? "—" : card.value}</strong>
        </div>)}
      </section>

      <section className="accounting-panel">
        <div className="accounting-section-heading"><div><h2>Branch Summary</h2><p>Completed sales and recorded expenses for the selected period.</p></div></div>
        {loading ? <div className="accounting-empty">Loading accounting report…</div> : !report?.branches.length ? <div className="accounting-empty">No accounting activity found for this period.</div> : (
          <div className="accounting-table-wrap"><table className="accounting-table">
            <thead><tr><th>Branch</th><th>Completed Bills</th><th>Cancelled Bills</th><th>Sales</th><th>Expenses</th><th>Profit / Loss*</th></tr></thead>
            <tbody>{report.branches.map((branch) => <tr key={branch.branch_id}>
              <td><strong>{branch.branch_name}</strong><small>{branch.branch_code}{branch.is_active ? "" : " · Inactive"}</small></td>
              <td>{branch.completed_bills.toLocaleString("en-IN")}</td>
              <td>{branch.cancelled_bills.toLocaleString("en-IN")}</td>
              <td>{money(branch.sales_total)}</td>
              <td>{money(branch.expenses_total)}</td>
              <td><strong>{money(branch.pre_cost_balance)}</strong></td>
            </tr>)}</tbody>
          </table></div>
        )}
      </section>

      <section className="accounting-panel">
        <div className="accounting-section-heading"><div><h2>Expenses by Category</h2><p>Recorded expenses grouped by their category.</p></div></div>
        {loading ? <div className="accounting-empty">Loading expense details…</div> : !report?.expense_categories.length ? <div className="accounting-empty">No recorded expenses in this period.</div> : (
          <div className="accounting-table-wrap"><table className="accounting-table accounting-category-table">
            <thead><tr><th>Category</th><th>Entries</th><th>Total</th></tr></thead>
            <tbody>{report.expense_categories.map((category) => <tr key={category.category_id || "uncategorized"}><td>{category.category_name}</td><td>{category.count.toLocaleString("en-IN")}</td><td><strong>{money(category.total)}</strong></td></tr>)}</tbody>
          </table></div>
        )}
      </section>

      <div className="accounting-note">
        <strong>*Current formula:</strong> Profit / Loss = completed sales − recorded expenses. Product purchase cost is not included yet because the current sales records do not link a sold item to its purchase cost. Once actual product costs are recorded and linked to sales, the calculation can subtract those costs too.
      </div>
    </div>
  );
}
