import React, { useEffect, useRef } from 'react';
import {
    Pressable,
    StyleSheet,
    View,
    type Insets,
    type StyleProp,
    type TextStyle,
    type ViewStyle,
} from 'react-native';
import Animated, {
    cancelAnimation,
    Easing,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withSpring,
    withTiming,
} from 'react-native-reanimated';
import FeedRepeatIcon from './FeedRepeatIcon.native';
import { ox } from '../constants/nativeOpticalScale';

const PRESS_SCALE = 0.82;
const PRESS_MS = 70;
const ROTATE_DEG = 180;
const ROTATE_MS = 420;
const TAP_GUARD_MS = 420;
const SETTLE_SPRING = { damping: 16, stiffness: 280, mass: 0.6 };

function compactCount(n: number | undefined): string {
    const v = Math.max(0, Number(n) || 0);
    if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
    if (v >= 1_000) return `${(v / 1_000).toFixed(v >= 10_000 ? 0 : 1).replace(/\.0$/, '')}K`;
    return String(v);
}

export type ReshareButtonProps = {
    variant: 'card' | 'fullscreen';
    active?: boolean;
    count?: number;
    onPress?: () => void;
    disabled?: boolean;
    hitSlop?: number | Insets | null;
    style?: StyleProp<ViewStyle>;
    countStyle?: StyleProp<TextStyle>;
    accessibilityLabel?: string;
    /** Card icon geometry — ignored by the fullscreen pill. */
    iconSize?: number;
    innerIconSize?: number;
    strokeWidth?: number;
    idleColor?: string;
    showZeroCount?: boolean;
};

/**
 * Shared newsfeed / fullscreen reshare control.
 * Undo turns the arrows back 180°. Reclip confirmation plays that turn in the sheet.
 * Reduced motion snaps tint, rotation, and count.
 */
export default function ReshareButton({
    variant,
    active = false,
    count = 0,
    onPress,
    disabled = false,
    hitSlop,
    style,
    countStyle,
    accessibilityLabel,
    iconSize = 21,
    strokeWidth = 1.75,
    idleColor = '#FFFFFF',
    showZeroCount = false,
}: ReshareButtonProps) {
    const reducedMotion = useReducedMotion();
    const scale = useSharedValue(1);
    const rotate = useSharedValue(0);
    const countY = useSharedValue(0);
    const countScale = useSharedValue(1);
    const tapLockUntilRef = useRef(0);
    const undoPressRef = useRef(false);
    const primedRef = useRef(false);
    const prevActiveRef = useRef(active);
    const prevCountRef = useRef(count);
    const safeCount = Math.max(0, Number(count) || 0);
    const showCount = showZeroCount || safeCount > 0;
    const fullscreenActive = '#C084FC';
    const fullscreenIdle = '#8B98A5';

    useEffect(() => {
        if (!primedRef.current) {
            primedRef.current = true;
            prevActiveRef.current = active;
            prevCountRef.current = safeCount;
            rotate.value = 0;
            return;
        }
        const toggled = prevActiveRef.current !== active;
        const countChanged = prevCountRef.current !== safeCount;
        prevActiveRef.current = active;
        prevCountRef.current = safeCount;
        if (!toggled && !countChanged) return;

        cancelAnimation(countY);
        cancelAnimation(countScale);

        if (toggled) {
            if (undoPressRef.current) {
                undoPressRef.current = false;
            } else {
                cancelAnimation(rotate);
                rotate.value = 0;
            }
        }
        if (countChanged && !reducedMotion) {
            countY.value = 7;
            countScale.value = 1.12;
            countY.value = withSpring(0, SETTLE_SPRING);
            countScale.value = withSpring(1, SETTLE_SPRING);
        } else if (countChanged) {
            countY.value = 0;
            countScale.value = 1;
        }
    }, [active, countScale, countY, reducedMotion, rotate, safeCount]);

    const iconMotion = useAnimatedStyle(() => ({
        transform: [{ scale: scale.value }, { rotate: `${rotate.value}deg` }],
    }));
    const countMotion = useAnimatedStyle(() => ({
        transform: [{ translateY: countY.value }, { scale: countScale.value }],
    }));

    const handlePressIn = () => {
        if (disabled) return;
        cancelAnimation(scale);
        if (reducedMotion) {
            scale.value = 1;
            return;
        }
        scale.value = withTiming(PRESS_SCALE, {
            duration: PRESS_MS,
            easing: Easing.out(Easing.quad),
        });
    };

    const handlePressOut = () => {
        cancelAnimation(scale);
        if (reducedMotion) {
            scale.value = 1;
            return;
        }
        scale.value = withSpring(1, SETTLE_SPRING);
    };

    const handlePress = () => {
        if (disabled || !onPress) return;
        const now = Date.now();
        if (now < tapLockUntilRef.current) return;
        tapLockUntilRef.current = now + TAP_GUARD_MS;
        if (active && !reducedMotion) {
            undoPressRef.current = true;
            cancelAnimation(rotate);
            rotate.value = 0;
            rotate.value = withTiming(
                -ROTATE_DEG,
                {
                    duration: ROTATE_MS,
                    easing: Easing.out(Easing.cubic),
                },
                (finished) => {
                    if (finished) rotate.value = 0;
                },
            );
        }
        onPress();
    };

    const cardIcon = (
        <FeedRepeatIcon
            size={iconSize}
            color={active ? '#FFFFFF' : idleColor}
            strokeWidth={strokeWidth}
            checked={active}
        />
    );

    const fullscreenIcon = (
        <FeedRepeatIcon
            size={ox(17)}
            color={active ? fullscreenActive : fullscreenIdle}
            strokeWidth={1.9}
            checked={active}
        />
    );

    const label = variant === 'fullscreen' ? compactCount(safeCount) : String(safeCount);
    const resolvedCountStyle =
        variant === 'fullscreen'
            ? [styles.fullscreenCount, active ? { color: '#FFFFFF' } : null, countStyle]
            : countStyle;

    return (
        <Pressable
            onPress={handlePress}
            onPressIn={handlePressIn}
            onPressOut={handlePressOut}
            disabled={disabled || !onPress}
            hitSlop={hitSlop ?? undefined}
            style={[styles.row, style]}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel ?? `Reclip, ${safeCount}`}
            accessibilityState={{ disabled: disabled || !onPress, selected: active }}
        >
            <Animated.View style={iconMotion}>
                {variant === 'fullscreen' ? fullscreenIcon : cardIcon}
            </Animated.View>
            {showCount ? (
                <View style={styles.countClip}>
                    <Animated.Text style={[resolvedCountStyle, countMotion]}>{label}</Animated.Text>
                </View>
            ) : null}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    countClip: {
        overflow: 'hidden',
        justifyContent: 'center',
    },
    fullscreenCount: {
        color: '#E7E9EA',
        fontSize: 13,
        fontWeight: '500',
        fontVariant: ['tabular-nums'],
    },
});
