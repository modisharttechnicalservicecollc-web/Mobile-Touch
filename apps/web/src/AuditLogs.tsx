import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "./lib/api";
import { TableSkeleton } from "./components/ui/Skeleton";
import "./Modules.css";

type Branch = { id: string; branch_code: string; branch_name: string };
type UserProfile = { id: string; full_name: string; role: string };
type AuditLogEntry = {
  id: string;
  branch_id: string | null;
  user_id: string | null;
  action: string;
  table_name: string | null;
  record_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
};

export default function AuditLogs({ initialAction = "" }: { initialAction?: string }) {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [actions, setActions] = useState<string[]>([]);

  const [branchId, setBranchId] = useState("");
  const [userId, setUserId] = useState("");
  const [action, setAction] = useState(initialAction);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadLogs = useCallback(async () => {
    try {
      await Promise.resolve();
      setLoading(true);
      setError("");

      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("page_size", "50");
      if (branchId) params.set("branch_id", branchId);
      if (userId) params.set("user_id", userId);
      if (action) params.set("action", action);
      if (from) params.set("from", from);
      if (to) params.set("to", to);

      const result = await apiFetch<{
        logs: AuditLogEntry[];
        total?: number;
        page?: number;
        total_pages?: number;
        branches: Branch[];
        users: UserProfile[];
        actions: string[];
      }>(`/api/audit-logs?${params.toString()}`);

      setLogs(result.logs || []);
      setTotal(Number(result.total ?? result.logs?.length ?? 0));
      setTotalPages(Math.max(1, Number(result.total_pages ?? 1)));
      setBranches(result.branches || []);
      setUsers(result.users || []);
      setActions((current) =>
        Array.from(new Set([...current, ...(result.actions || [])])).sort()
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load audit logs.");
    } finally {
      setLoading(false);
    }
  }, [action, branchId, from, page, to, userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (initialAction) {
        setAction(initialAction);
        setPage(1);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialAction]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadLogs();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadLogs]);

  return (
    <div className="module-page">
      <section className="module-card">
        <div className="module-heading module-heading-wrap">
          <div>
            <h2>Audit Log Viewer</h2>
            <p>Read-only security and operational audit trail across branches.</p>
          </div>
          <div className="module-total">
            <small>Total matching entries</small>
            <strong>{total}</strong>
          </div>
        </div>

        <div className="module-filters">
          <label>
            From date
            <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
          </label>
          <label>
            To date
            <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} />
          </label>
          <label>
            Branch
            <select value={branchId} onChange={(e) => { setBranchId(e.target.value); setPage(1); }}>
              <option value="">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.branch_name} ({b.branch_code})
                </option>
              ))}
            </select>
          </label>
          <label>
            User
            <select value={userId} onChange={(e) => { setUserId(e.target.value); setPage(1); }}>
              <option value="">All users</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name} ({u.role})
                </option>
              ))}
            </select>
          </label>
          <label>
            Action
            <select value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
              <option value="">All actions</option>
              {actions.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className={action === "gst_override" ? "module-primary" : "module-secondary"}
            onClick={() => {
              setAction((current) => (current === "gst_override" ? "" : "gst_override"));
              setPage(1);
            }}
          >
            GST changes
          </button>
          <button
            type="button"
            className="module-secondary"
            onClick={() => {
              setFrom("");
              setTo("");
              setBranchId("");
              setUserId("");
              setAction("");
              setPage(1);
            }}
          >
            Clear filters
          </button>
        </div>

        {error && <div className="module-alert module-error">{error}</div>}

        {loading ? (
          <TableSkeleton rows={6} />
        ) : logs.length === 0 ? (
          <p className="module-empty">No audit log entries match the selected filters.</p>
        ) : (
          <div className="module-table-wrap">
            <table className="module-table">
              <thead>
                <tr>
                  <th>Date & Time (IST)</th>
                  <th>Action</th>
                  <th>User</th>
                  <th>Branch</th>
                  <th>Target</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((entry) => {
                  const user = users.find((u) => u.id === entry.user_id);
                  const branch = branches.find((b) => b.id === entry.branch_id);
                  return (
                    <tr key={entry.id}>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {new Date(entry.created_at).toLocaleString("en-IN", {
                          timeZone: "Asia/Kolkata",
                        })}
                      </td>
                      <td>
                        <span
                          style={{
                            display: "inline-block",
                            padding: "3px 8px",
                            borderRadius: "12px",
                            background: "#eff6ff",
                            color: "#1e3a8a",
                            fontSize: "12px",
                            fontWeight: 700,
                          }}
                        >
                          {entry.action}
                        </span>
                      </td>
                      <td>
                        {user ? `${user.full_name} (${user.role})` : entry.user_id || "—"}
                      </td>
                      <td>{branch ? branch.branch_name : "—"}</td>
                      <td style={{ fontSize: "12px", color: "#475569" }}>
                        {entry.table_name || "—"}
                        {entry.record_id ? (
                          <div style={{ fontSize: "11px", color: "#94a3b8" }}>
                            {entry.record_id}
                          </div>
                        ) : null}
                      </td>
                      <td style={{ maxWidth: "360px" }}>
                        {entry.action === "gst_override" && entry.details ? (
                          <div style={{ fontSize: "12px", display: "grid", gap: "4px" }}>
                            <div>
                              <strong>Invoice:</strong>{" "}
                              {String(entry.details.invoice_number || "—")}
                            </div>
                            {Array.isArray(entry.details.overrides) &&
                              entry.details.overrides.map((ov, idx) => {
                                const o = (ov || {}) as Record<string, unknown>;
                                const prod = String(o.product_name || o.product_code || "Item");
                                const fromText = `${o.from_rate ?? "?"}% ${o.from_mode ?? ""}`.trim();
                                const toText = `${o.to_rate ?? "?"}% ${o.to_mode ?? ""}`.trim();
                                return (
                                  <div key={idx} style={{ color: "#334155" }}>
                                    {prod}: {fromText} → <strong>{toText}</strong>
                                  </div>
                                );
                              })}
                          </div>
                        ) : entry.details ? (
                          <pre
                            style={{
                              margin: 0,
                              fontSize: "11px",
                              whiteSpace: "pre-wrap",
                              wordBreak: "break-word",
                              color: "#334155",
                            }}
                          >
                            {JSON.stringify(entry.details, null, 2)}
                          </pre>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
            marginTop: "14px",
            flexWrap: "wrap",
          }}
        >
          <span style={{ fontSize: "13px", color: "#475569" }}>
            Page {page} of {totalPages} ({total} total entries)
          </span>
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              className="module-secondary"
              disabled={loading || page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className="module-secondary"
              disabled={loading || page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
