import type { Story } from '../types';
import { extractFirstHttpUrl, normalizeHttpUrl } from './linkPreview';

const MEDIA_ASSET_RE = /\.(jpe?g|png|webp|gif|heic|heif|mp4|webm|mov|m4v)(\?|#|$)/i;

/** Uploaded / bundled media — not a TikTok/IG/article share page. */
export function isStoryUploadedMediaUrl(url?: string | null): boolean {
    const raw = (url || '').trim();
    if (!raw) return false;
    if (/^(file:|content:|blob:|data:|ph:)/i.test(raw)) return true;
    if (/\/demo-videos\//i.test(raw)) return true;
    if (/\/storage\//i.test(raw) || /\/uploads?\//i.test(raw)) return true;
    if (MEDIA_ASSET_RE.test(raw)) return true;
    return false;
}

/**
 * URL for a pasted-link Short: caption text first, then persisted link_preview.url.
 */
export function storyPastedLinkUrl(story?: Story | null): string | undefined {
    if (!story) return undefined;
    const text = (
        story.text ||
        (story as { text_content?: string }).text_content ||
        ''
    ).trim();
    const fromText = text ? extractFirstHttpUrl(text) : undefined;
    if (fromText) return fromText;
    return normalizeHttpUrl(story.linkPreview?.url) || undefined;
}

/**
 * True when the viewer should paint the link card (no real image/video asset).
 * Catches cases where a share-page URL was wrongly stored as mediaUrl.
 */
export function isPastedLinkStory(story?: Story | null): boolean {
    if (!story || story.sharedFromPost) return false;
    const link = storyPastedLinkUrl(story);
    if (!link) return false;

    const media = (story.mediaUrl || '').trim();
    if (!media) return true;

    if (
        (story.mediaType === 'image' || story.mediaType === 'video') &&
        isStoryUploadedMediaUrl(media)
    ) {
        return false;
    }

    const mediaNorm = normalizeHttpUrl(media);
    const linkNorm = normalizeHttpUrl(link);
    if (mediaNorm && linkNorm && mediaNorm === linkNorm) return true;

    // Webpage / OG URL mistaken as media — still a link Short.
    return !isStoryUploadedMediaUrl(media);
}
