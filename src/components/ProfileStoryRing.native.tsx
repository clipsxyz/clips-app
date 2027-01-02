import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import {
    SHORTS_INDICATOR_RING_COLORS,
    STORY_RING_GAP,
    STORY_RING_SEEN_COLOR,
    STORY_RING_SEEN_WIDTH,
    STORY_RING_WIDTH,
    type StoryRingState,
} from '../utils/storyRingNative';
import Avatar from './Avatar.native';

const STOPS = SHORTS_INDICATOR_RING_COLORS;

type Props = {
    size: number;
    src?: string;
    name: string;
    /** Unwatched Shorts use the gradient. Watched Shorts use grey. No Shorts means no ring. */
    ring?: StoryRingState;
    /** Legacy: gradient ring when true. Ignored when `ring` is set. */
    showRing?: boolean;
    /** Gap behind the photo. Defaults to transparent so the surface behind the ring shows through. */
    gapColor?: string;
};

/** Photo diameter that keeps a 2px ring + 2px gap inside `size`. */
export function storyRingPhotoSize(size: number, showRing: boolean): number {
    if (!showRing) return size;
    return Math.max(1, size - (STORY_RING_WIDTH + STORY_RING_GAP) * 2);
}

/** Circular profile ring shared by profile, feed, inbox, and Shorts header photos. */
export default function ProfileStoryRing({
    size,
    src,
    name,
    ring,
    showRing,
    gapColor = 'transparent',
}: Props) {
    const state: StoryRingState = ring ?? (showRing ? 'unseen' : 'none');
    const show = state !== 'none';
    const photoSize = storyRingPhotoSize(size, show);
    const photo = <Avatar src={src} name={name} size={photoSize} hideBorder animate />;
    const gradientId = `profileStoryRing${React.useId().replace(/[^a-zA-Z0-9]/g, '')}`;
    if (!show) return photo;

    const strokeWidth = state === 'seen' ? STORY_RING_SEEN_WIDTH : STORY_RING_WIDTH;
    const radius = (size - strokeWidth) / 2;
    const center = size / 2;
    const stroke = state === 'seen' ? STORY_RING_SEEN_COLOR : `url(#${gradientId})`;
    // Fill up to the ring's inner edge only when a caller asks for a solid gap.
    const gapRadius = Math.max(photoSize / 2, size / 2 - strokeWidth);

    return (
        <View style={[styles.wrap, { width: size, height: size }]}>
            <Svg width={size} height={size} style={StyleSheet.absoluteFill} pointerEvents="none">
                {state === 'unseen' ? (
                    <Defs>
                        <LinearGradient
                            id={gradientId}
                            x1="0"
                            y1="0"
                            x2={size}
                            y2={size}
                            gradientUnits="userSpaceOnUse"
                        >
                            {STOPS.map((color, index) => (
                                <Stop
                                    key={color}
                                    offset={index / (STOPS.length - 1)}
                                    stopColor={color}
                                />
                            ))}
                        </LinearGradient>
                    </Defs>
                ) : null}
                {gapColor && gapColor !== 'transparent' ? (
                    <Circle cx={center} cy={center} r={gapRadius} fill={gapColor} />
                ) : null}
                <Circle
                    cx={center}
                    cy={center}
                    r={radius}
                    stroke={stroke}
                    strokeWidth={strokeWidth}
                    fill="none"
                />
            </Svg>
            {photo}
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'transparent',
    },
});
