-- Restores the rules of db/changes/roles_permissions.sql: every manager can change other managers.
-- Run this before db/rollback/roles_permissions.sql.
BEGIN;

ALTER POLICY "Admins can insert group members" ON public.group_members TO authenticated WITH CHECK (
    group_id IN (SELECT private.managed_group_ids())
    AND (role IN ('student', 'researcher', 'supervisor', 'labmanager')
         OR (role = 'owner' AND EXISTS (SELECT 1 FROM public.groups g
             WHERE g.id = group_members.group_id AND g.created_by = group_members.user_id))));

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
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.group_id IS DISTINCT FROM OLD.group_id THEN
        RAISE EXCEPTION 'A membership cannot be moved' USING ERRCODE = '42501';
    END IF;
    IF NEW.role IS DISTINCT FROM OLD.role AND (NEW.role = 'admin' OR (NEW.role = 'owner' AND NEW.user_id IS DISTINCT FROM creator)) THEN
        RAISE EXCEPTION 'This role cannot be assigned' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END $$;

DROP FUNCTION private.owned_group_ids();

COMMIT;
