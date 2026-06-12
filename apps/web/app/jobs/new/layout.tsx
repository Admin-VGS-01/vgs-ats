'use client';

import AuthGuard from '@/components/auth-guard';

export default function JobCreateLayout({ children }: { children: React.ReactNode }) {
    return <AuthGuard module="jobs" action="create">{children}</AuthGuard>;
}
