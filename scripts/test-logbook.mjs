import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(file, requires = {}, globals = {}) {
    const code = ts.transpileModule(typeof file === 'string' ? fs.readFileSync(file, 'utf8') : file.source,
        { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const context = { exports: {}, console: { error() {} }, setTimeout, clearTimeout, Response, FormData, ...globals,
        require(name) { if (name in requires) return requires[name]; throw new Error(name); } };
    vm.runInNewContext(code, context);
    return context.exports;
}
const plain = value => JSON.parse(JSON.stringify(value));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// --- Text and entry helpers
const text = load('src/features/logbook/text.ts');
const entries = load('src/features/logbook/entries.ts', { './text': text });
assert.deepEqual(plain(text.parseTags('#SiO2 and #señal, #sio2')), ['sio2', 'señal']);
assert.ok(!entries.matchesText(['#SiO2'], '', 'si'), 'a tag does not match a longer one');
assert.ok(entries.matchesText(['root', 'note about RAMAN'], 'raman', null), 'replies are searched');
const merged = entries.mergeEntries([{ id: 'b', created_at: '2', content: 'old' }], [{ id: 'a', created_at: '1' }, { id: 'b', created_at: '2', content: 'new' }]);
assert.deepEqual(plain(merged.map(e => [e.id, e.content ?? null])), [['a', null], ['b', 'new']]);
assert.equal(new Date(entries.endOfLocalDay('2026-06-23')).getDate(), 23);
assert.equal(new Date(entries.endOfLocalDay('2026-06-23')).getHours(), 23, 'days end at local midnight, not UTC');

// --- Notebook saving
const { createDocumentSaver } = load('src/features/logbook/document-saver.ts');
{
    const saved = [], statuses = []; let release, failNext = false;
    const saver = createDocumentSaver({ delay: 10, onStatus: (id, status) => statuses.push(status),
        save: async (id, draft) => { if (failNext) { failNext = false; return { error: 'offline' }; } saved.push([id, draft.content]); if (release === undefined) await new Promise(r => { release = r; }); return {}; } });
    saver.schedule('a', { title: '', content: '1' }); saver.schedule('a', { title: '', content: '2' });
    await wait(40); assert.deepEqual(saved, [['a', '2']], 'debounced');
    saver.schedule('a', { title: '', content: '3' }); await wait(40);
    assert.equal(saved.length, 1, 'saves of one page never overlap');
    release(); await saver.flush('a'); assert.deepEqual(saved.at(-1), ['a', '3']); assert.equal(statuses.at(-1), 'saved'); assert.ok(!saver.hasUnsaved());
    saver.schedule('b', { title: '', content: 'leaving' }); await saver.flushAll(); assert.deepEqual(saved.at(-1), ['b', 'leaving'], 'leaving the notebook saves');
    failNext = true; saver.schedule('b', { title: '', content: 'kept' }); await saver.flush('b');
    assert.equal(statuses.at(-1), 'error'); assert.ok(saver.hasUnsaved()); await saver.flush('b'); assert.deepEqual(saved.at(-1), ['b', 'kept'], 'a failed draft is retried');
    saver.schedule('b', { title: '', content: 'gone' }); assert.equal((await saver.discard('b')).content, 'gone'); await wait(30);
    assert.deepEqual(saved.at(-1), ['b', 'kept'], 'a deleted page is not saved again');
}

// --- Sending entries
class NextResponse extends Response { static json(body, options) { return new NextResponse(JSON.stringify(body), options); } }
async function send(fields, { telegram = { ok: true, result: { message_id: 9, photo: [{ file_id: 'photo-id' }] } }, fail = null, parent = { id: 'p', telegram_message_id: 5 } } = {}) {
    const calls = [], sent = [];
    const client = { from(table) {
        const call = { table, operation: 'select' }; calls.push(call);
        const result = () => fail === `${call.operation} ${table}` ? { data: null, error: { message: 'failed' } }
            : { error: null, data: table === 'logbook_entries' && call.operation === 'select' ? parent : { id: table, ...call.values } };
        const query = { select: () => query, eq: () => query, single: async () => result(), maybeSingle: async () => result(), then: (a, b) => Promise.resolve(result()).then(a, b) };
        for (const operation of ['insert', 'update', 'delete']) query[operation] = values => { call.operation = operation; call.values = values; return query; };
        return query;
    } };
    const { POST } = load('src/app/api/logbook/send/route.ts', { 'next/server': { NextResponse }, '@/features/logbook/text': text,
        '@/lib/supabase/server': { createClient: async () => client, getUser: async () => ({ id: 'user' }) } },
        { process: { env: { TELEGRAM_BOT_TOKEN: 'token', TELEGRAM_CHAT_ID: '42' } },
            fetch: async (url, options) => { sent.push({ url, body: options.body }); return new Response(JSON.stringify(telegram), { status: telegram.ok ? 200 : 400 }); } });
    const form = new FormData(); form.set('groupId', 'group');
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    const response = await POST(new Request('https://nexus.test', { method: 'POST', body: form }));
    const inserted = calls.find(call => call.table === 'logbook_entries' && call.operation === 'insert')?.values;
    return { status: response.status, body: await response.json(), inserted, calls, sent };
}
const image = new File(['x'], 'photo.png', { type: 'image/png' });
let run = await send({ text: 'Au on SiO_2 *' });
assert.equal(run.status, 200); assert.ok(!('parse_mode' in JSON.parse(run.sent[0].body)), 'scientific notation is sent as plain text');
run = await send({ text: 'a_b', image });
assert.equal(run.inserted.entry_type, 'mixed'); assert.equal(run.inserted.media_files[0].telegram_file_id, 'photo-id'); assert.equal(run.sent[0].body.get('parse_mode'), null);
run = await send({ text: '..Task', image }, { telegram: { ok: false } });
assert.equal(run.status, 502); assert.equal(run.inserted, undefined); assert.ok(!run.calls.some(call => call.table === 'tasks'), 'a failed image saves nothing');
run = await send({ text: 'note' }, { telegram: { ok: false } });
assert.equal(run.status, 200); assert.equal(run.body.mirrored, false, 'a failed Telegram copy is reported');
run = await send({ text: '..Task' }, { fail: 'insert tasks' });
assert.equal(run.status, 500); assert.equal(run.inserted, undefined);
run = await send({ text: '..Task' }, { fail: 'insert logbook_entries' });
assert.equal(run.status, 500); assert.ok(run.calls.some(call => call.table === 'tasks' && call.operation === 'delete'));
run = await send({ text: 'reply', parentId: 'p' }, { parent: null });
assert.equal(run.status, 404); assert.equal(run.inserted, undefined);

// --- Paging: extracted from the view
const view = fs.readFileSync('src/features/logbook/components/LogbookView.tsx', 'utf8');
const start = view.indexOf('    const fetchEntries = async'), end = view.indexOf('    const fetchTasks = async', start);
assert.ok(start > 0 && end > start);
const { harness } = load({ source: `export function harness(rows: any[], mergeEntries: any, endOfLocalDay: any) {
    const groupId = 'group', ITEMS_PER_PAGE = 2, toast = { error() {} };
    const cursorRef = { current: { oldest: '', newest: '' } }, scrollIntentRef: any = {}, heightBeforePrependRef: any = {}, scrollRef: any = {}, pendingJumpDateRef: any = {};
    const state: any = { entries: [] }; let hasMoreDown = false;
    const setIsLoadingMore = () => {}, setIsReady = () => {}, setLoadFailed = () => {};
    const setHasMore = (v: boolean) => { state.more = v; }, setHasMoreDown = (v: boolean) => { hasMoreDown = state.newer = v; };
    const setEntries = (v: any) => { state.entries = typeof v === 'function' ? v(state.entries) : v; };
    const supabase = { from() {
        let list = [...rows], head = false, max = Infinity;
        const q: any = { select: (_: any, o: any) => { head = !!o?.head; return q; }, eq: () => q, limit: (n: number) => { max = n; return q; },
            lte: (k: string, v: string) => { list = list.filter(r => r[k] <= v); return q; }, lt: (k: string, v: string) => { list = list.filter(r => r[k] < v); return q; },
            gt: (k: string, v: string) => { list = list.filter(r => r[k] > v); return q; }, in: (k: string, v: string[]) => { list = list.filter(r => v.includes(r[k])); return q; },
            order: (k: string, o: any) => { list.sort((a, b) => (o.ascending ? 1 : -1) * a[k].localeCompare(b[k])); return q; },
            then: (a: any, b: any) => Promise.resolve(head ? { count: list.length, error: null } : { data: list.slice(0, max), error: null }).then(a, b) };
        return q;
    } };
    ${view.slice(start, end)}
    return { fetchEntries, state, scrollIntentRef };
}` });
const row = (id, day, parent_id = null) => ({ id, parent_id, created_at: `2026-06-${day}T10:00:00+00:00` });
const rows = [row('1', '01'), row('2', '02'), row('3', '03'), row('4', '04'), row('5', '05'), row('note', '06', '1')];
const ids = page => page.state.entries.map(e => e.id).join();
let page = harness(rows, entries.mergeEntries, entries.endOfLocalDay);
await page.fetchEntries(true); assert.equal(ids(page), '5,note'); assert.equal(page.scrollIntentRef.current, 'bottom');
await page.fetchEntries(false); assert.equal(ids(page), '3,4,5,note'); assert.equal(page.scrollIntentRef.current, 'prepend', 'older pages keep the reading position');
page = harness(rows, entries.mergeEntries, entries.endOfLocalDay);
await page.fetchEntries(true, '2026-06-02'); assert.equal(ids(page), '1,2,note', 'later notes of a loaded entry are shown'); assert.equal(page.state.newer, true);
await page.fetchEntries(false, undefined, 'down'); assert.equal(ids(page), '1,2,3,4,note', 'the note does not hide the days in between');
await page.fetchEntries(false, undefined, 'down'); assert.equal(ids(page), '1,2,3,4,5,note');
console.log('PASS logbook: tags, search, paging, reliable notebook saving, and entries, images and tasks saved completely or not at all');
