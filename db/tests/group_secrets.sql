-- Run as a database administrator after step 2. Everything is rolled back.
BEGIN;
SET LOCAL ROLE anon;
DO $test$
BEGIN
    BEGIN PERFORM 1 FROM public.groups; RAISE EXCEPTION 'SECURITY TEST FAILED: anonymous group read';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN PERFORM 1 FROM public.profiles; RAISE EXCEPTION 'SECURITY TEST FAILED: anonymous profile read';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN PERFORM * FROM public.list_group_directory(); RAISE EXCEPTION 'SECURITY TEST FAILED: anonymous directory';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END;
$test$;
RESET ROLE;

-- A signed-in user without memberships sees the directory but no group rows.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000ff', true);
SET LOCAL ROLE authenticated;
DO $test$
BEGIN
    IF EXISTS (SELECT 1 FROM public.groups) THEN RAISE EXCEPTION 'SECURITY TEST FAILED: outsider group read'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.list_group_directory()) THEN RAISE EXCEPTION 'Group directory is empty'; END IF;
END;
$test$;
RESET ROLE;

-- An active member still reads their own group.
SELECT set_config('request.jwt.claim.sub', user_id::text, true), set_config('audit.group_id', group_id::text, true)
FROM public.group_members WHERE status = 'active' ORDER BY id LIMIT 1;
SET LOCAL ROLE authenticated;
DO $test$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.groups WHERE id = current_setting('audit.group_id')::uuid) THEN
        RAISE EXCEPTION 'Active member cannot read their group';
    END IF;
END;
$test$;
RESET ROLE;
ROLLBACK;
