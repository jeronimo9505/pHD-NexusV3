-- Restores the policies and functions that db/changes/roles_permissions.sql replaced.
BEGIN;

DROP TRIGGER guard_group_member ON public.group_members;
DROP TRIGGER guard_group_ownership ON public.groups;
DROP FUNCTION public.guard_group_member();
DROP FUNCTION public.guard_group_ownership();

DROP POLICY active_members_only ON public.activity_log;
DROP POLICY active_members_only ON public.announcements;
DROP POLICY active_members_only ON public.calendar_events;
DROP POLICY active_members_only ON public.characterization_recovery;
DROP POLICY active_members_only ON public.group_notes;
DROP POLICY active_members_only ON public.knowledge_items;
DROP POLICY active_members_only ON public.logbook_documents;
DROP POLICY active_members_only ON public.logbook_entries;
DROP POLICY active_members_only ON public.logbooks;
DROP POLICY active_members_only ON public.pipeline_templates;
DROP POLICY active_members_only ON public.raman_measurements;
DROP POLICY active_members_only ON public.reports;
DROP POLICY active_members_only ON public.sample_fields_config;
DROP POLICY active_members_only ON public.sample_nomenclatures;
DROP POLICY active_members_only ON public.tasks;
DROP POLICY active_members_only ON public.announcement_comments;
DROP POLICY active_members_only ON public.drive_report_comments;
DROP POLICY active_members_only ON public.drive_report_task_links;
DROP POLICY active_members_only ON public.drive_report_views;
DROP POLICY active_members_only ON public.knowledge_comments;
DROP POLICY active_members_only ON public.report_sections;
DROP POLICY active_members_only ON public.report_views;
DROP POLICY active_members_only ON public.sample_audit_log;
DROP POLICY active_members_only ON public.sample_comments;
DROP POLICY active_members_only ON public.task_assignees;
DROP POLICY active_members_only ON public.task_comments;

DROP POLICY "Anyone in group can view announcements" ON public.announcements;
CREATE POLICY "Anyone in group can view announcements" ON public.announcements AS PERMISSIVE FOR SELECT TO public USING (true);
DROP POLICY "Admins can insert announcements" ON public.announcements;
CREATE POLICY "Admins can insert announcements" ON public.announcements AS PERMISSIVE FOR INSERT TO public WITH CHECK (true);
DROP POLICY "Anyone can view announcement comments" ON public.announcement_comments;
CREATE POLICY "Anyone can view announcement comments" ON public.announcement_comments AS PERMISSIVE FOR SELECT TO public USING (true);
DROP POLICY "Logged in users can insert announcement comments" ON public.announcement_comments;
CREATE POLICY "Logged in users can insert announcement comments" ON public.announcement_comments AS PERMISSIVE FOR INSERT TO public WITH CHECK (true);
DROP POLICY "Users can view all views" ON public.drive_report_views;
CREATE POLICY "Users can view all views" ON public.drive_report_views AS PERMISSIVE FOR SELECT TO public USING (true);
DROP POLICY "Allow update access to creators or admins" ON public.pipeline_templates;
CREATE POLICY "Allow update access to creators or admins" ON public.pipeline_templates AS PERMISSIVE FOR UPDATE TO public USING (((auth.uid() = created_by) OR (EXISTS ( SELECT 1 FROM group_members WHERE ((group_members.group_id = pipeline_templates.group_id) AND (group_members.user_id = auth.uid()) AND (group_members.role = ANY (ARRAY['admin'::text, 'owner'::text])))))));
DROP POLICY "Allow delete access to creators or admins" ON public.pipeline_templates;
CREATE POLICY "Allow delete access to creators or admins" ON public.pipeline_templates AS PERMISSIVE FOR DELETE TO public USING (((auth.uid() = created_by) OR (EXISTS ( SELECT 1 FROM group_members WHERE ((group_members.group_id = pipeline_templates.group_id) AND (group_members.user_id = auth.uid()) AND (group_members.role = ANY (ARRAY['admin'::text, 'owner'::text])))))));
DROP POLICY "Authors and Supervisors can update reports" ON public.reports;
CREATE POLICY "Authors and Supervisors can update reports" ON public.reports AS PERMISSIVE FOR UPDATE TO public USING (((auth.uid() = author_id) OR (auth.uid() = reviewed_by)));
DROP POLICY "Groups are viewable by authenticated users" ON public.groups;
CREATE POLICY "Groups are viewable by authenticated users" ON public.groups AS PERMISSIVE FOR SELECT TO authenticated USING (((created_by = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1 FROM group_members gm WHERE ((gm.group_id = groups.id) AND (gm.user_id = ( SELECT auth.uid() AS uid)) AND (gm.status = 'active'::text)))) OR (EXISTS ( SELECT 1 FROM profiles p WHERE ((p.id = ( SELECT auth.uid() AS uid)) AND (p.system_role = 'admin'::text))))));
DROP POLICY "Authenticated users can create groups" ON public.groups;
CREATE POLICY "Authenticated users can create groups" ON public.groups AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((auth.uid() = created_by));
DROP POLICY "Owners can update their groups" ON public.groups;
CREATE POLICY "Owners can update their groups" ON public.groups AS PERMISSIVE FOR UPDATE TO public USING ((auth.uid() = created_by));
DROP POLICY "Admins and owners can delete groups" ON public.groups;
CREATE POLICY "Admins and owners can delete groups" ON public.groups AS PERMISSIVE FOR DELETE TO authenticated USING (((auth.uid() = created_by) OR (EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND (profiles.system_role = 'admin'::text))))));
DROP POLICY "Group members are viewable by authenticated users" ON public.group_members;
CREATE POLICY "Group members are viewable by authenticated users" ON public.group_members AS PERMISSIVE FOR SELECT TO authenticated USING (true);
DROP POLICY "Admins can insert group members" ON public.group_members;
CREATE POLICY "Admins can insert group members" ON public.group_members AS PERMISSIVE FOR INSERT TO public WITH CHECK ((EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND (profiles.system_role = 'admin'::text)))));
DROP POLICY "Group managers can update member status" ON public.group_members;
CREATE POLICY "Group managers can update member status" ON public.group_members AS PERMISSIVE FOR UPDATE TO public USING (((EXISTS ( SELECT 1 FROM group_members gm WHERE ((gm.group_id = group_members.group_id) AND (gm.user_id = auth.uid()) AND (gm.role = ANY (ARRAY['supervisor'::text, 'labmanager'::text, 'owner'::text])) AND (gm.status = 'active'::text)))) OR (EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND (profiles.system_role = 'admin'::text))))));
DROP POLICY "Group managers can delete pending members" ON public.group_members;
CREATE POLICY "Group managers can delete pending members" ON public.group_members AS PERMISSIVE FOR DELETE TO public USING (((EXISTS ( SELECT 1 FROM group_members gm WHERE ((gm.group_id = group_members.group_id) AND (gm.user_id = auth.uid()) AND (gm.role = ANY (ARRAY['supervisor'::text, 'labmanager'::text, 'owner'::text])) AND (gm.status = 'active'::text)))) OR (EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND (profiles.system_role = 'admin'::text))))));
DROP POLICY "Admins can update any profile" ON public.profiles;
CREATE POLICY "Admins can update any profile" ON public.profiles AS PERMISSIVE FOR UPDATE TO public USING ((EXISTS ( SELECT 1 FROM profiles p WHERE ((p.id = auth.uid()) AND (p.system_role = 'admin'::text))))) WITH CHECK ((EXISTS ( SELECT 1 FROM profiles p WHERE ((p.id = auth.uid()) AND (p.system_role = 'admin'::text)))));
DROP POLICY "web_active_members_only" ON public.samples;
CREATE POLICY web_active_members_only ON public.samples AS RESTRICTIVE FOR ALL TO authenticated USING ((EXISTS ( SELECT 1 FROM group_members gm WHERE ((gm.group_id = samples.group_id) AND (gm.user_id = ( SELECT auth.uid() AS uid)) AND (gm.status = 'active'::text)))));
DROP POLICY "web_active_members_only" ON public.drive_reports;
CREATE POLICY web_active_members_only ON public.drive_reports AS RESTRICTIVE FOR ALL TO authenticated USING ((EXISTS ( SELECT 1 FROM group_members gm WHERE ((gm.group_id = drive_reports.group_id) AND (gm.user_id = ( SELECT auth.uid() AS uid)) AND (gm.status = 'active'::text)))));
DROP POLICY "web_active_members_only" ON public.raman_workspaces;
CREATE POLICY web_active_members_only ON public.raman_workspaces AS RESTRICTIVE FOR ALL TO authenticated USING ((EXISTS ( SELECT 1 FROM group_members gm WHERE ((gm.group_id = raman_workspaces.group_id) AND (gm.user_id = ( SELECT auth.uid() AS uid)) AND (gm.status = 'active'::text)))));
CREATE POLICY "Users can create notes in their groups" ON public.group_notes AS PERMISSIVE FOR INSERT TO public WITH CHECK ((EXISTS ( SELECT 1 FROM group_members WHERE ((group_members.group_id = group_members.group_id) AND (group_members.user_id = auth.uid())))));
CREATE POLICY "Users can view notes of their groups" ON public.group_notes AS PERMISSIVE FOR SELECT TO public USING ((EXISTS ( SELECT 1 FROM group_members WHERE ((group_members.group_id = group_notes.group_id) AND (group_members.user_id = auth.uid())))));
CREATE POLICY "Admins can update group members" ON public.group_members AS PERMISSIVE FOR UPDATE TO public USING ((EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND (profiles.system_role = 'admin'::text)))));
CREATE POLICY "Admins can delete group members" ON public.group_members AS PERMISSIVE FOR DELETE TO public USING ((EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND (profiles.system_role = 'admin'::text)))));

CREATE OR REPLACE FUNCTION public.guard_profile_privileges()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
    IF current_user IN ('anon', 'authenticated') AND
       (NEW.id IS DISTINCT FROM OLD.id OR NEW.system_role IS DISTINCT FROM OLD.system_role
        OR NEW.status IS DISTINCT FROM OLD.status OR NEW.email IS DISTINCT FROM OLD.email) THEN
        IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.system_role = 'admin') THEN
            RAISE EXCEPTION 'Only administrators can change protected profile fields' USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$function$;

DROP FUNCTION private.managed_group_ids();
DROP FUNCTION private.active_group_ids();
DROP FUNCTION private.is_system_admin();
DROP SCHEMA private;

COMMIT;
