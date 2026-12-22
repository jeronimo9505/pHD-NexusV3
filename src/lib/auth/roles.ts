import { createClient, getUser } from "@/lib/supabase/server";
import { Database } from "@/types/supabase";
import { SupabaseClient } from "@supabase/supabase-js";
import { cache } from "react";
import { redirect } from "next/navigation";
import { getCurrentProfile, getGroupSummary } from '@/lib/supabase/queries';
import { ALL_MODULES, isManagerRole, isModuleAllowed } from './module-permissions';

export type GroupRole = Database['public']['Tables']['group_members']['Row']['role'];
export type SystemRole = 'admin' | 'user';

export interface GroupAccess {
    /** Null when the user is not an active member. */
    role: GroupRole | null;
    /** Created the group, or was given the owner role. */
    isOwner: boolean;
    isSysAdmin: boolean;
    /** May change settings and members. The database applies the same rule. */
    canManage: boolean;
    /** May appoint, change or remove supervisors and lab managers. The database applies the same rule. */
    canAppointManagers: boolean;
}

// Deduplicated per (groupId, userId) pair within a single request.
// Both the layout and the page call getGroupRole — cache() ensures the DB
// query only executes once even if called multiple times with the same args.
const fetchGroupRole = cache(async (groupId: string, userId: string): Promise<GroupRole | null> => {
    const supabase = await createClient();
    const { data: member } = await supabase
        .from('group_members')
        .select('role, profiles(status)')
        .eq('group_id', groupId)
        .eq('user_id', userId)
        .eq('status', 'active')
        .maybeSingle();
    if (!member || member.profiles?.status === 'inactive') return null;
    return member.role;
});

/**
 * Fetches the current user's role in a specific group.
 * Accepts optional supabase client and userId to avoid redundant auth calls.
 */
export async function getGroupRole(groupId: string, supabase?: SupabaseClient, userId?: string): Promise<GroupRole | null> {
    let uid = userId;
    if (!uid) {
        const user = await getUser();
        if (!user) return null;
        uid = user.id;
    }
    return fetchGroupRole(groupId, uid);
}

/** The current user's system-level role. Deactivated users have none. */
export async function getSystemRole(): Promise<SystemRole | null> {
    const profile = await getCurrentProfile();
    if (!profile || profile.status === 'inactive') return null;
    return profile.system_role === 'admin' || profile.system_role === 'user' ? profile.system_role : null;
}

/**
 * Checks if the current user is the creator (owner) of a group.
 */
export async function isGroupOwner(groupId: string): Promise<boolean> {
    try {
        const [user, systemRole] = await Promise.all([getUser(), getSystemRole()]);
        if (!user || !systemRole) return false;
        return (await getGroupSummary(groupId)).created_by === user.id;
    } catch (e) {
        console.error("[isGroupOwner] Unexpected error:", e);
        return false;
    }
}

/** Everything a page or action needs to decide what the current user may do in a group. */
export async function getGroupAccess(groupId: string): Promise<GroupAccess> {
    const [role, systemRole, isCreator] = await Promise.all([getGroupRole(groupId), getSystemRole(), isGroupOwner(groupId)]);
    const isSysAdmin = systemRole === 'admin';
    const isOwner = isCreator || role === 'owner';
    return { role, isOwner, isSysAdmin, canManage: isOwner || isSysAdmin || isManagerRole(role), canAppointManagers: isOwner || isSysAdmin };
}

/**
 * Opens a module page only for roles that have it enabled in the group settings.
 * This controls navigation; access to the data itself depends on RLS.
 */
export async function requireModule(groupId: string, moduleId: string): Promise<GroupAccess> {
    const access = await getGroupAccess(groupId);
    if (!access.role) redirect('/dashboard?noredirect=true');
    const { visible_modules: visibleModules } = await getGroupSummary(groupId);
    const allowed = (id: string) => isModuleAllowed({ ...access, moduleId: id, visibleModules });
    if (!allowed(moduleId)) {
        const fallback = ALL_MODULES.find(module => allowed(module.id));
        redirect(fallback ? `/${groupId}/${fallback.id}` : '/dashboard?noredirect=true');
    }
    return access;
}
