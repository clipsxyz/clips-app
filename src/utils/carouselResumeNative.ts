import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Instagram-style carousel resume.
 *
 * Each time a carousel row leaves the feed viewport (scroll away or app
 * background), we record how far the viewer got and set the next open slide to
 * the first still-unseen index. The next impression — same session or days
 * later — opens on that slide, not always the first.
 */

const STORAGE_KEY = 'gazetteer:carousel-resume-v1';
const MAX_ENTRIES = 200;

function newSessionId(): string {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

let currentSessionId = newSessionId();

/** Optional visit marker (feed focus / refresh / background). Impression finalize drives slide advance. */
export function beginCarouselVisit(): void {
    currentSessionId = newSessionId();
}

type Entry = {
    seenThrough: number;
    resumeIndex: number;
    sessionId: string;
    touchedAt: number;
};

type Store = Record<string, Entry>;

let memory: Store = {};
let hydrated = false;
let hydratePromise: Promise<void> | null = null;
let writeTimer: ReturnType<typeof setTimeout> | null = null;

function clampIndex(index: number, slideCount: number): number {
    if (slideCount <= 1) return 0;
    const max = slideCount - 1;
    if (!Number.isFinite(index)) return 0;
    return Math.min(max, Math.max(0, Math.floor(index)));
}

/** Where a later impression should open. Whole carousel already seen → slide 0. */
export function nextUnseenCarouselIndex(seenThrough: number, slideCount: number): number {
    if (slideCount <= 1) return 0;
    const next = Math.floor(seenThrough) + 1;
    if (next >= slideCount || next < 0) return 0;
    return next;
}

export function carouselStartIndex(
    entry: Pick<Entry, 'resumeIndex'> | null | undefined,
    slideCount: number,
): number {
    if (!entry || slideCount <= 1) return 0;
    return clampIndex(entry.resumeIndex, slideCount);
}

function prune(store: Store): Store {
    const keys = Object.keys(store);
    if (keys.length <= MAX_ENTRIES) return store;
    const sorted = keys.sort((a, b) => (store[a]?.touchedAt ?? 0) - (store[b]?.touchedAt ?? 0));
    const drop = sorted.slice(0, keys.length - MAX_ENTRIES);
    const next = { ...store };
    for (const key of drop) delete next[key];
    return next;
}

function scheduleWrite(): void {
    if (writeTimer) clearTimeout(writeTimer);
    writeTimer = setTimeout(() => {
        writeTimer = null;
        void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(memory)).catch(() => {});
    }, 300);
}

export function hydrateCarouselResume(): Promise<void> {
    if (hydrated) return Promise.resolve();
    if (!hydratePromise) {
        hydratePromise = AsyncStorage.getItem(STORAGE_KEY)
            .then((raw) => {
                if (raw) {
                    const parsed = JSON.parse(raw) as Store;
                    if (parsed && typeof parsed === 'object') {
                        // In-memory updates that landed before hydration must win over disk.
                        memory = { ...parsed, ...memory };
                    }
                }
            })
            .catch(() => {})
            .finally(() => {
                hydrated = true;
            });
    }
    return hydratePromise;
}

void hydrateCarouselResume();

/** Null until the on-device record has loaded. After that, the start slide is known immediately. */
export function peekCarouselResume(postId: string, slideCount: number): number | null {
    if (!hydrated) return null;
    const id = String(postId || '');
    if (!id || slideCount <= 1) return 0;
    return carouselStartIndex(memory[id], slideCount);
}

export async function readCarouselResume(postId: string, slideCount: number): Promise<number> {
    const id = String(postId || '');
    if (!id || slideCount <= 1) return 0;
    await hydrateCarouselResume();
    return carouselStartIndex(memory[id], slideCount);
}

/** While the row is on screen, track the active slide and furthest reach. */
export function rememberCarouselSlide(postId: string, index: number, slideCount: number): void {
    const id = String(postId || '');
    if (!id || slideCount <= 1) return;
    const safe = clampIndex(index, slideCount);
    const prev = memory[id];
    const seenThrough = Math.max(prev?.seenThrough ?? safe, safe);
    memory = prune({
        ...memory,
        [id]: {
            seenThrough,
            resumeIndex: safe,
            sessionId: currentSessionId,
            touchedAt: Date.now(),
        },
    });
    scheduleWrite();
}

/**
 * End of a feed impression: advance the next open slide (scroll-off or background).
 */
export function finalizeCarouselImpression(postId: string, lastIndex: number, slideCount: number): void {
    const id = String(postId || '');
    if (!id || slideCount <= 1) return;
    const safe = clampIndex(lastIndex, slideCount);
    const prev = memory[id];
    const seenThrough = Math.max(prev?.seenThrough ?? safe, safe);
    const nextOpen = nextUnseenCarouselIndex(seenThrough, slideCount);
    memory = prune({
        ...memory,
        [id]: {
            seenThrough,
            resumeIndex: nextOpen,
            sessionId: currentSessionId,
            touchedAt: Date.now(),
        },
    });
    scheduleWrite();
}

const visibleListeners = new Set<() => void>();
let visibleIds = new Set<string>();

export function setVisibleFeedPostIds(ids: string[]): void {
    const next = new Set(ids.filter(Boolean));
    if (next.size === visibleIds.size) {
        let same = true;
        for (const id of next) {
            if (!visibleIds.has(id)) {
                same = false;
                break;
            }
        }
        if (same) return;
    }
    visibleIds = next;
    visibleListeners.forEach((fn) => fn());
}

export function subscribeFeedPostVisible(
    postId: string,
    listener: (visible: boolean) => void,
): () => void {
    const id = String(postId || '');
    const emit = () => listener(visibleIds.has(id));
    visibleListeners.add(emit);
    emit();
    return () => {
        visibleListeners.delete(emit);
    };
}

const onScreenListeners = new Set<() => void>();
let onScreenIds = new Set<string>();

/** Any pixel on screen — used to freeze card height before the 60% autoplay threshold. */
export function setOnScreenFeedPostIds(ids: string[]): void {
    const next = new Set(ids.filter(Boolean));
    if (next.size === onScreenIds.size) {
        let same = true;
        for (const id of next) {
            if (!onScreenIds.has(id)) {
                same = false;
                break;
            }
        }
        if (same) return;
    }
    onScreenIds = next;
    onScreenListeners.forEach((fn) => fn());
}

export function subscribeFeedPostOnScreen(
    postId: string,
    listener: (onScreen: boolean) => void,
): () => void {
    const id = String(postId || '');
    const emit = () => listener(onScreenIds.has(id));
    onScreenListeners.add(emit);
    emit();
    return () => {
        onScreenListeners.delete(emit);
    };
}