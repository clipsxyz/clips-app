import React, { useEffect, useId, useMemo } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import Animated, {
    Easing,
    cancelAnimation,
    interpolate,
    useAnimatedProps,
    useAnimatedStyle,
    useSharedValue,
    withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, Path, Text, TextPath } from 'react-native-svg';
import {
    OWN_SHORTS_CANVAS_SIZE,
    ownShortsArcPath,
    ownShortsCurvedLabel,
} from '../utils/ownShortsCurvedLabel';

const AnimatedTextPath = Animated.createAnimatedComponent(TextPath);

type Props = {
    hasActiveShorts: boolean;
};

/**
 * Curved “YOUR SHORTS / ADD SHORTS” label that sweeps outward from the bottom-left
 * along the outside of the Shorts chip ring (Instagram “YOUR MOOD” style).
 */
export default function OwnShortsCurvedLabel({ hasActiveShorts }: Props) {
    const reactId = useId().replace(/:/g, '');
    const pathId = `own-shorts-arc-${reactId}`;
    const label = ownShortsCurvedLabel(hasActiveShorts);
    const arcD = useMemo(() => ownShortsArcPath(), []);
    const progress = useSharedValue(1);

    useEffect(() => {
        let cancelled = false;
        const run = async () => {
            let reduce = false;
            try {
                reduce = await AccessibilityInfo.isReduceMotionEnabled();
            } catch {
                reduce = false;
            }
            if (cancelled) return;
            cancelAnimation(progress);
            if (reduce) {
                progress.value = 1;
                return;
            }
            progress.value = 0;
            progress.value = withTiming(1, {
                duration: 920,
                easing: Easing.out(Easing.cubic),
            });
        };
        void run();
        return () => {
            cancelled = true;
            cancelAnimation(progress);
        };
    }, [label, progress]);

    const animatedProps = useAnimatedProps(() => ({
        // High offset keeps the glyphs near the path start, then rides the arc upward.
        startOffset: `${interpolate(progress.value, [0, 1], [42, 2])}%`,
    }));

    const fadeStyle = useAnimatedStyle(() => ({
        opacity: interpolate(progress.value, [0, 0.2, 1], [0, 1, 1]),
    }));

    return (
        <Animated.View
            pointerEvents="none"
            style={[styles.wrap, fadeStyle]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
        >
            <Svg
                width={OWN_SHORTS_CANVAS_SIZE}
                height={OWN_SHORTS_CANVAS_SIZE}
                viewBox={`0 0 ${OWN_SHORTS_CANVAS_SIZE} ${OWN_SHORTS_CANVAS_SIZE}`}
            >
                <Defs>
                    <Path id={pathId} d={arcD} />
                </Defs>
                <Text fill="#FFFFFF" fontSize={8.5} fontWeight="700" letterSpacing={1.4}>
                    <AnimatedTextPath href={`#${pathId}`} animatedProps={animatedProps}>
                        {label}
                    </AnimatedTextPath>
                </Text>
            </Svg>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 3,
    },
});
