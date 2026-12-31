import React, { useEffect, useMemo, useRef } from 'react';
import {
    Animated,
    Easing,
    Modal,
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    ScrollView,
    useWindowDimensions,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PassportSheetCanvas from './PassportSheetCanvas.native';
import {
    UCL_CANVAS_NAVY,
    UCL_TEXT_PRIMARY,
} from '../theme/gazetteerAmbientNative';

export type GazetteerMenuOption = {
    label: string;
    onPress: () => void;
    destructive?: boolean;
    /** Ionicons glyph (optional). */
    icon?: string;
};

type Props = {
    visible: boolean;
    title: string;
    subtitle?: string;
    options: GazetteerMenuOption[];
    cancelLabel?: string;
    /** Your Shorts chip aesthetic — spectrum edge + glass pills. */
    tone?: 'default' | 'shorts' | 'feed' | 'comment';
    /** Runs before the sheet closes when a row is chosen, so cancel is not treated as a selection. */
    onWillSelect?: () => void;
    onDismiss: () => void;
};

/** View Profile passport canvas — sea-glass / night atlas (matches GazetteerAlertSheet). */
export default function GazetteerMenuSheet({
    visible,
    title,
    subtitle,
    options,
    cancelLabel = 'Cancel',
    tone = 'default',
    onWillSelect,
    onDismiss,
}: Props) {
    const shortsTone = tone === 'shorts';
    const feedTone = tone === 'feed';
    const commentTone = tone === 'comment';
    const canvasTone = shortsTone || feedTone;
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const sheetLayout = useMemo(() => {
        const sheetWidth = Math.min(width - 32, 400);
        const marginHorizontal = Math.max(16, Math.floor((width - sheetWidth) / 2));
        return { sheetWidth, marginHorizontal };
    }, [width]);

    const fade = useRef(new Animated.Value(0)).current;
    const rise = useRef(new Animated.Value(14)).current;

    useEffect(() => {
        if (!visible) {
            fade.setValue(0);
            rise.setValue(14);
            return;
        }
        fade.setValue(0);
        rise.setValue(14);
        Animated.parallel([
            Animated.timing(fade, {
                toValue: 1,
                duration: 280,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: true,
            }),
            Animated.timing(rise, {
                toValue: 0,
                duration: 300,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: true,
            }),
        ]).start();
    }, [visible, fade, rise]);

    if (!visible) return null;

    if (commentTone) {
        return (
            <Modal visible transparent animationType="fade" onRequestClose={onDismiss} statusBarTranslucent>
                <View style={styles.overlay}>
                    <TouchableOpacity
                        style={[styles.backdrop, styles.backdropComment]}
                        activeOpacity={1}
                        onPress={onDismiss}
                    />
                    <Animated.View
                        style={[
                            styles.sheetComment,
                            {
                                paddingBottom: Math.max(insets.bottom, 12),
                                opacity: fade,
                                transform: [{ translateY: rise }],
                            },
                        ]}
                    >
                        <View style={styles.handleWrapComment}>
                            <View style={styles.handleComment} />
                        </View>
                        <Text style={styles.titleComment}>{title}</Text>
                        {subtitle ? <Text style={styles.subtitleComment}>{subtitle}</Text> : null}
                        <View style={styles.headerDividerComment} />
                        <ScrollView style={styles.optionsScrollComment} bounces={false}>
                            {options.map((option, index) => (
                                <TouchableOpacity
                                    key={`${index}-${option.label}`}
                                    style={styles.optionRowComment}
                                    onPress={() => {
                                        onWillSelect?.();
                                        onDismiss();
                                        setTimeout(() => option.onPress(), 80);
                                    }}
                                    activeOpacity={0.7}
                                    accessibilityRole="button"
                                >
                                    <Text
                                        style={[
                                            styles.optionTextComment,
                                            option.destructive ? styles.optionTextCommentDestructive : null,
                                        ]}
                                    >
                                        {option.label}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </ScrollView>
                        <View style={styles.cancelGapComment} />
                        <TouchableOpacity
                            style={styles.cancelRowComment}
                            onPress={onDismiss}
                            activeOpacity={0.7}
                            accessibilityRole="button"
                        >
                            <Text style={styles.cancelTextComment}>{cancelLabel}</Text>
                        </TouchableOpacity>
                    </Animated.View>
                </View>
            </Modal>
        );
    }

    const body = (
        <>
            <View style={[styles.handleWrap, canvasTone ? styles.handleWrapShorts : null]}>
                <View style={[styles.handle, canvasTone ? styles.handleShorts : null]} />
                {canvasTone ? (
                    <TouchableOpacity
                        style={styles.closeBtnShorts}
                        onPress={onDismiss}
                        hitSlop={10}
                        accessibilityRole="button"
                        accessibilityLabel={feedTone ? 'Close' : 'Close Your Shorts'}
                    >
                        <Icon name="chevron-down" size={22} color="#FFFFFF" />
                    </TouchableOpacity>
                ) : null}
            </View>
            {canvasTone ? null : <Text style={styles.gazetteerLabel}>Gazetteer says</Text>}
            <Text style={[styles.title, canvasTone ? styles.titleShorts : null]}>{title}</Text>
            {subtitle ? (
                <Text style={[styles.subtitle, canvasTone ? styles.subtitleShorts : null]}>{subtitle}</Text>
            ) : null}
            <ScrollView style={styles.optionsScroll} bounces={false}>
                {options.map((option, index) => (
                    <TouchableOpacity
                        key={`${index}-${option.label}`}
                        style={[
                            styles.optionBtn,
                            shortsTone ? styles.optionBtnShorts : null,
                            feedTone ? styles.optionBtnFeed : null,
                            option.icon && !feedTone ? styles.optionBtnWithIcon : null,
                        ]}
                        onPress={() => {
                            onWillSelect?.();
                            onDismiss();
                            setTimeout(() => option.onPress(), 80);
                        }}
                        activeOpacity={0.85}
                    >
                        {option.icon ? (
                            feedTone ? (
                                <Icon name={option.icon} size={22} color="#FFFFFF" />
                            ) : (
                                <View
                                    style={[
                                        styles.optionIconWrap,
                                        shortsTone ? styles.optionIconWrapShorts : null,
                                    ]}
                                >
                                    <Icon
                                        name={option.icon}
                                        size={20}
                                        color={shortsTone ? '#FFFFFF' : UCL_TEXT_PRIMARY}
                                    />
                                </View>
                            )
                        ) : null}
                        <Text
                            style={[
                                styles.optionText,
                                feedTone ? styles.optionTextFeed : null,
                                option.destructive ? styles.optionTextDestructive : null,
                                option.icon ? styles.optionTextWithIcon : null,
                            ]}
                        >
                            {option.label}
                        </Text>
                    </TouchableOpacity>
                ))}
            </ScrollView>
            <TouchableOpacity
                style={[styles.cancelBtn, canvasTone ? styles.cancelBtnShorts : null]}
                onPress={onDismiss}
            >
                <Text style={[styles.cancelBtnText, canvasTone ? styles.cancelBtnTextShorts : null]}>
                    {cancelLabel}
                </Text>
            </TouchableOpacity>
        </>
    );

    return (
        <Modal visible transparent animationType="fade" onRequestClose={onDismiss} statusBarTranslucent>
            <View style={styles.overlay}>
                <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onDismiss} />
                <Animated.View
                    style={[
                        styles.sheet,
                        canvasTone ? styles.sheetShorts : null,
                        canvasTone
                            ? {
                                  width: '100%',
                                  alignSelf: 'stretch',
                                  paddingBottom: Math.max(insets.bottom, 16),
                                  opacity: fade,
                                  transform: [{ translateY: rise }],
                              }
                            : {
                                  marginHorizontal: sheetLayout.marginHorizontal,
                                  width: sheetLayout.sheetWidth,
                                  alignSelf: 'center',
                                  paddingBottom: Math.max(insets.bottom, 16),
                                  opacity: fade,
                                  transform: [{ translateY: rise }],
                              },
                    ]}
                >
                    {canvasTone ? (
                        <LinearGradient
                            colors={['#000000', '#060609', '#140D2E', '#1E1344']}
                            locations={[0, 0.65, 0.84, 1]}
                            start={{ x: 0.5, y: 0 }}
                            end={{ x: 0.5, y: 1 }}
                            style={styles.shortsInner}
                        >
                            {body}
                        </LinearGradient>
                    ) : (
                        <PassportSheetCanvas tone="ucl" contentStyle={styles.sheetInner}>
                            {body}
                        </PassportSheetCanvas>
                    )}
                </Animated.View>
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
        maxHeight: '78%',
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        overflow: 'hidden',
        backgroundColor: UCL_CANVAS_NAVY,
        borderWidth: 1,
        borderBottomWidth: 0,
        borderColor: 'rgba(255, 255, 255, 0.12)',
    },
    sheetShorts: {
        borderWidth: 0,
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
        backgroundColor: '#000000',
    },
    shortsInner: {
        backgroundColor: 'transparent',
        paddingHorizontal: 16,
        paddingTop: 8,
    },
    sheetInner: {
        paddingHorizontal: 20,
        paddingTop: 4,
    },
    handleWrap: {
        alignItems: 'center',
        paddingBottom: 8,
    },
    handle: {
        width: 40,
        height: 4,
        borderRadius: 2,
        backgroundColor: UCL_TEXT_PRIMARY,
    },
    handleWrapShorts: {
        minHeight: 28,
        justifyContent: 'center',
        paddingBottom: 10,
    },
    handleShorts: {
        width: 36,
        backgroundColor: 'rgba(255,255,255,0.28)',
    },
    closeBtnShorts: {
        position: 'absolute',
        right: 0,
        top: 0,
        width: 32,
        height: 28,
        alignItems: 'center',
        justifyContent: 'center',
    },
    titleShorts: {
        color: '#FFFFFF',
        fontWeight: '700',
        marginBottom: 6,
    },
    subtitleShorts: {
        color: 'rgba(255,255,255,0.72)',
        marginBottom: 16,
    },
    gazetteerLabel: {
        fontSize: 12,
        fontWeight: '600',
        letterSpacing: 0.6,
        textTransform: 'uppercase',
        color: UCL_TEXT_PRIMARY,
        textAlign: 'center',
        marginBottom: 10,
    },
    title: {
        fontSize: 18,
        fontWeight: '600',
        color: UCL_TEXT_PRIMARY,
        textAlign: 'center',
        marginBottom: 6,
    },
    subtitle: {
        fontSize: 14,
        color: '#E2E8F0',
        textAlign: 'center',
        lineHeight: 20,
        marginBottom: 12,
    },
    optionsScroll: {
        maxHeight: 320,
        marginBottom: 8,
    },
    optionBtn: {
        borderRadius: 14,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
        backgroundColor: 'rgba(255,255,255,0.06)',
        paddingVertical: 15,
        paddingHorizontal: 16,
        marginBottom: 10,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
    },
    optionBtnShorts: {
        marginBottom: 0,
        borderWidth: 0,
        borderRadius: 0,
        backgroundColor: 'transparent',
        paddingVertical: 10,
        paddingHorizontal: 4,
    },
    optionBtnFeed: {
        marginBottom: 0,
        borderWidth: 0,
        borderRadius: 12,
        backgroundColor: 'transparent',
        paddingVertical: 12,
        paddingHorizontal: 8,
        minHeight: 52,
        gap: 16,
        justifyContent: 'flex-start',
    },
    optionTextFeed: {
        flex: 1,
        fontSize: 18,
        fontWeight: '600',
        color: '#FFFFFF',
        textAlign: 'left',
    },
    optionBtnWithIcon: {
        justifyContent: 'flex-start',
    },
    optionIconWrap: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: 'rgba(255, 255, 255, 0.12)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.2)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    optionIconWrapShorts: {
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: '#2C2C2E',
        borderWidth: 0,
    },
    optionText: {
        color: UCL_TEXT_PRIMARY,
        fontSize: 15,
        fontWeight: '600',
        textAlign: 'center',
    },
    optionTextWithIcon: {
        textAlign: 'left',
        flexShrink: 1,
    },
    optionTextDestructive: {
        color: '#F87171',
    },
    cancelBtn: {
        borderRadius: 999,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
        backgroundColor: 'rgba(255, 255, 255, 0.06)',
        paddingVertical: 14,
        alignItems: 'center',
        marginTop: 4,
    },
    cancelBtnShorts: {
        minHeight: 46,
        borderWidth: 0,
        backgroundColor: '#2C2C2E',
        marginTop: 8,
    },
    cancelBtnText: {
        fontSize: 15,
        fontWeight: '600',
        color: UCL_TEXT_PRIMARY,
    },
    cancelBtnTextShorts: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '700',
    },
    backdropComment: {
        backgroundColor: 'rgba(0,0,0,0.65)',
    },
    sheetComment: {
        width: '100%',
        alignSelf: 'stretch',
        maxHeight: '78%',
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
        overflow: 'hidden',
        backgroundColor: '#141416',
    },
    handleWrapComment: {
        alignItems: 'center',
        paddingTop: 10,
        paddingBottom: 8,
    },
    handleComment: {
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.22)',
    },
    titleComment: {
        fontSize: 14,
        fontWeight: '500',
        color: 'rgba(255,255,255,0.55)',
        textAlign: 'center',
        paddingHorizontal: 20,
        paddingBottom: 10,
    },
    subtitleComment: {
        fontSize: 13,
        color: 'rgba(255,255,255,0.45)',
        textAlign: 'center',
        paddingHorizontal: 20,
        paddingBottom: 8,
    },
    headerDividerComment: {
        height: StyleSheet.hairlineWidth,
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    optionsScrollComment: {
        maxHeight: 320,
    },
    optionRowComment: {
        minHeight: 52,
        paddingHorizontal: 20,
        alignItems: 'center',
        justifyContent: 'center',
    },
    optionTextComment: {
        fontSize: 16,
        fontWeight: '500',
        color: '#FFFFFF',
        textAlign: 'center',
    },
    optionTextCommentDestructive: {
        color: '#FF453A',
    },
    cancelGapComment: {
        height: 8,
        backgroundColor: '#0D0D0F',
        marginTop: 4,
    },
    cancelRowComment: {
        minHeight: 52,
        paddingHorizontal: 20,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#141416',
    },
    cancelTextComment: {
        fontSize: 16,
        fontWeight: '600',
        color: '#FFFFFF',
        textAlign: 'center',
    },
});
