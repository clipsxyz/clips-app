import { describe, expect, it } from 'vitest';
import type { Story } from '../types';
import {
    isPastedLinkStory,
    isStoryUploadedMediaUrl,
    storyPastedLinkUrl,
} from './storyPastedLink';

function story(partial: Partial<Story>): Story {
    return {
        id: 's1',
        userId: 'u1',
        userHandle: 'tester',
        createdAt: 1,
        expiresAt: 2,
        views: 0,
        reactions: [],
        replies: [],
        ...partial,
    };
}

describe('storyPastedLink', () => {
    it('reads URL from text or linkPreview', () => {
        expect(
            storyPastedLinkUrl(
                story({ text: 'Check this\nhttps://www.tiktok.com/@x/video/1' }),
            ),
        ).toBe('https://www.tiktok.com/@x/video/1');
        expect(
            storyPastedLinkUrl(
                story({ linkPreview: { url: 'https://instagram.com/reel/abc', source: 'Instagram' } }),
            ),
        ).toBe('https://instagram.com/reel/abc');
    });

    it('treats share-page mediaUrl as a pasted-link Short', () => {
        const link = 'https://www.tiktok.com/@x/video/1';
        expect(
            isPastedLinkStory(
                story({
                    text: link,
                    mediaUrl: link,
                    linkPreview: { url: link, source: 'TikTok' },
                }),
            ),
        ).toBe(true);
    });

    it('keeps real uploads as media stories', () => {
        expect(
            isPastedLinkStory(
                story({
                    text: 'https://example.com/article',
                    mediaUrl: 'https://cdn.example.com/storage/uploads/clip.mp4',
                    mediaType: 'video',
                }),
            ),
        ).toBe(false);
        expect(isStoryUploadedMediaUrl('/storage/uploads/a.jpg')).toBe(true);
        expect(isStoryUploadedMediaUrl('https://tiktok.com/@x/video/1')).toBe(false);
    });
});
