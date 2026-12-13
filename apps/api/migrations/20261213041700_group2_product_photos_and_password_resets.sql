-- Group 2: Product photos (private bucket + columns), compatible_models, and password reset requests
-- Apply in Supabase SQL Editor after reviewing.

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS photo_path TEXT NULL,
  ADD COLUMN IF NOT EXISTS compatible_models TEXT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'products_compatible_models_length_chk'
       AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_compatible_models_length_chk
      CHECK (compatible_models IS NULL OR char_length(compatible_models) <= 300);
  END IF;
END $$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('product-photos', 'product-photos', false, 1048576, ARRAY['image/webp'])
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 1048576,
    allowed_mime_types = ARRAY['image/webp'];

CREATE TABLE IF NOT EXISTS public.password_reset_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier TEXT NOT NULL CHECK (char_length(identifier) <= 100),
  profile_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  branch_id UUID NULL REFERENCES public.branches(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ NULL,
  resolved_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS password_reset_requests_status_requested_idx
  ON public.password_reset_requests (status, requested_at DESC);

CREATE INDEX IF NOT EXISTS password_reset_requests_profile_status_idx
  ON public.password_reset_requests (profile_id, status);

ALTER TABLE public.password_reset_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.password_reset_requests FROM PUBLIC;
REVOKE ALL ON TABLE public.password_reset_requests FROM anon, authenticated;
GRANT ALL ON TABLE public.password_reset_requests TO service_role;

NOTIFY pgrst, 'reload schema';
