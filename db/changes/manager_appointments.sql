-- Only the group owner and system administrators appoint, change or remove managers
-- (supervisor and labmanager, which have the same powers). Requires roles_permissions.sql.
-- Other managers keep managing students and researchers. No rows are changed.
BEGIN;

CREATE FUNCTION private.owned_group_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT m.group_id FROM public.group_members m JOIN public.profiles p ON p.id = m.user_id
    WHERE m.user_id = (SELECT auth.uid()) AND m.status = 'active' AND p.status IS DISTINCT FROM 'inactive'
      AND m.role = 'owner'
    UNION
    SELECT g.id FROM public.groups g JOIN public.profiles p ON p.id = g.created_by
    WHERE g.created_by = (SELECT auth.uid()) AND p.status IS DISTINCT FROM 'inactive'
    UNION
    SELECT g.id FROM public.groups g WHERE private.is_system_admin();
$$;
REVOKE ALL ON FUNCTION private.owned_group_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.owned_group_ids() TO authenticated;

ALTER POLICY "Admins can insert group members" ON public.group_members WITH CHECK (
    (role IN ('student', 'researcher') AND group_id IN (SELECT private.managed_group_ids()))
    OR (role IN ('supervisor', 'labmanager') AND group_id IN (SELECT private.owned_group_ids()))
    OR (role = 'owner' AND group_id IN (SELECT private.managed_group_ids())
        AND EXISTS (SELECT 1 FROM public.groups g
            WHERE g.id = group_members.group_id AND g.created_by = group_members.user_id)));

CREATE OR REPLACE FUNCTION public.guard_group_member() RETURNS trigger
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
    IF (OLD.role IN ('supervisor', 'labmanager')
            AND (TG_OP = 'DELETE' OR NEW.role IS DISTINCT FROM OLD.role OR NEW.status IS DISTINCT FROM OLD.status)
        OR TG_OP = 'UPDATE' AND NEW.role IN ('supervisor', 'labmanager') AND NEW.role IS DISTINCT FROM OLD.role)
       AND NOT EXISTS (SELECT 1 FROM private.owned_group_ids() owned WHERE owned = OLD.group_id) THEN
        RAISE EXCEPTION 'Only the group owner can appoint, change or remove supervisors and lab managers' USING ERRCODE = '42501';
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

COMMIT;
