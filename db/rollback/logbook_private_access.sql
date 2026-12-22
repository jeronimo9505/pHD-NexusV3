-- Restores the policies from before logbook_private_access.sql.
-- The private logbook setting stops being enforced again.
BEGIN;

ALTER POLICY logbook_entries_select ON public.logbook_entries TO public USING (
    EXISTS (SELECT 1 FROM public.group_members gm
        WHERE gm.group_id = logbook_entries.group_id AND gm.user_id = auth.uid() AND gm.status = 'active')
);
ALTER POLICY "Group members can view documents" ON public.logbook_documents TO public USING (
    EXISTS (SELECT 1 FROM public.group_members
        WHERE group_members.group_id = logbook_documents.group_id AND group_members.user_id = auth.uid())
);
ALTER POLICY "Group members can update documents" ON public.logbook_documents TO public USING (
    EXISTS (SELECT 1 FROM public.group_members
        WHERE group_members.group_id = logbook_documents.group_id AND group_members.user_id = auth.uid())
);
ALTER POLICY "Group members can delete documents" ON public.logbook_documents TO public USING (
    EXISTS (SELECT 1 FROM public.group_members
        WHERE group_members.group_id = logbook_documents.group_id AND group_members.user_id = auth.uid())
);
ALTER POLICY "Group members can insert documents" ON public.logbook_documents TO public WITH CHECK (
    EXISTS (SELECT 1 FROM public.group_members
        WHERE group_members.group_id = logbook_documents.group_id AND group_members.user_id = auth.uid())
);

COMMIT;
