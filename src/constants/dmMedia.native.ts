import { ox } from './nativeOpticalScale';

/**
 * Instagram DM media tile.
 * Measured against the real app: ~248pt wide portrait card (4:5), 18pt corners.
 * Slightly under the ~70% text-bubble cap so the photo sits inside the column.
 */
export const DM_MEDIA_ASPECT_RATIO = 4 / 5;
export const DM_MEDIA_MAX_WIDTH = ox(248);
export const DM_MEDIA_RADIUS = ox(18);

/** Scale with screen, still capped to Instagram’s phone tile. */
export function dmMediaCardWidth(windowWidth: number): number {
    const fromScreen = Math.round(windowWidth * 0.66);
    return Math.min(DM_MEDIA_MAX_WIDTH, Math.max(ox(232), fromScreen));
}
