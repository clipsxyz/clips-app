import type { Post } from '../types';
import { isTextOnlyPost } from './effectiveTextPostStyleNative';
import { feedMediaHeight, RATIO_FALLBACK } from './mediaAspectRatio';
import { postHasVideoMedia } from './postMedia';
import { safePositiveLayoutNumber } from './safeLayoutNative';

/** Flattened feed row. Kept structural so FeedScreen can pass its local union. */
export type FeedListLayoutRow = {
    kind: string;
    id?: string;
    post?: Post;
    ad?: { id?: string | number };
    posts?: Array<{ id?: string | number }>;
    bundleKey?: string;
    suggestion?: { userHandle?: string };
};

const ROW_MARGIN_BOTTOM = 8;
const STORIES_DIVIDER_MARGIN_BOTTOM = 16;
const AFTER_STORIES_MARGIN_TOP = 8;
const POST_HEADER = 52;
const POST_ENGAGEMENT = 52;
const TEXT_CARD_ASPECT = 11 / 10;

/** Wrap `onLayout` height excludes Yoga margins; content size includes them. */
export function feedListRowOuterHeight(
    item: FeedListLayoutRow,
    layoutHeight: number,
    afterStoriesDivider = false,
): number {
    const h = Math.round(layoutHeight);
    if (!(h > 0)) return 0;
    if (item.kind === 'stories24') return h;
    if (item.kind === 'stories24_divider') return h + STORIES_DIVIDER_MARGIN_BOTTOM;
    return h + ROW_MARGIN_BOTTOM + (afterStoriesDivider ? AFTER_STORIES_MARGIN_TOP : 0);
}

export function feedListRowKey(item: FeedListLayoutRow): string {
    if (item.kind === 'post' && item.post) return `post:${item.post.id}`;
    if (
        item.kind === 'interests' ||
        item.kind === 'stories24' ||
        item.kind === 'stories24_divider' ||
        item.kind === 'stories_promo'
    ) {
        return `${item.kind}:${item.id ?? ''}`;
    }
    if (item.kind === 'suggested_follower') {
        return `suggested-follower:${item.suggestion?.userHandle ?? ''}`;
    }
    if (item.kind === 'ad') return `ad:${item.ad?.id ?? ''}`;
    if (item.kind === 'local_business') {
        return `local-business:${(item.posts ?? []).map((p) => p.id).join('-')}`;
    }
    if (item.kind === 'suggested_places') {
        return `suggested-places:${item.bundleKey ?? ''}`;
    }
    return 'feed-row';
}

function firstSlideSize(post: Post): { width?: number; height?: number } {
    const slide = (post.mediaItems || []).find(
        (item) => item?.type === 'image' || item?.type === 'video',
    );
    return {
        width: slide?.width ?? post.width,
        height: slide?.height ?? post.height,
    };
}

/**
 * First-paint height before a row has been measured. After onLayout, the
 * measured cache replaces this so FlatList offsets match painted frames.
 */
export function estimateFeedListRowHeight(
    item: FeedListLayoutRow,
    cardWidth: number,
): number {
    const width = safePositiveLayoutNumber(cardWidth, 360);
    switch (item.kind) {
        case 'stories24':
            return 112;
        case 'stories24_divider':
            return 17;
        case 'stories_promo':
            return 228 + ROW_MARGIN_BOTTOM;
        case 'suggested_follower':
            return 424 + ROW_MARGIN_BOTTOM;
        case 'suggested_places':
            return 345 + ROW_MARGIN_BOTTOM;
        case 'interests':
            return 280 + ROW_MARGIN_BOTTOM;
        case 'ad':
            return Math.round(width * 0.7) + POST_HEADER + POST_ENGAGEMENT + ROW_MARGIN_BOTTOM;
        case 'local_business':
            return Math.round(width * 0.85) + 120 + ROW_MARGIN_BOTTOM;
        case 'post': {
            const post = item.post;
            if (!post) return 560;
            if (isTextOnlyPost(post)) {
                return (
                    POST_HEADER +
                    Math.round(width * TEXT_CARD_ASPECT) +
                    POST_ENGAGEMENT +
                    ROW_MARGIN_BOTTOM
                );
            }
            const size = firstSlideSize(post);
            const mediaHeight = Math.round(
                feedMediaHeight(width, size.width, size.height, {
                    fitLandscape: true,
                    ...(postHasVideoMedia(post) ? { unknownRatio: RATIO_FALLBACK } : {}),
                }),
            );
            return POST_HEADER + mediaHeight + POST_ENGAGEMENT + ROW_MARGIN_BOTTOM;
        }
        default:
            return 320;
    }
}

export function feedListRowLength(
    item: FeedListLayoutRow,
    measuredByKey: Map<string, number>,
    cardWidth: number,
    afterStoriesDivider = false,
): number {
    const measured = measuredByKey.get(feedListRowKey(item));
    if (measured != null && measured > 0) return measured;
    return (
        estimateFeedListRowHeight(item, cardWidth) +
        (afterStoriesDivider && item.kind !== 'stories24' && item.kind !== 'stories24_divider'
            ? AFTER_STORIES_MARGIN_TOP
            : 0)
    );
}

export function feedListRowOffset(
    rows: FeedListLayoutRow[],
    index: number,
    measuredByKey: Map<string, number>,
    cardWidth: number,
    headerOffset: number,
): number {
    let offset = headerOffset;
    const end = Math.max(0, Math.min(index, rows.length));
    for (let i = 0; i < end; i++) {
        const afterStories = i > 0 && rows[i - 1]?.kind === 'stories24_divider';
        offset += feedListRowLength(rows[i], measuredByKey, cardWidth, afterStories);
    }
    return offset;
}

export type FeedListRowPrefixLayout = {
    offsets: number[];
    lengths: number[];
};

/** Precompute prefix-sum offsets and lengths in one O(n) pass so getItemLayout is O(1). */
export function buildFeedListRowPrefixLayout(
    rows: FeedListLayoutRow[],
    measuredByKey: Map<string, number>,
    cardWidth: number,
    headerOffset: number,
): FeedListRowPrefixLayout {
    const n = rows.length;
    const offsets = new Array<number>(n);
    const lengths = new Array<number>(n);
    let runningOffset = headerOffset;
    for (let i = 0; i < n; i += 1) {
        const afterStories = i > 0 && rows[i - 1]?.kind === 'stories24_divider';
        const len = feedListRowLength(rows[i], measuredByKey, cardWidth, afterStories);
        offsets[i] = runningOffset;
        lengths[i] = len;
        runningOffset += len;
    }
    return { offsets, lengths };
}

/**
 * True when an active feed video card has scrolled away from the viewport center
 * and a non-video post (e.g. text-only / still card) now owns the viewport.
 * Used during onScroll, viewability, and settle so previous MP4 audio cuts out
 * immediately instead of lingering while momentum finishes.
 */
export function shouldSilenceFeedVideoForViewport(
    rows: FeedListLayoutRow[],
    layout: FeedListRowPrefixLayout,
    videoPostId: string | null | undefined,
    scrollY: number,
    viewportHeight: number,
): boolean {
    if (!videoPostId || !(viewportHeight > 0) || rows.length === 0) return false;
    const targetId = String(videoPostId);
    const viewTop = scrollY;
    const viewBottom = scrollY + viewportHeight;
    const viewCenter = scrollY + viewportHeight * 0.5;
    let videoIdx = -1;
    let centerIdx = -1;
    for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        const rowTop = layout.offsets[i] ?? 0;
        const rowLen = layout.lengths[i] ?? 0;
        if (row.kind === 'post' && row.post && String(row.post.id) === targetId) {
            videoIdx = i;
        }
        if (centerIdx === -1 && viewCenter >= rowTop && viewCenter < rowTop + rowLen) {
            centerIdx = i;
        }
    }
    if (videoIdx === -1) return false;
    const vTop = layout.offsets[videoIdx] ?? 0;
    const vLen = Math.max(1, layout.lengths[videoIdx] ?? 0);
    const vVisible = Math.max(
        0,
        Math.min(viewBottom, vTop + vLen) - Math.max(viewTop, vTop),
    );
    if (vVisible <= 0) return true;
    const vCoverage = vVisible / viewportHeight;
    const vRatio = vVisible / vLen;
    const centerRow = centerIdx >= 0 ? rows[centerIdx] : null;
    const centerIsNonVideoPost =
        centerRow?.kind === 'post' &&
        Boolean(centerRow.post) &&
        !postHasVideoMedia(centerRow.post as Post);
    if (!centerIsNonVideoPost) return false;
    const cTop = layout.offsets[centerIdx] ?? 0;
    const cLen = Math.max(1, layout.lengths[centerIdx] ?? 0);
    const cVisible = Math.max(
        0,
        Math.min(viewBottom, cTop + cLen) - Math.max(viewTop, cTop),
    );
    const cRatio = cVisible / cLen;
    return (cRatio >= 0.75 && vCoverage < 0.48) || (vCoverage < 0.35 && vRatio < 0.45);
}

/** Video post ids, in feed order, among the given candidate ids. */
export function videoPostIdsInOrder(
    rows: FeedListLayoutRow[],
    candidateIds: string[],
): string[] {
    if (!candidateIds.length || rows.length === 0) return [];
    const wanted = new Set(candidateIds.map(String));
    const ids: string[] = [];
    for (const row of rows) {
        if (row.kind !== 'post' || !row.post) continue;
        const id = String(row.post.id);
        if (!wanted.has(id)) continue;
        if (!postHasVideoMedia(row.post)) continue;
        ids.push(id);
    }
    return ids;
}

/**
 * Recover the MP4 that should own playback after a missed viewability handoff.
 *
 * Prefer videos that already passed the 35% coverage test. Only fall back to
 * partial / 1% on-screen videos when that stricter list is empty, so a still or
 * text card filling the viewport cannot leak audio from a sliver of the next clip.
 */
export function recoverFeedVideoLandingId(
    rows: FeedListLayoutRow[],
    visibleIds: string[],
    partialIds: string[],
    onScreenIds: string[],
    goingDown: boolean,
): string | null {
    const pick = (ids: string[]): string | null => {
        if (!ids.length) return null;
        return goingDown ? ids[ids.length - 1] : ids[0];
    };
    if (visibleIds.length > 0) {
        return pick(videoPostIdsInOrder(rows, visibleIds));
    }
    const partialVideos = videoPostIdsInOrder(rows, partialIds);
    if (partialVideos.length) return pick(partialVideos);
    return pick(videoPostIdsInOrder(rows, onScreenIds));
}
