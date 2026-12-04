import React, { useMemo, useRef } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { type SharedValue, runOnJS, withSpring } from 'react-native-reanimated';

const SWIPE_THRESHOLD = 56;
const CLAIM_DX = 16;

type Props = {
    enabled: boolean;
    /** Pixel drag for the cube face (−width…width). Driven by the finger. */
    cubeX: SharedValue<number>;
    screenWidth: number;
    canSwipeNext: boolean;
    canSwipePrev: boolean;
    onSwipeLeft: () => void;
    onSwipeRight: () => void;
    onSwipeClaimed?: () => void;
    style?: StyleProp<ViewStyle>;
    children: React.ReactNode;
};

/**
 * Finger-follow cube pan between users (Instagram-style).
 * Edge taps for within-user Shorts live in the parent as overlay Pressables
 * so Watch / share buttons in the center stay tappable.
 */
export default function StorySwipeLayer({
    enabled,
    cubeX,
    screenWidth,
    canSwipeNext,
    canSwipePrev,
    onSwipeLeft,
    onSwipeRight,
    onSwipeClaimed,
    style,
    children,
}: Props) {
    const onSwipeLeftRef = useRef(onSwipeLeft);
    const onSwipeRightRef = useRef(onSwipeRight);
    const onSwipeClaimedRef = useRef(onSwipeClaimed);
    onSwipeLeftRef.current = onSwipeLeft;
    onSwipeRightRef.current = onSwipeRight;
    onSwipeClaimedRef.current = onSwipeClaimed;

    const fireSwipeLeft = () => onSwipeLeftRef.current();
    const fireSwipeRight = () => onSwipeRightRef.current();
    const fireSwipeClaimed = () => onSwipeClaimedRef.current?.();

    const pan = useMemo(
        () =>
            Gesture.Pan()
                .enabled(enabled)
                .activeOffsetX([-CLAIM_DX, CLAIM_DX])
                .failOffsetY([-28, 28])
                .onStart(() => {
                    'worklet';
                    runOnJS(fireSwipeClaimed)();
                })
                .onUpdate((e) => {
                    'worklet';
                    if (!enabled) return;
                    const max = screenWidth;
                    let next = e.translationX;
                    if (!canSwipeNext && next < 0) next *= 0.18;
                    if (!canSwipePrev && next > 0) next *= 0.18;
                    cubeX.value = Math.max(-max, Math.min(max, next));
                })
                .onEnd((e) => {
                    'worklet';
                    runOnJS(fireSwipeClaimed)();
                    const dx = e.translationX;
                    const goNext = dx < -SWIPE_THRESHOLD && canSwipeNext;
                    const goPrev = dx > SWIPE_THRESHOLD && canSwipePrev;
                    if (goNext) {
                        cubeX.value = withSpring(
                            -screenWidth,
                            { damping: 26, stiffness: 220, overshootClamping: true },
                            (finished) => {
                                if (finished) runOnJS(fireSwipeLeft)();
                            },
                        );
                    } else if (goPrev) {
                        cubeX.value = withSpring(
                            screenWidth,
                            { damping: 26, stiffness: 220, overshootClamping: true },
                            (finished) => {
                                if (finished) runOnJS(fireSwipeRight)();
                            },
                        );
                    } else {
                        cubeX.value = withSpring(0, { damping: 28, stiffness: 280 });
                    }
                }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [enabled, canSwipeNext, canSwipePrev, screenWidth, cubeX],
    );

    return (
        <GestureDetector gesture={pan}>
            <Animated.View style={[styles.fill, style]}>{children}</Animated.View>
        </GestureDetector>
    );
}

const styles = StyleSheet.create({
    fill: {
        flex: 1,
        width: '100%',
    },
});
