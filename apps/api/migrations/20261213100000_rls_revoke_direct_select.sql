-- Revoke direct SELECT (and all other privileges) from PUBLIC, anon, and authenticated
-- on all public tables, and drop any remaining anon/authenticated RLS policies.
-- Do NOT run before verifying pg_policies / grants in Supabase SQL Editor.

DO $$
DECLARE
  v_table text;
  v_tables text[] := ARRAY[
    'audit_logs',
    'branch_invoice_sequences',
    'branch_stock',
    'branches',
    'cash_closings',
    'categories',
    'customers',
    'expense_categories',
    'expenses',
    'invoice_share_tokens',
    'password_reset_requests',
    'products',
    'profiles',
    'purchase_items',
    'purchases',
    'sale_items',
    'sales',
    'stock_transfer_items',
    'stock_transfers',
    'suppliers'
  ];
  v_pol record;
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', v_table);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated;', v_table);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role;', v_table);
  END LOOP;

  FOR v_pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (roles && ARRAY['public', 'anon', 'authenticated']::name[])
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I;', v_pol.policyname, v_pol.schemaname, v_pol.tablename);
  END LOOP;
END
$$;

REVOKE ALL ON public.staff_sales_summary FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.staff_sales_summary TO service_role;

NOTIFY pgrst, 'reload schema';
