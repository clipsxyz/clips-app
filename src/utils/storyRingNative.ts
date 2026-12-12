/**
 * Instagram-style avatar ring states, driven by the viewer's relationship to a handle's
 * active stories.
 *
 * - `unseen` — active stories the viewer has NOT watched: colored Shorts spectrum ring.
 * - `seen`   — active stories the viewer has already watched: no colored ring.
 * - `none`   — no active stories: no colored ring (idle avatar outline only).
 *
 * Kept free of React Native imports so it can be unit-tested in a bare Node/jsdom
 * environment (importing `Avatar.native` would pull in the native module chain).
 */
export type StoryRingState = 'unseen' | 'seen' | 'none';

/** Your Shorts / rail card spectrum — violet → purple → pink. */
export const SHORTS_INDICATOR_RING_COLORS = ['#A78BFA', '#7C3AED', '#DB2777'] as const;

/** Unseen ring: Shorts indicator spectrum (solid fallback for non-gradient strokes). */
export const STORY_RING_UNSEEN_COLOR = SHORTS_INDICATOR_RING_COLORS[1];
/** Seen: no colored Shorts ring — reuse the idle outline if a stroke is needed. */
export const STORY_RING_SEEN_COLOR = 'rgba(255, 255, 255, 0.15)';
/** No-stories ring: the faint idle outline used for plain avatars. Mirrors `AVATAR_IDLE_BORDER_COLOR`. */
export const STORY_RING_NONE_COLOR = 'rgba(255, 255, 255, 0.15)';

/** Gradient stroke for unviewed Shorts avatars (feed, profile, inbox, rail). */
export const STORY_GRADIENT_RING_COLORS = SHORTS_INDICATOR_RING_COLORS;
/** Same diagonal sweep as the Shorts rail card border. */
export const STORY_GRADIENT_RING_START = { x: 0, y: 0 } as const;
export const STORY_GRADIENT_RING_END = { x: 1, y: 1 } as const;

/** Ring thickness — matches the 2px Shorts rail card border. */
export const STORY_RING_WIDTH = 2;
/** Transparent standoff between the ring and the photo — matches the newsfeed header. */
export const STORY_RING_GAP = 2.5;

export function storyRingState(input: { any: boolean; unviewed: boolean }): StoryRingState {
    if (!input.any) return 'none';
    return input.unviewed ? 'unseen' : 'seen';
}

export function storyRingColor(state: StoryRingState): string {
    switch (state) {
        case 'unseen':
            return STORY_RING_UNSEEN_COLOR;
        case 'seen':
            return STORY_RING_SEEN_COLOR;
        case 'none':
        default:
            return STORY_RING_NONE_COLOR;
    }
}

/** Colored Shorts ring only while the viewer still has unwatched stories. */
export function storyRingVisible(state: StoryRingState): boolean {
    return state === 'unseen';
}
