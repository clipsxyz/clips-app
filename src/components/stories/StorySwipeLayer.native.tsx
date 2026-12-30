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
    /** This author still has another Short. A left glide slides into it. */
    canAdvanceStory?: boolean;
    /** This author has an earlier Short. A right glide slides back to it. */
    canRetreatStory?: boolean;
    /**
     * Text-only Shorts: skip the spring-off-screen handoff (it leaves the next
     * canvas translated away → blank) and cut instantly at the threshold.
     */
    instantShortTransition?: boolean;
    onSwipeLeft: () => void;
    onSwipeRight: () => void;
    onAdvanceStory?: () => void;
    onRetreatStory?: () => void;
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
    canAdvanceStory = false,
    canRetreatStory = false,
    instantShortTransition = false,
    onSwipeLeft,
    onSwipeRight,
    onAdvanceStory,
    onRetreatStory,
    onSwipeClaimed,
    style,
    children,
}: Props) {
    const onSwipeLeftRef = useRef(onSwipeLeft);
    const onSwipeRightRef = useRef(onSwipeRight);
    const onAdvanceStoryRef = useRef(onAdvanceStory);
    const onRetreatStoryRef = useRef(onRetreatStory);
    const onSwipeClaimedRef = useRef(onSwipeClaimed);
    onSwipeLeftRef.current = onSwipeLeft;
    onSwipeRightRef.current = onSwipeRight;
    onAdvanceStoryRef.current = onAdvanceStory;
    onRetreatStoryRef.current = onRetreatStory;
    onSwipeClaimedRef.current = onSwipeClaimed;

    const fireSwipeLeft = () => onSwipeLeftRef.current();
    const fireSwipeRight = () => onSwipeRightRef.current();
    const fireAdvanceStory = () => onAdvanceStoryRef.current?.();
    const fireRetreatStory = () => onRetreatStoryRef.current?.();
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
                    if (!canSwipeNext && !canAdvanceStory && next < 0) next *= 0.18;
                    if (!canSwipePrev && !canRetreatStory && next > 0) next *= 0.18;
                    cubeX.value = Math.max(-max, Math.min(max, next));
                })
                .onEnd((e) => {
                    'worklet';
                    runOnJS(fireSwipeClaimed)();
                    const dx = e.translationX;
                    const goNextStory = dx < -SWIPE_THRESHOLD && canAdvanceStory;
                    const goNext = dx < -SWIPE_THRESHOLD && !canAdvanceStory && canSwipeNext;
                    const goPrevStory = dx > SWIPE_THRESHOLD && canRetreatStory;
                    const goPrev = dx > SWIPE_THRESHOLD && !canRetreatStory && canSwipePrev;
                    const glide = { damping: 26, stiffness: 220, overshootClamping: true };
                    if (goNextStory) {
                        if (instantShortTransition) {
                            // Snap to rest first so the newly mounted Short isn't off-screen.
                            cubeX.value = 0;
                            runOnJS(fireAdvanceStory)();
                        } else {
                            cubeX.value = withSpring(-screenWidth, glide, (finished) => {
                                if (finished) {
                                    cubeX.value = 0;
                                    runOnJS(fireAdvanceStory)();
                                }
                            });
                        }
                    } else if (goNext) {
                        cubeX.value = withSpring(
                            -screenWidth,
                            { damping: 26, stiffness: 220, overshootClamping: true },
                            (finished) => {
                                if (finished) {
                                    cubeX.value = 0;
                                    runOnJS(fireSwipeLeft)();
                                }
                            },
                        );
                    } else if (goPrevStory) {
                        if (instantShortTransition) {
                            cubeX.value = 0;
                            runOnJS(fireRetreatStory)();
                        } else {
                            cubeX.value = withSpring(screenWidth, glide, (finished) => {
                                if (finished) {
                                    cubeX.value = 0;
                                    runOnJS(fireRetreatStory)();
                                }
                            });
                        }
                    } else if (goPrev) {
                        cubeX.value = withSpring(
                            screenWidth,
                            { damping: 26, stiffness: 220, overshootClamping: true },
                            (finished) => {
                                if (finished) {
                                    cubeX.value = 0;
                                    runOnJS(fireSwipeRight)();
                                }
                            },
                        );
                    } else {
                        cubeX.value = withSpring(0, { damping: 28, stiffness: 280 });
                    }
                }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [
            enabled,
            canSwipeNext,
            canSwipePrev,
            canAdvanceStory,
            canRetreatStory,
            instantShortTransition,
            screenWidth,
            cubeX,
        ],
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
