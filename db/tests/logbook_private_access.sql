-- Run as a database administrator after the change. Everything is rolled back.
-- Needs a group with entries, its creator and one more active member.
BEGIN;
SELECT set_config('audit.group_id', g.id::text, true), set_config('audit.owner', g.created_by::text, true),
       set_config('audit.member', m.user_id::text, true),
       set_config('audit.entries', (SELECT count(*) FROM public.logbook_entries e WHERE e.group_id = g.id)::text, true),
       set_config('audit.own', (SELECT count(*) FROM public.logbook_entries e WHERE e.group_id = g.id AND e.user_id = m.user_id)::text, true)
FROM public.groups g JOIN public.group_members m ON m.group_id = g.id AND m.status = 'active' AND m.user_id <> g.created_by
WHERE EXISTS (SELECT 1 FROM public.logbook_entries e WHERE e.group_id = g.id) LIMIT 1;

CREATE FUNCTION pg_temp.visible(OUT n bigint) LANGUAGE sql AS
$$ SELECT count(*) FROM public.logbook_entries WHERE group_id = current_setting('audit.group_id')::uuid $$;

UPDATE public.groups SET logbook_is_private = true WHERE id = current_setting('audit.group_id')::uuid;
SELECT set_config('request.jwt.claim.sub', current_setting('audit.member'), true);
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
    IF pg_temp.visible() <> current_setting('audit.own')::bigint THEN RAISE EXCEPTION 'SECURITY TEST FAILED: member reads a private logbook'; END IF;
END $test$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', current_setting('audit.owner'), true);
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
    IF pg_temp.visible() <> current_setting('audit.entries')::bigint THEN RAISE EXCEPTION 'TEST FAILED: the creator cannot read the logbook'; END IF;
END $test$;
RESET ROLE;

UPDATE public.groups SET logbook_is_private = false WHERE id = current_setting('audit.group_id')::uuid;
SELECT set_config('request.jwt.claim.sub', current_setting('audit.member'), true);
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
    IF pg_temp.visible() <> current_setting('audit.entries')::bigint THEN RAISE EXCEPTION 'TEST FAILED: a member cannot read a shared logbook'; END IF;
END $test$;
RESET ROLE;
ROLLBACK;
