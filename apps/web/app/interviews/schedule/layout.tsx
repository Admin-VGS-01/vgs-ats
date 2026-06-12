'use client';

import AuthGuard from '@/components/auth-guard';

export default function InterviewScheduleLayout({ children }: { children: React.ReactNode }) {
    return <AuthGuard module="interviews" action="create">{children}</AuthGuard>;
}
