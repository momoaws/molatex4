-- Presence: a member tells the others where they are. Nothing is stored; the server sets who is speaking.
CREATE OR REPLACE FUNCTION public.announce_presence(p_project uuid, p_state jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_name text;
BEGIN
  IF v_user IS NULL OR NOT (
    p_project IN (SELECT public.owned_project_ids())
    OR p_project IN (SELECT public.shared_project_ids())
  ) THEN
    RAISE EXCEPTION 'Not a member of this project';
  END IF;
  IF p_state IS NULL OR jsonb_typeof(p_state) <> 'object' OR pg_column_size(p_state) > 2000 THEN
    RAISE EXCEPTION 'Invalid presence state';
  END IF;
  SELECT display_name INTO v_name FROM public.profiles WHERE id = v_user;
  PERFORM realtime.send(
    jsonb_build_object(
      'user_id', v_user,
      'name', coalesce(nullif(btrim(v_name), ''), split_part(auth.jwt() ->> 'email', '@', 1), 'Gast'),
      'state', p_state
    ),
    'presence',
    'project:' || p_project::text,
    true
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.announce_presence(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.announce_presence(uuid, jsonb) TO authenticated, service_role;

-- Comments -------------------------------------------------------------------------------------
CREATE TABLE public.project_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES public.project_comments(id) ON DELETE CASCADE,
  author_id uuid NOT NULL DEFAULT auth.uid(),
  author_name text NOT NULL DEFAULT '',
  file text NOT NULL DEFAULT '',
  line integer NOT NULL DEFAULT 1,
  quote text NOT NULL DEFAULT '',
  body text NOT NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_comments_body_length CHECK (char_length(body) BETWEEN 1 AND 4000),
  CONSTRAINT project_comments_anchor CHECK (line >= 1 AND char_length(quote) <= 300 AND char_length(file) <= 300)
);

CREATE INDEX project_comments_project_idx ON public.project_comments (project_id, created_at);
CREATE INDEX project_comments_parent_idx ON public.project_comments (parent_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_comments TO authenticated;
GRANT ALL ON public.project_comments TO service_role;

ALTER TABLE public.project_comments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Project members read comments" ON public.project_comments
  FOR SELECT TO authenticated
  USING (
    project_id IN (select public.owned_project_ids())
    OR project_id IN (select public.shared_project_ids())
  );
CREATE POLICY "Project members write comments" ON public.project_comments
  FOR INSERT TO authenticated
  WITH CHECK (
    author_id = (select auth.uid())
    AND (
      project_id IN (select public.owned_project_ids())
      OR project_id IN (select public.shared_project_ids())
    )
  );
CREATE POLICY "Project members resolve comments" ON public.project_comments
  FOR UPDATE TO authenticated
  USING (
    project_id IN (select public.owned_project_ids())
    OR project_id IN (select public.shared_project_ids())
  )
  WITH CHECK (
    project_id IN (select public.owned_project_ids())
    OR project_id IN (select public.shared_project_ids())
  );
CREATE POLICY "Authors and owners delete comments" ON public.project_comments
  FOR DELETE TO authenticated
  USING (
    project_id IN (select public.owned_project_ids())
    OR (
      author_id = (select auth.uid())
      AND project_id IN (select public.shared_project_ids())
    )
  );

-- The author's name comes from their own profile, never from the browser.
CREATE OR REPLACE FUNCTION public.collab_author_name()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_name text;
BEGIN
  SELECT display_name INTO v_name FROM public.profiles WHERE id = auth.uid();
  NEW.author_name := coalesce(
    nullif(btrim(v_name), ''),
    split_part(auth.jwt() ->> 'email', '@', 1),
    'Unbekannt'
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.project_comments_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.parent_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.project_comments p
      WHERE p.id = NEW.parent_id AND p.project_id = NEW.project_id AND p.parent_id IS NULL
    ) THEN
      RAISE EXCEPTION 'A reply must answer a comment of the same project';
    END IF;
    RETURN NEW;
  END IF;
  -- After writing, only "resolved" may change.
  IF NEW.project_id IS DISTINCT FROM OLD.project_id
     OR NEW.parent_id IS DISTINCT FROM OLD.parent_id
     OR NEW.author_id IS DISTINCT FROM OLD.author_id
     OR NEW.author_name IS DISTINCT FROM OLD.author_name
     OR NEW.file IS DISTINCT FROM OLD.file
     OR NEW.line IS DISTINCT FROM OLD.line
     OR NEW.quote IS DISTINCT FROM OLD.quote
     OR NEW.body IS DISTINCT FROM OLD.body
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Only the resolved state of a comment can be changed';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER project_comments_author
  BEFORE INSERT ON public.project_comments
  FOR EACH ROW EXECUTE FUNCTION public.collab_author_name();
CREATE TRIGGER project_comments_guard
  BEFORE INSERT OR UPDATE ON public.project_comments
  FOR EACH ROW EXECUTE FUNCTION public.project_comments_guard();

-- Doorbell: tell everyone who has the project open that the comments changed (no content is sent).
CREATE OR REPLACE FUNCTION public.project_comments_ring()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM realtime.send(
    '{}'::jsonb,
    'comment',
    'project:' || coalesce(NEW.project_id, OLD.project_id)::text,
    true
  );
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.project_comments_ring() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER project_comments_ring
  AFTER INSERT OR UPDATE OR DELETE ON public.project_comments
  FOR EACH ROW EXECUTE FUNCTION public.project_comments_ring();

-- Versions -------------------------------------------------------------------------------------
CREATE TABLE public.project_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT '',
  files jsonb NOT NULL,
  label text NOT NULL DEFAULT '',
  created_by uuid NOT NULL DEFAULT auth.uid(),
  author_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_versions_label_length CHECK (char_length(label) <= 80 AND char_length(title) <= 300),
  CONSTRAINT project_versions_files_object CHECK (jsonb_typeof(files) = 'object')
);

CREATE INDEX project_versions_project_idx ON public.project_versions (project_id, created_at DESC);

GRANT SELECT, INSERT ON public.project_versions TO authenticated;
GRANT ALL ON public.project_versions TO service_role;

ALTER TABLE public.project_versions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Project members read versions" ON public.project_versions
  FOR SELECT TO authenticated
  USING (
    project_id IN (select public.owned_project_ids())
    OR project_id IN (select public.shared_project_ids())
  );
CREATE POLICY "Project members save versions" ON public.project_versions
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = (select auth.uid())
    AND (
      project_id IN (select public.owned_project_ids())
      OR project_id IN (select public.shared_project_ids())
    )
  );

-- Automatic (unnamed) versions: at most one per project every 10 minutes.
CREATE OR REPLACE FUNCTION public.project_versions_pace()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.label = '' AND EXISTS (
    SELECT 1 FROM public.project_versions v
    WHERE v.project_id = NEW.project_id
      AND v.label = ''
      AND v.created_at > now() - interval '10 minutes'
  ) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;

-- Keep the newest 50 automatic versions per project; named versions stay.
CREATE OR REPLACE FUNCTION public.project_versions_trim()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.label = '' THEN
    DELETE FROM public.project_versions v
    WHERE v.project_id = NEW.project_id
      AND v.label = ''
      AND v.id NOT IN (
        SELECT k.id FROM public.project_versions k
        WHERE k.project_id = NEW.project_id AND k.label = ''
        ORDER BY k.created_at DESC, k.id
        LIMIT 50
      );
  END IF;
  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.project_versions_trim() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER project_versions_author
  BEFORE INSERT ON public.project_versions
  FOR EACH ROW EXECUTE FUNCTION public.collab_author_name();
CREATE TRIGGER project_versions_pace
  BEFORE INSERT ON public.project_versions
  FOR EACH ROW EXECUTE FUNCTION public.project_versions_pace();
CREATE TRIGGER project_versions_trim
  AFTER INSERT ON public.project_versions
  FOR EACH ROW EXECUTE FUNCTION public.project_versions_trim();