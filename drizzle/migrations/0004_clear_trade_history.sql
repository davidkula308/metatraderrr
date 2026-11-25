CREATE OR REPLACE FUNCTION public.terminal_clear_history(p_from bigint)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  PERFORM 1 FROM public.terminal WHERE id = 1 FOR UPDATE;
  DELETE FROM public.terminal_log
   WHERE (kind = 'history' AND (data->>'closeTime')::bigint >= p_from)
      OR (kind = 'order' AND (data->>'time')::bigint >= p_from)
      OR (kind = 'deal' AND coalesce(data->>'type','') <> 'balance' AND (data->>'time')::bigint >= p_from);
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE public.terminal
     SET state = jsonb_set(state, '{epoch}', to_jsonb(coalesce((state->>'epoch')::int, 0) + 1)),
         version = version + 1, updated_at = now()
   WHERE id = 1;
  RETURN n;
END; $$;
REVOKE EXECUTE ON FUNCTION public.terminal_clear_history(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.terminal_clear_history(bigint) TO service_role;