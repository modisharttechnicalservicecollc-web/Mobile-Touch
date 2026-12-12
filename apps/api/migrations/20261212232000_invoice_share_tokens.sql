-- ============================================================================
-- Migration: Public Invoice Share Tokens (WhatsApp read-only bill links)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.invoice_share_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT invoice_share_tokens_expiry_check CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS invoice_share_tokens_sale_id_idx
  ON public.invoice_share_tokens (sale_id);

CREATE INDEX IF NOT EXISTS invoice_share_tokens_expires_at_idx
  ON public.invoice_share_tokens (expires_at);

ALTER TABLE public.invoice_share_tokens ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.invoice_share_tokens FROM PUBLIC;
REVOKE ALL ON TABLE public.invoice_share_tokens FROM anon, authenticated;
GRANT ALL ON TABLE public.invoice_share_tokens TO service_role;

NOTIFY pgrst, 'reload schema';
