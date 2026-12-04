import type { LinkPreview, Post } from '../types';
import { resolvePublicMediaUrl } from '../api/apiBaseUrl';

const URL_RE = /https?:\/\/[^\s<>"']+/i;
const BARE_HOST_RE =
    /(?:www\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+(?:\/[^\s<>"']*)?/i;
const DIRECT_VIDEO_EXT_RE = /\.(mp4|m4v|webm|mov|m3u8)(?:$|[/?#])/i;
const DIRECT_VIDEO_QUERY_RE = /[?&](?:format|type|ext|mime)=(?:mp4|m3u8|m4v|webm|video(?:\/mp4)?)(?:&|$)/i;

export function extractFirstHttpUrl(text: string): string | undefined {
    if (!text) return undefined;
    const https = text.match(URL_RE);
    if (https) return https[0].replace(/[.,);!?]+$/g, '');
    const bare = text.match(BARE_HOST_RE);
    if (!bare) return undefined;
    const raw = bare[0].replace(/[.,);!?]+$/g, '');
    if (!raw || raw.includes('@')) return undefined;
    return `https://${raw.replace(/^https?:\/\//i, '')}`;
}

/** Normalize a composer/paste link field to a public http(s) URL, or null if empty/invalid. */
export function normalizeHttpUrl(raw?: string | null): string | null {
    const cleaned = String(raw || '')
        .trim()
        .replace(/[\u200B-\u200D\uFEFF]/g, '')
        .replace(/\u00A0/g, ' ');
    if (!cleaned) return null;

    // Reject explicit non-http schemes before bare-host fallback (e.g. ftp://example.com).
    const scheme = cleaned.match(/^([a-z][a-z0-9+.-]*):/i)?.[1]?.toLowerCase();
    if (scheme && scheme !== 'http' && scheme !== 'https') return null;

    // Paste often includes share text, quotes, or trailing junk — pull the first URL-like token.
    const match = cleaned.match(
        /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+(?:\/[^\s<>"']*)?)/i,
    );
    const candidate = (match?.[1] || cleaned)
        .trim()
        .replace(/^[('"<\[]+\s*/, '')
        .replace(/[\s)('"\]>,.;!?]+$/g, '');
    if (!candidate || candidate.includes(' ')) return null;

    const withProtocol = /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
    try {
        // encodeURI keeps path/query unicode share links (IG/TikTok) parseable.
        const parsed = new URL(encodeURI(withProtocol));
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
        if (!host || !/^[a-z0-9.-]+$/i.test(host) || !host.includes('.')) return null;
        return parsed.toString();
    } catch {
        return null;
    }
}

export function fallbackLinkPreview(url: string): LinkPreview {
    const host = linkAttachmentHostLabel(url);
    return {
        url,
        title: host,
        source: host,
    };
}

/** True when the URL itself is a playable video file or stream, not a watch page. */
export function isDirectVideoUrl(url?: string | null): boolean {
    if (!url) return false;
    const trimmed = url.trim();
    if (!/^https?:\/\//i.test(trimmed)) return false;
    const noHash = trimmed.split('#')[0];
    if (DIRECT_VIDEO_EXT_RE.test(noHash)) return true;
    if (DIRECT_VIDEO_QUERY_RE.test(noHash)) return true;
    return false;
}

export function isInstagramUrl(url?: string | null): boolean {
    if (!url) return false;
    try {
        const host = new URL(withHttp(url)).hostname.replace(/^www\./i, '').toLowerCase();
        return host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am';
    } catch {
        return /instagram\.com|instagr\.am/i.test(url);
    }
}

export type InstagramShareKind = 'story' | 'reel' | 'post';

function withHttp(url: string): string {
    return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

function instagramPath(url: string): string {
    try {
        return new URL(withHttp(url)).pathname.toLowerCase();
    } catch {
        return url.toLowerCase();
    }
}

/** Classify an Instagram link as a story, reel, or post from the URL path. */
export function instagramShareKind(url?: string | null): InstagramShareKind | null {
    if (!url || !isInstagramUrl(url)) return null;
    const path = instagramPath(url);
    if (path.includes('/stories/')) return 'story';
    if (/(^|\/)(reel|reels|tv)(\/|$)/.test(path)) return 'reel';
    if (/(^|\/)(p|share)(\/|$)/.test(path)) return 'post';
    return null;
}

/** Card line for Instagram links, e.g. "Check out my Instagram reel". */
export function instagramSharePrompt(url?: string | null): string | undefined {
    const kind = instagramShareKind(url);
    if (kind === 'story') return 'Check out my Instagram story';
    if (kind === 'reel') return 'Check out my Instagram reel';
    if (kind === 'post') return 'Check out my Instagram post';
    if (isInstagramUrl(url)) return 'Check out my Instagram';
    return undefined;
}

export function linkPreviewPlaybackUri(preview: LinkPreview): string | undefined {
    const candidates = [preview.videoUrl, preview.isDirectVideo ? preview.url : undefined, preview.url];
    for (const candidate of candidates) {
        if (isDirectVideoUrl(candidate)) return candidate;
    }
    return undefined;
}

export function linkPreviewPlaysInlineVideo(preview: LinkPreview): boolean {
    return Boolean(linkPreviewPlaybackUri(preview));
}

/** CDN hosts (TikTok etc.) often 403 without a site Referer. */
export function mediaRequestHeaders(uri?: string | null): Record<string, string> | undefined {
    if (!uri) return undefined;
    try {
        const host = new URL(uri).hostname.replace(/^www\./i, '').toLowerCase();
        if (
            host.includes('tiktok') ||
            host.includes('musical.ly') ||
            host.includes('ibytex') ||
            host.endsWith('.ttwstatic.com')
        ) {
            return { Referer: 'https://www.tiktok.com/', Origin: 'https://www.tiktok.com' };
        }
    } catch {
        /* ignore */
    }
    return undefined;
}

export function instagramFallbackPreview(url: string): LinkPreview {
    return {
        url,
        title: instagramSharePrompt(url) || 'Instagram',
        description: 'View on Instagram',
        source: 'Instagram',
    };
}

export function linkPreviewNeedsInstagramPlaceholder(preview: LinkPreview): boolean {
    if (linkPreviewPlaysInlineVideo(preview)) return false;
    if (preview.imageUrl) return false;
    return preview.source.toLowerCase() === 'instagram' || isInstagramUrl(preview.url);
}

/** Rich enough to persist on create — hostname / Instagram prompt fallbacks must not block a server scrape. */
export function isRichLinkPreview(preview?: LinkPreview | null): boolean {
    if (!preview?.url) return false;
    if ((preview.imageUrl || '').trim()) return true;
    if (linkPreviewPlaysInlineVideo(preview)) return true;
    const title = (preview.title || '').trim().toLowerCase();
    if (!title) return false;
    if (title === 'instagram' || title === 'tiktok' || title === 'link') return false;
    if (/^check out my instagram/.test(title)) return false;
    const host = linkAttachmentHostLabel(preview.url).toLowerCase();
    if (title === host || title === `www.${host}`) return false;
    return true;
}

export function linkAttachmentHostLabel(url?: string | null): string {
    if (!url) return 'instagram.com';
    try {
        return new URL(url).hostname.replace(/^www\./i, '').toLowerCase() || 'instagram.com';
    } catch {
        return 'instagram.com';
    }
}

function pickPreviewString(...values: unknown[]): string | undefined {
    for (const value of values) {
        if (typeof value === 'string' && value.trim()) return value.trim();
    }
    return undefined;
}

export function mapApiLinkPreview(raw: any): LinkPreview | undefined {
    if (!raw || typeof raw !== 'object') return undefined;
    const url = pickPreviewString(raw.url, raw.preview_url, raw.previewUrl);
    if (!url) return undefined;
    const source =
        pickPreviewString(raw.source, raw.site_name, raw.siteName, raw.preview_site_name, raw.previewSiteName) ||
        'Link';
    const imageUrlRaw = pickPreviewString(
        raw.image_url,
        raw.imageUrl,
        raw.preview_image,
        raw.previewImage,
        raw.thumbnail_url,
        raw.thumbnailUrl,
    );
    // LAN phones cannot load localhost thumbs baked in at scrape time.
    const imageUrl = imageUrlRaw
        ? resolvePublicMediaUrl(imageUrlRaw) || imageUrlRaw
        : undefined;
    const videoUrlRaw = pickPreviewString(raw.video_url, raw.videoUrl);
    const videoUrl = videoUrlRaw && isDirectVideoUrl(videoUrlRaw) ? videoUrlRaw : undefined;
    const isDirectVideo =
        raw.is_direct_video === true ||
        raw.isDirectVideo === true ||
        Boolean(videoUrl) ||
        isDirectVideoUrl(url);
    return {
        url,
        title: pickPreviewString(raw.title, raw.preview_title, raw.previewTitle),
        description: pickPreviewString(
            raw.description,
            raw.preview_description,
            raw.previewDescription,
        ),
        imageUrl,
        siteName: pickPreviewString(
            raw.site_name,
            raw.siteName,
            raw.preview_site_name,
            raw.previewSiteName,
        ),
        source,
        isDirectVideo,
        videoUrl: videoUrl || (isDirectVideoUrl(url) ? url : undefined),
    };
}

/** Snake_case payload for `stories.link_preview` / `posts.link_preview` create bodies. */
export function linkPreviewToApiPayload(preview: LinkPreview): Record<string, unknown> {
    return {
        url: preview.url,
        title: preview.title || null,
        description: preview.description || null,
        image_url: preview.imageUrl || null,
        site_name: preview.siteName || preview.source || null,
        source: preview.source || 'Link',
        is_direct_video: preview.isDirectVideo === true,
        video_url: preview.videoUrl || null,
    };
}

export function captionWithoutLinkUrl(caption: string, url?: string): string {
    if (!caption) return '';
    if (!url) return caption.trim();
    const withoutScheme = url.replace(/^https?:\/\//i, '');
    return caption
        .replace(url, ' ')
        .replace(withoutScheme, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function getPostCaptionWithoutLink(post: Post, caption: string): string {
    return captionWithoutLinkUrl(caption, post.linkPreview?.url);
}

function postHasRenderableMedia(post: {
    mediaUrl?: string | null;
    mediaItems?: Array<{ url?: string | null }> | null;
}): boolean {
    const mediaUrl = typeof post.mediaUrl === 'string' ? post.mediaUrl.trim() : '';
    if (mediaUrl) return true;
    return Boolean(
        Array.isArray(post.mediaItems) &&
            post.mediaItems.some((item) => Boolean(item?.url && String(item.url).trim())),
    );
}

/** Text-only OG/share card — these belong in Stories 24, not the news feed. */
export function isLinkShareFeedPost(post: {
    linkPreview?: LinkPreview;
    mediaUrl?: string | null;
    mediaItems?: Array<{ url?: string | null }> | null;
}): boolean {
    if (!post.linkPreview) return false;
    return !postHasRenderableMedia(post);
}

export function excludeLinkShareFeedPosts<T extends Parameters<typeof isLinkShareFeedPost>[0]>(
    posts: T[],
): T[] {
    return posts.filter((post) => !isLinkShareFeedPost(post));
}
