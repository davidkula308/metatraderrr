ALTER TABLE public.app_licenses ADD COLUMN account_access_version integer NOT NULL DEFAULT 0;
CREATE TABLE public.account_connections (
 account_id uuid NOT NULL REFERENCES public.app_licenses(id),
 scope text NOT NULL CHECK (scope IN ('broker-read','broker-write','remote','crypto-read')),
 token_hash text NOT NULL UNIQUE,
 license_version integer NOT NULL,
 proof_app text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(account_id,scope)
);
GRANT ALL ON public.account_connections TO service_role;
ALTER TABLE public.account_connections ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.bump_account_access_version() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF NEW.device_id IS DISTINCT FROM OLD.device_id OR NEW.status IS DISTINCT FROM OLD.status OR NEW.apps IS DISTINCT FROM OLD.apps OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
  NEW.account_access_version := OLD.account_access_version + 1;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER account_access_changed BEFORE UPDATE ON public.app_licenses FOR EACH ROW EXECUTE FUNCTION public.bump_account_access_version();
REVOKE ALL ON FUNCTION public.bump_account_access_version() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.bump_account_access_version() TO service_role;