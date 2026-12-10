import React, { useState } from 'react';
import {
    StyleSheet,
    useWindowDimensions,
    View,
    type LayoutChangeEvent,
} from 'react-native';
import Svg, { Defs, LinearGradient, Line, Stop } from 'react-native-svg';

const STROKE = 2.5;
const HALF = STROKE / 2;

/**
 * Thin gold → blue strokes on the left and right of the Story viewport.
 * pointerEvents stay none so taps pass through to the story controls.
 */
export default function StoryViewerRim() {
    const window = useWindowDimensions();
    const [measured, setMeasured] = useState<{ width: number; height: number } | null>(null);
    const width = measured?.width || window.width;
    const height = measured?.height || window.height;
    const leftX = HALF;
    const rightX = Math.max(HALF, width - HALF);

    const onLayout = (event: LayoutChangeEvent) => {
        const nextW = event.nativeEvent.layout.width;
        const nextH = event.nativeEvent.layout.height;
        if (nextW <= 0 || nextH <= 0) return;
        setMeasured((prev) => {
            if (prev && Math.abs(prev.width - nextW) < 0.5 && Math.abs(prev.height - nextH) < 0.5) {
                return prev;
            }
            return { width: nextW, height: nextH };
        });
    };

    return (
        <View pointerEvents="none" style={styles.wrap} onLayout={onLayout}>
            <Svg
                width={width}
                height={height}
                pointerEvents="none"
                style={StyleSheet.absoluteFillObject}
            >
                <Defs>
                    <LinearGradient
                        id="storyViewerRim"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2={height}
                        gradientUnits="userSpaceOnUse"
                    >
                        <Stop offset="0" stopColor="#FBBF24" />
                        <Stop offset="0.25" stopColor="#F97316" />
                        <Stop offset="0.5" stopColor="#EC4899" />
                        <Stop offset="0.75" stopColor="#8B5CF6" />
                        <Stop offset="1" stopColor="#3B82F6" />
                    </LinearGradient>
                </Defs>
                <Line
                    x1={leftX}
                    y1={0}
                    x2={leftX}
                    y2={height}
                    stroke="url(#storyViewerRim)"
                    strokeWidth={6}
                    strokeOpacity={0.28}
                    strokeLinecap="butt"
                />
                <Line
                    x1={rightX}
                    y1={0}
                    x2={rightX}
                    y2={height}
                    stroke="url(#storyViewerRim)"
                    strokeWidth={6}
                    strokeOpacity={0.28}
                    strokeLinecap="butt"
                />
                <Line
                    x1={leftX}
                    y1={0}
                    x2={leftX}
                    y2={height}
                    stroke="url(#storyViewerRim)"
                    strokeWidth={STROKE}
                    strokeLinecap="butt"
                />
                <Line
                    x1={rightX}
                    y1={0}
                    x2={rightX}
                    y2={height}
                    stroke="url(#storyViewerRim)"
                    strokeWidth={STROKE}
                    strokeLinecap="butt"
                />
            </Svg>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 220,
        elevation: 220,
    },
});
