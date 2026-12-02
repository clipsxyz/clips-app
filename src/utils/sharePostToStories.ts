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

const liveSharedPosts = new Map<string, LiveShareEntry>();

/** Remember a card the viewer just put on Stories, until that story's 24 hours are up. */
export function rememberPostSharedToStories(
    postId: string,
    expiresAt = Date.now() + 24 * 60 * 60 * 1000,
    storyId?: string,
): void {
    const id = String(postId || '').trim();
    if (!id) return;
    const previous = liveSharedPosts.get(id);
    const nextExpires = Math.max(previous?.expiresAt ?? 0, expiresAt);
    const nextStoryId = String(storyId || previous?.storyId || '').trim() || undefined;
    liveSharedPosts.set(id, { expiresAt: nextExpires, storyId: nextStoryId });
}

export function rememberLiveSharedPosts(
    stories: Array<{ id?: string; sharedFromPost?: string; expiresAt?: number }>,
    now = Date.now(),
): void {
    for (const story of stories) {
        const id = String(story.sharedFromPost || '').trim();
        if (!id || (story.expiresAt != null && story.expiresAt <= now)) continue;
        rememberPostSharedToStories(
            id,
            story.expiresAt ?? now + 24 * 60 * 60 * 1000,
            story.id,
        );
    }
}

/** True while this viewer still has a live story of this newsfeed card. */
export function postIsLiveOnStories(postId: string, now = Date.now()): boolean {
    const id = String(postId || '').trim();
    const entry = liveSharedPosts.get(id);
    if (entry == null) return false;
    if (entry.expiresAt <= now) {
        liveSharedPosts.delete(id);
        return false;
    }
    return true;
}

/** Story id for a live shared newsfeed card, if known locally. */
export function liveStoryIdForSharedPost(postId: string, now = Date.now()): string | undefined {
    const id = String(postId || '').trim();
    const entry = liveSharedPosts.get(id);
    if (!entry) return undefined;
    if (entry.expiresAt <= now) {
        liveSharedPosts.delete(id);
        return undefined;
    }
    return entry.storyId;
}

/** Clear local “already on Shorts” lock after the viewer deletes that Short. */
export function forgetPostSharedToStories(postId: string): void {
    const id = String(postId || '').trim();
    if (!id) return;
    liveSharedPosts.delete(id);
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
