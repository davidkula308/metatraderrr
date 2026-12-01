CREATE OR REPLACE FUNCTION public.accounts_due_for_tick() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT t.id FROM public.trading_accounts t JOIN public.app_licenses l ON l.id=t.id
 WHERE l.status='active' AND (l.expires_at IS NULL OR l.expires_at>now())
  AND (l.device_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.license_extra_devices e WHERE e.account_id=l.id))
  AND (jsonb_array_length(CASE WHEN jsonb_typeof(t.state->'positions')='array' THEN t.state->'positions' ELSE '[]'::jsonb END)>0
   OR coalesce(t.state->'engine'->>'status','idle') IN ('scheduled','running','stopping'))
 ORDER BY t.updated_at
$$;
REVOKE ALL ON FUNCTION public.accounts_due_for_tick() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.accounts_due_for_tick() TO service_role;