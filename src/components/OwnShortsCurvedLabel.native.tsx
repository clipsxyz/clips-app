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
    ownShortsPinPosition,
} from '../utils/ownShortsCurvedLabel';
import Stories24MapPinIcon from './Stories24MapPinIcon.native';

const AnimatedTextPath = Animated.createAnimatedComponent(TextPath);
const PIN_SIZE = 9;

type Props = {
    hasActiveShorts: boolean;
};

/**
 * Curved “YOUR SHORTS” label with the white location pin as the last glyph on the arc.
 */
export default function OwnShortsCurvedLabel({ hasActiveShorts }: Props) {
    const reactId = useId().replace(/:/g, '');
    const pathId = `own-shorts-arc-${reactId}`;
    const label = ownShortsCurvedLabel(hasActiveShorts);
    const arcD = useMemo(() => ownShortsArcPath(), []);
    const pinPos = useMemo(() => ownShortsPinPosition(OWN_SHORTS_CANVAS_SIZE, undefined, PIN_SIZE), []);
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
                duration: 2000,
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
            <View style={[styles.pin, { left: pinPos.left, top: pinPos.top }]}>
                <Stories24MapPinIcon size={PIN_SIZE} color="#FFFFFF" />
            </View>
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
    pin: {
        position: 'absolute',
        width: PIN_SIZE,
        height: PIN_SIZE,
    },
});
