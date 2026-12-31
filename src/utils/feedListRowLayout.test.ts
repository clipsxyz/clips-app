import { describe, expect, it } from 'vitest';
import type { Post } from '../types';
import {
    buildFeedListRowPrefixLayout,
    recoverFeedVideoLandingId,
    shouldSilenceFeedVideoForViewport,
    type FeedListLayoutRow,
} from './feedListRowLayout';

function makeVideoPost(id: string): Post {
    return {
        id,
        userHandle: 'jojo@CountyDublin',
        mediaType: 'video',
        mediaUrl: 'https://example.com/clip.mp4',
        createdAt: 1,
        locationLabel: 'Dublin, Ireland',
    } as unknown as Post;
}

function makeTextPost(id: string): Post {
    return {
        id,
        userHandle: 'jojo@CountyDublin',
        caption: 'Text-only post in full view',
        createdAt: 2,
        locationLabel: 'Dublin, Ireland',
    } as unknown as Post;
}

describe('shouldSilenceFeedVideoForViewport', () => {
    const rows: FeedListLayoutRow[] = [
        { kind: 'post', post: makeVideoPost('vid-1') },
        { kind: 'post', post: makeTextPost('txt-1') },
        { kind: 'post', post: makeVideoPost('vid-2') },
    ];
    const measured = new Map<string, number>([
        ['post:vid-1', 600],
        ['post:txt-1', 360],
        ['post:vid-2', 600],
    ]);
    const layout = buildFeedListRowPrefixLayout(rows, measured, 360, 0);
    const viewportHeight = 650;

    it('keeps playing when the MP4 owns the viewport center', () => {
        expect(
            shouldSilenceFeedVideoForViewport(rows, layout, 'vid-1', 0, viewportHeight),
        ).toBe(false);
    });

    it('silences the previous MP4 as soon as the next text-only post is in full view', () => {
        // scrollY=340 -> viewport is [340..990]:
        // vid-1 [0..600] has 260px visible (40% of viewport) at the top
        // txt-1 [600..960] is 100% visible (360/360) and owns viewport center (665)
        expect(
            shouldSilenceFeedVideoForViewport(rows, layout, 'vid-1', 340, viewportHeight),
        ).toBe(true);
    });

    it('silences immediately when the active MP4 has scrolled completely off-screen', () => {
        expect(
            shouldSilenceFeedVideoForViewport(rows, layout, 'vid-1', 620, viewportHeight),
        ).toBe(true);
    });

    it('does not silence vid-1 prematurely while scrolling directly onto another MP4', () => {
        const videoToVideoRows: FeedListLayoutRow[] = [
            { kind: 'post', post: makeVideoPost('vid-1') },
            { kind: 'post', post: makeVideoPost('vid-2') },
        ];
        const v2vLayout = buildFeedListRowPrefixLayout(videoToVideoRows, measured, 360, 0);
        // scrollY=340 -> vid-2 owns center, vid-1 still partially visible
        expect(
            shouldSilenceFeedVideoForViewport(
                videoToVideoRows,
                v2vLayout,
                'vid-1',
                340,
                viewportHeight,
            ),
        ).toBe(false);
    });
});

describe('recoverFeedVideoLandingId', () => {
    const rows: FeedListLayoutRow[] = [
        { kind: 'post', post: makeVideoPost('vid-1') },
        { kind: 'post', post: makeTextPost('txt-1') },
        { kind: 'post', post: makeVideoPost('vid-2') },
    ];

    it('picks the incoming visible MP4 after a wiped landing id', () => {
        expect(
            recoverFeedVideoLandingId(rows, ['vid-1', 'vid-2'], ['vid-1', 'vid-2'], ['vid-1', 'vid-2'], true),
        ).toBe('vid-2');
    });

    it('does not leak a sliver MP4 when a still/text card already fills the 35% list', () => {
        expect(
            recoverFeedVideoLandingId(rows, ['txt-1'], ['txt-1', 'vid-2'], ['txt-1', 'vid-2'], true),
        ).toBeNull();
    });

    it('falls back to a partial on-screen MP4 only when the 35% list is empty', () => {
        expect(
            recoverFeedVideoLandingId(rows, [], ['vid-2'], ['vid-1', 'vid-2'], true),
        ).toBe('vid-2');
    });
});
