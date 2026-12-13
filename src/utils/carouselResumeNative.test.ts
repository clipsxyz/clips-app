import { describe, expect, it } from 'vitest';
import { carouselStartIndex, nextUnseenCarouselIndex } from './carouselResumeNative';

describe('carousel resume', () => {
    it('opens the next unseen slide after the furthest viewed index', () => {
        expect(nextUnseenCarouselIndex(0, 5)).toBe(1);
        expect(nextUnseenCarouselIndex(2, 5)).toBe(3);
        expect(nextUnseenCarouselIndex(4, 5)).toBe(0);
        expect(nextUnseenCarouselIndex(0, 1)).toBe(0);
    });

    it('starts at resumeIndex stored for the next impression', () => {
        expect(carouselStartIndex({ resumeIndex: 2 }, 5)).toBe(2);
        expect(carouselStartIndex({ resumeIndex: 0 }, 5)).toBe(0);
        expect(carouselStartIndex(null, 5)).toBe(0);
        expect(carouselStartIndex({ resumeIndex: 9 }, 3)).toBe(2);
    });
});