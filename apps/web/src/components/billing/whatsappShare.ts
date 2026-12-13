import { apiFetch } from "../../lib/api";
import { buildWhatsAppShareUrl } from "./whatsappLink";

export type ShareSaleResponse = {
  share_url: string;
  share_path: string;
  expires_at: string;
  invoice_number: string;
  customer_mobile: string;
  grand_total: number;
  shop_name: string;
  instagram_url?: string | null;
};

export async function shareSaleOnWhatsApp(saleId: string): Promise<ShareSaleResponse> {
  const result = await apiFetch<ShareSaleResponse>(`/api/sales/${saleId}/share`, {
    method: "POST",
  });

  const resolvedUrl = result.share_url.startsWith("http")
    ? result.share_url
    : `${window.location.origin}${result.share_path}`;

  const waUrl = buildWhatsAppShareUrl({
    shopName: result.shop_name,
    invoiceNumber: result.invoice_number,
    grandTotal: result.grand_total,
    shareUrl: resolvedUrl,
    customerMobile: result.customer_mobile,
    instagramUrl: result.instagram_url,
  });

  window.open(waUrl, "_blank", "noopener,noreferrer");
  return result;
}
