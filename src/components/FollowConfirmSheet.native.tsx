import React, { useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import Animated, {
    Easing,
    interpolate,
    runOnJS,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withTiming,
    type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

const MORPH_MS = 1500;
const HOLD_MS = 520;
const DISCOVER_CANVAS_COLORS = ['#000000', '#060609', '#140D2E', '#1E1344'] as const;
const DISCOVER_CANVAS_LOCATIONS = [0, 0.65, 0.84, 1] as const;

type Props = {
    visible: boolean;
    handle?: string;
    onCancel: () => void;
    onConfirm: () => void | Promise<void>;
};

/**
 * Person stays put. The plus slowly dissolves while the check fades in
 * on the same spot, so Follow becomes Following without a flash.
 */
function FollowMorphIcon({ progress }: { progress: SharedValue<number> }) {
    const plusStyle = useAnimatedStyle(() => ({
        opacity: interpolate(progress.value, [0, 0.22, 0.62], [1, 1, 0]),
        transform: [
            { scale: interpolate(progress.value, [0, 0.22, 0.62], [1, 1, 0.72]) },
            { rotate: `${interpolate(progress.value, [0.22, 0.62], [0, 28])}deg` },
        ],
    }));
    const checkStyle = useAnimatedStyle(() => ({
        opacity: interpolate(progress.value, [0.38, 0.78], [0, 1]),
        transform: [{ scale: interpolate(progress.value, [0.38, 0.78], [0.78, 1]) }],
    }));

    return (
        <View style={styles.morphIcon} collapsable={false}>
            <Svg width={56} height={56} viewBox="0 0 24 24" fill="none">
                <Circle cx={9.15} cy={7.55} r={3.15} stroke="#FFFFFF" strokeWidth={1.9} />
                <Path
                    d="M3.55 19.55C3.55 16.15 5.95 14.15 9.15 14.15C12.35 14.15 14.75 16.15 14.75 19.55"
                    stroke="#FFFFFF"
                    strokeWidth={1.9}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
            </Svg>
            <View pointerEvents="none" style={styles.glyphSlot} collapsable={false}>
                <Animated.View style={[styles.glyphSlot, plusStyle]}>
                    <Svg width={56} height={56} viewBox="0 0 24 24" fill="none">
                        <Path
                            d="M18.55 10.15V16.55M15.35 13.35H21.75"
                            stroke="#FFFFFF"
                            strokeWidth={1.9}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        />
                    </Svg>
                </Animated.View>
                <Animated.View style={[styles.glyphSlot, checkStyle]}>
                    <Svg width={56} height={56} viewBox="0 0 24 24" fill="none">
                        <Path
                            d="M15.55 13.45L17.55 15.35L21.45 10.55"
                            stroke="#FFFFFF"
                            strokeWidth={1.9}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        />
                    </Svg>
                </Animated.View>
            </View>
        </View>
    );
}

function FollowMorphLabel({ progress }: { progress: SharedValue<number> }) {
    const followStyle = useAnimatedStyle(() => ({
        opacity: interpolate(progress.value, [0.42, 0.72], [1, 0]),
    }));
    const followingStyle = useAnimatedStyle(() => ({
        opacity: interpolate(progress.value, [0.5, 0.82], [0, 1]),
    }));

    return (
        <View style={styles.spinLabelWrap}>
            <Animated.Text style={[styles.spinLabel, followStyle]}>Follow</Animated.Text>
            <Animated.Text style={[styles.spinLabel, styles.spinLabelNext, followingStyle]}>
                Following
            </Animated.Text>
        </View>
    );
}

/**
 * Confirm before following from the newsfeed pill. OK plays the person-plus
 * becoming a person-check, then the parent applies the follow and the sheet closes.
 */
export default function FollowConfirmSheet({ visible, handle, onCancel, onConfirm }: Props) {
    const insets = useSafeAreaInsets();
    const reducedMotion = useReducedMotion();
    const [animating, setAnimating] = useState(false);
    const busyRef = useRef(false);
    const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const progress = useSharedValue(0);
    const displayHandle = String(handle || '')
        .replace(/^@/, '')
        .trim();

    const clearHoldTimer = () => {
        if (holdTimerRef.current) {
            clearTimeout(holdTimerRef.current);
            holdTimerRef.current = null;
        }
    };

    useEffect(() => {
        if (!visible) {
            busyRef.current = false;
            setAnimating(false);
            progress.value = 0;
            clearHoldTimer();
        }
        return () => clearHoldTimer();
    }, [progress, visible]);

    const finishConfirm = () => {
        void Promise.resolve(onConfirm()).finally(() => {
            busyRef.current = false;
        });
    };

    const holdThenConfirm = () => {
        clearHoldTimer();
        holdTimerRef.current = setTimeout(() => {
            holdTimerRef.current = null;
            finishConfirm();
        }, HOLD_MS);
    };

    const handleOk = () => {
        if (busyRef.current) return;
        busyRef.current = true;
        if (reducedMotion) {
            finishConfirm();
            return;
        }
        setAnimating(true);
        progress.value = 0;
        progress.value = withTiming(
            1,
            { duration: MORPH_MS, easing: Easing.inOut(Easing.cubic) },
            (finished) => {
                if (finished) runOnJS(holdThenConfirm)();
            },
        );
    };

    if (!visible) return null;

    return (
        <Modal
            visible
            transparent
            animationType="slide"
            onRequestClose={animating ? undefined : onCancel}
            statusBarTranslucent
        >
            <View style={styles.overlay}>
                <TouchableOpacity
                    style={styles.backdrop}
                    activeOpacity={1}
                    onPress={animating ? undefined : onCancel}
                />
                <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
                    <LinearGradient
                        colors={[...DISCOVER_CANVAS_COLORS]}
                        locations={[...DISCOVER_CANVAS_LOCATIONS]}
                        start={{ x: 0.5, y: 0 }}
                        end={{ x: 0.5, y: 1 }}
                        style={styles.sheetInner}
                    >
                        <View style={styles.handleWrap}>
                            <View style={styles.handle} />
                        </View>
                        {animating ? (
                            <View style={styles.spinStage}>
                                <FollowMorphIcon progress={progress} />
                                <FollowMorphLabel progress={progress} />
                                {displayHandle ? (
                                    <Text style={styles.spinHandle}>{displayHandle}</Text>
                                ) : null}
                            </View>
                        ) : (
                            <>
                                <Text style={styles.title}>
                                    {displayHandle ? `Follow ${displayHandle}?` : 'Follow this account?'}
                                </Text>
                                <Text style={styles.message}>
                                    Their posts will appear in your Following feed.
                                </Text>
                                <TouchableOpacity style={styles.confirmBtn} onPress={handleOk}>
                                    <Text style={styles.confirmBtnText}>OK</Text>
                                </TouchableOpacity>
                                <TouchableOpacity style={styles.cancelBtn} onPress={onCancel}>
                                    <Text style={styles.cancelBtnText}>Cancel</Text>
                                </TouchableOpacity>
                            </>
                        )}
                    </LinearGradient>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        justifyContent: 'flex-end',
    },
    backdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0,0,0,0.72)',
    },
    sheet: {
        width: '100%',
        alignSelf: 'stretch',
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
        overflow: 'hidden',
        backgroundColor: '#000000',
    },
    sheetInner: {
        paddingHorizontal: 16,
        paddingTop: 8,
        backgroundColor: 'transparent',
    },
    handleWrap: {
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 28,
        marginBottom: 10,
    },
    handle: {
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.28)',
    },
    title: {
        textAlign: 'center',
        color: '#FFFFFF',
        fontSize: 18,
        fontWeight: '700',
        paddingHorizontal: 8,
    },
    message: {
        textAlign: 'center',
        color: 'rgba(255,255,255,0.72)',
        fontSize: 14,
        lineHeight: 20,
        marginTop: 6,
        marginBottom: 18,
        paddingHorizontal: 8,
    },
    confirmBtn: {
        minHeight: 46,
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 8,
    },
    confirmBtnText: {
        fontSize: 16,
        fontWeight: '700',
        color: '#0B0B0E',
    },
    cancelBtn: {
        minHeight: 46,
        borderRadius: 999,
        backgroundColor: '#2C2C2E',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 4,
    },
    cancelBtnText: {
        fontSize: 16,
        fontWeight: '700',
        color: '#FFFFFF',
    },
    spinStage: {
        alignItems: 'center',
        paddingTop: 8,
        paddingBottom: 18,
    },
    morphIcon: {
        width: 56,
        height: 56,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
    },
    glyphSlot: {
        position: 'absolute',
        top: 0,
        left: 0,
        width: 56,
        height: 56,
        alignItems: 'center',
        justifyContent: 'center',
    },
    spinLabelWrap: {
        marginTop: 14,
        minHeight: 20,
        alignItems: 'center',
        justifyContent: 'center',
    },
    spinLabel: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '700',
    },
    spinLabelNext: {
        position: 'absolute',
    },
    spinHandle: {
        marginTop: 4,
        color: 'rgba(255,255,255,0.72)',
        fontSize: 13,
        fontWeight: '600',
    },
});
