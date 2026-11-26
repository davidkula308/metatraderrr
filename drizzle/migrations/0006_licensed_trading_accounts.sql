CREATE TABLE public.trading_accounts (
 id uuid PRIMARY KEY,
 license_id uuid UNIQUE REFERENCES public.app_licenses(id),
 state jsonb NOT NULL,
 version integer NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.trading_accounts TO service_role;
ALTER TABLE public.trading_accounts ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.account_logs (
 id bigserial PRIMARY KEY,
 account_id uuid NOT NULL REFERENCES public.trading_accounts(id),
 kind text NOT NULL,
 data jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.account_logs TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.account_logs_id_seq TO service_role;
ALTER TABLE public.account_logs ENABLE ROW LEVEL SECURITY;
CREATE INDEX account_logs_account_id_idx ON public.account_logs(account_id,id);
ALTER TABLE public.crypto_transfers ADD COLUMN account_id uuid NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001';
CREATE INDEX crypto_transfers_account_idx ON public.crypto_transfers(account_id,transfer_id);
COMMENT ON TABLE public.terminal IS 'Existing owner account only; licensed customers use trading_accounts.';
COMMENT ON TABLE public.terminal_log IS 'Existing owner history only; licensed customers use account_logs.';
CREATE FUNCTION public.account_terminal_commit(p_account uuid,p_expected integer,p_state jsonb,p_logs jsonb,p_reset boolean)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v integer;
BEGIN
 IF p_account = '00000000-0000-4000-8000-000000000001' THEN
  RETURN public.terminal_commit(p_expected,p_state,p_logs,p_reset);
 END IF;
 IF p_expected = 0 THEN
  INSERT INTO public.trading_accounts(id,license_id,state,version)
  SELECT p_account,p_account,p_state,1 FROM public.app_licenses WHERE id=p_account
  ON CONFLICT(id) DO NOTHING;
  IF NOT FOUND THEN RETURN -1; END IF;
  v:=1;
 ELSE
  UPDATE public.trading_accounts SET state=p_state,version=version+1,updated_at=now()
  WHERE id=p_account AND version=p_expected RETURNING version INTO v;
  IF v IS NULL THEN RETURN -1; END IF;
 END IF;
 IF p_reset THEN DELETE FROM public.account_logs WHERE account_id=p_account; END IF;
 INSERT INTO public.account_logs(account_id,kind,data)
 SELECT p_account,e->>'kind',e->'data' FROM jsonb_array_elements(p_logs) WITH ORDINALITY AS t(e,n) ORDER BY n;
 RETURN v;
END; $$;
REVOKE ALL ON FUNCTION public.account_terminal_commit(uuid,integer,jsonb,jsonb,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.account_terminal_commit(uuid,integer,jsonb,jsonb,boolean) TO service_role;
CREATE FUNCTION public.account_clear_history(p_account uuid,p_from bigint,p_balance boolean DEFAULT false)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer;
BEGIN
 IF p_account = '00000000-0000-4000-8000-000000000001' THEN
  IF p_balance THEN RETURN public.terminal_clear_balance_records(); END IF;
  RETURN public.terminal_clear_history(p_from);
 END IF;
 PERFORM 1 FROM public.trading_accounts WHERE id=p_account FOR UPDATE;
 DELETE FROM public.account_logs WHERE account_id=p_account AND
 ((p_balance AND kind='deal' AND data->>'type'='balance') OR
 (NOT p_balance AND ((kind='history' AND (data->>'closeTime')::bigint>=p_from)
 OR (kind='order' AND (data->>'time')::bigint>=p_from)
 OR (kind='deal' AND coalesce(data->>'type','')<>'balance' AND (data->>'time')::bigint>=p_from))));
 GET DIAGNOSTICS n=ROW_COUNT;
 UPDATE public.trading_accounts SET state=jsonb_set(state,'{epoch}',to_jsonb(coalesce((state->>'epoch')::int,0)+1)),version=version+1,updated_at=now() WHERE id=p_account;
 RETURN n;
END; $$;
REVOKE ALL ON FUNCTION public.account_clear_history(uuid,bigint,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.account_clear_history(uuid,bigint,boolean) TO service_role;
CREATE FUNCTION public.account_crypto_debit(p_account uuid,p_expected integer,p_state jsonb,p_logs jsonb,p_transfer jsonb)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE existing uuid; v integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p_transfer->>'transfer_id',0));
 SELECT account_id INTO existing FROM public.crypto_transfers WHERE transfer_id=p_transfer->>'transfer_id';
 IF FOUND THEN
  IF existing<>p_account THEN RETURN 'foreign_request'; END IF;
  RETURN 'exists';
 END IF;
 IF p_account='00000000-0000-4000-8000-000000000001' THEN
  RETURN public.crypto_transfer_debit(p_expected,p_state,p_logs,p_transfer);
 END IF;
 UPDATE public.trading_accounts SET state=p_state,version=version+1,updated_at=now()
 WHERE id=p_account AND version=p_expected RETURNING version INTO v;
 IF v IS NULL THEN RETURN 'conflict'; END IF;
 INSERT INTO public.crypto_transfers(transfer_id,account_id,source_account,destination_address,wallet_id,debit_usd,credit_usdt,created_at)
 VALUES(p_transfer->>'transfer_id',p_account,p_transfer->>'source_account',p_transfer->>'destination_address',p_transfer->>'wallet_id',
 (p_transfer->>'debit_usd')::numeric,(p_transfer->>'credit_usdt')::numeric,(p_transfer->>'created_at')::timestamptz);
 INSERT INTO public.account_logs(account_id,kind,data)
 SELECT p_account,e->>'kind',e->'data' FROM jsonb_array_elements(p_logs) WITH ORDINALITY AS t(e,n) ORDER BY n;
 RETURN 'ok';
END; $$;
REVOKE ALL ON FUNCTION public.account_crypto_debit(uuid,integer,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.account_crypto_debit(uuid,integer,jsonb,jsonb,jsonb) TO service_role;