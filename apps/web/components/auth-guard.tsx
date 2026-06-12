'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../lib/firebase/AuthContext';
import { canAccessModule, firstAccessibleRoute, type ModuleSlug } from '@/lib/authorization';

export default function AuthGuard({
    children,
    requiredRoles,
    module,
    action = 'read',
}: {
    children: React.ReactNode;
    requiredRoles?: Array<'master_admin' | 'admin' | 'manager' | 'recruiter' | 'viewer' | 'user'>;
    module?: ModuleSlug;
    action?: 'create' | 'read' | 'update' | 'delete';
}) {
    const router = useRouter();
    const { user, userData, loading } = useAuth();
    const roleAuthorized =
        !requiredRoles?.length
        || (userData?.systemRole === 'master_admin' && requiredRoles.includes('master_admin'))
        || (userData?.authorizations.some((authorization) => {
            const roleSlug = authorization.assignedRole?.slug || authorization.membershipRole;
            return requiredRoles.includes(roleSlug as typeof requiredRoles[number]);
        }) ?? false);
    const permissionAuthorized = !module || canAccessModule(userData, module, action);
    const isAuthorized = roleAuthorized && permissionAuthorized;

    useEffect(() => {
        if (!loading && !user) {
            router.push('/login');
        }

        if (!loading && user && !isAuthorized) {
            router.replace(firstAccessibleRoute(userData));
        }
    }, [user, userData, loading, router, isAuthorized]);

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-screen">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
            </div>
        );
    }

    if (!user || !isAuthorized) {
        return null;
    }

    return <>{children}</>;
}
