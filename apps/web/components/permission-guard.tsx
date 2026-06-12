'use client';

import type { ReactNode } from 'react';
import { useAuth } from '@/lib/firebase/AuthContext';
import { canAccessModule, type ModuleSlug } from '@/lib/authorization';

export default function PermissionGuard({
    module,
    action = 'read',
    fallback = null,
    children,
}: {
    module: ModuleSlug;
    action?: 'create' | 'read' | 'update' | 'delete';
    fallback?: ReactNode;
    children: ReactNode;
}) {
    const { userData } = useAuth();

    if (!canAccessModule(userData, module, action)) {
        return <>{fallback}</>;
    }

    return <>{children}</>;
}
