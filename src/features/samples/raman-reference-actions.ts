'use server';

import { createClient, getUser } from '@/lib/supabase/server';

async function access(groupId: string) {
    const client = await createClient();
    const user = await getUser();
    if (!user) throw new Error('Sign in before syncing Raman references');
    const { data, error } = await client.from('group_members').select('id')
        .eq('group_id', groupId).eq('user_id', user.id).eq('status', 'active').maybeSingle();
    if (error || !data) throw new Error('Active group membership is required');
    return { client, userId: user.id };
}

// Only identifiers: this runs in the background, and each job carries a whole spectrum.
export async function getPendingRamanReferencesAction(groupId: string): Promise<{ data?: { id: string; jobId: string | null }[]; error?: string }> {
    try {
        const { client, userId } = await access(groupId);
        const { data, error } = await client.from('sample_characterizations')
            .select('id, jobId:data->raman_drive_sync->>job_id, samples!inner(group_id)').eq('samples.group_id', groupId).eq('type', 'Raman')
            .eq('data->raman_drive_sync->>status', 'pending').eq('data->raman_drive_sync->>owner_id', userId).order('id').limit(50);
        if (error) return { error: error.message };
        return { data: (data || []).map(row => ({ id: row.id, jobId: row.jobId as string | null })) };
    } catch { return { error: 'Could not read pending Raman references' }; }
}

/** The complete job, read only when it is about to be uploaded. */
export async function getRamanReferenceJobAction(groupId: string, id: string): Promise<{ job?: any; error?: string }> {
    try {
        const { client, userId } = await access(groupId);
        const { data, error } = await client.from('sample_characterizations')
            .select('job:data->raman_drive_sync, samples!inner(group_id)').eq('samples.group_id', groupId).eq('id', id).maybeSingle();
        if (error) return { error: error.message };
        const job = data?.job as { owner_id?: string; status?: string } | null | undefined;
        return job?.status === 'pending' && job.owner_id === userId ? { job } : {};
    } catch { return { error: 'Could not read the pending Raman reference' }; }
}

// Lock and merge inside Postgres: never put the spectrum snapshot in a URL.
export async function updateRamanReferenceSyncAction(input: {
    groupId: string; id: string; jobId: string; fileId: string; complete?: boolean;
}): Promise<{ fileId?: string; stale?: boolean; error?: string }> {
    if (!/^[\w-]{1,200}$/.test(input.fileId) || !/^[\w-]{1,100}$/.test(input.jobId)) return { error: 'Invalid reference identifier' };
    try {
        const { client } = await access(input.groupId);
        const { data, error } = await (client as any).rpc('update_raman_reference_sync_safe', {
            p_group_id: input.groupId, p_id: input.id, p_job_id: input.jobId,
            p_file_id: input.fileId, p_complete: Boolean(input.complete)
        });
        if (error) return { error: error.message };
        return data as { fileId?: string; stale?: boolean };
    } catch { return { error: 'Could not confirm the Raman reference in Supabase' }; }
}
