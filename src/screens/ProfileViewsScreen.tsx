import React, { useCallback, useState } from 'react';
import {
    ActivityIndicator,
    FlatList,
    Modal,
    Pressable,
    StyleSheet,
    Switch,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import {
    UCL_CANVAS_NAVY,
    UCL_SHEET_GRADIENT,
    UCL_SHEET_GRADIENT_LOCATIONS,
    UCL_TEXT_PRIMARY,
} from '../theme/gazetteerAmbientNative';
import { ox } from '../constants/nativeOpticalScale';
import { timeAgo } from '../utils/timeAgo';
import { markProfileViewsSeen } from '../utils/profileViewsSeenNative';
import { rewriteMediaUrlForClient } from '../api/apiBaseUrl';
import {
    fetchProfileViews,
    toggleFollow,
    updateProfileViewsSettings,
    type ProfileViewerRow,
} from '../api/client';
import { emitFollowStatusChanged } from '../hooks/useFollowState';
import Avatar from '../components/Avatar.native';
import VerifiedBadge from '../components/VerifiedBadge.native';
import { resolveVerifiedAccountType } from '../utils/verifiedBadge';
import { extractAvatarPresetId } from '../avatars/avatarPresets';

const PURPLE_ACCENT = '#A78BFA';
const EMPTY_COPY =
    'People who viewed your profile in the past 30 days will appear here. Only those who have turned on this setting will be shown.';

type Props = {
    navigation: {
        goBack: () => void;
        navigate: (name: string, params?: Record<string, unknown>) => void;
    };
};

function viewerTimeMs(row: ProfileViewerRow): number {
    if (typeof row.viewed_at_ms === 'number' && Number.isFinite(row.viewed_at_ms)) {
        return row.viewed_at_ms;
    }
    if (row.viewed_at) {
        const parsed = Date.parse(row.viewed_at);
        if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
}

export default function ProfileViewsScreen({ navigation }: Props) {
    const insets = useSafeAreaInsets();
    const [loading, setLoading] = useState(true);
    const [enabled, setEnabled] = useState(true);
    const [viewers, setViewers] = useState<ProfileViewerRow[]>([]);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [savingSettings, setSavingSettings] = useState(false);
    const [followBusy, setFollowBusy] = useState<Record<string, boolean>>({});

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetchProfileViews();
            setEnabled(res.enabled);
            setViewers(res.enabled ? res.viewers : []);
            await markProfileViewsSeen(Date.now());
        } catch {
            setViewers([]);
        } finally {
            setLoading(false);
        }
    }, []);

    useFocusEffect(
        useCallback(() => {
            void load();
        }, [load]),
    );

    const onToggleHistory = async (next: boolean) => {
        if (savingSettings) return;
        setSavingSettings(true);
        const previous = enabled;
        setEnabled(next);
        try {
            const res = await updateProfileViewsSettings(next);
            setEnabled(res.profile_views_enabled);
            if (!res.profile_views_enabled) {
                setViewers([]);
            } else {
                await load();
            }
        } catch {
            setEnabled(previous);
        } finally {
            setSavingSettings(false);
        }
    };

    const onFollow = async (row: ProfileViewerRow) => {
        const handle = String(row.handle || '').trim();
        if (!handle || followBusy[row.id]) return;
        setFollowBusy((prev) => ({ ...prev, [row.id]: true }));
        try {
            const res = await toggleFollow(handle);
            const following = Boolean(res?.is_following ?? res?.following);
            const requested =
                !following &&
                (Boolean(res?.is_follow_requested ?? res?.requested) ||
                    String(res?.status || '') === 'pending');
            setViewers((prev) =>
                prev.map((item) =>
                    item.id === row.id
                        ? {
                              ...item,
                              is_following: following,
                              is_follow_requested: !following && requested,
                          }
                        : item,
                ),
            );
            emitFollowStatusChanged({
                handle,
                userId: row.id,
                isFollowing: following,
                hasPendingRequest: !following && requested,
            });
        } catch {
            /* keep previous */
        } finally {
            setFollowBusy((prev) => ({ ...prev, [row.id]: false }));
        }
    };

    const empty = !loading && (!enabled || viewers.length === 0);

    const renderRow = ({ item }: { item: ProfileViewerRow }) => {
        const rawAvatar = String(item.avatar_url || '').trim();
        const presetId = extractAvatarPresetId(rawAvatar);
        const avatar = presetId
            ? presetId
            : rewriteMediaUrlForClient(rawAvatar) || undefined;
        const name = String(item.display_name || item.handle || 'User').trim();
        const handle = String(item.handle || '').trim();
        const whenMs = viewerTimeMs(item);
        const following = Boolean(item.is_following);
        const requested = Boolean(item.is_follow_requested);
        const busy = Boolean(followBusy[item.id]);
        const followLabel = following ? 'Following' : requested ? 'Requested' : 'Follow';

        return (
            <TouchableOpacity
                style={styles.row}
                activeOpacity={0.85}
                onPress={() => {
                    if (!handle) return;
                    navigation.navigate('ViewProfile', { handle });
                }}
            >
                <View style={styles.avatarWrap}>
                    {avatar ? (
                        <Avatar src={avatar} name={name} size={ox(44)} hideBorder />
                    ) : (
                        <View style={[styles.avatar, styles.avatarFallback]}>
                            <Icon name="person" size={ox(20)} color="#CBD5E1" />
                        </View>
                    )}
                </View>
                <View style={styles.rowMeta}>
                    <View style={styles.nameRow}>
                        <Text style={styles.name} numberOfLines={1}>
                            {name}
                        </Text>
                        <VerifiedBadge accountType={resolveVerifiedAccountType(item.account_type)} size={14} />
                    </View>
                    <Text style={styles.handle} numberOfLines={1}>
                        {handle.startsWith('@') ? handle : `@${handle}`}
                    </Text>
                    <Text style={styles.when}>{whenMs > 0 ? timeAgo(whenMs) : 'Recently'}</Text>
                </View>
                <TouchableOpacity
                    style={[styles.followBtn, following || requested ? styles.followBtnMuted : styles.followBtnPrimary]}
                    onPress={() => void onFollow(item)}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel={followLabel}
                >
                    {busy ? (
                        <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : (
                        <Text style={styles.followBtnText}>{followLabel}</Text>
                    )}
                </TouchableOpacity>
            </TouchableOpacity>
        );
    };

    return (
        <View style={[styles.root, { paddingTop: insets.top }]}>
            <LinearGradient
                colors={[...UCL_SHEET_GRADIENT]}
                locations={[...UCL_SHEET_GRADIENT_LOCATIONS]}
                style={StyleSheet.absoluteFill}
            />
            <View style={styles.topBar}>
                <TouchableOpacity
                    onPress={() => navigation.goBack()}
                    hitSlop={12}
                    style={styles.topBtn}
                    accessibilityLabel="Back"
                >
                    <Icon name="chevron-back" size={ox(24)} color="#FFFFFF" />
                </TouchableOpacity>
                <Text style={styles.topTitle}>Profile views</Text>
                <TouchableOpacity
                    onPress={() => setSettingsOpen(true)}
                    hitSlop={12}
                    style={styles.topBtn}
                    accessibilityLabel="Profile view settings"
                >
                    <Icon name="settings-outline" size={ox(22)} color="#FFFFFF" />
                </TouchableOpacity>
            </View>

            {loading ? (
                <View style={styles.centered}>
                    <ActivityIndicator color={PURPLE_ACCENT} size="large" />
                </View>
            ) : empty ? (
                <View style={styles.centered}>
                    <View style={styles.emptyIconRing}>
                        <Icon name="footsteps-outline" size={ox(36)} color={PURPLE_ACCENT} />
                    </View>
                    <Text style={styles.emptyTitle}>No viewers yet</Text>
                    <Text style={styles.emptyBody}>{EMPTY_COPY}</Text>
                </View>
            ) : (
                <FlatList
                    data={viewers}
                    keyExtractor={(item) => item.id || item.handle}
                    renderItem={renderRow}
                    contentContainerStyle={styles.listContent}
                    showsVerticalScrollIndicator={false}
                />
            )}

            <Modal
                visible={settingsOpen}
                transparent
                animationType="fade"
                onRequestClose={() => setSettingsOpen(false)}
            >
                <Pressable style={styles.sheetOverlay} onPress={() => setSettingsOpen(false)}>
                    <Pressable style={styles.sheetCard} onPress={() => {}}>
                        <LinearGradient
                            colors={['#1A1524', '#120E1A', '#0B0711']}
                            style={StyleSheet.absoluteFill}
                        />
                        <Text style={styles.sheetKicker}>Gazetteer says</Text>
                        <Text style={styles.sheetTitle}>Profile view history</Text>
                        <Text style={styles.sheetBody}>
                            When this is on, people who view your profile (and who also have this setting
                            on) can appear here for 30 days.
                        </Text>
                        <View style={styles.sheetToggleRow}>
                            <Text style={styles.sheetToggleLabel}>Profile view history</Text>
                            <Switch
                                value={enabled}
                                onValueChange={(value) => void onToggleHistory(value)}
                                disabled={savingSettings}
                                trackColor={{ false: '#334155', true: '#7C3AED' }}
                                thumbColor={enabled ? '#E9D5FF' : '#E2E8F0'}
                            />
                        </View>
                        <TouchableOpacity style={styles.sheetDone} onPress={() => setSettingsOpen(false)}>
                            <Text style={styles.sheetDoneText}>Done</Text>
                        </TouchableOpacity>
                    </Pressable>
                </Pressable>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: UCL_CANVAS_NAVY,
    },
    topBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: ox(12),
        paddingVertical: ox(10),
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255,255,255,0.12)',
    },
    topBtn: {
        width: ox(40),
        height: ox(40),
        alignItems: 'center',
        justifyContent: 'center',
    },
    topTitle: {
        flex: 1,
        textAlign: 'center',
        color: '#FFFFFF',
        fontSize: ox(17),
        fontWeight: '700',
    },
    centered: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: ox(32),
    },
    emptyIconRing: {
        width: ox(72),
        height: ox(72),
        borderRadius: ox(36),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(167,139,250,0.12)',
        borderWidth: 1,
        borderColor: 'rgba(167,139,250,0.35)',
        marginBottom: ox(16),
    },
    emptyTitle: {
        color: '#FFFFFF',
        fontSize: ox(18),
        fontWeight: '700',
        marginBottom: ox(8),
    },
    emptyBody: {
        color: 'rgba(226,232,240,0.72)',
        fontSize: ox(14),
        lineHeight: ox(20),
        textAlign: 'center',
    },
    listContent: {
        paddingHorizontal: ox(16),
        paddingTop: ox(8),
        paddingBottom: ox(40),
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: ox(12),
        gap: ox(12),
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255,255,255,0.08)',
    },
    avatarWrap: {
        width: ox(48),
        height: ox(48),
        borderRadius: ox(24),
        overflow: 'hidden',
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    avatar: {
        width: '100%',
        height: '100%',
    },
    avatarFallback: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    rowMeta: {
        flex: 1,
        minWidth: 0,
    },
    nameRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(4),
    },
    name: {
        flexShrink: 1,
        color: UCL_TEXT_PRIMARY,
        fontSize: ox(15),
        fontWeight: '700',
    },
    handle: {
        color: 'rgba(226,232,240,0.7)',
        fontSize: ox(13),
        marginTop: 1,
    },
    when: {
        color: PURPLE_ACCENT,
        fontSize: ox(12),
        marginTop: ox(2),
        fontWeight: '600',
    },
    followBtn: {
        minWidth: ox(88),
        height: ox(34),
        borderRadius: ox(17),
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: ox(12),
    },
    followBtnPrimary: {
        backgroundColor: '#7C3AED',
    },
    followBtnMuted: {
        backgroundColor: 'rgba(255,255,255,0.08)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.18)',
    },
    followBtnText: {
        color: '#FFFFFF',
        fontSize: ox(13),
        fontWeight: '700',
    },
    sheetOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.65)',
        justifyContent: 'flex-end',
        padding: ox(16),
    },
    sheetCard: {
        borderRadius: ox(20),
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: 'rgba(167,139,250,0.35)',
        padding: ox(20),
        paddingBottom: ox(24),
    },
    sheetKicker: {
        color: PURPLE_ACCENT,
        fontSize: ox(11),
        fontWeight: '700',
        letterSpacing: 1.1,
        textTransform: 'uppercase',
        marginBottom: ox(8),
    },
    sheetTitle: {
        color: '#FFFFFF',
        fontSize: ox(18),
        fontWeight: '700',
        marginBottom: ox(8),
    },
    sheetBody: {
        color: 'rgba(226,232,240,0.75)',
        fontSize: ox(13),
        lineHeight: ox(19),
        marginBottom: ox(18),
    },
    sheetToggleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: ox(16),
        gap: ox(12),
    },
    sheetToggleLabel: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: ox(15),
        fontWeight: '600',
    },
    sheetDone: {
        alignSelf: 'stretch',
        height: ox(44),
        borderRadius: ox(12),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#FFFFFF',
    },
    sheetDoneText: {
        color: '#111827',
        fontSize: ox(15),
        fontWeight: '700',
    },
});
