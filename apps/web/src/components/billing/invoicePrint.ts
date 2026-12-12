import { formatPaymentMethod } from "../../constants/paymentMethods";
import type { CartItem, InvoiceBranch, InvoicePrintSettings, SavedSaleTotals } from "./types";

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
  const safeCustomerName = escapeHtml(customerName);
  const safeCustomerMobile = escapeHtml(customerMobile);
  const safeAddress = escapeHtml(address || "-");
  const safeCashierName = escapeHtml(cashierName || "-");

  const settings: Required<InvoicePrintSettings> = {
    paper_size: invoiceBranch?.invoice_settings?.paper_size === "A4" ? "A4" : "A5",
    title: invoiceBranch?.invoice_settings?.title || "Retail Invoice",
    subtitle: invoiceBranch?.invoice_settings?.subtitle || "Mobile Accessories Store",
    show_logo: invoiceBranch?.invoice_settings?.show_logo ?? true,
    show_gst_number: invoiceBranch?.invoice_settings?.show_gst_number ?? true,
    show_warranty_serial: invoiceBranch?.invoice_settings?.show_warranty_serial ?? true,
    footer: invoiceBranch?.invoice_settings?.footer || "Thank you for shopping with us!",
  };

  const safeBranchName = escapeHtml(invoiceBranch?.branch_name || "MOBILE TOUCH");
  const branchAddress = invoiceBranch?.address ? `<div>${escapeHtml(invoiceBranch.address)}</div>` : "";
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
        <td>${item.quantity}</td>
        <td>₹${item.product.price.toFixed(2)}</td>
        <td>₹${Number(item.lineTotal ?? item.product.price * item.quantity).toFixed(2)}</td>
        ${
          showWarranty
            ? `<td>${
                item.warranty
                  ? `Yes<br>Serial: ${item.serialNumbers
                      .map((serial, index) => `${index + 1}. ${escapeHtml(serial)}`)
                      .join("<br>")}`
                  : "No"
              }</td>`
            : ""
        }
      </tr>`
    )
    .join("");

  const invoice = `<!doctype html>
      <html><head><meta charset="UTF-8"><title>Invoice ${escapeHtml(savedInvoiceNumber)}</title>
      <style>
        @page{size:${settings.paper_size} portrait;margin:6mm}*{box-sizing:border-box}
        body{margin:0;font-family:Arial,sans-serif;color:#172033;font-size:9pt;line-height:1.35}
        .invoice{width:100%;margin:0 auto}.header{display:flex;align-items:center;justify-content:space-between;gap:10px;padding-bottom:9px;border-bottom:2px solid #243e70}
        .brand{display:flex;align-items:center;gap:10px;min-width:0;flex:1}.brand-info{min-width:0;overflow-wrap:anywhere}.brand-contact{margin-top:4px;font-size:7.5pt;color:#344054;overflow-wrap:anywhere}.shop-logo{width:25mm;height:18mm;object-fit:contain}
        h1{font-size:15pt;line-height:1.1;margin:0 0 3px;overflow-wrap:anywhere}.subtitle{font-size:8pt;color:#526277;margin:0}
        .invoice-meta{text-align:right;min-width:35mm;font-size:8pt}.invoice-meta h2{font-size:12pt;margin:0 0 5px}
        .shop-details{margin:6px 0 10px;font-size:8pt;color:#344054;overflow-wrap:anywhere}.social-details{margin-top:3px}.details{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:8px;background:#f6f8fb;border:1px solid #dce3ec;border-radius:4px;margin-bottom:10px;font-size:8pt;overflow-wrap:anywhere}.details strong{line-height:1.6}.billed-by{text-align:right}
        table{width:100%;border-collapse:collapse;table-layout:fixed;margin-top:8px;font-size:7.5pt}th,td{border:1px solid #cbd5e1;padding:4px 3px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#f0f3f8;font-size:7pt}
        th:nth-child(1){width:${showWarranty ? "38%" : "48%"}}th:nth-child(2){width:8%;text-align:center}th:nth-child(3){width:15%;text-align:right}th:nth-child(4){width:16%;text-align:right}${showWarranty ? "th:nth-child(5){width:23%}" : ""}
        td:nth-child(2){text-align:center}td:nth-child(3),td:nth-child(4){text-align:right;white-space:nowrap}td strong,td small{display:block}td small{color:#64748b;font-size:7pt;margin-top:2px}tr{break-inside:avoid}
        .totals{width:min(100%,68mm);margin:9px 0 0 auto;font-size:8pt}.totals div{display:flex;justify-content:space-between;gap:10px;padding:4px 2px}.grand{font-size:11pt;font-weight:700;border-top:1.5px solid #172033;margin-top:3px;padding-top:6px!important}
        .terms{margin-top:12px;padding:8px;border:1px solid #dce3ec;border-radius:4px;font-size:7.5pt;color:#344054}.terms h3{font-size:8pt;margin:0 0 4px}.terms p{margin:3px 0}
        .cancelled-banner{margin:0 0 10px;padding:8px 10px;border:2px solid #b91c1c;background:#fef2f2;color:#b91c1c;border-radius:4px;text-align:center;font-weight:700;font-size:10pt;letter-spacing:.06em}
        .cancelled-banner small{display:block;font-weight:400;font-size:8pt;letter-spacing:0;margin-top:3px;color:#7f1d1d}
        .cancelled-badge{display:inline-block;margin-top:4px;padding:2px 7px;border:1.5px solid #b91c1c;color:#b91c1c;font-weight:700;font-size:8pt;border-radius:3px;letter-spacing:.06em}
        .duplicate-badge{display:inline-block;margin-top:4px;padding:2px 7px;border:1.5px solid #243e70;color:#243e70;font-weight:700;font-size:7.5pt;border-radius:3px;letter-spacing:.05em}
        .reprint-meta{margin-top:3px;font-size:7pt;color:#526277}
        .footer{margin:14px 0 0;padding-top:7px;border-top:1px solid #dce3ec;text-align:center;color:#526277;font-size:8pt;white-space:pre-line;overflow-wrap:anywhere}
        @media screen{body{background:#eef2f7;padding:12px}.invoice{max-width:${settings.paper_size === "A5" ? "138mm" : "198mm"};background:#fff;padding:8mm;box-shadow:0 2px 8px #0002}}
        @media print{body{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
      </style></head><body><main class="invoice">
        ${isCancelled ? `<div class="cancelled-banner">CANCELLED INVOICE${cancellationReason ? `<small>Reason: ${escapeHtml(cancellationReason)}</small>` : ""}</div>` : ""}
        <header class="header"><div class="brand">${logo}<div class="brand-info"><h1>${safeBranchName}</h1>${settings.subtitle ? `<p class="subtitle">${escapeHtml(settings.subtitle)}</p>` : ""}<div class="brand-contact">${branchAddress}${branchPhone}</div></div></div>
          <div class="invoice-meta"><h2>${escapeHtml(settings.title)}</h2><div><strong>Invoice:</strong> ${escapeHtml(savedInvoiceNumber)}</div><div><strong>${escapeHtml(invoiceBranch?.branch_code || "")}</strong></div><div><strong>Date:</strong> ${escapeHtml(billDate)}</div><div><strong>Payment:</strong> ${escapeHtml(formatPaymentMethod(paymentMethod))}</div>${isDuplicateCopy ? `<div class="duplicate-badge">DUPLICATE COPY</div>` : ""}${isDuplicateCopy && (reprintedAt || reprintedBy) ? `<div class="reprint-meta">Reprinted${reprintedAt ? `: ${escapeHtml(new Date(reprintedAt).toLocaleString("en-IN"))}` : ""}${reprintedBy ? ` by ${escapeHtml(reprintedBy)}` : ""}</div>` : ""}${isCancelled ? `<div class="cancelled-badge">CANCELLED</div>` : ""}</div></header>
        <div class="shop-details">${branchGst}${socialLine}</div>
        <section class="details"><div><strong>Bill To</strong><br>${safeCustomerName}<br>Mobile: ${safeCustomerMobile}<br>Address: ${safeAddress}</div><div class="billed-by"><strong>Billed by</strong><br>${safeCashierName}</div></section>
        <table><thead><tr><th>Product</th><th>Qty</th><th>Rate</th><th>Amount</th>${warrantyHeading}</tr></thead><tbody>${rows}</tbody></table>
        <div class="totals"><div><span>Subtotal</span><strong>₹${printedSubtotal.toFixed(2)}</strong></div><div><span>Discount</span><strong>- ₹${printedDiscount.toFixed(2)}</strong></div>
          ${gstEnabled ? `<div><span>${escapeHtml(gstLabel || `GST (${Number(gstRate)}%)`)}</span><strong>₹${printedGst.toFixed(2)}</strong></div>` : ""}
          <div class="grand"><span>Total</span><strong>₹${printedGrandTotal.toFixed(2)}</strong></div></div>
        ${warrantyTerms}
        ${settings.footer ? `<footer class="footer">${escapeHtml(settings.footer)}</footer>` : ""}
      </main></body></html>`;

  printWindow.document.open();
  printWindow.document.write(invoice);
  printWindow.document.close();
  printWindow.focus();
  window.setTimeout(() => printWindow.print(), 500);
}
