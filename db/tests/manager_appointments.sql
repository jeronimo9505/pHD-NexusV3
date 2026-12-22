-- Run as a database administrator after the change. It creates its own users and
-- groups, checks who can change managers, and rolls everything back.
BEGIN;
CREATE FUNCTION pg_temp.u(n text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT md5('roles-test-' || n)::uuid $$;
CREATE FUNCTION pg_temp.login(n text) RETURNS void LANGUAGE sql AS $$
    SELECT set_config('request.jwt.claim.sub', md5('roles-test-' || n)::uuid::text, true),
           set_config('request.jwt.claims', json_build_object('sub', md5('roles-test-' || n)::uuid, 'role', 'authenticated')::text, true) $$;
-- Runs a statement as the current user and compares the affected rows, or 'denied'.
CREATE FUNCTION pg_temp.expect(label text, wanted text, statement text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n bigint; got text;
BEGIN
    BEGIN EXECUTE statement; GET DIAGNOSTICS n = ROW_COUNT; got := n::text;
    EXCEPTION WHEN insufficient_privilege THEN got := 'denied'; END;
    IF got <> wanted THEN RAISE EXCEPTION 'TEST FAILED: % (expected %, got %)', label, wanted, got; END IF;
END $$;

INSERT INTO public.profiles (id, email, full_name, system_role, status)
SELECT pg_temp.u(n), 'roles-test-' || n || '@example.invalid', n, CASE n WHEN 'admin' THEN 'admin' ELSE 'user' END, 'active'
FROM unnest(ARRAY['owner', 'coowner', 'manager', 'other', 'labmanager', 'student', 'new', 'foreign', 'admin']) n;
INSERT INTO public.groups (id, name, code, created_by) VALUES
    (pg_temp.u('g'), 'Roles test', 'ROLES-TEST-1', pg_temp.u('owner')), (pg_temp.u('g2'), 'Other', 'ROLES-TEST-2', pg_temp.u('foreign'));
INSERT INTO public.group_members (group_id, user_id, role, status)
SELECT pg_temp.u('g'), pg_temp.u(n), r, 'active' FROM (VALUES ('owner', 'owner'), ('coowner', 'owner'), ('manager', 'supervisor'),
    ('other', 'supervisor'), ('labmanager', 'labmanager'), ('student', 'student')) v(n, r);
INSERT INTO public.group_members (group_id, user_id, role, status) VALUES (pg_temp.u('g2'), pg_temp.u('foreign'), 'owner', 'active');
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;

SET LOCAL ROLE authenticated;

SELECT pg_temp.login('manager');
SELECT pg_temp.expect('manager appoints a supervisor', 'denied', $q$UPDATE public.group_members SET role = 'supervisor' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('student')$q$);
SELECT pg_temp.expect('manager appoints a lab manager', 'denied', $q$UPDATE public.group_members SET role = 'labmanager' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('student')$q$);
SELECT pg_temp.expect('manager demotes a supervisor', 'denied', $q$UPDATE public.group_members SET role = 'student' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('other')$q$);
SELECT pg_temp.expect('manager suspends a supervisor', 'denied', $q$UPDATE public.group_members SET status = 'pending' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('other')$q$);
SELECT pg_temp.expect('manager removes a supervisor', 'denied', $q$DELETE FROM public.group_members WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('other')$q$);
SELECT pg_temp.expect('manager adds a supervisor', 'denied', $q$INSERT INTO public.group_members (group_id, user_id, role, status) VALUES (pg_temp.u('g'), pg_temp.u('new'), 'supervisor', 'active')$q$);
SELECT pg_temp.expect('manager adds a lab manager', 'denied', $q$INSERT INTO public.group_members (group_id, user_id, role, status) VALUES (pg_temp.u('g'), pg_temp.u('new'), 'labmanager', 'active')$q$);
SELECT pg_temp.expect('manager adds a student', '1', $q$INSERT INTO public.group_members (group_id, user_id, role, status) VALUES (pg_temp.u('g'), pg_temp.u('new'), 'student', 'active')$q$);
SELECT pg_temp.expect('manager changes a student', '1', $q$UPDATE public.group_members SET role = 'researcher' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('new')$q$);
SELECT pg_temp.expect('manager removes a researcher', '1', $q$DELETE FROM public.group_members WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('new')$q$);

SELECT pg_temp.login('labmanager');
SELECT pg_temp.expect('lab manager demotes a supervisor', 'denied', $q$UPDATE public.group_members SET role = 'student' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('other')$q$);

SELECT pg_temp.login('owner');
SELECT pg_temp.expect('owner appoints a supervisor', '1', $q$UPDATE public.group_members SET role = 'supervisor' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('student')$q$);
SELECT pg_temp.expect('owner demotes a supervisor', '1', $q$UPDATE public.group_members SET role = 'student' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('student')$q$);
SELECT pg_temp.expect('owner adds a lab manager', '1', $q$INSERT INTO public.group_members (group_id, user_id, role, status) VALUES (pg_temp.u('g'), pg_temp.u('new'), 'labmanager', 'active')$q$);
SELECT pg_temp.expect('owner removes a lab manager', '1', $q$DELETE FROM public.group_members WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('new')$q$);

SELECT pg_temp.login('coowner');
SELECT pg_temp.expect('member with the owner role appoints a supervisor', '1', $q$UPDATE public.group_members SET role = 'supervisor' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('student')$q$);
SELECT pg_temp.expect('member with the owner role demotes a supervisor', '1', $q$UPDATE public.group_members SET role = 'student' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('student')$q$);
SELECT pg_temp.expect('member with the owner role adds a lab manager', '1', $q$INSERT INTO public.group_members (group_id, user_id, role, status) VALUES (pg_temp.u('g'), pg_temp.u('new'), 'labmanager', 'active')$q$);
SELECT pg_temp.expect('member with the owner role removes a lab manager', '1', $q$DELETE FROM public.group_members WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('new')$q$);

SELECT pg_temp.login('admin');
SELECT pg_temp.expect('system administrator appoints a supervisor', '1', $q$UPDATE public.group_members SET role = 'supervisor' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('student')$q$);
SELECT pg_temp.expect('system administrator demotes a supervisor', '1', $q$UPDATE public.group_members SET role = 'student' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('student')$q$);
SELECT pg_temp.expect('system administrator adds a lab manager', '1', $q$INSERT INTO public.group_members (group_id, user_id, role, status) VALUES (pg_temp.u('g'), pg_temp.u('new'), 'labmanager', 'active')$q$);
SELECT pg_temp.expect('system administrator removes a lab manager', '1', $q$DELETE FROM public.group_members WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('new')$q$);

SELECT pg_temp.login('foreign');
SELECT pg_temp.expect('owner of another group appoints a supervisor', '0', $q$UPDATE public.group_members SET role = 'supervisor' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('student')$q$);
SELECT pg_temp.expect('owner of another group adds a supervisor', 'denied', $q$INSERT INTO public.group_members (group_id, user_id, role, status) VALUES (pg_temp.u('g'), pg_temp.u('new'), 'supervisor', 'active')$q$);

SELECT pg_temp.login('owner');
SELECT pg_temp.expect('owner deletes the group with its managers', '1', $q$DELETE FROM public.groups WHERE id = pg_temp.u('g')$q$);

RESET ROLE;
SELECT 'PASS manager_appointments' AS result;
ROLLBACK;
