export type OtherBranchAvailability = {
  branch_id: string;
  branch_code: string;
  branch_name: string;
  quantity: number;
};

export type Product = {
  id: string;
  code: string;
  barcode: string;
  name: string;
  brand: string;
  model: string;
  compatible_models?: string;
  photo_url?: string | null;
  category: string;
  price: number;
  gst_rate?: number;
  price_includes_gst?: boolean;
  stock: number;
  other_branches?: OtherBranchAvailability[];
};

export type GstModeOverride = "inclusive" | "exclusive" | "none";

export type CartItem = {
  product: Product;
  quantity: number;
  warranty: boolean;
  serialNumber: string;
  serialNumbers: string[];
  gst_mode_override?: GstModeOverride | null;
  gst_rate_override?: number | null;
  gst_rate?: number;
  price_includes_gst?: boolean;
  taxable_amount?: number;
  gst_amount?: number;
  lineTotal?: number;
};

export type GstRateSummaryRow = {
  rate: number;
  taxableAmount: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  totalGst: number;
};

export type Branch = {
  id: string;
  branch_code: string;
  branch_name: string;
  gst_registration_type?: "regular" | "composition" | "unregistered" | null;
};

export type InvoicePrintSettings = {
  paper_size?: "A5" | "A4" | "80mm";
  title?: string;
  subtitle?: string;
  show_logo?: boolean;
  show_gst_number?: boolean;
  show_warranty_serial?: boolean;
  footer?: string;
};

export type InvoiceBranch = {
  branch_code: string;
  branch_name: string;
  invoice_shop_name?: string | null;
  address: string | null;
  phone: string | null;
  gst_number: string | null;
  gst_registration_type?: "regular" | "composition" | "unregistered" | null;
  logo_url: string | null;
  instagram_url?: string | null;
  social_media: Record<string, unknown> | null;
  invoice_settings: InvoicePrintSettings | null;
};

export type BranchStock = {
  branch_id: string;
  product_id: string;
  quantity: number;
};

export type SavedSaleTotals = {
  subtotal?: number;
  discount_amount?: number;
  gst_amount?: number;
  grand_total?: number;
};
