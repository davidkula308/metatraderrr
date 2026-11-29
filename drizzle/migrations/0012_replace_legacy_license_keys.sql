CREATE OR REPLACE FUNCTION public.replace_legacy_license_key(p_account uuid, p_hash text, p_label text, p_encrypted text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE license public.app_licenses; saved text;
BEGIN
 SELECT * INTO license FROM public.app_licenses WHERE id=p_account FOR UPDATE;
 IF NOT FOUND OR license.status='revoked' THEN RAISE EXCEPTION 'License unavailable'; END IF;
 SELECT encrypted_key INTO saved FROM public.license_device_options WHERE account_id=p_account FOR UPDATE;
 IF saved IS NOT NULL THEN RETURN saved; END IF;
 IF p_hash IS NULL OR p_hash !~ '^[a-f0-9]{64}$' OR p_label IS NULL OR p_label !~ '^[A-F0-9]{8}$' OR p_encrypted IS NULL OR length(p_encrypted)<20 THEN RAISE EXCEPTION 'Invalid replacement'; END IF;
 INSERT INTO public.license_device_options(account_id,encrypted_key) VALUES(p_account,p_encrypted) ON CONFLICT(account_id) DO UPDATE SET encrypted_key=EXCLUDED.encrypted_key;
 UPDATE public.app_licenses SET key_hash=p_hash,key_label=p_label WHERE id=p_account;
 RETURN p_encrypted;
END; $$;
REVOKE ALL ON FUNCTION public.replace_legacy_license_key(uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.replace_legacy_license_key(uuid,text,text,text) TO service_role;