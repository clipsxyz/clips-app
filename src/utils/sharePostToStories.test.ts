import { describe, expect, it } from 'vitest';
import {
    buildSharePostToStoriesPayload,
    clipShareTextForStories,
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
