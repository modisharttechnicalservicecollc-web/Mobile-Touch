-- Owner-only business data reset: also clears branch_invoice_sequences,
-- cash_closings, invoice_share_tokens, and password_reset_requests.
CREATE OR REPLACE FUNCTION public.reset_business_data(p_actor_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_role text;
  v_sales integer := 0;
  v_sale_items integer := 0;
  v_invoice_share_tokens integer := 0;
  v_customers integer := 0;
  v_purchases integer := 0;
  v_purchase_items integer := 0;
  v_expenses integer := 0;
  v_cash_closings integer := 0;
  v_stock_transfers integer := 0;
  v_stock_transfer_items integer := 0;
  v_branch_stock integer := 0;
  v_branch_invoice_sequences integer := 0;
  v_password_reset_requests integer := 0;
  v_products integer := 0;
BEGIN
  IF p_actor_user_id IS NULL THEN
    RAISE EXCEPTION 'An active Owner is required';
  END IF;

  SELECT role INTO v_role
  FROM public.profiles
  WHERE id = p_actor_user_id AND is_active = true;

  IF v_role IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'Active Owner access required';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mobile_touch_business_reset', 0));

  -- Keep audit event metadata while removing transaction/customer details and
  -- record identifiers that would otherwise point to deleted rows.
  UPDATE public.audit_logs
  SET record_id = NULL,
      details = pg_catalog.jsonb_build_object('redacted', true, 'reason', 'Business data reset')
  WHERE table_name IN (
    'sales', 'sale_items', 'invoice_share_tokens', 'customers', 'products',
    'branch_stock', 'purchases', 'purchase_items', 'expenses', 'cash_closings',
    'stock_transfers', 'stock_transfer_items', 'password_reset_requests'
  );

  DELETE FROM public.invoice_share_tokens;
  GET DIAGNOSTICS v_invoice_share_tokens = ROW_COUNT;

  DELETE FROM public.sale_items;
  GET DIAGNOSTICS v_sale_items = ROW_COUNT;

  DELETE FROM public.sales;
  GET DIAGNOSTICS v_sales = ROW_COUNT;

  DELETE FROM public.customers;
  GET DIAGNOSTICS v_customers = ROW_COUNT;

  DELETE FROM public.purchase_items;
  GET DIAGNOSTICS v_purchase_items = ROW_COUNT;

  DELETE FROM public.purchases;
  GET DIAGNOSTICS v_purchases = ROW_COUNT;

  DELETE FROM public.expenses;
  GET DIAGNOSTICS v_expenses = ROW_COUNT;

  DELETE FROM public.cash_closings;
  GET DIAGNOSTICS v_cash_closings = ROW_COUNT;

  DELETE FROM public.stock_transfer_items;
  GET DIAGNOSTICS v_stock_transfer_items = ROW_COUNT;

  DELETE FROM public.stock_transfers;
  GET DIAGNOSTICS v_stock_transfers = ROW_COUNT;

  DELETE FROM public.branch_stock;
  GET DIAGNOSTICS v_branch_stock = ROW_COUNT;

  DELETE FROM public.branch_invoice_sequences;
  GET DIAGNOSTICS v_branch_invoice_sequences = ROW_COUNT;

  DELETE FROM public.password_reset_requests;
  GET DIAGNOSTICS v_password_reset_requests = ROW_COUNT;

  DELETE FROM public.products;
  GET DIAGNOSTICS v_products = ROW_COUNT;

  INSERT INTO public.audit_logs (branch_id, user_id, action, table_name, record_id, details)
  VALUES (
    NULL,
    p_actor_user_id,
    'RESET_BUSINESS_DATA',
    'system',
    NULL,
    pg_catalog.jsonb_build_object(
      'sales', v_sales,
      'sale_items', v_sale_items,
      'invoice_share_tokens', v_invoice_share_tokens,
      'customers', v_customers,
      'purchases', v_purchases,
      'purchase_items', v_purchase_items,
      'expenses', v_expenses,
      'cash_closings', v_cash_closings,
      'stock_transfers', v_stock_transfers,
      'stock_transfer_items', v_stock_transfer_items,
      'branch_stock', v_branch_stock,
      'branch_invoice_sequences', v_branch_invoice_sequences,
      'password_reset_requests', v_password_reset_requests,
      'products', v_products
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'sales', v_sales,
    'sale_items', v_sale_items,
    'invoice_share_tokens', v_invoice_share_tokens,
    'customers', v_customers,
    'purchases', v_purchases,
    'purchase_items', v_purchase_items,
    'expenses', v_expenses,
    'cash_closings', v_cash_closings,
    'stock_transfers', v_stock_transfers,
    'stock_transfer_items', v_stock_transfer_items,
    'branch_stock', v_branch_stock,
    'branch_invoice_sequences', v_branch_invoice_sequences,
    'password_reset_requests', v_password_reset_requests,
    'products', v_products
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reset_business_data(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reset_business_data(uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reset_business_data(uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
