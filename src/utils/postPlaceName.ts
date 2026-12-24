import type { Post } from '../types';

function cleanPlace(value: unknown): string {
    const name = String(value || '').trim();
    if (!name || name.toLowerCase() === 'unknown') return '';
    return name;
}

/** Place name saved from a post: location label, then venue / landmark / local. */
export function placeNameFromPost(post: Post | null | undefined): string {
    if (!post) return '';
    return (
        cleanPlace(post.locationLabel) ||
        cleanPlace(post.venue) ||
        cleanPlace(post.landmark) ||
        cleanPlace(post.locationLocal)
    );
}

/** Playback URI for a Places tile when the saved post is a video. */
export function videoUrlFromPost(post: Post | null | undefined): string {
    if (!post) return '';
    const firstVideo = Array.isArray(post.mediaItems)
        ? post.mediaItems.find((item) => item?.type === 'video' || /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(String(item?.url || '')))
        : undefined;
    const extra = post as Post & { videoUrl?: string; video_url?: string; final_video_url?: string };
    const candidates = [
        extra.videoUrl,
        extra.video_url,
        post.finalVideoUrl,
        extra.final_video_url,
        firstVideo?.url,
        post.mediaType === 'video' ? post.mediaUrl : '',
        /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(String(post.mediaUrl || '')) ? post.mediaUrl : '',
    ];
    for (const candidate of candidates) {
        const url = String(candidate || '').trim();
        if (url) return url;
    }
    return '';
}

/** Still used as a Places tile preview when a post is linked to that place. */
export function thumbnailFromPost(post: Post | null | undefined): string {
    if (!post) return '';
    const first = Array.isArray(post.mediaItems) ? post.mediaItems[0] : undefined;
    const candidates = [
        post.thumbnailUrl,
        post.videoPosterUrl,
        first?.thumbnailUrl,
        first?.thumbnail_url,
        first?.posterUrl,
        post.mediaType === 'image' ? post.mediaUrl : '',
        first?.type === 'image' ? first.url : '',
    ];
    for (const candidate of candidates) {
        const url = String(candidate || '').trim();
        if (url) return url;
    }
    return '';
}
