-- Support per-bill GST rate overrides (0, 5, 12, 18, 28) alongside mode overrides
-- in create_sale_transaction, based on 20261213070000_gst_registration_and_overrides.sql.

CREATE OR REPLACE FUNCTION public.create_sale_transaction(
    p_user_id uuid,
    p_branch_id uuid,
    p_invoice_number text,
    p_customer_id uuid,
    p_customer_name text,
    p_customer_mobile text,
    p_payment_method text,
    p_discount_type text,
    p_discount_value numeric,
    p_gst_enabled boolean,
    p_gst_rate numeric,
    p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_role TEXT;
    v_user_branch UUID;
    v_active BOOLEAN;
    v_branch_gst_type TEXT;
    v_effective_gst_enabled BOOLEAN;
    v_item JSONB;
    v_product_id UUID;
    v_product_name TEXT;
    v_quantity INTEGER;
    v_selling_price NUMERIC;
    v_prod_gst_rate NUMERIC;
    v_prod_includes_gst BOOLEAN;
    v_override TEXT;
    v_rate_override NUMERIC;
    v_default_mode TEXT;
    v_default_rate NUMERIC;
    v_to_mode TEXT;
    v_stock INTEGER;
    v_subtotal NUMERIC := 0;
    v_discount NUMERIC := 0;
    v_gst NUMERIC := 0;
    v_grand_total NUMERIC := 0;
    v_sale_id UUID;
    v_invoice_number TEXT;
    v_line_gross NUMERIC;
    v_line_discount NUMERIC;
    v_discount_allocated NUMERIC := 0;
    v_net_amount NUMERIC;
    v_line_taxable NUMERIC;
    v_line_gst NUMERIC;
    v_line_total NUMERIC;
    v_eff_rate NUMERIC;
    v_sale_gst_rate NUMERIC := NULL;
    v_mixed_rates BOOLEAN := FALSE;
    v_warranty BOOLEAN;
    v_serial TEXT;
    v_serials JSONB;
    v_serial_text TEXT;
    v_prepared_items JSONB := '[]'::jsonb;
    v_final_items JSONB := '[]'::jsonb;
    v_overrides_audit JSONB := '[]'::jsonb;
    v_item_count INTEGER;
    v_idx INTEGER;
    v_prep JSONB;
BEGIN
    SELECT role, branch_id, is_active
    INTO v_role, v_user_branch, v_active
    FROM public.profiles
    WHERE id = p_user_id;

    IF NOT FOUND OR v_active IS NOT TRUE THEN
        RAISE EXCEPTION 'Invalid or inactive user';
    END IF;

    IF v_role = 'staff' AND v_user_branch IS DISTINCT FROM p_branch_id THEN
        RAISE EXCEPTION 'You cannot bill for another branch';
    END IF;

    IF v_role NOT IN ('owner', 'admin', 'staff') THEN
        RAISE EXCEPTION 'Unauthorized user role';
    END IF;

    SELECT COALESCE(gst_registration_type, 'regular')
    INTO v_branch_gst_type
    FROM public.branches
    WHERE id = p_branch_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invalid branch';
    END IF;

    v_effective_gst_enabled := COALESCE(p_gst_enabled, FALSE) AND (v_branch_gst_type = 'regular');

    IF COALESCE(p_invoice_number, '') = '' THEN
        RAISE EXCEPTION 'Invoice number is required';
    END IF;

    IF jsonb_typeof(p_items) <> 'array'
       OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'At least one bill item is required';
    END IF;

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
    LOOP
        v_product_id := (v_item->>'product_id')::UUID;
        v_quantity := (v_item->>'quantity')::INTEGER;
        v_warranty := COALESCE((v_item->>'warranty_enabled')::BOOLEAN, FALSE);
        v_override := NULLIF(LOWER(BTRIM(COALESCE(v_item->>'gst_mode_override', ''))), '');
        v_rate_override := CASE
            WHEN NULLIF(BTRIM(COALESCE(v_item->>'gst_rate_override', '')), '') IS NOT NULL
            THEN (v_item->>'gst_rate_override')::NUMERIC
            ELSE NULL
        END;

        IF v_override IS NOT NULL AND v_override NOT IN ('inclusive', 'exclusive', 'none') THEN
            RAISE EXCEPTION 'Invalid GST override mode';
        END IF;

        IF v_rate_override IS NOT NULL AND v_rate_override NOT IN (0, 5, 12, 18, 28) THEN
            RAISE EXCEPTION 'Invalid GST rate override';
        END IF;

        IF (v_override IS NOT NULL OR v_rate_override IS NOT NULL) AND v_role NOT IN ('owner', 'admin') THEN
            RAISE EXCEPTION 'Only owner or admin can override GST on a bill line';
        END IF;

        v_serials := v_item->'serial_numbers';

        IF v_serials IS NULL OR v_serials = 'null'::jsonb THEN
            IF v_warranty THEN
                v_serials := jsonb_build_array(v_item->>'serial_number');
            ELSE
                v_serials := '[]'::jsonb;
            END IF;
        END IF;

        IF v_quantity IS NULL OR v_quantity <= 0 THEN
            RAISE EXCEPTION 'Invalid product quantity';
        END IF;

        IF v_warranty THEN
            IF jsonb_typeof(v_serials) IS DISTINCT FROM 'array' THEN
                RAISE EXCEPTION 'Serial numbers must be provided as an array';
            END IF;

            IF jsonb_array_length(v_serials) <> v_quantity THEN
                RAISE EXCEPTION 'Serial number count must match product quantity';
            END IF;

            FOR v_serial_text IN
                SELECT value
                FROM jsonb_array_elements_text(v_serials) AS s(value)
            LOOP
                IF NULLIF(BTRIM(v_serial_text), '') IS NULL THEN
                    RAISE EXCEPTION 'Every warranty item requires a serial number';
                END IF;
            END LOOP;

            v_serial := NULLIF(BTRIM(v_serials->>0), '');
        ELSE
            v_serial := NULL;
            v_serials := '[]'::jsonb;
        END IF;

        SELECT product_name, selling_price, COALESCE(gst_rate, 18), COALESCE(price_includes_gst, TRUE)
        INTO v_product_name, v_selling_price, v_prod_gst_rate, v_prod_includes_gst
        FROM public.products
        WHERE id = v_product_id
          AND is_active = TRUE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Product not found or inactive';
        END IF;

        SELECT quantity
        INTO v_stock
        FROM public.branch_stock
        WHERE branch_id = p_branch_id
          AND product_id = v_product_id
        FOR UPDATE;

        IF NOT FOUND OR v_stock < v_quantity THEN
            RAISE EXCEPTION 'Insufficient stock for product %', v_product_id;
        END IF;

        v_line_gross := ROUND(v_selling_price * v_quantity, 2);
        v_subtotal := ROUND(v_subtotal + v_line_gross, 2);

        v_prepared_items := v_prepared_items || jsonb_build_array(
            jsonb_build_object(
                'product_id', v_product_id,
                'product_name', v_product_name,
                'quantity', v_quantity,
                'selling_price', v_selling_price,
                'prod_gst_rate', v_prod_gst_rate,
                'prod_includes_gst', v_prod_includes_gst,
                'gst_mode_override', v_override,
                'gst_rate_override', v_rate_override,
                'line_gross', v_line_gross,
                'warranty_enabled', v_warranty,
                'serial_number', v_serial,
                'serial_numbers', v_serials
            )
        );

        UPDATE public.branch_stock
        SET quantity = quantity - v_quantity,
            updated_at = NOW()
        WHERE branch_id = p_branch_id
          AND product_id = v_product_id;
    END LOOP;

    IF COALESCE(p_discount_value, 0) < 0 THEN
        RAISE EXCEPTION 'Invalid discount';
    END IF;

    IF p_discount_type = 'percentage' THEN
        IF p_discount_value > 100 THEN
            RAISE EXCEPTION 'Discount percentage cannot exceed 100';
        END IF;

        v_discount := ROUND(v_subtotal * p_discount_value / 100, 2);

    ELSIF p_discount_type = 'fixed' THEN
        v_discount := ROUND(COALESCE(p_discount_value, 0), 2);

    ELSIF p_discount_type IS NOT NULL THEN
        RAISE EXCEPTION 'Invalid discount type';
    END IF;

    IF v_discount > v_subtotal THEN
        RAISE EXCEPTION 'Discount cannot exceed subtotal';
    END IF;

    v_item_count := jsonb_array_length(v_prepared_items);
    FOR v_idx IN 0 .. v_item_count - 1
    LOOP
        v_prep := v_prepared_items->v_idx;
        v_line_gross := (v_prep->>'line_gross')::NUMERIC;

        IF v_idx = v_item_count - 1 THEN
            v_line_discount := ROUND(v_discount - v_discount_allocated, 2);
        ELSIF v_subtotal > 0 THEN
            v_line_discount := ROUND(v_discount * v_line_gross / v_subtotal, 2);
        ELSE
            v_line_discount := 0;
        END IF;
        v_discount_allocated := ROUND(v_discount_allocated + v_line_discount, 2);

        v_net_amount := ROUND(v_line_gross - v_line_discount, 2);
        v_prod_includes_gst := (v_prep->>'prod_includes_gst')::BOOLEAN;
        v_override := NULLIF(v_prep->>'gst_mode_override', '');
        v_rate_override := CASE
            WHEN NULLIF(v_prep->>'gst_rate_override', '') IS NOT NULL
            THEN (v_prep->>'gst_rate_override')::NUMERIC
            ELSE NULL
        END;

        IF v_effective_gst_enabled THEN
            v_default_rate := (v_prep->>'prod_gst_rate')::NUMERIC;
            v_default_mode := CASE WHEN v_default_rate = 0 THEN 'none' WHEN v_prod_includes_gst THEN 'inclusive' ELSE 'exclusive' END;
            v_eff_rate := COALESCE(v_rate_override, v_default_rate);

            IF v_override = 'inclusive' THEN
                v_prod_includes_gst := TRUE;
            ELSIF v_override = 'exclusive' THEN
                v_prod_includes_gst := FALSE;
            ELSIF v_override = 'none' OR v_eff_rate = 0 THEN
                v_eff_rate := 0;
                v_prod_includes_gst := FALSE;
            END IF;

            v_to_mode := CASE WHEN v_eff_rate = 0 THEN 'none' WHEN v_prod_includes_gst THEN 'inclusive' ELSE 'exclusive' END;

            IF v_eff_rate IS DISTINCT FROM v_default_rate OR v_to_mode IS DISTINCT FROM v_default_mode THEN
                v_overrides_audit := v_overrides_audit || jsonb_build_array(
                    jsonb_build_object(
                        'product_id', v_prep->>'product_id',
                        'product_name', v_prep->>'product_name',
                        'from_rate', v_default_rate,
                        'from_mode', v_default_mode,
                        'to_rate', v_eff_rate,
                        'to_mode', v_to_mode,
                        'user_id', p_user_id
                    )
                );
            END IF;

            IF NOT v_mixed_rates AND v_eff_rate > 0 THEN
                IF v_sale_gst_rate IS NULL THEN
                    v_sale_gst_rate := v_eff_rate;
                ELSIF v_sale_gst_rate <> v_eff_rate THEN
                    v_mixed_rates := TRUE;
                    v_sale_gst_rate := NULL;
                END IF;
            END IF;

            IF v_eff_rate = 0 THEN
                v_line_taxable := v_net_amount;
                v_line_gst := 0;
                v_line_total := v_net_amount;
            ELSIF v_prod_includes_gst THEN
                v_line_total := v_net_amount;
                v_line_taxable := ROUND(v_line_total / (1 + v_eff_rate / 100), 2);
                v_line_gst := ROUND(v_line_total - v_line_taxable, 2);
            ELSE
                v_line_taxable := v_net_amount;
                v_line_gst := ROUND(v_line_taxable * v_eff_rate / 100, 2);
                v_line_total := ROUND(v_line_taxable + v_line_gst, 2);
            END IF;
        ELSE
            v_eff_rate := 0;
            v_line_taxable := v_net_amount;
            v_line_gst := 0;
            v_line_total := v_net_amount;
        END IF;

        v_gst := ROUND(v_gst + v_line_gst, 2);
        v_grand_total := ROUND(v_grand_total + v_line_total, 2);

        v_final_items := v_final_items || jsonb_build_array(
            v_prep || jsonb_build_object(
                'eff_gst_rate', v_eff_rate,
                'eff_includes_gst', v_prod_includes_gst,
                'taxable_amount', v_line_taxable,
                'gst_amount', v_line_gst,
                'line_total', v_line_total
            )
        );
    END LOOP;

    INSERT INTO public.sales (
        invoice_number,
        branch_id,
        customer_id,
        customer_name,
        customer_mobile,
        payment_method,
        subtotal,
        discount_type,
        discount_value,
        discount_amount,
        gst_enabled,
        gst_rate,
        gst_amount,
        grand_total,
        created_by,
        status
    )
    VALUES (
        p_invoice_number,
        p_branch_id,
        p_customer_id,
        p_customer_name,
        p_customer_mobile,
        p_payment_method,
        v_subtotal,
        p_discount_type,
        COALESCE(p_discount_value, 0),
        v_discount,
        v_effective_gst_enabled,
        v_sale_gst_rate,
        v_gst,
        v_grand_total,
        p_user_id,
        'completed'
    )
    RETURNING id, invoice_number
    INTO v_sale_id, v_invoice_number;

    FOR v_item IN SELECT value FROM jsonb_array_elements(v_final_items)
    LOOP
        INSERT INTO public.sale_items (
            sale_id,
            product_id,
            quantity,
            selling_price,
            warranty_enabled,
            serial_number,
            serial_numbers,
            gst_rate,
            price_includes_gst,
            taxable_amount,
            gst_amount,
            line_total
        )
        VALUES (
            v_sale_id,
            (v_item->>'product_id')::UUID,
            (v_item->>'quantity')::INTEGER,
            (v_item->>'selling_price')::NUMERIC,
            (v_item->>'warranty_enabled')::BOOLEAN,
            NULLIF(v_item->>'serial_number', ''),
            v_item->'serial_numbers',
            (v_item->>'eff_gst_rate')::NUMERIC,
            (v_item->>'eff_includes_gst')::BOOLEAN,
            (v_item->>'taxable_amount')::NUMERIC,
            (v_item->>'gst_amount')::NUMERIC,
            (v_item->>'line_total')::NUMERIC
        );
    END LOOP;

    INSERT INTO public.audit_logs (
        branch_id,
        user_id,
        action,
        table_name,
        record_id,
        details
    )
    VALUES (
        p_branch_id,
        p_user_id,
        'sale_created',
        'sales',
        v_sale_id,
        jsonb_build_object(
            'invoice_number', v_invoice_number,
            'subtotal', v_subtotal,
            'discount', v_discount,
            'gst_rate', COALESCE(v_sale_gst_rate, 0),
            'gst', v_gst,
            'grand_total', v_grand_total
        )
    );

    IF jsonb_array_length(v_overrides_audit) > 0 THEN
        INSERT INTO public.audit_logs (
            branch_id,
            user_id,
            action,
            table_name,
            record_id,
            details
        )
        VALUES (
            p_branch_id,
            p_user_id,
            'gst_override',
            'sales',
            v_sale_id,
            jsonb_build_object(
                'invoice_number', v_invoice_number,
                'user_id', p_user_id,
                'overrides', v_overrides_audit
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'sale_id', v_sale_id,
        'invoice_number', v_invoice_number,
        'subtotal', v_subtotal,
        'discount_amount', v_discount,
        'gst_enabled', v_effective_gst_enabled,
        'gst_rate', v_sale_gst_rate,
        'gst_amount', v_gst,
        'grand_total', v_grand_total
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.create_sale_transaction(uuid, uuid, text, uuid, text, text, text, text, numeric, boolean, numeric, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_sale_transaction(uuid, uuid, text, uuid, text, text, text, text, numeric, boolean, numeric, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';
