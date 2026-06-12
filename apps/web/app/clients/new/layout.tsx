'use client';

import AuthGuard from '@/components/auth-guard';

export default function ClientCreateLayout({ children }: { children: React.ReactNode }) {
    return <AuthGuard module="clients" action="create">{children}</AuthGuard>;
}
