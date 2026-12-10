import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import Avatar from './Avatar.native';

const STOPS = ['#FBBF24', '#F97316', '#EC4899', '#8B5CF6', '#3B82F6'] as const;
const STROKE = 2.5;
const GAP = 2.5;

type Props = {
    size: number;
    src?: string;
    name: string;
    showRing: boolean;
};

/** Circular story ring: gold → orange → pink → violet → blue, same stroke as the story viewer. */
export default function ProfileStoryRing({ size, src, name, showRing }: Props) {
    const photoSize = showRing ? Math.max(1, size - (STROKE + GAP) * 2) : size;
    const photo = <Avatar src={src} name={name} size={photoSize} hideBorder animate />;
    if (!showRing) return photo;

    const radius = (size - STROKE) / 2;
    const center = size / 2;
    const gradientId = `profileStoryRing${size}`;

    return (
        <View style={[styles.wrap, { width: size, height: size }]}>
            <Svg width={size} height={size} style={StyleSheet.absoluteFill} pointerEvents="none">
                <Defs>
                    <LinearGradient
                        id={gradientId}
                        x1="0"
                        y1="0"
                        x2="0"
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
                <Circle
                    cx={center}
                    cy={center}
                    r={radius}
                    stroke={`url(#${gradientId})`}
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
