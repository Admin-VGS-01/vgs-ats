'use client';

import AuthGuard from '@/components/auth-guard';

export default function CandidateCreateLayout({ children }: { children: React.ReactNode }) {
    return <AuthGuard module="candidates" action="create">{children}</AuthGuard>;
}
