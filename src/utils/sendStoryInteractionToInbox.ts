import type { Post, Story } from '../types';
import { appendMessage } from '../api/messages';
import {
    buildStoryReplyContext,
    resolveStoryReplyThumbnail,
} from './storyReplyNative';

type DeliverArgs = {
    fromHandle: string;
    toHandle: string;
    story: Story;
    originalPost?: Post | null;
    sharedPostForContext?: Post | null;
};

/** Story like. Instagram keeps this off the inbox; only the owner sees it. */
function isStoryLike(emoji: string): boolean {
    const value = emoji.trim();
    return value === '❤️' || value === '❤' || value === '♥️';
}

/**
 * Instagram-style: a typed story reply is one DM in the existing chat,
 * with a single preview of the story on that message.
 *
 * Do NOT send a follow-up "You replied…" as the owner — on Laravel,
 * `appendMessage(from, to)` always sends as the authenticated user, so that
 * call becomes a self-message and throws (breaking the inbox handoff).
 */
export async function deliverStoryReplyToInbox({
    fromHandle,
    toHandle,
    story,
    originalPost = null,
    sharedPostForContext = null,
    replyText,
}: DeliverArgs & { replyText: string }): Promise<void> {
    const normalized = replyText.trim();
    if (!normalized || !fromHandle || !toHandle) return;
    if (fromHandle.trim().toLowerCase() === toHandle.trim().toLowerCase()) return;

    const storyThumb = await resolveStoryReplyThumbnail(story, originalPost, sharedPostForContext);
    const { contextOwner, storyContextText, isVisualStory } = buildStoryReplyContext(
        story,
        toHandle,
        originalPost,
        sharedPostForContext,
    );

    await appendMessage(fromHandle, toHandle, {
        text: normalized,
        imageUrl: storyThumb,
        storyId: story.id,
        storyContextText: isVisualStory ? undefined : storyContextText || undefined,
        storyContextOwner: contextOwner || undefined,
    });
}

/**
 * A quick emoji is one short DM. It does not include the story image.
 * A heart like is not a message at all.
 */
export async function deliverStoryReactionToInbox({
    fromHandle,
    toHandle,
    story,
    originalPost = null,
    sharedPostForContext = null,
    emoji,
}: DeliverArgs & { emoji: string }): Promise<void> {
    const reaction = (emoji || '').trim();
    if (!reaction || isStoryLike(reaction) || !fromHandle || !toHandle) return;
    if (fromHandle.trim().toLowerCase() === toHandle.trim().toLowerCase()) return;

    const { contextOwner } = buildStoryReplyContext(
        story,
        toHandle,
        originalPost,
        sharedPostForContext,
    );

    // The typed reply is the one preview of the story. A quick emoji is only
    // the emoji, so it cannot show up as a second copy of the same post.
    await appendMessage(fromHandle, toHandle, {
        text: reaction,
        storyId: story.id,
        storyContextOwner: contextOwner || undefined,
        storyContextText: 'Reacted to your story',
    });
}
