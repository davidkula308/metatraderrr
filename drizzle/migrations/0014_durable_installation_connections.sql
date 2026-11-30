CREATE TABLE public.account_installation_connections (
 account_id uuid NOT NULL REFERENCES public.app_licenses(id) ON DELETE CASCADE,
 scope text NOT NULL CHECK (scope IN ('remote','broker-write','crypto-read')),
 proof_app text NOT NULL CHECK (proof_app IN ('remote','broker','binance')),
 device_id text NOT NULL CHECK (device_id ~ '^[a-f0-9]{64}$'),
 license_version integer NOT NULL,
 token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
 encrypted_token text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (account_id, scope, device_id, license_version),
 CHECK ((scope = 'remote' AND proof_app = 'remote') OR (scope = 'broker-write' AND proof_app = 'broker') OR (scope = 'crypto-read' AND proof_app = 'binance'))
);
GRANT ALL ON public.account_installation_connections TO service_role;
ALTER TABLE public.account_installation_connections ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.account_installation_connections IS 'Durable verified installation credentials; normal connect retries never rotate existing tokens. Legacy account_connections and pairing receipts remain supported.';