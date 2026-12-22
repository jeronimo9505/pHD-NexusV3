-- Step 2 of 2. Apply ONLY after deploying the application version that uses
-- list_group_directory() for group discovery and for joining by code.
-- Limits group rows (including Gemini and Drive keys) to active members,
-- the group creator and system administrators. No rows are changed.
BEGIN;

ALTER POLICY "Groups are viewable by authenticated users" ON public.groups USING (
    created_by = (SELECT auth.uid())
    OR EXISTS (SELECT 1 FROM public.group_members gm
        WHERE gm.group_id = groups.id AND gm.user_id = (SELECT auth.uid()) AND gm.status = 'active')
    OR EXISTS (SELECT 1 FROM public.profiles p
        WHERE p.id = (SELECT auth.uid()) AND p.system_role = 'admin')
);

COMMIT;
