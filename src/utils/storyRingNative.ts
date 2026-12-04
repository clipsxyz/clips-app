/**
 * Instagram-style avatar ring states, driven by the viewer's relationship to a handle's
 * active stories.
 *
 * - `unseen` — the handle has active stories the viewer has NOT watched: a thin white ring.
 * - `seen`   — the handle has active stories and the viewer has watched them: the same white ring.
 * - `none`   — no active stories: the ring is hidden (or drawn as a faint idle outline).
 *
 * Kept free of React Native imports so it can be unit-tested in a bare Node/jsdom
 * environment (importing `Avatar.native` would pull in the native module chain).
 */
export type StoryRingState = 'unseen' | 'seen' | 'none';

/** Your Shorts / rail card spectrum — violet → purple → pink. */
export const SHORTS_INDICATOR_RING_COLORS = ['#A78BFA', '#7C3AED', '#DB2777'] as const;

/** Unseen ring: Shorts indicator spectrum (solid fallback for non-gradient strokes). */
export const STORY_RING_UNSEEN_COLOR = SHORTS_INDICATOR_RING_COLORS[1];
/** Seen ring: same Shorts indicator (has Shorts uploaded). */
export const STORY_RING_SEEN_COLOR = SHORTS_INDICATOR_RING_COLORS[1];
/** No-stories ring: the faint idle outline used for plain avatars. Mirrors `AVATAR_IDLE_BORDER_COLOR`. */
export const STORY_RING_NONE_COLOR = 'rgba(255, 255, 255, 0.15)';

/** Gradient stroke for Shorts-active avatars (feed header, rail, etc.). */
export const STORY_GRADIENT_RING_COLORS = SHORTS_INDICATOR_RING_COLORS;
export const STORY_GRADIENT_RING_START = { x: 0, y: 0.5 } as const;
export const STORY_GRADIENT_RING_END = { x: 1, y: 0.5 } as const;

/** Ring thickness — matches the newsfeed header avatar stroke. */
export const STORY_RING_WIDTH = 0.75;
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

/** Whether a ring should be painted at all. `none` collapses to the idle outline. */
export function storyRingVisible(state: StoryRingState): boolean {
    return state !== 'none';
}
