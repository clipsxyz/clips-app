import { describe, expect, it } from 'vitest';
import { firstUnviewedStoryIndex } from './storyViewerNav';

describe('firstUnviewedStoryIndex', () => {
    it('returns 0 for empty or missing lists', () => {
        expect(firstUnviewedStoryIndex(undefined)).toBe(0);
        expect(firstUnviewedStoryIndex([])).toBe(0);
    });

    it('returns the first unviewed Short index', () => {
        expect(
            firstUnviewedStoryIndex([{ hasViewed: true }, { hasViewed: false }, { hasViewed: false }]),
        ).toBe(1);
    });

    it('returns 0 when every Short is already viewed', () => {
        expect(firstUnviewedStoryIndex([{ hasViewed: true }, { hasViewed: true }])).toBe(0);
    });
});
