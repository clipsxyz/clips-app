import React, { useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

const STROKE = 2.5;
/** Story pixels start this far inside the card so they stay inside the stroke. */
export const STORY_CONTENT_INSET = 5;

type Props = {
    /** Rounded story card, in screen coordinates. The stroke is drawn inside it. */
    top: number;
    left: number;
    right: number;
    bottom: number;
    radius: number;
};

/**
 * Gold → blue stroke that follows the story card, including the corner curves,
 * sitting just inside the rounded edge. Taps pass through.
 */
export default function StoryViewerRim({ top, left, right, bottom, radius }: Props) {
    const [measured, setMeasured] = useState<{ width: number; height: number } | null>(null);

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

    // Draw only from this frame's size. A screen-sized fallback puts the
    // bottom curve below the card, so the sides look straight.
    const width = measured?.width ?? 0;
    const height = measured?.height ?? 0;
    const pad = STROKE;
    const x = left + pad;
    const y = top + pad;
    const w = Math.max(0, width - left - right - pad * 2);
    const h = Math.max(0, height - top - bottom - pad * 2);
    const r = Math.max(0, Math.min(radius - pad, w / 2, h / 2));

    return (
        <View pointerEvents="none" style={styles.wrap} onLayout={onLayout}>
            {width > 0 && height > 0 ? (
            <Svg width={width} height={height} pointerEvents="none">
                <Defs>
                    <LinearGradient
                        id="storyViewerRim"
                        x1="0"
                        y1={y}
                        x2="0"
                        y2={y + h}
                        gradientUnits="userSpaceOnUse"
                    >
                        <Stop offset="0" stopColor="#FBBF24" />
                        <Stop offset="0.25" stopColor="#F97316" />
                        <Stop offset="0.5" stopColor="#EC4899" />
                        <Stop offset="0.75" stopColor="#8B5CF6" />
                        <Stop offset="1" stopColor="#3B82F6" />
                    </LinearGradient>
                </Defs>
                <Rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    rx={r}
                    ry={r}
                    fill="none"
                    stroke="url(#storyViewerRim)"
                    strokeWidth={STROKE + 1}
                    strokeOpacity={0.35}
                />
                <Rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    rx={r}
                    ry={r}
                    fill="none"
                    stroke="url(#storyViewerRim)"
                    strokeWidth={STROKE}
                />
            </Svg>
            ) : null}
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
