-- Set default low_stock_level = 5 on branch_stock and backfill existing NULL or 0 rows
-- Review and apply in Supabase SQL Editor.

UPDATE public.branch_stock
   SET low_stock_level = 5
 WHERE low_stock_level IS NULL OR low_stock_level <= 0;

ALTER TABLE public.branch_stock
  ALTER COLUMN low_stock_level SET DEFAULT 5;

NOTIFY pgrst, 'reload schema';
