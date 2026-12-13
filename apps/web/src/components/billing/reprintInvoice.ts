import { apiFetch } from "../../lib/api";
import { formatBusinessLongDate } from "../../lib/dateTime";
import { printInvoice } from "./invoicePrint";
import type { CartItem, InvoiceBranch } from "./types";

type SavedSaleRow = {
  id: string;
  invoice_number: string;
  invoice_date: string;
  customer_name: string | null;
  customer_mobile: string | null;
  payment_method?: string | null;
  subtotal: number;
  discount_amount: number;
  gst_enabled: boolean;
  gst_rate?: number | null;
  gst_amount: number;
  grand_total: number;
  status: string;
  cancellation_reason: string | null;
};

type SavedSaleItemRow = {
  product_id: string;
  quantity: number;
  selling_price: number;
  warranty_enabled: boolean;
  serial_number: string | null;
  serial_numbers: string[] | null;
  gst_rate?: number | null;
  price_includes_gst?: boolean | null;
  taxable_amount?: number | null;
  gst_amount?: number | null;
  line_total?: number | null;
  products: { product_name?: string; product_code?: string } | null;
};

export async function reprintSavedInvoice(saleId: string): Promise<void> {
  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    throw new Error("Please allow pop-ups to print the invoice.");
  }

  printWindow.document.write(
    "<p style='font-family:Arial;padding:20px'>Loading invoice, please wait...</p>"
  );

  try {
    const [reprintMeta, result] = await Promise.all([
      apiFetch<{ reprinted_by?: string; reprinted_at?: string }>(
        `/api/sales/${saleId}/reprint`,
        { method: "POST" }
      ),
      apiFetch<{
        sale: SavedSaleRow;
        items: SavedSaleItemRow[];
        branch: InvoiceBranch | null;
        cashier_name: string;
        customer_address: string;
      }>(`/api/sales/${saleId}/invoice`),
    ]);

    const savedSale = result.sale;
    const cartItems: CartItem[] = (result.items || []).map((row) => {
      const unitPrice = Number(row.selling_price || 0);
      const qty = Number(row.quantity || 0);
      return {
        product: {
          id: row.product_id,
          code: row.products?.product_code || "-",
          barcode: "",
          name: row.products?.product_name || "Product",
          brand: "",
          model: "",
          category: "",
          price: unitPrice,
          stock: 0,
        },
        quantity: qty,
        warranty: Boolean(row.warranty_enabled),
        serialNumber: row.serial_number || "",
        serialNumbers: Array.isArray(row.serial_numbers) ? row.serial_numbers : [],
        gst_rate: row.gst_rate !== null && row.gst_rate !== undefined ? Number(row.gst_rate) : undefined,
        price_includes_gst: row.price_includes_gst !== null && row.price_includes_gst !== undefined ? Boolean(row.price_includes_gst) : undefined,
        taxable_amount: row.taxable_amount !== null && row.taxable_amount !== undefined ? Number(row.taxable_amount) : undefined,
        gst_amount: row.gst_amount !== null && row.gst_amount !== undefined ? Number(row.gst_amount) : undefined,
        lineTotal:
          row.line_total !== null && row.line_total !== undefined
            ? Number(row.line_total)
            : unitPrice * qty,
      };
    });

    const hasSavedGstRate =
      savedSale.gst_rate !== null &&
      savedSale.gst_rate !== undefined &&
      Number.isFinite(Number(savedSale.gst_rate));

    const gstLabel = savedSale.gst_enabled
      ? hasSavedGstRate
        ? `GST (${Number(savedSale.gst_rate)}%)`
        : "GST"
      : undefined;

    printInvoice({
      printWindow,
      savedInvoiceNumber: savedSale.invoice_number,
      invoiceBranch: result.branch,
      customerName: savedSale.customer_name || "-",
      customerMobile: savedSale.customer_mobile || "-",
      address: result.customer_address || "-",
      cashierName: result.cashier_name || "-",
      billDate: formatBusinessLongDate(savedSale.invoice_date),
      paymentMethod: savedSale.payment_method ?? null,
      cart: cartItems,
      gstEnabled: Boolean(savedSale.gst_enabled),
      gstRate: hasSavedGstRate ? String(savedSale.gst_rate) : "0",
      gstLabel,
      isCancelled: savedSale.status?.toLowerCase() === "cancelled",
      cancellationReason: savedSale.cancellation_reason,
      isDuplicateCopy: true,
      reprintedAt: reprintMeta.reprinted_at || new Date().toISOString(),
      reprintedBy: reprintMeta.reprinted_by || null,
      fallbackTotals: {
        subtotal: Number(savedSale.subtotal || 0),
        discountAmount: Number(savedSale.discount_amount || 0),
        gstAmount: Number(savedSale.gst_amount || 0),
        finalTotal: Number(savedSale.grand_total || 0),
      },
      serverTotals: {
        subtotal: Number(savedSale.subtotal || 0),
        discount_amount: Number(savedSale.discount_amount || 0),
        gst_amount: Number(savedSale.gst_amount || 0),
        grand_total: Number(savedSale.grand_total || 0),
      },
    });
  } catch (err) {
    printWindow.close();
    throw err;
  }
}
