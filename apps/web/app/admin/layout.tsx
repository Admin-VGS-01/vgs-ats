'use client';

import AuthGuard from '../../components/auth-guard';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
    return <AuthGuard requiredRoles={['master_admin']} module="admin">{children}</AuthGuard>;
}
