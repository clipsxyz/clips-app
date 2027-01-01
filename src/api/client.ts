/// <reference types="vite/client" />
import { clearLaravelUnreachable, getRuntimeEnv, isLaravelApiEnabled, markLaravelUnreachable } from '../config/runtimeEnv';
import { getAuthorizationHeader, persistAuthToken } from '../utils/authTokenBridge';
import { getApiBaseUrl } from './apiBaseUrl';
import {
    authorizedJsonHeaders,
    fetchWithApiFallback,
    isTransportNetworkError,
    throwIfHttpError,
} from './httpClient';
import { isMockMode } from './apiMode';
import { applyRemoteCommentControls } from '../utils/commentModeration';
import { normalizeStoredAccountType } from '../utils/verifiedBadge';

function throwMockConnectionRefused(): never {
    // Mock mode / allowlist miss is not a downed server. Never poison the session
    // (that made likes/views/comments save only in memory while the feed still loaded from Laravel).
    const connectionError = new Error('CONNECTION_REFUSED');
    connectionError.name = 'ConnectionRefused';
    throw connectionError;
}

/**
 * `apiRequest` allowlist. Login / feed / createPost / profile GET use dedicated fetch helpers
 * that skip this. Anything else must match here or it throws CONNECTION_REFUSED and the caller
 * falls back to in-memory mock (likes/views/comments looking saved, then resetting on refresh).
 */
const LIVE_API_REQUEST_PATHS = new Set<string>([
    '/posts',
    '/posts/feed-counts',
    '/posts/mark-seen',
    '/stories',
    '/upload/single',
    '/locations/search',
    '/locations/geocode',
    '/locations/details',
    '/search',
    '/search/places',
    '/search/places/details',
    '/search/places/summary',
    '/notifications/fcm-token',
    '/fcm-token',
    '/collections',
    '/chat-groups',
    '/messages/send',
    '/messages/conversations',
    '/notifications/unread-count',
    '/notifications/mark-all-read',
    '/users/privacy/toggle',
    '/users/check-follows-me',
    '/link-preview',
    '/v1/parse-link',
    '/health',
    '/feed-content-preferences',
    '/user/phone',
    '/user/settings',
    '/boosts/create-checkout-session',
    '/location-alerts',
    '/location-alerts/check',
    '/profile/views',
    '/profile/views-settings',
]);

/** Prefixes for `/resource/{id}/…` routes that already exist in Laravel. */
const LIVE_API_PATH_PREFIXES = [
    '/feed-content-preferences/',
    '/posts/',
    '/users/',
    '/comments/',
    '/auth/',
    '/messages/',
    '/notifications/',
    '/chat-groups/',
    '/stories/',
    '/collections/',
    '/boost/',
    '/boosts/',
    '/render-jobs/',
    '/public/posts/',
    '/public/stories',
    '/location-alerts/',
    '/profile/',
] as const;

export function isMigratedApiRequestPath(endpoint: string): boolean {
    const path = (endpoint.split('?')[0] || '').replace(/\/$/, '') || '/';
    if (LIVE_API_REQUEST_PATHS.has(path)) return true;
    return LIVE_API_PATH_PREFIXES.some(
        (prefix) => path.startsWith(prefix) || prefix.replace(/\/$/, '') === path,
    );
}

// Helper function to make API requests (with configurable timeout to avoid long hangs when backend is slow)
export async function apiRequest(
    endpoint: string,
    options: RequestInit & { timeoutMs?: number } = {},
): Promise<any> {
    // Mock mode, or unmigrated endpoint: keep local mock data; do not hit Laravel.
    if (isMockMode() || !isMigratedApiRequestPath(endpoint)) {
        throwMockConnectionRefused();
    }

    const { timeoutMs = 8000, ...fetchOptions } = options;
    const { headers, hadToken } = await authorizedJsonHeaders(fetchOptions.headers);

    try {
        const response = await fetchWithApiFallback(endpoint, {
            ...fetchOptions,
            headers,
            timeoutMs,
        });

        const text = await response.text();
        let payload: unknown = text;
        try {
            payload = text ? JSON.parse(text) : null;
        } catch {
            payload = text;
        }
        throwIfHttpError(response, endpoint, payload, hadToken);
        clearLaravelUnreachable();
        if (!text) return null;
        if (payload !== text) return payload;
        const preview = text.slice(0, 80).replace(/\s+/g, ' ');
        throw new Error(`API returned non-JSON (${response.status}): ${preview}`);
    } catch (error: any) {
        const isAbort = error?.name === 'AbortError';
        if (isAbort) {
            throw error;
        }
        if (isTransportNetworkError(error)) {
            markLaravelUnreachable();
            const connectionError = new Error('CONNECTION_REFUSED');
            connectionError.name = 'ConnectionRefused';
            throw connectionError;
        }
        throw error;
    }
}

// Auth API
export async function checkSignupAvailability(opts: {
    email?: string;
    username?: string;
}): Promise<{
    available: boolean;
    email_taken: boolean;
    username_taken: boolean;
    errors?: Record<string, string[]>;
}> {
    if (isMockMode()) {
        return { available: true, email_taken: false, username_taken: false };
    }

    const params = new URLSearchParams();
    const email = String(opts.email || '').trim().toLowerCase();
    const username = String(opts.username || '').trim();
    if (email) params.set('email', email);
    if (username) params.set('username', username);
    if (![...params.keys()].length) {
        return { available: true, email_taken: false, username_taken: false };
    }

    try {
        const response = await fetchWithApiFallback(`/auth/check-availability?${params.toString()}`, {
            method: 'GET',
            headers: { Accept: 'application/json' },
            timeoutMs: 8000,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            return {
                available: false,
                email_taken: Boolean((data as any)?.email_taken),
                username_taken: Boolean((data as any)?.username_taken),
                errors: (data as any)?.errors,
            };
        }
        return {
            available: (data as any)?.available !== false,
            email_taken: Boolean((data as any)?.email_taken),
            username_taken: Boolean((data as any)?.username_taken),
            errors: (data as any)?.errors,
        };
    } catch (err: any) {
        const msg = String(err?.message || '');
        if (msg.includes('Failed to fetch') || msg.includes('Network request failed')) {
            markLaravelUnreachable();
            const connectionError = new Error('CONNECTION_REFUSED');
            connectionError.name = 'ConnectionRefused';
            throw connectionError;
        }
        throw err;
    }
}

export async function registerUser(userData: {
    username: string;
    email: string;
    password: string;
    displayName: string;
    handle: string;
    locationLocal?: string;
    locationRegional?: string;
    locationNational?: string;
    accountType?: 'personal' | 'business' | 'general';
    isBusiness?: boolean;
    businessAddress?: string;
    latitude?: number | null;
    longitude?: number | null;
    inviteHandle?: string;
}): Promise<{ user: Record<string, unknown>; token: string }> {
    if (isMockMode()) {
        throwMockConnectionRefused();
    }

    // Laravel username must be [a-zA-Z0-9_]; never send a raw email.
    const emailLocal = String(userData.email || '')
        .split('@')[0]
        .replace(/[^a-zA-Z0-9_]/g, '_')
        .slice(0, 40);
    const username =
        String(userData.username || '')
            .replace(/[^a-zA-Z0-9_]/g, '_')
            .slice(0, 50) ||
        emailLocal ||
        `user_${Date.now()}`;

    const payload = {
        username,
        email: userData.email,
        password: userData.password,
        // `confirmed` rule on AuthController::register
        password_confirmation: userData.password,
        displayName: userData.displayName,
        handle: userData.handle,
        locationLocal: String(userData.locationLocal || '').trim() || undefined,
        locationRegional: String(userData.locationRegional || '').trim() || undefined,
        locationNational: String(userData.locationNational || '').trim() || undefined,
        accountType: userData.accountType,
        isBusiness: userData.isBusiness,
        businessAddress: String(userData.businessAddress || '').trim() || undefined,
        latitude: typeof userData.latitude === 'number' ? userData.latitude : undefined,
        longitude: typeof userData.longitude === 'number' ? userData.longitude : undefined,
        invite: String(userData.inviteHandle || '').replace(/^@/, '').trim() || undefined,
    };

    try {
        console.log('[registerUser/client] POST /auth/register', {
            username,
            email: userData.email,
            handle: userData.handle,
            locationLocal: payload.locationLocal,
            locationRegional: payload.locationRegional,
            locationNational: payload.locationNational,
        });
        const response = await fetchWithApiFallback('/auth/register', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
            },
            body: JSON.stringify(payload),
            timeoutMs: 15000,
        });

        const errorData = await response.json().catch(() => ({ error: 'Registration failed' }));
        if (!response.ok) {
            const errorMessage =
                (errorData as any).error ||
                (errorData as any).message ||
                ((errorData as any).errors ? JSON.stringify((errorData as any).errors) : `HTTP ${response.status}`);
            const error = new Error(errorMessage);
            (error as any).status = response.status;
            (error as any).response = errorData;
            console.log('[registerUser/client] failed', { status: response.status, errorMessage });
            throw error;
        }

        const data = errorData as { user?: Record<string, unknown>; token?: string };
        const token = typeof data?.token === 'string' ? data.token.trim() : '';
        if (!token) {
            throw new Error('Registration succeeded but no API token was returned');
        }
        await persistAuthToken(token);
        console.log('[registerUser/client] ok', {
            hasToken: true,
            userId: (data.user as any)?.id,
            location_local: (data.user as any)?.location_local,
            location_regional: (data.user as any)?.location_regional,
            location_national: (data.user as any)?.location_national,
        });
        return {
            user: data.user && typeof data.user === 'object' ? data.user : {},
            token,
        };
    } catch (error: any) {
        if (error?.name === 'ConnectionRefused' || error?.message === 'CONNECTION_REFUSED') {
            throw error;
        }
        if (isTransportNetworkError(error) || error?.name === 'AbortError') {
            markLaravelUnreachable();
            const connectionError = new Error('CONNECTION_REFUSED registering');
            connectionError.name = 'ConnectionRefused';
            throw connectionError;
        }
        throw error;
    }
}

export async function loginUser(email: string, password: string): Promise<{
    user: Record<string, unknown>;
    token: string;
}> {
    // Keep existing mock login path (UI falls back to local registrations).
    if (isMockMode()) {
        throwMockConnectionRefused();
    }

    try {
        const response = await fetchWithApiFallback('/auth/login', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
            },
            body: JSON.stringify({ email, password }),
            timeoutMs: 8000,
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({ error: 'Login failed' }));
            const errorMessage =
                errorData.error ||
                errorData.message ||
                (errorData.errors ? JSON.stringify(errorData.errors) : `HTTP ${response.status}`);
            const error = new Error(errorMessage);
            (error as any).status = response.status;
            (error as any).response = errorData;
            throw error;
        }

        const data = (await response.json()) as { user?: Record<string, unknown>; token?: string };
        const token = typeof data?.token === 'string' ? data.token.trim() : '';
        if (!token) {
            throw new Error('Login succeeded but no API token was returned');
        }

        await persistAuthToken(token);

        return {
            user: data.user && typeof data.user === 'object' ? data.user : {},
            token,
        };
    } catch (error: any) {
        if (error?.name === 'ConnectionRefused' || error?.message === 'CONNECTION_REFUSED') {
            throw error;
        }
        if (isTransportNetworkError(error) || error?.name === 'AbortError') {
            markLaravelUnreachable();
            const connectionError = new Error('CONNECTION_REFUSED');
            connectionError.name = 'ConnectionRefused';
            throw connectionError;
        }
        throw error;
    }
}

export async function getCurrentUser() {
    const me = await apiRequest('/auth/me');
    applyRemoteCommentControls(me);
    if (me && typeof me === 'object') {
        const { writeCachedUserProfile } = await import('../utils/userProfileCache');
        void writeCachedUserProfile(me as Record<string, unknown>);
    }
    return me;
}

export type FacebookMatchedFriend = {
    id: string;
    handle: string;
    display_name?: string | null;
    avatar_url?: string | null;
    facebook_id?: string | null;
    facebook_name?: string | null;
    facebook_picture?: string | null;
};

export async function linkFacebookAccount(accessToken: string): Promise<{ ok: boolean; facebook_id?: string; facebook_name?: string | null }> {
    return apiRequest('/auth/facebook/link', {
        method: 'POST',
        body: JSON.stringify({ access_token: accessToken }),
    });
}

export async function fetchFacebookFriendsMatches(accessToken: string): Promise<{
    ok: boolean;
    matched: FacebookMatchedFriend[];
    facebook_friend_count: number;
    matched_count: number;
    message?: string;
}> {
    return apiRequest('/auth/facebook/friends', {
        method: 'POST',
        body: JSON.stringify({ access_token: accessToken }),
    });
}

export async function matchContactPhones(phones: string[]): Promise<{
    ok: boolean;
    matched: Array<{ id: string; handle: string; display_name?: string | null; avatar_url?: string | null; phone_number?: string | null }>;
    submitted_count: number;
    matched_count: number;
}> {
    return apiRequest('/auth/contacts/match', {
        method: 'POST',
        body: JSON.stringify({ phones }),
    });
}

type PhoneSendCodeResponse = {
    ok: boolean;
    delivery: 'sms' | 'mock';
    expires_in_seconds: number;
    debug_code?: string;
};

export async function sendPhoneVerificationCode(phone: string): Promise<PhoneSendCodeResponse> {
    if (!isLaravelApiEnabled()) {
        const otp = String(Math.floor(100000 + Math.random() * 900000));
        sessionStorage.setItem('clips:mockPhoneOtp', otp);
        sessionStorage.setItem('clips:mockPhoneOtpPhone', phone);
        return { ok: true, delivery: 'mock', expires_in_seconds: 600, debug_code: otp };
    }
    try {
        return await apiRequest('/auth/phone/send-code', {
            method: 'POST',
            body: JSON.stringify({ phone }),
        });
    } catch (err: any) {
        if (err?.name === 'ConnectionRefused') {
            const otp = String(Math.floor(100000 + Math.random() * 900000));
            sessionStorage.setItem('clips:mockPhoneOtp', otp);
            sessionStorage.setItem('clips:mockPhoneOtpPhone', phone);
            return { ok: true, delivery: 'mock', expires_in_seconds: 600, debug_code: otp };
        }
        throw err;
    }
}

export async function syncFirebasePhoneVerification(phone: string): Promise<{
    user: Record<string, unknown>;
    token: string;
    plainTextToken: string;
    phone_number?: string;
    phone_verified_at?: string;
}> {
    const authModule = await import('@react-native-firebase/auth');
    const currentUser = authModule.default().currentUser;
    if (!currentUser) {
        throw new Error('Phone verification did not return a Firebase user.');
    }
    const idToken = await currentUser.getIdToken(true);
    const sessionHeader = await getAuthorizationHeader();
    const sessionToken = String(sessionHeader.Authorization || '').replace(/^Bearer\s+/i, '').trim();
    const headers: Record<string, string> = {
        Authorization: `Bearer ${idToken}`,
    };
    if (sessionToken) {
        headers['X-Session-Token'] = sessionToken;
    }

    const data = await apiRequest('/auth/verify', {
        method: 'POST',
        headers,
        body: JSON.stringify({ phone, phone_number: phone }),
    });
    const token = String(data?.token || data?.plainTextToken || '').trim();
    if (!token) {
        throw new Error('Phone verified, but no API token was returned.');
    }
    return {
        user: data?.user && typeof data.user === 'object' ? data.user : {},
        token,
        plainTextToken: token,
        phone_number: typeof data?.phone_number === 'string' ? data.phone_number : undefined,
        phone_verified_at: typeof data?.phone_verified_at === 'string' ? data.phone_verified_at : undefined,
    };
}

export async function updateAccountPhone(
    phone: string,
    idToken: string,
): Promise<{ phone_number?: string; phone_verified_at?: string }> {
    const data = await apiRequest('/user/phone', {
        method: 'PUT',
        body: JSON.stringify({ phone, phone_number: phone, idToken }),
    });
    return {
        phone_number: typeof data?.phone_number === 'string' ? data.phone_number : phone,
        phone_verified_at: typeof data?.phone_verified_at === 'string' ? data.phone_verified_at : undefined,
    };
}

export async function verifyPhoneVerificationCode(phone: string, code: string): Promise<{ ok: boolean; phone_number?: string; phone_verified_at?: string }> {
    if (!isLaravelApiEnabled()) {
        const expected = sessionStorage.getItem('clips:mockPhoneOtp');
        const expectedPhone = sessionStorage.getItem('clips:mockPhoneOtpPhone');
        if (!expected || expected !== code || expectedPhone !== phone) {
            throw new Error('Incorrect code. Try again.');
        }
        return { ok: true, phone_number: phone, phone_verified_at: new Date().toISOString() };
    }
    return apiRequest('/auth/phone/verify-code', {
        method: 'POST',
        body: JSON.stringify({ phone, code }),
    });
}

export async function requestPasswordResetCode(email: string): Promise<{
    ok: boolean;
    delivery: 'mock' | 'email';
    expires_in_seconds: number;
    debug_code?: string;
}> {
    if (isMockMode()) {
        throwMockConnectionRefused();
    }

    const API_BASE_URL = getApiBaseUrl().replace(/\/$/, '');
    const url = `${API_BASE_URL}/auth/password/forgot`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
            },
            body: JSON.stringify({ email }),
            signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({ error: 'Could not send code' }));
            const errorMessage =
                errorData.error ||
                errorData.message ||
                (errorData.errors ? JSON.stringify(errorData.errors) : `HTTP ${response.status}`);
            const error = new Error(errorMessage);
            (error as any).status = response.status;
            throw error;
        }

        return (await response.json()) as {
            ok: boolean;
            delivery: 'mock' | 'email';
            expires_in_seconds: number;
            debug_code?: string;
        };
    } catch (error: any) {
        clearTimeout(timeoutId);
        if (error?.name === 'ConnectionRefused' || error?.message === 'CONNECTION_REFUSED') {
            throw error;
        }
        const isConnectionError =
            error?.message?.includes('Failed to fetch') ||
            error?.message?.includes('Network request failed') ||
            error?.message?.includes('ERR_CONNECTION_REFUSED') ||
            error?.message?.includes('NetworkError') ||
            error?.name === 'AbortError' ||
            (error?.name === 'TypeError' && error?.message?.includes('fetch'));
        if (isConnectionError) {
            markLaravelUnreachable();
            const connectionError = new Error('CONNECTION_REFUSED');
            connectionError.name = 'ConnectionRefused';
            throw connectionError;
        }
        throw error;
    }
}

export async function resetPasswordWithCode(
    email: string,
    code: string,
    password: string,
): Promise<{
    user: Record<string, unknown>;
    token: string;
}> {
    if (isMockMode()) {
        throwMockConnectionRefused();
    }

    const API_BASE_URL = getApiBaseUrl().replace(/\/$/, '');
    const url = `${API_BASE_URL}/auth/password/reset`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
            },
            body: JSON.stringify({
                email,
                code,
                password,
                password_confirmation: password,
            }),
            signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({ error: 'Reset failed' }));
            const errorMessage =
                errorData.error ||
                errorData.message ||
                (errorData.errors ? JSON.stringify(errorData.errors) : `HTTP ${response.status}`);
            const error = new Error(errorMessage);
            (error as any).status = response.status;
            throw error;
        }

        const data = (await response.json()) as { user?: Record<string, unknown>; token?: string };
        const token = typeof data?.token === 'string' ? data.token.trim() : '';
        if (!token) {
            throw new Error('Password was reset but no API token was returned');
        }
        await persistAuthToken(token);
        return {
            user: data.user && typeof data.user === 'object' ? data.user : {},
            token,
        };
    } catch (error: any) {
        clearTimeout(timeoutId);
        if (error?.name === 'ConnectionRefused' || error?.message === 'CONNECTION_REFUSED') {
            throw error;
        }
        const isConnectionError =
            error?.message?.includes('Failed to fetch') ||
            error?.message?.includes('Network request failed') ||
            error?.message?.includes('ERR_CONNECTION_REFUSED') ||
            error?.message?.includes('NetworkError') ||
            error?.name === 'AbortError' ||
            (error?.name === 'TypeError' && error?.message?.includes('fetch'));
        if (isConnectionError) {
            markLaravelUnreachable();
            const connectionError = new Error('CONNECTION_REFUSED');
            connectionError.name = 'ConnectionRefused';
            throw connectionError;
        }
        throw error;
    }
}

/** Map Laravel `/auth/me` or `/auth/profile` JSON into partial app `User` fields. */
export function mapLaravelUserToAppFields(apiUser: Record<string, unknown>): Record<string, unknown> {
    const pt = apiUser.places_traveled ?? apiUser.placesTraveled;
    const fp = apiUser.favourite_places ?? apiUser.favouritePlaces;
    const rawAccountType = (apiUser.account_type ?? apiUser.accountType) as string | undefined;
    const accountType =
        normalizeStoredAccountType(rawAccountType) ||
        (apiUser.is_business === true ? 'business' : undefined);
    return {
        id: apiUser.id != null ? String(apiUser.id) : undefined,
        name: (apiUser.display_name ?? apiUser.name) as string | undefined,
        email: apiUser.email as string | undefined,
        local: (apiUser.location_local ?? apiUser.local) as string | undefined,
        regional: (apiUser.location_regional ?? apiUser.regional) as string | undefined,
        national: (apiUser.location_national ?? apiUser.national) as string | undefined,
        handle: apiUser.handle as string | undefined,
        bio: apiUser.bio as string | undefined,
        placesTraveled: Array.isArray(pt) ? (pt as string[]).filter((s) => typeof s === 'string') : undefined,
        favouritePlaces: Array.isArray(fp) ? (fp as string[]).filter((s) => typeof s === 'string') : undefined,
        placeCovers: apiUser.place_covers ?? apiUser.placeCovers,
        interests: Array.isArray(apiUser.interests)
            ? (apiUser.interests as unknown[]).filter((s) => typeof s === 'string')
            : apiUser.interests === null
              ? []
              : undefined,
        countryFlag:
            typeof (apiUser.country_flag ?? apiUser.countryFlag) === 'string'
                ? String(apiUser.country_flag ?? apiUser.countryFlag)
                : (apiUser.country_flag === null || apiUser.countryFlag === null)
                  ? ''
                  : undefined,
        // Always include the key (null when unset) so Auth can drop a stale cached photo.
        avatarUrl: (apiUser.avatar_url ?? apiUser.avatarUrl ?? null) as string | null | undefined,
        profileBackgroundUrl: (apiUser.profile_background_url ?? apiUser.profileBackgroundUrl) as string | undefined,
        socialLinks: (apiUser.social_links ?? apiUser.socialLinks) as Record<string, string> | undefined,
        is_private: apiUser.is_private as boolean | undefined,
        emailDigestEnabled: (apiUser.email_digest_enabled ?? apiUser.emailDigestEnabled) as boolean | undefined,
        is_verified: apiUser.is_verified as boolean | undefined,
        followers_count:
            typeof apiUser.followers_count === 'number' ? (apiUser.followers_count as number) : undefined,
        following_count:
            typeof apiUser.following_count === 'number' ? (apiUser.following_count as number) : undefined,
        facebook_id: apiUser.facebook_id as string | undefined,
        accountType,
    };
}

export async function updateUserCommentSettings(settings: {
    allow_comments: boolean;
    comment_audience: 'everyone' | 'followers' | 'nobody';
}): Promise<{ allow_comments: boolean; comment_audience: 'everyone' | 'followers' | 'nobody' }> {
    const data = await apiRequest('/user/settings', {
        method: 'PUT',
        body: JSON.stringify(settings),
    });
    const audience = data?.comment_audience;
    return {
        allow_comments: data?.allow_comments !== false,
        comment_audience:
            audience === 'followers' || audience === 'nobody' || audience === 'everyone'
                ? audience
                : 'everyone',
    };
}

export async function updateAuthProfile(data: {
    display_name?: string;
    handle?: string;
    avatar_url?: string | null;
    email?: string;
    bio?: string | null;
    places_traveled?: string[];
    favourite_places?: string[];
    interests?: string[];
    country_flag?: string | null;
    location_local?: string | null;
    location_regional?: string | null;
    location_national?: string | null;
    social_links?: Record<string, string | undefined>;
    profile_background_url?: string | null;
    account_type?: 'personal' | 'business' | 'general';
    is_business?: boolean;
    is_private?: boolean;
    email_digest_enabled?: boolean;
}) {
    return apiRequest('/auth/profile', {
        method: 'PUT',
        body: JSON.stringify(data),
    });
}

/**
 * Avatar & Badge Creator — upload local image, then persist via POST /auth/profile/avatar.
 * Falls back to PUT /auth/profile if the dedicated route is unavailable.
 */
export async function uploadProfileAvatar(localUri: string, avatarStyle?: string) {
    const { uploadFileFromUri } = await import('../utils/uploadFileNative');
    let uploadUri = localUri;
    try {
        const { compressImageForUploadNative } = await import('../utils/transcodeVideoForUploadNative');
        const { AVATAR_IMAGE_MAX_EDGE } = await import('../utils/compressImageForUpload');
        uploadUri = await compressImageForUploadNative(localUri, { maxEdge: AVATAR_IMAGE_MAX_EDGE });
    } catch {
        // Keep the capture export if FFmpeg compress is unavailable.
    }
    const upload = await uploadFileFromUri(
        uploadUri,
        'image/jpeg',
        `avatar-${avatarStyle || 'original'}-${Date.now()}.jpg`,
    );
    const remoteUrl = upload.fileUrl || upload.url || '';
    if (!remoteUrl || !/^https?:\/\//i.test(remoteUrl.trim())) {
        throw new Error('Avatar upload did not return a public URL.');
    }

    try {
        return await apiRequest('/auth/profile/avatar', {
            method: 'POST',
            body: JSON.stringify({
                avatar_url: remoteUrl,
                ...(avatarStyle ? { avatar_style: avatarStyle } : {}),
            }),
        });
    } catch (error) {
        const status = (error as { status?: number } | null)?.status;
        if (status === 404 || status === 405) {
            return updateAuthProfile({ avatar_url: remoteUrl });
        }
        throw error;
    }
}

// Posts API. A 6s abort was surfacing as "Error loading feed: AbortError" and
// the feed then replaced itself with only the newest pinned post.
export type FeedCountScope = { id: string; filter: string };

export type FeedCountRow = {
    count: number;
    new_count: number;
    filter?: string;
};

const FEED_COUNTS_CLIENT_TTL_MS = 30_000;
const feedCountsClientCache = new Map<string, { at: number; data: Record<string, FeedCountRow> }>();

/** Lightweight counts for Discover / Gazetteer One launcher rows. */
export async function fetchFeedCounts(
    scopes: FeedCountScope[],
): Promise<Record<string, FeedCountRow>> {
    if (isMockMode() || scopes.length === 0) {
        return {};
    }
    const trimmed = scopes
        .map((row) => ({
            id: String(row.id || '').trim().slice(0, 64),
            filter: String(row.filter || '').trim().slice(0, 200),
        }))
        .filter((row) => row.id && row.filter)
        .slice(0, 8);
    if (trimmed.length === 0) return {};

    const cacheKey = trimmed.map((row) => `${row.id}:${row.filter.toLowerCase()}`).sort().join('|');
    const hit = feedCountsClientCache.get(cacheKey);
    if (hit && Date.now() - hit.at < FEED_COUNTS_CLIENT_TTL_MS) {
        return hit.data;
    }

    try {
        const payload = await apiRequest('/posts/feed-counts', {
            method: 'POST',
            body: JSON.stringify({ scopes: trimmed }),
            timeoutMs: 10000,
        });
        const counts = payload?.counts && typeof payload.counts === 'object' ? payload.counts : {};
        const out: Record<string, FeedCountRow> = {};
        for (const [id, row] of Object.entries(counts as Record<string, unknown>)) {
            if (!row || typeof row !== 'object') continue;
            const item = row as Record<string, unknown>;
            out[id] = {
                count: Math.max(0, Number(item.count) || 0),
                new_count: Math.max(0, Number(item.new_count) || 0),
                filter: typeof item.filter === 'string' ? item.filter : undefined,
            };
        }
        feedCountsClientCache.set(cacheKey, { at: Date.now(), data: out });
        return out;
    } catch {
        return {};
    }
}

const FEED_CLIENT_DEBUG_LOGS = Boolean((globalThis as { __FEED_DEBUG_LOGS__?: boolean }).__FEED_DEBUG_LOGS__);

export async function fetchPostsPage(
    cursor: number | string | null = 0,
    limit: number = 10,
    filter: string = 'Dublin',
    userId?: string,
    parentFilter?: string | null,
) {
    if (FEED_CLIENT_DEBUG_LOGS) {
        console.log('[fetchPostsPage/client] IS_MOCK=', isMockMode(), {
            EXPO_PUBLIC_USE_MOCK: getRuntimeEnv('EXPO_PUBLIC_USE_MOCK'),
            cursor,
            limit,
            filter,
            parentFilter,
            userId,
        });
    }

    // Keep existing mock feed path (posts.ts falls through to local seed data).
    if (isMockMode()) {
        if (FEED_CLIENT_DEBUG_LOGS) {
            console.log('[fetchPostsPage/client] short-circuit: IS_MOCK=true → CONNECTION_REFUSED');
        }
        throwMockConnectionRefused();
    }

    const params = new URLSearchParams({
        cursor: String(cursor ?? 0),
        limit: limit.toString(),
        filter,
        ...(userId && { userId }),
    });
    const parent = String(parentFilter || '').trim();
    if (parent) params.set('parent', parent);

    const path = `/posts?${params}`;
    const { headers, hadToken } = await authorizedJsonHeaders();
    if (FEED_CLIENT_DEBUG_LOGS) {
        console.log('[fetchPostsPage/client] Authorization header present=', hadToken);
    }

    try {
        const t0 = performance.now();
        const response = await fetchWithApiFallback(path, {
            method: 'GET',
            headers,
            timeoutMs: 25000,
        });
        const tHeaders = performance.now();
        if (FEED_CLIENT_DEBUG_LOGS) {
            console.log('[fetchPostsPage/client] request URL=', response.url);
        }

        const text = await response.text();
        const tBody = performance.now();
        let payload: unknown = text;
        try {
            payload = text ? JSON.parse(text) : null;
        } catch {
            payload = text;
        }
        const tParse = performance.now();
        const serverTiming = response.headers?.get?.('server-timing') || '';
        console.log(
            `[FEED_PERF:net] cursor=${String(cursor ?? 0)} status=${response.status} bytes=${text.length} ` +
            `ttfb=${(tHeaders - t0).toFixed(1)}ms body=${(tBody - tHeaders).toFixed(1)}ms parse=${(tParse - tBody).toFixed(1)}ms` +
            (serverTiming ? ` serverTiming="${serverTiming}"` : ''),
        );
        if (FEED_CLIENT_DEBUG_LOGS) {
            console.log('[fetchPostsPage/client] response status=', response.status, 'payload=', payload);
        }
        throwIfHttpError(response, path, payload, hadToken);

        if (!text) {
            clearLaravelUnreachable();
            return { items: [], nextCursor: null };
        }
        if (payload && typeof payload === 'object') {
            clearLaravelUnreachable();
            return payload;
        }
        const preview = text.slice(0, 80).replace(/\s+/g, ' ');
        throw new Error(`API returned non-JSON (${response.status}): ${preview}`);
    } catch (error: any) {
        console.log('[fetchPostsPage/client] fetch error=', {
            name: error?.name,
            message: error?.message,
            status: error?.status,
            body: error?.response,
        });
        if (error?.name === 'ConnectionRefused' || error?.message === 'CONNECTION_REFUSED') {
            throw error;
        }
        if (error?.name === 'AbortError') {
            throw error;
        }
        if (isTransportNetworkError(error)) {
            markLaravelUnreachable();
            const connectionError = new Error('CONNECTION_REFUSED');
            connectionError.name = 'ConnectionRefused';
            throw connectionError;
        }
        throw error;
    }
}

export async function fetchPost(postId: string, userId?: string) {
    const params = new URLSearchParams();
    if (userId) params.append('userId', userId);

    return apiRequest(`/posts/${postId}?${params}`);
}

export async function fetchPublicPostByToken(token: string) {
    return apiRequest(`/public/posts/${encodeURIComponent(token)}`);
}

export async function fetchStoriesPage(
    cursor: string | null = null,
    limit: number = 20,
    userId?: string,
    filter?: string,
) {
    const params = new URLSearchParams({
        limit: limit.toString(),
        ...(cursor ? { cursor } : {}),
        ...(userId ? { userId } : {}),
        ...(filter ? { filter } : {}),
        // Bypass stale HTTP/proxy caches after follow/unfollow.
        t: String(Date.now()),
    });
    return apiRequest(`/stories/paged?${params}`);
}

/** Raw `snake_case` payload returned by the link-preview endpoints. Map with `mapApiLinkPreview`. */
export type ApiLinkPreview = {
    url: string;
    title?: string | null;
    description?: string | null;
    image_url?: string | null;
    thumbnail_url?: string | null;
    site_name?: string | null;
    source?: string | null;
    video_url?: string | null;
    is_direct_video?: boolean;
};

/** `GET /api/link-preview` — Open Graph / oEmbed resolution for an arbitrary URL. */
export async function fetchLinkPreview(url: string): Promise<ApiLinkPreview | null> {
    return apiRequest(`/link-preview?url=${encodeURIComponent(url)}`);
}

/** Legacy `GET /api/v1/parse-link` — same payload; still the path the RN client uses for Instagram links. */
export async function parseLinkPreview(url: string): Promise<ApiLinkPreview | null> {
    return apiRequest(`/v1/parse-link?url=${encodeURIComponent(url)}`);
}

/** Check if the user with the given handle follows the current viewer (for mutual-follow DM icon). Requires auth. */
export async function checkFollowsMe(handle: string): Promise<{ follows_me: boolean }> {
    const normalized = String(handle || '')
        .trim()
        .replace(/^@+/, '');
    if (!isLaravelApiEnabled()) {
        let viewerHandle = '';
        try {
            const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('user') : null;
            if (raw) viewerHandle = String(JSON.parse(raw)?.handle || '');
        } catch (_) {}
        const { mockAuthorFollowsViewer } = await import('./mockFollowGraph');
        return Promise.resolve({ follows_me: mockAuthorFollowsViewer(normalized, viewerHandle) });
    }
    const params = new URLSearchParams({ handle: normalized });
    return apiRequest(`/users/check-follows-me?${params}`);
}

export async function createPost(postData: {
    text?: string;
    location?: string;
    placeId?: string;
    place_id?: string;
    latitude?: number;
    longitude?: number;
    venue?: string;
    landmark?: string;
    socialFormat?: 'youtube_shorts' | 'tiktok' | 'instagram_reels';
    mediaUrl?: string;
    mediaType?: 'image' | 'video';
    /** Intrinsic pixel dimensions of the primary media. Sent so the server stores them and
     *  the feed can lay the card out at its final size on first paint (no reflow on load). */
    width?: number;
    height?: number;
    videoFrameMode?: 'crop' | 'fit' | 'original';
    videoPosterUrl?: string;
    caption?: string;
    imageText?: string;
    bannerText?: string;
    stickers?: any[];
    templateId?: string;
    mediaItems?: Array<{ url: string; type: 'image' | 'video' | 'text'; duration?: number; width?: number; height?: number; posterUrl?: string; text?: string; textStyle?: any }>;
    textStyle?: { color?: string; size?: 'small' | 'medium' | 'large'; background?: string; fontFamily?: string };
    card_style?: import('../utils/textCardStyles').TextCardStyleId;
    taggedUsers?: string[];
    videoCaptionsEnabled?: boolean;
    videoCaptionText?: string;
    subtitlesEnabled?: boolean;
    subtitleText?: string;
    editTimeline?: any;
    musicTrackId?: number;
    templateStyle?: 'default' | 'polaroid' | 'neon' | 'glass' | 'magazine';
    /** UTC ISO timestamp. A future value stores the post as scheduled. */
    scheduledAt?: string;
    scheduled_at?: string;
    /** Optional explicit http(s) URL for text-only bottom link sticker. */
    linkUrl?: string;
    link_url?: string;
}) {
    if (isMockMode()) {
        console.log('[createPost/client] IS_MOCK=true → skip Laravel');
        throwMockConnectionRefused();
    }

    const authHeader = await getAuthorizationHeader();
    if (!authHeader.Authorization) {
        console.log('[createPost/client] missing Sanctum token → 401');
        const error = new Error(
            'Not signed in to the server. Log out and register/log in again so posts can sync.',
        );
        (error as any).status = 401;
        throw error;
    }
    console.log('[createPost/client] POST /posts', {
        hasAuth: Boolean(authHeader.Authorization),
        mediaType: postData.mediaType,
        hasMediaUrl: Boolean(postData.mediaUrl),
        mediaUrlPreview:
            typeof postData.mediaUrl === 'string' ? postData.mediaUrl.slice(0, 80) : undefined,
        mediaItems: postData.mediaItems?.length ?? 0,
        location: postData.location,
    });

    try {
        const response = await fetchWithApiFallback('/posts', {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                ...authHeader,
            },
            body: JSON.stringify(postData),
            timeoutMs: 20000,
        });

        const text = await response.text();
        let payload: any = null;
        try {
            payload = text ? JSON.parse(text) : null;
        } catch {
            payload = text;
        }
        console.log('[createPost/client] response status=', response.status, {
            id: payload?.id,
            user_id: payload?.user_id,
            user_handle: payload?.user_handle || payload?.userHandle,
            errors: payload?.errors,
            error: payload?.error,
        });

        if (!response.ok) {
            const errorMessage =
                payload?.error ||
                payload?.message ||
                (payload?.errors ? JSON.stringify(payload.errors) : `HTTP ${response.status}`);
            const error = new Error(errorMessage);
            (error as any).status = response.status;
            (error as any).response = payload;
            throw error;
        }

        return payload;
    } catch (error: any) {
        console.log('[createPost/client] fetch error=', {
            name: error?.name,
            message: error?.message,
            status: error?.status,
            cause: error?.cause,
        });
        if (error?.name === 'ConnectionRefused' || error?.message === 'CONNECTION_REFUSED') {
            throw error;
        }
        if (isTransportNetworkError(error) || error?.name === 'AbortError') {
            markLaravelUnreachable();
            const connectionError = new Error(
                `CONNECTION_REFUSED creating post: ${error?.message || 'network error'}`,
            );
            connectionError.name = 'ConnectionRefused';
            throw connectionError;
        }
        throw error;
    }
}

export async function toggleLike(postId: string) {
    return apiRequest(`/posts/${postId}/like`, {
        method: 'POST',
    });
}

export type PostLikesApiResponse = {
    items: Array<{
        handle: string;
        display_name?: string;
        avatar_url?: string;
        is_following?: boolean;
    }>;
    total?: number;
    likes_count: number;
    views_count: number;
};

export async function fetchPostLikes(
    postId: string,
    params?: { userId?: string; limit?: number },
): Promise<PostLikesApiResponse> {
    const search = new URLSearchParams();
    if (params?.userId) search.set('userId', params.userId);
    if (params?.limit != null) search.set('limit', String(params.limit));
    const qs = search.toString();
    return apiRequest(`/posts/${postId}/likes${qs ? `?${qs}` : ''}`);
}

export async function updatePost(postId: string, postData: {
    text?: string;
    location?: string;
    venue?: string;
    landmark?: string;
}) {
    return apiRequest(`/posts/${postId}`, {
        method: 'PUT',
        body: JSON.stringify(postData),
    });
}

export async function fetchScheduledPosts(): Promise<{ items: any[] }> {
    const payload = await apiRequest('/posts/scheduled');
    return { items: Array.isArray(payload?.items) ? payload.items : [] };
}

export async function reschedulePost(postId: string, scheduledAt: string) {
    return apiRequest(`/posts/${postId}/schedule`, {
        method: 'PATCH',
        body: JSON.stringify({ scheduled_at: scheduledAt }),
    });
}

export async function publishScheduledPostNow(postId: string) {
    return apiRequest(`/posts/${postId}/publish-now`, {
        method: 'POST',
    });
}

export async function cancelScheduledPost(postId: string) {
    return apiRequest(`/posts/${postId}/schedule`, {
        method: 'DELETE',
    });
}

export async function deletePost(postId: string) {
    return apiRequest(`/posts/${postId}`, {
        method: 'DELETE',
    });
}

export async function incrementView(postId: string) {
    return apiRequest(`/posts/${postId}/view`, {
        method: 'POST',
    });
}

export async function markPostsSeen(postIds: string[]) {
    return apiRequest('/posts/mark-seen', {
        method: 'POST',
        body: JSON.stringify({ post_ids: postIds }),
    });
}

export async function sharePost(postId: string) {
    return apiRequest(`/posts/${postId}/share`, {
        method: 'POST',
    });
}

export async function regeneratePostShareToken(postId: string) {
    return apiRequest(`/posts/${postId}/share-token/regenerate`, {
        method: 'POST',
    });
}

export async function reclipPost(postId: string) {
    // Default API timeout is 8s and aborts with the message "Aborted".
    // Full-screen playback is downloading the same host at the same time.
    return apiRequest(`/posts/${postId}/reclip`, {
        method: 'POST',
        timeoutMs: 20000,
    });
}

export async function unreclipPost(postId: string) {
    return apiRequest(`/posts/${postId}/reclip`, {
        method: 'DELETE',
        timeoutMs: 20000,
    });
}

// Render jobs API
export async function getRenderJobStatus(jobId: string) {
    return apiRequest(`/render-jobs/${jobId}`);
}

// Comments API
export async function fetchComments(postId: string, userId?: string) {
    const params = new URLSearchParams();
    if (userId) params.append('userId', userId);

    return apiRequest(`/comments/post/${postId}?${params}`);
}

export async function fetchCommentsPage(
    postId: string,
    cursor: string | null = null,
    limit: number = 30,
    userId?: string,
    repliesLimit: number = 5,
) {
    const params = new URLSearchParams({
        paged: '1',
        limit: String(limit),
        repliesLimit: String(repliesLimit),
    });
    if (cursor) params.append('cursor', cursor);
    if (userId) params.append('userId', userId);
    return apiRequest(`/comments/post/${postId}?${params}`);
}

export async function addComment(postId: string, text: string) {
    return apiRequest(`/comments/post/${postId}`, {
        method: 'POST',
        body: JSON.stringify({ text }),
    });
}

export async function addReply(parentId: string, text: string) {
    return apiRequest(`/comments/reply/${parentId}`, {
        method: 'POST',
        body: JSON.stringify({ text }),
    });
}

export async function toggleCommentLike(commentId: string) {
    return apiRequest(`/comments/${commentId}/like`, {
        method: 'POST',
    });
}

export async function deleteComment(commentId: string) {
    return apiRequest(`/comments/${commentId}`, {
        method: 'DELETE',
    });
}

function encodeUserIdentifier(raw: string): string {
    let value = String(raw || '').trim();
    try {
        value = decodeURIComponent(value).trim();
    } catch {
        /* already decoded */
    }
    return encodeURIComponent(value);
}

function isProfileUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        value.trim(),
    );
}

/**
 * Replies may be attached to optimistic (locally generated) message ids, so only forward
 * well-formed server UUIDs. Anything else is sent as null to keep the send request valid.
 */
function normalizeReplyToMessageId(value: string | null | undefined): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    // Pass optimistic/local parent IDs through instead of silently dropping the
    // reply linkage at the client. The server remains the integrity authority:
    // it persists the linkage only when the target is a real message in the same
    // conversation (foreign-key safe), and ignores unknown local IDs.
    return trimmed;
}

/** A locked profile is a normal response, not a failed request. */
function privateProfilePayload(payload: any): any | null {
    if (!payload || typeof payload !== 'object' || payload.is_private !== true) return null;
    const displayName =
        (typeof payload.display_name === 'string' && payload.display_name) ||
        (typeof payload.displayName === 'string' && payload.displayName) ||
        '';
    const avatar =
        (typeof payload.avatar_url === 'string' && payload.avatar_url) ||
        (typeof payload.avatarUrl === 'string' && payload.avatarUrl) ||
        null;
    return {
        handle: typeof payload.handle === 'string' ? payload.handle : '',
        display_name: displayName,
        displayName,
        avatar_url: avatar,
        avatarUrl: avatar,
        is_private: true,
        can_view: false,
        requires_follow: payload.requires_follow !== false,
        has_pending_request: Boolean(payload.has_pending_request ?? payload.hasPendingRequest),
        posts: [],
    };
}

async function laravelUsersGet(pathAndQuery: string): Promise<any> {
    if (isMockMode()) {
        console.log('[laravelUsersGet] IS_MOCK=true → skip Laravel', pathAndQuery);
        throwMockConnectionRefused();
    }

    const path = pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`;
    const authHeader = await getAuthorizationHeader();
    console.log('[laravelUsersGet] GET', path, { hasAuth: Boolean(authHeader.Authorization) });

    try {
        const response = await fetchWithApiFallback(path, {
            method: 'GET',
            headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                ...authHeader,
            },
            timeoutMs: 12000,
        });
        const text = await response.text();
        let payload: any = null;
        try {
            payload = text ? JSON.parse(text) : null;
        } catch {
            payload = text;
        }
        if (!response.ok) {
            if (response.status === 403) {
                const locked = privateProfilePayload(payload);
                if (locked) return locked;
            }
            const errorMessage =
                payload?.error ||
                payload?.message ||
                (payload?.errors ? JSON.stringify(payload.errors) : `HTTP ${response.status}`);
            console.error('[laravelUsersGet] API error', {
                path,
                status: response.status,
                error: errorMessage,
                payload,
            });
            const error = new Error(errorMessage);
            (error as any).status = response.status;
            (error as any).response = payload;
            throw error;
        }
        return payload;
    } catch (error: any) {
        if (error?.status === 403 && error?.response?.is_private === true) {
            throw error;
        }
        console.error('[laravelUsersGet] fetch error', {
            path,
            name: error?.name,
            message: error?.message,
            status: error?.status,
        });
        if (error?.name === 'ConnectionRefused' || error?.message === 'CONNECTION_REFUSED') {
            throw error;
        }
        if (error?.name === 'AbortError') {
            throw error;
        }
        if (isTransportNetworkError(error)) {
            markLaravelUnreachable();
            const connectionError = new Error('CONNECTION_REFUSED');
            connectionError.name = 'ConnectionRefused';
            throw connectionError;
        }
        throw error;
    }
}

// Users API
export async function fetchUserProfile(
    handle: string,
    userId?: string,
    postsCursor?: string | number | null,
    postsLimit?: number,
    sourcePostId?: string,
    tab: string = 'all',
) {
    const params = new URLSearchParams();
    if (userId) params.append('userId', userId);
    if (postsCursor != null && String(postsCursor) !== '') {
        params.append('postsCursor', String(postsCursor));
    }
    if (postsLimit != null) params.append('postsLimit', String(postsLimit));
    params.append('tab', tab || 'all');
    if (sourcePostId && isProfileUuid(sourcePostId)) {
        params.append('sourcePostId', sourcePostId);
    }
    const encoded = encodeUserIdentifier(handle);
    const qs = params.toString();
    const payload = await laravelUsersGet(`/users/${encoded}${qs ? `?${qs}` : ''}`);
    console.log('[fetchUserProfile/client] ok', {
        handle: payload?.handle,
        posts_count: payload?.posts_count ?? payload?.postsCount,
        postsLen: Array.isArray(payload?.posts) ? payload.posts.length : 0,
    });
    return payload;
}

export async function fetchUserPosts(
    identifier: string,
    options: {
        viewerId?: string;
        postsCursor?: string | number | null;
        postsLimit?: number;
        tab?: string;
    } = {},
) {
    const params = new URLSearchParams();
    if (options.viewerId) params.append('userId', options.viewerId);
    if (options.postsCursor != null && String(options.postsCursor) !== '') {
        params.append('postsCursor', String(options.postsCursor));
    }
    if (options.postsLimit != null) params.append('postsLimit', String(options.postsLimit));
    params.append('tab', options.tab || 'all');
    const encoded = encodeUserIdentifier(identifier);
    const qs = params.toString();
    const payload = await laravelUsersGet(`/users/${encoded}/posts${qs ? `?${qs}` : ''}`);
    console.log('[fetchUserPosts/client] ok', {
        identifier,
        posts_count: payload?.posts_count ?? payload?.postsCount,
        postsLen: Array.isArray(payload?.posts) ? payload.posts.length : 0,
        tab: options.tab || 'all',
    });
    return payload;
}

export async function removeFollower(handle: string) {
    const encodedHandle = encodeURIComponent(handle);
    return apiRequest(`/users/${encodedHandle}/follower/remove`, {
        method: 'POST',
    });
}

export async function toggleFollow(handle: string) {
    // Encode the handle for URL (handles special characters like @)
    const encodedHandle = encodeURIComponent(handle);
    return apiRequest(`/users/${encodedHandle}/follow`, {
        method: 'POST',
    });
}

export async function fetchFollowers(handle: string, cursor: number | string | null = 0, limit: number = 20) {
    const params = new URLSearchParams({
        cursor: String(cursor ?? 0),
        limit: limit.toString(),
    });
    const encoded = encodeURIComponent(handle);
    return apiRequest(`/users/${encoded}/followers?${params}`);
}

export async function fetchFollowing(handle: string, cursor: number | string | null = 0, limit: number = 20) {
    const params = new URLSearchParams({
        cursor: String(cursor ?? 0),
        limit: limit.toString(),
    });
    const encoded = encodeURIComponent(handle);
    return apiRequest(`/users/${encoded}/following?${params}`);
}

export async function togglePrivacy() {
    return apiRequest('/users/privacy/toggle', {
        method: 'POST',
    });
}

export type ProfileViewerRow = {
    id: string;
    handle: string;
    display_name?: string | null;
    avatar_url?: string | null;
    is_verified?: boolean;
    account_type?: string | null;
    viewed_at?: string | null;
    viewed_at_ms?: number | null;
    is_following?: boolean;
    is_follow_requested?: boolean;
};

export type ProfileViewsResponse = {
    enabled: boolean;
    viewers: ProfileViewerRow[];
    latest_viewed_at?: string | null;
};

export async function fetchProfileViews(): Promise<ProfileViewsResponse> {
    const payload = await apiRequest('/profile/views');
    const viewers = Array.isArray(payload?.viewers) ? payload.viewers : [];
    return {
        enabled: payload?.enabled !== false,
        viewers: viewers.map((row: any) => ({
            id: String(row?.id ?? ''),
            handle: String(row?.handle ?? ''),
            display_name: row?.display_name ?? null,
            avatar_url: row?.avatar_url ?? null,
            is_verified: Boolean(row?.is_verified),
            account_type: row?.account_type ?? null,
            viewed_at: row?.viewed_at ?? null,
            viewed_at_ms: typeof row?.viewed_at_ms === 'number' ? row.viewed_at_ms : null,
            is_following: Boolean(row?.is_following),
            is_follow_requested: Boolean(row?.is_follow_requested),
        })),
        latest_viewed_at: payload?.latest_viewed_at ?? null,
    };
}

export async function updateProfileViewsSettings(enabled: boolean): Promise<{ profile_views_enabled: boolean }> {
    const payload = await apiRequest('/profile/views-settings', {
        method: 'PATCH',
        body: JSON.stringify({ profile_views_enabled: enabled }),
    });
    return {
        profile_views_enabled: payload?.profile_views_enabled !== false,
    };
}

export async function recordProfileView(userIdOrHandle: string): Promise<{ recorded: boolean }> {
    const encoded = encodeURIComponent(String(userIdOrHandle || '').trim());
    if (!encoded) return { recorded: false };
    const payload = await apiRequest(`/users/${encoded}/view`, {
        method: 'POST',
    });
    return { recorded: Boolean(payload?.recorded) };
}

export async function acceptFollowRequest(handle: string) {
    const encoded = encodeURIComponent(handle);
    return apiRequest(`/users/${encoded}/follow/accept`, {
        method: 'POST',
    });
}

export async function denyFollowRequest(handle: string) {
    const encoded = encodeURIComponent(handle);
    return apiRequest(`/users/${encoded}/follow/deny`, {
        method: 'POST',
    });
}

// Messages API (DMs)
export async function fetchConversations(cursor: number | string | null = 0, limit: number = 20) {
    const params = new URLSearchParams({
        cursor: String(cursor ?? 0),
        limit: limit.toString(),
    });
    return apiRequest(`/messages/conversations?${params}`);
}

export async function fetchNotifications(cursor: number | string | null = 0, limit: number = 20) {
    const params = new URLSearchParams({
        cursor: String(cursor ?? 0),
        limit: limit.toString(),
    });
    return apiRequest(`/notifications?${params}`);
}

export async function fetchUnreadNotificationCount() {
    return apiRequest('/notifications/unread-count');
}

export async function markNotificationReadApi(notificationId: string) {
    return apiRequest(`/notifications/${encodeURIComponent(notificationId)}/read`, {
        method: 'POST',
    });
}

export async function markAllNotificationsReadApi() {
    return apiRequest('/notifications/mark-all-read', {
        method: 'POST',
    });
}

export async function deleteNotificationApi(notificationId: string) {
    return apiRequest(`/notifications/${encodeURIComponent(notificationId)}`, {
        method: 'DELETE',
    });
}

export async function fetchConversation(otherHandle: string) {
    const encoded = encodeURIComponent(otherHandle);
    return apiRequest(`/messages/conversation/${encoded}`);
}

export async function fetchConversationPage(otherHandle: string, cursor: string | null = null, limit: number = 50) {
    const encoded = encodeURIComponent(otherHandle);
    const params = new URLSearchParams({
        limit: limit.toString(),
        ...(cursor ? { cursor } : {}),
    });
    return apiRequest(`/messages/conversation/${encoded}/paged?${params}`);
}

export async function sendMessage(recipientHandle: string, payload: { text?: string; image_url?: string; is_system_message?: boolean; source_post_id?: string; sourcePostId?: string; reply_to_message_id?: string }) {
    const sourcePostId = payload.source_post_id ?? payload.sourcePostId ?? null;
    // Laravel `exists:users,handle` is exact — strip a leading @ from UI labels.
    const normalizedRecipient = String(recipientHandle || '')
        .trim()
        .replace(/^@+/, '');
    return apiRequest('/messages/send', {
        method: 'POST',
        body: JSON.stringify({
            recipient_handle: normalizedRecipient,
            text: payload.text ?? null,
            image_url: payload.image_url ?? null,
            is_system_message: payload.is_system_message ?? false,
            source_post_id: sourcePostId,
            sourcePostId,
            reply_to_message_id: normalizeReplyToMessageId(payload.reply_to_message_id),
        }),
    });
}

export async function markConversationRead(otherHandle: string) {
    const encoded = encodeURIComponent(otherHandle);
    return apiRequest(`/messages/conversation/${encoded}/read`, {
        method: 'POST',
    });
}

export async function deleteMessage(messageId: string) {
    return apiRequest(`/messages/${encodeURIComponent(messageId)}`, {
        method: 'DELETE',
    });
}

export async function updateMessage(messageId: string, text: string) {
    return apiRequest(`/messages/${encodeURIComponent(messageId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ text }),
    });
}

/** Group thread: metadata + messages array */
export async function fetchGroupConversation(groupId: string) {
    return apiRequest(`/messages/group/${encodeURIComponent(groupId)}`);
}

export async function fetchGroupConversationPage(groupId: string, cursor: string | null = null, limit: number = 50) {
    const params = new URLSearchParams({
        limit: limit.toString(),
        ...(cursor ? { cursor } : {}),
    });
    return apiRequest(`/messages/group/${encodeURIComponent(groupId)}/paged?${params}`);
}

export async function sendGroupMessage(
    groupId: string,
    payload: { text?: string | null; image_url?: string | null; is_system_message?: boolean; reply_to_message_id?: string | null },
) {
    return apiRequest('/messages/send', {
        method: 'POST',
        body: JSON.stringify({
            chat_group_id: groupId,
            text: payload.text ?? null,
            image_url: payload.image_url ?? null,
            is_system_message: payload.is_system_message ?? false,
            reply_to_message_id: normalizeReplyToMessageId(payload.reply_to_message_id),
        }),
    });
}

export async function toggleMessageReaction(messageId: string, emoji: string) {
    return apiRequest(`/messages/${encodeURIComponent(messageId)}/reactions`, {
        method: 'POST',
        body: JSON.stringify({ emoji }),
    });
}

export async function markGroupConversationRead(groupId: string) {
    return apiRequest(`/messages/group/${encodeURIComponent(groupId)}/read`, {
        method: 'POST',
    });
}

// —— Chat groups (community / WhatsApp-style) ——
export async function fetchChatGroups() {
    return apiRequest('/chat-groups');
}

export async function createChatGroupApi(name: string, avatarUrl?: string | null) {
    return apiRequest('/chat-groups', {
        method: 'POST',
        body: JSON.stringify({
            name,
            ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
        }),
    });
}

export async function deleteChatGroup(id: string) {
    return apiRequest(`/chat-groups/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function fetchChatGroupMembers(id: string) {
    return apiRequest(`/chat-groups/${encodeURIComponent(id)}/members`);
}

export async function renameChatGroup(id: string, name: string) {
    return apiRequest(`/chat-groups/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ name }),
    });
}

export async function updateChatGroupAvatar(id: string, avatarUrl: string | null) {
    return apiRequest(`/chat-groups/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ avatar_url: avatarUrl }),
    });
}

export async function removeChatGroupMember(groupId: string, userId: string) {
    return apiRequest(
        `/chat-groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}/remove`,
        { method: 'POST' },
    );
}

export async function setChatGroupMemberRole(groupId: string, userId: string, role: 'admin' | 'member') {
    return apiRequest(
        `/chat-groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}/role`,
        {
            method: 'POST',
            body: JSON.stringify({ role }),
        },
    );
}

export async function leaveChatGroup(id: string) {
    if (!isLaravelApiEnabled()) {
        const { mockLeaveChatGroup } = await import('./messages');
        mockLeaveChatGroup(id);
        return Promise.resolve({ ok: true });
    }
    return apiRequest(`/chat-groups/${encodeURIComponent(id)}/leave`, { method: 'POST' });
}

export async function inviteToChatGroup(groupId: string, inviteeHandle: string) {
    if (!isLaravelApiEnabled()) {
        const { mockInviteToChatGroup } = await import('./messages');
        return mockInviteToChatGroup(groupId, inviteeHandle);
    }
    return apiRequest(`/chat-groups/${encodeURIComponent(groupId)}/invites`, {
        method: 'POST',
        body: JSON.stringify({ invitee_handle: inviteeHandle }),
    });
}

export async function fetchPendingChatGroupInvites() {
    return apiRequest('/chat-groups/invites/pending');
}

export async function acceptChatGroupInvite(inviteId: string) {
    return apiRequest(`/chat-groups/invites/${encodeURIComponent(inviteId)}/accept`, { method: 'POST' });
}

export async function declineChatGroupInvite(inviteId: string) {
    return apiRequest(`/chat-groups/invites/${encodeURIComponent(inviteId)}/decline`, { method: 'POST' });
}

// Collections API
export async function fetchCollections() {
    return apiRequest('/collections');
}

export async function fetchCollection(collectionId: string) {
    return apiRequest(`/collections/${encodeURIComponent(collectionId)}`);
}

export async function createCollectionApi(data: {
    name: string;
    isPrivate?: boolean;
    is_private?: boolean;
    postId?: string;
    post_id?: string;
}) {
    return apiRequest('/collections', {
        method: 'POST',
        body: JSON.stringify(data),
    });
}

export async function updateCollectionApi(collectionId: string, data: {
    name?: string;
    isPrivate?: boolean;
    is_private?: boolean;
}) {
    return apiRequest(`/collections/${encodeURIComponent(collectionId)}`, {
        method: 'PUT',
        body: JSON.stringify(data),
    });
}

export async function deleteCollectionApi(collectionId: string) {
    return apiRequest(`/collections/${encodeURIComponent(collectionId)}`, {
        method: 'DELETE',
    });
}

export async function addPostToCollectionApi(collectionId: string, postId: string) {
    return apiRequest(`/collections/${encodeURIComponent(collectionId)}/posts`, {
        method: 'POST',
        body: JSON.stringify({ postId, post_id: postId }),
    });
}

export async function removePostFromCollectionApi(collectionId: string, postId: string) {
    return apiRequest(`/collections/${encodeURIComponent(collectionId)}/posts`, {
        method: 'DELETE',
        body: JSON.stringify({ postId, post_id: postId }),
    });
}

export async function estimateBoostPriceApi(params: {
    feedType: 'local' | 'regional' | 'national';
    userId: string;
    radiusKm: number;
    durationHours: 6 | 12 | 24 | 72;
    placements?: 'feed' | 'feed_and_stories';
}) {
    const data = await apiRequest('/boost/estimate', {
        method: 'POST',
        body: JSON.stringify({
            feedType: params.feedType,
            userId: params.userId,
            radiusKm: params.radiusKm,
            durationHours: params.durationHours,
            placements: params.placements ?? 'feed',
        }),
    }) as {
        eligibleUsersCount?: number;
        priceEur?: number;
        priceCents?: number;
        shortsUpsellCents?: number;
        placements?: string;
        error?: string;
    };
    if ((data as any).error) throw new Error((data as any).error);
    return data;
}

/** Create a Stripe PaymentIntent for boost. Returns { clientSecret }. */
export async function createBoostPaymentIntent(params: {
    postId: string;
    feedType: 'local' | 'regional' | 'national';
    userId: string;
    radiusKm: number;
    durationHours: 6 | 12 | 24 | 72;
    action?: 'create' | 'extend';
    goal?: 'views' | 'profile_visits' | 'messages';
    placements?: 'feed' | 'feed_and_stories';
}) {
    const data = await apiRequest('/boost/create-payment-intent', {
        method: 'POST',
        body: JSON.stringify({
            postId: params.postId,
            feedType: params.feedType,
            userId: params.userId,
            radiusKm: params.radiusKm,
            durationHours: params.durationHours,
            action: params.action ?? 'create',
            goal: params.goal ?? 'views',
            placements: params.placements ?? 'feed',
        }),
    }) as { clientSecret?: string; client_secret?: string; error?: string };
    if (data.error) throw new Error(data.error);
    const clientSecret = data.clientSecret ?? data.client_secret;
    if (!clientSecret) throw new Error('No client secret returned');
    return { clientSecret };
}

/** Activate boost after Stripe payment. Requires paymentIntentId from redirect URL. */
export async function activateBoostApi(params: {
    paymentIntentId: string;
    postId: string;
    feedType: 'local' | 'regional' | 'national';
    userId: string;
    price: number;
    radiusKm?: number;
    eligibleUsersCount?: number;
    durationHours?: 6 | 12 | 24 | 72;
    centerLocal?: string;
    action?: 'create' | 'extend';
    goal?: 'views' | 'profile_visits' | 'messages';
    placements?: 'feed' | 'feed_and_stories';
}) {
    return apiRequest('/boost/activate', {
        method: 'POST',
        body: JSON.stringify({
            paymentIntentId: params.paymentIntentId,
            postId: params.postId,
            feedType: params.feedType,
            userId: params.userId,
            price: params.price,
            radiusKm: params.radiusKm,
            eligibleUsersCount: params.eligibleUsersCount,
            durationHours: params.durationHours,
            centerLocal: params.centerLocal,
            action: params.action,
            goal: params.goal,
            placements: params.placements ?? 'feed',
        }),
    }) as Promise<{ boost: { id: number; postId: string; feedType: string; activatedAt: string; expiresAt: string } }>;
}

/** Get active boosted post IDs for a feed type. */
export async function getActiveBoostedPostIdsApi(feedType: 'local' | 'regional' | 'national'): Promise<string[]> {
    const data = await apiRequest(`/boost/active-ids?feedType=${encodeURIComponent(feedType)}`) as {
        postIds?: string[];
        boostIdsByPost?: Record<string, number>;
    };
    const { rememberBoostIds } = await import('../utils/boostFeedTracking');
    rememberBoostIds(data.boostIdsByPost);
    return data.postIds ?? [];
}

/** Get boost status for a single post. */
export async function getBoostStatusApi(postId: string): Promise<{
    isActive: boolean;
    hasBoost?: boolean;
    timeRemaining: number;
    feedType: string | null;
    startsAt?: string | null;
    activatedAt: string | null;
    expiresAt: string | null;
    durationHours?: number;
    radiusKm?: number | null;
    eligibleUsersCount?: number;
    viewsDelivered?: number;
    profileVisits?: number;
    messageStarts?: number;
    goal?: 'views' | 'profile_visits' | 'messages';
    goalDelivered?: number;
    paused?: boolean;
    stopped?: boolean;
    spendEur?: number;
}> {
    const data = await apiRequest(`/boost/status/${encodeURIComponent(postId)}`) as {
        isActive: boolean;
        hasBoost?: boolean;
        timeRemaining: number;
        feedType: string | null;
        startsAt?: string | null;
        activatedAt: string | null;
        expiresAt: string | null;
        durationHours?: number;
        radiusKm?: number | null;
        eligibleUsersCount?: number;
        viewsDelivered?: number;
        profileVisits?: number;
        messageStarts?: number;
        goal?: 'views' | 'profile_visits' | 'messages';
        goalDelivered?: number;
        paused?: boolean;
        stopped?: boolean;
        spendEur?: number;
    };
    return data;
}

export async function updateBoostDeliveryApi(
    postId: string,
    action: 'pause' | 'resume' | 'stop',
) {
    return apiRequest(`/boosts/${encodeURIComponent(postId)}/delivery`, {
        method: 'POST',
        body: JSON.stringify({ action }),
    });
}

/** Get boost analytics for a post owned by the current user. */
export async function getBoostAnalyticsApi(postId: string, range: '24h' | '7d' | 'all' = 'all'): Promise<{
    hasBoost: boolean;
    isActive: boolean;
    postId: string;
    range?: '24h' | '7d' | 'all';
    feedType?: 'local' | 'regional' | 'national' | null;
    activatedAt?: string | null;
    expiresAt?: string | null;
    spend?: number;
    spendEur?: number;
    analytics: {
        impressions: number;
        likes: number;
        comments: number;
        shares: number;
        profileVisits: number;
        messageStarts: number;
        costPerProfileVisit: number | null;
        costPerMessageStart: number | null;
        lastUpdatedAt?: string | null;
        trend?: {
            impressions?: Array<{ bucket: string; value: number }>;
            likes?: Array<{ bucket: string; value: number }>;
            comments?: Array<{ bucket: string; value: number }>;
            shares?: Array<{ bucket: string; value: number }>;
        };
        sourceMatchedEventsCount?: number;
    } | null;
}> {
    return apiRequest(`/boost/analytics/${encodeURIComponent(postId)}?range=${encodeURIComponent(range)}`);
}

export type BoostPerformanceDaily = {
    date: string;
    impressions: number;
    reach: number;
    clicks: number;
    ctr: number;
};

export type BoostPerformance = {
    boostId: number;
    postTitle: string;
    status: 'active' | 'expired';
    spend: number;
    summary: { impressions: number; reach: number; clicks: number; ctr: number };
    daily: BoostPerformanceDaily[];
};

/** Daily boost performance for the signed-in owner. `days` is 7 or 30. */
export async function getBoostPerformanceApi(boostId: number | string, days: 7 | 30 = 7): Promise<BoostPerformance> {
    const payload = await apiRequest(
        `/boosts/${encodeURIComponent(String(boostId))}/analytics?days=${days}`,
    ) as {
        success?: boolean;
        data?: {
            boost_id: number;
            post_title?: string;
            status: 'active' | 'expired';
            spend?: number | string;
            summary: BoostPerformance['summary'];
            daily?: BoostPerformanceDaily[];
        };
    };
    const data = payload?.data;
    const spend = Number(data?.spend);
    return {
        boostId: Number(data?.boost_id ?? boostId),
        postTitle: String(data?.post_title || '').trim(),
        status: data?.status === 'active' ? 'active' : 'expired',
        spend: Number.isFinite(spend) && spend > 0 ? spend : 0,
        summary: {
            impressions: Number(data?.summary?.impressions ?? 0),
            reach: Number(data?.summary?.reach ?? 0),
            clicks: Number(data?.summary?.clicks ?? 0),
            ctr: Number(data?.summary?.ctr ?? 0),
        },
        daily: data?.daily ?? [],
    };
}

// Upload API (with timeout and clearer errors for phone/network)
const UPLOAD_TIMEOUT_MS = 60000; // 60s for slow connections

export async function uploadFile(file: File) {
    if (isMockMode()) {
        throwMockConnectionRefused();
    }

    const formData = new FormData();
    formData.append('file', file);

    const authHeader = await getAuthorizationHeader();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
    const API_BASE_URL = getApiBaseUrl().replace(/\/$/, '');
    const uploadUrl = `${API_BASE_URL}/upload/single`;

    try {
        // Do NOT set Content-Type — browser sets multipart boundary automatically.
        const response = await fetch(uploadUrl, {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                ...authHeader,
            },
            body: formData,
            signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (!response.ok) {
            let errorMessage = 'Upload failed';
            try {
                const errorData = await response.json();
                const parts = [errorData.error, errorData.message].filter(Boolean);
                if (errorData.detail) parts.push(errorData.detail);
                errorMessage = parts.join(': ') || JSON.stringify(errorData);
            } catch (e) {
                errorMessage = `Upload failed: HTTP ${response.status} ${response.statusText}`;
            }
            console.log('[uploadFile/web] response status=', response.status, errorMessage);
            throw new Error(errorMessage);
        }

        return response.json();
    } catch (err: any) {
        clearTimeout(timeoutId);
        console.log('[uploadFile/web] fetch error=', {
            url: uploadUrl,
            name: err?.name,
            message: err?.message,
        });
        if (err?.name === 'AbortError') {
            throw new Error('Upload timed out. Check your connection and try again.');
        }
        const msg = err?.message ?? '';
        const isNetwork =
            msg === 'Failed to fetch' ||
            msg.includes('Network request failed') ||
            msg.includes('NetworkError') ||
            msg.includes('Load failed') ||
            err?.name === 'TypeError';
        if (isNetwork) {
            const onNetwork = typeof window !== 'undefined' &&
                window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1';
            throw new Error(
                onNetwork
                    ? `Can't reach the server at ${uploadUrl}. Use the same Wi‑Fi as this computer and ensure the backend is running.`
                    : `Network error uploading to ${uploadUrl}. Check that the backend is running and try again.`,
            );
        }
        throw err;
    }
}

// Offline queue functions (keep existing implementation)
export async function enqueue(action: any) {
    // Keep existing offline queue implementation
    const { get, set } = await import('idb-keyval');
    const queue = await get('mutationQueue') || [];
    const { randomUUID } = await import('../utils/uuid');
    queue.push({ ...action, id: randomUUID(), timestamp: Date.now() });
    await set('mutationQueue', queue);
}

export async function processQueue() {
    const { get, set } = await import('idb-keyval');
    const queue = await get('mutationQueue') || [];

    if (queue.length === 0) return;

    const processed: string[] = [];
    const failed: string[] = [];

    for (const action of queue) {
        try {
            switch (action.type) {
                case 'like':
                    await toggleLike(action.postId);
                    processed.push(action.id);
                    break;
                case 'follow':
                    await toggleFollow(action.userHandle);
                    processed.push(action.id);
                    break;
                case 'comment':
                    await addComment(action.postId, action.text);
                    processed.push(action.id);
                    break;
                case 'view':
                    await incrementView(action.postId);
                    processed.push(action.id);
                    break;
                case 'share':
                    await sharePost(action.postId);
                    processed.push(action.id);
                    break;
                case 'reclip':
                    await reclipPost(action.postId);
                    processed.push(action.id);
                    break;
                case 'commentLike':
                    await toggleCommentLike(action.commentId);
                    processed.push(action.id);
                    break;
                case 'reply':
                    await addReply(action.parentId, action.text);
                    processed.push(action.id);
                    break;
                default:
                    failed.push(action.id);
            }
        } catch (error) {
            console.error('Failed to process action:', action, error);
            failed.push(action.id);
        }
    }

    // Remove processed actions from queue
    const remainingQueue = queue.filter((action: any) => !processed.includes(action.id));
    await set('mutationQueue', remainingQueue);

    return { processed: processed.length, failed: failed.length };
}
