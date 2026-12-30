import React, { useEffect } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Reanimated, {
    Easing,
    type SharedValue,
    useAnimatedStyle,
    useSharedValue,
    withDelay,
    withSequence,
    withSpring,
    withTiming,
} from 'react-native-reanimated';
import Icon from 'react-native-vector-icons/Ionicons';
import { hapticSuccess } from '../utils/hapticsNative';
import { hasFinitePoint, safeLayoutNumber } from '../utils/safeLayoutNative';

/** Same duration as the Follow pill location-pin burst. */
export const FEED_LIKE_LOCATION_BURST_MS = 2400;
const THUMB_SIZE = 148;
const THUMB_ICON_SIZE = 118;
/** Real box so Android does not clip big pins or shockwave rings. */
const BURST_SIZE = 340;
/** Launch pins right from the rim of the big thumb. */
const PIN_ORIGIN = 58;
const RING_BASE_SIZE = 96;

const PINS = [
    { angle: -158, radius: 84, size: 25, tilt: -22, delay: 0, color: '#FFFFFF' },
    { angle: -118, radius: 96, size: 28, tilt: -10, delay: 35, color: '#FFD400' },
    { angle: -72, radius: 90, size: 24, tilt: 12, delay: 15, color: '#FF4D9A' },
    { angle: -28, radius: 88, size: 27, tilt: 20, delay: 50, color: '#FFFFFF' },
    { angle: 16, radius: 82, size: 23, tilt: 24, delay: 25, color: '#22C55E' },
    { angle: 62, radius: 76, size: 22, tilt: 14, delay: 65, color: '#FFD400' },
    { angle: 118, radius: 80, size: 25, tilt: -16, delay: 40, color: '#FF4D9A' },
    { angle: 162, radius: 92, size: 29, tilt: -12, delay: 20, color: '#FFFFFF' },
] as const;

const SPARKS = [
    { angle: -135, radius: 112, size: 8, color: '#FFD400', delay: 0 },
    { angle: -85, radius: 118, size: 7, color: '#FFFFFF', delay: 20 },
    { angle: -42, radius: 108, size: 9, color: '#FF4D9A', delay: 10 },
    { angle: 8, radius: 114, size: 8, color: '#22C55E', delay: 30 },
    { angle: 138, radius: 110, size: 7, color: '#FFD400', delay: 15 },
    { angle: 178, radius: 116, size: 9, color: '#FFFFFF', delay: 25 },
] as const;

function ShockwaveRing({
    progress,
    color,
    borderWidth,
    maxScale,
}: {
    progress: SharedValue<number>;
    color: string;
    borderWidth: number;
    maxScale: number;
}) {
    const style = useAnimatedStyle(() => {
        const t = progress.value;
        return {
            opacity: t <= 0 ? 0 : (1 - t) * 0.9,
            transform: [{ scale: 0.38 + t * (maxScale - 0.38) }],
        };
    });

    return (
        <Reanimated.View
            pointerEvents="none"
            style={[
                styles.ring,
                { borderColor: color, borderWidth },
                style,
            ]}
        />
    );
}

function SparkDot({
    progress,
    angle,
    radius,
    size,
    color,
}: {
    progress: SharedValue<number>;
    angle: number;
    radius: number;
    size: number;
    color: string;
}) {
    const style = useAnimatedStyle(() => {
        const t = progress.value;
        const rad = (angle * Math.PI) / 180;
        const dist = 42 + radius * t;
        const opacity = t <= 0 ? 0 : t < 0.12 ? t / 0.12 : Math.max(0, 1 - (t - 0.35) / 0.65);
        const scale = t < 0.25 ? 0.4 + (t / 0.25) * 0.9 : Math.max(0.2, 1.3 - (t - 0.25) * 1.1);
        return {
            opacity,
            transform: [
                { translateX: Math.cos(rad) * dist },
                { translateY: Math.sin(rad) * dist },
                { scale },
            ],
        };
    });

    return (
        <Reanimated.View
            pointerEvents="none"
            style={[
                styles.spark,
                {
                    width: size,
                    height: size,
                    borderRadius: size / 2,
                    marginLeft: -size / 2,
                    marginTop: -size / 2,
                    backgroundColor: color,
                },
                style,
            ]}
        />
    );
}

function LikePinBurst({
    progress,
    angle,
    radius,
    size,
    tilt,
    delayMs,
    color,
}: {
    progress: SharedValue<number>;
    angle: number;
    radius: number;
    size: number;
    tilt: number;
    delayMs: number;
    color: string;
}) {
    const delayFrac = delayMs / FEED_LIKE_LOCATION_BURST_MS;
    const style = useAnimatedStyle(() => {
        const raw = progress.value;
        if (raw <= delayFrac) {
            return {
                opacity: 0,
                transform: [
                    { translateX: 0 },
                    { translateY: 0 },
                    { rotate: '0deg' },
                    { scale: 0.2 },
                ],
            };
        }
        const t = Math.min(1, (raw - delayFrac) / Math.max(0.01, 1 - delayFrac));
        // Decelerate smoothly out from the thumb like an arcade confetti pop
        const eased = 1 - Math.pow(1 - t, 2.4);
        const rad = (angle * Math.PI) / 180;
        const arc = Math.sin(Math.PI * eased) * 18;
        const dist = PIN_ORIGIN + radius * eased;
        const opacity = t < 0.08 ? t / 0.08 : t < 0.76 ? 1 : Math.max(0, 1 - (t - 0.76) / 0.24);
        const scale =
            t < 0.16
                ? 0.25 + (t / 0.16) * 0.98
                : t < 0.32
                  ? 1.23 - ((t - 0.16) / 0.16) * 0.2
                  : 1.03 - (t - 0.32) * 0.22;
        return {
            opacity,
            transform: [
                { translateX: Math.cos(rad) * dist },
                { translateY: Math.sin(rad) * dist - arc },
                { rotate: `${tilt * eased}deg` },
                { scale },
            ],
        };
    });

    return (
        <Reanimated.View
            pointerEvents="none"
            style={[
                styles.pin,
                { width: size + 4, height: size + 4, marginLeft: -(size + 4) / 2, marginTop: -(size + 4) / 2 },
                style,
            ]}
        >
            <Icon
                name="location"
                size={size}
                color={color}
                style={Platform.OS === 'android' ? styles.pinShadowAndroid : styles.pinShadowIos}
            />
        </Reanimated.View>
    );
}

type Props = {
    x: number;
    y: number;
    onDone?: () => void;
};

/** Gamified double-tap like: elastic big thumbs-up + radar rings + sparks + big location pins. */
export default function FeedDoubleTapLikeBurst({ x, y, onDone }: Props) {
    const thumbScale = useSharedValue(0.25);
    const thumbOpacity = useSharedValue(0);
    const thumbRotate = useSharedValue(-16);
    const thumbLift = useSharedValue(0);
    const ring1 = useSharedValue(0);
    const ring2 = useSharedValue(0);
    const sparkProgress = useSharedValue(0);
    const pinProgress = useSharedValue(0);

    const left = safeLayoutNumber(x, 0);
    const top = safeLayoutNumber(y, 0);
    const canPlace = hasFinitePoint(left, top);

    useEffect(() => {
        if (!canPlace) {
            onDone?.();
            return;
        }
        hapticSuccess();

        thumbOpacity.value = 0;
        thumbScale.value = 0.25;
        thumbRotate.value = -16;
        thumbLift.value = 0;
        ring1.value = 0;
        ring2.value = 0;
        sparkProgress.value = 0;
        pinProgress.value = 0;

        // UI-thread elastic pop + tilt kick + crisp hold + celebratory exit
        thumbOpacity.value = withSequence(
            withTiming(1, { duration: 55, easing: Easing.out(Easing.quad) }),
            withDelay(460, withTiming(0, { duration: 220, easing: Easing.in(Easing.quad) })),
        );
        thumbScale.value = withSequence(
            withSpring(1.24, { damping: 9, stiffness: 320, mass: 0.7 }),
            withSpring(1.04, { damping: 14, stiffness: 240 }),
            withDelay(240, withTiming(0.88, { duration: 220, easing: Easing.in(Easing.quad) })),
        );
        thumbRotate.value = withSequence(
            withTiming(8, { duration: 130, easing: Easing.out(Easing.back(1.8)) }),
            withSpring(0, { damping: 12, stiffness: 260 }),
        );
        thumbLift.value = withDelay(
            440,
            withTiming(-20, { duration: 260, easing: Easing.in(Easing.quad) }),
        );

        ring1.value = withTiming(1, { duration: 520, easing: Easing.out(Easing.cubic) });
        ring2.value = withDelay(
            90,
            withTiming(1, { duration: 640, easing: Easing.out(Easing.cubic) }),
        );
        sparkProgress.value = withTiming(1, { duration: 620, easing: Easing.out(Easing.quad) });
        pinProgress.value = withTiming(1, {
            duration: FEED_LIKE_LOCATION_BURST_MS,
            easing: Easing.linear,
        });

        const doneTimer = setTimeout(() => {
            onDone?.();
        }, FEED_LIKE_LOCATION_BURST_MS);
        return () => clearTimeout(doneTimer);
    }, [
        canPlace,
        onDone,
        pinProgress,
        ring1,
        ring2,
        sparkProgress,
        thumbLift,
        thumbOpacity,
        thumbRotate,
        thumbScale,
    ]);

    const thumbAnimatedStyle = useAnimatedStyle(() => ({
        opacity: thumbOpacity.value,
        transform: [
            { translateY: thumbLift.value },
            { scale: thumbScale.value },
            { rotate: `${thumbRotate.value}deg` },
        ],
    }));

    if (!canPlace) return null;

    return (
        <View
            style={[styles.root, { left: left - BURST_SIZE / 2, top: top - BURST_SIZE / 2 }]}
            pointerEvents="none"
            collapsable={false}
        >
            <ShockwaveRing progress={ring1} color="#FFFFFF" borderWidth={3} maxScale={1.85} />
            <ShockwaveRing progress={ring2} color="#FFD400" borderWidth={2} maxScale={2.15} />
            {SPARKS.map((spark, index) => (
                <SparkDot
                    key={`spark-${index}`}
                    progress={sparkProgress}
                    angle={spark.angle}
                    radius={spark.radius}
                    size={spark.size}
                    color={spark.color}
                />
            ))}
            {PINS.map((pin, index) => (
                <LikePinBurst
                    key={`pin-${index}`}
                    progress={pinProgress}
                    angle={pin.angle}
                    radius={pin.radius}
                    size={pin.size}
                    tilt={pin.tilt}
                    delayMs={pin.delay}
                    color={pin.color}
                />
            ))}
            <Reanimated.View
                style={[styles.thumbWrap, thumbAnimatedStyle]}
                pointerEvents="none"
            >
                <Icon
                    name="thumbs-up"
                    size={THUMB_ICON_SIZE}
                    color="#FFFFFF"
                    style={Platform.OS === 'android' ? styles.thumbAndroid : styles.thumbIos}
                />
            </Reanimated.View>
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
    ring: {
        position: 'absolute',
        width: RING_BASE_SIZE,
        height: RING_BASE_SIZE,
        borderRadius: RING_BASE_SIZE / 2,
        left: (BURST_SIZE - RING_BASE_SIZE) / 2,
        top: (BURST_SIZE - RING_BASE_SIZE) / 2,
        zIndex: 20,
    },
    spark: {
        position: 'absolute',
        left: '50%',
        top: '50%',
        zIndex: 25,
    },
    pin: {
        position: 'absolute',
        left: '50%',
        top: '50%',
        zIndex: 35,
        alignItems: 'center',
        justifyContent: 'center',
    },
    pinShadowAndroid: {
        textShadowColor: 'rgba(0,0,0,0.65)',
        textShadowOffset: { width: 0, height: 2 },
        textShadowRadius: 6,
    },
    pinShadowIos: {
        shadowColor: '#000000',
        shadowOpacity: 0.45,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 2 },
    },
    thumbWrap: {
        position: 'absolute',
        width: THUMB_SIZE,
        height: THUMB_SIZE,
        left: (BURST_SIZE - THUMB_SIZE) / 2,
        top: (BURST_SIZE - THUMB_SIZE) / 2,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 45,
    },
    thumbAndroid: {
        textShadowColor: 'rgba(0,0,0,0.6)',
        textShadowOffset: { width: 0, height: 4 },
        textShadowRadius: 14,
    },
    thumbIos: {
        shadowColor: '#000000',
        shadowOpacity: 0.45,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
    },
});
