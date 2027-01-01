import React from 'react';
import { StyleSheet, View, type Insets, type StyleProp, type ViewStyle } from 'react-native';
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
/** Match the newsfeed Menu viewfinder height so the two pills sit on one row. */
const PILL_SIZE = 22;
const GLYPH_SIZE = 14;
const GLYPH_COLOR = 'rgba(255,255,255,0.92)';

export type FollowPillIconProps = {
    /** Followed state swaps the person-plus for a tick inside the viewfinder. */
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
                    d="M6.4 12.2L10.3 16.1L17.8 8.2"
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
 * Newsfeed follow control: same viewfinder Menu pill, with a person-plus
 * that swaps to a tick once the viewer is following.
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
                <View pointerEvents="none" style={[styles.vfCorner, styles.vfTL]} />
                <View pointerEvents="none" style={[styles.vfCorner, styles.vfTR]} />
                <View pointerEvents="none" style={[styles.vfCorner, styles.vfBL]} />
                <View pointerEvents="none" style={[styles.vfCorner, styles.vfBR]} />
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
        borderRadius: 3,
        backgroundColor: 'rgba(0,0,0,0.22)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    vfCorner: {
        position: 'absolute',
        width: 6,
        height: 6,
        borderColor: 'rgba(255,255,255,0.92)',
    },
    vfTL: {
        top: 0,
        left: 0,
        borderTopWidth: 1.8,
        borderLeftWidth: 1.8,
        borderTopLeftRadius: 3,
    },
    vfTR: {
        top: 0,
        right: 0,
        borderTopWidth: 1.8,
        borderRightWidth: 1.8,
        borderTopRightRadius: 3,
    },
    vfBL: {
        bottom: 0,
        left: 0,
        borderBottomWidth: 1.8,
        borderLeftWidth: 1.8,
        borderBottomLeftRadius: 3,
    },
    vfBR: {
        bottom: 0,
        right: 0,
        borderBottomWidth: 1.8,
        borderRightWidth: 1.8,
        borderBottomRightRadius: 3,
    },
});
