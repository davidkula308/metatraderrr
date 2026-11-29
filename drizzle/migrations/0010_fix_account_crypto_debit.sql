CREATE OR REPLACE FUNCTION public.tenant_bind_transfer()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE tenant uuid;
BEGIN
 SELECT tenant_id INTO tenant FROM public.tenant_bindings WHERE account_id=NEW.account_id;
 IF tenant IS NOT NULL THEN
  IF NEW.tenant_id IS NOT NULL AND NEW.tenant_id<>tenant THEN RAISE EXCEPTION 'tenant_mismatch'; END IF;
  NEW.tenant_id:=tenant;
 END IF;
 RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION public.account_crypto_debit(p_account uuid, p_expected integer, p_state jsonb, p_logs jsonb, p_transfer jsonb)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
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
 INSERT INTO public.crypto_transfers(transfer_id,account_id,source_account,destination_address,wallet_id,debit_usd,credit_usdt,created_at,status,delivery_status,next_attempt_at)
 VALUES(p_transfer->>'transfer_id',p_account,p_transfer->>'source_account',p_transfer->>'destination_address',p_transfer->>'wallet_id',
 (p_transfer->>'debit_usd')::numeric,(p_transfer->>'credit_usdt')::numeric,coalesce((p_transfer->>'created_at')::timestamptz,now()),'debited','pending',now());
 INSERT INTO public.account_logs(account_id,kind,data)
 SELECT p_account,e->>'kind',e->'data' FROM jsonb_array_elements(p_logs) WITH ORDINALITY AS t(e,n) ORDER BY n;
 RETURN 'ok';
END; $$;

REVOKE ALL ON FUNCTION public.account_crypto_debit(uuid,integer,jsonb,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_crypto_debit(uuid,integer,jsonb,jsonb,jsonb) TO service_role;