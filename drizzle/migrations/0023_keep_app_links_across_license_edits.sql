CREATE OR REPLACE FUNCTION public.bump_account_access_version()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
 -- Status, apps, expiry and device registration are checked live on every request.
 -- Only revocation (and the explicit manager device reset) ends existing app links.
 IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'revoked' THEN
  NEW.account_access_version := OLD.account_access_version + 1;
 END IF;
 RETURN NEW;
END; $function$;

DO $$
DECLARE definition text; updated text;
BEGIN
 SELECT pg_get_functiondef(p.oid) INTO STRICT definition FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname='manager_activate_current_device';
 updated := replace(definition, 'device_key=NULL,account_access_version=account_access_version+1 WHERE id=previous', 'device_key=NULL WHERE id=previous');
 IF updated=definition THEN RAISE EXCEPTION 'Missing expected version bump in manager_activate_current_device'; END IF;
 EXECUTE updated;
END $$;
REVOKE ALL ON FUNCTION public.manager_activate_current_device(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manager_activate_current_device(uuid,text,jsonb) TO service_role;