-- Fast, exact latest non-zero purchase cost lookup per product (preferring the requested branch, with cross-branch fallback).
-- Run only after owner approval.

CREATE OR REPLACE FUNCTION public.get_latest_purchase_costs(
  p_branch_id UUID,
  p_product_ids UUID[] DEFAULT NULL
)
RETURNS TABLE (
  product_id UUID,
  purchase_price NUMERIC(12, 2)
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT ON (pi.product_id)
    pi.product_id,
    pi.purchase_price::NUMERIC(12, 2) AS purchase_price
  FROM public.purchase_items pi
  JOIN public.purchases p ON p.id = pi.purchase_id
  WHERE pi.purchase_price IS NOT NULL
    AND pi.purchase_price > 0
    AND (p_product_ids IS NULL OR pi.product_id = ANY(p_product_ids))
  ORDER BY
    pi.product_id,
    (p.branch_id = p_branch_id) DESC,
    p.purchase_date DESC,
    p.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_latest_purchase_costs(UUID, UUID[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_latest_purchase_costs(UUID, UUID[]) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_latest_purchase_costs(UUID, UUID[]) TO service_role;

NOTIFY pgrst, 'reload schema';
