import { describe, expect, it } from 'vitest';
import {
    COVER_FOCUS_X_CENTER,
    PORTRAIT_COVER_FOCUS_Y,
    SQUARE_COVER_FOCUS_Y,
    coverCropLayout,
    coverFocusFromDrag,
    feedCoverFocusY,
    mediaMatchesFrameRatio,
    newsfeedCoverCropFilter,
    shouldTopBiasCover,
    sourceCropRect,
    squareCoverFocusFromDrag,
} from './newsfeedSquareFraming';

describe('newsfeed cover crop math', () => {
    it('top-biases a 9:16 photo inside a 4:5 feed card', () => {
        expect(
            shouldTopBiasCover({
                frameWidth: 400,
                frameHeight: 500,
                mediaWidth: 1080,
                mediaHeight: 1920,
            }),
        ).toBe(true);
        expect(feedCoverFocusY({ frameWidth: 400, frameHeight: 500 })).toBe(PORTRAIT_COVER_FOCUS_Y);
        const layout = coverCropLayout({
            frameWidth: 400,
            frameHeight: 500,
            mediaWidth: 1080,
            mediaHeight: 1920,
            focusY: PORTRAIT_COVER_FOCUS_Y,
        });
        expect(layout?.top).toBeCloseTo(0);
        expect(layout?.overflowY).toBeGreaterThan(0);
    });

    it('keeps square cards on the upper-third focus', () => {
        expect(feedCoverFocusY({ frameWidth: 400, frameHeight: 400 })).toBe(SQUARE_COVER_FOCUS_Y);
    });

    it('clamps pan at the edges', () => {
        expect(
            squareCoverFocusFromDrag({ startFocusY: 0.1, dy: 80, overflowY: 200 }),
        ).toBe(0);
        expect(
            coverFocusFromDrag({ startFocus: 0.9, delta: -80, overflow: 200, axis: 'x' }),
        ).toBe(1);
    });

    it('maps pan to a source crop rectangle', () => {
        const top = sourceCropRect({
            frameWidth: 1080,
            frameHeight: 1350,
            mediaWidth: 1080,
            mediaHeight: 1920,
            focusX: COVER_FOCUS_X_CENTER,
            focusY: 0,
        });
        expect(top).toEqual({ x: 0, y: 0, width: 1080, height: 1350 });

        const pulledDown = sourceCropRect({
            frameWidth: 1080,
            frameHeight: 1350,
            mediaWidth: 1080,
            mediaHeight: 1920,
            focusY: 1,
        });
        expect(pulledDown?.y).toBe(570);
        expect(pulledDown?.height).toBe(1350);

        const fullPixels = sourceCropRect({
            frameWidth: 1080,
            frameHeight: 1350,
            mediaWidth: 1080,
            mediaHeight: 2400,
            focusY: 0,
        });
        expect(fullPixels?.width).toBe(1080);
        expect(fullPixels?.height).toBe(1350);
        expect(fullPixels?.width).toBeGreaterThan(360);
    });

    it('builds an iw/ih cover-crop filter instead of a dp-sized rectangle', () => {
        const filter = newsfeedCoverCropFilter({
            ratio: 'portrait',
            focusX: 0.5,
            focusY: 0.22,
            outWidth: 1080,
            outHeight: 1350,
        });
        expect(filter).toContain('iw');
        expect(filter).toContain('ih');
        expect(filter).toContain('scale=1080:1350');
        expect(filter).not.toContain('crop=360:450');
    });

    it('treats an already-framed 4:5 export as matching the portrait frame', () => {
        expect(mediaMatchesFrameRatio(1080, 1350, 1080, 1350)).toBe(true);
        expect(mediaMatchesFrameRatio(1080, 1920, 1080, 1350)).toBe(false);
    });
});
