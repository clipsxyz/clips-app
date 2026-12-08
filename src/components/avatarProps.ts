import type { MouseEvent as ReactMouseEvent } from 'react';

/** Shared Avatar API for web (`Avatar.tsx`) and native (`Avatar.native.tsx`). */
export type AvatarSize = 'sm' | 'md' | 'lg' | 'xl' | number;

export type AvatarProps = {
    src?: string;
    name: string;
    /** Optional handle so native Image can fall back to a cached hosted URL. */
    handle?: string;
    size?: AvatarSize;
    /** Web / NativeWind only; ignored on native. */
    className?: string;
    hasStory?: boolean;
    /**
     * Skip the built-in outline so a parent can draw the ring (feed cards use the
     * Inbox story gradient). Defaults to the standard 2px border.
     */
    hideBorder?: boolean;
    /** Outline thickness in px. Defaults to the standard 2px story/idle ring. */
    borderWidth?: number;
    /**
     * Opt-in squircle radius. When set, the avatar (inner image + story ring)
     * renders as a rounded square instead of a full circle. Defaults to a circle
     * (`dim / 2`) so existing circular avatars are unaffected.
     */
    cornerRadius?: number;
    /**
     * Background colored gap (in px) between the avatar photo and the outline/ring,
     * so the ring stands off cleanly from the image (Instagram parity). The gap is
     * painted with `gapColor`. Defaults to 0 (legacy: image meets the ring).
     */
    ringGap?: number;
    /**
     * Color of the `ringGap`. Must match the surface the avatar sits on (the feed
     * card / profile background) so the gap reads as empty space, not a band.
     */
    gapColor?: string;
    /**
     * Explicit ring/border color. Overrides the `hasStory`-derived color so callers
     * can express richer states (e.g. white = unseen stories, muted grey = all seen,
     * faint outline = no stories). Ignored when `hideBorder` is set.
     */
    ringColor?: string;
    /**
     * Force soft idle animation for bundled `preset:` avatars. When omitted,
     * large sizes (lg/xl or ≥56px) animate; dense list sizes stay on the poster still.
     * Reduced-motion always shows the still.
     */
    animate?: boolean;
    /** Web: button click event. Native: `onClick()` is called with no argument. */
    onClick?: (e?: ReactMouseEvent<HTMLButtonElement>) => void;
};

export function getAvatarInitials(fullName: string): string {
    const names = fullName.trim().split(/\s+/).filter(Boolean);
    if (names.length === 0) return '?';
    if (names.length === 1) {
        return names[0].charAt(0).toUpperCase();
    }
    return (names[0].charAt(0) + names[names.length - 1].charAt(0)).toUpperCase();
}

export function resolveAvatarDimensions(size: AvatarSize = 'md'): { dim: number; fontSize: number } {
    if (typeof size === 'number' && Number.isFinite(size) && size > 0) {
        const dim = Math.round(size);
        return { dim, fontSize: Math.max(10, Math.round(dim * 0.36)) };
    }
    switch (size) {
        case 'sm':
            return { dim: 32, fontSize: 12 };
        case 'lg':
            return { dim: 48, fontSize: 16 };
        case 'xl':
            return { dim: 64, fontSize: 18 };
        case 'md':
        default:
            return { dim: 40, fontSize: 14 };
    }
}
