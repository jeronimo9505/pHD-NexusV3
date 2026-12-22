import { createClient, getUser } from "@/lib/supabase/server";
import { getGroupAccess } from "@/lib/auth/roles";
import { redirect } from "next/navigation";
import { EditGroupForm } from "@/features/groups/components/edit-group-form";
import { MemberList } from "@/features/groups/components/member-list";
import { DriveSettingsForm } from "@/features/groups/components/drive-settings-form";
import { AISettingsForm } from "@/features/groups/components/ai-settings-form";
import { InviteMemberForm } from "@/features/groups/components/invite-member-form";
import { Settings, Users, HardDrive, Key, UserPlus, Info, Clock, Sparkles, SlidersHorizontal } from "lucide-react";
import { PendingRequests } from "@/features/groups/components/pending-requests";
import { RoleModulesConfig } from "@/features/groups/components/role-modules-config";

export default async function GroupSettingsPage({
    params,
}: {
    params: Promise<{ groupId: string }>;
}) {
    const { groupId } = await params;

    // All members can access settings now
    const [{ role, canManage, canAppointManagers }, supabase, user] = await Promise.all([getGroupAccess(groupId), createClient(), getUser()]);
    if (!role) {
        redirect(`/dashboard`);
    }

    const { data: group } = await supabase.from('groups').select('*').eq('id', groupId).single();
    if (!group) return <div>Group not found</div>;

    const isCreator = group.created_by === user?.id;
    const driveSettings = group.drive_settings as { clientId?: string; apiKey?: string; folderId?: string } | undefined;
    // The key itself is never sent to the browser.
    const aiSettings = group.ai_settings as { geminiApiKey?: string; model?: string } | null;

    // Fetch pending join requests (only for managers)
    const pendingMembers = canManage ? await (async () => {
        const { data } = await supabase
            .from('group_members')
            .select('id, user_id, role, created_at, profiles(full_name, email)')
            .eq('group_id', groupId)
            .eq('status', 'pending');
        return (data ?? []) as any[];
    })() : [];

    return (
        <div className="h-full overflow-y-auto">
            <div className="max-w-4xl mx-auto px-8 py-8 space-y-10">
                {/* Header */}
                <div>
                    <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-3">
                        <div className="w-10 h-10 bg-slate-100 rounded-xl flex items-center justify-center">
                            <Settings size={20} className="text-slate-600" />
                        </div>
                        Group Settings
                    </h1>
                    <p className="text-slate-500 mt-1 ml-[52px]">
                        {canManage ? 'Manage your group, team, and integrations.' : 'View group information, team members, and configure local desktop settings.'}
                    </p>
                </div>

                {/* General Info — Admin only */}
                {canManage && (
                    <section className="space-y-4">
                        <div className="flex items-center gap-2">
                            <Info size={18} className="text-blue-600" />
                            <h2 className="text-lg font-semibold text-slate-900">General Information</h2>
                        </div>
                        <div className="bg-white p-6 rounded-xl border border-slate-200">
                            <EditGroupForm
                                group={{ id: group.id, name: group.name, description: group.description, logbook_is_private: group.logbook_is_private ?? false }}
                                canChangePrivacy={isCreator}
                            />
                        </div>
                    </section>
                )}

                {/* Access Code — visible to admin/owner */}
                {canManage && (
                    <section className="space-y-4">
                        <div className="flex items-center gap-2">
                            <Key size={18} className="text-emerald-600" />
                            <h2 className="text-lg font-semibold text-slate-900">Access Code</h2>
                        </div>
                        <div className="bg-white p-6 rounded-xl border border-slate-200">
                            <p className="text-sm text-slate-500 mb-3">Share this code to invite new members to join directly.</p>
                            <div className="bg-slate-900 text-white p-4 rounded-lg font-mono text-center text-2xl tracking-widest w-fit min-w-[200px]">
                                {group.code}
                            </div>
                        </div>
                    </section>
                )}

                {/* Invite Members — Admin only */}
                {canManage && (
                    <section className="space-y-4">
                        <div className="flex items-center gap-2">
                            <UserPlus size={18} className="text-violet-600" />
                            <h2 className="text-lg font-semibold text-slate-900">Invite Members</h2>
                        </div>
                        <InviteMemberForm groupId={groupId} />
                    </section>
                )}

                {/* Pending Join Requests — Admin/Manager only */}
                {canManage && (
                    <section className="space-y-4">
                        <div className="flex items-center gap-2">
                            <Clock size={18} className="text-amber-500" />
                            <h2 className="text-lg font-semibold text-slate-900">Pending Join Requests</h2>
                        </div>
                        <PendingRequests groupId={groupId} pending={pendingMembers} />
                    </section>
                )}

                {/* Module Permissions by Role — Admin/Manager only */}
                {canManage && (
                    <section className="space-y-4">
                        <div className="flex items-center gap-2">
                            <SlidersHorizontal size={18} className="text-blue-600" />
                            <div>
                                <h2 className="text-lg font-semibold text-slate-900">Module Visibility by Role</h2>
                                <p className="text-xs text-slate-500">Choose which modules each role can open in this group.</p>
                            </div>
                        </div>
                        <div className="bg-white p-6 rounded-xl border border-slate-200">
                            <RoleModulesConfig groupId={groupId} initialVisibleModules={group.visible_modules} />
                        </div>
                    </section>
                )}
                <section className="space-y-4">
                    <div className="flex items-center gap-2">
                        <Users size={18} className="text-indigo-600" />
                        <h2 className="text-lg font-semibold text-slate-900">Team Members</h2>
                    </div>
                    <MemberList groupId={groupId} canManage={canManage} canAppointManagers={canAppointManagers} ownerId={group.created_by} />
                </section>

                {/* Nexus AI Integration — Admin/Owner/SystemAdmin only */}
                {canManage && (
                    <section className="space-y-4">
                        <div className="flex items-center gap-2">
                            <Sparkles size={18} className="text-indigo-600" />
                            <h2 className="text-lg font-semibold text-slate-900">Nexus AI Integration</h2>
                        </div>
                        <AISettingsForm groupId={groupId} hasApiKey={!!aiSettings?.geminiApiKey} model={aiSettings?.model} />
                    </section>
                )}

                {/* Local Desktop Settings (all users with Settings access) & Google Drive Cloud Settings (Admin/Owner/SystemAdmin) */}
                <section className="space-y-4">
                    <div className="flex items-center gap-2">
                        <HardDrive size={18} className="text-amber-600" />
                        <h2 className="text-lg font-semibold text-slate-900">
                            {canManage ? 'Google Drive Integration' : 'Local Desktop Settings'}
                        </h2>
                    </div>
                    <DriveSettingsForm
                        groupId={groupId}
                        canManageCloud={canManage}
                        initialSettings={canManage ? driveSettings : undefined}
                    />
                </section>
            </div>
        </div>
    );
}
