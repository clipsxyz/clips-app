/**
 * Square (1:1) cover-crop math for newsfeed cards and the post composer.
 *
 * Tall media inside a square frame is biased toward the upper third so heads stay
 * in view. Focus Y is 0 at the top of the media and 1 at the bottom.
 */

export const SQUARE_COVER_FOCUS_Y = 0.22;

export type CoverCropLayout = {
    width: number;
    height: number;
    left: number;
    top: number;
    overflowX: number;
    overflowY: number;
};

function finitePositive(value: number): boolean {
    return Number.isFinite(value) && value > 0;
}

export function isNearlySquare(width?: number | null, height?: number | null): boolean {
    const w = Number(width);
    const h = Number(height);
    if (!finitePositive(w) || !finitePositive(h)) return false;
    return Math.abs(w / h - 1) <= 0.04;
}

export function isTallerThanSquare(width?: number | null, height?: number | null): boolean {
    const w = Number(width);
    const h = Number(height);
    if (!finitePositive(w) || !finitePositive(h)) return false;
    return w / h < 0.96;
}

export function clampCoverFocusY(value: number): number {
    if (!Number.isFinite(value)) return SQUARE_COVER_FOCUS_Y;
    return Math.min(1, Math.max(0, value));
}

export function shouldTopBiasSquareCover(options: {
    frameWidth?: number | null;
    frameHeight?: number | null;
    mediaWidth?: number | null;
    mediaHeight?: number | null;
}): boolean {
    return (
        isNearlySquare(options.frameWidth, options.frameHeight) &&
        isTallerThanSquare(options.mediaWidth, options.mediaHeight)
    );
}

export function coverCropLayout(options: {
    frameWidth: number;
    frameHeight: number;
    mediaWidth: number;
    mediaHeight: number;
    focusX?: number;
    focusY?: number;
}): CoverCropLayout | null {
    const frameWidth = Number(options.frameWidth);
    const frameHeight = Number(options.frameHeight);
    const mediaWidth = Number(options.mediaWidth);
    const mediaHeight = Number(options.mediaHeight);
    if (
        !finitePositive(frameWidth) ||
        !finitePositive(frameHeight) ||
        !finitePositive(mediaWidth) ||
        !finitePositive(mediaHeight)
    ) {
        return null;
    }
    const scale = Math.max(frameWidth / mediaWidth, frameHeight / mediaHeight);
    const width = mediaWidth * scale;
    const height = mediaHeight * scale;
    const overflowX = Math.max(0, width - frameWidth);
    const overflowY = Math.max(0, height - frameHeight);
    const focusX = clampCoverFocusY(options.focusX ?? 0.5);
    const focusY = clampCoverFocusY(options.focusY ?? 0.5);
    return {
        width,
        height,
        left: -overflowX * focusX,
        top: -overflowY * focusY,
        overflowX,
        overflowY,
    };
}

export function squareCoverFocusFromDrag(options: {
    startFocusY: number;
    dy: number;
    overflowY: number;
}): number {
    const overflowY = Number(options.overflowY);
    if (!finitePositive(overflowY)) return clampCoverFocusY(options.startFocusY);
    // Finger down moves the picture down, revealing more of the top of the frame.
    return clampCoverFocusY(options.startFocusY - options.dy / overflowY);
}
