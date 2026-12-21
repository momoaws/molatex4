CREATE TABLE public.ai_usage (
  user_id uuid NOT NULL DEFAULT auth.uid(),
  day date NOT NULL DEFAULT (now() AT TIME ZONE 'Europe/Berlin')::date,
  requests integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

GRANT SELECT ON public.ai_usage TO authenticated;
GRANT ALL ON public.ai_usage TO service_role;

ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users read their own AI usage" ON public.ai_usage
  FOR SELECT TO authenticated USING (user_id = (select auth.uid()));

-- Counts one question for the signed-in person and returns how many are left today,
-- or -1 when today's allowance is used up (then nothing is counted).
CREATE OR REPLACE FUNCTION public.claim_ai_request()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_day date := (now() AT TIME ZONE 'Europe/Berlin')::date;
  v_limit constant integer := 40;
  v_used integer;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;
  INSERT INTO public.ai_usage (user_id, day, requests)
  VALUES (v_user, v_day, 1)
  ON CONFLICT (user_id, day) DO UPDATE
    SET requests = public.ai_usage.requests + 1
    WHERE public.ai_usage.requests < v_limit
  RETURNING requests INTO v_used;
  IF v_used IS NULL THEN
    RETURN -1;
  END IF;
  RETURN v_limit - v_used;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_ai_request() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_ai_request() TO authenticated, service_role;