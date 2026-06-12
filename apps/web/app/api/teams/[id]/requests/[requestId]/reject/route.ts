import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/server/auth';
import { requireTenantAdmin } from '@/lib/server/rbac';
import { adminPatch, eq } from '@/lib/server/tenant-api';

interface Params {
    params: Promise<{ id: string; requestId: string }>;
}

export async function POST(request: NextRequest, { params }: Params) {
    const user = await requireUser(request);
    const { id, requestId } = await params;
    requireTenantAdmin(user, id);

    await adminPatch(
        `/rest/v1/tenant_access_requests?${eq('id', requestId)}&${eq('tenant_id', id)}`,
        {
            status: 'rejected',
            updated_at: new Date().toISOString(),
        },
        'return=minimal'
    );

    return NextResponse.json({ ok: true });
}
