import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "./lib/api";

type SaleItem = {
  quantity: number;
  products: { product_name: string } | null;
};
type Sale = {
  id: string;
  invoice_number: string | null;
  customer_name: string | null;
  customer_mobile: string | null;
  grand_total: number | string;
  status: "completed" | "cancelled";
  invoice_date: string;
  sale_items: SaleItem[];
};

type DashboardProps = {
  role: "owner" | "admin" | "staff";
  branchId: string | null;
  onNavigate: (page: string) => void;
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

type DashboardData = {
  todaySales: number;
  todayBills: number;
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

export default function Dashboard({ role, branchId, onNavigate }: DashboardProps) {
  const [data, setData] = useState(initialData);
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

        const result = await apiFetch<{
          todaySales: number;
          todayBills: number;
          products: number;
          customers: number;
          recentSales: Sale[];
          outOfStockCount?: number;
          lowStockCount?: number;
          lowStockItems?: LowStockItem[];
        }>("/api/dashboard");

        if (!active) return;

        setData({
          todaySales: Number(result.todaySales || 0),
          todayBills: Number(result.todayBills || 0),
          products: Number(result.products || 0),
          customers: Number(result.customers || 0),
          recentSales: (result.recentSales || []) as Sale[],
          outOfStockCount: Number(result.outOfStockCount || 0),
          lowStockCount: Number(result.lowStockCount || 0),
          lowStockItems: (result.lowStockItems || []) as LowStockItem[],
        });
      } catch (loadError) {
        if (!active) return;
        setError(loadError instanceof Error ? loadError.message : "Unable to load dashboard data.");
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadDashboard();
    return () => { active = false; };
  }, [branchId, role]);

  const stats = useMemo(() => [
    { title: "Today's Sales", value: money(data.todaySales), icon: "₹", color: "blue", note: "Completed sales today" },
    { title: "Total Bills", value: data.todayBills.toLocaleString("en-IN"), icon: "▣", color: "green", note: "Completed invoices today" },
    { title: "Total Products", value: data.products.toLocaleString("en-IN"), icon: "▤", color: "orange", note: "Active products in catalogue" },
    { title: "Total Customers", value: data.customers.toLocaleString("en-IN"), icon: "♙", color: "purple", note: "Active customer records" },
  ], [data]);

  return (
    <>
      <div className="welcome">
        <div>
          <h1>Welcome to Mobile Touch</h1>
          <p>Manage your mobile accessories shop from one place.</p>
        </div>
        <div className="date-label">SHOP DASHBOARD</div>
      </div>

      {error && <div className="dashboard-error" role="alert">{error}</div>}

      <div className="stats-grid" aria-busy={loading}>
        {stats.map((stat) => (
          <div className="stat-card" key={stat.title}>
            <div className={`stat-icon ${stat.color}`}>{stat.icon}</div>
            <p>{stat.title}</p>
            <h2>{loading ? "—" : stat.value}</h2>
            <small>{stat.note}</small>
          </div>
        ))}
      </div>

      {(data.outOfStockCount > 0 || data.lowStockCount > 0) && (
        <div
          style={{
            marginTop: "20px",
            marginBottom: "20px",
            padding: "16px",
            border: "1px solid #f59e0b",
            borderRadius: "10px",
            background: "#fffbeb",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "10px" }}>
            <div>
              <strong style={{ color: "#92400e", fontSize: "15px" }}>
                Stock Alerts — Out of stock: {data.outOfStockCount} · Low stock: {data.lowStockCount}
              </strong>
              <p style={{ margin: "4px 0 0", color: "#78350f", fontSize: "13px" }}>
                {role === "owner"
                  ? "Stocked products at or below low-stock threshold across active branches."
                  : "Stocked products at or below low-stock threshold in your branch."}
              </p>
            </div>
            {(role === "owner" || role === "admin") && (
              <button type="button" onClick={() => onNavigate("Inventory & Stock")}>
                View Inventory
              </button>
            )}
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Code</th>
                  {role === "owner" && <th>Branch</th>}
                  <th>Status</th>
                  <th>In Stock</th>
                  <th>Low Stock At</th>
                </tr>
              </thead>
              <tbody>
                {data.lowStockItems.map((item) => (
                  <tr key={`${item.branch_id}-${item.product_id}`}>
                    <td>{item.product_name}</td>
                    <td>{item.product_code}</td>
                    {role === "owner" && <td>{item.branch_name || item.branch_code}</td>}
                    <td style={{ color: item.quantity <= 0 ? "#b91c1c" : "#92400e", fontWeight: 600 }}>
                      {item.quantity <= 0 ? "Out of stock" : "Low stock"}
                    </td>
                    <td style={{ color: item.quantity <= 0 ? "#b91c1c" : "#92400e", fontWeight: 700 }}>
                      {item.quantity}
                    </td>
                    <td>{item.low_stock_level}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="section-heading">
        <h2>Recent Transactions</h2>
        <span>Latest billing activity</span>
      </div>

      <div className="table-card">
        <div className="table-scroll">
          <table>
            <thead>
              <tr><th>Bill No.</th><th>Customer</th><th>Product</th><th>Amount</th><th>Status</th></tr>
            </thead>
            <tbody>
              {!loading && data.recentSales.length === 0 ? (
                <tr><td className="dashboard-empty" colSpan={5}>No transactions found.</td></tr>
              ) : data.recentSales.map((sale) => {
                const productNames = [...new Set(
                  (sale.sale_items || []).map((item) => item.products?.product_name).filter(Boolean),
                )];
                const productSummary = productNames.length > 2
                  ? `${productNames.slice(0, 2).join(", ")} +${productNames.length - 2} more`
                  : productNames.join(", ") || "—";

                return (
                  <tr key={sale.id}>
                    <td>{sale.invoice_number || "—"}</td>
                    <td>{sale.customer_name || sale.customer_mobile || "Walk-in customer"}</td>
                    <td>{productSummary}</td>
                    <td><strong>{money(Number(sale.grand_total) || 0)}</strong></td>
                    <td><span className={sale.status === "completed" ? "paid" : "cancelled-status"}>
                      {sale.status === "completed" ? "Completed" : "Cancelled"}
                    </span></td>
                  </tr>
                );
              })}
              {loading && <tr><td className="dashboard-empty" colSpan={5}>Loading dashboard data…</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="quick-actions">
        <h2>Quick Actions</h2>
        <div className="action-grid">
          <button onClick={() => onNavigate("Billing")}>＋ New Bill</button>
          <button onClick={() => onNavigate("Products")}>＋ Add Product</button>
          <button onClick={() => onNavigate("Customers")}>＋ Add Customer</button>
          <button onClick={() => onNavigate("Purchases")}>＋ New Purchase</button>
        </div>
      </div>
    </>
  );
}
