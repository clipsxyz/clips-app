import React, { useEffect, useRef, useState } from 'react';
import {
    Animated,
    Easing,
    Image,
    Pressable,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {
    subscribeUploadOverlay,
    type UploadOverlayState,
} from '../utils/uploadOverlayNative';
import { cancelActiveVideoCompression } from '../utils/compressVideoForUploadNative';
import { cancelActiveFfmpeg } from '../utils/ffmpegNative';

const BAR_HEIGHT = 44;

function statusLabel(state: UploadOverlayState): string {
    if (state.status === 'error') return state.title || 'Post failed';
    if (state.status === 'success') return state.message || state.title || 'Posted';
    const blob = `${state.title} ${state.message}`;
    if (/optimiz/i.test(blob)) return 'Optimizing video…';
    return 'Uploading…';
}

/**
 * Slim in-flow bar under the feed header. It lives in the list header so
 * Discover, location, and Passport stay above it and keep receiving taps.
 */
export default function UploadProgressToast() {
    const [state, setState] = useState<UploadOverlayState | null>(null);
    const [displayPct, setDisplayPct] = useState(0);
    const height = useRef(new Animated.Value(0)).current;
    const fractionAnim = useRef(new Animated.Value(0)).current;
    const indeterminate = useRef(new Animated.Value(0)).current;
    const shownPct = useRef(0);

    useEffect(() => subscribeUploadOverlay(setState), []);

    useEffect(() => {
        const sub = fractionAnim.addListener(({ value }) => {
            const next = Math.round(Math.max(0, Math.min(1, value)) * 100);
            if (next === shownPct.current) return;
            shownPct.current = next;
            setDisplayPct(next);
        });
        return () => fractionAnim.removeListener(sub);
    }, [fractionAnim]);

    useEffect(() => {
        if (!state || state.status !== 'uploading' || typeof state.fraction !== 'number') return;
        Animated.timing(fractionAnim, {
            toValue: state.fraction,
            duration: 320,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: false,
        }).start();
    }, [fractionAnim, state?.fraction, state?.id, state?.status]);

    const showDeterminate = state?.status === 'uploading' && typeof state.fraction === 'number';
    const open = state?.status === 'uploading' || state?.status === 'error';

    useEffect(() => {
        if (!state || state.status !== 'uploading') {
            fractionAnim.setValue(0);
            shownPct.current = 0;
            setDisplayPct(0);
        }
    }, [fractionAnim, state?.id, state?.status]);

    useEffect(() => {
        Animated.timing(height, {
            toValue: open ? BAR_HEIGHT : 0,
            duration: open ? 220 : 280,
            easing: open ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
            useNativeDriver: false,
        }).start();
    }, [height, open, state?.id]);

    useEffect(() => {
        if (state?.status !== 'uploading' || showDeterminate) {
            indeterminate.setValue(0);
            return undefined;
        }
        const loop = Animated.loop(
            Animated.timing(indeterminate, {
                toValue: 1,
                duration: 1100,
                easing: Easing.inOut(Easing.quad),
                useNativeDriver: true,
            }),
        );
        loop.start();
        return () => loop.stop();
    }, [indeterminate, showDeterminate, state?.status, state?.id]);

    const label = state ? statusLabel(state) : '';
    const isError = state?.status === 'error';
    const thumbSource = state?.thumbUri ? { uri: state.thumbUri } : undefined;
    const glideX = indeterminate.interpolate({
        inputRange: [0, 1],
        outputRange: [-56, 160],
    });

    return (
        <Animated.View
            pointerEvents={open ? 'auto' : 'none'}
            style={[styles.clip, { height }]}
        >
            {state ? (
                <View style={styles.bar}>
                    {thumbSource ? (
                        <Image source={thumbSource} style={styles.thumb} />
                    ) : (
                        <View
                            style={[
                                styles.thumb,
                                styles.thumbFallback,
                                { backgroundColor: state.textThumbBackground || '#141018' },
                            ]}
                        >
                            {state.textThumbLabel ? (
                                <Text style={styles.thumbLetter}>
                                    {state.textThumbLabel.slice(0, 1)}
                                </Text>
                            ) : (
                                <Icon
                                    name={isError ? 'alert-circle-outline' : 'videocam-outline'}
                                    size={14}
                                    color="#FFFFFF"
                                />
                            )}
                        </View>
                    )}

                    <View style={styles.copy}>
                        <View style={styles.titleRow}>
                            <Text
                                style={[styles.title, isError && styles.titleError]}
                                numberOfLines={1}
                            >
                                {isError ? state.message || label : label}
                            </Text>
                            {showDeterminate ? (
                                <Text style={styles.percent}>{displayPct}%</Text>
                            ) : null}
                        </View>
                        {state.status === 'uploading' ? (
                            <View
                                style={styles.track}
                                accessibilityRole="progressbar"
                                accessibilityValue={
                                    showDeterminate
                                        ? { min: 0, max: 100, now: displayPct }
                                        : undefined
                                }
                            >
                                {showDeterminate ? (
                                    <View style={[styles.fill, { width: `${displayPct}%` }]} />
                                ) : (
                                    <Animated.View
                                        style={[styles.glide, { transform: [{ translateX: glideX }] }]}
                                    />
                                )}
                            </View>
                        ) : null}
                    </View>

                    {state.status === 'uploading' ? (
                        <Pressable
                            onPress={() => {
                                cancelActiveVideoCompression();
                                cancelActiveFfmpeg();
                            }}
                            style={styles.cancel}
                            hitSlop={8}
                            accessibilityRole="button"
                            accessibilityLabel="Cancel upload"
                        >
                            <Text style={styles.cancelText}>Cancel</Text>
                        </Pressable>
                    ) : null}
                </View>
            ) : null}
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    clip: {
        overflow: 'hidden',
    },
    bar: {
        height: BAR_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        backgroundColor: '#1f1f1f',
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255,255,255,0.12)',
    },
    thumb: {
        width: 28,
        height: 28,
        borderRadius: 6,
        backgroundColor: '#141018',
    },
    thumbFallback: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    thumbLetter: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '700',
    },
    copy: {
        flex: 1,
        minWidth: 0,
        marginLeft: 10,
        justifyContent: 'center',
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    title: {
        flex: 1,
        color: '#F5F5F5',
        fontSize: 13,
        fontWeight: '600',
        marginRight: 8,
    },
    titleError: {
        color: '#FECACA',
    },
    percent: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '600',
        fontVariant: ['tabular-nums'],
    },
    track: {
        height: 2,
        borderRadius: 999,
        backgroundColor: 'rgba(255,255,255,0.14)',
        marginTop: 6,
        overflow: 'hidden',
    },
    fill: {
        height: '100%',
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
    },
    glide: {
        width: 56,
        height: '100%',
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
    },
    cancel: {
        marginLeft: 12,
        paddingVertical: 6,
        paddingHorizontal: 2,
    },
    cancelText: {
        color: '#F5F5F5',
        fontSize: 13,
        fontWeight: '600',
    },
});
