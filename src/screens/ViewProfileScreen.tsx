import React, { useState, useEffect, useCallback, useRef } from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    Image,
    TouchableOpacity,
    Pressable,
    ActivityIndicator,
    Modal,
    Clipboard,
    RefreshControl,
    Linking,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import Animated, {
    Extrapolation,
    interpolate,
    runOnJS,
    useAnimatedScrollHandler,
    useAnimatedStyle,
    useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import GazetteerScreenShell from '../components/GazetteerScreenShell.native';
import AccountTypeBadge from '../components/AccountTypeBadge.native';
import VerifiedBadge from '../components/VerifiedBadge.native';
import ProfileStoryRing from '../components/ProfileStoryRing.native';
import {
    glassSearch,
    glassSurface,
} from '../theme/gazetteerAmbientNative';
import { PASSPORT_PALETTE } from '../utils/discoverAmbientPalette';
import { useAuth } from '../context/Auth';
import { fetchPostsByUser, getFollowedUsers, posts as allPosts, mapLaravelProfilePosts } from '../api/posts';
import { fetchUserProfile, fetchFollowers, fetchFollowing, removeFollower } from '../api/client';
import { followOrRequest } from '../utils/followOrRequest';
import { emitFollowStatusChanged } from '../hooks/useFollowState';
import { getAvatarForHandle, getFlagForHandle } from '../api/users';
import { clearActiveStoryProbes, markStoryAsViewedLocal, userHasStoriesByHandle, userHasUnviewedStoriesByHandle } from '../api/stories';
import { storyRingState as resolveStoryRingState, storyRingVisible } from '../utils/storyRingNative';
import type { StoryRingState } from '../utils/storyRingNative';
import {
    isProfilePrivate,
    canViewProfile,
    hasPendingFollowRequest,
    canSendMessage,
    setProfilePrivacy,
} from '../api/privacy';
import { MOCK_FOLLOWING_GRAPH, computeMockGraphFollowCounts } from '../api/mockFollowGraph';
import { isLaravelApiEnabled, isMockMode } from '../config/runtimeEnv';
import {
    buildSuggestedConnections,
    loadDismissedSuggestions,
    saveDismissedSuggestions,
} from '../utils/suggestedConnections';
import { FEED_UI } from '../constants/feedUiTokens';
import type { Post } from '../types';
import Flag from '../components/Flag.native';
import GazetteerAlertSheet from '../components/GazetteerAlertSheet.native';
import ProfilePostNotifyBell from '../components/ProfilePostNotifyBell.native';
import ProfilePostNotifySheet, {
    type ProfilePostNotifySheetMode,
} from '../components/ProfilePostNotifySheet.native';
import ShareProfileSheet from '../components/ShareProfileSheet.native';
import ProfileQRCodeModal from '../components/ProfileQRCodeModal.native';
import PickGroupToInviteFeedUserModal from '../components/PickGroupToInviteFeedUserModal.native';
import ViewProfileConnectionsModal, {
    type ConnectionRow,
    type ConnectionsScope,
} from '../components/ViewProfileConnectionsModal.native';
import GazetteerMenuSheet from '../components/GazetteerMenuSheet.native';
import ProfileGridThumb from '../components/ProfileGridThumb.native';
import ProfileGridPeekSheet, {
    openProfileGridInFullscreen,
    ProfileGridTapCell,
    type ProfileGridTapOrigin,
} from '../components/ProfileGridPeekSheet.native';
import ShareToStoriesModal from '../components/ShareToStoriesModal.native';
import FeedShareModal from '../components/FeedShareModal';
import { isTextOnlyPost, isVideoPost } from '../utils/effectiveTextPostStyleNative';
import { getEffectivePlacesTraveled, formatProfileStatCount } from '../utils/effectivePlacesTraveled';
import { writePendingLocationFeed } from '../utils/pendingLocationNative';
import { navigateMainTab } from '../navigation/mainTabs';
import { getStableUserId } from '../utils/userId';
import type { ProfilePostNotifyLevel } from '../utils/profilePostNotifyPrefs';
import { ox } from '../constants/nativeOpticalScale';
import {
    clearProfilePostNotifyForCreatorMobile,
    getProfilePostNotifyLevelMobile,
    setProfilePostNotifyLevelMobile,
} from '../utils/profilePostNotifyPrefsMobile';
import { fetchProfilePostNotifyLevel, saveProfilePostNotifyLevel } from '../api/profilePostNotifications';

export default function ViewProfileScreen({ route, navigation }: any) {
    const { handle, sourcePostId, isFollowing: routeIsFollowing } = route.params ?? {};
    const { user } = useAuth();
    const insets = useSafeAreaInsets();
    // The feed knows the author's follow state from the very post whose quick menu
    // was tapped. Seed with it so the action pill never flashes "Follow" on open
    // while the authoritative profile fetch is in flight.
    const hasRouteFollowState = typeof routeIsFollowing === 'boolean';

    const [profileUser, setProfileUser] = useState<any>(null);
    const [posts, setPosts] = useState<Post[]>([]);
    const [loading, setLoading] = useState(true);
    const [isFollowing, setIsFollowing] = useState<boolean>(
        hasRouteFollowState ? routeIsFollowing === true : false,
    );
    const [storyRingState, setStoryRingState] = useState<StoryRingState>('none');
    const [hasStory, setHasStory] = useState(false);
    const [canView, setCanView] = useState(true);
    const [hasPendingRequest, setHasPendingRequest] = useState(false);
    const [compactHeader, setCompactHeader] = useState(false);
    const [tabsStuck, setTabsStuck] = useState(false);
    const scrollY = useSharedValue(0);
    const followBottom = useSharedValue(480);
    const tabsOffset = useSharedValue(720);
    const compactOn = useSharedValue(0);
    const tabsOn = useSharedValue(0);
    const [profileIsPrivate, setProfileIsPrivate] = useState(false);
    const [stats, setStats] = useState({ following: 0, followers: 0, likes: 0, views: 0 });
    const [showTraveledModal, setShowTraveledModal] = useState(false);
    const [placesTab, setPlacesTab] = useState<'traveled' | 'favourites'>('traveled');
    const [showProfileMenu, setShowProfileMenu] = useState(false);
    const [showProfileQR, setShowProfileQR] = useState(false);
    const [showInviteToGroup, setShowInviteToGroup] = useState(false);
    const [showNoPlacesAlert, setShowNoPlacesAlert] = useState(false);
    const [showFollowRequestAlert, setShowFollowRequestAlert] = useState(false);
    const [profilePostsCursor, setProfilePostsCursor] = useState<string | number | null>(null);
    const [profilePostsHasMore, setProfilePostsHasMore] = useState(false);
    const [profilePostsLoadingMore, setProfilePostsLoadingMore] = useState(false);
    const [showConnectionsModal, setShowConnectionsModal] = useState(false);
    const [connectionsScope, setConnectionsScope] = useState<ConnectionsScope>('followers');
    const [followersList, setFollowersList] = useState<ConnectionRow[]>([]);
    const [followingList, setFollowingList] = useState<ConnectionRow[]>([]);
    const [connectionsSearch, setConnectionsSearch] = useState('');
    const [connectionsLoading, setConnectionsLoading] = useState(false);
    const [connectionsLoadingMore, setConnectionsLoadingMore] = useState(false);
    const [followersCursor, setFollowersCursor] = useState<number | string | null>(0);
    const [followingCursor, setFollowingCursor] = useState<number | string | null>(0);
    const [followersHasMore, setFollowersHasMore] = useState(true);
    const [followingHasMore, setFollowingHasMore] = useState(true);
    const [viewerFollowedSet, setViewerFollowedSet] = useState<Set<string>>(new Set());
    const [connectionFollowMap, setConnectionFollowMap] = useState<Record<string, boolean>>({});
    const [connectionRequestMap, setConnectionRequestMap] = useState<Record<string, boolean>>({});
    const [connectionActionLoadingMap, setConnectionActionLoadingMap] = useState<Record<string, boolean>>({});
    const [dismissedSuggested, setDismissedSuggested] = useState<Record<string, boolean>>({});
    const connectionCountDeltaRef = useRef({ followers: 0, following: 0 });
    const [contentTab, setContentTab] = useState<'all' | 'videos' | 'photos' | 'text'>('all');
    const [postNotifyLevel, setPostNotifyLevel] = useState<ProfilePostNotifyLevel>('off');
    const [postNotifySheetMode, setPostNotifySheetMode] = useState<ProfilePostNotifySheetMode | null>(null);
    const [showShareProfileSheet, setShowShareProfileSheet] = useState(false);
    const socialLinks = (profileUser?.socialLinks || profileUser?.social_links || {}) as Record<string, string | undefined>;
    const decodedHandle = decodeURIComponent(handle || '');
    const isOwnProfile = Boolean(user?.handle && decodedHandle === user.handle);
    const profileAccountType = (() => {
        const raw =
            profileUser?.accountType ||
            profileUser?.account_type ||
            (profileUser?.is_business || profileUser?.isBusiness ? 'business' : undefined) ||
            (isOwnProfile ? user?.accountType : undefined);
        return String(raw || '').toLowerCase() === 'business' ? 'business' : String(raw || '').toLowerCase() === 'personal' ? 'personal' : undefined;
    })();

    useEffect(() => {
        if (!user?.id || !decodedHandle || isOwnProfile) {
            setPostNotifyLevel('off');
            return;
        }
        const viewerId = user.id != null ? String(user.id) : getStableUserId(user);
        let cancelled = false;
        void (async () => {
            const local = await getProfilePostNotifyLevelMobile(viewerId, decodedHandle);
            if (!cancelled) setPostNotifyLevel(local);
            if (!isLaravelApiEnabled()) return;
            try {
                const level = await fetchProfilePostNotifyLevel(decodedHandle);
                if (cancelled) return;
                setPostNotifyLevel(level);
                await setProfilePostNotifyLevelMobile(viewerId, user.handle, decodedHandle, level);
            } catch {
                /* keep the local choice until the server answers */
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [user?.id, user?.handle, decodedHandle, isOwnProfile]);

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

    const profileDisplayName = React.useMemo(() => {
        const name = typeof profileUser?.name === 'string' ? profileUser.name.trim() : '';
        if (name) return name;
        return decodedHandle.replace(/^@/, '').split('@')[0] || 'User';
    }, [profileUser?.name, decodedHandle]);

    const effectivePlaces = React.useMemo(
        () => getEffectivePlacesTraveled(profileUser, isOwnProfile ? user : undefined),
        [profileUser, user, isOwnProfile]
    );
    const favouritePlaces = React.useMemo(() => {
        const fromProfile = Array.isArray(profileUser?.favouritePlaces) ? profileUser.favouritePlaces : [];
        const fromAuth = isOwnProfile && Array.isArray(user?.favouritePlaces) ? user.favouritePlaces : [];
        const source = fromProfile.length > 0 ? fromProfile : fromAuth;
        return source.filter((place: unknown) => typeof place === 'string' && place.trim().length > 0);
    }, [profileUser, isOwnProfile, user]);

    const applyPostNotifyLevel = (level: ProfilePostNotifyLevel) => {
        if (!user?.id || !user?.handle) return;
        const viewerId = user.id != null ? String(user.id) : getStableUserId(user);
        void (async () => {
            if (isLaravelApiEnabled()) {
                try {
                    await saveProfilePostNotifyLevel(decodedHandle, level);
                } catch (error) {
                    const detail = error instanceof Error && error.message ? error.message : 'Try again in a moment.';
                    gazetteerAlert('Could not update notifications', detail);
                    return;
                }
            }
            await setProfilePostNotifyLevelMobile(viewerId, user.handle, decodedHandle, level);
            setPostNotifyLevel(level);
            if (level === 'all') {
                setPostNotifySheetMode('confirm');
            } else {
                setPostNotifySheetMode(null);
            }
        })();
    };
    useEffect(() => {
        let cancelled = false;
        void loadProfile(() => cancelled);
        return () => {
            cancelled = true;
        };
    }, [handle]);

    const loadProfile = async (isCancelled?: () => boolean) => {
        if (!handle) return;
        const cancelled = () => Boolean(isCancelled?.());
        setLoading(true);
        try {
            const decodedHandle = decodeURIComponent(handle);
            const profilePrivate = isProfilePrivate(decodedHandle);
            if (!cancelled()) setProfileIsPrivate(profilePrivate);

            let followedUsers: string[] = [];
            if (user?.id && user?.handle) {
                try {
                    followedUsers = await getFollowedUsers(user.id);
                } catch {
                    followedUsers = [];
                }
                if (cancelled()) return;

                const canViewProfileState = canViewProfile(user.handle, decodedHandle, followedUsers);
                const isFollowingUser = followedUsers.some(
                    (h) => h.toLowerCase() === decodedHandle.toLowerCase(),
                );
const hasPending = hasPendingFollowRequest(user.handle, decodedHandle);

                  setCanView(canViewProfileState);
                  if (hasRouteFollowState) {
                      // Route hint wins until the authoritative fetch resolves; the local
                      // followedUsers cache can lag the server and caused a state flip.
                      setIsFollowing(routeIsFollowing === true);
                      setHasPendingRequest(routeIsFollowing ? false : hasPending);
                  } else {
                      setIsFollowing(isFollowingUser);
                      setHasPendingRequest(hasPending);
                  }

                if (
                    !isLaravelApiEnabled() &&
                    !canViewProfileState &&
                    profilePrivate &&
                    decodedHandle !== user.handle
                ) {
                    setLoading(false);
                    return;
                }
            }

            let userPosts: Post[] = [];
            let profileData: any;

if (isLaravelApiEnabled()) {
                  try {
                      profileData = await fetchUserProfile(
                          decodedHandle,
                          user?.id,
                          null,
                          20,
                          typeof sourcePostId === 'string' ? sourcePostId : undefined,
                          'all',
                      );
                      if (cancelled()) return;
                      // The profile payload is the authoritative follow state (derived from
                      // the viewer's follows table). The followedUsers list above is only a
                      // fallback for the mock path and can lag/omit the target, which used to
                      // leave the CTA stuck on "Follow" for users we already follow.
                      if (typeof profileData?.is_following === 'boolean') {
                          setIsFollowing(profileData.is_following);
                      }
                      if (typeof profileData?.has_pending_request === 'boolean') {
                          setHasPendingRequest(profileData.has_pending_request);
                      }
                      if (typeof profileData?.is_private === 'boolean') {
                          setProfileIsPrivate(profileData.is_private);
                          setProfilePrivacy(decodedHandle, profileData.is_private);
                          setCanView(profileData.can_view !== false);
                      }
                      userPosts = mapLaravelProfilePosts(profileData?.posts);
                } catch (error: any) {
                    console.error('[ViewProfile] profile fetch error', {
                        name: error?.name,
                        message: error?.message,
                        status: error?.status,
                        response: error?.response,
                        mockMode: isMockMode(),
                    });
                    if (error?.status === 403 && !cancelled()) {
                        const body = error?.response;
                        setCanView(false);
                        setProfileIsPrivate(true);
                        setProfilePrivacy(decodedHandle, true);
                        if (typeof body?.has_pending_request === 'boolean') {
                            setHasPendingRequest(body.has_pending_request);
                        }
                        if (body?.handle || body?.display_name) {
                            setProfileUser((prev: any) => ({
                                ...(prev || {}),
                                handle: body.handle || decodedHandle,
                                name: body.display_name || prev?.name || decodedHandle.split('@')[0],
                                avatarUrl: body.avatar_url || prev?.avatarUrl,
                            }));
                        }
                        setLoading(false);
                        return;
                    }
                }
            } else {
                userPosts = await fetchPostsByUser(decodedHandle, 20);
                if (cancelled()) return;
            }

            const isOwn = Boolean(user?.handle && decodedHandle === user.handle);
            const paintLocalProfile = (apiData?: any) => {
                const pt = apiData?.placesTraveled ?? apiData?.places_traveled;
                const placesTraveled =
                    Array.isArray(pt) ? pt.filter((s: unknown) => typeof s === 'string') : undefined;
                const fp = apiData?.favouritePlaces ?? apiData?.favourite_places ?? (isOwn ? user?.favouritePlaces : undefined);
                const favouritePlaces =
                    Array.isArray(fp) ? fp.filter((s: unknown) => typeof s === 'string') : undefined;
                const avatarUrl =
                    apiData?.avatarUrl ||
                    apiData?.avatar_url ||
                    (isOwn ? user?.avatarUrl : undefined) ||
                    getAvatarForHandle(decodedHandle);
                const bio = apiData?.bio || (isOwn ? user?.bio : undefined);
                const socialLinks =
                    apiData?.socialLinks ||
                    apiData?.social_links ||
                    (isOwn ? user?.socialLinks : undefined);
                const aggregateViews = userPosts.reduce((sum, p) => sum + (p.stats?.views ?? 0), 0);
                const aggregateLikes = userPosts.reduce((sum, p) => sum + (p.stats?.likes ?? 0), 0);
                let followersCount = apiData?.followers_count || 0;
                let followingCount = apiData?.following_count || 0;
                if (!apiData && user?.id && decodedHandle !== user?.handle) {
                    const followsThis = followedUsers.some(
                        (h) => h.toLowerCase() === decodedHandle.toLowerCase(),
                    );
                    if (followsThis && followersCount < 1) followersCount = 1;
                }
                if (!isLaravelApiEnabled()) {
                    const mockCounts = computeMockGraphFollowCounts(
                        decodedHandle,
                        user?.handle,
                        followedUsers,
                    );
                    followersCount = Math.max(followersCount, mockCounts.followers);
                    followingCount = Math.max(followingCount, mockCounts.following);
                }

                const resolvedAccountType =
                    apiData?.accountType === 'business' ||
                    apiData?.account_type === 'business' ||
                    apiData?.is_business === true ||
                    apiData?.isBusiness === true
                        ? 'business'
                        : apiData?.accountType === 'personal' || apiData?.account_type === 'personal'
                          ? 'personal'
                          : isOwn
                            ? user?.accountType
                            : undefined;

                setProfileUser({
                    handle: decodedHandle,
                    name:
                        apiData?.name ||
                        apiData?.display_name ||
                        (isOwn ? user?.name : undefined) ||
                        decodedHandle.split('@')[0],
                    avatarUrl,
                    bio,
                    socialLinks,
                    profileBackgroundUrl:
                        apiData?.profileBackgroundUrl ||
                        apiData?.profile_background_url ||
                        (isOwn ? user?.profileBackgroundUrl : undefined),
                    placesTraveled:
                        placesTraveled && placesTraveled.length > 0 ? placesTraveled : undefined,
                    favouritePlaces:
                        favouritePlaces && favouritePlaces.length > 0 ? favouritePlaces : undefined,
                    ...(apiData || {}),
                    accountType: resolvedAccountType,
                });
                setPosts(userPosts);
                const handleKey = decodedHandle.trim().toLowerCase();
                const localHandlePosts = allPosts.filter(
                    (p) => String(p.userHandle || '').trim().toLowerCase() === handleKey,
                );
                const localLikes = localHandlePosts.reduce((sum, p) => sum + (p.stats?.likes ?? 0), 0);
                const localViews = localHandlePosts.reduce((sum, p) => sum + (p.stats?.views ?? 0), 0);
                const likesFromApi =
                    apiData?.likes_count ??
                    apiData?.stats?.likes_count ??
                    apiData?.stats?.likes;
                const viewsFromApi =
                    apiData?.views_count ??
                    apiData?.stats?.views_count ??
                    apiData?.stats?.views;
                setStats({
                    following: followingCount,
                    followers: followersCount,
                    likes: Math.max(
                        Number(likesFromApi) || 0,
                        aggregateLikes,
                        localLikes,
                    ),
                    views: Math.max(
                        Number(viewsFromApi) || 0,
                        aggregateViews,
                        localViews,
                    ),
                });
                setProfilePostsCursor(apiData?.postsNextCursor ?? null);
                setProfilePostsHasMore(Boolean(apiData?.postsHasMore) || userPosts.length >= 20);
            };

            paintLocalProfile(profileData);
            if (!cancelled()) setLoading(false);

            const viewerId = user?.id != null ? String(user.id) : getStableUserId(user);
            void userHasStoriesByHandle(decodedHandle, viewerId)
                .then(async (has) => {
                    if (cancelled()) return;
                    const unviewed = has
                        ? await userHasUnviewedStoriesByHandle(decodedHandle, viewerId)
                        : false;
                    if (cancelled()) return;
                    setHasStory(has);
                    setStoryRingState(resolveStoryRingState({ any: has, unviewed }));
                })
                .catch((err) => {
                    console.error('[ViewProfile] stories lookup failed', err);
                    if (!cancelled()) {
                        setHasStory(false);
                        setStoryRingState('none');
                    }
                });
        } catch (error) {
            console.error('Error loading profile:', error);
            if (!cancelled()) {
                // Still show a usable shell from the handle — never block behind a hard error alert.
                const decodedHandle = decodeURIComponent(handle);
                setProfileUser((prev: any) =>
                    prev || {
                        handle: decodedHandle,
                        name: decodedHandle.split('@')[0],
                        avatarUrl: getAvatarForHandle(decodedHandle),
                    },
                );
                setLoading(false);
            }
        }
    };

    const handleFollow = async () => {
        if (!user?.id || !handle) {
            gazetteerAlert('Error', 'Unable to follow user. Please try again.');
            return;
        }
        if (!user?.handle) {
            gazetteerAlert('Error', 'Unable to send follow request. Please sign in with a full profile.');
            return;
        }

        const decodedHandle = decodeURIComponent(handle);
        const handleToUse = profileUser?.handle || decodedHandle;
        const wasFollowingBeforeClick = isFollowing;
        const followUserId = user?.id != null ? String(user.id) : getStableUserId(user);

        try {
            // Requested → cancel; Following → unfollow; else → follow/request.
            const nextFollowing = hasPendingRequest
                ? false
                : !wasFollowingBeforeClick;
            const wasRequested = hasPendingRequest;
const result = await followOrRequest({
                  userId: followUserId,
                  targetHandle: handleToUse,
                  viewerHandle: user.handle,
                  targetUserId: profileUser?.id != null ? String(profileUser.id) : undefined,
                  nextFollowing,
              });
              setIsFollowing(result.following);
              setHasPendingRequest(result.requested);
              // Broadcast so feed headers / quick menus reflect the new follow state
              // without refetching the feed.
              emitFollowStatusChanged({
                  userId: profileUser?.id != null ? String(profileUser.id) : undefined,
                  handle: handleToUse,
                  isFollowing: result.following,
                  hasPendingRequest: result.requested,
              });
              if (result.requested && !wasRequested) {
                setShowFollowRequestAlert(true);
            }
            if (!result.following && !result.requested && wasFollowingBeforeClick) {
                void clearProfilePostNotifyForCreatorMobile(followUserId, user.handle, handleToUse);
                if (isLaravelApiEnabled()) {
                    void saveProfilePostNotifyLevel(handleToUse, 'off').catch(() => {});
                }
                setPostNotifyLevel('off');
                setPostNotifySheetMode(null);
                setStats((prev) => ({ ...prev, followers: Math.max(0, prev.followers - 1) }));
                setCanView(canViewProfile(user.handle, handleToUse, await getFollowedUsers(followUserId)));
            } else if (result.following && !wasFollowingBeforeClick) {
                setStats((prev) => ({ ...prev, followers: prev.followers + 1 }));
                setCanView(true);
            } else if (result.requested) {
                setCanView(false);
            }
        } catch (error: any) {
            console.error('Error toggling follow:', error);
            gazetteerAlert('Error', error?.message || 'Failed to follow user.');
        }
    };

    const handleStoryPress = () => {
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
    };

    const openExternalLink = async (rawUrl?: string) => {
        const value = String(rawUrl || '').trim();
        if (!value) return;
        const url = value.startsWith('http') ? value : `https://${value}`;
        try {
            await Linking.openURL(url);
        } catch {
            gazetteerAlert('Invalid link', 'Could not open this link.');
        }
    };

    const normalizeConnectionItems = (items: any[]): ConnectionRow[] => {
        return (Array.isArray(items) ? items : [])
            .map((item: any) => {
                const handleRaw = String(item?.handle || item?.userHandle || item?.username || item?.name || '').replace(/^@/, '').trim();
                if (!handleRaw) return null;
                return {
                    handleNoAt: handleRaw,
                    displayName: String(item?.display_name || item?.displayName || item?.name || handleRaw),
                    avatarUrl: typeof item?.avatar_url === 'string' ? item.avatar_url : item?.avatarUrl,
                    isRequested: !!(item?.is_requested || item?.has_pending_request || item?.isRequested),
                    isPrivate: !!(item?.isPrivate || item?.is_private) || isProfilePrivate(handleRaw),
                    isFollowing:
                        typeof item?.is_following_by_me === 'boolean'
                            ? item.is_following_by_me
                            : typeof item?.is_following === 'boolean'
                              ? item.is_following
                              : undefined,
                };
            })
            .filter(Boolean) as ConnectionRow[];
    };

    const normalizeHandleKey = (value: string) => value.replace(/^@/, '').trim().toLowerCase();

    const buildMockConnectionsForTab = async (
        tab: 'followers' | 'following',
        targetHandle: string,
        _followedSet: Set<string>,
    ): Promise<ConnectionRow[]> => {
        const viewerId = user?.id != null ? String(user.id) : getStableUserId(user);
        const viewerFollows = await getFollowedUsers(viewerId);
        const viewerFollowsSet = new Set(
            (Array.isArray(viewerFollows) ? viewerFollows : []).map((entry) => normalizeHandleKey(String(entry))),
        );
        const normalizedTarget = normalizeHandleKey(targetHandle);
        const out: ConnectionRow[] = [];
        const pushRow = (rawHandle: string, rawName?: string, avatarUrl?: string) => {
            const handleNoAt = String(rawHandle || '').replace(/^@/, '');
            if (!handleNoAt) return;
            const normalized = normalizeHandleKey(handleNoAt);
            if (out.some((row) => normalizeHandleKey(row.handleNoAt) === normalized)) return;
            out.push({
                handleNoAt,
                displayName: rawName || handleNoAt,
                avatarUrl: avatarUrl || getAvatarForHandle(handleNoAt) || undefined,
                isPrivate: isProfilePrivate(handleNoAt),
                isRequested: !!(user?.handle && hasPendingFollowRequest(user.handle, handleNoAt)),
                isFollowing: viewerFollowsSet.has(normalizeHandleKey(handleNoAt)),
            });
        };

        if (tab === 'followers') {
            Object.entries(MOCK_FOLLOWING_GRAPH).forEach(([followerHandle, followingList]) => {
                const followsTarget = (followingList || []).some(
                    (entry) => normalizeHandleKey(entry) === normalizedTarget,
                );
                if (!followsTarget) return;
                const profilePost = allPosts.find(
                    (p) => normalizeHandleKey(p.userHandle || '') === normalizeHandleKey(followerHandle),
                );
                pushRow(
                    followerHandle,
                    profilePost?.userHandle || followerHandle,
                    getAvatarForHandle(followerHandle) || '',
                );
            });
            if (user?.handle && viewerFollowsSet.has(normalizedTarget)) {
                pushRow(user.handle, user.name || user.handle, user.avatarUrl || '');
            }
        } else {
            const graphEntry = Object.entries(MOCK_FOLLOWING_GRAPH).find(
                ([k]) => normalizeHandleKey(k) === normalizedTarget,
            );
            const mockFollowing = graphEntry ? graphEntry[1] : [];
            mockFollowing.forEach((h) => {
                const handleNoAt = String(h || '').replace(/^@/, '');
                const profilePost = allPosts.find(
                    (p) => normalizeHandleKey(p.userHandle || '') === normalizeHandleKey(handleNoAt),
                );
                pushRow(handleNoAt, profilePost?.userHandle || handleNoAt, getAvatarForHandle(handleNoAt) || '');
            });
            if (user?.handle && normalizeHandleKey(user.handle) === normalizedTarget) {
                viewerFollows.forEach((h) => {
                    const handleNoAt = String(h || '').replace(/^@/, '');
                    pushRow(handleNoAt, handleNoAt, getAvatarForHandle(handleNoAt) || '');
                });
            }
        }
        return out;
    };

    const loadConnections = async (tab: 'followers' | 'following', reset = true) => {
        if (!handle) return;
        const decodedHandle = decodeURIComponent(handle);
        if (reset) setConnectionsLoading(true);
        else setConnectionsLoadingMore(true);
        try {
            const viewerId = user?.id != null ? String(user.id) : getStableUserId(user);
            const followedUsers = await getFollowedUsers(viewerId);
            const followedSet = new Set(
                (Array.isArray(followedUsers) ? followedUsers : []).map((h) => normalizeHandleKey(String(h))),
            );
            setViewerFollowedSet(followedSet);

            if (!isLaravelApiEnabled()) {
                const normalized = await buildMockConnectionsForTab(tab, decodedHandle, followedSet);
                const followPatch: Record<string, boolean> = {};
                const requestPatch: Record<string, boolean> = {};
                normalized.forEach((entry) => {
                    followPatch[entry.handleNoAt] =
                        typeof entry.isFollowing === 'boolean'
                            ? entry.isFollowing
                            : followedSet.has(normalizeHandleKey(entry.handleNoAt));
                    requestPatch[entry.handleNoAt] = !!entry.isRequested;
                });
                setConnectionFollowMap((prev) => ({ ...prev, ...followPatch }));
                setConnectionRequestMap((prev) => ({ ...prev, ...requestPatch }));
                if (tab === 'followers') {
                    setFollowersList(normalized);
                    setFollowersHasMore(false);
                    setFollowersCursor(0);
                    setStats((prev) => ({ ...prev, followers: normalized.length }));
                } else {
                    setFollowingList(normalized);
                    setFollowingHasMore(false);
                    setFollowingCursor(0);
                    setStats((prev) => ({ ...prev, following: normalized.length }));
                }
                return;
            }

            const cursor = tab === 'followers' ? (reset ? 0 : followersCursor) : (reset ? 0 : followingCursor);
            const response = tab === 'followers'
                ? await fetchFollowers(decodedHandle, cursor, 40)
                : await fetchFollowing(decodedHandle, cursor, 40);
            const normalized = normalizeConnectionItems(Array.isArray(response?.items) ? response.items : []);
            const followPatch: Record<string, boolean> = {};
            const requestPatch: Record<string, boolean> = {};
            normalized.forEach((entry) => {
                followPatch[entry.handleNoAt] =
                    typeof entry.isFollowing === 'boolean'
                        ? entry.isFollowing
                        : followedSet.has(normalizeHandleKey(entry.handleNoAt));
                requestPatch[entry.handleNoAt] = !!entry.isRequested;
            });
            setConnectionFollowMap((prev) => ({ ...prev, ...followPatch }));
            setConnectionRequestMap((prev) => ({ ...prev, ...requestPatch }));
            const hasMore = !!response?.hasMore || response?.nextCursor != null;
            const nextCursor = response?.nextCursor != null
                ? response.nextCursor
                : (typeof cursor === 'number' && hasMore ? cursor + 1 : null);
            if (tab === 'followers') {
                setFollowersList((prev) => {
                    if (reset) return normalized;
                    const merged = [...prev, ...normalized];
                    const dedup = new Map<string, ConnectionRow>();
                    merged.forEach((row) => dedup.set(normalizeHandleKey(row.handleNoAt), row));
                    return Array.from(dedup.values());
                });
                setFollowersHasMore(hasMore);
                setFollowersCursor(nextCursor);
            } else {
                setFollowingList((prev) => {
                    if (reset) return normalized;
                    const merged = [...prev, ...normalized];
                    const dedup = new Map<string, ConnectionRow>();
                    merged.forEach((row) => dedup.set(normalizeHandleKey(row.handleNoAt), row));
                    return Array.from(dedup.values());
                });
                setFollowingHasMore(hasMore);
                setFollowingCursor(nextCursor);
            }
        } catch (error: any) {
            console.error('Failed to load connections:', error);
            const message = String(error?.message || '');
            const isConnectionError =
                message === 'CONNECTION_REFUSED' ||
                error?.name === 'ConnectionRefused' ||
                message.includes('Failed to fetch');
            if (isConnectionError || reset) {
                try {
                    const viewerId = user?.id != null ? String(user.id) : getStableUserId(user);
                    const followedUsers = await getFollowedUsers(viewerId);
                    const followedSet = new Set(
                        (Array.isArray(followedUsers) ? followedUsers : []).map((h) => normalizeHandleKey(String(h))),
                    );
                    const normalized = await buildMockConnectionsForTab(tab, decodedHandle, followedSet);
                    const followPatch: Record<string, boolean> = {};
                    const requestPatch: Record<string, boolean> = {};
                    normalized.forEach((entry) => {
                        followPatch[entry.handleNoAt] =
                            typeof entry.isFollowing === 'boolean'
                                ? entry.isFollowing
                                : followedSet.has(normalizeHandleKey(entry.handleNoAt));
                        requestPatch[entry.handleNoAt] = !!entry.isRequested;
                    });
                    setConnectionFollowMap((prev) => ({ ...prev, ...followPatch }));
                    setConnectionRequestMap((prev) => ({ ...prev, ...requestPatch }));
                    if (tab === 'followers') {
                        setFollowersList(normalized);
                        setFollowersHasMore(false);
                        setStats((prev) => ({ ...prev, followers: normalized.length }));
                    } else {
                        setFollowingList(normalized);
                        setFollowingHasMore(false);
                        setStats((prev) => ({ ...prev, following: normalized.length }));
                    }
                } catch {
                    if (reset) {
                        if (tab === 'followers') setFollowersList([]);
                        if (tab === 'following') setFollowingList([]);
                    }
                }
            }
        } finally {
            if (reset) setConnectionsLoading(false);
            else setConnectionsLoadingMore(false);
        }
    };

    const openConnections = (scope: ConnectionsScope) => {
        setConnectionsScope(scope);
        setShowConnectionsModal(true);
        setConnectionsSearch('');
        setFollowersCursor(0);
        setFollowingCursor(0);
        setFollowersHasMore(true);
        setFollowingHasMore(true);
        void Promise.all([loadConnections('followers', true), loadConnections('following', true)]);
    };

    const filteredPosts = posts.filter((p) => {
        if (contentTab === 'videos') return isVideoPost(p);
        if (contentTab === 'photos') return !!p.mediaUrl && !isVideoPost(p);
        if (contentTab === 'text') return isTextOnlyPost(p);
        return true;
    });

    // Instagram-style mutuals: people the profile follows that the viewer also follows.
    const mutualList = React.useMemo(
        () => followingList.filter((entry) => viewerFollowedSet.has(normalizeHandleKey(entry.handleNoAt))),
        [followingList, viewerFollowedSet],
    );

    const suggestedList = React.useMemo(
        () =>
            buildSuggestedConnections({
                followers: followersList,
                following: followingList,
                posts: allPosts,
                viewerHandle: user?.handle,
                profileHandle: decodedHandle,
                alreadyFollowing: viewerFollowedSet,
                dismissed: dismissedSuggested,
                includeMockAuthors: !isLaravelApiEnabled(),
            }),
        [followersList, followingList, viewerFollowedSet, user?.handle, decodedHandle, dismissedSuggested],
    );

    const activeConnectionsList =
        connectionsScope === 'followers'
            ? followersList
            : connectionsScope === 'following'
                ? followingList
                : connectionsScope === 'mutual'
                    ? mutualList
                    : suggestedList;

    const searchedConnections = activeConnectionsList.filter((entry) => {
        const q = connectionsSearch.trim().toLowerCase();
        if (!q) return true;
        return entry.handleNoAt.toLowerCase().includes(q) || entry.displayName.toLowerCase().includes(q);
    });

    const closeConnections = () => {
        const delta = connectionCountDeltaRef.current;
        if (isOwnProfile && (delta.followers !== 0 || delta.following !== 0)) {
            setStats((prev) => ({
                ...prev,
                followers: Math.max(0, prev.followers + delta.followers),
                following: Math.max(0, prev.following + delta.following),
            }));
        }
        connectionCountDeltaRef.current = { followers: 0, following: 0 };
        setShowConnectionsModal(false);
    };

    const toggleConnectionFollow = async (entryHandle: string, nextFollowing?: boolean) => {
        if (!user?.id || !user?.handle) throw new Error('Not signed in');
        if (connectionActionLoadingMap[entryHandle]) return;
        const followUserId = user.id != null ? String(user.id) : getStableUserId(user);
        const key = entryHandle;
        const current = connectionFollowMap[key] === true;
        const requested = connectionRequestMap[key] === true;
        const next = typeof nextFollowing === 'boolean' ? nextFollowing : !current;

        setConnectionActionLoadingMap((prev) => ({ ...prev, [key]: true }));
        try {
            const result = await followOrRequest({
                userId: followUserId,
                targetHandle: key,
                viewerHandle: user.handle,
                nextFollowing: next,
                surfaceErrors: isLaravelApiEnabled(),
            });
            setConnectionFollowMap((prev) => ({ ...prev, [key]: result.following }));
            setConnectionRequestMap((prev) => ({ ...prev, [key]: result.requested }));
            const nextSet = new Set(viewerFollowedSet);
            const norm = normalizeHandleKey(key);
            if (result.following) nextSet.add(norm);
            else nextSet.delete(norm);
            setViewerFollowedSet(nextSet);
            if (isOwnProfile && current !== result.following) {
                connectionCountDeltaRef.current.following += result.following ? 1 : -1;
            }
        } catch (error) {
            console.error('Failed to toggle connection follow:', error);
            setConnectionFollowMap((prev) => ({ ...prev, [key]: current }));
            setConnectionRequestMap((prev) => ({ ...prev, [key]: requested }));
            throw error;
        } finally {
            setConnectionActionLoadingMap((prev) => ({ ...prev, [key]: false }));
        }
    };

    const suggestionViewerId = user?.id != null ? String(user.id) : String(user?.handle || '');

    const dismissSuggested = (entryHandle: string) => {
        const key = normalizeHandleKey(entryHandle);
        if (!key) return;
        setDismissedSuggested((prev) => {
            const next = { ...prev, [key]: true };
            void saveDismissedSuggestions(suggestionViewerId, next);
            return next;
        });
    };

    const undoDismissSuggested = (entryHandle: string) => {
        const key = normalizeHandleKey(entryHandle);
        if (!key) return;
        setDismissedSuggested((prev) => {
            const next = { ...prev };
            delete next[key];
            void saveDismissedSuggestions(suggestionViewerId, next);
            return next;
        });
    };

    const removeConnectionFollower = async (entryHandle: string) => {
        await removeFollower(entryHandle);
        setFollowersList((prev) => prev.filter((row) => normalizeHandleKey(row.handleNoAt) !== normalizeHandleKey(entryHandle)));
        if (isOwnProfile) connectionCountDeltaRef.current.followers -= 1;
    };

    const [gridTap, setGridTap] = useState<{ post: Post; origin: ProfileGridTapOrigin } | null>(null);
    const [gridStoryPost, setGridStoryPost] = useState<Post | null>(null);
    const [gridSharePost, setGridSharePost] = useState<Post | null>(null);

    const openGridTap = useCallback((item: Post, origin: ProfileGridTapOrigin) => {
        setGridTap({ post: item, origin });
    }, []);

    const loadMoreProfilePosts = async () => {
        if (!handle || profilePostsLoadingMore) return;
        const decoded = decodeURIComponent(handle);
        if (profilePostsHasMore && profilePostsCursor != null) {
            setProfilePostsLoadingMore(true);
            try {
                const nextProfile = await fetchUserProfile(decoded, user?.id, profilePostsCursor, 20, undefined, 'all');
                const appended = mapLaravelProfilePosts(nextProfile?.posts);
                if (appended.length > 0) {
                    setPosts((prev) => {
                        const seen = new Set(prev.map((p) => String(p.id)));
                        return [...prev, ...appended.filter((p) => !seen.has(String(p.id)))];
                    });
                }
                setProfilePostsCursor((nextProfile as any)?.postsNextCursor ?? null);
                setProfilePostsHasMore(Boolean((nextProfile as any)?.postsHasMore));
            } catch (error) {
                console.error('Error loading more profile posts:', error);
            } finally {
                setProfilePostsLoadingMore(false);
            }
            return;
        }

        setProfilePostsLoadingMore(true);
        try {
            const nextLimit = posts.length + 20;
            const nextPosts = await fetchPostsByUser(decoded, nextLimit);
            setPosts(nextPosts);
            setProfilePostsHasMore(nextPosts.length > posts.length);
        } catch (error) {
            console.error('Error loading more mock profile posts:', error);
        } finally {
            setProfilePostsLoadingMore(false);
        }
    };

    const handlePlacesPress = () => {
        if (effectivePlaces.length === 0 && favouritePlaces.length === 0) {
            setShowNoPlacesAlert(true);
            return;
        }
        setPlacesTab(effectivePlaces.length > 0 ? 'traveled' : 'favourites');
        setShowTraveledModal(true);
    };

    const openPlaceNewsfeed = (place: string) => {
        const label = place.trim();
        if (!label) return;
        setShowTraveledModal(false);
        void (async () => {
            await writePendingLocationFeed({
                filter: label,
                label,
                scope: 'regional',
                filterType: 'location',
            });
            navigateMainTab(navigation, 'Home', {
                screen: 'Feed',
                params: {
                    location: label,
                    locationLabel: label,
                    locationScope: 'regional',
                    filterType: 'location',
                    resetHomeFeedAt: null,
                },
            });
        })();
    };

    const renderProfileGridItem = useCallback(
        ({ item }: { item: Post }) => (
            <ProfileGridTapCell post={item} style={styles.gridTile} onOpen={openGridTap}>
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

    const profileScrollHandler = useAnimatedScrollHandler({
        onScroll: (event) => {
            const y = event.contentOffset.y;
            scrollY.value = y;
            const compact = y >= followBottom.value - 16 ? 1 : 0;
            if (compact !== compactOn.value) {
                compactOn.value = compact;
                runOnJS(setCompactHeader)(compact === 1);
            }
            const stuck = y >= tabsOffset.value - 1 ? 1 : 0;
            if (stuck !== tabsOn.value) {
                tabsOn.value = stuck;
                runOnJS(setTabsStuck)(stuck === 1);
            }
        },
    });

    const headerAvatarStyle = useAnimatedStyle(() => {
        const start = Math.max(0, followBottom.value - 36);
        const end = Math.max(start + 1, followBottom.value);
        const t = interpolate(scrollY.value, [start, end], [0, 1], Extrapolation.CLAMP);
        return {
            opacity: t,
            transform: [{ translateY: interpolate(t, [0, 1], [10, 0]) }],
        };
    });

    const headerFollowStyle = useAnimatedStyle(() => {
        const start = Math.max(0, followBottom.value - 36);
        const end = Math.max(start + 1, followBottom.value);
        const t = interpolate(scrollY.value, [start, end], [0, 1], Extrapolation.CLAMP);
        return {
            opacity: t,
            transform: [{ translateY: interpolate(t, [0, 1], [8, 0]) }],
        };
    });

    const headerBellStyle = useAnimatedStyle(() => {
        const start = Math.max(0, followBottom.value - 36);
        const end = Math.max(start + 1, followBottom.value);
        const t = interpolate(scrollY.value, [start, end], [1, 0], Extrapolation.CLAMP);
        return { opacity: t };
    });

    const stickyTabsStyle = useAnimatedStyle(() => ({
        opacity: scrollY.value >= tabsOffset.value - 1 ? 1 : 0,
    }));

    const followLabel = hasPendingRequest ? 'Requested' : isFollowing ? 'Following' : 'Follow';

    const onProfileAvatarPress = () => {
        if (hasStory) handleStoryPress();
        else setShowProfileMenu(true);
    };

    const renderFilterTabs = () => (
        <View style={styles.contentTabsRow}>
            {[
                { id: 'all', label: 'All' },
                { id: 'videos', label: 'Videos' },
                { id: 'photos', label: 'Photos' },
                { id: 'text', label: 'Text' },
            ].map((tab) => {
                const active = contentTab === tab.id;
                return (
                    <TouchableOpacity
                        key={tab.id}
                        style={[styles.contentTabButton, active && styles.contentTabButtonActive]}
                        onPress={() => setContentTab(tab.id as 'all' | 'videos' | 'photos' | 'text')}
                        activeOpacity={0.85}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: active }}
                    >
                        <Text style={[styles.contentTabText, active && styles.contentTabTextActive]}>
                            {tab.label}
                        </Text>
                    </TouchableOpacity>
                );
            })}
        </View>
    );

    if (loading) {
        return (
            <GazetteerScreenShell ambient={false} style={styles.passportShell}>
                <View style={styles.passportCanvas}>
                <View style={styles.header}>
                    <TouchableOpacity
                        onPress={() => navigation.goBack()}
                        style={styles.headerIconBtn}
                        accessibilityLabel="Go back"
                    >
                        <Icon name="chevron-back" size={ox(22)} color="#FFFFFF" />
                    </TouchableOpacity>
                    <View style={styles.headerCenter}>
                        <Text style={styles.headerName} numberOfLines={1}>
                            Profile
                        </Text>
                    </View>
                    <View style={styles.headerIconBtnPlaceholder} />
                </View>
                <View style={styles.loadingShell}>
                    <ActivityIndicator size="large" color="#FFFFFF" />
                </View>
                </View>
            </GazetteerScreenShell>
        );
    }

    if (!canView && profileIsPrivate) {
        return (
            <GazetteerScreenShell ambient={false} style={styles.passportShell}>
                <View style={styles.passportCanvas}>
                <View style={styles.header}>
                    <TouchableOpacity
                        onPress={() => navigation.goBack()}
                        style={styles.headerIconBtn}
                        accessibilityLabel="Go back"
                    >
                        <Icon name="chevron-back" size={ox(22)} color="#FFFFFF" />
                    </TouchableOpacity>
                    <View style={styles.headerCenter}>
                        <Text style={styles.headerName} numberOfLines={1}>
                            {profileDisplayName}
                        </Text>
                        <Text style={styles.headerHandle} numberOfLines={1}>
                            {profileUser?.handle || decodedHandle}
                        </Text>
                    </View>
                    <View style={styles.headerIconBtnPlaceholder} />
                </View>
                <View style={styles.privateContainer}>
                    <Icon name="lock-closed" size={ox(64)} color="#9CA3AF" />
                    <Text style={styles.privateText}>This Account is Private</Text>
                    <Text style={styles.privateSubtext}>
                        To view this user's profile you must be following them.
                    </Text>
                    <TouchableOpacity
                        onPress={() => {
                            if (hasPendingRequest) {
                                gazetteerAlert(
                                    'Follow Request Sent',
                                    'Your follow request has been sent. They can accept or deny it.',
                                );
                                return;
                            }
                            void handleFollow();
                        }}
                        style={[styles.followButton, styles.privateFollowButton]}
                    >
                        <Text style={styles.privateFollowButtonText}>
                            {hasPendingRequest ? 'Requested' : 'Follow'}
                        </Text>
                    </TouchableOpacity>
                </View>
                </View>
            </GazetteerScreenShell>
        );
    }

    return (
        <GazetteerScreenShell ambient={false} style={styles.passportShell}>
            <View style={styles.passportCanvas}>
            <View style={styles.header}>
                <TouchableOpacity
                    onPress={() => navigation.goBack()}
                    style={styles.headerIconBtn}
                    accessibilityLabel="Go back"
                >
                    <Icon name="chevron-back" size={28} color="#FFFFFF" />
                </TouchableOpacity>
                <View style={styles.headerCenter} />
                <TouchableOpacity
                    onPress={() => setShowShareProfileSheet(true)}
                    style={styles.headerIconBtn}
                    accessibilityLabel="Share profile"
                >
                    <Icon name="arrow-redo-outline" size={24} color="#FFFFFF" />
                </TouchableOpacity>
                <Animated.View
                    pointerEvents={compactHeader ? 'box-none' : 'none'}
                    style={[styles.headerAvatarSlot, headerAvatarStyle]}
                >
                    <TouchableOpacity
                        onPress={onProfileAvatarPress}
                        activeOpacity={0.85}
                        accessibilityLabel="Profile photo"
                    >
                        <ProfileStoryRing
                            src={profileUser?.avatarUrl || getAvatarForHandle(decodedHandle)}
                            name={profileDisplayName}
                            size={30}
                            showRing={storyRingVisible(storyRingState)}
                        />
                    </TouchableOpacity>
                </Animated.View>
                {isFollowing && !hasPendingRequest ? (
                    <Animated.View
                        pointerEvents={compactHeader ? 'none' : 'auto'}
                        style={[styles.headerBellSlot, headerBellStyle]}
                    >
                        <TouchableOpacity
                            style={styles.headerIconBtn}
                            onPress={() => setPostNotifySheetMode('menu')}
                            accessibilityLabel="Post notifications"
                        >
                            <ProfilePostNotifyBell
                                active={postNotifyLevel === 'all'}
                                size={22}
                                activeColor="#FFFFFF"
                                inactiveColor="#FFFFFF"
                            />
                        </TouchableOpacity>
                    </Animated.View>
                ) : null}
                {!isOwnProfile ? (
                    <Animated.View
                        pointerEvents={compactHeader ? 'auto' : 'none'}
                        style={[styles.headerFollowSlot, headerFollowStyle]}
                    >
                        <TouchableOpacity
                            onPress={handleFollow}
                            style={styles.headerFollowPill}
                            accessibilityLabel={followLabel}
                        >
                            <Text style={styles.headerFollowPillText}>{followLabel}</Text>
                        </TouchableOpacity>
                    </Animated.View>
                ) : null}
            </View>
            <Animated.View
                pointerEvents={tabsStuck ? 'auto' : 'none'}
                style={[styles.stickyTabs, stickyTabsStyle]}
            >
                {renderFilterTabs()}
            </Animated.View>

            <Animated.FlatList
                data={filteredPosts}
                keyExtractor={profileGridKeyExtractor}
                numColumns={3}
                style={styles.content}
                onScroll={profileScrollHandler}
                scrollEventThrottle={16}
                keyboardShouldPersistTaps="handled"
                extraData={`${contentTab}-${profilePostsLoadingMore ? 1 : 0}`}
                initialNumToRender={12}
                maxToRenderPerBatch={6}
                windowSize={5}
                renderItem={renderProfileGridItem}
                ListHeaderComponent={
                    <View>
                <View
                    collapsable={false}
                    onLayout={(event) => {
                        const { y, height } = event.nativeEvent.layout;
                        followBottom.value = y + height;
                    }}
                >
                <View style={styles.tiktokHead}>
                    <View style={styles.tiktokIdentityRow}>
                        <View style={styles.tiktokNameCol}>
                            <Text style={styles.tiktokName} numberOfLines={2}>
                                {profileDisplayName}
                            </Text>
                            <View style={styles.tiktokHandleRow}>
                                <Text style={styles.tiktokHandle} numberOfLines={1}>
                                    {String(profileUser?.handle || decodedHandle || '').replace(/^@+/, '').trim()}
                                </Text>
                                <VerifiedBadge accountType={profileAccountType} size={16} />
                                {(isOwnProfile
                                    ? user?.countryFlag
                                    : getFlagForHandle(profileUser?.handle || decodedHandle)) ? (
                                    <Flag
                                        value={
                                            isOwnProfile
                                                ? user?.countryFlag || ''
                                                : getFlagForHandle(profileUser?.handle || decodedHandle) || ''
                                        }
                                        size={16}
                                    />
                                ) : null}
                            </View>
                            {profileAccountType === 'business' ? (
                                <View style={styles.coverBadgeWrap}>
                                    <AccountTypeBadge accountType="business" compact />
                                </View>
                            ) : null}
                            <TouchableOpacity
                                onPress={handlePlacesPress}
                                style={styles.placesChip}
                                accessibilityRole="button"
                                accessibilityLabel="Places"
                            >
                                <Icon name="location" size={15} color="#000000" />
                                <Text style={styles.placesChipText}>Places</Text>
                            </TouchableOpacity>
                        </View>
                        <TouchableOpacity
                            onPress={onProfileAvatarPress}
                            activeOpacity={0.85}
                            accessibilityLabel="Profile photo"
                        >
                            <ProfileStoryRing
                                src={profileUser?.avatarUrl || getAvatarForHandle(decodedHandle)}
                                name={profileDisplayName}
                                size={96}
                                showRing={storyRingVisible(storyRingState)}
                            />
                        </TouchableOpacity>
                    </View>
                    <View style={styles.statsContainer}>
                        <TouchableOpacity style={styles.statItem} onPress={() => openConnections('following')}>
                            <Text style={styles.statNumber}>{formatProfileStatCount(stats.following)}</Text>
                            <Text style={styles.statLabel}>Following</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.statItem} onPress={() => openConnections('followers')}>
                            <Text style={styles.statNumber}>{formatProfileStatCount(stats.followers)}</Text>
                            <Text style={styles.statLabel}>Followers</Text>
                        </TouchableOpacity>
                        <View style={styles.statItem}>
                            <Text style={styles.statNumber}>{formatProfileStatCount(stats.views)}</Text>
                            <Text style={styles.statLabel}>Views</Text>
                        </View>
                        <View style={styles.statItem}>
                            <Text style={styles.statNumber}>{formatProfileStatCount(stats.likes)}</Text>
                            <Text style={styles.statLabel}>Likes</Text>
                        </View>
                    </View>
                </View>

                {!isOwnProfile ? (
                    <View style={styles.actionButtons}>
                        <TouchableOpacity onPress={handleFollow} style={styles.followButton}>
                            <Text style={styles.followButtonText}>{followLabel}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.messageButton}
                            onPress={async () => {
                                if (!user?.handle || !handle) return;
                                const decoded = decodeURIComponent(handle);
                                const followedUsers = await getFollowedUsers(user.id);
                                const follows = isFollowing ? [...followedUsers, decoded] : followedUsers;
                                if (!canSendMessage(user.handle, decoded, follows)) {
                                    gazetteerAlert('Cannot Message', 'You must follow this user to send a message.');
                                    return;
                                }
                                navigation.navigate('Messages', { handle: decoded });
                            }}
                        >
                            <Text style={styles.messageButtonText}>Message</Text>
                        </TouchableOpacity>
                    </View>
                ) : null}
                </View>

                {profileUser?.bio?.trim() ? (
                    <Text style={styles.bio}>{profileUser.bio.trim()}</Text>
                ) : null}

                {(socialLinks.website ||
                    socialLinks.x ||
                    socialLinks.instagram ||
                    socialLinks.tiktok ||
                    socialLinks.podcast) ? (
                    <View style={styles.socialLinksRow}>
                            {socialLinks.website ? (
                                <TouchableOpacity
                                    style={styles.socialLinkIconButton}
                                    onPress={() => void openExternalLink(socialLinks.website)}
                                    accessibilityLabel="Website"
                                >
                                    <Icon name="link-outline" size={ox(20)} color="#FFFFFF" />
                                </TouchableOpacity>
                            ) : null}
                            {socialLinks.x ? (
                                <TouchableOpacity
                                    style={styles.socialLinkIconButton}
                                    onPress={() =>
                                        void openExternalLink(
                                            `https://twitter.com/${String(socialLinks.x).replace('@', '')}`,
                                        )
                                    }
                                    accessibilityLabel="X"
                                >
                                    <Text style={styles.socialXGlyph}>𝕏</Text>
                                </TouchableOpacity>
                            ) : null}
                            {socialLinks.instagram ? (
                                <TouchableOpacity
                                    style={styles.socialLinkIconButton}
                                    onPress={() =>
                                        void openExternalLink(
                                            `https://instagram.com/${String(socialLinks.instagram).replace('@', '')}`,
                                        )
                                    }
                                    accessibilityLabel="Instagram"
                                >
                                    <Icon name="logo-instagram" size={ox(20)} color="#FFFFFF" />
                                </TouchableOpacity>
                            ) : null}
                            {socialLinks.tiktok ? (
                                <TouchableOpacity
                                    style={styles.socialLinkIconButton}
                                    onPress={() =>
                                        void openExternalLink(
                                            `https://tiktok.com/@${String(socialLinks.tiktok).replace('@', '')}`,
                                        )
                                    }
                                    accessibilityLabel="TikTok"
                                >
                                    <Icon name="logo-tiktok" size={ox(20)} color="#FFFFFF" />
                                </TouchableOpacity>
                            ) : null}
                            {socialLinks.podcast ? (
                                <TouchableOpacity
                                    style={styles.socialLinkIconButton}
                                    onPress={() => void openExternalLink(socialLinks.podcast)}
                                    accessibilityLabel="Podcast"
                                >
                                    <Icon name="mic-outline" size={ox(20)} color="#FFFFFF" />
                                </TouchableOpacity>
                            ) : null}
                    </View>
                ) : null}

                <View
                    collapsable={false}
                    style={styles.contentTabsWrap}
                    onLayout={(event) => {
                        tabsOffset.value = event.nativeEvent.layout.y;
                    }}
                >
                    {renderFilterTabs()}
                </View>
                    </View>
                }
                ListEmptyComponent={
                    <View style={styles.emptyGrid}>
                        <Text style={styles.emptyGridTitle}>
                            {contentTab === 'all' ? 'No posts yet' : `No ${contentTab} yet`}
                        </Text>
                        <Text style={styles.emptyGridSubtext}>
                            {contentTab === 'all'
                                ? "When this user posts, you'll see them here."
                                : 'Switch tabs to view other content.'}
                        </Text>
                    </View>
                }
                ListFooterComponent={
                    contentTab === 'all' && (profilePostsHasMore || posts.length >= 20) ? (
                        <TouchableOpacity
                            style={styles.loadMoreGridBtn}
                            onPress={() => void loadMoreProfilePosts()}
                            disabled={profilePostsLoadingMore}
                        >
                            {profilePostsLoadingMore ? (
                                <ActivityIndicator size="small" color="#000000" />
                            ) : (
                                <Text style={styles.loadMoreGridBtnText}>Load more posts</Text>
                            )}
                        </TouchableOpacity>
                    ) : null
                }
            />

            {/* Traveled Modal */}
            <Modal
                visible={showTraveledModal}
                animationType="slide"
                transparent
                statusBarTranslucent
                onRequestClose={() => setShowTraveledModal(false)}
            >
                <View style={styles.modalOverlay}>
                    <Pressable style={StyleSheet.absoluteFill} onPress={() => setShowTraveledModal(false)} />
                    <View style={styles.modalContent}>
                        <View style={styles.modalHeader}>
                            <View style={styles.placesHandle} />
                            <View style={styles.placesTitleRow}>
                                <Text style={styles.modalTitle}>Places</Text>
                                <TouchableOpacity
                                    onPress={() => setShowTraveledModal(false)}
                                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                    accessibilityLabel="Close places"
                                >
                                    <Icon name="close" size={22} color="#FFFFFF" />
                                </TouchableOpacity>
                            </View>
                        </View>
                        <View style={styles.placesTabBar}>
                            <TouchableOpacity
                                style={[styles.placesTab, placesTab === 'traveled' && styles.placesTabActive]}
                                activeOpacity={0.7}
                                onPress={() => setPlacesTab('traveled')}
                                accessibilityRole="tab"
                                accessibilityState={{ selected: placesTab === 'traveled' }}
                            >
                                <Text style={[styles.placesTabLabel, placesTab === 'traveled' && styles.placesTabLabelActive]}>
                                    Traveled
                                </Text>
                                <Text style={styles.placesTabCount}>{effectivePlaces.length}</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={[styles.placesTab, placesTab === 'favourites' && styles.placesTabActive]}
                                activeOpacity={0.7}
                                onPress={() => setPlacesTab('favourites')}
                                accessibilityRole="tab"
                                accessibilityState={{ selected: placesTab === 'favourites' }}
                            >
                                <Text style={[styles.placesTabLabel, placesTab === 'favourites' && styles.placesTabLabelActive]}>
                                    Favourites
                                </Text>
                                <Text style={styles.placesTabCount}>{favouritePlaces.length}</Text>
                            </TouchableOpacity>
                        </View>
                        <ScrollView
                            style={styles.modalBody}
                            contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
                            refreshControl={
                                <RefreshControl
                                    refreshing={loading}
                                    onRefresh={() => {
                                        void loadProfile();
                                    }}
                                    tintColor="#FFFFFF"
                                />
                            }
                        >
                            {(placesTab === 'traveled' ? effectivePlaces : favouritePlaces).length > 0 ? (
                                (placesTab === 'traveled' ? effectivePlaces : favouritePlaces).map((place: string) => (
                                    <TouchableOpacity
                                        key={`${placesTab}-${place}`}
                                        style={styles.placeRow}
                                        activeOpacity={0.7}
                                        onPress={() => openPlaceNewsfeed(place)}
                                    >
                                        <View style={styles.placeThumb}>
                                            <Icon
                                                name={placesTab === 'traveled' ? 'airplane-outline' : 'heart-outline'}
                                                size={22}
                                                color="#FFFFFF"
                                            />
                                        </View>
                                        <View style={styles.placeRowCopy}>
                                            <Text style={styles.placeRowTitle} numberOfLines={1}>
                                                {place}
                                            </Text>
                                            <Text style={styles.placeRowSubtitle}>See posts</Text>
                                        </View>
                                    </TouchableOpacity>
                                ))
                            ) : (
                                <Text style={styles.emptyText}>
                                    {placesTab === 'traveled' ? 'No places traveled yet.' : 'No favourite places yet.'}
                                </Text>
                            )}
                        </ScrollView>
                    </View>
                </View>
            </Modal>

            <GazetteerMenuSheet
                visible={showProfileMenu}
                title={profileDisplayName}
                subtitle={String(profileUser?.handle || decodedHandle).replace(/^@/, '')}
                cancelLabel="Cancel"
                onDismiss={() => setShowProfileMenu(false)}
                options={[
                    ...(hasStory
                        ? [{ label: 'View Stories', icon: 'play', onPress: () => handleStoryPress() }]
                        : []),
                    ...(!isOwnProfile
                        ? [
                              {
                                  label: isFollowing ? 'Unfollow' : 'Follow',
                                  icon: isFollowing ? 'person-remove' : 'person-add',
                                  onPress: () => {
                                      void handleFollow();
                                  },
                              },
                              {
                                  label: 'Invite to group',
                                  icon: 'people',
                                  onPress: () => setShowInviteToGroup(true),
                              },
                          ]
                        : []),
                    {
                        label: 'Share profile',
                        icon: 'share-social',
                        onPress: () => setShowShareProfileSheet(true),
                    },
                    {
                        label: 'QR code',
                        icon: 'qr-code-outline',
                        onPress: () => setShowProfileQR(true),
                    },
                ]}
            />

            <ViewProfileConnectionsModal
                visible={showConnectionsModal}
                onClose={closeConnections}
                scope={connectionsScope}
                onScopeChange={setConnectionsScope}
                search={connectionsSearch}
                onSearchChange={setConnectionsSearch}
                rows={searchedConnections}
                loading={connectionsLoading}
                loadingMore={connectionsLoadingMore}
                viewerHandle={user?.handle}
                followMap={connectionFollowMap}
                requestMap={connectionRequestMap}
                actionLoadingMap={connectionActionLoadingMap}
                viewerOwnsList={isOwnProfile}
                onToggleFollow={(h, next) => toggleConnectionFollow(h, next)}
                onRemoveFollower={removeConnectionFollower}
                onDismissSuggested={dismissSuggested}
                onUndoDismissSuggested={undoDismissSuggested}
                onOpenProfile={(h) => {
                    setShowConnectionsModal(false);
                    navigation.navigate('ViewProfile', { handle: h });
                }}
                hasMore={
                    (connectionsScope === 'followers' && followersHasMore) ||
                    (connectionsScope === 'following' && followingHasMore)
                }
                onLoadMore={
                    connectionsScope === 'followers'
                        ? () => void loadConnections('followers', false)
                        : connectionsScope === 'following'
                          ? () => void loadConnections('following', false)
                          : undefined
                }
            />

            <ProfilePostNotifySheet
                visible={postNotifySheetMode !== null}
                mode={postNotifySheetMode === 'confirm' ? 'confirm' : 'menu'}
                activeLevel={postNotifyLevel}
                displayName={profileDisplayName}
                onClose={() => setPostNotifySheetMode(null)}
                onChooseAll={() => applyPostNotifyLevel('all')}
                onChooseNone={() => applyPostNotifyLevel('off')}
            />

            <ShareProfileSheet
                visible={showShareProfileSheet}
                onClose={() => setShowShareProfileSheet(false)}
                handle={decodedHandle}
                name={profileDisplayName}
                avatarUrl={profileUser?.avatarUrl}
                navigation={navigation}
            />

            <ProfileQRCodeModal
                visible={showProfileQR}
                onClose={() => setShowProfileQR(false)}
                handle={decodedHandle}
                name={profileDisplayName}
            />

            <PickGroupToInviteFeedUserModal
                visible={showInviteToGroup}
                onClose={() => setShowInviteToGroup(false)}
                inviteeHandle={decodedHandle}
            />

            {gridTap ? (
                <ProfileGridPeekSheet
                    post={gridTap.post}
                    origin={gridTap.origin}
                    profileHandle={gridTap.post.userHandle || profileUser?.handle || decodedHandle}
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
                        openProfileGridInFullscreen(navigation, tapped, filteredPosts);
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
                visible={showNoPlacesAlert}
                title="No places yet"
                message={`${decodedHandle || 'This user'} hasn't added places traveled or favourite places yet.`}
                icon="alert"
                confirmButtonText="Done"
                onConfirm={() => setShowNoPlacesAlert(false)}
                onDismiss={() => setShowNoPlacesAlert(false)}
            />

            <GazetteerAlertSheet
                visible={showFollowRequestAlert}
                title="Follow Request Sent"
                message="Your follow request has been sent."
                icon="success"
                confirmButtonText="Done"
                onConfirm={() => setShowFollowRequestAlert(false)}
                onDismiss={() => setShowFollowRequestAlert(false)}
            />
            </View>
        </GazetteerScreenShell>
    );
}

const styles = StyleSheet.create({
    passportShell: {
        backgroundColor: '#000000',
    },
    passportCanvas: {
        flex: 1,
        backgroundColor: '#000000',
    },
    loadingShell: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 8,
        height: 48,
        backgroundColor: '#000000',
        zIndex: 30,
    },
    headerAvatarSlot: {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerFollowSlot: {
        position: 'absolute',
        right: 56,
        top: 0,
        bottom: 0,
        justifyContent: 'center',
    },
    headerBellSlot: {
        position: 'absolute',
        right: 56,
        top: 0,
        bottom: 0,
        justifyContent: 'center',
    },
    headerFollowPill: {
        height: 32,
        paddingHorizontal: 14,
        borderRadius: 999,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#FFFFFF',
    },
    headerFollowPillText: {
        color: '#000000',
        fontSize: 13,
        fontWeight: '700',
    },
    stickyTabs: {
        position: 'absolute',
        top: 48,
        left: 0,
        right: 0,
        zIndex: 20,
        backgroundColor: '#000000',
        paddingHorizontal: 16,
        paddingTop: 0,
        paddingBottom: 10,
    },
    headerIconBtn: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerIconBtnPlaceholder: {
        width: ox(44),
        height: ox(44),
    },
    headerCenter: {
        flex: 1,
        minWidth: 0,
        paddingHorizontal: ox(8),
        alignItems: 'center',
    },
    headerName: {
        fontSize: ox(14),
        fontWeight: '600',
        color: '#FFFFFF',
        textAlign: 'center',
    },
    headerHandle: {
        fontSize: ox(11),
        color: '#9CA3AF',
        textAlign: 'center',
        marginTop: 1,
    },
    content: {
        flex: 1,
    },
    profileHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: FEED_UI.spacing.inset,
        paddingTop: ox(8),
        paddingBottom: ox(4),
        gap: ox(16),
    },
    tiktokHead: {
        paddingHorizontal: 16,
        paddingTop: 4,
    },
    tiktokIdentityRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
    },
    tiktokNameCol: {
        flex: 1,
        minWidth: 0,
        paddingRight: 12,
        paddingTop: 2,
    },
    tiktokName: {
        fontSize: 34,
        fontWeight: '700',
        color: '#FFFFFF',
        letterSpacing: -0.6,
        lineHeight: 38,
    },
    tiktokHandleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 2,
    },
    tiktokHandle: {
        fontSize: 16,
        fontWeight: '400',
        color: '#8E8E93',
        flexShrink: 1,
    },
    statsContainer: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 22,
        marginTop: 16,
    },
    statItem: {
        alignItems: 'flex-start',
    },
    statNumber: {
        fontSize: 20,
        fontWeight: '700',
        color: '#FFFFFF',
    },
    statLabel: {
        fontSize: 15,
        color: '#8E8E93',
        marginTop: 1,
    },
    nameRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
        marginBottom: ox(2),
    },
    identityText: {
        paddingHorizontal: ox(16),
        paddingTop: ox(8),
        paddingBottom: ox(2),
    },
    coverIdentity: {
        marginTop: ox(8),
        alignItems: 'center',
        alignSelf: 'stretch',
        paddingHorizontal: ox(20),
    },
    coverDisplayName: {
        fontSize: ox(16),
        fontWeight: '700',
        color: '#FFFFFF',
        textAlign: 'left',
    },
    coverHandleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-start',
        gap: ox(6),
        marginTop: ox(2),
    },
    coverHandle: {
        fontSize: ox(13),
        fontWeight: '500',
        color: '#9CA3AF',
        flexShrink: 1,
    },
    coverBadgeWrap: {
        marginTop: ox(6),
        alignItems: 'flex-start',
        alignSelf: 'flex-start',
    },
    coverFlagRow: {
        marginTop: ox(10),
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(6),
        alignSelf: 'center',
        paddingHorizontal: ox(10),
        paddingVertical: ox(4),
        borderRadius: ox(999),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.18)',
        backgroundColor: 'rgba(0,0,0,0.28)',
    },
    coverFlagLabel: {
        fontSize: ox(11),
        fontWeight: '600',
        color: 'rgba(229,231,235,0.85)',
    },
    displayName: {
        fontSize: ox(18),
        fontWeight: '700',
        color: '#FFFFFF',
    },
    userInfo: {
        paddingHorizontal: ox(16),
        paddingBottom: ox(4),
        paddingTop: 0,
    },
    userHandle: {
        fontSize: ox(16),
        fontWeight: '600',
        color: '#FFFFFF',
        marginBottom: ox(4),
    },
    bioBox: {
        marginBottom: ox(4),
    },
    bio: {
        fontSize: 16,
        color: '#FFFFFF',
        lineHeight: 21,
        paddingHorizontal: 16,
        paddingTop: 12,
    },
    bioPlaceholder: {
        fontSize: ox(14),
        color: '#6B7280',
    },
    socialLinksRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: ox(10),
        marginTop: ox(6),
        marginBottom: ox(4),
        paddingHorizontal: ox(16),
    },
    socialLinkIconButton: {
        width: ox(28),
        height: ox(28),
        alignItems: 'center',
        justifyContent: 'center',
    },
    socialXGlyph: {
        color: '#FFFFFF',
        fontSize: ox(18),
        fontWeight: '700',
        lineHeight: ox(22),
    },
    postNotifyButton: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    postNotifyButtonActive: {
        borderColor: 'rgba(61,155,143,0.55)',
        backgroundColor: 'rgba(61,155,143,0.16)',
    },
    actionButtons: {
        flexDirection: 'row',
        paddingHorizontal: 16,
        gap: 8,
        marginTop: 16,
        alignItems: 'center',
    },
    placesChip: {
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        marginTop: 10,
        height: 32,
        paddingHorizontal: 12,
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
    },
    placesChipText: {
        color: '#000000',
        fontSize: 14,
        fontWeight: '600',
    },
    secondaryActions: {
        flexDirection: 'row',
        paddingHorizontal: FEED_UI.spacing.inset,
        gap: ox(8),
        marginBottom: ox(16),
    },
secondaryActionBtn: {
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: ox(8),
          paddingVertical: ox(11),
          borderRadius: ox(14),
          borderWidth: 1,
          borderColor: 'rgba(255,255,255,0.15)',
          backgroundColor: 'rgba(18,24,38,0.65)',
      },
    secondaryActionBtnDisabled: {
        opacity: 0.45,
    },
    secondaryActionText: {
        color: '#FFFFFF',
        fontSize: ox(14),
        fontWeight: '600',
    },
    followButton: {
        flex: 1,
        height: 44,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#FFFFFF',
    },
      followButtonGlass: {
          backgroundColor: 'rgba(255,255,255,0.08)',
          borderWidth: 1,
          borderColor: 'rgba(255,255,255,0.12)',
      },
      followButtonAccent: {
          backgroundColor: PASSPORT_PALETTE.wavePrimary,
          borderWidth: 0,
          shadowColor: 'rgba(45,212,191,0.55)',
          shadowOpacity: 0.6,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: 6 },
          elevation: 10,
      },
      privateFollowButton: {
          flex: 0,
          paddingHorizontal: 24,
          minWidth: 140,
          backgroundColor: '#FFFFFF',
      },
      privateFollowButtonText: {
          color: '#000000',
          fontSize: 16,
          fontWeight: '600',
      },
      followButtonText: {
          color: '#000000',
          fontSize: 16,
          fontWeight: '600',
      },
      followButtonTextGlass: {
          color: 'rgba(255,255,255,0.92)',
      },
      followButtonTextAccent: {
          color: '#FFFFFF',
      },
    messageButton: {
        flex: 1,
        height: 44,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#FFFFFF',
    },
    messageButtonText: {
        color: '#000000',
        fontSize: 16,
        fontWeight: '600',
    },
    contentTabsWrap: {
        marginTop: 14,
        paddingHorizontal: 16,
        paddingBottom: 12,
    },
    contentTabsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    contentTabButton: {
        height: 32,
        paddingHorizontal: 14,
        borderRadius: 999,
        alignItems: 'center',
        justifyContent: 'center',
    },
    contentTabButtonActive: {
        backgroundColor: '#FFFFFF',
    },
    contentTabText: {
        color: '#8E8E93',
        fontSize: 14,
        fontWeight: '600',
    },
    contentTabTextActive: {
        color: '#000000',
    },
    postsContainer: {
        paddingHorizontal: ox(8),
        paddingTop: ox(4),
        paddingBottom: FEED_UI.spacing.inset,
    },
    postsGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
    },
    gridTile: {
        width: '33.3333%',
        aspectRatio: 3 / 4,
        padding: 1,
    },
    emptyGrid: {
        alignItems: 'center',
        paddingVertical: ox(48),
        paddingHorizontal: ox(24),
    },
    emptyGridTitle: {
        color: '#9CA3AF',
        fontSize: ox(18),
        marginBottom: ox(8),
        textAlign: 'center',
    },
    emptyGridSubtext: {
        color: '#6B7280',
        fontSize: ox(14),
        textAlign: 'center',
    },
    loadMoreGridBtn: {
        marginTop: ox(12),
        marginBottom: ox(8),
        alignSelf: 'center',
        paddingHorizontal: ox(16),
        paddingVertical: ox(10),
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
        minWidth: 140,
        alignItems: 'center',
    },
    loadMoreGridBtnText: {
        color: '#000000',
        fontSize: 15,
        fontWeight: '600',
    },
    postThumbnail: {
        width: '33.33%',
        padding: FEED_UI.spacing.hairlineGap,
    },
    thumbnailImage: {
        width: '100%',
        height: '100%',
        backgroundColor: '#111827',
    },
    thumbnailPlaceholder: {
        width: '100%',
        height: '100%',
        backgroundColor: '#111827',
        justifyContent: 'center',
        alignItems: 'center',
    },
    privateContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: ox(40),
    },
    privateText: {
        fontSize: ox(24),
        fontWeight: '700',
        color: '#FFFFFF',
        marginTop: ox(16),
        marginBottom: ox(8),
        textAlign: 'center',
    },
    privateSubtext: {
        fontSize: ox(14),
        color: '#9CA3AF',
        marginBottom: ox(24),
        textAlign: 'center',
        lineHeight: ox(20),
    },
    privatePendingText: {
        fontSize: ox(14),
        color: '#6B7280',
        textAlign: 'center',
    },
    traveledButton: {
        paddingHorizontal: ox(16),
        paddingVertical: ox(10),
        borderRadius: ox(8),
        justifyContent: 'center',
        alignItems: 'center',
        ...glassSurface,
    },
    traveledButtonDisabled: {
        opacity: 0.5,
    },
    modalOverlay: {
        flex: 1,
        justifyContent: 'flex-end',
        backgroundColor: 'rgba(0,0,0,0.72)',
    },
    modalContent: {
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
        width: '100%',
        maxHeight: '78%',
        overflow: 'hidden',
        backgroundColor: '#000000',
    },
    modalHeader: {
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 4,
    },
    placesHandle: {
        alignSelf: 'center',
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: '#3A3A3C',
        marginBottom: 14,
    },
    placesTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        minHeight: 32,
    },
    modalTitle: {
        fontSize: 16,
        fontWeight: '700',
        color: '#FFFFFF',
    },
    placesTabBar: {
        flexDirection: 'row',
        marginTop: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#262626',
    },
    placesTab: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: 'transparent',
        marginBottom: -StyleSheet.hairlineWidth,
    },
    placesTabActive: {
        borderBottomColor: '#FFFFFF',
    },
    placesTabLabel: {
        fontSize: 14,
        fontWeight: '600',
        color: '#A8A8A8',
    },
    placesTabLabelActive: {
        color: '#FFFFFF',
    },
    placesTabCount: {
        fontSize: 14,
        fontWeight: '600',
        color: '#A8A8A8',
    },
    modalBody: {
        flexGrow: 0,
    },
    connectionsModalContent: {
        borderRadius: ox(16),
        maxWidth: 500,
        width: '100%',
        maxHeight: '85%',
        overflow: 'hidden',
        backgroundColor: 'rgba(15, 36, 48, 0.94)',
        borderWidth: 1,
        borderColor: 'rgba(159, 212, 203, 0.18)',
    },
    connectionsTabs: {
        flexDirection: 'row',
        gap: ox(8),
        paddingHorizontal: ox(16),
        paddingTop: ox(12),
        paddingBottom: ox(8),
    },
    connectionsTabBtn: {
        borderRadius: ox(999),
        paddingHorizontal: ox(10),
        paddingVertical: ox(6),
        ...glassSurface,
    },
    connectionsTabBtnActive: {
        backgroundColor: PASSPORT_PALETTE.wavePrimary,
        borderWidth: 1,
        borderColor: 'rgba(159, 212, 203, 0.35)',
    },
    connectionsTabText: {
        color: '#D1D5DB',
        fontSize: ox(12),
        fontWeight: '700',
    },
    connectionsTabTextActive: {
        color: '#FFFFFF',
        fontWeight: '700',
    },
    connectionsSearchWrap: {
        marginHorizontal: ox(16),
        marginBottom: ox(8),
        borderRadius: ox(999),
        paddingHorizontal: ox(12),
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
        ...glassSearch,
    },
    connectionsSearchInput: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: ox(14),
        paddingVertical: ox(8),
    },
    connectionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: ox(10),
        paddingHorizontal: ox(10),
        paddingVertical: ox(8),
        marginBottom: ox(8),
        justifyContent: 'space-between',
        gap: ox(10),
        ...glassSurface,
    },
    connectionLeftTap: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    connectionTextWrap: {
        marginLeft: 10,
        flex: 1,
    },
    connectionNameText: {
        color: '#FFFFFF',
        fontSize: ox(14),
        fontWeight: '700',
    },
    connectionHandleText: {
        color: '#9CA3AF',
        fontSize: ox(12),
        marginTop: ox(2),
    },
    connectionMetaBadge: {
        marginTop: ox(5),
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(5),
        borderRadius: ox(999),
        paddingHorizontal: ox(8),
        paddingVertical: ox(3),
        ...glassSurface,
    },
    connectionMetaBadgeText: {
        color: '#CBD5E1',
        fontSize: ox(10),
        fontWeight: '700',
    },
    connectionFollowBtn: {
        borderRadius: ox(999),
        backgroundColor: PASSPORT_PALETTE.wavePrimary,
        paddingHorizontal: ox(12),
        paddingVertical: ox(7),
        minWidth: ox(84),
        alignItems: 'center',
    },
    connectionFollowingBtn: {
        backgroundColor: 'rgba(24, 24, 28, 0.85)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.12)',
    },
    connectionRequestedBtn: {
        backgroundColor: 'rgba(71, 85, 105, 0.55)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.1)',
    },
    connectionFollowBtnText: {
        color: '#FFFFFF',
        fontSize: ox(12),
        fontWeight: '700',
    },
    loadMoreBtn: {
        marginTop: ox(6),
        borderRadius: ox(10),
        alignItems: 'center',
        paddingVertical: ox(10),
        ...glassSurface,
    },
    loadMoreBtnText: {
        color: '#E5E7EB',
        fontSize: ox(13),
        fontWeight: '700',
    },
    placeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: 16,
        paddingRight: 16,
        gap: 12,
    },
    placeThumb: {
        width: 56,
        height: 56,
        borderRadius: 8,
        backgroundColor: '#262626',
        alignItems: 'center',
        justifyContent: 'center',
    },
    placeRowCopy: {
        flex: 1,
        justifyContent: 'center',
        minHeight: 72,
        paddingVertical: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#262626',
    },
    placeRowTitle: {
        fontSize: 15,
        fontWeight: '600',
        color: '#FFFFFF',
    },
    placeRowSubtitle: {
        marginTop: 2,
        fontSize: 13,
        fontWeight: '400',
        color: '#A8A8A8',
    },
    emptyText: {
        fontSize: 14,
        color: '#A8A8A8',
        paddingHorizontal: 16,
        paddingVertical: 28,
    },
});









