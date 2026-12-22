-- Run as a database administrator after the change. It creates its own users and
-- groups, checks every role, and rolls everything back.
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
SELECT pg_temp.u(n), 'roles-test-' || n || '@example.invalid', n, CASE n WHEN 'admin' THEN 'admin' ELSE 'user' END,
       CASE n WHEN 'inactive' THEN 'inactive' ELSE 'active' END
FROM unnest(ARRAY['owner', 'manager', 'student', 'pending', 'inactive', 'outsider', 'admin', 'founder']) n;
INSERT INTO public.groups (id, name, code, created_by, logbook_is_private) VALUES
    (pg_temp.u('g'), 'Roles test', 'ROLES-TEST-1', pg_temp.u('owner'), true),
    (pg_temp.u('g2'), 'Other', 'ROLES-TEST-2', pg_temp.u('outsider'), false);
INSERT INTO public.group_members (group_id, user_id, role, status) VALUES
    (pg_temp.u('g'), pg_temp.u('owner'), 'owner', 'active'), (pg_temp.u('g'), pg_temp.u('manager'), 'supervisor', 'active'),
    (pg_temp.u('g'), pg_temp.u('student'), 'student', 'active'), (pg_temp.u('g'), pg_temp.u('pending'), 'student', 'pending'),
    (pg_temp.u('g'), pg_temp.u('inactive'), 'supervisor', 'active'), (pg_temp.u('g2'), pg_temp.u('outsider'), 'owner', 'active');
INSERT INTO public.tasks (id, group_id, title, created_by) VALUES (pg_temp.u('task'), pg_temp.u('g'), 'Task', pg_temp.u('owner'));
INSERT INTO public.task_comments (task_id, author_id, body) VALUES (pg_temp.u('task'), pg_temp.u('owner'), 'Comment');
INSERT INTO public.announcements (id, group_id, author_id, content) VALUES (pg_temp.u('a'), pg_temp.u('g'), pg_temp.u('owner'), 'Hi');
INSERT INTO public.reports (id, group_id, author_id, week_start, week_end) VALUES (pg_temp.u('r'), pg_temp.u('g'), pg_temp.u('student'), '2026-01-05', '2026-01-11');
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;

SET LOCAL ROLE authenticated;

-- Reading: only active members.
DO $$ DECLARE who text; BEGIN
    FOREACH who IN ARRAY ARRAY['owner', 'manager', 'student'] LOOP
        PERFORM pg_temp.login(who);
        PERFORM pg_temp.expect(who || ' reads tasks', '1', $q$SELECT 1 FROM public.tasks WHERE id = pg_temp.u('task')$q$);
        PERFORM pg_temp.expect(who || ' reads comments', '1', $q$SELECT 1 FROM public.task_comments WHERE task_id = pg_temp.u('task')$q$);
        PERFORM pg_temp.expect(who || ' reads members', '5', $q$SELECT 1 FROM public.group_members WHERE group_id = pg_temp.u('g')$q$);
        PERFORM pg_temp.expect(who || ' reads announcements', '1', $q$SELECT 1 FROM public.announcements WHERE id = pg_temp.u('a')$q$);
    END LOOP;
    FOREACH who IN ARRAY ARRAY['pending', 'inactive', 'outsider'] LOOP
        PERFORM pg_temp.login(who);
        PERFORM pg_temp.expect(who || ' reads tasks', '0', $q$SELECT 1 FROM public.tasks WHERE id = pg_temp.u('task')$q$);
        PERFORM pg_temp.expect(who || ' reads comments', '0', $q$SELECT 1 FROM public.task_comments WHERE task_id = pg_temp.u('task')$q$);
        PERFORM pg_temp.expect(who || ' reads announcements', '0', $q$SELECT 1 FROM public.announcements WHERE id = pg_temp.u('a')$q$);
        PERFORM pg_temp.expect(who || ' reads the group', '0', $q$SELECT 1 FROM public.groups WHERE id = pg_temp.u('g')$q$);
        PERFORM pg_temp.expect(who || ' reads other members', '0', $q$SELECT 1 FROM public.group_members WHERE group_id = pg_temp.u('g') AND user_id <> (SELECT auth.uid())$q$);
        PERFORM pg_temp.expect(who || ' writes a note', 'denied', $q$INSERT INTO public.group_notes (group_id, created_by, content) VALUES (pg_temp.u('g'), (SELECT auth.uid()), 'x')$q$);
        PERFORM pg_temp.expect(who || ' comments a task', 'denied', $q$INSERT INTO public.task_comments (task_id, author_id, body) VALUES (pg_temp.u('task'), (SELECT auth.uid()), 'x')$q$);
        PERFORM pg_temp.expect(who || ' creates a report', 'denied', $q$INSERT INTO public.reports (group_id, author_id, week_start, week_end) VALUES (pg_temp.u('g'), (SELECT auth.uid()), '2026-02-02', '2026-02-08')$q$);
        PERFORM pg_temp.expect(who || ' creates a logbook', 'denied', $q$INSERT INTO public.logbooks (group_id, name) VALUES (pg_temp.u('g'), 'x')$q$);
        PERFORM pg_temp.expect(who || ' approves', '0', $q$UPDATE public.group_members SET status = 'active' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('pending')$q$);
    END LOOP;
END $$;

-- Students work, but do not manage.
SELECT pg_temp.login('student');
SELECT pg_temp.expect('student writes a note', '1', $q$INSERT INTO public.group_notes (group_id, created_by, content) VALUES (pg_temp.u('g'), pg_temp.u('student'), 'x')$q$);
SELECT pg_temp.expect('student creates a task', '1', $q$INSERT INTO public.tasks (group_id, title, created_by) VALUES (pg_temp.u('g'), 'x', pg_temp.u('student'))$q$);
SELECT pg_temp.expect('student promotes itself', '0', $q$UPDATE public.group_members SET role = 'supervisor' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('student')$q$);
SELECT pg_temp.expect('student changes the group', '0', $q$UPDATE public.groups SET name = 'x' WHERE id = pg_temp.u('g')$q$);
SELECT pg_temp.expect('student adds a member', 'denied', $q$INSERT INTO public.group_members (group_id, user_id, role, status) VALUES (pg_temp.u('g'), pg_temp.u('outsider'), 'student', 'active')$q$);
SELECT pg_temp.expect('student announces', 'denied', $q$INSERT INTO public.announcements (group_id, author_id, content) VALUES (pg_temp.u('g'), pg_temp.u('student'), 'x')$q$);
SELECT pg_temp.expect('student becomes admin', 'denied', $q$UPDATE public.profiles SET system_role = 'admin' WHERE id = pg_temp.u('student')$q$);
SELECT pg_temp.expect('student renames itself', '1', $q$UPDATE public.profiles SET full_name = 'x' WHERE id = pg_temp.u('student')$q$);

-- Managers manage everyone except the owner.
SELECT pg_temp.login('manager');
SELECT pg_temp.expect('manager saves settings', '1', $q$UPDATE public.groups SET name = 'Renamed' WHERE id = pg_temp.u('g')$q$);
SELECT pg_temp.expect('manager opens the private logbook', 'denied', $q$UPDATE public.groups SET logbook_is_private = false WHERE id = pg_temp.u('g')$q$);
SELECT pg_temp.expect('manager takes the group', 'denied', $q$UPDATE public.groups SET created_by = pg_temp.u('manager') WHERE id = pg_temp.u('g')$q$);
SELECT pg_temp.expect('manager approves', '1', $q$UPDATE public.group_members SET status = 'active' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('pending')$q$);
SELECT pg_temp.expect('manager changes a role', '1', $q$UPDATE public.group_members SET role = 'researcher' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('pending')$q$);
SELECT pg_temp.expect('manager adds a member', '1', $q$INSERT INTO public.group_members (group_id, user_id, role, status) VALUES (pg_temp.u('g'), pg_temp.u('outsider'), 'student', 'active')$q$);
SELECT pg_temp.expect('manager removes a member', '1', $q$DELETE FROM public.group_members WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('outsider')$q$);
SELECT pg_temp.expect('manager demotes the owner', 'denied', $q$UPDATE public.group_members SET role = 'student' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('owner')$q$);
SELECT pg_temp.expect('manager removes the owner', 'denied', $q$DELETE FROM public.group_members WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('owner')$q$);
SELECT pg_temp.expect('manager becomes owner', 'denied', $q$UPDATE public.group_members SET role = 'owner' WHERE group_id = pg_temp.u('g') AND user_id = pg_temp.u('manager')$q$);
SELECT pg_temp.expect('manager adds an owner', 'denied', $q$INSERT INTO public.group_members (group_id, user_id, role, status) VALUES (pg_temp.u('g'), pg_temp.u('founder'), 'owner', 'active')$q$);
SELECT pg_temp.expect('manager enters another group', 'denied', $q$INSERT INTO public.group_members (group_id, user_id, role, status) VALUES (pg_temp.u('g2'), pg_temp.u('manager'), 'supervisor', 'active')$q$);
SELECT pg_temp.expect('manager reviews a report', '1', $q$UPDATE public.reports SET status = 'reviewed' WHERE id = pg_temp.u('r')$q$);
SELECT pg_temp.expect('manager deletes the group', '0', $q$DELETE FROM public.groups WHERE id = pg_temp.u('g')$q$);

-- Anyone can ask to join a group; only system administrators create them.
SELECT pg_temp.login('founder');
SELECT pg_temp.expect('user creates a group', 'denied', $q$INSERT INTO public.groups (id, name, code, created_by) VALUES (pg_temp.u('g3'), 'New', 'ROLES-TEST-3', pg_temp.u('founder'))$q$);
SELECT pg_temp.expect('founder asks to join', '1', $q$INSERT INTO public.group_members (group_id, user_id, role, status) VALUES (pg_temp.u('g'), pg_temp.u('founder'), 'student', 'pending')$q$);
SELECT pg_temp.expect('founder joins without approval', 'denied', $q$INSERT INTO public.group_members (group_id, user_id, role, status) VALUES (pg_temp.u('g2'), pg_temp.u('founder'), 'student', 'active')$q$);

-- The owner controls the logbook privacy and the group; its data is deleted with it.
SELECT pg_temp.login('owner');
SELECT pg_temp.expect('owner opens the logbook', '1', $q$UPDATE public.groups SET logbook_is_private = false WHERE id = pg_temp.u('g')$q$);
SELECT pg_temp.expect('owner deletes the group', '1', $q$DELETE FROM public.groups WHERE id = pg_temp.u('g')$q$);

-- System administrators.
SELECT pg_temp.login('admin');
SELECT pg_temp.expect('admin creates a group', '1', $q$INSERT INTO public.groups (id, name, code, created_by) VALUES (pg_temp.u('g3'), 'New', 'ROLES-TEST-3', pg_temp.u('admin')) RETURNING id$q$);
SELECT pg_temp.expect('admin joins as owner', '1', $q$INSERT INTO public.group_members (group_id, user_id, role, status) VALUES (pg_temp.u('g3'), pg_temp.u('admin'), 'owner', 'active') RETURNING id$q$);
SELECT pg_temp.expect('admin saves group modules', '1', $q$UPDATE public.groups SET visible_modules = ARRAY['student:tasks'] WHERE id = pg_temp.u('g2')$q$);
SELECT pg_temp.expect('admin deactivates a user', '1', $q$UPDATE public.profiles SET status = 'inactive' WHERE id = pg_temp.u('student')$q$);
SELECT pg_temp.expect('admin demotes itself', 'denied', $q$UPDATE public.profiles SET system_role = 'user' WHERE id = pg_temp.u('admin')$q$);

RESET ROLE;
SELECT 'PASS roles_permissions' AS result;
ROLLBACK;
