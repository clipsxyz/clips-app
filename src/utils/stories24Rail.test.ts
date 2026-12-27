import { describe, expect, it } from 'vitest';
import {
    STORIES24_ADD_YOURS_HANDLE,
    STORIES24_RAIL_CARD_GAP,
    STORIES24_RAIL_CARD_MAX_WIDTH,
    STORIES24_RAIL_MAX_CARDS,
    STORIES24_RAIL_MIN_PEEK,
    STORIES24_RAIL_OWN_SHORTS_PULL,
    STORIES24_RAIL_PAD,
    orderStories24RailItems,
    orderStoryGroupsLikeRail,
    railCoverFromStories,
    rankStories24RailItems,
    stories24RailCardWidth,
    stories24RailEndPadding,
    stories24RailOwnShortsGap,
    stories24RailRemainingWidth,
    stories24RailSnapInterval,
    type Stories24RailItem,
} from './stories24Rail';
import { markStoryAsViewed, resetStoryViewedStore } from './storyViewedStore';

const card = (handle: string): Stories24RailItem => ({ handle, title: `Story ${handle}` });

const cards = (count: number, prefix = 'user') =>
    Array.from({ length: count }, (_, i) => card(`${prefix}${i}`));

describe('rankStories24RailItems', () => {
    it('caps the rail at 10 story cards and ranks them 0..9', () => {
        const ranked = rankStories24RailItems(cards(12));
        expect(ranked).toHaveLength(STORIES24_RAIL_MAX_CARDS);
        expect(ranked.map((r) => r.item.handle)).toEqual(
            Array.from({ length: STORIES24_RAIL_MAX_CARDS }, (_, i) => `user${i}`),
        );
        expect(ranked.map((r) => r.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    });

    it('keeps Add yours visible and unranked without spending a rank slot', () => {
        const items = [card(STORIES24_ADD_YOURS_HANDLE), ...cards(12)];
        const ranked = rankStories24RailItems(items);
        expect(ranked[0]).toEqual({ item: items[0], index: null });
        expect(ranked).toHaveLength(STORIES24_RAIL_MAX_CARDS + 1);
        expect(ranked[1].item.handle).toBe('user0');
        expect(ranked[10].item.handle).toBe('user9');
        expect(ranked.some((r) => r.item.handle === 'user10')).toBe(false);
    });

    it('preserves rail order for lists shorter than the cap', () => {
        const items = cards(4);
        expect(rankStories24RailItems(items).map((r) => r.item.handle)).toEqual([
            'user0',
            'user1',
            'user2',
            'user3',
        ]);
        expect(rankStories24RailItems(items).map((r) => r.index)).toEqual([0, 1, 2, 3]);
    });

    it('handles empty input and an Add-yours-only rail', () => {
        expect(rankStories24RailItems([])).toEqual([]);
        expect(rankStories24RailItems([card(STORIES24_ADD_YOURS_HANDLE)])).toEqual([
            { item: card(STORIES24_ADD_YOURS_HANDLE), index: null },
        ]);
    });
});

describe('orderStories24RailItems', () => {
    it('keeps your story first, then unwatched, then watched', () => {
        const items = [
            card('me'),
            { ...card('ann'), hasViewed: true },
            card('ben'),
            { ...card('cara'), hasViewed: true },
            card('dan'),
        ];
        expect(orderStories24RailItems(items, 'me').map((item) => item.handle)).toEqual([
            'me',
            'ben',
            'dan',
            'ann',
            'cara',
        ]);
    });

    it('keeps your own story first after you have watched it', () => {
        const items = [
            { ...card('me'), hasViewed: true },
            card('ben'),
            { ...card('ann'), hasViewed: true },
        ];
        expect(orderStories24RailItems(items, '@Me').map((item) => item.handle)).toEqual([
            'me',
            'ben',
            'ann',
        ]);
    });

    it('moves a story to the back once its ring is seen, without reshuffling the others', () => {
        resetStoryViewedStore();
        markStoryAsViewed('story-ben', 'ben');
        const items = [card('ann'), card('ben'), card('cara')];
        expect(orderStories24RailItems(items).map((item) => item.handle)).toEqual([
            'ann',
            'cara',
            'ben',
        ]);
        resetStoryViewedStore();
    });

    it('pulls an account forward when they post a story you have not watched', () => {
        resetStoryViewedStore();
        markStoryAsViewed('ben-old', 'ben');
        const items = [
            { ...card('ann'), hasViewed: true, storyId: 'ann-1', storyIds: ['ann-1'] },
            { ...card('ben'), hasViewed: false, storyId: 'ben-new', storyIds: ['ben-old', 'ben-new'] },
            card('cara'),
        ];
        expect(orderStories24RailItems(items).map((item) => item.handle)).toEqual([
            'ben',
            'cara',
            'ann',
        ]);
        resetStoryViewedStore();
    });

    it('leaves Add yours ahead of the story line', () => {
        const items = [
            card('ann'),
            card(STORIES24_ADD_YOURS_HANDLE),
            { ...card('ben'), hasViewed: true },
        ];
        expect(orderStories24RailItems(items, 'me').map((item) => item.handle)).toEqual([
            STORIES24_ADD_YOURS_HANDLE,
            'ann',
            'ben',
        ]);
    });
});

describe('railCoverFromStories', () => {
    it('keeps a text-only Short on its own card and does not borrow an older photo', () => {
        const cover = railCoverFromStories([
            {
                text: 'Hello from the text card',
                textStyle: { background: 'linear-gradient(135deg, #7C3AED 0%, #DB2777 100%)' },
            },
            {
                mediaUrl: 'https://cdn.example/older-short.jpg',
                mediaType: 'image',
                text: 'Older caption',
            },
        ]);
        expect(cover.thumb).toBeUndefined();
        expect(cover.words).toBe('Hello from the text card');
        expect(cover.coverColors).toEqual(['#7C3AED', '#DB2777']);
    });

    it('uses the newest Short’s own photo and its own caption', () => {
        const cover = railCoverFromStories([
            {
                mediaUrl: 'https://cdn.example/newest.jpg',
                mediaType: 'image',
                stickers: [{ textContent: 'Just posted', sticker: { category: 'Text' } }],
            },
            {
                text: 'Older text card',
                mediaUrl: 'https://cdn.example/older-short.jpg',
                mediaType: 'image',
            },
        ]);
        expect(cover.thumb).toBe('https://cdn.example/newest.jpg');
        expect(cover.words).toBe('Just posted');
        expect(cover.coverColors).toBeUndefined();
    });

    it('uses a video poster from that Short, not the clip itself', () => {
        const cover = railCoverFromStories([
            {
                mediaUrl: 'https://cdn.example/clip.mp4',
                mediaType: 'video',
                videoPosterUrl: 'https://cdn.example/clip.jpg',
                text: 'Watch this',
            },
        ]);
        expect(cover.thumb).toBe('https://cdn.example/clip.jpg');
        expect(cover.previewVideoUrl).toContain('clip.mp4');
        expect(cover.words).toBe('Watch this');
    });

    it('keeps the video poster on a captionless Short so the rail card is never blank', () => {
        const cover = railCoverFromStories([
            {
                mediaUrl: 'https://cdn.example/silent.mp4',
                mediaType: 'video',
                videoPosterUrl: 'https://cdn.example/silent.jpg',
                text: '',
            },
        ]);
        expect(cover.thumb).toBe('https://cdn.example/silent.jpg');
        expect(cover.previewVideoUrl).toContain('silent.mp4');
        expect(cover.words).toBe('');
    });

    it('uses the video itself when a captionless Short has no poster', () => {
        const cover = railCoverFromStories([
            {
                mediaUrl: 'https://cdn.example/silent.mp4',
                mediaType: 'video',
                text: '',
            },
        ]);
        expect(cover.thumb).toBeUndefined();
        expect(cover.previewVideoUrl).toContain('silent.mp4');
        expect(cover.words).toBe('');
    });
});

describe('orderStoryGroupsLikeRail', () => {
    const group = (userHandle: string, viewed: boolean) => ({
        userHandle,
        stories: [{ id: `${userHandle}-1`, hasViewed: viewed }],
    });

    it('orders inbox authors the same way as the feed rail', () => {
        const groups = [
            group('ann', true),
            group('me', true),
            group('ben', false),
            group('cara', true),
        ];
        expect(orderStoryGroupsLikeRail(groups, 'me').map((row) => row.userHandle)).toEqual([
            'me',
            'ben',
            'ann',
            'cara',
        ]);
    });
});

describe('stories24 rail card geometry', () => {
    const leadingSlot = 92;

    it('shortens phone cards so the next Short peeks at rest', () => {
        const screen = 360;
        const remaining = stories24RailRemainingWidth(screen, leadingSlot);
        const card = stories24RailCardWidth(screen, leadingSlot);
        const peek = remaining - card - STORIES24_RAIL_CARD_GAP;
        expect(card).toBeLessThan(192);
        expect(card / remaining).toBeGreaterThanOrEqual(0.64);
        expect(card / remaining).toBeLessThanOrEqual(0.72);
        expect(peek).toBeGreaterThanOrEqual(STORIES24_RAIL_MIN_PEEK);
        expect(stories24RailSnapInterval(card)).toBe(card + STORIES24_RAIL_CARD_GAP);
    });

    it('caps wide screens and keeps enough trailing pad for the last snap', () => {
        const screen = 768;
        const card = stories24RailCardWidth(screen, leadingSlot);
        expect(card).toBe(STORIES24_RAIL_CARD_MAX_WIDTH);
        expect(stories24RailEndPadding(screen, card, leadingSlot)).toBeGreaterThanOrEqual(
            STORIES24_RAIL_PAD,
        );
        const phoneCard = stories24RailCardWidth(360, leadingSlot);
        expect(stories24RailEndPadding(360, phoneCard, leadingSlot)).toBeGreaterThanOrEqual(
            STORIES24_RAIL_PAD,
        );
    });

    it('pulls the first card closer to Your Shorts than the gap between cards', () => {
        expect(STORIES24_RAIL_OWN_SHORTS_PULL).toBeGreaterThan(STORIES24_RAIL_CARD_GAP);
        expect(stories24RailOwnShortsGap()).toBe(
            STORIES24_RAIL_CARD_GAP - STORIES24_RAIL_OWN_SHORTS_PULL,
        );
        expect(stories24RailOwnShortsGap()).toBeLessThan(STORIES24_RAIL_CARD_GAP);
    });
});
