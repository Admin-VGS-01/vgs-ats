import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/server/auth';
import { adminSelect, eq } from '@/lib/server/tenant-api';
import { requireTenantAccess } from '@/lib/server/rbac';

interface Params {
    params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, { params }: Params) {
    const user = await requireUser(request);
    const { id } = await params;

    const rows = await adminSelect<Array<{
        id: string;
        slug: string;
        name: string;
        industry: string | null;
        description: string | null;
        is_discoverable: boolean;
        status: string;
        suspended_at: string | null;
        suspended_reason: string | null;
        created_by: string | null;
        created_at: string;
    }>>(`/rest/v1/tenants?select=id,slug,name,industry,description,is_discoverable,status,suspended_at,suspended_reason,created_by,created_at&${eq('id', id)}`);

    const row = rows[0];
    if (!row) return NextResponse.json({ message: 'Organization not found' }, { status: 404 });
    requireTenantAccess(user, row.id);

    return NextResponse.json({
        id: row.id,
        slug: row.slug,
        name: row.name,
        industry: row.industry,
        description: row.description,
        isDiscoverable: row.is_discoverable,
        status: row.status,
        suspendedAt: row.suspended_at,
        suspendedReason: row.suspended_reason,
        createdBy: row.created_by,
        createdAt: row.created_at,
    });
}
