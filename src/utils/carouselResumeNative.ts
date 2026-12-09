import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Instagram-style carousel resume.
 *
 * The first time a carousel is on screen, it starts at slide 0. If the viewer
 * leaves without swiping, the next app session opens that same post on the
 * next slide. Swiping records the furthest slide, and a later visit continues
 * from the one after it. Within one launch, scrolling away and back returns
 * to the slide they were already on.
 */

const STORAGE_KEY = 'gazetteer:carousel-resume-v1';
const MAX_ENTRIES = 200;

function newSessionId(): string {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

let currentSessionId = newSessionId();

/** A return to the app counts as a new visit, so the next time a carousel appears it can open on an unseen slide. */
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

/** Where a later visit should open. Whole carousel already seen → slide 0. */
export function nextUnseenCarouselIndex(seenThrough: number, slideCount: number): number {
    if (slideCount <= 1) return 0;
    const next = Math.floor(seenThrough) + 1;
    if (next >= slideCount || next < 0) return 0;
    return next;
}

export function carouselStartIndex(
    entry: Pick<Entry, 'seenThrough' | 'resumeIndex' | 'sessionId'> | null | undefined,
    slideCount: number,
    sessionId: string = currentSessionId,
): number {
    if (!entry || slideCount <= 1) return 0;
    if (entry.sessionId === sessionId) {
        return clampIndex(entry.resumeIndex, slideCount);
    }
    return nextUnseenCarouselIndex(entry.seenThrough, slideCount);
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
                    if (parsed && typeof parsed === 'object') memory = parsed;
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

export function rememberCarouselSlide(postId: string, index: number, slideCount: number): void {
    const id = String(postId || '');
    if (!id || slideCount <= 1) return;
    const safe = clampIndex(index, slideCount);
    const prev = memory[id];
    const seenThrough = Math.max(prev?.seenThrough ?? safe, safe);
    // A card still on screen after the app returns keeps the previous visit.
    // Adopting the new session here would pin the old slide and skip the resurface.
    const stillOnPreviousVisit =
        !!prev && prev.sessionId !== currentSessionId && safe <= prev.seenThrough;
    memory = prune({
        ...memory,
        [id]: {
            seenThrough,
            resumeIndex: stillOnPreviousVisit && prev ? prev.resumeIndex : safe,
            sessionId: stillOnPreviousVisit && prev ? prev.sessionId : currentSessionId,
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
