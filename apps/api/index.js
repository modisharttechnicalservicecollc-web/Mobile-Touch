
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const path = require("path");
require("dotenv").config();

const supabaseAdmin = require("./supabase");

const staffRoutes = require("./routes/staff");
const salesRoutes = require("./routes/sales");
const purchasesRoutes = require("./routes/purchases");
const suppliersRoutes = require("./routes/suppliers");
const productsRoutes = require("./routes/products");
const inventoryRoutes = require("./routes/inventory");
const customersRoutes = require("./routes/customers");
const expensesRoutes = require("./routes/expenses");
const settingsRoutes = require("./routes/settings");
const accountingRoutes = require("./routes/accounting");
const resetRoutes = require("./routes/reset");
const nativeAuthRoutes = require("./routes/nativeAuth");
const dashboardRoutes = require("./routes/dashboard");
const billingRoutes = require("./routes/billing");
const profileRoutes = require("./routes/profile");
const cashClosingRoutes = require("./routes/cashClosings");
const auditLogRoutes = require("./routes/auditLogs");
const brandingRoutes = require("./routes/branding");
const searchRoutes = require("./routes/search");
const publicBillRoutes = require("./routes/publicBills");
const reportRoutes = require("./routes/reports");
const alertsRoutes = require("./routes/alerts");
const { router: passwordResetRoutes } = require("./routes/passwordReset");

const app = express();
if (process.env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}
const PORT = process.env.PORT || 5000;
const WEB_DIST = path.join(__dirname, "..", "web", "dist");
const SERVE_WEB = process.env.SERVE_WEB === "true";

// Browser access is limited to configured app origins (and same-origin requests).
// Non-browser clients without an Origin header (for example, health checks) are still accepted.
const defaultDevelopmentOrigins = "http://localhost:5173,http://127.0.0.1:5173";
const allowedOrigins = new Set(
  [
    ...(process.env.CORS_ORIGINS || (process.env.NODE_ENV === "production" ? "" : defaultDevelopmentOrigins)).split(","),
    process.env.APP_PUBLIC_URL || "",
    process.env.RENDER_EXTERNAL_URL || "",
  ]
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean)
);

// CSP is disabled here because SERVE_WEB=true serves the React app that connects
// to configurable Supabase/API origins and opens a print-invoice popup window.
app.use(helmet({ contentSecurityPolicy: false }));

// Prevent search indexing and referrer leakage on public shared bill routes
app.use(["/bill", "/api/public"], (req, res, next) => {
  res.setHeader("X-Robots-Tag", "noindex");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});

app.use(
  cors((req, callback) => {
    const origin = req.header("Origin");
    const host = req.get("host");
    const requestOrigin = host ? `${req.protocol}://${host}` : "";
    if (!origin || allowedOrigins.has(origin) || (requestOrigin && origin === requestOrigin)) {
      return callback(null, { origin: true });
    }
    return callback(new Error("Origin is not allowed by CORS."));
  })
);
app.use(express.json({ limit: "2mb" }));

// API Routes
app.use("/api/staff", staffRoutes);
app.use("/api/sales", salesRoutes);
app.use("/api/purchases", purchasesRoutes);
app.use("/api/products", productsRoutes);
app.use("/api/inventory", inventoryRoutes);
app.use("/api/customers", customersRoutes);
app.use("/api/suppliers", suppliersRoutes);
app.use("/api/expenses", expensesRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/accounting", accountingRoutes);
app.use("/api/reset", resetRoutes);
app.use("/api/native/auth", nativeAuthRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/billing", billingRoutes);
app.use("/api/auth/profile", profileRoutes);
app.use("/api/cash-closings", cashClosingRoutes);
app.use("/api/audit-logs", auditLogRoutes);
app.use("/api/branding", brandingRoutes);
app.use("/api/alerts", alertsRoutes);
app.use("/api/auth/password-reset", passwordResetRoutes);
app.use("/api/search", searchRoutes);
app.use("/api/public", publicBillRoutes);
app.use("/api/reports", reportRoutes);

if (SERVE_WEB) {
  app.use(express.static(WEB_DIST, { index: false }));
}

// Root endpoint
app.get("/", (req, res) => {
  if (SERVE_WEB) return res.sendFile(path.join(WEB_DIST, "index.html"));
  res.json({
    success: true,
    message: "Mobile Touch API is running!"
  });
});

if (SERVE_WEB) {
  app.get("/{*path}", (req, res, next) => {
    if (req.path.startsWith("/api/")) return next();
    return res.sendFile(path.join(WEB_DIST, "index.html"), (error) => error && next(error));
  });
}

// Database health check
app.get("/api/health", async (req, res) => {
  try {
    const { error } = await supabaseAdmin
      .from("branches")
      .select("branch_code", { count: "exact", head: true });

    if (error) throw error;

    res.json({
      success: true,
      application: "Mobile Touch",
      server: "Online",
      database: "Connected"
    });
  } catch (error) {
    console.error("Database connection error:", error.message);

    res.status(500).json({
      success: false,
      application: "Mobile Touch",
      server: "Online",
      database: "Connection failed"
    });
  }
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API route not found"
  });
});

// Error handler
app.use((err, req, res, next) => {
  console.error("API Error:", err.message);

  res.status(500).json({
    success: false,
    message: "Internal server error"
  });
});

// Start server when executed directly (allows importing app in tests)
if (require.main === module) {
  app.listen(PORT, () => {
    console.log("Mobile Touch API running on port " + PORT);
  });
}

module.exports = app;
