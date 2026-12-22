-- Step 1 of 2. Compatible with the currently deployed application.
-- Stops visitors who are not signed in from reading group keys and user emails,
-- and adds the directory function that the application needs before step 2.
-- No rows are changed.
BEGIN;

DROP POLICY IF EXISTS "Public Read Access" ON public.groups;
ALTER POLICY "Profiles are viewable by everyone" ON public.profiles TO authenticated;
REVOKE ALL ON TABLE public.groups, public.profiles FROM anon;

-- Group discovery without settings, keys or emails.
CREATE FUNCTION public.list_group_directory()
RETURNS TABLE (id uuid, name text, description text, code text, created_by uuid, owner_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT g.id, g.name, g.description, g.code, g.created_by, NULLIF(p.full_name, '')
    FROM public.groups g LEFT JOIN public.profiles p ON p.id = g.created_by
    WHERE (SELECT auth.uid()) IS NOT NULL
    ORDER BY g.created_at DESC;
$$;
REVOKE ALL ON FUNCTION public.list_group_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_group_directory() TO authenticated;

COMMIT;
