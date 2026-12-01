SET LOCAL statement_timeout='15min';
SET LOCAL lock_timeout='60s';
LOCK TABLE public.account_logs, public.terminal_log IN ACCESS EXCLUSIVE MODE;

CREATE TEMP TABLE keep_account_logs ON COMMIT DROP AS
 SELECT l.id,l.account_id,l.kind,l.data,l.created_at FROM public.trading_accounts t
 CROSS JOIN LATERAL (SELECT * FROM public.account_logs a WHERE a.account_id=t.id ORDER BY a.id DESC LIMIT 6000) l
 UNION
 SELECT a.id,a.account_id,a.kind,a.data,a.created_at FROM public.account_logs a WHERE a.kind='deal' AND a.data->>'type'='balance';
TRUNCATE public.account_logs;
INSERT INTO public.account_logs(id,account_id,kind,data,created_at) SELECT id,account_id,kind,data,created_at FROM keep_account_logs ORDER BY id;

CREATE TEMP TABLE keep_terminal_log ON COMMIT DROP AS
 SELECT id,kind,data,created_at FROM (SELECT * FROM public.terminal_log ORDER BY id DESC LIMIT 6000) recent
 UNION
 SELECT id,kind,data,created_at FROM public.terminal_log WHERE kind='deal' AND data->>'type'='balance';
TRUNCATE public.terminal_log;
INSERT INTO public.terminal_log(id,kind,data,created_at) SELECT id,kind,data,created_at FROM keep_terminal_log ORDER BY id;

CREATE INDEX IF NOT EXISTS account_logs_balance_idx ON public.account_logs(account_id,id) WHERE kind='deal' AND (data->>'type')='balance';

CREATE OR REPLACE FUNCTION public.account_terminal_commit(p_account uuid, p_expected integer, p_state jsonb, p_logs jsonb, p_reset boolean)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v integer; cutoff bigint;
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
 -- Bounded retention: keep the newest 6000 rows plus every deposit/withdrawal record.
 IF jsonb_array_length(p_logs)>0 AND v % 5 = 0 THEN
  SELECT id INTO cutoff FROM public.account_logs WHERE account_id=p_account ORDER BY id DESC OFFSET 6000 LIMIT 1;
  IF cutoff IS NOT NULL THEN
   DELETE FROM public.account_logs WHERE id IN (
    SELECT id FROM public.account_logs WHERE account_id=p_account AND id<=cutoff
     AND NOT (kind='deal' AND coalesce(data->>'type','')='balance') ORDER BY id LIMIT 5000);
  END IF;
 END IF;
 RETURN v;
END; $function$;

CREATE OR REPLACE FUNCTION public.terminal_commit(p_expected integer, p_state jsonb, p_logs jsonb, p_reset boolean)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v integer; cutoff bigint;
BEGIN
  IF p_expected = 0 THEN
    INSERT INTO public.terminal (id, state, version) VALUES (1, p_state, 1) ON CONFLICT (id) DO NOTHING;
    IF NOT FOUND THEN RETURN -1; END IF;
    v := 1;
  ELSE
    UPDATE public.terminal SET state = p_state, version = version + 1, updated_at = now()
      WHERE id = 1 AND version = p_expected RETURNING version INTO v;
    IF v IS NULL THEN RETURN -1; END IF;
  END IF;
  IF p_reset THEN DELETE FROM public.terminal_log; END IF;
  INSERT INTO public.terminal_log (kind, data)
    SELECT e->>'kind', e->'data' FROM jsonb_array_elements(p_logs) WITH ORDINALITY AS t(e, n) ORDER BY n;
  IF jsonb_array_length(p_logs)>0 AND v % 5 = 0 THEN
    SELECT id INTO cutoff FROM public.terminal_log ORDER BY id DESC OFFSET 6000 LIMIT 1;
    IF cutoff IS NOT NULL THEN
      DELETE FROM public.terminal_log WHERE id IN (
        SELECT id FROM public.terminal_log WHERE id<=cutoff
         AND NOT (kind='deal' AND coalesce(data->>'type','')='balance') ORDER BY id LIMIT 5000);
    END IF;
  END IF;
  RETURN v;
END; $function$;