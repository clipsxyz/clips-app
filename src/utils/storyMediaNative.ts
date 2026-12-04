import type { ImageSourcePropType } from 'react-native';
import type { Post, Story } from '../types';
import { resolvePublicMediaUrl } from '../api/apiBaseUrl';
import { isReactNativeRuntime } from '../config/runtimeEnv';
import {
    isMockDemoVideoPath,
    mockFeedVideoSource,
    resolveDemoVideoPosterSource,
    resolveMockFeedVideoPosterUrl,
    resolveMockFeedVideoUrl,
} from '../constants/mockFeedVideos';

const VIDEO_EXT = /\.(mp4|webm|mov|m4v)(\?|#|$)/i;
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|heic|heif)(\?|#|$)/i;
const AUDIENCE_VALUES = new Set(['public', 'close_friends', 'only_me']);

export function isVideoUrl(url?: string | null): boolean {
    return !!(url && VIDEO_EXT.test(url));
}

function firstMediaCandidate(...vals: unknown[]): string | undefined {
    for (const v of vals) {
        if (typeof v !== 'string') continue;
        const s = v.trim();
        if (!s || AUDIENCE_VALUES.has(s)) continue;
        return s;
    }
    return undefined;
}

/** Bare disk keys from a just-finished upload → a Laravel public storage path. */
function coerceStoryStoragePath(raw: string): string {
    if (/^(https?:|file:|content:|data:|ph:)/i.test(raw) || raw.startsWith('/')) return raw;
    if (raw.startsWith('demo-videos/')) return `/${raw}`;
    if (VIDEO_EXT.test(raw) || IMAGE_EXT.test(raw)) {
        return `/storage/${raw.replace(/^\/+/, '')}`;
    }
    return raw;
}

/**
 * Fresh story payloads may use `media_url`, `mediaUrl`, `uri`, or `file_path`.
 * Pick the first playable string so the viewer never mounts with an empty source.
 */
export function pickStoryMediaUri(
    story?: Partial<Story> | Record<string, unknown> | null,
): string | undefined {
    if (!story) return undefined;
    const raw = story as Record<string, unknown>;
    // Do not read `url` / `preview_url` — those are link-preview page URLs and would
    // make pasted-link Shorts paint as broken full-bleed Images in the viewer.
    const picked = firstMediaCandidate(
        raw.mediaUrl,
        raw.media_url,
        raw.uri,
        raw.file_path,
        raw.filePath,
        raw.path,
        raw.video_url,
        raw.videoUrl,
    );
    if (!picked) return undefined;
    return resolveStoryMediaUrl(coerceStoryStoragePath(picked)) || picked;
}

/**
 * Still frame for rail tiles / TextureView cover. Skip device-local URIs — those only
 * exist on the uploader's phone and paint blank tiles for everyone else.
 */
export function pickStoryPosterUri(
    story?: Partial<Story> | Record<string, unknown> | null,
): string | undefined {
    if (!story) return undefined;
    const raw = story as Record<string, unknown>;
    const picked = firstMediaCandidate(
        raw.videoPosterUrl,
        raw.video_poster_url,
        raw.posterUrl,
        raw.poster_url,
        raw.thumbnailUrl,
        raw.thumbnail_url,
        raw.poster,
    );
    if (!picked || isVideoUrl(picked)) return undefined;
    const resolved = resolveStoryMediaUrl(coerceStoryStoragePath(picked)) || picked;
    if (/^(file:|content:|blob:|ph:)/i.test(resolved)) return undefined;
    return resolved;
}

/** True when the viewer/rail can paint something besides a black surface. */
export function storyHasRenderableMedia(
    story?: Partial<Story> | Record<string, unknown> | null,
): boolean {
    if (!story) return false;
    const raw = story as Record<string, unknown>;
    if (pickStoryMediaUri(story) || pickStoryPosterUri(story)) return true;
    if (raw.sharedFromPost || raw.shared_from_post_id) return true;
    const text = typeof raw.text === 'string' ? raw.text : typeof raw.text_content === 'string' ? raw.text_content : '';
    if (text.trim()) return true;
    const stickers = raw.stickers;
    return Array.isArray(stickers) && stickers.length > 0;
}

/** Pull `/demo-videos/...` path out of absolute or relative URLs. */
function demoVideoPathFromUrl(url: string): string | undefined {
    const trimmed = url.trim();
    if (!trimmed) return undefined;
    if (trimmed.startsWith('/demo-videos/')) return trimmed.split(/[?#]/)[0];
    const match = trimmed.match(/\/demo-videos\/[^/?#]+/i);
    return match ? match[0] : undefined;
}

/**
 * Normalize story media URL so RN can load localhost/relative Laravel assets.
 * Demo `/demo-videos/*` paths are left alone — feed/stories use the bundled MP4.
 */
export function resolveStoryMediaUrl(url?: string | null): string | undefined {
    const raw = (url || '').trim();
    if (!raw) return undefined;

    // Keep demo slots as relative paths so mockFeedVideoSource can map to the bundle.
    if (demoVideoPathFromUrl(raw) || isMockDemoVideoPath(raw)) {
        return demoVideoPathFromUrl(raw) || raw;
    }

    if (/^(data:|file:|content:|ph:)/i.test(raw)) return raw;
    if (!isReactNativeRuntime()) return raw;

    // Same host remap as feed posts (last-good API origin), not Metro's default host.
    return resolvePublicMediaUrl(raw) || raw;
}

/** RN story video playback URL string (for rail previews / legacy callers). */
export function resolveStoryVideoPlaybackUrl(url?: string | null): string | undefined {
    const raw = (url || '').trim();
    if (!raw) return undefined;
    const demoPath = demoVideoPathFromUrl(raw);
    if (demoPath) {
        return resolveMockFeedVideoUrl(demoPath);
    }
    if (isMockDemoVideoPath(raw)) {
        return resolveMockFeedVideoUrl(raw);
    }
    const resolved = resolveStoryMediaUrl(raw);
    if (!resolved) return undefined;
    return resolveMockFeedVideoUrl(resolved);
}

/**
 * Preferred react-native-video `source` for story playback.
 * Demo MP4s use the same HTTPS slot map as the newsfeed (never bundled BBB).
 */
export function storyVideoSource(url?: string | null): { uri: string } | null {
    const raw = (url || '').trim();
    if (!raw) return null;
    const demoPath = demoVideoPathFromUrl(raw);
    if (demoPath || isMockDemoVideoPath(raw)) {
        return mockFeedVideoSource(demoPath || raw);
    }
    // Legacy BBB / rainbow hosts — remap so shared stories never play the old clip.
    if (/big_buck_bunny|mov_bbb|bbb\.mp4|mediaelement-files/i.test(raw)) {
        return mockFeedVideoSource(undefined);
    }
    const playback = resolveStoryVideoPlaybackUrl(raw);
    return playback ? { uri: playback } : null;
}

/** Static poster when story video cannot play (shared post poster or demo thumb). */
export function getStoryVideoPosterFallback(
    mediaUrl?: string | null,
    originalPost?: Post | null,
): string | undefined {
    const fromPost =
        originalPost?.videoPosterUrl ||
        originalPost?.mediaItems?.find((m) => m?.type === 'image' && m.url)?.url;
    if (fromPost) {
        const demo = demoVideoPathFromUrl(fromPost);
        if (demo) return resolveMockFeedVideoPosterUrl(demo);
        return resolveStoryMediaUrl(fromPost);
    }
    const demoPath = demoVideoPathFromUrl(mediaUrl || '') || mediaUrl || undefined;
    return resolveMockFeedVideoPosterUrl(demoPath);
}

export function getStoryVideoPosterSource(
    mediaUrl?: string | null,
    originalPost?: Post | null,
): ImageSourcePropType | undefined {
    const fromPost =
        originalPost?.videoPosterUrl ||
        originalPost?.mediaItems?.find((m) => m?.type === 'image' && m.url)?.url;
    if (fromPost && !demoVideoPathFromUrl(fromPost) && !isMockDemoVideoPath(fromPost)) {
        const uri = resolveStoryMediaUrl(fromPost);
        return uri ? { uri } : undefined;
    }
    const demoPath =
        demoVideoPathFromUrl(fromPost || '') ||
        demoVideoPathFromUrl(mediaUrl || '') ||
        mediaUrl ||
        undefined;
    return resolveDemoVideoPosterSource(demoPath) || undefined;
}

export function isStoryVideo(story?: Story, originalPost?: Post | null): boolean {
    if (!story) return false;
    const mediaUri = pickStoryMediaUri(story) || story.mediaUrl;
    if (story.mediaType === 'video') return true;
    if (isVideoUrl(mediaUri)) return true;
    if (mediaUri && (demoVideoPathFromUrl(mediaUri) || isMockDemoVideoPath(mediaUri))) {
        return true;
    }
    if (story.sharedFromPost && originalPost) {
        if (originalPost.mediaType === 'video') return true;
        const item = originalPost.mediaItems?.[0];
        if (item?.type === 'video' || isVideoUrl(item?.url)) return true;
    }
    return false;
}

export function getPostMediaUrl(post?: Post | null): string | undefined {
    if (!post) return undefined;
    const direct = (post.mediaUrl || '').trim();
    if (direct) return direct;
    const item = post.mediaItems?.find((m) => m?.url);
    return (item?.url || '').trim() || undefined;
}

export function postHasRealMedia(post?: Post | null): boolean {
    return !!getPostMediaUrl(post);
}
