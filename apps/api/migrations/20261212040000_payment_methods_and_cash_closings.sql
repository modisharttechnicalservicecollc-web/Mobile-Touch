-- ============================================================================
-- Migration: Payment methods (sales & expenses) + End-of-Day Cash Closings
-- ============================================================================

-- 1. Enforce lowercase payment methods on sales (table is empty; fully validated)
ALTER TABLE public.sales
  ALTER COLUMN payment_method SET DEFAULT 'cash';

ALTER TABLE public.sales
  ALTER COLUMN payment_method SET NOT NULL;

ALTER TABLE public.sales
  DROP CONSTRAINT IF EXISTS sales_payment_method_check;

ALTER TABLE public.sales
  ADD CONSTRAINT sales_payment_method_check
  CHECK (payment_method IN ('cash', 'upi', 'card', 'other'));

-- 2. Option A: Add nullable payment_method to expenses for new entries
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS payment_method TEXT;

ALTER TABLE public.expenses
  DROP CONSTRAINT IF EXISTS expenses_payment_method_check;

ALTER TABLE public.expenses
  ADD CONSTRAINT expenses_payment_method_check
  CHECK (payment_method IN ('cash', 'upi', 'card', 'bank', 'other'));

-- 3. End-of-Day Cash Closings table (one per branch per business day)
CREATE TABLE IF NOT EXISTS public.cash_closings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES public.branches(id),
  closing_date DATE NOT NULL,

  -- Drawer figures
  opening_float NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (opening_float >= 0),
  counted_cash NUMERIC(12, 2) NOT NULL CHECK (counted_cash >= 0),
  cash_left_in_drawer NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (cash_left_in_drawer >= 0),
  cash_handed_over NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (cash_handed_over >= 0),

  -- Snapshot of server-calculated figures at closing time
  -- expected_cash may be negative if an earlier day's cash bill is refunded today
  expected_cash NUMERIC(12, 2) NOT NULL,
  variance NUMERIC(12, 2) NOT NULL,
  cash_sales_total NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (cash_sales_total >= 0),
  cash_refunds_total NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (cash_refunds_total >= 0),
  cash_expenses_total NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (cash_expenses_total >= 0),
  payment_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
  snapshot_sale_count INTEGER NOT NULL DEFAULT 0 CHECK (snapshot_sale_count >= 0),
  snapshot_cancelled_count INTEGER NOT NULL DEFAULT 0 CHECK (snapshot_cancelled_count >= 0),
  snapshot_expense_count INTEGER NOT NULL DEFAULT 0 CHECK (snapshot_expense_count >= 0),

  notes TEXT,
  submitted_by UUID REFERENCES public.profiles(id),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES public.profiles(id),
  updated_at TIMESTAMPTZ,

  CONSTRAINT cash_closings_branch_date_unique UNIQUE (branch_id, closing_date),
  CONSTRAINT cash_closings_drawer_split_check CHECK (
    counted_cash = cash_left_in_drawer + cash_handed_over
  )
);

-- RLS enabled; all reads/writes go through the Express API (service_role)
ALTER TABLE public.cash_closings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.cash_closings FROM PUBLIC;
REVOKE ALL ON TABLE public.cash_closings FROM anon, authenticated;
GRANT ALL ON TABLE public.cash_closings TO service_role;

NOTIFY pgrst, 'reload schema';
