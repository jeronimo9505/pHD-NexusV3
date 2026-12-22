-- Emergency reversal of step 2: any signed-in user can read group keys again.
BEGIN;
ALTER POLICY "Groups are viewable by authenticated users" ON public.groups USING (true);
COMMIT;
