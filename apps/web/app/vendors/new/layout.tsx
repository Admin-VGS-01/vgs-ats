'use client';

import AuthGuard from '@/components/auth-guard';

export default function VendorCreateLayout({ children }: { children: React.ReactNode }) {
    return <AuthGuard module="vendors" action="create">{children}</AuthGuard>;
}
