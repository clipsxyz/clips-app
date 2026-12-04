import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    AccessibilityInfo,
    Animated,
    Easing,
    StyleSheet,
    View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import { SHORTS_INDICATOR_RING_COLORS } from '../utils/storyRingNative';

type Props = {
    size?: number;
    /** When true, play badge pops/scales up and fades out into the story frame. */
    exiting?: boolean;
};

const RING_COUNT = 3;
const EXIT_MS = 180;

/** Gazetteer Shorts splash — loud Stories vibe: rings, glow, orbit, reel cards. */
export default function StoriesPopIcon({ size = 72, exiting = false }: Props) {
    const [reduceMotion, setReduceMotion] = useState(false);
    const pulse = useRef(new Animated.Value(0)).current;
    const glow = useRef(new Animated.Value(0)).current;
    const orbit = useRef(new Animated.Value(0)).current;
    const cardsIn = useRef(new Animated.Value(0)).current;
    const exitAnim = useRef(new Animated.Value(0)).current;
    const ringProgress = useMemo(
        () => Array.from({ length: RING_COUNT }, () => new Animated.Value(0)),
        [],
    );

    useEffect(() => {
        let cancelled = false;
        void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
            if (!cancelled) setReduceMotion(enabled);
        });
        const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
        return () => {
            cancelled = true;
            sub.remove();
        };
    }, []);

    useEffect(() => {
        if (reduceMotion || exiting) {
            pulse.stopAnimation();
            glow.stopAnimation();
            orbit.stopAnimation();
            ringProgress.forEach((v) => v.stopAnimation());
            return;
        }

        const pulseLoop = Animated.loop(
            Animated.sequence([
                Animated.timing(pulse, {
                    toValue: 1,
                    duration: 280,
                    easing: Easing.out(Easing.cubic),
                    useNativeDriver: true,
                }),
                Animated.timing(pulse, {
                    toValue: 0,
                    duration: 280,
                    easing: Easing.in(Easing.cubic),
                    useNativeDriver: true,
                }),
            ]),
        );
        const glowLoop = Animated.loop(
            Animated.sequence([
                Animated.timing(glow, {
                    toValue: 1,
                    duration: 480,
                    easing: Easing.inOut(Easing.sin),
                    useNativeDriver: true,
                }),
                Animated.timing(glow, {
                    toValue: 0,
                    duration: 480,
                    easing: Easing.inOut(Easing.sin),
                    useNativeDriver: true,
                }),
            ]),
        );
        const orbitLoop = Animated.loop(
            Animated.timing(orbit, {
                toValue: 1,
                duration: 1800,
                easing: Easing.linear,
                useNativeDriver: true,
            }),
        );
        const ringLoops = ringProgress.map((value, index) =>
            Animated.loop(
                Animated.sequence([
                    Animated.delay(index * 140),
                    Animated.timing(value, {
                        toValue: 1,
                        duration: 720,
                        easing: Easing.out(Easing.cubic),
                        useNativeDriver: true,
                    }),
                    Animated.timing(value, {
                        toValue: 0,
                        duration: 0,
                        useNativeDriver: true,
                    }),
                ]),
            ),
        );

        cardsIn.setValue(0);
        Animated.spring(cardsIn, {
            toValue: 1,
            friction: 5,
            tension: 140,
            useNativeDriver: true,
        }).start();

        pulseLoop.start();
        glowLoop.start();
        orbitLoop.start();
        ringLoops.forEach((loop) => loop.start());

        return () => {
            pulseLoop.stop();
            glowLoop.stop();
            orbitLoop.stop();
            ringLoops.forEach((loop) => loop.stop());
        };
    }, [cardsIn, exiting, glow, orbit, pulse, reduceMotion, ringProgress]);

    useEffect(() => {
        if (!exiting) {
            exitAnim.setValue(0);
            return;
        }
        Animated.timing(exitAnim, {
            toValue: 1,
            duration: reduceMotion ? 60 : EXIT_MS,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
        }).start();
    }, [exitAnim, exiting, reduceMotion]);

    const stage = size * 2.6;
    const orbitRadius = size * 0.82;
    const playSize = Math.round(size * 0.4);

    const badgeScale = Animated.multiply(
        pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.14] }),
        exitAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.32] }),
    );
    const rootOpacity = exitAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
    const glowOpacity = glow.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0.85] });
    const glowScale = glow.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1.22] });
    const orbitRotate = orbit.interpolate({
        inputRange: [0, 1],
        outputRange: ['0deg', '360deg'],
    });

    const cardLayouts = [
        { x: -size * 0.92, y: -size * 0.28, rotate: '-22deg', w: 0.42, h: 0.58 },
        { x: size * 0.88, y: -size * 0.22, rotate: '20deg', w: 0.4, h: 0.56 },
        { x: -size * 0.68, y: size * 0.62, rotate: '-14deg', w: 0.36, h: 0.5 },
        { x: size * 0.62, y: size * 0.58, rotate: '16deg', w: 0.36, h: 0.5 },
    ];

    return (
        <Animated.View
            style={[styles.stage, { width: stage, height: stage, opacity: rootOpacity }]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
        >
            <Animated.View
                pointerEvents="none"
                style={[
                    styles.glow,
                    {
                        width: size * 2.15,
                        height: size * 2.15,
                        borderRadius: size * 1.1,
                        opacity: reduceMotion ? 0.5 : glowOpacity,
                        transform: [{ scale: reduceMotion ? 1 : glowScale }],
                    },
                ]}
            />

            {/* Always-visible base rings so the vibe reads even before animation ticks. */}
            {[0, 1, 2].map((index) => {
                const diameter = size * (1.15 + index * 0.22);
                return (
                    <View
                        key={`base-ring-${index}`}
                        pointerEvents="none"
                        style={[
                            styles.ring,
                            {
                                width: diameter,
                                height: diameter,
                                borderRadius: diameter / 2,
                                borderWidth: 2.5,
                                borderColor: SHORTS_INDICATOR_RING_COLORS[index],
                                opacity: 0.35 - index * 0.06,
                            },
                        ]}
                    />
                );
            })}

            {ringProgress.map((value, index) => {
                const ringScale = value.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.78, 1.7 + index * 0.14],
                });
                const ringOpacity = value.interpolate({
                    inputRange: [0, 0.25, 1],
                    outputRange: [0.85, 0.45, 0],
                });
                const diameter = size * (1.12 + index * 0.1);
                return (
                    <Animated.View
                        key={`ring-${index}`}
                        pointerEvents="none"
                        style={[
                            styles.ring,
                            {
                                width: diameter,
                                height: diameter,
                                borderRadius: diameter / 2,
                                borderWidth: 3,
                                borderColor: SHORTS_INDICATOR_RING_COLORS[index],
                                opacity: reduceMotion ? 0 : ringOpacity,
                                transform: [{ scale: reduceMotion ? 1 : ringScale }],
                            },
                        ]}
                    />
                );
            })}

            {cardLayouts.map((card, index) => {
                const delayFrac = index / cardLayouts.length;
                const cardOpacity = cardsIn.interpolate({
                    inputRange: [delayFrac, Math.min(1, delayFrac + 0.3)],
                    outputRange: [0, 1],
                    extrapolate: 'clamp',
                });
                const cardScale = cardsIn.interpolate({
                    inputRange: [delayFrac, Math.min(1, delayFrac + 0.4)],
                    outputRange: [0.45, 1],
                    extrapolate: 'clamp',
                });
                const w = size * card.w;
                const h = size * card.h;
                return (
                    <Animated.View
                        key={`card-${index}`}
                        pointerEvents="none"
                        style={[
                            styles.card,
                            {
                                width: w,
                                height: h,
                                borderRadius: Math.max(8, w * 0.18),
                                opacity: reduceMotion ? 0.75 : cardOpacity,
                                transform: [
                                    { translateX: card.x },
                                    { translateY: card.y },
                                    { rotate: card.rotate },
                                    { scale: reduceMotion ? 1 : cardScale },
                                ],
                            },
                        ]}
                    >
                        <LinearGradient
                            colors={['#2E1065', '#7C3AED', '#DB2777']}
                            start={{ x: 0, y: 0 }}
                            end={{ x: 1, y: 1 }}
                            style={StyleSheet.absoluteFill}
                        />
                        <View style={styles.cardTickRow}>
                            <View style={styles.cardTick} />
                            <View style={[styles.cardTick, styles.cardTickMid]} />
                            <View style={styles.cardTick} />
                        </View>
                    </Animated.View>
                );
            })}

            {!reduceMotion ? (
                <Animated.View
                    pointerEvents="none"
                    style={[
                        styles.orbitArm,
                        {
                            width: orbitRadius * 2,
                            height: orbitRadius * 2,
                            borderRadius: orbitRadius,
                            transform: [{ rotate: orbitRotate }],
                        },
                    ]}
                >
                    <LinearGradient
                        colors={['#FFFFFF', '#F5D0FE', '#DB2777']}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={[styles.sparkle, { left: orbitRadius - 6 }]}
                    />
                </Animated.View>
            ) : null}

            <Animated.View
                style={[
                    styles.badgeWrap,
                    {
                        width: size,
                        height: size,
                        transform: [{ scale: reduceMotion ? 1 : badgeScale }],
                    },
                ]}
            >
                <LinearGradient
                    colors={['#0a0a0a', '#3d3d3d', '#f5f5f5']}
                    locations={[0, 0.48, 1]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={[styles.circle, { width: size, height: size, borderRadius: size / 2 }]}
                >
                    <Icon name="play" size={playSize} color="#FFFFFF" style={{ marginLeft: 3 }} />
                </LinearGradient>
            </Animated.View>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    stage: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    glow: {
        position: 'absolute',
        backgroundColor: 'rgba(167, 139, 250, 0.55)',
        shadowColor: '#DB2777',
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.95,
        shadowRadius: 36,
    },
    ring: {
        position: 'absolute',
        backgroundColor: 'transparent',
    },
    card: {
        position: 'absolute',
        overflow: 'hidden',
        borderWidth: 1.5,
        borderColor: 'rgba(255,255,255,0.55)',
        shadowColor: '#7C3AED',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.45,
        shadowRadius: 8,
        elevation: 6,
    },
    cardTickRow: {
        position: 'absolute',
        top: 6,
        left: 6,
        right: 6,
        flexDirection: 'row',
        gap: 3,
    },
    cardTick: {
        flex: 1,
        height: 3,
        borderRadius: 1.5,
        backgroundColor: 'rgba(255,255,255,0.55)',
    },
    cardTickMid: {
        backgroundColor: 'rgba(255,255,255,0.95)',
    },
    orbitArm: {
        position: 'absolute',
    },
    sparkle: {
        position: 'absolute',
        top: -6,
        width: 12,
        height: 12,
        borderRadius: 6,
        shadowColor: '#FFFFFF',
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 1,
        shadowRadius: 10,
    },
    badgeWrap: {
        zIndex: 4,
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.45,
        shadowRadius: 18,
        elevation: 14,
    },
    circle: {
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 3,
        borderColor: '#FFFFFF',
    },
});
