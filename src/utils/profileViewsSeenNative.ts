import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'clips:profileViewsLastSeenAt';

export async function getProfileViewsLastSeenAt(): Promise<number> {
    try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        const n = raw ? Number(raw) : 0;
        return Number.isFinite(n) && n > 0 ? n : 0;
    } catch {
        return 0;
    }
}

export async function markProfileViewsSeen(atMs: number = Date.now()): Promise<void> {
    try {
        await AsyncStorage.setItem(STORAGE_KEY, String(Math.max(0, Math.floor(atMs))));
    } catch {
        /* ignore */
    }
}

export function profileViewsHaveUnseen(
    latestViewedAt: string | null | undefined,
    lastSeenAtMs: number,
): boolean {
    if (!latestViewedAt) return false;
    const latestMs = Date.parse(latestViewedAt);
    if (!Number.isFinite(latestMs)) return false;
    return latestMs > lastSeenAtMs;
}
