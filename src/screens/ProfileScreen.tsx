import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Pressable,
    FlatList,
    ActivityIndicator,
    Modal,
    KeyboardAvoidingView,
    ScrollView,
    TextInput,
    Share,
    Linking,
    Animated,
    Easing,
    Platform,
    DeviceEventEmitter,
    useWindowDimensions,
} from 'react-native';
import GazetteerScreenShell from '../components/GazetteerScreenShell.native';
import AccountTypeBadge from '../components/AccountTypeBadge.native';
import { navigateMainTab } from '../navigation/mainTabs';
import {
    chipActiveMagenta,
    chipActiveMagentaText,
    glassPanel,
    glassSearch,
    glassSurface,
    gazetteerHeader,
    profilePassportDivider,
    profilePassportChipBorder,
    profilePassportScrollInset,
    UCL_CANVAS_NAVY,
    UCL_SHEET_GRADIENT,
    UCL_SHEET_GRADIENT_LOCATIONS,
    UEFA_PASSPORT_GRADIENT,
    UEFA_PASSPORT_GRADIENT_LOCATIONS,
    UEFA_GLASS_BG,
    UEFA_GLASS_BORDER,
} from '../theme/gazetteerAmbientNative';
import Clipboard from '@react-native-clipboard/clipboard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PassportSheetCanvas from '../components/PassportSheetCanvas.native';
import GazetteerBottomSheetModal from '../components/GazetteerBottomSheetModal.native';
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { setActiveFeedVideoPostId } from '../utils/feedActiveVideoNative';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import { useAuth } from '../context/Auth';
import { resetRootToScreen } from '../navigation/rootNavigationRef';
import { fetchPostsByUser, getFollowedUsers, posts as catalogPosts } from '../api/posts';
import {
    getUserCollections,
    savePostToDefaultCollection,
    unsavePost,
} from '../api/collections';
import { getDrafts, deleteDraft, type Draft } from '../api/drafts';
import DraftsSheet from '../components/DraftsSheet.native';
import { getUnreadTotal } from '../api/messages';
import { getInboxUnreadPollMs } from '../utils/backgroundPollMs';
import { setProfilePrivacy, getEffectiveProfilePrivate } from '../api/privacy';
import { updateAuthProfile, sendPhoneVerificationCode, verifyPhoneVerificationCode, syncFirebasePhoneVerification, getCurrentUser, mapLaravelUserToAppFields, type FacebookMatchedFriend, matchContactPhones, fetchFollowers, fetchFollowing, removeFollower, fetchProfileViews } from '../api/client';
import {
    getProfileViewsLastSeenAt,
    profileViewsHaveUnseen,
} from '../utils/profileViewsSeenNative';
import {
    firebasePhoneErrorMessage,
    startFirebasePhoneSignIn,
    type FirebasePhoneConfirmation,
} from '../services/firebasePhoneAuth.native';
import { followOrRequest } from '../utils/followOrRequest';
import {
    buildSuggestedConnections,
    loadDismissedSuggestions,
    saveDismissedSuggestions,
} from '../utils/suggestedConnections';
import ViewProfileConnectionsModal, {
    type ConnectionRow,
    type ConnectionsScope,
} from '../components/ViewProfileConnectionsModal.native';
import type { Post, Collection } from '../types';
import CreateGroupModal from '../components/CreateGroupModal.native';
import MyFeedModal from '../components/MyFeedModal.native';
import GazetteerAlertSheet from '../components/GazetteerAlertSheet.native';
import ProfileGridThumb from '../components/ProfileGridThumb.native';
import ProfileGridPeekSheet, {
    openProfileGridInFullscreen,
    ProfileGridTapCell,
    type ProfileGridTapOrigin,
} from '../components/ProfileGridPeekSheet.native';
import ShareToStoriesModal from '../components/ShareToStoriesModal.native';
import FeedShareModal from '../components/FeedShareModal';
import CollectionCoverThumb from '../components/CollectionCoverThumb.native';
import ProfilePassportCards, { type ProfileCardId } from '../components/ProfilePassportCards.native';
import ProfileBioLink from '../components/ProfileBioLink.native';
import InAppLinkBrowserSheet from '../components/InAppLinkBrowserSheet.native';
import ProfilePictureModal from '../components/ProfilePictureModal.native';
import ProfileStoryRing from '../components/ProfileStoryRing.native';
import Avatar from '../components/Avatar.native';
import { useStoryRingState } from '../hooks/useHasActiveStories';
import CommentSafetyModal from '../components/CommentSafetyModal.native';
import AddToStorySheet from '../components/AddToStorySheet.native';
import {
    clearActiveStoryProbes,
    fetchStoryGroupByHandle,
    markStoryAsViewedLocal,
} from '../api/stories';
import { subscribeStoriesRefresh } from '../utils/storiesRefreshNative';
import { PushNotificationSettingsRow } from './SettingsScreen';
import {
    getNotificationPreferences,
    loadNotificationPreferences,
    saveNotificationPreferences,
    saveNotificationPreferencesAsync,
    resetNotificationPreferences,
    type NotificationPreferences,
} from '../services/notifications';
import { getRuntimeEnv, isLaravelApiEnabled } from '../config/runtimeEnv';
import { persistAuthToken } from '../utils/authTokenBridge';
import { getApiBaseUrl } from '../api/apiBaseUrl';
import { db } from '../utils/db';
import { ox } from '../constants/nativeOpticalScale';
import { formatProfileStatCount, getEffectivePlacesTraveled } from '../utils/effectivePlacesTraveled';
import { isTextOnlyPost, isVideoPost } from '../utils/effectiveTextPostStyleNative';
import { formatProfileDisplayHandle } from '../utils/profileShareUrl';
import ShareProfileSheet from '../components/ShareProfileSheet.native';
import VerifiedBadge from '../components/VerifiedBadge.native';
import { normalizeStoredAccountType } from '../utils/verifiedBadge';
import Flag from '../components/Flag.native';

type ProfileAlertConfig = {
    title: string;
    message?: string;
    icon?: 'success' | 'alert' | 'info';
    confirmButtonText?: string;
    cancelButtonText?: string;
    showCancelButton?: boolean;
    confirmDestructive?: boolean;
    onConfirm?: () => void;
    onDismiss?: () => void;
};

const ProfileScreen: React.FC = ({ navigation }: any) => {
    const { height: windowHeight, width: windowWidth } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const { user, logout, login } = useAuth();
    const ownStoryRing = useStoryRingState(String(user?.handle || ''), {
        viewerId: user?.id != null ? String(user.id) : undefined,
        isCurrentUser: true,
        enabled: Boolean(user?.handle),
    });
    const [posts, setPosts] = useState<Post[]>([]);
    const combinedStats = useMemo(() => {
        return posts.reduce(
            (totals, post) => ({
                views: totals.views + (post.stats?.views ?? 0),
                likes: totals.likes + (post.stats?.likes ?? 0),
            }),
            { views: 0, likes: 0 },
        );
    }, [posts]);
    const headerAvatarRaw = useMemo(() => {
        const fromPost = posts.find((post) => typeof post.avatarUrl === 'string' && post.avatarUrl.trim())?.avatarUrl;
        return String(user?.avatarUrl || fromPost || '').trim();
    }, [user?.avatarUrl, posts]);
    const [collections, setCollections] = useState<Collection[]>([]);
    const [drafts, setDrafts] = useState<Draft[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState<'saved' | 'videos' | 'photos' | 'text'>('videos');
    const [profileMenuOpen, setProfileMenuOpen] = useState(false);
    const [placesSheetOpen, setPlacesSheetOpen] = useState(false);
    const [shareProfileOpen, setShareProfileOpen] = useState(false);
    const [profileLinkBrowserUrl, setProfileLinkBrowserUrl] = useState<string | null>(null);
    const [tabsPinned, setTabsPinned] = useState(false);
    const [profileHeaderHeight, setProfileHeaderHeight] = useState(0);
    const [identityHeight, setIdentityHeight] = useState(0);
    const [collectionsOpen, setCollectionsOpen] = useState(false);
    const [draftsOpen, setDraftsOpen] = useState(false);
    const [commentSafetyOpen, setCommentSafetyOpen] = useState(false);
    const [inviteFriendsOpen, setInviteFriendsOpen] = useState(false);
    const [myFeedOpen, setMyFeedOpen] = useState(false);
    const closeMyFeed = useCallback(() => setMyFeedOpen(false), []);
    const [editSheetOpen, setEditSheetOpen] = useState(false);
    const handleMyFeedPostUpdated = useCallback((updated: Post) => {
        setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    }, []);
    const handleMyFeedPostRemoved = useCallback((postId: string) => {
        setPosts((prev) => prev.filter((p) => p.id !== postId));
    }, []);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [hasUnseenProfileViews, setHasUnseenProfileViews] = useState(false);
    const [hasActiveShorts, setHasActiveShorts] = useState(false);
    const [shortsEmptyOpen, setShortsEmptyOpen] = useState(false);
    const [shortsChoiceOpen, setShortsChoiceOpen] = useState(false);
    const [shortsBusy, setShortsBusy] = useState(false);
    const [addToStoryOpen, setAddToStoryOpen] = useState(false);
    const [showProfilePictureModal, setShowProfilePictureModal] = useState(false);
    const [openPassportCardRequest, setOpenPassportCardRequest] = useState<ProfileCardId | null>(null);
    const socialLinks = user?.socialLinks || {};
    const traveledPlaces = useMemo(() => getEffectivePlacesTraveled(user, user), [user]);
    const favouritePlaces = user?.favouritePlaces ?? [];
    const gridPosts = useMemo(() => {
        if (activeTab === 'saved') return [];
        if (activeTab === 'videos') return posts.filter(isVideoPost);
        if (activeTab === 'photos') return posts.filter((post) => !!post.mediaUrl && !isVideoPost(post));
        if (activeTab === 'text') return posts.filter(isTextOnlyPost);
        return posts;
    }, [activeTab, posts]);
    const openExternalProfileLink = (url?: string) => {
        const value = String(url || '').trim();
        if (!value) return;
        const href = /^https?:\/\//i.test(value) ? value : `https://${value}`;
        try {
            void Linking.openURL(href).catch(() => {});
        } catch {
            // Ignore unsupported schemes / missing handlers.
        }
    };
    const openPlaces = () => {
        setPlacesSheetOpen(true);
    };
    const runMenuAction = (action: () => void) => {
        setProfileMenuOpen(false);
        action();
    };
    const renderMediaTabs = () => (
        <View style={styles.mediaTabsRow}>
            {(
                [
                    ['videos', 'Videos'],
                    ['photos', 'Photos'],
                    ['text', 'Text'],
                    ['saved', 'Collections'],
                ] as const
            ).map(([id, label]) => {
                const selected = activeTab === id;
                return (
                    <TouchableOpacity
                        key={id}
                        style={[styles.mediaTab, selected && styles.mediaTabActive]}
                        onPress={() => setActiveTab(id)}
                        accessibilityRole="tab"
                        accessibilityState={{ selected }}
                    >
                        <Text style={[styles.mediaTabText, selected && styles.mediaTabTextActive]}>{label}</Text>
                    </TouchableOpacity>
                );
            })}
        </View>
    );
    const [createGroupOpen, setCreateGroupOpen] = useState(false);
    const [isTogglingPrivacy, setIsTogglingPrivacy] = useState(false);
    const [profileAlert, setProfileAlert] = useState<ProfileAlertConfig | null>(null);

    const showProfileAlert = React.useCallback((config: ProfileAlertConfig) => {
        setProfileAlert(config);
    }, []);

    const dismissProfileAlert = React.useCallback(() => {
        setProfileAlert((current) => {
            current?.onDismiss?.();
            return null;
        });
    }, []);
    const [unreadCount, setUnreadCount] = useState(0);
    const [notificationPrefs, setNotificationPrefs] = useState<NotificationPreferences>(getNotificationPreferences());
    const [isPrivate, setIsPrivate] = useState(() =>
        getEffectiveProfilePrivate(user?.handle, user?.is_private)
    );
    const [audienceCounts, setAudienceCounts] = useState({ followers: 0, following: 0 });
    const [audienceSheetOpen, setAudienceSheetOpen] = useState(false);
    const [audienceScope, setAudienceScope] = useState<ConnectionsScope>('followers');
    const [audienceSearch, setAudienceSearch] = useState('');
    const [audienceFollowers, setAudienceFollowers] = useState<ConnectionRow[]>([]);
    const [audienceFollowing, setAudienceFollowing] = useState<ConnectionRow[]>([]);
    const [audienceFollowMap, setAudienceFollowMap] = useState<Record<string, boolean>>({});
    const [audienceRequestMap, setAudienceRequestMap] = useState<Record<string, boolean>>({});
    const [audienceLoading, setAudienceLoading] = useState(false);
    const [audienceActionLoading, setAudienceActionLoading] = useState<Record<string, boolean>>({});
    const [dismissedSuggested, setDismissedSuggested] = useState<Record<string, boolean>>({});
    const audienceDeltaRef = useRef({ followers: 0, following: 0 });
    const [securityModalOpen, setSecurityModalOpen] = useState(false);
    const [securityStep, setSecurityStep] = useState<'phone' | 'code'>('phone');
    const [securityBusy, setSecurityBusy] = useState(false);
    const [phoneCountryCode, setPhoneCountryCode] = useState('+353');
    const [phoneInput, setPhoneInput] = useState('');
    const [otpInput, setOtpInput] = useState('');
    const [pendingPhoneNumber, setPendingPhoneNumber] = useState('');
    const phoneConfirmationRef = useRef<FirebasePhoneConfirmation | null>(null);
    const [inviteMatchedFriends, setInviteMatchedFriends] = useState<FacebookMatchedFriend[]>([]);
    const [contactsSyncing, setContactsSyncing] = useState(false);
    const settingsModalScrollMaxHeight = useMemo(
        () => Math.max(240, Math.round(windowHeight * 0.8 - 64)),
        [windowHeight]
    );

    useEffect(() => {
        loadData();
    }, [user?.handle]);

    useEffect(() => {
        const sub = DeviceEventEmitter.addListener(
            'boostActivated',
            (payload: { postId?: string; feedType?: 'local' | 'regional' | 'national' }) => {
                const postId = payload?.postId ? String(payload.postId) : '';
                if (!postId) return;
                setPosts((prev) =>
                    prev.map((p) =>
                        String(p.id) === postId
                            ? {
                                  ...p,
                                  isBoosted: true,
                                  boostFeedType: payload.feedType ?? p.boostFeedType ?? 'regional',
                              }
                            : p,
                    ),
                );
            },
        );
        return () => sub.remove();
    }, []);

    useEffect(() => {
        const viewerId = user?.id != null ? String(user.id) : String(user?.handle || '');
        if (!viewerId) return;
        let cancelled = false;
        void loadDismissedSuggestions(viewerId).then((map) => {
            if (!cancelled) setDismissedSuggested(map);
        });
        return () => {
            cancelled = true;
        };
    }, [user?.id, user?.handle]);

    /** The mount effect above already runs the first load; the focus effect skips its
     *  first pass and refreshes silently afterwards, so a focus never double-fetches or
     *  flips the loading skeleton over an already-rendered profile. */
    const profileFirstFocusRef = React.useRef(true);

    // Hydrate Push Notification toggles from AsyncStorage (survive restarts in mock mode).
    useEffect(() => {
        let cancelled = false;
        void loadNotificationPreferences().then((prefs) => {
            if (!cancelled) setNotificationPrefs(prefs);
        });
        return () => {
            cancelled = true;
        };
    }, []);

    // Repair sessions created before Auth.login persisted accountType.
    useEffect(() => {
        if (!user?.email || normalizeStoredAccountType(user.accountType)) return;
        let cancelled = false;
        void (async () => {
            try {
                const raw = await AsyncStorage.getItem('gazetteer_local_registrations_rn');
                if (!raw || cancelled) return;
                const reg = JSON.parse(raw) as Record<string, { userData?: { accountType?: string } }>;
                const rec = reg[String(user.email).trim().toLowerCase()];
                const t = normalizeStoredAccountType(rec?.userData?.accountType);
                if (!t) return;
                if (cancelled) return;
                login({ ...user, accountType: t });
            } catch {
                // ignore repair failures
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [user?.email, user?.accountType, login, user]);

    useEffect(() => {
        setIsPrivate(getEffectiveProfilePrivate(user?.handle, user?.is_private));
    }, [user?.handle, user?.is_private]);

    const refreshActiveShorts = useCallback(async () => {
        const handle = String(user?.handle || '').trim();
        if (!handle) {
            setHasActiveShorts(false);
            return;
        }
        try {
            const group = await fetchStoryGroupByHandle(handle);
            const now = Date.now();
            const live = (group?.stories || []).some(
                (story) => !story.expiresAt || story.expiresAt > now,
            );
            setHasActiveShorts(live);
        } catch {
            setHasActiveShorts(false);
        }
    }, [user?.handle]);

    const openOwnShorts = useCallback(async () => {
        const handle = String(user?.handle || '').trim();
        if (!handle || shortsBusy) return;
        setShortsBusy(true);
        try {
            const group = await fetchStoryGroupByHandle(handle);
            const now = Date.now();
            const liveStories = (group?.stories || []).filter(
                (story) => !story.expiresAt || story.expiresAt > now,
            );
            setHasActiveShorts(liveStories.length > 0);
            if (liveStories.length === 0) {
                setShortsEmptyOpen(true);
                return;
            }
            clearActiveStoryProbes();
            markStoryAsViewedLocal('', handle);
            navigation.navigate('Stories', {
                openUserHandle: handle,
                targetHandle: handle,
                soloMode: true,
                forceRefreshAt: Date.now(),
                skipStories24RailReturn: true,
                fromStories24Rail: false,
            });
        } catch {
            setShortsEmptyOpen(true);
        } finally {
            setShortsBusy(false);
        }
    }, [navigation, shortsBusy, user?.handle]);

    useFocusEffect(
        React.useCallback(() => {
            // Grid tiles are stills only — kill leftover feed ExoPlayer audio so Passport
            // does not sound like the tiles themselves are playing.
            setActiveFeedVideoPostId(null);
            // Refresh silently on return. A synchronous setLoading(true) here wiped the
            // already-rendered profile and blocked the native transition; the mount effect
            // above already covered the first load, so skip this pass.
            if (!profileFirstFocusRef.current) {
                void loadData({ silent: true });
            }
            profileFirstFocusRef.current = false;
            // Do not auto-open security phone prompt when entering Passport.
            setSecurityModalOpen(false);
            setSecurityStep('phone');
            setSecurityBusy(false);
            setPhoneCountryCode('+353');
            setPhoneInput('');
            setOtpInput('');
            setPendingPhoneNumber('');
            void (async () => {
                try {
                    const [views, lastSeen] = await Promise.all([
                        fetchProfileViews(),
                        getProfileViewsLastSeenAt(),
                    ]);
                    setHasUnseenProfileViews(
                        views.enabled && profileViewsHaveUnseen(views.latest_viewed_at, lastSeen),
                    );
                } catch {
                    setHasUnseenProfileViews(false);
                }
            })();
            void refreshActiveShorts();
        }, [refreshActiveShorts])
    );

    useEffect(() => subscribeStoriesRefresh(() => {
        void refreshActiveShorts();
    }), [refreshActiveShorts]);

    const closeSecurityModal = React.useCallback(() => {
        setSecurityModalOpen(false);
        setSecurityStep('phone');
        setSecurityBusy(false);
        setPhoneCountryCode('+353');
        setPhoneInput('');
        setOtpInput('');
        setPendingPhoneNumber('');
        phoneConfirmationRef.current = null;
    }, []);

    const loadData = async (opts?: { silent?: boolean }) => {
        if (!user?.handle && !user?.id) return;
        // Silent refresh (focus returns) must not blank out the rendered profile.
        if (!opts?.silent) {
            setLoading(true);
        }
        try {
            const identifier = String(user.handle || user.id);
            const userPosts = await fetchPostsByUser(identifier, 50, user.id, 'all');
            setPosts(userPosts);
        } catch (error) {
            console.error('Error loading profile posts:', error);
        } finally {
            setLoading(false);
        }

        try {
            const [userCollections, userDrafts, followingHandles] = await Promise.all([
                getUserCollections(user.id || 'me').catch((err) => {
                    console.error('Error loading collections:', err);
                    return [] as Collection[];
                }),
                getDrafts().catch((err) => {
                    console.error('Error loading drafts:', err);
                    return [];
                }),
                user?.id
                    ? getFollowedUsers(String(user.id)).catch((err) => {
                          console.error('Error loading following list:', err);
                          return [] as string[];
                      })
                    : Promise.resolve([] as string[]),
            ]);
            setCollections(userCollections);
            setDrafts(userDrafts);

            let followers = typeof user?.followers_count === 'number' ? user.followers_count : 0;
            let following = typeof user?.following_count === 'number' ? user.following_count : 0;
            if (isLaravelApiEnabled() && user?.handle) {
                try {
                    // Single authoritative source: live counts from /auth/me (backend recomputes
                    // from the follow graph). This keeps the header and the Audience card in sync.
                    const me = await getCurrentUser();
                    const counts = mapLaravelUserToAppFields(me as Record<string, unknown>);
                    if (typeof counts.followers_count === 'number') followers = counts.followers_count;
                    if (typeof counts.following_count === 'number') following = counts.following_count;
                    const apiAvatar = typeof counts.avatarUrl === 'string' ? counts.avatarUrl.trim() : '';
                    if (apiAvatar && apiAvatar !== user.avatarUrl) {
                        login({ ...user, avatarUrl: apiAvatar });
                    } else if (!user.avatarUrl && !apiAvatar && user.id) {
                        const stored = await db.get<string>(`clips_app_avatar_${user.id}`);
                        const storedAvatar = typeof stored === 'string' ? stored.trim() : '';
                        if (storedAvatar) login({ ...user, avatarUrl: storedAvatar });
                    }
                } catch (err) {
                    console.error('Error loading audience counts:', err);
                    if (followingHandles.length > 0) following = followingHandles.length;
                }
            } else if (followingHandles.length > 0) {
                following = followingHandles.length;
            }
            setAudienceCounts({
                followers,
                following,
            });
        } catch (error) {
            console.error('Error loading profile extras:', error);
        }
    };

    const normalizeAudienceRows = (items: any[]): ConnectionRow[] =>
        (Array.isArray(items) ? items : [])
            .map((item: any) => {
                const handleRaw = String(item?.handle || item?.userHandle || item?.username || '')
                    .replace(/^@/, '')
                    .trim();
                if (!handleRaw) return null;
                return {
                    handleNoAt: handleRaw,
                    displayName: String(item?.display_name || item?.displayName || item?.name || handleRaw),
                    avatarUrl: typeof item?.avatar_url === 'string' ? item.avatar_url : item?.avatarUrl,
                    isRequested: !!(item?.is_requested || item?.has_pending_request || item?.isRequested),
                    isPrivate: !!(item?.is_private || item?.isPrivate),
                    isFollowing:
                        typeof item?.is_following_by_me === 'boolean'
                            ? item.is_following_by_me
                            : typeof item?.is_following === 'boolean'
                              ? item.is_following
                              : undefined,
                };
            })
            .filter(Boolean) as ConnectionRow[];

    const loadOwnAudience = useCallback(async () => {
        if (!user?.handle && !user?.id) return;
        setAudienceLoading(true);
        try {
            if (!isLaravelApiEnabled() || !user?.handle) {
                const handles = user?.id ? await getFollowedUsers(String(user.id)).catch(() => [] as string[]) : [];
                const following = (Array.isArray(handles) ? handles : []).map((entry) => {
                    const handleNoAt = String(entry || '').replace(/^@/, '').trim();
                    return { handleNoAt, displayName: handleNoAt, isFollowing: true };
                }).filter((row) => row.handleNoAt);
                setAudienceFollowing(following);
                setAudienceFollowers([]);
                const followPatch: Record<string, boolean> = {};
                following.forEach((row) => {
                    followPatch[row.handleNoAt] = true;
                });
                setAudienceFollowMap(followPatch);
                setAudienceRequestMap({});
                return;
            }
            const [followersRes, followingRes] = await Promise.all([
                fetchFollowers(user.handle, 0, 40),
                fetchFollowing(user.handle, 0, 40),
            ]);
            const followers = normalizeAudienceRows(followersRes?.items);
            const following = normalizeAudienceRows(followingRes?.items);
            setAudienceFollowers(followers);
            setAudienceFollowing(following);
            const followPatch: Record<string, boolean> = {};
            const requestPatch: Record<string, boolean> = {};
            [...followers, ...following].forEach((row) => {
                followPatch[row.handleNoAt] = row.isFollowing === true;
                requestPatch[row.handleNoAt] = !!row.isRequested;
            });
            setAudienceFollowMap(followPatch);
            setAudienceRequestMap(requestPatch);
        } catch (err) {
            console.error('Failed to load audience lists:', err);
        } finally {
            setAudienceLoading(false);
        }
    }, [user?.handle, user?.id]);

    const openAudience = (scope: 'followers' | 'following') => {
        setAudienceScope(scope);
        setAudienceSearch('');
        audienceDeltaRef.current = { followers: 0, following: 0 };
        setAudienceSheetOpen(true);
        void loadOwnAudience();
    };

    const closeAudience = () => {
        const delta = audienceDeltaRef.current;
        if (delta.followers !== 0 || delta.following !== 0) {
            setAudienceCounts((prev) => ({
                followers: Math.max(0, prev.followers + delta.followers),
                following: Math.max(0, prev.following + delta.following),
            }));
            audienceDeltaRef.current = { followers: 0, following: 0 };
        }
        setAudienceSheetOpen(false);
    };

    const toggleAudienceFollow = async (entryHandle: string, nextFollowing: boolean) => {
        if (!user?.id || !user?.handle) throw new Error('Not signed in');
        if (audienceActionLoading[entryHandle]) return;
        const wasFollowing = audienceFollowMap[entryHandle] === true;
        setAudienceActionLoading((prev) => ({ ...prev, [entryHandle]: true }));
        try {
            const result = await followOrRequest({
                userId: String(user.id),
                targetHandle: entryHandle,
                viewerHandle: user.handle,
                nextFollowing,
                surfaceErrors: isLaravelApiEnabled(),
            });
            setAudienceFollowMap((prev) => ({ ...prev, [entryHandle]: result.following }));
            setAudienceRequestMap((prev) => ({ ...prev, [entryHandle]: result.requested }));
            if (wasFollowing !== result.following) {
                audienceDeltaRef.current.following += result.following ? 1 : -1;
            }
        } finally {
            setAudienceActionLoading((prev) => ({ ...prev, [entryHandle]: false }));
        }
    };

    const removeAudienceFollower = async (entryHandle: string) => {
        await removeFollower(entryHandle);
        const key = entryHandle.replace(/^@/, '').trim().toLowerCase();
        setAudienceFollowers((prev) =>
            prev.filter((row) => row.handleNoAt.replace(/^@/, '').trim().toLowerCase() !== key),
        );
        audienceDeltaRef.current.followers -= 1;
    };

    const suggestionViewerId = user?.id != null ? String(user.id) : String(user?.handle || '');

    const dismissSuggested = (entryHandle: string) => {
        const key = entryHandle.replace(/^@/, '').trim().toLowerCase();
        if (!key) return;
        setDismissedSuggested((prev) => {
            const next = { ...prev, [key]: true };
            void saveDismissedSuggestions(suggestionViewerId, next);
            return next;
        });
    };

    const undoDismissSuggested = (entryHandle: string) => {
        const key = entryHandle.replace(/^@/, '').trim().toLowerCase();
        if (!key) return;
        setDismissedSuggested((prev) => {
            const next = { ...prev };
            delete next[key];
            void saveDismissedSuggestions(suggestionViewerId, next);
            return next;
        });
    };

    const audienceRows = useMemo(() => {
        const followed = new Set<string>();
        Object.entries(audienceFollowMap).forEach(([handle, isFollowing]) => {
            if (isFollowing) followed.add(handle.replace(/^@/, '').trim().toLowerCase());
        });
        audienceFollowing.forEach((row) => followed.add(row.handleNoAt.replace(/^@/, '').trim().toLowerCase()));
        const base =
            audienceScope === 'following'
                ? audienceFollowing
                : audienceScope === 'mutual'
                  ? audienceFollowers.filter((row) => audienceFollowMap[row.handleNoAt])
                  : audienceScope === 'suggested'
                    ? buildSuggestedConnections({
                          followers: audienceFollowers,
                          following: audienceFollowing,
                          posts: catalogPosts,
                          viewerHandle: user?.handle,
                          profileHandle: user?.handle,
                          alreadyFollowing: followed,
                          dismissed: dismissedSuggested,
                          includeMockAuthors: !isLaravelApiEnabled(),
                      })
                    : audienceFollowers;
        const q = audienceSearch.trim().toLowerCase();
        if (!q) return base;
        return base.filter(
            (row) =>
                row.handleNoAt.toLowerCase().includes(q) || row.displayName.toLowerCase().includes(q),
        );
    }, [
        audienceScope,
        audienceFollowers,
        audienceFollowing,
        audienceFollowMap,
        audienceSearch,
        dismissedSuggested,
        user?.handle,
    ]);

    const handleOpenPostFromCommentSafety = React.useCallback(
        (postId: string) => {
            const post = posts.find((p) => String(p.id) === String(postId));
            if (!post) {
                showProfileAlert({ title: 'Post not found in your feed', icon: 'alert' });
                return;
            }
            setCommentSafetyOpen(false);
            navigation.navigate('PostDetail', { postId: post.id });
        },
        [navigation, posts, showProfileAlert]
    );

    useEffect(() => {
        if (user?.handle) {
            const updateUnreadCount = async () => {
                try {
                    const count = await getUnreadTotal(user.handle!);
                    setUnreadCount(count);
                } catch (error) {
                    console.error('Error fetching unread count:', error);
                }
            };
            updateUnreadCount();
            const interval = setInterval(updateUnreadCount, getInboxUnreadPollMs());
            return () => clearInterval(interval);
        }
    }, [user?.handle]);

    const loadCollections = async () => {
        if (!user?.id) return;
        try {
            const userCollections = await getUserCollections(user.id);
            setCollections(userCollections);
        } catch (error) {
            console.error('Error loading collections:', error);
        }
    };

    useEffect(() => {
        if (!user?.id) return undefined;
        const uid = String(user.id).trim();
        const sub = DeviceEventEmitter.addListener(
            'collectionsUpdated',
            (evt?: { userId?: string }) => {
                if (String(evt?.userId ?? '').trim() !== uid) return;
                void (async () => {
                    try {
                        const next = await getUserCollections(uid);
                        setCollections(next);
                    } catch (error) {
                        console.error('Error refreshing collections after save:', error);
                    }
                })();
            }
        );
        return () => sub.remove();
    }, [user?.id]);

    const handleDeleteDraft = async (draftId: string) => {
        try {
            await deleteDraft(draftId);
            await loadData();
        } catch (error) {
            console.error('Error deleting draft:', error);
            showProfileAlert({ title: 'Error', message: 'Failed to delete draft', icon: 'alert' });
        }
    };

    const pendingDraftRef = useRef<Draft | null>(null);

    const openResumedDraft = (draft: Draft) => {
        if (draft.isTextOnly) {
            navigation.navigate('TextOnlyCreate', {
                text: draft.textBody || draft.caption || '',
                fromDraft: true,
                draftId: draft.id,
                draftResumeKey: `${draft.id}-${Date.now()}`,
                location: draft.location || '',
                venue: draft.venue || '',
                landmark: draft.landmark || '',
                taggedUsers: draft.taggedUsers || [],
                textTemplateId: draft.textTemplateId || undefined,
            });
            return;
        }

        const savedItems = (draft.mediaItems || []).filter((item) => (item.url || '').trim());
        const slides =
            savedItems.length > 0
                ? savedItems.map((item, index) => {
                      const type = item.type === 'video' ? 'video' : 'image';
                      return {
                          uri: item.url,
                          type,
                          durationSec: type === 'video' ? item.duration : undefined,
                          videoCoverTime:
                              type === 'video' ? (index === 0 ? draft.videoCoverTime ?? 0 : 0) : undefined,
                      };
                  })
                : (draft.videoUrl || '').trim()
                  ? [
                        {
                            uri: draft.videoUrl,
                            type:
                                draft.mediaType === 'image'
                                    ? ('image' as const)
                                    : ('video' as const),
                            durationSec:
                                draft.mediaType === 'image' ? undefined : draft.videoDuration || undefined,
                            videoCoverTime:
                                draft.mediaType === 'image' ? undefined : draft.videoCoverTime ?? 0,
                        },
                    ]
                  : [];
        const first = slides[0];

        navigation.navigate('GalleryPreview', {
            fromDraft: true,
            draftId: draft.id,
            draftResumeKey: `${draft.id}-${Date.now()}`,
            carouselItems: slides,
            mediaUrl: first?.uri,
            mediaType: first?.type,
            videoCoverTime: first?.type === 'video' ? first.videoCoverTime ?? 0 : undefined,
            videoDuration: first?.type === 'video' ? first.durationSec : undefined,
            draftCaption: draft.caption || draft.textBody || '',
            draftLocation: draft.location || '',
            draftVenue: draft.venue || '',
            draftLandmark: draft.landmark || '',
            draftTaggedUsers: draft.taggedUsers || [],
            draftStickers: draft.stickers || [],
            draftFilterActive: draft.filterBaked ? undefined : draft.filterActive,
        });
    };

    const resumeDraft = (draft: Draft) => {
        pendingDraftRef.current = draft;
        setDraftsOpen(false);
    };

    const handleDraftsDismiss = () => {
        setDraftsOpen(false);
        const draft = pendingDraftRef.current;
        pendingDraftRef.current = null;
        if (draft) openResumedDraft(draft);
    };

    const handleLogout = () => {
        showProfileAlert({
            title: 'Log out?',
            message: 'You will need to sign in again to use Gazetteer on this phone.',
            icon: 'alert',
            showCancelButton: true,
            confirmDestructive: true,
            confirmButtonText: 'Log out',
            cancelButtonText: 'Cancel',
            onConfirm: () => {
                setProfileAlert(null);
                logout();
                resetRootToScreen('Landing');
            },
        });
    };

    const applyPrivacyState = async (newPrivacyState: boolean) => {
        if (!user) return;
        const previous = isPrivate;
        const updatedUser = { ...user, is_private: newPrivacyState };
        setIsPrivate(newPrivacyState);
        login(updatedUser as any);

        try {
            if (user.handle) setProfilePrivacy(user.handle, newPrivacyState);
        } catch (error) {
            console.warn('Failed to save privacy locally:', error);
        }

        if (isLaravelApiEnabled()) {
            try {
                await updateAuthProfile({ is_private: newPrivacyState });
            } catch (syncError) {
                console.warn('Failed to sync privacy setting to backend:', syncError);
                setIsPrivate(previous);
                login({ ...user, is_private: previous } as any);
                if (user.handle) setProfilePrivacy(user.handle, previous);
                showProfileAlert({
                    title: 'Could not update privacy',
                    message: 'Your account stayed the way it was. Try again.',
                    icon: 'alert',
                    confirmButtonText: 'OK',
                });
                return;
            }
        }

        showProfileAlert({
            title: newPrivacyState ? 'Profile set to private' : 'Profile set to public',
            message: newPrivacyState
                ? 'Only approved followers can view your profile and send you messages.'
                : 'Anyone can view your profile and send you messages.',
            icon: 'success',
            confirmButtonText: 'Done',
        });
    };

    const handleTogglePrivacy = () => {
        if (isTogglingPrivacy || !user) return;

        const newPrivacyState = !isPrivate;

        if (!newPrivacyState) {
            setProfileAlert({
                title: 'Set profile to public?',
                message: 'Your posts and stories will still be public on the locations news feed.',
                icon: 'alert',
                showCancelButton: true,
                confirmButtonText: 'Set to public',
                cancelButtonText: 'Cancel',
                onConfirm: () => {
                    setProfileAlert(null);
                    setIsTogglingPrivacy(true);
                    void applyPrivacyState(false).finally(() => setIsTogglingPrivacy(false));
                },
            });
            return;
        }

        setIsTogglingPrivacy(true);
        void applyPrivacyState(true).finally(() => setIsTogglingPrivacy(false));
    };

    const handleSendSecurityCode = async () => {
        if (securityBusy) return;
        const digits = phoneInput.replace(/\D+/g, '');
        if (digits.length < 7 || digits.length > 15) {
            showProfileAlert({ title: 'Invalid number', message: 'Enter a valid phone number.', icon: 'alert' });
            return;
        }
        const fullPhone = `${phoneCountryCode}${digits}`;
        setSecurityBusy(true);
        try {
            if (!isLaravelApiEnabled()) {
                const res = await sendPhoneVerificationCode(fullPhone);
                phoneConfirmationRef.current = null;
                setPendingPhoneNumber(fullPhone);
                setSecurityStep('code');
                setOtpInput('');
                if (res.delivery === 'mock' && res.debug_code) {
                    showProfileAlert({ title: 'Demo code', message: `Use PIN ${res.debug_code}`, icon: 'info' });
                }
                return;
            }

            const confirmation = await startFirebasePhoneSignIn(fullPhone);
            phoneConfirmationRef.current = confirmation;
            setPendingPhoneNumber(fullPhone);
            setSecurityStep('code');
            setOtpInput('');
            showProfileAlert({
                title: 'Code sent',
                message: `A verification code was sent to ${fullPhone}.`,
                icon: 'success',
            });
        } catch (error: any) {
            showProfileAlert({
                title: 'Send failed',
                message: firebasePhoneErrorMessage(error),
                icon: 'alert',
            });
        } finally {
            setSecurityBusy(false);
        }
    };

    const handleVerifySecurityCode = async () => {
        if (securityBusy) return;
        const code = otpInput.replace(/\D+/g, '');
        if (code.length !== 6) {
            showProfileAlert({ title: 'Invalid code', message: 'Enter the 6-digit code.', icon: 'alert' });
            return;
        }
        setSecurityBusy(true);
        try {
            if (!isLaravelApiEnabled() || !phoneConfirmationRef.current) {
                await verifyPhoneVerificationCode(pendingPhoneNumber, code);
            } else {
                await phoneConfirmationRef.current.confirm(code);
                const exchanged = await syncFirebasePhoneVerification(pendingPhoneNumber);
                const mapped = mapLaravelUserToAppFields(exchanged.user || {});
                const returnedId = typeof mapped.id === 'string' ? mapped.id : '';
                if (user?.id && returnedId && returnedId !== user.id) {
                    throw new Error('This phone is linked to a different account.');
                }
                await persistAuthToken(exchanged.token);
            }
            phoneConfirmationRef.current = null;
            setSecurityModalOpen(false);
            showProfileAlert({ title: 'Verified', message: 'Phone verification complete.', icon: 'success' });
        } catch (error: any) {
            showProfileAlert({
                title: 'Verification failed',
                message: firebasePhoneErrorMessage(error),
                icon: 'alert',
            });
        } finally {
            setSecurityBusy(false);
        }
    };

    const handleMatchContacts = async () => {
        setContactsSyncing(true);
        try {
            const ContactsModule = await import('react-native-contacts');
            const Contacts = ContactsModule.default;
            let permission = await Contacts.checkPermission();
            if (permission === 'undefined') {
                permission = await Contacts.requestPermission();
            }
            if (permission !== 'authorized') {
                showProfileAlert({
                    title: 'Permission needed',
                    message: 'Allow contacts permission to sync your contacts.',
                    icon: 'alert',
                });
                return;
            }

            const deviceContacts = await Contacts.getAll();
            const phones = deviceContacts
                .flatMap((c: any) => Array.isArray(c.phoneNumbers) ? c.phoneNumbers : [])
                .map((p: any) => String(p?.number || '').trim())
                .filter(Boolean);
            if (!phones.length) {
                showProfileAlert({
                    title: 'No contacts found',
                    message: 'No phone numbers were found on this device.',
                    icon: 'alert',
                });
                return;
            }

            const result = await matchContactPhones(phones);
            const asFriends: FacebookMatchedFriend[] = (result.matched || []).map((m) => ({
                id: m.id,
                handle: m.handle,
                display_name: m.display_name,
                avatar_url: m.avatar_url,
                facebook_id: null,
            }));
            setInviteMatchedFriends(asFriends);
            showProfileAlert({
                title: 'Contacts matched',
                message: result.matched_count
                    ? `Matched ${result.matched_count} contact${result.matched_count === 1 ? '' : 's'}.`
                    : 'No matched contacts yet.',
                icon: 'success',
            });
        } catch (error: any) {
            showProfileAlert({
                title: 'Match failed',
                message: error?.message || 'Could not match contacts right now.',
                icon: 'alert',
            });
        } finally {
            setContactsSyncing(false);
        }
    };

    const handleInviteByQrOrLink = async () => {
        const apiBase = getApiBaseUrl();
        const apiOrigin = apiBase.replace(/\/api\/?$/, '');
        const profileUrl = `${apiOrigin}/invite/${encodeURIComponent(String(user?.handle || '').replace(/^@/, ''))}`;
        try {
            await Share.share({
                message: `Join me on Clips: ${profileUrl}`,
                url: profileUrl,
                title: 'Invite by link',
            });
        } catch {
            // ignore share cancel
        }
        Clipboard.setString(profileUrl);
        showProfileAlert({
            title: 'Invite link copied',
            message: 'Your profile link was copied to clipboard.',
            icon: 'success',
        });
    };

    const handleShareInviteToWhatsApp = async () => {
        const apiBase = getApiBaseUrl();
        const apiOrigin = apiBase.replace(/\/api\/?$/, '');
        const inviteUrl = `${apiOrigin}/invite/${encodeURIComponent(String(user?.handle || '').replace(/^@/, ''))}`;
        const text = `${user?.handle || 'A friend'} invited you to join Gazetteer\n\n${inviteUrl}`;
        const link = `whatsapp://send?text=${encodeURIComponent(text)}`;
        const can = await Linking.canOpenURL(link);
        if (can) {
            await Linking.openURL(link);
        } else {
            await Share.share({ message: text, url: inviteUrl, title: 'Share invite' });
        }
    };

    const handleShareInviteToMessenger = async () => {
        const apiBase = getApiBaseUrl();
        const apiOrigin = apiBase.replace(/\/api\/?$/, '');
        const inviteUrl = `${apiOrigin}/invite/${encodeURIComponent(String(user?.handle || '').replace(/^@/, ''))}`;
        const appId = getRuntimeEnv('VITE_FACEBOOK_APP_ID') || '';
        const messengerLink = `fb-messenger://share/?link=${encodeURIComponent(inviteUrl)}${appId ? `&app_id=${encodeURIComponent(appId)}` : ''}`;
        const can = await Linking.canOpenURL(messengerLink);
        if (can) {
            await Linking.openURL(messengerLink);
        } else {
            await Share.share({ message: `${user?.handle || 'A friend'} invited you to join Gazetteer ${inviteUrl}`, url: inviteUrl, title: 'Share invite' });
        }
    };

    const [gridTap, setGridTap] = useState<{ post: Post; origin: ProfileGridTapOrigin } | null>(null);
    const [gridStoryPost, setGridStoryPost] = useState<Post | null>(null);
    const [gridSharePost, setGridSharePost] = useState<Post | null>(null);

    const openGridTap = useCallback((item: Post, origin: ProfileGridTapOrigin) => {
        setGridTap({ post: item, origin });
    }, []);

    const renderProfileGridItem = useCallback(
        ({ item }: { item: Post }) => (
            <ProfileGridTapCell post={item} style={styles.postItem} onOpen={openGridTap}>
                <ProfileGridThumb
                    post={item}
                    flush
                    overlay={isVideoPost(item) ? 'playViews' : 'views'}
                />
            </ProfileGridTapCell>
        ),
        [openGridTap],
    );

    const profileGridKeyExtractor = useCallback((item: Post) => String(item.id), []);

    const closeEditSheet = useCallback(() => {
        setEditSheetOpen(false);
    }, []);

    if (loading) {
        return (
            <GazetteerScreenShell ambient={false} style={styles.passportShell}>
                <LinearGradient
                    colors={[...UEFA_PASSPORT_GRADIENT]}
                    locations={[...UEFA_PASSPORT_GRADIENT_LOCATIONS]}
                    start={{ x: 0.5, y: 0 }}
                    end={{ x: 0.5, y: 1 }}
                    style={[styles.passportCanvas, styles.loadingShell]}
                >
                    <ActivityIndicator size="large" color="#FFFFFF" />
                </LinearGradient>
            </GazetteerScreenShell>
        );
    }

    return (
        <GazetteerScreenShell ambient={false} style={styles.passportShell}>
            {/* Always the Champions League grid passport — register/me emit passport_layout=grid and this screen never branches on it. */}
            {/* Page canvas only — UEFA Champions League vibrant royal blue gradient. */}
            <LinearGradient
                colors={[...UEFA_PASSPORT_GRADIENT]}
                locations={[...UEFA_PASSPORT_GRADIENT_LOCATIONS]}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={styles.passportCanvas}
            >
            <View
                style={styles.header}
                onLayout={(event) => setProfileHeaderHeight(event.nativeEvent.layout.height)}
            >
                <View style={styles.headerLeftActions}>
                    <TouchableOpacity
                        onPress={() => {
                            if (navigation.canGoBack()) {
                                navigation.goBack();
                                return;
                            }
                            navigation.navigate('Discover');
                        }}
                        style={styles.headerBackBtn}
                        accessibilityLabel="Go back"
                        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                    >
                        <Icon name="chevron-back" size={ox(28)} color="#FFFFFF" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        onPress={() => {
                            setHasUnseenProfileViews(false);
                            navigation.navigate('ProfileViews');
                        }}
                        accessibilityLabel="Profile views"
                        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                        style={styles.profileViewsBtn}
                    >
                        {/* Same purple–pink Shorts ring as the header Shorts control. */}
                        <LinearGradient
                            colors={['#A78BFA', '#7C3AED', '#DB2777']}
                            start={{ x: 0, y: 0.5 }}
                            end={{ x: 1, y: 0.5 }}
                            style={styles.profileViewsRing}
                        >
                            <View style={styles.profileViewsInner}>
                                <Icon name="footsteps-outline" size={ox(20)} color="#FFFFFF" />
                            </View>
                        </LinearGradient>
                        {hasUnseenProfileViews ? <View style={styles.profileViewsBadge} /> : null}
                    </TouchableOpacity>
                    <TouchableOpacity
                        onPress={() => setShortsChoiceOpen(true)}
                        accessibilityLabel="Shorts"
                        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                        style={[styles.headerShortsBtn, shortsBusy ? styles.headerShortsBtnDisabled : null]}
                    >
                    {hasActiveShorts ? (
                        <LinearGradient
                            colors={['#A78BFA', '#7C3AED', '#DB2777']}
                            start={{ x: 0, y: 0.5 }}
                            end={{ x: 1, y: 0.5 }}
                            style={styles.headerShortsRing}
                        >
                            <View style={styles.headerShortsInner}>
                                <Icon name="sparkles-outline" size={ox(20)} color="#FFFFFF" />
                            </View>
                        </LinearGradient>
                    ) : (
                        <View style={styles.headerGlassBtn}>
                            <Icon name="sparkles-outline" size={ox(20)} color="#FFFFFF" />
                        </View>
                    )}
                    {hasActiveShorts ? <View style={styles.headerShortsBadge} /> : null}
                    </TouchableOpacity>
                    <TouchableOpacity
                        onPress={() => navigation.navigate('Discover')}
                        accessibilityLabel="Discover"
                        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                        style={styles.profileViewsBtn}
                    >
                        <LinearGradient
                            colors={['#A78BFA', '#7C3AED', '#DB2777']}
                            start={{ x: 0, y: 0.5 }}
                            end={{ x: 1, y: 0.5 }}
                            style={styles.profileViewsRing}
                        >
                            <View style={styles.profileViewsInner}>
                                <Icon name="compass-outline" size={ox(20)} color="#FFFFFF" />
                            </View>
                        </LinearGradient>
                    </TouchableOpacity>
                </View>
                <TouchableOpacity
                    onPress={() => setProfileMenuOpen(true)}
                    accessibilityLabel="Menu"
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                    style={styles.headerMenuBtn}
                >
                    <Icon name="menu" size={ox(26)} color="#FFFFFF" />
                </TouchableOpacity>
            </View>

            {tabsPinned ? (
                <View style={[styles.pinnedMediaTabs, { top: profileHeaderHeight }]}>
                    {renderMediaTabs()}
                </View>
            ) : null}

            <FlatList
                data={gridPosts}
                keyExtractor={profileGridKeyExtractor}
                numColumns={3}
                style={styles.profileScroll}
                contentContainerStyle={styles.profileScrollContent}
                keyboardShouldPersistTaps="handled"
                extraData={activeTab}
                initialNumToRender={12}
                maxToRenderPerBatch={6}
                windowSize={5}
                scrollEventThrottle={16}
                onScroll={(event) => {
                    const y = event.nativeEvent.contentOffset.y;
                    const nextPinned = identityHeight > 0 && y >= identityHeight - 1;
                    setTabsPinned((prev) => (prev === nextPinned ? prev : nextPinned));
                }}
                renderItem={renderProfileGridItem}
                ListHeaderComponent={
                    <>
            <View
                style={styles.profileSection}
                onLayout={(event) => setIdentityHeight(event.nativeEvent.layout.height)}
            >
                <View style={styles.identityRow}>
                    <View style={styles.identityTextCol}>
                        <Text style={styles.identityName} numberOfLines={2}>
                            {user?.name || user?.handle || 'Passport'}
                        </Text>
                        <View style={styles.identityHandleRow}>
                            <Text style={styles.identityHandle} numberOfLines={1}>
                                {formatProfileDisplayHandle(user?.handle || '')}
                            </Text>
                            <VerifiedBadge accountType={user?.accountType} size={16} />
                            {user?.countryFlag ? <Flag value={user.countryFlag} size={16} /> : null}
                        </View>
                        <View style={styles.accountBadgeWrapCentered}>
                            <AccountTypeBadge accountType={user?.accountType} compact />
                        </View>
                    </View>
                    <TouchableOpacity
                        onPress={() => {
                            setActiveFeedVideoPostId(null);
                            setShowProfilePictureModal(true);
                        }}
                        accessibilityLabel="Profile photo"
                        activeOpacity={0.85}
                    >
                        <ProfileStoryRing
                            src={headerAvatarRaw || undefined}
                            name={user?.name || user?.handle || 'You'}
                            size={96}
                            ring={ownStoryRing.state}
                        />
                    </TouchableOpacity>
                </View>

                <View style={styles.identityStats}>
                    <View style={styles.identityStat}>
                        <Text style={styles.identityStatNumber}>{formatProfileStatCount(posts.length)}</Text>
                        <Text style={styles.identityStatLabel}>Posts</Text>
                    </View>
                    <View style={styles.identityStat}>
                        <Text style={styles.identityStatNumber}>{formatProfileStatCount(combinedStats.views)}</Text>
                        <Text style={styles.identityStatLabel}>Views</Text>
                    </View>
                    <View style={styles.identityStat}>
                        <Text style={styles.identityStatNumber}>{formatProfileStatCount(combinedStats.likes)}</Text>
                        <Text style={styles.identityStatLabel}>Likes</Text>
                    </View>
                    <TouchableOpacity style={styles.identityStat} activeOpacity={0.85} onPress={() => openAudience('followers')}>
                        <Text style={styles.identityStatNumber}>{audienceCounts.followers}</Text>
                        <Text style={styles.identityStatLabel}>Followers</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.identityStat} activeOpacity={0.85} onPress={() => openAudience('following')}>
                        <Text style={styles.identityStatNumber}>{audienceCounts.following}</Text>
                        <Text style={styles.identityStatLabel}>Following</Text>
                    </TouchableOpacity>
                </View>

                <View style={styles.identityActions}>
                    <TouchableOpacity
                        style={styles.identityActionBtn}
                        activeOpacity={0.85}
                        onPress={() => setEditSheetOpen(true)}
                    >
                        <Text style={styles.identityActionText} numberOfLines={1} adjustsFontSizeToFit>
                            Edit Profile
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.identityActionBtn}
                        activeOpacity={0.85}
                        onPress={() => setShareProfileOpen(true)}
                    >
                        <Text style={styles.identityActionText} numberOfLines={1} adjustsFontSizeToFit>
                            Share Profile
                        </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.identityActionBtn}
                        activeOpacity={0.85}
                        onPress={openPlaces}
                        accessibilityLabel="Places"
                    >
                        <Text style={styles.identityActionText} numberOfLines={1} adjustsFontSizeToFit>
                            Places
                        </Text>
                    </TouchableOpacity>
                </View>

                {user?.bio?.trim() ? <Text style={styles.identityBio}>{user.bio.trim()}</Text> : null}

                <ProfileBioLink
                    url={socialLinks.website}
                    onPress={(href) => setProfileLinkBrowserUrl(href)}
                />

                {(socialLinks.x || socialLinks.instagram || socialLinks.tiktok || socialLinks.podcast) ? (
                    <View style={styles.socialLinksRow}>
                        {socialLinks.x ? (
                            <TouchableOpacity
                                style={styles.socialLinkIcon}
                                onPress={() => openExternalProfileLink(`https://twitter.com/${String(socialLinks.x).replace('@', '')}`)}
                                accessibilityLabel="X"
                            >
                                <Text style={styles.socialXGlyph}>𝕏</Text>
                            </TouchableOpacity>
                        ) : null}
                        {socialLinks.instagram ? (
                            <TouchableOpacity
                                style={styles.socialLinkIcon}
                                onPress={() => openExternalProfileLink(`https://instagram.com/${String(socialLinks.instagram).replace('@', '')}`)}
                                accessibilityLabel="Instagram"
                            >
                                <Icon name="logo-instagram" size={ox(20)} color="#FFFFFF" />
                            </TouchableOpacity>
                        ) : null}
                        {socialLinks.tiktok ? (
                            <TouchableOpacity
                                style={styles.socialLinkIcon}
                                onPress={() => openExternalProfileLink(`https://tiktok.com/@${String(socialLinks.tiktok).replace('@', '')}`)}
                                accessibilityLabel="TikTok"
                            >
                                <Icon name="logo-tiktok" size={ox(20)} color="#FFFFFF" />
                            </TouchableOpacity>
                        ) : null}
                        {socialLinks.podcast ? (
                            <TouchableOpacity style={styles.socialLinkIcon} onPress={() => openExternalProfileLink(socialLinks.podcast)} accessibilityLabel="Podcast">
                                <Icon name="mic-outline" size={ox(20)} color="#FFFFFF" />
                            </TouchableOpacity>
                        ) : null}
                    </View>
                ) : null}
            </View>

            <View style={styles.postsSection}>
                {renderMediaTabs()}

                {activeTab === 'saved' ? (
                    collections.length === 0 ? (
                        <View style={styles.postsEmptyState}>
                            <Text style={styles.emptyText}>No collections yet</Text>
                        </View>
                    ) : (
                    <View style={styles.collectionsGrid}>
                        {collections.map((item) => {
                            const postCount = item.postIds?.length || 0;
                            return (
                                <TouchableOpacity
                                    key={item.id}
                                    style={styles.collectionCard}
                                    activeOpacity={0.88}
                                    onPress={() => navigation.navigate('CollectionFeed', {
                                        collectionId: String(item.id),
                                        collectionName: item.name,
                                        initialCollection: item,
                                    })}
                                >
                                    <View style={styles.collectionCardSurface}>
                                        <View style={styles.collectionCardThumb}>
                                            <CollectionCoverThumb
                                                collection={item}
                                                posts={posts}
                                                style={styles.collectionCardImage}
                                                iconSize={ox(28)}
                                            />
                                        </View>
                                        <View style={styles.collectionCardMeta}>
                                            <Text style={styles.collectionName} numberOfLines={1}>
                                                {item.name}
                                            </Text>
                                            <Text style={styles.collectionCount}>
                                                {postCount} {postCount === 1 ? 'post' : 'posts'}
                                            </Text>
                                        </View>
                                    </View>
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                    )
                ) : null}
            </View>
                    </>
                }
                ListEmptyComponent={
                    activeTab === 'saved' ? null : (
                        <View style={styles.postsEmptyState}>
                            <Text style={styles.emptyText}>
                                {`No ${activeTab} yet`}
                            </Text>
                        </View>
                    )
                }
            />

            <GazetteerBottomSheetModal
                visible={profileMenuOpen}
                onDismiss={() => setProfileMenuOpen(false)}
                snapPoints={['78%']}
                horizontalInset={0}
                bottomInset={0}
                enablePanDownToClose
                backgroundStyle={styles.editSheetBg}
                handleIndicatorStyle={styles.editSheetHandleIndicator}
            >
                <BottomSheetScrollView
                    contentContainerStyle={[
                        styles.editSheetScrollContent,
                        { paddingBottom: Math.max(insets.bottom, ox(28)) },
                    ]}
                    bounces={false}
                    showsVerticalScrollIndicator={false}
                >
                    <View style={styles.editSheetHeader}>
                        <Text style={styles.editSheetTitle}>Menu</Text>
                        <TouchableOpacity
                            style={styles.editSheetConfirm}
                            onPress={() => setProfileMenuOpen(false)}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            accessibilityLabel="Close menu"
                        >
                            <Icon name="checkmark" size={ox(20)} color="#FFFFFF" />
                        </TouchableOpacity>
                    </View>

                    {(
                        [
                            {
                                key: 'group',
                                label: 'New group',
                                icon: 'people-outline',
                                onPress: () => runMenuAction(() => setCreateGroupOpen(true)),
                            },
                            {
                                key: 'messages',
                                label: 'Messages',
                                icon: 'mail-outline',
                                badge: unreadCount,
                                onPress: () => runMenuAction(() => navigateMainTab(navigation, 'Inbox')),
                            },
                            {
                                key: 'drafts',
                                label: 'Drafts',
                                icon: 'document-text-outline',
                                badge: drafts.length,
                                onPress: () =>
                                    runMenuAction(() => {
                                        void getDrafts()
                                            .then(setDrafts)
                                            .catch(() => {})
                                            .finally(() => setDraftsOpen(true));
                                    }),
                            },
                            {
                                key: 'scheduled',
                                label: 'Scheduled',
                                icon: 'time-outline',
                                onPress: () => runMenuAction(() => navigation.navigate('ScheduledPosts')),
                            },
                            {
                                key: 'safety',
                                label: 'Comment Safety',
                                icon: 'shield-checkmark-outline',
                                onPress: () =>
                                    runMenuAction(() => {
                                        setSettingsOpen(false);
                                        setCommentSafetyOpen(true);
                                    }),
                            },
                            {
                                key: 'security',
                                label: 'Security',
                                icon: 'lock-closed-outline',
                                onPress: () =>
                                    runMenuAction(() => {
                                        setSettingsOpen(false);
                                        setCommentSafetyOpen(false);
                                        setSecurityStep('phone');
                                        setSecurityModalOpen(true);
                                    }),
                            },
                            {
                                key: 'settings',
                                label: 'Settings',
                                icon: 'settings-outline',
                                onPress: () =>
                                    runMenuAction(() => {
                                        setCommentSafetyOpen(false);
                                        setSettingsOpen(true);
                                    }),
                            },
                        ] as const
                    ).map((row) => (
                        <TouchableOpacity
                            key={row.key}
                            style={styles.editSheetOption}
                            activeOpacity={0.85}
                            onPress={row.onPress}
                        >
                            <Icon name={row.icon} size={ox(24)} color="#FFFFFF" />
                            <Text style={styles.editSheetOptionText}>{row.label}</Text>
                            {'badge' in row && row.badge > 0 ? (
                                <View style={styles.menuBadge}>
                                    <Text style={styles.menuBadgeText}>
                                        {row.badge > 9 ? '9+' : row.badge}
                                    </Text>
                                </View>
                            ) : null}
                            <Icon name="chevron-forward" size={ox(20)} color="rgba(255,255,255,0.35)" />
                        </TouchableOpacity>
                    ))}
                </BottomSheetScrollView>
            </GazetteerBottomSheetModal>

            <Modal
                visible={placesSheetOpen}
                animationType="slide"
                transparent
                statusBarTranslucent
                onRequestClose={() => setPlacesSheetOpen(false)}
            >
                <View style={styles.menuOverlay}>
                    <Pressable style={styles.placesSheetBackdrop} onPress={() => setPlacesSheetOpen(false)} />
                    <View
                        style={[
                            styles.placesSheet,
                            { paddingBottom: Math.max(insets.bottom, 16), maxHeight: '78%' },
                        ]}
                    >
                        <LinearGradient
                            colors={['#000000', '#060609', '#140D2E', '#1E1344']}
                            locations={[0, 0.65, 0.84, 1]}
                            start={{ x: 0.5, y: 0 }}
                            end={{ x: 0.5, y: 1 }}
                            pointerEvents="none"
                            style={StyleSheet.absoluteFill}
                        />
                        <View style={styles.placesSheetHandle} />
                        <View style={styles.placesSheetHero}>
                            <Avatar
                                src={headerAvatarRaw || undefined}
                                name={user?.name || user?.handle || 'You'}
                                size={72}
                                cornerRadius={12}
                                hideBorder
                            />
                            <View style={styles.placesSheetHeroCopy}>
                                <Text style={styles.placesSheetTitle}>Places</Text>
                                <View style={styles.placesSheetHandleRow}>
                                    <Text style={styles.placesSheetHandleText} numberOfLines={1}>
                                        {formatProfileDisplayHandle(user?.handle || '')}
                                    </Text>
                                    <VerifiedBadge accountType={user?.accountType} size={14} />
                                </View>
                                <Text style={styles.placesSheetCount}>
                                    {traveledPlaces.length + favouritePlaces.length === 1
                                        ? '1 place'
                                        : `${traveledPlaces.length + favouritePlaces.length} places`}
                                </Text>
                            </View>
                            <TouchableOpacity
                                style={styles.placesSheetEditPill}
                                onPress={() => setOpenPassportCardRequest('places')}
                                accessibilityRole="button"
                                accessibilityLabel="Edit places"
                            >
                                <Text style={styles.placesSheetEdit}>Edit</Text>
                            </TouchableOpacity>
                        </View>
                        <ScrollView contentContainerStyle={styles.placesSheetList}>
                            {traveledPlaces.length === 0 && favouritePlaces.length === 0 ? (
                                <Text style={styles.placesSheetEmpty}>No places yet</Text>
                            ) : null}
                            {traveledPlaces.map((place) => (
                                <View key={`traveled-${place}`} style={styles.placesSheetCard}>
                                    <View style={styles.placesSheetBadge}>
                                        <Icon name="airplane-outline" size={22} color="#FFFFFF" />
                                    </View>
                                    <View style={styles.placesSheetCopy}>
                                        <Text style={styles.placesSheetPlaceName} numberOfLines={2}>
                                            {place}
                                        </Text>
                                        <Text style={styles.placesSheetPlaceSubtitle}>Traveled</Text>
                                    </View>
                                    <Icon name="chevron-forward" size={18} color="rgba(255,255,255,0.35)" />
                                </View>
                            ))}
                            {favouritePlaces.map((place) => (
                                <View key={`fav-${place}`} style={styles.placesSheetCard}>
                                    <View style={styles.placesSheetBadge}>
                                        <Icon name="heart-outline" size={22} color="#FFFFFF" />
                                    </View>
                                    <View style={styles.placesSheetCopy}>
                                        <Text style={styles.placesSheetPlaceName} numberOfLines={2}>
                                            {place}
                                        </Text>
                                        <Text style={styles.placesSheetPlaceSubtitle}>Favourite</Text>
                                    </View>
                                    <Icon name="chevron-forward" size={18} color="rgba(255,255,255,0.35)" />
                                </View>
                            ))}
                        </ScrollView>
                    </View>
                </View>
            </Modal>

            <ShareProfileSheet
                visible={shareProfileOpen}
                onClose={() => setShareProfileOpen(false)}
                handle={user?.handle || ''}
                name={user?.name || user?.handle || ''}
                avatarUrl={user?.avatarUrl}
                navigation={navigation}
            />

            <Modal
                visible={securityModalOpen}
                animationType="slide"
                transparent={true}
                statusBarTranslucent
                onRequestClose={closeSecurityModal}
            >
                <KeyboardAvoidingView
                    style={styles.securitySheetOverlay}
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                >
                    <Pressable style={styles.securitySheetBackdrop} onPress={closeSecurityModal} />
                    <View
                        style={[
                            styles.securitySheet,
                            {
                                width: Math.min(windowWidth - 32, 400),
                                paddingBottom: Math.max(insets.bottom, 16),
                            },
                        ]}
                    >
                        <PassportSheetCanvas tone="ucl" contentStyle={styles.securitySheetInner}>
                            <View style={styles.securityHandleWrap}>
                                <View style={styles.securityHandle} />
                            </View>
                            <Text style={styles.securityGazetteerLabel}>Gazetteer says</Text>
                            <View style={styles.securityIconWrap}>
                                <Icon name="chatbox-ellipses-outline" size={ox(44)} color="#FFFFFF" />
                            </View>
                            {securityStep === 'phone' ? (
                                <>
                                    <Text style={styles.securitySheetTitle}>Add phone</Text>
                                    <Text style={styles.securitySheetMessage}>
                                        We'll text you a verification code. Add your number for extra security and easier account recovery.
                                    </Text>
                                    <View style={styles.securityPhoneRow}>
                                        <TextInput
                                            value={phoneCountryCode}
                                            onChangeText={setPhoneCountryCode}
                                            placeholder="+353"
                                            placeholderTextColor="#9CA3AF"
                                            keyboardType="phone-pad"
                                            style={styles.securityCountryInput}
                                        />
                                        <TextInput
                                            value={phoneInput}
                                            onChangeText={setPhoneInput}
                                            placeholder="Phone number"
                                            placeholderTextColor="#9CA3AF"
                                            keyboardType="phone-pad"
                                            style={styles.securityPhoneInput}
                                        />
                                    </View>
                                    <TouchableOpacity
                                        style={[styles.securitySheetConfirm, securityBusy && styles.securityPrimaryButtonDisabled]}
                                        onPress={handleSendSecurityCode}
                                        disabled={securityBusy}
                                    >
                                        <Text style={styles.securitySheetConfirmText}>{securityBusy ? 'Sending...' : 'Continue'}</Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        style={styles.securitySheetCancel}
                                        onPress={closeSecurityModal}
                                        disabled={securityBusy}
                                    >
                                        <Text style={styles.securitySheetCancelText}>Not now</Text>
                                    </TouchableOpacity>
                                </>
                            ) : (
                                <>
                                    <Text style={styles.securitySheetTitle}>Enter 6-digit code</Text>
                                    <Text style={styles.securitySheetMessage}>Your code was sent to {pendingPhoneNumber}</Text>
                                    <TextInput
                                        value={otpInput}
                                        onChangeText={setOtpInput}
                                        placeholder="000000"
                                        placeholderTextColor="#9CA3AF"
                                        keyboardType="number-pad"
                                        maxLength={6}
                                        style={styles.securityCodeInput}
                                    />
                                    <TouchableOpacity
                                        style={[styles.securitySheetConfirm, securityBusy && styles.securityPrimaryButtonDisabled]}
                                        onPress={handleVerifySecurityCode}
                                        disabled={securityBusy}
                                    >
                                        <Text style={styles.securitySheetConfirmText}>{securityBusy ? 'Verifying...' : 'Verify'}</Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        style={styles.securitySheetCancel}
                                        onPress={closeSecurityModal}
                                        disabled={securityBusy}
                                    >
                                        <Text style={styles.securitySheetCancelText}>Cancel</Text>
                                    </TouchableOpacity>
                                </>
                            )}
                        </PassportSheetCanvas>
                    </View>
                </KeyboardAvoidingView>
            </Modal>

            <Modal
                visible={inviteFriendsOpen}
                animationType="slide"
                transparent={true}
                onRequestClose={() => setInviteFriendsOpen(false)}
            >
                <View style={styles.securityOverlay}>
                    <View style={styles.securityCard}>
                        <View style={styles.inviteHeaderRow}>
                            <Text style={styles.securityTitle}>Invite Friends</Text>
                            <TouchableOpacity onPress={() => setInviteFriendsOpen(false)} style={styles.inviteCloseBtn}>
                                <Icon name="close" size={ox(18)} color="#D1D5DB" />
                            </TouchableOpacity>
                        </View>
                        <TouchableOpacity
                            style={styles.inviteOption}
                            onPress={handleShareInviteToWhatsApp}
                        >
                            <View style={styles.inviteOptionRow}>
                                <Icon name="logo-whatsapp" size={ox(16)} color="#86EFAC" />
                                <Text style={styles.inviteOptionTitle}>Share to WhatsApp</Text>
                            </View>
                            <Text style={styles.inviteOptionBody}>Share the Gazetteer app with friends.</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.inviteOption}
                            onPress={handleShareInviteToMessenger}
                        >
                            <View style={styles.inviteOptionRow}>
                                <Icon name="chatbubble-ellipses" size={ox(16)} color="#60A5FA" />
                                <Text style={styles.inviteOptionTitle}>Share to Messenger</Text>
                            </View>
                            <Text style={styles.inviteOptionBody}>Share the Gazetteer app with friends.</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.inviteOption}
                            onPress={handleMatchContacts}
                            disabled={contactsSyncing}
                        >
                            <Text style={styles.inviteOptionTitle}>Find contacts</Text>
                            <Text style={styles.inviteOptionBody}>{contactsSyncing ? 'Syncing your phone contacts...' : 'Sync your phone contacts to discover friends.'}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.inviteOption}
                            onPress={handleInviteByQrOrLink}
                        >
                            <View style={styles.inviteOptionRow}>
                                <Icon name="qr-code-outline" size={ox(16)} color="#D1D5DB" />
                                <Text style={styles.inviteOptionTitle}>Invite by link or QR</Text>
                            </View>
                            <Text style={styles.inviteOptionBody}>Share your profile and connect faster.</Text>
                        </TouchableOpacity>
                        {inviteMatchedFriends.length > 0 && (
                            <View style={styles.inviteMatchesWrap}>
                                <Text style={styles.inviteMatchesLabel}>Matches ({inviteMatchedFriends.length})</Text>
                                {inviteMatchedFriends.map((friend) => (
                                    <View key={friend.id} style={styles.inviteMatchRow}>
                                        <View style={{ flex: 1 }}>
                                            <Text style={styles.inviteMatchTitle} numberOfLines={1}>
                                                {friend.display_name || friend.handle || friend.facebook_name || 'User'}
                                            </Text>
                                            <Text style={styles.inviteMatchHandle} numberOfLines={1}>{friend.handle}</Text>
                                        </View>
                                        <TouchableOpacity
                                            style={styles.inviteFollowBtn}
                                            onPress={async () => {
                                                if (!user?.id || !user?.handle) {
                                                    showProfileAlert({
                                                        title: 'Sign in required',
                                                        message: 'Log in to follow people.',
                                                        icon: 'alert',
                                                    });
                                                    return;
                                                }
                                                try {
                                                    const { followOrRequest } = await import('../utils/followOrRequest');
                                                    const result = await followOrRequest({
                                                        userId: String(user.id),
                                                        targetHandle: friend.handle,
                                                        viewerHandle: user.handle,
                                                        nextFollowing: true,
                                                    });
                                                    showProfileAlert({
                                                        title: result.requested
                                                            ? 'Follow Request Sent'
                                                            : result.following
                                                              ? 'Followed'
                                                              : 'Updated',
                                                        message: friend.handle,
                                                        icon: 'success',
                                                    });
                                                } catch {
                                                    showProfileAlert({
                                                        title: 'Error',
                                                        message: 'Could not follow right now.',
                                                        icon: 'alert',
                                                    });
                                                }
                                            }}
                                        >
                                            <Text style={styles.inviteFollowBtnText}>Follow</Text>
                                        </TouchableOpacity>
                                    </View>
                                ))}
                            </View>
                        )}
                    </View>
                </View>
            </Modal>

            <DraftsSheet
                visible={draftsOpen}
                drafts={drafts}
                onClose={handleDraftsDismiss}
                onResume={resumeDraft}
                onDelete={(draftId) => {
                    void handleDeleteDraft(draftId);
                }}
            />

            {/* Collections Modal */}
            <Modal
                visible={collectionsOpen}
                animationType="slide"
                transparent={true}
                onRequestClose={() => setCollectionsOpen(false)}
            >
                <View style={styles.modalOverlay}>
                    <View style={styles.modalContent}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Collections</Text>
                            <TouchableOpacity onPress={() => setCollectionsOpen(false)}>
                                <Icon name="close" size={ox(24)} color="#FFFFFF" />
                            </TouchableOpacity>
                        </View>
                        <ScrollView style={styles.modalBody}>
                            {collections.length > 0 ? (
                                collections.map((collection) => {
                                    const postCount = collection.postIds?.length || 0;
                                    return (
                                        <TouchableOpacity
                                            key={collection.id}
                                            style={styles.collectionModalItem}
                                            onPress={() => {
                                                setCollectionsOpen(false);
                                                navigation.navigate('CollectionFeed', {
                                                    collectionId: String(collection.id),
                                                    collectionName: collection.name,
                                                    initialCollection: collection,
                                                });
                                            }}
                                        >
                                            <CollectionCoverThumb
                                                collection={collection}
                                                posts={posts}
                                                style={styles.collectionModalThumbnail}
                                                iconSize={ox(24)}
                                            />
                                            <View style={styles.collectionModalInfo}>
                                                <Text style={styles.collectionModalName}>{collection.name}</Text>
                                                <Text style={styles.collectionModalCount}>
                                                    {postCount} {postCount === 1 ? 'post' : 'posts'}
                                                </Text>
                                            </View>
                                        </TouchableOpacity>
                                    );
                                })
                            ) : (
                                <Text style={styles.emptyText}>No collections yet</Text>
                            )}
                        </ScrollView>
                    </View>
                </View>
            </Modal>

            <MyFeedModal
                visible={myFeedOpen}
                onClose={closeMyFeed}
                posts={posts}
                navigation={navigation}
                onPostUpdated={handleMyFeedPostUpdated}
                onPostRemoved={handleMyFeedPostRemoved}
            />

            <CreateGroupModal
                visible={createGroupOpen}
                onClose={() => setCreateGroupOpen(false)}
                onCreated={(g) => {
                    setCreateGroupOpen(false);
                    navigation.navigate('Messages', {
                        chatGroupId: g.id,
                        kind: 'group',
                        groupName: g.name,
                        communityCreated: true,
                        communityCreatedName: g.name,
                    });
                }}
            />

            {/* Settings Modal */}
            <Modal
                visible={settingsOpen}
                animationType="slide"
                transparent={true}
                onRequestClose={() => setSettingsOpen(false)}
            >
                <View style={styles.modalOverlay}>
                    <View style={[styles.modalContent, styles.settingsSheet]}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Settings</Text>
                            <TouchableOpacity onPress={() => setSettingsOpen(false)}>
                                <Icon name="close" size={ox(24)} color="#FFFFFF" />
                            </TouchableOpacity>
                        </View>
                        <ScrollView
                            style={[styles.settingsModalScroll, { maxHeight: settingsModalScrollMaxHeight }]}
                            contentContainerStyle={styles.settingsModalBody}
                            showsVerticalScrollIndicator
                            keyboardShouldPersistTaps="handled"
                            nestedScrollEnabled
                        >
                            <View style={styles.safetySection}>
                                <Text style={styles.safetySectionTitle}>Comment safety</Text>
                                <Text style={styles.toggleDescription}>
                                    Who can comment, hidden words, and the review queue
                                </Text>
                                <TouchableOpacity
                                    style={[styles.smallActionButton, { alignSelf: 'flex-start', marginTop: ox(10) }]}
                                    onPress={() => {
                                        setSettingsOpen(false);
                                        setCommentSafetyOpen(true);
                                    }}
                                >
                                    <Text style={styles.smallActionButtonText}>Open comment safety</Text>
                                </TouchableOpacity>
                            </View>

                            <View style={styles.safetySection}>
                                <Text style={styles.safetySectionTitle}>Scheduled content</Text>
                                <Text style={styles.toggleDescription}>
                                    Post now, change the time, edit the caption, or delete a post before it goes live
                                </Text>
                                <TouchableOpacity
                                    style={[styles.smallActionButton, { alignSelf: 'flex-start', marginTop: ox(10) }]}
                                    onPress={() => {
                                        setSettingsOpen(false);
                                        navigation.navigate('ScheduledPosts');
                                    }}
                                >
                                    <Text style={styles.smallActionButtonText}>Open scheduled posts</Text>
                                </TouchableOpacity>
                            </View>

                            <View style={styles.safetySection}>
                                <Text style={styles.safetySectionTitle}>Invite friends</Text>
                                <Text style={styles.toggleDescription}>Share Gazetteer with people you want on here</Text>
                                <TouchableOpacity
                                    style={[styles.smallActionButton, { alignSelf: 'flex-start', marginTop: ox(10) }]}
                                    onPress={() => {
                                        setSettingsOpen(false);
                                        setInviteFriendsOpen(true);
                                    }}
                                >
                                    <Text style={styles.smallActionButtonText}>Invite friends</Text>
                                </TouchableOpacity>
                            </View>

                            <View style={styles.safetySection}>
                                <Text style={styles.safetySectionTitle}>Content preferences</Text>
                                <Text style={styles.toggleDescription}>Edit preferred locations for feed suggestions</Text>
                                <TouchableOpacity
                                    style={[styles.smallActionButton, { alignSelf: 'flex-start', marginTop: ox(10) }]}
                                    onPress={() => {
                                        setSettingsOpen(false);
                                        navigation.navigate('ContentPreferences');
                                    }}
                                >
                                    <Text style={styles.smallActionButtonText}>Open preferences</Text>
                                </TouchableOpacity>
                            </View>

                            <View style={styles.safetySection}>
                                <Text style={styles.safetySectionTitle}>Stories</Text>
                                <Text style={styles.toggleDescription}>
                                    Photo, video, and text Shorts
                                </Text>
                                <TouchableOpacity
                                    style={[styles.smallActionButton, { alignSelf: 'flex-start', marginTop: ox(10) }]}
                                    onPress={() => {
                                        setSettingsOpen(false);
                                        setAddToStoryOpen(true);
                                    }}
                                >
                                    <Text style={styles.smallActionButtonText}>Upload to Shorts</Text>
                                </TouchableOpacity>
                            </View>

                            <View style={styles.safetySection}>
                                <Text style={styles.safetySectionTitle}>Video playback</Text>
                                <Text style={styles.toggleDescription}>
                                    Feed autoplay and default mute for videos
                                </Text>
                                <TouchableOpacity
                                    style={[styles.smallActionButton, { alignSelf: 'flex-start', marginTop: ox(10) }]}
                                    onPress={() => {
                                        setSettingsOpen(false);
                                        navigation.navigate('VideoPlaybackSettings');
                                    }}
                                >
                                    <Text style={styles.smallActionButtonText}>Playback settings</Text>
                                </TouchableOpacity>
                            </View>

                            <View style={styles.safetySection}>
                                <Text style={styles.safetySectionTitle}>Phone number</Text>
                                <Text style={styles.toggleDescription}>
                                    Text a code to a new number and update your account
                                </Text>
                                <TouchableOpacity
                                    style={[styles.smallActionButton, { alignSelf: 'flex-start', marginTop: ox(10) }]}
                                    onPress={() => {
                                        setSettingsOpen(false);
                                        navigation.navigate('ChangePhoneNumber');
                                    }}
                                >
                                    <Text style={styles.smallActionButtonText}>Change phone number</Text>
                                </TouchableOpacity>
                            </View>

                            <View style={styles.safetySection}>
                                <Text style={styles.safetySectionTitle}>Privacy</Text>
                                <View style={styles.toggleRow}>
                                    <View style={styles.toggleInfo}>
                                        <Text style={styles.toggleLabel}>Private account</Text>
                                        <Text style={styles.toggleDescription}>Only approved followers can view your profile</Text>
                                    </View>
                                    <TouchableOpacity
                                        style={[styles.toggleTrack, isPrivate && styles.toggleTrackActive]}
                                        onPress={handleTogglePrivacy}
                                        disabled={isTogglingPrivacy}
                                    >
                                        <View style={[styles.toggleThumb, isPrivate && styles.toggleThumbActive]} />
                                    </TouchableOpacity>
                                </View>
                            </View>

                            <View style={styles.safetySection}>
                                <View style={styles.safetySectionHeader}>
                                    <Text style={styles.safetySectionTitle}>Push Notifications</Text>
                                    <TouchableOpacity
                                            style={styles.smallActionButton}
                                            onPress={() => {
                                                showProfileAlert({
                                                    title: 'Reset notifications?',
                                                    message: 'Every alert type turns back on for this phone.',
                                                    icon: 'alert',
                                                    showCancelButton: true,
                                                    confirmButtonText: 'Reset',
                                                    cancelButtonText: 'Cancel',
                                                    onConfirm: () => {
                                                        setProfileAlert(null);
                                                        setNotificationPrefs(resetNotificationPreferences());
                                                    },
                                                });
                                            }}
                                        >
                                            <Text style={styles.smallActionButtonText}>Reset</Text>
                                        </TouchableOpacity>
                                </View>

                                <PushNotificationSettingsRow
                                    active={settingsOpen}
                                    onBeforePermissionModal={() => setSettingsOpen(false)}
                                />

                                <View style={styles.toggleRow}>
                                    <View style={styles.toggleInfo}>
                                        <Text style={styles.toggleLabel}>Enable notifications</Text>
                                        <Text style={styles.toggleDescription}>Master switch for alerts on this device</Text>
                                    </View>
                                    <TouchableOpacity
                                        style={[styles.toggleTrack, notificationPrefs.enabled && styles.toggleTrackActive]}
                                        onPress={() => {
                                            const next = { ...notificationPrefs, enabled: !notificationPrefs.enabled };
                                            setNotificationPrefs(next);
                                            void saveNotificationPreferencesAsync(next);
                                        }}
                                    >
                                        <View style={[styles.toggleThumb, notificationPrefs.enabled && styles.toggleThumbActive]} />
                                    </TouchableOpacity>
                                </View>

                                {notificationPrefs.enabled && (
                                    <View>
                                        {[
                                            ['directMessages', 'Direct Messages'],
                                            ['groupChats', 'Group Chat'],
                                            ['likes', 'Likes'],
                                            ['comments', 'Comments'],
                                            ['replies', 'Replies'],
                                            ['follows', 'Follows'],
                                            ['followRequests', 'Follow Requests'],
                                            ['storyInsights', 'Story Insights'],
                                            ['shares', 'Shares'],
                                            ['reclips', 'Reclips'],
                                        ].map(([key, label]) => (
                                            <View key={key} style={styles.toggleRow}>
                                                <Text style={styles.toggleLabel}>{label}</Text>
                                                <TouchableOpacity
                                                    style={[
                                                        styles.toggleTrack,
                                                        (notificationPrefs as any)[key] && styles.toggleTrackActive,
                                                    ]}
                                                    onPress={() => {
                                                        const next = {
                                                            ...notificationPrefs,
                                                            [key]: !(notificationPrefs as any)[key],
                                                        } as NotificationPreferences;
                                                        setNotificationPrefs(next);
                                                        void saveNotificationPreferencesAsync(next);
                                                    }}
                                                >
                                                    <View
                                                        style={[
                                                            styles.toggleThumb,
                                                            (notificationPrefs as any)[key] && styles.toggleThumbActive,
                                                        ]}
                                                    />
                                                </TouchableOpacity>
                                            </View>
                                        ))}
                                    </View>
                                )}
                            </View>

                            <TouchableOpacity
                                style={styles.logoutButton}
                                onPress={handleLogout}
                            >
                                <Text style={styles.logoutButtonText}>Logout</Text>
                            </TouchableOpacity>
                        </ScrollView>
                    </View>
                </View>
            </Modal>

            <CommentSafetyModal
                visible={commentSafetyOpen}
                onClose={() => setCommentSafetyOpen(false)}
                ownerHandle={user?.handle}
                onOpenPost={handleOpenPostFromCommentSafety}
                showAlert={showProfileAlert}
            />

            <GazetteerBottomSheetModal
                visible={editSheetOpen}
                onDismiss={closeEditSheet}
                snapPoints={['78%']}
                horizontalInset={0}
                bottomInset={0}
                enablePanDownToClose
                backgroundStyle={styles.editSheetBg}
                handleIndicatorStyle={styles.editSheetHandleIndicator}
            >
                <BottomSheetScrollView
                    contentContainerStyle={[
                        styles.editSheetScrollContent,
                        { paddingBottom: Math.max(insets.bottom, ox(28)) },
                    ]}
                    keyboardShouldPersistTaps="handled"
                    bounces={false}
                    showsVerticalScrollIndicator={false}
                >
                    <View style={styles.editSheetHeader}>
                        <Text style={styles.editSheetTitle}>Edit Profile</Text>
                        <TouchableOpacity
                            style={styles.editSheetConfirm}
                            onPress={closeEditSheet}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            accessibilityLabel="Close edit profile"
                        >
                            <Icon name="checkmark" size={ox(20)} color="#FFFFFF" />
                        </TouchableOpacity>
                    </View>

                    <TouchableOpacity
                        style={styles.editSheetOption}
                        activeOpacity={0.85}
                        onPress={() => setOpenPassportCardRequest('places')}
                    >
                        <Icon name="map-outline" size={ox(24)} color="#FFFFFF" />
                        <Text style={styles.editSheetOptionText}>Places</Text>
                        <Icon name="chevron-forward" size={ox(20)} color="rgba(255,255,255,0.35)" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.editSheetOption}
                        activeOpacity={0.85}
                        onPress={() => {
                            closeEditSheet();
                            setShowProfilePictureModal(true);
                        }}
                    >
                        <Icon name="person-circle-outline" size={ox(24)} color="#FFFFFF" />
                        <Text style={styles.editSheetOptionText}>Change Profile Picture</Text>
                        <Icon name="chevron-forward" size={ox(20)} color="rgba(255,255,255,0.35)" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.editSheetOption}
                        activeOpacity={0.85}
                        onPress={() => {
                            closeEditSheet();
                            navigation.navigate('AvatarCreator');
                        }}
                    >
                        <Icon name="color-wand-outline" size={ox(24)} color="#FFFFFF" />
                        <Text style={styles.editSheetOptionText}>Create your avatar</Text>
                        <Icon name="chevron-forward" size={ox(20)} color="rgba(255,255,255,0.35)" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.editSheetOption}
                        activeOpacity={0.85}
                        onPress={() => {
                            closeEditSheet();
                            void handleTogglePrivacy();
                        }}
                        disabled={isTogglingPrivacy}
                    >
                        <Icon
                            name={isPrivate ? 'lock-closed' : 'lock-open'}
                            size={ox(24)}
                            color="#FFFFFF"
                        />
                        <Text style={styles.editSheetOptionText}>
                            {isPrivate ? 'Private account' : 'Public account'}
                        </Text>
                        <Icon name="chevron-forward" size={ox(20)} color="rgba(255,255,255,0.35)" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.editSheetOption}
                        activeOpacity={0.85}
                        onPress={() => setOpenPassportCardRequest('account')}
                    >
                        <Icon name="ribbon-outline" size={ox(24)} color="#FFFFFF" />
                        <Text style={styles.editSheetOptionText}>Account type</Text>
                        <Icon name="chevron-forward" size={ox(20)} color="rgba(255,255,255,0.35)" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.editSheetOption}
                        activeOpacity={0.85}
                        onPress={() => setOpenPassportCardRequest('name')}
                    >
                        <Icon name="person-outline" size={ox(24)} color="#FFFFFF" />
                        <Text style={styles.editSheetOptionText}>Name</Text>
                        <Icon name="chevron-forward" size={ox(20)} color="rgba(255,255,255,0.35)" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.editSheetOption}
                        activeOpacity={0.85}
                        onPress={() => setOpenPassportCardRequest('bio')}
                    >
                        <Icon name="create-outline" size={ox(24)} color="#FFFFFF" />
                        <Text style={styles.editSheetOptionText}>Bio</Text>
                        <Icon name="chevron-forward" size={ox(20)} color="rgba(255,255,255,0.35)" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.editSheetOption}
                        activeOpacity={0.85}
                        onPress={() => setOpenPassportCardRequest('link')}
                    >
                        <Icon name="link-outline" size={ox(24)} color="#FFFFFF" />
                        <Text style={styles.editSheetOptionText}>Link</Text>
                        <Icon name="chevron-forward" size={ox(20)} color="rgba(255,255,255,0.35)" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.editSheetOption}
                        activeOpacity={0.85}
                        onPress={() => setOpenPassportCardRequest('social')}
                    >
                        <Icon name="link-outline" size={ox(24)} color="#FFFFFF" />
                        <Text style={styles.editSheetOptionText}>Social Links</Text>
                        <Icon name="chevron-forward" size={ox(20)} color="rgba(255,255,255,0.35)" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.editSheetOption}
                        activeOpacity={0.85}
                        onPress={() => setOpenPassportCardRequest('location')}
                    >
                        <Icon name="location-outline" size={ox(24)} color="#FFFFFF" />
                        <Text style={styles.editSheetOptionText}>Location</Text>
                        <Icon name="chevron-forward" size={ox(20)} color="rgba(255,255,255,0.35)" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.editSheetOption}
                        activeOpacity={0.85}
                        onPress={() => setOpenPassportCardRequest('interests')}
                    >
                        <Icon name="heart-outline" size={ox(24)} color="#FFFFFF" />
                        <Text style={styles.editSheetOptionText}>Interests</Text>
                        <Icon name="chevron-forward" size={ox(20)} color="rgba(255,255,255,0.35)" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.editSheetOption}
                        activeOpacity={0.85}
                        onPress={() => setOpenPassportCardRequest('flag')}
                    >
                        <Icon name="flag-outline" size={ox(24)} color="#FFFFFF" />
                        <Text style={styles.editSheetOptionText}>Country Flag</Text>
                        <Icon name="chevron-forward" size={ox(20)} color="rgba(255,255,255,0.35)" />
                    </TouchableOpacity>
                </BottomSheetScrollView>
            </GazetteerBottomSheetModal>

            <ProfilePassportCards
                navigation={navigation}
                isPrivate={isPrivate}
                editorsOnly
                onPressPhoto={() => {
                    closeEditSheet();
                    setShowProfilePictureModal(true);
                }}
                openCardRequest={openPassportCardRequest}
                onOpenCardRequestHandled={() => setOpenPassportCardRequest(null)}
            />

            <ViewProfileConnectionsModal
                visible={audienceSheetOpen}
                onClose={closeAudience}
                scope={audienceScope}
                onScopeChange={setAudienceScope}
                search={audienceSearch}
                onSearchChange={setAudienceSearch}
                rows={audienceRows}
                loading={audienceLoading}
                loadingMore={false}
                viewerHandle={user?.handle}
                followMap={audienceFollowMap}
                requestMap={audienceRequestMap}
                actionLoadingMap={audienceActionLoading}
                viewerOwnsList
                onToggleFollow={toggleAudienceFollow}
                onRemoveFollower={removeAudienceFollower}
                onDismissSuggested={dismissSuggested}
                onUndoDismissSuggested={undoDismissSuggested}
                onOpenProfile={(handle) => {
                    setAudienceSheetOpen(false);
                    navigation.navigate('ViewProfile', { handle });
                }}
            />

            {gridTap ? (
                <ProfileGridPeekSheet
                    post={gridTap.post}
                    origin={gridTap.origin}
                    profileHandle={gridTap.post.userHandle || user?.handle || ''}
                    onClose={() => setGridTap(null)}
                    onAddToStory={() => {
                        const tapped = gridTap.post;
                        setGridTap(null);
                        // Modal offers Share or Remove from Shorts when already live.
                        setGridStoryPost(tapped);
                    }}
                    onShare={() => {
                        setGridSharePost(gridTap.post);
                        setGridTap(null);
                    }}
                    onViewFullscreen={() => {
                        const tapped = gridTap.post;
                        setGridTap(null);
                        openProfileGridInFullscreen(navigation, tapped, posts);
                    }}
                />
            ) : null}
            <ShareToStoriesModal
                visible={gridStoryPost != null}
                post={gridStoryPost}
                onClose={() => setGridStoryPost(null)}
            />
            <FeedShareModal
                isOpen={gridSharePost != null}
                post={gridSharePost}
                onClose={() => setGridSharePost(null)}
            />

            <GazetteerAlertSheet
                visible={profileAlert !== null}
                variant="card"
                title={profileAlert?.title ?? ''}
                message={profileAlert?.message}
                icon={profileAlert?.icon}
                confirmButtonText={profileAlert?.confirmButtonText ?? 'OK'}
                cancelButtonText={profileAlert?.cancelButtonText ?? 'Cancel'}
                showCancelButton={profileAlert?.showCancelButton ?? false}
                confirmDestructive={profileAlert?.confirmDestructive ?? false}
                onConfirm={() => {
                    if (profileAlert?.onConfirm) {
                        profileAlert.onConfirm();
                        return;
                    }
                    dismissProfileAlert();
                }}
                onDismiss={dismissProfileAlert}
            />

            <Modal
                visible={shortsChoiceOpen}
                animationType="slide"
                transparent
                statusBarTranslucent
                onRequestClose={() => setShortsChoiceOpen(false)}
            >
                <View style={styles.menuOverlay}>
                    <Pressable style={styles.menuBackdrop} onPress={() => setShortsChoiceOpen(false)} />
                    <View style={[styles.menuSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
                        <View style={styles.menuHandle} />
                        <Text style={styles.menuTitle}>Shorts</Text>
                        <TouchableOpacity
                            style={styles.menuRow}
                            activeOpacity={0.7}
                            onPress={() => {
                                setShortsChoiceOpen(false);
                                setAddToStoryOpen(true);
                            }}
                        >
                            <Icon name="add-circle-outline" size={24} color="#FFFFFF" />
                            <Text style={styles.menuLabel}>Add shorts</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.menuRow}
                            activeOpacity={0.7}
                            disabled={shortsBusy}
                            onPress={() => {
                                setShortsChoiceOpen(false);
                                void openOwnShorts();
                            }}
                        >
                            <Icon name="play-circle-outline" size={24} color="#FFFFFF" />
                            <Text style={styles.menuLabel}>View shorts</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>

            <Modal
                visible={shortsEmptyOpen}
                transparent
                animationType="fade"
                statusBarTranslucent
                onRequestClose={() => setShortsEmptyOpen(false)}
            >
                <View style={styles.shortsEmptyOverlay}>
                    <Pressable
                        style={StyleSheet.absoluteFill}
                        onPress={() => setShortsEmptyOpen(false)}
                    />
                    <View style={styles.shortsEmptyCard}>
                        <View style={styles.shortsEmptyIconWrap}>
                            <Icon name="sparkles-outline" size={ox(28)} color="#E9D5FF" />
                        </View>
                        <Text style={styles.shortsEmptyTitle}>No stories uploaded</Text>
                        <Text style={styles.shortsEmptyBody}>
                            Share a photo, video, or text Short to appear here for 24 hours.
                        </Text>
                        <TouchableOpacity
                            style={styles.shortsEmptyPrimary}
                            activeOpacity={0.88}
                            onPress={() => {
                                setShortsEmptyOpen(false);
                                setAddToStoryOpen(true);
                            }}
                        >
                            <Icon name="sparkles-outline" size={ox(16)} color="#0B0711" />
                            <Text style={styles.shortsEmptyPrimaryText}>Upload to Shorts</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.shortsEmptySecondary}
                            onPress={() => setShortsEmptyOpen(false)}
                        >
                            <Text style={styles.shortsEmptySecondaryText}>Not now</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </Modal>

            <AddToStorySheet
                visible={addToStoryOpen}
                onDismiss={() => setAddToStoryOpen(false)}
                navigation={navigation}
            />
            </LinearGradient>

            <ProfilePictureModal
                visible={showProfilePictureModal}
                onClose={() => setShowProfilePictureModal(false)}
                onCreateAvatar={() => navigation.navigate('AvatarCreator')}
            />
            <InAppLinkBrowserSheet
                visible={profileLinkBrowserUrl != null}
                url={profileLinkBrowserUrl}
                onClose={() => setProfileLinkBrowserUrl(null)}
            />
        </GazetteerScreenShell>
    );
};

    const styles = StyleSheet.create({
        passportShell: {
            backgroundColor: '#05050A',
        },
        passportCanvas: {
            flex: 1,
            backgroundColor: 'transparent',
        },
    loadingShell: {
        justifyContent: 'center',
        alignItems: 'center',
    },
    container: {
        flex: 1,
        backgroundColor: 'transparent',
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: ox(16),
        paddingVertical: ox(12),
        backgroundColor: 'transparent',
        gap: ox(12),
    },
    headerMenuBtn: {
        width: ox(38),
        height: ox(38),
        alignItems: 'center',
        justifyContent: 'center',
    },
    identityRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
    },
    identityTextCol: {
        flex: 1,
        minWidth: 0,
        paddingRight: 12,
        paddingTop: 2,
    },
    identityName: {
        fontSize: 34,
        fontWeight: '700',
        color: '#FFFFFF',
        letterSpacing: -0.6,
        lineHeight: 38,
    },
    identityHandleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 2,
    },
    identityHandle: {
        fontSize: 16,
        fontWeight: '400',
        color: '#8E8E93',
        flexShrink: 1,
    },
    identityStats: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        marginTop: 16,
    },
    identityStat: {
        flex: 1,
        alignItems: 'flex-start',
    },
    identityStatNumber: {
        fontSize: 17,
        fontWeight: '700',
        color: '#FFFFFF',
    },
    identityStatLabel: {
        fontSize: 13,
        color: '#8E8E93',
        marginTop: 1,
    },
    identityActions: {
        flexDirection: 'row',
        gap: 6,
        marginTop: 16,
    },
    identityActionBtn: {
        flex: 1,
        height: 44,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 4,
        backgroundColor: '#FFFFFF',
    },
    identityActionText: {
        color: '#000000',
        fontSize: 13,
        fontWeight: '600',
    },
    identityBio: {
        marginTop: 12,
        fontSize: 16,
        lineHeight: 21,
        color: '#FFFFFF',
    },
    socialLinksRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: ox(10),
        marginTop: 10,
    },
    socialLinkIcon: {
        width: ox(28),
        height: ox(28),
        alignItems: 'center',
        justifyContent: 'center',
    },
    socialXGlyph: {
        color: '#FFFFFF',
        fontSize: ox(18),
        fontWeight: '700',
    },
    mediaTabsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingBottom: 12,
    },
    mediaTab: {
        height: 32,
        paddingHorizontal: 14,
        borderRadius: 999,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    mediaTabActive: {
        backgroundColor: '#FFFFFF',
    },
    mediaTabText: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '600',
    },
    mediaTabTextActive: {
        color: '#000000',
    },
    pinnedMediaTabs: {
        position: 'absolute',
        left: 0,
        right: 0,
        zIndex: 8,
        paddingHorizontal: 16,
        paddingTop: 8,
        backgroundColor: UCL_CANVAS_NAVY,
    },
    menuOverlay: {
        flex: 1,
        justifyContent: 'flex-end',
    },
    menuBackdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0,0,0,0.45)',
    },
    menuSheet: {
        backgroundColor: '#16161A',
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
    },
    placesSheetBackdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0,0,0,0.55)',
    },
    placesSheet: {
        backgroundColor: '#000000',
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        overflow: 'hidden',
    },
    placesSheetHandle: {
        alignSelf: 'center',
        width: 40,
        height: 4,
        borderRadius: 2,
        marginTop: 10,
        marginBottom: 14,
        backgroundColor: '#555555',
    },
    placesSheetHero: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingBottom: 16,
        gap: 12,
    },
    placesSheetHeroCopy: {
        flex: 1,
        minWidth: 0,
        justifyContent: 'center',
    },
    placesSheetHandleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        marginTop: 3,
    },
    placesSheetHandleText: {
        flexShrink: 1,
        color: 'rgba(255,255,255,0.55)',
        fontSize: 13,
        fontWeight: '500',
    },
    placesSheetCount: {
        marginTop: 3,
        color: 'rgba(255,255,255,0.45)',
        fontSize: 12,
        fontWeight: '500',
    },
    placesSheetList: {
        paddingHorizontal: 16,
        paddingBottom: 8,
        gap: 8,
    },
    placesSheetCard: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: 'rgba(255,255,255,0.05)',
        borderRadius: 14,
        paddingHorizontal: 12,
        paddingVertical: 10,
        gap: 12,
    },
    placesSheetBadge: {
        width: 48,
        height: 48,
        borderRadius: 10,
        backgroundColor: 'rgba(255,255,255,0.08)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    placesSheetCopy: {
        flex: 1,
        minWidth: 0,
        justifyContent: 'center',
    },
    placesSheetPlaceName: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '700',
    },
    placesSheetPlaceSubtitle: {
        marginTop: 2,
        color: 'rgba(255,255,255,0.55)',
        fontSize: 12,
        fontWeight: '500',
    },
    placesSheetEditPill: {
        backgroundColor: 'rgba(255,255,255,0.08)',
        borderRadius: 16,
        paddingHorizontal: 14,
        paddingVertical: 7,
        alignSelf: 'flex-start',
        marginTop: 4,
    },
    menuHandle: {
        alignSelf: 'center',
        width: 40,
        height: 4,
        borderRadius: 2,
        marginTop: 8,
        backgroundColor: 'rgba(255,255,255,0.28)',
    },
    menuTitle: {
        textAlign: 'center',
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '700',
        paddingVertical: 14,
    },
    menuRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 16,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: 'rgba(255,255,255,0.08)',
    },
    menuRowLast: {
        borderBottomWidth: 0,
    },
    menuLabel: {
        flex: 1,
        marginLeft: 14,
        color: '#FFFFFF',
        fontSize: 16,
    },
    menuBadge: {
        minWidth: 22,
        height: 22,
        borderRadius: 11,
        paddingHorizontal: 6,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#EF4444',
    },
    menuBadgeText: {
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: '700',
    },
    placesSheetEmpty: {
        color: 'rgba(255,255,255,0.62)',
        fontSize: 15,
        textAlign: 'center',
        paddingVertical: 28,
        paddingHorizontal: 16,
    },
    placesSheetTitle: {
        color: '#FFFFFF',
        fontSize: 20,
        fontWeight: '700',
    },
    placesSheetEdit: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '600',
    },
    headerLeftActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
    },
    headerBackBtn: {
        width: ox(44),
        height: ox(44),
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: ox(-6),
    },
    headerGlassBtn: {
        width: ox(38),
        height: ox(38),
        borderRadius: ox(19),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: UEFA_GLASS_BG,
        borderWidth: 1,
        borderColor: UEFA_GLASS_BORDER,
    },
    headerShortsBtn: {
        width: ox(38),
        height: ox(38),
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerShortsBtnDisabled: {
        opacity: 0.55,
    },
    headerShortsRing: {
        width: ox(38),
        height: ox(38),
        borderRadius: ox(19),
        padding: 1.5,
    },
    headerShortsInner: {
        flex: 1,
        borderRadius: ox(17.5),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.85)',
    },
    headerShortsBadge: {
        position: 'absolute',
        top: ox(2),
        right: ox(2),
        width: ox(8),
        height: ox(8),
        borderRadius: ox(4),
        backgroundColor: '#C084FC',
        borderWidth: 1,
        borderColor: 'rgba(11,7,17,0.9)',
        zIndex: 2,
    },
    shortsEmptyOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.72)',
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: ox(24),
    },
    shortsEmptyCard: {
        width: '100%',
        maxWidth: 360,
        borderRadius: ox(18),
        paddingHorizontal: ox(22),
        paddingVertical: ox(24),
        backgroundColor: UCL_CANVAS_NAVY,
        borderWidth: 1,
        borderColor: 'rgba(167,139,250,0.28)',
        alignItems: 'center',
    },
    shortsEmptyIconWrap: {
        width: ox(56),
        height: ox(56),
        borderRadius: ox(28),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(124,58,237,0.28)',
        borderWidth: 1,
        borderColor: 'rgba(216,180,254,0.35)',
        marginBottom: ox(14),
    },
    shortsEmptyTitle: {
        color: '#FFFFFF',
        fontSize: ox(18),
        fontWeight: '700',
        textAlign: 'center',
        marginBottom: ox(8),
    },
    shortsEmptyBody: {
        color: 'rgba(226,232,240,0.78)',
        fontSize: ox(13),
        lineHeight: ox(19),
        textAlign: 'center',
        marginBottom: ox(20),
    },
    shortsEmptyPrimary: {
        width: '100%',
        minHeight: ox(48),
        borderRadius: ox(999),
        backgroundColor: '#FFFFFF',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(8),
        marginBottom: ox(10),
    },
    shortsEmptyPrimaryText: {
        color: '#0B0711',
        fontSize: ox(15),
        fontWeight: '700',
    },
    shortsEmptySecondary: {
        paddingVertical: ox(8),
        paddingHorizontal: ox(12),
    },
    shortsEmptySecondaryText: {
        color: 'rgba(226,232,240,0.72)',
        fontSize: ox(13),
        fontWeight: '600',
    },
    profileViewsBtn: {
        width: ox(38),
        height: ox(38),
        alignItems: 'center',
        justifyContent: 'center',
    },
    profileViewsRing: {
        width: ox(38),
        height: ox(38),
        borderRadius: ox(19),
        padding: 1.5,
    },
    profileViewsInner: {
        flex: 1,
        borderRadius: ox(17.5),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.85)',
    },
    profileViewsBadge: {
        position: 'absolute',
        top: ox(2),
        right: ox(2),
        width: ox(8),
        height: ox(8),
        borderRadius: ox(4),
        backgroundColor: '#A78BFA',
        borderWidth: 1,
        borderColor: 'rgba(11,7,17,0.9)',
        zIndex: 2,
    },
    title: {
        flexShrink: 1,
        fontSize: ox(20),
        fontWeight: '700',
        color: '#FFFFFF',
        textAlign: 'center',
    },
    headerNameBtn: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(6),
        paddingHorizontal: ox(4),
    },
    profileSection: {
        paddingHorizontal: profilePassportScrollInset,
        paddingTop: ox(8),
        paddingBottom: ox(16),
    },
    profileInfoCentered: {
        marginBottom: ox(16),
        alignItems: 'center',
    },
    userInfoCentered: {
        alignItems: 'center',
    },
    userName: {
        fontSize: ox(20),
        fontWeight: '700',
        color: '#FFFFFF',
        textAlign: 'center',
    },
    userHandle: {
        fontSize: ox(15),
        color: '#E2E8F0',
        marginTop: ox(2),
        textAlign: 'center',
    },
    accountBadgeWrapCentered: {
        marginTop: ox(8),
    },
    userBioCentered: {
        fontSize: ox(13),
        color: '#FFFFFF',
        marginTop: ox(6),
        textAlign: 'center',
        opacity: 0.9,
    },
    statsContainer: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        gap: ox(6),
        marginBottom: ox(16),
    },
    statItemGlass: {
        flex: 1,
        alignItems: 'center',
        paddingVertical: ox(10),
        paddingHorizontal: ox(2),
        borderRadius: ox(14),
        backgroundColor: UEFA_GLASS_BG,
        borderWidth: 1,
        borderColor: UEFA_GLASS_BORDER,
    },
    statNumber: {
        fontSize: ox(16),
        fontWeight: '700',
        color: '#FFFFFF',
    },
    statLabel: {
        fontSize: ox(11),
        color: '#E2E8F0',
        marginTop: ox(2),
    },
    profileActionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(10),
    },
    editProfilePrimaryBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(6),
        paddingVertical: ox(10),
        borderRadius: ox(12),
        backgroundColor: '#FFFFFF',
    },
    editProfilePrimaryText: {
        fontSize: ox(14),
        fontWeight: '700',
        color: '#0A194E',
    },
    editProfileSecondaryBtn: {
        width: ox(42),
        height: ox(42),
        borderRadius: ox(12),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: UEFA_GLASS_BG,
        borderWidth: 1,
        borderColor: UEFA_GLASS_BORDER,
    },
    editButton: {
        backgroundColor: '#1F2937',
        paddingVertical: ox(9),
        paddingHorizontal: ox(20),
        borderRadius: ox(9),
        alignSelf: 'center',
        borderWidth: 1,
        borderColor: '#374151',
    },
    editButtonText: {
        fontSize: ox(15),
        fontWeight: '600',
        color: '#FFFFFF',
    },
    profileScroll: {
        flex: 1,
        backgroundColor: 'transparent',
    },
    profileScrollContent: {
        flexGrow: 1,
        paddingBottom: ox(24),
        backgroundColor: 'transparent',
    },
    postsSection: {
        backgroundColor: 'transparent',
    },
    postsGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
    },
    collectionsGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        paddingHorizontal: ox(10),
        paddingTop: ox(8),
        paddingBottom: ox(16),
    },
    collectionCard: {
        width: '50%',
        padding: ox(6),
    },
    collectionCardSurface: {
        borderRadius: ox(16),
        overflow: 'hidden',
        backgroundColor: 'rgba(2, 11, 38, 0.75)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.15)',
    },
    collectionCardThumb: {
        width: '100%',
        aspectRatio: 1,
        backgroundColor: '#111827',
        overflow: 'hidden',
    },
    collectionCardImage: {
        width: '100%',
        height: '100%',
        backgroundColor: '#111827',
    },
    collectionCardPlaceholder: {
        width: '100%',
        height: '100%',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#111827',
    },
    collectionCardMeta: {
        paddingHorizontal: ox(10),
        paddingTop: ox(8),
        paddingBottom: ox(10),
    },
    postsEmptyState: {
        alignItems: 'center',
        paddingVertical: ox(32),
        paddingHorizontal: ox(16),
    },
    postsHeader: {
        flexDirection: 'row',
        justifyContent: 'center',
        paddingVertical: ox(12),
        borderTopWidth: 1,
        borderTopColor: UEFA_GLASS_BORDER,
        gap: ox(32),
    },
    postsTab: {
        paddingHorizontal: ox(20),
        paddingVertical: ox(8),
    },
    postsTabActive: {
        borderBottomWidth: 2,
        borderBottomColor: '#FFFFFF',
    },
    postItem: {
        width: '33.3333%',
        aspectRatio: 3 / 4,
        padding: 1,
    },
    editSheetBg: {
        backgroundColor: UCL_CANVAS_NAVY,
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
    },
    editSheetHandleIndicator: {
        width: 40,
        backgroundColor: 'rgba(255,255,255,0.28)',
    },
    editSheetHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: ox(28),
    },
    editSheetTitle: {
        color: '#FFFFFF',
        fontSize: ox(22),
        fontWeight: '700',
        letterSpacing: -0.2,
    },
    editSheetConfirm: {
        width: ox(34),
        height: ox(34),
        borderRadius: ox(17),
        backgroundColor: '#0095F6',
        alignItems: 'center',
        justifyContent: 'center',
    },
    editSheetScrollContent: {
        paddingHorizontal: ox(18),
        paddingTop: ox(4),
    },
    editSheetOption: {
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: ox(52),
        gap: ox(14),
        marginBottom: ox(4),
    },
    editSheetOptionText: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: ox(17),
        fontWeight: '400',
    },
    postImage: {
        width: '100%',
        height: '100%',
        backgroundColor: '#111827',
    },
    postPlaceholder: {
        width: '100%',
        height: '100%',
        backgroundColor: '#111827',
        justifyContent: 'center',
        alignItems: 'center',
    },
    collectionName: {
        fontSize: ox(14),
        fontWeight: '700',
        color: '#FFFFFF',
        marginBottom: ox(2),
    },
    collectionCount: {
        fontSize: ox(12),
        color: '#94A3B8',
        fontWeight: '600',
    },
    emptyContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: ox(40),
    },
    emptyText: {
        fontSize: ox(16),
        color: '#6B7280',
    },
    tabsWrap: {
        position: 'relative',
        overflow: 'visible',
        borderTopWidth: 1,
        borderTopColor: profilePassportDivider,
    },
    /** ScrollView + fixed cue column (Android-safe — no z-order fights with ScrollView) */
    tabsRailShell: {
        flexDirection: 'row',
        alignItems: 'stretch',
        width: '100%',
        minHeight: ox(66),
    },
    tabsScrollFlex: {
        flex: 1,
        maxHeight: 66,
    },
    tabsContentContainer: {
        flexDirection: 'row',
        paddingVertical: ox(12),
        paddingHorizontal: ox(8),
        paddingRight: ox(10),
        columnGap: ox(8),
    },
    tabsCueColumn: {
        width: ox(48),
        position: 'relative',
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: 'transparent',
    },
    tab: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        minHeight: ox(44),
        paddingHorizontal: ox(14),
        paddingVertical: ox(8),
        borderRadius: ox(12),
        gap: ox(8),
    },
    tabChip: {
        borderWidth: 1,
        borderColor: profilePassportChipBorder,
        backgroundColor: 'rgba(0, 0, 0, 0.4)',
    },
    tabCommentSafety: {
        borderWidth: 1,
        borderColor: 'rgba(252, 211, 77, 0.4)',
        backgroundColor: 'rgba(120, 53, 15, 0.3)',
    },
    tabSecurity: {
        borderWidth: 1,
        borderColor: 'rgba(110, 231, 183, 0.4)',
        backgroundColor: 'rgba(6, 78, 59, 0.3)',
    },
    tabLabelSecurity: {
        fontSize: ox(12),
        color: '#D1FAE5',
        fontWeight: '600',
    },
    tabLabel: {
        fontSize: ox(12),
        color: '#F3F4F6',
        fontWeight: '600',
    },
    tabNewGroup: {
        borderRadius: ox(12),
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.3)',
        backgroundColor: 'rgba(255, 255, 255, 0.08)',
    },
    tabLabelCyan: {
        color: '#FFFFFF',
        fontWeight: '600',
    },
    tabsHintChipColumn: {
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(2),
        paddingHorizontal: ox(8),
        paddingVertical: ox(8),
        borderRadius: ox(14),
        backgroundColor: 'rgba(15,23,42,0.96)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.25)',
        elevation: 6,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.35,
        shadowRadius: 4,
    },
    tabsHintTextColumn: {
        color: '#F3F4F6',
        fontSize: ox(10),
        fontWeight: '800',
        letterSpacing: ox(0.3),
    },
    tabsHintChevron: {
        color: '#FFFFFF',
        fontSize: ox(18),
        fontWeight: '800',
        marginTop: ox(-2),
        includeFontPadding: false,
    },
    /** After user scrolls: always-visible “more” arrow (fixed column — never under ScrollView) */
    tabsMoreCue: {
        width: ox(36),
        height: ox(38),
        borderRadius: ox(19),
        backgroundColor: 'rgba(255, 255, 255, 0.12)',
        borderWidth: 1.5,
        borderColor: 'rgba(255, 255, 255, 0.3)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    tabsMoreCueGlyph: {
        color: '#FFFFFF',
        fontSize: ox(26),
        fontWeight: '800',
        marginLeft: 3,
        marginTop: ox(-3),
        includeFontPadding: false,
    },
    badge: {
        position: 'absolute',
        top: -4,
        right: 0,
        backgroundColor: '#EF4444',
        borderRadius: ox(10),
        minWidth: ox(20),
        height: ox(20),
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: ox(4),
    },
    badgeText: {
        color: '#FFFFFF',
        fontSize: ox(10),
        fontWeight: 'bold',
    },
    collectionThumbnail: {
        width: ox(64),
        height: ox(64),
        borderRadius: ox(8),
        backgroundColor: '#111827',
    },
    collectionThumbnailWrap: {
        width: ox(64),
        height: ox(64),
        borderRadius: ox(8),
        backgroundColor: '#111827',
        overflow: 'hidden',
    },
    collectionThumbnailPlaceholder: {
        width: ox(64),
        height: ox(64),
        borderRadius: ox(8),
        backgroundColor: '#111827',
        justifyContent: 'center',
        alignItems: 'center',
    },
    collectionThumbnailTextFallback: {
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: ox(6),
        overflow: 'hidden',
    },
    collectionThumbnailText: {
        fontSize: ox(10),
        color: '#D1D5DB',
        textAlign: 'center',
    },
    collectionInfo: {
        flex: 1,
        marginLeft: 12,
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(11, 7, 17, 0.82)',
        justifyContent: 'flex-end',
    },
    modalContent: {
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        maxHeight: '80%',
        overflow: 'hidden',
        ...glassPanel,
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: ox(16),
        ...gazetteerHeader,
    },
    modalTitle: {
        fontSize: ox(20),
        fontWeight: 'bold',
        color: '#FFFFFF',
    },
    modalBody: {
        paddingHorizontal: ox(14),
        paddingVertical: ox(12),
    },
    settingsModalScroll: {
        flexGrow: 0,
        flexShrink: 1,
    },
    settingsModalBody: {
        paddingHorizontal: ox(14),
        paddingTop: ox(12),
        paddingBottom: ox(28),
    },
    collectionModalItem: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: ox(16),
        borderRadius: ox(12),
        marginBottom: ox(12),
        ...glassSurface,
    },
    collectionModalThumbnail: {
        width: ox(64),
        height: ox(64),
        borderRadius: ox(8),
        backgroundColor: '#111827',
    },
    collectionModalThumbnailPlaceholder: {
        width: ox(64),
        height: ox(64),
        borderRadius: ox(8),
        backgroundColor: '#111827',
        justifyContent: 'center',
        alignItems: 'center',
    },
    collectionModalInfo: {
        flex: 1,
        marginLeft: 12,
    },
    collectionModalName: {
        fontSize: ox(16),
        fontWeight: '600',
        color: '#FFFFFF',
        marginBottom: ox(4),
    },
    collectionModalCount: {
        fontSize: ox(14),
        color: '#9CA3AF',
    },
    logoutButton: {
        backgroundColor: '#E53935',
        marginTop: ox(6),
        paddingVertical: ox(13),
        paddingHorizontal: ox(24),
        borderRadius: 12,
        alignItems: 'center',
    },
    logoutButtonText: {
        color: '#FFFFFF',
        fontSize: ox(16),
        fontWeight: '600',
    },
    settingsSheet: {
        backgroundColor: '#0B0E14',
        borderColor: '#2A2F3D',
    },
    safetySection: {
        borderRadius: 16,
        padding: ox(14),
        marginBottom: ox(12),
        backgroundColor: '#161B22',
        borderWidth: 1,
        borderColor: '#2A2F3D',
    },
    safetySectionHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: ox(10),
    },
    safetySectionTitle: {
        fontSize: 12,
        fontWeight: '700',
        color: '#8B949E',
        textTransform: 'uppercase',
        letterSpacing: 0.6,
    },
    smallActionButton: {
        backgroundColor: '#21262D',
        borderWidth: 1,
        borderColor: '#2A2F3D',
        borderRadius: ox(8),
        paddingHorizontal: ox(10),
        paddingVertical: ox(6),
    },
    smallActionButtonText: {
        color: '#FFFFFF',
        fontSize: ox(12),
        fontWeight: '600',
    },
    toggleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: ox(12),
    },
    toggleInfo: {
        flex: 1,
        paddingRight: ox(10),
    },
    toggleLabel: {
        fontSize: ox(14),
        fontWeight: '600',
        color: '#FFFFFF',
    },
    toggleDescription: {
        marginTop: ox(2),
        fontSize: ox(12),
        color: '#8B949E',
        lineHeight: ox(17),
    },
    toggleTrack: {
        width: ox(46),
        height: ox(26),
        borderRadius: ox(13),
        backgroundColor: '#30363D',
        justifyContent: 'center',
        paddingHorizontal: ox(3),
    },
    toggleTrackActive: {
        backgroundColor: '#d91b5c',
    },
    toggleThumb: {
        width: ox(20),
        height: ox(20),
        borderRadius: ox(10),
        backgroundColor: '#FFFFFF',
    },
    toggleThumbActive: {
        alignSelf: 'flex-end',
    },
    inputLabel: {
        fontSize: ox(13),
        color: '#D1D5DB',
        marginBottom: ox(8),
    },
    wordInputRow: {
        flexDirection: 'row',
        alignItems: 'center',
        columnGap: ox(8),
    },
    wordInput: {
        flex: 1,
        borderRadius: ox(8),
        paddingHorizontal: ox(10),
        paddingVertical: ox(8),
        color: '#FFFFFF',
        fontSize: ox(13),
        ...glassSearch,
    },
    addWordButton: {
        backgroundColor: '#d91b5c',
        borderRadius: ox(8),
        paddingHorizontal: ox(12),
        paddingVertical: ox(9),
    },
    addWordButtonText: {
        color: '#FFFFFF',
        fontSize: ox(12),
        fontWeight: '700',
    },
    sheetActionsRow: {
        marginTop: ox(14),
        flexDirection: 'row',
        justifyContent: 'flex-end',
        columnGap: ox(8),
    },
    wordChipWrap: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        columnGap: ox(6),
        rowGap: ox(6),
        marginTop: ox(10),
    },
    wordChip: {
        borderRadius: ox(999),
        paddingHorizontal: ox(10),
        paddingVertical: ox(5),
        ...glassSurface,
    },
    wordChipText: {
        fontSize: ox(11),
        color: '#E5E7EB',
    },
    queueCountText: {
        fontSize: ox(12),
        color: '#FBBF24',
        fontWeight: '600',
    },
    filterPillsRow: {
        flexDirection: 'row',
        columnGap: ox(8),
        marginBottom: ox(10),
    },
    filterPill: {
        borderRadius: ox(999),
        paddingHorizontal: ox(10),
        paddingVertical: ox(5),
        ...glassSurface,
    },
    filterPillActive: {
        ...chipActiveMagenta,
    },
    filterPillText: {
        fontSize: ox(11),
        color: '#9CA3AF',
        fontWeight: '600',
    },
    filterPillTextActive: {
        ...chipActiveMagentaText,
    },
    queueItem: {
        flexDirection: 'row',
        alignItems: 'center',
        columnGap: ox(8),
        borderRadius: ox(8),
        padding: ox(10),
        marginBottom: ox(8),
        ...glassSurface,
    },
    queueItemAuthor: {
        fontSize: ox(12),
        fontWeight: '700',
        color: '#FFFFFF',
        marginBottom: ox(3),
    },
    queueItemText: {
        fontSize: ox(12),
        color: '#D1D5DB',
    },
    queueActions: {
        flexDirection: 'row',
        columnGap: ox(6),
    },
    queueActionBtn: {
        borderRadius: ox(6),
        paddingHorizontal: ox(8),
        paddingVertical: ox(6),
        ...glassSurface,
    },
    queueActionBtnDanger: {
        borderColor: '#7F1D1D',
        backgroundColor: '#450A0A',
    },
    queueActionText: {
        color: '#E5E7EB',
        fontSize: ox(11),
        fontWeight: '600',
    },
    queueActionTextDanger: {
        color: '#FCA5A5',
    },
    securityOverlay: {
        flex: 1,
        backgroundColor: 'rgba(11, 7, 17, 0.82)',
        justifyContent: 'center',
        paddingHorizontal: ox(18),
    },
    securityCard: {
        borderRadius: ox(16),
        padding: ox(16),
        ...glassPanel,
    },
    securityCardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: ox(4),
    },
    securityCloseButton: {
        padding: ox(4),
    },
    securityTitle: {
        color: '#FFFFFF',
        fontSize: ox(28),
        fontWeight: '700',
        marginBottom: ox(10),
    },
    securityBody: {
        color: '#D1D5DB',
        fontSize: ox(14),
        lineHeight: ox(20),
        marginBottom: ox(12),
    },
    securitySheetOverlay: {
        flex: 1,
        justifyContent: 'flex-end',
        alignItems: 'center',
    },
    securitySheetBackdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0,0,0,0.72)',
    },
    securitySheet: {
        borderTopLeftRadius: ox(24),
        borderTopRightRadius: ox(24),
        overflow: 'hidden',
        backgroundColor: UCL_CANVAS_NAVY,
        borderWidth: 1,
        borderBottomWidth: 0,
        borderColor: 'rgba(255,255,255,0.08)',
    },
    securitySheetInner: {
        paddingHorizontal: ox(20),
        paddingTop: ox(4),
    },
    securityHandleWrap: {
        alignItems: 'center',
        paddingBottom: ox(8),
    },
    securityHandle: {
        width: ox(40),
        height: ox(4),
        borderRadius: ox(2),
        backgroundColor: 'rgba(255,255,255,0.3)',
    },
    securityGazetteerLabel: {
        fontSize: ox(12),
        fontWeight: '600',
        letterSpacing: 0.6,
        textTransform: 'uppercase',
        color: '#FFFFFF',
        textAlign: 'center',
        marginBottom: ox(12),
    },
    securityIconWrap: {
        alignItems: 'center',
        marginBottom: ox(12),
    },
    securitySheetTitle: {
        fontSize: ox(18),
        fontWeight: '600',
        color: '#FFFFFF',
        textAlign: 'center',
        marginBottom: ox(8),
    },
    securitySheetMessage: {
        fontSize: ox(15),
        color: '#E2E8F0',
        textAlign: 'center',
        lineHeight: ox(22),
        marginBottom: ox(16),
    },
    securitySheetConfirm: {
        borderRadius: ox(999),
        backgroundColor: '#FFFFFF',
        paddingVertical: ox(14),
        alignItems: 'center',
        marginBottom: ox(8),
    },
    securitySheetConfirmText: {
        fontSize: ox(15),
        fontWeight: '700',
        color: UCL_CANVAS_NAVY,
    },
    securitySheetCancel: {
        borderRadius: ox(999),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
        backgroundColor: 'rgba(255,255,255,0.06)',
        paddingVertical: ox(14),
        alignItems: 'center',
        marginBottom: ox(8),
    },
    securitySheetCancelText: {
        fontSize: ox(15),
        fontWeight: '600',
        color: '#FFFFFF',
    },
    securityPhoneRow: {
        flexDirection: 'row',
        columnGap: ox(8),
        marginBottom: ox(12),
    },
    securityCountryInput: {
        width: ox(92),
        borderRadius: ox(10),
        color: '#FFFFFF',
        paddingHorizontal: ox(10),
        paddingVertical: ox(10),
        ...glassSearch,
    },
    securityPhoneInput: {
        flex: 1,
        borderRadius: ox(10),
        color: '#FFFFFF',
        paddingHorizontal: ox(10),
        paddingVertical: ox(10),
        ...glassSearch,
    },
    securityCodeInput: {
        borderRadius: ox(10),
        color: '#FFFFFF',
        paddingHorizontal: ox(12),
        paddingVertical: ox(12),
        fontSize: ox(18),
        letterSpacing: ox(6),
        textAlign: 'center',
        marginBottom: ox(12),
        ...glassSearch,
    },
    securityPrimaryButtonDisabled: {
        opacity: 0.6,
    },
    securitySecondaryButton: {
        marginTop: ox(10),
        borderRadius: ox(999),
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: ox(12),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.15)',
    },
    securitySecondaryButtonText: {
        color: '#D1D5DB',
        fontSize: ox(15),
        fontWeight: '600',
    },
    inviteHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: ox(8),
    },
    inviteCloseBtn: {
        width: ox(30),
        height: ox(30),
        borderRadius: ox(15),
        alignItems: 'center',
        justifyContent: 'center',
        ...glassSurface,
    },
    inviteOption: {
        borderRadius: ox(12),
        paddingHorizontal: ox(12),
        paddingVertical: ox(12),
        marginBottom: ox(10),
        ...glassSurface,
    },
    inviteOptionTitle: {
        color: '#FFFFFF',
        fontSize: ox(14),
        fontWeight: '700',
        marginBottom: ox(2),
    },
    inviteOptionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        columnGap: ox(8),
        marginBottom: ox(2),
    },
    inviteOptionBody: {
        color: '#9CA3AF',
        fontSize: ox(12),
    },
    inviteMatchesWrap: {
        marginTop: ox(4),
    },
    inviteMatchesLabel: {
        color: '#9CA3AF',
        fontSize: ox(11),
        fontWeight: '700',
        marginBottom: ox(8),
        textTransform: 'uppercase',
    },
    inviteMatchRow: {
        flexDirection: 'row',
        alignItems: 'center',
        columnGap: ox(10),
        borderRadius: ox(10),
        paddingHorizontal: ox(10),
        paddingVertical: ox(8),
        marginBottom: ox(8),
        ...glassSurface,
    },
    inviteMatchTitle: {
        color: '#FFFFFF',
        fontSize: ox(13),
        fontWeight: '700',
    },
    inviteMatchHandle: {
        color: '#9CA3AF',
        fontSize: ox(11),
        marginTop: ox(2),
    },
    inviteFollowBtn: {
        backgroundColor: '#d91b5c',
        borderRadius: ox(999),
        paddingHorizontal: ox(12),
        paddingVertical: ox(6),
    },
    inviteFollowBtnText: {
        color: '#FFFFFF',
        fontSize: ox(12),
        fontWeight: '700',
    },
});

export default ProfileScreen;
