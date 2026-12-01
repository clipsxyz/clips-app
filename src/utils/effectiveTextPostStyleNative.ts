import type { Post } from '../types';
import {
    getEffectiveTextStyleForPost,
    getTextOnlyFallbackBackground,
} from './effectiveTextPostStyle';

/** Body copy for text-only posts (create / API / caption fallbacks). */
export function getPostBodyText(post: Partial<Post> | null | undefined): string {
    if (!post) return '';
    const raw =
        post.text ||
        (post as { text_content?: string }).text_content ||
        post.caption ||
        post.imageText ||
        '';
    return typeof raw === 'string' ? raw.trim() : '';
}

function hasRenderableVisualMedia(post: Partial<Post> | null | undefined): boolean {
    if (!post) return false;
    const mediaUrl = typeof post.mediaUrl === 'string' ? post.mediaUrl.trim() : '';
    if (mediaUrl) return true;
    if (
        Array.isArray(post.mediaItems) &&
        post.mediaItems.some(
            (item) =>
                !!item &&
                (item.type === 'image' || item.type === 'video') &&
                typeof item.url === 'string' &&
                item.url.trim().length > 0,
        )
    ) {
        return true;
    }
    // Text-card templates / Learn-more sticker posts stay text-only even when a
    // leftover thumbnail or OG image exists (those are not the card media).
    const hasTextCardStyle =
        typeof post.cardStyle === 'string' && post.cardStyle.trim().length > 0;
    const hasExplicitLink =
        (typeof post.linkUrl === 'string' && post.linkUrl.trim().length > 0) ||
        (typeof post.sourceUrl === 'string' && post.sourceUrl.trim().length > 0);
    if (hasTextCardStyle || hasExplicitLink) {
        return false;
    }
    const thumb =
        (typeof post.thumbnailUrl === 'string' && post.thumbnailUrl.trim()) ||
        (typeof post.videoPosterUrl === 'string' && post.videoPosterUrl.trim()) ||
        '';
    if (thumb) return true;
    const linkImage =
        post.linkPreview &&
        typeof (post.linkPreview as { imageUrl?: string; image_url?: string }).imageUrl === 'string'
            ? (post.linkPreview as { imageUrl?: string }).imageUrl?.trim()
            : post.linkPreview &&
                typeof (post.linkPreview as { image_url?: string }).image_url === 'string'
              ? (post.linkPreview as { image_url?: string }).image_url?.trim()
              : '';
    return Boolean(linkImage);
}

export function isTextOnlyPost(post: Post): boolean {
    return getPostBodyText(post).length > 0 && !hasRenderableVisualMedia(post);
}

export function isVideoPost(post: Post): boolean {
    if (isTextOnlyPost(post)) return false;
    const first = (post.mediaItems || []).find(
        (item) => item?.type === 'image' || item?.type === 'video',
    );
    const type = first?.type || post.mediaType;
    if (type === 'video') return true;
    const extra = post as Post & { video_url?: string; videoUrl?: string };
    if (extra.video_url || extra.videoUrl || post.finalVideoUrl) return true;
    const url = (first?.url || post.mediaUrl || extra.video_url || '').toLowerCase();
    return /\.(mp4|mov|m4v|webm)(\?|$)/i.test(url);
}

export function getTextOnlyBackgroundColor(post: Post): string {
    const style = getEffectiveTextStyleForPost(post);
    const bg = style?.background;
    if (bg && !bg.includes('gradient') && !bg.includes('radial')) {
        return bg;
    }
    if (bg) {
        const hex = bg.match(/#[0-9a-fA-F]{3,8}/);
        if (hex?.[0]) return hex[0];
    }
    return getTextOnlyFallbackBackground(post);
}

export function getTextOnlyTextColor(post: Post): string {
    return getEffectiveTextStyleForPost(post)?.color || '#ffffff';
}

export function getTextOnlyFontSize(post: Post): number {
    const size = getEffectiveTextStyleForPost(post)?.size;
    if (size === 'small') return 14;
    if (size === 'large') return 20;
    return 16;
}
