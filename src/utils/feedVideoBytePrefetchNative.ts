import type { Post } from '../types';
import { resolvePublicMediaUrl } from '../api/apiBaseUrl';
import {
    isMockDemoVideoPath,
    isPlayableLocalMediaUri,
    resolveMockFeedVideoUrl,
} from '../constants/mockFeedVideos';
import { isVideoMediaUri, resolvePostPlaybackUri } from './postMedia';
import {
    markFeedVideoIoPressure,
    shouldSkipFeedVideoPrefetchNow,
    startFeedDevicePressureMonitor,
    subscribeFeedDevicePressure,
} from './feedDevicePressureNative';
import {
    FEED_VIDEO_PREFETCH_HEAD_BYTES,
    FEED_VIDEO_PREFETCH_TAIL_BYTES,
    FEED_VIDEO_PREFETCH_TIMEOUT_MS,
    FEED_VIDEO_SLOW_PREFETCH_MS,
    isBoundedPrefetchRangeResponse,
} from './feedVideoPrefetchPolicy';

const catalog = new Map<string, string>();
const warmedUris = new Set<string>();
let lastTargetIds: string[] = [];
let inflight: AbortController | null = null;
let inflightUri: string | null = null;
let pressureHooked = false;
/** Once a host ignores Range, further JS fetches would pull whole MP4s into memory. */
let rangeUnsupported = false;

function abortInflight(): void {
    if (!inflight) return;
    inflight.abort();
    inflight = null;
    inflightUri = null;
}

function firstVideoItem(post: Post) {
    const items = post.mediaItems || [];
    return (
        items.find((item) => item?.type === 'video' || isVideoMediaUri(item?.url)) ?? null
    );
}

/** Same public playback URI the feed player will request for this post. */
export function resolveFeedVideoPrefetchUri(post: Post): string | null {
    const raw = resolvePostPlaybackUri(post, firstVideoItem(post));
    if (!raw) return null;
    if (isPlayableLocalMediaUri(raw)) return null;
    const remote =
        /^https?:\/\//i.test(raw) && !isMockDemoVideoPath(raw)
            ? raw
            : resolveMockFeedVideoUrl(raw);
    const resolved = resolvePublicMediaUrl(remote) || remote;
    return /^https?:\/\//i.test(resolved) ? resolved : null;
}

export function setFeedVideoPrefetchCatalog(posts: Post[]): void {
    const nextIds = new Set<string>();
    for (const post of posts) {
        const id = String(post.id);
        nextIds.add(id);
        if (catalog.has(id)) continue;
        const uri = resolveFeedVideoPrefetchUri(post);
        if (!uri) continue;
        catalog.set(id, uri);
    }
    if (catalog.size > nextIds.size) {
        for (const existingId of catalog.keys()) {
            if (!nextIds.has(existingId)) catalog.delete(existingId);
        }
    }
    syncFeedVideoBytePrefetch(lastTargetIds);
}

function hookPressureAbort(): void {
    if (pressureHooked) return;
    pressureHooked = true;
    startFeedDevicePressureMonitor();
    subscribeFeedDevicePressure(() => {
        if (shouldSkipFeedVideoPrefetchNow()) abortInflight();
    });
}

async function readRange(
    uri: string,
    range: string,
    signal: AbortSignal,
    maxBytes: number,
): Promise<void> {
    const response = await fetch(uri, {
        method: 'GET',
        headers: { Range: range },
        signal,
    });
    if (signal.aborted) return;
    const contentRange = response.headers.get('content-range');
    const contentLength = Number(response.headers.get('content-length') || 0);
    if (!isBoundedPrefetchRangeResponse(response.status, contentRange, contentLength, maxBytes)) {
        // Server ignored Range, or the slice is larger than requested. Do not
        // pull the body into JS — a 67MB MP4 becomes a ~94MB base64 string.
        rangeUnsupported = response.status === 200 && !contentRange;
        abortInflight();
        throw new Error('prefetch-range-unsupported');
    }
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
        rangeUnsupported = true;
        throw new Error('prefetch-range-unsupported');
    }
}

async function prefetchUri(uri: string): Promise<void> {
    if (warmedUris.has(uri)) return;
    if (shouldSkipFeedVideoPrefetchNow()) return;
    abortInflight();
    const controller = new AbortController();
    inflight = controller;
    inflightUri = uri;
    const startedAt = Date.now();
    const timeout = setTimeout(() => controller.abort(), FEED_VIDEO_PREFETCH_TIMEOUT_MS);
    try {
        await readRange(
            uri,
            `bytes=0-${FEED_VIDEO_PREFETCH_HEAD_BYTES - 1}`,
            controller.signal,
            FEED_VIDEO_PREFETCH_HEAD_BYTES,
        );
        if (controller.signal.aborted) return;
        await readRange(
            uri,
            `bytes=-${FEED_VIDEO_PREFETCH_TAIL_BYTES}`,
            controller.signal,
            FEED_VIDEO_PREFETCH_TAIL_BYTES,
        );
        if (controller.signal.aborted) return;
        warmedUris.add(uri);
        if (Date.now() - startedAt >= FEED_VIDEO_SLOW_PREFETCH_MS) {
            markFeedVideoIoPressure();
        }
    } catch (error) {
        if (controller.signal.aborted) return;
        const message = error instanceof Error ? error.message : '';
        if (message !== 'prefetch-range-unsupported') {
            markFeedVideoIoPressure();
        }
    } finally {
        clearTimeout(timeout);
        if (inflight === controller) {
            inflight = null;
            inflightUri = null;
        }
    }
}

/** Warm at most one remote MP4 with byte-range fetches. Never mounts a player. */
export function syncFeedVideoBytePrefetch(ids: string[]): void {
    lastTargetIds = ids.map(String);
    hookPressureAbort();
    if (lastTargetIds.length === 0) {
        abortInflight();
        return;
    }
    if (rangeUnsupported || shouldSkipFeedVideoPrefetchNow()) {
        abortInflight();
        return;
    }
    const uri = lastTargetIds.map((id) => catalog.get(id)).find((value) => !!value) ?? null;
    if (!uri) return;
    if (warmedUris.has(uri) || inflightUri === uri) return;
    void prefetchUri(uri);
}
