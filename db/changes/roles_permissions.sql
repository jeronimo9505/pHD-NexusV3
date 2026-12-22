-- One set of rules for group roles, applied by the database.
--   Member   active membership and a profile that is not 'inactive'.
--   Manager  supervisor, labmanager or owner, the group creator, or a system administrator.
-- Pending, removed and deactivated users lose access to group data. No rows are changed.
BEGIN;

-- ─── Helpers (outside the schema exposed by the API) ────────────────
CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE FUNCTION private.is_system_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (SELECT 1 FROM public.profiles p
        WHERE p.id = (SELECT auth.uid()) AND p.system_role = 'admin' AND p.status IS DISTINCT FROM 'inactive');
$$;

CREATE FUNCTION private.active_group_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT m.group_id FROM public.group_members m JOIN public.profiles p ON p.id = m.user_id
    WHERE m.user_id = (SELECT auth.uid()) AND m.status = 'active' AND p.status IS DISTINCT FROM 'inactive';
$$;

CREATE FUNCTION private.managed_group_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT m.group_id FROM public.group_members m JOIN public.profiles p ON p.id = m.user_id
    WHERE m.user_id = (SELECT auth.uid()) AND m.status = 'active' AND p.status IS DISTINCT FROM 'inactive'
      AND m.role IN ('supervisor', 'labmanager', 'owner')
    UNION
    SELECT g.id FROM public.groups g JOIN public.profiles p ON p.id = g.created_by
    WHERE g.created_by = (SELECT auth.uid()) AND p.status IS DISTINCT FROM 'inactive'
    UNION
    SELECT g.id FROM public.groups g WHERE private.is_system_admin();
$$;

REVOKE ALL ON FUNCTION private.is_system_admin(), private.active_group_ids(), private.managed_group_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_system_admin(), private.active_group_ids(), private.managed_group_ids() TO authenticated;

-- ─── Group data: active members only ────────────────────────────────
-- Restrictive policies are combined with the existing ones, they do not grant access.
DO $$
DECLARE t text; child text[];
BEGIN
    FOREACH t IN ARRAY ARRAY['activity_log', 'announcements', 'calendar_events', 'characterization_recovery', 'group_notes',
        'knowledge_items', 'logbook_documents', 'logbook_entries', 'logbooks', 'pipeline_templates', 'raman_measurements',
        'reports', 'sample_fields_config', 'sample_nomenclatures', 'tasks'] LOOP
        EXECUTE format('CREATE POLICY active_members_only ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
            USING (group_id IN (SELECT private.active_group_ids()))', t);
    END LOOP;
    FOREACH t IN ARRAY ARRAY['samples', 'drive_reports', 'raman_workspaces'] LOOP
        EXECUTE format('ALTER POLICY web_active_members_only ON public.%I
            USING (group_id IN (SELECT private.active_group_ids()))', t);
    END LOOP;
    -- Rows of a parent record follow the access to that record.
    FOREACH child SLICE 1 IN ARRAY ARRAY[
        ['announcement_comments', 'announcement_id', 'announcements'],
        ['drive_report_comments', 'report_id', 'drive_reports'],
        ['drive_report_task_links', 'drive_report_id', 'drive_reports'],
        ['drive_report_views', 'drive_report_id', 'drive_reports'],
        ['knowledge_comments', 'item_id', 'knowledge_items'],
        ['report_sections', 'report_id', 'reports'],
        ['report_views', 'report_id', 'reports'],
        ['sample_audit_log', 'sample_id', 'samples'],
        ['sample_comments', 'sample_id', 'samples'],
        ['task_assignees', 'task_id', 'tasks'],
        ['task_comments', 'task_id', 'tasks']] LOOP
        EXECUTE format('CREATE POLICY active_members_only ON public.%1$I AS RESTRICTIVE FOR ALL TO authenticated
            USING (EXISTS (SELECT 1 FROM public.%3$I parent WHERE parent.id = %1$I.%2$I))', child[1], child[2], child[3]);
    END LOOP;
END $$;

-- ─── Policies that were open or compared a column with itself ───────
ALTER POLICY "Anyone in group can view announcements" ON public.announcements TO authenticated;
ALTER POLICY "Admins can insert announcements" ON public.announcements TO authenticated
    WITH CHECK (author_id = (SELECT auth.uid()) AND group_id IN (SELECT private.managed_group_ids()));
ALTER POLICY "Anyone can view announcement comments" ON public.announcement_comments TO authenticated;
ALTER POLICY "Logged in users can insert announcement comments" ON public.announcement_comments TO authenticated
    WITH CHECK (user_id = (SELECT auth.uid()));
ALTER POLICY "Users can view all views" ON public.drive_report_views TO authenticated;
DROP POLICY "Users can create notes in their groups" ON public.group_notes;
DROP POLICY "Users can view notes of their groups" ON public.group_notes;

-- ─── Managers: the same roles everywhere ────────────────────────────
ALTER POLICY "Allow update access to creators or admins" ON public.pipeline_templates TO authenticated
    USING (created_by = (SELECT auth.uid()) OR group_id IN (SELECT private.managed_group_ids()));
ALTER POLICY "Allow delete access to creators or admins" ON public.pipeline_templates TO authenticated
    USING (created_by = (SELECT auth.uid()) OR group_id IN (SELECT private.managed_group_ids()));
ALTER POLICY "Authors and Supervisors can update reports" ON public.reports TO authenticated
    USING (author_id = (SELECT auth.uid()) OR group_id IN (SELECT private.managed_group_ids()));

-- ─── Groups ─────────────────────────────────────────────────────────
ALTER POLICY "Groups are viewable by authenticated users" ON public.groups USING (
    created_by = (SELECT auth.uid()) OR id IN (SELECT private.active_group_ids()) OR (SELECT private.is_system_admin()));
-- The app only offers this to system administrators.
ALTER POLICY "Authenticated users can create groups" ON public.groups
    WITH CHECK (created_by = (SELECT auth.uid()) AND (SELECT private.is_system_admin()));
ALTER POLICY "Owners can update their groups" ON public.groups TO authenticated
    USING (id IN (SELECT private.managed_group_ids()));
ALTER POLICY "Admins and owners can delete groups" ON public.groups
    USING (created_by = (SELECT auth.uid()) OR (SELECT private.is_system_admin()));

-- Managers can now save settings, but not take the group or open the creator's private logbook.
CREATE FUNCTION public.guard_group_ownership() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
    IF NEW.id IS DISTINCT FROM OLD.id
       OR (NEW.created_by IS DISTINCT FROM OLD.created_by AND NOT private.is_system_admin()) THEN
        RAISE EXCEPTION 'Only a system administrator can transfer a group' USING ERRCODE = '42501';
    END IF;
    IF NEW.logbook_is_private IS DISTINCT FROM OLD.logbook_is_private
       AND OLD.created_by IS DISTINCT FROM (SELECT auth.uid()) THEN
        RAISE EXCEPTION 'Only the group creator can change the logbook privacy' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER guard_group_ownership BEFORE UPDATE ON public.groups
    FOR EACH ROW EXECUTE FUNCTION public.guard_group_ownership();

-- ─── Memberships ────────────────────────────────────────────────────
ALTER POLICY "Group members are viewable by authenticated users" ON public.group_members USING (
    user_id = (SELECT auth.uid()) OR group_id IN (SELECT private.active_group_ids())
    OR group_id IN (SELECT private.managed_group_ids()));
-- Managers could not add members: only system administrators could.
ALTER POLICY "Admins can insert group members" ON public.group_members TO authenticated WITH CHECK (
    group_id IN (SELECT private.managed_group_ids())
    AND (role IN ('student', 'researcher', 'supervisor', 'labmanager')
         OR (role = 'owner' AND EXISTS (SELECT 1 FROM public.groups g
             WHERE g.id = group_members.group_id AND g.created_by = group_members.user_id))));
ALTER POLICY "Group managers can update member status" ON public.group_members TO authenticated
    USING (group_id IN (SELECT private.managed_group_ids()));
ALTER POLICY "Group managers can delete pending members" ON public.group_members TO authenticated
    USING (group_id IN (SELECT private.managed_group_ids()));
DROP POLICY "Admins can update group members" ON public.group_members;
DROP POLICY "Admins can delete group members" ON public.group_members;

CREATE FUNCTION public.guard_group_member() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE creator uuid;
BEGIN
    -- Cascades and server maintenance do not run as an API role.
    IF current_user NOT IN ('anon', 'authenticated') THEN RETURN COALESCE(NEW, OLD); END IF;
    SELECT g.created_by INTO creator FROM public.groups g WHERE g.id = OLD.group_id;
    IF (OLD.role = 'owner' OR OLD.user_id = creator) AND NOT private.is_system_admin()
       AND (TG_OP = 'DELETE' OR NEW.role IS DISTINCT FROM OLD.role OR NEW.status IS DISTINCT FROM OLD.status) THEN
        RAISE EXCEPTION 'The group owner cannot be changed or removed' USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.group_id IS DISTINCT FROM OLD.group_id THEN
        RAISE EXCEPTION 'A membership cannot be moved' USING ERRCODE = '42501';
    END IF;
    IF NEW.role IS DISTINCT FROM OLD.role AND (NEW.role = 'admin' OR (NEW.role = 'owner' AND NEW.user_id IS DISTINCT FROM creator)) THEN
        RAISE EXCEPTION 'This role cannot be assigned' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER guard_group_member BEFORE UPDATE OR DELETE ON public.group_members
    FOR EACH ROW EXECUTE FUNCTION public.guard_group_member();

-- ─── System administrators ──────────────────────────────────────────
ALTER POLICY "Admins can update any profile" ON public.profiles TO authenticated
    USING ((SELECT private.is_system_admin())) WITH CHECK ((SELECT private.is_system_admin()));

CREATE OR REPLACE FUNCTION public.guard_profile_privileges() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF current_user IN ('anon', 'authenticated') THEN
        IF (NEW.id IS DISTINCT FROM OLD.id OR NEW.system_role IS DISTINCT FROM OLD.system_role
            OR NEW.status IS DISTINCT FROM OLD.status OR NEW.email IS DISTINCT FROM OLD.email)
           AND NOT private.is_system_admin() THEN
            RAISE EXCEPTION 'Only administrators can change protected profile fields' USING ERRCODE = '42501';
        END IF;
        -- Keeps at least one administrator.
        IF OLD.id = (SELECT auth.uid()) AND (NEW.system_role IS DISTINCT FROM OLD.system_role OR NEW.status IS DISTINCT FROM OLD.status) THEN
            RAISE EXCEPTION 'You cannot change your own system role or status' USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.guard_group_ownership(), public.guard_group_member() FROM PUBLIC, anon, authenticated;

COMMIT;
