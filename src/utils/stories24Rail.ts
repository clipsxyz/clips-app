import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchFollowedUsersStoryGroups } from '../api/stories';
import {
    isHandleStoryRingSeen,
    isStoryMarkedViewed,
    reviveStoryRingForHandle,
    storyHasViewed,
} from './storyViewedStore';
import { getFollowedUsers, posts as localPosts } from '../api/posts';
import { getAvatarForHandle } from '../api/users';
import { formatTextOnlyFeedByline } from './feedTextBubble';
import { storyRailLinkLabel } from './storyLinkBrand';
import {
    isVideoUrl,
    pickStoryMediaUri,
    pickStoryPosterUri,
    resolveStoryMediaUrl,
    resolveStoryVideoPlaybackUrl,
} from './storyMediaNative';

export type Stories24RailItem = {
    handle: string;
    title: string;
    subtitle?: string;
    thumb?: string;
    previewVideoUrl?: string;
    /** Latest story id — used to mark seen on rail tap. */
    storyId?: string;
    storyIds?: string[];
    /** True when every active story on this card has been viewed. */
    hasViewed?: boolean;
    /**
     * Poster's real profile avatar. Preferred source for the rail ring and the
     * StoriesPromoCard avatar stack. Deliberately separate from the mock-map
     * avatar below, which is only ever used as a last-resort card thumbnail.
     */
    avatarUrl?: string;
    /** Paid story bubble. Organic rail order is unchanged apart from this slot. */
    sponsored?: boolean;
    boostId?: number;
    /**
     * Colors of a text-only Short. Painted only when that Short has no picture,
     * so the card is the text card itself and not another Short's photo.
     */
    coverColors?: string[];
};

/** RN AsyncStorage key — keep in sync with web `clips:stories24OpenedFromRailHandle` semantics. */
export const STORIES24_FROM_RAIL_HANDLE_KEY = 'clips:rn:stories24OpenedFromRailHandle';
/** Minimum Shorts splash time so the Stories vibe can play (~2–3s). */
export const STORIES24_LOADING_HOLD_MS = 2500;
/** Play-badge pop/fade into the story frame once hold + content are ready. */
export const STORIES24_SPLASH_EXIT_MS = 180;
/** Card → fullscreen expand before navigating to Stories (Threads-style spring morph). */
export const STORIES24_EXPAND_MS = 420;
/** Fullscreen → card shrink (Apple TV decelerate into tile). */
export const STORIES24_COLLAPSE_MS = 560;
export const STORIES24_ADD_YOURS_HANDLE = '__add_yours__';

/** RN AsyncStorage — keep in sync with web `clips:stories24RailReturn`. */
export const STORIES24_RAIL_RETURN_KEY = 'clips:rn:stories24RailReturn';

/** RN AsyncStorage — keep in sync with web feed scroll restore keys. */
export const STORIES24_FEED_SCROLL_Y_KEY = 'clips:rn:stories24FeedScrollY';
export const STORIES24_RESTORE_FEED_SCROLL_FLAG = 'clips:rn:stories24RestoreFeedScroll';

export type Stories24RailReturnPayload = {
    handle: string;
    previewThumb?: string;
    previewVideoUrl?: string;
};

/** Sync handoff so feed can start shrink before AsyncStorage round-trip. */
let stories24RailReturnSync: Stories24RailReturnPayload | null = null;

export function setStories24RailReturnSync(payload: Stories24RailReturnPayload): void {
    stories24RailReturnSync = payload;
}

export function takeStories24RailReturnSync(): Stories24RailReturnPayload | null {
    const next = stories24RailReturnSync;
    stories24RailReturnSync = null;
    return next;
}

export function normalizeStories24Handle(handle: string): string {
    return (handle || '').trim().toLowerCase().replace(/^@/, '');
}

/** Web sessionStorage key — must match App.tsx / StoriesPage. */
export const STORIES24_WEB_FROM_RAIL_HANDLE_KEY = 'clips:stories24OpenedFromRailHandle';

export function getStories24RailHandles(items: Stories24RailItem[]): string[] {
    return items
        .map((item) => item.handle)
        .filter((handle) => handle && handle !== STORIES24_ADD_YOURS_HANDLE);
}

export function isStories24AddYoursHandle(handle: string | undefined | null): boolean {
    if (!handle) return false;
    return normalizeStories24Handle(handle) === normalizeStories24Handle(STORIES24_ADD_YOURS_HANDLE);
}

/** First real story card in the rail (same order as feed strip; skips Add yours). */
export function getFirstStories24StoryItem(items: Stories24RailItem[]): Stories24RailItem | null {
    return pickFirstStories24RailStory(items);
}

/** First story card in rail scroll order (never the Add yours placeholder). */
export function pickFirstStories24RailStory(items: Stories24RailItem[]): Stories24RailItem | null {
    return (
        items.find((item) => item.handle && !isStories24AddYoursHandle(item.handle)) ?? null
    );
}

/**
 * An account is watched only when every current story has been seen.
 * A newer unwatched story pulls them back to the front of the tray.
 */
export function stories24RailItemIsSeen(item: Stories24RailItem): boolean {
    if (isStories24AddYoursHandle(item.handle)) return false;
    const ids =
        item.storyIds && item.storyIds.length > 0
            ? item.storyIds
            : item.storyId
              ? [item.storyId]
              : [];
    if (ids.length > 0) {
        if (ids.every((id) => isStoryMarkedViewed(id))) return true;
        if (!item.hasViewed) return false;
        const watchedLocally = ids.some((id) => isStoryMarkedViewed(id));
        const allLocal = ids.every((id) => isStoryMarkedViewed(id));
        if (watchedLocally && !allLocal) return false;
        return true;
    }
    return !!item.hasViewed || isHandleStoryRingSeen(item.handle);
}

/**
 * Instagram tray order: your story stays first, unwatched accounts follow in
 * their current order, and fully watched accounts move to the back.
 */
/**
 * Re-light avatar rings after a rail network refresh finds authors with unwatched Shorts.
 * Only call from async reload paths — not from render or viewedVersion effects.
 */
export function reviveStoryRingsForRailItems(items: Stories24RailItem[]): void {
    for (const item of items) {
        if (isStories24AddYoursHandle(item.handle)) continue;
        if (stories24RailItemIsSeen(item)) continue;
        // Only revive when the handle was latched "seen" from an earlier watch.
        if (!isHandleStoryRingSeen(item.handle)) continue;
        reviveStoryRingForHandle(item.handle);
    }
}

export function orderStories24RailItems(
    items: Stories24RailItem[],
    viewerHandle?: string | null,
): Stories24RailItem[] {
    const viewer = normalizeStories24Handle(viewerHandle || '');
    const addYours: Stories24RailItem[] = [];
    const mine: Stories24RailItem[] = [];
    const unseen: Stories24RailItem[] = [];
    const seen: Stories24RailItem[] = [];
    for (const item of items) {
        if (isStories24AddYoursHandle(item.handle)) {
            addYours.push(item);
            continue;
        }
        if (viewer && normalizeStories24Handle(item.handle) === viewer) {
            mine.push(item);
            continue;
        }
        if (stories24RailItemIsSeen(item)) seen.push(item);
        else unseen.push(item);
    }
    return [...addYours, ...mine, ...unseen, ...seen];
}

type OrderableStoryGroup = {
    userHandle: string;
    stories?: Array<{ id?: string; hasViewed?: boolean; has_viewed?: boolean }>;
};

/** Same seen/unseen signal the feed rail uses, for one inbox story author. */
export function storyGroupAsRailItem(group: OrderableStoryGroup): Stories24RailItem {
    const stories = group.stories || [];
    const storyIds = stories.map((story) => story.id).filter((id): id is string => !!id);
    return {
        handle: group.userHandle,
        title: group.userHandle,
        storyId: storyIds[0],
        storyIds,
        hasViewed: stories.length > 0 && stories.every((story) => storyHasViewed(story)),
    };
}

/** Inbox story bubbles: your story, then unwatched, then watched. */
export function orderStoryGroupsLikeRail<T extends OrderableStoryGroup>(
    groups: T[],
    viewerHandle?: string | null,
): T[] {
    const buckets = new Map<string, T[]>();
    const items = groups.map((group) => {
        const key = normalizeStories24Handle(group.userHandle);
        const bucket = buckets.get(key);
        if (bucket) bucket.push(group);
        else buckets.set(key, [group]);
        return storyGroupAsRailItem(group);
    });
    return orderStories24RailItems(items, viewerHandle)
        .map((item) => buckets.get(normalizeStories24Handle(item.handle))?.shift())
        .filter((group): group is T => !!group);
}

/** Ranked cards shown in the horizontal rail. 1–10, then a View all card when more remain. */
export const STORIES24_RAIL_MAX_CARDS = 10;

/** Balanced rail inset so the first/last cards don't clip against the screen edge. */
export const STORIES24_RAIL_PAD = 12;
/** Space between Shorts header cards — snap interval is card width + this gap. */
export const STORIES24_RAIL_CARD_GAP = 10;
/**
 * Pull the first card into the empty right pad of the Your Shorts canvas.
 * The curved label sits on the left of the chip, so that pad otherwise reads as a wide hole.
 */
export const STORIES24_RAIL_OWN_SHORTS_PULL = 18;

/** Layout gap between the Your Shorts slot and the first card. */
export function stories24RailOwnShortsGap(): number {
    return STORIES24_RAIL_CARD_GAP - STORIES24_RAIL_OWN_SHORTS_PULL;
}
/** Card occupies ~68% of the remaining rail so the next Short peeks more clearly. */
export const STORIES24_RAIL_CARD_WIDTH_RATIO = 0.68;
export const STORIES24_RAIL_CARD_MIN_WIDTH = 168;
export const STORIES24_RAIL_CARD_MAX_WIDTH = 275;
/** Minimum visible slice of the next card at rest. */
export const STORIES24_RAIL_MIN_PEEK = 36;

/**
 * Width of the remaining rail after the Your Shorts chip and the first gap.
 * `leadingSlotWidth` is the chip slot, not the cards.
 */
export function stories24RailRemainingWidth(screenWidth: number, leadingSlotWidth: number): number {
    return Math.max(
        0,
        screenWidth - STORIES24_RAIL_PAD - leadingSlotWidth - stories24RailOwnShortsGap(),
    );
}

/** Compact card width that leaves a clear peek of the next Short at rest. */
export function stories24RailCardWidth(screenWidth: number, leadingSlotWidth: number): number {
    const remaining = stories24RailRemainingWidth(screenWidth, leadingSlotWidth);
    const preferred = Math.round(remaining * STORIES24_RAIL_CARD_WIDTH_RATIO);
    const maxForPeek = remaining - STORIES24_RAIL_CARD_GAP - STORIES24_RAIL_MIN_PEEK;
    const clamped = Math.min(
        STORIES24_RAIL_CARD_MAX_WIDTH,
        Math.max(STORIES24_RAIL_CARD_MIN_WIDTH, preferred),
    );
    return Math.max(
        STORIES24_RAIL_CARD_MIN_WIDTH,
        Math.min(clamped, Math.max(STORIES24_RAIL_CARD_MIN_WIDTH, maxForPeek)),
    );
}

export function stories24RailSnapInterval(cardWidth: number): number {
    return cardWidth + STORIES24_RAIL_CARD_GAP;
}

/**
 * Trailing pad so the last card can snap into the first card's rest position.
 * Extra space sits off-screen at rest, so left/right insets still look balanced.
 */
export function stories24RailEndPadding(
    screenWidth: number,
    cardWidth: number,
    leadingSlotWidth: number,
): number {
    const needed =
        screenWidth -
        STORIES24_RAIL_PAD -
        leadingSlotWidth -
        stories24RailOwnShortsGap() -
        cardWidth;
    return Math.max(STORIES24_RAIL_PAD, Math.ceil(needed));
}

export type Stories24RailDisplayItem = {
    item: Stories24RailItem;
    /** 0-based story index; the card paints `index + 1`. `null` for the Add yours CTA. */
    index: number | null;
};

/**
 * Cap the rail *render* at {@link STORIES24_RAIL_MAX_CARDS} story cards while always
 * keeping the Add yours CTA. Pure display helper: the uncapped `items` array must keep
 * driving `railHandles`, so the full-screen viewer still swipes past rank 10.
 */
export function rankStories24RailItems(items: Stories24RailItem[]): Stories24RailDisplayItem[] {
    const ranked: Stories24RailDisplayItem[] = [];
    let next = 0;
    for (const item of items) {
        if (isStories24AddYoursHandle(item.handle)) {
            ranked.push({ item, index: null });
            continue;
        }
        if (next >= STORIES24_RAIL_MAX_CARDS) break;
        ranked.push({ item, index: next });
        next += 1;
    }
    return ranked;
}

export type Stories24OpenTarget = {
    item: Stories24RailItem;
    railHandles: string[];
};

/** Resolve header / play-button open target from current rail items. */
export function resolveStories24OpenTarget(items: Stories24RailItem[]): Stories24OpenTarget | null {
    const item = pickFirstStories24RailStory(items);
    if (!item) return null;
    return { item, railHandles: getStories24RailHandles(items) };
}

/** Empty View Shorts CTA when nobody you follow has an active 24h Short. */
export const FOLLOWED_SHORTS_EMPTY_TITLE = 'No Shorts right now';
export const FOLLOWED_SHORTS_EMPTY_BODY =
    'People you follow haven’t posted any Shorts in the last 24 hours.';
export const FOLLOWED_SHORTS_EMPTY_CTA = 'Return to Newsfeed';

/** True when a rail/list open has no followed (non-self) Shorts to play. */
export function hasFollowedActiveShorts(
    items: Array<{ handle?: string | null; userHandle?: string | null }>,
    viewerHandle?: string | null,
): boolean {
    const viewer = normalizeStories24Handle(viewerHandle || '');
    for (const item of items) {
        const handle = normalizeStories24Handle(item.handle || item.userHandle || '');
        if (!handle || isStories24AddYoursHandle(handle)) continue;
        if (viewer && handle === viewer) continue;
        return true;
    }
    return false;
}

/** Navigation params shared by feed rail cards and header play (RN Stories screen). */
export function buildStories24StoryNavParams(
    item: Stories24RailItem,
    railHandles: string[],
): {
    openUserHandle: string;
    fromStories24Rail: boolean;
    railHandles: string[];
    previewThumb?: string;
    previewVideoUrl?: string;
    /** Prefer this Short id (boosted creative) when the author has several. */
    openStoryId?: string;
    sponsored?: boolean;
    boostId?: number;
    /** Clear stale solo params that React Navigation may merge from a prior open. */
    soloMode: false;
    targetHandle: undefined;
} {
    const isPromoted = item.sponsored === true || Number(item.boostId) > 0;
    return {
        openUserHandle: item.handle,
        fromStories24Rail: true,
        railHandles,
        previewThumb: item.thumb,
        previewVideoUrl: item.previewVideoUrl,
        openStoryId: item.storyId || undefined,
        sponsored: isPromoted ? true : undefined,
        boostId: isPromoted && Number(item.boostId) > 0 ? Number(item.boostId) : undefined,
        soloMode: false,
        targetHandle: undefined,
    };
}

type RailCoverStory = {
    mediaUrl?: string;
    mediaType?: 'image' | 'video';
    text?: string;
    textStyle?: { background?: string };
    stickers?: Array<{ textContent?: string; sticker?: { category?: string } }>;
    videoPosterUrl?: string;
    linkPreview?: { imageUrl?: string };
    sharedFromPost?: string;
};

type RailSharedPost = {
    mediaUrl?: string;
    mediaType?: string;
    videoPosterUrl?: string;
    mediaItems?: Array<{ type?: string; url?: string; posterUrl?: string }>;
};

export type RailCover = {
    thumb?: string;
    previewVideoUrl?: string;
    /** Words from this Short only. Empty when the Short has no caption. */
    words: string;
    coverColors?: string[];
};

function coverColorsFromBackground(background?: string): string[] {
    const bg = (background || '').trim();
    if (bg.startsWith('#')) return [bg, bg];
    const hex = bg.match(/#[0-9a-fA-F]{3,8}/g);
    if (hex && hex.length >= 2) return [hex[0], hex[hex.length - 1]];
    if (hex && hex.length === 1) return [hex[0], hex[0]];
    return ['#1A1A1A', '#1A1A1A'];
}

/** Camera captions live on a text sticker, not on story.text. */
function wordsFromStory(story: RailCoverStory): string {
    const direct = (story.text || (story as { text_content?: string }).text_content || '').trim();
    if (direct) return direct;
    for (const overlay of story.stickers || []) {
        const text = (overlay.textContent || '').trim();
        if (!text) continue;
        const category = (overlay.sticker?.category || '').trim().toLowerCase();
        if (category === 'location') continue;
        return text;
    }
    return '';
}

/**
 * Picture and words for one Shorts card. Always the newest Short.
 * An older Short's photo is never used under this Short's caption.
 */
export function railCoverFromStories(
    stories: RailCoverStory[],
    sharedPost?: RailSharedPost | null,
): RailCover {
    const latest = stories[0];
    if (!latest) return { words: '' };

    const latestMediaUrl = pickStoryMediaUri(latest) || resolveStoryMediaUrl(latest.mediaUrl);
    const latestMediaType = latest.mediaType;
    const usablePoster = (url?: string | null) => {
        const raw = (url || '').trim();
        if (!raw || raw === 'public' || raw === 'close_friends' || raw === 'only_me') {
            return undefined;
        }
        if (isVideoUrl(raw) || /^(file:|content:|blob:|ph:)/i.test(raw)) return undefined;
        const resolved = resolveStoryMediaUrl(raw);
        if (!resolved || isVideoUrl(resolved)) return undefined;
        if (!/^https?:\/\//i.test(resolved) && !resolved.startsWith('/')) return undefined;
        return resolved;
    };
    const jpegBesideVideo = (url?: string | null) => {
        const raw = (url || '').trim();
        if (!isVideoUrl(raw)) return undefined;
        const swapped = raw.replace(/\.(mp4|webm|mov|m4v)(\?|#|$)/i, '.jpg$2');
        return swapped === raw ? undefined : usablePoster(swapped);
    };
    const still =
        usablePoster(pickStoryPosterUri(latest) || latest.videoPosterUrl) ||
        usablePoster(latest.linkPreview?.imageUrl) ||
        usablePoster(sharedPost?.videoPosterUrl) ||
        usablePoster(sharedPost?.mediaItems?.find((item) => item?.type === 'video' && item.posterUrl)?.posterUrl) ||
        usablePoster(sharedPost?.mediaItems?.find((item) => item?.type === 'image' && item.url)?.url) ||
        usablePoster(sharedPost?.mediaType === 'image' ? sharedPost.mediaUrl : undefined) ||
        (latestMediaType === 'video' || isVideoUrl(latestMediaUrl)
            ? undefined
            : usablePoster(latestMediaUrl));
    const previewVideoUrl =
        latestMediaType === 'video' || isVideoUrl(latestMediaUrl)
            ? resolveStoryVideoPlaybackUrl(latestMediaUrl)
            : sharedPost?.mediaType === 'video'
              ? resolveStoryVideoPlaybackUrl(sharedPost.mediaUrl)
              : undefined;
    // A sibling .jpg beside the clip is often a black leader frame. When the
    // video itself can paint, leave the still empty so the card uses the first frame.
    const stillOrSibling = still || (previewVideoUrl ? undefined : jpegBesideVideo(latestMediaUrl));
    const words = wordsFromStory(latest);
    const coverColors =
        !stillOrSibling && !previewVideoUrl && words ? coverColorsFromBackground(latest.textStyle?.background) : undefined;
    return {
        thumb: stillOrSibling,
        previewVideoUrl,
        words,
        coverColors,
    };
}

export async function buildStories24RailItems(
    userId: string,
    userHandle?: string | null,
    viewerAvatarUrl?: string | null,
    _filter: string | null = 'following',
): Promise<Stories24RailItem[]> {
    const followedUserHandles = await getFollowedUsers(userId);
    const groups = await fetchFollowedUsersStoryGroups(
        userId,
        followedUserHandles || [],
    );
    const normalizedViewerHandle = (userHandle || '').trim().toLowerCase();
    const viewerAvatar = (viewerAvatarUrl || '').trim() || undefined;

    const nextItems: Stories24RailItem[] = [];
    for (const group of groups) {
        const sortedStories = [...(group.stories || [])].sort(
            (a, b) => (b.createdAt || 0) - (a.createdAt || 0),
        );
        const latest = sortedStories[0];
        if (!latest) continue;

        const sharedPost = latest.sharedFromPost
            ? localPosts.find((p) => String(p.id) === String(latest.sharedFromPost))
            : undefined;
        const cover = railCoverFromStories(sortedStories, sharedPost);
        const thumb = cover.thumb;
        const previewVideoUrl = cover.previewVideoUrl;
        // Prefer API / story payload avatars. Mock handle map is last-resort only for
        // seed handles — never let it override a real (or intentionally empty) API value
        // when the group already carried an avatarUrl from Laravel.
        const apiAvatar =
            group.avatarUrl ||
            (latest as { avatarUrl?: string }).avatarUrl ||
            undefined;
        const avatarUrl = apiAvatar || getAvatarForHandle(group.userHandle);
        const posterAvatarUrl = avatarUrl || undefined;
        const linkLabel = storyRailLinkLabel(cover.words);
        const titleSource = linkLabel || cover.words;
        const title = titleSource.length > 42 ? `${titleSource.slice(0, 40)}…` : titleSource;
        const subtitle = formatTextOnlyFeedByline(group.userHandle, latest.location);

        const isViewerGroup =
            !!normalizedViewerHandle &&
            group.userHandle.trim().toLowerCase() === normalizedViewerHandle;
        const storyIds = sortedStories.map((s) => s.id).filter(Boolean);
        const hasViewed =
            sortedStories.length > 0 && sortedStories.every((s) => storyHasViewed(s));
        nextItems.push({
            handle: group.userHandle,
            title,
            subtitle,
            thumb,
            previewVideoUrl,
            coverColors: cover.coverColors,
            storyId: latest.id,
            storyIds,
            hasViewed,
            // Stamp Auth avatar onto the viewer's own rail card so Passport / feed / stories match.
            avatarUrl: isViewerGroup && viewerAvatar ? viewerAvatar : posterAvatarUrl,
        });
        if (nextItems.length >= 40) break;
    }

    const mergedByHandle = new Map<string, Stories24RailItem>();
    for (const item of nextItems) mergedByHandle.set(item.handle.trim().toLowerCase(), item);
    const baseItems = Array.from(mergedByHandle.values());
    const normalizedUserHandle = normalizedViewerHandle;
    const userItemIndex = baseItems.findIndex(
        (item) => item.handle.trim().toLowerCase() === normalizedUserHandle,
    );

    const withViewer =
        userItemIndex > 0
            ? [baseItems[userItemIndex], ...baseItems.filter((_, idx) => idx !== userItemIndex)]
            : [...baseItems];

    if (normalizedUserHandle && userItemIndex === -1) {
        withViewer.unshift({ handle: STORIES24_ADD_YOURS_HANDLE, title: 'Add yours' });
    }

    return orderStories24RailItems(withViewer, userHandle).slice(0, 41);
}

export async function persistStories24RailOpenHandle(handle: string): Promise<void> {
    const trimmed = (handle || '').trim();
    if (!trimmed || trimmed === STORIES24_ADD_YOURS_HANDLE) return;
    try {
        await AsyncStorage.setItem(STORIES24_FROM_RAIL_HANDLE_KEY, trimmed);
    } catch {
        /* ignore */
    }
}

export async function readStories24RailOpenHandle(): Promise<string | null> {
    try {
        const stored = await AsyncStorage.getItem(STORIES24_FROM_RAIL_HANDLE_KEY);
        return stored?.trim() || null;
    } catch {
        return null;
    }
}

export async function clearStories24RailOpenHandle(): Promise<void> {
    try {
        await AsyncStorage.removeItem(STORIES24_FROM_RAIL_HANDLE_KEY);
    } catch {
        /* ignore */
    }
}

export async function persistStories24RailReturn(payload: Stories24RailReturnPayload): Promise<void> {
    const handle = (payload.handle || '').trim();
    if (!handle) return;
    const next = {
        handle,
        previewThumb: payload.previewThumb,
        previewVideoUrl: payload.previewVideoUrl,
    };
    setStories24RailReturnSync(next);
    try {
        await AsyncStorage.setItem(STORIES24_RAIL_RETURN_KEY, JSON.stringify(next));
    } catch {
        /* ignore */
    }
}

/** Read and clear collapse payload (feed runs shrink animation once). */
export async function snapshotStories24FeedScroll(scrollY: number): Promise<void> {
    const y = Number.isFinite(scrollY) && scrollY >= 0 ? Math.round(scrollY) : 0;
    try {
        await AsyncStorage.multiSet([
            [STORIES24_FEED_SCROLL_Y_KEY, String(y)],
            [STORIES24_RESTORE_FEED_SCROLL_FLAG, '1'],
        ]);
    } catch {
        /* ignore */
    }
}

/** Read and clear pending feed scroll restore (after returning from Stories 24). */
export async function consumeStories24FeedScrollRestore(): Promise<number | null> {
    try {
        const pending = await AsyncStorage.getItem(STORIES24_RESTORE_FEED_SCROLL_FLAG);
        if (pending !== '1') return null;
        const raw = await AsyncStorage.getItem(STORIES24_FEED_SCROLL_Y_KEY);
        await AsyncStorage.multiRemove([STORIES24_FEED_SCROLL_Y_KEY, STORIES24_RESTORE_FEED_SCROLL_FLAG]);
        const top = raw != null ? parseInt(raw, 10) : 0;
        if (!Number.isFinite(top) || top < 0) return null;
        return top;
    } catch {
        try {
            await AsyncStorage.multiRemove([STORIES24_FEED_SCROLL_Y_KEY, STORIES24_RESTORE_FEED_SCROLL_FLAG]);
        } catch {
            /* ignore */
        }
        return null;
    }
}

export async function consumeStories24RailReturn(): Promise<Stories24RailReturnPayload | null> {
    const sync = takeStories24RailReturnSync();
    if (sync) {
        try {
            await AsyncStorage.removeItem(STORIES24_RAIL_RETURN_KEY);
        } catch {
            /* ignore */
        }
        return sync;
    }
    try {
        const raw = await AsyncStorage.getItem(STORIES24_RAIL_RETURN_KEY);
        if (!raw) return null;
        await AsyncStorage.removeItem(STORIES24_RAIL_RETURN_KEY);
        const parsed = JSON.parse(raw) as Stories24RailReturnPayload;
        const handle = (parsed?.handle || '').trim();
        if (!handle) return null;
        return {
            handle,
            previewThumb: parsed.previewThumb,
            previewVideoUrl: parsed.previewVideoUrl,
        };
    } catch {
        try {
            await AsyncStorage.removeItem(STORIES24_RAIL_RETURN_KEY);
        } catch {
            /* ignore */
        }
        return null;
    }
}
