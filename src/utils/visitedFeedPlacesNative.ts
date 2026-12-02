import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    getVisitedFeedPlaces,
    getVisitedFeedPlacesStorageKey,
    recordVisitedFeedPlace as recordVisitedFeedPlaceCore,
    setVisitedFeedPlacesCache,
} from './visitedFeedPlaces';

/** Load persisted newsfeed visits into the sync cache (native). */
export async function hydrateVisitedFeedPlacesNative(): Promise<string[]> {
    try {
        const raw = await AsyncStorage.getItem(getVisitedFeedPlacesStorageKey());
        const parsed = raw ? (JSON.parse(raw) as unknown) : [];
        const list = Array.isArray(parsed)
            ? parsed.filter((item): item is string => typeof item === 'string')
            : [];
        setVisitedFeedPlacesCache(list);
    } catch {
        setVisitedFeedPlacesCache([]);
    }
    return getVisitedFeedPlaces();
}

/** Record a visit and persist to AsyncStorage. */
export async function recordVisitedFeedPlaceNative(
    place?: string | null,
    label?: string | null,
): Promise<string[]> {
    const next = recordVisitedFeedPlaceCore(place, label);
    try {
        await AsyncStorage.setItem(getVisitedFeedPlacesStorageKey(), JSON.stringify(next));
    } catch {
        /* ignore */
    }
    return next;
}
