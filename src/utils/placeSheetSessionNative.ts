import type { Post } from '../types';

export type PlaceSheetTarget = {
    name: string;
    subtitle?: string | null;
    placeId?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    filterType?: 'location' | 'venue' | 'landmark';
    parentFilter?: string | null;
    region?: string | null;
    feedFilter?: string | null;
};

export type ExploreMapRequest = {
    centerName?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    place?: PlaceSheetTarget | null;
};

type PlaceSheetListener = (target: PlaceSheetTarget | null) => void;
type ExploreMapListener = (request: ExploreMapRequest | null) => void;

let sheetTarget: PlaceSheetTarget | null = null;
let mapRequest: ExploreMapRequest | null = null;
const sheetListeners = new Set<PlaceSheetListener>();
const mapListeners = new Set<ExploreMapListener>();

const COUNTRY_SUFFIXES = new Set([
    'ireland',
    'united kingdom',
    'uk',
    'england',
    'scotland',
    'wales',
    'usa',
    'united states',
    'canada',
    'france',
    'germany',
    'italy',
    'spain',
    'japan',
]);

/** Short Discover-style place name: drop a trailing `, Country` suffix. */
export function canonicalPlaceSheetName(
    raw: string,
    filterType?: PlaceSheetTarget['filterType'],
): string {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    if (filterType === 'venue' || filterType === 'landmark') {
        return trimmed.split(',')[0]?.trim() || trimmed;
    }
    const parts = trimmed
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
    if (parts.length >= 2 && COUNTRY_SUFFIXES.has(parts[parts.length - 1].toLowerCase())) {
        return parts.slice(0, -1).join(', ');
    }
    return trimmed;
}

function withCanonicalPlaceQuery(target: PlaceSheetTarget): PlaceSheetTarget {
    const name = canonicalPlaceSheetName(target.name, target.filterType);
    const feedFilter =
        String(target.feedFilter || '').trim() ||
        (target.filterType === 'venue'
            ? `venue:${name}`
            : target.filterType === 'landmark'
              ? `landmark:${name}`
              : name);
    return { ...target, name, feedFilter };
}

function emitSheet(): void {
    sheetListeners.forEach((listener) => listener(sheetTarget));
}

function emitMap(): void {
    mapListeners.forEach((listener) => listener(mapRequest));
}

export function subscribePlaceSheet(listener: PlaceSheetListener): () => void {
    sheetListeners.add(listener);
    listener(sheetTarget);
    return () => {
        sheetListeners.delete(listener);
    };
}

export function subscribeExploreMap(listener: ExploreMapListener): () => void {
    mapListeners.add(listener);
    listener(mapRequest);
    return () => {
        mapListeners.delete(listener);
    };
}

export function openPlaceSheet(target: PlaceSheetTarget): void {
    const next = withCanonicalPlaceQuery(target);
    if (!next.name) return;
    sheetTarget = next;
    emitSheet();
}

export function updatePlaceSheet(target: PlaceSheetTarget): void {
    openPlaceSheet(target);
}

export function closePlaceSheet(): void {
    if (!sheetTarget) return;
    sheetTarget = null;
    emitSheet();
}

export function openExploreMap(request: ExploreMapRequest = {}): void {
    mapRequest = { ...request };
    emitMap();
}

export function closeExploreMap(): void {
    if (!mapRequest) return;
    mapRequest = null;
    emitMap();
}

export function placeTargetFromPost(post: Post): PlaceSheetTarget | null {
    const clean = (value?: string | null) =>
        String(value || '')
            .replace(/^(venue:|landmark:)/i, '')
            .trim();
    const venue = clean(post.venue);
    const landmark = clean(post.landmark);
    const name =
        venue ||
        landmark ||
        clean(post.locationLabel) ||
        clean(post.locationLocal) ||
        clean(post.locationRegional);
    if (!name || name.toLowerCase() === 'unknown location' || name.toLowerCase() === 'gazetteer') {
        return null;
    }
    const filterType = venue ? 'venue' : landmark ? 'landmark' : 'location';
    return {
        name,
        subtitle: [post.locationLocal, post.locationRegional, post.locationNational]
            .map((part) => clean(part))
            .filter(Boolean)
            .join(' · '),
        placeId: post.placeId || null,
        latitude: post.latitude ?? null,
        longitude: post.longitude ?? null,
        filterType,
        parentFilter: clean(post.locationLocal) || clean(post.locationRegional) || null,
        region: clean(post.locationRegional) || clean(post.locationNational) || null,
        feedFilter: filterType === 'venue' ? `venue:${name}` : filterType === 'landmark' ? `landmark:${name}` : name,
    };
}

export function placeTargetFromLabel(
    label: string,
    extras?: Partial<PlaceSheetTarget>,
): PlaceSheetTarget | null {
    const name = String(label || '')
        .replace(/^(venue:|landmark:)/i, '')
        .trim();
    if (!name) return null;
    return { name, ...extras };
}
