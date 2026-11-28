CREATE TABLE public.customer_labels (customer_id text PRIMARY KEY CHECK (customer_id ~ '^[A-Z0-9][A-Z0-9-]{2,39}$'), account_id uuid UNIQUE NOT NULL);
GRANT ALL ON public.customer_labels TO service_role;
ALTER TABLE public.customer_labels ENABLE ROW LEVEL SECURITY;
INSERT INTO public.customer_labels(customer_id,account_id) VALUES ('OWNER-MAIN','00000000-0000-4000-8000-000000000001');
INSERT INTO public.customer_labels(customer_id,account_id) SELECT 'CUS-' || upper(replace(id::text,'-','')),id FROM public.app_licenses ON CONFLICT DO NOTHING;
CREATE TABLE public.customer_app_devices (account_id uuid NOT NULL REFERENCES public.app_licenses(id), app text NOT NULL CHECK(app IN ('simulator','broker','remote','binance')), device_id text NOT NULL, device_key jsonb NOT NULL, activated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(account_id,app), UNIQUE(app,device_id));
GRANT ALL ON public.customer_app_devices TO service_role;
ALTER TABLE public.customer_app_devices ENABLE ROW LEVEL SECURITY;
INSERT INTO public.customer_app_devices(account_id,app,device_id,device_key) SELECT id,'simulator',device_id,device_key FROM public.app_licenses WHERE device_id IS NOT NULL AND device_key IS NOT NULL ON CONFLICT DO NOTHING;
CREATE FUNCTION public.customer_license_bind(p_hash text,p_customer text,p_device text,p_key jsonb,p_app text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE l public.app_licenses; c text; d text;
BEGIN
SELECT * INTO l FROM public.app_licenses WHERE key_hash=p_hash FOR UPDATE;
IF NOT FOUND THEN RETURN jsonb_build_object('error','License key not found'); END IF;
SELECT customer_id INTO c FROM public.customer_labels WHERE account_id=l.id;
IF c IS NULL OR c<>p_customer THEN RETURN jsonb_build_object('error','customer_id_mismatch'); END IF;
IF l.status<>'active' THEN RETURN jsonb_build_object('error','License '||l.status); END IF;
IF NOT p_app=ANY(l.apps) THEN RETURN jsonb_build_object('error','License does not include this app'); END IF;
IF l.expires_at IS NOT NULL AND l.expires_at<=now() THEN RETURN jsonb_build_object('error','License expired'); END IF;
PERFORM pg_advisory_xact_lock(hashtextextended(p_app||p_device,0));
IF EXISTS(SELECT 1 FROM public.customer_app_devices WHERE app=p_app AND device_id=p_device AND account_id<>l.id) THEN RETURN jsonb_build_object('error','This app installation already uses a different Customer ID. Contact admin.'); END IF;
SELECT device_id INTO d FROM public.customer_app_devices WHERE account_id=l.id AND app=p_app;
IF d IS NOT NULL AND d<>p_device THEN RETURN jsonb_build_object('error','Device not registered with this key. Please contact admin to register your new device or get a new key.'); END IF;
INSERT INTO public.customer_app_devices(account_id,app,device_id,device_key) VALUES(l.id,p_app,p_device,p_key) ON CONFLICT(account_id,app) DO NOTHING;
UPDATE public.app_licenses SET device_id=CASE WHEN p_app='simulator' THEN p_device ELSE device_id END,device_key=CASE WHEN p_app='simulator' THEN p_key ELSE device_key END,activated_at=coalesce(activated_at,now()),expires_at=CASE WHEN activated_at IS NULL AND duration_days IS NOT NULL THEN now()+duration_days*interval '1 day' ELSE expires_at END,last_seen_at=now() WHERE id=l.id RETURNING * INTO l;
RETURN jsonb_build_object('id',l.id,'customerId',c,'expiresAt',l.expires_at,'deviceId',p_device,'usedApps',(SELECT coalesce(jsonb_agg(app),'[]'::jsonb) FROM public.customer_app_devices WHERE account_id=l.id));
END $$;
REVOKE ALL ON FUNCTION public.customer_license_bind(text,text,text,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.customer_license_bind(text,text,text,jsonb,text) TO service_role;