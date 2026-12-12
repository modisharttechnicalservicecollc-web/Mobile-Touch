-- Phase 1 Security Lockdown:
-- 1. Enable RLS on all public tables and revoke direct write grants from PUBLIC/anon/authenticated.
-- 2. Replace create_sale_transaction to accept p_gst_rate (0-100) and compute GST server-side.
-- 3. Restrict cancel_sale_transaction to owner and branch-scoped admin.
-- 4. Revoke PUBLIC/anon/authenticated EXECUTE on SECURITY DEFINER / user-ID functions
--    (leaving current_user_role() and current_user_branch_id() callable by authenticated for RLS).

-- ============================================================================
-- 1. Table RLS and write-privilege lockdown
-- ============================================================================
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branch_invoice_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branch_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_transfer_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 2. Server-side GST calculation in create_sale_transaction
-- ============================================================================
DROP FUNCTION IF EXISTS public.create_sale_transaction(
    uuid, uuid, text, uuid, text, text, text, text, numeric, boolean, numeric, jsonb
);

CREATE FUNCTION public.create_sale_transaction(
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
    v_item JSONB;
    v_product_id UUID;
    v_quantity INTEGER;
    v_selling_price NUMERIC;
    v_stock INTEGER;
    v_subtotal NUMERIC := 0;
    v_discount NUMERIC := 0;
    v_gst NUMERIC := 0;
    v_grand_total NUMERIC;
    v_sale_id UUID;
    v_invoice_number TEXT;
    v_line_total NUMERIC;
    v_warranty BOOLEAN;
    v_serial TEXT;
    v_serials JSONB;
    v_serial_text TEXT;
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

    IF NOT EXISTS (
        SELECT 1 FROM public.branches WHERE id = p_branch_id
    ) THEN
        RAISE EXCEPTION 'Invalid branch';
    END IF;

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

        SELECT selling_price
        INTO v_selling_price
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

        v_line_total := ROUND(v_selling_price * v_quantity, 2);
        v_subtotal := v_subtotal + v_line_total;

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

    IF COALESCE(p_gst_enabled, FALSE) THEN
        IF p_gst_rate IS NULL OR p_gst_rate < 0 OR p_gst_rate > 100 THEN
            RAISE EXCEPTION 'GST rate must be between 0 and 100';
        END IF;

        v_gst := ROUND((v_subtotal - v_discount) * p_gst_rate / 100, 2);
    ELSE
        IF p_gst_rate IS NOT NULL AND (p_gst_rate < 0 OR p_gst_rate > 100) THEN
            RAISE EXCEPTION 'GST rate must be between 0 and 100';
        END IF;

        v_gst := 0;
    END IF;

    v_grand_total := ROUND(v_subtotal - v_discount + v_gst, 2);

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
        COALESCE(p_gst_enabled, FALSE),
        v_gst,
        v_grand_total,
        p_user_id,
        'completed'
    )
    RETURNING id, invoice_number
    INTO v_sale_id, v_invoice_number;

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
    LOOP
        v_product_id := (v_item->>'product_id')::UUID;
        v_quantity := (v_item->>'quantity')::INTEGER;
        v_warranty := COALESCE((v_item->>'warranty_enabled')::BOOLEAN, FALSE);

        v_serials := v_item->'serial_numbers';

        IF v_serials IS NULL OR v_serials = 'null'::jsonb THEN
            IF v_warranty THEN
                v_serials := jsonb_build_array(v_item->>'serial_number');
            ELSE
                v_serials := '[]'::jsonb;
            END IF;
        END IF;

        IF NOT v_warranty THEN
            v_serials := '[]'::jsonb;
        END IF;

        v_serial := CASE
            WHEN v_warranty THEN NULLIF(BTRIM(v_serials->>0), '')
            ELSE NULL
        END;

        SELECT selling_price
        INTO v_selling_price
        FROM public.products
        WHERE id = v_product_id;

        v_line_total := ROUND(v_selling_price * v_quantity, 2);

        INSERT INTO public.sale_items (
            sale_id,
            product_id,
            quantity,
            selling_price,
            warranty_enabled,
            serial_number,
            serial_numbers,
            line_total
        )
        VALUES (
            v_sale_id,
            v_product_id,
            v_quantity,
            v_selling_price,
            v_warranty,
            v_serial,
            v_serials,
            v_line_total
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
            'gst_rate', CASE WHEN COALESCE(p_gst_enabled, FALSE) THEN p_gst_rate ELSE 0 END,
            'gst', v_gst,
            'grand_total', v_grand_total
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'sale_id', v_sale_id,
        'invoice_number', v_invoice_number,
        'subtotal', v_subtotal,
        'discount_amount', v_discount,
        'gst_amount', v_gst,
        'grand_total', v_grand_total
    );
END;
$function$;

-- ============================================================================
-- 3. Restrict cancel_sale_transaction to owner and branch-scoped admin
-- ============================================================================
CREATE OR REPLACE FUNCTION public.cancel_sale_transaction(
    p_user_id uuid,
    p_sale_id uuid,
    p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_profile RECORD;
    v_sale RECORD;
    v_item RECORD;
BEGIN
    SELECT role, branch_id, is_active
    INTO v_profile
    FROM public.profiles
    WHERE id = p_user_id;

    IF NOT FOUND OR v_profile.is_active IS NOT TRUE THEN
        RAISE EXCEPTION 'Active user not found';
    END IF;

    IF v_profile.role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Only Owner or Admin can cancel bills';
    END IF;

    IF p_reason IS NULL OR LENGTH(TRIM(p_reason)) = 0 THEN
        RAISE EXCEPTION 'Cancellation reason is required';
    END IF;

    SELECT *
    INTO v_sale
    FROM public.sales
    WHERE id = p_sale_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Bill not found';
    END IF;

    IF v_profile.role = 'admin'
       AND (v_profile.branch_id IS NULL OR v_sale.branch_id IS DISTINCT FROM v_profile.branch_id) THEN
        RAISE EXCEPTION 'Cannot cancel bill from another branch';
    END IF;

    IF v_sale.status <> 'completed' THEN
        RAISE EXCEPTION 'Only completed bills can be cancelled';
    END IF;

    FOR v_item IN
        SELECT product_id, quantity
        FROM public.sale_items
        WHERE sale_id = p_sale_id
        ORDER BY product_id
    LOOP
        UPDATE public.branch_stock
        SET quantity = quantity + v_item.quantity,
            updated_at = NOW()
        WHERE branch_id = v_sale.branch_id
          AND product_id = v_item.product_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Stock record missing for product %',
                v_item.product_id;
        END IF;
    END LOOP;

    UPDATE public.sales
    SET status = 'cancelled',
        cancelled_by = p_user_id,
        cancelled_at = NOW(),
        cancellation_reason = TRIM(p_reason)
    WHERE id = p_sale_id;

    INSERT INTO public.audit_logs (
        branch_id, user_id, action,
        table_name, record_id, details
    )
    VALUES (
        v_sale.branch_id,
        p_user_id,
        'sale_cancelled',
        'sales',
        p_sale_id,
        jsonb_build_object(
            'invoice_number', v_sale.invoice_number,
            'reason', TRIM(p_reason)
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'invoice_number', v_sale.invoice_number,
        'status', 'cancelled'
    );
END;
$function$;

-- ============================================================================
-- 4. Lock down EXECUTE privileges on SECURITY DEFINER / user-ID functions
-- ============================================================================
REVOKE ALL ON FUNCTION public.adjust_branch_stock(uuid, uuid, uuid, text, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.adjust_branch_stock(uuid, uuid, uuid, text, integer, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_branch_stock(uuid, uuid, uuid, text, integer, text) TO service_role;

REVOKE ALL ON FUNCTION public.bulk_adjust_branch_stock(uuid, uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bulk_adjust_branch_stock(uuid, uuid, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_adjust_branch_stock(uuid, uuid, jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.cancel_sale_transaction(uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_sale_transaction(uuid, uuid, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_sale_transaction(uuid, uuid, text) TO service_role;

REVOKE ALL ON FUNCTION public.cancel_stock_transfer(uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_stock_transfer(uuid, uuid, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_stock_transfer(uuid, uuid, text) TO service_role;

REVOKE ALL ON FUNCTION public.create_purchase_transaction(uuid, uuid, text, uuid, date, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_purchase_transaction(uuid, uuid, text, uuid, date, text, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_purchase_transaction(uuid, uuid, text, uuid, date, text, jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.create_purchase_transaction_with_supplier(uuid, uuid, text, uuid, text, date, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_purchase_transaction_with_supplier(uuid, uuid, text, uuid, text, date, text, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_purchase_transaction_with_supplier(uuid, uuid, text, uuid, text, date, text, jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.create_sale_transaction(uuid, uuid, text, uuid, text, text, text, text, numeric, boolean, numeric, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_sale_transaction(uuid, uuid, text, uuid, text, text, text, text, numeric, boolean, numeric, jsonb) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_sale_transaction(uuid, uuid, text, uuid, text, text, text, text, numeric, boolean, numeric, jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.create_staff_account_with_audit(uuid, uuid, text, text, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_staff_account_with_audit(uuid, uuid, text, text, uuid, text, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_staff_account_with_audit(uuid, uuid, text, text, uuid, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.generate_branch_invoice_number() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.generate_branch_invoice_number() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_branch_invoice_number() TO service_role;

REVOKE ALL ON FUNCTION public.initiate_stock_transfer(uuid, uuid, uuid, uuid, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.initiate_stock_transfer(uuid, uuid, uuid, uuid, integer, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.initiate_stock_transfer(uuid, uuid, uuid, uuid, integer, text) TO service_role;

REVOKE ALL ON FUNCTION public.manage_staff_account(text, uuid, uuid, text, uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.manage_staff_account(text, uuid, uuid, text, uuid, boolean) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.manage_staff_account(text, uuid, uuid, text, uuid, boolean) TO service_role;

REVOKE ALL ON FUNCTION public.receive_stock_transfer(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.receive_stock_transfer(uuid, uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.receive_stock_transfer(uuid, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.reset_business_data(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reset_business_data(uuid) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reset_business_data(uuid) TO service_role;

-- Keep current_user_role() and current_user_branch_id() callable by authenticated
-- because RLS policies depend on them, while revoking PUBLIC and anon access.
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.current_user_branch_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_branch_id() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
