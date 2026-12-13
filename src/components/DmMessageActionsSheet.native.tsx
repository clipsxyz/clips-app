import React, { useMemo } from 'react';
import {
    Modal,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
    useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import { ox } from '../constants/nativeOpticalScale';

export type DmMessageAction = {
    key: string;
    label: string;
    icon?: string;
    emoji?: string;
    destructive?: boolean;
    onPress: () => void;
};

type Props = {
    visible: boolean;
    timestampLabel?: string;
    quickReactions?: string[];
    /** Emoji reactions the current user already applied to this message. */
    myReactions?: string[];
    onReact?: (emoji: string) => void;
    actions: DmMessageAction[];
    onDismiss: () => void;
};

const DEFAULT_REACTIONS = ['❤️', '😂', '🔥', '👍', '😮', '😢'];

/**
 * DM press-and-hold: reaction row, then Reply / Edit / Forward / ….
 */
export default function DmMessageActionsSheet({
    visible,
    timestampLabel,
    quickReactions = DEFAULT_REACTIONS,
    myReactions = [],
    onReact,
    actions,
    onDismiss,
}: Props) {
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const sheetWidth = Math.min(width - ox(28), ox(360));
    const mine = useMemo(() => new Set(myReactions), [myReactions]);

    if (!visible) return null;

    return (
        <Modal visible transparent animationType="fade" onRequestClose={onDismiss} statusBarTranslucent>
            <View style={styles.overlay}>
                <Pressable style={styles.backdrop} onPress={onDismiss} accessibilityLabel="Dismiss" />
                <View
                    style={[
                        styles.stack,
                        { width: sheetWidth, paddingBottom: Math.max(insets.bottom, ox(16)) },
                    ]}
                    pointerEvents="box-none"
                >
                    {onReact ? (
                        <View style={styles.reactionCard}>
                            <View style={styles.emojiRow}>
                                {quickReactions.map((emoji) => {
                                    const selected = mine.has(emoji);
                                    return (
                                        <TouchableOpacity
                                            key={emoji}
                                            style={[styles.emojiBtn, selected && styles.emojiBtnOn]}
                                            onPress={() => {
                                                onDismiss();
                                                onReact(emoji);
                                            }}
                                            accessibilityLabel={
                                                selected ? `Remove ${emoji} reaction` : `React ${emoji}`
                                            }
                                        >
                                            <Text style={styles.emoji}>{emoji}</Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        </View>
                    ) : null}

                    <View style={styles.menuCard}>
                        {timestampLabel ? <Text style={styles.timestamp}>{timestampLabel}</Text> : null}
                        <ScrollView
                            style={styles.optionsScroll}
                            bounces={false}
                            showsVerticalScrollIndicator={false}
                        >
                            {actions.map((action, index) => (
                                <TouchableOpacity
                                    key={action.key}
                                    style={[
                                        styles.optionBtn,
                                        index < actions.length - 1 ? styles.optionBtnBorder : null,
                                    ]}
                                    onPress={() => {
                                        onDismiss();
                                        action.onPress();
                                    }}
                                >
                                    {action.emoji ? (
                                        <Text style={styles.optionEmoji}>{action.emoji}</Text>
                                    ) : action.icon ? (
                                        <Icon
                                            name={action.icon}
                                            size={ox(20)}
                                            color={action.destructive ? '#F87171' : '#F3F4F6'}
                                        />
                                    ) : null}
                                    <Text
                                        style={[
                                            styles.optionText,
                                            action.destructive ? styles.optionTextDanger : null,
                                        ]}
                                    >
                                        {action.label}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </ScrollView>
                    </View>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        justifyContent: 'flex-end',
        alignItems: 'center',
        backgroundColor: 'rgba(0,0,0,0.45)',
    },
    backdrop: {
        ...StyleSheet.absoluteFillObject,
    },
    stack: {
        alignSelf: 'center',
        gap: ox(10),
        paddingHorizontal: ox(8),
    },
    reactionCard: {
        borderRadius: ox(22),
        backgroundColor: 'rgba(38, 38, 38, 0.96)',
        paddingHorizontal: ox(12),
        paddingTop: ox(8),
        paddingBottom: ox(8),
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.08)',
    },
    emojiRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        gap: ox(6),
    },
    emojiBtn: {
        width: ox(42),
        height: ox(42),
        borderRadius: ox(21),
        alignItems: 'center',
        justifyContent: 'center',
    },
    emojiBtnOn: {
        backgroundColor: 'rgba(255,255,255,0.16)',
    },
    emoji: {
        fontSize: ox(24),
    },
    menuCard: {
        borderRadius: ox(18),
        backgroundColor: 'rgba(32, 32, 32, 0.96)',
        overflow: 'hidden',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.08)',
        marginBottom: ox(8),
    },
    timestamp: {
        color: 'rgba(255,255,255,0.45)',
        fontSize: ox(11),
        textAlign: 'center',
        paddingTop: ox(10),
        paddingBottom: ox(4),
    },
    optionsScroll: {
        maxHeight: ox(280),
    },
    optionBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(12),
        paddingHorizontal: ox(16),
        paddingVertical: ox(13),
    },
    optionBtnBorder: {
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255,255,255,0.08)',
    },
    optionEmoji: {
        fontSize: ox(18),
        width: ox(22),
        textAlign: 'center',
    },
    optionText: {
        color: '#F3F4F6',
        fontSize: ox(16),
        fontWeight: '500',
    },
    optionTextDanger: {
        color: '#F87171',
    },
});
