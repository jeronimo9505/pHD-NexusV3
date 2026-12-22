// Roles, module visibility, group and administration actions, and the sign-in redirect.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { z } from 'zod';

function load(file, requires = {}, globals = {}) {
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'),
        { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const context = { exports: {}, console: { error() {} }, URL, URLSearchParams, FormData, crypto, ...globals,
        require(name) { if (name in requires) return requires[name]; throw new Error(name); } };
    vm.runInNewContext(code, context);
    return context.exports;
}
const plain = value => JSON.parse(JSON.stringify(value));

// --- Module visibility
const modules = load('src/lib/auth/module-permissions.ts');
const { isModuleAllowed, parsePermissions, serializePermissions, isValidPermissionList } = modules;
const visibleModules = ['student:tasks', 'supervisor:tasks'];
const sees = (moduleId, role, extra = {}) => isModuleAllowed({ moduleId, role, visibleModules, ...extra });
assert.ok(sees('tasks', 'student') && !sees('samples', 'student') && !sees('samples', 'supervisor'));
assert.ok(sees('settings', 'supervisor'), 'managers keep Settings');
assert.ok(!sees('tasks', 'researcher'), 'a role without entries sees nothing');
assert.ok(sees('google-drive', 'owner') && sees('samples', 'student', { isOwner: true }), 'the owner does not get the student modules');
assert.ok(sees('samples', 'student', { isSysAdmin: true }));
assert.ok(!sees('map-analyzer', 'owner') && sees('map-analyzer', 'student', { isDesktopClient: true }));
assert.ok(isModuleAllowed({ moduleId: 'logbook', role: 'student', visibleModules: null }), 'defaults without configuration');
assert.ok(!parsePermissions(['samples']).student.includes('tasks'), 'older lists narrow the defaults');
const matrix = parsePermissions(visibleModules);
assert.deepEqual(plain(parsePermissions(serializePermissions(matrix))), plain(matrix));
assert.ok(isValidPermissionList(serializePermissions(matrix)));
for (const bad of [[], ['tasks'], ['root:tasks'], ['student:unknown'], ['student:tasks:x'], 'student:tasks']) assert.ok(!isValidPermissionList(bad), String(bad));

// --- Access and page gate
const roles = ({ member, profile = { system_role: 'user', status: 'active' }, createdBy = 'other' }) => load('src/lib/auth/roles.ts', {
    react: { cache: fn => fn }, './module-permissions': modules,
    'next/navigation': { redirect: url => { throw new Error('redirect:' + url); } },
    '@/lib/supabase/queries': { getCurrentProfile: async () => profile, getGroupSummary: async () => ({ created_by: createdBy, visible_modules: visibleModules }) },
    '@/lib/supabase/server': { getUser: async () => ({ id: 'me' }), createClient: async () => {
        const q = { from: () => q, select: () => q, eq: () => q, maybeSingle: async () => ({ data: member && { ...member, profiles: profile } }) }; return q; } },
});
assert.deepEqual(plain(await roles({ member: { role: 'supervisor' } }).getGroupAccess('g')), { role: 'supervisor', isOwner: false, isSysAdmin: false, canManage: true, canAppointManagers: false });
assert.equal((await roles({ member: { role: 'student' } }).getGroupAccess('g')).canManage, false);
assert.equal((await roles({ member: { role: 'student' }, createdBy: 'me' }).getGroupAccess('g')).canManage, true);
for (const owner of [{ member: { role: 'owner' } }, { member: { role: 'student' }, createdBy: 'me' }, { member: { role: 'student' }, profile: { system_role: 'admin', status: 'active' } }])
    assert.equal((await roles(owner).getGroupAccess('g')).canAppointManagers, true);
const inactive = await roles({ member: { role: 'supervisor' }, createdBy: 'me', profile: { system_role: 'admin', status: 'inactive' } }).getGroupAccess('g');
assert.deepEqual(plain(inactive), { role: null, isOwner: false, isSysAdmin: false, canManage: false, canAppointManagers: false }, 'inactive users lose every role');
await roles({ member: { role: 'student' } }).requireModule('g', 'tasks');
await assert.rejects(roles({ member: { role: 'student' } }).requireModule('g', 'samples'), /redirect:\/g\/tasks$/);
await assert.rejects(roles({ member: { role: 'researcher' } }).requireModule('g', 'dashboard'), /noredirect/, 'no redirect loop without modules');
await assert.rejects(roles({ member: null }).requireModule('g', 'tasks'), /noredirect/);

// --- Actions: report rows the database did not change
const actions = (file, { canManage = true, canAppointManagers = true, rows = [{ id: 'row' }], saved = {}, systemRole = 'admin' } = {}) => {
    const writes = [];
    const client = { from(table) {
        const w = { table, filters: {} };
        const q = { select: () => q, eq: (k, v) => { w.filters[k] = v; return q; }, single: async () => ({ data: saved }), maybeSingle: async () => ({ data: saved }),
            update: v => { w.update = v; writes.push(w); return q; }, delete: () => { w.delete = true; writes.push(w); return q; },
            insert: v => { w.insert = v; writes.push(w); return q; }, then: ok => ok({ data: rows, error: null }) };
        return q;
    } };
    const api = load(file, { zod: { z }, 'next/cache': { revalidatePath() {} }, 'next/navigation': { redirect() {} },
        '@/lib/auth/module-permissions': modules,
        '@/lib/auth/roles': { getGroupAccess: async () => ({ canManage, canAppointManagers }), getSystemRole: async () => systemRole },
        '@/lib/supabase/server': { createClient: async () => client, getUser: async () => ({ id: 'me' }) } });
    return { ...api, writes };
};
const form = values => { const f = new FormData(); Object.entries(values).forEach(([k, v]) => f.set(k, v)); return f; };
const groups = options => actions('src/features/groups/actions.ts', options);
const change = role => form({ groupId: 'g', userId: 'u', role });
let run = groups({ canManage: false });
for (const result of [await run.updateMemberRoleAction(change('student')), await run.removeMemberAction(change('student')), await run.approveJoinRequestAction('m', 'g'),
    await run.rejectJoinRequestAction('m', 'g'), await run.updateGroupModulesAction('g', ['student:tasks']), await run.inviteMemberAction('g', 'u'),
    await run.searchPlatformUsersAction('ana', 'g'), await run.updateGroupAction(form({ groupId: 'g', name: 'Name', description: '' })),
    await run.updateAISettingsAction(form({ groupId: 'g', geminiApiKey: 'k', model: 'm' }))]) assert.match(result.error, /permission/);
assert.equal(run.writes.length, 0);
run = groups({ rows: [] });
for (const result of [await run.updateMemberRoleAction(change('student')), await run.removeMemberAction(change('student')), await run.approveJoinRequestAction('m', 'g'),
    await run.updateGroupModulesAction('g', ['student:tasks'])]) assert.ok(result.error && !result.success, 'zero rows is not a success');
run = groups();
assert.ok((await run.updateMemberRoleAction(change('owner'))).error && (await run.updateMemberRoleAction(change('admin'))).error);
assert.ok((await run.updateMemberRoleAction(change('labmanager'))).success);
for (const [current, next] of [['student', 'supervisor'], ['student', 'labmanager'], ['supervisor', 'student'], ['labmanager', 'researcher']]) {
    const limited = groups({ canAppointManagers: false, saved: { role: current } });
    assert.match((await limited.updateMemberRoleAction(change(next))).error, /owner/, `${current} to ${next}`);
    if (current !== 'student') assert.match((await limited.removeMemberAction(change(next))).error, /owner/);
    assert.equal(limited.writes.length, 0);
}
const limited = groups({ canAppointManagers: false, saved: { role: 'student' } });
assert.ok((await limited.updateMemberRoleAction(change('researcher'))).success && (await limited.removeMemberAction(change('student'))).success);
await run.approveJoinRequestAction('m', 'g'); assert.equal(run.writes.at(-1).filters.status, 'pending');
await run.updateGroupAction(form({ groupId: 'g', name: 'Name', description: '' }));
assert.ok(!('logbook_is_private' in run.writes.at(-1).update), 'privacy is left alone unless the form sends it');
await run.updateDriveSettingsAction(form(Object.fromEntries(['groupId', 'clientId', 'apiKey', 'folderId', 'reportFolderId', 'meetingFolderId', 'pptFolderId', 'sampleFolderId', 'logbookFolderId', 'calendarId'].map(k => [k, k]))));
assert.equal(run.writes.at(-1).update.drive_settings.logbookFolderId, 'logbookFolderId');
run = groups({ saved: { ai_settings: { geminiApiKey: 'old', model: 'a' } } });
await run.updateAISettingsAction(form({ groupId: 'g', geminiApiKey: '', model: 'b' }));
assert.deepEqual(plain(run.writes.at(-1).update.ai_settings), { geminiApiKey: 'old', model: 'b' }, 'an empty field keeps the saved key');
assert.match((await groups({ saved: { ai_settings: {} } }).updateAISettingsAction(form({ groupId: 'g', geminiApiKey: '', model: 'b' }))).error, /required/);
assert.match((await groups({ systemRole: 'user' }).createGroupAction(form({ name: 'Name', description: '' }))).error, /administrators/);

const admin = options => actions('src/features/admin/actions.ts', options);
assert.ok((await admin({ rows: [] }).updateUserStatusAction('u', 'inactive')).error);
assert.ok((await admin({ rows: [] }).deleteGroupAction('g')).error);
assert.ok((await admin().updateUserSystemRoleAction('u', 'admin')).success);
await assert.rejects(admin({ systemRole: 'user' }).deleteGroupAction('g'));

// --- Sign-in redirect stays on this site
const { GET } = load('src/app/auth/callback/route.ts', {
    'next/server': { NextResponse: { redirect: url => ({ url }) } },
    '@/lib/supabase/server': { createClient: async () => ({ auth: { exchangeCodeForSession: async () => ({ data: {}, error: null }) } }) },
});
const target = async next => (await GET({ url: 'https://app.test/auth/callback?code=1&next=' + encodeURIComponent(next), headers: new Headers({ host: 'app.test' }) })).url;
assert.equal(await target('/g/tasks?view=1'), 'https://app.test/g/tasks?view=1');
for (const next of ['//evil.test', '/\\evil.test', '@evil.test', '.evil.test', 'https://evil.test']) assert.equal(await target(next), 'https://app.test/dashboard', next);

console.log('PASS roles: module visibility, inactive users, page gate, manager checks, unchanged rows, saved keys and sign-in redirect');
