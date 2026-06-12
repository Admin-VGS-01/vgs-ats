import { NextRequest, NextResponse } from 'next/server';
import { requireUser, randomId } from '@/lib/server/auth';
import { adminInsert, adminSelect, eq } from '@/lib/server/tenant-api';

interface Params {
    params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: Params) {
    const user = await requireUser(request);
    const { id } = await params;

    const tenantRows = await adminSelect<Array<{ id: string; status: string; is_discoverable: boolean; suspended_at: string | null }>>(
        `/rest/v1/tenants?select=id,status,is_discoverable,suspended_at&${eq('id', id)}`
    );
    const tenant = tenantRows[0];

    if (!tenant || tenant.status !== 'active' || !tenant.is_discoverable || tenant.suspended_at) {
        return NextResponse.json({ message: 'Organization is not available for access requests' }, { status: 404 });
    }

    if (user.memberships.some((membership) => membership.tenantId === id)) {
        return NextResponse.json({ message: 'Already a member' }, { status: 400 });
    }

    await adminInsert(
        '/rest/v1/tenant_access_requests',
        {
            id: randomId(),
            user_id: user.id,
            tenant_id: id,
            status: 'pending',
        },
        'resolution=merge-duplicates,return=minimal'
    );

    return NextResponse.json({ ok: true }, { status: 201 });
}
