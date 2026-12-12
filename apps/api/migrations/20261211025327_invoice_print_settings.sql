ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS invoice_settings jsonb NOT NULL DEFAULT '{
    "paper_size": "A5",
    "title": "Retail Invoice",
    "subtitle": "Mobile Accessories Store",
    "show_logo": true,
    "show_gst_number": true,
    "show_warranty_serial": true,
    "footer": "Thank you for shopping with us!"
  }'::jsonb;
