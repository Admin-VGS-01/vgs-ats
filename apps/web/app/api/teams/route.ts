import { NextRequest, NextResponse } from 'next/server';
import { requireSystemRole, requireUser, randomId } from '@/lib/server/auth';
import {
    adminInsert,
    adminSelect,
    assignTenantRole,
    createTenantSettings,
    provisionTenantRoles,
    slugify,
} from '@/lib/server/tenant-api';

function json(data: unknown, status = 200) {
    return NextResponse.json(data, { status });
}

export async function GET(request: NextRequest) {
    const user = await requireUser(request);
    const rows = await adminSelect<Array<{
        id: string;
        name: string;
        slug: string;
        industry: string | null;
        description: string | null;
        is_discoverable: boolean;
        status: string;
        suspended_at: string | null;
    }>>('/rest/v1/tenants?select=id,name,slug,industry,description,is_discoverable,status,suspended_at&order=created_at.desc');

    return json(
        rows
            .filter((row) => user.systemRole === 'master_admin' || user.memberships.some((membership) => membership.tenantId === row.id) || (row.is_discoverable && row.status === 'active' && !row.suspended_at))
            .map((row) => ({
                id: row.id,
                name: row.name,
                slug: row.slug,
                industry: row.industry,
                description: row.description,
                isDiscoverable: row.is_discoverable,
                status: row.status,
            }))
    );
}

export async function POST(request: NextRequest) {
    const user = await requireUser(request);
    requireSystemRole(user, ['master_admin']);

    const body = await request.json().catch(() => ({}));
    const tenantId = randomId();
    const tenantSlug = slugify(String(body.slug || body.name || `organization-${Date.now()}`));

    const tenants = await adminInsert<Array<{
        id: string;
        slug: string;
        name: string;
        industry: string | null;
        description: string | null;
        is_discoverable: boolean;
        status: string;
        created_by: string | null;
        created_at: string;
    }>>(
        '/rest/v1/tenants',
        {
            id: tenantId,
            slug: tenantSlug,
            name: String(body.name || 'Untitled Organization'),
            industry: body.industry || null,
            description: body.description || null,
            is_discoverable: body.isDiscoverable ?? true,
            created_by: user.id,
        }
    );

    await createTenantSettings(tenantId);
    const roles = await provisionTenantRoles(tenantId, user.id);

    await adminInsert(
        '/rest/v1/tenant_memberships',
        {
            user_id: user.id,
            tenant_id: tenantId,
            role: 'owner',
        },
        'resolution=merge-duplicates,return=minimal'
    );

    const adminRole = roles.find((role) => role.slug === 'admin');
    if (adminRole) {
        await assignTenantRole(tenantId, user.id, adminRole.id, user.id);
    }

    const tenant = tenants[0];
    return json(
        {
            id: tenant.id,
            slug: tenant.slug,
            name: tenant.name,
            industry: tenant.industry,
            description: tenant.description,
            isDiscoverable: tenant.is_discoverable,
            status: tenant.status,
            createdBy: tenant.created_by,
            createdAt: tenant.created_at,
        },
        201
    );
}
