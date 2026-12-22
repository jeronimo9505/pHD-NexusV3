import { createClient, getUser } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import LogbookView from "@/features/logbook/components/LogbookView";
import type { SupabaseClient } from '@supabase/supabase-js';
import { getGroupRole, requireModule } from '@/lib/auth/roles';

interface PageProps {
    params: Promise<{ groupId: string }>;
}

export const metadata = {
    title: "Logbook | PHD Nexus",
    description: "Your personal research logbook connected with Telegram",
};

export default async function LogbookPage({ params }: PageProps) {
    const { groupId } = await params;
    await requireModule(groupId, 'logbook');
    const [user, role] = await Promise.all([getUser(), getGroupRole(groupId)]);
    if (!user) redirect('/login');
    if (!role) redirect('/dashboard');

    const supabase = await createClient();
    const [entriesResult, tasksResult] = await Promise.all([
        (supabase as SupabaseClient).from('logbook_entries').select('*')
            .eq('group_id', groupId).order('created_at', { ascending: false }).limit(50),
        supabase.from('tasks').select('id, status').eq('group_id', groupId),
    ]);

    return (
        <div className="h-full flex flex-col">
            <LogbookView 
                key={groupId}
                groupId={groupId} 
                userId={user.id} 
                initialEntries={entriesResult.error ? undefined : entriesResult.data ?? []}
                initialTasks={tasksResult.error ? undefined : tasksResult.data ?? []}
            />
        </div>
    );
}
