'use client';

import AuthGuard from '@/components/auth-guard';

export default function SubmissionCreateLayout({ children }: { children: React.ReactNode }) {
    return <AuthGuard module="submissions" action="create">{children}</AuthGuard>;
}
