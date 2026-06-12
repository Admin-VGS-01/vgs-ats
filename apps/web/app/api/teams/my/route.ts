import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/server/auth';

export async function GET(request: NextRequest) {
    const user = await requireUser(request);

    return NextResponse.json(
        user.memberships.map((membership) => {
            const authorization = user.authorizations.find((item) => item.tenantId === membership.tenantId);
            return {
                id: membership.tenantId,
                name: membership.tenantName,
                slug: membership.tenantSlug,
                industry: null,
                description: null,
                role: authorization?.assignedRole?.name || membership.membershipRole,
                roleSlug: authorization?.assignedRole?.slug || membership.membershipRole,
                membershipRole: membership.membershipRole,
                isDiscoverable: false,
                status: membership.tenantStatus,
            };
        })
    );
}
