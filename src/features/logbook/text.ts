export const HASHTAG_PATTERN = '#[\\w\\u00C0-\\u017F]+';

/** Lowercase tags without the leading #. Mirrored in the Telegram Edge Function. */
export function parseTags(text: string): string[] {
    const matches = text.match(new RegExp(HASHTAG_PATTERN, 'g')) || [];
    return [...new Set(matches.map(tag => tag.slice(1).toLowerCase()))];
}

export function parseLinks(text: string): Array<{ type: string; ref: string; label: string }> {
    // Spanish keywords are part of the message format users already type.
    const pattern = /\[(muestra|tarea|reporte|sample|task|report):([\w-]+)\]/gi;
    return [...text.matchAll(pattern)].map(match => ({
        type: match[1].toLowerCase(),
        ref: match[2],
        label: `${match[1]}: ${match[2]}`,
    }));
}
