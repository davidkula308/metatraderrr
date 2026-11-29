CREATE OR REPLACE FUNCTION public.label_new_customer_license() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO public.customer_labels(account_id,customer_id) VALUES(NEW.id,'CUS-'||upper(replace(NEW.id::text,'-',''))) ON CONFLICT(account_id) DO NOTHING;
  RETURN NEW;
END;
$$;
CREATE TRIGGER label_new_customer_license AFTER INSERT ON public.app_licenses FOR EACH ROW EXECUTE FUNCTION public.label_new_customer_license();
REVOKE ALL ON FUNCTION public.label_new_customer_license() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.label_new_customer_license() TO service_role;

CREATE OR REPLACE FUNCTION public.customer_license_bind(p_hash text,p_customer text,p_device text,p_key jsonb,p_app text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE l public.app_licenses; c text; d text;
BEGIN
 SELECT * INTO l FROM public.app_licenses WHERE key_hash=p_hash FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','License key not found'); END IF;
 SELECT customer_id INTO c FROM public.customer_labels WHERE account_id=l.id;
 IF c IS NULL OR c<>p_customer THEN RETURN jsonb_build_object('error','customer_id_mismatch'); END IF;
 IF l.status<>'active' THEN RETURN jsonb_build_object('error','License '||l.status); END IF;
 IF NOT p_app=ANY(l.apps) THEN RETURN jsonb_build_object('error','License does not include this app'); END IF;
 IF l.expires_at IS NOT NULL AND l.expires_at<=now() THEN RETURN jsonb_build_object('error','License expired'); END IF;
 IF p_app='simulator' AND l.device_id IS NOT NULL AND l.device_id<>p_device THEN RETURN jsonb_build_object('error','Device not registered with this key. Please contact admin to register your new device or get a new key.'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_app||p_device,0));
 IF EXISTS(SELECT 1 FROM public.customer_app_devices WHERE app=p_app AND device_id=p_device AND account_id<>l.id) THEN RETURN jsonb_build_object('error','This app installation already uses a different Customer ID. Contact admin.'); END IF;
 SELECT device_id INTO d FROM public.customer_app_devices WHERE account_id=l.id AND app=p_app;
 IF d IS NOT NULL AND d<>p_device THEN RETURN jsonb_build_object('error','Device not registered with this key. Please contact admin to register your new device or get a new key.'); END IF;
 INSERT INTO public.customer_app_devices(account_id,app,device_id,device_key) VALUES(l.id,p_app,p_device,p_key) ON CONFLICT(account_id,app) DO NOTHING;
 UPDATE public.app_licenses SET device_id=CASE WHEN p_app='simulator' THEN p_device ELSE device_id END,device_key=CASE WHEN p_app='simulator' THEN p_key ELSE device_key END,activated_at=coalesce(activated_at,now()),expires_at=CASE WHEN activated_at IS NULL AND duration_days IS NOT NULL THEN now()+duration_days*interval '1 day' ELSE expires_at END,last_seen_at=now() WHERE id=l.id RETURNING * INTO l;
 RETURN jsonb_build_object('id',l.id,'customerId',c,'expiresAt',l.expires_at,'deviceId',p_device,'usedApps',(SELECT coalesce(jsonb_agg(app),'[]'::jsonb) FROM public.customer_app_devices WHERE account_id=l.id));
END;
$$;
REVOKE ALL ON FUNCTION public.customer_license_bind(text,text,text,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.customer_license_bind(text,text,text,jsonb,text) TO service_role;

CREATE OR REPLACE FUNCTION public.reset_customer_devices(p_account uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 PERFORM 1 FROM public.app_licenses WHERE id=p_account AND status<>'revoked' FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE public.app_licenses SET device_id=NULL,device_key=NULL,account_access_version=account_access_version+1 WHERE id=p_account;
 DELETE FROM public.customer_app_devices WHERE account_id=p_account;
 DELETE FROM public.account_connections WHERE account_id=p_account;
 RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.reset_customer_devices(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reset_customer_devices(uuid) TO service_role;