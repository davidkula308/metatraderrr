CREATE TABLE public.account_pairings (
 code_hash text PRIMARY KEY,
 account_id uuid NOT NULL REFERENCES public.app_licenses(id),
 target text NOT NULL CHECK (target IN ('exness','remote','binancee')),
 license_version integer NOT NULL,
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.account_pairings TO service_role;
ALTER TABLE public.account_pairings ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.account_pairing_claim(p_hash text, p_target text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE pairing public.account_pairings; license public.app_licenses;
BEGIN
 SELECT * INTO pairing FROM public.account_pairings WHERE code_hash = p_hash FOR UPDATE;
 IF NOT FOUND OR pairing.target <> p_target OR pairing.consumed_at IS NOT NULL OR pairing.expires_at <= now() THEN RETURN NULL; END IF;
 SELECT * INTO license FROM public.app_licenses WHERE id = pairing.account_id FOR SHARE;
 IF NOT FOUND OR license.status <> 'active' OR license.device_id IS NULL OR license.account_access_version <> pairing.license_version OR (license.expires_at IS NOT NULL AND license.expires_at <= now()) OR NOT (CASE WHEN p_target = 'remote' THEN 'remote' ELSE 'broker' END = ANY(license.apps)) THEN RETURN NULL; END IF;
 UPDATE public.account_pairings SET consumed_at = now() WHERE code_hash = p_hash;
 RETURN jsonb_build_object('accountId',pairing.account_id,'licenseVersion',pairing.license_version,'deviceId',license.device_id);
END; $$;
REVOKE ALL ON FUNCTION public.account_pairing_claim(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_pairing_claim(text,text) TO service_role;