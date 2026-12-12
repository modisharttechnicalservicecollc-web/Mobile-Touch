-- READ-ONLY REFERENCE SNAPSHOT: legacy public PostgreSQL functions.
-- Captured for native Windows migration planning; do not apply directly.
-- Supabase auth/RLS semantics must be reviewed and ported deliberately.

-- Function: adjust_branch_stock(p_user_id uuid, p_branch_id uuid, p_product_id uuid, p_adjustment_type text, p_quantity integer, p_reason text)
CREATE OR REPLACE FUNCTION public.adjust_branch_stock(p_user_id uuid, p_branch_id uuid, p_product_id uuid, p_adjustment_type text, p_quantity integer, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_role text;
    v_user_branch uuid;
    v_old_quantity integer;
    v_new_quantity integer;
BEGIN
    IF p_adjustment_type IS NULL
       OR p_adjustment_type NOT IN ('add', 'remove') THEN
        RAISE EXCEPTION 'Invalid adjustment type';
    END IF;

    IF p_quantity IS NULL OR p_quantity <= 0 THEN
        RAISE EXCEPTION 'Quantity must be greater than zero';
    END IF;

    IF p_reason IS NULL OR trim(p_reason) = '' THEN
        RAISE EXCEPTION 'Adjustment reason is required';
    END IF;

    SELECT role, branch_id
    INTO v_role, v_user_branch
    FROM public.profiles
    WHERE id = p_user_id
      AND is_active = true;

    IF NOT FOUND OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Unauthorized stock adjustment';
    END IF;

    IF v_role = 'admin'
       AND (v_user_branch IS NULL OR v_user_branch <> p_branch_id) THEN
        RAISE EXCEPTION 'Access denied for this branch';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.branches
        WHERE id = p_branch_id AND is_active = true
    ) THEN
        RAISE EXCEPTION 'Invalid or inactive branch';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.products
        WHERE id = p_product_id AND is_active = true
    ) THEN
        RAISE EXCEPTION 'Invalid or inactive product';
    END IF;

    IF p_adjustment_type = 'add' THEN

        INSERT INTO public.branch_stock (
            branch_id,
            product_id,
            quantity,
            low_stock_level,
            updated_at
        )
        VALUES (
            p_branch_id,
            p_product_id,
            p_quantity,
            1,
            now()
        )
        ON CONFLICT (branch_id, product_id)
        DO UPDATE SET
            quantity = public.branch_stock.quantity + EXCLUDED.quantity,
            updated_at = now()
        RETURNING
            quantity,
            quantity - p_quantity
        INTO v_new_quantity, v_old_quantity;

    ELSE

        UPDATE public.branch_stock
        SET
            quantity = quantity - p_quantity,
            updated_at = now()
        WHERE branch_id = p_branch_id
          AND product_id = p_product_id
          AND quantity >= p_quantity
        RETURNING
            quantity,
            quantity + p_quantity
        INTO v_new_quantity, v_old_quantity;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Insufficient stock';
        END IF;

    END IF;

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
        'stock_adjustment',
        'branch_stock',
        p_product_id,
        jsonb_build_object(
            'adjustment_type', p_adjustment_type,
            'quantity_changed', p_quantity,
            'old_quantity', v_old_quantity,
            'new_quantity', v_new_quantity,
            'reason', trim(p_reason)
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'old_quantity', v_old_quantity,
        'new_quantity', v_new_quantity
    );
END;
$function$


-- Function: bulk_adjust_branch_stock(p_user_id uuid, p_branch_id uuid, p_adjustments jsonb)
CREATE OR REPLACE FUNCTION public.bulk_adjust_branch_stock(p_user_id uuid, p_branch_id uuid, p_adjustments jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
$function$


-- Function: cancel_sale_transaction(p_user_id uuid, p_sale_id uuid, p_reason text)
CREATE OR REPLACE FUNCTION public.cancel_sale_transaction(p_user_id uuid, p_sale_id uuid, p_reason text)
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

    IF v_profile.role NOT IN ('owner', 'admin', 'staff') THEN
        RAISE EXCEPTION 'Permission denied';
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

    IF v_profile.role IN ('admin', 'staff')
       AND v_sale.branch_id IS DISTINCT FROM v_profile.branch_id THEN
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
$function$


-- Function: cancel_stock_transfer(p_user_id uuid, p_transfer_id uuid, p_reason text)
CREATE OR REPLACE FUNCTION public.cancel_stock_transfer(p_user_id uuid, p_transfer_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_role text;
    v_user_branch uuid;
    v_transfer public.stock_transfers%ROWTYPE;
    v_item record;
    v_old_quantity integer;
    v_new_quantity integer;
    v_item_count integer := 0;
BEGIN
    IF p_reason IS NULL OR trim(p_reason) = '' THEN
        RAISE EXCEPTION 'Cancellation reason is required';
    END IF;

    IF length(trim(p_reason)) > 500 THEN
        RAISE EXCEPTION 'Cancellation reason cannot exceed 500 characters';
    END IF;

    SELECT role, branch_id
    INTO v_role, v_user_branch
    FROM public.profiles
    WHERE id = p_user_id
      AND is_active = true;

    IF NOT FOUND OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Unauthorized transfer cancellation';
    END IF;

    SELECT *
    INTO v_transfer
    FROM public.stock_transfers
    WHERE id = p_transfer_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Transfer not found';
    END IF;

    IF v_transfer.status <> 'pending' THEN
        RAISE EXCEPTION 'Only pending transfers can be cancelled';
    END IF;

    IF v_role = 'admin'
       AND (
           v_user_branch IS NULL
           OR v_user_branch <> v_transfer.from_branch_id
       ) THEN
        RAISE EXCEPTION 'Access denied for source branch';
    END IF;

    FOR v_item IN
        SELECT product_id, quantity
        FROM public.stock_transfer_items
        WHERE transfer_id = p_transfer_id
        ORDER BY product_id
    LOOP
        UPDATE public.branch_stock
        SET
            quantity = quantity + v_item.quantity,
            updated_at = now()
        WHERE branch_id = v_transfer.from_branch_id
          AND product_id = v_item.product_id
        RETURNING
            quantity - v_item.quantity,
            quantity
        INTO v_old_quantity, v_new_quantity;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Source stock record missing; cancellation rolled back';
        END IF;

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
            'stock_transfer_cancelled',
            'stock_transfers',
            p_transfer_id,
            jsonb_build_object(
                'product_id', v_item.product_id,
                'quantity_restored', v_item.quantity,
                'old_source_quantity', v_old_quantity,
                'new_source_quantity', v_new_quantity,
                'reason', trim(p_reason)
            )
        );

        v_item_count := v_item_count + 1;
    END LOOP;

    IF v_item_count = 0 THEN
        RAISE EXCEPTION 'Transfer has no items';
    END IF;

    UPDATE public.stock_transfers
    SET
        status = 'cancelled',
        notes = concat_ws(
            E'\n',
            NULLIF(notes, ''),
            'Cancellation reason: ' || trim(p_reason)
        )
    WHERE id = p_transfer_id;

    RETURN jsonb_build_object(
        'success', true,
        'transfer_id', p_transfer_id,
        'status', 'cancelled',
        'items_restored', v_item_count
    );
END;
$function$


-- Function: create_purchase_transaction(p_user_id uuid, p_branch_id uuid, p_purchase_number text, p_supplier_id uuid, p_purchase_date date, p_notes text, p_items jsonb)
CREATE OR REPLACE FUNCTION public.create_purchase_transaction(p_user_id uuid, p_branch_id uuid, p_purchase_number text, p_supplier_id uuid, p_purchase_date date, p_notes text, p_items jsonb)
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
    v_purchase_price NUMERIC;
    v_line_total NUMERIC;
    v_total NUMERIC := 0;
    v_purchase_id UUID;
    v_supplier_active BOOLEAN;
BEGIN
    -- Verify authenticated user's profile
    SELECT role, branch_id, is_active
    INTO v_role, v_user_branch, v_active
    FROM public.profiles
    WHERE id = p_user_id;

    IF NOT FOUND OR v_active IS NOT TRUE THEN
        RAISE EXCEPTION 'Invalid or inactive user';
    END IF;

    -- Only owner and admin can create purchases
    IF v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Unauthorized purchase access';
    END IF;

    -- Admin can access only assigned branch
    IF v_role = 'admin'
       AND v_user_branch IS DISTINCT FROM p_branch_id THEN
        RAISE EXCEPTION 'You cannot manage another branch';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.branches
        WHERE id = p_branch_id
          AND is_active = TRUE
    ) THEN
        RAISE EXCEPTION 'Invalid or inactive branch';
    END IF;

    IF COALESCE(BTRIM(p_purchase_number), '') = '' THEN
        RAISE EXCEPTION 'Purchase number is required';
    END IF;

    -- Validate supplier only when one is selected
    IF p_supplier_id IS NOT NULL THEN
        SELECT is_active
        INTO v_supplier_active
        FROM public.suppliers
        WHERE id = p_supplier_id;

        IF NOT FOUND OR v_supplier_active IS NOT TRUE THEN
            RAISE EXCEPTION 'Supplier not found or inactive';
        END IF;
    END IF;

    -- Validate items
    IF p_items IS NULL
       OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Purchase items must be an array';
    END IF;

    IF jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'At least one purchase item is required';
    END IF;

    -- First pass: validate all products and calculate total
    FOR v_item IN
        SELECT value
        FROM jsonb_array_elements(p_items) AS e(value)
    LOOP
        IF COALESCE(v_item->>'product_id', '') = ''
           OR COALESCE(v_item->>'quantity', '') = ''
           OR COALESCE(v_item->>'purchase_price', '') = '' THEN
            RAISE EXCEPTION 'Product, quantity and purchase price are required';
        END IF;

        v_product_id := (v_item->>'product_id')::UUID;
        v_quantity := (v_item->>'quantity')::INTEGER;
        v_purchase_price := (v_item->>'purchase_price')::NUMERIC;

        IF v_quantity IS NULL OR v_quantity <= 0 THEN
            RAISE EXCEPTION 'Purchase quantity must be greater than zero';
        END IF;

        IF v_purchase_price IS NULL OR v_purchase_price < 0 THEN
            RAISE EXCEPTION 'Invalid purchase price';
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM public.products
            WHERE id = v_product_id
              AND is_active = TRUE
        ) THEN
            RAISE EXCEPTION 'Product not found or inactive';
        END IF;

        v_line_total := ROUND(
            v_quantity * v_purchase_price, 2
        );

        v_total := v_total + v_line_total;
    END LOOP;

    -- Create received purchase
    INSERT INTO public.purchases (
        purchase_number,
        branch_id,
        supplier_id,
        purchase_date,
        total_amount,
        notes,
        status,
        created_by
    )
    VALUES (
        BTRIM(p_purchase_number),
        p_branch_id,
        p_supplier_id,
        COALESCE(p_purchase_date, CURRENT_DATE),
        v_total,
        NULLIF(BTRIM(p_notes), ''),
        'received',
        p_user_id
    )
    RETURNING id INTO v_purchase_id;

    -- Second pass: save items and increase branch stock
    FOR v_item IN
        SELECT value
        FROM jsonb_array_elements(p_items) AS e(value)
    LOOP
        v_product_id := (v_item->>'product_id')::UUID;
        v_quantity := (v_item->>'quantity')::INTEGER;
        v_purchase_price := (v_item->>'purchase_price')::NUMERIC;

        v_line_total := ROUND(
            v_quantity * v_purchase_price, 2
        );

        INSERT INTO public.purchase_items (
            purchase_id,
            product_id,
            quantity,
            purchase_price,
            total_cost
        )
        VALUES (
            v_purchase_id,
            v_product_id,
            v_quantity,
            v_purchase_price,
            v_line_total
        );

        INSERT INTO public.branch_stock (
            branch_id,
            product_id,
            quantity,
            low_stock_level,
            updated_at
        )
        VALUES (
            p_branch_id,
            v_product_id,
            v_quantity,
            0,
            NOW()
        )
        ON CONFLICT (branch_id, product_id)
        DO UPDATE SET
            quantity = public.branch_stock.quantity
                       + EXCLUDED.quantity,
            updated_at = NOW();
    END LOOP;

    -- Save audit history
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
        'purchase_received',
        'purchases',
        v_purchase_id,
        jsonb_build_object(
            'purchase_number', p_purchase_number,
            'supplier_id', p_supplier_id,
            'total_amount', v_total,
            'item_count', jsonb_array_length(p_items)
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'purchase_id', v_purchase_id,
        'purchase_number', p_purchase_number,
        'total_amount', v_total
    );
END;
$function$


-- Function: create_purchase_transaction_with_supplier(p_user_id uuid, p_branch_id uuid, p_purchase_number text, p_supplier_id uuid, p_supplier_name text, p_purchase_date date, p_notes text, p_items jsonb)
CREATE OR REPLACE FUNCTION public.create_purchase_transaction_with_supplier(p_user_id uuid, p_branch_id uuid, p_purchase_number text, p_supplier_id uuid, p_supplier_name text, p_purchase_date date, p_notes text, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
$function$


-- Function: create_sale_transaction(p_user_id uuid, p_branch_id uuid, p_invoice_number text, p_customer_id uuid, p_customer_name text, p_customer_mobile text, p_payment_method text, p_discount_type text, p_discount_value numeric, p_gst_enabled boolean, p_gst_amount numeric, p_items jsonb)
CREATE OR REPLACE FUNCTION public.create_sale_transaction(p_user_id uuid, p_branch_id uuid, p_invoice_number text, p_customer_id uuid, p_customer_name text, p_customer_mobile text, p_payment_method text, p_discount_type text, p_discount_value numeric, p_gst_enabled boolean, p_gst_amount numeric, p_items jsonb)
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

    v_gst := COALESCE(p_gst_amount, 0);

    IF v_gst < 0 OR (COALESCE(p_gst_enabled, FALSE) = FALSE AND v_gst <> 0) THEN
        RAISE EXCEPTION 'Invalid GST amount';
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
$function$


-- Function: create_staff_account_with_audit(p_actor_user_id uuid, p_user_id uuid, p_full_name text, p_role text, p_branch_id uuid, p_mobile_number text, p_email text)
CREATE OR REPLACE FUNCTION public.create_staff_account_with_audit(p_actor_user_id uuid, p_user_id uuid, p_full_name text, p_role text, p_branch_id uuid, p_mobile_number text, p_email text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor public.profiles%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
BEGIN
  SELECT *
  INTO v_actor
  FROM public.profiles
  WHERE id = p_actor_user_id
    AND role = 'owner'
    AND is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an active Owner can create accounts';
  END IF;

  IF p_role NOT IN ('admin', 'staff') THEN
    RAISE EXCEPTION 'Only Admin and Staff accounts can be created';
  END IF;

  IF length(trim(p_full_name)) < 2 THEN
    RAISE EXCEPTION 'Enter a valid full name';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.branches
    WHERE id = p_branch_id
      AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Selected branch is not active';
  END IF;

  INSERT INTO public.profiles (
    id, full_name, role, branch_id, mobile_number, is_active
  )
  VALUES (
    p_user_id, trim(p_full_name), p_role, p_branch_id,
    p_mobile_number, true
  )
  RETURNING * INTO v_profile;

  INSERT INTO public.audit_logs (
    branch_id, user_id, action, table_name, record_id, details
  )
  VALUES (
    v_actor.branch_id,
    p_actor_user_id,
    'CREATE_USER',
    'profiles',
    v_profile.id,
    jsonb_build_object(
      'role', p_role,
      'full_name', trim(p_full_name),
      'email', p_email,
      'branch_id', p_branch_id
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'profile', to_jsonb(v_profile)
  );
END;
$function$


-- Function: current_user_branch_id()
CREATE OR REPLACE FUNCTION public.current_user_branch_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT branch_id
    FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_active = true
    LIMIT 1;
$function$


-- Function: current_user_role()
CREATE OR REPLACE FUNCTION public.current_user_role()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT role
    FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND is_active = true
    LIMIT 1;
$function$


-- Function: generate_branch_invoice_number()
CREATE OR REPLACE FUNCTION public.generate_branch_invoice_number()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
    v_next bigint;
BEGIN
    IF NEW.branch_id IS NULL THEN
        RAISE EXCEPTION 'Branch ID is required for invoice numbering';
    END IF;

    INSERT INTO public.branch_invoice_sequences AS seq
        (branch_id, last_number)
    VALUES
        (NEW.branch_id, 1)
    ON CONFLICT (branch_id)
    DO UPDATE SET
        last_number = seq.last_number + 1
    RETURNING last_number INTO v_next;

    NEW.invoice_number :=
        'MT-' ||
        CASE
            WHEN v_next < 10000
                THEN lpad(v_next::text, 4, '0')
            ELSE v_next::text
        END;

    RETURN NEW;
END;
$function$


-- Function: initiate_stock_transfer(p_user_id uuid, p_from_branch_id uuid, p_to_branch_id uuid, p_product_id uuid, p_quantity integer, p_notes text DEFAULT NULL::text)
CREATE OR REPLACE FUNCTION public.initiate_stock_transfer(p_user_id uuid, p_from_branch_id uuid, p_to_branch_id uuid, p_product_id uuid, p_quantity integer, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_role text;
    v_user_branch uuid;
    v_transfer_id uuid;
    v_transfer_number text;
    v_old_quantity integer;
    v_new_quantity integer;
BEGIN
    -- Validate quantity
    IF p_quantity IS NULL OR p_quantity <= 0 THEN
        RAISE EXCEPTION 'Quantity must be a positive whole number';
    END IF;

    -- Validate branches
    IF p_from_branch_id IS NULL
       OR p_to_branch_id IS NULL
       OR p_from_branch_id = p_to_branch_id THEN
        RAISE EXCEPTION 'Source and destination branches must be different';
    END IF;

    -- Validate active user and role
    SELECT role, branch_id
    INTO v_role, v_user_branch
    FROM public.profiles
    WHERE id = p_user_id
      AND is_active = true;

    IF NOT FOUND OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Unauthorized stock transfer';
    END IF;

    -- Admin can initiate only from assigned branch
    IF v_role = 'admin'
       AND (
           v_user_branch IS NULL
           OR v_user_branch <> p_from_branch_id
       ) THEN
        RAISE EXCEPTION 'Access denied for source branch';
    END IF;

    -- Validate active branches
    IF NOT EXISTS (
        SELECT 1
        FROM public.branches
        WHERE id = p_from_branch_id
          AND is_active = true
    ) THEN
        RAISE EXCEPTION 'Source branch is invalid or inactive';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.branches
        WHERE id = p_to_branch_id
          AND is_active = true
    ) THEN
        RAISE EXCEPTION 'Destination branch is invalid or inactive';
    END IF;

    -- Validate active product
    IF NOT EXISTS (
        SELECT 1
        FROM public.products
        WHERE id = p_product_id
          AND is_active = true
    ) THEN
        RAISE EXCEPTION 'Product is invalid or inactive';
    END IF;

    -- Deduct source stock safely
    UPDATE public.branch_stock
    SET
        quantity = quantity - p_quantity,
        updated_at = now()
    WHERE branch_id = p_from_branch_id
      AND product_id = p_product_id
      AND quantity >= p_quantity
    RETURNING
        quantity + p_quantity,
        quantity
    INTO v_old_quantity, v_new_quantity;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Insufficient source branch stock';
    END IF;

    -- Generate unique transfer number
    v_transfer_number :=
        'TR-' ||
        to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS') ||
        '-' ||
        upper(substr(gen_random_uuid()::text, 1, 8));

    -- Create pending transfer
    INSERT INTO public.stock_transfers (
        transfer_number,
        from_branch_id,
        to_branch_id,
        status,
        initiated_by,
        initiated_at,
        notes
    )
    VALUES (
        v_transfer_number,
        p_from_branch_id,
        p_to_branch_id,
        'pending',
        p_user_id,
        now(),
        NULLIF(trim(p_notes), '')
    )
    RETURNING id INTO v_transfer_id;

    -- Create transfer item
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

    -- Record audit history
    INSERT INTO public.audit_logs (
        branch_id,
        user_id,
        action,
        table_name,
        record_id,
        details
    )
    VALUES (
        p_from_branch_id,
        p_user_id,
        'stock_transfer_initiated',
        'stock_transfers',
        v_transfer_id,
        jsonb_build_object(
            'transfer_number', v_transfer_number,
            'from_branch_id', p_from_branch_id,
            'to_branch_id', p_to_branch_id,
            'product_id', p_product_id,
            'quantity', p_quantity,
            'old_source_quantity', v_old_quantity,
            'new_source_quantity', v_new_quantity,
            'notes', NULLIF(trim(p_notes), '')
        )
    );

    RETURN jsonb_build_object(
        'success', true,
        'transfer_id', v_transfer_id,
        'transfer_number', v_transfer_number,
        'status', 'pending',
        'old_source_quantity', v_old_quantity,
        'new_source_quantity', v_new_quantity
    );
END;
$function$


-- Function: manage_staff_account(p_action text, p_actor_user_id uuid, p_target_user_id uuid, p_full_name text DEFAULT NULL::text, p_branch_id uuid DEFAULT NULL::uuid, p_is_active boolean DEFAULT NULL::boolean)
CREATE OR REPLACE FUNCTION public.manage_staff_account(p_action text, p_actor_user_id uuid, p_target_user_id uuid, p_full_name text DEFAULT NULL::text, p_branch_id uuid DEFAULT NULL::uuid, p_is_active boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_actor public.profiles%ROWTYPE;
    v_target public.profiles%ROWTYPE;
    v_updated public.profiles%ROWTYPE;
    v_action text;
    v_details jsonb;
BEGIN
    -- Verify active Owner
    SELECT *
    INTO v_actor
    FROM public.profiles
    WHERE id = p_actor_user_id
      AND is_active = true
      AND role = 'owner';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Only an active Owner can manage accounts';
    END IF;

    -- Prevent self-management
    IF p_actor_user_id = p_target_user_id THEN
        RAISE EXCEPTION 'Owner cannot manage own account here';
    END IF;

    -- Lock target account
    SELECT *
    INTO v_target
    FROM public.profiles
    WHERE id = p_target_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'User account not found';
    END IF;

    IF v_target.role NOT IN ('admin', 'staff') THEN
        RAISE EXCEPTION 'Only Admin and Staff accounts can be managed';
    END IF;

    IF p_action = 'update' THEN

        IF p_full_name IS NOT NULL
           AND length(trim(p_full_name)) < 2 THEN
            RAISE EXCEPTION 'Enter a valid full name';
        END IF;

        IF p_full_name IS NULL AND p_branch_id IS NULL THEN
            RAISE EXCEPTION 'No valid changes provided';
        END IF;

        IF p_branch_id IS NOT NULL AND NOT EXISTS (
            SELECT 1
            FROM public.branches
            WHERE id = p_branch_id
              AND is_active = true
        ) THEN
            RAISE EXCEPTION 'Selected branch is not active';
        END IF;

        UPDATE public.profiles
        SET
            full_name = COALESCE(trim(p_full_name), full_name),
            branch_id = COALESCE(p_branch_id, branch_id)
        WHERE id = p_target_user_id
        RETURNING * INTO v_updated;

        v_action := 'UPDATE_USER';

        v_details := jsonb_strip_nulls(
            jsonb_build_object(
                'full_name', p_full_name,
                'branch_id', p_branch_id
            )
        );

    ELSIF p_action = 'status' THEN

        IF p_is_active IS NULL THEN
            RAISE EXCEPTION 'is_active must be true or false';
        END IF;

        UPDATE public.profiles
        SET is_active = p_is_active
        WHERE id = p_target_user_id
        RETURNING * INTO v_updated;

        v_action := CASE
            WHEN p_is_active THEN 'ACTIVATE_USER'
            ELSE 'DEACTIVATE_USER'
        END;

        v_details := jsonb_build_object(
            'previous_status', v_target.is_active,
            'new_status', p_is_active
        );

    ELSE
        RAISE EXCEPTION 'Invalid account action';
    END IF;

    -- Mandatory audit insertion
    INSERT INTO public.audit_logs (
        branch_id,
        user_id,
        action,
        table_name,
        record_id,
        details
    )
    VALUES (
        v_actor.branch_id,
        p_actor_user_id,
        v_action,
        'profiles',
        v_updated.id,
        v_details
    );

    RETURN jsonb_build_object(
        'success', true,
        'user', to_jsonb(v_updated)
    );
END;
$function$


-- Function: receive_stock_transfer(p_user_id uuid, p_transfer_id uuid)
CREATE OR REPLACE FUNCTION public.receive_stock_transfer(p_user_id uuid, p_transfer_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_role text;
    v_user_branch uuid;
    v_transfer public.stock_transfers%ROWTYPE;
    v_item record;
    v_old_quantity integer;
    v_new_quantity integer;
    v_item_count integer := 0;
BEGIN
    -- Validate active user
    SELECT role, branch_id
    INTO v_role, v_user_branch
    FROM public.profiles
    WHERE id = p_user_id
      AND is_active = true;

    IF NOT FOUND OR v_role NOT IN ('owner', 'admin') THEN
        RAISE EXCEPTION 'Unauthorized stock transfer receipt';
    END IF;

    -- Lock transfer row
    SELECT *
    INTO v_transfer
    FROM public.stock_transfers
    WHERE id = p_transfer_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Transfer not found';
    END IF;

    IF v_transfer.status <> 'pending' THEN
        RAISE EXCEPTION 'Only pending transfers can be received';
    END IF;

    -- Admin can receive only into assigned branch
    IF v_role = 'admin'
       AND (
           v_user_branch IS NULL
           OR v_user_branch <> v_transfer.to_branch_id
       ) THEN
        RAISE EXCEPTION 'Access denied for destination branch';
    END IF;

    -- Add every transfer item to destination stock
    FOR v_item IN
        SELECT product_id, quantity
        FROM public.stock_transfer_items
        WHERE transfer_id = p_transfer_id
        ORDER BY product_id
    LOOP
        IF NOT EXISTS (
            SELECT 1
            FROM public.products
            WHERE id = v_item.product_id
              AND is_active = true
        ) THEN
            RAISE EXCEPTION 'Transfer contains an inactive product';
        END IF;

        INSERT INTO public.branch_stock (
            branch_id,
            product_id,
            quantity,
            low_stock_level,
            updated_at
        )
        VALUES (
            v_transfer.to_branch_id,
            v_item.product_id,
            v_item.quantity,
            1,
            now()
        )
        ON CONFLICT (branch_id, product_id)
        DO UPDATE SET
            quantity = public.branch_stock.quantity + EXCLUDED.quantity,
            updated_at = now()
        RETURNING quantity
        INTO v_new_quantity;

        v_old_quantity := v_new_quantity - v_item.quantity;
        v_item_count := v_item_count + 1;

        INSERT INTO public.audit_logs (
            branch_id,
            user_id,
            action,
            table_name,
            record_id,
            details
        )
        VALUES (
            v_transfer.to_branch_id,
            p_user_id,
            'stock_transfer_received',
            'stock_transfers',
            p_transfer_id,
            jsonb_build_object(
                'product_id', v_item.product_id,
                'quantity', v_item.quantity,
                'old_destination_quantity', v_old_quantity,
                'new_destination_quantity', v_new_quantity
            )
        );
    END LOOP;

    IF v_item_count = 0 THEN
        RAISE EXCEPTION 'Transfer has no items';
    END IF;

    -- Mark transfer received
    UPDATE public.stock_transfers
    SET
        status = 'received',
        received_by = p_user_id,
        received_at = now()
    WHERE id = p_transfer_id;

    RETURN jsonb_build_object(
        'success', true,
        'transfer_id', p_transfer_id,
        'status', 'received',
        'items_received', v_item_count
    );
END;
$function$


-- Function: validate_sale_item_serial_numbers()
CREATE OR REPLACE FUNCTION public.validate_sale_item_serial_numbers()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
    v_unique_count INTEGER;
BEGIN
    IF NEW.warranty_enabled IS TRUE THEN

        IF NEW.serial_numbers IS NULL
           OR jsonb_typeof(NEW.serial_numbers) IS DISTINCT FROM 'array' THEN
            RAISE EXCEPTION 'Serial numbers must be an array';
        END IF;

        IF jsonb_array_length(NEW.serial_numbers) <> NEW.quantity THEN
            RAISE EXCEPTION 'Serial number count must match quantity';
        END IF;

        IF EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(NEW.serial_numbers) AS s(value)
            WHERE NULLIF(BTRIM(s.value), '') IS NULL
        ) THEN
            RAISE EXCEPTION 'Every unit requires a serial number';
        END IF;

        SELECT COUNT(DISTINCT BTRIM(s.value))
        INTO v_unique_count
        FROM jsonb_array_elements_text(NEW.serial_numbers) AS s(value);

        IF v_unique_count <> NEW.quantity THEN
            RAISE EXCEPTION 'Duplicate serial numbers are not allowed';
        END IF;

        NEW.serial_number := NEW.serial_numbers->>0;

    ELSE
        NEW.serial_numbers := '[]'::jsonb;
        NEW.serial_number := NULL;
    END IF;

    RETURN NEW;
END;
$function$

