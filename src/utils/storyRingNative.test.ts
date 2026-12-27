import { describe, it, expect } from 'vitest';
import {
    STORY_RING_GAP,
    STORY_RING_GAP_COLOR,
    STORY_RING_NONE_COLOR,
    STORY_RING_SEEN_COLOR,
    STORY_RING_SEEN_WIDTH,
    STORY_RING_UNSEEN_COLOR,
    STORY_RING_WIDTH,
    storyRingColor,
    storyRingState,
    storyRingVisible,
} from './storyRingNative';

describe('storyRingState', () => {
    it('is none when the handle has no active stories', () => {
        expect(storyRingState({ any: false, unviewed: false })).toBe('none');
        // unviewed can't be true without any; treat as none if inconsistent.
        expect(storyRingState({ any: false, unviewed: true })).toBe('none');
    });

    it('is unseen when there are unviewed stories', () => {
        expect(storyRingState({ any: true, unviewed: true })).toBe('unseen');
    });

    it('is seen when all stories have been viewed', () => {
        expect(storyRingState({ any: true, unviewed: false })).toBe('seen');
    });
});

describe('storyRingColor', () => {
    it('maps unseen to the Shorts indicator purple', () => {
        expect(storyRingColor('unseen')).toBe(STORY_RING_UNSEEN_COLOR);
        expect(STORY_RING_UNSEEN_COLOR).toBe('#7C3AED');
    });

    it('maps seen to a grey ring', () => {
        expect(storyRingColor('seen')).toBe(STORY_RING_SEEN_COLOR);
        expect(STORY_RING_SEEN_COLOR).toBe('rgba(255, 255, 255, 0.22)');
    });

    it('maps none to the faint idle outline', () => {
        expect(storyRingColor('none')).toBe(STORY_RING_NONE_COLOR);
    });
});

describe('storyRingVisible', () => {
    it('draws a ring for unwatched and watched Shorts, and none when there are no Shorts', () => {
        expect(storyRingVisible('unseen')).toBe(true);
        expect(storyRingVisible('seen')).toBe(true);
        expect(storyRingVisible('none')).toBe(false);
    });
});

describe('story ring geometry', () => {
    it('uses a 2px unwatched stroke, a thinner watched stroke, and a dark gap', () => {
        expect(STORY_RING_WIDTH).toBe(2);
        expect(STORY_RING_SEEN_WIDTH).toBe(1.25);
        expect(STORY_RING_GAP).toBe(2);
        expect(STORY_RING_GAP_COLOR).toBe('#000000');
    });
});
