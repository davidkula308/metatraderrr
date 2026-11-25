CREATE TABLE public.app_licenses (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 key_hash text UNIQUE NOT NULL,
 key_label text NOT NULL,
 customer text NOT NULL DEFAULT '',
 apps text[] NOT NULL DEFAULT ARRAY['simulator','remote','broker'],
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','revoked')),
 duration_days integer CHECK (duration_days BETWEEN 1 AND 36500),
 expires_at timestamptz,
 device_id text,
 device_key jsonb,
 activated_at timestamptz,
 last_seen_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.app_licenses TO service_role;
ALTER TABLE public.app_licenses ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.license_manager_config (
 id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
 credential_hash text NOT NULL
);
GRANT ALL ON public.license_manager_config TO service_role;
ALTER TABLE public.license_manager_config ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.license_manager_sessions (
 token_hash text PRIMARY KEY,
 expires_at timestamptz NOT NULL
);
GRANT ALL ON public.license_manager_sessions TO service_role;
ALTER TABLE public.license_manager_sessions ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.license_rate_limits (
 bucket text PRIMARY KEY,
 attempts integer NOT NULL DEFAULT 1,
 window_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.license_rate_limits TO service_role;
ALTER TABLE public.license_rate_limits ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.license_proof_nonces (
 nonce text PRIMARY KEY,
 expires_at timestamptz NOT NULL
);
GRANT ALL ON public.license_proof_nonces TO service_role;
ALTER TABLE public.license_proof_nonces ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.license_rate_allow(p_bucket text, p_limit integer) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
 INSERT INTO public.license_rate_limits(bucket) VALUES(p_bucket)
 ON CONFLICT(bucket) DO UPDATE SET attempts = CASE WHEN license_rate_limits.window_at < now() - interval '10 minutes' THEN 1 ELSE license_rate_limits.attempts + 1 END,
 window_at = CASE WHEN license_rate_limits.window_at < now() - interval '10 minutes' THEN now() ELSE license_rate_limits.window_at END RETURNING attempts INTO n;
 RETURN n <= p_limit;
END $$;
REVOKE ALL ON FUNCTION public.license_rate_allow(text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.license_rate_allow(text,integer) TO service_role;
CREATE FUNCTION public.license_bind(p_hash text, p_device text, p_key jsonb, p_app text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.app_licenses;
BEGIN
 SELECT * INTO l FROM public.app_licenses WHERE key_hash = p_hash FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','License key not found'); END IF;
 IF l.status <> 'active' THEN RETURN jsonb_build_object('error','License ' || l.status); END IF;
 IF NOT p_app = ANY(l.apps) THEN RETURN jsonb_build_object('error','License does not include this app'); END IF;
 IF l.expires_at IS NOT NULL AND l.expires_at <= now() THEN RETURN jsonb_build_object('error','License expired'); END IF;
 IF l.device_id IS NOT NULL AND l.device_id <> p_device THEN RETURN jsonb_build_object('error','Device not registered with this key. Please contact admin to register your new device or get a new key.'); END IF;
 UPDATE public.app_licenses SET device_id = p_device, device_key = p_key,
 activated_at = COALESCE(activated_at,now()),
 expires_at = CASE WHEN activated_at IS NULL AND duration_days IS NOT NULL THEN now() + duration_days * interval '1 day' ELSE expires_at END,
 last_seen_at = now() WHERE id = l.id RETURNING * INTO l;
 RETURN jsonb_build_object('id',l.id,'expiresAt',l.expires_at,'deviceId',l.device_id);
END $$;
REVOKE ALL ON FUNCTION public.license_bind(text,text,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.license_bind(text,text,jsonb,text) TO service_role;
CREATE FUNCTION public.license_consume_nonce(p_nonce text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 DELETE FROM public.license_proof_nonces WHERE expires_at < now();
 INSERT INTO public.license_proof_nonces(nonce,expires_at) VALUES(p_nonce,now() + interval '2 minutes') ON CONFLICT DO NOTHING;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.license_consume_nonce(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.license_consume_nonce(text) TO service_role;