-- Internal EAN-13 barcode sequence, uniqueness index, and bulk generator
-- Do NOT run against live Supabase without user approval.

CREATE SEQUENCE IF NOT EXISTS public.internal_barcode_seq
  START WITH 1
  INCREMENT BY 1
  NO MAXVALUE
  CACHE 1;

UPDATE public.products
SET barcode = NULL
WHERE barcode IS NOT NULL
  AND btrim(barcode) = '';

CREATE UNIQUE INDEX IF NOT EXISTS products_barcode_unique_idx
  ON public.products (barcode)
  WHERE barcode IS NOT NULL;

CREATE OR REPLACE FUNCTION public.generate_internal_ean13()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seq bigint;
  v_body text;
  v_sum integer;
  v_digit integer;
  v_check integer;
  v_candidate text;
  i integer;
BEGIN
  LOOP
    v_seq := nextval('public.internal_barcode_seq');
    IF v_seq > 99999999999 THEN
      RAISE EXCEPTION 'Internal barcode sequence exhausted';
    END IF;

    v_body := '2' || lpad(v_seq::text, 11, '0');
    v_sum := 0;
    FOR i IN 1..12 LOOP
      v_digit := substr(v_body, i, 1)::integer;
      IF (i % 2) = 1 THEN
        v_sum := v_sum + v_digit;
      ELSE
        v_sum := v_sum + (v_digit * 3);
      END IF;
    END LOOP;

    v_check := (10 - (v_sum % 10)) % 10;
    v_candidate := v_body || v_check::text;

    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.products WHERE barcode = v_candidate
    );
  END LOOP;

  RETURN v_candidate;
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_missing_barcodes(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_prod record;
  v_barcode text;
  v_count integer := 0;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'User ID is required';
  END IF;

  SELECT *
  INTO v_profile
  FROM public.profiles
  WHERE id = p_user_id
    AND is_active = true;

  IF NOT FOUND OR v_profile.role <> 'owner' THEN
    RAISE EXCEPTION 'Only owner can bulk generate barcodes';
  END IF;

  FOR v_prod IN
    SELECT id
    FROM public.products
    WHERE barcode IS NULL
       OR btrim(barcode) = ''
    ORDER BY created_at NULLS LAST, id
  LOOP
    v_barcode := public.generate_internal_ean13();
    UPDATE public.products
    SET barcode = v_barcode
    WHERE id = v_prod.id;
    v_count := v_count + 1;
  END LOOP;

  INSERT INTO public.audit_logs (
    branch_id,
    user_id,
    action,
    table_name,
    details
  )
  VALUES (
    v_profile.branch_id,
    p_user_id,
    'barcodes_bulk_generated',
    'products',
    jsonb_build_object('updated_count', v_count)
  );

  RETURN jsonb_build_object('updated_count', v_count);
END;
$$;

REVOKE ALL ON FUNCTION public.generate_internal_ean13() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_internal_ean13() TO service_role;

REVOKE ALL ON FUNCTION public.generate_missing_barcodes(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_missing_barcodes(uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
