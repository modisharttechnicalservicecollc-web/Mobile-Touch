-- Applies an Excel stock batch as one transaction while retaining the existing
-- per-product stock validation and audit records.
CREATE OR REPLACE FUNCTION public.bulk_adjust_branch_stock(
  p_user_id uuid,
  p_branch_id uuid,
  p_adjustments jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_adjustment jsonb;
  v_count integer := 0;
  v_results jsonb := '[]'::jsonb;
  v_result jsonb;
BEGIN
  IF p_adjustments IS NULL OR jsonb_typeof(p_adjustments) <> 'array' THEN
    RAISE EXCEPTION 'Adjustments must be an array';
  END IF;

  IF jsonb_array_length(p_adjustments) < 1 OR jsonb_array_length(p_adjustments) > 500 THEN
    RAISE EXCEPTION 'Upload between 1 and 500 stock rows';
  END IF;

  FOR v_adjustment IN SELECT value FROM jsonb_array_elements(p_adjustments)
  LOOP
    v_result := public.adjust_branch_stock(
      p_user_id,
      p_branch_id,
      (v_adjustment ->> 'product_id')::uuid,
      'add',
      (v_adjustment ->> 'quantity')::integer,
      v_adjustment ->> 'reason'
    );
    v_results := v_results || jsonb_build_array(v_result);
    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object('updated_count', v_count, 'adjustments', v_results);
END;
$$;

REVOKE ALL ON FUNCTION public.bulk_adjust_branch_stock(uuid, uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bulk_adjust_branch_stock(uuid, uuid, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_adjust_branch_stock(uuid, uuid, jsonb) TO service_role;
