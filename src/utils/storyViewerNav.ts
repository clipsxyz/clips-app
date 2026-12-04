/** Shared Stories / Shorts viewer navigation helpers. */

/** Index of the first unviewed Short in a user's playlist, or 0 if all are viewed. */
export function firstUnviewedStoryIndex(
    stories: Array<{ hasViewed?: boolean } | null | undefined> | null | undefined,
): number {
    if (!stories || stories.length === 0) return 0;
    const idx = stories.findIndex((story) => story && !story.hasViewed);
    return idx >= 0 ? idx : 0;
}
