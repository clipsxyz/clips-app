/**
 * Places the viewer has opened as a newsfeed location (Discover / feed switcher).
 * Powers “Users from places you like” — prefer feeds you’ve actually visited.
 */

const STORAGE_KEY = 'clips:visitedFeedPlaces';
const MAX_PLACES = 40;

let cache: string[] = [];
let hydrated = false;
const listeners = new Set<() => void>();

function norm(value: string): string {
    return value.toLowerCase().replace(/\s+/g, ' ').trim();
}

function notify() {
    listeners.forEach((listener) => {
        try {
            listener();
        } catch {
            /* ignore */
        }
    });
}

function persistWeb(places: string[]) {
    try {
        if (typeof localStorage === 'undefined') return;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(places));
    } catch {
        /* ignore */
    }
}

/** Sync snapshot used by suggestion matching. */
export function getVisitedFeedPlaces(): string[] {
    return cache.slice();
}

export function getVisitedFeedPlacesStorageKey(): string {
    return STORAGE_KEY;
}

export function isVisitedFeedPlacesHydrated(): boolean {
    return hydrated;
}

/** Replace the in-memory list (after AsyncStorage / localStorage load). */
export function setVisitedFeedPlacesCache(places: string[]): void {
    const next: string[] = [];
    const seen = new Set<string>();
    for (const raw of places) {
        const value = String(raw || '').trim();
        const key = norm(value);
        if (value.length < 2 || seen.has(key)) continue;
        seen.add(key);
        next.push(value);
        if (next.length >= MAX_PLACES) break;
    }
    cache = next;
    hydrated = true;
    notify();
}

/**
 * Record that the viewer opened this newsfeed location.
 * Keeps most-recent first and de-dupes case-insensitively.
 */
export function recordVisitedFeedPlace(place?: string | null, label?: string | null): string[] {
    const primary = String(label || place || '').trim();
    const secondary = String(place || '').trim();
    const candidates = [primary, secondary].filter((value, index, all) => {
        if (value.length < 2) return false;
        return all.findIndex((item) => norm(item) === norm(value)) === index;
    });
    if (candidates.length === 0) return getVisitedFeedPlaces();

    // Skip home-scope pills that aren't real place feeds.
    const blocked = new Set(['following', 'nearby', 'home', 'gazetteer']);
    const usable = candidates.filter((value) => !blocked.has(norm(value)));
    if (usable.length === 0) return getVisitedFeedPlaces();

    const next = [...usable];
    const seen = new Set(usable.map(norm));
    for (const existing of cache) {
        const key = norm(existing);
        if (seen.has(key)) continue;
        seen.add(key);
        next.push(existing);
        if (next.length >= MAX_PLACES) break;
    }
    cache = next.slice(0, MAX_PLACES);
    hydrated = true;
    persistWeb(cache);
    notify();
    return getVisitedFeedPlaces();
}

/** Web: read localStorage into the sync cache. */
export function hydrateVisitedFeedPlacesFromWeb(): string[] {
    try {
        if (typeof localStorage === 'undefined') {
            hydrated = true;
            return getVisitedFeedPlaces();
        }
        const raw = localStorage.getItem(STORAGE_KEY);
        const parsed = raw ? (JSON.parse(raw) as unknown) : [];
        const list = Array.isArray(parsed)
            ? parsed.filter((item): item is string => typeof item === 'string')
            : [];
        setVisitedFeedPlacesCache(list);
    } catch {
        hydrated = true;
    }
    return getVisitedFeedPlaces();
}

export function subscribeVisitedFeedPlaces(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
