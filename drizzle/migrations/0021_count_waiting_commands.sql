ALTER TABLE public.account_command_leases ADD COLUMN holders integer NOT NULL DEFAULT 0;

DROP FUNCTION public.account_command_begin(uuid, integer);
CREATE FUNCTION public.account_command_begin(p_account uuid, p_hold_ms integer, p_first boolean DEFAULT false)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE r jsonb;
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('terminal:' || p_account::text, 0));
 INSERT INTO public.account_command_leases AS l (account_id, held_until, holders)
 VALUES (p_account, clock_timestamp() + (least(greatest(p_hold_ms, 100), 10000) * interval '1 millisecond'), 1)
 ON CONFLICT (account_id) DO UPDATE SET
  holders = greatest(1, CASE WHEN l.held_until <= clock_timestamp() THEN 0 ELSE l.holders END + CASE WHEN p_first THEN 1 ELSE 0 END),
  held_until = EXCLUDED.held_until;
 IF p_account = '00000000-0000-4000-8000-000000000001' THEN
  SELECT jsonb_build_object('state', state, 'version', version) INTO r FROM public.terminal WHERE id = 1;
 ELSE
  SELECT jsonb_build_object('state', state, 'version', version) INTO r FROM public.trading_accounts WHERE id = p_account;
 END IF;
 RETURN r;
END; $function$;

CREATE OR REPLACE FUNCTION public.account_command_release(p_account uuid)
 RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $function$
 UPDATE public.account_command_leases SET holders = greatest(holders - 1, 0) WHERE account_id = p_account;
$function$;

CREATE OR REPLACE FUNCTION public.account_terminal_save(p_account uuid, p_expected integer, p_state jsonb, p_logs jsonb, p_reset boolean, p_command boolean)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE v integer;
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('terminal:' || p_account::text, 0));
 IF NOT p_command AND EXISTS (SELECT 1 FROM public.account_command_leases WHERE account_id = p_account AND holders > 0 AND held_until > clock_timestamp()) THEN
  RETURN -2;
 END IF;
 v := public.account_terminal_commit(p_account, p_expected, p_state, p_logs, p_reset);
 IF p_command AND v > 0 THEN
  UPDATE public.account_command_leases SET holders = greatest(holders - 1, 0) WHERE account_id = p_account;
 END IF;
 RETURN v;
END; $function$;

REVOKE ALL ON FUNCTION public.account_command_begin(uuid, integer, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_command_begin(uuid, integer, boolean) TO service_role;