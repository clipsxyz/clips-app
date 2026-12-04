import { describe, expect, it } from 'vitest';
import {
    OWN_SHORTS_ARC_RADIUS,
    OWN_SHORTS_CANVAS_SIZE,
    ownShortsArcPath,
    ownShortsCurvedLabel,
    ownShortsPinArcFraction,
    ownShortsPinPosition,
} from './ownShortsCurvedLabel';

describe('ownShortsCurvedLabel', () => {
    it('labels the chip as YOUR SHORTS (pin is a separate white glyph)', () => {
        expect(ownShortsCurvedLabel(true)).toBe('YOUR SHORTS');
        expect(ownShortsCurvedLabel(false)).toBe('YOUR SHORTS');
    });

    it('places the white location pin after the last letter on the arc', () => {
        const frac = ownShortsPinArcFraction();
        expect(frac).toBeGreaterThan(0.55);
        expect(frac).toBeLessThan(0.95);
        const pin = ownShortsPinPosition();
        // Near the top of the chip arc, just past “YOUR SHORTS”.
        expect(pin.top).toBeLessThan(OWN_SHORTS_CANVAS_SIZE / 2);
        expect(pin.left).toBeGreaterThan(OWN_SHORTS_CANVAS_SIZE * 0.25);
        expect(pin.left).toBeLessThan(OWN_SHORTS_CANVAS_SIZE * 0.75);
    });

    it('builds a clockwise SVG arc outside the chip', () => {
        const d = ownShortsArcPath();
        expect(d.startsWith('M ')).toBe(true);
        expect(d).toContain(`A ${OWN_SHORTS_ARC_RADIUS} ${OWN_SHORTS_ARC_RADIUS}`);
        expect(d).toMatch(/A 37 37 0 [01] 1 /);
        expect(OWN_SHORTS_CANVAS_SIZE).toBeGreaterThan(52);
    });
});
