'use client';

import AuthGuard from '@/components/auth-guard';

export default function OnboardingCreateLayout({ children }: { children: React.ReactNode }) {
    return <AuthGuard module="onboarding" action="create">{children}</AuthGuard>;
}
