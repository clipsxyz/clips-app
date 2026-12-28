import AsyncStorage from '@react-native-async-storage/async-storage';

const archivedKey = (userId: string) => `clips:rn:feedArchivedPosts:${String(userId ?? '').trim()}`;
const notifyKey = (userId: string) => `clips:rn:postNotifyPosts:${String(userId ?? '').trim()}`;

// In-memory cache of archived post IDs per viewer so pagination never re-reads AsyncStorage.
const archivedIdsCache = new Map<string, Set<string>>();

export function invalidateArchivedFeedPostIdsCache(viewerUserId?: string): void {
    if (viewerUserId !== undefined) {
        archivedIdsCache.delete(archivedKey(viewerUserId));
        return;
    }
    archivedIdsCache.clear();
}

async function readIdSet(storageKey: string): Promise<Set<string>> {
    try {
        const raw = await AsyncStorage.getItem(storageKey);
        if (!raw) return new Set();
        const arr = JSON.parse(raw) as unknown;
        if (!Array.isArray(arr)) return new Set();
        return new Set(arr.filter((x): x is string => typeof x === 'string'));
    } catch {
        return new Set();
    }
}

async function writeIdSet(storageKey: string, set: Set<string>): Promise<void> {
    await AsyncStorage.setItem(storageKey, JSON.stringify([...set]));
}

export async function markFeedPostArchivedMobile(viewerUserId: string, postId: string): Promise<void> {
    const k = archivedKey(viewerUserId);
    const s = archivedIdsCache.get(k) ?? (await readIdSet(k));
    s.add(postId);
    archivedIdsCache.set(k, s);
    await writeIdSet(k, s);
}

export async function isFeedPostArchivedMobile(viewerUserId: string, postId: string): Promise<boolean> {
    const s = await getArchivedFeedPostIdsMobile(viewerUserId);
    return s.has(postId);
}

export async function getArchivedFeedPostIdsMobile(viewerUserId: string): Promise<Set<string>> {
    const k = archivedKey(viewerUserId);
    const cached = archivedIdsCache.get(k);
    if (cached) return cached;
    const loaded = await readIdSet(k);
    archivedIdsCache.set(k, loaded);
    return loaded;
}

export async function setPostNotificationsPrefMobile(
    viewerUserId: string,
    postId: string,
    enabled: boolean,
): Promise<void> {
    const k = notifyKey(viewerUserId);
    const s = await readIdSet(k);
    if (enabled) s.add(postId);
    else s.delete(postId);
    await writeIdSet(k, s);
}

export async function hasPostNotificationsPrefMobile(viewerUserId: string, postId: string): Promise<boolean> {
    const s = await readIdSet(notifyKey(viewerUserId));
    return s.has(postId);
}
