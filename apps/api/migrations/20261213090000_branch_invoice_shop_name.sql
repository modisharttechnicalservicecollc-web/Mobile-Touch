-- Add per-branch business display name for printed and shared invoices.
-- Defaults to NULL so callers fall back to branch_name when unset.

ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS invoice_shop_name text NULL;

ALTER TABLE public.branches
  DROP CONSTRAINT IF EXISTS branches_invoice_shop_name_check;

ALTER TABLE public.branches
  ADD CONSTRAINT branches_invoice_shop_name_check
  CHECK (invoice_shop_name IS NULL OR char_length(invoice_shop_name) <= 120);

NOTIFY pgrst, 'reload schema';
