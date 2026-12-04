import { describe, it, expect } from 'vitest';
import {
    STORY_RING_NONE_COLOR,
    STORY_RING_SEEN_COLOR,
    STORY_RING_UNSEEN_COLOR,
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

    it('maps seen to the idle outline (no colored Shorts ring)', () => {
        expect(storyRingColor('seen')).toBe(STORY_RING_SEEN_COLOR);
        expect(STORY_RING_SEEN_COLOR).toBe(STORY_RING_NONE_COLOR);
    });

    it('maps none to the faint idle outline', () => {
        expect(storyRingColor('none')).toBe(STORY_RING_NONE_COLOR);
    });
});

describe('storyRingVisible', () => {
    it('is true only for unseen — viewed Shorts drop the colored border', () => {
        expect(storyRingVisible('unseen')).toBe(true);
        expect(storyRingVisible('seen')).toBe(false);
        expect(storyRingVisible('none')).toBe(false);
    });
});
