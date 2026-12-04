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

const SHORTS_RING = ['#A78BFA', '#7C3AED', '#DB2777'] as const;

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
    tone?: 'default' | 'shorts';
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

    const body = (
        <>
            <View style={styles.handleWrap}>
                <View style={[styles.handle, shortsTone ? styles.handleShorts : null]} />
            </View>
            <Text style={[styles.gazetteerLabel, shortsTone ? styles.gazetteerLabelShorts : null]}>
                {shortsTone ? 'Your Shorts' : 'Gazetteer says'}
            </Text>
            <Text style={styles.title}>{title}</Text>
            {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
            <ScrollView style={styles.optionsScroll} bounces={false}>
                {options.map((option, index) => {
                    const row = (
                        <TouchableOpacity
                            key={`${index}-${option.label}`}
                            style={[
                                styles.optionBtn,
                                shortsTone ? styles.optionBtnShorts : null,
                                option.icon ? styles.optionBtnWithIcon : null,
                            ]}
                            onPress={() => {
                                onWillSelect?.();
                                onDismiss();
                                setTimeout(() => option.onPress(), 80);
                            }}
                            activeOpacity={0.85}
                        >
                            {option.icon ? (
                                <View
                                    style={[
                                        styles.optionIconWrap,
                                        shortsTone ? styles.optionIconWrapShorts : null,
                                    ]}
                                >
                                    <Icon name={option.icon} size={20} color={UCL_TEXT_PRIMARY} />
                                </View>
                            ) : null}
                            <Text
                                style={[
                                    styles.optionText,
                                    option.destructive ? styles.optionTextDestructive : null,
                                    option.icon ? styles.optionTextWithIcon : null,
                                ]}
                            >
                                {option.label}
                            </Text>
                        </TouchableOpacity>
                    );
                    if (!shortsTone) return row;
                    return (
                        <LinearGradient
                            key={`${index}-${option.label}-edge`}
                            colors={[...SHORTS_RING]}
                            start={{ x: 0, y: 0.5 }}
                            end={{ x: 1, y: 0.5 }}
                            style={styles.optionEdge}
                        >
                            {row}
                        </LinearGradient>
                    );
                })}
            </ScrollView>
            <TouchableOpacity
                style={[styles.cancelBtn, shortsTone ? styles.cancelBtnShorts : null]}
                onPress={onDismiss}
            >
                <Text style={styles.cancelBtnText}>{cancelLabel}</Text>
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
                        shortsTone ? styles.sheetShorts : null,
                        {
                            marginHorizontal: sheetLayout.marginHorizontal,
                            width: sheetLayout.sheetWidth,
                            alignSelf: 'center',
                            paddingBottom: Math.max(insets.bottom, 16),
                            opacity: fade,
                            transform: [{ translateY: rise }],
                        },
                    ]}
                >
                    {shortsTone ? (
                        <LinearGradient
                            colors={[...SHORTS_RING]}
                            start={{ x: 0, y: 0.5 }}
                            end={{ x: 1, y: 0.5 }}
                            style={styles.shortsEdge}
                        >
                            <View style={styles.shortsInner}>{body}</View>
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
        backgroundColor: 'transparent',
    },
    shortsEdge: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        padding: 1.5,
    },
    shortsInner: {
        borderTopLeftRadius: 22.5,
        borderTopRightRadius: 22.5,
        overflow: 'hidden',
        backgroundColor: '#0B0711',
        paddingHorizontal: 20,
        paddingTop: 4,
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
    handleShorts: {
        backgroundColor: '#C084FC',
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
    gazetteerLabelShorts: {
        color: '#E9D5FF',
        letterSpacing: 1.2,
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
    optionEdge: {
        borderRadius: 16,
        padding: 1,
        marginBottom: 10,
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
        borderRadius: 15,
        backgroundColor: '#000000',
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
        backgroundColor: 'rgba(124, 58, 237, 0.35)',
        borderColor: 'rgba(196, 181, 253, 0.45)',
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
        borderColor: 'rgba(196, 181, 253, 0.35)',
        backgroundColor: 'rgba(124, 58, 237, 0.18)',
    },
    cancelBtnText: {
        fontSize: 15,
        fontWeight: '600',
        color: UCL_TEXT_PRIMARY,
    },
});
