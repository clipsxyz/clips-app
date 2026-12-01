import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Animated, {
    cancelAnimation,
    Easing,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withRepeat,
    withTiming,
} from 'react-native-reanimated';
import Icon from 'react-native-vector-icons/Ionicons';
import { ox } from '../constants/nativeOpticalScale';

type Props = {
    placeLabel?: string | null;
};

/**
 * Lightweight location/radar pulse shown while a venue or custom place feed loads.
 * Replaces the grey card skeletons for place switches so the wait feels intentional.
 */
export default function FeedLocationScanningLoader({ placeLabel }: Props) {
    const reducedMotionEnabled = useReducedMotion();
    const ring = useSharedValue(0.55);
    const pulse = useSharedValue(0.4);
    const [statusIndex, setStatusIndex] = useState(0);

    const place = String(placeLabel || '').trim() || 'this place';
    const statuses = useMemo(
        () => [
            `Scanning ${place}…`,
            'Checking local stories…',
            'Mapping nearby posts…',
        ],
        [place],
    );

    useEffect(() => {
        if (reducedMotionEnabled) {
            ring.value = 0.75;
            pulse.value = 0.7;
            return;
        }
        ring.value = withRepeat(
            withTiming(1, { duration: 1400, easing: Easing.out(Easing.quad) }),
            -1,
            false,
        );
        pulse.value = withRepeat(
            withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }),
            -1,
            true,
        );
        return () => {
            cancelAnimation(ring);
            cancelAnimation(pulse);
        };
    }, [pulse, reducedMotionEnabled, ring]);

    useEffect(() => {
        setStatusIndex(0);
        // ~1s per line so a 3s minimum place-scan run shows the full status cycle.
        const id = setInterval(() => {
            setStatusIndex((i) => (i + 1) % statuses.length);
        }, 1000);
        return () => clearInterval(id);
    }, [statuses]);

    const ringStyle = useAnimatedStyle(() => ({
        opacity: 1 - ring.value * 0.85,
        transform: [{ scale: 0.55 + ring.value * 0.7 }],
    }));
    const pinStyle = useAnimatedStyle(() => ({
        opacity: 0.55 + pulse.value * 0.45,
        transform: [{ scale: 0.92 + pulse.value * 0.1 }],
    }));

    return (
        <View style={styles.wrap} accessibilityLabel={statuses[statusIndex]}>
            <View style={styles.radar}>
                <Animated.View style={[styles.ring, ringStyle]} />
                <Animated.View style={[styles.ringInner, pinStyle]} />
                <Animated.View style={[styles.pinWrap, pinStyle]}>
                    <Icon name="location" size={ox(28)} color="#E9D5FF" />
                </Animated.View>
            </View>
            <Text style={styles.title} numberOfLines={2}>
                {statuses[statusIndex]}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
                Looking through Gazetteer nearby
            </Text>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: ox(28),
        paddingVertical: ox(24),
        gap: ox(14),
        width: '100%',
        maxWidth: ox(360),
    },
    radar: {
        width: ox(120),
        height: ox(120),
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: ox(4),
    },
    ring: {
        position: 'absolute',
        width: ox(120),
        height: ox(120),
        borderRadius: ox(60),
        borderWidth: StyleSheet.hairlineWidth * 2,
        borderColor: 'rgba(216, 180, 254, 0.55)',
        backgroundColor: 'rgba(139, 92, 246, 0.08)',
    },
    ringInner: {
        position: 'absolute',
        width: ox(72),
        height: ox(72),
        borderRadius: ox(36),
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(216, 180, 254, 0.35)',
        backgroundColor: 'rgba(139, 92, 246, 0.14)',
    },
    pinWrap: {
        width: ox(52),
        height: ox(52),
        borderRadius: ox(26),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(139, 92, 246, 0.28)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(233, 213, 255, 0.45)',
    },
    title: {
        color: '#F3E8FF',
        fontSize: ox(17),
        lineHeight: ox(22),
        fontWeight: '700',
        textAlign: 'center',
        letterSpacing: -0.2,
    },
    subtitle: {
        color: '#94A3B8',
        fontSize: ox(13),
        lineHeight: ox(18),
        fontWeight: '500',
        textAlign: 'center',
    },
});
