/** First MP4 bytes: ftyp/moov (when fast-started) plus the opening GOP. */
export const FEED_VIDEO_PREFETCH_HEAD_BYTES = 786432;
/** Trailing bytes: catches a moov atom stored at the end of a non-fast-start file. */
export const FEED_VIDEO_PREFETCH_TAIL_BYTES = 262144;
export const FEED_VIDEO_PREFETCH_TIMEOUT_MS = 8000;
export const FEED_VIDEO_MEMORY_PRESSURE_COOLDOWN_MS = 20000;
export const FEED_VIDEO_IO_PRESSURE_COOLDOWN_MS = 8000;
export const FEED_VIDEO_SLOW_PREFETCH_MS = 2800;

export type FeedVideoPrefetchPressure = {
    appActive: boolean;
    memoryPressure: boolean;
    ioPressure: boolean;
    connected: boolean;
    slowNetwork: boolean;
};

/**
 * Prefetch may only materialize a 206 slice. A 200 means the server ignored
 * Range and the body is the whole MP4 — too large to pull through RN fetch.
 */
export function isBoundedPrefetchRangeResponse(
    status: number,
    contentRange: string | null,
    contentLength: number,
    maxBytes: number,
): boolean {
    if (status !== 206 || !contentRange) return false;
    if (!Number.isFinite(contentLength) || contentLength <= 0) return true;
    return contentLength <= maxBytes;
}

/** Skip or bail out of byte-range warming when the phone cannot spare memory or I/O. */
export function shouldSkipFeedVideoPrefetch(pressure: FeedVideoPrefetchPressure): boolean {
    return (
        !pressure.appActive ||
        pressure.memoryPressure ||
        pressure.ioPressure ||
        !pressure.connected ||
        pressure.slowNetwork
    );
}

export function isSlowFeedPrefetchNetwork(
    type?: string | null,
    cellularGeneration?: string | null,
): boolean {
    if (type === 'none') return true;
    return cellularGeneration === '2g';
}
