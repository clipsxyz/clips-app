/* @refresh reset */
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Easing } from 'react-native-reanimated';
import { BottomSheetTextInput, BottomSheetView } from '@gorhom/bottom-sheet';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import Avatar from './Avatar.native';
import { getAvatarForHandle } from '../api/users';
import GazetteerBottomSheetModal, {
    type GazetteerBottomSheetModalHandle,
} from './GazetteerBottomSheetModal.native';

type Props = {
    open: boolean;
    recipientHandle: string | null;
    message: string;
    onChangeMessage: (text: string) => void;
    onClose: () => void;
    onSend: () => void;
    sending?: boolean;
};

export type FeedDmSheetHandle = {
    present: () => void;
    dismiss: () => void;
};

function displayHandle(handle: string): string {
    const trimmed = handle.trim();
    if (!trimmed) return '';
    return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

const SHEET_BACKGROUND = {
    backgroundColor: '#000000',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
} as const;

const SHEET_HANDLE = {
    width: 40,
    backgroundColor: '#555555',
} as const;

/** Reanimated easing — gorhom runs this on the UI thread, so RN Easing crashes. */
const SHEET_OPEN_MS = 320;
const SHEET_ANIMATION = {
    duration: SHEET_OPEN_MS,
    easing: Easing.out(Easing.cubic),
} as const;
const KEYBOARD_AFTER_OPEN_MS = 80;

const FeedDmSheet = forwardRef<FeedDmSheetHandle, Props>(function FeedDmSheet(
    {
        open,
        recipientHandle,
        message,
        onChangeMessage,
        onClose,
        onSend,
        sending = false,
    },
    ref,
) {
    const insets = useSafeAreaInsets();
    const inputRef = useRef<React.ComponentRef<typeof BottomSheetTextInput>>(null);
    const sheetRef = useRef<GazetteerBottomSheetModalHandle>(null);
    const handle = typeof recipientHandle === 'string' ? recipientHandle.trim() : '';
    const sheetOpen = Boolean(open && handle);
    const [sheetSettled, setSheetSettled] = useState(false);

    const dismissSheet = useCallback(() => {
        sheetRef.current?.dismiss();
    }, []);

    useImperativeHandle(
        ref,
        () => ({
            present: () => {
                sheetRef.current?.present();
            },
            dismiss: dismissSheet,
        }),
        [dismissSheet],
    );

    useEffect(() => {
        if (!sheetOpen) {
            setSheetSettled(false);
            return undefined;
        }
        if (!sheetSettled) return undefined;
        const t = setTimeout(() => inputRef.current?.focus(), KEYBOARD_AFTER_OPEN_MS);
        return () => clearTimeout(t);
    }, [sheetOpen, sheetSettled, handle]);

    const label = displayHandle(handle);
    const canSend = Boolean(message.trim()) && !sending;

    return (
        <GazetteerBottomSheetModal
            ref={sheetRef}
            visible={sheetOpen}
            onDismiss={onClose}
            enableDynamicSizing
            bottomInset={0}
            horizontalInset={0}
            presentDelayMs={0}
            backgroundStyle={SHEET_BACKGROUND}
            handleIndicatorStyle={SHEET_HANDLE}
            backdropOpacity={0.55}
            animationConfigs={SHEET_ANIMATION}
            keyboardBehavior="interactive"
            keyboardBlurBehavior="restore"
            android_keyboardInputMode="adjustPan"
            onChange={(index) => setSheetSettled(index >= 0)}
        >
            <BottomSheetView style={[styles.sheetBody, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
                <LinearGradient
                    colors={['#000000', '#060609', '#140D2E', '#1E1344']}
                    locations={[0, 0.65, 0.84, 1]}
                    start={{ x: 0.5, y: 0 }}
                    end={{ x: 0.5, y: 1 }}
                    pointerEvents="none"
                    style={StyleSheet.absoluteFill}
                />

                <View style={styles.header}>
                    <Text style={styles.title}>Message</Text>
                    <TouchableOpacity
                        onPress={dismissSheet}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityRole="button"
                        accessibilityLabel="Close message sheet"
                        style={styles.closeBtn}
                    >
                        <Icon name="close" size={18} color="#FFFFFF" />
                    </TouchableOpacity>
                </View>

                <View style={styles.sectionCard}>
                    <View style={styles.recipientRow}>
                        <Avatar
                            src={getAvatarForHandle(handle)}
                            name={handle.replace(/^@/, '').split('@')[0] || 'User'}
                            size={44}
                            hideBorder
                        />
                        <View style={styles.recipientCopy}>
                            <Text style={styles.recipientKicker}>To</Text>
                            <Text style={styles.recipientHandle} numberOfLines={1}>
                                {label || 'Message'}
                            </Text>
                        </View>
                    </View>
                    <BottomSheetTextInput
                        ref={inputRef}
                        value={message}
                        onChangeText={onChangeMessage}
                        placeholder="Write a message…"
                        placeholderTextColor="#6B7280"
                        multiline
                        textAlignVertical="top"
                        style={styles.input}
                        returnKeyType="send"
                        blurOnSubmit={false}
                        onSubmitEditing={() => {
                            if (canSend) onSend();
                        }}
                    />
                </View>

                <TouchableOpacity
                    style={[styles.sendBtn, !canSend && styles.sendBtnDisabled]}
                    onPress={onSend}
                    disabled={!canSend}
                    accessibilityRole="button"
                    accessibilityLabel="Send message"
                >
                    <Text style={styles.sendLabel}>{sending ? 'Sending…' : 'Send'}</Text>
                </TouchableOpacity>
            </BottomSheetView>
        </GazetteerBottomSheetModal>
    );
});

export default FeedDmSheet;

const styles = StyleSheet.create({
    sheetBody: {
        paddingHorizontal: 16,
        paddingTop: 4,
        overflow: 'hidden',
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        backgroundColor: '#000000',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingBottom: 12,
    },
    title: {
        color: '#FFFFFF',
        fontSize: 20,
        fontWeight: '700',
        flex: 1,
        paddingRight: 8,
    },
    closeBtn: {
        width: 32,
        height: 32,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    sectionCard: {
        borderRadius: 16,
        padding: 16,
        backgroundColor: 'rgba(255,255,255,0.04)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.06)',
    },
    recipientRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginBottom: 12,
    },
    recipientCopy: {
        flex: 1,
        minWidth: 0,
    },
    recipientKicker: {
        color: 'rgba(255,255,255,0.5)',
        fontSize: 12,
        fontWeight: '600',
        marginBottom: 2,
    },
    recipientHandle: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '700',
    },
    input: {
        width: '100%',
        minHeight: 108,
        maxHeight: 180,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.1)',
        backgroundColor: 'rgba(255,255,255,0.06)',
        paddingHorizontal: 12,
        paddingVertical: 12,
        fontSize: 15,
        lineHeight: 21,
        color: '#FFFFFF',
    },
    sendBtn: {
        marginTop: 16,
        backgroundColor: '#FFFFFF',
        borderRadius: 999,
        paddingVertical: 14,
        alignItems: 'center',
    },
    sendBtnDisabled: {
        opacity: 0.45,
    },
    sendLabel: {
        color: '#111827',
        fontSize: 15,
        fontWeight: '700',
    },
});
