/* @refresh reset */
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { Easing } from 'react-native-reanimated';
import { BottomSheetTextInput, BottomSheetView } from '@gorhom/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Avatar from './Avatar.native';
import FeedDmSendIcon from './FeedDmSendIcon.native';
import { getAvatarForHandle } from '../api/users';
import { UCL_TEXT_PLACEHOLDER, UCL_TEXT_PRIMARY } from '../theme/gazetteerAmbientNative';
import GazetteerBottomSheetModal, {
    type GazetteerBottomSheetModalHandle,
} from './GazetteerBottomSheetModal.native';

type Props = {
    open: boolean;
    recipientHandle: string | null;
    message: string;
    onChangeMessage: (text: string) => void;
    onClose: () => void;
    onSend: (text?: string) => void;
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

const QUICK_REACTIONS = ['😂', '❤️', '😮'] as const;

/** Same card chrome as the Choose a feed sheet. */
const SHEET_CANVAS = '#000000';
const SHEET_FIELD = '#2C2C2E';

const SHEET_BACKGROUND = {
    backgroundColor: SHEET_CANVAS,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
} as const;

const SHEET_HANDLE = {
    width: 36,
    backgroundColor: 'rgba(255,255,255,0.28)',
} as const;

/** Reanimated easing — gorhom runs this on the UI thread, so RN Easing crashes. */
const SHEET_OPEN_MS = 280;
const SHEET_ANIMATION = {
    duration: SHEET_OPEN_MS,
    easing: Easing.out(Easing.cubic),
} as const;
const KEYBOARD_AFTER_OPEN_MS = 60;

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

    useEffect(() => {
        if (!sheetOpen) return undefined;
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            dismissSheet();
            return true;
        });
        return () => sub.remove();
    }, [dismissSheet, sheetOpen]);

    const label = displayHandle(handle);
    const trimmed = message.trim();
    const canSend = Boolean(trimmed) && !sending;
    const showReactions = !trimmed && !sending;

    return (
        <GazetteerBottomSheetModal
            ref={sheetRef}
            visible={sheetOpen}
            onDismiss={onClose}
            enableDynamicSizing
            bottomInset={0}
            horizontalInset={0}
            presentDelayMs={80}
            backgroundStyle={SHEET_BACKGROUND}
            handleIndicatorStyle={SHEET_HANDLE}
            backdropOpacity={0.28}
            animationConfigs={SHEET_ANIMATION}
            keyboardBehavior="interactive"
            keyboardBlurBehavior="restore"
            android_keyboardInputMode="adjustResize"
            onChange={(index) => setSheetSettled(index >= 0)}
        >
            <BottomSheetView
                style={[
                    styles.sheetBody,
                    { paddingBottom: Math.max(insets.bottom, 10) },
                ]}
            >
                <View style={styles.row}>
                    <Avatar
                        src={getAvatarForHandle(handle)}
                        name={handle.replace(/^@/, '').split('@')[0] || 'User'}
                        size={34}
                        hideBorder
                    />
                    <View style={styles.pill}>
                        <BottomSheetTextInput
                            ref={inputRef}
                            value={message}
                            onChangeText={onChangeMessage}
                            placeholder={label ? `Message ${label}...` : 'Message...'}
                            placeholderTextColor={UCL_TEXT_PLACEHOLDER}
                            multiline={false}
                            style={styles.input}
                            returnKeyType="send"
                            blurOnSubmit={false}
                            editable={!sending}
                            onSubmitEditing={() => {
                                if (canSend) onSend();
                            }}
                        />
                        {showReactions ? (
                            <View style={styles.reactions}>
                                {QUICK_REACTIONS.map((emoji) => (
                                    <Pressable
                                        key={emoji}
                                        onPress={() => onSend(emoji)}
                                        hitSlop={6}
                                        accessibilityRole="button"
                                        accessibilityLabel={`Send ${emoji}`}
                                        style={styles.reactionBtn}
                                    >
                                        <Text style={styles.reactionEmoji}>{emoji}</Text>
                                    </Pressable>
                                ))}
                            </View>
                        ) : null}
                    </View>
                    {trimmed || sending ? (
                        <Pressable
                            onPress={() => {
                                if (canSend) onSend();
                            }}
                            disabled={!canSend}
                            accessibilityRole="button"
                            accessibilityLabel="Send message"
                            style={[styles.sendBtn, canSend && styles.sendBtnOn]}
                        >
                            {sending ? (
                                <ActivityIndicator size="small" color="#000000" />
                            ) : (
                                <FeedDmSendIcon size={18} color="#000000" />
                            )}
                        </Pressable>
                    ) : null}
                </View>
            </BottomSheetView>
        </GazetteerBottomSheetModal>
    );
});

export default FeedDmSheet;

const styles = StyleSheet.create({
    sheetBody: {
        paddingHorizontal: 12,
        paddingTop: 2,
        backgroundColor: SHEET_CANVAS,
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        minHeight: 48,
    },
    pill: {
        flex: 1,
        minHeight: 40,
        borderRadius: 12,
        paddingLeft: 14,
        paddingRight: 8,
        backgroundColor: SHEET_FIELD,
        flexDirection: 'row',
        alignItems: 'center',
    },
    input: {
        flex: 1,
        minWidth: 0,
        paddingVertical: 8,
        fontSize: 15,
        color: UCL_TEXT_PRIMARY,
    },
    reactions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
        paddingLeft: 4,
    },
    reactionBtn: {
        width: 32,
        height: 32,
        alignItems: 'center',
        justifyContent: 'center',
    },
    reactionEmoji: {
        fontSize: 20,
    },
    sendBtn: {
        width: 34,
        height: 34,
        borderRadius: 17,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#FFFFFF',
    },
    sendBtnOn: {
        backgroundColor: '#FFFFFF',
    },
});
