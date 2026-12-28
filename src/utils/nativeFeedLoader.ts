import { fetchPostsPage, isDevMockFeedVideoPost } from '../api/posts';
import { isUserBlocked } from '../api/messages';
import { isLaravelApiEnabled, isReactNativeRuntime } from '../config/runtimeEnv';
import type { Post } from '../types';
import {
    filterPostsByContentPrefs,
    type FeedContentPrefs,
} from './feedContentPrefsMobile';
import { getArchivedFeedPostIdsMobile } from './feedEngagementPrefsMobile';
import { isAbortLikeError } from './abortSafe';

export type NativeFeedFetchParams = {
    filter: string;
    cursor: string | number | null;
    limit?: number;
    viewerUserId: string;
    viewerHandle?: string;
    userLocal?: string;
    userRegional?: string;
    userNational?: string;
    parentFilter?: string | null;
    prefs: FeedContentPrefs;
};

type FilterVisibleOpts = {
    viewerUserId: string;
    viewerHandle?: string;
    prefs: FeedContentPrefs;
    /** Reuse across page walks — avoids repeated AsyncStorage reads on RN. */
    archivedIds?: Set<string>;
};

export async function filterVisibleFeedPosts(
    items: Post[],
    opts: FilterVisibleOpts,
): Promise<Post[]> {
    try {
        let visible = items;
        if (opts.viewerHandle) {
            const checks = await Promise.all(
                items.map(async (item) => ({
                    item,
                    blocked: await isUserBlocked(opts.viewerHandle!, item.userHandle).catch(() => false),
                })),
            );
            visible = checks.filter((row) => !row.blocked).map((row) => row.item);
        }
        const archivedIds =
            opts.archivedIds ??
            (await getArchivedFeedPostIdsMobile(opts.viewerUserId).catch(() => new Set<string>()));
        visible = visible.filter((item) => !archivedIds.has(item.id));
        return filterPostsByContentPrefs(visible, opts.prefs, {
            isProtectedDevMockVideo: isDevMockFeedVideoPost,
        });
    } catch (err) {
        console.warn('filterVisibleFeedPosts failed — showing unfiltered page', err);
        return items;
    }
}

const DEFAULT_NATIVE_FEED_LIMIT = 12;

export async function fetchVisibleFeedPage(
    params: NativeFeedFetchParams,
    archivedIds?: Set<string>,
): Promise<{ items: Post[]; nextCursor: string | number | null }> {
    try {
        const page = await fetchPostsPage(
            params.filter,
            params.cursor,
            params.limit ?? DEFAULT_NATIVE_FEED_LIMIT,
            params.viewerUserId,
            params.userLocal ?? '',
            params.userRegional ?? '',
            params.userNational ?? '',
            params.viewerHandle ?? '',
            params.parentFilter ?? null,
        );
        const items = await filterVisibleFeedPosts(page.items, {
            viewerUserId: params.viewerUserId,
            viewerHandle: params.viewerHandle,
            prefs: params.prefs,
            archivedIds,
        });
        return { items, nextCursor: page.nextCursor ?? null };
    } catch (err) {
        if (isAbortLikeError(err)) {
            console.warn('fetchVisibleFeedPage cancelled:', err);
        } else {
            console.error('fetchVisibleFeedPage failed:', err);
        }
        throw err;
    }
}

const INITIAL_FEED_PAGE_WALK_MAX = isReactNativeRuntime() ? 6 : 24;

/** Walk mock/API pages until we find visible posts or hit the end. */
export async function fetchInitialVisibleFeed(
    params: Omit<NativeFeedFetchParams, 'cursor'>,
): Promise<{ items: Post[]; nextCursor: string | number | null }> {
    const archivedIds = await getArchivedFeedPostIdsMobile(params.viewerUserId);

    // Mock/dev on device: one larger page is enough; skip slow multi-page walks.
    if (!isLaravelApiEnabled()) {
        return fetchVisibleFeedPage(
            { ...params, cursor: 0, limit: 16 },
            archivedIds,
        );
    }

    const filter = String(params.filter || '');
    // Venue/landmark first pages are tight SQLite lookups (+ optional parent fallback).
    // Never walk 6 empty pages (~12s) when the location-guard filters a broad result set.
    const isPlaceTagFeed = /^(venue|landmark):/i.test(filter);
    const maxWalk = isPlaceTagFeed ? 1 : INITIAL_FEED_PAGE_WALK_MAX;

    let cursor: string | number | null = 0;
    for (let step = 0; step < maxWalk; step += 1) {
        const page = await fetchVisibleFeedPage({ ...params, cursor }, archivedIds);
        if (page.items.length > 0) {
            return page;
        }
        if (page.nextCursor == null) {
            return { items: [], nextCursor: null };
        }
        cursor = page.nextCursor;
    }
    return { items: [], nextCursor: null };
}
