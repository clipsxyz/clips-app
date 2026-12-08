/**
 * Bundled animated avatar presets — stored as `preset:<slug>` in users.avatar_url.
 * No media upload; clients resolve the id to local poster + soft idle loop art.
 */

export const AVATAR_PRESET_PREFIX = 'preset:';

export const AVATAR_PRESET_SLUGS = [
    'plush_bear_1',
    'plush_bear_2',
    'plush_bear_3',
    'plush_bear_4',
    'plush_fox_1',
    'plush_cat_1',
    'plush_bunny_1',
    'plush_owl_1',
] as const;

/** @deprecated Use AVATAR_PRESET_SLUGS */
export const PLUSH_BEAR_PRESET_SLUGS = [
    'plush_bear_1',
    'plush_bear_2',
    'plush_bear_3',
    'plush_bear_4',
] as const;

export type AvatarPresetSlug = (typeof AVATAR_PRESET_SLUGS)[number];
export type PlushBearPresetSlug = (typeof PLUSH_BEAR_PRESET_SLUGS)[number];

export type AvatarPresetSpecies = 'bear' | 'fox' | 'cat' | 'bunny' | 'owl';

export type AvatarPresetId = `preset:${AvatarPresetSlug}`;

export type AvatarPresetPalette = {
    fur: string;
    furDark: string;
    belly: string;
    muzzle: string;
    nose: string;
    blush: string;
    backdrop: [string, string];
    /** Optional accent (fox tip, bunny inner ear, owl beak highlight). */
    accent?: string;
};

export type AvatarPresetDef = {
    id: AvatarPresetId;
    slug: AvatarPresetSlug;
    species: AvatarPresetSpecies;
    label: string;
    /** Short picker caption. */
    blurb: string;
    /** Bundled poster SVG under `src/assets/avatar-presets/`. */
    posterAsset: string;
    palette: AvatarPresetPalette;
};

/** Matches AuthController::nullablePublicAvatarUrl preset allowlist. */
export const AVATAR_PRESET_ID_RE = /^preset:[a-z0-9_-]+$/;

export const AVATAR_PRESET_CATALOG: AvatarPresetDef[] = [
    {
        id: 'preset:plush_bear_1',
        slug: 'plush_bear_1',
        species: 'bear',
        label: 'Honey Bear',
        blurb: 'Warm honey plush',
        posterAsset: 'avatar-presets/plush_bear_1.svg',
        palette: {
            fur: '#D4A574',
            furDark: '#B07D4A',
            belly: '#F3E0C8',
            muzzle: '#F6E7D4',
            nose: '#4A2C1A',
            blush: 'rgba(244, 114, 182, 0.35)',
            backdrop: ['#3D2914', '#8B5E34'],
        },
    },
    {
        id: 'preset:plush_bear_2',
        slug: 'plush_bear_2',
        species: 'bear',
        label: 'Cocoa Bear',
        blurb: 'Soft cocoa plush',
        posterAsset: 'avatar-presets/plush_bear_2.svg',
        palette: {
            fur: '#8B5E3C',
            furDark: '#5C3A21',
            belly: '#E8D5C4',
            muzzle: '#EEDCCB',
            nose: '#2A1810',
            blush: 'rgba(251, 146, 60, 0.3)',
            backdrop: ['#1C120C', '#6B4423'],
        },
    },
    {
        id: 'preset:plush_bear_3',
        slug: 'plush_bear_3',
        species: 'bear',
        label: 'Blush Bear',
        blurb: 'Rosy blush plush',
        posterAsset: 'avatar-presets/plush_bear_3.svg',
        palette: {
            fur: '#E8A0A0',
            furDark: '#C47878',
            belly: '#FCE8E8',
            muzzle: '#FFF0F0',
            nose: '#5C2A2A',
            blush: 'rgba(244, 63, 94, 0.4)',
            backdrop: ['#3B1A2A', '#9F4560'],
        },
    },
    {
        id: 'preset:plush_bear_4',
        slug: 'plush_bear_4',
        species: 'bear',
        label: 'Sky Bear',
        blurb: 'Cool sky plush',
        posterAsset: 'avatar-presets/plush_bear_4.svg',
        palette: {
            fur: '#8FB8D9',
            furDark: '#5A8BB0',
            belly: '#E8F2FA',
            muzzle: '#F2F8FC',
            nose: '#1E3A4C',
            blush: 'rgba(125, 211, 252, 0.45)',
            backdrop: ['#0F2740', '#3B6F95'],
        },
    },
    {
        id: 'preset:plush_fox_1',
        slug: 'plush_fox_1',
        species: 'fox',
        label: 'Maple Fox',
        blurb: 'Soft maple fox',
        posterAsset: 'avatar-presets/plush_fox_1.svg',
        palette: {
            fur: '#E07A3D',
            furDark: '#B45309',
            belly: '#FFF1E0',
            muzzle: '#FFF7ED',
            nose: '#1C1917',
            blush: 'rgba(251, 146, 60, 0.35)',
            accent: '#FFFFFF',
            backdrop: ['#431407', '#C2410C'],
        },
    },
    {
        id: 'preset:plush_cat_1',
        slug: 'plush_cat_1',
        species: 'cat',
        label: 'Mist Cat',
        blurb: 'Gentle mist cat',
        posterAsset: 'avatar-presets/plush_cat_1.svg',
        palette: {
            fur: '#A8A29E',
            furDark: '#78716C',
            belly: '#F5F5F4',
            muzzle: '#FAFAF9',
            nose: '#BE185D',
            blush: 'rgba(244, 114, 182, 0.35)',
            accent: '#F472B6',
            backdrop: ['#1C1917', '#57534E'],
        },
    },
    {
        id: 'preset:plush_bunny_1',
        slug: 'plush_bunny_1',
        species: 'bunny',
        label: 'Cloud Bunny',
        blurb: 'Fluffy cloud bunny',
        posterAsset: 'avatar-presets/plush_bunny_1.svg',
        palette: {
            fur: '#F5D0FE',
            furDark: '#D8B4FE',
            belly: '#FAE8FF',
            muzzle: '#FDF4FF',
            nose: '#DB2777',
            blush: 'rgba(244, 114, 182, 0.4)',
            accent: '#FBCFE8',
            backdrop: ['#4A044E', '#A21CAF'],
        },
    },
    {
        id: 'preset:plush_owl_1',
        slug: 'plush_owl_1',
        species: 'owl',
        label: 'Twilight Owl',
        blurb: 'Soft twilight owl',
        posterAsset: 'avatar-presets/plush_owl_1.svg',
        palette: {
            fur: '#C4B5FD',
            furDark: '#7C3AED',
            belly: '#EDE9FE',
            muzzle: '#F5F3FF',
            nose: '#F59E0B',
            blush: 'rgba(167, 139, 250, 0.4)',
            accent: '#FBBF24',
            backdrop: ['#1E1B4B', '#5B21B6'],
        },
    },
];

const byId = new Map<string, AvatarPresetDef>(
    AVATAR_PRESET_CATALOG.map((p) => [p.id, p]),
);

export function isAvatarPresetId(value: unknown): value is AvatarPresetId {
    return typeof value === 'string' && byId.has(value.trim());
}

/** True for any well-formed preset: string (known or future slug). */
export function isAvatarPresetSrc(value: unknown): boolean {
    return typeof value === 'string' && AVATAR_PRESET_ID_RE.test(value.trim());
}

/**
 * Resolve a preset id from a raw avatar field — including values accidentally
 * rewritten to `…/storage/preset:plush_bear_1` by older PublicMediaUrl logic.
 */
export function extractAvatarPresetId(src?: string | null): AvatarPresetId | null {
    if (!src) return null;
    const trimmed = src.trim();
    if (isAvatarPresetId(trimmed)) return trimmed;
    const match = trimmed.match(/preset:([a-z0-9_-]+)/i);
    if (!match) return null;
    const id = `preset:${match[1].toLowerCase()}`;
    return isAvatarPresetId(id) ? id : null;
}

export function getAvatarPreset(src?: string | null): AvatarPresetDef | null {
    const id = extractAvatarPresetId(src);
    return id ? byId.get(id) ?? null : null;
}

/** http(s) hosted URL or bundled preset id — safe to PUT to /auth/profile. */
export function isPersistableAvatarUrl(url: string | undefined | null): url is string {
    if (!url) return false;
    const trimmed = url.trim();
    if (isAvatarPresetSrc(trimmed)) return true;
    return /^https?:\/\//i.test(trimmed);
}

/**
 * Muse-style idle for bundled presets on every profile pic surface, including
 * feed cards (32px). Pass `animate={false}` to force a still. Reduced-motion is
 * handled at the Avatar layer.
 */
export function shouldAnimateAvatarPreset(
    _size: 'sm' | 'md' | 'lg' | 'xl' | number | undefined,
    animateProp?: boolean,
): boolean {
    return animateProp !== false;
}
