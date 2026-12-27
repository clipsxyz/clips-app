import React, { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
    cancelAnimation,
    Easing,
    type SharedValue,
    useAnimatedStyle,
    useSharedValue,
    withSequence,
    withSpring,
    withTiming,
} from 'react-native-reanimated';
import Icon from 'react-native-vector-icons/Ionicons';
import { hapticLight } from '../utils/hapticsNative';

const PIN_MS = 2400;
/** Instagram Follow chip on this phone: 227×96px at 480dpi. */
const PILL_MIN_WIDTH = 76;
const PILL_HEIGHT = 32;
const PILL_RADIUS = 8;
const PILL_PAD_H = 16;
/** Measured Instagram filled Follow on a dark feed header. */
const IG_FOLLOW_FILL = '#2B3036';
const IG_FOLLOWING_FILL = '#262626';
const PINS = [
    { angle: -150, radius: 34, size: 13, tilt: -16 },
    { angle: -95, radius: 38, size: 14, tilt: -6 },
    { angle: -40, radius: 32, size: 12, tilt: 14 },
    { angle: 25, radius: 34, size: 13, tilt: 18 },
    { angle: 95, radius: 30, size: 11, tilt: -12 },
    { angle: 155, radius: 40, size: 15, tilt: 8 },
] as const;

type Props = {
    label: 'Follow' | 'Following' | 'Requested';
    isFollowing: boolean;
    busy: boolean;
    recycleKey: string;
    onPress: () => void;
    /** Portrait MP4 overlay header — Instagram video Follow button. */
    isOverlaid?: boolean;
};

function PinBurst({
    progress,
    angle,
    radius,
    size,
    tilt,
}: {
    progress: SharedValue<number>;
    angle: number;
    radius: number;
    size: number;
    tilt: number;
}) {
    const style = useAnimatedStyle(() => {
        const t = progress.value;
        const rad = (angle * Math.PI) / 180;
        const arc = Math.sin(Math.PI * t) * 8;
        return {
            opacity: t <= 0 ? 0 : t < 0.06 ? t / 0.06 : t < 0.82 ? 1 : 1 - (t - 0.82) / 0.18,
            transform: [
                { translateX: Math.cos(rad) * radius * t },
                { translateY: Math.sin(rad) * radius * t - arc },
                { rotate: `${tilt * t}deg` },
                { scale: 0.55 + t * 0.55 },
            ],
        };
    });

    return (
        <Animated.View
            pointerEvents="none"
            style={[styles.pin, { width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2 }, style]}
        >
            <Icon name="location" size={size} color="#FFFFFF" />
        </Animated.View>
    );
}

/** Newsfeed Follow pill with a Gazetteer location-pin Follow → Following burst. */
export default function FeedFollowPill({
    label,
    isFollowing,
    busy,
    recycleKey,
    onPress,
    isOverlaid = false,
}: Props) {
    const scale = useSharedValue(1);
    const pulse = useSharedValue(0);
    const burst = useSharedValue(0);
    const awaitingFollowRef = useRef(false);

    const resetMotion = () => {
        cancelAnimation(scale);
        cancelAnimation(pulse);
        cancelAnimation(burst);
        scale.value = 1;
        pulse.value = 0;
        burst.value = 0;
        awaitingFollowRef.current = false;
    };

    useEffect(() => {
        resetMotion();
        return () => {
            cancelAnimation(scale);
            cancelAnimation(pulse);
            cancelAnimation(burst);
        };
        // Recycled feed rows reuse this pill for a new author.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [recycleKey]);

    useEffect(() => {
        if (!awaitingFollowRef.current) return;
        if (isFollowing) {
            awaitingFollowRef.current = false;
            return;
        }
        if (label === 'Requested' || label === 'Follow') {
            resetMotion();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isFollowing, label]);

    const playFollowBurst = () => {
        awaitingFollowRef.current = true;
        hapticLight();
        scale.value = withSequence(
            withTiming(0.9, { duration: 55, easing: Easing.out(Easing.quad) }),
            withSpring(1.08, { damping: 9, stiffness: 340, mass: 0.55 }),
            withSpring(1, { damping: 13, stiffness: 260, mass: 0.55 }),
        );
        pulse.value = 1;
        pulse.value = withTiming(0, { duration: 250, easing: Easing.out(Easing.quad) });
        burst.value = 0;
        burst.value = withTiming(1, { duration: PIN_MS, easing: Easing.linear });
    };

    const handlePress = () => {
        if (busy) return;
        if (!isFollowing && label === 'Follow') {
            playFollowBurst();
        } else {
            resetMotion();
        }
        onPress();
    };

    const pillMotion = useAnimatedStyle(() => ({
        transform: [{ scale: scale.value }],
    }));
    const pulseStyle = useAnimatedStyle(() => ({
        opacity: pulse.value,
    }));

    const following = label === 'Following';

    return (
        <View style={styles.wrap} pointerEvents="box-none">
            {PINS.map((pin, index) => (
                <PinBurst
                    key={`${recycleKey}-${index}`}
                    progress={burst}
                    angle={pin.angle}
                    radius={pin.radius}
                    size={pin.size}
                    tilt={pin.tilt}
                />
            ))}
            <Animated.View style={pillMotion}>
                <Pressable
                    onPress={handlePress}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    accessibilityState={{ selected: isFollowing, disabled: busy }}
                    style={({ pressed }) => [{ opacity: pressed ? 0.88 : 1 }]}
                >
                    <View
                        collapsable={false}
                        style={[
                            styles.pill,
                            isOverlaid ? styles.pillOverlay : styles.pillDefault,
                            following && (isOverlaid ? styles.pillOverlayFollowing : styles.pillFollowing),
                        ]}
                    >
                        <Animated.View pointerEvents="none" style={[styles.pulse, pulseStyle]} />
                        <Text
                            style={[
                                styles.label,
                                following && (isOverlaid ? styles.labelOverlayFollowing : styles.labelFollowing),
                            ]}
                        >
                            {label}
                        </Text>
                    </View>
                </Pressable>
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        position: 'relative',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'visible',
        zIndex: 20,
        minWidth: PILL_MIN_WIDTH,
    },
    pill: {
        minWidth: PILL_MIN_WIDTH,
        height: PILL_HEIGHT,
        paddingHorizontal: PILL_PAD_H,
        borderRadius: PILL_RADIUS,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        overflow: 'hidden',
    },
    /** Instagram photo-header Follow: filled charcoal rounded rectangle. */
    pillDefault: {
        backgroundColor: IG_FOLLOW_FILL,
        borderWidth: 0,
    },
    pillFollowing: {
        backgroundColor: IG_FOLLOWING_FILL,
    },
    /** Instagram video overlay Follow: white outline, translucent fill. */
    pillOverlay: {
        backgroundColor: 'rgba(0,0,0,0.22)',
        borderWidth: 1,
        borderColor: '#FFFFFF',
    },
    pillOverlayFollowing: {
        backgroundColor: 'rgba(0,0,0,0.28)',
        borderColor: 'rgba(255,255,255,0.86)',
    },
    pulse: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(255,255,255,0.35)',
    },
    label: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '600',
        includeFontPadding: false,
    },
    labelFollowing: {
        color: 'rgba(255,255,255,0.92)',
    },
    labelOverlayFollowing: {
        color: 'rgba(255,255,255,0.9)',
    },
    pin: {
        position: 'absolute',
        left: '50%',
        top: '50%',
        zIndex: 30,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
