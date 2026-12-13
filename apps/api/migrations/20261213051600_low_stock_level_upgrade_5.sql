-- Update branch_stock low_stock_level from old default (<= 1 or NULL) to 5
-- Review and apply in Supabase SQL Editor.

UPDATE public.branch_stock
   SET low_stock_level = 5
 WHERE low_stock_level IS NULL OR low_stock_level <= 1;

ALTER TABLE public.branch_stock
  ALTER COLUMN low_stock_level SET DEFAULT 5;

NOTIFY pgrst, 'reload schema';
