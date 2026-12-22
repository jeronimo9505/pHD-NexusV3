'use server';

import { createClient, getUser } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { redirect } from "next/navigation";
import { getGroupAccess, getSystemRole } from "@/lib/auth/roles";
import { GROUP_ROLES, isManagerRole, isValidPermissionList } from "@/lib/auth/module-permissions";
import { Database, Json } from "@/types/supabase";

interface ActionResult { error?: string; success?: boolean }

const NOT_MANAGER: { error: string; success?: undefined; data?: undefined } = { error: 'You do not have permission to manage this group' };

const NOT_OWNER = { error: 'Only the group owner can appoint, change or remove supervisors and lab managers' };

async function requireManager(groupId: string) {
    const [access, user] = await Promise.all([getGroupAccess(groupId), getUser()]);
    return user && access.canManage ? access : null;
}

/** Supervisors and lab managers are changed only by the owner or a system administrator. */
async function isProtectedManager(groupId: string, userId: string) {
    const supabase = await createClient();
    const { data } = await supabase.from('group_members').select('role').eq('group_id', groupId).eq('user_id', userId).maybeSingle();
    return isManagerRole(data?.role);
}

/** An update blocked by the database returns no error and no rows, so the row is checked. */
async function updateGroup(groupId: string, values: Database['public']['Tables']['groups']['Update']): Promise<ActionResult> {
    const supabase = await createClient();
    const { data, error } = await supabase.from('groups').update(values).eq('id', groupId).select('id');
    if (error) return { error: error.message };
    if (!data.length) return NOT_MANAGER;
    revalidatePath(`/${groupId}`, 'layout');
    return { success: true };
}

// Schemas
const createGroupSchema = z.object({
    name: z.string().min(3),
    description: z.string().optional(),
});

const joinGroupSchema = z.object({
    code: z.string().min(4),
});

export async function createGroupAction(formData: FormData) {
    const supabase = await createClient();
    const rawData = {
        name: formData.get('name'),
        description: formData.get('description'),
    };

    const validation = createGroupSchema.safeParse(rawData);

    if (!validation.success) {
        return { error: 'Validation failed' };
    }

    const user = await getUser();
    if (!user) return { error: 'Unauthorized' };
    if (await getSystemRole() !== 'admin') return { error: 'Only system administrators can create groups' };

    const code = crypto.randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase();

    const { data: group, error } = await supabase.from('groups').insert({
        name: validation.data.name,
        description: validation.data.description,
        created_by: user.id,
        code: code,
    }).select().single();

    if (error) {
        console.error(error);
        return { error: error.message };
    }

    const { error: memberError } = await supabase.from('group_members').insert({
        group_id: group.id,
        user_id: user.id,
        role: 'owner',
        status: 'active'
    });

    if (memberError) {
        // Do not leave a group without members behind.
        await supabase.from('groups').delete().eq('id', group.id);
        return { error: 'Failed to add owner to group' };
    }

    redirect(`/${group.id}/dashboard`);
}

export async function joinGroupAction(formData: FormData) {
    const supabase = await createClient();
    const code = formData.get('code');

    const validation = joinGroupSchema.safeParse({ code });
    if (!validation.success) return { error: 'Invalid code' };

    const user = await getUser();
    if (!user) return { error: 'Unauthorized' };

    // Non-members cannot read group rows, so look the code up in the public directory.
    const { data: directory, error: directoryError } = await supabase.rpc('list_group_directory');
    if (directoryError) return { error: directoryError.message };
    const group = directory.find(item => item.code === validation.data.code);

    if (!group) return { error: 'Group not found' };

    // Check if already member
    const { data: existing } = await supabase.from('group_members')
        .select('id')
        .eq('group_id', group.id)
        .eq('user_id', user.id)
        .single();

    if (existing) return { error: 'Already a member' };

    const { error } = await supabase.from('group_members').insert({
        group_id: group.id,
        user_id: user.id,
        role: 'student',
        status: 'pending'
    });

    if (error) return { error: error.message };
    revalidatePath('/dashboard');
    return { success: true, groupId: group.id };
}


// Settings Actions

const updateGroupSchema = z.object({
    groupId: z.string(),
    name: z.string().min(3),
    description: z.string().optional(),
    logbook_is_private: z.boolean().optional(),
});

export async function updateGroupAction(formData: FormData): Promise<ActionResult> {
    const rawData = {
        groupId: formData.get('groupId'),
        name: formData.get('name'),
        description: formData.get('description'),
        logbook_is_private: formData.get('logbook_is_private') === 'true',
    };

    const validation = updateGroupSchema.safeParse(rawData);
    if (!validation.success) return { error: 'Validation failed' };

    const access = await requireManager(validation.data.groupId);
    if (!access) return NOT_MANAGER;

    return updateGroup(validation.data.groupId, {
        name: validation.data.name,
        description: validation.data.description,
        // Only the creator reads a private logbook, so only the creator can open it.
        ...(formData.has('logbook_is_private') && { logbook_is_private: validation.data.logbook_is_private }),
    });
}

const updateRoleSchema = z.object({
    groupId: z.string(),
    userId: z.string(),
    role: z.enum(GROUP_ROLES),
});

export async function updateMemberRoleAction(formData: FormData): Promise<ActionResult> {
    const supabase = await createClient();
    const rawData = {
        groupId: formData.get('groupId'),
        userId: formData.get('userId'),
        role: formData.get('role'),
    };

    const validation = updateRoleSchema.safeParse(rawData);
    if (!validation.success) return { error: 'Validation failed' };

    const access = await requireManager(validation.data.groupId);
    if (!access) return NOT_MANAGER;
    if (!access.canAppointManagers && (isManagerRole(validation.data.role) || await isProtectedManager(validation.data.groupId, validation.data.userId))) return NOT_OWNER;

    const { data, error } = await supabase.from('group_members')
        .update({ role: validation.data.role })
        .eq('group_id', validation.data.groupId)
        .eq('user_id', validation.data.userId)
        .select('id');

    if (error) return { error: error.message };
    if (!data.length) return { error: 'This member could not be changed' };

    revalidatePath(`/${validation.data.groupId}/settings`);
    return { success: true };
}

export async function removeMemberAction(formData: FormData): Promise<ActionResult> {
    const supabase = await createClient();
    const groupId = formData.get('groupId') as string;
    const userId = formData.get('userId') as string;

    if (!groupId || !userId) return { error: 'Missing data' };

    const access = await requireManager(groupId);
    if (!access) return NOT_MANAGER;
    if (!access.canAppointManagers && await isProtectedManager(groupId, userId)) return NOT_OWNER;

    const { data, error } = await supabase.from('group_members')
        .delete()
        .eq('group_id', groupId)
        .eq('user_id', userId)
        .select('id');

    if (error) return { error: error.message };
    if (!data.length) return { error: 'This member could not be removed' };

    revalidatePath(`/${groupId}/settings`);
    return { success: true };
}

// Drive Settings Actions
const driveSettingsSchema = z.object({
    groupId: z.string(),
    clientId: z.string().min(1, "Client ID is required"),
    apiKey: z.string().min(1, "API Key is required"),
    folderId: z.string().min(1, "Folder ID is required"),
    reportFolderId: z.string().optional(),
    meetingFolderId: z.string().optional(),
    pptFolderId: z.string().optional(),
    sampleFolderId: z.string().optional(),
    logbookFolderId: z.string().optional(),
    calendarId: z.string().optional(),
});

export async function updateDriveSettingsAction(formData: FormData): Promise<ActionResult> {
    const rawData = {
        groupId: formData.get('groupId'),
        clientId: formData.get('clientId'),
        apiKey: formData.get('apiKey'),
        folderId: formData.get('folderId'),
        reportFolderId: formData.get('reportFolderId'),
        meetingFolderId: formData.get('meetingFolderId'),
        pptFolderId: formData.get('pptFolderId'),
        sampleFolderId: formData.get('sampleFolderId'),
        logbookFolderId: formData.get('logbookFolderId'),
        calendarId: formData.get('calendarId'),
    };

    const validation = driveSettingsSchema.safeParse(rawData);
    if (!validation.success) return { error: 'Validation failed' };

    const { groupId, ...settings } = validation.data;
    if (!await requireManager(groupId)) return NOT_MANAGER;
    return updateGroup(groupId, { drive_settings: settings });
}

// AI Settings Actions
const aiSettingsSchema = z.object({
    groupId: z.string(),
    geminiApiKey: z.string().trim(),
    model: z.string().trim().min(1, 'Gemini model ID is required'),
});

export async function updateAISettingsAction(formData: FormData): Promise<ActionResult> {
    const supabase = await createClient();
    const rawData = {
        groupId: formData.get('groupId'),
        geminiApiKey: formData.get('geminiApiKey'),
        model: formData.get('model'),
    };

    const validation = aiSettingsSchema.safeParse(rawData);
    if (!validation.success) return { error: 'Validation failed' };

    const { groupId, geminiApiKey, model } = validation.data;
    if (!await requireManager(groupId)) return NOT_MANAGER;

    // The form never receives the saved key; an empty field keeps it.
    const { data: group, error } = await supabase.from('groups').select('ai_settings').eq('id', groupId).single();
    if (error) return { error: error.message };
    const saved = (group.ai_settings ?? {}) as { [key: string]: Json | undefined };
    if (!geminiApiKey && !saved.geminiApiKey) return { error: 'Gemini API Key is required' };

    return updateGroup(groupId, { ai_settings: { ...saved, model, ...(geminiApiKey && { geminiApiKey }) } });
}

// ─── SEARCH PLATFORM USERS (for invite) ──────────────────────────
type UserSearchResult = { error: string; data?: undefined }
    | { error?: undefined; data: { id: string; full_name: string | null; email: string; avatar_url: string | null }[] };

export async function searchPlatformUsersAction(searchQuery: string, groupId: string): Promise<UserSearchResult> {
    const supabase = await createClient();
    if (!await requireManager(groupId)) return NOT_MANAGER;

    // Get existing group member IDs
    const { data: existingMembers } = await supabase
        .from('group_members')
        .select('user_id')
        .eq('group_id', groupId);

    const existingIds = (existingMembers || []).map(m => m.user_id);

    // Commas, quotes and wildcards have a meaning in the filter below.
    const term = searchQuery.replace(/[,()"\\%*]/g, ' ').trim();
    if (term.length < 2) return { data: [] };

    // Search profiles (by name or email) excluding existing members
    const { data: profiles, error } = await supabase
        .from('profiles')
        .select('id, full_name, email, avatar_url')
        .or(`full_name.ilike.%${term}%,email.ilike.%${term}%`)
        .not('id', 'in', `(${existingIds.length > 0 ? existingIds.join(',') : '00000000-0000-0000-0000-000000000000'})`)
        .limit(10);

    if (error) return { error: error.message };
    return { data: profiles || [] };
}

// ─── INVITE MEMBER TO GROUP ──────────────────────────────────────
export async function inviteMemberAction(groupId: string, targetUserId: string): Promise<ActionResult> {
    const supabase = await createClient();
    if (!await requireManager(groupId)) return NOT_MANAGER;

    // Check not already a member
    const { data: existing } = await supabase.from('group_members')
        .select('id')
        .eq('group_id', groupId)
        .eq('user_id', targetUserId)
        .single();

    if (existing) return { error: 'User is already a member of this group' };

    const { error } = await supabase.from('group_members').insert({
        group_id: groupId,
        user_id: targetUserId,
        role: 'student',
        status: 'active',
    });

    if (error) return { error: error.message };

    revalidatePath(`/${groupId}/settings`);
    return { success: true };
}

// ─── DEFAULT GROUP PREFERENCE ─────────────────────────────────────
export async function setDefaultGroupAction(groupId: string) {
    const supabase = await createClient();
    const user = await getUser();
    if (!user) return { error: 'Unauthorized' };

    const { error } = await supabase
        .from('profiles')
        .update({ default_group_id: groupId } as any)
        .eq('id', user.id);

    if (error) return { error: error.message };
    revalidatePath('/dashboard');
    return { success: true };
}

export async function clearDefaultGroupAction() {
    const supabase = await createClient();
    const user = await getUser();
    if (!user) return { error: 'Unauthorized' };

    const { error } = await supabase
        .from('profiles')
        .update({ default_group_id: null } as any)
        .eq('id', user.id);

    if (error) return { error: error.message };
    revalidatePath('/dashboard');
    return { success: true };
}

// ─── GROUP DISCOVERY ──────────────────────────────────────────────
export async function getAllGroupsAction() {
    const supabase = await createClient();
    const user = await getUser();
    if (!user) return { error: 'Unauthorized', data: [] };

    // The directory exposes no settings, keys or emails to non-members.
    const [{ data: groups, error }, { data: memberships, error: membershipError }] = await Promise.all([
        supabase.rpc('list_group_directory'),
        supabase
        .from('group_members')
        .select('group_id, status')
        .eq('user_id', user.id),
    ]);

    if (error || membershipError) return { error: (error || membershipError)!.message, data: [] };

    const membershipMap = new Map(memberships?.map(m => [m.group_id, m.status]) ?? []);

    const enriched = (groups ?? []).map(g => ({
        id: g.id,
        name: g.name,
        description: g.description ?? undefined,
        code: g.code,
        created_by: g.created_by,
        owner_name: g.owner_name || 'Unknown',
        memberStatus: (membershipMap.get(g.id) ?? null) as 'active' | 'pending' | null,
    }));

    return { data: enriched };
}

// ─── REQUEST TO JOIN ──────────────────────────────────────────────
export async function requestJoinGroupAction(groupId: string) {
    const supabase = await createClient();
    const user = await getUser();
    if (!user) return { error: 'Unauthorized' };

    // Check not already member/pending
    const { data: existing } = await supabase
        .from('group_members')
        .select('id, status')
        .eq('group_id', groupId)
        .eq('user_id', user.id)
        .single();

    if (existing) {
        return { error: existing.status === 'pending' ? 'Request already sent' : 'Already a member' };
    }

    const { error } = await supabase.from('group_members').insert({
        group_id: groupId,
        user_id: user.id,
        role: 'student',
        status: 'pending',
    });

    if (error) return { error: error.message };
    revalidatePath('/dashboard');
    return { success: true };
}

// ─── APPROVE / REJECT JOIN REQUEST ────────────────────────────────
export async function approveJoinRequestAction(memberId: string, groupId: string): Promise<ActionResult> {
    const supabase = await createClient();
    if (!await requireManager(groupId)) return NOT_MANAGER;

    const { data, error } = await supabase
        .from('group_members')
        .update({ status: 'active' })
        .eq('id', memberId)
        .eq('group_id', groupId)
        .eq('status', 'pending')
        .select('id');

    if (error) return { error: error.message };
    if (!data.length) return { error: 'This request is no longer pending' };
    revalidatePath(`/${groupId}/settings`);
    return { success: true };
}

export async function rejectJoinRequestAction(memberId: string, groupId: string): Promise<ActionResult> {
    const supabase = await createClient();
    if (!await requireManager(groupId)) return NOT_MANAGER;

    const { data, error } = await supabase
        .from('group_members')
        .delete()
        .eq('id', memberId)
        .eq('group_id', groupId)
        .eq('status', 'pending')
        .select('id');

    if (error) return { error: error.message };
    if (!data.length) return { error: 'This request is no longer pending' };
    revalidatePath(`/${groupId}/settings`);
    return { success: true };
}

export async function updateGroupModulesAction(groupId: string, visibleModules: string[]): Promise<ActionResult> {
    if (!isValidPermissionList(visibleModules)) return { error: 'Invalid module configuration' };
    if (!await requireManager(groupId)) return NOT_MANAGER;
    const result = await updateGroup(groupId, { visible_modules: visibleModules });
    revalidatePath('/admin');
    return result;
}
