/**
 * Feed list fling/drag gate.
 *
 * `scrolling` is a coarse visual flag for decorative preview loops (suggested-follower
 * thumbnails, news tickers, stories rail). It must NOT pause the active newsfeed
 * ExoPlayer: a drag past the touch slop is not a page change, and pausing the playing
 * TextureView on that frame is what froze the clip.
 *
 * Pause / decoder handoff belongs to viewability, settle, and the card actually leaving
 * the viewport — not to this store.
 */

type PauseListener = (postId: string | null) => void;
type ScrollListener = (scrolling: boolean) => void;

let scrolling = false;
const scrollListeners = new Set<ScrollListener>();
const pauseListeners = new Set<PauseListener>();

/**
 * Raise (`true`) or release (`false`) the list-moving flag.
 *
 * This only notifies decorative subscribers. It never publishes a pause target, so
 * `FeedNativeVideo` cannot call `nativePlayer.pause()` just because the finger dragged.
 */
export function setFeedScrollBusy(next: boolean): void {
    if (scrolling === next) return;
    scrolling = next;
    scrollListeners.forEach((fn) => fn(scrolling));
}

/** Coarse "the list is moving" flag, for decorative preview loops only. */
export function getFeedScrollBusy(): boolean {
    return scrolling;
}

export function subscribeFeedScrollBusy(listener: ScrollListener): () => void {
    scrollListeners.add(listener);
    listener(scrolling);
    return () => {
        scrollListeners.delete(listener);
    };
}

/**
 * Always null. Kept so older subscribers cannot re-arm a drag-time pause.
 * Playback pause is gated on settled ownership / leaving the viewport instead.
 */
export function getFeedScrollPauseTarget(): string | null {
    return null;
}

export function subscribeFeedScrollPauseTarget(listener: PauseListener): () => void {
    pauseListeners.add(listener);
    listener(null);
    return () => {
        pauseListeners.delete(listener);
    };
}
