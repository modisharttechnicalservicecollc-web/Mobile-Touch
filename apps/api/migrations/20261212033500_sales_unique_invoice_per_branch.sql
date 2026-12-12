-- Enforce unique invoice_number per branch on public.sales.
-- Note: trg_generate_branch_invoice_number (BEFORE INSERT) overwrites "PENDING"
-- with MT-XXXX before this constraint is checked.

DO $$
DECLARE
  v_dup_count integer;
BEGIN
  SELECT COUNT(*) INTO v_dup_count
  FROM (
    SELECT branch_id, invoice_number
    FROM public.sales
    GROUP BY branch_id, invoice_number
    HAVING COUNT(*) > 1
  ) AS duplicates;

  IF v_dup_count > 0 THEN
    RAISE EXCEPTION 'Cannot add unique invoice constraint: % duplicate (branch_id, invoice_number) group(s) found in public.sales', v_dup_count;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'sales_branch_invoice_number_unique'
      AND conrelid = 'public.sales'::regclass
  ) THEN
    ALTER TABLE public.sales
      ADD CONSTRAINT sales_branch_invoice_number_unique UNIQUE (branch_id, invoice_number);
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
