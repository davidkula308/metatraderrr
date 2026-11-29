CREATE OR REPLACE FUNCTION public.remove_current_simulator_license(p_account uuid, p_device text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
 IF p_device IS NULL OR p_device !~ '^[a-f0-9]{64}$' THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('simulator'||p_device,0));
 PERFORM 1 FROM public.app_licenses WHERE id=p_account AND device_id=p_device FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 DELETE FROM public.customer_app_devices WHERE account_id=p_account AND app='simulator' AND device_id=p_device;
 UPDATE public.app_licenses SET device_id=NULL,device_key=NULL WHERE id=p_account AND device_id=p_device;
 RETURN true;
END; $fn$;
REVOKE ALL ON FUNCTION public.remove_current_simulator_license(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.remove_current_simulator_license(uuid,text) TO service_role;