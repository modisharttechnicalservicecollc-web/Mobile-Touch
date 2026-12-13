export type Branch = {
  id: string;
  branch_code: string;
  branch_name: string;
};

export type InventoryItem = {
  id: string;
  product_code: string;
  barcode: string | null;
  product_name: string;
  brand: string | null;
  model: string | null;
  selling_price: number;
  quantity: number;
  low_stock_level: number;
  stock_status: string;
  stock_status_key?: "in_stock" | "low_stock" | "out_of_stock" | "never_stocked";
  has_branch_stock?: boolean;
  updated_at: string | null;
};

export type InventoryResponse = {
  success?: boolean;
  branch: Branch;
  inventory: InventoryItem[];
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
  initiated_at: string;
  received_at: string | null;
  initiated_by_name?: string | null;
  received_by_name?: string | null;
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
