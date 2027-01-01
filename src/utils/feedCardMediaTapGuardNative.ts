/**
 * Overlay header controls sit on top of the feed card media tap layer.
 * Android RNGH can still complete that layer's single-tap when the finger
 * actually pressed Follow, which opens fullscreen. Stamp a short suppress
 * window on Follow press so the media tap is ignored.
 */
let suppressUntilMs = 0;

export function suppressFeedCardMediaTap(durationMs = 800): void {
    suppressUntilMs = Date.now() + durationMs;
}

export function feedCardMediaTapSuppressed(): boolean {
    return Date.now() < suppressUntilMs;
}
