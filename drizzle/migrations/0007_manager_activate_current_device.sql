CREATE OR REPLACE FUNCTION public.manager_activate_current_device(p_account uuid, p_device text, p_key jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE target public.app_licenses; previous uuid; label text; result jsonb;
BEGIN
 IF p_device !~ '^[a-f0-9]{64}$' OR p_key->>'kty' <> 'EC' OR p_key->>'crv' <> 'P-256' THEN RETURN jsonb_build_object('error','Device verification failed'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('simulator'||p_device,0));
 -- Lock all affected accounts in deterministic order before changing a registration.
 PERFORM id FROM public.app_licenses WHERE id=p_account OR id IN (SELECT account_id FROM public.customer_app_devices WHERE app='simulator' AND device_id=p_device) ORDER BY id FOR UPDATE;
 SELECT * INTO target FROM public.app_licenses WHERE id=p_account;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','License key not found'); END IF;
 IF target.status<>'active' THEN RETURN jsonb_build_object('error','License '||target.status); END IF;
 IF NOT 'simulator'=ANY(target.apps) THEN RETURN jsonb_build_object('error','License does not include this app'); END IF;
 IF target.expires_at IS NOT NULL AND target.expires_at<=now() THEN RETURN jsonb_build_object('error','License expired'); END IF;
 IF target.device_id IS NOT NULL AND target.device_id<>p_device THEN RETURN jsonb_build_object('error','This license is already registered on another device. Reset its device first.'); END IF;
 IF EXISTS(SELECT 1 FROM public.customer_app_devices WHERE account_id=p_account AND app='simulator' AND device_id<>p_device) THEN RETURN jsonb_build_object('error','This license is already registered on another device. Reset its device first.'); END IF;
 SELECT customer_id INTO label FROM public.customer_labels WHERE account_id=p_account;
 IF label IS NULL THEN RETURN jsonb_build_object('error','Customer ID is not registered'); END IF;
 FOR previous IN SELECT account_id FROM public.customer_app_devices WHERE app='simulator' AND device_id=p_device AND account_id<>p_account LOOP
  UPDATE public.app_licenses SET device_id=NULL,device_key=NULL,account_access_version=account_access_version+1 WHERE id=previous;
  DELETE FROM public.customer_app_devices WHERE account_id=previous AND app='simulator' AND device_id=p_device;
  DELETE FROM public.account_connections WHERE account_id=previous;
 END LOOP;
 result := public.customer_license_bind(target.key_hash,label,p_device,p_key,'simulator');
 IF result ? 'error' THEN RAISE EXCEPTION 'Current-device activation failed'; END IF;
 RETURN result;
END; $fn$;
REVOKE ALL ON FUNCTION public.manager_activate_current_device(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manager_activate_current_device(uuid,text,jsonb) TO service_role;