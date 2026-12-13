export type Branch = {
  id: string;
  branch_code: string;
  branch_name: string;
};

export type InventoryBranchCell = {
  branch_id: string;
  branch_code: string;
  branch_name: string;
  quantity: number;
  has_branch_stock: boolean;
  low_stock_level: number;
  stock_status_key: "in_stock" | "low_stock" | "out_of_stock" | "not_stocked";
  stock_status: string;
};

export type InventoryItem = {
  id: string;
  product_code: string;
  barcode: string | null;
  product_name: string;
  brand: string | null;
  model: string | null;
  selling_price: number;
  cost_price?: number;
  quantity: number;
  total_quantity?: number;
  total_stock_value?: number;
  low_stock_level: number;
  stock_status: string;
  stock_status_key?: "in_stock" | "low_stock" | "out_of_stock" | "never_stocked" | "not_stocked";
  has_branch_stock?: boolean;
  updated_at?: string | null;
  branches?: InventoryBranchCell[];
  branch_id?: string;
  branch_code?: string;
  branch_name?: string;
};

export type InventoryResponse = {
  success?: boolean;
  all_branches?: boolean;
  branch: Branch | null;
  branches?: Branch[];
  inventory: InventoryItem[];
  low_stock_rows?: InventoryItem[];
  summary: {
    total_products: number;
    total_units: number;
    total_stock_value?: number;
    low_stock_products: number;
    out_of_stock_products: number;
    adjustment_history_count?: number;
  };
  error?: string;
};

export type TransferItem = {
  id: string;
  transfer_id: string;
  product_id: string;
  quantity: number;
  product: {
    id: string;
    product_code: string;
    product_name: string;
    brand: string | null;
    model: string | null;
  } | null;
};

export type TransferTimelineStep = {
  key: string;
  label: string;
  state: "completed" | "active" | "pending" | "cancelled";
  timestamp: string | null;
  user: string;
};

export type StockTransfer = {
  id: string;
  transfer_number: string;
  status: string;
  requested_at?: string | null;
  initiated_at: string | null;
  received_at: string | null;
  rejected_at?: string | null;
  rejection_reason?: string | null;
  requested_by_name?: string | null;
  initiated_by_name?: string | null;
  received_by_name?: string | null;
  rejected_by_name?: string | null;
  notes: string | null;
  from_branch: Branch | null;
  to_branch: Branch | null;
  items: TransferItem[];
  timeline?: TransferTimelineStep[];
};

export type StockAdjustmentAudit = {
  id: string;
  branch_id: string | null;
  user_id: string | null;
  user_name: string;
  user_exists: boolean;
  record_id: string;
  created_at: string;
  details: {
    adjustment_type?: string;
    quantity_changed?: number;
    old_quantity?: number;
    new_quantity?: number;
    reason?: string;
  } | null;
  branch: Branch | null;
  product: {
    id: string;
    product_code: string;
    product_name: string;
    brand: string | null;
    model: string | null;
  } | null;
};

export type BulkStockPreviewRow = {
  product_id: string;
  product_code: string;
  barcode: string | null;
  product_name: string;
  current_quantity: number;
  quantity_to_add: number;
  new_quantity: number;
  reason: string;
};
