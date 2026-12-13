import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { apiFetch } from "./lib/api";
import { getCached, setCached, invalidateCache } from "./lib/clientCache";
import { TableSkeleton } from "./components/ui/Skeleton";
import { ShinyButton } from "./components/ui/ShinyButton";
import {
  EXPENSE_PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  formatPaymentMethod,
  type ExpensePaymentMethod,
} from "./constants/paymentMethods";
import "./Modules.css";

type Branch = { id: string; branch_code: string; branch_name: string };
type Category = { id: string; category_name: string };
type Expense = {
  id: string;
  branch_id: string;
  category_id: string | null;
  expense_title: string;
  amount: number | string;
  expense_date: string;
  payment_method: string | null;
  notes: string | null;
  created_at: string;
};
type ExpenseForm = {
  branch_id: string;
  category_id: string;
  expense_title: string;
  amount: string;
  expense_date: string;
  payment_method: ExpensePaymentMethod;
  notes: string;
};

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const money = (value: number | string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number(value) || 0);

export default function Expenses({
  role,
  branchId,
  selectedBranchId,
  onSelectBranchId,
}: {
  role: "owner" | "admin";
  branchId: string | null;
  selectedBranchId?: string;
  onSelectBranchId?: (branchId: string) => void;
}) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [localBranch, setLocalBranch] = useState(branchId || "");
  const selectedBranch =
    role === "owner" && selectedBranchId !== undefined
      ? selectedBranchId
      : localBranch;
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [form, setForm] = useState<ExpenseForm>({
    branch_id: branchId || "",
    category_id: "",
    expense_title: "",
    amount: "",
    expense_date: today(),
    payment_method: "cash",
    notes: "",
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [allCategories, setAllCategories] = useState<Array<Category & { is_active?: boolean }>>([]);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [categorySaving, setCategorySaving] = useState(false);

  const loadExpenses = useCallback(async () => {
    try {
      await Promise.resolve();
      const params = new URLSearchParams();
      if (selectedBranch) params.set("branch_id", selectedBranch);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      const cacheKey = `expenses:${params.toString()}`;
      const cached = getCached<{
        expenses: Expense[];
        branches: Branch[];
        categories: Category[];
      }>(cacheKey);
      if (cached) {
        setExpenses(cached.expenses || []);
        setBranches(cached.branches || []);
        setCategories(cached.categories || []);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError("");

      const result = await apiFetch<{
        expenses: Expense[];
        branches: Branch[];
        categories: Category[];
      }>(`/api/expenses?${params.toString()}`);
      setCached(cacheKey, result);

      setExpenses(result.expenses || []);
      setBranches(result.branches || []);
      setCategories(result.categories || []);
      if (role !== "owner" && !selectedBranch) {
        const defaultBranch = branchId || result.branches?.[0]?.id || "";
        setLocalBranch(defaultBranch);
        setForm((current) => ({ ...current, branch_id: defaultBranch }));
      } else if (role === "owner" && result.branches?.length) {
        setForm((current) => ({
          ...current,
          branch_id:
            selectedBranch ||
            current.branch_id ||
            result.branches[0]?.id ||
            "",
        }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load expenses.");
    } finally {
      setLoading(false);
    }
  }, [branchId, from, role, selectedBranch, to]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadExpenses();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadExpenses]);

  const total = useMemo(
    () => expenses.reduce((sum, item) => sum + Number(item.amount || 0), 0),
    [expenses],
  );

  async function loadAllCategories() {
    try {
      const res = await apiFetch<{ categories: Array<Category & { is_active?: boolean }> }>(
        "/api/expenses/categories"
      );
      setAllCategories(res.categories || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load categories.");
    }
  }

  async function handleAddCategory(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    try {
      setCategorySaving(true);
      setError("");
      await apiFetch("/api/expenses/categories", {
        method: "POST",
        body: JSON.stringify({ category_name: newCategoryName.trim() }),
      });
      setNewCategoryName("");
      await Promise.all([loadAllCategories(), loadExpenses()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to add category.");
    } finally {
      setCategorySaving(false);
    }
  }

  async function handleToggleCategory(cat: Category & { is_active?: boolean }) {
    try {
      setCategorySaving(true);
      await apiFetch(`/api/expenses/categories/${cat.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: cat.is_active === false }),
      });
      await Promise.all([loadAllCategories(), loadExpenses()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update category.");
    } finally {
      setCategorySaving(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (Number(form.amount) <= 0 || !Number.isFinite(Number(form.amount))) {
      setError("Amount zero se zyada hona chahiye.");
      return;
    }

    try {
      setSaving(true);
      await apiFetch("/api/expenses", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          branch_id: role === "admin" ? branchId : form.branch_id,
          category_id: form.category_id || null,
        }),
      });

      setMessage("Expense saved successfully.");
      invalidateCache("expenses");
      invalidateCache("dashboard");
      setForm((current) => ({ ...current, expense_title: "", amount: "", notes: "", category_id: "", expense_date: today(), payment_method: "cash" }));
      await loadExpenses();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save expense.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="module-page">
      <section className="module-card">
        <div className="module-heading">
          <div><h2>Record an Expense</h2><p>Enter the expense details and assign them to a branch.</p></div>
          <button
            type="button"
            className="module-secondary"
            onClick={() => {
              const next = !showCategoryManager;
              setShowCategoryManager(next);
              if (next) void loadAllCategories();
            }}
          >
            {showCategoryManager ? "Close Categories" : "Manage categories"}
          </button>
        </div>
        {showCategoryManager && (
          <div style={{ marginBottom: "18px", padding: "14px", borderRadius: "10px", border: "1px solid var(--border-color, #e2e8f0)", background: "var(--bg-muted, #f8fafc)" }}>
            <form onSubmit={handleAddCategory} style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "12px" }}>
              <input
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="New expense category..."
                minLength={2}
                maxLength={100}
                required
                style={{ flex: "1 1 200px", padding: "8px 10px", borderRadius: "7px", border: "1px solid var(--border-color, #cbd5e1)" }}
              />
              <button type="submit" className="module-primary" disabled={categorySaving}>
                {categorySaving ? "Saving..." : "+ Add Category"}
              </button>
            </form>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {allCategories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className="module-secondary"
                  disabled={categorySaving}
                  onClick={() => void handleToggleCategory(cat)}
                  style={{ opacity: cat.is_active === false ? 0.55 : 1 }}
                  title={cat.is_active === false ? "Click to activate" : "Click to deactivate"}
                >
                  {cat.category_name} {cat.is_active === false ? "(Inactive)" : "✓"}
                </button>
              ))}
            </div>
          </div>
        )}
        <form className="module-form" onSubmit={handleSubmit}>
          <label>Expense title<input required minLength={2} maxLength={120} value={form.expense_title} onChange={(e) => setForm({ ...form, expense_title: e.target.value })} placeholder="For example: Electricity bill" /></label>
          <label>Amount (₹)<input required type="number" min="0.01" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="0.00" /></label>
          <label>Category<select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}><option value="">Select a category (optional)</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.category_name}</option>)}</select></label>
          <label>Date<input required type="date" value={form.expense_date} onChange={(e) => setForm({ ...form, expense_date: e.target.value })} /></label>
          <label>Payment method<select required value={form.payment_method} onChange={(e) => setForm({ ...form, payment_method: e.target.value as ExpensePaymentMethod })}>{EXPENSE_PAYMENT_METHODS.map((method) => <option key={method} value={method}>{PAYMENT_METHOD_LABELS[method]}</option>)}</select></label>
          {role === "owner" && <label>Branch<select required value={form.branch_id} onChange={(e) => setForm({ ...form, branch_id: e.target.value })}><option value="">Select a branch</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.branch_name} ({branch.branch_code})</option>)}</select></label>}
          <label className="module-wide">Notes<textarea rows={2} maxLength={1000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Optional details" /></label>
          <div className="module-wide module-actions"><ShinyButton type="submit" disabled={saving}>{saving ? "Saving…" : "Save Expense"}</ShinyButton></div>
        </form>
      </section>

      <section className="module-card">
        <div className="module-heading module-heading-wrap">
          <div><h2>Expense History</h2><p>Review expenses recorded for your branches.</p></div>
          <div className="module-total"><small>Total for selected filters</small><strong>{money(total)}</strong></div>
        </div>
        <div className="module-filters">
          {role === "owner" && <label>Branch<select value={selectedBranch} onChange={(e) => { const next = e.target.value; setLocalBranch(next); onSelectBranchId?.(next); setForm((current) => ({ ...current, branch_id: next || current.branch_id })); }}><option value="">All branches</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.branch_name}</option>)}</select></label>}
          <label>From date<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>To date<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <button type="button" className="module-secondary" onClick={() => { setFrom(""); setTo(""); }}>Clear dates</button>
        </div>
        {error && <div className="module-alert module-error">{error}</div>}
        {message && <div className="module-alert module-success">{message}</div>}
        {loading && expenses.length === 0 ? <TableSkeleton rows={5} /> : expenses.length === 0 ? <p className="module-empty">No expenses found for the selected filters.</p> : (
          <div className="module-table-wrap"><table className="module-table mobile-stack-table"><thead><tr><th>Date</th><th>Expense</th><th>Category</th><th>Payment</th><th>Branch</th><th>Notes</th><th>Amount</th></tr></thead><tbody>
            {expenses.map((expense) => <tr key={expense.id}><td data-label="Date">{new Date(`${expense.expense_date}T00:00:00`).toLocaleDateString("en-IN")}</td><td data-label="Expense">{expense.expense_title}</td><td data-label="Category">{categories.find((category) => category.id === expense.category_id)?.category_name || "—"}</td><td data-label="Payment">{formatPaymentMethod(expense.payment_method)}</td><td data-label="Branch">{branches.find((branch) => branch.id === expense.branch_id)?.branch_name || "—"}</td><td data-label="Notes">{expense.notes || "—"}</td><td data-label="Amount"><strong>{money(expense.amount)}</strong></td></tr>)}
          </tbody></table></div>
        )}
      </section>
    </div>
  );
}
