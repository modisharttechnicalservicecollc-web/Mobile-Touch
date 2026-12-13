-- Stock transfer requests from Billing + Approve / Reject workflow
-- Do NOT run against live Supabase without user approval.

ALTER TABLE public.stock_transfers
  ADD COLUMN IF NOT EXISTS requested_by uuid REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejected_by uuid REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS rejected_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejection_reason text;

ALTER TABLE public.stock_transfers
  ALTER COLUMN initiated_by DROP NOT NULL,
  ALTER COLUMN initiated_at DROP NOT NULL;

DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.stock_transfers'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.stock_transfers DROP CONSTRAINT IF EXISTS %I;', v_con.conname);
  END LOOP;
END
$$;

ALTER TABLE public.stock_transfers
  ADD CONSTRAINT stock_transfers_status_check
  CHECK (status IN ('requested', 'pending', 'received', 'cancelled', 'rejected'));

CREATE OR REPLACE FUNCTION public.request_stock_transfer(
  p_user_id uuid,
  p_from_branch_id uuid,
  p_to_branch_id uuid,
  p_product_id uuid,
  p_quantity integer,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_from_active boolean;
  v_to_active boolean;
  v_product_active boolean;
  v_available integer := 0;
  v_transfer_number text;
  v_transfer_id uuid;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'User ID is required';
  END IF;

  SELECT *
  INTO v_profile
  FROM public.profiles
  WHERE id = p_user_id
    AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User profile not found or inactive';
  END IF;

  IF v_profile.role NOT IN ('owner', 'admin', 'staff') THEN
    RAISE EXCEPTION 'Not permitted to request stock transfers';
  END IF;

  IF v_profile.role IN ('admin', 'staff') THEN
    IF v_profile.branch_id IS NULL OR v_profile.branch_id <> p_to_branch_id THEN
      RAISE EXCEPTION 'You can only request stock for your assigned branch';
    END IF;
  END IF;

  IF p_from_branch_id IS NULL OR p_to_branch_id IS NULL OR p_product_id IS NULL THEN
    RAISE EXCEPTION 'Source branch, destination branch, and product are required';
  END IF;

  IF p_from_branch_id = p_to_branch_id THEN
    RAISE EXCEPTION 'Source and destination branches must be different';
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be a positive whole number';
  END IF;

  SELECT is_active INTO v_from_active FROM public.branches WHERE id = p_from_branch_id;
  IF NOT COALESCE(v_from_active, false) THEN
    RAISE EXCEPTION 'Source branch is not active';
  END IF;

  SELECT is_active INTO v_to_active FROM public.branches WHERE id = p_to_branch_id;
  IF NOT COALESCE(v_to_active, false) THEN
    RAISE EXCEPTION 'Destination branch is not active';
  END IF;

  SELECT is_active INTO v_product_active FROM public.products WHERE id = p_product_id;
  IF NOT COALESCE(v_product_active, false) THEN
    RAISE EXCEPTION 'Product is not active';
  END IF;

  SELECT COALESCE(quantity, 0)
  INTO v_available
  FROM public.branch_stock
  WHERE branch_id = p_from_branch_id
    AND product_id = p_product_id;

  IF COALESCE(v_available, 0) < p_quantity THEN
    RAISE EXCEPTION 'Insufficient stock at source branch (available: %)', COALESCE(v_available, 0);
  END IF;

  v_transfer_number :=
    'TRQ-' ||
    to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS') ||
    '-' ||
    upper(substr(gen_random_uuid()::text, 1, 8));

  INSERT INTO public.stock_transfers (
    transfer_number,
    from_branch_id,
    to_branch_id,
    status,
    requested_by,
    requested_at,
    notes
  )
  VALUES (
    v_transfer_number,
    p_from_branch_id,
    p_to_branch_id,
    'requested',
    p_user_id,
    now(),
    NULLIF(trim(COALESCE(p_notes, '')), '')
  )
  RETURNING id INTO v_transfer_id;

  INSERT INTO public.stock_transfer_items (
    transfer_id,
    product_id,
    quantity
  )
  VALUES (
    v_transfer_id,
    p_product_id,
    p_quantity
  );

  INSERT INTO public.audit_logs (
    branch_id,
    user_id,
    action,
    table_name,
    record_id,
    details
  )
  VALUES (
    p_to_branch_id,
    p_user_id,
    'stock_transfer_requested',
    'stock_transfers',
    v_transfer_id,
    jsonb_build_object(
      'transfer_number', v_transfer_number,
      'from_branch_id', p_from_branch_id,
      'to_branch_id', p_to_branch_id,
      'product_id', p_product_id,
      'quantity', p_quantity,
      'notes', NULLIF(trim(COALESCE(p_notes, '')), '')
    )
  );

  RETURN jsonb_build_object(
    'id', v_transfer_id,
    'transfer_number', v_transfer_number,
    'from_branch_id', p_from_branch_id,
    'to_branch_id', p_to_branch_id,
    'product_id', p_product_id,
    'quantity', p_quantity,
    'status', 'requested'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_stock_transfer_request(
  p_user_id uuid,
  p_transfer_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_transfer public.stock_transfers%ROWTYPE;
  v_item record;
  v_old_source integer;
  v_new_source integer;
  v_moved_items integer := 0;
BEGIN
  IF p_user_id IS NULL OR p_transfer_id IS NULL THEN
    RAISE EXCEPTION 'User ID and transfer ID are required';
  END IF;

  SELECT *
  INTO v_profile
  FROM public.profiles
  WHERE id = p_user_id
    AND is_active = true;

  IF NOT FOUND OR v_profile.role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Only owner or admin can approve stock transfer requests';
  END IF;

  SELECT *
  INTO v_transfer
  FROM public.stock_transfers
  WHERE id = p_transfer_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stock transfer request not found';
  END IF;

  IF v_transfer.status <> 'requested' THEN
    RAISE EXCEPTION 'Only requested transfers can be approved (current status: %)', v_transfer.status;
  END IF;

  IF v_profile.role = 'admin' THEN
    IF v_profile.branch_id IS NULL OR v_profile.branch_id <> v_transfer.from_branch_id THEN
      RAISE EXCEPTION 'Admin can only approve requests sending stock from their assigned branch';
    END IF;
  END IF;

  FOR v_item IN
    SELECT product_id, quantity
    FROM public.stock_transfer_items
    WHERE transfer_id = p_transfer_id
  LOOP
    UPDATE public.branch_stock
    SET quantity = quantity - v_item.quantity,
        updated_at = now()
    WHERE branch_id = v_transfer.from_branch_id
      AND product_id = v_item.product_id
      AND quantity >= v_item.quantity
    RETURNING quantity + v_item.quantity, quantity
    INTO v_old_source, v_new_source;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Insufficient source branch stock to approve request';
    END IF;

    INSERT INTO public.branch_stock (
      branch_id,
      product_id,
      quantity,
      updated_at
    )
    VALUES (
      v_transfer.to_branch_id,
      v_item.product_id,
      v_item.quantity,
      now()
    )
    ON CONFLICT (branch_id, product_id)
    DO UPDATE SET
      quantity = public.branch_stock.quantity + EXCLUDED.quantity,
      updated_at = now();

    v_moved_items := v_moved_items + 1;
  END LOOP;

  IF v_moved_items = 0 THEN
    RAISE EXCEPTION 'Transfer request has no items';
  END IF;

  UPDATE public.stock_transfers
  SET status = 'received',
      initiated_by = p_user_id,
      initiated_at = now(),
      received_by = p_user_id,
      received_at = now()
  WHERE id = p_transfer_id;

  INSERT INTO public.audit_logs (
    branch_id,
    user_id,
    action,
    table_name,
    record_id,
    details
  )
  VALUES (
    v_transfer.from_branch_id,
    p_user_id,
    'stock_transfer_request_approved',
    'stock_transfers',
    p_transfer_id,
    jsonb_build_object(
      'transfer_number', v_transfer.transfer_number,
      'from_branch_id', v_transfer.from_branch_id,
      'to_branch_id', v_transfer.to_branch_id,
      'requested_by', v_transfer.requested_by,
      'approved_by', p_user_id
    )
  );

  RETURN jsonb_build_object(
    'id', p_transfer_id,
    'transfer_number', v_transfer.transfer_number,
    'status', 'received'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_stock_transfer_request(
  p_user_id uuid,
  p_transfer_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_transfer public.stock_transfers%ROWTYPE;
  v_reason text;
BEGIN
  IF p_user_id IS NULL OR p_transfer_id IS NULL THEN
    RAISE EXCEPTION 'User ID and transfer ID are required';
  END IF;

  SELECT *
  INTO v_profile
  FROM public.profiles
  WHERE id = p_user_id
    AND is_active = true;

  IF NOT FOUND OR v_profile.role NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Only owner or admin can reject stock transfer requests';
  END IF;

  SELECT *
  INTO v_transfer
  FROM public.stock_transfers
  WHERE id = p_transfer_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stock transfer request not found';
  END IF;

  IF v_transfer.status <> 'requested' THEN
    RAISE EXCEPTION 'Only requested transfers can be rejected (current status: %)', v_transfer.status;
  END IF;

  IF v_profile.role = 'admin' THEN
    IF v_profile.branch_id IS NULL OR v_profile.branch_id NOT IN (v_transfer.from_branch_id, v_transfer.to_branch_id) THEN
      RAISE EXCEPTION 'Admin can only reject requests involving their assigned branch';
    END IF;
  END IF;

  v_reason := NULLIF(trim(COALESCE(p_reason, '')), '');

  UPDATE public.stock_transfers
  SET status = 'rejected',
      rejected_by = p_user_id,
      rejected_at = now(),
      rejection_reason = v_reason
  WHERE id = p_transfer_id;

  INSERT INTO public.audit_logs (
    branch_id,
    user_id,
    action,
    table_name,
    record_id,
    details
  )
  VALUES (
    v_transfer.from_branch_id,
    p_user_id,
    'stock_transfer_request_rejected',
    'stock_transfers',
    p_transfer_id,
    jsonb_build_object(
      'transfer_number', v_transfer.transfer_number,
      'from_branch_id', v_transfer.from_branch_id,
      'to_branch_id', v_transfer.to_branch_id,
      'requested_by', v_transfer.requested_by,
      'rejected_by', p_user_id,
      'reason', v_reason
    )
  );

  RETURN jsonb_build_object(
    'id', p_transfer_id,
    'transfer_number', v_transfer.transfer_number,
    'status', 'rejected'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.request_stock_transfer(uuid, uuid, uuid, uuid, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_stock_transfer(uuid, uuid, uuid, uuid, integer, text) TO service_role;

REVOKE ALL ON FUNCTION public.approve_stock_transfer_request(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_stock_transfer_request(uuid, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.reject_stock_transfer_request(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reject_stock_transfer_request(uuid, uuid, text) TO service_role;

NOTIFY pgrst, 'reload schema';
