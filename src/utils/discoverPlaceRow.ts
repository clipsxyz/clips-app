/** Airbnb-style place row presentation for Discover search. */

export type DiscoverPlaceRowTone = {
    icon: string;
    tint: string;
    badge: string;
};

const TONES: Record<string, DiscoverPlaceRowTone> = {
    nearby: {
        icon: 'locate-outline',
        tint: '#34D399',
        badge: 'rgba(52, 211, 153, 0.18)',
    },
    regional: {
        icon: 'business-outline',
        tint: '#A78BFA',
        badge: 'rgba(167, 139, 250, 0.18)',
    },
    national: {
        icon: 'globe-outline',
        tint: '#60A5FA',
        badge: 'rgba(96, 165, 250, 0.18)',
    },
    city: {
        icon: 'location-outline',
        tint: '#F472B6',
        badge: 'rgba(244, 114, 182, 0.16)',
    },
    venue: {
        icon: 'ticket-outline',
        tint: '#FBBF24',
        badge: 'rgba(251, 191, 36, 0.16)',
    },
    landmark: {
        icon: 'flag-outline',
        tint: '#F97316',
        badge: 'rgba(249, 115, 22, 0.16)',
    },
    street: {
        icon: 'map-outline',
        tint: '#2DD4BF',
        badge: 'rgba(45, 212, 191, 0.16)',
    },
};

export function discoverPlaceRowTone(
    kind: keyof typeof TONES | string | undefined,
): DiscoverPlaceRowTone {
    if (kind && TONES[kind]) return TONES[kind];
    return TONES.city;
}

export function discoverSuggestionRowKind(
    type?: string | null,
): keyof typeof TONES {
    const t = String(type || '').toLowerCase();
    if (t === 'venue') return 'venue';
    if (t === 'landmark') return 'landmark';
    if (t === 'street' || t === 'neighborhood' || t === 'local') return 'street';
    if (t === 'national' || t === 'country') return 'national';
    if (t === 'regional') return 'regional';
    return 'city';
}

export function discoverPlaceSubtitle(parts: {
    kind?: string;
    secondary?: string | null;
    feedHook?: string | null;
}): string {
    const hook = (parts.feedHook || '').trim();
    if (hook) return hook;
    const secondary = (parts.secondary || '').trim();
    if (secondary) return secondary;
    switch (parts.kind) {
        case 'nearby':
            return 'Posts & Shorts near you';
        case 'regional':
            return 'City & metro feed';
        case 'national':
            return 'Nationwide location feed';
        case 'venue':
            return 'Venue & event feed';
        case 'landmark':
            return 'Landmark feed';
        default:
            return 'Open location feed';
    }
}
