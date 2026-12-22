-- Enforces groups.logbook_is_private ("Only the group creator will be able to
-- see the Logbook entries"), which until now was stored but never applied.
-- Private logbook: the group creator, plus authors for their own rows.
-- Shared logbook: every active member, as before. No rows are changed.
BEGIN;

ALTER POLICY logbook_entries_select ON public.logbook_entries TO authenticated USING (
    EXISTS (SELECT 1 FROM public.group_members gm
        WHERE gm.group_id = logbook_entries.group_id AND gm.user_id = (SELECT auth.uid()) AND gm.status = 'active')
    AND (user_id = (SELECT auth.uid()) OR EXISTS (SELECT 1 FROM public.groups g
        WHERE g.id = logbook_entries.group_id
          AND (g.logbook_is_private IS NOT TRUE OR g.created_by = (SELECT auth.uid()))))
);

ALTER POLICY "Group members can view documents" ON public.logbook_documents TO authenticated USING (
    EXISTS (SELECT 1 FROM public.group_members gm
        WHERE gm.group_id = logbook_documents.group_id AND gm.user_id = (SELECT auth.uid()) AND gm.status = 'active')
    AND (user_id = (SELECT auth.uid()) OR EXISTS (SELECT 1 FROM public.groups g
        WHERE g.id = logbook_documents.group_id
          AND (g.logbook_is_private IS NOT TRUE OR g.created_by = (SELECT auth.uid()))))
);

-- Pages are only changed by people who can read them.
ALTER POLICY "Group members can update documents" ON public.logbook_documents TO authenticated USING (
    EXISTS (SELECT 1 FROM public.group_members gm
        WHERE gm.group_id = logbook_documents.group_id AND gm.user_id = (SELECT auth.uid()) AND gm.status = 'active')
    AND (user_id = (SELECT auth.uid()) OR EXISTS (SELECT 1 FROM public.groups g
        WHERE g.id = logbook_documents.group_id
          AND (g.logbook_is_private IS NOT TRUE OR g.created_by = (SELECT auth.uid()))))
);
ALTER POLICY "Group members can delete documents" ON public.logbook_documents TO authenticated USING (
    EXISTS (SELECT 1 FROM public.group_members gm
        WHERE gm.group_id = logbook_documents.group_id AND gm.user_id = (SELECT auth.uid()) AND gm.status = 'active')
    AND (user_id = (SELECT auth.uid()) OR EXISTS (SELECT 1 FROM public.groups g
        WHERE g.id = logbook_documents.group_id
          AND (g.logbook_is_private IS NOT TRUE OR g.created_by = (SELECT auth.uid()))))
);
ALTER POLICY "Group members can insert documents" ON public.logbook_documents TO authenticated WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.group_members gm
        WHERE gm.group_id = logbook_documents.group_id AND gm.user_id = (SELECT auth.uid()) AND gm.status = 'active')
);

COMMIT;
