import React, { useEffect, useMemo, useState } from 'react';
import { gazetteerAlert } from '../../utils/gazetteerAlertNative';
import {
    Animated,
    KeyboardAvoidingView,
    Modal,
    Platform,
    ScrollView,
    Share,
    StyleSheet,
    Text,
    TextInput,
    ToastAndroid,
    TouchableOpacity,
    View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import Clipboard from '@react-native-clipboard/clipboard';
import { buildStoryShareUrl } from '../../utils/storyShareUrl';
import { buildStoryDmText } from '../../utils/dmStoryShare';
import { useAuth } from '../../context/Auth';
import { getFollowedUsers } from '../../api/posts';
import { appendMessage } from '../../api/messages';
import * as apiClient from '../../api/client';
import { getAvatarForHandle, resolveAvatarForUser } from '../../api/users';
import { isLaravelApiEnabled } from '../../config/runtimeEnv';
import { ox } from '../../constants/nativeOpticalScale';
import Avatar from '../Avatar.native';
import DiscoverSheetCanvas from '../DiscoverSheetCanvas.native';
import {
    UCL_CANVAS_NAVY,
    UCL_TEXT_PLACEHOLDER,
    UCL_TEXT_PRIMARY,
    UCL_TEXT_SECONDARY,
} from '../../theme/gazetteerAmbientNative';

type ShareContact = {
    handle: string;
    avatarUrl?: string;
};

type FollowingUser = {
    handle?: string;
    user_handle?: string;
};

type Props = {
    visible: boolean;
    onClose: () => void;
    userHandle: string;
    storyId: string;
};

function contactFromFollowingUser(user: FollowingUser | string): ShareContact | null {
    const handle =
        typeof user === 'string'
            ? user.trim()
            : String(user?.handle ?? user?.user_handle ?? '').trim();
    if (!handle) return null;
    return {
        handle,
        avatarUrl: resolveAvatarForUser(handle, typeof user === 'string' ? undefined : user),
    };
}

function mergeShareContacts(apiUsers: Array<FollowingUser | string>, localHandles: string[]): ShareContact[] {
    const byHandle = new Map<string, ShareContact>();
    for (const user of apiUsers) {
        const contact = contactFromFollowingUser(user);
        if (!contact) continue;
        byHandle.set(contact.handle.toLowerCase(), contact);
    }
    for (const handle of localHandles) {
        const key = handle.toLowerCase();
        if (byHandle.has(key)) continue;
        byHandle.set(key, { handle, avatarUrl: getAvatarForHandle(handle) });
    }
    return [...byHandle.values()];
}

/** Shorts share sheet, same card as the newsfeed Share sheet. */
export default function StoryShareSheet({ visible, onClose, userHandle, storyId }: Props) {
    const { user } = useAuth();
    const [searchQuery, setSearchQuery] = useState('');
    const [shareCaption, setShareCaption] = useState('');
    const [contacts, setContacts] = useState<ShareContact[]>([]);
    const [loadingContacts, setLoadingContacts] = useState(false);
    const [selectedHandles, setSelectedHandles] = useState<string[]>([]);
    const [sending, setSending] = useState(false);

    const shareUrl = buildStoryShareUrl(userHandle, storyId);
    const bareHandle = userHandle.replace(/^@/, '');
    const shareMessage = `Check out this story by @${bareHandle}\n${shareUrl}`;

    const toggleSelect = (handle: string) => {
        setSelectedHandles((prev) =>
            prev.includes(handle) ? prev.filter((item) => item !== handle) : [...prev, handle],
        );
    };

    const sendBarAnim = React.useRef(new Animated.Value(0)).current;
    const hasSelection = selectedHandles.length > 0;
    useEffect(() => {
        Animated.spring(sendBarAnim, {
            toValue: hasSelection ? 1 : 0,
            friction: 9,
            tension: 140,
            useNativeDriver: true,
        }).start();
    }, [hasSelection, sendBarAnim]);

    const sendBarStyle = {
        opacity: sendBarAnim,
        transform: [
            {
                translateY: sendBarAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [14, 0],
                }),
            },
            {
                scale: sendBarAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.98, 1],
                }),
            },
        ],
    };

    const selectedLabel = selectedHandles.map((handle) => handle.split('@')[0]).join(', ');

    useEffect(() => {
        if (!visible) {
            setSearchQuery('');
            setShareCaption('');
            setSelectedHandles([]);
            setSending(false);
            return;
        }
        if (!user?.id) {
            setContacts([]);
            return;
        }

        let cancelled = false;
        setLoadingContacts(true);
        const mine = (user.handle || '').trim().toLowerCase();
        const apply = (next: ShareContact[]) => {
            if (cancelled) return;
            setContacts(next.filter((contact) => contact.handle.trim().toLowerCase() !== mine));
        };
        const fromLocal = () => {
            getFollowedUsers(String(user.id))
                .then((handles) => apply(mergeShareContacts([], handles)))
                .catch(() => apply([]))
                .finally(() => {
                    if (!cancelled) setLoadingContacts(false);
                });
        };
        if (isLaravelApiEnabled() && user.handle) {
            apiClient
                .fetchFollowing(user.handle, 0, 100)
                .then((res) => {
                    const apiUsers = (res?.items ?? []) as FollowingUser[];
                    return getFollowedUsers(String(user.id)).then((localHandles) => {
                        apply(mergeShareContacts(apiUsers, localHandles));
                    });
                })
                .catch(() => fromLocal())
                .finally(() => {
                    if (!cancelled) setLoadingContacts(false);
                });
        } else {
            fromLocal();
        }
        return () => {
            cancelled = true;
        };
    }, [visible, user?.id, user?.handle]);

    const filteredContacts = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return contacts;
        return contacts.filter((contact) => contact.handle.toLowerCase().includes(q));
    }, [contacts, searchQuery]);

    const sendStoryToDm = async () => {
        if (!user?.handle || sending || selectedHandles.length === 0) return;
        setSending(true);
        const text = buildStoryDmText(shareCaption, bareHandle, shareUrl);
        const recipients = [...selectedHandles];
        let sentCount = 0;
        try {
            for (const recipientHandle of recipients) {
                await appendMessage(user.handle, recipientHandle, { text });
                sentCount += 1;
            }
            const confirmation =
                sentCount === 1
                    ? `Sent to ${recipients[0].split('@')[0] || recipients[0]}`
                    : `Sent to ${sentCount} people`;
            if (Platform.OS === 'android') {
                ToastAndroid.show(confirmation, ToastAndroid.SHORT);
            } else {
                gazetteerAlert(confirmation);
            }
            onClose();
        } catch (err) {
            gazetteerAlert(
                'Could not send',
                sentCount > 0
                    ? `Sent to ${sentCount} of ${recipients.length}. Please try again for the rest.`
                    : err instanceof Error ? err.message : 'Please try again.',
            );
        } finally {
            setSending(false);
        }
    };

    const shareSystem = async () => {
        try {
            await Share.share({
                message: shareMessage,
                url: shareUrl,
                title: 'Share story',
            });
        } catch (err) {
            console.warn('Story share failed:', err);
        } finally {
            onClose();
        }
    };

    const copyLink = async () => {
        try {
            Clipboard.setString(shareUrl);
            gazetteerAlert('Link copied', 'Story link copied to clipboard.');
            onClose();
        } catch {
            gazetteerAlert('Could not copy', 'Please try again.');
        }
    };

    if (!visible) return null;

    return (
        <Modal
            visible
            animationType="slide"
            transparent
            statusBarTranslucent
            presentationStyle="overFullScreen"
            hardwareAccelerated
            onRequestClose={onClose}
        >
            <KeyboardAvoidingView
                style={styles.modalOverlay}
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                keyboardVerticalOffset={0}
            >
                <View style={styles.shareModalShell}>
                    <DiscoverSheetCanvas tone="ucl" contentStyle={styles.shareModalContent}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Share</Text>
                            <TouchableOpacity onPress={onClose}>
                                <Icon name="close" size={24} color={UCL_TEXT_PRIMARY} />
                            </TouchableOpacity>
                        </View>

                        <View style={styles.searchWrap}>
                            <Icon name="search" size={18} color={UCL_TEXT_PLACEHOLDER} style={styles.searchIcon} />
                            <TextInput
                                value={searchQuery}
                                onChangeText={setSearchQuery}
                                placeholder="Search"
                                placeholderTextColor={UCL_TEXT_PLACEHOLDER}
                                style={styles.searchInput}
                                autoCorrect={false}
                                autoCapitalize="none"
                            />
                        </View>

                        <ScrollView
                            style={styles.followListWrap}
                            keyboardShouldPersistTaps="handled"
                            nestedScrollEnabled
                        >
                            {loadingContacts ? (
                                <Text style={styles.emptyText}>Loading…</Text>
                            ) : filteredContacts.length === 0 ? (
                                <Text style={styles.emptyText}>No people you follow yet</Text>
                            ) : (
                                filteredContacts.map((contact) => {
                                    const handle = contact.handle;
                                    const selected = selectedHandles.includes(handle);
                                    return (
                                        <TouchableOpacity
                                            key={handle}
                                            style={[styles.followRow, selected && styles.followRowSelected]}
                                            activeOpacity={0.85}
                                            disabled={sending}
                                            onPress={() => toggleSelect(handle)}
                                            accessibilityRole="checkbox"
                                            accessibilityState={{ checked: selected }}
                                            accessibilityLabel={`Send to ${handle}`}
                                        >
                                            <View style={styles.avatarWrap}>
                                                <Avatar
                                                    src={contact.avatarUrl}
                                                    name={handle.split('@')[0] || 'User'}
                                                    size="sm"
                                                    cornerRadius={ox(12)}
                                                />
                                                {selected ? (
                                                    <View style={styles.selectedBadge}>
                                                        <Icon name="checkmark" size={ox(11)} color="#FFFFFF" />
                                                    </View>
                                                ) : null}
                                            </View>
                                            <Text style={styles.followHandle} numberOfLines={1}>
                                                {handle}
                                            </Text>
                                            {selected ? (
                                                <Icon name="checkmark-circle" size={ox(20)} color={UCL_TEXT_PRIMARY} />
                                            ) : (
                                                <Icon name="ellipse-outline" size={ox(20)} color={UCL_TEXT_PLACEHOLDER} />
                                            )}
                                        </TouchableOpacity>
                                    );
                                })
                            )}
                        </ScrollView>

                        {hasSelection ? (
                            <Animated.View style={[styles.sendBar, sendBarStyle]}>
                                <Text style={styles.sendBarLabel} numberOfLines={1}>
                                    To: {selectedLabel}
                                </Text>
                                <View style={styles.composerRow}>
                                    <TextInput
                                        value={shareCaption}
                                        onChangeText={setShareCaption}
                                        placeholder="Include message..."
                                        placeholderTextColor={UCL_TEXT_PLACEHOLDER}
                                        style={styles.captionInput}
                                        multiline
                                        maxLength={1000}
                                        autoCorrect
                                    />
                                    <TouchableOpacity
                                        style={[styles.sendButton, sending && styles.sendButtonDisabled]}
                                        onPress={() => void sendStoryToDm()}
                                        disabled={sending}
                                        activeOpacity={0.85}
                                    >
                                        <Text style={styles.sendButtonText}>
                                            {sending
                                                ? 'Sending…'
                                                : selectedHandles.length === 1
                                                  ? 'Send'
                                                  : `Send to ${selectedHandles.length}`}
                                        </Text>
                                    </TouchableOpacity>
                                </View>
                            </Animated.View>
                        ) : null}

                        <View style={styles.shareToHeader}>
                            <Text style={styles.shareToTitle}>SHARE TO</Text>
                        </View>

                        <ScrollView
                            horizontal
                            nestedScrollEnabled
                            keyboardShouldPersistTaps="handled"
                            showsHorizontalScrollIndicator={false}
                            bounces
                            style={styles.shareToScroll}
                            contentContainerStyle={styles.shareToRow}
                        >
                            <TouchableOpacity style={styles.appIconBtn} onPress={() => void shareSystem()} activeOpacity={0.85}>
                                <View style={[styles.appIconCircle, styles.appWhatsApp]}>
                                    <Icon name="logo-whatsapp" size={22} color="#FFFFFF" />
                                </View>
                                <Text style={styles.appLabel}>WhatsApp</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={styles.appIconBtn} onPress={() => void shareSystem()} activeOpacity={0.85}>
                                <View style={[styles.appIconCircle, styles.appX]}>
                                    <Text style={styles.appXText}>X</Text>
                                </View>
                                <Text style={styles.appLabel}>X</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={styles.appIconBtn} onPress={() => void shareSystem()} activeOpacity={0.85}>
                                <View style={[styles.appIconCircle, styles.appFacebook]}>
                                    <Icon name="logo-facebook" size={22} color="#FFFFFF" />
                                </View>
                                <Text style={styles.appLabel}>Facebook</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={styles.appIconBtn} onPress={() => void shareSystem()} activeOpacity={0.85}>
                                <View style={[styles.appIconCircle, styles.appInstagram]}>
                                    <Icon name="logo-instagram" size={22} color="#FFFFFF" />
                                </View>
                                <Text style={styles.appLabel}>Instagram</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={styles.appIconBtn} onPress={() => void shareSystem()} activeOpacity={0.85}>
                                <View style={[styles.appIconCircle, styles.appThreads]}>
                                    <Text style={styles.appThreadsText}>@</Text>
                                </View>
                                <Text style={styles.appLabel}>Threads</Text>
                            </TouchableOpacity>
                        </ScrollView>

                        <TouchableOpacity onPress={() => void shareSystem()} style={styles.shareOption}>
                            <Icon name="share-social" size={22} color={UCL_TEXT_PRIMARY} style={styles.listIcon} />
                            <Text style={styles.shareOptionText}>Share via…</Text>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => void copyLink()} style={styles.shareOption}>
                            <Icon name="link" size={22} color={UCL_TEXT_PRIMARY} style={styles.listIcon} />
                            <Text style={styles.shareOptionText}>Copy link</Text>
                        </TouchableOpacity>
                    </DiscoverSheetCanvas>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

const styles = StyleSheet.create({
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'flex-end',
        zIndex: 9999,
        elevation: 9999,
    },
    shareModalShell: {
        backgroundColor: UCL_CANVAS_NAVY,
        borderTopLeftRadius: 12,
        borderTopRightRadius: 12,
        borderWidth: 1,
        borderBottomWidth: 0,
        borderColor: 'rgba(255, 255, 255, 0.1)',
        overflow: 'hidden',
        maxHeight: '85%',
    },
    shareModalContent: {
        padding: 20,
        paddingBottom: 40,
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingBottom: 16,
        borderBottomWidth: 1,
        borderBottomColor: 'rgba(255, 255, 255, 0.1)',
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: '600',
        color: UCL_TEXT_PRIMARY,
    },
    searchWrap: {
        marginTop: 14,
        marginBottom: 12,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 999,
        backgroundColor: 'rgba(255, 255, 255, 0.05)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.1)',
    },
    searchIcon: { marginRight: 4 },
    searchInput: {
        flex: 1,
        color: UCL_TEXT_PRIMARY,
        fontSize: 15,
        paddingVertical: 0,
    },
    sendBar: {
        marginTop: 12,
        paddingHorizontal: 12,
        paddingVertical: 10,
        gap: 8,
        borderRadius: 16,
        backgroundColor: 'rgba(61, 155, 143, 0.10)',
        borderWidth: 1,
        borderColor: 'rgba(61, 155, 143, 0.35)',
    },
    sendBarLabel: {
        color: UCL_TEXT_SECONDARY,
        fontSize: 12,
        fontWeight: '600',
    },
    composerRow: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 10,
    },
    captionInput: {
        flex: 1,
        color: UCL_TEXT_PRIMARY,
        fontSize: 15,
        paddingHorizontal: 14,
        paddingVertical: 10,
        maxHeight: 96,
        borderRadius: 20,
        backgroundColor: 'rgba(255, 255, 255, 0.06)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.14)',
    },
    sendButton: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 18,
        paddingVertical: 11,
        borderRadius: 20,
        backgroundColor: '#3D9B8F',
    },
    sendButtonDisabled: {
        opacity: 0.55,
    },
    sendButtonText: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '700',
    },
    avatarWrap: {
        position: 'relative',
    },
    selectedBadge: {
        position: 'absolute',
        right: -3,
        bottom: -3,
        width: ox(16),
        height: ox(16),
        borderRadius: ox(8),
        backgroundColor: '#3D9B8F',
        borderWidth: 1.5,
        borderColor: '#111827',
        alignItems: 'center',
        justifyContent: 'center',
    },
    followListWrap: {
        minHeight: 92,
        maxHeight: 220,
    },
    emptyText: {
        paddingVertical: 18,
        textAlign: 'center',
        color: UCL_TEXT_PLACEHOLDER,
        fontSize: 14,
        fontWeight: '500',
    },
    followRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingVertical: 10,
        paddingHorizontal: 12,
        marginBottom: 8,
        borderRadius: 12,
        backgroundColor: 'rgba(255, 255, 255, 0.05)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.1)',
    },
    followRowSelected: {
        borderColor: '#3D9B8F',
        backgroundColor: 'rgba(61, 155, 143, 0.14)',
    },
    followHandle: {
        flex: 1,
        color: UCL_TEXT_PRIMARY,
        fontSize: 14,
        fontWeight: '600',
    },
    shareToHeader: {
        marginTop: 18,
        marginBottom: 10,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    shareToTitle: {
        color: UCL_TEXT_SECONDARY,
        fontSize: 12,
        letterSpacing: 1.2,
        fontWeight: '700',
    },
    shareToScroll: {
        marginBottom: 12,
        flexGrow: 0,
    },
    shareToRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        paddingRight: 8,
    },
    appIconBtn: {
        alignItems: 'center',
        width: 64,
        marginRight: 16,
    },
    appIconCircle: {
        width: 54,
        height: 54,
        borderRadius: 27,
        alignItems: 'center',
        justifyContent: 'center',
    },
    appLabel: {
        marginTop: 8,
        color: UCL_TEXT_SECONDARY,
        fontSize: 11,
        fontWeight: '600',
    },
    appWhatsApp: { backgroundColor: '#22C55E' },
    appX: { backgroundColor: '#111827' },
    appFacebook: { backgroundColor: '#2563EB' },
    appInstagram: { backgroundColor: '#EC4899' },
    appThreads: { backgroundColor: '#111827' },
    appXText: {
        color: '#FFFFFF',
        fontSize: 18,
        fontWeight: '800',
    },
    appThreadsText: {
        color: '#FFFFFF',
        fontSize: 18,
        fontWeight: '800',
    },
    listIcon: { marginRight: 4 },
    shareOption: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 16,
        gap: 16,
        borderBottomWidth: 1,
        borderBottomColor: 'rgba(255, 255, 255, 0.1)',
    },
    shareOptionText: {
        fontSize: 16,
        fontWeight: '600',
        color: UCL_TEXT_PRIMARY,
    },
});
