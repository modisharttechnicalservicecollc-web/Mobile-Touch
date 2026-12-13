-- Branch-prefixed invoice numbers for NEW bills (e.g. BR1-0001).
-- Existing sales.invoice_number rows remain untouched.

CREATE OR REPLACE FUNCTION public.generate_branch_invoice_number()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
    v_next bigint;
    v_branch_code text;
BEGIN
    IF NEW.branch_id IS NULL THEN
        RAISE EXCEPTION 'Branch ID is required for invoice numbering';
    END IF;

    SELECT upper(regexp_replace(coalesce(branch_code, ''), '[^A-Za-z0-9]', '', 'g'))
      INTO v_branch_code
      FROM public.branches
     WHERE id = NEW.branch_id;

    INSERT INTO public.branch_invoice_sequences AS seq
        (branch_id, last_number)
    VALUES
        (NEW.branch_id, 1)
    ON CONFLICT (branch_id)
    DO UPDATE SET
        last_number = seq.last_number + 1
    RETURNING last_number INTO v_next;

    NEW.invoice_number :=
        COALESCE(NULLIF(v_branch_code, ''), 'MT') || '-' ||
        CASE
            WHEN v_next < 10000 THEN lpad(v_next::text, 4, '0')
            ELSE v_next::text
        END;

    RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.generate_branch_invoice_number() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_branch_invoice_number() TO service_role;

NOTIFY pgrst, 'reload schema';
