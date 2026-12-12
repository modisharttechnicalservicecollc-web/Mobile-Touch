const crypto = require("node:crypto");
const supabaseAdmin = require("../supabase");
const { getBusinessDayBounds, getBusinessTimeZone } = require("./businessTime");
const { shiftDate, round2 } = require("./dashboardMetrics");
const { SALE_PAYMENT_METHODS } = require("../constants/paymentMethods");

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => {
    const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return map[ch];
  });
}

function moneyInr(value) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
}

async function buildYesterdaySummaryData(targetDateInput) {
  const tz = getBusinessTimeZone();
  const todayDate = getBusinessDayBounds(undefined, tz).date;
  const summaryDate = targetDateInput || shiftDate(todayDate, -1);
  const { fromIso, toIso } = getBusinessDayBounds(summaryDate, tz);

  const [branchesRes, salesCreatedRes, salesCancelledRes, closingsRes, stockRes] =
    await Promise.all([
      supabaseAdmin
        .from("branches")
        .select("id, branch_code, branch_name")
        .eq("is_active", true)
        .order("branch_code"),
      supabaseAdmin
        .from("sales")
        .select("id, branch_id, grand_total, payment_method, status")
        .gte("invoice_date", fromIso)
        .lt("invoice_date", toIso),
      supabaseAdmin
        .from("sales")
        .select("id, branch_id, grand_total, payment_method")
        .eq("status", "cancelled")
        .gte("cancelled_at", fromIso)
        .lt("cancelled_at", toIso),
      supabaseAdmin
        .from("cash_closings")
        .select("branch_id, variance, submitted_at")
        .eq("closing_date", summaryDate),
      supabaseAdmin
        .from("branch_stock")
        .select("branch_id, quantity, low_stock_level, products(is_active)"),
    ]);

  const failed = [
    branchesRes.error,
    salesCreatedRes.error,
    salesCancelledRes.error,
    closingsRes.error,
    stockRes.error,
  ].find(Boolean);
  if (failed) throw failed;

  const branches = branchesRes.data || [];
  const salesCreated = salesCreatedRes.data || [];
  const salesCancelled = salesCancelledRes.data || [];
  const closings = closingsRes.data || [];
  const stockRows = stockRes.data || [];

  const branchSummaries = branches.map((branch) => {
    const completedSales = salesCreated.filter(
      (s) => s.branch_id === branch.id && String(s.status || "").toLowerCase() === "completed"
    );
    const cancelledToday = salesCancelled.filter((s) => s.branch_id === branch.id);
    const closing = closings.find((c) => c.branch_id === branch.id) || null;
    const branchStock = stockRows.filter(
      (r) => r.branch_id === branch.id && r.products?.is_active !== false
    );

    const paymentSplit = {};
    for (const method of SALE_PAYMENT_METHODS) {
      paymentSplit[method] = 0;
    }
    let totalSales = 0;
    for (const sale of completedSales) {
      const amt = round2(sale.grand_total);
      const method = String(sale.payment_method || "cash").toLowerCase();
      totalSales = round2(totalSales + amt);
      paymentSplit[method] = round2((paymentSplit[method] || 0) + amt);
    }

    const cancelledTotal = round2(
      cancelledToday.reduce((sum, s) => sum + Number(s.grand_total || 0), 0)
    );
    const outOfStockCount = branchStock.filter((r) => Number(r.quantity ?? 0) <= 0).length;
    const lowStockCount = branchStock.filter(
      (r) => Number(r.quantity ?? 0) > 0 && Number(r.quantity ?? 0) <= Number(r.low_stock_level ?? 1)
    ).length;

    return {
      branch_id: branch.id,
      branch_code: branch.branch_code,
      branch_name: branch.branch_name,
      bills: completedSales.length,
      sales: totalSales,
      payment_split: paymentSplit,
      cancellations_count: cancelledToday.length,
      cancellations_total: cancelledTotal,
      closing_submitted: Boolean(closing),
      closing_variance: closing ? round2(closing.variance) : null,
      low_stock_count: lowStockCount,
      out_of_stock_count: outOfStockCount,
    };
  });

  return {
    date: summaryDate,
    timezone: tz,
    branches: branchSummaries,
  };
}

function renderDailySummaryHtml(summary, { isTest = false } = {}) {
  const appUrl = (
    process.env.APP_PUBLIC_URL ||
    process.env.RENDER_EXTERNAL_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");

  const rowsHtml = summary.branches
    .map((b) => {
      const closingText = b.closing_submitted
        ? `Submitted (Variance: ${moneyInr(b.closing_variance)})`
        : "Not Closed";
      return `
        <tr>
          <td style="padding:8px;border:1px solid #cbd5e1;"><strong>${escapeHtml(b.branch_name)}</strong> (${escapeHtml(b.branch_code)})</td>
          <td style="padding:8px;border:1px solid #cbd5e1;text-align:right;">${b.bills}</td>
          <td style="padding:8px;border:1px solid #cbd5e1;text-align:right;"><strong>${escapeHtml(moneyInr(b.sales))}</strong></td>
          <td style="padding:8px;border:1px solid #cbd5e1;font-size:12px;">
            Cash: ${escapeHtml(moneyInr(b.payment_split.cash))}<br>
            UPI: ${escapeHtml(moneyInr(b.payment_split.upi))}<br>
            Card: ${escapeHtml(moneyInr(b.payment_split.card))}
          </td>
          <td style="padding:8px;border:1px solid #cbd5e1;">${b.cancellations_count} (${escapeHtml(moneyInr(b.cancellations_total))})</td>
          <td style="padding:8px;border:1px solid #cbd5e1;">${escapeHtml(closingText)}</td>
          <td style="padding:8px;border:1px solid #cbd5e1;">Low: ${b.low_stock_count} / Out: ${b.out_of_stock_count}</td>
        </tr>`;
    })
    .join("");

  return `<!doctype html>
  <html><body style="font-family:Arial,sans-serif;color:#172033;background:#f8fafc;padding:20px;">
    <div style="max-width:780px;margin:0 auto;background:#ffffff;border-radius:10px;padding:24px;border:1px solid #e2e8f0;">
      <h2 style="margin:0 0 6px;color:#243e70;">Mobile Touch — Daily Owner Summary${isTest ? " (TEST)" : ""}</h2>
      <p style="margin:0 0 16px;color:#475569;font-size:13px;">Business Date: <strong>${escapeHtml(summary.date)}</strong> (${escapeHtml(summary.timezone)})</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead>
          <tr style="background:#f1f5f9;text-align:left;">
            <th style="padding:8px;border:1px solid #cbd5e1;">Branch</th>
            <th style="padding:8px;border:1px solid #cbd5e1;text-align:right;">Bills</th>
            <th style="padding:8px;border:1px solid #cbd5e1;text-align:right;">Sales</th>
            <th style="padding:8px;border:1px solid #cbd5e1;">Cash / UPI / Card</th>
            <th style="padding:8px;border:1px solid #cbd5e1;">Cancellations</th>
            <th style="padding:8px;border:1px solid #cbd5e1;">Cash Closing</th>
            <th style="padding:8px;border:1px solid #cbd5e1;">Stock Alerts</th>
          </tr>
        </thead>
        <tbody>${rowsHtml || '<tr><td colspan="7" style="padding:12px;text-align:center;">No active branches found.</td></tr>'}</tbody>
      </table>
      ${
        appUrl
          ? `<p style="margin-top:16px;font-size:13px;"><a href="${escapeHtml(appUrl)}" style="color:#243e70;font-weight:700;">Open Mobile Touch Dashboard</a></p>`
          : ""
      }
    </div>
  </body></html>`;
}

async function sendSummaryEmail({ subject, html }) {
  const apiKey = (process.env.EMAIL_API_KEY || "").trim();
  const toEmail = (process.env.OWNER_REPORT_EMAIL || "").trim();
  const fromEmail = (process.env.EMAIL_FROM || "").trim();

  if (!apiKey || !toEmail || !fromEmail) {
    throw new Error(
      "Email configuration incomplete. Set EMAIL_API_KEY, OWNER_REPORT_EMAIL, and EMAIL_FROM."
    );
  }

  const provider = (
    process.env.EMAIL_PROVIDER ||
    (apiKey.startsWith("xkeysib-") ? "brevo" : "resend")
  ).toLowerCase();

  if (provider === "brevo") {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender: { email: fromEmail.replace(/.*<([^>]+)>.*/, "$1").trim(), name: "Mobile Touch" },
        to: [{ email: toEmail }],
        subject,
        htmlContent: html,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Brevo email failed (${res.status}): ${text.slice(0, 200)}`);
    }
    return { provider: "brevo" };
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [toEmail],
      subject,
      html,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Resend email failed (${res.status}): ${text.slice(0, 200)}`);
  }
  return { provider: "resend" };
}

module.exports = {
  constantTimeEqual,
  buildYesterdaySummaryData,
  renderDailySummaryHtml,
  sendSummaryEmail,
};
