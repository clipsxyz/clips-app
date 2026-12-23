import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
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
/** Fits Following so the pill width stays stable and the handle never jumps. */
const PILL_MIN_WIDTH = 96;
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
                <TouchableOpacity
                    style={[styles.pill, following && styles.pillFollowing]}
                    onPress={handlePress}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    accessibilityState={{ selected: isFollowing, disabled: busy }}
                    activeOpacity={0.88}
                >
                    <Animated.View pointerEvents="none" style={[styles.pulse, pulseStyle]} />
                    <Text style={[styles.label, following && styles.labelFollowing]}>{label}</Text>
                </TouchableOpacity>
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
        minHeight: 32,
        paddingHorizontal: 10,
        borderRadius: 8,
        backgroundColor: 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.5)',
        overflow: 'hidden',
    },
    pillFollowing: {
        backgroundColor: 'rgba(17,24,39,0.88)',
        borderColor: 'rgba(255,255,255,0.22)',
    },
    pulse: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(255,255,255,0.35)',
    },
    label: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '600',
    },
    labelFollowing: {
        color: 'rgba(255,255,255,0.86)',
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
