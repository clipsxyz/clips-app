import { describe, expect, it, beforeEach } from 'vitest';
import {
    buildSharePostToStoriesPayload,
    clearLiveSharedPosts,
    clipShareTextForStories,
    forgetPostSharedToStories,
    postIsLiveOnStories,
    rememberPostSharedToStories,
    syncLiveSharedPostsForUser,
} from './sharePostToStories';
import type { Post } from '../types';

describe('buildSharePostToStoriesPayload', () => {
    it('clips long RSS captions to Stories max without overflowing', () => {
        const long = `${'A'.repeat(520)}\n\nMore story context with https://publisher.example/article`;
        expect(clipShareTextForStories(long).length).toBe(500);
        expect(clipShareTextForStories(long).endsWith('...')).toBe(true);

        const post = {
            id: 'rss-1',
            text: long,
            caption: long,
            sourceType: 'rss',
            isCurated: true,
            linkUrl: 'https://publisher.example/article',
            cardStyle: 'gradient-sunset',
            userHandle: 'GazetteerDigest',
            stats: { views: 0, likes: 0, comments: 0, shares: 0, reclips: 0 },
        } as Post;
        const payload = buildSharePostToStoriesPayload(post);
        expect(payload.shareText.length).toBeLessThanOrEqual(500);
        expect(payload.isTextOnlyShare).toBe(true);
    });

    it('text-only post shares without media url', () => {
        const post = {
            id: 't1',
            text: 'Hello world',
            userHandle: '@a',
            stats: { views: 0, likes: 0, comments: 0, shares: 0, reclips: 0 },
        } as Post;
        const payload = buildSharePostToStoriesPayload(post);
        expect(payload.isTextOnlyShare).toBe(true);
        expect(payload.mediaUrl).toBeUndefined();
        expect(payload.shareText).toContain('Hello');
        expect(payload.sharedFromPost).toBe('t1');
        expect(payload.sharedFromUser).toBe('@a');
    });

    it('media post includes media url', () => {
        const post = {
            id: 'm1',
            text: 'Caption',
            mediaUrl: 'https://example.com/a.jpg',
            mediaType: 'image',
            userHandle: '@a',
            stats: { views: 0, likes: 0, comments: 0, shares: 0, reclips: 0 },
        } as Post;
        const payload = buildSharePostToStoriesPayload(post);
        expect(payload.isTextOnlyShare).toBe(false);
        expect(payload.mediaUrl).toBe('https://example.com/a.jpg');
        expect(payload.mediaType).toBe('image');
    });

    it('caption-only post without media triggers canvas path on clients', () => {
        const post = {
            id: 'c1',
            caption: 'No media caption',
            userHandle: '@a',
            stats: { views: 0, likes: 0, comments: 0, shares: 0, reclips: 0 },
        } as Post;
        const payload = buildSharePostToStoriesPayload(post);
        // True is what triggers the canvas path (see the `isTextOnlyShare` gating in
        // buildSharePostToStoriesPayload, which strips mediaUrl and swaps in canvas
        // rendering). This assertion was stale at `false`, which contradicted both this
        // test's own name and the two assertions below it.
        expect(payload.isTextOnlyShare).toBe(true);
        expect(payload.mediaUrl).toBeUndefined();
        expect(payload.shareText).toContain('caption');
    });
});

describe('per-user live Shorts share lock', () => {
    beforeEach(() => {
        clearLiveSharedPosts();
    });

    it('does not block a second viewer when another user already shared the card', () => {
        rememberPostSharedToStories('user-a', 'post-1');
        expect(postIsLiveOnStories('user-a', 'post-1')).toBe(true);
        expect(postIsLiveOnStories('user-b', 'post-1')).toBe(false);
    });

    it('syncs only the current viewer stories and ignores other users', () => {
        rememberPostSharedToStories('user-b', 'post-1');
        syncLiveSharedPostsForUser('user-a', [
            {
                id: 'story-other',
                userId: 'user-other',
                sharedFromPost: 'post-1',
                expiresAt: Date.now() + 60_000,
            },
            {
                id: 'story-a',
                userId: 'user-a',
                sharedFromPost: 'post-2',
                expiresAt: Date.now() + 60_000,
            },
        ]);
        expect(postIsLiveOnStories('user-a', 'post-1')).toBe(false);
        expect(postIsLiveOnStories('user-a', 'post-2')).toBe(true);
        expect(postIsLiveOnStories('user-b', 'post-1')).toBe(true);
    });

    it('forget only clears the current viewer lock', () => {
        rememberPostSharedToStories('user-a', 'post-1');
        rememberPostSharedToStories('user-b', 'post-1');
        forgetPostSharedToStories('user-a', 'post-1');
        expect(postIsLiveOnStories('user-a', 'post-1')).toBe(false);
        expect(postIsLiveOnStories('user-b', 'post-1')).toBe(true);
    });
});
