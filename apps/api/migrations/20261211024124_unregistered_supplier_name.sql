-- Preserve the name of an unregistered supplier on each purchase record.
ALTER TABLE public.purchases
  ADD COLUMN IF NOT EXISTS supplier_name text;

-- Keep the existing purchase transaction and stock updates atomic with the
-- optional unregistered supplier name and matching audit detail.
CREATE OR REPLACE FUNCTION public.create_purchase_transaction_with_supplier(
  p_user_id uuid,
  p_branch_id uuid,
  p_purchase_number text,
  p_supplier_id uuid,
  p_supplier_name text,
  p_purchase_date date,
  p_notes text,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_supplier_name text := NULLIF(BTRIM(p_supplier_name), '');
  v_result jsonb;
  v_purchase_id uuid;
BEGIN
  IF v_supplier_name IS NOT NULL AND p_supplier_id IS NOT NULL THEN
    RAISE EXCEPTION 'Choose either a registered supplier or an unregistered supplier name';
  END IF;

  IF v_supplier_name IS NOT NULL AND LENGTH(v_supplier_name) > 150 THEN
    RAISE EXCEPTION 'Supplier name cannot exceed 150 characters';
  END IF;

  v_result := public.create_purchase_transaction(
    p_user_id,
    p_branch_id,
    p_purchase_number,
    p_supplier_id,
    p_purchase_date,
    p_notes,
    p_items
  );
  v_purchase_id := (v_result ->> 'purchase_id')::uuid;

  IF v_supplier_name IS NOT NULL THEN
    UPDATE public.purchases
    SET supplier_name = v_supplier_name
    WHERE id = v_purchase_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Purchase record was not found after saving';
    END IF;

    UPDATE public.audit_logs
    SET details = COALESCE(details, '{}'::jsonb) || jsonb_build_object('supplier_name', v_supplier_name)
    WHERE record_id = v_purchase_id
      AND table_name = 'purchases'
      AND action = 'purchase_received'
      AND user_id = p_user_id;
  END IF;

  RETURN v_result || jsonb_build_object('supplier_name', v_supplier_name);
END;
$$;

REVOKE ALL ON FUNCTION public.create_purchase_transaction_with_supplier(uuid, uuid, text, uuid, text, date, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_purchase_transaction_with_supplier(uuid, uuid, text, uuid, text, date, text, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_purchase_transaction_with_supplier(uuid, uuid, text, uuid, text, date, text, jsonb) TO service_role;
