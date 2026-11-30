REVOKE ALL ON TABLE public.account_installation_connections FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.account_installation_connections TO service_role;