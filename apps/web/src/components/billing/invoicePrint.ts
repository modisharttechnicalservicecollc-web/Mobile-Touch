import qrcode from "qrcode-generator";
import { formatPaymentMethod } from "../../constants/paymentMethods";
import { formatBusinessDateTime } from "../../lib/dateTime";
import { groupGstSummaryRows } from "./billingMath";
import type { CartItem, InvoiceBranch, SavedSaleTotals } from "./types";

function extractInstagramHandle(url: string | null | undefined): string {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    const segment = parsed.pathname.replace(/^\/+|\/+$/g, "").split("/")[0] || "";
    return segment ? `@${segment.replace(/^@/, "")}` : "";
  } catch {
    return "";
  }
}

function buildInstagramQrSvg(url: string): string {
  try {
    const qr = qrcode(0, "M");
    qr.addData(url);
    qr.make();
    return qr.createSvgTag({ cellSize: 2, margin: 1, scalable: true });
  } catch {
    return "";
  }
}

function formatInr(value: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}

type PrintInvoiceParams = {
  printWindow: Window;
  savedInvoiceNumber: string;
  invoiceBranch: InvoiceBranch | null;
  customerName: string;
  customerMobile: string;
  address: string;
  cashierName: string;
  billDate: string;
  paymentMethod?: string | null;
  cart: CartItem[];
  gstEnabled: boolean;
  gstRate: string;
  gstLabel?: string;
  isCancelled?: boolean;
  cancellationReason?: string | null;
  isDuplicateCopy?: boolean;
  reprintedAt?: string | null;
  reprintedBy?: string | null;
  fallbackTotals: {
    subtotal: number;
    discountAmount: number;
    gstAmount: number;
    finalTotal: number;
  };
  serverTotals?: SavedSaleTotals;
};

export function printInvoice({
  printWindow,
  savedInvoiceNumber,
  invoiceBranch,
  customerName,
  customerMobile,
  address,
  cashierName,
  billDate,
  paymentMethod = null,
  cart,
  gstEnabled,
  gstRate,
  gstLabel,
  isCancelled = false,
  cancellationReason = null,
  isDuplicateCopy = false,
  reprintedAt = null,
  reprintedBy = null,
  fallbackTotals,
  serverTotals,
}: PrintInvoiceParams) {
  const printedSubtotal = Number(serverTotals?.subtotal ?? fallbackTotals.subtotal);
  const printedDiscount = Number(serverTotals?.discount_amount ?? fallbackTotals.discountAmount);
  const printedGst = Number(serverTotals?.gst_amount ?? fallbackTotals.gstAmount);
  const printedGrandTotal = Number(serverTotals?.grand_total ?? fallbackTotals.finalTotal);
  const branchGstType = invoiceBranch?.gst_registration_type || "regular";
  const isRegularGstBranch = branchGstType === "regular";
  const effectiveGstEnabled = Boolean(gstEnabled) && isRegularGstBranch;
  const compositionNote =
    branchGstType === "composition"
      ? "Composition taxable person, not eligible to collect tax on supplies"
      : "";
  const gstItemsForSummary = cart
    .filter(
      (item) =>
        item.taxable_amount !== undefined &&
        item.gst_amount !== undefined &&
        item.gst_rate !== undefined &&
        Number(item.gst_rate) > 0
    )
    .map((item) => ({
      gstRate: Number(item.gst_rate || 0),
      taxableAmount: Number(item.taxable_amount || 0),
      gstAmount: Number(item.gst_amount || 0),
    }));
  const rateSummary = effectiveGstEnabled ? groupGstSummaryRows(gstItemsForSummary) : [];
  const hasInclusiveItems =
    effectiveGstEnabled && cart.some((item) => item.price_includes_gst === true);
  const thermalGstSummaryHtml =
    effectiveGstEnabled && rateSummary.length > 0
      ? `<div class="rule"></div><div style="font-size:7.5pt"><strong>GST Summary</strong>${rateSummary
          .map(
            (r) =>
              `<div style="padding:2px 0;border-bottom:1px dotted #ccc"><div style="display:flex;justify-content:space-between;gap:6px"><strong>${r.rate}% GST</strong><span style="white-space:nowrap">Taxable: ${formatInr(r.taxableAmount)}</span></div><div style="display:flex;justify-content:space-between;gap:6px;font-size:7pt"><span>CGST ${r.cgstRate}%: ${formatInr(r.cgstAmount)}</span><span>SGST ${r.sgstRate}%: ${formatInr(r.sgstAmount)}</span></div></div>`
          )
          .join("")}${
          hasInclusiveItems ? `<p style="margin:3px 0 0;font-size:7pt">Prices inclusive of GST</p>` : ""
        }</div>`
      : compositionNote
        ? `<p style="margin:4px 0 0;font-size:7pt;text-align:center">${escapeHtml(compositionNote)}</p>`
        : "";
  const pageGstSummaryHtml =
    effectiveGstEnabled && rateSummary.length > 0
      ? `<div style="margin-top:8px"><strong style="font-size:8pt">GST Summary</strong><div class="gst-wrap"><table class="gst-table"><thead><tr><th>GST %</th><th>Taxable</th><th>CGST %</th><th>CGST ₹</th><th>SGST %</th><th>SGST ₹</th><th>Total GST</th></tr></thead><tbody>${rateSummary
          .map(
            (r) =>
              `<tr><td>${r.rate}%</td><td>${formatInr(r.taxableAmount)}</td><td>${r.cgstRate}%</td><td>${formatInr(r.cgstAmount)}</td><td>${r.sgstRate}%</td><td>${formatInr(r.sgstAmount)}</td><td>${formatInr(r.totalGst)}</td></tr>`
          )
          .join("")}</tbody></table></div>${
          hasInclusiveItems ? `<p style="margin:4px 0 0;font-size:7.5pt;color:#526277">Prices inclusive of GST</p>` : ""
        }</div>`
      : compositionNote
        ? `<p style="margin-top:8px;font-size:7.5pt;color:#526277">${escapeHtml(compositionNote)}</p>`
        : "";
  const safeCustomerName = escapeHtml(customerName);
  const safeCustomerMobile = escapeHtml(customerMobile);
  const safeAddress = escapeHtml(address || "-");
  const safeCashierName = escapeHtml(cashierName || "-");

  const rawPaperSize = invoiceBranch?.invoice_settings?.paper_size;
  const paperSize: "A5" | "A4" | "80mm" =
    rawPaperSize === "A4" || rawPaperSize === "80mm" ? rawPaperSize : "A5";

  const settings = {
    paper_size: paperSize,
    title: isRegularGstBranch
      ? invoiceBranch?.invoice_settings?.title || "Retail Invoice"
      : "Bill of Supply",
    subtitle: invoiceBranch?.invoice_settings?.subtitle || "Mobile Accessories Store",
    show_logo: invoiceBranch?.invoice_settings?.show_logo ?? true,
    show_gst_number: invoiceBranch?.invoice_settings?.show_gst_number ?? true,
    show_warranty_serial: invoiceBranch?.invoice_settings?.show_warranty_serial ?? true,
    footer: invoiceBranch?.invoice_settings?.footer || "Thank you for shopping with us!",
  };

  const displayShopName =
    invoiceBranch?.invoice_shop_name?.trim() ||
    invoiceBranch?.branch_name ||
    "MOBILE TOUCH";
  const safeBranchName = escapeHtml(displayShopName);
  const branchSublineParts = [
    invoiceBranch?.invoice_shop_name?.trim() ? invoiceBranch.branch_name : "",
    invoiceBranch?.address || "",
  ].filter(Boolean);
  const branchAddress = branchSublineParts.length
    ? `<div>${escapeHtml(branchSublineParts.join(" · "))}</div>`
    : "";
  const branchPhone = invoiceBranch?.phone ? `<div>Phone: ${escapeHtml(invoiceBranch.phone)}</div>` : "";
  const branchGst =
    settings.show_gst_number && invoiceBranch?.gst_number
      ? `<div>GSTIN: ${escapeHtml(invoiceBranch.gst_number)}</div>`
      : "";
  const social = invoiceBranch?.social_media || {};
  const socialDetails = [
    typeof social.whatsapp === "string" && social.whatsapp.trim() ? `WhatsApp: ${social.whatsapp.trim()}` : "",
    typeof social.instagram === "string" && social.instagram.trim() ? `Instagram: ${social.instagram.trim()}` : "",
    typeof social.facebook === "string" && social.facebook.trim() ? `Facebook: ${social.facebook.trim()}` : "",
  ]
    .filter(Boolean)
    .map(escapeHtml)
    .join("  ·  ");
  const socialLine = socialDetails ? `<div class="social-details">${socialDetails}</div>` : "";
  const logo =
    settings.show_logo && invoiceBranch?.logo_url
      ? `<img class="shop-logo" src="${escapeHtml(invoiceBranch.logo_url)}" alt="Shop logo">`
      : "";
  const showWarranty = settings.show_warranty_serial;
  const warrantyHeading = showWarranty ? "<th>Warranty / Serial No.</th>" : "";
  const warrantyTerms =
    '<section class="terms"><h3>Warranty Terms</h3><p>Warranty coverage applies only to products sold with warranty and is subject to the applicable product or manufacturer terms. Please keep this invoice for warranty claims.</p><p>Products sold without warranty are not covered by warranty.</p></section>';

  const rows = cart
    .map(
      (item) => `
      <tr>
        <td><strong>${escapeHtml(item.product.name)}</strong><small>${escapeHtml(item.product.code)}</small></td>
        <td data-label="Qty">${item.quantity}</td>
        <td data-label="Rate">${formatInr(item.product.price)}</td>
        <td data-label="Amount">${formatInr(Number(item.lineTotal ?? item.product.price * item.quantity))}</td>
        ${
          showWarranty
            ? `<td data-label="Warranty"><span>${
                item.warranty
                  ? `Yes<br>Serial: ${item.serialNumbers
                      .map((serial, index) => `${index + 1}. ${escapeHtml(serial)}`)
                      .join("<br>")}`
                  : "No"
              }</span></td>`
            : ""
        }
      </tr>`
    )
    .join("");

  const instagramUrl =
    typeof invoiceBranch?.instagram_url === "string" ? invoiceBranch.instagram_url.trim() : "";
  const instagramHandle =
    extractInstagramHandle(instagramUrl) ||
    (social.instagram ? `@${String(social.instagram).trim().replace(/^@/, "")}` : "");
  const instagramQrSvg = instagramUrl ? buildInstagramQrSvg(instagramUrl) : "";
  const thermalInstagramBlock =
    instagramUrl && instagramQrSvg
      ? `<div style="margin-top:6px;text-align:center"><div style="font-size:10px;font-weight:700">Follow us ${escapeHtml(instagramHandle || "on Instagram")}</div><div style="width:52px;height:52px;margin:3px auto 0">${instagramQrSvg}</div></div>`
      : "";
  const pageInstagramBlock =
    instagramUrl && instagramQrSvg
      ? `<div style="display:flex;align-items:center;justify-content:center;gap:8px;margin-top:8px"><div style="width:56px;height:56px;flex-shrink:0">${instagramQrSvg}</div><div style="text-align:left;font-size:7.5pt"><strong>Follow us on Instagram</strong><br>${escapeHtml(instagramHandle || instagramUrl)}</div></div>`
      : "";

  const isThermal = settings.paper_size === "80mm";
  const pageRule = isThermal ? "size:80mm auto;margin:0" : `size:${settings.paper_size} portrait;margin:6mm`;
  const screenMaxWidth = isThermal ? "72mm" : settings.paper_size === "A5" ? "138mm" : "198mm";

  const thermalHtml = `<!doctype html>
      <html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Receipt ${escapeHtml(savedInvoiceNumber)}</title>
      <style>
        @page{${pageRule}}*{box-sizing:border-box}
        body{margin:0;font-family:"Courier New",monospace,Arial,sans-serif;color:#111;font-size:8.5pt;line-height:1.3}
        .receipt{width:100%;max-width:72mm;margin:0 auto;padding:2.5mm 2mm;overflow-wrap:anywhere}
        .center{text-align:center}.shop-logo{width:16mm;height:12mm;object-fit:contain;margin-bottom:3px}
        h1{font-size:11pt;margin:0 0 2px}p{margin:2px 0;font-size:8pt}
        .rule{border-top:1px dashed #444;margin:5px 0}
        .badge{display:inline-block;margin:4px 0;padding:2px 6px;border:1.5px solid #111;font-weight:700;font-size:8pt}
        .badge-cancel{border-color:#b91c1c;color:#b91c1c}
        .meta{font-size:8pt}.meta div{display:flex;justify-content:space-between;gap:6px}
        table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:8pt}th,td{padding:3px 1px;text-align:left;vertical-align:top;overflow-wrap:anywhere}
        th:nth-child(1){width:44%}th:nth-child(2),td:nth-child(2){width:12%;text-align:center}
        th:nth-child(3),td:nth-child(3){width:20%;text-align:right;white-space:nowrap}
        th:nth-child(4),td:nth-child(4){width:24%;text-align:right;white-space:nowrap}
        th{border-bottom:1px dashed #444}
        .totals{font-size:8.5pt}.totals div{display:flex;justify-content:space-between;padding:2px 0}
        .grand{font-size:10.5pt;font-weight:700;border-top:1px dashed #444;border-bottom:1px dashed #444;padding:4px 0!important;margin-top:3px}
        .footer{text-align:center;font-size:7.5pt;margin-top:8px;white-space:pre-line;overflow-wrap:anywhere}
        @media screen{body{background:#eef2f7;padding:10px}.receipt{background:#fff;padding:4mm;box-shadow:0 2px 8px #0002}}
        @media print{body{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
      </style></head><body><main class="receipt">
        ${isCancelled ? `<div class="center"><span class="badge badge-cancel">CANCELLED</span>${cancellationReason ? `<p>${escapeHtml(cancellationReason)}</p>` : ""}</div>` : ""}
        <div class="center">${logo}<h1>${safeBranchName}</h1>${settings.subtitle ? `<p>${escapeHtml(settings.subtitle)}</p>` : ""}${branchAddress}${branchPhone}${branchGst}</div>
        <div class="rule"></div>
        <div class="center"><strong>${escapeHtml(settings.title)}</strong>${isDuplicateCopy ? `<div><span class="badge">DUPLICATE COPY</span></div>` : ""}${isDuplicateCopy && (reprintedAt || reprintedBy) ? `<p>Reprinted${reprintedAt ? `: ${escapeHtml(formatBusinessDateTime(reprintedAt))}` : ""}${reprintedBy ? ` by ${escapeHtml(reprintedBy)}` : ""}</p>` : ""}</div>
        <div class="meta">
          <div><span>Invoice:</span><strong>${escapeHtml(savedInvoiceNumber)}</strong></div>
          <div><span>Date:</span><span>${escapeHtml(billDate)}</span></div>
          <div><span>Payment:</span><strong>${escapeHtml(formatPaymentMethod(paymentMethod))}</strong></div>
          <div><span>Customer:</span><span>${safeCustomerName}</span></div>
          <div><span>Mobile:</span><span>${safeCustomerMobile}</span></div>
          <div><span>Billed by:</span><span>${safeCashierName}</span></div>
        </div>
        <div class="rule"></div>
        <table><thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th>Amt</th></tr></thead><tbody>
          ${cart
            .map(
              (item) => `<tr><td>${escapeHtml(item.product.name)}${
                showWarranty && item.warranty
                  ? `<br><small>SN: ${item.serialNumbers.map(escapeHtml).join(", ")}</small>`
                  : ""
              }</td><td>${item.quantity}</td><td>${formatInr(item.product.price)}</td><td>${formatInr(
                Number(item.lineTotal ?? item.product.price * item.quantity)
              )}</td></tr>`
            )
            .join("")}
        </tbody></table>
        <div class="rule"></div>
        <div class="totals">
          <div><span>Subtotal</span><span>${formatInr(printedSubtotal)}</span></div>
          <div><span>Discount</span><span>- ${formatInr(printedDiscount)}</span></div>
          ${effectiveGstEnabled ? `<div><span>${escapeHtml(gstLabel || (rateSummary.length > 0 ? "Total GST" : `GST (${Number(gstRate)}%)`))}</span><span>${formatInr(printedGst)}</span></div>` : ""}
          <div class="grand"><span>TOTAL</span><span>${formatInr(printedGrandTotal)}</span></div>
        </div>
        ${thermalGstSummaryHtml}
        ${settings.footer ? `<div class="footer">${escapeHtml(settings.footer)}</div>` : ""}
        ${thermalInstagramBlock}
      </main></body></html>`;

  const invoice = isThermal
    ? thermalHtml
    : `<!doctype html>
      <html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Invoice ${escapeHtml(savedInvoiceNumber)}</title>
      <style>
        @page{${pageRule}}*{box-sizing:border-box}
        body{margin:0;font-family:Arial,sans-serif;color:#172033;font-size:9pt;line-height:1.35}
        .invoice{width:100%;margin:0 auto}.header{display:flex;align-items:center;justify-content:space-between;gap:10px;padding-bottom:9px;border-bottom:2px solid #243e70}
        .brand{display:flex;align-items:center;gap:10px;min-width:0;flex:1}.brand-info{min-width:0;overflow-wrap:anywhere}.brand-contact{margin-top:4px;font-size:7.5pt;color:#344054;overflow-wrap:anywhere}.shop-logo{width:25mm;height:18mm;object-fit:contain}
        h1{font-size:15pt;line-height:1.1;margin:0 0 3px;overflow-wrap:anywhere}.subtitle{font-size:8pt;color:#526277;margin:0}
        .invoice-meta{text-align:right;min-width:35mm;font-size:8pt}.invoice-meta h2{font-size:12pt;margin:0 0 5px}
        .shop-details{margin:6px 0 10px;font-size:8pt;color:#344054;overflow-wrap:anywhere}.social-details{margin-top:3px}.details{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:8px;background:#f6f8fb;border:1px solid #dce3ec;border-radius:4px;margin-bottom:10px;font-size:8pt;overflow-wrap:anywhere}.details strong{line-height:1.6}.billed-by{text-align:right}
        table{width:100%;border-collapse:collapse;margin-top:8px;font-size:7.5pt}th,td{border:1px solid #cbd5e1;padding:4px 4px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#f0f3f8;font-size:7pt;white-space:nowrap}
        .items-table{table-layout:fixed}
        .items-table th:nth-child(1){width:${showWarranty ? "38%" : "48%"}}.items-table th:nth-child(2){width:8%;text-align:center}.items-table th:nth-child(3){width:15%;text-align:right}.items-table th:nth-child(4){width:16%;text-align:right}${showWarranty ? ".items-table th:nth-child(5){width:23%}" : ""}
        .items-table td:nth-child(2){text-align:center}.items-table td:nth-child(3),.items-table td:nth-child(4){text-align:right;white-space:nowrap}td strong,td small{display:block}td small{color:#64748b;font-size:7pt;margin-top:2px}tr{break-inside:avoid}
        .gst-table{margin-top:4px;font-size:7pt}.gst-table th,.gst-table td{padding:3px 5px;text-align:right;white-space:nowrap}.gst-table th:first-child,.gst-table td:first-child{text-align:left}
        .totals{width:min(100%,68mm);margin:9px 0 0 auto;font-size:8pt}.totals div{display:flex;justify-content:space-between;gap:10px;padding:4px 2px}.grand{font-size:11pt;font-weight:700;border-top:1.5px solid #172033;margin-top:3px;padding-top:6px!important}
        .terms{margin-top:12px;padding:8px;border:1px solid #dce3ec;border-radius:4px;font-size:7.5pt;color:#344054}.terms h3{font-size:8pt;margin:0 0 4px}.terms p{margin:3px 0}
        .cancelled-banner{margin:0 0 10px;padding:8px 10px;border:2px solid #b91c1c;background:#fef2f2;color:#b91c1c;border-radius:4px;text-align:center;font-weight:700;font-size:10pt;letter-spacing:.06em}
        .cancelled-banner small{display:block;font-weight:400;font-size:8pt;letter-spacing:0;margin-top:3px;color:#7f1d1d}
        .cancelled-badge{display:inline-block;margin-top:4px;padding:2px 7px;border:1.5px solid #b91c1c;color:#b91c1c;font-weight:700;font-size:8pt;border-radius:3px;letter-spacing:.06em}
        .duplicate-badge{display:inline-block;margin-top:4px;padding:2px 7px;border:1.5px solid #243e70;color:#243e70;font-weight:700;font-size:7.5pt;border-radius:3px;letter-spacing:.05em}
        .reprint-meta{margin-top:3px;font-size:7pt;color:#526277}
        .footer{margin:14px 0 0;padding-top:7px;border-top:1px solid #dce3ec;text-align:center;color:#526277;font-size:8pt;white-space:pre-line;overflow-wrap:anywhere}
        @media screen{body{background:#eef2f7;padding:12px}.invoice{max-width:${screenMaxWidth};background:#fff;padding:8mm;box-shadow:0 2px 8px #0002}}
        .gst-wrap{width:100%;overflow-x:auto}
        @media screen and (max-width:640px){
          body{padding:0;font-size:10pt}.invoice{padding:4mm;box-shadow:none}
          .header{flex-direction:column;align-items:flex-start}.invoice-meta{text-align:left;min-width:0}
          .details{grid-template-columns:1fr}.billed-by{text-align:left}
          .items-table,.items-table tbody,.items-table tr,.items-table td{display:block;width:100%!important}
          .items-table thead{display:none}
          .items-table tr{border:1px solid #cbd5e1;border-radius:4px;margin-bottom:6px;padding:6px 8px}
          .items-table td{border:none;padding:2px 0;text-align:left!important;white-space:normal!important;font-size:9pt}
          .items-table td[data-label]{display:flex;justify-content:space-between;gap:10px}
          .items-table td[data-label]::before{content:attr(data-label);color:#526277;font-weight:600}
          .totals{width:100%}
          .gst-table{font-size:8pt}
        }
        @media print{body{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
      </style></head><body><main class="invoice">
        ${isCancelled ? `<div class="cancelled-banner">CANCELLED INVOICE${cancellationReason ? `<small>Reason: ${escapeHtml(cancellationReason)}</small>` : ""}</div>` : ""}
        <header class="header"><div class="brand">${logo}<div class="brand-info"><h1>${safeBranchName}</h1>${settings.subtitle ? `<p class="subtitle">${escapeHtml(settings.subtitle)}</p>` : ""}<div class="brand-contact">${branchAddress}${branchPhone}</div></div></div>
          <div class="invoice-meta"><h2>${escapeHtml(settings.title)}</h2><div><strong>Invoice:</strong> ${escapeHtml(savedInvoiceNumber)}</div><div><strong>${escapeHtml(invoiceBranch?.branch_code || "")}</strong></div><div><strong>Date:</strong> ${escapeHtml(billDate)}</div><div><strong>Payment:</strong> ${escapeHtml(formatPaymentMethod(paymentMethod))}</div>${isDuplicateCopy ? `<div class="duplicate-badge">DUPLICATE COPY</div>` : ""}${isDuplicateCopy && (reprintedAt || reprintedBy) ? `<div class="reprint-meta">Reprinted${reprintedAt ? `: ${escapeHtml(formatBusinessDateTime(reprintedAt))}` : ""}${reprintedBy ? ` by ${escapeHtml(reprintedBy)}` : ""}</div>` : ""}${isCancelled ? `<div class="cancelled-badge">CANCELLED</div>` : ""}</div></header>
        <div class="shop-details">${branchGst}${socialLine}</div>
        <section class="details"><div><strong>Bill To</strong><br>${safeCustomerName}<br>Mobile: ${safeCustomerMobile}<br>Address: ${safeAddress}</div><div class="billed-by"><strong>Billed by</strong><br>${safeCashierName}</div></section>
        <table class="items-table"><thead><tr><th>Product</th><th>Qty</th><th>Rate</th><th>Amount</th>${warrantyHeading}</tr></thead><tbody>${rows}</tbody></table>
        <div class="totals"><div><span>Subtotal</span><strong>${formatInr(printedSubtotal)}</strong></div><div><span>Discount</span><strong>- ${formatInr(printedDiscount)}</strong></div>
          ${effectiveGstEnabled ? `<div><span>${escapeHtml(gstLabel || (rateSummary.length > 0 ? "Total GST" : `GST (${Number(gstRate)}%)`))}</span><strong>${formatInr(printedGst)}</strong></div>` : ""}
          <div class="grand"><span>Total</span><strong>${formatInr(printedGrandTotal)}</strong></div></div>
        ${pageGstSummaryHtml}
        ${warrantyTerms}
        ${settings.footer ? `<footer class="footer">${escapeHtml(settings.footer)}</footer>` : ""}
        ${pageInstagramBlock}
      </main></body></html>`;

  printWindow.document.open();
  printWindow.document.write(invoice);
  printWindow.document.close();
  printWindow.focus();
  window.setTimeout(() => printWindow.print(), 500);
}
