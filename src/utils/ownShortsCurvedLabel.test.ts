import { describe, expect, it } from 'vitest';
import {
    OWN_SHORTS_ARC_RADIUS,
    OWN_SHORTS_CANVAS_SIZE,
    ownShortsArcPath,
    ownShortsCurvedLabel,
} from './ownShortsCurvedLabel';

describe('ownShortsCurvedLabel', () => {
    it('labels active vs empty Shorts', () => {
        expect(ownShortsCurvedLabel(true)).toBe('YOUR SHORTS');
        expect(ownShortsCurvedLabel(false)).toBe('ADD SHORTS');
    });

    it('builds a clockwise SVG arc outside the chip', () => {
        const d = ownShortsArcPath();
        expect(d.startsWith('M ')).toBe(true);
        expect(d).toContain(`A ${OWN_SHORTS_ARC_RADIUS} ${OWN_SHORTS_ARC_RADIUS}`);
        expect(d).toMatch(/A 37 37 0 [01] 1 /);
        expect(OWN_SHORTS_CANVAS_SIZE).toBeGreaterThan(52);
    });
});
