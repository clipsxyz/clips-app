import * as apiClient from './client';
import type { Post } from '../types';
import type { BoostFeedType } from '../components/BoostSelectionModal';

/**
 * BOOST SYSTEM WITH EPOCH TIME TRACKING
 *
 * Similar to Instagram/Meta Boost:
 * - All boost events tracked with epoch timestamps (milliseconds)
 * - Boost duration: 6 hours from activation
 * - Boost expires automatically after 6 hours
 * - Boost can be applied to local, regional, or national feeds
 *
 * Uses Laravel backend when available (Stripe payments). Falls back to in-memory
 * for mock payments when Stripe/backend is not configured.
 */

// BoostedPost shape (in-memory and API responses)
export interface BoostedPost {
    postId: string;
    userId: string;
    feedType: BoostFeedType;
    price: number;
    radiusKm?: number;
    activatedAt: number; // Epoch timestamp when boost was activated
    expiresAt: number; // Epoch timestamp when boost expires
    isActive: boolean;
}

export interface BoostAnalytics {
    hasBoost: boolean;
    isActive: boolean;
    boostId?: number;
    postId: string;
    range?: '24h' | '7d' | 'all';
    feedType?: BoostFeedType | null;
    activatedAt?: string | null;
    expiresAt?: string | null;
    spend?: number;
    spendEur?: number;
    analytics: {
        impressions: number;
        likes: number;
        comments: number;
        shares: number;
        profileVisits: number;
        messageStarts: number;
        costPerProfileVisit: number | null;
        costPerMessageStart: number | null;
        lastUpdatedAt?: string | null;
        trend?: {
            impressions?: Array<{ bucket: string; value: number }>;
            likes?: Array<{ bucket: string; value: number }>;
            comments?: Array<{ bucket: string; value: number }>;
            shares?: Array<{ bucket: string; value: number }>;
        };
        sourceMatchedEventsCount?: number;
    } | null;
}

// Mock boosted posts storage (fallback when backend unavailable)
let boostedPosts: BoostedPost[] = [];

// Short-TTL in-memory cache for /boost/active-ids so pagination pages do not
// re-hit the network on every scroll batch. Invalidated on boost mutations.
const ACTIVE_BOOST_IDS_CACHE_TTL_MS = 60_000;
const activeBoostIdsCache = new Map<BoostFeedType, { ids: string[]; expiresAt: number }>();
const activeBoostIdsInFlight = new Map<BoostFeedType, Promise<string[]>>();

/** Clear cached active boost IDs after starting, extending, pausing, resuming, or stopping a boost. */
export function invalidateActiveBoostCache(feedType?: BoostFeedType): void {
  if (feedType) {
    activeBoostIdsCache.delete(feedType);
    activeBoostIdsInFlight.delete(feedType);
    return;
  }
  activeBoostIdsCache.clear();
  activeBoostIdsInFlight.clear();
}

// (legacy) boost duration handled dynamically based on selected duration.

function notifyBoostActivated(postId: string, feedType?: BoostFeedType): void {
  try {
    // Web-only: RN has no reliable CustomEvent / window.dispatchEvent.
    if (
      typeof window !== 'undefined' &&
      typeof (window as any).CustomEvent === 'function' &&
      typeof window.dispatchEvent === 'function'
    ) {
      window.dispatchEvent(
        new CustomEvent('boostActivated', { detail: { postId, feedType } }),
      );
    }
  } catch {
    // Ignore
  }
  try {
    // RN: notify feed to stamp Sponsored without waiting for a full reload.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { DeviceEventEmitter } = require('react-native');
    DeviceEventEmitter?.emit?.('boostActivated', { postId: String(postId), feedType });
  } catch {
    // Web / non-RN
  }
}

/** Keep the in-memory boost map current so feed/profile labels update before the next API round-trip. */
export function rememberActiveBoostLocally(
  postId: string,
  feedType: BoostFeedType,
  userId = '',
  durationHours = 6,
): void {
  invalidateActiveBoostCache(feedType);
  const id = String(postId);
  const now = Date.now();
  const expiresAt = now + Math.max(1, durationHours) * 60 * 60 * 1000;
  const existing = boostedPosts.find((bp) => String(bp.postId) === id);
  if (existing) {
    existing.isActive = true;
    existing.feedType = feedType;
    existing.expiresAt = Math.max(existing.expiresAt, expiresAt);
    if (userId) existing.userId = userId;
    return;
  }
  boostedPosts.push({
    postId: id,
    userId,
    feedType,
    price: 0,
    activatedAt: now,
    expiresAt,
    isActive: true,
  });
}

/** Stamp Sponsored immediately after checkout, and tell mounted screens to redraw. */
export async function publishBoostActivated(
  postId: string,
  feedType: BoostFeedType,
  opts?: { userId?: string; durationHours?: number; sessionId?: string },
): Promise<void> {
  const id = String(postId);
  rememberActiveBoostLocally(id, feedType, opts?.userId ?? '', opts?.durationHours ?? 6);
  await markPostBoostedLocally(id, feedType);
  notifyBoostActivated(id, feedType);
  try {
    const { DeviceEventEmitter } = require('react-native');
    DeviceEventEmitter?.emit?.('boostStatusRefresh', { sessionId: opts?.sessionId, postId: id, feedType });
  } catch {
    /* web */
  }
}

async function markPostBoostedLocally(
  postId: string,
  feedType: BoostFeedType,
): Promise<void> {
  try {
    // Lazy import avoids circular dependency (posts.ts imports boost.ts).
    const postsMod = await import('./posts');
    postsMod.markPostAsBoosted(postId, feedType);
  } catch {
    // Non-fatal: in-memory boost registry is enough for feed injection.
  }
}

/**
 * Activate boost for a post.
 * - When paymentIntentId is provided (Stripe redirect flow): calls backend to verify and persist.
 * - When not provided (mock form): uses in-memory storage.
 *
 * @param postId - Post ID to boost
 * @param userId - User ID who is boosting
 * @param feedType - Feed type (local, regional, national)
 * @param price - Price paid for boost
 * @param paymentIntentId - Stripe PaymentIntent ID from redirect URL (required for real payments)
 */
export async function activateBoost(
    postId: string,
    userId: string,
    feedType: BoostFeedType,
    price: number,
    paymentIntentId?: string,
    meta?: {
        radiusKm?: number;
        eligibleUsersCount?: number;
        durationHours?: 6 | 12 | 24 | 72;
        centerLocal?: string;
        action?: 'create' | 'extend';
        goal?: 'views' | 'profile_visits' | 'messages';
        placements?: 'feed' | 'feed_and_stories';
    }
): Promise<BoostedPost> {
    if (paymentIntentId) {
        try {
            const res = await apiClient.activateBoostApi({
                paymentIntentId,
                postId,
                feedType,
                userId,
                price,
                radiusKm: meta?.radiusKm,
                eligibleUsersCount: meta?.eligibleUsersCount,
                durationHours: meta?.durationHours,
                centerLocal: meta?.centerLocal,
                action: meta?.action,
                goal: meta?.goal,
                placements: meta?.placements ?? 'feed',
            });
            invalidateActiveBoostCache(feedType);
            notifyBoostActivated(postId, feedType);
            const now = Date.now();
            const expiresAt =
                res?.boost?.expiresAt
                    ? new Date(res.boost.expiresAt).getTime()
                    : now + (meta?.durationHours ?? 6) * 60 * 60 * 1000;
            await markPostBoostedLocally(postId, feedType);
            return {
                postId,
                userId,
                feedType,
                price,
                radiusKm: meta?.radiusKm,
                activatedAt: now,
                expiresAt,
                isActive: true,
            };
        } catch (err) {
            throw err;
        }
    }

    // Mock flow: in-memory only
    const now = Date.now();
    const durationHours = meta?.durationHours ?? 6;
    const expiresAt = now + durationHours * 60 * 60 * 1000;
    const existingBoost = boostedPosts.find((bp) => String(bp.postId) === String(postId) && bp.isActive);

    if (existingBoost && meta?.action === 'extend') {
        existingBoost.expiresAt += durationHours * 60 * 60 * 1000;
        existingBoost.price += price;
        existingBoost.isActive = true;
        invalidateActiveBoostCache(feedType);
        notifyBoostActivated(postId, feedType);
        await markPostBoostedLocally(postId, feedType);
        return existingBoost;
    }

    if (existingBoost) {
        throw new Error('This post already has an active boost. Extend it instead.');
    }

    const boostedPost: BoostedPost = {
        postId: String(postId),
        userId,
        feedType,
        price,
        radiusKm: meta?.radiusKm,
        activatedAt: now,
        expiresAt,
        isActive: true,
    };
    boostedPosts.push(boostedPost);
    invalidateActiveBoostCache(feedType);
    notifyBoostActivated(postId, feedType);
    await markPostBoostedLocally(postId, feedType);
    return boostedPost;
}

/**
 * Check if a post is currently boosted.
 * Checks in-memory first (for mock boosts), then backend API.
 *
 * @param postId - Post ID to check
 * @returns Boosted post if active, null if not boosted or expired
 */
export async function getActiveBoost(postId: string): Promise<BoostedPost | null> {
    const now = Date.now();
    const id = String(postId);

    // Check in-memory FIRST – mock boosts (e.g. Bob's posts) only exist here
    const localBoost = boostedPosts.find(
        (bp) => String(bp.postId) === id && bp.isActive && bp.expiresAt > now
    );
    if (localBoost) return localBoost;

    // Mark expired in-memory boosts
    const expired = boostedPosts.find((bp) => String(bp.postId) === id && bp.expiresAt <= now);
    if (expired) expired.isActive = false;

    // Skip backend when mock mode — otherwise every Boost tile waits on an 8s API timeout.
    const useLaravel = (await import('../config/runtimeEnv')).isLaravelApiEnabled();
    if (!useLaravel) return null;

    // Then try backend API (for real Stripe boosts)
    try {
        const status = await apiClient.getBoostStatusApi(postId);
        if (status.isActive) {
            return {
                postId: id,
                userId: '',
                feedType: status.feedType as BoostFeedType,
                price: Number(status.spendEur) > 0 ? Number(status.spendEur) : 0,
                radiusKm: status.radiusKm ?? undefined,
                activatedAt: status.activatedAt ? new Date(status.activatedAt).getTime() : 0,
                expiresAt: status.expiresAt ? new Date(status.expiresAt).getTime() : 0,
                isActive: true,
            };
        }
    } catch {
        // API failed – no backend boost
    }
    return null;
}

/**
 * Get post IDs that have an active boost for a given feed type (for promoting in feed).
 * Tries backend API first when Laravel is enabled, falls back to in-memory when disabled or unavailable.
 *
 * @param feedType - local | regional | national
 * @returns Array of post IDs that are currently boosted for this feed type
 */
export async function getActiveBoostedPostIds(feedType: BoostFeedType): Promise<string[]> {
    const useLaravel = (await import('../config/runtimeEnv')).isLaravelApiEnabled();
    if (useLaravel) {
        const now = Date.now();
        const cached = activeBoostIdsCache.get(feedType);
        if (cached && cached.expiresAt > now) {
            return cached.ids;
        }
        const existingInFlight = activeBoostIdsInFlight.get(feedType);
        if (existingInFlight) {
            return existingInFlight;
        }
        const req = apiClient
            .getActiveBoostedPostIdsApi(feedType)
            .then((rawIds) => {
                const ids = rawIds.map(String);
                activeBoostIdsCache.set(feedType, {
                    ids,
                    expiresAt: Date.now() + ACTIVE_BOOST_IDS_CACHE_TTL_MS,
                });
                return ids;
            })
            .catch(() => {
                // Backend down (e.g. ERR_CONNECTION_REFUSED) – use in-memory so feed still loads
                const fallbackNow = Date.now();
                return boostedPosts
                    .filter((bp) => bp.isActive && bp.expiresAt > fallbackNow && bp.feedType === feedType)
                    .map((bp) => String(bp.postId));
            })
            .finally(() => {
                if (activeBoostIdsInFlight.get(feedType) === req) {
                    activeBoostIdsInFlight.delete(feedType);
                }
            });
        activeBoostIdsInFlight.set(feedType, req);
        return req;
    }
    const now = Date.now();
    const active = boostedPosts.filter(
        (bp) => bp.isActive && bp.expiresAt > now && bp.feedType === feedType
    );
    return active.map((bp) => String(bp.postId));
}

/**
 * Actively boosted posts → feedType map, fetched in parallel through the short-TTL cache.
 */
export async function getAllActiveBoostLabels(
    feedTypes: BoostFeedType[] = ['local', 'regional', 'national'],
): Promise<Map<string, BoostFeedType>> {
    const map = new Map<string, BoostFeedType>();
    const allowed = new Set<BoostFeedType>(feedTypes);
    const now = Date.now();
    for (const bp of boostedPosts) {
        if (bp.isActive && bp.expiresAt > now && allowed.has(bp.feedType)) {
            map.set(String(bp.postId), bp.feedType);
        }
    }
    const useLaravel = (await import('../config/runtimeEnv')).isLaravelApiEnabled();
    if (useLaravel) {
        const results = await Promise.all(
            feedTypes.map(async (feedType) => {
                try {
                    const ids = await getActiveBoostedPostIds(feedType);
                    return { feedType, ids };
                } catch {
                    return { feedType, ids: [] as string[] };
                }
            }),
        );
        for (const { feedType, ids } of results) {
            for (const id of ids) map.set(String(id), feedType);
        }
    }
    return map;
}

/**
 * Get all active boosts for a user
 * Filters out expired boosts using epoch time
 * 
 * @param userId - User ID
 * @returns Array of active boosted posts
 */
export async function getUserActiveBoosts(userId: string): Promise<BoostedPost[]> {
    const now = Date.now(); // Current epoch timestamp

    // Filter active boosts for this user that haven't expired
    const activeBoosts = boostedPosts.filter(
        bp => bp.userId === userId && bp.isActive && bp.expiresAt > now
    );

    // Mark expired boosts as inactive
    boostedPosts.forEach(bp => {
        if (bp.userId === userId && bp.isActive && bp.expiresAt <= now) {
            bp.isActive = false;
        }
    });

    return activeBoosts;
}

/**
 * Get time remaining for a boost in milliseconds
 * 
 * @param postId - Post ID
 * @returns Time remaining in milliseconds, or 0 if not boosted or expired
 */
export type BoostGoalName = 'views' | 'profile_visits' | 'messages';

export type BoostWindow = {
    isActive: boolean;
    hasBoost: boolean;
    paused: boolean;
    stopped: boolean;
    timeRemaining: number;
    startsAt: number | null;
    expiresAt: number | null;
    durationHours: number;
    radiusKm: number | null;
    eligibleUsersCount: number;
    viewsDelivered: number;
    profileVisits: number;
    messageStarts: number;
    goal: BoostGoalName;
    goalDelivered: number;
    feedType: BoostFeedType | null;
};

export async function getBoostWindow(postId: string): Promise<BoostWindow> {
    const empty: BoostWindow = {
        isActive: false,
        hasBoost: false,
        paused: false,
        stopped: false,
        timeRemaining: 0,
        startsAt: null,
        expiresAt: null,
        durationHours: 0,
        radiusKm: null,
        eligibleUsersCount: 0,
        viewsDelivered: 0,
        profileVisits: 0,
        messageStarts: 0,
        goal: 'views',
        goalDelivered: 0,
        feedType: null,
    };
    const useLaravel = (await import('../config/runtimeEnv')).isLaravelApiEnabled();
    if (!useLaravel) {
        const local = boostedPosts.find((bp) => String(bp.postId) === String(postId));
        if (!local) return empty;
        return {
            isActive: local.isActive && local.expiresAt > Date.now(),
            hasBoost: true,
            paused: false,
            stopped: false,
            timeRemaining: Math.max(0, local.expiresAt - Date.now()),
            startsAt: local.activatedAt,
            expiresAt: local.expiresAt,
            durationHours: 6,
            radiusKm: local.radiusKm ?? null,
            eligibleUsersCount: 0,
            viewsDelivered: 0,
            profileVisits: 0,
            messageStarts: 0,
            goal: 'views',
            goalDelivered: 0,
            feedType: local.feedType,
        };
    }
    try {
        const status = await apiClient.getBoostStatusApi(postId);
        const starts = status.startsAt || status.activatedAt;
        const goal = status.goal === 'profile_visits' || status.goal === 'messages' ? status.goal : 'views';
        return {
            isActive: !!status.isActive,
            hasBoost: status.hasBoost !== false && !!(status.expiresAt || status.activatedAt),
            paused: !!status.paused,
            stopped: !!status.stopped,
            timeRemaining: Number(status.timeRemaining) || 0,
            startsAt: starts ? new Date(starts).getTime() : null,
            expiresAt: status.expiresAt ? new Date(status.expiresAt).getTime() : null,
            durationHours: Number(status.durationHours) || 0,
            radiusKm: status.radiusKm ?? null,
            eligibleUsersCount: Number(status.eligibleUsersCount) || 0,
            viewsDelivered: Number(status.viewsDelivered) || 0,
            profileVisits: Number(status.profileVisits) || 0,
            messageStarts: Number(status.messageStarts) || 0,
            goal,
            goalDelivered: Number(status.goalDelivered) || 0,
            feedType: (status.feedType as BoostFeedType) || null,
        };
    } catch {
        return empty;
    }
}

export async function updateBoostDelivery(
    postId: string,
    action: 'pause' | 'resume' | 'stop',
): Promise<BoostWindow> {
    const useLaravel = (await import('../config/runtimeEnv')).isLaravelApiEnabled();
    if (useLaravel) {
        await apiClient.updateBoostDeliveryApi(postId, action);
    }
    invalidateActiveBoostCache();
    return getBoostWindow(postId);
}

export async function getBoostTimeRemaining(postId: string): Promise<number> {
    const boost = await getActiveBoost(postId);
    if (!boost) return 0;

    const now = Date.now();
    const remaining = boost.expiresAt - now; // Time difference in milliseconds
    return Math.max(0, remaining);
}

/**
 * Check if a post should be shown in a boosted feed
 * Uses epoch time to check if boost is still active
 * 
 * @param post - Post to check
 * @param feedType - Feed type to check boost for
 * @returns true if post should be shown as boosted, false otherwise
 */
export async function shouldShowAsBoosted(
    post: Post,
    feedType: 'local' | 'regional' | 'national' | 'following'
): Promise<boolean> {
    const boost = await getActiveBoost(post.id);
    if (!boost || !boost.isActive) return false;

    // Check if boost matches the feed type
    if (feedType === 'local' && boost.feedType === 'local') return true;
    if (feedType === 'regional' && boost.feedType === 'regional') return true;
    if (feedType === 'national' && boost.feedType === 'national') return true;

    return false;
}

/**
 * Clean up expired boosts
 * Called periodically to remove expired boosts
 */
export async function cleanupExpiredBoosts(): Promise<void> {
    const now = Date.now(); // Current epoch timestamp

    boostedPosts.forEach(bp => {
        if (bp.isActive && bp.expiresAt <= now) {
            bp.isActive = false;
        }
    });

    // Optionally remove old inactive boosts (older than 7 days)
    const sevenDaysAgo = now - (7 * 24 * 60 * 60 * 1000);
    boostedPosts = boostedPosts.filter(
        bp => bp.isActive || bp.expiresAt > sevenDaysAgo
    );
}

/**
 * Get boost statistics for a post
 * 
 * @param postId - Post ID
 * @returns Boost statistics
 */
export async function getBoostStats(postId: string): Promise<{
    isActive: boolean;
    timeRemaining: number; // Milliseconds
    feedType: BoostFeedType | null;
    activatedAt: number | null; // Epoch timestamp
    expiresAt: number | null; // Epoch timestamp
}> {
    const boost = await getActiveBoost(postId);
    const timeRemaining = await getBoostTimeRemaining(postId);

    if (!boost) {
        return {
            isActive: false,
            timeRemaining: 0,
            feedType: null,
            activatedAt: null,
            expiresAt: null
        };
    }

    return {
        isActive: true,
        timeRemaining,
        feedType: boost.feedType,
        activatedAt: boost.activatedAt,
        expiresAt: boost.expiresAt
    };
}

export type BoostPostListStatus = 'all' | 'ready' | 'active' | 'ended';

export type BoostPostCounts = {
    all: number;
    ready: number;
    active: number;
    ended: number;
};

export type BoostPostsPage = {
    status: BoostPostListStatus;
    counts: BoostPostCounts;
    posts: any[];
};

const EMPTY_BOOST_COUNTS: BoostPostCounts = { all: 0, ready: 0, active: 0, ended: 0 };

/** Owner posts for one Boost screen tab, with counts for every tab. */
export async function fetchBoostPosts(status: BoostPostListStatus = 'all'): Promise<BoostPostsPage> {
    const data = await apiClient.apiRequest(`/boost/posts?status=${encodeURIComponent(status)}`);
    const counts = data?.counts ?? {};
    const resolved = (data?.status === 'ready' || data?.status === 'active' || data?.status === 'ended' || data?.status === 'all')
        ? data.status
        : status;
    return {
        status: resolved,
        counts: {
            all: Number(counts.all ?? EMPTY_BOOST_COUNTS.all),
            ready: Number(counts.ready ?? EMPTY_BOOST_COUNTS.ready),
            active: Number(counts.active ?? EMPTY_BOOST_COUNTS.active),
            ended: Number(counts.ended ?? EMPTY_BOOST_COUNTS.ended),
        },
        posts: Array.isArray(data?.posts) ? data.posts : [],
    };
}

export async function confirmBoostCheckout(sessionId: string): Promise<{ post_id?: string; feed_type?: BoostFeedType }> {
    const data = await apiClient.apiRequest('/boosts/confirm-checkout', {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionId }),
    }) as { post_id?: string; feed_type?: BoostFeedType; error?: string };
    if (data?.error) throw new Error(data.error);
    invalidateActiveBoostCache(data?.feed_type);
    return { post_id: data?.post_id, feed_type: data?.feed_type };
}

export async function getBoostAnalytics(postId: string, range: '24h' | '7d' | 'all' = 'all'): Promise<BoostAnalytics> {
    try {
        return await apiClient.getBoostAnalyticsApi(postId, range);
    } catch {
        const stats = await getBoostStats(postId);
        return {
            hasBoost: stats.isActive,
            isActive: stats.isActive,
            postId,
            range,
            feedType: stats.feedType,
            activatedAt: stats.activatedAt ? new Date(stats.activatedAt).toISOString() : null,
            expiresAt: stats.expiresAt ? new Date(stats.expiresAt).toISOString() : null,
            spendEur: undefined,
            analytics: null,
        };
    }
}

