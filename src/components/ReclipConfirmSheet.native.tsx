import React, { useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import Animated, {
    Easing,
    runOnJS,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withTiming,
} from 'react-native-reanimated';
import FeedRepeatIcon from './FeedRepeatIcon.native';

const SPIN_MS = 420;
const DISCOVER_CANVAS_COLORS = ['#000000', '#060609', '#140D2E', '#1E1344'] as const;
const DISCOVER_CANVAS_LOCATIONS = [0, 0.65, 0.84, 1] as const;

type Props = {
    visible: boolean;
    onCancel: () => void;
    onConfirm: () => void | Promise<void>;
};

/**
 * Confirm before reclipping to followers. OK plays the 180° arrow turn in the
 * sheet, then the parent applies the reclip and the sheet closes.
 */
export default function ReclipConfirmSheet({ visible, onCancel, onConfirm }: Props) {
    const insets = useSafeAreaInsets();
    const reducedMotion = useReducedMotion();
    const [animating, setAnimating] = useState(false);
    const [showTick, setShowTick] = useState(false);
    const busyRef = useRef(false);
    const rotate = useSharedValue(0);
    const scale = useSharedValue(1);

    useEffect(() => {
        if (!visible) {
            busyRef.current = false;
            setAnimating(false);
            setShowTick(false);
            rotate.value = 0;
            scale.value = 1;
        }
    }, [rotate, scale, visible]);

    const iconMotion = useAnimatedStyle(() => ({
        transform: [{ rotate: `${rotate.value}deg` }, { scale: scale.value }],
    }));

    const finishConfirm = () => {
        void Promise.resolve(onConfirm()).finally(() => {
            busyRef.current = false;
        });
    };

    const handleOk = () => {
        if (busyRef.current) return;
        busyRef.current = true;
        if (reducedMotion) {
            finishConfirm();
            return;
        }
        setAnimating(true);
        setShowTick(false);
        rotate.value = 0;
        scale.value = 1;
        scale.value = withTiming(1.12, { duration: 120, easing: Easing.out(Easing.quad) });
        rotate.value = withTiming(
            180,
            { duration: SPIN_MS, easing: Easing.out(Easing.cubic) },
            (finished) => {
                if (finished) {
                    rotate.value = 0;
                    runOnJS(setShowTick)(true);
                    runOnJS(finishConfirm)();
                }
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
                                <Animated.View style={iconMotion}>
                                    <FeedRepeatIcon
                                        size={36}
                                        color="#FFFFFF"
                                        strokeWidth={1.9}
                                        checked={showTick}
                                    />
                                </Animated.View>
                                <Text style={styles.spinLabel}>Reclipped</Text>
                            </View>
                        ) : (
                            <>
                                <Text style={styles.title}>Reclip this to followers?</Text>
                                <Text style={styles.message}>
                                    This post will be shared to your followers in their Following feed.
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
    spinRing: {
        width: 72,
        height: 72,
        borderRadius: 36,
        padding: 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
    spinInner: {
        width: 68,
        height: 68,
        borderRadius: 34,
        backgroundColor: '#0B0C0E',
        alignItems: 'center',
        justifyContent: 'center',
    },
    spinLabel: {
        marginTop: 14,
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '700',
    },
});
