export function normalizeWhatsAppPhone(mobile: string | null | undefined): string {
  const digits = String(mobile || "").replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length >= 11 && digits.length <= 15) {
    return digits;
  }
  return "";
}

export function buildWhatsAppShareUrl({
  shopName,
  invoiceNumber,
  grandTotal,
  shareUrl,
  customerMobile,
  instagramUrl,
}: {
  shopName: string;
  invoiceNumber: string;
  grandTotal: number;
  shareUrl: string;
  customerMobile?: string | null;
  instagramUrl?: string | null;
}): string {
  const formattedTotal = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(grandTotal || 0));

  const lines = [
    `*${shopName}*`,
    `Invoice: ${invoiceNumber}`,
    `Total: ${formattedTotal}`,
    `View your bill: ${shareUrl}`,
  ];

  const trimmedIg = typeof instagramUrl === "string" ? instagramUrl.trim() : "";
  if (trimmedIg) {
    lines.push(`Follow us on Instagram: ${trimmedIg}`);
  }

  const phone = normalizeWhatsAppPhone(customerMobile);
  const query = `text=${encodeURIComponent(lines.join("\n"))}`;
  return phone ? `https://wa.me/${phone}?${query}` : `https://wa.me/?${query}`;
}
