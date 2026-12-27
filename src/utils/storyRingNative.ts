/**
 * Instagram-style avatar ring states, driven by the viewer's relationship to a handle's
 * active stories.
 *
 * - `unseen` — active stories the viewer has NOT watched: colored Shorts spectrum ring.
 * - `seen`   — active stories the viewer has already watched: grey ring.
 * - `none`   — no active stories: no ring.
 *
 * Kept free of React Native imports so it can be unit-tested in a bare Node/jsdom
 * environment (importing `Avatar.native` would pull in the native module chain).
 */
export type StoryRingState = 'unseen' | 'seen' | 'none';

/** Your Shorts / rail card spectrum — violet → purple → pink. */
export const SHORTS_INDICATOR_RING_COLORS = ['#A78BFA', '#7C3AED', '#DB2777'] as const;

/** Unseen ring: Shorts indicator spectrum (solid fallback for non-gradient strokes). */
export const STORY_RING_UNSEEN_COLOR = SHORTS_INDICATOR_RING_COLORS[1];
/** Seen: quiet grey ring so watched Shorts recede without disappearing. */
export const STORY_RING_SEEN_COLOR = 'rgba(255, 255, 255, 0.22)';
/** No-stories ring: the faint idle outline used for plain avatars. Mirrors `AVATAR_IDLE_BORDER_COLOR`. */
export const STORY_RING_NONE_COLOR = 'rgba(255, 255, 255, 0.15)';

/** Gradient stroke for unviewed Shorts avatars (feed, profile, inbox, rail). */
export const STORY_GRADIENT_RING_COLORS = SHORTS_INDICATOR_RING_COLORS;
/** Same diagonal sweep as the Shorts rail card border. */
export const STORY_GRADIENT_RING_START = { x: 0, y: 0 } as const;
export const STORY_GRADIENT_RING_END = { x: 1, y: 1 } as const;

/** Unwatched Shorts ring — Instagram-crisp 2px stroke. */
export const STORY_RING_WIDTH = 2;
/** Watched Shorts ring — thinner so it sits back after the story is seen. */
export const STORY_RING_SEEN_WIDTH = 1.25;
/** Dark standoff between the ring and the photo (2px–2.5px Instagram range). */
export const STORY_RING_GAP = 2;
export const STORY_RING_GAP_COLOR = '#000000';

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

/** A ring is drawn for unwatched (gradient) and watched (grey) Shorts. None means no ring. */
export function storyRingVisible(state: StoryRingState): boolean {
    return state === 'unseen' || state === 'seen';
}
