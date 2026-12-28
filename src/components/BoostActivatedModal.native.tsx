import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    Animated,
    DeviceEventEmitter,
    Easing,
    Image,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    useWindowDimensions,
    View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import {
    buildBoostReceiptRows,
    computeBoostReceiptTimeline,
    type BoostActivatedReceipt,
} from '../utils/boostReceipt';

export type { BoostActivatedReceipt };
export const BOOST_ACTIVATED_EVENT = 'boostActivatedReceipt';

type BlockKey =
    | 'header'
    | 'postPreview'
    | 'goal'
    | 'audience'
    | 'duration'
    | 'fallback'
    | 'total';

// Cubic ease-out stops matching computeBoostReceiptTimeline's [0, 0.35, 0.7, 1.0] input windows.
const OPACITY_OUTPUT: [number, number, number, number] = [0, 0.725, 0.973, 1];
const OFFSET_Y_OUTPUT: [number, number, number, number] = [12, 3.3, 0.32, 0];
const SHELL_Y_OUTPUT: [number, number, number, number] = [18, 4.95, 0.48, 0];
const SHELL_SCALE_OUTPUT: [number, number, number, number] = [0.98, 0.9945, 0.9995, 1];

/** Structured dark-mode receipt confirmation shown after Stripe Checkout returns to the app. */
export default function BoostActivatedModal() {
    const insets = useSafeAreaInsets();
    const { height: windowHeight } = useWindowDimensions();
    const [visible, setVisible] = useState(false);
    const [receipt, setReceipt] = useState<BoostActivatedReceipt | null>(null);
    const [openNonce, setOpenNonce] = useState(0);

    // Single native-driver progress clock (delay: 0) drives the shell and every staggered row
    // entirely on the Android/iOS UI thread with zero JS setTimeout stalls.
    const entranceProgress = useRef(new Animated.Value(0)).current;
    const dismissProgress = useRef(new Animated.Value(0)).current;

    const closingRef = useRef(false);
    const activeAnimRef = useRef<Animated.CompositeAnimation | null>(null);
    const startedNonceRef = useRef(0);

    const { rows, total } = useMemo(() => buildBoostReceiptRows(receipt), [receipt]);
    const postTitle = receipt?.postTitle?.trim() || '';
    const postThumbnailUri = receipt?.postThumbnailUri?.trim() || '';
    const showPostPreview = Boolean(postTitle || postThumbnailUri);
    const hasBreakdown = rows.length > 0 || total != null;

    const activeBlockKeys = useMemo<BlockKey[]>(() => {
        const order: BlockKey[] = ['header'];
        if (showPostPreview) order.push('postPreview');
        if (hasBreakdown) {
            for (const row of rows) {
                order.push(row.key);
            }
            if (total) order.push('total');
        } else {
            order.push('fallback');
        }
        return order;
    }, [showPostPreview, hasBreakdown, rows, total]);

    const timeline = useMemo(
        () => computeBoostReceiptTimeline(activeBlockKeys.length),
        [activeBlockKeys.length],
    );

    const blockIndexMap = useMemo(() => {
        const map = new Map<BlockKey, number>();
        activeBlockKeys.forEach((key, idx) => map.set(key, idx));
        return map;
    }, [activeBlockKeys]);

    const backdropEnterOpacity = useMemo(
        () =>
            entranceProgress.interpolate({
                inputRange: [0, timeline.backdropEnd],
                outputRange: [0, 1],
                extrapolate: 'clamp',
            }),
        [entranceProgress, timeline.backdropEnd],
    );

    const shellTranslateY = useMemo(
        () =>
            entranceProgress.interpolate({
                inputRange: timeline.shellInputRange,
                outputRange: SHELL_Y_OUTPUT,
                extrapolate: 'clamp',
            }),
        [entranceProgress, timeline.shellInputRange],
    );

    const shellScale = useMemo(
        () =>
            entranceProgress.interpolate({
                inputRange: timeline.shellInputRange,
                outputRange: SHELL_SCALE_OUTPUT,
                extrapolate: 'clamp',
            }),
        [entranceProgress, timeline.shellInputRange],
    );

    const dismissOpacity = useMemo(
        () =>
            dismissProgress.interpolate({
                inputRange: [0, 1],
                outputRange: [1, 0],
                extrapolate: 'clamp',
            }),
        [dismissProgress],
    );

    const dismissTranslateY = useMemo(
        () =>
            dismissProgress.interpolate({
                inputRange: [0, 1],
                outputRange: [0, 16],
                extrapolate: 'clamp',
            }),
        [dismissProgress],
    );

    const cardTranslateY = useMemo(
        () => Animated.add(shellTranslateY, dismissTranslateY),
        [shellTranslateY, dismissTranslateY],
    );

    const blockStyles = useMemo(() => {
        const stylesByKey = {} as Record<
            BlockKey,
            { opacity: Animated.AnimatedInterpolation<number>; transform: Array<{ translateY: Animated.AnimatedInterpolation<number> }> }
        >;
        activeBlockKeys.forEach((key, idx) => {
            const win = timeline.blockWindows[idx];
            stylesByKey[key] = {
                opacity: entranceProgress.interpolate({
                    inputRange: win.inputRange,
                    outputRange: OPACITY_OUTPUT,
                    extrapolate: 'clamp',
                }),
                transform: [
                    {
                        translateY: entranceProgress.interpolate({
                            inputRange: win.inputRange,
                            outputRange: OFFSET_Y_OUTPUT,
                            extrapolate: 'clamp',
                        }),
                    },
                ],
            };
        });
        return stylesByKey;
    }, [activeBlockKeys, entranceProgress, timeline.blockWindows]);

    const startEntrance = useCallback(
        (nonce: number) => {
            if (nonce === 0 || closingRef.current || startedNonceRef.current === nonce) return;
            startedNonceRef.current = nonce;
            activeAnimRef.current?.stop();
            dismissProgress.setValue(0);
            entranceProgress.setValue(0);

            const anim = Animated.timing(entranceProgress, {
                toValue: 1,
                duration: timeline.totalMs,
                easing: Easing.linear,
                useNativeDriver: true,
            });
            activeAnimRef.current = anim;
            anim.start();
        },
        [dismissProgress, entranceProgress, timeline.totalMs],
    );

    useEffect(() => {
        const show = (payload?: BoostActivatedReceipt) => {
            activeAnimRef.current?.stop();
            closingRef.current = false;
            dismissProgress.setValue(0);
            entranceProgress.setValue(0);
            setReceipt(payload && typeof payload === 'object' ? payload : null);
            setVisible(true);
            setOpenNonce((n) => n + 1);
        };
        const sub = DeviceEventEmitter.addListener(BOOST_ACTIVATED_EVENT, show);
        return () => {
            sub.remove();
            activeAnimRef.current?.stop();
        };
    }, [dismissProgress, entranceProgress]);

    useEffect(() => {
        if (!visible || openNonce === 0) return;
        // Safety fallback only if onShow doesn't fire (e.g., re-emitted while already open).
        const timer = setTimeout(() => {
            startEntrance(openNonce);
        }, 200);
        return () => clearTimeout(timer);
    }, [visible, openNonce, startEntrance]);

    const handleDone = useCallback(() => {
        if (closingRef.current) return;
        closingRef.current = true;
        activeAnimRef.current?.stop();

        const anim = Animated.timing(dismissProgress, {
            toValue: 1,
            duration: 150,
            easing: Easing.in(Easing.quad),
            useNativeDriver: true,
        });
        activeAnimRef.current = anim;
        anim.start(() => {
            closingRef.current = false;
            setVisible(false);
            setReceipt(null);
        });
    }, [dismissProgress]);

    const blockStyle = (key: BlockKey) =>
        blockIndexMap.has(key) ? blockStyles[key] : undefined;

    const padTop = Math.max(insets.top + 20, 32);
    const padBottom = Math.max(insets.bottom + 24, 36);
    const cardMaxHeight = Math.max(320, windowHeight - padTop - padBottom);

    return (
        <Modal
            visible={visible}
            transparent
            animationType="none"
            statusBarTranslucent
            onShow={() => startEntrance(openNonce)}
            onRequestClose={handleDone}
        >
            <Animated.View
                style={[
                    styles.root,
                    {
                        paddingTop: padTop,
                        paddingBottom: padBottom,
                        opacity: dismissOpacity,
                    },
                ]}
            >
                <Animated.View style={[styles.backdrop, { opacity: backdropEnterOpacity }]}>
                    <Pressable
                        style={StyleSheet.absoluteFill}
                        onPress={handleDone}
                        accessibilityLabel="Dismiss boost receipt"
                    />
                </Animated.View>

                <Animated.View
                    style={[
                        styles.card,
                        {
                            maxHeight: cardMaxHeight,
                            transform: [
                                { translateY: cardTranslateY },
                                { scale: shellScale },
                            ],
                        },
                    ]}
                >
                    <Animated.View style={[styles.header, blockStyle('header')]}>
                        <View style={styles.checkBadge}>
                            <Icon name="checkmark" size={18} color="#22C55E" />
                        </View>
                        <View style={styles.headerCopy}>
                            <Text style={styles.title}>Boost Activated</Text>
                            <Text style={styles.subtitle}>
                                Payment confirmed · Your boost is live
                            </Text>
                        </View>
                    </Animated.View>

                    <ScrollView
                        style={styles.cardScroll}
                        contentContainerStyle={styles.cardScrollContent}
                        showsVerticalScrollIndicator={false}
                        bounces={false}
                    >
                        {showPostPreview ? (
                            <Animated.View
                                style={[styles.postPreview, blockStyle('postPreview')]}
                            >
                                {postThumbnailUri ? (
                                    <Image
                                        source={{ uri: postThumbnailUri }}
                                        style={styles.postThumb}
                                        resizeMode="cover"
                                    />
                                ) : (
                                    <View
                                        style={[
                                            styles.postThumb,
                                            styles.postThumbPlaceholder,
                                        ]}
                                    >
                                        <Icon
                                            name="document-text-outline"
                                            size={17}
                                            color="rgba(255,255,255,0.52)"
                                        />
                                    </View>
                                )}
                                <View style={styles.postCopy}>
                                    <Text style={styles.postKicker}>Boosted post</Text>
                                    <Text style={styles.postTitle} numberOfLines={1}>
                                        {postTitle || 'Untitled post'}
                                    </Text>
                                </View>
                            </Animated.View>
                        ) : null}

                        {hasBreakdown ? (
                            <View style={styles.receiptList}>
                                {rows.map((row, index) => (
                                    <Animated.View key={row.key} style={blockStyle(row.key)}>
                                        {index > 0 ? <View style={styles.divider} /> : null}
                                        <View style={styles.row}>
                                            <View style={[styles.rowLeft, styles.rowLeftTop]}>
                                                <Icon
                                                    name={row.icon}
                                                    size={17}
                                                    color="rgba(255,255,255,0.5)"
                                                />
                                                <Text style={styles.rowLabel}>{row.label}</Text>
                                            </View>
                                            <View style={styles.rowRight}>
                                                <Text style={styles.rowValue}>{row.value}</Text>
                                                {row.secondaryValue ? (
                                                    <Text style={styles.rowSubValue}>
                                                        {row.secondaryValue}
                                                    </Text>
                                                ) : null}
                                            </View>
                                        </View>
                                    </Animated.View>
                                ))}

                                {total ? (
                                    <Animated.View style={blockStyle('total')}>
                                        {rows.length > 0 ? (
                                            <View style={styles.totalDivider} />
                                        ) : null}
                                        <View style={styles.totalRow}>
                                            <View style={styles.rowLeft}>
                                                <Icon
                                                    name="card-outline"
                                                    size={17}
                                                    color="rgba(255,255,255,0.72)"
                                                />
                                                <Text style={styles.totalLabel}>Total paid</Text>
                                            </View>
                                            <View style={styles.rowRight}>
                                                <Text style={styles.totalAmount}>
                                                    {total.amount}
                                                    <Text style={styles.totalVia}>
                                                        {` ${total.via}`}
                                                    </Text>
                                                </Text>
                                            </View>
                                        </View>
                                    </Animated.View>
                                ) : null}
                            </View>
                        ) : (
                            <Animated.View style={blockStyle('fallback')}>
                                <Text style={styles.fallbackBody}>
                                    Your payment is complete and your boost is now running.
                                </Text>
                            </Animated.View>
                        )}
                    </ScrollView>

                    <View style={styles.footer}>
                        <TouchableOpacity
                            activeOpacity={0.85}
                            style={styles.button}
                            onPress={handleDone}
                            accessibilityRole="button"
                            accessibilityLabel="Done"
                        >
                            <Text style={styles.buttonText}>Done</Text>
                        </TouchableOpacity>
                    </View>
                </Animated.View>
            </Animated.View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 20,
    },
    backdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0,0,0,0.74)',
    },
    card: {
        width: '100%',
        maxWidth: 380,
        borderRadius: 20,
        backgroundColor: '#141416',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.14)',
        paddingHorizontal: 22,
        paddingTop: 22,
        paddingBottom: 22,
        ...Platform.select({
            ios: {
                shadowColor: '#000000',
                shadowOffset: { width: 0, height: 14 },
                shadowOpacity: 0.48,
                shadowRadius: 24,
            },
            default: {},
        }),
    },
    header: {
        flexShrink: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    cardScroll: {
        flexGrow: 0,
        flexShrink: 1,
    },
    cardScrollContent: {
        paddingBottom: 2,
    },
    checkBadge: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: 'rgba(34, 197, 94, 0.14)',
        borderWidth: 1,
        borderColor: 'rgba(34, 197, 94, 0.28)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerCopy: {
        flex: 1,
        minWidth: 0,
    },
    title: {
        color: '#FFFFFF',
        fontSize: 21,
        fontWeight: '700',
        letterSpacing: -0.3,
    },
    subtitle: {
        color: 'rgba(255,255,255,0.58)',
        fontSize: 13,
        lineHeight: 18,
        marginTop: 2,
    },
    postPreview: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginTop: 16,
        padding: 10,
        borderRadius: 12,
        backgroundColor: 'rgba(255,255,255,0.045)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.08)',
    },
    postThumb: {
        width: 38,
        height: 38,
        borderRadius: 8,
        backgroundColor: '#222226',
    },
    postThumbPlaceholder: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    postCopy: {
        flex: 1,
        minWidth: 0,
    },
    postKicker: {
        color: 'rgba(255,255,255,0.45)',
        fontSize: 11,
        fontWeight: '500',
        marginBottom: 1,
    },
    postTitle: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '600',
    },
    receiptList: {
        marginTop: 14,
    },
    divider: {
        height: 1,
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    totalDivider: {
        height: 1,
        backgroundColor: 'rgba(255,255,255,0.12)',
    },
    row: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        paddingVertical: 13,
        gap: 12,
    },
    totalRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingTop: 14,
        paddingBottom: 6,
        gap: 12,
    },
    rowLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 9,
    },
    rowLeftTop: {
        paddingTop: 1,
    },
    rowLabel: {
        color: 'rgba(255,255,255,0.58)',
        fontSize: 14,
        fontWeight: '500',
    },
    rowRight: {
        flex: 1,
        alignItems: 'flex-end',
    },
    rowValue: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '600',
        textAlign: 'right',
    },
    rowSubValue: {
        color: 'rgba(255,255,255,0.56)',
        fontSize: 12,
        fontWeight: '500',
        textAlign: 'right',
        marginTop: 2,
    },
    totalLabel: {
        color: 'rgba(255,255,255,0.88)',
        fontSize: 14,
        fontWeight: '600',
    },
    totalAmount: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '700',
        textAlign: 'right',
        fontVariant: ['tabular-nums'],
    },
    totalVia: {
        color: 'rgba(255,255,255,0.54)',
        fontSize: 13,
        fontWeight: '500',
    },
    fallbackBody: {
        color: 'rgba(255,255,255,0.68)',
        fontSize: 14,
        lineHeight: 20,
        marginTop: 14,
        marginBottom: 4,
    },
    footer: {
        flexShrink: 0,
        paddingTop: 20,
    },
    button: {
        width: '100%',
        backgroundColor: '#FFFFFF',
        borderRadius: 999,
        minHeight: 52,
        paddingHorizontal: 20,
        alignItems: 'center',
        justifyContent: 'center',
    },
    buttonText: {
        color: '#0A0A0C',
        fontSize: 16,
        fontWeight: '700',
    },
});
