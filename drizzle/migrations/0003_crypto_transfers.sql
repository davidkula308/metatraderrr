CREATE TABLE public.crypto_transfers (
  transfer_id text PRIMARY KEY,
  source_account text NOT NULL,
  destination_address text NOT NULL,
  wallet_id text NOT NULL,
  asset text NOT NULL DEFAULT 'USDT' CHECK (asset = 'USDT'),
  network text NOT NULL DEFAULT 'TRC20' CHECK (network = 'TRC20'),
  debit_usd numeric(18,2) NOT NULL CHECK (debit_usd > 0),
  credit_usdt numeric(18,2) NOT NULL CHECK (credit_usdt > 0),
  status text NOT NULL DEFAULT 'debited' CHECK (status IN ('debited','reversed')),
  delivery_status text NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending','delivered','failed_permanent')),
  delivery_attempts integer NOT NULL DEFAULT 0,
  last_error text,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz
);
GRANT ALL ON public.crypto_transfers TO service_role;
ALTER TABLE public.crypto_transfers ENABLE ROW LEVEL SECURITY;
CREATE INDEX crypto_transfers_pending ON public.crypto_transfers (next_attempt_at) WHERE delivery_status = 'pending';

CREATE OR REPLACE FUNCTION public.crypto_transfer_debit(p_expected integer, p_state jsonb, p_logs jsonb, p_transfer jsonb)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.crypto_transfers WHERE transfer_id = p_transfer->>'transfer_id') THEN
    RETURN 'exists';
  END IF;
  UPDATE public.terminal SET state = p_state, version = version + 1, updated_at = now()
    WHERE id = 1 AND version = p_expected RETURNING version INTO v;
  IF v IS NULL THEN RETURN 'conflict'; END IF;
  INSERT INTO public.crypto_transfers (transfer_id, source_account, destination_address, wallet_id, debit_usd, credit_usdt, created_at)
    VALUES (p_transfer->>'transfer_id', p_transfer->>'source_account', p_transfer->>'destination_address', p_transfer->>'wallet_id',
      (p_transfer->>'debit_usd')::numeric, (p_transfer->>'credit_usdt')::numeric, (p_transfer->>'created_at')::timestamptz);
  INSERT INTO public.terminal_log (kind, data)
    SELECT e->>'kind', e->'data' FROM jsonb_array_elements(p_logs) WITH ORDINALITY AS t(e, n) ORDER BY n;
  RETURN 'ok';
END; $$;
REVOKE EXECUTE ON FUNCTION public.crypto_transfer_debit(integer, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crypto_transfer_debit(integer, jsonb, jsonb, jsonb) TO service_role;