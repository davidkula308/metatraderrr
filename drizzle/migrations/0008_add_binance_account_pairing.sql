ALTER TABLE public.account_pairings DROP CONSTRAINT account_pairings_target_check;
ALTER TABLE public.account_pairings ADD CONSTRAINT account_pairings_target_check CHECK (target = ANY (ARRAY['exness'::text, 'remote'::text, 'binancee'::text, 'binance'::text]));

CREATE OR REPLACE FUNCTION public.account_pairing_claim(p_hash text, p_target text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE pairing public.account_pairings; license public.app_licenses; required_app text;
BEGIN
 SELECT * INTO pairing FROM public.account_pairings WHERE code_hash = p_hash FOR UPDATE;
 IF p_target = 'binance' THEN
  IF NOT FOUND THEN RETURN jsonb_build_object('error','code_used_or_expired'); END IF;
  IF pairing.target <> p_target THEN RETURN jsonb_build_object('error','wrong_target'); END IF;
  IF pairing.consumed_at IS NOT NULL OR pairing.expires_at <= now() THEN RETURN jsonb_build_object('error','code_used_or_expired'); END IF;
 ELSIF NOT FOUND OR pairing.target <> p_target OR pairing.consumed_at IS NOT NULL OR pairing.expires_at <= now() THEN RETURN NULL;
 END IF;
 SELECT * INTO license FROM public.app_licenses WHERE id = pairing.account_id FOR SHARE;
 required_app := CASE WHEN p_target = 'remote' THEN 'remote' WHEN p_target = 'binance' THEN 'binance' ELSE 'broker' END;
 IF NOT FOUND OR license.status <> 'active' OR license.device_id IS NULL OR license.account_access_version <> pairing.license_version OR (license.expires_at IS NOT NULL AND license.expires_at <= now()) OR NOT (required_app = ANY(license.apps)) THEN
  IF p_target = 'binance' THEN RETURN jsonb_build_object('error','code_used_or_expired'); END IF;
  RETURN NULL;
 END IF;
 UPDATE public.account_pairings SET consumed_at = now() WHERE code_hash = p_hash;
 RETURN jsonb_build_object('accountId',pairing.account_id,'licenseVersion',pairing.license_version,'deviceId',license.device_id);
END;
$$;
REVOKE ALL ON FUNCTION public.account_pairing_claim(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.account_pairing_claim(text,text) TO service_role;