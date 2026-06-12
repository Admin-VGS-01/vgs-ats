'use client';

import AuthGuard from '@/components/auth-guard';

export default function ImmigrationCreateLayout({ children }: { children: React.ReactNode }) {
    return <AuthGuard module="immigration" action="create">{children}</AuthGuard>;
}
