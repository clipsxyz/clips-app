import React, { useEffect, useRef } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import Reanimated, {
    Easing,
    type SharedValue,
    useAnimatedStyle,
    useSharedValue,
    withTiming,
} from 'react-native-reanimated';
import Icon from 'react-native-vector-icons/Ionicons';
import { hasFinitePoint, safeLayoutNumber } from '../utils/safeLayoutNative';

/** Same duration as the Follow pill location-pin burst. */
export const FEED_LIKE_LOCATION_BURST_MS = 2400;
const THUMB_SIZE = 96;
/** Real box so Android does not clip pins that fly out of a 0×0 root. */
const BURST_SIZE = 220;
/** Start at the thumb rim so the Follow-sized flight is visible beside the icon. */
const PIN_ORIGIN = 40;
const PINS = [
    { angle: -150, radius: 34, size: 13, tilt: -16 },
    { angle: -95, radius: 38, size: 14, tilt: -6 },
    { angle: -40, radius: 32, size: 12, tilt: 14 },
    { angle: 25, radius: 34, size: 13, tilt: 18 },
    { angle: 95, radius: 30, size: 11, tilt: -12 },
    { angle: 155, radius: 40, size: 15, tilt: 8 },
] as const;

function LikePinBurst({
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
        const dist = PIN_ORIGIN + radius * t;
        return {
            opacity: t <= 0 ? 0 : t < 0.06 ? t / 0.06 : t < 0.82 ? 1 : 1 - (t - 0.82) / 0.18,
            transform: [
                { translateX: Math.cos(rad) * dist },
                { translateY: Math.sin(rad) * dist - arc },
                { rotate: `${tilt * t}deg` },
                { scale: 0.55 + t * 0.55 },
            ],
        };
    });

    return (
        <Reanimated.View
            pointerEvents="none"
            style={[
                styles.pin,
                { width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2 },
                style,
            ]}
        >
            <Icon name="location" size={size} color="#FFFFFF" />
        </Reanimated.View>
    );
}

type Props = {
    x: number;
    y: number;
    onDone?: () => void;
};

/** Double-tap like: white thumb plus the Follow location-pin burst. */
export default function FeedDoubleTapLikeBurst({ x, y, onDone }: Props) {
    const thumbScale = useRef(new Animated.Value(0.3)).current;
    const thumbOpacity = useRef(new Animated.Value(0)).current;
    const pinProgress = useSharedValue(0);

    const left = safeLayoutNumber(x, 0);
    const top = safeLayoutNumber(y, 0);
    const canPlace = hasFinitePoint(left, top);

    useEffect(() => {
        if (!canPlace) {
            onDone?.();
            return;
        }
        thumbOpacity.setValue(0);
        thumbScale.setValue(0.3);
        pinProgress.value = 0;
        pinProgress.value = withTiming(1, {
            duration: FEED_LIKE_LOCATION_BURST_MS,
            easing: Easing.linear,
        });

        Animated.parallel([
            Animated.sequence([
                Animated.timing(thumbOpacity, { toValue: 1, duration: 60, useNativeDriver: true }),
                Animated.delay(280),
                Animated.timing(thumbOpacity, { toValue: 0, duration: 190, useNativeDriver: true }),
            ]),
            Animated.sequence([
                Animated.spring(thumbScale, {
                    toValue: 1,
                    speed: 12,
                    bounciness: 8,
                    useNativeDriver: true,
                }),
                Animated.delay(280),
                Animated.timing(thumbScale, { toValue: 0.95, duration: 190, useNativeDriver: true }),
            ]),
        ]).start();

        const doneTimer = setTimeout(() => {
            onDone?.();
        }, FEED_LIKE_LOCATION_BURST_MS);
        return () => clearTimeout(doneTimer);
    }, [canPlace, onDone, pinProgress, thumbOpacity, thumbScale]);

    if (!canPlace) return null;

    return (
        <View
            style={[styles.root, { left: left - BURST_SIZE / 2, top: top - BURST_SIZE / 2 }]}
            pointerEvents="none"
            collapsable={false}
        >
            {PINS.map((pin, index) => (
                <LikePinBurst
                    key={index}
                    progress={pinProgress}
                    angle={pin.angle}
                    radius={pin.radius}
                    size={pin.size}
                    tilt={pin.tilt}
                />
            ))}
            <Animated.View
                style={[
                    styles.thumbWrap,
                    { opacity: thumbOpacity, transform: [{ scale: thumbScale }] },
                ]}
                pointerEvents="none"
            >
                <Icon
                    name="thumbs-up"
                    size={64}
                    color="#FFFFFF"
                    style={Platform.OS === 'android' ? styles.thumbAndroid : undefined}
                />
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        position: 'absolute',
        zIndex: 1000,
        elevation: Platform.OS === 'android' ? 1000 : 0,
        width: BURST_SIZE,
        height: BURST_SIZE,
        overflow: 'visible',
    },
    pin: {
        position: 'absolute',
        left: '50%',
        top: '50%',
        zIndex: 30,
        alignItems: 'center',
        justifyContent: 'center',
    },
    thumbWrap: {
        position: 'absolute',
        width: THUMB_SIZE,
        height: THUMB_SIZE,
        left: (BURST_SIZE - THUMB_SIZE) / 2,
        top: (BURST_SIZE - THUMB_SIZE) / 2,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 40,
    },
    thumbAndroid: {
        textShadowColor: 'rgba(0,0,0,0.55)',
        textShadowOffset: { width: 0, height: 2 },
        textShadowRadius: 8,
    },
});
