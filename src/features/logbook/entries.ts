import { parseTags } from './text';

interface StoredEntry {
    id: string;
    created_at: string;
    parent_id?: string | null;
}

/** Adds or replaces entries by id and keeps the list in chronological order. */
export function mergeEntries<T extends StoredEntry>(current: T[], incoming: T[]): T[] {
    const byId = new Map(current.map(entry => [entry.id, entry]));
    incoming.forEach(entry => byId.set(entry.id, { ...byId.get(entry.id), ...entry }));
    return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/** Replies are deleted with their entry by the database, so both are selected here. */
export function isEntryOrReply(entry: StoredEntry, id: string): boolean {
    return entry.id === id || entry.parent_id === id;
}

/** The last instant of a local calendar day, for comparison with stored UTC dates. */
export function endOfLocalDay(day: string): string {
    return new Date(`${day}T23:59:59.999`).toISOString();
}

export function matchesText(texts: string[], query: string, tag: string | null): boolean {
    const needle = query.trim().toLowerCase();
    return (!needle || texts.some(text => text.toLowerCase().includes(needle)))
        && (!tag || texts.some(text => parseTags(text).includes(tag)));
}

export function getMediaUrl(file: any): string {
    return file.telegram_file_id
        ? `/api/logbook/image?file_id=${encodeURIComponent(file.telegram_file_id)}`
        : file.view_url;
}

export function isVideoFile(file: any): boolean {
    return file.type === 'video' || !!file.mime_type?.startsWith('video/') || !!file.view_url?.toLowerCase().endsWith('.mp4');
}
