ALTER TABLE public.tenant_bindings ADD COLUMN local_device_id text;
CREATE OR REPLACE FUNCTION public.tenant_review_mapping(p_account uuid,p_tenant uuid,p_subject text,p_installation text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE device text;
BEGIN
 IF p_account<>'00000000-0000-4000-8000-000000000001'::uuid THEN
  SELECT device_id INTO device FROM public.app_licenses WHERE id=p_account;
  IF device IS NULL THEN RETURN false; END IF;
 END IF;
 INSERT INTO public.tenant_bindings(account_id,tenant_id,central_license_id,subject_id,installation_id,local_device_id,review_source)
 VALUES(p_account,p_tenant,p_tenant,p_subject,p_installation,device,'owner_review') ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE public.crypto_transfers SET tenant_id=p_tenant WHERE account_id=p_account AND tenant_id IS NULL;
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.tenant_review_mapping(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_review_mapping(uuid,uuid,text,text) TO service_role;