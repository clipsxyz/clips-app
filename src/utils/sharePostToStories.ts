import type { Post } from '../types';
import { TEXT_POST_BODY_MAX_LENGTH } from '../constants';
import { isTextOnlyPost } from './effectiveTextPostStyleNative';
import { isTextCardStyleId, TEXT_CARD_STYLES, textCardStyleBackground } from './textCardStyles';

export type SharePostToStoriesPayload = {
    mediaUrl?: string;
    mediaType?: 'image' | 'video';
    /** Prefer post.videoPosterUrl so Stories 24 rail does not fall back to demo BBB. */
    videoPosterUrl?: string;
    shareText: string;
    isTextOnlyShare: boolean;
    textStyle?: Post['textStyle'];
    locationLabel?: string;
    venue?: string;
    sharedFromPost?: string;
    sharedFromUser?: string;
};

export const STORY_SHARE_STILL_LIVE_MESSAGE =
    'This card is already on your Shorts. Remove it first if you want to share it again.';

type LiveShareEntry = { expiresAt: number; storyId?: string };

/**
 * Per-viewer lock: `${userId}::${postId}` → live Short.
 * Must never be global on postId alone — another account sharing the same card
 * must not block the current viewer (Screenshot_2026-12-03-14-31-15-88).
 */
const liveSharedPosts = new Map<string, LiveShareEntry>();

function liveShareKey(userId: string, postId: string): string | null {
    const uid = String(userId || '').trim();
    const pid = String(postId || '').trim();
    if (!uid || !pid) return null;
    return `${uid}::${pid}`;
}

function readEntry(userId: string, postId: string, now: number): LiveShareEntry | null {
    const key = liveShareKey(userId, postId);
    if (!key) return null;
    const entry = liveSharedPosts.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= now) {
        liveSharedPosts.delete(key);
        return null;
    }
    return entry;
}

/** Drop every local “already on Shorts” lock (logout / account switch). */
export function clearLiveSharedPosts(): void {
    liveSharedPosts.clear();
}

/** Remember a card this viewer just put on Shorts, until that Short's 24 hours are up. */
export function rememberPostSharedToStories(
    userId: string,
    postId: string,
    expiresAt = Date.now() + 24 * 60 * 60 * 1000,
    storyId?: string,
): void {
    const key = liveShareKey(userId, postId);
    if (!key) return;
    const previous = liveSharedPosts.get(key);
    const nextExpires = Math.max(previous?.expiresAt ?? 0, expiresAt);
    const nextStoryId = String(storyId || previous?.storyId || '').trim() || undefined;
    liveSharedPosts.set(key, { expiresAt: nextExpires, storyId: nextStoryId });
}

/**
 * Replace this viewer's live shared-post locks from their own story group.
 * Other users' Shorts must never be written into this map.
 */
export function syncLiveSharedPostsForUser(
    userId: string,
    stories: Array<{ id?: string; sharedFromPost?: string; expiresAt?: number; userId?: string }>,
    now = Date.now(),
): void {
    const uid = String(userId || '').trim();
    if (!uid) return;
    const prefix = `${uid}::`;
    for (const key of [...liveSharedPosts.keys()]) {
        if (key.startsWith(prefix)) liveSharedPosts.delete(key);
    }
    for (const story of stories) {
        const owner = String(story.userId || uid).trim();
        if (owner && owner !== uid) continue;
        const id = String(story.sharedFromPost || '').trim();
        if (!id || (story.expiresAt != null && story.expiresAt <= now)) continue;
        rememberPostSharedToStories(
            uid,
            id,
            story.expiresAt ?? now + 24 * 60 * 60 * 1000,
            story.id,
        );
    }
}

/** @deprecated Prefer syncLiveSharedPostsForUser — kept for call-site compatibility. */
export function rememberLiveSharedPosts(
    userId: string,
    stories: Array<{ id?: string; sharedFromPost?: string; expiresAt?: number; userId?: string }>,
    now = Date.now(),
): void {
    syncLiveSharedPostsForUser(userId, stories, now);
}

/** True while this viewer still has a live Short of this newsfeed card. */
export function postIsLiveOnStories(userId: string, postId: string, now = Date.now()): boolean {
    return readEntry(userId, postId, now) != null;
}

/** Story id for a live shared newsfeed card, if known locally for this viewer. */
export function liveStoryIdForSharedPost(
    userId: string,
    postId: string,
    now = Date.now(),
): string | undefined {
    return readEntry(userId, postId, now)?.storyId;
}

/** Clear local “already on Shorts” lock after this viewer deletes that Short. */
export function forgetPostSharedToStories(userId: string, postId: string): void {
    const key = liveShareKey(userId, postId);
    if (!key) return;
    liveSharedPosts.delete(key);
}

/** Stories API caps `text` at 500 — keep room for an ellipsis when clipping. */
export function clipShareTextForStories(
    raw: string,
    maxChars: number = TEXT_POST_BODY_MAX_LENGTH,
): string {
    const text = String(raw || '').trim();
    if (text.length <= maxChars) return text;
    const ellipsis = '...';
    const budget = Math.max(0, maxChars - ellipsis.length);
    return `${text.slice(0, budget).trimEnd()}${ellipsis}`;
}

function clipField(raw: string | undefined, maxChars: number): string | undefined {
    const text = typeof raw === 'string' ? raw.trim() : '';
    if (!text) return undefined;
    return text.length <= maxChars ? text : text.slice(0, maxChars);
}

/** Build createStory args from a feed post (web ShareToStoriesModal parity). */
export function buildSharePostToStoriesPayload(post: Post): SharePostToStoriesPayload {
    const postText = post.text || post.caption || post.imageText || '';
    // RSS curated captions are often longer than Stories allows; never send 500+"...".
    const shareText = clipShareTextForStories(postText || 'Shared from feed');

    const carouselMedia = (post.mediaItems || []).filter(
        (m) => m?.type === 'image' || m?.type === 'video',
    );
    const firstCarousel = carouselMedia[0];
    let mediaUrl = firstCarousel?.url || post.mediaUrl;
    let mediaType: 'image' | 'video' = (firstCarousel?.type || post.mediaType || 'image') as 'image' | 'video';
    const hasRealMediaItems = carouselMedia.length > 0 || Boolean(post.mediaUrl);
    const isTextOnlyShare = isTextOnlyPost(post);
    const videoPosterUrl =
        (typeof post.videoPosterUrl === 'string' && post.videoPosterUrl.trim()) ||
        (firstCarousel?.type === 'video' &&
            typeof (firstCarousel as { posterUrl?: string }).posterUrl === 'string' &&
            (firstCarousel as { posterUrl?: string }).posterUrl?.trim()) ||
        undefined;

    if (!mediaUrl && !isTextOnlyShare && !hasRealMediaItems) {
        mediaUrl = undefined;
        mediaType = 'image';
    }

    const cardId = isTextCardStyleId(post.cardStyle) ? post.cardStyle : undefined;
    const cardLook = cardId ? TEXT_CARD_STYLES[cardId] : undefined;
    const textStyle = cardId && cardLook
        ? {
              color: cardLook.textColor,
              size: post.textStyle?.size || ('medium' as const),
              background: textCardStyleBackground(cardId),
              fontFamily: post.textStyle?.fontFamily,
          }
        : post.textStyle ??
          (isTextOnlyShare
              ? {
                    color: '#ffffff',
                    size: 'medium' as const,
                    background: 'linear-gradient(135deg, #0f172a 0%, #1d4ed8 50%, #8b5cf6 100%)',
                }
              : undefined);

    return {
        mediaUrl: isTextOnlyShare ? undefined : mediaUrl,
        mediaType: isTextOnlyShare ? undefined : mediaType,
        videoPosterUrl: isTextOnlyShare ? undefined : videoPosterUrl || undefined,
        shareText,
        isTextOnlyShare,
        textStyle,
        locationLabel: clipField(post.locationLabel, 200),
        venue: clipField(post.venue, 200),
        sharedFromPost: post.id,
        sharedFromUser: post.userHandle,
    };
}
