CREATE TABLE public.license_device_options (account_id uuid PRIMARY KEY REFERENCES public.app_licenses(id) ON DELETE CASCADE, device_limit integer NOT NULL DEFAULT 1 CHECK(device_limit>=1), encrypted_key text);
GRANT ALL ON public.license_device_options TO service_role;
ALTER TABLE public.license_device_options ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.license_extra_devices (account_id uuid NOT NULL REFERENCES public.app_licenses(id) ON DELETE CASCADE, device_id text NOT NULL CHECK(device_id ~ '^[a-f0-9]{64}$'), device_key jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(account_id,device_id), UNIQUE(device_id));
GRANT ALL ON public.license_extra_devices TO service_role;
ALTER TABLE public.license_extra_devices ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.add_license_device_slot(p_account uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result integer;
BEGIN
 PERFORM 1 FROM public.app_licenses WHERE id=p_account AND status<>'revoked' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'License unavailable'; END IF;
 INSERT INTO public.license_device_options(account_id,device_limit) VALUES(p_account,2) ON CONFLICT(account_id) DO UPDATE SET device_limit=public.license_device_options.device_limit+1 RETURNING device_limit INTO result;
 RETURN result;
END; $$;
REVOKE ALL ON FUNCTION public.add_license_device_slot(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.add_license_device_slot(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.customer_license_bind(p_hash text,p_customer text,p_device text,p_key jsonb,p_app text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE l public.app_licenses; c text; d text; capacity integer; used integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p_app||p_device,0));
 SELECT * INTO l FROM public.app_licenses WHERE key_hash=p_hash FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','License key not found'); END IF;
 SELECT customer_id INTO c FROM public.customer_labels WHERE account_id=l.id;
 IF c IS NULL OR c<>p_customer THEN RETURN jsonb_build_object('error','customer_id_mismatch'); END IF;
 IF l.status<>'active' THEN RETURN jsonb_build_object('error','License '||l.status); END IF;
 IF NOT p_app=ANY(l.apps) THEN RETURN jsonb_build_object('error','License does not include this app'); END IF;
 IF l.expires_at IS NOT NULL AND l.expires_at<=now() THEN RETURN jsonb_build_object('error','License expired'); END IF;
 IF EXISTS(SELECT 1 FROM public.customer_app_devices WHERE app=p_app AND device_id=p_device AND account_id<>l.id) OR (p_app='simulator' AND EXISTS(SELECT 1 FROM public.license_extra_devices WHERE device_id=p_device AND account_id<>l.id)) THEN RETURN jsonb_build_object('error','This app installation already uses a different Customer ID. Contact admin.'); END IF;
 SELECT device_id INTO d FROM public.customer_app_devices WHERE account_id=l.id AND app=p_app;
 IF p_app='simulator' THEN
  d:=coalesce(d,l.device_id);
  IF d IS DISTINCT FROM p_device AND NOT EXISTS(SELECT 1 FROM public.license_extra_devices WHERE account_id=l.id AND device_id=p_device) THEN
   SELECT coalesce((SELECT device_limit FROM public.license_device_options WHERE account_id=l.id),1) INTO capacity;
   SELECT count(*) + CASE WHEN d IS NULL THEN 0 ELSE 1 END INTO used FROM public.license_extra_devices WHERE account_id=l.id;
   IF used>=capacity THEN RETURN jsonb_build_object('error','Device limit reached. Ask License Manager to add an extra device.'); END IF;
   IF d IS NULL THEN
    INSERT INTO public.customer_app_devices(account_id,app,device_id,device_key) VALUES(l.id,p_app,p_device,p_key) ON CONFLICT(account_id,app) DO NOTHING;
    UPDATE public.app_licenses SET device_id=p_device,device_key=p_key WHERE id=l.id;
   ELSE
    INSERT INTO public.license_extra_devices(account_id,device_id,device_key) VALUES(l.id,p_device,p_key);
   END IF;
  END IF;
 ELSE
  IF d IS NOT NULL AND d<>p_device THEN RETURN jsonb_build_object('error','Device not registered with this key. Please contact admin to register your new device or get a new key.'); END IF;
  INSERT INTO public.customer_app_devices(account_id,app,device_id,device_key) VALUES(l.id,p_app,p_device,p_key) ON CONFLICT(account_id,app) DO NOTHING;
 END IF;
 UPDATE public.app_licenses SET activated_at=coalesce(activated_at,now()),expires_at=CASE WHEN activated_at IS NULL AND duration_days IS NOT NULL THEN now()+duration_days*interval '1 day' ELSE expires_at END,last_seen_at=now() WHERE id=l.id RETURNING * INTO l;
 RETURN jsonb_build_object('id',l.id,'customerId',c,'expiresAt',l.expires_at,'deviceId',p_device,'usedApps',(SELECT coalesce(jsonb_agg(app),'[]'::jsonb) FROM public.customer_app_devices WHERE account_id=l.id));
END; $$;
REVOKE ALL ON FUNCTION public.customer_license_bind(text,text,text,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.customer_license_bind(text,text,text,jsonb,text) TO service_role;
CREATE OR REPLACE FUNCTION public.manager_activate_current_device(p_account uuid,p_device text,p_key jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target public.app_licenses; previous uuid; label text; result jsonb; capacity integer; used integer;
BEGIN
 IF p_device !~ '^[a-f0-9]{64}$' OR p_key->>'kty'<>'EC' OR p_key->>'crv'<>'P-256' THEN RETURN jsonb_build_object('error','Device verification failed'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('simulator'||p_device,0));
 PERFORM id FROM public.app_licenses WHERE id=p_account OR id IN (SELECT account_id FROM public.customer_app_devices WHERE app='simulator' AND device_id=p_device UNION SELECT account_id FROM public.license_extra_devices WHERE device_id=p_device) ORDER BY id FOR UPDATE;
 SELECT * INTO target FROM public.app_licenses WHERE id=p_account;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','License key not found'); END IF;
 IF target.status<>'active' THEN RETURN jsonb_build_object('error','License '||target.status); END IF;
 IF NOT 'simulator'=ANY(target.apps) THEN RETURN jsonb_build_object('error','License does not include this app'); END IF;
 IF target.expires_at IS NOT NULL AND target.expires_at<=now() THEN RETURN jsonb_build_object('error','License expired'); END IF;
 IF target.device_id IS DISTINCT FROM p_device AND NOT EXISTS(SELECT 1 FROM public.license_extra_devices WHERE account_id=p_account AND device_id=p_device) THEN
  SELECT coalesce((SELECT device_limit FROM public.license_device_options WHERE account_id=p_account),1) INTO capacity;
  SELECT count(*)+CASE WHEN target.device_id IS NULL THEN 0 ELSE 1 END INTO used FROM public.license_extra_devices WHERE account_id=p_account;
  IF used>=capacity THEN RETURN jsonb_build_object('error','Device limit reached. Add an extra device first.'); END IF;
 END IF;
 SELECT customer_id INTO label FROM public.customer_labels WHERE account_id=p_account;
 IF label IS NULL THEN RETURN jsonb_build_object('error','Customer ID is not registered'); END IF;
 FOR previous IN SELECT account_id FROM public.customer_app_devices WHERE app='simulator' AND device_id=p_device AND account_id<>p_account LOOP
  UPDATE public.app_licenses SET device_id=NULL,device_key=NULL,account_access_version=account_access_version+1 WHERE id=previous;
  DELETE FROM public.customer_app_devices WHERE account_id=previous AND app='simulator' AND device_id=p_device;
  DELETE FROM public.account_connections WHERE account_id=previous;
 END LOOP;
 DELETE FROM public.license_extra_devices WHERE device_id=p_device AND account_id<>p_account;
 result:=public.customer_license_bind(target.key_hash,label,p_device,p_key,'simulator');
 IF result ? 'error' THEN RAISE EXCEPTION 'Current-device activation failed'; END IF;
 RETURN result;
END; $$;
REVOKE ALL ON FUNCTION public.manager_activate_current_device(uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.manager_activate_current_device(uuid,text,jsonb) TO service_role;
CREATE OR REPLACE FUNCTION public.remove_current_simulator_license(p_account uuid,p_device text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_device IS NULL OR p_device !~ '^[a-f0-9]{64}$' THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('simulator'||p_device,0));
 PERFORM 1 FROM public.app_licenses WHERE id=p_account FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM public.license_extra_devices WHERE account_id=p_account AND device_id=p_device) THEN
  DELETE FROM public.license_extra_devices WHERE account_id=p_account AND device_id=p_device;
  RETURN true;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.app_licenses WHERE id=p_account AND device_id=p_device) THEN RETURN false; END IF;
 DELETE FROM public.customer_app_devices WHERE account_id=p_account AND app='simulator' AND device_id=p_device;
 UPDATE public.app_licenses SET device_id=NULL,device_key=NULL WHERE id=p_account AND device_id=p_device;
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.remove_current_simulator_license(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.remove_current_simulator_license(uuid,text) TO service_role;
CREATE OR REPLACE FUNCTION public.reset_customer_devices(p_account uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM public.app_licenses WHERE id=p_account AND status<>'revoked' FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE public.app_licenses SET device_id=NULL,device_key=NULL,account_access_version=account_access_version+1 WHERE id=p_account;
 DELETE FROM public.customer_app_devices WHERE account_id=p_account;
 DELETE FROM public.license_extra_devices WHERE account_id=p_account;
 DELETE FROM public.account_connections WHERE account_id=p_account;
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.reset_customer_devices(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reset_customer_devices(uuid) TO service_role;