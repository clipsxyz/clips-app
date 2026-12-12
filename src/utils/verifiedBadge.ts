/** Instagram / X–style verified seal: white = creator, blue = business, red = general. */

export type AccountType = 'personal' | 'business' | 'general';

export type VerifiedAccountType = AccountType;

/** Instagram business blue */
export const VERIFIED_BADGE_BLUE = '#0095F6';
/** Coral red so a General account stands out on the dark canvas. */
export const VERIFIED_BADGE_RED = '#FF5B7F';
export const VERIFIED_BADGE_PERSONAL_FILL = '#FFFFFF';
export const VERIFIED_BADGE_PERSONAL_CHECK = '#0F172A';
/** Soft edge so a white seal stays visible on light cards */
export const VERIFIED_BADGE_PERSONAL_STROKE = 'rgba(15, 23, 42, 0.18)';

/**
 * Scalloped verified seal (Material / IG / X style), viewBox 0 0 24 24.
 * Outer badge only — check is drawn separately.
 */
export const VERIFIED_SEAL_PATH =
    'M23 12l-2.44-2.79.34-3.69-3.61-.82-1.89-3.2L12 2.96 8.6 1.5 6.71 4.69 3.1 5.5l.34 3.7L1 12l2.44 2.79-.34 3.7 3.61.82 1.89 3.2L12 21.04l3.4 1.46 1.89-3.2 3.61-.82-.34-3.7L23 12z';

/** Checkmark inset in the seal, viewBox 0 0 24 24 */
export const VERIFIED_CHECK_PATH =
    'M10.09 16.72l-3.8-3.81 1.48-1.48 2.32 2.33 5.85-5.87 1.48 1.48-7.33 7.35z';

/** Keep a known account type. `creator` is the signup label for personal. Missing values stay unset. */
export function normalizeStoredAccountType(value: unknown): AccountType | undefined {
    const raw = String(value ?? '')
        .trim()
        .toLowerCase();
    if (raw === 'business') return 'business';
    if (raw === 'general') return 'general';
    if (raw === 'personal' || raw === 'creator') return 'personal';
    return undefined;
}

/**
 * Tick colour for a post or Short. The signed-in user's own choice wins over a
 * type that was copied onto an older post.
 */
export function accountTypeShownForHandle(
    authorHandle: string | null | undefined,
    stored: string | null | undefined,
    viewer?: { handle?: string | null; accountType?: string | null } | null,
): AccountType | undefined {
    const author = String(authorHandle || '').replace(/^@/, '').trim().toLowerCase();
    const viewerHandle = String(viewer?.handle || '').replace(/^@/, '').trim().toLowerCase();
    if (author && viewerHandle && author === viewerHandle) {
        return normalizeStoredAccountType(viewer?.accountType) ?? normalizeStoredAccountType(stored);
    }
    return normalizeStoredAccountType(stored);
}

/** Badge colour. Accounts with no explicit type keep the white creator tick. */
export function resolveVerifiedAccountType(accountType?: string | null): VerifiedAccountType {
    return normalizeStoredAccountType(accountType) ?? 'personal';
}

export function verifiedBadgeColors(accountType?: string | null): {
    type: VerifiedAccountType;
    fill: string;
    check: string;
    stroke: string;
    strokeWidth: number;
    label: string;
} {
    const type = resolveVerifiedAccountType(accountType);
    if (type === 'business') {
        return {
            type,
            fill: VERIFIED_BADGE_BLUE,
            check: '#FFFFFF',
            stroke: 'none',
            strokeWidth: 0,
            label: 'Business verified',
        };
    }
    if (type === 'general') {
        return {
            type,
            fill: VERIFIED_BADGE_RED,
            check: '#FFFFFF',
            stroke: 'none',
            strokeWidth: 0,
            label: 'General verified',
        };
    }
    return {
        type,
        fill: VERIFIED_BADGE_PERSONAL_FILL,
        check: VERIFIED_BADGE_PERSONAL_CHECK,
        stroke: VERIFIED_BADGE_PERSONAL_STROKE,
        strokeWidth: 0.75,
        label: 'Verified',
    };
}
