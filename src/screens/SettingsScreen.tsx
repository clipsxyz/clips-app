import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/Ionicons';
import GazetteerScreenShell from '../components/GazetteerScreenShell.native';
import GazetteerAlertSheet from '../components/GazetteerAlertSheet.native';
import { openNotificationPermissionModal } from '../components/NotificationPermissionModal.native';
import { clearCachedFcmToken, syncFCMToken } from '../services/fcmService';
import { isPushNotificationAuthorized } from '../utils/permissions';
import { ox } from '../constants/nativeOpticalScale';

const NOTIFICATION_PREFS_KEY = '@gazetteer_notification_prefs_v1';

type CategoryPrefs = {
    directMessages: boolean;
    groupChats: boolean;
    messageRequests: boolean;
    newFollowers: boolean;
    postBoostsAndActivity: boolean;
};

const DEFAULT_CATEGORY_PREFS: CategoryPrefs = {
    directMessages: true,
    groupChats: true,
    messageRequests: true,
    newFollowers: true,
    postBoostsAndActivity: true,
};

type RowProps = {
    /** When false, skip the permission read (settings sheet is closed). */
    active?: boolean;
    /** Close a parent modal before the pre-permission sheet is presented. */
    onBeforePermissionModal?: () => void;
};

function usePushNotificationController({ active = true, onBeforePermissionModal }: RowProps = {}) {
    const [isNotificationsEnabled, setIsNotificationsEnabled] = useState(false);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState<{
        title: string;
        message: string;
        icon: 'success' | 'info';
    } | null>(null);
    const checkRef = useRef(0);

    const refresh = useCallback(() => {
        const checkId = checkRef.current + 1;
        checkRef.current = checkId;
        void isPushNotificationAuthorized().then((allowed) => {
            if (checkRef.current === checkId) setIsNotificationsEnabled(allowed);
        });
    }, []);

    useEffect(() => {
        if (!active) return;
        refresh();
    }, [active, refresh]);

    useFocusEffect(
        useCallback(() => {
            if (!active) return undefined;
            refresh();
            return undefined;
        }, [active, refresh]),
    );

    const handleToggleChange = useCallback(
        (next: boolean) => {
            if (busy) return;
            checkRef.current += 1;
            if (!next) {
                setIsNotificationsEnabled(false);
                void clearCachedFcmToken().catch((error) => {
                    console.warn('[FCM] failed to clear cached token:', error);
                });
                setNotice({
                    title: 'Notifications paused',
                    message: 'To fully block alerts, update your device settings.',
                    icon: 'info',
                });
                return;
            }

            setBusy(true);
            setIsNotificationsEnabled(true);
            void (async () => {
                try {
                    const alreadyAllowed = await isPushNotificationAuthorized();
                    if (alreadyAllowed) {
                        await syncFCMToken();
                        setIsNotificationsEnabled(true);
                        setNotice({
                            title: 'Notifications turned on',
                            message: "You'll get updates on messages, groups, and activity.",
                            icon: 'success',
                        });
                        return;
                    }
                    onBeforePermissionModal?.();
                    await new Promise((resolve) =>
                        setTimeout(resolve, onBeforePermissionModal ? 320 : 0),
                    );
                    const granted = await openNotificationPermissionModal();
                    setIsNotificationsEnabled(granted);
                } catch (error) {
                    console.warn('[FCM] settings notification toggle failed:', error);
                    setIsNotificationsEnabled(false);
                } finally {
                    setBusy(false);
                }
            })();
        },
        [busy, onBeforePermissionModal],
    );

    return {
        isNotificationsEnabled,
        busy,
        notice,
        clearNotice: () => setNotice(null),
        handleToggleChange,
    };
}

export function PushNotificationSettingsRow({ active = true, onBeforePermissionModal }: RowProps) {
    const { isNotificationsEnabled, busy, notice, clearNotice, handleToggleChange } =
        usePushNotificationController({ active, onBeforePermissionModal });

    return (
        <>
            <View style={styles.embeddedRow}>
                <Icon
                    name="notifications-outline"
                    size={ox(20)}
                    color="rgba(255,255,255,0.82)"
                    style={styles.embeddedIcon}
                />
                <View style={styles.copy}>
                    <Text style={styles.rowTitle}>Push Notifications</Text>
                    <Text style={styles.rowDescription}>
                        Receive updates on messages, post boosts, and activity
                    </Text>
                </View>
                <Switch
                    value={isNotificationsEnabled}
                    onValueChange={handleToggleChange}
                    disabled={busy}
                    trackColor={{ false: '#2C2C2E', true: 'rgba(255,255,255,0.45)' }}
                    thumbColor={isNotificationsEnabled ? '#FFFFFF' : '#8E8E93'}
                    ios_backgroundColor="#3A3A3C"
                />
            </View>
            <GazetteerAlertSheet
                visible={notice !== null}
                title={notice?.title ?? ''}
                message={notice?.message}
                icon={notice?.icon ?? 'info'}
                confirmButtonText="OK"
                onConfirm={clearNotice}
                onDismiss={clearNotice}
            />
        </>
    );
}

type ToggleItemRowProps = {
    icon: string;
    title: string;
    description: string;
    value: boolean;
    disabled?: boolean;
    dimmed?: boolean;
    isLast?: boolean;
    onValueChange: (next: boolean) => void;
};

function NotificationToggleRow({
    icon,
    title,
    description,
    value,
    disabled,
    dimmed,
    isLast,
    onValueChange,
}: ToggleItemRowProps) {
    return (
        <View style={[styles.cardRow, !isLast && styles.cardRowBorder, dimmed && styles.rowDimmed]}>
            <View style={styles.iconCircle}>
                <Icon name={icon} size={18} color="rgba(255,255,255,0.85)" />
            </View>
            <View style={styles.copy}>
                <Text style={styles.rowTitle}>{title}</Text>
                <Text style={styles.rowDescription}>{description}</Text>
            </View>
            <Switch
                value={value}
                onValueChange={onValueChange}
                disabled={disabled}
                trackColor={{ false: '#2C2C2E', true: 'rgba(255,255,255,0.45)' }}
                thumbColor={value ? '#FFFFFF' : '#8E8E93'}
                ios_backgroundColor="#3A3A3C"
            />
        </View>
    );
}

export default function SettingsScreen({ navigation }: { navigation: { goBack: () => void } }) {
    const { isNotificationsEnabled, busy, notice, clearNotice, handleToggleChange } =
        usePushNotificationController({ active: true });
    const [prefs, setPrefs] = useState<CategoryPrefs>(DEFAULT_CATEGORY_PREFS);

    useEffect(() => {
        let mounted = true;
        void AsyncStorage.getItem(NOTIFICATION_PREFS_KEY)
            .then((raw) => {
                if (!mounted || !raw) return;
                const parsed = JSON.parse(raw) as Partial<CategoryPrefs>;
                setPrefs((prev) => ({ ...prev, ...parsed }));
            })
            .catch(() => {
                // Keep default preferences on parse/storage error.
            });
        return () => {
            mounted = false;
        };
    }, []);

    const updateCategoryPref = useCallback((key: keyof CategoryPrefs, next: boolean) => {
        setPrefs((prev) => {
            const updated = { ...prev, [key]: next };
            void AsyncStorage.setItem(NOTIFICATION_PREFS_KEY, JSON.stringify(updated)).catch(() => {});
            return updated;
        });
    }, []);

    const isPaused = !isNotificationsEnabled;

    return (
        <GazetteerScreenShell ambient={false} style={styles.screenShell}>
            <View style={styles.header}>
                <TouchableOpacity
                    onPress={() => navigation.goBack()}
                    hitSlop={10}
                    style={styles.backBtn}
                    accessibilityLabel="Back"
                >
                    <Icon name="chevron-back" size={24} color="#F3F5F7" />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Notifications</Text>
                <View style={styles.headerRightSpacer} />
            </View>

            <ScrollView
                style={styles.scroll}
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
            >
                <View style={styles.sectionCard}>
                    <NotificationToggleRow
                        icon="notifications-off-outline"
                        title="Pause all push notifications"
                        description={
                            isPaused
                                ? 'Push alerts are paused on this device'
                                : 'Temporarily mute all push alerts on this device'
                        }
                        value={isPaused}
                        disabled={busy}
                        isLast
                        onValueChange={(nextPaused) => handleToggleChange(!nextPaused)}
                    />
                </View>

                <Text style={styles.sectionHeading}>MESSAGES & GROUPS</Text>
                <View style={styles.sectionCard}>
                    <NotificationToggleRow
                        icon="chatbubble-outline"
                        title="Direct messages"
                        description="New private messages from people you follow"
                        value={isNotificationsEnabled && prefs.directMessages}
                        disabled={busy || isPaused}
                        dimmed={isPaused}
                        onValueChange={(next) => updateCategoryPref('directMessages', next)}
                    />
                    <NotificationToggleRow
                        icon="people-outline"
                        title="Group chats"
                        description="New messages and group chat invites"
                        value={isNotificationsEnabled && prefs.groupChats}
                        disabled={busy || isPaused}
                        dimmed={isPaused}
                        onValueChange={(next) => updateCategoryPref('groupChats', next)}
                    />
                    <NotificationToggleRow
                        icon="mail-unread-outline"
                        title="Message requests"
                        description="Messages from people you don't follow yet"
                        value={isNotificationsEnabled && prefs.messageRequests}
                        disabled={busy || isPaused}
                        dimmed={isPaused}
                        isLast
                        onValueChange={(next) => updateCategoryPref('messageRequests', next)}
                    />
                </View>

                <Text style={styles.sectionHeading}>ACTIVITY</Text>
                <View style={styles.sectionCard}>
                    <NotificationToggleRow
                        icon="person-add-outline"
                        title="New followers"
                        description="When someone follows you or sends a request"
                        value={isNotificationsEnabled && prefs.newFollowers}
                        disabled={busy || isPaused}
                        dimmed={isPaused}
                        onValueChange={(next) => updateCategoryPref('newFollowers', next)}
                    />
                    <NotificationToggleRow
                        icon="flash-outline"
                        title="Post boosts & activity"
                        description="Boosts, reactions, and replies on your posts"
                        value={isNotificationsEnabled && prefs.postBoostsAndActivity}
                        disabled={busy || isPaused}
                        dimmed={isPaused}
                        isLast
                        onValueChange={(next) => updateCategoryPref('postBoostsAndActivity', next)}
                    />
                </View>
            </ScrollView>

            <GazetteerAlertSheet
                visible={notice !== null}
                title={notice?.title ?? ''}
                message={notice?.message}
                icon={notice?.icon ?? 'info'}
                confirmButtonText="OK"
                onConfirm={clearNotice}
                onDismiss={clearNotice}
            />
        </GazetteerScreenShell>
    );
}

const styles = StyleSheet.create({
    screenShell: {
        backgroundColor: '#0A0A0A',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 14,
        paddingVertical: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255, 255, 255, 0.08)',
    },
    backBtn: {
        width: 34,
        height: 34,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: {
        color: '#F3F5F7',
        fontSize: 18,
        fontWeight: '700',
        letterSpacing: -0.2,
    },
    headerRightSpacer: {
        width: 34,
    },
    scroll: {
        flex: 1,
    },
    scrollContent: {
        paddingHorizontal: 16,
        paddingTop: 16,
        paddingBottom: 32,
    },
    sectionHeading: {
        color: 'rgba(255, 255, 255, 0.45)',
        fontSize: 12,
        fontWeight: '600',
        letterSpacing: 0.6,
        marginTop: 22,
        marginBottom: 8,
        marginLeft: 6,
    },
    sectionCard: {
        backgroundColor: '#141416',
        borderRadius: 16,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.06)',
        overflow: 'hidden',
    },
    cardRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingVertical: 14,
    },
    cardRowBorder: {
        borderBottomWidth: 1,
        borderBottomColor: 'rgba(255, 255, 255, 0.06)',
    },
    rowDimmed: {
        opacity: 0.45,
    },
    iconCircle: {
        width: 34,
        height: 34,
        borderRadius: 17,
        backgroundColor: 'rgba(255, 255, 255, 0.06)',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
        flexShrink: 0,
    },
    embeddedRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: ox(12),
    },
    embeddedIcon: {
        marginRight: ox(10),
    },
    copy: {
        flex: 1,
        paddingRight: 12,
    },
    rowTitle: {
        color: '#F3F5F7',
        fontSize: 15,
        fontWeight: '600',
    },
    rowDescription: {
        marginTop: 2,
        color: 'rgba(255, 255, 255, 0.48)',
        fontSize: 12.5,
        lineHeight: 17,
    },
});
