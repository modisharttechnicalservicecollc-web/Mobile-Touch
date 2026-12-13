-- Add per-branch monthly_sales_target and instagram_url to branches
-- Run only after owner approval.

ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS monthly_sales_target NUMERIC(12, 2) NULL,
  ADD COLUMN IF NOT EXISTS instagram_url TEXT NULL;

ALTER TABLE public.branches
  DROP CONSTRAINT IF EXISTS branches_monthly_sales_target_check,
  ADD CONSTRAINT branches_monthly_sales_target_check
    CHECK (monthly_sales_target IS NULL OR monthly_sales_target >= 0);

ALTER TABLE public.branches
  DROP CONSTRAINT IF EXISTS branches_instagram_url_check,
  ADD CONSTRAINT branches_instagram_url_check
    CHECK (
      instagram_url IS NULL OR
      instagram_url ~* '^https://(www\.)?instagram\.com/[A-Za-z0-9._/?=&%-]+$'
    );

NOTIFY pgrst, 'reload schema';
