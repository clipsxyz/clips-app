import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import {
    SHORTS_INDICATOR_RING_COLORS,
    STORY_RING_SEEN_COLOR,
    type StoryRingState,
} from '../utils/storyRingNative';
import Avatar from './Avatar.native';

const STOPS = SHORTS_INDICATOR_RING_COLORS;
const STROKE = 2;
const GAP = 2.5;

type Props = {
    size: number;
    src?: string;
    name: string;
    /** Unwatched Shorts use the gradient. Watched Shorts use grey. No Shorts means no ring. */
    ring?: StoryRingState;
    /** Legacy: gradient ring when true. Ignored when `ring` is set. */
    showRing?: boolean;
};

/** Circular profile ring shared by profile, feed, and inbox photos. */
export default function ProfileStoryRing({ size, src, name, ring, showRing }: Props) {
    const state: StoryRingState = ring ?? (showRing ? 'unseen' : 'none');
    const show = state !== 'none';
    const photoSize = show ? Math.max(1, size - (STROKE + GAP) * 2) : size;
    const photo = <Avatar src={src} name={name} size={photoSize} hideBorder animate />;
    const gradientId = `profileStoryRing${React.useId().replace(/[^a-zA-Z0-9]/g, '')}`;
    if (!show) return photo;

    const radius = (size - STROKE) / 2;
    const center = size / 2;
    const stroke = state === 'seen' ? STORY_RING_SEEN_COLOR : `url(#${gradientId})`;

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
                <Circle
                    cx={center}
                    cy={center}
                    r={radius}
                    stroke={stroke}
                    strokeWidth={STROKE}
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
    },
});
