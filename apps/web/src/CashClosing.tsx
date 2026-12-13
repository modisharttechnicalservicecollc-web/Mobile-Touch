import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { apiFetch } from "./lib/api";
import { readLastSingleBranch } from "./lib/branchSelection";
import {
  PAYMENT_METHOD_LABELS,
  SALE_PAYMENT_METHODS,
} from "./constants/paymentMethods";
import "./Modules.css";

type Branch = { id: string; branch_code: string; branch_name: string };

type LiveSummary = {
  closing_date: string;
  cash_sales_total: number;
  cash_refunds_total: number;
  cash_expenses_total: number;
  other_expenses_total: number;
  unclassified_expenses_total: number;
  unknown_method_expenses?: Array<{
    id: string;
    expense_title: string;
    amount: number;
  }>;
  payment_breakdown: Record<string, number>;
  snapshot_sale_count: number;
  snapshot_cancelled_count: number;
  snapshot_expense_count: number;
};

type CashClosingRecord = {
  id: string;
  branch_id: string;
  closing_date: string;
  opening_float: number | string;
  counted_cash: number | string;
  cash_left_in_drawer: number | string;
  cash_handed_over: number | string;
  expected_cash: number | string;
  variance: number | string;
  cash_sales_total: number | string;
  cash_refunds_total: number | string;
  cash_expenses_total: number | string;
  payment_breakdown: Record<string, number>;
  snapshot_sale_count: number;
  snapshot_cancelled_count: number;
  snapshot_expense_count: number;
  notes: string | null;
  submitted_at: string;
  updated_at: string | null;
  branches?: { branch_code: string; branch_name: string } | null;
};

type SummaryResponse = {
  branches: Branch[];
  branch_id: string | null;
  closing_date: string;
  is_future_date?: boolean;
  earlier_unclosed_days?: string[];
  default_opening_float: number;
  live_summary: LiveSummary | null;
  existing_closing: CashClosingRecord | null;
  changed_after_closing: boolean;
};

function todayInBusinessTz(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

const money = (value: number | string | null | undefined) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    Number(value) || 0
  );

const round2 = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

export default function CashClosing({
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
  const [branches, setBranches] = useState<Branch[]>([]);
  const [localBranch, setLocalBranch] = useState(() =>
    role === "owner"
      ? selectedBranchId || readLastSingleBranch() || branchId || ""
      : branchId || ""
  );
  const selectedBranch =
    role === "owner" && selectedBranchId ? selectedBranchId : localBranch;
  const [selectedDate, setSelectedDate] = useState(todayInBusinessTz);
  const [liveSummary, setLiveSummary] = useState<LiveSummary | null>(null);
  const [existingClosing, setExistingClosing] =
    useState<CashClosingRecord | null>(null);
  const [changedAfterClosing, setChangedAfterClosing] = useState(false);
  const [isFutureDate, setIsFutureDate] = useState(false);
  const [earlierUnclosedDays, setEarlierUnclosedDays] = useState<string[]>([]);

  const [openingFloat, setOpeningFloat] = useState("0");
  const [countedCash, setCountedCash] = useState("");
  const [cashLeftInDrawer, setCashLeftInDrawer] = useState("0");
  const [cashHandedOver, setCashHandedOver] = useState("0");
  const [notes, setNotes] = useState("");
  const [editing, setEditing] = useState(false);

  const [history, setHistory] = useState<CashClosingRecord[]>([]);
  const [localHistoryBranch, setLocalHistoryBranch] = useState(branchId || "");
  const historyBranch =
    role === "owner" && selectedBranchId !== undefined
      ? selectedBranchId
      : localHistoryBranch;
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadSummary = useCallback(async () => {
    try {
      await Promise.resolve();
      setLoading(true);
      setError("");

      const params = new URLSearchParams();
      if (selectedBranch) params.set("branch_id", selectedBranch);
      if (selectedDate) params.set("date", selectedDate);

      const result = await apiFetch<SummaryResponse>(
        `/api/cash-closings/summary?${params.toString()}`
      );

      setBranches(result.branches || []);
      if (!selectedBranch && result.branch_id) {
        setLocalBranch(result.branch_id);
      }
      setLiveSummary(result.live_summary || null);
      setExistingClosing(result.existing_closing || null);
      setChangedAfterClosing(Boolean(result.changed_after_closing));
      setIsFutureDate(Boolean(result.is_future_date));
      setEarlierUnclosedDays(result.earlier_unclosed_days || []);
      setEditing(false);

      if (result.existing_closing) {
        const c = result.existing_closing;
        setOpeningFloat(String(Number(c.opening_float || 0)));
        setCountedCash(String(Number(c.counted_cash || 0)));
        setCashLeftInDrawer(String(Number(c.cash_left_in_drawer || 0)));
        setCashHandedOver(String(Number(c.cash_handed_over || 0)));
        setNotes(c.notes || "");
      } else {
        setOpeningFloat(String(Number(result.default_opening_float || 0)));
        setCountedCash("");
        setCashLeftInDrawer("0");
        setCashHandedOver("0");
        setNotes("");
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load cash closing summary."
      );
    } finally {
      setLoading(false);
    }
  }, [selectedBranch, selectedDate]);

  const loadHistory = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (role === "owner" && historyBranch) {
        params.set("branch_id", historyBranch);
      } else if (role === "admin" && branchId) {
        params.set("branch_id", branchId);
      }
      const result = await apiFetch<{ closings: CashClosingRecord[] }>(
        `/api/cash-closings?${params.toString()}`
      );
      setHistory(result.closings || []);
    } catch {
      // History error is surfaced via main summary error if applicable
    }
  }, [branchId, historyBranch, role]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSummary();
      void loadHistory();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadSummary, loadHistory]);

  const displaySales = existingClosing
    ? Number(existingClosing.cash_sales_total)
    : Number(liveSummary?.cash_sales_total || 0);
  const displayRefunds = existingClosing
    ? Number(existingClosing.cash_refunds_total)
    : Number(liveSummary?.cash_refunds_total || 0);
  const displayExpenses = existingClosing
    ? Number(existingClosing.cash_expenses_total)
    : Number(liveSummary?.cash_expenses_total || 0);
  const displayBreakdown =
    existingClosing?.payment_breakdown ||
    liveSummary?.payment_breakdown ||
    {};

  const computedExpectedCash = useMemo(() => {
    const floatVal = Number(openingFloat) || 0;
    return round2(floatVal + displaySales - displayRefunds - displayExpenses);
  }, [openingFloat, displaySales, displayRefunds, displayExpenses]);

  const computedVariance = useMemo(() => {
    if (countedCash === "" && !existingClosing) return 0;
    return round2((Number(countedCash) || 0) - computedExpectedCash);
  }, [countedCash, computedExpectedCash, existingClosing]);

  const isReadOnly = Boolean(existingClosing) && !(role === "owner" && editing);
  const varianceNonZero = Math.abs(computedVariance) > 0.009;

  function handleCountedChange(value: string) {
    setCountedCash(value);
    const counted = Number(value);
    const left = Number(cashLeftInDrawer) || 0;
    if (Number.isFinite(counted) && counted >= left) {
      setCashHandedOver(String(round2(counted - left)));
    }
  }

  function handleLeftChange(value: string) {
    setCashLeftInDrawer(value);
    const counted = Number(countedCash);
    const left = Number(value) || 0;
    if (Number.isFinite(counted) && counted >= left) {
      setCashHandedOver(String(round2(counted - left)));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");

    const counted = round2(Number(countedCash));
    const floatVal = round2(Number(openingFloat));
    const left = round2(Number(cashLeftInDrawer));
    const handed = round2(Number(cashHandedOver));

    if (
      !Number.isFinite(counted) ||
      !Number.isFinite(floatVal) ||
      !Number.isFinite(left) ||
      !Number.isFinite(handed)
    ) {
      setError("Please enter valid cash amounts.");
      return;
    }

    if (Math.abs(counted - round2(left + handed)) > 0.009) {
      setError(
        "Counted cash must equal Cash left in drawer plus Cash handed over."
      );
      return;
    }

    if (varianceNonZero && !notes.trim()) {
      setError("A note explaining the variance is required when variance is not zero.");
      return;
    }

    try {
      setSaving(true);
      if (existingClosing && role === "owner" && editing) {
        await apiFetch(`/api/cash-closings/${existingClosing.id}`, {
          method: "PUT",
          body: JSON.stringify({
            opening_float: floatVal,
            counted_cash: counted,
            cash_left_in_drawer: left,
            cash_handed_over: handed,
            notes: notes.trim() || null,
          }),
        });
        setMessage("Cash closing updated and logged to audit trail.");
      } else {
        await apiFetch("/api/cash-closings", {
          method: "POST",
          body: JSON.stringify({
            branch_id: role === "admin" ? branchId : selectedBranch,
            closing_date: selectedDate,
            opening_float: floatVal,
            counted_cash: counted,
            cash_left_in_drawer: left,
            cash_handed_over: handed,
            notes: notes.trim() || null,
          }),
        });
        setMessage("End-of-day cash closing submitted.");
      }

      await Promise.all([loadSummary(), loadHistory()]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save cash closing."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="module-page">
      <section className="module-card">
        <div className="module-heading module-heading-wrap">
          <div>
            <h2>End-of-Day Cash Closing</h2>
            <p>
              Reconcile daily drawer cash (completed cash sales minus cash refunds and cash expenses).
            </p>
          </div>
          {existingClosing && (
            <span
              style={{
                padding: "6px 12px",
                borderRadius: "20px",
                fontWeight: 700,
                fontSize: "12px",
                background: "#dcfce7",
                color: "#166534",
              }}
            >
              SUBMITTED
            </span>
          )}
        </div>

        <div className="module-filters">
          {role === "owner" && (
            <label>
              Branch
              <select
                value={selectedBranch}
                onChange={(e) => {
                  const next = e.target.value;
                  setLocalBranch(next);
                  onSelectBranchId?.(next);
                }}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.branch_name} ({b.branch_code})
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Business Date
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
            />
          </label>
        </div>

        {isFutureDate && (
          <div className="module-alert module-error">
            Cash closings cannot be submitted for a future date ({selectedDate}).
          </div>
        )}

        {earlierUnclosedDays.length > 0 && (
          <div
            className="module-alert"
            style={{
              background: "#fff7ed",
              color: "#9a3412",
              border: "1px solid #fb923c",
            }}
          >
            <strong>Earlier unclosed days:</strong>{" "}
            {earlierUnclosedDays.map((day, index) => (
              <span key={day}>
                {index > 0 ? ", " : ""}
                <button
                  type="button"
                  onClick={() => setSelectedDate(day)}
                  style={{
                    background: "none",
                    border: "none",
                    padding: 0,
                    color: "#9a3412",
                    textDecoration: "underline",
                    cursor: "pointer",
                    fontWeight: 700,
                  }}
                >
                  {day}
                </button>
              </span>
            ))}
          </div>
        )}

        {changedAfterClosing && existingClosing && liveSummary && (
          <div
            className="module-alert"
            style={{
              background: "#fef3c7",
              color: "#92400e",
              border: "1px solid #f59e0b",
            }}
          >
            <strong>Changed after closing:</strong> Sales or expenses for{" "}
            {existingClosing.closing_date} changed after this closing was
            submitted. Saved snapshot remains locked (Cash sales:{" "}
            {money(existingClosing.cash_sales_total)}, Refunds:{" "}
            {money(existingClosing.cash_refunds_total)}, Expenses:{" "}
            {money(existingClosing.cash_expenses_total)}). Current live totals:
            Cash sales {money(liveSummary.cash_sales_total)}, Refunds{" "}
            {money(liveSummary.cash_refunds_total)}, Expenses{" "}
            {money(liveSummary.cash_expenses_total)}.
          </div>
        )}

        {error && <div className="module-alert module-error">{error}</div>}
        {message && <div className="module-alert module-success">{message}</div>}

        {loading ? (
          <p className="module-empty">Loading cash summary…</p>
        ) : (
          <>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                gap: "12px",
                margin: "14px 0",
              }}
            >
              <div className="module-total">
                <small>Opening Float</small>
                <strong>{money(openingFloat)}</strong>
              </div>
              <div className="module-total">
                <small>Completed Cash Sales</small>
                <strong>+ {money(displaySales)}</strong>
              </div>
              <div className="module-total">
                <small>Cash Refunds (Cancelled Today)</small>
                <strong>- {money(displayRefunds)}</strong>
              </div>
              <div className="module-total">
                <small>Cash Expenses</small>
                <strong>- {money(displayExpenses)}</strong>
              </div>
              <div className="module-total" style={{ borderColor: "#243e70" }}>
                <small>Expected Cash in Drawer</small>
                <strong>{money(computedExpectedCash)}</strong>
              </div>
            </div>

            <div
              style={{
                padding: "12px",
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
                borderRadius: "8px",
                marginBottom: "16px",
              }}
            >
              <strong style={{ fontSize: "13px", color: "#334155" }}>
                Completed Sales by Payment Method (for information)
              </strong>
              <div
                style={{
                  display: "flex",
                  gap: "18px",
                  flexWrap: "wrap",
                  marginTop: "8px",
                  fontSize: "13px",
                }}
              >
                {SALE_PAYMENT_METHODS.map((method) => (
                  <span key={method}>
                    {PAYMENT_METHOD_LABELS[method]}:{" "}
                    <strong>{money(displayBreakdown[method] || 0)}</strong>
                  </span>
                ))}
              </div>
              {liveSummary &&
                (liveSummary.other_expenses_total > 0 ||
                  liveSummary.unclassified_expenses_total > 0) && (
                  <p style={{ margin: "8px 0 0", fontSize: "12px", color: "#64748b" }}>
                    Non-cash expenses ({money(liveSummary.other_expenses_total)})
                    {liveSummary.unclassified_expenses_total > 0
                      ? ` and Unknown method expenses (${money(
                          liveSummary.unclassified_expenses_total
                        )})`
                      : ""}{" "}
                    are kept outside Expected Cash.
                  </p>
                )}
            </div>

            {liveSummary &&
              (liveSummary.unknown_method_expenses?.length || 0) > 0 && (
                <div
                  style={{
                    padding: "12px",
                    background: "#fffbeb",
                    border: "1px solid #fcd34d",
                    borderRadius: "8px",
                    marginBottom: "16px",
                    fontSize: "13px",
                  }}
                >
                  <strong>
                    Unknown method expenses (kept outside Expected Cash — Total:{" "}
                    {money(liveSummary.unclassified_expenses_total)})
                  </strong>
                  <ul style={{ margin: "6px 0 0", paddingLeft: "18px" }}>
                    {liveSummary.unknown_method_expenses?.map((exp) => (
                      <li key={exp.id}>
                        {exp.expense_title}: <strong>{money(exp.amount)}</strong>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

            <form className="module-form" onSubmit={handleSubmit}>
              <label>
                Opening Float (₹)
                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={isReadOnly || saving}
                  value={openingFloat}
                  onChange={(e) => setOpeningFloat(e.target.value)}
                />
              </label>

              <label>
                Counted Cash (₹)
                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={isReadOnly || saving}
                  value={countedCash}
                  onChange={(e) => handleCountedChange(e.target.value)}
                  placeholder="0.00"
                />
              </label>

              <label>
                Cash Left in Drawer (Next Day Float, ₹)
                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={isReadOnly || saving}
                  value={cashLeftInDrawer}
                  onChange={(e) => handleLeftChange(e.target.value)}
                />
              </label>

              <label>
                Cash Handed Over / Deposited (₹)
                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={isReadOnly || saving}
                  value={cashHandedOver}
                  onChange={(e) => setCashHandedOver(e.target.value)}
                />
              </label>

              <label>
                Variance (Counted − Expected)
                <input
                  readOnly
                  value={money(computedVariance)}
                  style={{
                    fontWeight: 700,
                    color: varianceNonZero ? "#b91c1c" : "#166534",
                  }}
                />
              </label>

              <label className="module-wide">
                Notes {varianceNonZero ? "(Required because variance is not zero)" : "(Optional)"}
                <textarea
                  rows={2}
                  maxLength={1000}
                  required={varianceNonZero}
                  disabled={isReadOnly || saving}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={
                    varianceNonZero
                      ? "Explain why counted cash differs from expected cash"
                      : "Optional closing notes"
                  }
                />
              </label>

              <div className="module-wide module-actions">
                {!existingClosing && (
                  <button
                    className="module-primary"
                    type="submit"
                    disabled={saving || isFutureDate}
                  >
                    {saving ? "Submitting…" : "Submit Cash Closing"}
                  </button>
                )}

                {existingClosing && role === "owner" && !editing && (
                  <button
                    type="button"
                    className="module-secondary"
                    onClick={() => setEditing(true)}
                  >
                    Edit Closing (Owner)
                  </button>
                )}

                {existingClosing && role === "owner" && editing && (
                  <>
                    <button
                      className="module-primary"
                      type="submit"
                      disabled={saving}
                    >
                      {saving ? "Saving…" : "Save Changes"}
                    </button>
                    <button
                      type="button"
                      className="module-secondary"
                      onClick={() => {
                        setEditing(false);
                        void loadSummary();
                      }}
                    >
                      Cancel Edit
                    </button>
                  </>
                )}

                {existingClosing && role === "admin" && (
                  <span style={{ fontSize: "13px", color: "#64748b" }}>
                    Closing is locked after submission. Only the owner can edit it.
                  </span>
                )}
              </div>
            </form>
          </>
        )}
      </section>

      <section className="module-card">
        <div className="module-heading module-heading-wrap">
          <div>
            <h2>Cash Closing History</h2>
            <p>Submitted daily closings with variance highlighted.</p>
          </div>
          {role === "owner" && (
            <label>
              Filter Branch{" "}
              <select
                value={historyBranch}
                onChange={(e) => {
                  const next = e.target.value;
                  setLocalHistoryBranch(next);
                  onSelectBranchId?.(next);
                }}
              >
                <option value="">All branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.branch_name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {history.length === 0 ? (
          <p className="module-empty">No cash closings recorded yet.</p>
        ) : (
          <div className="module-table-wrap">
            <table className="module-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Branch</th>
                  <th>Opening</th>
                  <th>Expected</th>
                  <th>Counted</th>
                  <th>Left in Drawer</th>
                  <th>Handed Over</th>
                  <th>Variance</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {history.map((item) => {
                  const v = Number(item.variance || 0);
                  const hasVar = Math.abs(v) > 0.009;
                  return (
                    <tr key={item.id}>
                      <td>{item.closing_date}</td>
                      <td>{item.branches?.branch_name || "—"}</td>
                      <td>{money(item.opening_float)}</td>
                      <td>{money(item.expected_cash)}</td>
                      <td>
                        <strong>{money(item.counted_cash)}</strong>
                      </td>
                      <td>{money(item.cash_left_in_drawer)}</td>
                      <td>{money(item.cash_handed_over)}</td>
                      <td>
                        <span
                          style={{
                            padding: "3px 8px",
                            borderRadius: "12px",
                            fontWeight: 700,
                            fontSize: "12px",
                            background: hasVar ? "#fee2e2" : "#dcfce7",
                            color: hasVar ? "#991b1b" : "#166534",
                          }}
                        >
                          {money(v)}
                        </span>
                      </td>
                      <td>{item.notes || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
