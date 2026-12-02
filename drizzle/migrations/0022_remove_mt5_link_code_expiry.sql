COMMENT ON COLUMN public.account_pairings.expires_at IS 'DEPRECATED: MT5 link codes no longer expire with time. Retained for deployed-client compatibility; consumed_at, usage limits and license checks remain authoritative.';
ALTER TABLE public.account_pairings ALTER COLUMN expires_at SET DEFAULT 'infinity'::timestamptz;
DO $$
DECLARE definition text; updated text; function_name text;
BEGIN
 FOREACH function_name IN ARRAY ARRAY['account_pairing_claim','account_pairing_redeem'] LOOP
  SELECT pg_get_functiondef(p.oid) INTO STRICT definition FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname=function_name;
  updated := regexp_replace(definition, ' OR pairing\.expires_at\s*<=\s*now\(\)', '', 'g');
  IF updated=definition THEN RAISE EXCEPTION 'Missing expected pairing expiry guard in %',function_name; END IF;
  EXECUTE updated;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.account_pairing_claim(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.account_pairing_claim(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.account_pairing_redeem(text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.account_pairing_redeem(text,text,text,text) TO service_role;