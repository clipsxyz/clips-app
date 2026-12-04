/** Shared geometry for the Shorts-rail “YOUR SHORTS” curved label. */

export const OWN_SHORTS_CHIP_SIZE = 52;
/** Outer pad so curved text sits outside the gradient ring without clipping. */
export const OWN_SHORTS_LABEL_PAD = 18;
export const OWN_SHORTS_CANVAS_SIZE = OWN_SHORTS_CHIP_SIZE + OWN_SHORTS_LABEL_PAD * 2;
/** Arc radius — just outside the 2px ring padding on the chip. */
export const OWN_SHORTS_ARC_RADIUS = OWN_SHORTS_CHIP_SIZE / 2 + 11;

/** Matches the curved label font metrics used in OwnShortsCurvedLabel. */
const LABEL_FONT_SIZE = 8.5;
const LABEL_LETTER_SPACING = 1.4;
/** Settled textPath startOffset for the label animation. */
const LABEL_START_OFFSET_FRAC = 0.02;

/**
 * Clockwise SVG arc along the left → top of the chip (screen y grows down).
 * Text starts near the bottom-left and curves upward along the outside of the ring.
 */
export function ownShortsArcPath(
    canvas = OWN_SHORTS_CANVAS_SIZE,
    radius = OWN_SHORTS_ARC_RADIUS,
): string {
    const cx = canvas / 2;
    const cy = canvas / 2;
    // SVG angles: 0° = right, 90° = bottom, 180° = left, 270° = top.
    const startDeg = 128;
    const endDeg = 312;
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const x1 = cx + radius * Math.cos(toRad(startDeg));
    const y1 = cy + radius * Math.sin(toRad(startDeg));
    const x2 = cx + radius * Math.cos(toRad(endDeg));
    const y2 = cy + radius * Math.sin(toRad(endDeg));
    const delta = endDeg - startDeg;
    const largeArc = delta > 180 ? 1 : 0;
    return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

export function ownShortsCurvedLabel(_hasActiveShorts?: boolean): string {
    return 'YOUR SHORTS';
}

/** Fraction along the arc where the white location pin sits — just after the last letter. */
export function ownShortsPinArcFraction(
    radius = OWN_SHORTS_ARC_RADIUS,
): number {
    const startDeg = 128;
    const endDeg = 312;
    const arcSpan = endDeg - startDeg;
    const arcLen = (arcSpan / 360) * 2 * Math.PI * radius;
    // Uppercase bold advance is a bit wider than average sans.
    const charAdvance = LABEL_FONT_SIZE * 0.72 + LABEL_LETTER_SPACING;
    const label = ownShortsCurvedLabel();
    const textLen = label.length * charAdvance;
    // Small gap so the pin reads as the next glyph, not on top of the final S.
    const gap = LABEL_FONT_SIZE * 0.55;
    return Math.min(0.92, LABEL_START_OFFSET_FRAC + (textLen + gap) / arcLen);
}

/**
 * White location pin anchor just past “YOUR SHORTS” on the same arc
 * (acts as the last character without covering the letters).
 */
export function ownShortsPinPosition(
    canvas = OWN_SHORTS_CANVAS_SIZE,
    radius = OWN_SHORTS_ARC_RADIUS,
    pinSize = 10,
): { left: number; top: number } {
    const cx = canvas / 2;
    const cy = canvas / 2;
    const startDeg = 128;
    const endDeg = 312;
    const pinDeg = startDeg + ownShortsPinArcFraction(radius) * (endDeg - startDeg);
    const rad = (pinDeg * Math.PI) / 180;
    // Keep the pin on the text baseline ring, upright like the white location glyph.
    return {
        left: cx + radius * Math.cos(rad) - pinSize / 2,
        top: cy + radius * Math.sin(rad) - pinSize / 2,
    };
}
