import { describe, expect, it } from 'vitest';
import {
    isBoundedPrefetchRangeResponse,
    isSlowFeedPrefetchNetwork,
    shouldSkipFeedVideoPrefetch,
} from './feedVideoPrefetchPolicy';

const idle = {
    appActive: true,
    memoryPressure: false,
    ioPressure: false,
    connected: true,
    slowNetwork: false,
};

describe('shouldSkipFeedVideoPrefetch', () => {
    it('allows prefetch when the app is active and the device is free', () => {
        expect(shouldSkipFeedVideoPrefetch(idle)).toBe(false);
    });

    it('skips when memory or I/O pressure is high', () => {
        expect(shouldSkipFeedVideoPrefetch({ ...idle, memoryPressure: true })).toBe(true);
        expect(shouldSkipFeedVideoPrefetch({ ...idle, ioPressure: true })).toBe(true);
    });

    it('skips when the app is backgrounded or the radio is constrained', () => {
        expect(shouldSkipFeedVideoPrefetch({ ...idle, appActive: false })).toBe(true);
        expect(shouldSkipFeedVideoPrefetch({ ...idle, connected: false })).toBe(true);
        expect(shouldSkipFeedVideoPrefetch({ ...idle, slowNetwork: true })).toBe(true);
    });
});

describe('isBoundedPrefetchRangeResponse', () => {
    it('accepts a 206 slice within the requested byte budget', () => {
        expect(isBoundedPrefetchRangeResponse(206, 'bytes 0-786431/70528650', 786432, 786432)).toBe(
            true,
        );
    });

    it('rejects a full-file 200 response', () => {
        expect(isBoundedPrefetchRangeResponse(200, null, 70528650, 786432)).toBe(false);
    });

    it('rejects a 206 slice that is larger than the prefetch budget', () => {
        expect(isBoundedPrefetchRangeResponse(206, 'bytes 0-999999/70528650', 1000000, 786432)).toBe(
            false,
        );
    });
});

describe('isSlowFeedPrefetchNetwork', () => {
    it('treats offline and 2g as I/O pressure', () => {
        expect(isSlowFeedPrefetchNetwork('none', null)).toBe(true);
        expect(isSlowFeedPrefetchNetwork('cellular', '2g')).toBe(true);
        expect(isSlowFeedPrefetchNetwork('wifi', null)).toBe(false);
        expect(isSlowFeedPrefetchNetwork('cellular', '4g')).toBe(false);
    });
});
