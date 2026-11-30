ALTER TABLE public.account_pairings ADD COLUMN max_uses integer NOT NULL DEFAULT 1 CHECK (max_uses BETWEEN 1 AND 100), ADD COLUMN use_count integer NOT NULL DEFAULT 0 CHECK (use_count >= 0);
UPDATE public.account_pairings SET use_count = 1 WHERE consumed_at IS NOT NULL;
CREATE TABLE public.account_pairing_connections (
 code_hash text PRIMARY KEY REFERENCES public.account_pairings(code_hash) ON DELETE CASCADE,
 account_id uuid NOT NULL REFERENCES public.app_licenses(id) ON DELETE CASCADE,
 scope text NOT NULL CHECK (scope IN ('remote','broker-write','crypto-read')),
 proof_app text NOT NULL CHECK (proof_app IN ('remote','broker','binance')),
 license_version integer NOT NULL,
 token_hash text NOT NULL UNIQUE,
 encrypted_token text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.account_pairing_connections TO service_role;
ALTER TABLE public.account_pairing_connections ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.account_pairing_redeem(p_hash text,p_target text,p_token_hash text,p_encrypted_token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE pairing public.account_pairings; license public.app_licenses; receipt public.account_pairing_connections; required_app text; connection_scope text; allowed integer; login text;
BEGIN
 SELECT * INTO pairing FROM public.account_pairings WHERE code_hash=p_hash FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','code_used_or_expired'); END IF;
 IF pairing.target<>p_target THEN RETURN jsonb_build_object('error','wrong_target'); END IF;
 IF pairing.consumed_at IS NOT NULL OR pairing.expires_at<=now() THEN RETURN jsonb_build_object('error','code_used_or_expired'); END IF;
 SELECT * INTO license FROM public.app_licenses WHERE id=pairing.account_id FOR SHARE;
 required_app := CASE WHEN p_target='remote' THEN 'remote' WHEN p_target='binance' THEN 'binance' WHEN p_target='exness' THEN 'broker' ELSE NULL END;
 IF NOT FOUND OR required_app IS NULL OR license.status<>'active' OR license.device_id IS NULL OR license.account_access_version<>pairing.license_version OR (license.expires_at IS NOT NULL AND license.expires_at<=now()) OR NOT(required_app=ANY(license.apps)) THEN RETURN jsonb_build_object('error','code_used_or_expired'); END IF;
 SELECT device_limit INTO allowed FROM public.license_device_options WHERE account_id=pairing.account_id FOR SHARE;
 allowed := LEAST(pairing.max_uses,COALESCE(allowed,1));
 IF pairing.use_count>=allowed THEN RETURN jsonb_build_object('error','code_used_or_expired'); END IF;
 IF p_target='binance' THEN
  SELECT state->'account'->>'login' INTO login FROM public.trading_accounts WHERE id=pairing.account_id;
  IF login IS NULL OR length(login)=0 OR length(login)>128 THEN RETURN jsonb_build_object('error','customer_account_unavailable'); END IF;
 END IF;
 SELECT * INTO receipt FROM public.account_pairing_connections WHERE code_hash=p_hash;
 IF NOT FOUND THEN
  IF p_token_hash !~ '^[a-f0-9]{64}$' OR p_encrypted_token IS NULL OR p_encrypted_token !~ '^v1\.[a-f0-9]{24}\.[a-f0-9]+$' THEN RETURN jsonb_build_object('error','customer_service_unavailable'); END IF;
  connection_scope := CASE WHEN p_target='remote' THEN 'remote' WHEN p_target='exness' THEN 'broker-write' ELSE 'crypto-read' END;
  INSERT INTO public.account_pairing_connections(code_hash,account_id,scope,proof_app,license_version,token_hash,encrypted_token)
  VALUES(p_hash,pairing.account_id,connection_scope,required_app,pairing.license_version,p_token_hash,p_encrypted_token) RETURNING * INTO receipt;
 END IF;
 UPDATE public.account_pairings SET use_count=use_count+1,consumed_at=CASE WHEN use_count+1>=allowed THEN now() ELSE NULL END WHERE code_hash=p_hash;
 RETURN jsonb_build_object('accountId',pairing.account_id,'licenseVersion',pairing.license_version,'encryptedToken',receipt.encrypted_token,'scope',receipt.scope,'sourceAccount',login,'usesRemaining',allowed-pairing.use_count-1);
END; $$;
REVOKE ALL ON FUNCTION public.account_pairing_redeem(text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.account_pairing_redeem(text,text,text,text) TO service_role;