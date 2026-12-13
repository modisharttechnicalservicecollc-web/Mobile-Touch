
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "./lib/api";
import { TableSkeleton } from "./components/ui/Skeleton";

type UserRole = "admin" | "staff";

type UserAccount = {
  id: string;
  full_name: string;
  role: UserRole;
  branch_id: string | null;
  branch_name: string | null;
  mobile_number: string | null;
  email: string | null;
  is_active: boolean;
  last_sign_in_at?: string | null;
};

function getInitials(name: string) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

type Branch = {
  id: string;
  branch_name: string;
  branch_code: string;
};

type PasswordResetRequestRow = {
  id: string;
  identifier: string;
  full_name: string | null;
  role: string | null;
  branch_name: string | null;
  requested_at: string;
  resolved_at?: string | null;
  resolved_by_name?: string | null;
};

export default function StaffUsers({
  accountRole = "owner",
}: {
  accountRole?: "owner" | "admin";
}) {
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [resetRequests, setResetRequests] = useState<PasswordResetRequestRow[]>([]);
  const [resolvedResetRequests, setResolvedResetRequests] = useState<PasswordResetRequestRow[]>([]);
  const [resetTarget, setResetTarget] = useState<PasswordResetRequestRow | null>(null);
  const [newResetPassword, setNewResetPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [showInactive, setShowInactive] = useState(false);

  const [role, setRole] = useState<UserRole>("staff");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [branchId, setBranchId] = useState("");

  const [editingUser, setEditingUser] =
    useState<UserAccount | null>(null);

  const loadUsers = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError("");

    try {
      const [result, resetsResult] = await Promise.all([
        accountRole === "owner"
          ? apiFetch<{
              users: UserAccount[];
              branches: Branch[];
            }>(`/api/staff?include_inactive=${showInactive}`)
          : Promise.resolve({ users: [], branches: [] }),
        apiFetch<{
          requests: PasswordResetRequestRow[];
          resolved_requests?: PasswordResetRequestRow[];
        }>("/api/auth/password-reset/requests").catch(() => ({
          requests: [],
          resolved_requests: [],
        })),
      ]);

      setUsers(result.users || []);
      setBranches(result.branches || []);
      setResetRequests(resetsResult.requests || []);
      setResolvedResetRequests(resetsResult.resolved_requests || []);

      if (!branchId && result.branches?.length) {
        setBranchId(result.branches[0].id);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load accounts"
      );
    } finally {
      setLoading(false);
    }
  }, [accountRole, showInactive, branchId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadUsers();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadUsers]);

  async function dismissResetRequest(id: string) {
    try {
      setSaving(true);
      setError("");
      await apiFetch(`/api/auth/password-reset/requests/${id}/resolve`, {
        method: "POST",
        body: JSON.stringify({ resolution: "dismissed" }),
      });
      setMessage("Password reset request dismissed.");
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to dismiss request.");
    } finally {
      setSaving(false);
    }
  }

  async function submitResetPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!resetTarget) return;
    if (newResetPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    try {
      setSaving(true);
      setError("");
      const result = await apiFetch<{ message?: string }>(
        `/api/auth/password-reset/requests/${resetTarget.id}/reset-password`,
        {
          method: "POST",
          body: JSON.stringify({ password: newResetPassword }),
        }
      );
      setMessage(
        result.message || `Password reset for ${resetTarget.full_name || resetTarget.identifier}.`
      );
      setResetTarget(null);
      setNewResetPassword("");
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reset password.");
    } finally {
      setSaving(false);
    }
  }

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");

    if (!fullName.trim() || !branchId || password.length < 8) {
      setError("Please complete all required fields. Password must be at least 8 characters.");
      return;
    }

    if (role === "admin" && !email.trim()) {
      setError("Admin email is required.");
      return;
    }

    if (role === "staff" && !/^\d{10}$/.test(mobile.replace(/\D/g, ""))) {
      setError("Enter a valid 10-digit Staff mobile number.");
      return;
    }

    setSaving(true);

    try {
      const body: Record<string, string> = {
        full_name: fullName.trim(),
        role,
        password,
        branch_id: branchId,
      };

      if (role === "admin") {
        body.email = email.trim();
      } else {
        body.mobile = mobile.replace(/\D/g, "");
      }

      await apiFetch("/api/staff", {
        method: "POST",
        body: JSON.stringify(body),
      });

      setMessage("Account created successfully.");
      setFullName("");
      setEmail("");
      setMobile("");
      setPassword("");
      setRole("staff");

      await loadUsers();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Account creation failed"
      );
    } finally {
      setSaving(false);
    }
  }

  async function saveEdit() {
    if (!editingUser) return;

    setSaving(true);
    setError("");
    setMessage("");

    try {
      await apiFetch(`/api/staff/${editingUser.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          full_name: editingUser.full_name,
          branch_id: editingUser.branch_id,
        }),
      });

      setEditingUser(null);
      setMessage("Account updated successfully.");
      await loadUsers();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Update failed"
      );
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(user: UserAccount) {
    const action = user.is_active ? "deactivate" : "reactivate";

    if (!window.confirm(
      `Are you sure you want to ${action} ${user.full_name}'s account?`
    )) {
      return;
    }

    setError("");
    setMessage("");
    setSaving(true);

    try {
      await apiFetch(`/api/staff/${user.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          is_active: !user.is_active,
        }),
      });

      setMessage(
        !user.is_active
          ? "User account activated successfully."
          : "User account deactivated successfully."
      );
      await loadUsers();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Status update failed"
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="staff-users-page">
      <div className="staff-users-heading">
        <div>
          <h2>User Management</h2>
          <p>Create and manage Admin and Staff accounts.</p>
        </div>

        <label className="staff-inactive-toggle">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(event) => setShowInactive(event.target.checked)}
          />
          Show inactive accounts
        </label>
      </div>

      {message && <div className="staff-success">{message}</div>}
      {error && <div className="staff-error">{error}</div>}

      <section className="staff-panel" style={resetRequests.length > 0 ? { borderColor: "#f59e0b" } : undefined}>
        <div className="staff-list-heading">
          <div>
            <h3 style={{ margin: 0 }}>
              Pending reset requests ({resetRequests.length})
            </h3>
            <p style={{ margin: "4px 0 0", fontSize: "12px", color: "var(--text-secondary)" }}>
              {accountRole === "admin"
                ? "Staff password reset requests for your assigned branch. Requests older than 7 days auto-resolve."
                : "Requests older than 7 days auto-resolve."}
            </p>
          </div>
          <button type="button" onClick={loadUsers} disabled={loading || saving}>
            Refresh
          </button>
        </div>
        {resetRequests.length === 0 ? (
          <p style={{ margin: "10px 0 0", fontSize: "13px", color: "var(--text-secondary)" }}>
            No pending password reset requests.
          </p>
        ) : (
          <div className="staff-table-wrapper">
            <table className="staff-table">
              <thead>
                <tr>
                  <th>Staff / Admin</th>
                  <th>Identifier</th>
                  <th>Branch</th>
                  <th>Requested At</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {resetRequests.map((reqRow) => (
                  <tr key={reqRow.id}>
                    <td>
                      <strong>{reqRow.full_name || "Unknown"}</strong>{" "}
                      {reqRow.role && <span className="badge">{reqRow.role.toUpperCase()}</span>}
                    </td>
                    <td>{reqRow.identifier}</td>
                    <td>{reqRow.branch_name || "—"}</td>
                    <td>{new Date(reqRow.requested_at).toLocaleString("en-IN")}</td>
                    <td>
                      <div className="staff-actions">
                        <button
                          type="button"
                          className="staff-primary-button"
                          style={{ marginTop: 0, padding: "6px 10px", fontSize: "12px" }}
                          disabled={saving}
                          onClick={() => {
                            setResetTarget(reqRow);
                            setNewResetPassword("");
                            setError("");
                          }}
                        >
                          Reset password
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void dismissResetRequest(reqRow.id)}
                        >
                          Dismiss
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {resolvedResetRequests.length > 0 && (
        <section className="staff-panel">
          <div className="staff-list-heading">
            <h3 style={{ margin: 0 }}>Resolved reset requests ({resolvedResetRequests.length})</h3>
          </div>
          <div className="staff-table-wrapper">
            <table className="staff-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Identifier</th>
                  <th>Branch</th>
                  <th>Resolved By</th>
                  <th>Resolved At</th>
                </tr>
              </thead>
              <tbody>
                {resolvedResetRequests.map((reqRow) => (
                  <tr key={reqRow.id}>
                    <td>
                      <strong>{reqRow.full_name || "Unknown"}</strong>{" "}
                      {reqRow.role && <span className="badge">{reqRow.role.toUpperCase()}</span>}
                    </td>
                    <td>{reqRow.identifier}</td>
                    <td>{reqRow.branch_name || "—"}</td>
                    <td>{reqRow.resolved_by_name || "Auto-resolved"}</td>
                    <td>
                      {reqRow.resolved_at
                        ? new Date(reqRow.resolved_at).toLocaleString("en-IN")
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {accountRole === "owner" && (
      <>
      <section className="staff-panel">
        <h3>Create New Account</h3>

        <form onSubmit={handleCreate}>
          <div className="staff-form-grid">
            <label>
              Account Role
              <select
                value={role}
                onChange={(event) =>
                  setRole(event.target.value as UserRole)
                }
              >
                <option value="staff">Staff</option>
                <option value="admin">Admin</option>
              </select>
            </label>

            <label>
              Full Name
              <input
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                placeholder="Enter full name"
                required
              />
            </label>

            {role === "admin" ? (
              <label>
                Admin Email
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="admin@example.com"
                  required
                />
              </label>
            ) : (
              <label>
                Staff Mobile Number
                <input
                  type="tel"
                  maxLength={10}
                  value={mobile}
                  onChange={(event) =>
                    setMobile(event.target.value.replace(/\D/g, ""))
                  }
                  placeholder="10-digit mobile number"
                  required
                />
              </label>
            )}

            <label>
              Password
              <input
                type="password"
                minLength={8}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Minimum 8 characters"
                required
              />
            </label>

            <label>
              Assign Branch
              <select
                value={branchId}
                onChange={(event) => setBranchId(event.target.value)}
                required
              >
                <option value="">Select Branch</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.branch_name} ({branch.branch_code})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <button
            className="staff-primary-button"
            type="submit"
            disabled={saving || branches.length === 0}
          >
            {saving ? "Please wait..." : "Create Account"}
          </button>
        </form>
      </section>

      <section className="staff-panel">
        <div className="staff-list-heading">
          <h3>Admin &amp; Staff Accounts</h3>
          <button
            type="button"
            onClick={loadUsers}
            disabled={loading || saving}
          >
            Refresh
          </button>
        </div>

        {loading ? (
          <TableSkeleton rows={4} />
        ) : users.length === 0 ? (
          <p>No accounts found.</p>
        ) : (
          <div className="staff-table-wrapper">
            <table className="staff-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Login ID</th>
                  <th>Branch</th>
                  <th>Status</th>
                  <th>Last Login</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <span className="staff-avatar" aria-hidden="true">
                          {getInitials(user.full_name)}
                        </span>
                        <strong>{user.full_name}</strong>
                      </div>
                    </td>
                    <td>
                      <span
                        className="badge"
                        style={{
                          background: user.role === "admin" ? "#dbeafe" : "#f1f5f9",
                          color: user.role === "admin" ? "#1d4ed8" : "#334155",
                        }}
                      >
                        {user.role.toUpperCase()}
                      </span>
                    </td>
                    <td>
                      {user.role === "staff"
                        ? user.mobile_number || "—"
                        : user.email || "—"}
                    </td>
                    <td>{user.branch_name || "Not assigned"}</td>
                    <td>
                      <span
                        className={
                          user.is_active
                            ? "staff-status-active"
                            : "staff-status-inactive"
                        }
                      >
                        {user.is_active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td style={{ whiteSpace: "nowrap", fontSize: "12px", color: "var(--text-secondary)" }}>
                      {user.last_sign_in_at
                        ? new Date(user.last_sign_in_at).toLocaleString("en-IN")
                        : "Never"}
                    </td>
                    <td>
                      <div className="staff-actions">
                        <button
                          type="button"
                          onClick={() => setEditingUser({ ...user })}
                        >
                          Edit
                        </button>

                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => toggleStatus(user)}
                        >
                          {user.is_active ? "Deactivate" : "Reactivate"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editingUser && (
        <div className="staff-modal-backdrop">
          <div className="staff-modal">
            <h3>Edit User Account</h3>

            <label>
              Full Name
              <input
                value={editingUser.full_name}
                onChange={(event) =>
                  setEditingUser({
                    ...editingUser,
                    full_name: event.target.value,
                  })
                }
              />
            </label>

            <label>
              Branch
              <select
                value={editingUser.branch_id || ""}
                onChange={(event) =>
                  setEditingUser({
                    ...editingUser,
                    branch_id: event.target.value,
                  })
                }
              >
                <option value="">Select Branch</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.branch_name} ({branch.branch_code})
                  </option>
                ))}
              </select>
            </label>

            <div className="staff-modal-actions">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                disabled={saving}
              >
                Cancel
              </button>
              <button
                type="button"
                className="staff-primary-button"
                onClick={saveEdit}
                disabled={saving}
              >
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </div>
      )}

      </>
      )}

      {resetTarget && (
        <div className="staff-modal-backdrop" role="dialog" aria-modal="true" aria-label="Reset user password">
          <form className="staff-modal" onSubmit={(e) => void submitResetPassword(e)}>
            <h3>Reset password</h3>
            <p style={{ margin: 0, fontSize: "13px", color: "#475569" }}>
              Set a new password for <strong>{resetTarget.full_name || resetTarget.identifier}</strong>{" "}
              ({resetTarget.branch_name || "No branch"}).
            </p>
            <label style={{ display: "grid", gap: "6px", fontSize: "13px", fontWeight: 600 }}>
              New Password (minimum 8 characters)
              <input
                type="password"
                minLength={8}
                required
                autoFocus
                value={newResetPassword}
                onChange={(e) => setNewResetPassword(e.target.value)}
                placeholder="Enter new password"
                style={{ padding: "9px 10px", borderRadius: "8px", border: "1px solid #cbd5e1" }}
              />
            </label>
            <div className="staff-modal-actions">
              <button
                type="button"
                onClick={() => {
                  setResetTarget(null);
                  setNewResetPassword("");
                }}
                disabled={saving}
              >
                Cancel
              </button>
              <button type="submit" className="staff-primary-button" style={{ marginTop: 0 }} disabled={saving}>
                {saving ? "Saving..." : "Save New Password"}
              </button>
            </div>
          </form>
        </div>
      )}

      <style>{`
        .staff-users-page { display: grid; gap: 20px; }
        .staff-users-heading, .staff-list-heading {
          display: flex; justify-content: space-between;
          align-items: center; gap: 12px; flex-wrap: wrap;
        }
        .staff-users-heading h2, .staff-panel h3 { margin: 0 0 6px; }
        .staff-users-heading p { margin: 0; color: #777; }
        .staff-panel {
          background: var(--card-bg, #fff);
          border: 1px solid var(--border-color, #e5e7eb);
          border-radius: 12px; padding: 20px;
        }
        .staff-form-grid {
          display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 16px; margin: 18px 0;
        }
        .staff-panel label, .staff-modal label {
          display: grid; gap: 7px; font-weight: 600;
        }
        .staff-panel input, .staff-panel select, .staff-modal input,
        .staff-modal select {
          width: 100%; box-sizing: border-box; padding: 10px 12px;
          border: 1px solid #d1d5db; border-radius: 7px;
          background: white; color: #222; min-height: 40px;
        }
        .staff-primary-button {
          border: 0; border-radius: 7px; padding: 11px 18px;
          background: #2563eb; color: white; cursor: pointer;
        }
        .staff-primary-button:disabled { opacity: .6; cursor: not-allowed; }
        .staff-panel button:not(.staff-primary-button) {
          padding: 8px 11px; border: 1px solid #d1d5db;
          border-radius: 7px; background: white; cursor: pointer;
        }
        .staff-inactive-toggle { display: flex; gap: 8px; align-items: center; }
        .staff-inactive-toggle input { width: auto; }
        .staff-success, .staff-error {
          padding: 12px; border-radius: 8px;
        }
        .staff-success { background: #ecfdf5; color: #166534; }
        .staff-error { background: #fef2f2; color: #991b1b; }
        .staff-table-wrapper { overflow-x: auto; margin-top: 15px; }
        .staff-table { width: 100%; border-collapse: collapse; min-width: 700px; }
        .staff-table th, .staff-table td {
          text-align: left; padding: 12px; border-bottom: 1px solid #e5e7eb;
        }
        .staff-status-active { color: #15803d; font-weight: 600; }
        .staff-status-inactive { color: #b91c1c; font-weight: 600; }
        .staff-actions { display: flex; gap: 7px; }
        .staff-modal-backdrop {
          position: fixed; inset: 0; background: #0008;
          display: grid; place-items: center; z-index: 1000; padding: 16px;
        }
        .staff-modal {
          width: min(420px, 100%); background: white;
          border-radius: 12px; padding: 22px; display: grid; gap: 16px;
        }
        .staff-modal h3 { margin: 0; }
        .staff-modal-actions { display: flex; justify-content: flex-end; gap: 10px; }
        @media (max-width: 650px) {
          .staff-form-grid { grid-template-columns: 1fr; }
          .staff-panel { padding: 14px; }
        }
      `}</style>
    </div>
  );
}
