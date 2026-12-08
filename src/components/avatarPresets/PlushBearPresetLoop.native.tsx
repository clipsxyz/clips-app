import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import type { AvatarPresetDef } from '../../avatars/avatarPresets';
import PlushBearPresetArt from './PlushBearPresetArt.native';

type Props = {
    preset: AvatarPresetDef;
    size: number;
    /** Muse-like idle when true; otherwise poster still. */
    animate?: boolean;
};

/**
 * Bundled plush character loop (bear/fox/cat/bunny/owl): head sway, soft bob, wink.
 * Dense lists pass animate=false (poster); passport / picker / large avatars animate.
 */
export default function PlushBearPresetLoop({ preset, size, animate = false }: Props) {
    const sway = useRef(new Animated.Value(0)).current;
    const bob = useRef(new Animated.Value(0)).current;
    const [winkLeft, setWinkLeft] = useState(false);

    useEffect(() => {
        if (!animate) {
            sway.stopAnimation();
            bob.stopAnimation();
            sway.setValue(0);
            bob.setValue(0);
            setWinkLeft(false);
            return;
        }

        const swayLoop = Animated.loop(
            Animated.sequence([
                Animated.timing(sway, {
                    toValue: 1,
                    duration: 900,
                    easing: Easing.inOut(Easing.sin),
                    useNativeDriver: true,
                }),
                Animated.timing(sway, {
                    toValue: 0,
                    duration: 700,
                    easing: Easing.inOut(Easing.sin),
                    useNativeDriver: true,
                }),
                Animated.timing(sway, {
                    toValue: -1,
                    duration: 900,
                    easing: Easing.inOut(Easing.sin),
                    useNativeDriver: true,
                }),
                Animated.timing(sway, {
                    toValue: 0,
                    duration: 700,
                    easing: Easing.inOut(Easing.sin),
                    useNativeDriver: true,
                }),
                Animated.delay(280),
            ]),
        );

        const bobLoop = Animated.loop(
            Animated.sequence([
                Animated.timing(bob, {
                    toValue: 1,
                    duration: 1400,
                    easing: Easing.inOut(Easing.sin),
                    useNativeDriver: true,
                }),
                Animated.timing(bob, {
                    toValue: 0,
                    duration: 1400,
                    easing: Easing.inOut(Easing.sin),
                    useNativeDriver: true,
                }),
            ]),
        );

        swayLoop.start();
        bobLoop.start();

        let winkOff: ReturnType<typeof setTimeout> | undefined;
        const winkOn = setInterval(() => {
            setWinkLeft(true);
            winkOff = setTimeout(() => setWinkLeft(false), 220);
        }, 3600);

        return () => {
            swayLoop.stop();
            bobLoop.stop();
            clearInterval(winkOn);
            if (winkOff) clearTimeout(winkOff);
        };
    }, [animate, bob, sway]);

    const rotate = sway.interpolate({
        inputRange: [-1, 0, 1],
        outputRange: ['-10deg', '0deg', '10deg'],
    });
    const translateX = sway.interpolate({
        inputRange: [-1, 0, 1],
        outputRange: [-Math.max(1.5, size * 0.035), 0, Math.max(1.5, size * 0.035)],
    });
    const translateY = bob.interpolate({
        inputRange: [0, 1],
        outputRange: [0, -Math.max(1.5, size * 0.028)],
    });

    return (
        <View style={[styles.clip, { width: size, height: size, borderRadius: size / 2 }]}>
            {animate ? (
                <>
                    <View style={StyleSheet.absoluteFill} pointerEvents="none">
                        <PlushBearPresetArt preset={preset} size={size} layer="backdrop" />
                    </View>
                    <Animated.View
                        style={{
                            width: size,
                            height: size,
                            transform: [{ translateX }, { translateY }, { rotate }],
                        }}
                    >
                        <PlushBearPresetArt
                            preset={preset}
                            size={size}
                            layer="head"
                            winkLeft={winkLeft}
                        />
                    </Animated.View>
                </>
            ) : (
                <PlushBearPresetArt preset={preset} size={size} layer="full" />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    clip: {
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
    },
});
