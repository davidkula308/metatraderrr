CREATE TABLE public.fbs_account_links (
  account_id uuid PRIMARY KEY,
  encrypted_token text NOT NULL,
  login text NOT NULL,
  server text NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.fbs_account_links FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.fbs_account_links TO service_role;
ALTER TABLE public.fbs_account_links ENABLE ROW LEVEL SECURITY;