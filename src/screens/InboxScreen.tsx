import React, { useState, useEffect, useMemo, useCallback, useRef, useSyncExternalStore } from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    RefreshControl,
    Image,
    ScrollView,
    DeviceEventEmitter,
    Animated,
    Easing,
    LayoutAnimation,
    Platform,
    UIManager,
    ActivityIndicator,
    Pressable,
    FlatList as RNFlatList,
    Modal,
    TextInput,
} from 'react-native';
import { FlatList } from 'react-native-gesture-handler';
import { CommonActions, useFocusEffect } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import GazetteerScreenShell from '../components/GazetteerScreenShell.native';
import InboxConversationRow, { inboxConversationRowId } from '../components/InboxConversationRow.native';
import InboxChatInfoSheet from '../components/InboxChatInfoSheet.native';
import InboxComposeSheet, { type ComposeSuggestedUser } from '../components/InboxComposeSheet.native';
import GazetteerAlertSheet from '../components/GazetteerAlertSheet.native';
import InboxLoadingSkeleton from '../components/InboxLoadingSkeleton.native';
import { useAuth } from '../context/Auth';
import {
    getNotifications,
    type Notification,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
} from '../api/notifications';
import {
    getStoryInsightsForUser,
    type StoryInsight,
    fetchStoryGroupByHandle,
    fetchFollowedUsersStoryGroups,
    markStoryAsViewedLocal,
    markStoryViewed,
} from '../api/stories';
import {
    getStoryViewedVersion,
    hasUnseenStory,
    isHandleStoryRingSeen,
    subscribeStoryViewed,
} from '../utils/storyViewedStore';
import {
    orderStoryGroupsLikeRail,
    stories24RailItemIsSeen,
    storyGroupAsRailItem,
} from '../utils/stories24Rail';
import {
    STORY_GRADIENT_RING_COLORS,
    STORY_GRADIENT_RING_END,
    STORY_GRADIENT_RING_START,
    STORY_RING_SEEN_COLOR,
} from '../utils/storyRingNative';
import StoryInsightsOverview from '../components/StoryInsightsOverview.native';
import { storyInsightRowStats, summarizeStoryInsights } from '../utils/storyInsightsAnalytics';
import type { StoryGroup } from '../types';
import { getAvatarForHandle } from '../api/users';
import { setAvatarForHandle } from '../api/users';
import { fetchUserProfile } from '../api/client';
import { describeFetchError } from '../api/httpClient';
import { acceptFollowRequest as acceptFollowRequestApi, denyFollowRequest as denyFollowRequestApi } from '../api/client';
import { getFollowedUsers } from '../api/posts';
import { timeAgo } from '../utils/timeAgo';
import { notificationKindIonicon, notificationKindLabel } from '../utils/notificationKind';
import { followRequestIdentity } from '../utils/followRequestNotification';
import { groupInvitePresentation } from '../utils/groupInviteNotification';
import {
    isFollowInboxNotification,
    isPostRelatedInboxNotification,
    resolveInboxNotificationRoute,
} from '../utils/inboxNotificationNav';
import { groupNotificationsIntoSections } from '../utils/notificationSections';
import Avatar from '../components/Avatar';
import {
    listConversations,
    markConversationRead,
    markConversationUnread,
    markGroupConversationReadById,
    pinConversation,
    unpinConversation,
    muteConversation,
    unmuteConversation,
    deleteConversation,
    acceptMessageRequest,
    type ConversationSummary,
} from '../api/messages';
import { getNotificationPreferences, isNotificationTypeEnabled } from '../services/notifications';
import { connectSocket } from '../services/socketio';
import { leaveChatGroup } from '../api/client';
import {
    acceptChatGroupInvite,
    declineChatGroupInvite,
    fetchPendingGroupInvites,
    pendingInviteGroupName,
    pendingInviteInviterHandle,
    type ChatGroupInviteRow,
} from '../api/chatGroups';
import { ox } from '../constants/nativeOpticalScale';
import { rootNavigationRef } from '../navigation/rootNavigationRef';
import {
    countsTowardInboxNotificationBadge,
    inboxUnreadPartsFromLists,
    publishInboxUnreadParts,
} from '../utils/inboxUnread';

const insightsSeenKey = (handle: string) =>
    `clips:insights-seen:${String(handle || '').trim().toLowerCase()}`;

type MessageFilter = 'all' | 'groups' | 'unread' | 'unanswered' | 'requests' | 'pinned';
type InboxTab = 'messages' | 'groups' | 'notifications' | 'insights';

type InboxAlertConfig = {
    title: string;
    message?: string;
    icon?: 'success' | 'alert' | 'info';
    confirmButtonText?: string;
    cancelButtonText?: string;
    showCancelButton?: boolean;
    confirmDestructive?: boolean;
    onConfirm?: () => void;
};

function isAlreadyHandledInviteError(error: unknown): boolean {
    const status = Number((error as { status?: number } | null)?.status || 0);
    const message = String((error as { message?: string } | null)?.message || '').toLowerCase();
    if (status === 404) return true;
    if (status === 400 && /pending|already|expired|no longer/.test(message)) return true;
    return /pending|already|not found|no longer/.test(message);
}

function extractAvatarUrl(profile: any): string {
    const candidate =
        profile?.avatar_url ||
        profile?.avatarUrl ||
        profile?.profile_picture_url ||
        profile?.profilePictureUrl ||
        profile?.profile_image_url ||
        profile?.profileImageUrl ||
        profile?.user?.avatar_url ||
        profile?.user?.avatarUrl ||
        profile?.user?.profile_picture_url ||
        profile?.user?.profilePictureUrl ||
        '';
    return typeof candidate === 'string' ? candidate.trim() : '';
}

function normalizeHandleKey(handle?: string): string {
    const value = (handle || '').trim();
    if (!value) return '';
    return value.replace(/^@/, '').toLowerCase();
}

if (
    Platform.OS === 'android' &&
    typeof UIManager.setLayoutAnimationEnabledExperimental === 'function'
) {
    UIManager.setLayoutAnimationEnabledExperimental(true);
}

function FadeCollapseRow({
    exiting,
    onExited,
    children,
}: {
    exiting: boolean;
    onExited: () => void;
    children: React.ReactNode;
}) {
    const progress = useRef(new Animated.Value(1)).current;
    const exitedRef = useRef(false);
    const onExitedRef = useRef(onExited);
    onExitedRef.current = onExited;

    useEffect(() => {
        if (!exiting || exitedRef.current) return;
        Animated.timing(progress, {
            toValue: 0,
            duration: 280,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: false,
        }).start(({ finished }) => {
            if (!finished || exitedRef.current) return;
            exitedRef.current = true;
            requestAnimationFrame(() => {
                onExitedRef.current();
            });
        });
    }, [exiting, progress]);

    return (
        <Animated.View
            pointerEvents={exiting ? 'none' : 'auto'}
            style={{
                overflow: 'hidden',
                opacity: progress,
                maxHeight: progress.interpolate({ inputRange: [0, 1], outputRange: [0, 640] }),
                transform: [
                    {
                        translateX: progress.interpolate({
                            inputRange: [0, 1],
                            outputRange: [18, 0],
                        }),
                    },
                ],
            }}
        >
            {children}
        </Animated.View>
    );
}

function canRenderStoryThumb(url?: string): boolean {
    if (!url) return false;
    const value = url.trim();
    if (!value) return false;
    if (/^data:image\//i.test(value)) return true;
    if (/^data:video\//i.test(value)) return false;
    return /\.(png|jpe?g|gif|webp|avif|bmp|svg)(\?|#|$)/i.test(value) || /^https?:\/\//i.test(value) || /^file:\/\//i.test(value);
}

export default function InboxScreen({ navigation, route }: any) {
    const { user } = useAuth();
    const [insights, setInsights] = useState<StoryInsight[]>([]);
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [unavailableStoryIds, setUnavailableStoryIds] = useState<Set<string>>(new Set());
    const [conversations, setConversations] = useState<ConversationSummary[]>([]);
    const [pendingInvites, setPendingInvites] = useState<ChatGroupInviteRow[]>([]);
    const [actingInviteId, setActingInviteId] = useState<string | null>(null);
    const [actingInviteKind, setActingInviteKind] = useState<'accept' | 'decline' | null>(null);
    const [exitingInviteId, setExitingInviteId] = useState<string | null>(null);
    const actingInviteIdRef = useRef<string | null>(null);
    const dismissedInviteIdsRef = useRef<Set<string>>(new Set());
    const inviteExitResolversRef = useRef<Map<string, () => void>>(new Map());
    const [inboxAlert, setInboxAlert] = useState<InboxAlertConfig | null>(null);
    const [storyGroups, setStoryGroups] = useState<StoryGroup[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState<InboxTab>('messages');
    const [messageFilter, setMessageFilter] = useState<MessageFilter>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [filterSheetVisible, setFilterSheetVisible] = useState(false);
    const [composeVisible, setComposeVisible] = useState(false);
    const [composeInitialMode, setComposeInitialMode] = useState<'new_message' | 'create_group'>('new_message');
    const [followedHandles, setFollowedHandles] = useState<string[]>([]);
    const [refreshing, setRefreshing] = useState(false);
    const [insightAvatarMap, setInsightAvatarMap] = useState<Record<string, string>>({});
    const [dmAvatarMap, setDmAvatarMap] = useState<Record<string, string>>({});
    const [seenInsightIds, setSeenInsightIds] = useState<Set<string>>(new Set());
    const [openSwipeHandle, setOpenSwipeHandle] = useState<string | null>(null);
    const [inboxChatInfo, setInboxChatInfo] = useState<ConversationSummary | null>(null);
    const [inboxListsReady, setInboxListsReady] = useState(false);
    const avatarFetchInFlightRef = React.useRef<Set<string>>(new Set());
    /** The mount effect below already runs the first load; skip the focus effect's first
     *  pass so mounting never fires loadData twice. */
    const inboxFirstFocusRef = React.useRef(true);
    /** Latest loadData for socket handlers (subscribed once per user, never stale). */
    const loadDataRef = React.useRef<((opts?: { silent?: boolean }) => Promise<void>) | null>(null);
    const resolveInsightAvatar = React.useCallback((handle?: string): string => {
        const raw = (handle || '').trim();
        if (!raw) return '';
        const normalized = normalizeHandleKey(raw);
        return (
            insightAvatarMap[raw] ||
            insightAvatarMap[normalized] ||
            getAvatarForHandle(raw) ||
            getAvatarForHandle(normalized) ||
            getAvatarForHandle(`@${normalized}`) ||
            ''
        );
    }, [insightAvatarMap]);
    const actionableInsights = useMemo(
        () =>
            insights.filter(
                (item) =>
                    (item.views || 0) > 0 ||
                    (item.likes > 0 && Array.isArray(item.likers) && item.likers.length > 0) ||
                    (Array.isArray(item.reactions) && item.reactions.length > 0) ||
                    (Array.isArray(item.replies) && item.replies.length > 0)
            ),
        [insights]
    );
    const insightsOverview = useMemo(
        () =>
            summarizeStoryInsights(actionableInsights, {
                local: user?.local,
                regional: user?.regional,
                national: user?.national,
            }),
        [actionableInsights, user?.local, user?.national, user?.regional],
    );

    const loadSeenInsights = useCallback(async (handle: string) => {
        try {
            const raw = await AsyncStorage.getItem(insightsSeenKey(handle));
            const parsed = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(parsed)) {
                setSeenInsightIds(new Set());
                return;
            }
            setSeenInsightIds(new Set(parsed.filter((v) => typeof v === 'string' && v.trim().length > 0)));
        } catch {
            setSeenInsightIds(new Set());
        }
    }, []);

    const persistSeenInsights = useCallback(async (handle: string, ids: Set<string>) => {
        try {
            await AsyncStorage.setItem(insightsSeenKey(handle), JSON.stringify(Array.from(ids)));
        } catch {
            /* ignore */
        }
    }, []);

    const markInsightSeen = useCallback(
        (storyId?: string) => {
            if (!user?.handle || !storyId) return;
            setSeenInsightIds((prev) => {
                if (prev.has(storyId)) return prev;
                const next = new Set(prev);
                next.add(storyId);
                void persistSeenInsights(user.handle, next);
                return next;
            });
        },
        [user?.handle, persistSeenInsights]
    );

    const markAllInsightsSeen = useCallback(() => {
        if (!user?.handle || insights.length === 0) return;
        const next = new Set(seenInsightIds);
        insights.forEach((insight) => {
            if (insight.storyId) next.add(insight.storyId);
        });
        setSeenInsightIds(next);
        void persistSeenInsights(user.handle, next);
    }, [user?.handle, insights, seenInsightIds, persistSeenInsights]);

    const unseenInsightsCount = useMemo(
        () =>
            actionableInsights.filter((insight) => insight.storyId && !seenInsightIds.has(insight.storyId))
                .length,
        [actionableInsights, seenInsightIds]
    );
    const storyViewedVersion = useSyncExternalStore(subscribeStoryViewed, getStoryViewedVersion);
    useEffect(() => {
        setConversations((prev) => {
            let changed = false;
            const next = prev.map((row) => {
                if (row.kind === 'group' || !row.hasUnviewedStories) return row;
                if (!isHandleStoryRingSeen(row.otherHandle)) return row;
                changed = true;
                return { ...row, hasUnviewedStories: false };
            });
            return changed ? next : prev;
        });
    }, [storyViewedVersion]);
    const orderedStoryGroups = useMemo(
        () => orderStoryGroupsLikeRail(storyGroups, user?.handle),
        [storyGroups, user?.handle, storyViewedVersion],
    );

    useEffect(() => {
        setInboxListsReady(false);
        loadData();
        if (user?.handle) {
            void loadSeenInsights(user.handle);
        }
    }, [user?.handle]);

    // Refresh when returning to Inbox (e.g. after sending a feed DM to Ava).
    // Keep existing rows visible — full skeleton only on first load.
    useFocusEffect(
        useCallback(() => {
            if (!user?.handle) return;
            // Skip the first focus: the mount effect above already performed the initial
            // load, so this only refreshes on subsequent returns to the tab.
            if (inboxFirstFocusRef.current) {
                inboxFirstFocusRef.current = false;
                return;
            }
            void loadData({ silent: true });
        }, [user?.handle])
    );

    // Real-time inbox sync: new messages / unread changes refresh the
    // conversation list silently (rows stay mounted, badges recompute from
    // the fresh summaries). Listeners are removed on unmount/user change.
    useEffect(() => {
        if (!user?.handle) return;
        const socket = connectSocket(user.handle);

        const onRealtime = () => {
            void loadDataRef.current?.({ silent: true });
        };

        socket?.on('conversationUpdated', onRealtime);
        socket?.on('newMessage', onRealtime);
        // Same-device fallback bus (socket disabled / mock mode).
        // Do not refetch on inboxUnreadChanged — that event is the pill/tab
        // publishing its own count and would restore stale server unread.
        const busSubs = [
            DeviceEventEmitter.addListener('conversationUpdated', onRealtime),
        ];

        return () => {
            socket?.off('conversationUpdated', onRealtime);
            socket?.off('newMessage', onRealtime);
            busSubs.forEach((sub) => sub.remove());
        };
    }, [user?.handle]);

    useEffect(() => {
        if (!user?.handle) return;
        if (activeTab !== 'insights' && activeTab !== 'notifications' && activeTab !== 'groups') return;
        void loadDataRef.current?.({ silent: true });
    }, [activeTab, user?.handle]);

    useEffect(() => {
        const requestedTab = route?.params?.initialTab;
        if (
            requestedTab === 'insights' ||
            requestedTab === 'notifications' ||
            requestedTab === 'messages' ||
            requestedTab === 'groups'
        ) {
            setActiveTab(requestedTab);
            if (requestedTab === 'messages') {
                setMessageFilter('all');
            }
        }
    }, [route?.params?.initialTab, route?.params?.inboxTabTapAt]);

    useEffect(() => {
        if (activeTab !== 'messages') {
            setMessageFilter('all');
        }
        setOpenSwipeHandle(null);
        setInboxChatInfo(null);
    }, [activeTab]);

    useEffect(() => {
        if (user?.handle && user?.avatarUrl) {
            setAvatarForHandle(user.handle, user.avatarUrl);
            setDmAvatarMap((prev) => ({ ...prev, [user.handle]: user.avatarUrl! }));
            setInsightAvatarMap((prev) => ({ ...prev, [user.handle]: user.avatarUrl! }));
        }
    }, [user?.handle, user?.avatarUrl]);

    useEffect(() => {
        const handles = Array.from(
            new Set(
                actionableInsights
                    .flatMap((item) => [...(item.likers || []), ...(item.viewers || [])])
                    .filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
            )
        );
        const missing = handles.filter((handle) => !resolveInsightAvatar(handle));
        if (missing.length === 0) return;

        missing.forEach((handle) => {
            const fetchKey = normalizeHandleKey(handle) || handle;
            if (avatarFetchInFlightRef.current.has(fetchKey)) return;
            avatarFetchInFlightRef.current.add(fetchKey);
            fetchUserProfile(fetchKey, user?.id)
                .then((profile: any) => {
                    const avatarUrl = extractAvatarUrl(profile);
                    if (avatarUrl.length > 0) {
                        setAvatarForHandle(fetchKey, avatarUrl);
                        setInsightAvatarMap((prev) => ({
                            ...prev,
                            [handle]: avatarUrl,
                            [fetchKey]: avatarUrl,
                        }));
                    }
                })
                .catch(() => {})
                .finally(() => {
                    avatarFetchInFlightRef.current.delete(fetchKey);
                });
        });
    }, [actionableInsights, resolveInsightAvatar, user?.id]);

    useEffect(() => {
        const known: Record<string, string> = {};
        const remember = (handle: string, avatar?: string | null) => {
            const url = typeof avatar === 'string' ? avatar.trim() : '';
            if (!handle.trim() || !url) return;
            setAvatarForHandle(handle, url);
            known[handle] = url;
        };
        conversations.forEach((conv) => {
            if (conv.kind === 'group') return;
            remember(conv.otherHandle, conv.avatarUrl);
        });
        notifications.forEach((note) => {
            remember(note.fromHandle, note.fromAvatarUrl);
        });
        if (Object.keys(known).length === 0) return;
        setDmAvatarMap((prev) => {
            let dirty = false;
            const merged = { ...prev };
            Object.entries(known).forEach(([handle, url]) => {
                if (merged[handle] !== url) {
                    merged[handle] = url;
                    dirty = true;
                }
            });
            return dirty ? merged : prev;
        });
    }, [notifications, conversations]);

    const notificationPrefs = useMemo(() => getNotificationPreferences(), []);
    const activityNotifications = useMemo<Notification[]>(() => {
        return conversations
            .filter((conv) => {
                if (!conv.lastMessage || !conv.unread) return false;
                if (conv.kind === 'group' && conv.chatGroupId) {
                    return isNotificationTypeEnabled(notificationPrefs, 'group_chat');
                }
                if (!conv.otherHandle) return false;
                const ownMessage = conv.lastMessage.senderHandle === user?.handle;
                if (ownMessage) return false;
                return isNotificationTypeEnabled(notificationPrefs, 'dm');
            })
            .map((conv) => {
                const lastMsg = conv.lastMessage!;
                return {
                    id: `conv-notif-${conv.kind === 'group' ? conv.chatGroupId : conv.otherHandle}-${lastMsg.id}`,
                    type: 'dm' as const,
                    fromHandle: conv.kind === 'group' ? (conv.groupName || 'Group') : conv.otherHandle,
                    toHandle: user?.handle || '',
                    message: lastMsg.text,
                    storyId: lastMsg.storyId,
                    imageUrl: lastMsg.storyId ? lastMsg.imageUrl : undefined,
                    storyContextText: lastMsg.storyContextText,
                    storyContextOwner: lastMsg.storyContextOwner,
                    chatGroupId: conv.kind === 'group' ? conv.chatGroupId : undefined,
                    groupName: conv.kind === 'group' ? conv.groupName : undefined,
                    timestamp: lastMsg.timestamp,
                    read: conv.unread === 0,
                };
            });
    }, [conversations, notificationPrefs, user?.handle]);
    const pendingInviteIds = useMemo(
        () => new Set(pendingInvites.map((invite) => invite.id)),
        [pendingInvites],
    );
    const allNotifications = useMemo(() => {
        return [
            ...notifications.filter((n) => {
                if (n.type === 'group_invite') {
                    if (n.inviteStatus && n.inviteStatus !== 'pending') return false;
                    if (n.chatGroupInviteId && pendingInviteIds.has(n.chatGroupInviteId)) return false;
                }
                return (
                    countsTowardInboxNotificationBadge(n.type) ||
                    isPostRelatedInboxNotification(n) ||
                    isFollowInboxNotification(n)
                );
            }),
            ...activityNotifications,
        ].sort((a, b) => b.timestamp - a.timestamp);
    }, [notifications, activityNotifications, pendingInviteIds]);
    const notificationRows = useMemo(
        () =>
            groupNotificationsIntoSections(allNotifications).flatMap((section) => [
                { kind: 'header' as const, id: `section-${section.id}`, label: section.label },
                ...section.items.map((item) => ({ kind: 'notification' as const, item })),
            ]),
        [allNotifications],
    );
    const inboxUnreadParts = inboxUnreadPartsFromLists(conversations, notifications);
    const unreadMessages = inboxUnreadParts.messages;
    const unreadGroups = inboxUnreadParts.groups;
    const unreadNotifications = inboxUnreadParts.notifications;

    useEffect(() => {
        if (!user?.handle || !inboxListsReady) return;
        publishInboxUnreadParts({
            handle: user.handle,
            messages: unreadMessages,
            groups: unreadGroups + pendingInvites.length,
            notifications: unreadNotifications,
            insights: unseenInsightsCount,
        });
    }, [
        user?.handle,
        inboxListsReady,
        unreadMessages,
        unreadGroups,
        unreadNotifications,
        pendingInvites.length,
        unseenInsightsCount,
    ]);

    const openFollowedStoryFromRail = useCallback(
        (group: StoryGroup) => {
            const ordered = orderStoryGroupsLikeRail(storyGroups, user?.handle);
            const railHandles = ordered
                .map((g) => g.userHandle)
                .filter((h): h is string => typeof h === 'string' && h.trim().length > 0);
            const ids = (group.stories || []).map((s) => s.id).filter(Boolean);
            if (ids.length === 0) {
                markStoryAsViewedLocal('', group.userHandle);
            } else {
                ids.forEach((id) => markStoryAsViewedLocal(id, group.userHandle));
                if (user?.id) {
                    ids.forEach((id) => {
                        void markStoryViewed(id, user.id, user.handle).catch(() => {});
                    });
                }
            }
            setStoryGroups((prev) =>
                orderStoryGroupsLikeRail(
                    prev.map((row) =>
                        row.userHandle === group.userHandle
                            ? {
                                  ...row,
                                  stories: (row.stories || []).map((s) => ({ ...s, hasViewed: true })),
                              }
                            : row,
                    ),
                    user?.handle,
                ),
            );
            const latest = [...(group.stories || [])].sort(
                (a, b) => (b.createdAt || 0) - (a.createdAt || 0),
            )[0];
            const mediaUrl = latest?.mediaUrl;
            const isVideo =
                latest?.mediaType === 'video' ||
                (!!mediaUrl && /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(mediaUrl));
            const params = {
                openUserHandle: group.userHandle,
                fromStories24Rail: true,
                skipStories24RailReturn: true,
                railHandles,
                previewThumb:
                    (!isVideo && mediaUrl) ||
                    group.avatarUrl ||
                    getAvatarForHandle(group.userHandle) ||
                    undefined,
                previewVideoUrl: isVideo && mediaUrl ? mediaUrl : undefined,
                forceRefreshAt: Date.now(),
            };
            if (rootNavigationRef.isReady()) {
                (rootNavigationRef as any).navigate('Stories', params);
                return;
            }
            navigation.navigate('Stories', params);
        },
        [navigation, storyGroups, user?.id, user?.handle],
    );

    const loadData = async (opts?: { silent?: boolean }) => {
        if (!user?.handle) {
            setLoading(false);
            return;
        }
        const silent = opts?.silent === true;
        if (!silent) {
            setLoading(true);
        }
        setLoadError(null);
        try {
            const settled = await Promise.allSettled([
                getNotifications(user.handle),
                getStoryInsightsForUser(user.handle),
                fetchPendingGroupInvites(),
            ]);
            const rejected = settled.filter((row) => row.status === 'rejected') as PromiseRejectedResult[];
            rejected.forEach((row) => {
                console.error('Error loading inbox:', describeFetchError(row.reason), row.reason);
            });
            if (settled.every((row) => row.status === 'rejected')) {
                throw rejected[0]?.reason || new Error('Network request failed');
            }
            const notifs =
                settled[0].status === 'fulfilled' ? settled[0].value : ([] as Awaited<ReturnType<typeof getNotifications>>);
            const storyInsights =
                settled[1].status === 'fulfilled' ? settled[1].value : ([] as Awaited<ReturnType<typeof getStoryInsightsForUser>>);
            const pending = settled[2].status === 'fulfilled' ? settled[2].value : [];
            if (rejected.length > 0) {
                setLoadError(describeFetchError(rejected[0].reason));
            }
            const pendingRows = Array.isArray(pending) ? pending : [];
            const dismissedInvites = dismissedInviteIdsRef.current;
            const actingId = actingInviteIdRef.current;
            setPendingInvites(
                pendingRows.filter((row) => row.id === actingId || !dismissedInvites.has(row.id)),
            );
            const pendingById = new Map(pendingRows.map((row) => [row.id, row]));
            const hydratedNotifs = notifs.map((n) => {
                if (n.type !== 'group_invite') return n;
                const row = n.chatGroupInviteId ? pendingById.get(n.chatGroupInviteId) : undefined;
                if (!row) return n;
                return {
                    ...n,
                    chatGroupInviteId: n.chatGroupInviteId || row.id,
                    chatGroupId: n.chatGroupId || row.chat_group_id,
                    groupName: n.groupName || pendingInviteGroupName(row),
                    fromHandle: n.fromHandle || pendingInviteInviterHandle(row),
                };
            });
            const storyReplyNotifs = notifs.filter((n) => !!n.storyId && !!n.fromHandle && !n.chatGroupId);
            if (storyReplyNotifs.length > 0) {
                const handles = Array.from(new Set(storyReplyNotifs.map((n) => n.fromHandle)));
                const groups = await Promise.all(
                    handles.map(async (handle) => {
                        try {
                            const g = await fetchStoryGroupByHandle(handle);
                            return { handle, group: g };
                        } catch {
                            return { handle, group: null };
                        }
                    })
                );
                const activeStoryIdsByHandle = new Map<string, Set<string>>();
                groups.forEach(({ handle, group }) => {
                    activeStoryIdsByHandle.set(handle, new Set((group?.stories || []).map((s) => s.id)));
                });
                const unavailable = new Set<string>();
                storyReplyNotifs.forEach((n) => {
                    if (!n.storyId) return;
                    const activeIds = activeStoryIdsByHandle.get(n.fromHandle);
                    if (!activeIds || !activeIds.has(n.storyId)) unavailable.add(n.storyId);
                });
                setUnavailableStoryIds(unavailable);
            } else {
                setUnavailableStoryIds(new Set());
            }
            setNotifications((prev) => {
                const next = hydratedNotifs.filter((n) => {
                    const inviteId = n.chatGroupInviteId;
                    if (!inviteId) return true;
                    if (inviteId === actingId) return true;
                    return !dismissedInvites.has(inviteId);
                });
                if (actingId && !next.some((n) => n.chatGroupInviteId === actingId)) {
                    const kept = prev.find((n) => n.chatGroupInviteId === actingId);
                    if (kept) return [kept, ...next];
                }
                return next;
            });
            setInsights(storyInsights);
            let convs: Awaited<ReturnType<typeof listConversations>> = [];
            try {
                convs = await listConversations(user.handle, user.id);
            } catch (e) {
                console.error('Error loading inbox conversations:', describeFetchError(e), e);
                setLoadError((prev) => prev || describeFetchError(e));
            }
            setConversations(Array.isArray(convs) ? convs : []);

            if (user?.id) {
                try {
                    const followed = await getFollowedUsers(user.id).catch(() => [] as string[]);
                    const groups = await fetchFollowedUsersStoryGroups(user.id, followed);
                    setStoryGroups(
                        groups.map((group) => {
                            if (group.userId === user.id && user.avatarUrl) {
                                return { ...group, avatarUrl: user.avatarUrl };
                            }
                            return {
                                ...group,
                                avatarUrl: group.avatarUrl || getAvatarForHandle(group.userHandle),
                            };
                        })
                    );
                } catch (e) {
                    console.warn('Failed to load inbox story groups:', e);
                    setStoryGroups([]);
                }
            } else {
                setStoryGroups([]);
            }
        } catch (error) {
            const message = describeFetchError(error);
            console.error('Error loading inbox:', message, error);
            setLoadError(message);
            setConversations([]);
        } finally {
            setLoading(false);
            setInboxListsReady(true);
        }
    };
    loadDataRef.current = loadData;

    const refreshData = async () => {
        setRefreshing(true);
        try {
            await loadData({ silent: true });
        } finally {
            setRefreshing(false);
        }
    };

    const openLikersList = (likers: string[]) => {
        if (!Array.isArray(likers) || likers.length === 0) return;
        const options = likers.slice(0, 8).map((label) => ({
            text: label,
            onPress: () => {
                // Labels may be "😍 handle" from reaction rows.
                const parts = label.trim().split(/\s+/);
                const maybeHandle = parts[parts.length - 1] || label;
                navigation.navigate('ViewProfile', { handle: maybeHandle });
            },
        }));
        options.push({ text: 'Cancel', onPress: () => {} });
        gazetteerAlert('Story reactions', 'Who interacted', options);
    };

    const openViewersList = (viewers: string[]) => {
        if (!Array.isArray(viewers) || viewers.length === 0) return;
        const options = viewers.slice(0, 8).map((handle) => ({
            text: handle,
            onPress: () => navigation.navigate('ViewProfile', { handle }),
        }));
        options.push({ text: 'Cancel', onPress: () => {} });
        gazetteerAlert('Story views', 'View profile', options);
    };

    const navigateRoot = (name: string, params?: object) => {
        try {
            navigation.navigate(name, params);
            return;
        } catch (err) {
            console.warn('[inbox] local navigate failed', name, err);
        }
        if (rootNavigationRef.isReady()) {
            try {
                rootNavigationRef.dispatch(CommonActions.navigate({ name, params }));
                return;
            } catch (err) {
                console.warn('[inbox] root navigate failed', name, err);
            }
        }
        let nav: any = navigation;
        for (let i = 0; i < 6 && nav?.getParent; i++) {
            const parent = nav.getParent();
            if (!parent) break;
            nav = parent;
            try {
                nav.navigate?.(name, params);
                return;
            } catch {
                // keep walking
            }
        }
    };

    const navigateToMessages = (params: {
        handle?: string;
        chatGroupId?: string;
        kind?: string;
        otherAccountType?: string | null;
        groupCreatorHandle?: string | null;
    }) => {
        navigateRoot('Messages', params);
    };

    const openRequesterProfile = (handle?: string) => {
        const value = String(handle || '').trim();
        if (!value) return;
        navigateRoot('ViewProfile', { handle: value });
    };

    const handleNotificationPress = (notif: Notification) => {
        const isSyntheticConvNotif = notif.id.startsWith('conv-notif-');
        const route = resolveInboxNotificationRoute(notif);

        if (route.dest === 'post') {
            navigateRoot('PostDetail', {
                postId: route.postId,
                openComments: route.openComments,
                focusCommentId: route.focusCommentId,
            });
        } else if (route.dest === 'profile') {
            navigateRoot('ViewProfile', {
                handle: route.handle,
                sourcePostId: route.sourcePostId,
            });
        } else if (route.dest === 'story') {
            if (!unavailableStoryIds.has(route.storyId)) {
                navigateRoot('Stories', { openUserHandle: route.handle, openStoryId: route.storyId });
            }
        } else if (route.dest === 'messages') {
            if (route.chatGroupId && user?.handle) {
                void markGroupConversationReadById(route.chatGroupId, user.handle);
                navigateToMessages({ chatGroupId: route.chatGroupId, kind: 'group' });
            } else if (route.handle) {
                navigateToMessages({ handle: route.handle });
            }
        }

        if (!notif.read && user?.handle && !isSyntheticConvNotif) {
            setNotifications((prev) => prev.map((n) => (n.id === notif.id ? { ...n, read: true } : n)));
            void markNotificationRead(notif.id, user.handle);
        }
    };

    const openStoryThumbActions = (notif: Notification) => {
        if (!notif.storyId) return;
        const canOpenStory = !unavailableStoryIds.has(notif.storyId);
        const options: Array<{ text: string; style?: 'cancel' | 'destructive'; onPress?: () => void }> = [];
        if (canOpenStory) {
            options.push({
                text: 'Open story',
                onPress: () => {
                    void handleNotificationPress(notif);
                },
            });
        }
        options.push({
            text: 'View profile',
            onPress: () => navigation.navigate('ViewProfile', { handle: notif.fromHandle }),
        });
        options.push({ text: 'Cancel', style: 'cancel' });
        gazetteerAlert('Story actions', `@${notif.fromHandle}`, options);
    };

    const handleMarkAllRead = async () => {
        if (!user?.handle) return;
        try {
            await markAllNotificationsRead(user.handle);
            await loadData({ silent: true });
        } catch (error) {
            console.error('Failed to mark all notifications read:', error);
        }
    };

    const handleDeleteNotification = async (notifId: string) => {
        if (!user?.handle) return;
        try {
            await deleteNotification(notifId, user.handle);
            setNotifications((prev) => prev.filter((n) => n.id !== notifId));
        } catch (error) {
            console.error('Failed to delete notification:', error);
        }
    };

    const handleAcceptFollowRequest = async (notif: Notification) => {
        if (!user?.handle) return;
        const requesterHandle = String(notif.fromHandle || '').trim();
        if (!requesterHandle) {
            setInboxAlert({
                title: 'Could not accept',
                message: 'This follow request is missing a user handle.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
            return;
        }
        try {
            // Must hit Laravel — local-only accept used to show success while the
            // follow stayed pending, so the requester's feed snapped back to Follow.
            await acceptFollowRequestApi(requesterHandle);
            try {
                // Same-device account switches share this store — drop the local
                // pending row so the requester does not keep a stale "Requested".
                const { removeFollowRequest } = await import('../api/privacy');
                removeFollowRequest(requesterHandle, user.handle);
            } catch {
                // Local mirror is best-effort.
            }
            await deleteNotification(notif.id, user.handle);
            await loadData();
            setInboxAlert({
                title: 'Follow request accepted',
                message: `${(notif.fromDisplayName || requesterHandle || 'They').trim()} is now following you.`,
                icon: 'success',
                confirmButtonText: 'OK',
            });
        } catch (error) {
            console.error('Failed to accept follow request:', error);
            setInboxAlert({
                title: 'Could not accept',
                message: describeFetchError(error) || 'Failed to accept follow request.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        }
    };

    const removeInviteFromUi = (inviteId: string) => {
        setPendingInvites((prev) => prev.filter((row) => row.id !== inviteId));
        setNotifications((prev) =>
            prev.filter((n) => n.type !== 'group_invite' || n.chatGroupInviteId !== inviteId),
        );
    };

    const beginInviteAction = (inviteId: string, kind: 'accept' | 'decline'): boolean => {
        if (!inviteId || actingInviteIdRef.current) return false;
        actingInviteIdRef.current = inviteId;
        dismissedInviteIdsRef.current.add(inviteId);
        setActingInviteId(inviteId);
        setActingInviteKind(kind);
        return true;
    };

    const endInviteAction = () => {
        actingInviteIdRef.current = null;
        setActingInviteId(null);
        setActingInviteKind(null);
        setExitingInviteId(null);
    };

    const finishInviteExit = (inviteId: string) => {
        removeInviteFromUi(inviteId);
        const resolve = inviteExitResolversRef.current.get(inviteId);
        if (resolve) {
            inviteExitResolversRef.current.delete(inviteId);
            resolve();
        }
    };

    const runInviteAction = async (inviteId: string, kind: 'accept' | 'decline') => {
        if (!beginInviteAction(inviteId, kind)) return;
        let apiError: unknown = null;
        const apiDone =
            kind === 'accept'
                ? acceptChatGroupInvite(inviteId).catch((error) => {
                    apiError = error;
                })
                : declineChatGroupInvite(inviteId).catch((error) => {
                    apiError = error;
                });
        await new Promise((resolve) => setTimeout(resolve, 180));
        setExitingInviteId(inviteId);
        await Promise.all([
            apiDone,
            new Promise<void>((resolve) => {
                inviteExitResolversRef.current.set(inviteId, resolve);
                setTimeout(resolve, 420);
            }),
        ]);
        if (apiError && !isAlreadyHandledInviteError(apiError)) {
            dismissedInviteIdsRef.current.delete(inviteId);
            setInboxAlert({
                title: 'Invite',
                message: apiError instanceof Error ? apiError.message : `Could not ${kind} this invite.`,
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        }
        endInviteAction();
        await loadData({ silent: true });
    };

    const handleAcceptGroupInvite = async (inviteId: string) => {
        await runInviteAction(inviteId, 'accept');
    };

    const handleDeclineGroupInvite = async (inviteId: string) => {
        await runInviteAction(inviteId, 'decline');
    };

    const renderInviteButtons = (inviteId: string) => {
        const busy = !!actingInviteId;
        const thisBusy = actingInviteId === inviteId;
        const showCheck = thisBusy && exitingInviteId === inviteId && actingInviteKind === 'accept';
        return (
            <View style={styles.followRequestActions}>
                <TouchableOpacity
                    style={[
                        styles.followRequestBtn,
                        styles.followRequestAcceptBtn,
                        busy && styles.followRequestBtnDisabled,
                    ]}
                    disabled={busy}
                    onPress={() => { void handleAcceptGroupInvite(inviteId); }}
                >
                    {thisBusy && actingInviteKind === 'accept' ? (
                        showCheck ? (
                            <Icon name="checkmark" size={ox(14)} color="#111827" />
                        ) : (
                            <ActivityIndicator size="small" color="#111827" />
                        )
                    ) : (
                        <Text style={styles.followRequestAcceptText}>Accept</Text>
                    )}
                </TouchableOpacity>
                <TouchableOpacity
                    style={[
                        styles.followRequestBtn,
                        styles.followRequestDenyBtn,
                        busy && styles.followRequestBtnDisabled,
                    ]}
                    disabled={busy}
                    onPress={() => { void handleDeclineGroupInvite(inviteId); }}
                >
                    {thisBusy && actingInviteKind === 'decline' ? (
                        <ActivityIndicator size="small" color="#E5E7EB" />
                    ) : (
                        <Text style={styles.followRequestDenyText}>Decline</Text>
                    )}
                </TouchableOpacity>
            </View>
        );
    };

    const handleDenyFollowRequest = async (notif: Notification) => {
        if (!user?.handle) return;
        const requesterHandle = String(notif.fromHandle || '').trim();
        if (!requesterHandle) {
            setInboxAlert({
                title: 'Could not deny',
                message: 'This follow request is missing a user handle.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
            return;
        }
        try {
            await denyFollowRequestApi(requesterHandle);
            try {
                const { denyFollowRequest: denyFollowRequestLocal } = await import('../api/privacy');
                denyFollowRequestLocal(requesterHandle, user.handle);
            } catch {
                // Local mirror is best-effort.
            }
            await deleteNotification(notif.id, user.handle);
            await loadData();
        } catch (error) {
            console.error('Failed to deny follow request:', error);
            setInboxAlert({
                title: 'Could not deny',
                message: describeFetchError(error) || 'Failed to deny follow request.',
                icon: 'alert',
                confirmButtonText: 'OK',
            });
        }
    };

    const openConversation = async (conv: ConversationSummary) => {
        if (!user?.handle) return;
        try {
            if (conv.kind === 'group' && conv.chatGroupId) {
                try {
                    await markGroupConversationReadById(conv.chatGroupId, user.handle);
                } catch (e) {
                    console.warn('mark group read failed', e);
                }
                navigateToMessages({
                    chatGroupId: conv.chatGroupId,
                    kind: 'group',
                    groupCreatorHandle: conv.groupCreatorHandle ?? null,
                });
            } else {
                try {
                    await markConversationRead(user.handle, conv.otherHandle);
                } catch (e) {
                    console.warn('mark dm read failed', e);
                }
                navigateToMessages({
                    handle: conv.otherHandle,
                    otherAccountType: conv.accountType ?? null,
                });
            }
            setConversations((prev) =>
                prev.map((c) =>
                    c.kind === conv.kind &&
                    (c.kind === 'group' ? c.chatGroupId === conv.chatGroupId : c.otherHandle === conv.otherHandle)
                        ? { ...c, unread: 0 }
                        : c
                )
            );
        } catch (error) {
            console.error('Failed to open conversation:', error);
            // Still attempt navigation so the row isn't a dead end.
            if (conv.kind === 'group' && conv.chatGroupId) {
                navigateToMessages({
                    chatGroupId: conv.chatGroupId,
                    kind: 'group',
                    groupCreatorHandle: conv.groupCreatorHandle ?? null,
                });
            } else if (conv.otherHandle) {
                navigateToMessages({
                    handle: conv.otherHandle,
                    otherAccountType: conv.accountType ?? null,
                });
            }
        }
    };

    const formatNotificationMessage = (notif: Notification): string => {
        if (notif.storyId) {
            const ownerSuffix = notif.storyContextOwner ? ` from @${notif.storyContextOwner}` : '';
            const contextSuffix = notif.storyContextText ? ` - "${notif.storyContextText}"` : '';
            if (unavailableStoryIds.has(notif.storyId)) {
                return `Story unavailable${ownerSuffix}${contextSuffix}`;
            }
            const replyPreview = (notif.message || '').trim();
            return replyPreview
                ? `Replied to your 24hr story${ownerSuffix}: ${replyPreview}${contextSuffix}`
                : `Replied to your 24hr story${ownerSuffix}${contextSuffix}`;
        }
        // Post comment activity (Instagram Activity-style — not DMs)
        if (notif.type === 'comment' && notif.postId) {
            const preview = (notif.message || '').trim();
            return preview ? `Commented: ${preview}` : 'Commented on your post';
        }
        if (notif.type === 'reply' && notif.postId) {
            const preview = (notif.message || '').trim();
            return preview ? `Replied to your comment: ${preview}` : 'Replied to your comment';
        }
        switch (notif.type) {
            case 'sticker':
                return `Sent you a sticker: ${notif.message || ''}`;
            case 'reply':
                return notif.message || 'Replied to your post';
            case 'comment':
                return notif.message || 'Commented on your post';
            case 'dm':
                return notif.message || 'Sent you a message';
            case 'follow_request': {
                const who = followRequestIdentity(notif);
                return who.handle
                    ? `${who.handle} wants to follow you`
                    : `${who.title} wants to follow you`;
            }
            case 'new_post':
                return notif.message || 'posted a new clip';
            case 'group_invite':
                return notif.message || `invited you to join ${notif.groupName || 'a group'}`;
            case 'like':
                return notif.message || 'liked your post';
            case 'share':
                return notif.message || 'shared your post';
            case 'reclip':
                return notif.message || 'reclipped your post';
            case 'follow':
                return notif.message || 'started following you';
            case 'location_alert':
                return notif.message || 'New posts are appearing in a place you follow';
            default:
                return notif.message || '';
        }
    };

    const getNotificationIcon = (item: Notification) => notificationKindIonicon(item);

    const sortedConversations = useMemo(
        () =>
            [...conversations].sort((a, b) => {
                if (a.isPinned && !b.isPinned) return -1;
                if (!a.isPinned && b.isPinned) return 1;
                return (b.lastMessage?.timestamp || 0) - (a.lastMessage?.timestamp || 0);
            }),
        [conversations],
    );

    const normalizedSearch = searchQuery.trim().toLowerCase();
    const matchesConversationQuery = useCallback(
        (conv: ConversationSummary) => {
            if (!normalizedSearch) return true;
            const label =
                conv.kind === 'group'
                    ? (conv.groupName || '').toLowerCase()
                    : `${conv.displayName || ''} ${conv.otherHandle || ''}`.toLowerCase();
            const preview = (conv.lastMessage?.text || '').toLowerCase();
            return label.includes(normalizedSearch) || preview.includes(normalizedSearch);
        },
        [normalizedSearch],
    );

    const groupMessages = useMemo(
        () => sortedConversations.filter((c) => c.kind === 'group' && matchesConversationQuery(c)),
        [sortedConversations, matchesConversationQuery],
    );

    const viewerHandleNorm = normalizeHandleKey(user?.handle);

    const filterConversationList = (list: ConversationSummary[]) => {
        if (messageFilter === 'groups') return list.filter((c) => c.kind === 'group');
        if (messageFilter === 'unread') {
            return list.filter((c) => !(c.kind !== 'group' && c.isRequest) && (c.unread || 0) > 0);
        }
        if (messageFilter === 'unanswered') {
            return list.filter((c) => {
                if (c.kind !== 'group' && c.isRequest) return false;
                const sender = normalizeHandleKey(c.lastMessage?.senderHandle);
                return !!sender && sender !== viewerHandleNorm;
            });
        }
        if (messageFilter === 'requests') return list.filter((c) => c.kind !== 'group' && !!c.isRequest);
        if (messageFilter === 'pinned') return list.filter((c) => !!c.isPinned);
        // Main inbox hides requests — they live behind the Requests pill.
        return list.filter((c) => !(c.kind !== 'group' && c.isRequest));
    };

    const queriedItems = sortedConversations;
    const queriedRequestItems = queriedItems.filter((c) => c.kind !== 'group' && !!c.isRequest);
    const mainInboxBaseItems = useMemo(
        () => sortedConversations.filter((c) => !(c.kind !== 'group' && c.isRequest)),
        [sortedConversations],
    );
    const unreadFilterCount = useMemo(
        () => mainInboxBaseItems.filter((c) => (c.unread || 0) > 0).length,
        [mainInboxBaseItems],
    );
    const unansweredFilterCount = useMemo(
        () =>
            mainInboxBaseItems.filter((c) => {
                const sender = normalizeHandleKey(c.lastMessage?.senderHandle);
                return !!sender && sender !== viewerHandleNorm;
            }).length,
        [mainInboxBaseItems, viewerHandleNorm],
    );
    const pinnedFilterCount = useMemo(
        () => mainInboxBaseItems.filter((c) => !!c.isPinned).length,
        [mainInboxBaseItems],
    );

    const messagesTabItems = filterConversationList(sortedConversations).filter(matchesConversationQuery);

    const filteredNotificationRows = useMemo(() => {
        if (!normalizedSearch) return notificationRows;
        return notificationRows.filter((row) => {
            if (row.kind === 'header') return false;
            const hay = `${row.item.fromHandle || ''} ${row.item.message || ''} ${row.item.groupName || ''}`.toLowerCase();
            return hay.includes(normalizedSearch);
        });
    }, [notificationRows, normalizedSearch]);

    const composeSuggestedUsers = useMemo<ComposeSuggestedUser[]>(() => {
        const seen = new Set<string>();
        const out: ComposeSuggestedUser[] = [];
        const add = (entry: ComposeSuggestedUser) => {
            const key = normalizeHandleKey(entry.handle);
            if (!key || key === viewerHandleNorm || seen.has(key)) return;
            seen.add(key);
            out.push(entry);
        };
        for (const c of sortedConversations) {
            if (c.kind === 'group' || !c.otherHandle) continue;
            add({
                handle: c.otherHandle,
                displayName: c.displayName || undefined,
                avatarUrl:
                    dmAvatarMap[c.otherHandle] || c.avatarUrl || getAvatarForHandle(c.otherHandle),
                subtitle: c.isFollowing ? 'Following' : undefined,
            });
        }
        for (const g of orderedStoryGroups) {
            if (!g.userHandle) continue;
            add({
                handle: g.userHandle,
                avatarUrl: g.avatarUrl || getAvatarForHandle(g.userHandle),
                subtitle: 'Following',
            });
        }
        for (const h of followedHandles) {
            if (!h) continue;
            add({
                handle: h,
                avatarUrl: getAvatarForHandle(h),
                subtitle: 'Following',
            });
        }
        return out;
    }, [sortedConversations, orderedStoryGroups, followedHandles, dmAvatarMap, viewerHandleNorm]);

    const openComposeSheet = useCallback(
        (mode: 'new_message' | 'create_group' = 'new_message') => {
            setComposeInitialMode(mode);
            setComposeVisible(true);
            if (user?.id && followedHandles.length === 0) {
                void getFollowedUsers(user.id)
                    .then((handles) => {
                        if (Array.isArray(handles) && handles.length > 0) {
                            setFollowedHandles(handles);
                        }
                    })
                    .catch(() => {});
            }
        },
        [followedHandles.length, user?.id],
    );

    const pinnedSection = messagesTabItems.filter((c) => !!c.isPinned && !c.isRequest);
    const regularSection = messagesTabItems.filter((c) => !c.isPinned);
    const showMessageSections =
        activeTab === 'messages' && messageFilter === 'all' && !normalizedSearch;

    const updateConversationRow = (target: ConversationSummary, updater: (row: ConversationSummary) => ConversationSummary) => {
        setConversations((prev) =>
            prev.map((row) => {
                const match =
                    row.kind === target.kind &&
                    (row.kind === 'group' ? row.chatGroupId === target.chatGroupId : row.otherHandle === target.otherHandle);
                return match ? updater(row) : row;
            })
        );
    };

    const removeConversationRow = (target: ConversationSummary) => {
        setConversations((prev) =>
            prev.filter((row) => {
                if (row.kind === 'group' || target.kind === 'group') {
                    return !(row.kind === 'group' && target.kind === 'group' && row.chatGroupId === target.chatGroupId);
                }
                return row.otherHandle !== target.otherHandle;
            })
        );
    };

    const handleTogglePin = async (item: ConversationSummary) => {
        if (!user?.handle || item.kind === 'group') return;
        if (item.isPinned) {
            await unpinConversation(user.handle, item.otherHandle);
            updateConversationRow(item, (r) => ({ ...r, isPinned: false }));
        } else {
            await pinConversation(user.handle, item.otherHandle);
            updateConversationRow(item, (r) => ({ ...r, isPinned: true }));
        }
    };

    const handleToggleMute = async (item: ConversationSummary) => {
        if (!user?.handle || item.kind === 'group') return;
        if (item.isMuted) {
            await unmuteConversation(user.handle, item.otherHandle);
            updateConversationRow(item, (r) => ({ ...r, isMuted: false }));
        } else {
            await muteConversation(user.handle, item.otherHandle);
            updateConversationRow(item, (r) => ({ ...r, isMuted: true }));
        }
    };

    const handleMarkRead = async (item: ConversationSummary) => {
        if (!user?.handle) return;
        if (item.kind === 'group' && item.chatGroupId) {
            await markGroupConversationReadById(item.chatGroupId, user.handle);
        } else {
            await markConversationRead(user.handle, item.otherHandle);
        }
        updateConversationRow(item, (r) => ({ ...r, unread: 0 }));
    };

    const handleMarkUnread = async (item: ConversationSummary) => {
        if (!user?.handle || item.kind === 'group') return;
        await markConversationUnread(user.handle, item.otherHandle);
        updateConversationRow(item, (r) => ({ ...r, unread: Math.max(1, r.unread || 1) }));
    };

    const handleAcceptRequest = async (item: ConversationSummary) => {
        if (!user?.handle || item.kind === 'group') return;
        await acceptMessageRequest(user.handle, item.otherHandle);
        updateConversationRow(item, (r) => ({ ...r, isRequest: false }));
    };

    const handleDeleteOrLeave = (item: ConversationSummary) => {
        if (!user?.handle) return;
        const isGroup = item.kind === 'group' && !!item.chatGroupId;
        gazetteerAlert(
            isGroup ? 'Leave group?' : 'Delete conversation?',
            isGroup
                ? `You will leave "${item.groupName || 'this group'}". You can be invited again later.`
                : `This will remove your chat with ${item.otherHandle}.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: isGroup ? 'Leave' : 'Delete',
                    style: 'destructive',
                    onPress: () => {
                        void (async () => {
                            try {
                                if (isGroup && item.chatGroupId) {
                                    await leaveChatGroup(item.chatGroupId);
                                } else {
                                    await deleteConversation(user.handle, item.otherHandle);
                                }
                                removeConversationRow(item);
                            } catch (e) {
                                console.error('Failed to delete/leave conversation', e);
                                gazetteerAlert('Error', isGroup ? 'Failed to leave group' : 'Failed to delete conversation');
                            }
                        })();
                    },
                },
            ]
        );
    };

    const openInboxChatInfo = (item: ConversationSummary) => {
        setOpenSwipeHandle(null);
        setInboxChatInfo(item);
    };

    const renderConversationRow = (item: ConversationSummary) => {
        const isGroup = item.kind === 'group';
        const rowId = inboxConversationRowId(item);
        return (
            <InboxConversationRow
                conv={item}
                viewerHandle={user?.handle}
                avatarSrc={
                    isGroup
                        ? item.groupAvatarUrl || undefined
                        : dmAvatarMap[item.otherHandle] || item.avatarUrl || getAvatarForHandle(item.otherHandle)
                }
                isSwipeOpen={openSwipeHandle === rowId}
                onSwipeOpenChange={setOpenSwipeHandle}
                onPress={() => { void openConversation(item); }}
                onOpenChatInfo={() => openInboxChatInfo(item)}
                onAvatarPress={() => {
                    if (
                        !isGroup &&
                        (hasUnseenStory(item.otherHandle) ||
                            (!!item.hasUnviewedStories && !isHandleStoryRingSeen(item.otherHandle)))
                    ) {
                        markStoryAsViewedLocal('', item.otherHandle);
                        setConversations((prev) =>
                            prev.map((row) =>
                                row.kind !== 'group' &&
                                row.otherHandle.trim().toLowerCase() === item.otherHandle.trim().toLowerCase()
                                    ? { ...row, hasUnviewedStories: false }
                                    : row,
                            ),
                        );
                        navigation.navigate('Stories', {
                            openUserHandle: item.otherHandle,
                            fromStories24Rail: true,
                            skipStories24RailReturn: true,
                            forceRefreshAt: Date.now(),
                        });
                        return;
                    }
                    void openConversation(item);
                }}
                onPin={isGroup ? undefined : () => { void handleTogglePin(item); }}
                onMarkRead={() => { void handleMarkRead(item); }}
                onMarkUnread={isGroup ? undefined : () => { void handleMarkUnread(item); }}
                onToggleMute={isGroup ? undefined : () => { void handleToggleMute(item); }}
                onDelete={() => handleDeleteOrLeave(item)}
            />
        );
    };

    if (loading && !loadError) {
        return (
            <GazetteerScreenShell ambient={false} style={styles.pageShell} contentStyle={styles.loadingShell}>
                <View style={styles.header}>
                    <Text style={styles.headerTitle}>Messages</Text>
                </View>
                <InboxLoadingSkeleton />
            </GazetteerScreenShell>
        );
    }

    const isFilterPredicateActive =
        activeTab === 'messages' &&
        (messageFilter === 'unread' || messageFilter === 'unanswered' || messageFilter === 'pinned');

    const renderEmptyCard = ({
        icon,
        title,
        subtitle,
        ctaLabel,
        onCtaPress,
        primaryCta = false,
    }: {
        icon: string;
        title: string;
        subtitle: string;
        ctaLabel?: string;
        onCtaPress?: () => void;
        primaryCta?: boolean;
    }) => (
        <View style={styles.emptyCardWrap}>
            <View style={styles.emptyIconCircle}>
                <Icon name={icon} size={26} color="#7E828A" />
            </View>
            <Text style={styles.emptyHeadline}>{title}</Text>
            <Text style={styles.emptySubtitle}>{subtitle}</Text>
            {ctaLabel && onCtaPress ? (
                <TouchableOpacity
                    style={[styles.emptyCtaBtn, primaryCta && styles.emptyCtaBtnPrimary]}
                    onPress={onCtaPress}
                    activeOpacity={0.82}
                >
                    <Text
                        style={[
                            styles.emptyCtaText,
                            primaryCta && styles.emptyCtaTextPrimary,
                        ]}
                    >
                        {ctaLabel}
                    </Text>
                </TouchableOpacity>
            ) : null}
        </View>
    );

    const renderStoriesRailHeader = () => {
        if (orderedStoryGroups.length === 0 || normalizedSearch || messageFilter === 'requests') {
            return null;
        }
        return (
            <View style={styles.storiesRailWrap}>
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.storiesRailScroll}
                    contentContainerStyle={styles.storiesRail}
                >
                    {orderedStoryGroups.map((group) => {
                        const allViewed = stories24RailItemIsSeen(storyGroupAsRailItem(group));
                        const avatar = (
                            <Avatar
                                src={group.avatarUrl || getAvatarForHandle(group.userHandle)}
                                name={group.userHandle}
                                size={ox(48)}
                                hideBorder
                            />
                        );
                        return (
                            <TouchableOpacity
                                key={group.userId || group.userHandle}
                                style={styles.storyRailItem}
                                onPress={() => openFollowedStoryFromRail(group)}
                            >
                                {allViewed ? (
                                    <View style={[styles.storyRing, styles.storyRingSeen]}>
                                        <View style={styles.storyRingInner}>{avatar}</View>
                                    </View>
                                ) : (
                                    <LinearGradient
                                        colors={[...STORY_GRADIENT_RING_COLORS]}
                                        start={STORY_GRADIENT_RING_START}
                                        end={STORY_GRADIENT_RING_END}
                                        style={styles.storyRing}
                                    >
                                        <View style={styles.storyRingInner}>{avatar}</View>
                                    </LinearGradient>
                                )}
                                <Text style={styles.storyRailLabel} numberOfLines={1}>
                                    {group.userHandle}
                                </Text>
                            </TouchableOpacity>
                        );
                    })}
                </ScrollView>
            </View>
        );
    };

    const isRequestsView = activeTab === 'messages' && messageFilter === 'requests';

    return (
        <GazetteerScreenShell ambient={false} style={styles.pageShell}>
            {/* Threads-style top header */}
            <View style={styles.header}>
                <View style={styles.headerLeftGroup}>
                    {isRequestsView ? (
                        <TouchableOpacity
                            onPress={() => setMessageFilter('all')}
                            style={styles.headerBackBtn}
                            hitSlop={10}
                            accessibilityLabel="Back to Messages"
                        >
                            <Icon name="arrow-back" size={22} color="#F3F5F7" />
                        </TouchableOpacity>
                    ) : null}
                    <Text style={isRequestsView ? styles.headerSubTitle : styles.headerTitle}>
                        {isRequestsView
                            ? 'Requests'
                            : activeTab === 'notifications'
                              ? 'Activity'
                              : activeTab === 'insights'
                                ? 'Insights'
                                : 'Messages'}
                    </Text>
                    {!isRequestsView ? (
                        <TouchableOpacity
                            onPress={() => navigateRoot('Settings')}
                            style={styles.headerMuteBtn}
                            hitSlop={10}
                            accessibilityLabel="Inbox notification settings"
                        >
                            <Icon name="notifications-outline" size={20} color="#7E828A" />
                        </TouchableOpacity>
                    ) : null}
                </View>

                <TouchableOpacity
                    onPress={() =>
                        openComposeSheet(activeTab === 'groups' ? 'create_group' : 'new_message')
                    }
                    style={styles.headerComposeBtn}
                    hitSlop={10}
                    accessibilityLabel="New message"
                >
                    <Icon name="create-outline" size={24} color="#F3F5F7" />
                </TouchableOpacity>
            </View>

            {loadError ? (
                <View style={styles.loadErrorBanner}>
                    <Text style={styles.loadErrorTitle}>Could not load inbox</Text>
                    <Text style={styles.loadErrorText}>{loadError}</Text>
                </View>
            ) : null}

            {/* Search bar + Threads capsule filter strip directly under Messages */}
            <View style={styles.inboxTopStack}>
                <View style={styles.searchBarWrap}>
                    <Icon name="search-outline" size={18} color="#7E828A" />
                    <TextInput
                        style={styles.searchInput}
                        value={searchQuery}
                        onChangeText={setSearchQuery}
                        placeholder="Search"
                        placeholderTextColor="#7E828A"
                        returnKeyType="search"
                        autoCorrect={false}
                    />
                    {searchQuery.length > 0 ? (
                        <TouchableOpacity
                            onPress={() => setSearchQuery('')}
                            hitSlop={8}
                            accessibilityLabel="Clear search"
                        >
                            <Icon name="close-circle" size={17} color="#7E828A" />
                        </TouchableOpacity>
                    ) : null}
                </View>

                <View style={styles.filterPillsRow}>
                    <TouchableOpacity
                        onPress={() => setFilterSheetVisible(true)}
                        style={[
                            styles.filterIconPill,
                            (isFilterPredicateActive || activeTab === 'insights') &&
                                styles.filterPillActive,
                        ]}
                        activeOpacity={0.78}
                        accessibilityLabel="Filter messages and Insights"
                    >
                        <Icon
                            name="filter-outline"
                            size={15}
                            color={
                                isFilterPredicateActive || activeTab === 'insights'
                                    ? '#F3F5F7'
                                    : '#C8CBD0'
                            }
                        />
                        {isFilterPredicateActive || activeTab === 'insights' || unseenInsightsCount > 0 ? (
                            <View style={styles.filterActiveDot} />
                        ) : null}
                    </TouchableOpacity>

                    <TouchableOpacity
                        onPress={() => {
                            setActiveTab('messages');
                            if (messageFilter === 'requests') setMessageFilter('all');
                        }}
                        style={[
                            styles.filterPill,
                            activeTab === 'messages' &&
                                messageFilter !== 'requests' &&
                                styles.filterPillActive,
                        ]}
                        activeOpacity={0.78}
                    >
                        <Text
                            numberOfLines={1}
                            style={[
                                styles.filterPillText,
                                activeTab === 'messages' &&
                                    messageFilter !== 'requests' &&
                                    styles.filterPillTextActive,
                            ]}
                        >
                            Inbox
                        </Text>
                        {unreadMessages > 0 ? (
                            <View style={styles.badge}>
                                <Text style={styles.badgeText}>
                                    {unreadMessages > 9 ? '9+' : unreadMessages}
                                </Text>
                            </View>
                        ) : null}
                    </TouchableOpacity>

                    <TouchableOpacity
                        onPress={() => setActiveTab('groups')}
                        style={[
                            styles.filterPill,
                            activeTab === 'groups' && styles.filterPillActive,
                        ]}
                        activeOpacity={0.78}
                    >
                        <Text
                            numberOfLines={1}
                            style={[
                                styles.filterPillText,
                                activeTab === 'groups' && styles.filterPillTextActive,
                            ]}
                        >
                            Groups
                        </Text>
                        {unreadGroups > 0 || pendingInvites.length > 0 ? (
                            <View style={styles.badge}>
                                <Text style={styles.badgeText}>
                                    {unreadGroups + pendingInvites.length > 9
                                        ? '9+'
                                        : unreadGroups + pendingInvites.length}
                                </Text>
                            </View>
                        ) : null}
                    </TouchableOpacity>

                    <TouchableOpacity
                        onPress={() => {
                            setActiveTab('messages');
                            setMessageFilter('requests');
                        }}
                        style={[
                            styles.filterPill,
                            isRequestsView && styles.filterPillActive,
                        ]}
                        activeOpacity={0.78}
                    >
                        <Text
                            numberOfLines={1}
                            style={[
                                styles.filterPillText,
                                isRequestsView && styles.filterPillTextActive,
                            ]}
                        >
                            Requests
                        </Text>
                        {queriedRequestItems.length > 0 ? (
                            <View style={styles.badge}>
                                <Text style={styles.badgeText}>
                                    {queriedRequestItems.length > 9
                                        ? '9+'
                                        : queriedRequestItems.length}
                                </Text>
                            </View>
                        ) : null}
                    </TouchableOpacity>

                    <TouchableOpacity
                        onPress={() => setActiveTab('notifications')}
                        style={[
                            styles.filterPill,
                            activeTab === 'notifications' && styles.filterPillActive,
                        ]}
                        activeOpacity={0.78}
                    >
                        <Text
                            numberOfLines={1}
                            style={[
                                styles.filterPillText,
                                activeTab === 'notifications' && styles.filterPillTextActive,
                            ]}
                        >
                            Activity
                        </Text>
                        {unreadNotifications > 0 ? (
                            <View style={styles.badge}>
                                <Text style={styles.badgeText}>
                                    {unreadNotifications > 99 ? '99+' : unreadNotifications}
                                </Text>
                            </View>
                        ) : null}
                    </TouchableOpacity>
                </View>

                {isFilterPredicateActive ? (
                    <View style={styles.activeFilterBar}>
                        <Text style={styles.activeFilterLabel}>
                            Showing{' '}
                            {messageFilter === 'unread'
                                ? 'Unread'
                                : messageFilter === 'unanswered'
                                  ? 'Unanswered'
                                  : 'Pinned'}
                        </Text>
                        <TouchableOpacity
                            onPress={() => setMessageFilter('all')}
                            hitSlop={8}
                        >
                            <Text style={styles.activeFilterReset}>Reset</Text>
                        </TouchableOpacity>
                    </View>
                ) : activeTab === 'insights' ? (
                    <View style={styles.activeFilterBar}>
                        <Text style={styles.activeFilterLabel}>Viewing Story Insights</Text>
                        <TouchableOpacity
                            onPress={() => setActiveTab('messages')}
                            hitSlop={8}
                        >
                            <Text style={styles.activeFilterReset}>Back to Inbox</Text>
                        </TouchableOpacity>
                    </View>
                ) : null}
            </View>

            {/* Content */}
            {activeTab === 'notifications' ? (
                <RNFlatList
                    key="notifications"
                    style={styles.listFlex}
                    data={filteredNotificationRows}
                    keyExtractor={(row) => (row.kind === 'header' ? row.id : row.item.id)}
                    keyboardShouldPersistTaps="handled"
                    removeClippedSubviews={false}
                    contentContainerStyle={styles.notificationListContent}
                    refreshControl={
                        <RefreshControl
                            refreshing={refreshing}
                            onRefresh={() => { void refreshData(); }}
                            tintColor="#FFFFFF"
                        />
                    }
                    ListHeaderComponent={
                        <View>
                            {pendingInvites.length > 0 ? (
                                <View style={styles.pendingInvitesWrap}>
                                    <Text style={styles.notificationSectionHeader}>Group invites</Text>
                                    {pendingInvites.map((invite) => {
                                        const inviterHandle = pendingInviteInviterHandle(invite);
                                        const groupName = pendingInviteGroupName(invite);
                                        return (
                                            <View key={invite.id} style={[styles.item, styles.groupInviteCard]}>
                                                <View style={styles.groupInviteTop}>
                                                    <Avatar
                                                        src={
                                                            invite.inviter?.avatar_url ||
                                                            (inviterHandle ? getAvatarForHandle(inviterHandle) : undefined)
                                                        }
                                                        name={invite.inviter?.display_name || inviterHandle || groupName}
                                                        size={ox(40)}
                                                        cornerRadius={ox(12)}
                                                    />
                                                    <View style={styles.itemContent}>
                                                        <Text style={styles.itemTitle} numberOfLines={1}>
                                                            {invite.inviter?.display_name || inviterHandle || 'Someone'}
                                                        </Text>
                                                        {inviterHandle ? (
                                                            <Text style={styles.itemMessage} numberOfLines={1}>{inviterHandle}</Text>
                                                        ) : null}
                                                        <Text style={styles.itemMessage}>invited you to join</Text>
                                                        <Text style={styles.groupInviteName} numberOfLines={2}>{groupName}</Text>
                                                    </View>
                                                </View>
                                                {renderInviteButtons(invite.id)}
                                            </View>
                                        );
                                    })}
                                </View>
                            ) : null}
                            {unreadNotifications > 0 ? (
                                <View style={styles.listActionRow}>
                                    <TouchableOpacity onPress={handleMarkAllRead}>
                                        <Text style={styles.headerActionText}>Mark all as read</Text>
                                    </TouchableOpacity>
                                </View>
                            ) : null}
                        </View>
                    }
                    renderItem={({ item: entry }) => {
                        if (entry.kind === 'header') {
                            return <Text style={styles.notificationSectionHeader}>{entry.label}</Text>;
                        }
                        const item = entry.item;
                        const inviteId = item.type === 'group_invite' ? item.chatGroupInviteId : undefined;
                        if (item.type === 'group_invite') {
                            const invite = groupInvitePresentation(item);
                            const canRespond = !!inviteId && (!item.inviteStatus || item.inviteStatus === 'pending');
                            const card = (
                                <View style={[styles.item, styles.groupInviteCard, !item.read && styles.itemUnread]}>
                                    <View style={styles.groupInviteTop}>
                                        <View style={styles.itemIcon}>
                                            <View style={styles.notificationAvatarWrap}>
                                                <Avatar
                                                    src={item.fromAvatarUrl || dmAvatarMap[item.fromHandle] || getAvatarForHandle(item.fromHandle)}
                                                    name={invite.title}
                                                    size={ox(40)}
                                                    cornerRadius={ox(12)}
                                                />
                                                <View style={styles.notificationTypeBadge}>
                                                    <Icon name={getNotificationIcon(item)} size={ox(10)} color="#111827" />
                                                </View>
                                                {!item.read ? <View style={styles.unreadDot} pointerEvents="none" /> : null}
                                            </View>
                                        </View>
                                        <View style={styles.itemContent}>
                                            <Text style={styles.itemTitle} numberOfLines={1}>{invite.title}</Text>
                                            {invite.showHandle ? (
                                                <Text style={styles.itemMessage} numberOfLines={1}>{invite.handle}</Text>
                                            ) : null}
                                            <Text style={styles.itemMessage} numberOfLines={1}>invited you to join</Text>
                                            <Text style={styles.groupInviteName} numberOfLines={2}>{invite.groupName}</Text>
                                            <Text style={styles.itemTime}>{timeAgo(item.timestamp)}</Text>
                                        </View>
                                        <View style={styles.itemTrailing}>
                                            <View style={styles.notifKindChip}>
                                                <Text style={styles.notifKindChipText}>{notificationKindLabel(item)}</Text>
                                            </View>
                                            {!item.id.startsWith('conv-notif-') && (
                                                <TouchableOpacity
                                                    onPress={() =>
                                                        setInboxAlert({
                                                            title: 'Delete notification',
                                                            message: 'Remove this notification?',
                                                            icon: 'alert',
                                                            showCancelButton: true,
                                                            cancelButtonText: 'Cancel',
                                                            confirmButtonText: 'Delete',
                                                            confirmDestructive: true,
                                                            onConfirm: () => {
                                                                void handleDeleteNotification(item.id);
                                                            },
                                                        })
                                                    }
                                                    style={styles.rowActionIcon}
                                                    hitSlop={8}
                                                >
                                                    <Icon name="trash-outline" size={ox(18)} color="#9CA3AF" />
                                                </TouchableOpacity>
                                            )}
                                        </View>
                                    </View>
                                    {canRespond ? renderInviteButtons(inviteId) : null}
                                </View>
                            );
                            if (!inviteId) return card;
                            return (
                                <FadeCollapseRow
                                    exiting={exitingInviteId === inviteId}
                                    onExited={() => {
                                        finishInviteExit(inviteId);
                                    }}
                                >
                                    {card}
                                </FadeCollapseRow>
                            );
                        }
                        const requester = item.type === 'follow_request' ? followRequestIdentity(item) : null;
                        const row = (
                        <Pressable
                            onPress={() => handleNotificationPress(item)}
                            style={({ pressed }) => [
                                styles.item,
                                !item.read && styles.itemUnread,
                                pressed && styles.itemPressed,
                            ]}
                        >
                            <View style={styles.itemIcon}>
                                <View style={styles.notificationAvatarWrap}>
                                    <Avatar
                                        src={item.fromAvatarUrl || dmAvatarMap[item.fromHandle] || getAvatarForHandle(item.fromHandle)}
                                        name={item.fromDisplayName || item.fromHandle}
                                        size={ox(40)}
                                        cornerRadius={ox(12)}
                                    />
                                    <View style={styles.notificationTypeBadge}>
                                        <Icon
                                            name={getNotificationIcon(item)}
                                            size={ox(10)}
                                            color="#111827"
                                        />
                                    </View>
                                    {!item.read ? <View style={styles.unreadDot} pointerEvents="none" /> : null}
                                </View>
                            </View>
                            <View style={styles.itemContent}>
                                {requester ? (
                                    <View>
                                        <Text style={styles.itemTitle} numberOfLines={1}>
                                            {requester.title}
                                        </Text>
                                        {requester.showHandle ? (
                                            <Text style={styles.itemMessage} numberOfLines={1}>
                                                {requester.handle}
                                            </Text>
                                        ) : null}
                                        <Text style={styles.itemMessage} numberOfLines={2}>
                                            wants to follow you
                                        </Text>
                                        {requester.isPrivate ? (
                                            <Text style={styles.followRequestPrivate} numberOfLines={1}>
                                                Private profile
                                            </Text>
                                        ) : null}
                                    </View>
                                ) : (
                                    <>
                                        <Text style={styles.itemTitle} numberOfLines={1}>
                                            {item.groupName || item.fromHandle}
                                        </Text>
                                        <Text style={styles.itemMessage} numberOfLines={2}>
                                            {formatNotificationMessage(item)}
                                        </Text>
                                    </>
                                )}
                                {!!item.storyId && unavailableStoryIds.has(item.storyId) && (
                                    <View style={styles.storyUnavailableChip}>
                                        <Text style={styles.storyUnavailableChipText}>Story unavailable</Text>
                                    </View>
                                )}
                                <Text style={styles.itemTime}>{timeAgo(item.timestamp)}</Text>
                                {item.type === 'follow_request' && (
                                    <View style={styles.followRequestActions}>
                                        <TouchableOpacity
                                            style={[styles.followRequestBtn, styles.followRequestViewBtn]}
                                            disabled={!item.fromHandle}
                                            onPress={() => openRequesterProfile(item.fromHandle)}
                                        >
                                            <Text style={styles.followRequestViewText}>View profile</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            style={[styles.followRequestBtn, styles.followRequestAcceptBtn]}
                                            onPress={() => { void handleAcceptFollowRequest(item); }}
                                        >
                                            <Text style={styles.followRequestAcceptText}>Accept</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            style={[styles.followRequestBtn, styles.followRequestDenyBtn]}
                                            onPress={() => { void handleDenyFollowRequest(item); }}
                                        >
                                            <Text style={styles.followRequestDenyText}>Deny</Text>
                                        </TouchableOpacity>
                                    </View>
                                )}
                                {item.type === 'group_invite' && !!item.chatGroupInviteId && (
                                    renderInviteButtons(item.chatGroupInviteId)
                                )}
                            </View>
                            {!!item.storyId && !unavailableStoryIds.has(item.storyId) && !!item.imageUrl && (
                                <TouchableOpacity
                                    style={styles.storyThumbWrap}
                                    onPress={() => { void handleNotificationPress(item); }}
                                    onLongPress={() => openStoryThumbActions(item)}
                                    delayLongPress={280}
                                    activeOpacity={0.85}
                                >
                                    {canRenderStoryThumb(item.imageUrl) ? (
                                        <Image source={{ uri: item.imageUrl }} style={styles.storyThumbImage} resizeMode="cover" />
                                    ) : (
                                        <View style={styles.storyThumbFallback}>
                                            <Icon name="play" size={ox(14)} color="#E5E7EB" />
                                        </View>
                                    )}
                                </TouchableOpacity>
                            )}
                            <View style={styles.itemTrailing}>
                                <View style={styles.notifKindChip}>
                                    <Text style={styles.notifKindChipText}>
                                        {notificationKindLabel(item)}
                                    </Text>
                                </View>
                                {!item.id.startsWith('conv-notif-') && (
                                    <TouchableOpacity
                                        onPress={() =>
                                            setInboxAlert({
                                                title: 'Delete notification',
                                                message: 'Remove this notification?',
                                                icon: 'alert',
                                                showCancelButton: true,
                                                cancelButtonText: 'Cancel',
                                                confirmButtonText: 'Delete',
                                                confirmDestructive: true,
                                                onConfirm: () => {
                                                    void handleDeleteNotification(item.id);
                                                },
                                            })
                                        }
                                        style={styles.rowActionIcon}
                                        hitSlop={8}
                                    >
                                        <Icon name="trash-outline" size={ox(18)} color="#9CA3AF" />
                                    </TouchableOpacity>
                                )}
                            </View>
                        </Pressable>
                        );
                        if (!inviteId) return row;
                        return (
                            <FadeCollapseRow
                                exiting={exitingInviteId === inviteId}
                                onExited={() => {
                                    finishInviteExit(inviteId);
                                }}
                            >
                                {row}
                            </FadeCollapseRow>
                        );
                    }}
                    ListEmptyComponent={renderEmptyCard({
                        icon: 'notifications-outline',
                        title: normalizedSearch ? 'No matching activity' : 'No activity yet',
                        subtitle: normalizedSearch
                            ? 'Try another search term to find replies, mentions, or invites.'
                            : 'Likes, replies, follows, and group invites will show up here.',
                        ctaLabel: normalizedSearch ? 'Clear search' : undefined,
                        onCtaPress: normalizedSearch ? () => setSearchQuery('') : undefined,
                    })}
                />
            ) : activeTab === 'insights' ? (
                <FlatList
                    key="insights"
                    data={actionableInsights}
                    keyExtractor={(item) => item.storyId}
                    ListHeaderComponent={
                        actionableInsights.length > 0 ? (
                            <StoryInsightsOverview
                                stats={insightsOverview}
                                unseenCount={unseenInsightsCount}
                                onMarkAllSeen={markAllInsightsSeen}
                            />
                        ) : null
                    }
                    renderItem={({ item }) => {
                        const topReaction = item.reactions?.[0];
                        const primaryLiker = item.likers?.[0] || topReaction?.userHandle;
                        const primaryReply = item.replies?.[0];
                        const primaryViewer = item.viewers?.[0];
                        const primaryHandle =
                            primaryReply?.userHandle || primaryLiker || primaryViewer;
                        const storyLabel = item.text?.trim()
                            ? item.text.length > 36
                                ? `${item.text.slice(0, 36)}…`
                                : item.text
                            : item.mediaType === 'video'
                              ? 'Video story'
                              : item.mediaUrl
                                ? 'Photo story'
                                : 'Your story';
                        const reactionCount = item.reactions?.length || 0;
                        const replyCount = item.replies?.length || 0;
                        const rowStats = storyInsightRowStats(item);

                        let activityLine: React.ReactNode = 'New story activity';
                        if (replyCount > 0 && primaryReply) {
                            activityLine = (
                                <>
                                    <Text style={styles.itemMessageStrong}>{primaryReply.userHandle}</Text>
                                    {replyCount > 1 ? ` and ${replyCount - 1} others replied` : ' replied to your story'}
                                    {primaryReply.text ? `: “${primaryReply.text.slice(0, 40)}${primaryReply.text.length > 40 ? '…' : ''}”` : ''}
                                </>
                            );
                        } else if (reactionCount > 0 && topReaction) {
                            activityLine = (
                                <>
                                    <Text style={styles.itemMessageStrong}>{topReaction.userHandle}</Text>
                                    {reactionCount > 1
                                        ? ` and ${reactionCount - 1} others reacted ${topReaction.emoji}`
                                        : ` reacted ${topReaction.emoji} to your story`}
                                </>
                            );
                        } else if (item.likes > 0 && primaryLiker) {
                            activityLine = (
                                <>
                                    <Text style={styles.itemMessageStrong}>{primaryLiker}</Text>
                                    {item.likes > 1 ? ` and ${item.likes - 1} others liked your story` : ' liked your story'}
                                </>
                            );
                        } else if (item.views > 0) {
                            activityLine = (
                                <>
                                    Viewed by{' '}
                                    <Text style={styles.itemMessageStrong}>{primaryViewer || 'people'}</Text>
                                    {item.views > 1 ? ` and ${item.views - 1} others` : ''}
                                </>
                            );
                        }

                        return (
                        <TouchableOpacity
                            onPress={() => {
                                markInsightSeen(item.storyId);
                                // Instagram: open the story that got the activity.
                                navigation.navigate('Stories', {
                                    openUserHandle: user?.handle,
                                    openStoryId: item.storyId,
                                });
                            }}
                            style={[
                                styles.item,
                                item.storyId && !seenInsightIds.has(item.storyId) ? styles.itemUnread : null,
                            ]}
                        >
                            {item.mediaUrl && item.mediaType !== 'video' ? (
                                <Image source={{ uri: item.mediaUrl }} style={styles.insightThumb} />
                            ) : item.text?.trim() ? (
                                <View style={styles.insightThumbText}>
                                    <Text style={styles.insightThumbTextInner} numberOfLines={3}>
                                        {item.text.trim()}
                                    </Text>
                                </View>
                            ) : (
                                <View style={styles.insightThumbFallback}>
                                    <Icon name="images-outline" size={ox(18)} color="#9CA3AF" />
                                </View>
                            )}
                            <View style={styles.itemContent}>
                                <View style={styles.itemHeader}>
                                    <Text style={styles.itemTitle} numberOfLines={1}>{storyLabel}</Text>
                                    <Text style={styles.itemTime}>
                                        {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                    </Text>
                                </View>
                                <Text style={styles.itemMessage} numberOfLines={2}>
                                    {activityLine}
                                </Text>
                                <View style={styles.insightMetricRow}>
                                    <View style={styles.insightMetricBadge}>
                                        <Text style={styles.insightMetricBadgeText}>{rowStats.views} views</Text>
                                    </View>
                                    <View style={styles.insightMetricBadge}>
                                        <Text style={styles.insightMetricBadgeText}>{rowStats.completionRate}% done</Text>
                                    </View>
                                    {rowStats.directShares > 0 ? (
                                        <View style={styles.insightMetricBadge}>
                                            <Text style={styles.insightMetricBadgeText}>
                                                {rowStats.directShares} direct
                                            </Text>
                                        </View>
                                    ) : null}
                                </View>
                                {(reactionCount > 1 || (item.likers?.length || 0) > 1) ? (
                                    <TouchableOpacity
                                        onPress={() =>
                                            openLikersList(
                                                item.reactions?.length
                                                    ? item.reactions.map((r) => `${r.emoji} ${r.userHandle}`)
                                                    : item.likers || [],
                                            )
                                        }
                                        hitSlop={8}
                                    >
                                        <Text style={styles.itemMessageLink}>See who reacted</Text>
                                    </TouchableOpacity>
                                ) : primaryHandle ? (
                                    <TouchableOpacity
                                        onPress={() => {
                                            if (replyCount > 0 && primaryReply) {
                                                navigateToMessages({ handle: primaryReply.userHandle });
                                                return;
                                            }
                                            navigation.navigate('ViewProfile', { handle: primaryHandle });
                                        }}
                                        hitSlop={8}
                                    >
                                        <Text style={styles.itemMessageLink}>
                                            {replyCount > 0 ? 'Open reply in Messages' : 'View profile'}
                                        </Text>
                                    </TouchableOpacity>
                                ) : null}
                            </View>
                        </TouchableOpacity>
                    );}}
                    ListEmptyComponent={renderEmptyCard({
                        icon: 'sparkles-outline',
                        title: 'No Short activity yet',
                        subtitle:
                            'Replies and reactions from other people appear in Messages. Insights summarize activity on your Shorts.',
                    })}
                />
            ) : activeTab === 'groups' ? (
                <FlatList
                    key="groups"
                    style={styles.listFlex}
                    extraData={storyViewedVersion}
                    data={groupMessages}
                    keyExtractor={(item, idx) => `group-${item.chatGroupId || idx}`}
                    refreshControl={
                        <RefreshControl
                            refreshing={refreshing}
                            onRefresh={() => { void refreshData(); }}
                            tintColor="#FFFFFF"
                        />
                    }
                    ListHeaderComponent={
                        pendingInvites.length > 0 ? (
                            <View style={styles.pendingInvitesWrap}>
                                <Text style={styles.sectionHeader}>Pending Group Invites</Text>
                                {pendingInvites.map((invite) => {
                                    const inviterHandle = pendingInviteInviterHandle(invite);
                                    const groupName = pendingInviteGroupName(invite);
                                    return (
                                        <FadeCollapseRow
                                            key={invite.id}
                                            exiting={exitingInviteId === invite.id}
                                            onExited={() => finishInviteExit(invite.id)}
                                        >
                                        <View style={styles.pendingInviteCard}>
                                            <Avatar
                                                src={
                                                    invite.inviter?.avatar_url ||
                                                    (inviterHandle ? getAvatarForHandle(inviterHandle) : undefined)
                                                }
                                                name={invite.inviter?.display_name || inviterHandle || groupName}
                                                size={ox(40)}
                                                cornerRadius={ox(12)}
                                            />
                                            <View style={styles.itemContent}>
                                                <Text style={styles.itemTitle} numberOfLines={1}>
                                                    {groupName}
                                                </Text>
                                                <Text style={styles.itemMessage} numberOfLines={2}>
                                                    {inviterHandle
                                                        ? `@${inviterHandle} invited you to join`
                                                        : 'You were invited to join this group'}
                                                </Text>
                                                {renderInviteButtons(invite.id)}
                                            </View>
                                        </View>
                                        </FadeCollapseRow>
                                    );
                                })}
                                {groupMessages.length > 0 ? (
                                    <Text style={styles.sectionHeader}>Your groups</Text>
                                ) : null}
                            </View>
                        ) : null
                    }
                    renderItem={({ item }) => renderConversationRow(item)}
                    ListEmptyComponent={
                        pendingInvites.length > 0
                            ? renderEmptyCard({
                                  icon: 'people-outline',
                                  title: 'Accept an invite above',
                                  subtitle: 'Join a pending group invite to start chatting together.',
                              })
                            : renderEmptyCard({
                                  icon: 'people-outline',
                                  title: normalizedSearch ? 'No groups found' : 'No group chats yet',
                                  subtitle: normalizedSearch
                                      ? 'Try a different group name or start a new group chat.'
                                      : 'Start a group chat to share clips and talk with people in one thread.',
                                  ctaLabel: normalizedSearch ? 'Clear search' : 'Create group chat',
                                  onCtaPress: normalizedSearch
                                      ? () => setSearchQuery('')
                                      : () => openComposeSheet('create_group'),
                                  primaryCta: !normalizedSearch,
                              })
                    }
                />
            ) : (
                <>
                <FlatList
                    key={`messages-${messageFilter}`}
                    style={styles.listFlex}
                    extraData={storyViewedVersion}
                    data={
                        showMessageSections
                            ? [...pinnedSection, ...regularSection]
                            : messagesTabItems
                    }
                    keyExtractor={(item, idx) => inboxConversationRowId(item) || String(idx)}
                    ListHeaderComponent={renderStoriesRailHeader}
                    refreshControl={
                        <RefreshControl
                            refreshing={refreshing}
                            onRefresh={() => { void refreshData(); }}
                            tintColor="#F3F5F7"
                        />
                    }
                    renderItem={({ item, index }) => {
                        const showPinnedHeader =
                            showMessageSections && index === 0 && pinnedSection.length > 0 && item.isPinned;
                        const showRegularHeader =
                            showMessageSections &&
                            pinnedSection.length === index &&
                            regularSection.length > 0 &&
                            !item.isPinned;

                        return (
                            <View style={{ width: '100%' }}>
                                {showPinnedHeader ? <Text style={styles.sectionHeader}>Pinned</Text> : null}
                                {showRegularHeader && pinnedSection.length > 0 ? (
                                    <Text style={styles.sectionHeader}>Messages</Text>
                                ) : null}
                                {renderConversationRow(item)}
                            </View>
                        );
                    }}
                    ListEmptyComponent={
                        loadError
                            ? renderEmptyCard({
                                  icon: 'alert-circle-outline',
                                  title: 'Could not load inbox',
                                  subtitle: loadError,
                                  ctaLabel: 'Try again',
                                  onCtaPress: () => {
                                      void refreshData();
                                  },
                              })
                            : isRequestsView
                              ? renderEmptyCard({
                                    icon: 'paper-plane-outline',
                                    title: 'No message requests yet',
                                    subtitle:
                                        "Messages from people you don't follow will appear here.",
                                    ctaLabel: 'Back to Inbox',
                                    onCtaPress: () => setMessageFilter('all'),
                                })
                              : isFilterPredicateActive || normalizedSearch
                                ? renderEmptyCard({
                                      icon: 'search-outline',
                                      title: 'No matching chats',
                                      subtitle: normalizedSearch
                                          ? `No conversations matched "${searchQuery.trim()}".`
                                          : 'Nothing matches this filter right now.',
                                      ctaLabel: 'Clear filter',
                                      onCtaPress: () => {
                                          setSearchQuery('');
                                          setMessageFilter('all');
                                      },
                                  })
                                : renderEmptyCard({
                                      icon: 'paper-plane-outline',
                                      title: 'No messages yet',
                                      subtitle:
                                          'Start a direct conversation or create a group chat with people you follow.',
                                      ctaLabel: 'New message',
                                      onCtaPress: () => openComposeSheet('new_message'),
                                      primaryCta: true,
                                  })
                    }
                />
                </>
            )}

            {/* Threads-style filter popover modal */}
            <Modal
                visible={filterSheetVisible}
                transparent
                animationType="fade"
                statusBarTranslucent
                onRequestClose={() => setFilterSheetVisible(false)}
            >
                <Pressable
                    style={styles.filterModalBackdrop}
                    onPress={() => setFilterSheetVisible(false)}
                >
                    <Pressable
                        style={styles.filterSheetCard}
                        onPress={(e) => e.stopPropagation()}
                    >
                        <View style={styles.filterSheetHandle} />
                        <Text style={styles.filterSheetTitle}>Filter messages</Text>
                        {(
                            [
                                { key: 'all', label: 'All', count: mainInboxBaseItems.length },
                                { key: 'unread', label: 'Unread', count: unreadFilterCount },
                                { key: 'unanswered', label: 'Unanswered', count: unansweredFilterCount },
                                { key: 'pinned', label: 'Pinned', count: pinnedFilterCount },
                            ] as const
                        ).map((opt) => {
                            const selected = messageFilter === opt.key;
                            return (
                                <TouchableOpacity
                                    key={opt.key}
                                    style={styles.filterOptionRow}
                                    activeOpacity={0.75}
                                    onPress={() => {
                                        setActiveTab('messages');
                                        setMessageFilter(opt.key);
                                        setFilterSheetVisible(false);
                                    }}
                                >
                                    <View style={styles.filterOptionLeft}>
                                        <Text
                                            style={[
                                                styles.filterOptionLabel,
                                                selected && styles.filterOptionLabelActive,
                                            ]}
                                        >
                                            {opt.label}
                                        </Text>
                                        {opt.count > 0 ? (
                                            <Text style={styles.filterOptionCount}>{opt.count}</Text>
                                        ) : null}
                                    </View>
                                    <View
                                        style={[
                                            styles.filterRadio,
                                            selected && styles.filterRadioSelected,
                                        ]}
                                    >
                                        {selected ? (
                                            <Icon name="checkmark" size={14} color="#101010" />
                                        ) : null}
                                    </View>
                                </TouchableOpacity>
                            );
                        })}
                        <View style={styles.filterSheetDivider} />
                        <TouchableOpacity
                            style={styles.filterOptionRow}
                            activeOpacity={0.75}
                            onPress={() => {
                                setActiveTab('insights');
                                setFilterSheetVisible(false);
                            }}
                        >
                            <View style={styles.filterOptionLeft}>
                                <Icon name="bar-chart-outline" size={17} color="#C8CBD0" />
                                <Text
                                    style={[
                                        styles.filterOptionLabel,
                                        activeTab === 'insights' && styles.filterOptionLabelActive,
                                    ]}
                                >
                                    Story Insights
                                </Text>
                                {unseenInsightsCount > 0 ? (
                                    <Text style={styles.filterOptionCount}>{unseenInsightsCount}</Text>
                                ) : null}
                            </View>
                            <Icon name="chevron-forward" size={17} color="#7E828A" />
                        </TouchableOpacity>
                    </Pressable>
                </Pressable>
            </Modal>

            <InboxComposeSheet
                visible={composeVisible}
                initialMode={composeInitialMode}
                currentUserHandle={user?.handle}
                suggestedUsers={composeSuggestedUsers}
                onClose={() => setComposeVisible(false)}
                onSelectDirectUser={(handle) => {
                    setComposeVisible(false);
                    navigateToMessages({ handle });
                }}
                onGroupCreated={(group) => {
                    setComposeVisible(false);
                    void refreshData();
                    navigateToMessages({ chatGroupId: group.id, kind: 'group' });
                }}
            />

            <InboxChatInfoSheet
                visible={!!inboxChatInfo}
                conv={inboxChatInfo}
                avatarSrc={
                    inboxChatInfo && inboxChatInfo.kind !== 'group'
                        ? dmAvatarMap[inboxChatInfo.otherHandle] ||
                          inboxChatInfo.avatarUrl ||
                          getAvatarForHandle(inboxChatInfo.otherHandle)
                        : undefined
                }
                onClose={() => setInboxChatInfo(null)}
                onOpenChat={() => {
                    const c = inboxChatInfo;
                    setInboxChatInfo(null);
                    if (c) void openConversation(c);
                }}
                onViewProfile={
                    inboxChatInfo && inboxChatInfo.kind !== 'group'
                        ? () => {
                              const handle = inboxChatInfo.otherHandle;
                              setInboxChatInfo(null);
                              navigation.navigate('ViewProfile', { handle });
                          }
                        : undefined
                }
                onAcceptRequest={
                    inboxChatInfo?.isRequest
                        ? () => {
                              const c = inboxChatInfo;
                              setInboxChatInfo(null);
                              if (c) void handleAcceptRequest(c);
                          }
                        : undefined
                }
                onMarkRead={
                    inboxChatInfo && (inboxChatInfo.unread || 0) > 0
                        ? () => {
                              const c = inboxChatInfo;
                              setInboxChatInfo(null);
                              if (c) void handleMarkRead(c);
                          }
                        : undefined
                }
                onMarkUnread={
                    inboxChatInfo && inboxChatInfo.kind !== 'group' && !(inboxChatInfo.unread || 0)
                        ? () => {
                              const c = inboxChatInfo;
                              setInboxChatInfo(null);
                              if (c) void handleMarkUnread(c);
                          }
                        : undefined
                }
                onTogglePin={
                    inboxChatInfo && inboxChatInfo.kind !== 'group'
                        ? () => {
                              const c = inboxChatInfo;
                              setInboxChatInfo(null);
                              if (c) void handleTogglePin(c);
                          }
                        : undefined
                }
                onToggleMute={
                    inboxChatInfo && inboxChatInfo.kind !== 'group'
                        ? () => {
                              const c = inboxChatInfo;
                              setInboxChatInfo(null);
                              if (c) void handleToggleMute(c);
                          }
                        : undefined
                }
                onDeleteOrLeave={
                    inboxChatInfo
                        ? () => {
                              const c = inboxChatInfo;
                              setInboxChatInfo(null);
                              if (c) handleDeleteOrLeave(c);
                          }
                        : undefined
                }
            />
            <GazetteerAlertSheet
                visible={inboxAlert !== null}
                title={inboxAlert?.title ?? ''}
                message={inboxAlert?.message}
                icon={inboxAlert?.icon ?? 'alert'}
                confirmButtonText={inboxAlert?.confirmButtonText ?? 'OK'}
                cancelButtonText={inboxAlert?.cancelButtonText ?? 'Cancel'}
                showCancelButton={inboxAlert?.showCancelButton ?? false}
                confirmDestructive={inboxAlert?.confirmDestructive ?? false}
                onConfirm={() => {
                    const action = inboxAlert?.onConfirm;
                    setInboxAlert(null);
                    action?.();
                }}
                onDismiss={() => setInboxAlert(null)}
            />
        </GazetteerScreenShell>
    );
}

const styles = StyleSheet.create({
    pageShell: {
        backgroundColor: '#101010',
    },
    loadingShell: {
        flex: 1,
        alignItems: 'stretch',
        justifyContent: 'flex-start',
    },
    header: {
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 10,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    headerLeftGroup: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    headerBackBtn: {
        paddingRight: 2,
    },
    headerTitle: {
        fontSize: 27,
        fontWeight: '800',
        letterSpacing: -0.4,
        color: '#F3F5F7',
    },
    headerSubTitle: {
        fontSize: 20,
        fontWeight: '700',
        color: '#F3F5F7',
    },
    headerMuteBtn: {
        width: 32,
        height: 32,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerComposeBtn: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
    },
    searchBarWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: 16,
        marginBottom: 10,
        paddingHorizontal: 14,
        height: 44,
        borderRadius: 14,
        backgroundColor: '#1E1E1E',
        gap: 9,
    },
    searchInput: {
        flex: 1,
        color: '#F3F5F7',
        fontSize: 15,
        paddingVertical: 0,
    },
    filterPillsRow: {
        width: '100%',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 12,
        gap: 5,
        marginBottom: 8,
    },
    filterIconPill: {
        position: 'relative',
        width: 32,
        height: 32,
        borderRadius: 16,
        backgroundColor: '#101010',
        borderWidth: 1,
        borderColor: '#323333',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    filterActiveDot: {
        position: 'absolute',
        top: 5,
        right: 5,
        width: 5,
        height: 5,
        borderRadius: 2.5,
        backgroundColor: '#F3F5F7',
    },
    filterPill: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        height: 32,
        paddingHorizontal: 9,
        borderRadius: 999,
        backgroundColor: '#101010',
        borderWidth: 1,
        borderColor: '#323333',
        gap: 4,
    },
    filterPillActive: {
        backgroundColor: '#262626',
        borderColor: '#F3F5F7',
    },
    filterPillText: {
        fontSize: 12.5,
        fontWeight: '600',
        letterSpacing: -0.2,
        color: '#D5D8DC',
    },
    filterPillTextActive: {
        color: '#F3F5F7',
    },
    activeFilterBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingBottom: 6,
    },
    activeFilterLabel: {
        color: '#7E828A',
        fontSize: 12.5,
        fontWeight: '600',
    },
    activeFilterReset: {
        color: '#F3F5F7',
        fontSize: 12.5,
        fontWeight: '600',
    },
    headerRequests: {
        color: 'rgba(255, 255, 255, 0.62)',
        fontSize: ox(15),
        fontWeight: '600',
    },
    headerRequestsActive: {
        color: '#FFFFFF',
    },
    headerActionText: {
        color: '#FFFFFF',
        fontSize: ox(12),
        fontWeight: '500',
    },
    listActionRow: {
        alignItems: 'flex-end',
        paddingHorizontal: ox(12),
        paddingBottom: ox(8),
        paddingTop: ox(4),
    },
    listFlex: {
        flex: 1,
    },
    notificationListContent: {
        paddingHorizontal: ox(12),
        paddingBottom: ox(24),
        width: '100%',
    },
    inboxTopStack: {
        flexDirection: 'column',
        flexGrow: 0,
        flexShrink: 0,
        position: 'relative',
    },
    storiesRailWrap: {
        flexDirection: 'column',
        paddingTop: 6,
        paddingBottom: 10,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#202020',
    },
    storiesRail: {
        flexDirection: 'row',
        paddingHorizontal: ox(12),
        paddingBottom: ox(4),
        gap: ox(12),
        alignItems: 'flex-start',
    },
    storiesRailScroll: {
        flexGrow: 0,
        flexShrink: 0,
        height: ox(56) + ox(4) + ox(16),
    },
    storyRailItem: {
        width: ox(72),
        alignItems: 'center',
        gap: ox(4),
    },
    storyRing: {
        width: ox(56),
        height: ox(56),
        borderRadius: ox(28),
        padding: 2,
        alignItems: 'center',
        justifyContent: 'center',
    },
    storyRingInner: {
        width: '100%',
        height: '100%',
        borderRadius: 999,
        backgroundColor: '#000',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
    },
    storyRingSeen: {
        backgroundColor: STORY_RING_SEEN_COLOR,
    },
    storyRailLabel: {
        maxWidth: ox(72),
        fontSize: ox(11),
        lineHeight: ox(16),
        color: '#D1D5DB',
        textAlign: 'center',
    },
    tabs: {
        flexDirection: 'row',
        flexGrow: 0,
        flexShrink: 0,
        gap: ox(6),
        paddingHorizontal: ox(12),
        marginTop: 0,
        marginBottom: ox(10),
        backgroundColor: 'transparent',
        position: 'relative',
    },
    tab: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: ox(8),
        paddingHorizontal: ox(6),
        gap: ox(4),
        borderRadius: ox(16),
        backgroundColor: 'rgba(255, 255, 255, 0.06)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.15)',
    },
    tabActive: {
        backgroundColor: 'rgba(255, 255, 255, 0.22)',
        borderColor: '#FFFFFF',
    },
    tabText: {
        fontSize: ox(12),
        color: '#D1D5DB',
        fontWeight: '500',
    },
    tabTextActive: {
        color: '#FFFFFF',
        fontWeight: '600',
    },
    badge: {
        flexShrink: 0,
        backgroundColor: '#FFFFFF',
        borderRadius: ox(12),
        minWidth: ox(16),
        height: ox(16),
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: ox(4),
    },
    badgeText: {
        color: '#111827',
        fontSize: ox(9),
        fontWeight: '700',
    },
    groupInviteCard: {
        flexDirection: 'column',
        alignItems: 'stretch',
    },
    groupInviteTop: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: ox(10),
    },
    groupInviteName: {
        marginTop: ox(2),
        color: '#FFFFFF',
        fontSize: ox(15),
        fontWeight: '700',
    },
    item: {
        width: '100%',
        alignSelf: 'stretch',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: ox(12),
        marginHorizontal: 0,
        marginBottom: ox(8),
        borderRadius: 14,
        backgroundColor: '#181818',
        borderWidth: 1,
        borderColor: '#262626',
        gap: ox(10),
        minHeight: ox(72),
    },
    itemPressed: {
        opacity: 0.72,
        backgroundColor: 'rgba(255, 255, 255, 0.12)',
    },
    itemUnread: {
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
        borderLeftWidth: 4,
        borderLeftColor: '#10B981',
    },
    insightThumb: {
        width: ox(48),
        height: ox(48),
        borderRadius: ox(12),
        backgroundColor: '#1F2937',
    },
    insightThumbText: {
        width: ox(48),
        height: ox(48),
        borderRadius: ox(12),
        backgroundColor: '#1e3a5f',
        padding: ox(5),
        justifyContent: 'center',
    },
    insightThumbTextInner: {
        color: '#E5E7EB',
        fontSize: ox(8),
        lineHeight: ox(10),
        fontWeight: '600',
    },
    insightThumbFallback: {
        width: ox(48),
        height: ox(48),
        borderRadius: ox(12),
        backgroundColor: '#1F2937',
        alignItems: 'center',
        justifyContent: 'center',
    },
    insightMetricRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: ox(6),
        marginTop: ox(6),
    },
    insightMetricBadge: {
        borderRadius: ox(999),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
        backgroundColor: 'rgba(255,255,255,0.06)',
        paddingHorizontal: ox(8),
        paddingVertical: ox(3),
    },
    insightMetricBadgeText: {
        color: '#D1D5DB',
        fontSize: ox(10),
        fontWeight: '700',
    },
    itemMessageStrong: {
        color: '#FFFFFF',
        fontWeight: '700',
    },
    conversationRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: ox(6),
        paddingVertical: ox(10),
        marginHorizontal: ox(8),
        marginBottom: ox(2),
        borderRadius: ox(8),
        backgroundColor: '#070a12',
        gap: ox(10),
    },
    conversationRowUnread: {
        backgroundColor: 'rgba(255,255,255,0.04)',
    },
    conversationTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(6),
        minWidth: 0,
    },
    conversationMetaCol: {
        alignItems: 'flex-end',
        gap: ox(4),
        flexShrink: 0,
    },
    moreBtn: {
        padding: ox(6),
    },
    notificationSectionHeader: {
        color: '#9CA3AF',
        fontSize: ox(13),
        fontWeight: '700',
        paddingHorizontal: ox(4),
        paddingTop: ox(14),
        paddingBottom: ox(6),
    },
    sectionHeader: {
        color: '#9CA3AF',
        fontSize: ox(11),
        fontWeight: '600',
        letterSpacing: 0.6,
        textTransform: 'uppercase',
        paddingHorizontal: ox(14),
        paddingTop: ox(10),
        paddingBottom: ox(6),
    },
    requestBadgeText: {
        marginTop: ox(4),
        color: '#F8D26A',
        fontSize: ox(11),
        fontWeight: '700',
    },
    itemContent: {
        flex: 1,
        minWidth: 0,
        justifyContent: 'center',
    },
    itemTrailing: {
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 0,
        gap: ox(6),
    },
    itemHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: ox(4),
        gap: ox(8),
    },
    itemTitle: {
        fontSize: ox(13),
        fontWeight: '600',
        color: '#FFFFFF',
        flexShrink: 1,
    },
    itemMessage: {
        fontSize: ox(11),
        color: '#9CA3AF',
        marginTop: 1,
    },
    itemMessageLink: {
        color: '#7DD3FC',
        textDecorationLine: 'underline',
        fontWeight: '600',
    },
    itemTime: {
        fontSize: ox(10),
        color: '#9CA3AF',
    },
    itemIcon: {
        flexShrink: 0,
    },
    notifKindChip: {
        paddingHorizontal: ox(6),
        paddingVertical: ox(2),
        borderRadius: 999,
        backgroundColor: 'rgba(255,255,255,0.12)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.2)',
    },
    notifKindChipText: {
        color: 'rgba(255,255,255,0.85)',
        fontSize: ox(9),
        fontWeight: '700',
    },
    storyUnavailableChip: {
        alignSelf: 'flex-start',
        marginTop: ox(6),
        borderRadius: ox(6),
        borderWidth: 1,
        borderColor: 'rgba(239,68,68,0.3)',
        backgroundColor: 'rgba(239,68,68,0.1)',
        paddingHorizontal: ox(6),
        paddingVertical: ox(4),
    },
    storyUnavailableChipText: {
        color: '#FCA5A5',
        fontSize: ox(10),
    },
    notificationAvatarWrap: {
        position: 'relative',
    },
    notificationTypeBadge: {
        position: 'absolute',
        right: -2,
        bottom: -2,
        width: ox(18),
        height: ox(18),
        borderRadius: ox(9),
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 2,
        borderColor: '#101010',
    },
    followRequestPrivate: {
        marginTop: ox(2),
        color: '#F8D26A',
        fontSize: ox(11),
        fontWeight: '600',
    },
    followRequestActions: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: ox(8),
        marginTop: ox(8),
    },
    followRequestViewBtn: {
        backgroundColor: 'transparent',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.35)',
    },
    followRequestViewText: {
        color: '#FFFFFF',
        fontSize: ox(12),
        fontWeight: '700',
    },
    followRequestBtn: {
        borderRadius: ox(8),
        paddingHorizontal: ox(12),
        paddingVertical: ox(6),
        minWidth: ox(64),
        minHeight: ox(28),
        alignItems: 'center',
        justifyContent: 'center',
    },
    followRequestBtnDisabled: {
        opacity: 0.45,
    },
    followRequestAcceptBtn: {
        backgroundColor: '#FFFFFF',
    },
    followRequestDenyBtn: {
        backgroundColor: 'rgba(255,255,255,0.1)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.2)',
    },
    followRequestAcceptText: {
        color: '#111827',
        fontSize: ox(12),
        fontWeight: '700',
    },
    followRequestDenyText: {
        color: '#E5E7EB',
        fontSize: ox(12),
        fontWeight: '600',
    },
    storyThumbWrap: {
        width: ox(44),
        height: ox(56),
        borderRadius: ox(12),
        overflow: 'hidden',
        backgroundColor: '#111827',
    },
    storyThumbImage: {
        width: '100%',
        height: '100%',
    },
    storyThumbFallback: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    rowActionIcon: {
        paddingHorizontal: ox(6),
        paddingVertical: ox(4),
    },
    messageFiltersScroll: {
        flexGrow: 0,
        maxHeight: ox(44),
    },
    messageFiltersRow: {
        flexDirection: 'row',
        gap: ox(6),
        paddingHorizontal: ox(12),
        paddingVertical: ox(8),
        alignItems: 'center',
    },
    messageFilterChip: {
        borderRadius: ox(16),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.15)',
        backgroundColor: 'rgba(255, 255, 255, 0.06)',
        paddingHorizontal: ox(10),
        paddingVertical: ox(6),
        minHeight: ox(32),
        justifyContent: 'center',
    },
    messageFilterChipActive: {
        backgroundColor: 'rgba(255, 255, 255, 0.22)',
        borderColor: '#FFFFFF',
    },
    messageFilterChipText: {
        color: '#D1D5DB',
        fontSize: ox(10),
        fontWeight: '600',
    },
    messageFilterChipTextActive: {
        color: '#FFFFFF',
    },
    unreadDot: {
        position: 'absolute',
        left: -2,
        top: -2,
        width: 8,
        height: 8,
        borderRadius: ox(4),
        backgroundColor: '#10B981',
        zIndex: 2,
    },
    unreadBadge: {
        backgroundColor: '#FFFFFF',
        borderRadius: ox(10),
        minWidth: ox(18),
        height: ox(18),
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: ox(6),
    },
    unreadBadgeText: {
        color: '#111827',
        fontSize: ox(10),
        fontWeight: '700',
    },
    pendingInvitesWrap: {
        paddingBottom: ox(4),
    },
    pendingInviteCard: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        paddingHorizontal: ox(10),
        paddingVertical: ox(12),
        marginHorizontal: ox(6),
        marginBottom: ox(8),
        borderRadius: ox(12),
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.16)',
        gap: ox(10),
    },
    loadErrorBanner: {
        marginHorizontal: ox(16),
        marginBottom: ox(8),
        paddingHorizontal: ox(12),
        paddingVertical: ox(10),
        borderRadius: ox(12),
        backgroundColor: 'rgba(239, 68, 68, 0.16)',
        borderWidth: 1,
        borderColor: 'rgba(248, 113, 113, 0.35)',
    },
    loadErrorTitle: {
        color: '#FECACA',
        fontSize: ox(13),
        fontWeight: '700',
        marginBottom: ox(4),
    },
    loadErrorText: {
        color: 'rgba(254, 226, 226, 0.9)',
        fontSize: ox(12),
        lineHeight: ox(17),
    },
    emptyContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: ox(40),
    },
    emptyText: {
        fontSize: ox(14),
        color: '#7E828A',
        textAlign: 'center',
        lineHeight: ox(20),
        paddingHorizontal: ox(12),
    },
    emptyCardWrap: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 32,
        paddingTop: 72,
        paddingBottom: 48,
    },
    emptyIconCircle: {
        width: 64,
        height: 64,
        borderRadius: 32,
        backgroundColor: '#181818',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 18,
    },
    emptyHeadline: {
        color: '#F3F5F7',
        fontSize: 19,
        fontWeight: '700',
        textAlign: 'center',
        letterSpacing: -0.2,
    },
    emptySubtitle: {
        color: '#7E828A',
        fontSize: 14,
        lineHeight: 20,
        textAlign: 'center',
        marginTop: 8,
        maxWidth: 280,
    },
    emptyCtaBtn: {
        marginTop: 20,
        height: 36,
        paddingHorizontal: 18,
        borderRadius: 10,
        backgroundColor: '#101010',
        borderWidth: 1,
        borderColor: '#323333',
        alignItems: 'center',
        justifyContent: 'center',
    },
    emptyCtaBtnPrimary: {
        backgroundColor: '#F3F5F7',
        borderColor: '#F3F5F7',
    },
    emptyCtaText: {
        color: '#F3F5F7',
        fontSize: 14,
        fontWeight: '600',
    },
    emptyCtaTextPrimary: {
        color: '#101010',
        fontWeight: '700',
    },
    filterModalBackdrop: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.62)',
        justifyContent: 'flex-end',
    },
    filterSheetCard: {
        backgroundColor: '#181818',
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        borderTopWidth: 1,
        borderColor: '#2A2A2A',
        paddingHorizontal: 20,
        paddingTop: 10,
        paddingBottom: 32,
    },
    filterSheetHandle: {
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: '#3A3B3E',
        alignSelf: 'center',
        marginBottom: 14,
    },
    filterSheetTitle: {
        color: '#F3F5F7',
        fontSize: 16,
        fontWeight: '700',
        marginBottom: 10,
    },
    filterSheetDivider: {
        height: StyleSheet.hairlineWidth,
        backgroundColor: 'rgba(255, 255, 255, 0.1)',
        marginVertical: 6,
    },
    filterOptionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 14,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#262626',
    },
    filterOptionLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    filterOptionLabel: {
        color: '#D5D8DC',
        fontSize: 15,
        fontWeight: '500',
    },
    filterOptionLabelActive: {
        color: '#F3F5F7',
        fontWeight: '700',
    },
    filterOptionCount: {
        color: '#7E828A',
        fontSize: 13,
        fontWeight: '600',
    },
    filterRadio: {
        width: 22,
        height: 22,
        borderRadius: 11,
        borderWidth: 1.5,
        borderColor: '#4A4C50',
        alignItems: 'center',
        justifyContent: 'center',
    },
    filterRadioSelected: {
        backgroundColor: '#F3F5F7',
        borderColor: '#F3F5F7',
    },
});












