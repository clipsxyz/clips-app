import type { Post, Story } from '../types';
import { timeAgo } from './timeAgo';

export type StoryMetadataItem = {
    label: string;
    type: 'location' | 'venue' | 'audience' | 'timestamp';
};

/** Compact TikTok-style stamp: "33m ago", "15h ago". */
export function storyPostedAgo(createdAt: number | undefined): string {
    if (typeof createdAt !== 'number' || Number.isNaN(createdAt) || createdAt <= 0) return '';
    const seconds = Math.max(0, Math.floor((Date.now() - createdAt) / 1000));
    if (seconds < 60) return 'now';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
}

export function buildStoryMetadataItems(
    story: Story | undefined,
    originalPost: Post | null,
): StoryMetadataItem[] {
    if (!story) return [];
    const isSharedPost = story.sharedFromPost && originalPost?.id === story.sharedFromPost;
    const locationLabel = isSharedPost && originalPost?.locationLabel
        ? originalPost.locationLabel.trim()
        : (story.location && story.location.trim()) || '';
    const locationOnCanvas = (story.stickers || []).some((overlay) => {
        if (overlay?.sticker?.category !== 'Location') return false;
        const label = String(overlay.textContent || overlay.sticker?.name || '').trim();
        return label.length > 0;
    });
    const venueLabel = isSharedPost && originalPost?.venue
        ? originalPost.venue.trim()
        : (story.venue && story.venue.trim()) || '';
    const out: StoryMetadataItem[] = [];
    if (locationLabel && !locationOnCanvas) out.push({ label: locationLabel, type: 'location' });
    if (venueLabel) out.push({ label: venueLabel, type: 'venue' });
    const audienceLabel =
        story.audience === 'close_friends'
            ? 'Friends'
            : story.audience === 'only_me'
              ? 'Private'
              : 'Public';
    out.push({ label: audienceLabel, type: 'audience' });
    if (typeof story.createdAt === 'number' && !Number.isNaN(story.createdAt)) {
        out.push({ label: timeAgo(story.createdAt), type: 'timestamp' });
    }
    return out;
}

export function shouldShowSharedStoryCredit(
    story: Story | undefined,
    originalPost: Post | null,
    groupHandle: string | undefined,
): { show: boolean; authorDisplay: string } {
    if (!story) return { show: false, authorDisplay: '' };
    // Shared-post viewer already shows author (media card or text statement card).
    if (story.sharedFromPost) {
        return { show: false, authorDisplay: '' };
    }
    const isVisualShare =
        !!story.mediaUrl || story.mediaType === 'image' || story.mediaType === 'video';
    const hasOriginalMedia = Boolean(
        originalPost &&
            ((originalPost.mediaUrl && originalPost.mediaUrl.trim() !== '') ||
                (originalPost.mediaItems && originalPost.mediaItems.length > 0)),
    );
    const showExtraBar = !isVisualShare && !hasOriginalMedia;
    const author = (story.sharedFromUser || '').trim();
    const display = author.startsWith('@') ? author.slice(1) : author;
    const show =
        !!author && author !== groupHandle && showExtraBar;
    return { show, authorDisplay: display };
}

export function getStoryOverlayText(story: Story | undefined): string {
    if (!story) return '';
    return (
        story.text ||
        (story as { text_content?: string }).text_content ||
        (
            ((story as { mediaItems?: Array<{ type?: string; text?: string }> }).mediaItems || []).find(
                (m) => m?.type === 'text',
            )?.text || ''
        )
    ).trim();
}
