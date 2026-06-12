import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/server/auth';
import { requireTenantAdmin } from '@/lib/server/rbac';
import { adminSelect, eq } from '@/lib/server/tenant-api';

interface Params {
    params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, { params }: Params) {
    const user = await requireUser(request);
    const { id } = await params;
    requireTenantAdmin(user, id);

    const rows = await adminSelect<Array<{
        id: string;
        tenant_id: string;
        user_id: string;
        status: string;
        profiles?: {
            id: string;
            first_name: string;
            last_name: string;
            email: string;
        } | null;
    }>>(
        `/rest/v1/tenant_access_requests?select=id,tenant_id,user_id,status,profiles!tenant_access_requests_user_id_fkey(id,first_name,last_name,email)&${eq('tenant_id', id)}&status=eq.pending&order=created_at.asc`
    );

    return NextResponse.json(
        rows.map((row) => ({
            id: row.id,
            teamId: row.tenant_id,
            userId: row.user_id,
            status: row.status,
            user: {
                id: row.profiles?.id || row.user_id,
                firstName: row.profiles?.first_name || '',
                lastName: row.profiles?.last_name || '',
                email: row.profiles?.email || '',
            },
        }))
    );
}
