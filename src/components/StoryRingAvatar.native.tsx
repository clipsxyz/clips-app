import React from 'react';
import { TouchableOpacity } from 'react-native';
import ProfileStoryRing from './ProfileStoryRing.native';
import { useStoryRingState } from '../hooks/useHasActiveStories';
import type { StoryRingState } from '../utils/storyRingNative';
import { isHandleStoryRingSeen } from '../utils/storyViewedStore';

type Props = {
    handle: string;
    src?: string;
    name: string;
    size: number;
    viewerId?: string;
    isCurrentUser?: boolean;
    initialUnseen?: boolean;
    /** Inbox rows skip the per-row network probe and use `initialUnseen` + the viewed store. */
    probe?: boolean;
    /** Receives whether this author has active Shorts (opens player vs profile). */
    onPress?: (hasStory: boolean) => void;
    onHasStoryChange?: (hasStory: boolean) => void;
    /** Gap between the ring and the photo. Defaults to transparent. */
    gapColor?: string;
};

/**
 * Profile photo ring: gradient while Shorts are unwatched, grey once they are
 * all watched, and no ring when there are no Shorts.
 */
export default function StoryRingAvatar({
    handle,
    src,
    name,
    size,
    viewerId,
    isCurrentUser,
    initialUnseen,
    probe = true,
    onPress,
    onHasStoryChange,
    gapColor,
}: Props) {
    const ring = useStoryRingState(handle, {
        viewerId,
        isCurrentUser,
        initialUnseen,
        enabled: probe,
        onHasStoryChange,
    });
    const state: StoryRingState = probe
        ? ring.state
        : initialUnseen
          ? isHandleStoryRingSeen(handle)
              ? 'seen'
              : 'unseen'
          : 'none';
    const hasStory = probe ? ring.hasStory : state !== 'none';

    const body = (
        <ProfileStoryRing src={src} name={name} size={size} ring={state} gapColor={gapColor} />
    );

    if (!onPress) return body;

    return (
        <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => onPress(hasStory)}
            accessibilityRole="button"
            accessibilityLabel={hasStory ? `View ${name} Shorts` : `View ${name} profile`}
        >
            {body}
        </TouchableOpacity>
    );
}
