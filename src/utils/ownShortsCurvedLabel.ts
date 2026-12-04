/** Shared geometry for the Shorts-rail “YOUR SHORTS / ADD SHORTS” curved label. */

export const OWN_SHORTS_CHIP_SIZE = 52;
/** Outer pad so curved text sits outside the gradient ring without clipping. */
export const OWN_SHORTS_LABEL_PAD = 18;
export const OWN_SHORTS_CANVAS_SIZE = OWN_SHORTS_CHIP_SIZE + OWN_SHORTS_LABEL_PAD * 2;
/** Arc radius — just outside the 2px ring padding on the chip. */
export const OWN_SHORTS_ARC_RADIUS = OWN_SHORTS_CHIP_SIZE / 2 + 11;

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

export function ownShortsCurvedLabel(hasActiveShorts: boolean): string {
    return hasActiveShorts ? 'YOUR SHORTS' : 'ADD SHORTS';
}
