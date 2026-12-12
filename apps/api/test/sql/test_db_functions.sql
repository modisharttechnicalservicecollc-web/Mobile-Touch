-- Run only on a separate test/local database. Never on live Supabase.
-- ============================================================================
-- Mobile Touch Database Function Test Script
-- WARNING: Run ONLY against a separate test or local PostgreSQL database.
-- NEVER run this against the live production database.
-- Everything is wrapped in BEGIN ... ROLLBACK so test data is not persisted.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  v_branch_1 uuid := gen_random_uuid();
  v_branch_2 uuid := gen_random_uuid();
  v_owner_id uuid := gen_random_uuid();
  v_staff_id uuid := gen_random_uuid();
  v_product_id uuid := gen_random_uuid();
  v_sale_result jsonb;
  v_sale_id uuid;
  v_err text;
BEGIN
  -- 1. Seed synthetic test fixtures
  INSERT INTO public.branches (id, branch_code, branch_name, is_active)
  VALUES
    (v_branch_1, 'TST-001', 'Test Branch 1', true),
    (v_branch_2, 'TST-002', 'Test Branch 2', true);

  INSERT INTO public.profiles (id, full_name, role, branch_id, is_active)
  VALUES
    (v_owner_id, 'Test Owner', 'owner', NULL, true),
    (v_staff_id, 'Test Staff', 'staff', v_branch_1, true);

  INSERT INTO public.products (id, product_code, product_name, selling_price, is_active)
  VALUES (v_product_id, 'TST-PROD-1', 'Test Charger', 500.00, true);

  INSERT INTO public.branch_stock (branch_id, product_id, quantity, low_stock_level)
  VALUES
    (v_branch_1, v_product_id, 5, 1),
    (v_branch_2, v_product_id, 5, 1);

  -- 2. Test: Reject oversell (requesting 6 when stock is 5)
  BEGIN
    PERFORM public.create_sale_transaction(
      v_staff_id, v_branch_1, 'PENDING', NULL, 'Walk-in', '9876543210',
      'cash', NULL, 0, false, 0,
      jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 6))
    );
    RAISE EXCEPTION 'TEST FAILED: oversell was not rejected';
  EXCEPTION WHEN OTHERS THEN
    v_err := SQLERRM;
    IF v_err NOT ILIKE '%Insufficient stock%' THEN
      RAISE EXCEPTION 'TEST FAILED (oversell): unexpected error %', v_err;
    END IF;
  END;

  -- 3. Test: Reject wrong branch (staff assigned to branch 1 billing for branch 2)
  BEGIN
    PERFORM public.create_sale_transaction(
      v_staff_id, v_branch_2, 'PENDING', NULL, 'Walk-in', '9876543210',
      'cash', NULL, 0, false, 0,
      jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1))
    );
    RAISE EXCEPTION 'TEST FAILED: wrong branch was not rejected';
  EXCEPTION WHEN OTHERS THEN
    v_err := SQLERRM;
    IF v_err NOT ILIKE '%another branch%' THEN
      RAISE EXCEPTION 'TEST FAILED (wrong branch): unexpected error %', v_err;
    END IF;
  END;

  -- 4. Test: Reject discount larger than subtotal (subtotal 500, fixed discount 600)
  BEGIN
    PERFORM public.create_sale_transaction(
      v_staff_id, v_branch_1, 'PENDING', NULL, 'Walk-in', '9876543210',
      'cash', 'fixed', 600, false, 0,
      jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1))
    );
    RAISE EXCEPTION 'TEST FAILED: discount > subtotal was not rejected';
  EXCEPTION WHEN OTHERS THEN
    v_err := SQLERRM;
    IF v_err NOT ILIKE '%Discount cannot exceed subtotal%' THEN
      RAISE EXCEPTION 'TEST FAILED (discount): unexpected error %', v_err;
    END IF;
  END;

  -- 5. Test: Reject GST rate outside 0-100 (-1 and 101)
  BEGIN
    PERFORM public.create_sale_transaction(
      v_staff_id, v_branch_1, 'PENDING', NULL, 'Walk-in', '9876543210',
      'cash', NULL, 0, true, -1,
      jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1))
    );
    RAISE EXCEPTION 'TEST FAILED: negative GST rate was not rejected';
  EXCEPTION WHEN OTHERS THEN
    v_err := SQLERRM;
    IF v_err NOT ILIKE '%GST rate must be between 0 and 100%' THEN
      RAISE EXCEPTION 'TEST FAILED (GST < 0): unexpected error %', v_err;
    END IF;
  END;

  BEGIN
    PERFORM public.create_sale_transaction(
      v_staff_id, v_branch_1, 'PENDING', NULL, 'Walk-in', '9876543210',
      'cash', NULL, 0, true, 101,
      jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 1))
    );
    RAISE EXCEPTION 'TEST FAILED: GST rate > 100 was not rejected';
  EXCEPTION WHEN OTHERS THEN
    v_err := SQLERRM;
    IF v_err NOT ILIKE '%GST rate must be between 0 and 100%' THEN
      RAISE EXCEPTION 'TEST FAILED (GST > 100): unexpected error %', v_err;
    END IF;
  END;

  -- 6. Test: Valid sale calculates GST server-side: (1000 - 100) * 18% = 162.00
  v_sale_result := public.create_sale_transaction(
    v_staff_id, v_branch_1, 'PENDING', NULL, 'Walk-in', '9876543210',
    'cash', 'percentage', 10, true, 18,
    jsonb_build_array(jsonb_build_object('product_id', v_product_id, 'quantity', 2))
  );

  IF (v_sale_result ->> 'subtotal')::numeric <> 1000.00
     OR (v_sale_result ->> 'discount_amount')::numeric <> 100.00
     OR (v_sale_result ->> 'gst_amount')::numeric <> 162.00
     OR (v_sale_result ->> 'grand_total')::numeric <> 1062.00 THEN
    RAISE EXCEPTION 'TEST FAILED: unexpected totals %', v_sale_result;
  END IF;

  v_sale_id := (v_sale_result ->> 'sale_id')::uuid;

  -- 7. Test: Staff cannot cancel bill; Owner can cancel bill
  BEGIN
    PERFORM public.cancel_sale_transaction(v_staff_id, v_sale_id, 'Staff test cancel');
    RAISE EXCEPTION 'TEST FAILED: staff cancellation was not rejected';
  EXCEPTION WHEN OTHERS THEN
    v_err := SQLERRM;
    IF v_err NOT ILIKE '%Only Owner or Admin%' THEN
      RAISE EXCEPTION 'TEST FAILED (staff cancel): unexpected error %', v_err;
    END IF;
  END;

  PERFORM public.cancel_sale_transaction(v_owner_id, v_sale_id, 'Owner test cancel');

  -- 8. Test: Cancelling an earlier-day bill still succeeds under sales_payment_method_check
  INSERT INTO public.sales (
    id, branch_id, invoice_number, invoice_date, customer_name, payment_method,
    subtotal, discount_amount, gst_enabled, gst_amount, grand_total, status, created_by
  ) VALUES (
    gen_random_uuid(), v_branch_a, 'MT-OLD-0001', now() - interval '3 days',
    'Earlier Customer', 'cash', 500, 0, false, 0, 500, 'completed', v_owner_id
  )
  RETURNING id INTO v_sale_id;

  PERFORM public.cancel_sale_transaction(v_owner_id, v_sale_id, 'Cross-day return test');

  RAISE NOTICE 'ALL DATABASE FUNCTION TESTS PASSED';
END $$;

ROLLBACK;
