ALTER TABLE public.crypto_transfers ADD COLUMN channel text NOT NULL DEFAULT 'receipt' CHECK (channel IN ('receipt','link'));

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
  IF coalesce(p_transfer->>'channel','receipt')<>'receipt' THEN RAISE EXCEPTION 'customer_account_required'; END IF;
  RETURN public.crypto_transfer_debit(p_expected,p_state,p_logs,p_transfer);
 END IF;
 UPDATE public.trading_accounts SET state=p_state,version=version+1,updated_at=now()
 WHERE id=p_account AND version=p_expected RETURNING version INTO v;
 IF v IS NULL THEN RETURN 'conflict'; END IF;
 INSERT INTO public.crypto_transfers(transfer_id,account_id,source_account,destination_address,wallet_id,debit_usd,credit_usdt,created_at,status,delivery_status,next_attempt_at,channel)
 VALUES(p_transfer->>'transfer_id',p_account,p_transfer->>'source_account',p_transfer->>'destination_address',p_transfer->>'wallet_id',
 (p_transfer->>'debit_usd')::numeric,(p_transfer->>'credit_usdt')::numeric,coalesce((p_transfer->>'created_at')::timestamptz,now()),'debited','pending',now(),coalesce(p_transfer->>'channel','receipt'));
 INSERT INTO public.account_logs(account_id,kind,data)
 SELECT p_account,e->>'kind',e->'data' FROM jsonb_array_elements(p_logs) WITH ORDINALITY AS t(e,n) ORDER BY n;
 RETURN 'ok';
END; $$;

REVOKE ALL ON FUNCTION public.account_crypto_debit(uuid,integer,jsonb,jsonb,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_crypto_debit(uuid,integer,jsonb,jsonb,jsonb) TO service_role;