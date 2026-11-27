CREATE TABLE public.tenant_bindings (
 account_id uuid PRIMARY KEY,
 tenant_id uuid NOT NULL UNIQUE,
 central_license_id uuid NOT NULL CHECK (central_license_id = tenant_id),
 subject_id text NOT NULL,
 installation_id text NOT NULL,
 reviewed_at timestamptz NOT NULL DEFAULT now(),
 review_source text NOT NULL CHECK (review_source IN ('owner_review','registration'))
);
GRANT ALL ON public.tenant_bindings TO service_role;
ALTER TABLE public.tenant_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crypto_transfers ADD COLUMN tenant_id uuid;
CREATE INDEX crypto_transfers_tenant_idx ON public.crypto_transfers(tenant_id,transfer_id);
COMMENT ON COLUMN public.crypto_transfers.tenant_id IS 'Central Binance license UUID. NULL legacy transfers are preserved and quarantined until explicit owner-reviewed account mapping.';
CREATE FUNCTION public.tenant_bind_transfer() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE tenant uuid;
BEGIN
 SELECT tenant_id INTO tenant FROM public.tenant_bindings WHERE account_id=NEW.account_id;
 IF tenant IS NULL THEN RAISE EXCEPTION 'tenant_mapping_required'; END IF;
 IF NEW.tenant_id IS NOT NULL AND NEW.tenant_id<>tenant THEN RAISE EXCEPTION 'tenant_mismatch'; END IF;
 NEW.tenant_id:=tenant;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.tenant_bind_transfer() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER tenant_transfer_insert BEFORE INSERT ON public.crypto_transfers FOR EACH ROW EXECUTE FUNCTION public.tenant_bind_transfer();
CREATE FUNCTION public.tenant_review_mapping(p_account uuid,p_tenant uuid,p_subject text,p_installation text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.app_licenses WHERE id=p_account) AND p_account<>'00000000-0000-4000-8000-000000000001'::uuid THEN RETURN false; END IF;
 INSERT INTO public.tenant_bindings(account_id,tenant_id,central_license_id,subject_id,installation_id,review_source)
 VALUES(p_account,p_tenant,p_tenant,p_subject,p_installation,'owner_review') ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE public.crypto_transfers SET tenant_id=p_tenant WHERE account_id=p_account AND tenant_id IS NULL;
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.tenant_review_mapping(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tenant_review_mapping(uuid,uuid,text,text) TO service_role;
