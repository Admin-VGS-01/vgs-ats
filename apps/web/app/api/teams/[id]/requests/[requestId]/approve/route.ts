import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/server/auth';
import { requireTenantAdmin } from '@/lib/server/rbac';
import { adminInsert, adminPatch, adminSelect, assignTenantRole, eq } from '@/lib/server/tenant-api';

interface Params {
    params: Promise<{ id: string; requestId: string }>;
}

export async function POST(request: NextRequest, { params }: Params) {
    const user = await requireUser(request);
    const { id, requestId } = await params;
    requireTenantAdmin(user, id);

    const requests = await adminSelect<Array<{ id: string; user_id: string; tenant_id: string; status: string }>>(
        `/rest/v1/tenant_access_requests?select=id,user_id,tenant_id,status&${eq('id', requestId)}&${eq('tenant_id', id)}&status=eq.pending`
    );
    const accessRequest = requests[0];
    if (!accessRequest) {
        return NextResponse.json({ message: 'Request not found' }, { status: 404 });
    }

    await adminInsert(
        '/rest/v1/tenant_memberships',
        {
            user_id: accessRequest.user_id,
            tenant_id: id,
            role: 'viewer',
        },
        'resolution=merge-duplicates,return=minimal'
    );

    const recruiterRoles = await adminSelect<Array<{ id: string }>>(
        `/rest/v1/tenant_roles?select=id&${eq('tenant_id', id)}&slug=eq.recruiter`
    );
    if (recruiterRoles[0]) {
        await assignTenantRole(id, accessRequest.user_id, recruiterRoles[0].id, user.id);
    }

    await adminPatch(
        `/rest/v1/tenant_access_requests?${eq('id', requestId)}&${eq('tenant_id', id)}`,
        {
            status: 'approved',
            updated_at: new Date().toISOString(),
        },
        'return=minimal'
    );

    return NextResponse.json({ ok: true });
}
