export interface DocumentDraft {
    title: string;
    content: string;
}

export type SaveStatus = 'saved' | 'saving' | 'error';

interface DocumentSaverOptions {
    save: (id: string, draft: DocumentDraft) => Promise<{ error?: string }>;
    onStatus: (id: string, status: SaveStatus) => void;
    delay?: number;
}

/**
 * Debounced saving per document. Saves of one document never overlap, so an older
 * text cannot overwrite a newer one, and a draft is kept until it has been saved.
 */
export function createDocumentSaver({ save, onStatus, delay = 1000 }: DocumentSaverOptions) {
    const pending = new Map<string, DocumentDraft>();
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const running = new Map<string, Promise<void>>();

    const clearTimer = (id: string) => {
        clearTimeout(timers.get(id));
        timers.delete(id);
    };

    const run = async (id: string) => {
        while (pending.has(id)) {
            const draft = pending.get(id)!;
            pending.delete(id);
            let failed = false;
            try {
                failed = !!(await save(id, draft)).error;
            } catch {
                failed = true;
            }
            if (failed) {
                if (!pending.has(id)) pending.set(id, draft);
                onStatus(id, 'error');
                return;
            }
        }
        onStatus(id, 'saved');
    };

    const flush = (id: string): Promise<void> => {
        clearTimer(id);
        const active = running.get(id);
        if (active) return active;
        if (!pending.has(id)) return Promise.resolve();
        const task = run(id).finally(() => running.delete(id));
        running.set(id, task);
        return task;
    };

    const schedule = (id: string, draft: DocumentDraft) => {
        pending.set(id, draft);
        onStatus(id, 'saving');
        clearTimer(id);
        timers.set(id, setTimeout(() => void flush(id), delay));
    };

    return {
        schedule,
        flush,
        flushAll: () => Promise.all([...pending.keys()].map(flush)),
        hasUnsaved: () => pending.size > 0 || running.size > 0,
        /** Stops saving a document that is about to be deleted and returns its unsaved draft. */
        async discard(id: string): Promise<DocumentDraft | undefined> {
            clearTimer(id);
            const draft = pending.get(id);
            pending.delete(id);
            await running.get(id);
            return draft;
        },
    };
}
