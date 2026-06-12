'use client';

import AuthGuard from '../../components/auth-guard';

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
    return <AuthGuard module="settings">{children}</AuthGuard>;
}
