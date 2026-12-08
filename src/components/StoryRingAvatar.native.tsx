import React from 'react';
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Avatar from './Avatar.native';
import { useStoryRingState } from '../hooks/useHasActiveStories';
import {
    STORY_GRADIENT_RING_COLORS,
    STORY_GRADIENT_RING_END,
    STORY_GRADIENT_RING_START,
    STORY_RING_GAP,
    STORY_RING_WIDTH,
    storyRingVisible,
} from '../utils/storyRingNative';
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
};

/**
 * Profile photo with the Shorts violet→purple→pink ring only while this author
 * still has Shorts the viewer has not watched.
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
}: Props) {
    const ring = useStoryRingState(handle, {
        viewerId,
        isCurrentUser,
        initialUnseen,
        enabled: probe,
        onHasStoryChange,
    });
    const hasStory = ring.hasStory || (!probe && !!initialUnseen);
    const showRing = probe
        ? storyRingVisible(ring.state)
        : !!initialUnseen && !isHandleStoryRingSeen(handle);

    const photoSize = showRing ? size - (STORY_RING_WIDTH + STORY_RING_GAP) * 2 : size;
    const photo = <Avatar src={src} name={name} size={photoSize} hideBorder animate />;

    const body = showRing ? (
        <LinearGradient
            colors={[...STORY_GRADIENT_RING_COLORS]}
            start={STORY_GRADIENT_RING_START}
            end={STORY_GRADIENT_RING_END}
            style={[
                styles.ring,
                {
                    width: size,
                    height: size,
                    borderRadius: size / 2,
                    padding: STORY_RING_WIDTH,
                },
            ]}
        >
            <View
                style={[
                    styles.ringInner,
                    {
                        borderRadius: Math.max(1, (size - STORY_RING_WIDTH * 2) / 2),
                        padding: STORY_RING_GAP,
                    },
                ]}
            >
                {photo}
            </View>
        </LinearGradient>
    ) : (
        photo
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

const styles = StyleSheet.create({
    ring: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    ringInner: {
        flex: 1,
        width: '100%',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        backgroundColor: '#03091B',
    },
});
