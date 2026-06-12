'use client';

import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { SessionUser } from '@/lib/supabase/types';

interface AuthUser {
    uid: string;
    id?: string;
    email: string | null;
    displayName?: string | null;
    photoURL?: string | null;
}

type UserData = SessionUser;

interface AuthContextType {
    user: AuthUser | null;
    userData: UserData | null;
    loading: boolean;
    signIn: (email: string, password: string) => Promise<void>;
    signUp: (email: string, password: string, firstName: string, lastName: string) => Promise<void>;
    signOut: () => Promise<void>;
    resetPassword: (email: string) => Promise<void>;
    refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function authUrl() {
    return '/api/postgres/auth';
}

function clearStoredSession() {
    window.localStorage.removeItem('token');
    window.localStorage.removeItem('authUser');
    window.localStorage.removeItem('teamId');
}

function toAuthUser(apiUser: UserData): AuthUser {
    return {
        uid: apiUser.uid || apiUser.id,
        id: apiUser.id || apiUser.uid,
        email: apiUser.email,
        displayName: apiUser.displayName || `${apiUser.firstName || ''} ${apiUser.lastName || ''}`.trim(),
    };
}

async function parseAuthResponse(response: Response) {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Authentication request failed');
    return data as { access_token?: string; user: UserData };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [user, setUser] = useState<AuthUser | null>(null);
    const [userData, setUserData] = useState<UserData | null>(null);
    const [loading, setLoading] = useState(true);

    const persistSession = (token: string | undefined, apiUser: UserData) => {
        const nextUser = toAuthUser(apiUser);
        if (token) window.localStorage.setItem('token', token);
        window.localStorage.setItem('authUser', JSON.stringify(nextUser));
        if (apiUser.teamId) window.localStorage.setItem('teamId', apiUser.teamId);
        else window.localStorage.removeItem('teamId');
        setUser(nextUser);
        setUserData(apiUser);
    };

    const refreshSession = async () => {
        const token = window.localStorage.getItem('token');
        if (!token) {
            setUser(null);
            setUserData(null);
            return;
        }

        try {
            const response = await fetch(authUrl(), { headers: { authorization: `Bearer ${token}` } });
            const data = await parseAuthResponse(response);
            persistSession(undefined, data.user);
        } catch (error) {
            console.error('Session restore failed:', error);
            clearStoredSession();
            setUser(null);
            setUserData(null);
        }
    };

    useEffect(() => {
        let active = true;

        async function restoreSession() {
            try {
                if (!window.localStorage.getItem('token')) return;
                const response = await fetch(authUrl(), {
                    headers: { authorization: `Bearer ${window.localStorage.getItem('token')}` },
                });
                const data = await parseAuthResponse(response);
                if (active) persistSession(undefined, data.user);
            } catch (error) {
                console.error('Session restore failed:', error);
                clearStoredSession();
                if (active) {
                    setUser(null);
                    setUserData(null);
                }
            } finally {
                if (active) setLoading(false);
            }
        }

        void restoreSession();
        return () => {
            active = false;
        };
    }, []);

    const signIn = async (email: string, password: string) => {
        const response = await fetch(authUrl(), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'login', email, password }),
        });
        const data = await parseAuthResponse(response);
        persistSession(data.access_token, data.user);
    };

    const signUp = async (email: string, password: string, firstName: string, lastName: string) => {
        const response = await fetch(authUrl(), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'signup', email, password, firstName, lastName }),
        });
        const data = await parseAuthResponse(response);
        persistSession(data.access_token, data.user);
    };

    const signOut = async () => {
        clearStoredSession();
        setUser(null);
        setUserData(null);
    };

    const resetPassword = async (_email: string) => {
        void _email;
        throw new Error('Password reset is only available from platform administration.');
    };

    const value = useMemo(
        () => ({ user, userData, loading, signIn, signUp, signOut, resetPassword, refreshSession }),
        [loading, user, userData]
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
    const context = useContext(AuthContext);
    if (!context) throw new Error('useAuth must be used within an AuthProvider');
    return context;
}
