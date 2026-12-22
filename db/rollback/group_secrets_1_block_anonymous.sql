-- Emergency reversal of step 1. Reverse step 2 first.
-- WARNING: makes group keys and user emails public again. Prefer a forward fix.
BEGIN;
DROP FUNCTION IF EXISTS public.list_group_directory();
GRANT ALL ON TABLE public.groups, public.profiles TO anon;
ALTER POLICY "Profiles are viewable by everyone" ON public.profiles TO PUBLIC;
CREATE POLICY "Public Read Access" ON public.groups FOR SELECT USING (true);
COMMIT;
