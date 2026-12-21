CREATE TABLE public.project_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  email text NOT NULL,
  invited_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_shares_email_format CHECK (
    email = lower(email) AND char_length(email) BETWEEN 3 AND 254 AND position('@' in email) > 1
  ),
  CONSTRAINT project_shares_unique UNIQUE (project_id, email)
);

CREATE INDEX project_shares_email_idx ON public.project_shares (email, project_id);

GRANT SELECT, INSERT, DELETE ON public.project_shares TO authenticated;
GRANT ALL ON public.project_shares TO service_role;

ALTER TABLE public.project_shares ENABLE ROW LEVEL SECURITY;

-- Projects shared with the signed-in user's confirmed email address.
CREATE OR REPLACE FUNCTION public.shared_project_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.project_id
  FROM public.project_shares s
  JOIN auth.users u ON lower(u.email) = s.email
  WHERE u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION public.owned_project_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.projects WHERE user_id = auth.uid();
$$;

REVOKE EXECUTE ON FUNCTION public.shared_project_ids() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.owned_project_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shared_project_ids() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.owned_project_ids() TO authenticated, service_role;

CREATE POLICY "Owners and invited people see invitations" ON public.project_shares
  FOR SELECT TO authenticated
  USING (
    project_id IN (select public.owned_project_ids())
    OR project_id IN (select public.shared_project_ids())
  );
CREATE POLICY "Owners invite people" ON public.project_shares
  FOR INSERT TO authenticated
  WITH CHECK (
    project_id IN (select public.owned_project_ids()) AND invited_by = (select auth.uid())
  );
CREATE POLICY "Owners remove people and invited people leave" ON public.project_shares
  FOR DELETE TO authenticated
  USING (
    project_id IN (select public.owned_project_ids())
    OR (
      project_id IN (select public.shared_project_ids())
      AND email = lower((select auth.jwt()) ->> 'email')
    )
  );

-- Invited people read and edit the project; only the owner creates or deletes it.
ALTER POLICY "Users read their own projects" ON public.projects
  USING (user_id = (select auth.uid()) OR id IN (select public.shared_project_ids()));
ALTER POLICY "Users update their own projects" ON public.projects
  USING (user_id = (select auth.uid()) OR id IN (select public.shared_project_ids()))
  WITH CHECK (user_id = (select auth.uid()) OR id IN (select public.shared_project_ids()));

CREATE OR REPLACE FUNCTION public.projects_keep_owner()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'The owner of a project cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER projects_keep_owner
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.projects_keep_owner();

-- Doorbell: tell everyone who has the project open that it was saved (no content is sent).
CREATE OR REPLACE FUNCTION public.projects_ring()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM realtime.send(
    jsonb_build_object('updated_at', NEW.updated_at),
    'saved',
    'project:' || NEW.id::text,
    true
  );
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.projects_ring() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER projects_ring
  AFTER UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.projects_ring();

CREATE POLICY "Project members hear project saves" ON realtime.messages
  FOR SELECT TO authenticated
  USING (
    CASE
      WHEN (select realtime.topic()) ~ '^project:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN EXISTS (
        SELECT 1 FROM public.projects p
        WHERE p.id = substring((select realtime.topic()) from 9)::uuid
      )
      ELSE false
    END
  );