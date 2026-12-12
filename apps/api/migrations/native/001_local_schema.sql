-- Mobile Touch native PostgreSQL foundation.
-- This is a source-controlled local-install migration; it is NOT applied to Supabase.
-- Legacy metadata is the reference. Review and integration validation are required
-- before an installer or any business-data import can use this schema.

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;

CREATE TABLE local_auth_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_sign_in_at timestamptz,
  CONSTRAINT local_auth_users_email_normalized CHECK (email IS NULL OR email = lower(btrim(email)))
);

CREATE UNIQUE INDEX local_auth_users_email_key
  ON local_auth_users (email)
  WHERE email IS NOT NULL;

CREATE TABLE local_auth_sessions (
  token_hash char(64) PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES local_auth_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CONSTRAINT local_auth_sessions_expiry_check CHECK (expires_at > created_at)
);

CREATE INDEX local_auth_sessions_user_active_idx
  ON local_auth_sessions (user_id, expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_code varchar NOT NULL UNIQUE,
  branch_name varchar NOT NULL,
  address text,
  phone varchar,
  gst_number varchar,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  logo_url text,
  social_media jsonb,
  invoice_settings jsonb NOT NULL DEFAULT '{"title":"Retail Invoice","footer":"Thank you for shopping with us!","subtitle":"Mobile Accessories Store","show_logo":true,"paper_size":"A5","show_gst_number":true,"show_warranty_serial":true}'::jsonb
);

CREATE TABLE categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_name varchar NOT NULL UNIQUE,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE expense_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_name varchar NOT NULL UNIQUE,
  is_active boolean DEFAULT true
);

CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mobile varchar NOT NULL UNIQUE,
  customer_name varchar NOT NULL,
  alternate_mobile varchar,
  address text,
  created_at timestamptz DEFAULT now(),
  is_active boolean NOT NULL DEFAULT true,
  CONSTRAINT customers_mobile_check CHECK (mobile::text ~ '^[0-9]{10}$'::text)
);

CREATE TABLE suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_name varchar NOT NULL,
  contact_person varchar,
  phone varchar,
  alternate_phone varchar,
  address text,
  gst_number varchar,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE profiles (
  id uuid PRIMARY KEY REFERENCES local_auth_users(id) ON DELETE CASCADE,
  full_name varchar NOT NULL,
  role varchar NOT NULL,
  branch_id uuid REFERENCES branches(id),
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  mobile_number text,
  CONSTRAINT profiles_role_check CHECK (role::text = ANY (ARRAY['owner'::varchar, 'admin'::varchar, 'staff'::varchar]::text[]))
);

CREATE UNIQUE INDEX profiles_mobile_number_key
  ON profiles (mobile_number)
  WHERE mobile_number IS NOT NULL;

CREATE TABLE products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_code varchar NOT NULL UNIQUE,
  barcode varchar UNIQUE,
  product_name varchar NOT NULL,
  brand varchar,
  model varchar,
  category_id uuid REFERENCES categories(id),
  selling_price numeric NOT NULL DEFAULT 0,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  CONSTRAINT products_selling_price_check CHECK (selling_price >= 0::numeric)
);

CREATE TABLE branch_invoice_sequences (
  branch_id uuid PRIMARY KEY REFERENCES branches(id),
  last_number bigint NOT NULL DEFAULT 0,
  CONSTRAINT branch_invoice_sequences_last_number_check CHECK (last_number >= 0)
);

CREATE TABLE branch_stock (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  product_id uuid NOT NULL REFERENCES products(id),
  quantity integer NOT NULL DEFAULT 0,
  low_stock_level integer NOT NULL DEFAULT 5,
  updated_at timestamptz DEFAULT now(),
  CONSTRAINT branch_stock_quantity_check CHECK (quantity >= 0),
  CONSTRAINT branch_stock_branch_id_product_id_key UNIQUE (branch_id, product_id)
);

CREATE TABLE purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_number varchar NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  supplier_id uuid REFERENCES suppliers(id),
  purchase_date date NOT NULL DEFAULT CURRENT_DATE,
  total_amount numeric NOT NULL DEFAULT 0,
  notes text,
  status varchar NOT NULL DEFAULT 'received',
  created_by uuid REFERENCES local_auth_users(id),
  created_at timestamptz DEFAULT now(),
  supplier_name text,
  CONSTRAINT purchases_status_check CHECK (status::text = ANY (ARRAY['draft'::varchar, 'received'::varchar, 'cancelled'::varchar]::text[]))
);

CREATE TABLE purchase_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id uuid NOT NULL REFERENCES purchases(id),
  product_id uuid NOT NULL REFERENCES products(id),
  quantity integer NOT NULL,
  purchase_price numeric NOT NULL,
  total_cost numeric NOT NULL,
  CONSTRAINT purchase_items_purchase_price_check CHECK (purchase_price >= 0::numeric),
  CONSTRAINT purchase_items_quantity_check CHECK (quantity > 0),
  CONSTRAINT purchase_items_total_cost_check CHECK (total_cost >= 0::numeric)
);

CREATE TABLE sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number varchar NOT NULL,
  branch_id uuid NOT NULL REFERENCES branches(id),
  customer_id uuid REFERENCES customers(id),
  invoice_date timestamptz NOT NULL DEFAULT now(),
  subtotal numeric NOT NULL DEFAULT 0,
  discount_type varchar,
  discount_value numeric NOT NULL DEFAULT 0,
  discount_amount numeric NOT NULL DEFAULT 0,
  gst_enabled boolean NOT NULL DEFAULT false,
  gst_amount numeric NOT NULL DEFAULT 0,
  grand_total numeric NOT NULL DEFAULT 0,
  status varchar NOT NULL DEFAULT 'completed',
  created_by uuid REFERENCES local_auth_users(id),
  created_at timestamptz DEFAULT now(),
  customer_name text,
  customer_mobile text,
  payment_method text,
  cancelled_by uuid REFERENCES local_auth_users(id),
  cancelled_at timestamptz,
  cancellation_reason text,
  CONSTRAINT sales_discount_type_check CHECK (discount_type IS NULL OR discount_type::text = ANY (ARRAY['percentage'::varchar, 'fixed'::varchar]::text[])),
  CONSTRAINT sales_status_check CHECK (status::text = ANY (ARRAY['completed'::varchar, 'cancelled'::varchar]::text[]))
);

CREATE TABLE sale_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id uuid NOT NULL REFERENCES sales(id),
  product_id uuid NOT NULL REFERENCES products(id),
  quantity integer NOT NULL,
  selling_price numeric NOT NULL,
  warranty_enabled boolean NOT NULL DEFAULT false,
  serial_number varchar,
  line_total numeric NOT NULL,
  serial_numbers jsonb DEFAULT '[]'::jsonb,
  CONSTRAINT sale_items_quantity_check CHECK (quantity > 0),
  CONSTRAINT sale_items_warranty_serial_check CHECK (warranty_enabled = false OR (serial_number IS NOT NULL AND length(btrim(serial_number)) > 0))
);

CREATE TABLE stock_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_number varchar NOT NULL UNIQUE,
  from_branch_id uuid NOT NULL REFERENCES branches(id),
  to_branch_id uuid NOT NULL REFERENCES branches(id),
  status varchar NOT NULL DEFAULT 'pending',
  initiated_by uuid REFERENCES local_auth_users(id),
  received_by uuid REFERENCES local_auth_users(id),
  initiated_at timestamptz DEFAULT now(),
  received_at timestamptz,
  notes text,
  CONSTRAINT stock_transfers_check CHECK (from_branch_id <> to_branch_id),
  CONSTRAINT stock_transfers_status_check CHECK (status::text = ANY (ARRAY['pending'::varchar, 'received'::varchar, 'cancelled'::varchar]::text[]))
);

CREATE TABLE stock_transfer_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id uuid NOT NULL REFERENCES stock_transfers(id),
  product_id uuid NOT NULL REFERENCES products(id),
  quantity integer NOT NULL,
  CONSTRAINT stock_transfer_items_quantity_check CHECK (quantity > 0)
);

CREATE TABLE expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  category_id uuid REFERENCES expense_categories(id),
  expense_title varchar NOT NULL,
  amount numeric NOT NULL,
  expense_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text,
  created_by uuid REFERENCES local_auth_users(id),
  created_at timestamptz DEFAULT now(),
  CONSTRAINT expenses_amount_check CHECK (amount >= 0::numeric)
);

CREATE TABLE audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid REFERENCES branches(id),
  user_id uuid REFERENCES local_auth_users(id),
  action varchar NOT NULL,
  table_name varchar,
  record_id uuid,
  details jsonb,
  created_at timestamptz DEFAULT now()
);

CREATE INDEX audit_logs_branch_created_at_idx ON audit_logs (branch_id, created_at DESC);
CREATE INDEX expenses_branch_date_idx ON expenses (branch_id, expense_date DESC);
CREATE INDEX products_active_name_idx ON products (is_active, product_name);
CREATE INDEX sales_branch_invoice_date_idx ON sales (branch_id, invoice_date DESC);
CREATE INDEX sales_created_by_created_at_idx ON sales (created_by, created_at DESC);
CREATE INDEX purchases_branch_date_idx ON purchases (branch_id, purchase_date DESC);
CREATE INDEX stock_transfers_from_status_idx ON stock_transfers (from_branch_id, status);
CREATE INDEX stock_transfers_to_status_idx ON stock_transfers (to_branch_id, status);

