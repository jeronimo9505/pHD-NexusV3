import { AdminPanel } from "@/features/admin/components/admin-panel";
import { getAdminSnapshotAction } from '@/features/admin/actions';
import { getSystemRole } from '@/lib/auth/roles';
import { redirect } from 'next/navigation';
import { getUser } from '@/lib/supabase/server';

export default async function AdminPage() {
    if (await getSystemRole() !== 'admin') redirect('/dashboard');
    const [initialData, user] = await Promise.all([getAdminSnapshotAction(), getUser()]);
    return <AdminPanel initialData={initialData} currentUserId={user?.id ?? ''} />;
}
