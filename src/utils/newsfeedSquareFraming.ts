/**
 * Cover-crop math for newsfeed cards and the post composer.
 *
 * Tall media inside a portrait (4:5) or square (1:1) frame is biased toward the
 * top so heads stay in view. Focus Y is 0 at the top of the media and 1 at the
 * bottom. Focus X is 0 at the left and 1 at the right.
 */

export const SQUARE_COVER_FOCUS_Y = 0.22;

/** Dead-top fallback for uncropped portrait feed cards. */
export const PORTRAIT_COVER_FOCUS_Y = 0;

export const COVER_FOCUS_X_CENTER = 0.5;

export type CoverCropLayout = {
    width: number;
    height: number;
    left: number;
    top: number;
    overflowX: number;
    overflowY: number;
};

export type SourceCropRect = {
    x: number;
    y: number;
    width: number;
    height: number;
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

export function isNearlyPortraitFeed(
    width?: number | null,
    height?: number | null,
): boolean {
    const w = Number(width);
    const h = Number(height);
    if (!finitePositive(w) || !finitePositive(h)) return false;
    return Math.abs(w / h - 4 / 5) <= 0.04;
}

export function clampCoverFocusY(value: number): number {
    if (!Number.isFinite(value)) return SQUARE_COVER_FOCUS_Y;
    return Math.min(1, Math.max(0, value));
}

export function clampCoverFocusX(value: number): number {
    if (!Number.isFinite(value)) return COVER_FOCUS_X_CENTER;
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

/** True when cover-cropping would trim the top and bottom of the media. */
export function shouldTopBiasCover(options: {
    frameWidth?: number | null;
    frameHeight?: number | null;
    mediaWidth?: number | null;
    mediaHeight?: number | null;
}): boolean {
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
        return false;
    }
    return mediaWidth / mediaHeight < frameWidth / frameHeight - 0.02;
}

export function feedCoverFocusY(options: {
    frameWidth?: number | null;
    frameHeight?: number | null;
}): number {
    return isNearlySquare(options.frameWidth, options.frameHeight)
        ? SQUARE_COVER_FOCUS_Y
        : PORTRAIT_COVER_FOCUS_Y;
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
    const focusX = clampCoverFocusX(options.focusX ?? COVER_FOCUS_X_CENTER);
    const focusY = clampCoverFocusY(options.focusY ?? 0.5);
    return {
        width,
        height,
        left: -(overflowX * focusX) || 0,
        top: -(overflowY * focusY) || 0,
        overflowX,
        overflowY,
    };
}

export function coverFocusFromDrag(options: {
    startFocus: number;
    delta: number;
    overflow: number;
    axis: 'x' | 'y';
}): number {
    const overflow = Number(options.overflow);
    const clamp = options.axis === 'x' ? clampCoverFocusX : clampCoverFocusY;
    if (!finitePositive(overflow)) return clamp(options.startFocus);
    // Finger down/right moves the picture with the finger, revealing the opposite edge.
    return clamp(options.startFocus - options.delta / overflow);
}

export function squareCoverFocusFromDrag(options: {
    startFocusY: number;
    dy: number;
    overflowY: number;
}): number {
    return coverFocusFromDrag({
        startFocus: options.startFocusY,
        delta: options.dy,
        overflow: options.overflowY,
        axis: 'y',
    });
}

/**
 * Pixel rectangle in the source image that matches the on-screen cover crop
 * for the chosen pan. Used to bake the crop on Done.
 */
export function sourceCropRect(options: {
    frameWidth: number;
    frameHeight: number;
    mediaWidth: number;
    mediaHeight: number;
    focusX?: number;
    focusY?: number;
}): SourceCropRect | null {
    const mediaWidth = Number(options.mediaWidth);
    const mediaHeight = Number(options.mediaHeight);
    const layout = coverCropLayout(options);
    if (!layout) return null;
    const scale = Math.max(
        Number(options.frameWidth) / mediaWidth,
        Number(options.frameHeight) / mediaHeight,
    );
    if (!finitePositive(scale)) return null;

    let width = Math.round(Number(options.frameWidth) / scale);
    let height = Math.round(Number(options.frameHeight) / scale);
    width = Math.max(1, Math.min(mediaWidth, width));
    height = Math.max(1, Math.min(mediaHeight, height));

    let x = Math.round((layout.overflowX * clampCoverFocusX(options.focusX ?? COVER_FOCUS_X_CENTER)) / scale);
    let y = Math.round((layout.overflowY * clampCoverFocusY(options.focusY ?? 0.5)) / scale);
    x = Math.max(0, Math.min(mediaWidth - width, x));
    y = Math.max(0, Math.min(mediaHeight - height, y));

    return { x, y, width, height };
}

/**
 * FFmpeg cover-crop that uses the decoder's iw/ih, not Image.getSize or view dp.
 * The crop window is always a full-width or full-height slice of the source.
 */
export function newsfeedCoverCropFilter(options: {
    ratio: 'portrait' | 'square';
    focusX?: number;
    focusY?: number;
    outWidth: number;
    outHeight: number;
}): string {
    const aspect = options.ratio === 'square' ? '1' : '4/5';
    const focusX = clampCoverFocusX(options.focusX ?? COVER_FOCUS_X_CENTER).toFixed(4);
    const focusY = clampCoverFocusY(options.focusY ?? SQUARE_COVER_FOCUS_Y).toFixed(4);
    const crop = [
        `crop=w='if(gte(iw/ih\\,${aspect})\\,ih*${aspect}\\,iw)'`,
        `h='if(gte(iw/ih\\,${aspect})\\,ih\\,iw/(${aspect}))'`,
        `x='(iw-ow)*${focusX}'`,
        `y='(ih-oh)*${focusY}'`,
    ].join(':');
    return `${crop},scale=${Math.round(options.outWidth)}:${Math.round(options.outHeight)}`;
}

export function isNewsfeedBakedUri(uri?: string | null): boolean {
    const value = String(uri || '');
    return value.includes('newsfeed-portrait') || value.includes('newsfeed-square');
}

export function mediaMatchesFrameRatio(
    mediaWidth?: number | null,
    mediaHeight?: number | null,
    frameWidth?: number | null,
    frameHeight?: number | null,
): boolean {
    const mw = Number(mediaWidth);
    const mh = Number(mediaHeight);
    const fw = Number(frameWidth);
    const fh = Number(frameHeight);
    if (![mw, mh, fw, fh].every(finitePositive)) return false;
    return Math.abs(mw / mh - fw / fh) <= 0.02;
}
