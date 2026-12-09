import { describe, expect, it } from 'vitest';
import { carouselStartIndex, nextUnseenCarouselIndex } from './carouselResumeNative';

describe('carousel resume', () => {
    it('opens the next unseen slide on a later visit', () => {
        expect(nextUnseenCarouselIndex(0, 5)).toBe(1);
        expect(nextUnseenCarouselIndex(2, 5)).toBe(3);
        expect(nextUnseenCarouselIndex(4, 5)).toBe(0);
        expect(nextUnseenCarouselIndex(0, 1)).toBe(0);
    });

    it('keeps the current slide for the same launch and advances after it', () => {
        const entry = { seenThrough: 1, resumeIndex: 1, sessionId: 'this-launch' };
        expect(carouselStartIndex(entry, 4, 'this-launch')).toBe(1);
        expect(carouselStartIndex(entry, 4, 'next-launch')).toBe(2);
        expect(carouselStartIndex(null, 4, 'next-launch')).toBe(0);
    });
});
