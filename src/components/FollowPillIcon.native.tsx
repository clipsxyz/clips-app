import React from 'react';
import { StyleSheet, type Insets, type StyleProp, type ViewStyle } from 'react-native';
import { Pressable as GesturePressable } from 'react-native-gesture-handler';
import Animated, {
    cancelAnimation,
    Easing,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withSpring,
    withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

const VIEWBOX = 24;
const STROKE = 1.95;
const PRESS_SCALE = 0.86;
const PRESS_MS = 70;
const SETTLE_SPRING = { damping: 16, stiffness: 280, mass: 0.6 };
const DEFAULT_HIT_SLOP: Insets = { top: 10, bottom: 10, left: 10, right: 10 };
/** Smaller than the fullscreen rail squircle (44 / radius 13). */
const PILL_SIZE = 28;
const PILL_RADIUS = 8;
const GLYPH_SIZE = 20;
const GLYPH_COLOR = '#0B0C0E';

export type FollowPillIconProps = {
    /** Followed state swaps the person-plus for a viewfinder tick. */
    following?: boolean;
    size?: number;
    color?: string;
    strokeWidth?: number;
    onPress?: () => void;
    onPressIn?: () => void;
    onPressOut?: () => void;
    disabled?: boolean;
    hitSlop?: number | Insets | null;
    style?: StyleProp<ViewStyle>;
    accessibilityLabel?: string;
    accessibilityState?: {
        busy?: boolean;
        selected?: boolean;
        disabled?: boolean;
    };
};

function FollowGlyph({
    following,
    size,
    color,
    strokeWidth,
}: {
    following: boolean;
    size: number;
    color: string;
    strokeWidth: number;
}) {
    if (following) {
        return (
            <Svg
                key="following"
                width={size}
                height={size}
                viewBox={`0 0 ${VIEWBOX} ${VIEWBOX}`}
                fill="none"
            >
                <Path
                    d="M4.1 8.7V6.15Q4.1 3.7 6.55 3.7H9.1"
                    stroke={color}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
                <Path
                    d="M14.9 3.7H17.45Q19.9 3.7 19.9 6.15V8.7"
                    stroke={color}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
                <Path
                    d="M19.9 15.3V17.85Q19.9 20.3 17.45 20.3H14.9"
                    stroke={color}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
                <Path
                    d="M9.1 20.3H6.55Q4.1 20.3 4.1 17.85V15.3"
                    stroke={color}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
                <Path
                    d="M8.15 12.15L10.85 14.85L16.05 9.2"
                    stroke={color}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
            </Svg>
        );
    }

    return (
        <Svg
            key="follow"
            width={size}
            height={size}
            viewBox={`0 0 ${VIEWBOX} ${VIEWBOX}`}
            fill="none"
        >
            <Circle
                cx={9.15}
                cy={7.55}
                r={3.15}
                stroke={color}
                strokeWidth={strokeWidth}
            />
            <Path
                d="M3.55 19.55C3.55 16.15 5.95 14.15 9.15 14.15C12.35 14.15 14.75 16.15 14.75 19.55"
                stroke={color}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            <Path
                d="M18.55 10.15V16.55M15.35 13.35H21.75"
                stroke={color}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </Svg>
    );
}

/**
 * Newsfeed follow control: white squircle with a person-plus, swapping to a
 * viewfinder tick once the viewer is following.
 */
export default function FollowPillIcon({
    following = false,
    size = GLYPH_SIZE,
    color = GLYPH_COLOR,
    strokeWidth = STROKE,
    onPress,
    onPressIn,
    onPressOut,
    disabled = false,
    hitSlop = DEFAULT_HIT_SLOP,
    style,
    accessibilityLabel,
    accessibilityState,
}: FollowPillIconProps) {
    const reducedMotion = useReducedMotion();
    const scale = useSharedValue(1);
    const motion = useAnimatedStyle(() => ({
        transform: [{ scale: scale.value }],
    }));

    const handlePressIn = () => {
        onPressIn?.();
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
        onPressOut?.();
        cancelAnimation(scale);
        if (reducedMotion) {
            scale.value = 1;
            return;
        }
        scale.value = withSpring(1, SETTLE_SPRING);
    };

    return (
        <GesturePressable
            onPress={onPress}
            onPressIn={handlePressIn}
            onPressOut={handlePressOut}
            disabled={disabled}
            hitSlop={hitSlop ?? undefined}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel ?? (following ? 'Following' : 'Follow')}
            accessibilityState={{ ...accessibilityState, disabled }}
            collapsable={false}
            style={[styles.hit, style]}
        >
            <Animated.View style={[styles.pill, motion]} pointerEvents="none">
                <FollowGlyph
                    following={following}
                    size={size}
                    color={color}
                    strokeWidth={strokeWidth}
                />
            </Animated.View>
        </GesturePressable>
    );
}

const styles = StyleSheet.create({
    hit: {
        width: PILL_SIZE,
        height: PILL_SIZE,
        alignItems: 'center',
        justifyContent: 'center',
    },
    pill: {
        width: PILL_SIZE,
        height: PILL_SIZE,
        borderRadius: PILL_RADIUS,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
    },
});
