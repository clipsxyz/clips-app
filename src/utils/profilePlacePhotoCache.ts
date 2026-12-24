import { geocodeLocation, placePhotoProxyUrl, searchLocations } from '../api/locations';

const STORAGE_KEY = 'gazetteer_profile_place_photos_v1';
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

type CacheRecord = {
    placeId?: string;
    photoUrl: string | null;
    at: number;
};

const byName = new Map<string, CacheRecord>();
const byPlaceId = new Map<string, CacheRecord>();
const inflight = new Map<string, Promise<string | null>>();
let hydratePromise: Promise<void> | null = null;

function normalizePlaceName(place: string): string {
    return String(place || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
}

function isFresh(record: CacheRecord | undefined): record is CacheRecord {
    return Boolean(record && Date.now() - record.at < CACHE_TTL_MS);
}

async function persistCache(): Promise<void> {
    try {
        const { default: AsyncStorage } = await import('@react-native-async-storage/async-storage');
        const payload = {
            byName: Object.fromEntries(byName.entries()),
            byPlaceId: Object.fromEntries(byPlaceId.entries()),
        };
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
        // web / unavailable
    }
}

function remember(nameKey: string, record: CacheRecord): void {
    byName.set(nameKey, record);
    if (record.placeId) byPlaceId.set(record.placeId, record);
}

/** Load persisted place-photo URLs once so reopening the sheet skips the network. */
export function hydrateProfilePlacePhotoCache(): Promise<void> {
    if (hydratePromise) return hydratePromise;
    hydratePromise = (async () => {
        try {
            const { default: AsyncStorage } = await import('@react-native-async-storage/async-storage');
            const raw = await AsyncStorage.getItem(STORAGE_KEY);
            if (!raw) return;
            const parsed = JSON.parse(raw) as {
                byName?: Record<string, CacheRecord>;
                byPlaceId?: Record<string, CacheRecord>;
            };
            for (const [key, record] of Object.entries(parsed.byName || {})) {
                if (isFresh(record)) byName.set(key, record);
            }
            for (const [key, record] of Object.entries(parsed.byPlaceId || {})) {
                if (isFresh(record)) byPlaceId.set(key, record);
            }
        } catch {
            // ignore corrupt cache
        }
    })();
    return hydratePromise;
}

export function peekProfilePlacePhotoUrl(place: string, placeId?: string | null): string | null {
    const id = String(placeId || '').trim();
    if (id) {
        const hit = byPlaceId.get(id);
        if (isFresh(hit)) return hit.photoUrl;
    }
    const nameHit = byName.get(normalizePlaceName(place));
    return isFresh(nameHit) ? nameHit.photoUrl : null;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
    return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), ms);
        promise
            .then((value) => {
                clearTimeout(timer);
                resolve(value);
            })
            .catch(() => {
                clearTimeout(timer);
                resolve(null);
            });
    });
}

async function resolvePlaceId(place: string, locationHint?: string | null): Promise<string | null> {
    const query = [place.trim(), String(locationHint || '').trim()].filter(Boolean).join(', ');
    try {
        const geo = await withTimeout(geocodeLocation({ q: query || place }), 4000);
        const fromGeo = String(geo?.place_id || '').trim();
        if (fromGeo) return fromGeo;
    } catch {
        // fall through to search
    }
    try {
        const results = await searchLocations(query || place, 3, 'location');
        const match = results.find((row) => String(row.place_id || '').trim());
        const fromSearch = String(match?.place_id || '').trim();
        if (fromSearch) return fromSearch;
    } catch {
        // name fallback below
    }
    return null;
}

/**
 * Resolve a Places thumbnail for a profile place. Prefers Google placeId, then
 * falls back to the place name plus location hint. Dedupes in-flight lookups.
 */
export async function resolveProfilePlacePhotoUrl(
    place: string,
    options?: { placeId?: string | null; locationHint?: string | null },
): Promise<string | null> {
    const name = String(place || '').trim();
    if (!name) return null;
    await hydrateProfilePlacePhotoCache();

    const givenId = String(options?.placeId || '').trim();
    if (givenId) {
        const cachedId = byPlaceId.get(givenId);
        if (isFresh(cachedId)) return cachedId.photoUrl;
    }
    const nameKey = normalizePlaceName(name);
    const cachedName = byName.get(nameKey);
    if (isFresh(cachedName)) return cachedName.photoUrl;

    const pending = inflight.get(nameKey);
    if (pending) return pending;

    const task = (async () => {
        const placeId = givenId || (await resolvePlaceId(name, options?.locationHint));
        if (placeId) {
            const cachedId = byPlaceId.get(placeId);
            if (isFresh(cachedId)) {
                remember(nameKey, cachedId);
                void persistCache();
                return cachedId.photoUrl;
            }
        }
        const locationHint = String(options?.locationHint || '').trim();
        const photoUrl = placeId
            ? placePhotoProxyUrl({ placeId })
            : placePhotoProxyUrl({
                  q: locationHint ? `${name}, ${locationHint}` : name,
              });
        const record: CacheRecord = {
            placeId: placeId || undefined,
            photoUrl,
            at: Date.now(),
        };
        remember(nameKey, record);
        void persistCache();
        return photoUrl;
    })().finally(() => {
        inflight.delete(nameKey);
    });

    inflight.set(nameKey, task);
    return task;
}
