import { createClient, getUser } from "@/lib/supabase/server";
import { MemberRow } from "./member-row";
import { GroupMember } from "../types";

export async function MemberList({
    groupId,
    canManage,
    canAppointManagers,
    ownerId
}: {
    groupId: string;
    canManage: boolean;
    canAppointManagers: boolean;
    ownerId: string | null;
}) {
    const supabase = await createClient();
    const user = await getUser();

    // Fetch members with profile data
    const { data: members, error } = await supabase
        .from('group_members')
        .select(`
            *,
            profiles (
                full_name,
                email,
                avatar_url
            )
        `)
        .eq('group_id', groupId)
        .order('role', { ascending: false }); // simple ordering

    if (error) return <div className="p-4 text-red-600">Members could not be loaded. Reload the page to try again.</div>;
    if (!members) return <div className="p-4 text-slate-500">No members found.</div>;

    return (
        <div className="bg-white rounded-lg border overflow-hidden">
            <div className="bg-slate-50 px-4 py-3 border-b flex justify-between items-center">
                <h3 className="font-medium text-slate-700">Members ({members.length})</h3>
                {/* Could add invite button here */}
            </div>
            <div>
                {members.map((member: any) => (
                    <MemberRow
                        key={member.id}
                        member={member}
                        currentUserId={user?.id!}
                        canManage={canManage}
                        canAppointManagers={canAppointManagers}
                        isOwner={member.role === 'owner' || member.user_id === ownerId}
                    />
                ))}
            </div>
        </div>
    );
}
