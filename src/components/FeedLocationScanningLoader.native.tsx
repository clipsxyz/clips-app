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
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Stop } from 'react-native-svg';
import { ox } from '../constants/nativeOpticalScale';

type Props = {
    placeLabel?: string | null;
};

/**
 * Lightweight location/radar pulse shown while a venue or custom place feed loads.
 * Outer ring: Shorts spectrum (violet → purple → pink). Inner circles: white.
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
            `Checking ${place} stories…`,
            `Loading ${place} feed…`,
        ],
        [place],
    );
    const subtitle =
        place === 'this place'
            ? 'Loading Gazetteer feed'
            : `Looking through ${place} on Gazetteer`;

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

    const size = ox(120);
    const mid = size / 2;
    const innerSize = ox(72);
    const pinSize = ox(52);

    return (
        <View style={styles.wrap} accessibilityLabel={statuses[statusIndex]}>
            <View style={[styles.radar, { width: size, height: size }]}>
                <Animated.View style={[styles.ringHost, ringStyle, { width: size, height: size }]}>
                    <Svg width={size} height={size}>
                        <Defs>
                            <SvgGradient id="scanOuterStroke" x1="0" y1="0" x2="1" y2="1">
                                <Stop offset="0" stopColor="#A78BFA" />
                                <Stop offset="0.5" stopColor="#7C3AED" />
                                <Stop offset="1" stopColor="#DB2777" />
                            </SvgGradient>
                        </Defs>
                        <Circle
                            cx={mid}
                            cy={mid}
                            r={mid - 2}
                            fill="none"
                            stroke="url(#scanOuterStroke)"
                            strokeWidth={2.5}
                        />
                    </Svg>
                </Animated.View>
                <Animated.View style={[styles.ringInnerHost, pinStyle, { width: innerSize, height: innerSize }]}>
                    <Svg width={innerSize} height={innerSize}>
                        <Circle
                            cx={innerSize / 2}
                            cy={innerSize / 2}
                            r={innerSize / 2 - 2}
                            fill="none"
                            stroke="#FFFFFF"
                            strokeWidth={2}
                        />
                    </Svg>
                </Animated.View>
                <Animated.View style={[styles.pinWrap, pinStyle, { width: pinSize, height: pinSize }]}>
                    <Svg width={pinSize} height={pinSize} style={StyleSheet.absoluteFill}>
                        <Circle
                            cx={pinSize / 2}
                            cy={pinSize / 2}
                            r={pinSize / 2 - 2}
                            fill="none"
                            stroke="#FFFFFF"
                            strokeWidth={2}
                        />
                    </Svg>
                    <Icon name="location" size={ox(28)} color="#FFFFFF" />
                </Animated.View>
            </View>
            <Text style={styles.title} numberOfLines={2}>
                {statuses[statusIndex]}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
                {subtitle}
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
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: ox(4),
        backgroundColor: 'transparent',
    },
    ringHost: {
        position: 'absolute',
        backgroundColor: 'transparent',
    },
    ringInnerHost: {
        position: 'absolute',
        backgroundColor: 'transparent',
    },
    pinWrap: {
        borderRadius: ox(26),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'transparent',
    },
    title: {
        color: '#FFFFFF',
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
