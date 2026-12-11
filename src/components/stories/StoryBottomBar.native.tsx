import React from 'react';
import {
    View,
    Text,
    TextInput,
    TouchableOpacity,
    StyleSheet,
    Platform,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ox } from '../../constants/nativeOpticalScale';

const QUICK_REACTIONS = ['😍', '😂'] as const;

type Props = {
    hidden?: boolean;
    /** Distance from the screen bottom so the bar sits inside the rounded story card. */
    dockBottom?: number;
    /** Owner viewing their own story — insights + share footer (no Message composer). */
    ownerMode?: boolean;
    ownerSummary?: string;
    onOpenInsights?: () => void;
    showReplyComposer: boolean;
    replyText: string;
    replyPlaceholder?: string;
    isSending: boolean;
    hasReaction: boolean;
    activeQuickEmoji?: string | null;
    onReplyTextChange: (text: string) => void;
    onOpenReply: () => void;
    onCancelReply: () => void;
    onSendReply: () => void;
    onLike: () => void;
    onShare: () => void;
    onQuickReact: (emoji: string) => void;
    /** Owner-only: remove this Short from Stories 24. */
    onDelete?: () => void;
};

/**
 * TikTok story footer: dark Message pill, then emoji reactions, heart, and send.
 * Owner mode keeps insights in the same pill shape.
 */
export default function StoryBottomBar({
    hidden,
    dockBottom = 0,
    ownerMode = false,
    ownerSummary = 'Tap for insights',
    onOpenInsights,
    showReplyComposer,
    replyText,
    replyPlaceholder = 'Message...',
    isSending,
    hasReaction,
    activeQuickEmoji,
    onReplyTextChange,
    onOpenReply,
    onCancelReply,
    onSendReply,
    onLike,
    onShare,
    onQuickReact,
    onDelete,
}: Props) {
    const insets = useSafeAreaInsets();
    if (hidden) return null;

    return (
        <View
            style={[
                styles.host,
                {
                    bottom: dockBottom,
                    paddingBottom: dockBottom > 0 ? 0 : Math.max(insets.bottom, ox(12)),
                },
            ]}
            pointerEvents="box-none"
        >
            {ownerMode ? (
                <View style={styles.ownerRow} pointerEvents="box-none">
                    <TouchableOpacity
                        style={styles.insightsPill}
                        onPress={onOpenInsights}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel="Open story insights"
                    >
                        <Text style={styles.insightsPillText} numberOfLines={1}>
                            {ownerSummary}
                        </Text>
                    </TouchableOpacity>
                    {onDelete ? (
                        <TouchableOpacity
                            onPress={onDelete}
                            style={styles.ownerDeleteBtn}
                            activeOpacity={0.7}
                            hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                            accessibilityRole="button"
                            accessibilityLabel="Delete from Shorts"
                        >
                            <Icon name="trash-outline" size={ox(22)} color="#FCA5A5" />
                        </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity
                        onPress={onShare}
                        style={styles.ownerShareBtn}
                        activeOpacity={0.7}
                        hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                        accessibilityRole="button"
                        accessibilityLabel="Share story"
                    >
                        <Icon name="paper-plane-outline" size={ox(22)} color="#FFFFFF" />
                    </TouchableOpacity>
                </View>
            ) : showReplyComposer ? (
                <View style={styles.tray}>
                    <TextInput
                        value={replyText}
                        onChangeText={onReplyTextChange}
                        placeholder={replyPlaceholder}
                        placeholderTextColor="rgba(255,255,255,0.55)"
                        style={styles.input}
                        autoFocus
                        editable={!isSending}
                        returnKeyType="send"
                        blurOnSubmit={false}
                        onSubmitEditing={() => {
                            if (!isSending && replyText.trim()) onSendReply();
                        }}
                    />
                    <TouchableOpacity
                        onPress={onSendReply}
                        disabled={!replyText.trim() || isSending}
                        style={[
                            styles.sendBtn,
                            (!replyText.trim() || isSending) && styles.sendBtnDisabled,
                        ]}
                        activeOpacity={0.75}
                    >
                        <Icon name="send" size={ox(16)} color="#000000" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        onPress={onCancelReply}
                        style={styles.cancelBtn}
                        activeOpacity={0.75}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                        <Icon name="close" size={ox(22)} color="#FFFFFF" />
                    </TouchableOpacity>
                </View>
            ) : (
                <View style={styles.tray}>
                    <TouchableOpacity
                        style={styles.messagePill}
                        onPress={onOpenReply}
                        activeOpacity={0.75}
                    >
                        <Text style={styles.messagePillText}>Message...</Text>
                    </TouchableOpacity>

                    {QUICK_REACTIONS.map((emoji) => {
                        const selected = activeQuickEmoji === emoji;
                        return (
                            <TouchableOpacity
                                key={emoji}
                                onPress={() => onQuickReact(emoji)}
                                style={[styles.actionBtn, selected && styles.actionBtnSelected]}
                                activeOpacity={0.7}
                                hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                                accessibilityRole="button"
                                accessibilityLabel={`React ${emoji}`}
                            >
                                <Text style={styles.emoji} allowFontScaling={false}>
                                    {emoji}
                                </Text>
                            </TouchableOpacity>
                        );
                    })}

                    <TouchableOpacity
                        onPress={onLike}
                        style={styles.actionBtn}
                        activeOpacity={0.7}
                        hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                        accessibilityRole="button"
                        accessibilityLabel="Like story"
                    >
                        <Icon
                            name={hasReaction ? 'heart' : 'heart-outline'}
                            size={28}
                            color={hasReaction ? '#FF2D55' : '#FFFFFF'}
                        />
                    </TouchableOpacity>

                    <TouchableOpacity
                        onPress={onShare}
                        style={styles.actionBtn}
                        activeOpacity={0.7}
                        hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                        accessibilityRole="button"
                        accessibilityLabel="Share story"
                    >
                        <Icon name="arrow-redo-outline" size={26} color="#FFFFFF" />
                    </TouchableOpacity>
                </View>
            )}
        </View>
    );
}

const ACTION = 44;

const styles = StyleSheet.create({
    host: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 120,
        elevation: Platform.OS === 'android' ? 120 : 24,
        paddingHorizontal: 18,
        paddingTop: 8,
    },
    ownerRow: {
        flexDirection: 'row',
        alignItems: 'center',
        width: '100%',
    },
    insightsPill: {
        flex: 1,
        minHeight: 48,
        borderRadius: 24,
        backgroundColor: 'rgba(84,84,88,0.62)',
        paddingHorizontal: 16,
        justifyContent: 'center',
        zIndex: 121,
        elevation: Platform.OS === 'android' ? 121 : 0,
    },
    insightsPillText: {
        color: 'rgba(255,255,255,0.92)',
        fontSize: ox(13),
        fontWeight: '600',
        textAlign: 'center',
    },
    ownerShareBtn: {
        width: 40,
        height: 44,
        marginLeft: 4,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 121,
        elevation: Platform.OS === 'android' ? 121 : 0,
        flexShrink: 0,
    },
    ownerDeleteBtn: {
        width: ox(44),
        height: ox(44),
        marginLeft: ox(8),
        borderRadius: ox(22),
        backgroundColor: 'rgba(127,29,29,0.55)',
        borderWidth: 1,
        borderColor: 'rgba(252,165,165,0.45)',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 121,
        elevation: Platform.OS === 'android' ? 121 : 0,
        flexShrink: 0,
    },
    tray: {
        flexDirection: 'row',
        alignItems: 'center',
        width: '100%',
        minHeight: 48,
        gap: 6,
    },
    messagePill: {
        flex: 1,
        minWidth: 120,
        height: 48,
        borderRadius: 24,
        backgroundColor: 'rgba(84,84,88,0.62)',
        justifyContent: 'center',
        paddingHorizontal: 18,
        marginRight: 6,
    },
    messagePillText: {
        color: 'rgba(255,255,255,0.9)',
        fontSize: 16,
        fontWeight: '400',
    },
    actionBtn: {
        width: ACTION,
        height: ACTION,
        borderRadius: ACTION / 2,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    actionBtnSelected: {
        backgroundColor: 'rgba(255,255,255,0.16)',
    },
    emoji: {
        fontSize: 28,
        lineHeight: 34,
        textAlign: 'center',
    },
    input: {
        flex: 1,
        minWidth: 0,
        height: 48,
        borderRadius: 24,
        backgroundColor: 'rgba(84,84,88,0.62)',
        color: '#FFFFFF',
        fontSize: 15,
        paddingHorizontal: 16,
        paddingVertical: 0,
    },
    sendBtn: {
        width: ACTION,
        height: ACTION,
        borderRadius: ACTION / 2,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        marginLeft: ox(4),
    },
    sendBtnDisabled: { opacity: 0.45 },
    cancelBtn: {
        width: ox(40),
        height: ACTION,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        marginLeft: ox(2),
    },
});
