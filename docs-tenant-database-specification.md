# MetaTrader Tenant Database Specification

**Status: implementation-ready, not applied.**

## Required ownership columns

```sql
ALTER TABLE public.terminal
  ADD COLUMN tenant_id uuid,
  ADD COLUMN license_id uuid,
  ADD COLUMN installation_id text,
  ADD COLUMN account_ref text;

ALTER TABLE public.terminal_log
  ADD COLUMN tenant_id uuid,
  ADD COLUMN epoch bigint;

ALTER TABLE public.crypto_transfers
  ADD COLUMN tenant_id uuid,
  ADD COLUMN license_id uuid,
  ADD COLUMN installation_id text;
```

## Terminal model

Replace singleton constraints with:

```sql
ALTER TABLE public.terminal DROP CONSTRAINT IF EXISTS terminal_id_check;
ALTER TABLE public.terminal ALTER COLUMN id DROP DEFAULT;
ALTER TABLE public.terminal DROP CONSTRAINT IF EXISTS terminal_pkey;
ALTER TABLE public.terminal ADD PRIMARY KEY (tenant_id);
```

Prefer `tenant_id` as the primary account key. Preserve `id` as a compatibility account reference if needed during migration.

## Privileged RPC requirements

Every RPC must receive `p_tenant_id` and use it in every update:

- `terminal_commit(p_tenant_id, p_expected, p_state, p_logs, p_reset)`
- `terminal_clear_history(p_tenant_id, p_from)`
- `terminal_clear_balance_records(p_tenant_id)`
- `crypto_transfer_debit(p_tenant_id, p_expected, p_state, p_logs, p_transfer)`

RPCs must reject missing tenant mappings and tenant mismatches.

## Replay RPC

```sql
CREATE TABLE public.relay_nonces (
  app_id text NOT NULL,
  tenant_id uuid NOT NULL,
  nonce text NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (app_id, tenant_id, nonce)
);

CREATE INDEX relay_nonces_expiry_idx ON public.relay_nonces(expires_at);

CREATE OR REPLACE FUNCTION public.consume_relay_nonce(
  p_app_id text,
  p_tenant_id uuid,
  p_nonce text,
  p_expires_at timestamptz
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  DELETE FROM public.relay_nonces WHERE expires_at <= now();
  INSERT INTO public.relay_nonces(app_id,tenant_id,nonce,expires_at)
  VALUES(p_app_id,p_tenant_id,p_nonce,p_expires_at)
  ON CONFLICT DO NOTHING;
  RETURN FOUND;
END; $$;

REVOKE ALL ON FUNCTION public.consume_relay_nonce(text,uuid,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.consume_relay_nonce(text,uuid,text,timestamptz) TO service_role;
```

## RLS

Terminal data is service-role-only. No authenticated browser policy should grant direct terminal access.

```sql
ALTER TABLE public.terminal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.terminal_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crypto_transfers ENABLE ROW LEVEL SECURITY;
```

No anonymous or authenticated policy should permit direct reads.

## Backfill

1. Copy existing singleton state to a confirmed legacy tenant only.
2. Copy terminal logs with that tenant ID.
3. Copy crypto transfer source-account ownership only if verified.
4. Quarantine records with unknown ownership.
5. Add `NOT NULL` only after reconciliation validation.

## Rollback

- Retain legacy `id` compatibility.
- Keep old RPC wrappers for one release cycle.
- Never delete terminal or history rows.
- Disable new tenant enforcement only in staging rollback.
