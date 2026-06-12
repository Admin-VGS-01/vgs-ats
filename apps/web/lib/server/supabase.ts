const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

function requireEnv(value: string, label: string) {
    if (!value) {
        throw new Error(`${label} is not configured.`);
    }
    return value;
}

function buildHeaders(token: string) {
    return {
        apikey: token,
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
    };
}

export function getSupabaseUrl() {
    return requireEnv(SUPABASE_URL, 'NEXT_PUBLIC_SUPABASE_URL');
}

export function getSupabaseAnonKey() {
    return requireEnv(SUPABASE_ANON_KEY, 'NEXT_PUBLIC_SUPABASE_ANON_KEY');
}

export function getSupabaseServiceRoleKey() {
    return requireEnv(SUPABASE_SERVICE_ROLE_KEY, 'SUPABASE_SERVICE_ROLE_KEY');
}

export async function supabaseAdminFetch(path: string, init?: RequestInit) {
    const token = getSupabaseServiceRoleKey();
    return fetch(`${getSupabaseUrl()}${path}`, {
        ...init,
        headers: {
            ...buildHeaders(token),
            ...(init?.headers || {}),
        },
        cache: 'no-store',
    });
}

export async function supabaseAnonFetch(path: string, init?: RequestInit) {
    const token = getSupabaseAnonKey();
    return fetch(`${getSupabaseUrl()}${path}`, {
        ...init,
        headers: {
            ...buildHeaders(token),
            ...(init?.headers || {}),
        },
        cache: 'no-store',
    });
}

export async function supabaseUserFetch(accessToken: string, path: string, init?: RequestInit) {
    const anon = getSupabaseAnonKey();
    return fetch(`${getSupabaseUrl()}${path}`, {
        ...init,
        headers: {
            apikey: anon,
            authorization: `Bearer ${accessToken}`,
            'content-type': 'application/json',
            ...(init?.headers || {}),
        },
        cache: 'no-store',
    });
}

export async function readJson<T>(response: Response) {
    const data = await response.json().catch(() => null);
    if (!response.ok) {
        const message =
            (data && typeof data === 'object' && 'message' in data && typeof data.message === 'string' && data.message)
            || (data && typeof data === 'object' && 'error_description' in data && typeof data.error_description === 'string' && data.error_description)
            || (data && typeof data === 'object' && 'msg' in data && typeof data.msg === 'string' && data.msg)
            || 'Supabase request failed';
        throw new Error(message);
    }
    return data as T;
}
