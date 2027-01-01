/* @refresh reset */
// @ts-nocheck
// @ts-ignore
/* eslint-disable */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable react-refresh/only-export-components */
// @refresh reset — FeedScreen is large; full remount on edit avoids hook-order HMR glitches.
import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useSyncExternalStore } from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Image,
    ActivityIndicator,
    AppState,
    ScrollView,
    Modal,
    TextInput,
    Linking,
    Pressable,
    Platform,
    useWindowDimensions,
    Animated,
    DeviceEventEmitter,
    InteractionManager,
    Share,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import Svg, { Defs, LinearGradient as SvgGradient, Rect, Stop } from 'react-native-svg';
import Reanimated, {
    cancelAnimation,
    Easing,
    interpolate,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withDelay,
    withRepeat,
    withSequence,
    withTiming,
} from 'react-native-reanimated';
import FeedAmbientCanvas from '../components/FeedAmbientCanvas.native';
import {
    UCL_CANVAS_NAVY,
    UCL_SHEET_GRADIENT,
    UCL_SHEET_GRADIENT_LOCATIONS,
    UCL_TEXT_ACTIVE,
    UCL_TEXT_PLACEHOLDER,
    UCL_TEXT_PRIMARY,
    UCL_TEXT_SECONDARY,
} from '../theme/gazetteerAmbientNative';
import type { HeaderFeedScope } from '../utils/headerGlassPalette';
import { useAuth } from '../context/Auth';
import HeaderPassportButton from '../components/HeaderPassportButton.native';
import { getApiBaseUrl } from '../api/apiBaseUrl';
import { describeFetchError } from '../api/httpClient';
import { PLACE_SEARCH_DEBOUNCE_MS, PLACE_SEARCH_MIN_CHARS, searchLocations } from '../api/locations';
import {
    fetchPostsPage,
    toggleFollowForPost,
    toggleLike,
    incrementViews,
    markPostsSeen,
    reclipPost,
    unreclipPost,
    deletePost,
    setReclipState,
    addComment,
    incrementShares,
    toggleCommentLike,
    toggleReplyLike,
    addReply,
    deleteCommentById,
    setCommentModerationState,
    decorateForUser,
    unifyLoadedFeedFollow,
    getLocalPostById,
    upsertLocalPost,
    mergeEngagementStats,
    postMatchesLocationTab,
    postCreatedAtMs,
    clearLocalFeedPostsStorage,
} from '../api/posts';
import { isMockMode } from '../api/apiMode';
import { resolvePublicMediaUrl } from '../api/apiBaseUrl';
import { getUnreadTotal } from '../api/messages';
import { markStoryAsViewedLocal, markStoryViewed } from '../api/stories';
import { getStoryViewedVersion, subscribeStoryViewed } from '../utils/storyViewedStore';
import {
    connectSocket,
    joinLocationFeed,
    leaveLocationFeed,
    locationFeedRoomKey,
} from '../services/socketio';
import { blockUser } from '../api/messages';
import { isUserBlocked } from '../api/messages';
import { timeAgo } from '../utils/timeAgo';
import { enqueue, drain } from '../utils/mutationQueue';
import type { Post } from '../types';
import { safePositiveLayoutNumber } from '../utils/safeLayoutNative';
import { isAbortLikeError } from '../utils/abortSafe';
import { FEED_UI } from '../constants/feedUiTokens';
import FeedPostMedia, {
    type FeedPostMediaHandle,
    resolveFeedVideoPosterUri,
} from '../components/FeedPostMedia.native';
import FeedDoubleTapLikeBurst, {
    FEED_LIKE_LOCATION_BURST_MS,
} from '../components/FeedDoubleTapLikeBurst.native';
import {
    type ImageFullscreenOrigin,
} from '../components/ImageFullscreenModal.native';
import { isTextOnlyPost, isVideoPost } from '../utils/effectiveTextPostStyleNative';
import { postHasVideoMedia, currentFeedSlideIsVideo } from '../utils/postMedia';
import {
    feedMediaHeight,
    intrinsicRatio,
    orientationOf,
    RATIO_FALLBACK,
    resolveIntrinsicSize,
} from '../utils/mediaAspectRatio';
import {
    buildFeedListRowPrefixLayout,
    estimateFeedListRowHeight,
    feedListRowKey,
    feedListRowLength,
    feedListRowOffset,
    feedListRowOuterHeight,
    recoverFeedVideoLandingId,
    shouldSilenceFeedVideoForViewport,
    type FeedListRowPrefixLayout,
} from '../utils/feedListRowLayout';
import {
    mediaItemsEqual,
    stickersEqual,
    stringArraysEqual,
    textStylesEqual,
} from '../utils/feedPostCompareNative';
import NetInfo from '@react-native-community/netinfo';
import {
    getFeedAutoplayPref,
    resolveFeedAutoplayAllowed,
    subscribeFeedAutoplayPref,
    type FeedAutoplayPref,
} from '../utils/feedAutoplayPrefNative';
import { setActiveFeedVideoPostId, forceActiveFeedVideoPostId, getActiveFeedVideoPostId, notifyActiveFeedVideoListeners, setFeedAudioFocusPostId, setFeedPreloadPostIds, setWarmFeedVideoPostId, subscribeActiveFeedVideo, subscribeFeedAudioFocusPostId } from '../utils/feedActiveVideoNative';
import { feedCardMediaTapSuppressed } from '../utils/feedCardMediaTapGuardNative';
import { setFeedVideoPrefetchCatalog } from '../utils/feedVideoBytePrefetchNative';
import { setFeedScrollBusy } from '../utils/feedScrollBusyNative';
import { peekFeedVideoHandoff, peekScenesReturnHandoff } from '../utils/feedScenesHandoffNative';
import { setScenesLaunchPayload } from '../utils/scenesLaunchNative';
import { subscribeScenesPostUpdates } from '../utils/scenesPostSyncNative';
import {
    isScenesViewerActive,
    setScenesViewerActive,
    subscribeScenesViewerActive,
} from '../utils/scenesViewerActiveNative';
import {
    getGlobalVideoMutedNative,
    subscribeGlobalVideoMuted,
} from '../utils/globalVideoMuteNative';
import { FlatList, RefreshControl } from 'react-native-gesture-handler';

import PromotedBadge from '../components/PromotedBadge.native';
import FeedPageLayout, {
    FEED_CARD_BODY,
    FEED_CARD_CAPTION_PADDING,
    FEED_CARD_ENGAGEMENT_BAR_DIMMED,
    FEED_CARD_HEADER_OVERLAY,
    FEED_CARD_MEDIA_WRAP,
    FEED_CARD_UPLOAD_OVERLAY,
    FEED_CARD_UPLOAD_SUBTITLE,
    FEED_CARD_UPLOAD_TITLE,
    FEED_HEADER_CENTER,
    FEED_HEADER_DROPDOWN_MENU,
    FEED_HEADER_DROPDOWN_MENU_ITEM,
    FEED_HEADER_DROPDOWN_SEARCH_HINT,
    FEED_HEADER_DROPDOWN_SEARCH_INPUT,
    FEED_HEADER_DROPDOWN_SEARCH_WRAP,
    FEED_HEADER_DROPDOWN_SUGGESTION_ITEM,
    FEED_HEADER_DROPDOWN_SUGGESTIONS_WRAP,
    FEED_HEADER_LOCATION_PILL,
    FEED_HEADER_LOCATION_TITLE,
    FEED_HEADER_PASSPORT_AVATAR,
    FEED_HEADER_PICKER_ROW,
    FEED_HEADER_RIGHT_ACTIONS,
    FEED_HEADER_SIDE_ACTION,
    FEED_HEADER_SIDE_LABEL,
FEED_PAGE_BG,
      FEED_POST_CARD_STYLE,
      FEED_CARD_FLOAT_WRAP,
      FEED_PINNED_CHROME_CONTENT_HEIGHT,
      FEED_TAB_BAR_CLEARANCE,
    FEED_EMPTY_BADGE,
    FEED_EMPTY_CARD,
    FEED_EMPTY_CREATE_GRADIENT,
    FEED_EMPTY_FOLLOWING_SUBTITLE,
    FEED_EMPTY_FOLLOWING_TITLE,
    FEED_EMPTY_GRADIENT_BTN,
    FEED_EMPTY_GRADIENT_BTN_TEXT,
    FEED_EMPTY_NOTIFY_GRADIENT,
    FEED_EMPTY_SUBTITLE,
    FEED_EMPTY_TITLE,
} from '../components/FeedPageLayout.native';
import FeedPostProfileQuickMenu, {
    type ProfileQuickMenuAnchor,
} from '../components/FeedPostProfileQuickMenu.native';
import { feedHeaderStampReadout } from '../utils/coordinateStamp';
import { isDevMockFeedVideoPost } from '../api/posts';
import { glassPanel, glassSurface } from '../theme/gazetteerAmbientNative';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { navigateMainTab } from '../navigation/mainTabs';
import { Dimensions } from 'react-native';
import UploadProgressToast from '../components/UploadProgressToast.native';
import { subscribeUploadOverlay } from '../utils/uploadOverlayNative';
import FeedEngagementRow from '../components/FeedEngagementRow';
import FeedPostHeader from '../components/FeedPostHeader.native';
import FeedCaptionText from '../components/FeedCaptionText.native';
import FeedLearnMoreSticker from '../components/FeedLearnMoreSticker.native';
import InAppLinkBrowserSheet from '../components/InAppLinkBrowserSheet.native';
import FeedPostTagRow from '../components/FeedPostTagRow.native';
import { extractFirstHttpUrl, normalizeHttpUrl } from '../utils/linkPreview';
import FeedMediaCarouselThumbs from '../components/FeedMediaCarouselThumbs.native';
import FeedNewsTicker from '../components/FeedNewsTicker.native';
import FeedPagingPin from '../components/FeedPagingPin.native';
import FeedPostNewsTicker from '../components/FeedPostNewsTicker.native';
import { fullscreenSlideIndexForCarousel } from '../utils/feedImageFullscreen';
import {
    setImageFullscreenLaunch,
    updateImageFullscreenPost,
    type ImageFullscreenHandlers,
} from '../utils/imageFullscreenLaunchNative';
import FeedLikesSheet from '../components/FeedLikesSheet.native';
import FeedTaggedMediaBadge from '../components/FeedTaggedMediaBadge.native';
import TaggedUsersBottomSheet from '../components/TaggedUsersBottomSheet.native';
import { applyEditedPostFields, getPostDisplayCaption, getReclipDisplay } from '../utils/feedPostMeta';
import FeedOverlayHost from '../components/FeedOverlayHost.native';
import ShareToStoriesModal from '../components/ShareToStoriesModal.native';
import GazetteerAlertSheet from '../components/GazetteerAlertSheet.native';
import ReclipConfirmSheet from '../components/ReclipConfirmSheet.native';
import DeletePostConfirmSheet from '../components/DeletePostConfirmSheet.native';
import BoostSelectionModal from '../components/BoostSelectionModal.native';
import { subscribeStoriesRefresh } from '../utils/storiesRefreshNative';
import { getAllActiveBoostLabels } from '../api/boost';
import { checkLocationAlert, toggleLocationAlert } from '../api/locationAlerts';
import { BOOST_STATUS_REFRESH_EVENT } from '../navigation/linking';
import { withActiveBoost } from '../utils/boostFeedTracking';
import { handlePostPress, useBoostedPostViewability } from '../components/FeedList';
import AsyncStorage from '@react-native-async-storage/async-storage';
import InterestsFeedCard from '../components/InterestsFeedCard.native';
import SuggestedFollowerFeedCard from '../components/SuggestedFollowerFeedCard.native';
import Stories24FeedRail, { type Stories24FeedRailHandle } from '../components/Stories24FeedRail.native';
import AddToStorySheet from '../components/AddToStorySheet.native';
import RecentShortsPromoCard from '../components/RecentShortsPromoCard.native';
import { getInboxUnreadPollMs, getStoriesRailPollMs } from '../utils/backgroundPollMs';
import {
    buildStories24RailItems,
    consumeStories24FeedScrollRestore,
    orderStories24RailItems,
    reviveStoryRingsForRailItems,
    consumeStories24RailReturn,
    persistStories24RailOpenHandle,
    buildStories24StoryNavParams,
    isStories24AddYoursHandle,
    normalizeStories24Handle,
    resolveStories24OpenTarget,
    snapshotStories24FeedScroll,
    takeStories24RailReturnSync,
    STORIES24_RAIL_RETURN_KEY,
    type Stories24RailItem,
    type Stories24RailReturnPayload,
} from '../utils/stories24Rail';
import { INTERESTS_ONBOARDING_DISMISSED_KEY, MAX_INTEREST_SELECTIONS } from '../constants/interestOptions';
import {
    SUGGESTED_FOLLOWER_DISMISSED_KEY,
    SUGGESTED_FOLLOWER_HIDDEN_HANDLES_KEY,
    buildSuggestedFollowerFromPosts,
    type SuggestedFollowerSuggestion,
} from '../utils/suggestedFollowerFeed';
import PostOverflowMenuModal from '../components/PostOverflowMenuModal';
import EditPostModal from '../components/EditPostModal.native';
import SavePostModal from '../components/SavePostModal.native';
import QRCodeModal from '../components/QRCodeModal.native';
import CreateGroupModal from '../components/CreateGroupModal.native';
import PickGroupToInviteFeedUserModal from '../components/PickGroupToInviteFeedUserModal.native';
import { updatePost as apiUpdatePost, updateAuthProfile } from '../api/client';
import {
    getCollectionsForPost,
    savePostToDefaultCollection,
    unsavePost,
} from '../api/collections';
import {
    getArchivedFeedPostIdsMobile,
    markFeedPostArchivedMobile,
    setPostNotificationsPrefMobile,
    hasPostNotificationsPrefMobile,
} from '../utils/feedEngagementPrefsMobile';
import {
    fetchInitialVisibleFeed,
    fetchVisibleFeedPage,
} from '../utils/nativeFeedLoader';
import {
    filterPostsByContentPrefs,
    hideFeedPostMobile,
    loadFeedContentPrefsMobile,
    markNotInterestedFeedPostMobile,
    muteFeedAuthorMobile,
    blockFeedAuthorMobile,
    type FeedContentPrefs,
} from '../utils/feedContentPrefsMobile';
import {
    dismissPendingFeedUpload,
    peekLastCompletedFeedPost,
    subscribePendingFeedUploadComplete,
    subscribePendingFeedUploads,
} from '../utils/pendingFeedUploadNative';
import { feedHeaderLabelFromSuggestion } from '../utils/placeFeedLevels';
import type { LocationSuggestion } from '../api/locations';
import {
    getPlaceFeedPickerOptions,
    resolvePlaceFeedSelection,
    type PlaceFeedSelection,
} from '../utils/pickPlaceFeedScope';
import { clearPendingLocationFeed, readPendingLocationFeed } from '../utils/pendingLocationNative';
import {
    filterPostsForLocationFeed,
    findLocationFeedLeaks,
    isLocationScopedFeedTab,
} from '../utils/locationFeedGuard';
import type { FeedScope } from '../utils/placeFeedLevels';
import FeedTextOnlyFeedLayout from '../components/FeedTextOnlyFeedLayout.native';
import {
    closeFeedCommentsOverlay,
    closeFeedShareOverlay,
    getFeedOverlayBlocksPlayback,
    getFeedOverlaySnapshot,
    openFeedCommentsOverlay,
    openFeedDmThread,
    openFeedLocationPicker,
    openFeedShareOverlay,
} from '../utils/feedOverlayStoreNative';
import {
    beginCarouselVisit,
    finalizeCarouselImpression,
    peekCarouselResume,
    readCarouselResume,
    rememberCarouselSlide,
    setOnScreenFeedPostIds,
    setVisibleFeedPostIds,
    subscribeFeedPostOnScreen,
    subscribeFeedPostVisible,
} from '../utils/carouselResumeNative';
import { useMutualFollow } from '../hooks/useMutualFollow';
import { onFollowStatusChanged } from '../hooks/useFollowState';
import { hasPendingFollowRequest, isProfilePrivate } from '../api/privacy';

function confirmPrivateAccountFollow() {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (ok) => {
            if (settled) return;
            settled = true;
            resolve(ok);
        };
        gazetteerAlert(
            'This Account is Private',
            "To view this user's profile you must be following them.",
            [
                { text: 'Cancel', style: 'cancel', onPress: () => finish(false) },
                { text: 'Follow', onPress: () => finish(true) },
            ],
            { onDismiss: () => finish(false) },
        );
    });
}

async function shouldSendFollow(handle, viewerHandle, isFollowing, alreadyRequested) {
    if (isFollowing) return true;
    if (alreadyRequested) return false;
    if (viewerHandle && handle && hasPendingFollowRequest(viewerHandle, handle)) return false;
    if (!handle || !isProfilePrivate(handle)) return true;
    return confirmPrivateAccountFollow();
}
import SuggestedPlacesFeedSection from '../components/SuggestedPlacesFeedSection.native';
import LocalBusinessSuggestionCard from '../components/LocalBusinessSuggestionCard.native';
import FeedAdCard from '../components/FeedAdCard.native';
import FeedPostSkeleton from '../components/FeedPostSkeleton.native';
import FeedLocationScanningLoader from '../components/FeedLocationScanningLoader.native';
import { getActiveAds, trackAdImpression, trackAdClick } from '../api/ads';
import type { Ad } from '../types';
import { buildFlatWithSuggested, type FeedStreamRow } from '../utils/feedStreamInjection';
import {
    blendPaidFeedRows,
    fetchPaidDelivery,
    paidSlotPostsFromDelivery,
    placeSponsoredStory,
    recordPaidReach,
} from '../utils/paidFeedSlots';
import {
    hideBusinessSuggestion,
    likeBusinessSuggestion,
    loadBusinessLastShown,
    loadBusinessStripEligible,
    loadHiddenBusinesses,
    loadLikedBusinesses,
    markBusinessStripInserted,
    markBusinessSuggestionShown,
    unhideBusinessSuggestion,
} from '../utils/feedBusinessPrefsNative';
import { loadSuggestedPlacesPrefs } from '../utils/suggestedPlacesPrefsNative';
import {
    findPlaceMatchedPosts,
    isPlaceDisliked,
    setNativeDislikedPlaces,
    suggestedPlacesBundleKey,
    type PlaceMatchedPost,
} from '../utils/suggestedPlaces';
import {
    getVisitedFeedPlaces,
    subscribeVisitedFeedPlaces,
} from '../utils/visitedFeedPlaces';
import {
    hydrateVisitedFeedPlacesNative,
    recordVisitedFeedPlaceNative,
} from '../utils/visitedFeedPlacesNative';
import { fetchSuggestedPostsByPlaces, transformLaravelPost } from '../api/posts';
import { isLaravelApiEnabled } from '../config/runtimeEnv';
import { getAuthToken } from '../utils/authTokenBridge';
import { ox } from '../constants/nativeOpticalScale';


/**
 * Content clearance for the floating glass tab bar. The bar is absolutely positioned and
 * no longer participates in layout, so the feed body reserves this band itself to keep the
 * final card (and its action row) tappable above the bar.
 */
const TAB_BAR_CLEARANCE = FEED_TAB_BAR_CLEARANCE;

/** Place-scan radar always plays at least this long, even when the API returns instantly. */
const PLACE_SCAN_MIN_MS = 3000;

/** Recent shorts promo after the 8th post, then every 10 posts. The rail stays at the top. */
const VIEW_STORIES_FIRST_AFTER_POSTS = 8;
const VIEW_STORIES_REPEAT_EVERY = 10;

type Tab = string;

function PillTabs({
    active,
    onChange,
    customLocation = null,
    customLocationLabel = null,
    customLocationPlaceId = null,
    customFilterType = null,
    userLocal = 'Finglas',
    userRegional = 'Dublin',
    userNational = 'Ireland',
    hasNotifications = false,
    onOpenStories24,
    onOpenPassport,
    onOpenDiscover,
    onSearchLocation,
    onHeaderPlacePick,
    onClearCustom,
    feedScope = null,
    refreshing = false,
}: {
    active: Tab;
    onChange: (t: Tab) => void;
    customLocation?: string | null;
    customLocationLabel?: string | null;
    customLocationPlaceId?: string | null;
    customFilterType?: 'location' | 'venue' | 'landmark' | null;
    userLocal?: string;
    userRegional?: string;
    userNational?: string;
    hasNotifications?: boolean;
    onOpenStories24?: () => void;
    onOpenPassport: () => void;
    onOpenDiscover: () => void;
    onSearchLocation?: (
        location: string,
        filterType: 'location' | 'venue' | 'landmark',
        meta?: { label?: string; placeId?: string | null; scope?: string }
    ) => void;
    onHeaderPlacePick?: (
        suggestion: LocationSuggestion,
        filterType: 'location' | 'venue' | 'landmark'
    ) => void;
    onClearCustom?: () => void;
    /** Feed the screen is actually showing. Personal and business accounts use the same list. */
    feedScope?: 'following' | 'local' | 'regional' | 'national' | null;
    /** True while pull-to-refresh or Home re-tap refresh is active. */
    refreshing?: boolean;
}) {
    const onHeaderPlacePickRef = useRef(onHeaderPlacePick);
    const onSearchLocationRef = useRef(onSearchLocation);
    onHeaderPlacePickRef.current = onHeaderPlacePick;
    onSearchLocationRef.current = onSearchLocation;

    type HeaderSuggestion = {
        name: string;
        type: 'location' | 'venue' | 'landmark';
        country?: string;
        filter?: string;
        label?: string;
        placeId?: string | null;
        scope?: string;
        source?: LocationSuggestion;
    };

    const headerSuggestionToLocation = (
        s: HeaderSuggestion,
        fallbackName: string
    ): LocationSuggestion => {
        if (s.source) return s.source;
        const name = s.name || fallbackName;
        const country = s.country || name;
        return {
            name,
            type: s.type === 'venue' ? 'venue' : s.type === 'landmark' ? 'landmark' : 'location',
            country,
            national: country,
            local: name,
            regional: name,
        };
    };

    const commitHeaderPlace = (
        suggestion: LocationSuggestion,
        filterType: 'location' | 'venue' | 'landmark'
    ) => {
        const pickHandler = onHeaderPlacePickRef.current;
        if (typeof pickHandler === 'function') {
            pickHandler(suggestion, filterType);
            return;
        }
        onSearchLocationRef.current?.(suggestion.name, filterType, {
            label: suggestion.name,
            placeId: suggestion.place_id ?? null,
        });
    };
    const [menuOpen, setMenuOpen] = useState(false);
    const [showFeedSwitchCue, setShowFeedSwitchCue] = useState(false);
    const [pillRippleSize, setPillRippleSize] = useState({ w: 0, h: 0 });
    const feedSwitchBadgeAnim = useRef(new Animated.Value(0)).current;
    const pillPulse = useSharedValue(1);
    const pillRipple = useSharedValue(0);
    const reducedMotionEnabled = useReducedMotion();

    const locationKey = `${active}|${customFilterType ?? ''}|${customLocationPlaceId ?? ''}|${
        customLocationLabel ?? customLocation ?? ''
    }`;
    const prevLocationKeyRef = useRef(locationKey);

    // One-shot scale pulse + soft glow/ripple each time the active location changes.
    useEffect(() => {
        if (prevLocationKeyRef.current === locationKey) return;
        prevLocationKeyRef.current = locationKey;
        if (reducedMotionEnabled) return;
        pillPulse.value = 1;
        pillPulse.value = withSequence(
            withTiming(1.08, { duration: 140, easing: Easing.out(Easing.ease) }),
            withTiming(1, { duration: 160, easing: Easing.out(Easing.ease) })
        );
        pillRipple.value = 0;
        pillRipple.value = withTiming(1, { duration: 320, easing: Easing.out(Easing.ease) });
    }, [locationKey, reducedMotionEnabled, pillPulse, pillRipple]);
    const pillPulseStyle = useAnimatedStyle(() => ({
        transform: [{ scale: pillPulse.value }],
    }));
    const pillRippleStyle = useAnimatedStyle(() => ({
        opacity: interpolate(pillRipple.value, [0, 0.2, 1], [0, 0.55, 0]),
        transform: [{ scale: interpolate(pillRipple.value, [0, 1], [1, 1.35]) }],
    }));

    // Real 2026 Threads header refresh: dim text to dark gray, then progressively
    // wipe solid white ink left → right strictly through the letterforms via a
    // GPU-only opposing translateX clip (0 layout passes, 90Hz locked).
    const [stampTrackWidth, setStampTrackWidth] = useState(0);
    const [showInkWipe, setShowInkWipe] = useState(false);
    const inkFillProgress = useSharedValue(1);
    const stampTrackWidthSV = useSharedValue(0);
    const pillWasRefreshingRef = useRef(false);
    const pillInkCleanupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const clearPillInkCleanupTimer = useCallback(() => {
        if (pillInkCleanupTimerRef.current) {
            clearTimeout(pillInkCleanupTimerRef.current);
            pillInkCleanupTimerRef.current = null;
        }
    }, []);

    useEffect(() => {
        clearPillInkCleanupTimer();
        if (refreshing) {
            pillWasRefreshingRef.current = true;
            setShowInkWipe(true);
            cancelAnimation(inkFillProgress);
            if (!reducedMotionEnabled) {
                inkFillProgress.value = 0;
                // Steady, unhurried 2.2s left → right ink fill with constant speed across IRELAND.
                inkFillProgress.value = withRepeat(
                    withSequence(
                        withTiming(1, { duration: 2200, easing: Easing.linear }),
                        withDelay(220, withTiming(0, { duration: 0 })),
                    ),
                    -1,
                    false,
                );
            } else {
                inkFillProgress.value = 1;
            }
        } else if (pillWasRefreshingRef.current) {
            pillWasRefreshingRef.current = false;
            cancelAnimation(inkFillProgress);
            // Finish any remaining tail smoothly to 100% solid white.
            inkFillProgress.value = withTiming(1, {
                duration: 320,
                easing: Easing.out(Easing.cubic),
            });
            pillInkCleanupTimerRef.current = setTimeout(() => {
                pillInkCleanupTimerRef.current = null;
                setShowInkWipe(false);
            }, 340);
        }
    }, [clearPillInkCleanupTimer, inkFillProgress, reducedMotionEnabled, refreshing]);

    useEffect(() => {
        return () => {
            clearPillInkCleanupTimer();
            cancelAnimation(inkFillProgress);
        };
    }, [clearPillInkCleanupTimer, inkFillProgress]);

    const inkClipOuterStyle = useAnimatedStyle(() => {
        const w = stampTrackWidthSV.value;
        return {
            transform: [{ translateX: -w * (1 - inkFillProgress.value) }],
        };
    });

    const inkClipInnerStyle = useAnimatedStyle(() => {
        const w = stampTrackWidthSV.value;
        return {
            transform: [{ translateX: w * (1 - inkFillProgress.value) }],
        };
    });
    const [showGazetteerTitle, setShowGazetteerTitle] = useState(true);
    const sheetInsets = useSafeAreaInsets();
    const [locationQuery, setLocationQuery] = useState('');
    const [locationSuggestions, setLocationSuggestions] = useState<HeaderSuggestion[]>([]);
    const [usingFallbackSuggestions, setUsingFallbackSuggestions] = useState(false);
    const [loadingSuggestions, setLoadingSuggestions] = useState(false);
    const [searchHintIndex, setSearchHintIndex] = useState(0);
    const [searchInputFocused, setSearchInputFocused] = useState(false);
    const searchHints = useMemo(() => ['Search any city', 'Search any country', 'Search any region'], []);

    const fallbackPlaces = useMemo(
        () => [
            'Brazil', 'France', 'Germany', 'Italy', 'Spain', 'Portugal', 'Ireland', 'United Kingdom', 'USA',
            'Canada', 'Australia', 'India', 'Japan', 'South Korea', 'Mexico', 'Netherlands',
            'Paris', 'London', 'Dublin', 'Berlin', 'Madrid', 'Rome', 'Lisbon', 'Amsterdam', 'Tokyo',
            'Sao Paulo', 'Rio de Janeiro', 'New York', 'Los Angeles', 'Toronto', 'Sydney',
        ],
        []
    );
    const fallbackVenues = useMemo(
        () => ['Wembley Stadium', '3Arena', 'Phoenix Park Cafe', 'Madison Square Garden', 'O2 Arena', 'Louvre Cafe', 'Croke Park', 'Aviva Stadium'],
        []
    );
    const fallbackLandmarks = useMemo(
        () => ['Eiffel Tower', 'Colosseum', 'Big Ben', 'Statue of Liberty', 'Christ the Redeemer'],
        []
    );
    const activeLabel = customLocationLabel || customLocation || active;
    const headerLabel = showGazetteerTitle ? 'Gazetteer' : activeLabel;
    const activeFeedKey =
        feedScope === 'following'
            ? 'following'
            : feedScope === 'local'
                ? 'nearby'
                : feedScope === 'regional'
                    ? 'regional'
                    : feedScope === 'national'
                        ? 'national'
                        : customLocation
                            ? null
                            : active === 'Following'
                                ? 'following'
                                : active === userLocal
                                    ? 'nearby'
                                    : active === userRegional
                                        ? 'regional'
                                        : active === userNational
                                            ? 'national'
                                            : null;

    const menuItems = [
        {
            key: 'following',
            label: 'Following',
            icon: 'person-add-outline',
            onPress: () => onChange('Following'),
        },
        {
            key: 'nearby',
            label: 'Nearby',
            icon: 'navigate-outline',
            onPress: () => onChange(userLocal),
        },
        {
            key: 'regional',
            label: userRegional,
            icon: 'location-outline',
            onPress: () => onChange(userRegional),
        },
        {
            key: 'national',
            label: userNational,
            icon: 'earth-outline',
            onPress: () => onChange(userNational),
        },
        {
            key: 'discover',
            label: 'Discover',
            icon: 'compass-outline',
            onPress: onOpenDiscover,
        },
    ];

    useEffect(() => {
        const timeout = setTimeout(() => setShowGazetteerTitle(false), 2000);
        return () => clearTimeout(timeout);
    }, []);

    useEffect(() => {
        const appears = setTimeout(() => {
            setShowFeedSwitchCue(true);
            Animated.spring(feedSwitchBadgeAnim, {
                toValue: 1,
                friction: 6,
                tension: 120,
                useNativeDriver: true,
            }).start();
        }, 700);
        const bursts = setTimeout(() => {
            Animated.timing(feedSwitchBadgeAnim, {
                toValue: 0,
                duration: 220,
                useNativeDriver: true,
            }).start(({ finished }) => {
                if (finished) setShowFeedSwitchCue(false);
            });
        }, 3900);
        return () => {
            clearTimeout(appears);
            clearTimeout(bursts);
        };
    }, [feedSwitchBadgeAnim]);

    useEffect(() => {
        if (!menuOpen) return;
        setLocationQuery('');
        setLocationSuggestions([]);
        setUsingFallbackSuggestions(false);
    }, [menuOpen]);

    useEffect(() => {
        if (!menuOpen) return;
        if (searchInputFocused || locationQuery.trim().length > 0) return;
        const timer = setInterval(() => {
            setSearchHintIndex((prev) => (prev + 1) % searchHints.length);
        }, 2000);
        return () => clearInterval(timer);
    }, [menuOpen, searchInputFocused, locationQuery, searchHints.length]);

    useEffect(() => {
        if (!menuOpen) {
            setLocationSuggestions([]);
            setUsingFallbackSuggestions(false);
            setLoadingSuggestions(false);
            return;
        }
        const raw = locationQuery.trim();
        const parsedVenue = raw.match(/^venue\b\s*:?\s*(.*)$/i);
        const parsedLandmark = raw.match(/^landmark\b\s*:?\s*(.*)$/i);
        const venueIntent = /^venue\b/i.test(raw) || /\b(cafe|coffee|bar|pub|restaurant|hotel|stadium|arena|mall|club|gym)\b/i.test(raw);
        const landmarkIntent = /^landmark\b/i.test(raw) || /\b(landmark|tower|bridge|monument|statue|temple|cathedral|museum|palace)\b/i.test(raw);
        const preferredType: 'location' | 'venue' | 'landmark' = venueIntent ? 'venue' : landmarkIntent ? 'landmark' : 'location';
        const q = (parsedVenue?.[1] || parsedLandmark?.[1] || raw).trim();
        if (q.length < PLACE_SEARCH_MIN_CHARS) {
            if (parsedVenue || parsedLandmark || preferredType === 'venue' || preferredType === 'landmark') {
                const seedSource = preferredType === 'venue' ? fallbackVenues : fallbackLandmarks;
                const seeded = seedSource.slice(0, 6).map((name) => ({
                    name,
                    type: preferredType,
                }));
                setUsingFallbackSuggestions(true);
                setLocationSuggestions(seeded);
                setLoadingSuggestions(false);
                return;
            }
            setLocationSuggestions([]);
            setUsingFallbackSuggestions(false);
            setLoadingSuggestions(false);
            return;
        }
        let cancelled = false;
        const ctrl = new AbortController();
        const timer = setTimeout(async () => {
            try {
                setLoadingSuggestions(true);
                const modeForApi = parsedVenue ? 'venue' : parsedLandmark ? 'landmark' : 'all';
                const res = await searchLocations(q, 6, modeForApi, ctrl.signal);
                if (cancelled || ctrl.signal.aborted) return;
                const allApiSuggestions = Array.isArray(res) ? res : [];
                const mappedApi: HeaderSuggestion[] = allApiSuggestions.flatMap((raw) => {
                    if (!raw || typeof raw !== 'object') return [];
                    const s = raw as LocationSuggestion;
                    const name = String(s.name || s.display_name || '').trim();
                    if (!name) return [];
                    try {
                        const normalized: LocationSuggestion = {
                            ...s,
                            name,
                            country: s.country != null ? String(s.country) : undefined,
                            type: s.type || 'location',
                        };
                        const sel = resolvePlaceFeedSelection(normalized);
                        const t = String(normalized.type || '').toLowerCase();
                        const kind: 'location' | 'venue' | 'landmark' = t.includes('venue')
                            ? 'venue'
                            : t.includes('landmark')
                                ? 'landmark'
                                : 'location';
                        return [{
                            name,
                            country: normalized.country,
                            type: kind,
                            filter: sel.filter,
                            label: sel.label,
                            placeId: sel.placeId,
                            scope: sel.scope,
                            source: normalized,
                        }];
                    } catch {
                        return [];
                    }
                });
                const fallbackCombined: HeaderSuggestion[] = [
                    ...fallbackPlaces.map((name) => ({ name, type: 'location' as const })),
                    ...fallbackVenues.map((name) => ({ name, type: 'venue' as const })),
                    ...fallbackLandmarks.map((name) => ({ name, type: 'landmark' as const })),
                ];
                const filteredFallback = fallbackCombined.filter((x) => x.name.toLowerCase().includes(q.toLowerCase()));
                const merged = [...mappedApi, ...filteredFallback];
                const deduped = merged
                    .filter((item, idx) => merged.findIndex((x) => x.name.toLowerCase() === item.name.toLowerCase()) === idx);
                const ordered = [...deduped].sort((a, b) => {
                    const aBoost = a.type === preferredType ? 1 : 0;
                    const bBoost = b.type === preferredType ? 1 : 0;
                    return bBoost - aBoost;
                }).slice(0, 6);
                if (ordered.length > 0) {
                    setUsingFallbackSuggestions(false);
                    setLocationSuggestions(ordered);
                } else {
                    const fallback = [...fallbackPlaces, ...fallbackVenues, ...fallbackLandmarks]
                        .filter((name) => name.toLowerCase().includes(q.toLowerCase()))
                        .slice(0, 6)
                        .map((name) => ({
                            name,
                            type: fallbackVenues.includes(name) ? 'venue' as const : fallbackLandmarks.includes(name) ? 'landmark' as const : 'location' as const,
                        }));
                    setUsingFallbackSuggestions(fallback.length > 0);
                    setLocationSuggestions(fallback);
                }
            } catch (e) {
                if (cancelled || ctrl.signal.aborted || (e as Error)?.name === 'AbortError') return;
                const fallback = [...fallbackPlaces, ...fallbackVenues, ...fallbackLandmarks]
                    .filter((name) => name.toLowerCase().includes(q.toLowerCase()))
                    .slice(0, 6)
                    .map((name) => ({
                        name,
                        type: fallbackVenues.includes(name) ? 'venue' as const : fallbackLandmarks.includes(name) ? 'landmark' as const : 'location' as const,
                    }));
                setUsingFallbackSuggestions(fallback.length > 0);
                setLocationSuggestions(fallback);
            } finally {
                if (!cancelled && !ctrl.signal.aborted) setLoadingSuggestions(false);
            }
        }, PLACE_SEARCH_DEBOUNCE_MS);
        return () => {
            cancelled = true;
            clearTimeout(timer);
            ctrl.abort();
        };
    }, [menuOpen, locationQuery, fallbackPlaces, fallbackVenues, fallbackLandmarks]);

    const submitLocationSearch = () => {
        const raw = locationQuery.trim();
        if (!raw) return;
        let filterType: 'location' | 'venue' | 'landmark' = 'location';
        let next = raw;
        if (/^venue\s*:/i.test(raw)) {
            filterType = 'venue';
            next = raw.replace(/^venue\s*:/i, '').trim();
        } else if (/^landmark\s*:/i.test(raw)) {
            filterType = 'landmark';
            next = raw.replace(/^landmark\s*:/i, '').trim();
        } else if (/\b(cafe|coffee|bar|pub|restaurant|hotel|stadium|arena|mall|club|gym)\b/i.test(raw)) {
            filterType = 'venue';
        } else if (/\b(landmark|tower|bridge|monument|statue|temple|cathedral|museum|palace)\b/i.test(raw)) {
            filterType = 'landmark';
        }
        if (!next) return;
        setMenuOpen(false);
        setTimeout(() => {
            commitHeaderPlace(
                {
                    name: next,
                    type: filterType === 'venue' ? 'venue' : filterType === 'landmark' ? 'landmark' : 'location',
                    country: next,
                    national: next,
                    local: next,
                    regional: next,
                },
                filterType
            );
        }, 80);
    };

    return (
        <View style={styles.tabContainer}>
            <View style={FEED_HEADER_PICKER_ROW}>
                <TouchableOpacity
                    onPress={onOpenDiscover}
                    style={FEED_HEADER_SIDE_ACTION}
                    accessibilityLabel="Discover"
                >
                    <View style={styles.feedHeaderNotifWrap}>
                        <View style={styles.feedHeaderDiscoverGlyph}>
                            <Icon
                                name="compass-outline"
                                size={ox(20)}
                                color="#FFFFFF"
                            />
                        </View>
                        <Text style={FEED_HEADER_SIDE_LABEL}>Discover</Text>
                    </View>
                </TouchableOpacity>

                <View style={FEED_HEADER_CENTER}>
                    <View style={styles.feedSwitchPillWrap}>
                        {showFeedSwitchCue && !menuOpen ? (
                            <Animated.View
                                pointerEvents="none"
                                style={[
                                    styles.feedSwitchBadge,
                                    {
                                        opacity: feedSwitchBadgeAnim,
                                        transform: [
                                            {
                                                translateY: feedSwitchBadgeAnim.interpolate({
                                                    inputRange: [0, 1],
                                                    outputRange: [6, 0],
                                                }),
                                            },
                                            {
                                                scale: feedSwitchBadgeAnim.interpolate({
                                                    inputRange: [0, 1],
                                                    outputRange: [0.86, 1],
                                                }),
                                            },
                                        ],
                                    },
                                ]}
                            >
                                <LinearGradient
                                    colors={['#A78BFA', '#7C3AED', '#DB2777']}
                                    start={{ x: 0, y: 0.5 }}
                                    end={{ x: 1, y: 0.5 }}
                                    style={styles.feedSwitchBadgeEdge}
                                >
                                    <View style={styles.feedSwitchBadgeInner}>
                                        <Icon name="location" size={ox(11)} color="#FFFFFF" />
                                        <Text style={styles.feedSwitchBadgeText}>Switch feed</Text>
                                    </View>
                                </LinearGradient>
                                <View style={styles.feedSwitchBadgeCaret} />
                            </Animated.View>
                        ) : null}
                        <Reanimated.View
                            pointerEvents="none"
                            style={[styles.feedSwitchPillRipple, pillRippleStyle]}
                            onLayout={(e) => {
                                const { width, height } = e.nativeEvent.layout;
                                if (width > 0 && height > 0) {
                                    setPillRippleSize({ w: width, h: height });
                                }
                            }}
                        >
                            {/* Transparent center; only the stroke uses brand border colours. */}
                            {pillRippleSize.w > 0 && pillRippleSize.h > 0 ? (
                                <Svg width={pillRippleSize.w} height={pillRippleSize.h}>
                                    <Defs>
                                        <SvgGradient id="feedLocPulseStroke" x1="0" y1="0" x2="1" y2="1">
                                            <Stop offset="0" stopColor="#A78BFA" />
                                            <Stop offset="0.5" stopColor="#7C3AED" />
                                            <Stop offset="1" stopColor="#DB2777" />
                                        </SvgGradient>
                                    </Defs>
                                    <Rect
                                        x={1.25}
                                        y={1.25}
                                        width={Math.max(0, pillRippleSize.w - 2.5)}
                                        height={Math.max(0, pillRippleSize.h - 2.5)}
                                        rx={10}
                                        ry={10}
                                        fill="none"
                                        stroke="url(#feedLocPulseStroke)"
                                        strokeWidth={2.5}
                                    />
                                </Svg>
                            ) : null}
                        </Reanimated.View>
                        <Reanimated.View style={[styles.feedSwitchPillBorder, pillPulseStyle]}>
                            <TouchableOpacity
                                onPress={() => setMenuOpen((prev) => !prev)}
                                style={FEED_HEADER_LOCATION_PILL}
                                activeOpacity={0.85}
                                accessibilityLabel={refreshing ? 'Updating feed' : 'Change feed'}
                            >
                                {(() => {
                                    const titleText = String(headerLabel || '').toUpperCase();
                                    const readoutText = feedHeaderStampReadout({
                                        headerLabel,
                                        activeFeedKey,
                                        customLocation,
                                        customLocationLabel,
                                        showGazetteerTitle,
                                    });
                                    return (
                                        <View
                                            style={styles.feedSwitchStampTrack}
                                            onLayout={(e) => {
                                                const w = Math.ceil(e.nativeEvent.layout.width);
                                                if (w > 0 && w !== stampTrackWidth) {
                                                    setStampTrackWidth(w);
                                                    stampTrackWidthSV.value = w;
                                                }
                                            }}
                                        >
                                            {/* Base layer: crisp idle text, or dimmed dark-gray track during Threads-style ink fill */}
                                            <View style={styles.feedSwitchStampTopRow}>
                                                <Text
                                                    style={[
                                                        FEED_HEADER_LOCATION_TITLE,
                                                        showInkWipe && styles.feedSwitchStampDimmedTitle,
                                                    ]}
                                                    numberOfLines={1}
                                                    ellipsizeMode="tail"
                                                >
                                                    {titleText}
                                                </Text>
                                                <Icon
                                                    name={menuOpen ? 'chevron-up-outline' : 'chevron-down-outline'}
                                                    size={ox(14)}
                                                    color={
                                                        showInkWipe
                                                            ? 'rgba(255,255,255,0.28)'
                                                            : 'rgba(255,255,255,0.88)'
                                                    }
                                                />
                                            </View>
                                            <Text
                                                style={[
                                                    styles.feedSwitchStampSubtext,
                                                    showInkWipe && styles.feedSwitchStampDimmedSub,
                                                ]}
                                                numberOfLines={1}
                                                adjustsFontSizeToFit
                                                minimumFontScale={0.8}
                                            >
                                                {readoutText}
                                            </Text>

                                            {/* Active layer: exact solid-white ink clipped left → right strictly across the letterforms */}
                                            {showInkWipe && stampTrackWidth > 0 ? (
                                                <Reanimated.View
                                                    pointerEvents="none"
                                                    style={[
                                                        styles.feedSwitchStampInkClip,
                                                        { width: stampTrackWidth },
                                                        inkClipOuterStyle,
                                                    ]}
                                                >
                                                    <Reanimated.View
                                                        style={[
                                                            styles.feedSwitchStampInkInner,
                                                            { width: stampTrackWidth },
                                                            inkClipInnerStyle,
                                                        ]}
                                                    >
                                                        <View style={styles.feedSwitchStampTopRow}>
                                                            <Text
                                                                style={FEED_HEADER_LOCATION_TITLE}
                                                                numberOfLines={1}
                                                                ellipsizeMode="tail"
                                                            >
                                                                {titleText}
                                                            </Text>
                                                            <Icon
                                                                name={
                                                                    menuOpen
                                                                        ? 'chevron-up-outline'
                                                                        : 'chevron-down-outline'
                                                                }
                                                                size={ox(14)}
                                                                color="rgba(255,255,255,0.88)"
                                                            />
                                                        </View>
                                                        <Text
                                                            style={[
                                                                styles.feedSwitchStampSubtext,
                                                                styles.feedSwitchStampInkSub,
                                                            ]}
                                                            numberOfLines={1}
                                                            adjustsFontSizeToFit
                                                            minimumFontScale={0.8}
                                                        >
                                                            {readoutText}
                                                        </Text>
                                                    </Reanimated.View>
                                                </Reanimated.View>
                                            ) : null}
                                        </View>
                                    );
                                })()}
                            </TouchableOpacity>
                        </Reanimated.View>
                    </View>

                    <Modal
                        visible={menuOpen}
                        transparent
                        animationType="slide"
                        onRequestClose={() => setMenuOpen(false)}
                        statusBarTranslucent
                    >
                        <View style={styles.feedSwitchSheetOverlay}>
                            <Pressable style={styles.feedSwitchSheetBackdrop} onPress={() => setMenuOpen(false)} />
                            <View
                                style={[
                                    styles.feedSwitchSheet,
                                    {
                                        paddingBottom: Math.max(sheetInsets.bottom, 16),
                                    },
                                ]}
                            >
                                {(() => {
                                    const sheetBody = (
                                        <>
                                            <View style={styles.feedSwitchSheetTop}>
                                                <View style={styles.feedSwitchSheetHandle} />
                                                <TouchableOpacity
                                                    onPress={() => setMenuOpen(false)}
                                                    style={styles.feedSwitchSheetClose}
                                                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                                    accessibilityLabel="Close"
                                                >
                                                    <Icon name="chevron-down" size={22} color="#FFFFFF" />
                                                </TouchableOpacity>
                                            </View>
                                            <Text style={styles.feedSwitchSheetTitle}>Choose a feed</Text>
                                            <Text style={styles.feedSwitchSheetSub}>
                                                Following, Nearby, city, country, or Discover
                                            </Text>
                                            <View style={styles.feedSwitchSearchWrap}>
                                                <Icon name="search-outline" size={ox(18)} color="#8E8E93" style={styles.feedSwitchListIcon} />
                                                <TextInput
                                                    value={locationQuery}
                                                    onChangeText={setLocationQuery}
                                                    placeholder={searchHints[searchHintIndex]}
                                                    placeholderTextColor={UCL_TEXT_PLACEHOLDER}
                                                    underlineColorAndroid="transparent"
                                                    onFocus={() => setSearchInputFocused(true)}
                                                    onBlur={() => setSearchInputFocused(false)}
                                                    onSubmitEditing={submitLocationSearch}
                                                    returnKeyType="search"
                                                    autoCapitalize="words"
                                                    style={styles.feedSwitchSearchInput}
                                                />
                                            </View>
                                            <Text style={styles.feedSwitchSearchHint}>
                                                Tip: use venue: or landmark:
                                            </Text>
                                            <ScrollView
                                                style={styles.feedSwitchSheetScroll}
                                                contentContainerStyle={styles.feedSwitchSheetScrollContent}
                                                keyboardShouldPersistTaps="handled"
                                                showsVerticalScrollIndicator={false}
                                            >
                                                {locationQuery.trim().length >= 2 ? (
                                                    <View style={styles.feedSwitchSuggestionsWrap}>
                                                        {loadingSuggestions ? (
                                                            <Text style={styles.feedSwitchMeta}>Searching places...</Text>
                                                        ) : locationSuggestions.length > 0 ? (
                                                            locationSuggestions.map((s, idx) => {
                                                                const suggestionName = String(s.name || '').trim();
                                                                if (!suggestionName) return null;
                                                                const countryLabel = s.country != null ? String(s.country) : '';
                                                                const metaLabel =
                                                                    s.type === 'venue'
                                                                        ? ' · venue'
                                                                        : s.type === 'landmark'
                                                                            ? ' · landmark'
                                                                            : usingFallbackSuggestions
                                                                                ? ' · quick suggestion'
                                                                                : countryLabel
                                                                                    ? ` · ${countryLabel}`
                                                                                    : '';
                                                                return (
                                                                <TouchableOpacity
                                                                    key={`${suggestionName}-${idx}`}
                                                                    style={FEED_HEADER_DROPDOWN_SUGGESTION_ITEM}
                                                                    onPress={() => {
                                                                        const raw = locationQuery.trim();
                                                                        const mode: 'location' | 'venue' | 'landmark' = s.type || (/^venue\s*:/i.test(raw)
                                                                            ? 'venue'
                                                                            : /^landmark\s*:/i.test(raw)
                                                                                ? 'landmark'
                                                                                : /\b(cafe|coffee|bar|pub|restaurant|hotel|stadium|arena|mall|club|gym)\b/i.test(raw)
                                                                                    ? 'venue'
                                                                                    : /\b(landmark|tower|bridge|monument|statue|temple|cathedral|museum|palace)\b/i.test(raw)
                                                                                        ? 'landmark'
                                                                                        : 'location');
                                                                        setLocationQuery(suggestionName);
                                                                        setMenuOpen(false);
                                                                        // Defer so the feed-switch Modal unmounts before scope picker opens (Android nested Modal crash).
                                                                        setTimeout(() => {
                                                                            commitHeaderPlace(
                                                                                headerSuggestionToLocation(s, suggestionName),
                                                                                mode
                                                                            );
                                                                        }, 80);
                                                                    }}
                                                                >
                                                                    <Text style={styles.feedSwitchSuggestionText}>
                                                                        {suggestionName}
                                                                        {metaLabel}
                                                                    </Text>
                                                                </TouchableOpacity>
                                                                );
                                                            })
                                                        ) : (
                                                            <Text style={styles.feedSwitchMeta}>No matches yet</Text>
                                                        )}
                                                    </View>
                                                ) : null}
                                                {customLocation ? (
                                                    <TouchableOpacity
                                                        style={styles.feedSwitchMenuItem}
                                                        onPress={() => {
                                                            onClearCustom?.();
                                                            setMenuOpen(false);
                                                        }}
                                                    >
                                                        <Icon name="home-outline" size={ox(22)} color="#FFFFFF" style={styles.feedSwitchListIcon} />
                                                        <Text style={styles.feedSwitchMenuText}>Back to home feed</Text>
                                                    </TouchableOpacity>
                                                ) : null}
                                                {menuItems.map((item) => {
                                                    const sameLabel =
                                                        item.key !== 'discover' &&
                                                        item.label.trim().toLowerCase() === activeLabel.trim().toLowerCase();
                                                    const selected = item.key === activeFeedKey || (activeFeedKey == null && sameLabel);
                                                    const rowColor = selected ? '#FFFFFF' : 'rgba(255,255,255,0.75)';
                                                    return (
                                                        <TouchableOpacity
                                                            key={item.key}
                                                            style={[
                                                                styles.feedSwitchMenuItem,
                                                                selected && styles.feedSwitchMenuItemActive,
                                                            ]}
                                                            onPress={() => {
                                                                item.onPress();
                                                                setMenuOpen(false);
                                                            }}
                                                            accessibilityRole="button"
                                                            accessibilityState={{ selected }}
                                                        >
                                                            <Icon name={item.icon} size={ox(22)} color={rowColor} style={styles.feedSwitchListIcon} />
                                                            <Text
                                                                style={[
                                                                    styles.feedSwitchMenuText,
                                                                    selected
                                                                        ? styles.feedSwitchMenuTextActive
                                                                        : styles.feedSwitchMenuTextMuted,
                                                                ]}
                                                            >
                                                                {item.label}
                                                            </Text>
                                                            <View style={styles.feedSwitchMenuCheck}>
                                                                {selected ? (
                                                                    <Icon name="checkmark" size={ox(20)} color="#FFFFFF" />
                                                                ) : null}
                                                            </View>
                                                        </TouchableOpacity>
                                                    );
                                                })}
                                            </ScrollView>
                                        </>
                                    );
                                    return (
                                        <LinearGradient
                                            colors={['#000000', '#060609', '#140D2E', '#1E1344']}
                                            locations={[0, 0.65, 0.84, 1]}
                                            start={{ x: 0.5, y: 0 }}
                                            end={{ x: 0.5, y: 1 }}
                                            style={styles.feedSwitchSheetContent}
                                        >
                                            {sheetBody}
                                        </LinearGradient>
                                    );
                                })()}
                            </View>
                        </View>
                    </Modal>
                </View>

                <View style={FEED_HEADER_RIGHT_ACTIONS}>
                    <HeaderPassportButton onPress={onOpenPassport} />
                </View>
            </View>
        </View>
    );
}

// Memoized FeedCard for better performance - prevents unnecessary re-renders
const FeedCard = React.memo(function FeedCard({
    post,
    onLike,
    onLikePersisted,
    onFollow,
    onView,
    onComment,
    onShare,
    onReclip,
    onBookmark,
    onPostPress,
    onVisitProfile,
    onVisitHandle,
    onViewStories,
    onBlockUser,
    onReportUser,
    isCurrentUser,
    onOverflowPress,
    isVideoActive,
    immediateVideoSurface,
    feedVideoMuted,
    suspendNativeVideo,
    holdNativeVideo,
    viewerHandle,
    viewerUserId,
    onOpenDM,
    onOpenImageFullscreen,
    onOpenScenes,
    onOpenLikesSheet,
    onOpenTaggedSheet,
    onShareToStories,
    onShareToStoriesSuccess,
}: {
    post: Post;
    onLike: () => Promise<void>;
    /** No-op reconciliation target for locally-isolated media-card likes. */
    onLikePersisted?: (postId: string, updated: Post) => void;
    onFollow?: () => Promise<void>;
    onView: () => Promise<void>;
    onComment: () => void;
    onShare: () => Promise<void>;
    onReclip: () => Promise<void>;
    onBookmark: () => Promise<void>;
    onPostPress?: () => void;
    onOpenImageFullscreen?: (
        startIndex?: number,
        origin?: ImageFullscreenOrigin | null,
        engagement?: { liked: boolean; count: number },
    ) => void;
    onOpenScenes?: (engagement?: { liked: boolean; count: number }) => void;
    onVisitProfile?: () => void;
    onVisitHandle?: (handle: string) => void;
    onViewStories?: () => void;
    onBlockUser?: () => Promise<void>;
    onReportUser?: () => Promise<void>;
    isCurrentUser: boolean;
    onOverflowPress?: () => void;
    isVideoActive?: boolean;
    /** Profile / My Feed viewers: paint the TextureView immediately (no opacity-0 cover). */
    immediateVideoSurface?: boolean;
    feedVideoMuted?: boolean;
    suspendNativeVideo?: boolean;
    /** Feed: keep this card's native Video mounted (paused) under a viewer route. */
    holdNativeVideo?: boolean;
    viewerHandle?: string | null;
    viewerUserId?: string;
    onOpenDM?: (handle: string, postId: string, isMutual?: boolean) => void;
    onOpenLikesSheet?: () => void;
    onOpenTaggedSheet?: () => void;
    /** Window coords — parent keeps one Modal so Android doesn't jump the FlatList. */
    onLikeBurst?: (windowX: number, windowY: number) => void;
    /** Parent-owned share modal — per-card Modal show/hide jumps FlatList on Android. */
    onShareToStories?: () => void;
    onShareToStoriesSuccess?: (postId: string) => void;
}) {
    const [profileMenuVisible, setProfileMenuVisible] = React.useState(false);
    const [profileMenuAnchor, setProfileMenuAnchor] = React.useState<ProfileQuickMenuAnchor | null>(null);
    const profileMenuAnchorRef = React.useRef<View>(null);
    const openProfileMenu = React.useCallback(() => {
        profileMenuAnchorRef.current?.measureInWindow((x, y, width, height) => {
            setProfileMenuAnchor({ x, y, width, height });
            setProfileMenuVisible(true);
        });
    }, []);
    const closeProfileMenu = React.useCallback(() => {
        setProfileMenuVisible(false);
        setProfileMenuAnchor(null);
    }, []);
    const [headerHasStory, setHeaderHasStory] = React.useState(false);
    const [overlayHeaderHeight, setOverlayHeaderHeight] = React.useState(56);
    const carouselSlideCount = (post.mediaItems || []).filter(
        (item) => item?.type === 'image' || item?.type === 'video',
    ).length;
    const [carouselIndex, setCarouselIndex] = React.useState(() => {
        return peekCarouselResume(String(post.id), carouselSlideCount) ?? 0;
    });
    const [feedRowVisible, setFeedRowVisible] = React.useState(false);
    const carouselResumeAppliedRef = React.useRef(false);
    const carouselUserMovedRef = React.useRef(false);
    const [carouselResumeReady, setCarouselResumeReady] = React.useState(() => {
        if (carouselSlideCount <= 1) return true;
        return peekCarouselResume(String(post.id), carouselSlideCount) != null;
    });
    const [carouselResumeEpoch, setCarouselResumeEpoch] = React.useState(0);
    const feedRowWasVisibleRef = React.useRef(false);
    const mediaHeightFrozenRef = React.useRef(false);
    const carouselBoundPostIdRef = React.useRef(post.id);
    if (carouselBoundPostIdRef.current !== post.id) {
        carouselBoundPostIdRef.current = post.id;
        carouselUserMovedRef.current = false;
        feedRowWasVisibleRef.current = false;
        mediaHeightFrozenRef.current = false;
        if (carouselSlideCount <= 1) {
            carouselResumeAppliedRef.current = true;
            setCarouselIndex(0);
            setCarouselResumeReady(true);
        } else {
            const peeked = peekCarouselResume(String(post.id), carouselSlideCount);
            if (peeked == null) {
                carouselResumeAppliedRef.current = false;
                setCarouselResumeReady(false);
            } else {
                carouselResumeAppliedRef.current = true;
                setCarouselIndex(peeked);
                setCarouselResumeReady(true);
            }
        }
    }
    const likeButtonRef = React.useRef<View>(null);
    const [learnMoreOpen, setLearnMoreOpen] = React.useState(false);
    const isMutualFollow = useMutualFollow(post, isCurrentUser);
    const cannotReclipOwn = Boolean(
        isCurrentUser ||
            (viewerHandle &&
                post.isReclipped &&
                post.originalUserHandle &&
                String(viewerHandle).replace(/^@/, '').trim().toLowerCase() ===
                    String(post.originalUserHandle).replace(/^@/, '').trim().toLowerCase()),
    );
    const videoMediaRef = React.useRef<FeedPostMediaHandle>(null);
    const postViewRecordedRef = React.useRef(false);
    const { width: windowWidth } = useWindowDimensions();
    const cardMediaWidth = safePositiveLayoutNumber(windowWidth, 360);

    /**
     * Intrinsic size of the ACTIVE carousel slide.
     *
     * `apiMedia` is derived (not stored) so it can never go stale or be wiped -- the
     * dimensions come from the payload on every render, preferring the active slide's
     * own width/height over the primary post's. A mixed-orientation carousel therefore
     * re-sizes the card when the slide index changes instead of forcing every slide
     * into the primary item's box.
     */
    const activeMediaItem = React.useMemo(
        () =>
            (post.mediaItems || []).filter(
                (item) => item?.type === 'image' || item?.type === 'video',
            )[carouselIndex] ?? null,
        [post.mediaItems, carouselIndex],
    );

    const apiMedia = React.useMemo(() => {
        const w = Number(activeMediaItem?.width ?? post.width);
        const h = Number(activeMediaItem?.height ?? post.height);

        return intrinsicRatio(w, h) != null ? { width: w, height: h } : null;
    }, [activeMediaItem?.width, activeMediaItem?.height, post.width, post.height]);

    const measuredCacheKey = `${String(post.id)}:${carouselIndex}`;

    /**
     * The media box follows the clip. API dimensions size the first paint.
     * A decoder measurement updates the same box so the frame matches the
     * video (portrait capped at 4:5, landscape at its own ratio). The cache
     * is keyed by post and slide so a recycled cell cannot inherit a neighbour.
     */
    const [measuredMedia, setMeasuredMedia] = React.useState<{
        postId: string;
        slideIndex: number;
        width: number;
        height: number;
    } | null>(null);
    const pendingIntrinsicRef = React.useRef<{
        postId: string;
        slideIndex: number;
        width: number;
        height: number;
    } | null>(null);
    const unknownMediaRatio = postHasVideoMedia(post) ? RATIO_FALLBACK : undefined;
    const feedHeightOpts = React.useMemo(
        () =>
            ({
                fitLandscape: true as const,
                ...(unknownMediaRatio != null ? { unknownRatio: unknownMediaRatio } : {}),
            }) as const,
        [unknownMediaRatio],
    );

    const applyMeasuredMedia = React.useCallback(
        (size: { width: number; height: number }, slideIndex: number) => {
            if (intrinsicRatio(size.width, size.height) == null) return;
            const key = `${String(post.id)}:${slideIndex}`;
            rememberMeasuredMediaSize(key, size);
            // Once this card has been on screen, keep the painted box. Updating
            // measuredMedia here would still re-render, but the lock below ignores
            // the new height so settle cannot yank the list back a post.
            if (mediaHeightFrozenRef.current) return;
            setMeasuredMedia((prevState) =>
                prevState &&
                prevState.postId === String(post.id) &&
                prevState.slideIndex === slideIndex &&
                prevState.width === size.width &&
                prevState.height === size.height
                    ? prevState
                    : {
                          postId: String(post.id),
                          slideIndex,
                          width: size.width,
                          height: size.height,
                      },
            );
        },
        [post.id],
    );

    const handleIntrinsicMedia = React.useCallback(
        (size: { width: number; height: number }) => {
            if (intrinsicRatio(size.width, size.height) == null) return;
            // Never resize a card mid-scroll — grows AND shrinks fight FlatList's offset
            // (especially without getItemLayout). Queue until true idle settle.
            if (feedListIsScrolling) {
                pendingIntrinsicRef.current = {
                    postId: String(post.id),
                    slideIndex: carouselIndex,
                    width: size.width,
                    height: size.height,
                };
                return;
            }
            pendingIntrinsicRef.current = null;
            applyMeasuredMedia(size, carouselIndex);
        },
        [applyMeasuredMedia, carouselIndex, post.id],
    );

    React.useEffect(() => {
        return subscribeFeedListScrollSettle(() => {
            const pending = pendingIntrinsicRef.current;
            if (!pending || pending.postId !== String(post.id)) return;
            // Settle callback runs when busy clears; if a new gesture already flipped
            // scrolling back on, leave the queue for the next true idle.
            if (feedListIsScrolling) return;
            pendingIntrinsicRef.current = null;
            const size = { width: pending.width, height: pending.height };
            const slideIndex = pending.slideIndex;
            // Apply after the scroll-end frame so FlatList is not mid-offset update.
            requestAnimationFrame(() => {
                if (feedListIsScrolling) {
                    pendingIntrinsicRef.current = {
                        postId: String(post.id),
                        slideIndex,
                        width: size.width,
                        height: size.height,
                    };
                    return;
                }
                const key = `${String(post.id)}:${slideIndex}`;
                rememberMeasuredMediaSize(key, size);
                // On-screen cards keep the height they already painted. A settle-time
                // landscape correction is what snaps the reader back to the previous post.
                if (mediaHeightFrozenRef.current) return;
                applyMeasuredMedia(size, slideIndex);
            });
        });
    }, [applyMeasuredMedia, post.id]);

    const measuredForActiveSlide =
        measuredMedia &&
        measuredMedia.postId === String(post.id) &&
        measuredMedia.slideIndex === carouselIndex
            ? measuredMedia
            : (measuredMediaSizeByPostId.get(measuredCacheKey) ?? null);

    const intrinsicMedia = resolveIntrinsicSize({
        api: apiMedia,
        measured: measuredForActiveSlide,
        measuredForId: post.id,
        postId: post.id,
    });

    /**
     * Height derived from the CONTENT, not a fixed token — and LIVE, not frozen.
     *
     * This is the letterbox fix. The wrapper used to be pinned to `feedCardMediaHeight()`
     * with both `height` AND `maxHeight` while the inner video independently shrank to the
     * real 16:9 size -- so on a 390x844 device a landscape clip sat in a ~487pt box filling
     * only ~219pt of it, and the rest was black. Now the box is sized from the intrinsic
     * ratio resolved by {@link resolveIntrinsicSize} (landscape at its TRUE ratio via
     * `feedCardAspectRatio`, portrait clamped to 4:5), and only then capped to the viewport
     * so a tall post cannot push the engagement row off screen.
     *
     * Unknown video starts at the portrait 4:5 box (RATIO_FALLBACK) so vertical
     * MP4s do not paint short then snap taller when naturalSize arrives. Unknown
     * non-video still uses the neutral 16:9 feed box. Once a card has been on
     * screen, its painted height stays frozen so a settle-time measurement cannot
     * reflow the list and yank the reader back a post.
     */
    const computedMediaFrameHeight = React.useMemo(() => {
        const contentHeight = feedMediaHeight(
            cardMediaWidth,
            intrinsicMedia?.width,
            intrinsicMedia?.height,
            // Landscapes take their TRUE intrinsic ratio (no 16:9 cap) so an ultra-wide
            // clip renders as a clean widescreen rectangle instead of being side-cropped
            // to fill a taller 16:9 box. Portrait keeps the 4:5 feed cap. Unknown video
            // seeds at 4:5 so it does not grow mid-scroll when the decoder reports size.
            feedHeightOpts,
        );
        return Math.round(contentHeight);
    }, [cardMediaWidth, feedHeightOpts, intrinsicMedia?.width, intrinsicMedia?.height]);
    const [lockedMediaFrameHeight, setLockedMediaFrameHeight] = React.useState(
        computedMediaFrameHeight,
    );
    const lockedMediaSlideRef = React.useRef(carouselIndex);
    const lockedMediaWidthRef = React.useRef(cardMediaWidth);
    if (feedRowVisible) mediaHeightFrozenRef.current = true;
    const mediaSlideChanged = lockedMediaSlideRef.current !== carouselIndex;
    const mediaWidthChanged = lockedMediaWidthRef.current !== cardMediaWidth;
    if (mediaSlideChanged) lockedMediaSlideRef.current = carouselIndex;
    if (mediaWidthChanged) lockedMediaWidthRef.current = cardMediaWidth;
    const mayAdoptMediaHeight =
        mediaWidthChanged ||
        (mediaSlideChanged &&
            (carouselUserMovedRef.current || !mediaHeightFrozenRef.current)) ||
        (!mediaHeightFrozenRef.current && !feedListIsScrolling);
    const mediaFrameHeight = mayAdoptMediaHeight
        ? computedMediaFrameHeight
        : lockedMediaFrameHeight;
    if (mayAdoptMediaHeight && lockedMediaFrameHeight !== computedMediaFrameHeight) {
        setLockedMediaFrameHeight(computedMediaFrameHeight);
    }
    // Auto-detect image dimensions if not provided
    const isClientUploading = post.clientUploadStatus === 'uploading';
    const isClientUploadFailed = post.clientUploadStatus === 'failed';
    const textOnlyPost = isTextOnlyPost(post);
    const hasFeedMedia = !textOnlyPost && Boolean(post.mediaUrl || (post.mediaItems && post.mediaItems.length > 0));
    const hasTaggedUsers = Boolean(post.taggedUsers && post.taggedUsers.length > 0);
    const showVideoMuteOnMedia = hasFeedMedia && postHasVideoMedia(post);
    const slideIsVideo = currentFeedSlideIsVideo(post, carouselIndex);
    const mediaOrientation = orientationOf(intrinsicMedia?.width, intrinsicMedia?.height);
    // Instagram-style overlay header is only for portrait MP4s. Unknown video
    // seeds as portrait 4:5, so it gets the overlay until a landscape size arrives.
    const overlayVideoHeader =
        hasFeedMedia &&
        slideIsVideo &&
        (mediaOrientation === 'portrait' || mediaOrientation == null);
    const carouselThumbItems = React.useMemo(
        () =>
            (post.mediaItems || []).filter(
                (item) => item?.type === 'image' || item?.type === 'video',
            ),
        [post.mediaItems],
    );
    const displayCaption = React.useMemo(() => getPostDisplayCaption(post), [post]);
    const learnMoreUrl = React.useMemo(() => {
        return (
            normalizeHttpUrl(post.linkUrl) ||
            normalizeHttpUrl(post.sourceUrl) ||
            normalizeHttpUrl(post.linkPreview?.url) ||
            normalizeHttpUrl(extractFirstHttpUrl(displayCaption) || null)
        );
    }, [post.linkUrl, post.sourceUrl, post.linkPreview?.url, displayCaption]);
    const { isReclip, profileHandle, authorFollowing } = getReclipDisplay(post, viewerHandle);
    const menuSubjectIsViewer = isReclip
        ? !!viewerHandle &&
          viewerHandle.replace(/^@/, '').trim().toLowerCase() ===
              profileHandle.replace(/^@/, '').trim().toLowerCase()
        : isCurrentUser;
    const isRequested = Boolean(
        !menuSubjectIsViewer &&
            !authorFollowing &&
            viewerHandle &&
            isProfilePrivate(profileHandle) &&
            hasPendingFollowRequest(viewerHandle, profileHandle),
    );
    const postTags = Array.isArray(post.tags) ? post.tags : [];
    const showPromotedCta = Boolean(
        post.isBoosted && (onVisitHandle || onVisitProfile || profileHandle),
    );

    const carouselIndexRef = React.useRef(carouselIndex);
    carouselIndexRef.current = carouselIndex;
    const feedRowVisibleRef = React.useRef(feedRowVisible);
    feedRowVisibleRef.current = feedRowVisible;

    React.useEffect(() => {
        return subscribeFeedPostVisible(String(post.id), (visible) => {
            feedRowVisibleRef.current = visible;
            if (visible) mediaHeightFrozenRef.current = true;
            // Only multi-slide carousels need a React re-render on visibility change.
            if (carouselThumbItems.length > 1) {
                setFeedRowVisible(visible);
            }
        });
    }, [post.id, carouselThumbItems.length]);

    React.useEffect(() => {
        return subscribeFeedPostOnScreen(String(post.id), (onScreen) => {
            if (onScreen) mediaHeightFrozenRef.current = true;
        });
    }, [post.id]);

    React.useEffect(() => {
        return subscribeMeasuredMediaSize(() => {
            if (mediaHeightFrozenRef.current) return;
            const cached = measuredMediaSizeByPostId.get(`${String(post.id)}:${carouselIndex}`);
            if (!cached) return;
            setMeasuredMedia((prev) =>
                prev &&
                prev.postId === String(post.id) &&
                prev.slideIndex === carouselIndex &&
                prev.width === cached.width &&
                prev.height === cached.height
                    ? prev
                    : {
                          postId: String(post.id),
                          slideIndex: carouselIndex,
                          width: cached.width,
                          height: cached.height,
                      },
            );
        });
    }, [post.id, carouselIndex]);

    React.useEffect(() => {
        const sub = AppState.addEventListener('change', (next) => {
            if (next !== 'background') return;
            const count = carouselThumbItems.length;
            if (
                count > 1 &&
                feedRowVisibleRef.current &&
                carouselResumeAppliedRef.current
            ) {
                finalizeCarouselImpression(
                    String(post.id),
                    carouselIndexRef.current,
                    count,
                );
            }
            carouselUserMovedRef.current = false;
        });
        return () => sub.remove();
    }, [post.id, carouselThumbItems.length]);

    React.useEffect(() => {
        if (feedRowVisible) {
            feedRowWasVisibleRef.current = true;
            return;
        }
        if (!feedRowWasVisibleRef.current) return;
        feedRowWasVisibleRef.current = false;
        const count = carouselThumbItems.length;
        if (count <= 1 || !carouselResumeAppliedRef.current) return;
        finalizeCarouselImpression(String(post.id), carouselIndexRef.current, count);
        carouselUserMovedRef.current = false;
    }, [feedRowVisible, post.id, carouselThumbItems.length]);

    React.useEffect(() => {
        postViewRecordedRef.current = false;
        let cancelled = false;
        const count = carouselThumbItems.length;
        if (count <= 1) {
            setCarouselIndex(0);
            carouselResumeAppliedRef.current = true;
            setCarouselResumeReady(true);
            return;
        }
        const peeked = peekCarouselResume(String(post.id), count);
        if (peeked == null) {
            carouselResumeAppliedRef.current = false;
            setCarouselResumeReady(false);
        }
        void readCarouselResume(String(post.id), count).then((index) => {
            if (cancelled) return;
            if (carouselUserMovedRef.current) {
                carouselResumeAppliedRef.current = true;
                setCarouselResumeReady(true);
                return;
            }
            carouselResumeAppliedRef.current = true;
            // A late hydrate must not swap slides after the card is on screen or
            // while the list is moving — that resize is the stop-and-jump.
            if (!feedListIsScrolling && !feedRowVisibleRef.current) {
                setCarouselIndex(index);
                setCarouselResumeEpoch((n) => n + 1);
            }
            setCarouselResumeReady(true);
        });
        return () => {
            cancelled = true;
        };
    }, [post.id, carouselThumbItems.length]);

    React.useEffect(() => {
        if (!carouselResumeAppliedRef.current || !feedRowVisible) return;
        if (carouselThumbItems.length <= 1) return;
        rememberCarouselSlide(String(post.id), carouselIndex, carouselThumbItems.length);
    }, [feedRowVisible, carouselIndex, carouselResumeEpoch, post.id, carouselThumbItems.length]);

    const chooseCarouselSlide = React.useCallback((index: number) => {
        carouselUserMovedRef.current = true;
        carouselResumeAppliedRef.current = true;
        setCarouselIndex(index);
    }, []);

    const mediaGesturesEnabled = !isClientUploading && !isClientUploadFailed;

    /**
     * Local like isolation for PLAYING media cards. A double-tap like used to flow
     * straight into the parent's optimistic `setPages`, swapping the FlatList `data`
     * identity and pushing a fresh `post` through FeedPostMedia — which churned the
     * memoized video on the exact frame of the tap and restarted ExoPlayer from 0.
     * Multi-Video-1 isolation: the tap frame must cost ZERO parent/FeedPostMedia
     * renders, so the like lives here in FeedCard state and the Video never sees it.
     */
    type LikeOverride = { liked: boolean; count: number };
    const [localLike, setLocalLike] = React.useState<LikeOverride | null>(null);
    const localLikeRef = React.useRef<LikeOverride | null>(null);

    const effectiveLiked = localLike?.liked ?? post.userLiked === true;
    const effectiveLikes = localLike?.count ?? post.stats?.likes ?? 0;

    const handleOpenScenesPress = React.useCallback(() => {
        onOpenScenes?.({ liked: effectiveLiked, count: effectiveLikes });
    }, [effectiveLiked, effectiveLikes, onOpenScenes]);

    const runLocalLike = React.useCallback(async () => {
        if (isClientUploading || isClientUploadFailed) return;
        const postId = String(post.id);
        const prevLiked = localLikeRef.current?.liked ?? post.userLiked === true;
        const prevCount = localLikeRef.current?.count ?? post.stats?.likes ?? 0;
        const nextLiked = !prevLiked;
        const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));
        const optimistic: LikeOverride = { liked: nextLiked, count: nextCount };
        localLikeRef.current = optimistic;
        setLocalLike(optimistic);
        try {
            const updated = await toggleLike(viewerUserId ?? 'anon', postId, post);
            const settled: LikeOverride = {
                liked: updated.userLiked ?? nextLiked,
                count: Math.max(
                    0,
                    typeof updated.stats?.likes === 'number'
                        ? updated.stats.likes
                        : nextCount,
                ),
            };
            localLikeRef.current = settled;
            setLocalLike(settled);
            onLikePersisted?.(postId, updated);
        } catch {
            const revert: LikeOverride = { liked: prevLiked, count: prevCount };
            localLikeRef.current = revert;
            setLocalLike(revert);
        }
    }, [isClientUploadFailed, isClientUploading, onLikePersisted, post, viewerUserId]);

    /**
     * Reconcile the isolated media-card like with authoritative post state.
     *
     * The feed (`pages`), the in-feed fullscreen modal (`syncFullscreenPost`) and the
     * PostDetail bridge all write fresh like values back into `post`. Without this the
     * stale `localLike` override would mask them — e.g. unliking in the fullscreen modal
     * left the card's heart filled, and a like made in full screen/detail never reached
     * a card the user had already tapped.
     *
     * Keyed on the like VALUES, not the post object (the parent rebuilds `post` every
     * render for bookmarks). While a request is in flight the authoritative values are
     * unchanged, so the optimistic override is preserved; once `pages` settles — from
     * this card or any other surface — the override yields to `post`.
     */
    React.useEffect(() => {
        const override = localLikeRef.current;
        if (!override) return;
        const authoritativeLiked = post.userLiked === true;
        const authoritativeCount = post.stats?.likes ?? 0;
        if (override.liked === authoritativeLiked && override.count === authoritativeCount) {
            return;
        }
        localLikeRef.current = null;
        setLocalLike(null);
    }, [post.id, post.userLiked, post.stats?.likes]);

    const handleMediaDoubleLike = React.useCallback(() => {
        // Media cards (TextureView active) — local only, no parent setPages on the tap.
        void runLocalLike();
    }, [runLocalLike]);

    const handleFeedLike = React.useCallback(() => {
        // Text-only cards have no native video to resurface, so they keep the parent's
        // optimistic flow; media cards isolate the like so the player never re-renders.
        if (postHasVideoMedia(post)) {
            void runLocalLike();
            return;
        }
        void onLike();
    }, [onLike, post, runLocalLike]);

    /** Stable so a local like re-render can't hand FeedPostMedia a new prop and re-render it. */
    const handleMediaLoadOnce = React.useCallback(() => {
        if (postViewRecordedRef.current) return;
        postViewRecordedRef.current = true;
        void onView();
    }, [onView]);

    const openStillFullscreen = React.useCallback(() => {
        // Slide-aware, not image-only: a mixed carousel must open the slide that was tapped.
        // No measureInWindow: the native route ignores the origin rect (the store takes no
        // origin and the fade needs none), so the async native round-trip was dead work on
        // the tap frame.
        const startIndex = fullscreenSlideIndexForCarousel(post, carouselIndex);
        onOpenImageFullscreen?.(startIndex, null, {
            liked: effectiveLiked,
            count: effectiveLikes,
        });
    }, [carouselIndex, effectiveLiked, effectiveLikes, onOpenImageFullscreen, post]);

    const handleMediaSingleTap = React.useCallback(() => {
        // Overlay Follow can leak into this handler on Android; ignore that tap.
        if (feedCardMediaTapSuppressed()) return;
        // One tap → fullscreen (Scenes for video, still viewer for images). Mute is the icon.
        if (currentFeedSlideIsVideo(post, carouselIndex)) {
            handleOpenScenesPress();
            return;
        }
        openStillFullscreen();
    }, [carouselIndex, handleOpenScenesPress, openStillFullscreen, post]);

    return (
        <View style={textOnlyPost ? styles.textOnlyFloatWrap : FEED_CARD_FLOAT_WRAP}>
        <View style={FEED_POST_CARD_STYLE}>
            <FeedPostTagRow tags={postTags} />

            {textOnlyPost ? (
                <>
                <FeedTextOnlyFeedLayout
                    post={post}
                    viewerHandle={viewerHandle}
                    cardWidth={cardMediaWidth}
                    isCurrentUser={isCurrentUser}
                    inlineFollowIcon
                    onFollow={onFollow}
                    onOpenDM={onOpenDM}
                    onProfileMenuPress={openProfileMenu}
                    onAvatarPress={(hasStory) => {
                        if (hasStory && onViewStories) {
                            onViewStories();
                            return;
                        }
                        if (onVisitHandle) onVisitHandle(profileHandle);
                        else onVisitProfile?.();
                    }}
                    onOverflowPress={onOverflowPress}
                    onDoubleLike={() => {
                        void onLike();
                    }}
                    onShowTaggedUsers={() => onOpenTaggedSheet?.()}
                    menuAnchorRef={profileMenuAnchorRef}
                />
                <FeedPostNewsTicker post={post} carouselIndex={carouselIndex} pauseWhenOffScreen />
                <View style={styles.textOnlyEngagementRow}>
                    <FeedEngagementRow
                        likeButtonRef={likeButtonRef}
                        likes={effectiveLikes}
                        comments={post.stats.comments}
                        shares={post.stats.shares}
                        reclips={post.stats.reclips}
                        views={post.stats.views}
                        userLiked={effectiveLiked}
                        userReclipped={post.userReclipped}
                        isSaved={post.isBookmarked}
                        boosted={Boolean(post.isBoosted)}
                        onLike={handleFeedLike}
                        onLikesPress={() => {
                            if (post.stats.likes > 0) onOpenLikesSheet?.();
                        }}
                        onComment={onComment}
                        onShareToStories={() => onShareToStories?.()}
                        onReclip={!cannotReclipOwn ? () => { void onReclip(); } : undefined}
                        reclipDisabled={cannotReclipOwn}
                        onSave={() => {
                            void onBookmark();
                        }}
                        onShare={() => {
                            void onShare();
                        }}
                        showShare
                        showReclip
                        showSaveLabel={false}
                        splitSaveRight
                        tone="feed"
                    />
                </View>
                {post.isBoosted ? (
                    <View style={styles.promotedMetaRow}>
                        <PromotedBadge compact />
                    </View>
                ) : null}
                {showPromotedCta ? (
                    <View style={styles.promotedCtaTextOnlyWrap}>
                        <Pressable
                            style={styles.promotedCta}
                            onPress={() => {
                                if (onVisitHandle) onVisitHandle(profileHandle);
                                else onVisitProfile?.();
                            }}
                            accessibilityRole="button"
                            accessibilityLabel="View profile"
                        >
                            <Text style={styles.promotedCtaText}>View profile</Text>
                            <Icon name="chevron-forward" size={16} color="#FFFFFF" />
                        </Pressable>
                    </View>
                ) : null}
                </>
            ) : (
                <>
                {hasFeedMedia && !overlayVideoHeader ? (
                    <FeedPostHeader
                        post={post}
                        viewerHandle={viewerHandle}
                        isCurrentUser={isCurrentUser}
                        inlineFollowIcon
                        onFollow={onFollow}
                        onProfileMenuPress={openProfileMenu}
                        onAvatarPress={(hasStory) => {
                            if (hasStory && onViewStories) {
                                onViewStories();
                                return;
                            }
                            if (onVisitHandle) onVisitHandle(profileHandle);
                            else onVisitProfile?.();
                        }}
                        onHasStoryChange={setHeaderHasStory}
                        onOverflowPress={onOverflowPress}
                        menuAnchorRef={profileMenuAnchorRef}
                    />
                ) : null}
                <View style={FEED_CARD_BODY}>
                    {hasFeedMedia ? (
                        <View
                            style={[
                                FEED_CARD_MEDIA_WRAP,
                                {
                                    height: mediaFrameHeight,
                                    minHeight: mediaFrameHeight,
                                    maxHeight: mediaFrameHeight,
                                    flexShrink: 0,
                                },
                            ]}
                            collapsable={false}
                            onLayout={() => {
                                mediaHeightFrozenRef.current = true;
                            }}
                        >
                            {carouselThumbItems.length > 1 && !carouselResumeReady ? (
                                <View style={styles.carouselResumeHold} />
                            ) : (
                            <FeedPostMedia
                                ref={videoMediaRef}
                                post={post}
                                onIntrinsicSize={handleIntrinsicMedia}
                                carouselIndex={carouselIndex}
                                onCarouselIndexChange={chooseCarouselSlide}
                                stickers={post.stickers}
                                width={cardMediaWidth}
                                height={mediaFrameHeight}
                                onDoubleLike={mediaGesturesEnabled ? handleMediaDoubleLike : undefined}
                                onSingleTap={mediaGesturesEnabled ? handleMediaSingleTap : undefined}
                                feedTapTopInset={overlayVideoHeader ? overlayHeaderHeight : 0}
                                onMediaLoad={isClientUploading ? undefined : handleMediaLoadOnce}
                                mode="feed"
                                isActive={isVideoActive && !isClientUploading}
                                immediateVideoSurface={immediateVideoSurface}
                                suspendNativeVideo={suspendNativeVideo}
                                holdNativeVideo={holdNativeVideo}
                                muted={feedVideoMuted}
                            />
                            )}
                            {overlayVideoHeader ? (
                                <View
                                    style={styles.videoHeaderOverlay}
                                    pointerEvents="box-none"
                                    collapsable={false}
                                    onLayout={(event) => {
                                        const next = Math.round(event.nativeEvent.layout.height);
                                        if (next > 0 && next !== overlayHeaderHeight) {
                                            setOverlayHeaderHeight(next);
                                        }
                                    }}
                                >
                                    <FeedPostHeader
                                        post={post}
                                        viewerHandle={viewerHandle}
                                        isCurrentUser={isCurrentUser}
                                        isOverlaid
                                        inlineFollowIcon
                                        onFollow={onFollow}
                                        onProfileMenuPress={openProfileMenu}
                                        onAvatarPress={(hasStory) => {
                                            if (hasStory && onViewStories) {
                                                onViewStories();
                                                return;
                                            }
                                            if (onVisitHandle) onVisitHandle(profileHandle);
                                            else onVisitProfile?.();
                                        }}
                                        onHasStoryChange={setHeaderHasStory}
                                        onOverflowPress={onOverflowPress}
                                        menuAnchorRef={profileMenuAnchorRef}
                                    />
                                </View>
                            ) : (
                            <LinearGradient
                                pointerEvents="none"
                                collapsable={false}
                                colors={['#000000', 'rgba(0, 0, 0, 0)']}
                                start={{ x: 0.5, y: 0 }}
                                end={{ x: 0.5, y: 1 }}
                                style={styles.postcardHeaderFade}
                            />
                            )}
                            {isClientUploading ? (
                                <View style={FEED_CARD_UPLOAD_OVERLAY} pointerEvents="none">
                                    <ActivityIndicator size="large" color="#FFFFFF" />
                                    <Text style={FEED_CARD_UPLOAD_TITLE}>Posting…</Text>
                                    <Text style={FEED_CARD_UPLOAD_SUBTITLE}>Preparing your post</Text>
                                </View>
                            ) : null}
                            {isClientUploadFailed ? (
                                <View style={FEED_CARD_UPLOAD_OVERLAY}>
                                    <Icon name="alert-circle-outline" size={ox(28)} color="#FCA5A5" />
                                    <Text style={FEED_CARD_UPLOAD_TITLE}>Post failed</Text>
                                    <Text style={FEED_CARD_UPLOAD_SUBTITLE} numberOfLines={2}>
                                        {post.clientUploadError || 'Could not post. Tap to dismiss.'}
                                    </Text>
                                </View>
                            ) : null}

                            {hasTaggedUsers ? (
                                <FeedTaggedMediaBadge
                                    count={post.taggedUsers!.length}
                                    onPress={() => onOpenTaggedSheet?.()}
                                />
                            ) : null}
                            {carouselThumbItems.length > 1 && carouselResumeReady ? (
                                <FeedMediaCarouselThumbs
                                    items={carouselThumbItems}
                                    post={post}
                                    activeIndex={carouselIndex}
                                    onSelect={chooseCarouselSlide}
                                    onShare={() => {
                                        void onShare();
                                    }}
                                />
                            ) : null}
                            {showVideoMuteOnMedia &&
                            (carouselThumbItems.length <= 1 || carouselResumeReady) &&
                            currentFeedSlideIsVideo(post, carouselIndex) &&
                            !isClientUploading ? (
                                <Pressable
                                    style={styles.feedMuteButton}
                                    onPress={() => {
                                        videoMediaRef.current?.toggleVideoMute();
                                    }}
                                    hitSlop={10}
                                    accessibilityRole="button"
                                    accessibilityLabel={feedVideoMuted ? 'Unmute video' : 'Mute video'}
                                >
                                    <Icon
                                        name={feedVideoMuted ? 'volume-mute' : 'volume-high'}
                                        size={13}
                                        color="#FFFFFF"
                                    />
                                </Pressable>
                            ) : null}
                        </View>
                    ) : null}

                    {hasFeedMedia ? (
                        <FeedPostNewsTicker post={post} carouselIndex={carouselIndex} pauseWhenOffScreen />
                    ) : null}

                    {hasFeedMedia ? (
                        <View
                            style={[
                                styles.mediaEngagementBelow,
                                (isClientUploading || isClientUploadFailed) &&
                                    FEED_CARD_ENGAGEMENT_BAR_DIMMED,
                            ]}
                        >
                            <FeedEngagementRow
                                likeButtonRef={likeButtonRef}
                                likes={effectiveLikes}
                                comments={post.stats.comments}
                                shares={post.stats.shares}
                                reclips={post.stats.reclips}
                                views={post.stats.views}
                                userLiked={effectiveLiked}
                                userReclipped={post.userReclipped}
                                isSaved={post.isBookmarked}
                                boosted={Boolean(post.isBoosted)}
                                onLike={handleFeedLike}
                                onLikesPress={() => {
                                    if (post.stats.likes > 0) onOpenLikesSheet?.();
                                }}
                                onComment={onComment}
                                onShareToStories={() => onShareToStories?.()}
                                onReclip={!cannotReclipOwn ? () => { void onReclip(); } : undefined}
                                reclipDisabled={cannotReclipOwn}
                                onSave={() => {
                                    void onBookmark();
                                }}
                                onShare={() => {
                                    void onShare();
                                }}
                                showShare
                                showReclip
                                showSaveLabel={false}
                                splitSaveRight
                                tone="feed"
                            />
                        </View>
                    ) : null}

                </View>
                </>
            )}

            {!textOnlyPost &&
            hasFeedMedia &&
            (displayCaption.length > 0 || Boolean(learnMoreUrl) || Boolean(post.isBoosted)) ? (
                <View style={FEED_CARD_CAPTION_PADDING}>
                    {displayCaption.length > 0 ? (
                        <Pressable
                            onPress={onPostPress}
                            disabled={!onPostPress}
                            accessibilityRole="button"
                            accessibilityLabel="Open post"
                        >
                            <FeedCaptionText
                                caption={displayCaption}
                                onHandlePress={(handle) => {
                                    if (onVisitHandle) onVisitHandle(handle);
                                    else onVisitProfile?.();
                                }}
                            />
                        </Pressable>
                    ) : null}
                    {post.isBoosted ? (
                        <View
                            style={[
                                styles.promotedMeta,
                                displayCaption.length > 0 ? styles.promotedMetaAfterCaption : null,
                            ]}
                        >
                            <PromotedBadge compact />
                        </View>
                    ) : null}
                    {learnMoreUrl && !post.isBoosted ? (
                        <View style={{ marginTop: displayCaption.length > 0 ? 10 : 0 }}>
                            <FeedLearnMoreSticker
                                align="start"
                                size="compact"
                                onPress={() => setLearnMoreOpen(true)}
                            />
                        </View>
                    ) : null}
                    {showPromotedCta ? (
                        <Pressable
                            style={styles.promotedCta}
                            onPress={() => {
                                if (onVisitHandle) onVisitHandle(profileHandle);
                                else onVisitProfile?.();
                            }}
                            accessibilityRole="button"
                            accessibilityLabel="View profile"
                        >
                            <Text style={styles.promotedCtaText}>View profile</Text>
                            <Icon name="chevron-forward" size={16} color="#FFFFFF" />
                        </Pressable>
                    ) : null}
                    <InAppLinkBrowserSheet
                        visible={learnMoreOpen}
                        url={learnMoreUrl}
                        onClose={() => setLearnMoreOpen(false)}
                    />
                </View>
            ) : null}

            {post.bannerText ? <FeedNewsTicker text={post.bannerText} /> : null}

            {/* Profile quick actions menu (Visit profile / Follow-Unfollow / View stories) */}
            <FeedPostProfileQuickMenu
                visible={profileMenuVisible}
                anchor={profileMenuAnchor}
                profileHandle={profileHandle}
                isCurrentUser={menuSubjectIsViewer}
                isMutualFollow={isReclip ? false : isMutualFollow}
                hasStory={headerHasStory}
                isFollowing={authorFollowing}
                isRequested={isRequested}
                onClose={closeProfileMenu}
                onVisitProfile={() => {
                    if (onVisitHandle) onVisitHandle(profileHandle);
                    else onVisitProfile?.();
                }}
                onFollow={onFollow}
                onViewStories={onViewStories ? () => onViewStories() : undefined}
                onMessage={
                    onOpenDM
                        ? (handle) => {
                              const target = (handle || profileHandle || post.userHandle || '').trim();
                              closeProfileMenu();
                              if (!target) return;
                              // Let the Quick Actions modal unmount before the docked
                              // composer animates in, so the two layers never stack.
                              setTimeout(() => onOpenDM(target, String(post.id), true), 180);
                          }
                        : undefined
                }
onBlock={onBlockUser}
                  onReport={onReportUser}
              />
          </View>
        </View>
    );
}, (prev, next) => {
    const a = prev.post;
    const b = next.post;
    return (
        a.id === b.id &&
        a.userLiked === b.userLiked &&
        a.isBookmarked === b.isBookmarked &&
        a.isFollowing === b.isFollowing &&
        a.authorFollowsYou === b.authorFollowsYou &&
        (a as { isFollowRequested?: boolean }).isFollowRequested ===
            (b as { isFollowRequested?: boolean }).isFollowRequested &&
        a.stats.likes === b.stats.likes &&
        a.stats.comments === b.stats.comments &&
        // Views bump alone must NOT remount the card — recordFeedView patches pages
        // while an MP4 is playing and that re-render/shuttered ExoPlayer in Following.
        a.stats.reclips === b.stats.reclips &&
        a.userReclipped === b.userReclipped &&
        a.stats.shares === b.stats.shares &&
        a.mediaUrl === b.mediaUrl &&
        a.mediaType === b.mediaType &&
        // Dimension-only updates MUST break the memo: a width/height/aspectRatio
        // arriving for the same post (or for the active carousel slide, via
        // mediaItemsEqual below) changes the card's height even when every
        // engagement field is identical. `data` carries the new post object;
        // without these checks the comparator would skip the re-render.
        a.width === b.width &&
        a.height === b.height &&
        a.aspectRatio === b.aspectRatio &&
        a.videoPosterUrl === b.videoPosterUrl &&
        a.templateId === b.templateId &&
        a.text === b.text &&
        a.caption === b.caption &&
        a.captionText === b.captionText &&
        a.imageText === b.imageText &&
        a.linkUrl === b.linkUrl &&
        a.sourceUrl === b.sourceUrl &&
        a.locationLabel === b.locationLabel &&
        a.venue === b.venue &&
        a.landmark === b.landmark &&
        textStylesEqual(a.textStyle, b.textStyle) &&
        a.isBoosted === b.isBoosted &&
        a.originalUserHandle === b.originalUserHandle &&
        prev.isCurrentUser === next.isCurrentUser &&
        prev.isVideoActive === next.isVideoActive &&
        prev.immediateVideoSurface === next.immediateVideoSurface &&
        prev.feedVideoMuted === next.feedVideoMuted &&
        prev.suspendNativeVideo === next.suspendNativeVideo &&
        prev.holdNativeVideo === next.holdNativeVideo &&
        prev.viewerHandle === next.viewerHandle &&
        Boolean(prev.onOpenDM) === Boolean(next.onOpenDM) &&
        a.clientUploadStatus === b.clientUploadStatus &&
        a.clientUploadError === b.clientUploadError &&
        a.clientLocalMediaUri === b.clientLocalMediaUri &&
        mediaItemsEqual(a.mediaItems, b.mediaItems) &&
        stringArraysEqual(a.taggedUsers, b.taggedUsers) &&
        stringArraysEqual(a.tags, b.tags) &&
        a.bannerText === b.bannerText &&
        stickersEqual(a.stickers, b.stickers)
    );
});

export { FeedCard };

/**
 * Measured media sizes live at MODULE scope, not in per-cell state.
 *
 * A FlatList cell that unmounts (windowing / Android removeClippedSubviews) discards its
 * local state. When it remounts, the media box previously fell back to RATIO_FALLBACK, the
 * video re-measured on `onLoad`, and the card resized at the exact moment playback began —
 * pushing every row below it and snapping the scroll offset by whole posts. Hoisting the
 * measurement keyed by `postId:slideIndex` means a recycled cell remounts at the SAME
 * height it had when it unloaded, so no row below ever moves, and a mixed-orientation
 * carousel never inherits a sibling slide's size. API dimensions still win on first
 * render; this cache only fills the gap for posts that predate the dimensions columns
 * or for local/demo uploads. The live card additionally adopts a measurement the moment
 * it lands (see `measuredMedia` in FeedCard) — the cache is the remount seed, not the
 * only path to the correct height.
 */
const measuredMediaSizeByPostId = new Map<string, { width: number; height: number }>();
const measuredMediaSizeListeners = new Set<() => void>();

function rememberMeasuredMediaSize(
    key: string,
    size: { width: number; height: number },
): void {
    const prev = measuredMediaSizeByPostId.get(key);
    if (prev && prev.width === size.width && prev.height === size.height) return;
    measuredMediaSizeByPostId.set(key, size);
    measuredMediaSizeListeners.forEach((fn) => fn());
}

function subscribeMeasuredMediaSize(listener: () => void): () => void {
    measuredMediaSizeListeners.add(listener);
    return () => {
        measuredMediaSizeListeners.delete(listener);
    };
}

const posterSizeRequestedKeys = new Set<string>();

function seedMeasuredMediaSizeFromPoster(
    postId: string,
    slideIndex: number,
    poster: string,
): void {
    const key = `${postId}:${slideIndex}`;
    if (measuredMediaSizeByPostId.has(key) || posterSizeRequestedKeys.has(key)) return;
    posterSizeRequestedKeys.add(key);
    Image.getSize(
        poster,
        (width, height) => {
            if (intrinsicRatio(width, height) == null) return;
            rememberMeasuredMediaSize(key, { width, height });
        },
        () => {},
    );
}

/**
 * Mirrors `feedScrollingRef` for FeedCard cells (same file, no pause side-effects).
 * ALL `naturalSize` frame-height changes (grow and shrink) are deferred until settle
 * so the list does not jump mid-drag or mid-fling. After a card has been on screen,
 * FeedCard keeps that painted height even across settle.
 */
let feedListIsScrolling = false;
const feedListScrollSettleListeners = new Set<() => void>();

function setFeedListIsScrolling(next: boolean): void {
    if (feedListIsScrolling === next) return;
    feedListIsScrolling = next;
    if (!next) {
        feedListScrollSettleListeners.forEach((fn) => fn());
    }
}

function subscribeFeedListScrollSettle(listener: () => void): () => void {
    feedListScrollSettleListeners.add(listener);
    return () => {
        feedListScrollSettleListeners.delete(listener);
    };
}

type FeedListRow =
    | { kind: 'post'; post: Post }
    | { kind: 'ad'; ad: Ad }
    | { kind: 'local_business'; posts: Post[]; pinnedPaidPostId?: string }
    | { kind: 'suggested_places'; bundleKey: string; suggestions: PlaceMatchedPost[] }
    | { kind: 'stories24'; id: string }
    | { kind: 'stories24_divider'; id: string }
    | { kind: 'stories_promo'; id: string }
    | { kind: 'interests'; id: string }
    | { kind: 'suggested_follower'; suggestion: SuggestedFollowerSuggestion };

/**
 * Cold-start autoplay may only claim the opening POST. The 60% viewability test
 * can miss a first video under the Stories rail, but a text or still first card
 * must not hand audio to the next MP4 while that card is the one in view.
 */
function openingPostVideoIdForColdStart(rows: FeedListRow[]): string | null {
    for (const row of rows) {
        if (row.kind !== 'post') continue;
        return postHasVideoMedia(row.post) ? String(row.post.id) : null;
    }
    return null;
}

/**
 * Closest upcoming video post AFTER `primaryPostId` in the flattened feed rows.
 *
 * Strict cap of ONE neighbor: byte-range warming stays on a single upcoming clip.
 * Returns [] when the primary is unknown or nothing video follows.
 */
function nextPreloadNeighborIds(rows: FeedListRow[], primaryPostId: string | null): string[] {
    if (!primaryPostId) return [];
    const idx = rows.findIndex(
        (row) => row.kind === 'post' && String(row.post.id) === String(primaryPostId),
    );
    if (idx < 0) return [];
    for (let i = idx + 1; i < rows.length; i++) {
        const row = rows[i];
        if (row.kind !== 'post') continue;
        if (!postHasVideoMedia(row.post)) continue;
        return [String(row.post.id)];
    }
    return [];
}

/** Video posts among ids that have any pixel on screen (1% tracker). */
function onScreenVideoPostIds(rows: FeedListRow[], onScreenIds: string[]): string[] {
    if (!onScreenIds.length) return [];
    const wanted = new Set(onScreenIds.map(String));
    const ids: string[] = [];
    for (const row of rows) {
        if (row.kind !== 'post') continue;
        const id = String(row.post.id);
        if (!wanted.has(id)) continue;
        if (!postHasVideoMedia(row.post)) continue;
        ids.push(id);
    }
    return ids;
}

/**
 * When the 60% / coverage test misses every MP4, pick the on-screen video nearest
 * the currently qualifying post. Tall cards and mixed still+video viewports often
 * leave a clip the user is looking at below the autoplay threshold.
 */
function fallbackOnScreenVideoId(
    rows: FeedListRow[],
    onScreenIds: string[],
    anchorPostId: string | null,
    goingDown: boolean = true,
): string | null {
    const videos = onScreenVideoPostIds(rows, onScreenIds);
    if (!videos.length) return null;
    if (videos.length === 1) return videos[0];
    // Scrolling down must land on the incoming clip. Picking the top-most /
    // previous video left the on-screen MP4 frozen while the last clip kept audio.
    if (!anchorPostId) return goingDown ? videos[videos.length - 1] : videos[0];
    const indexOf = (id: string) =>
        rows.findIndex((row) => row.kind === 'post' && String(row.post.id) === String(id));
    const anchorIdx = indexOf(String(anchorPostId));
    if (anchorIdx < 0) return goingDown ? videos[videos.length - 1] : videos[0];
    const directed = videos.filter((id) => {
        const idx = indexOf(id);
        return goingDown ? idx >= anchorIdx : idx <= anchorIdx;
    });
    if (directed.length) return goingDown ? directed[directed.length - 1] : directed[0];
    return goingDown ? videos[videos.length - 1] : videos[0];
}

function feedPostIdIsOnScreen(
    postId: string | null,
    onScreenIds: string[],
    partialIds: string[],
): boolean {
    if (!postId) return false;
    const id = String(postId);
    return onScreenIds.includes(id) || partialIds.includes(id);
}

function FeedScreen({ navigation, route }: { navigation?: any; route?: any }) {
    const { user, login } = useAuth();
    const userId = user?.id ?? 'anon';
    const isFeedFocused = useIsFocused();
    /** FlatList under Passport/AvatarCreator can still fire viewability after Auth updates. */
    const isFeedFocusedRef = useRef(isFeedFocused);
    isFeedFocusedRef.current = isFeedFocused;
    const [scenesViewerActive, setScenesViewerActiveState] = useState(() => isScenesViewerActive());
    useEffect(() => {
        // Keep feed ExoPlayer dead for the whole Scenes session (focus blur is unreliable).
        return subscribeScenesViewerActive((active) => {
            setScenesViewerActiveState(active);
            if (active) {
                activeVideoPostIdRef.current = null;
                setActiveFeedVideoPostId(null);
                setFeedAudioFocusPostId(null);
                setFeedPreloadPostIds([]);
            }
        });
    }, []);
    const defaultLocal = user?.local || 'Finglas';
    const defaultNational = user?.national || 'Ireland';
    const defaultRegional = user?.regional || 'Dublin';

    const [active, setActive] = useState<Tab>(defaultNational);
    const [pages, setPages] = useState<Post[][]>([]);
    const feedContentPrefsRef = useRef<FeedContentPrefs>({
        mutedHandles: new Set(),
        blockedHandles: new Set(),
        hiddenPostIds: new Set(),
        notInterestedPostIds: new Set(),
    });

    // Suppress duplicate Promoted banners on organic posts: paid placements are delivered
    // via paidSlotPosts (blendPaidFeedRows) with their own Promoted badge, so organic rows
    // should not be cross-tier stamped by getAllActiveBoostLabels().
    const applySponsoredLabels = useCallback(async () => {
        /* no-op: paid slots are owned by fetchPaidDelivery / blendPaidFeedRows */
    }, []);

    useEffect(() => {
        const sub = DeviceEventEmitter.addListener(
            'boostActivated',
            (payload: { postId?: string; feedType?: 'local' | 'regional' | 'national' }) => {
                void applySponsoredLabels();
                const postId = payload?.postId ? String(payload.postId) : '';
                if (!postId) return;
                setPages((prev) =>
                    prev.map((page) =>
                        page.map((p) =>
                            String(p.id) === postId
                                ? {
                                      ...p,
                                      isBoosted: true,
                                      boostFeedType: payload.feedType ?? p.boostFeedType ?? 'regional',
                                  }
                                : p,
                        ),
                    ),
                );
            },
        );
        return () => sub.remove();
    }, [applySponsoredLabels]);

    useEffect(() => {
        const sub = DeviceEventEmitter.addListener(BOOST_STATUS_REFRESH_EVENT, () => {
            void applySponsoredLabels();
        });
        return () => sub.remove();
    }, [applySponsoredLabels]);

    useEffect(() => {
        const rewrite = (h: string | undefined, oldNorm: string, nextHandle: string) => {
            if (!h) return h;
            return String(h).replace(/^@/, '').trim().toLowerCase() === oldNorm ? nextHandle : h;
        };
        const sub = DeviceEventEmitter.addListener(
            'userHandleChanged',
            (payload: { oldHandle?: string; newHandle?: string }) => {
                const oldNorm = String(payload?.oldHandle || '')
                    .replace(/^@/, '')
                    .trim()
                    .toLowerCase();
                const nextHandle = String(payload?.newHandle || '').replace(/^@/, '').trim();
                if (!oldNorm || !nextHandle) return;
                setPages((prev) =>
                    prev.map((page) =>
                        page.map((p) => ({
                            ...p,
                            userHandle: rewrite(p.userHandle, oldNorm, nextHandle) || p.userHandle,
                            originalUserHandle: p.originalUserHandle
                                ? rewrite(p.originalUserHandle, oldNorm, nextHandle) || p.originalUserHandle
                                : p.originalUserHandle,
                        })),
                    ),
                );
            },
        );
        return () => sub.remove();
    }, []);

    useFocusEffect(
        useCallback(() => {
            void applySponsoredLabels();
        }, [applySponsoredLabels]),
    );
    const [cursor, setCursor] = useState<string | number | null>(0);
    const [initialLoading, setInitialLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    /** Synchronous lock so two onEndReached in one frame cannot both pass the loadingMore state guard. */
    const loadingMoreRef = useRef(false);
    const [end, setEnd] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const [refreshSource, setRefreshSource] = useState<'pull' | 'home_retap' | 'manual' | null>(null);
    const storyViewedVersion = useSyncExternalStore(subscribeStoryViewed, getStoryViewedVersion);
    const [showFollowingFeed, setShowFollowingFeed] = useState(false);
    const [customLocation, setCustomLocation] = useState<string | null>(null);
    const [customLocationLabel, setCustomLocationLabel] = useState<string | null>(null);
    const [customLocationPlaceId, setCustomLocationPlaceId] = useState<string | null>(null);
    const [customFilterType, setCustomFilterType] = useState<'location' | 'venue' | 'landmark' | null>(null);
    const [customParentFilter, setCustomParentFilter] = useState<string | null>(null);
    const [customFeedScope, setCustomFeedScope] = useState<'local' | 'regional' | 'national' | null>(null);
    const [locationAlertOn, setLocationAlertOn] = useState(false);
    const [locationAlertBusy, setLocationAlertBusy] = useState(false);
    /** Keeps the place-scan radar up for PLACE_SCAN_MIN_MS after each place open. */
    const [placeScanHold, setPlaceScanHold] = useState(false);
    const placeScanTokenRef = useRef(0);
    const [imageFullscreenPost, setImageFullscreenPost] = useState<Post | null>(null);
    const [imageFullscreenStartIndex, setImageFullscreenStartIndex] = useState(0);
    /**
     * Feed card whose native Video surface is kept mounted (paused) while a full-screen
     * viewer route (Scenes / ImageFullscreen) covers the feed. Without this the ExoPlayer
     * is torn down on open and reallocated on return, so the MP4 restarted from 0. Set on
     * open, cleared when Feed regains focus.
     */
    const [heldVideoPostId, setHeldVideoPostId] = useState<string | null>(null);
    /**
     * Full-screen overlays only (Scenes / image fullscreen). Tab blur (Boost / Search)
     * must NOT unmount TextureViews — that leaves a black box and stuttering remount on
     * return. Tab blur pauses via cleared audio focus while the settled surface stays up.
     * Comments-sheet suspend is owned by feedOverlayStoreNative (FeedPostMedia subscribes).
     */
    const feedPlaybackCovered =
        scenesViewerActive || Boolean(imageFullscreenPost);
    const feedNativeVideoSuspended = feedPlaybackCovered;
    const [shareToStoriesPost, setShareToStoriesPost] = useState<Post | null>(null);
    /** Which confirm card is still waiting. Cleared once the viewer shares or cancels. */
    const shareConfirmPostIdRef = useRef<string | null>(null);
    const [feedGazetteerAlert, setFeedGazetteerAlert] = useState<{
        title: string;
        message: string;
        icon?: 'alert' | 'success' | 'info';
    } | null>(null);
    const [reclipConfirmPost, setReclipConfirmPost] = useState<Post | null>(null);
    const [unreadCount, setUnreadCount] = useState(0);
    const [hasInbox, setHasInbox] = useState(false);
    const insets = useSafeAreaInsets();
    const { width: feedListWindowWidth } = useWindowDimensions();
    const feedListCardWidth = safePositiveLayoutNumber(feedListWindowWidth, 360);
    const feedListCardWidthRef = useRef(feedListCardWidth);
    feedListCardWidthRef.current = feedListCardWidth;
    const feedListPaddingTopRef = useRef(0);
    feedListPaddingTopRef.current = insets.top + FEED_PINNED_CHROME_CONTENT_HEIGHT;
    const [reloadTick, setReloadTick] = useState(0);
    const [boostSheetPost, setBoostSheetPost] = useState<Post | null>(null);
    const [likesSheetPost, setLikesSheetPost] = useState<Post | null>(null);
    const [taggedSheetPost, setTaggedSheetPost] = useState<Post | null>(null);
    /** Local overrides keyed by post id so bookmark rail matches collections without refetching whole feed. */
    const [savedByPostId, setSavedByPostId] = useState<Record<string, boolean>>({});
    const savedByPostIdRef = useRef(savedByPostId);
    savedByPostIdRef.current = savedByPostId;
    const [overflowVisible, setOverflowVisible] = useState(false);
    const [overflowPost, setOverflowPost] = useState<Post | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<{ id: string; handle: string } | null>(null);
    const [editPost, setEditPost] = useState<Post | null>(null);
    const [saveModalPost, setSaveModalPost] = useState<Post | null>(null);
    const [removeSavedPost, setRemoveSavedPost] = useState<Post | null>(null);
    const [qrPost, setQrPost] = useState<Post | null>(null);
    const [createGroupOpen, setCreateGroupOpen] = useState(false);
    const [inviteGroupHandle, setInviteGroupHandle] = useState<string | null>(null);
    const [overflowSaved, setOverflowSaved] = useState(false);
    const [overflowNotify, setOverflowNotify] = useState(false);
    const activeVideoPostIdRef = useRef<string | null>(null);
    const [feedAutoplayAllowed, setFeedAutoplayAllowed] = useState(true);
    const [feedVideoMuted, setFeedVideoMuted] = useState(true);
    const [pendingUploadTick, setPendingUploadTick] = useState(0);
    const [ads, setAds] = useState<Ad[]>([]);
    const [online, setOnline] = useState(true);
    const [suggestedPlacesPrefs, setSuggestedPlacesPrefs] = useState({
        dismissAll: false,
        dismissedBundles: [] as string[],
        includePosterLocale: false,
    });
    const [businessLastShown, setBusinessLastShown] = useState<Record<string, number>>({});
    const [hiddenBusinesses, setHiddenBusinesses] = useState<Set<string>>(new Set());
    const [likedBusinesses, setLikedBusinesses] = useState<Set<string>>(new Set());
    const [businessStripEligible, setBusinessStripEligible] = useState(false);
    const [paidSlotPosts, setPaidSlotPosts] = useState<Post[]>([]);
    const [promotedLocalBusinesses, setPromotedLocalBusinesses] = useState<Post[]>([]);
    const sponsoredStoryHoldRef = useRef<Stories24RailItem | null>(null);
    const sponsoredBusinessMarkedRef = useRef<string | null>(null);
    const businessStripMarkedRef = useRef(false);
    const [serverPlaceSuggestions, setServerPlaceSuggestions] = useState<PlaceMatchedPost[] | undefined>(
        undefined,
    );
    const [placeFeedbackRevision, setPlaceFeedbackRevision] = useState(0);
    const [interestsDraft, setInterestsDraft] = React.useState<string[]>([]);
    const [interestsSaving, setInterestsSaving] = React.useState(false);
    const [interestsCardDismissed, setInterestsCardDismissed] = React.useState(false);
    const [onboardingDismissed, setOnboardingDismissed] = React.useState<boolean | null>(null);
    const [suggestedFollowerDismissed, setSuggestedFollowerDismissed] = React.useState(false);
    const [hiddenFollowerHandles, setHiddenFollowerHandles] = React.useState<Set<string>>(new Set());
    const [stories24Items, setStories24Items] = React.useState<Stories24RailItem[]>([]);
    const [stories24Loading, setStories24Loading] = React.useState<boolean>(() => Boolean(user?.id));
    const stories24LoadedUserRef = React.useRef<string | null>(null);
    const stories24ReqGenRef = React.useRef(0);
    const [addToStoryOpen, setAddToStoryOpen] = useState(false);
    const [stories24CollapsePayload, setStories24CollapsePayload] =
        React.useState<Stories24RailReturnPayload | null>(null);
    /** Incoming live drops that arrived while the list was scrolled away from top. */
    const [liveDropBadge, setLiveDropBadge] = useState(0);
    const stories24RailRef = React.useRef<Stories24FeedRailHandle>(null);
    const flatListRef = useRef<FlatList<FeedListRow>>(null);
    const feedScrollYRef = useRef(0);
    const feedViewportHeightRef = useRef<number>(Dimensions.get('window').height);
    /** Gate was released at rest; ignore throttled trailing onScroll at the same offset. */
    const feedScrollRestingRef = useRef(false);
    const feedScrollRestOffsetRef = useRef(0);
    /** Measured flattened-row heights, keyed so a recycle cannot inherit a neighbour. */
    const feedListRowHeightByKeyRef = useRef(new Map<string, number>());
    /** Monotonic version incremented whenever measured heights change so O(1) prefix sums stay fresh. */
    const feedListRowHeightVersionRef = useRef(0);
    const feedListPrefixLayoutCacheRef = useRef<{
        rows: FeedListRow[] | null;
        cardWidth: number;
        headerOffset: number;
        heightVersion: number;
        layout: FeedListRowPrefixLayout;
    }>({
        rows: null,
        cardWidth: 0,
        headerOffset: 0,
        heightVersion: -1,
        layout: { offsets: [], lengths: [] },
    });
    const getFeedListPrefixLayout = (
        rows: FeedListRow[],
        cardWidth: number,
        headerOffset: number,
    ): FeedListRowPrefixLayout => {
        const cache = feedListPrefixLayoutCacheRef.current;
        const heightVersion = feedListRowHeightVersionRef.current;
        if (
            cache.rows === rows &&
            cache.cardWidth === cardWidth &&
            cache.headerOffset === headerOffset &&
            cache.heightVersion === heightVersion
        ) {
            return cache.layout;
        }
        const layout = buildFeedListRowPrefixLayout(
            rows,
            feedListRowHeightByKeyRef.current,
            cardWidth,
            headerOffset,
        );
        feedListPrefixLayoutCacheRef.current = {
            rows,
            cardWidth,
            headerOffset,
            heightVersion,
            layout,
        };
        return layout;
    };
    const FEED_PIN_DEBUG_LOGS = Boolean(
        (globalThis as { __FEED_PIN_DEBUG_LOGS__?: boolean }).__FEED_PIN_DEBUG_LOGS__,
    );
    const feedLastContentHeightRef = useRef(0);
    const scrollFeedToOffset = useCallback(
        (tag: string, params: { offset: number; animated?: boolean }) => {
            if (FEED_PIN_DEBUG_LOGS) {
                console.log(
                    `[FEED_JUMP] call=scrollToOffset:${tag} cur=${Math.round(feedScrollYRef.current)} target=${Math.round(params.offset)} anim=${params.animated ? 1 : 0} finger=${feedFingerDownRef.current ? 1 : 0} scrolling=${feedScrollingRef.current ? 1 : 0}`,
                );
            }
            flatListRef.current?.scrollToOffset(params);
        },
        [],
    );
    const scrollFeedToIndex = useCallback(
        (tag: string, params: { index: number; animated?: boolean; viewPosition?: number }) => {
            if (FEED_PIN_DEBUG_LOGS) {
                console.log(
                    `[FEED_JUMP] call=scrollToIndex:${tag} cur=${Math.round(feedScrollYRef.current)} target=idx:${params.index} anim=${params.animated ? 1 : 0} finger=${feedFingerDownRef.current ? 1 : 0} scrolling=${feedScrollingRef.current ? 1 : 0}`,
                );
            }
            flatListRef.current?.scrollToIndex(params);
        },
        [],
    );
    /** Keys from the previous flattened list, so a late-inserted card is not treated as already spaced. */
    const feedListSeenKeysRef = useRef(new Set<string>());
    const feedListPrevRowsRef = useRef<FeedListRow[]>([]);
    const feedListHeaderHeightRef = useRef(0);
    /** Height growth above the viewport that arrived while a thumb was on the list. */
    const feedLayoutPendingDeltaRef = useRef(0);
    /** Last mid-feed cards that actually painted, so a later page cannot swap their identity. */
    const feedShownSuggestedFollowerRef = useRef<SuggestedFollowerSuggestion | null>(null);
    const feedShownPreviewPlacesRef = useRef<PlaceMatchedPost[]>([]);
    const feedShownInterestsCardRef = useRef(false);
    /** After the first page of posts paints, do not inject new cards above the reader. */
    const feedPaintedPostRowsRef = useRef(false);
    const resetFeedListLayoutBookkeeping = () => {
        feedListRowHeightByKeyRef.current = new Map();
        feedListRowHeightVersionRef.current += 1;
        feedListSeenKeysRef.current = new Set();
        feedListPrevRowsRef.current = [];
        feedLayoutPendingDeltaRef.current = 0;
        feedShownSuggestedFollowerRef.current = null;
        feedShownPreviewPlacesRef.current = [];
        feedShownInterestsCardRef.current = false;
        feedPaintedPostRowsRef.current = false;
    };
    const feedInsertOffsetAfterPostCount = (rows: FeedListRow[], postCount: number) => {
        let seen = 0;
        for (let i = 0; i < rows.length; i += 1) {
            if (rows[i]?.kind !== 'post') continue;
            seen += 1;
            if (seen === postCount) {
                return feedListRowOffset(
                    rows,
                    i + 1,
                    feedListRowHeightByKeyRef.current,
                    feedListCardWidthRef.current,
                    feedListPaddingTopRef.current + feedListHeaderHeightRef.current,
                );
            }
        }
        return Number.POSITIVE_INFINITY;
    };
    /** True once the viewport top has moved past the slot after this many posts. */
    const feedViewportPassedInsertAfterPost = (postCount: number) => {
        const rows = feedListPrevRowsRef.current;
        const y = feedScrollYRef.current;
        if (!(y > 8)) return false;
        // A fling to the shorts card is already well past posts 3 and 4, even if
        // a few earlier rows have not finished measuring.
        if (y > 900) return true;
        if (rows.length === 0) return false;
        return y + 2 >= feedInsertOffsetAfterPostCount(rows, postCount);
    };
    const rememberFeedListRowHeight = (
        item: FeedListRow,
        _index: number,
        layoutHeight: number,
        afterStoriesDivider: boolean,
    ) => {
        const h = feedListRowOuterHeight(item, layoutHeight, afterStoriesDivider);
        if (!(h > 0)) return;
        const key = feedListRowKey(item);
        const measured = feedListRowHeightByKeyRef.current;
        if (measured.get(key) !== h) {
            measured.set(key, h);
            feedListRowHeightVersionRef.current += 1;
        }
    };
    /**
     * Scroll offset captured when the next-page footer appears.
     * On Android, mounting that footer (and then the new rows) can make
     * VirtualizedList report a too-small content height for a frame and clamp
     * contentOffset to 0 — the feed jumps to the top. We put the offset back.
     */
    const loadMoreScrollAnchorRef = useRef<number | null>(null);
    /** True from touch-down until the finger lifts. Pagination must not steal that gesture. */
    const feedFingerDownRef = useRef(false);
    const pinScrollTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
    const clearPinScrollTimers = useCallback(() => {
        pinScrollTimersRef.current.forEach((timer) => clearTimeout(timer));
        pinScrollTimersRef.current = [];
    }, []);
    const pinFeedScrollSoon = useCallback((explicitY?: number | null) => {
        const y =
            explicitY ??
            (feedScrollRestingRef.current
                ? feedScrollRestOffsetRef.current
                : feedScrollYRef.current);
        if (FEED_PIN_DEBUG_LOGS) {
            console.log(
                `[FEEDPIN] pin y=${Math.round(y)} explicit=${explicitY != null ? Math.round(explicitY) : 'na'} rest=${feedScrollRestingRef.current ? 1 : 0} restY=${Math.round(feedScrollRestOffsetRef.current)} cur=${Math.round(feedScrollYRef.current)} finger=${feedFingerDownRef.current ? 1 : 0} scrolling=${feedScrollingRef.current ? 1 : 0} active=${activeVideoPostIdRef.current ?? 'none'}`,
            );
        }
        const apply = () => {
            if (feedFingerDownRef.current) {
                if (FEED_PIN_DEBUG_LOGS) {
                    console.log(`[FEEDPIN] skip-finger y=${Math.round(y)} cur=${Math.round(feedScrollYRef.current)}`);
                }
                return;
            }
            if (FEED_PIN_DEBUG_LOGS) {
                console.log(
                    `[FEEDPIN] apply y=${Math.round(y)} cur=${Math.round(feedScrollYRef.current)} restY=${Math.round(feedScrollRestOffsetRef.current)} rest=${feedScrollRestingRef.current ? 1 : 0}`,
                );
            }
            scrollFeedToOffset('pinFeedScrollSoon', { offset: y, animated: false });
        };
        clearPinScrollTimers();
        apply();
        requestAnimationFrame(() => {
            apply();
            requestAnimationFrame(apply);
        });
        // TextureView attach lands after the settle frame and can snap the offset
        // back onto the previous text-only card. Keep restoring through that attach.
        [80, 180, 320].forEach((ms) => {
            pinScrollTimersRef.current.push(setTimeout(apply, ms));
        });
    }, [clearPinScrollTimers, scrollFeedToOffset]);
    // Video handoff must not call scrollToOffset. Restoring the settle offset while the
    // TextureView mounts is what walked the Ireland feed back onto the previous card.
    const holdLoadMoreScrollAnchor = useCallback(() => {
        // scrollToOffset during an active drag cancels the gesture on Android, so the
        // list flickers and then ignores the finger. Correct a clamp-to-top once, after
        // the finger is up, and drop the anchor so it cannot loop.
        if (feedFingerDownRef.current) return;
        const y = loadMoreScrollAnchorRef.current;
        if (y == null || y < 80) return;
        loadMoreScrollAnchorRef.current = null;
        scrollFeedToOffset('holdLoadMoreScrollAnchor', { offset: y, animated: false });
    }, [scrollFeedToOffset]);
    /** One feed-level burst Modal — per-card Modal show/hide jumps FlatList on Android. */
    const [feedLikeBurst, setFeedLikeBurst] = useState<{ x: number; y: number; key: number } | null>(
        null,
    );
    const feedLikeBurstClearRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const showFeedLikeBurst = useCallback((windowX: number, windowY: number) => {
        const y = feedScrollYRef.current;
        setFeedLikeBurst({ x: windowX, y: windowY, key: Date.now() });
        pinFeedScrollSoon(y);
        if (feedLikeBurstClearRef.current) clearTimeout(feedLikeBurstClearRef.current);
        feedLikeBurstClearRef.current = setTimeout(() => {
            const pinY = feedScrollYRef.current;
            setFeedLikeBurst(null);
            pinFeedScrollSoon(pinY);
            feedLikeBurstClearRef.current = null;
        }, FEED_LIKE_LOCATION_BURST_MS + 80);
    }, [pinFeedScrollSoon]);
    useEffect(
        () => () => {
            if (feedLikeBurstClearRef.current) clearTimeout(feedLikeBurstClearRef.current);
        },
        [],
    );
    const flatForRenderRef = useRef<FeedListRow[]>([]);
    /** Scroll Y captured when opening Scenes — restored on return to avoid jump. */
    const scenesReturnScrollYRef = useRef<number | null>(null);
    /**
     * Overlay routes (Scenes / image fullscreen) blur the feed. Skip the quiet
     * focus-reload once so returning does not replace `pages` and jump the list.
     */
    const skipNextFocusReloadRef = useRef(false);
    const suppressFeedViewabilityRef = useRef(false);
    const pendingFeedScrollRestoreRef = useRef<number | null>(null);
    const pendingStories24CollapseRef = useRef<Stories24RailReturnPayload | null>(null);
    const feedLoadGenRef = useRef(0);
    /** Keeps freshly created posts visible if a force-refresh finishes after upload complete. */
    const recentCreatedPostsRef = useRef<Post[]>([]);
    /**
     * Just-published video that must own autoplay after insert. Viewability sticky
     * would otherwise keep the previous on-screen clip, and data patches never re-arm.
     */
    const pendingCreatedAutoplayIdRef = useRef<string | null>(null);
    const pendingCreatedAutoplayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pendingCreatedAutoplayRetryTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
    const armCreatedFeedPostAutoplayRef = useRef<(post: Post) => void>(() => {});
    const applyCompletedFeedPostRef = useRef<(tempId: string, createdPost: Post) => void>(() => {});
    const feedRetryBusyRef = useRef(false);
    const pagesRef = useRef<Post[][]>([]);
    const lastEngagementByIdRef = useRef(
        new Map<string, { stats: Post['stats']; userLiked?: boolean }>(),
    );
    const recordedFeedViewIdsRef = useRef(new Set<string>());
    const recordFeedViewRef = useRef<(postId: string) => void>(() => {});
    const feedFetchCtxRef = useRef({
        filter: 'ireland',
        viewerUserId: 'anon',
        viewerHandle: undefined as string | undefined,
        userLocal: 'Finglas',
        userRegional: 'Dublin',
        userNational: 'Ireland',
        parentFilter: null as string | null,
    });
    const reloadFeedFromStartRef = useRef<(opts?: { quiet?: boolean }) => Promise<void>>(
        async () => {},
    );
    const autoplayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastFeedAutoplayAtMsRef = useRef(0);
    const viewabilityConfigRef = useRef({
        // Coverage of the viewport, not percent of the item. Tall MP4 cards and a
        // still+video split often fail a 60%-of-item test while the clip fills the
        // screen, which left settle with video=none and a frozen poster.
        viewAreaCoveragePercentThreshold: 35,
        minimumViewTime: 20,
    });

    const feedScrollingRef = useRef(false);
    const feedScrollIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const feedVideoSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const armFeedScrollSettleRef = useRef<() => void>(() => {});
    const isScrollingToTopRef = useRef(false);
    const scrollTopFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const inFlightRefreshRef = useRef(false);
    const lastRefreshAtRef = useRef(0);
    const refreshSafetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const refreshMinVisibleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const refreshFeedRef = useRef<
        (opts: { source: 'pull' | 'home_retap' | 'manual'; showSpinner?: boolean }) => Promise<void>
    >(async () => {});
    const HOME_RETAP_COOLDOWN_MS = 700;
    const SCROLL_TOP_FALLBACK_MS = 450;
    const REFRESH_MIN_VISIBLE_MS = 1800;
    const REFRESH_SAFETY_TIMEOUT_MS = 28000;
    const FEED_VIDEO_SETTLE_DEBOUNCE_MS = 65;
    const clearFeedVideoSettleTimer = () => {
        if (feedVideoSettleTimerRef.current) {
            clearTimeout(feedVideoSettleTimerRef.current);
            feedVideoSettleTimerRef.current = null;
        }
    };
    const clearScrollTopFallbackTimer = useCallback(() => {
        if (scrollTopFallbackTimerRef.current) {
            clearTimeout(scrollTopFallbackTimerRef.current);
            scrollTopFallbackTimerRef.current = null;
        }
    }, []);
    const clearHomeTabSettleTimer = useCallback(() => {
        isScrollingToTopRef.current = false;
        clearScrollTopFallbackTimer();
    }, [clearScrollTopFallbackTimer]);
    const clearRefreshSafetyTimer = useCallback(() => {
        if (refreshSafetyTimerRef.current) {
            clearTimeout(refreshSafetyTimerRef.current);
            refreshSafetyTimerRef.current = null;
        }
    }, []);
    const clearRefreshMinVisibleTimer = useCallback(() => {
        if (refreshMinVisibleTimerRef.current) {
            clearTimeout(refreshMinVisibleTimerRef.current);
            refreshMinVisibleTimerRef.current = null;
        }
    }, []);

    useEffect(() => {
        return () => {
            clearHomeTabSettleTimer();
            clearRefreshSafetyTimer();
            clearRefreshMinVisibleTimer();
        };
    }, [
        clearHomeTabSettleTimer,
        clearRefreshMinVisibleTimer,
        clearRefreshSafetyTimer,
    ]);
    /** Offset at touch-down and whether the finger has actually displaced the list. */
    const feedScrollDragOriginRef = useRef(0);
    const feedScrollDragMovedRef = useRef(false);
    const lastViewableVideoPostIdRef = useRef<string | null>(null);
    const lastVisiblePostIdsRef = useRef<string[]>([]);
    const lastOnScreenPostIdsRef = useRef<string[]>([]);
    const lastPartialPostIdsRef = useRef<string[]>([]);
    const feedScrollGoingDownRef = useRef(true);
    /**
     * Live audio-focus id (may change mid-fling). Used only as a settle-time preload
     * anchor — never to publish neighbors while the list is moving.
     */
    const feedAudioFocusPostIdRef = useRef<string | null>(null);
    /** Throttle mid-drag / coast prefetch publishes (max one byte-range warm target). */
    const FEED_PRELOAD_WARM_THROTTLE_MS = 300;
    const lastPreloadWarmAtMsRef = useRef(0);
    const lastPreloadWarmIdRef = useRef<string | null>(null);
    const deferredNextPreloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    /** Video that was playing (or the video card under the overlay) — restore on overlay close. */
    const overlayResumeVideoPostIdRef = useRef<string | null>(null);

    const feedAutoplayPrefRef = useRef<FeedAutoplayPref>('always');

    const syncFeedAutoplayAllowed = useCallback(async (pref: FeedAutoplayPref) => {
        feedAutoplayPrefRef.current = pref;
        const allowed = await resolveFeedAutoplayAllowed(pref);
        setFeedAutoplayAllowed(allowed);
    }, []);

    useEffect(() => {
        let cancelled = false;
        void getFeedAutoplayPref().then((pref) => {
            if (cancelled) return;
            void syncFeedAutoplayAllowed(pref);
        });
        void (async () => {
            const muted = await getGlobalVideoMutedNative();
            if (!cancelled) setFeedVideoMuted(muted);
        })();
        const unsubPref = subscribeFeedAutoplayPref((pref) => {
            void syncFeedAutoplayAllowed(pref);
        });
        const unsubMute = subscribeGlobalVideoMuted(setFeedVideoMuted);
        const unsubNet = NetInfo.addEventListener((state) => {
            setOnline(Boolean(state.isConnected));
            void syncFeedAutoplayAllowed(feedAutoplayPrefRef.current);
        });
        void NetInfo.fetch().then((state) => setOnline(Boolean(state.isConnected)));
        return () => {
            cancelled = true;
            unsubPref();
            unsubMute();
            unsubNet();
        };
    }, [syncFeedAutoplayAllowed]);

    React.useEffect(() => {
        void loadSuggestedPlacesPrefs().then(setSuggestedPlacesPrefs);
        void hydrateVisitedFeedPlacesNative().then(() => {
            setPlaceFeedbackRevision((n) => n + 1);
        });
        const unsubVisited = subscribeVisitedFeedPlaces(() => {
            setPlaceFeedbackRevision((n) => n + 1);
        });
        void Promise.all([
            loadBusinessLastShown(),
            loadHiddenBusinesses(),
            loadLikedBusinesses(),
            loadBusinessStripEligible(),
        ]).then(([lastShown, hidden, liked, stripEligible]) => {
            setBusinessLastShown(lastShown);
            setHiddenBusinesses(hidden);
            setLikedBusinesses(liked);
            setBusinessStripEligible(stripEligible);
        });
        return () => {
            unsubVisited();
        };
    }, []);

    useFocusEffect(
        useCallback(() => {
            let active = true;
            void (async () => {
                const [rawPlaces, hidden, liked] = await Promise.all([
                    AsyncStorage.getItem('clips:suggestedPlacesDislikedPlaces'),
                    loadHiddenBusinesses(),
                    loadLikedBusinesses(),
                ]);
                if (!active) return;
                let places: string[] = [];
                try {
                    const parsed = rawPlaces ? JSON.parse(rawPlaces) : [];
                    places = Array.isArray(parsed) ? parsed.map((place) => String(place)) : [];
                } catch {
                    places = [];
                }
                setNativeDislikedPlaces(places);
                setHiddenBusinesses(hidden);
                setLikedBusinesses(liked);
                setPlaceFeedbackRevision((revision) => revision + 1);
            })();
            return () => {
                active = false;
            };
        }, []),
    );

    useFocusEffect(
        useCallback(() => {
            let active = true;
            // Sync first — mount shrink overlay in the same turn as Stories dismiss.
            const sync = takeStories24RailReturnSync();
            if (sync) {
                pendingStories24CollapseRef.current = null;
                setStories24CollapsePayload((prev) =>
                    prev && normalizeStories24Handle(prev.handle) === normalizeStories24Handle(sync.handle)
                        ? prev
                        : sync,
                );
                void AsyncStorage.removeItem(STORIES24_RAIL_RETURN_KEY).catch(() => {});
            }
            void (async () => {
                const [payload, scrollY] = await Promise.all([
                    sync ? Promise.resolve(null) : consumeStories24RailReturn(),
                    consumeStories24FeedScrollRestore(),
                ]);
                if (!active) return;
                if (payload) {
                    pendingStories24CollapseRef.current = null;
                    setStories24CollapsePayload((prev) =>
                        prev &&
                        normalizeStories24Handle(prev.handle) === normalizeStories24Handle(payload.handle)
                            ? prev
                            : payload,
                    );
                }
                if (scrollY != null) pendingFeedScrollRestoreRef.current = scrollY;
                // No rail shrink: put the reader back without scrolling the top rail on screen.
                if (scrollY != null && !payload && !sync) {
                    pendingFeedScrollRestoreRef.current = null;
                    requestAnimationFrame(() => {
                        scrollFeedToOffset('storiesReturnRestore', { offset: scrollY, animated: false });
                    });
                }
            })();
            return () => {
                active = false;
            };
        }, []),
    );

    const storiesRailFilter = 'following';
    const railFilter = storiesRailFilter ?? 'following';

    const reloadStoriesRail = React.useCallback(() => {
        if (!user?.id) {
            stories24ReqGenRef.current += 1;
            stories24LoadedUserRef.current = null;
            setStories24Items([]);
            setStories24Loading(false);
            return;
        }
        const requestUserId = user.id;
        const reqGen = ++stories24ReqGenRef.current;
        if (stories24LoadedUserRef.current !== requestUserId) {
            setStories24Loading(true);
        }
        void (async () => {
            try {
                const items = await buildStories24RailItems(
                    requestUserId,
                    user.handle,
                    user.avatarUrl,
                    railFilter,
                );
                let sponsored = sponsoredStoryHoldRef.current;
                try {
                    const rows = await fetchPaidDelivery('stories');
                    const winner = rows.find(
                        (row) => row.story?.id && row.story.handle && Number(row.boostId) > 0,
                    );
                    if (winner?.story) {
                        sponsored = {
                            handle: winner.story.handle,
                            title: winner.story.title || winner.story.handle,
                            thumb: winner.story.thumb || undefined,
                            avatarUrl: winner.story.avatarUrl || undefined,
                            storyId: winner.story.id,
                            boostId: Number(winner.boostId),
                            sponsored: true,
                        };
                        sponsoredStoryHoldRef.current = sponsored;
                    }
                } catch {
                    /* The organic rail still shows when delivery is unavailable. */
                }
                if (reqGen !== stories24ReqGenRef.current) return;
                const next = sponsored ? placeSponsoredStory(items, sponsored) : items;
                reviveStoryRingsForRailItems(next);
                setStories24Items(next);
            } finally {
                if (reqGen === stories24ReqGenRef.current) {
                    stories24LoadedUserRef.current = requestUserId;
                    setStories24Loading(false);
                }
            }
        })();
    }, [user?.id, user?.handle, user?.avatarUrl, railFilter]);

    const reloadStoriesRailRef = useRef(reloadStoriesRail);
    reloadStoriesRailRef.current = reloadStoriesRail;

    React.useEffect(() => {
        reloadStoriesRail();
        const pollMs = getStoriesRailPollMs();
        const interval = pollMs != null ? setInterval(reloadStoriesRail, pollMs) : null;
        const unsubRefresh = subscribeStoriesRefresh(reloadStoriesRail);
        return () => {
            if (interval) clearInterval(interval);
            unsubRefresh();
        };
    }, [reloadStoriesRail]);

    useFocusEffect(
        React.useCallback(() => {
            reloadStoriesRailRef.current();
        }, []),
    );

    React.useEffect(() => {
        void AsyncStorage.getItem(SUGGESTED_FOLLOWER_DISMISSED_KEY).then((v) => {
            if (v === '1') setSuggestedFollowerDismissed(true);
        });
        void AsyncStorage.getItem(SUGGESTED_FOLLOWER_HIDDEN_HANDLES_KEY).then((raw) => {
            try {
                setHiddenFollowerHandles(new Set(raw ? JSON.parse(raw) : []));
            } catch {
                setHiddenFollowerHandles(new Set());
            }
        });
    }, []);

    React.useEffect(() => {
        setInterestsDraft(user?.interests ?? []);
        setInterestsCardDismissed(false);
    }, [user?.id]);

    React.useEffect(() => {
        if (!user?.id) {
            setOnboardingDismissed(null);
            return;
        }
        void AsyncStorage.getItem(INTERESTS_ONBOARDING_DISMISSED_KEY).then((v) => {
            setOnboardingDismissed(v === '1');
        });
    }, [user?.id]);

    const feedAutoplayAllowedRef = useRef(feedAutoplayAllowed);
    feedAutoplayAllowedRef.current = feedAutoplayAllowed;

    const scenesViewerActiveRef = useRef(scenesViewerActive);
    scenesViewerActiveRef.current = scenesViewerActive;

    const imageFullscreenOpenRef = useRef(Boolean(imageFullscreenPost));
    imageFullscreenOpenRef.current = Boolean(imageFullscreenPost);

    /** Latest open post — the viewer's handlers read this so a fresh handler invocation
     *  always acts on the current post (the route screen holds them across renders). */
    const imageFullscreenPostRef = useRef<Post | null>(null);
    imageFullscreenPostRef.current = imageFullscreenPost;

    /** Id the fullscreen viewer was last opened for — guards deferred decoration work
     *  from bleeding into a newer open (or a viewer the user already closed). */
    const imageFullscreenOpenIdRef = useRef<string | null>(null);

    /** True after the first viewability pass — list data patches must never invent a player. */
    const feedViewabilitySeenRef = useRef(false);

    const feedAutoplayOverlayBlocks = useCallback(
        () =>
            scenesViewerActiveRef.current ||
            imageFullscreenOpenRef.current ||
            getFeedOverlayBlocksPlayback(),
        [],
    );

    const captureOverlayVideoResume = useCallback((fallbackPost?: Post | null) => {
        const active = activeVideoPostIdRef.current;
        if (active) {
            overlayResumeVideoPostIdRef.current = String(active);
            return;
        }
        if (fallbackPost && postHasVideoMedia(fallbackPost)) {
            overlayResumeVideoPostIdRef.current = String(fallbackPost.id);
            return;
        }
        overlayResumeVideoPostIdRef.current = null;
    }, []);

    const restoreFeedVideoAfterOverlay = useCallback(() => {
        // Release any held viewer surface before re-arming, otherwise the card would stay
        // mounted-but-paused and never resume.
        setHeldVideoPostId(null);
        const resumeId = overlayResumeVideoPostIdRef.current;
        if (!resumeId || !feedAutoplayAllowedRef.current) {
            if (!feedAutoplayOverlayBlocks()) {
                overlayResumeVideoPostIdRef.current = null;
            }
            return;
        }
        // Another overlay still open (e.g. comments under image fullscreen) — keep resume id.
        if (feedAutoplayOverlayBlocks()) return;
        overlayResumeVideoPostIdRef.current = null;
        lastViewableVideoPostIdRef.current = resumeId;
        // Force a clean remount — suspend unmounts TextureView and leaves a blank frame
        // if we only flip suspend without re-arming the active id.
        activeVideoPostIdRef.current = null;
        setActiveFeedVideoPostId(null);
        requestAnimationFrame(() => {
            if (feedAutoplayOverlayBlocks()) {
                overlayResumeVideoPostIdRef.current = resumeId;
                return;
            }
            if (!feedAutoplayAllowedRef.current) return;
            scheduleActiveFeedVideoRef.current(resumeId, true);
        });
    }, []);

    useEffect(() => {
        if (!scenesViewerActive && !imageFullscreenPost) return;
        if (autoplayTimerRef.current) {
            clearTimeout(autoplayTimerRef.current);
            autoplayTimerRef.current = null;
        }
        activeVideoPostIdRef.current = null;
        setActiveFeedVideoPostId(null);
        setFeedAudioFocusPostId(null);
        setFeedPreloadPostIds([]);
        setWarmFeedVideoPostId(null);
    }, [scenesViewerActive, imageFullscreenPost]);

    const scheduleActiveFeedVideo = useCallback((postId: string | null, force = false) => {
        if (autoplayTimerRef.current) {
            clearTimeout(autoplayTimerRef.current);
            autoplayTimerRef.current = null;
        }
        // Never initialize or mount a new ExoPlayer mid-fling on the UI thread — record
        // the landing candidate for scroll settle while still honoring immediate silence.
        if (feedScrollingRef.current) {
            if (feedAutoplayAllowedRef.current && postId && !feedAutoplayOverlayBlocks()) {
                lastViewableVideoPostIdRef.current = String(postId);
                return;
            }
            if (!feedAutoplayAllowedRef.current || !postId) {
                // Silence the off-screen player, but keep the landing candidate.
                // Clearing it here raced the 35% callback and left settle with video=none.
                if (!feedAutoplayAllowedRef.current) {
                    lastViewableVideoPostIdRef.current = null;
                }
                if (force) {
                    activeVideoPostIdRef.current = null;
                    setActiveFeedVideoPostId(null);
                    setFeedAudioFocusPostId(null);
                }
                return;
            }
        }
        // Overlays / comments: never re-arm from list re-renders or stale viewability.
        if (feedAutoplayOverlayBlocks()) {
            activeVideoPostIdRef.current = null;
            setActiveFeedVideoPostId(null);
            return;
        }
        // Home stack stays mounted under Passport / root AvatarCreator. Auth avatar
        // updates re-render the list and must not revive ExoPlayer audio off-feed.
        if (!isFeedFocusedRef.current) {
            activeVideoPostIdRef.current = null;
            setActiveFeedVideoPostId(null);
            setFeedAudioFocusPostId(null);
            return;
        }
        if (!feedAutoplayAllowedRef.current || !postId) {
            activeVideoPostIdRef.current = null;
            setActiveFeedVideoPostId(null);
            return;
        }
        // Same id already active — do not force-notify (that remounts/resumes ExoPlayer
        // when like/comment merely re-renders the FlatList / re-fires viewability).
        if (!force && String(activeVideoPostIdRef.current) === String(postId)) {
            return;
        }
        if (force && String(activeVideoPostIdRef.current) === String(postId)) {
            // Explicit scroll/focus restore of the same card — re-broadcast once.
            forceActiveFeedVideoPostId(postId);
            return;
        }
        const apply = () => {
            autoplayTimerRef.current = null;
            if (feedAutoplayOverlayBlocks() || !isFeedFocusedRef.current) {
                activeVideoPostIdRef.current = null;
                setActiveFeedVideoPostId(null);
                return;
            }
            activeVideoPostIdRef.current = postId;
            if (force) {
                forceActiveFeedVideoPostId(postId);
            } else {
                setActiveFeedVideoPostId(postId);
            }
            lastFeedAutoplayAtMsRef.current = Date.now();
        };
        if (force) {
            apply();
            return;
        }
        const minGapMs = 0;
        const sinceLast = Date.now() - lastFeedAutoplayAtMsRef.current;
        const delayMs = sinceLast >= minGapMs ? 0 : minGapMs - sinceLast;
        autoplayTimerRef.current = setTimeout(apply, delayMs);
    }, []);

    const scheduleActiveFeedVideoRef = useRef(scheduleActiveFeedVideo);
    scheduleActiveFeedVideoRef.current = scheduleActiveFeedVideo;

    /**
     * Same post id + paused={false} does not resume a natively frozen ExoPlayer.
     * Drop the active id, then re-broadcast so the landing card remounts/plays.
     */
    const rearmVisibleFeedVideo = useCallback(
        (postId: string | null) => {
            if (!postId) return;
            if (!isFeedFocusedRef.current || feedAutoplayOverlayBlocks()) return;
            if (!feedAutoplayAllowedRef.current) return;
            lastViewableVideoPostIdRef.current = postId;
            activeVideoPostIdRef.current = null;
            setActiveFeedVideoPostId(null);
            setFeedAudioFocusPostId(null);
            requestAnimationFrame(() => {
                if (!isFeedFocusedRef.current || feedAutoplayOverlayBlocks()) return;
                if (!feedAutoplayAllowedRef.current) return;
                scheduleActiveFeedVideoRef.current(postId, true);
                notifyActiveFeedVideoListeners();
            });
        },
        [feedAutoplayOverlayBlocks],
    );
    const rearmVisibleFeedVideoRef = useRef(rearmVisibleFeedVideo);
    rearmVisibleFeedVideoRef.current = rearmVisibleFeedVideo;

    const armCreatedFeedPostAutoplay = useCallback((post: Post) => {
        const id = String(post.id);
        feedScrollYRef.current = 0;
        requestAnimationFrame(() => {
            scrollFeedToOffset('armCreatedPost', { offset: 0, animated: false });
        });
        if (!postHasVideoMedia(post)) {
            pendingCreatedAutoplayIdRef.current = null;
            return;
        }
        pendingCreatedAutoplayIdRef.current = id;
        lastViewableVideoPostIdRef.current = id;
        const tryArm = () => {
            if (pendingCreatedAutoplayIdRef.current !== id) return;
            if (
                !isFeedFocusedRef.current ||
                feedAutoplayOverlayBlocks() ||
                !feedAutoplayAllowedRef.current
            ) {
                return;
            }
            // A programmatic jump to the new card can raise the scroll gate. The pin
            // still owns playback, so do not wait for a later finger settle.
            if (feedScrollingRef.current && pendingCreatedAutoplayIdRef.current === id) {
                feedScrollingRef.current = false;
            }
            if (feedScrollingRef.current) return;
            if (String(activeVideoPostIdRef.current) === id) {
                setFeedAudioFocusPostId(id);
                notifyActiveFeedVideoListeners();
                return;
            }
            activeVideoPostIdRef.current = null;
            scheduleActiveFeedVideoRef.current(id, true);
            setFeedAudioFocusPostId(id);
            notifyActiveFeedVideoListeners();
        };
        if (pendingCreatedAutoplayTimerRef.current) {
            clearTimeout(pendingCreatedAutoplayTimerRef.current);
        }
        pendingCreatedAutoplayRetryTimersRef.current.forEach((timer) => clearTimeout(timer));
        pendingCreatedAutoplayRetryTimersRef.current = [];
        requestAnimationFrame(() => {
            requestAnimationFrame(tryArm);
        });
        pendingCreatedAutoplayTimerRef.current = setTimeout(tryArm, 180);
        pendingCreatedAutoplayRetryTimersRef.current = [
            setTimeout(tryArm, 420),
            setTimeout(tryArm, 900),
        ];
    }, [feedAutoplayOverlayBlocks]);
    armCreatedFeedPostAutoplayRef.current = armCreatedFeedPostAutoplay;

    /**
     * Cold start / post-insert can leave both active ids null when the first 60%
     * viewability pass misses the opening video. Seed that first clip directly.
     * Once a player is assigned, FlatList viewability owns later scroll handoffs.
     */
    const seedFirstFeedVideoIfUnassigned = useCallback(() => {
        if (!isFeedFocusedRef.current) return;
        if (feedScrollingRef.current) return;
        if (feedAutoplayOverlayBlocks()) return;
        if (!feedAutoplayAllowedRef.current) return;
        if (activeVideoPostIdRef.current || getActiveFeedVideoPostId()) return;
        // First-card seed only: do not start an off-screen clip after the user has left the top.
        if (feedScrollYRef.current > 48) return;
        const id = openingPostVideoIdForColdStart(flatForRenderRef.current);
        if (!id) {
            const firstPost = flatForRenderRef.current.find((row) => row.kind === 'post');
            const warmId = firstPost
                ? nextPreloadNeighborIds(flatForRenderRef.current, String(firstPost.post.id))[0] ??
                  null
                : null;
            if (Platform.OS !== 'android') setWarmFeedVideoPostId(warmId);
            return;
        }
        lastViewableVideoPostIdRef.current = id;
        scheduleActiveFeedVideoRef.current(id, true);
    }, [feedAutoplayOverlayBlocks]);
    const seedFirstFeedVideoIfUnassignedRef = useRef(seedFirstFeedVideoIfUnassigned);
    seedFirstFeedVideoIfUnassignedRef.current = seedFirstFeedVideoIfUnassigned;
    const scheduleFirstFeedVideoSeed = useCallback(() => {
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                seedFirstFeedVideoIfUnassignedRef.current();
            });
        });
    }, []);
    const scheduleFirstFeedVideoSeedRef = useRef(scheduleFirstFeedVideoSeed);
    scheduleFirstFeedVideoSeedRef.current = scheduleFirstFeedVideoSeed;

    /**
     * Longer than scrollEventThrottle (32ms) and long enough that a brief mid-drag pause
     * or direction reverse cannot look like rest and flush queued height updates.
     */
    const FEED_SCROLL_SETTLE_MS = 200;

    /**
     * Drag-release velocity (points/ms, per Android VelocityHelper / UIKit) below which the
     * finger was lifted at rest — safe to start playback immediately without waiting a frame.
     * Above it a fling/momentum is likely, so we keep the gate and let momentum-end release it.
     */
    const FEED_SCROLL_REST_VELOCITY = 0.1;

    /**
     * Vertical displacement (points) the finger must travel before the list counts as
     * scrolling. Raw touch-down or light pressure must not gate the active decoder.
     */
    const FEED_SCROLL_TOUCH_SLOP = 6;

    const releaseFeedScroll = () => {
        if (feedScrollIdleTimerRef.current) {
            clearTimeout(feedScrollIdleTimerRef.current);
            feedScrollIdleTimerRef.current = null;
        }
        feedScrollingRef.current = false;
        setFeedListIsScrolling(false);
        feedScrollRestingRef.current = true;
        feedScrollRestOffsetRef.current = feedScrollYRef.current;
        if (feedAutoplayAllowedRef.current && !lastViewableVideoPostIdRef.current) {
            const recovered = recoverFeedVideoLandingId(
                flatForRenderRef.current,
                lastVisiblePostIdsRef.current,
                lastPartialPostIdsRef.current,
                lastOnScreenPostIdsRef.current,
                feedScrollGoingDownRef.current,
            );
            if (recovered) lastViewableVideoPostIdRef.current = recovered;
        }
        // Re-baseline the strict displacement guard on every release path (including the
        // settle fallback for slow drags that never emit a momentum end) so a stale origin
        // can never make the next touch look like a large displacement.
        feedScrollDragOriginRef.current = feedScrollYRef.current;
        feedScrollDragMovedRef.current = false;
        // Do not scrollToOffset on settle. On this Android device that restore races the
        // next touch and the landing fling, and the list walks back onto the previous post.
        if (feedAutoplayOverlayBlocks()) {
            // Release synchronously: a held player must resume on the same tick the gate
            // clears. Deferring it through a frame handed the resume to whichever work the
            // UI thread happened to be stuck on (measured ~200ms after a short drag).
            setFeedScrollBusy(false);
            return;
        }
        // Settle must apply active SYNCHRONOUSLY (force=true). The non-force path uses
        // setTimeout(0). Keep the landing candidate as the byte-prefetch target for a
        // short beat so the incoming clip's first range can finish before we swap to N+1.
        let landingId = feedAutoplayAllowedRef.current
            ? lastViewableVideoPostIdRef.current
            : null;
        if (feedAutoplayAllowedRef.current) {
            const visibleIds = lastVisiblePostIdsRef.current;
            const partialIds = lastPartialPostIdsRef.current;
            const onScreenIds = lastOnScreenPostIdsRef.current;
            // Never keep playing a video that scrolled off-screen or into a top sliver
            // while non-video (text-only / still) posts fill the viewport.
            if (landingId) {
                const sid = String(landingId);
                const stillQualifying = visibleIds.includes(sid);
                const stillOnScreen = onScreenIds.includes(sid) || partialIds.includes(sid);
                const rows = flatForRenderRef.current;
                const silencedByViewport = shouldSilenceFeedVideoForViewport(
                    rows,
                    getFeedListPrefixLayout(
                        rows,
                        feedListCardWidthRef.current,
                        feedListPaddingTopRef.current + feedListHeaderHeightRef.current,
                    ),
                    sid,
                    feedScrollYRef.current,
                    feedViewportHeightRef.current,
                );
                // FlatList already proved this card covers ≥35% of the viewport.
                // Prefix-layout silence can disagree after a height commit and must
                // not drop a video the viewability pass still reports as visible.
                const layoutSilenceWins = silencedByViewport && !stillQualifying;
                if (
                    !stillOnScreen ||
                    layoutSilenceWins ||
                    (visibleIds.length > 0 && !stillQualifying)
                ) {
                    landingId = null;
                    lastViewableVideoPostIdRef.current = null;
                }
            }
            if (!landingId) {
                const rows = flatForRenderRef.current;
                const preferred = recoverFeedVideoLandingId(
                    rows,
                    visibleIds,
                    partialIds,
                    onScreenIds,
                    feedScrollGoingDownRef.current,
                );
                const preferredConfirmedVisible = Boolean(
                    preferred && visibleIds.includes(String(preferred)),
                );
                if (
                    preferred &&
                    (preferredConfirmedVisible ||
                        !shouldSilenceFeedVideoForViewport(
                            rows,
                            getFeedListPrefixLayout(
                                rows,
                                feedListCardWidthRef.current,
                                feedListPaddingTopRef.current + feedListHeaderHeightRef.current,
                            ),
                            preferred,
                            feedScrollYRef.current,
                            feedViewportHeightRef.current,
                        ))
                ) {
                    landingId = preferred;
                    lastViewableVideoPostIdRef.current = preferred;
                    console.log(`[feed-video] settle recover postId=${preferred}`);
                }
            }
        }
        if (FEED_PIN_DEBUG_LOGS) {
            console.log(
                `[FEEDPIN] release restY=${Math.round(feedScrollRestOffsetRef.current)} visible=${lastVisiblePostIdsRef.current.join(',')} video=${lastViewableVideoPostIdRef.current ?? 'none'}`,
            );
        }
        clearFeedVideoSettleTimer();
        if (!landingId) {
            scheduleActiveFeedVideoRef.current(null, true);
        } else if (String(landingId) === String(activeVideoPostIdRef.current)) {
            // Reuse the already-mounted ExoPlayer without an Init/Release cycle.
            setFeedAudioFocusPostId(String(landingId));
        } else {
            const targetId = String(landingId);
            feedVideoSettleTimerRef.current = setTimeout(() => {
                feedVideoSettleTimerRef.current = null;
                if (feedScrollingRef.current || feedFingerDownRef.current) {
                    // A trailing Android settle event re-raised the scroll gate. Do not
                    // drop the landing clip — arm another rest pass so N+1 still mounts.
                    armFeedScrollSettleRef.current();
                    return;
                }
                if (!feedAutoplayAllowedRef.current || feedAutoplayOverlayBlocks()) return;
                scheduleActiveFeedVideoRef.current(targetId, true);
            }, FEED_VIDEO_SETTLE_DEBOUNCE_MS);
        }
        if (feedAutoplayAllowedRef.current) {
            const warmAnchor = landingId ?? lastVisiblePostIdsRef.current[0] ?? null;
            const warmId = warmAnchor
                ? nextPreloadNeighborIds(flatForRenderRef.current, warmAnchor)[0] ?? null
                : null;
            const neighborOnScreen = feedPostIdIsOnScreen(
                warmId,
                lastOnScreenPostIdsRef.current,
                lastPartialPostIdsRef.current,
            );
            // Android Oppo: any second TextureView can freeze the settled owner.
            setWarmFeedVideoPostId(
                Platform.OS === 'android' || neighborOnScreen ? null : warmId,
            );
        } else {
            setWarmFeedVideoPostId(null);
        }
        // Keep landing as the preload target for a short beat so a same-turn EndDrag warm
        // (or finger-down throttle warm) can finish preparing before we swap to N+1.
        if (deferredNextPreloadTimerRef.current) {
            clearTimeout(deferredNextPreloadTimerRef.current);
            deferredNextPreloadTimerRef.current = null;
        }
        if (feedAutoplayAllowedRef.current && landingId) {
            // Keep the landing id published this frame. Byte prefetch skips the active
            // owner, then the deferred swap warms the next neighbor.
            setFeedPreloadPostIds([String(landingId)]);
            deferredNextPreloadTimerRef.current = setTimeout(() => {
                deferredNextPreloadTimerRef.current = null;
                if (feedScrollingRef.current) return;
                if (!feedAutoplayAllowedRef.current) return;
                const anchor = lastViewableVideoPostIdRef.current ?? landingId;
                if (!anchor) return;
                const next = nextPreloadNeighborIds(flatForRenderRef.current, String(anchor));
                if (next.length > 0) {
                    lastPreloadWarmIdRef.current = next[0];
                    lastPreloadWarmAtMsRef.current = Date.now();
                    setFeedPreloadPostIds(next);
                }
            }, 120);
        }
        setFeedScrollBusy(false);
    };

    /**
     * Publish at most one byte-prefetch target. Immediate when `force`, otherwise
     * rate-limited (~300ms) so finger-down viewability does not thrash range fetches.
     */
    const warmFeedLandingCandidate = (id: string | null, force: boolean = false) => {
        if (!id || !feedAutoplayAllowedRef.current || feedAutoplayOverlayBlocks()) return;
        const nextId = String(id);
        const now = Date.now();
        if (
            !force &&
            now - lastPreloadWarmAtMsRef.current < FEED_PRELOAD_WARM_THROTTLE_MS &&
            lastPreloadWarmIdRef.current !== nextId
        ) {
            return;
        }
        if (!force && lastPreloadWarmIdRef.current === nextId) {
            // Identical target — setFeedPreloadPostIds would bail; skip bookkeeping noise.
            return;
        }
        lastPreloadWarmAtMsRef.current = now;
        lastPreloadWarmIdRef.current = nextId;
        setFeedPreloadPostIds([nextId]);
    };

    /**
     * Fallback for continuous slow drags that never emit a scroll/momentum end.
     * Never flush while the finger is still down — brief pauses / reverses mid-drag
     * must keep height and active-id frozen until lift + true idle.
     */
    const armFeedScrollSettle = () => {
        if (feedScrollIdleTimerRef.current) clearTimeout(feedScrollIdleTimerRef.current);
        feedScrollIdleTimerRef.current = setTimeout(() => {
            feedScrollIdleTimerRef.current = null;
            if (feedFingerDownRef.current) {
                armFeedScrollSettle();
                return;
            }
            releaseFeedScroll();
        }, FEED_SCROLL_SETTLE_MS);
    };
    armFeedScrollSettleRef.current = armFeedScrollSettle;

    const markFeedScrolling = (scrolling: boolean = true) => {
        if (autoplayTimerRef.current) {
            clearTimeout(autoplayTimerRef.current);
            autoplayTimerRef.current = null;
        }
        clearFeedVideoSettleTimer();
        if (!scrolling) {
            // Definitive rest (momentum/scroll end): drop the fallback debounce and
            // hand playback to the top-most visible card now instead of waiting out
            // the trailing timer.
            releaseFeedScroll();
            return;
        }
        feedScrollRestingRef.current = false;
        // Deliberately do NOT clear the byte-prefetch neighbor here. Trailing settle
        // scroll events (OPPO emits SCROLL_STATE_SETTLING ~200ms after the finger lifts)
        // re-enter this path. The neighbor is anchored to the settled owner instead
        // (owner effect + releaseFeedScroll) and only changes when the owner actually
        // changes, so warming never churns during a fling.
        // Deliberately do NOT pause the active card's decoder here. Dragging the list
        // must not interrupt the playing video; single-card playback is already
        // enforced by the viewport tracker (`setActiveFeedVideoPostId`), which stays
        // frozen while `feedScrollingRef` is true and re-picks the active card on
        // release. `feedScrollingRef` is still raised to suppress mid-drag remounts.
        if (!feedScrollingRef.current) {
            setFeedScrollBusy(true);
        }
        feedScrollingRef.current = true;
        setFeedListIsScrolling(true);
        armFeedScrollSettle();
    };

    useEffect(() => {
        if (!feedAutoplayAllowed) {
            scheduleActiveFeedVideo(null);
        }
    }, [feedAutoplayAllowed, scheduleActiveFeedVideo]);

    // Byte-range prefetch must stop while feed video is suspended (comments modal,
    // Scenes / image fullscreen, blurred feed) or autoplay is off.
    useEffect(() => {
        if (feedNativeVideoSuspended || !feedAutoplayAllowed) {
            setFeedPreloadPostIds([]);
        }
    }, [feedNativeVideoSuspended, feedAutoplayAllowed]);

    // Drop any warm neighbor and pending settle timer when the feed unmounts.
    useEffect(() => {
        return () => {
            clearFeedVideoSettleTimer();
            clearHomeTabSettleTimer();
            setFeedScrollBusy(false);
            setFeedPreloadPostIds([]);
            setWarmFeedVideoPostId(null);
        };
    }, []);

    const onViewableItemsChanged = useRef(
        ({
            viewableItems,
        }: {
            viewableItems: Array<{ isViewable?: boolean; item?: FeedListRow; index?: number | null }>;
        }) => {
            if (suppressFeedViewabilityRef.current || isScrollingToTopRef.current) return;

            for (const token of viewableItems) {
                if (!token.isViewable || !token.item || token.item.kind !== 'post') continue;
                recordFeedViewRef.current(String(token.item.post.id));
            }
            const visiblePostIds: string[] = [];
            for (const token of viewableItems) {
                if (!token.isViewable || !token.item || token.item.kind !== 'post') continue;
                visiblePostIds.push(String(token.item.post.id));
            }
            // Android pagination / row-height commits can emit a single empty
            // viewability pass while a card is still filling the viewport. Wiping
            // the last known ids made settle land on video=none and froze every
            // later MP4 until the feed remounted.
            if (
                visiblePostIds.length === 0 &&
                flatForRenderRef.current.length > 0 &&
                lastVisiblePostIdsRef.current.length > 0
            ) {
                return;
            }
            syncSeenDwellRef.current(visiblePostIds);
            setVisibleFeedPostIds(visiblePostIds);
            lastVisiblePostIdsRef.current = visiblePostIds;
            if (
                !isFeedFocusedRef.current ||
                !feedAutoplayAllowedRef.current ||
                feedAutoplayOverlayBlocks()
            ) {
                setFeedAudioFocusPostId(null);
                setFeedPreloadPostIds([]);
                scheduleActiveFeedVideoRef.current(null);
                return;
            }
            feedViewabilitySeenRef.current = true;
            const visibleVideos: Array<{ post: Post; index: number }> = [];
            for (const token of viewableItems) {
                if (!token.isViewable || !token.item) continue;
                const row = token.item;
                if (row.kind !== 'post') continue;
                const candidate = row.post;
                if (!postHasVideoMedia(candidate)) continue;
                visibleVideos.push({ post: candidate, index: token.index ?? 0 });
            }
            visibleVideos.sort((a, b) => a.index - b.index);

            const currentId = activeVideoPostIdRef.current;
            const pendingCreatedId = pendingCreatedAutoplayIdRef.current;
            // Pick the qualifying video in the scroll direction so a downward land
            // starts the incoming MP4. Top-most selection kept the previous clip as
            // owner while the on-screen card stayed frozen on its poster.
            let nextId: string | null = null;
            if (pendingCreatedId) {
                const pendingVisible = visibleVideos.some(
                    (v) => String(v.post.id) === pendingCreatedId,
                );
                const userScrolledAway =
                    feedScrollDragMovedRef.current &&
                    visibleVideos.length > 0 &&
                    !pendingVisible;
                if (userScrolledAway) {
                    // User scrolled off the just-published clip; stop pinning autoplay to it.
                    pendingCreatedAutoplayIdRef.current = null;
                } else {
                    // Keep the new clip as the owner even before FlatList reports it
                    // ≥60% viewable. Falling through here re-selected the previous
                    // video and left the new card frozen on its poster.
                    nextId = pendingCreatedId;
                }
            }
            if (!nextId && visibleVideos.length > 0) {
                const preferredId = feedScrollGoingDownRef.current
                    ? visibleVideos[visibleVideos.length - 1].post.id
                    : visibleVideos[0].post.id;
                nextId = preferredId;
            } else if (
                !nextId &&
                !feedScrollingRef.current &&
                feedScrollYRef.current <= 48
            ) {
                // Opening card can miss the 60% test under the Stories rail / tall media.
                // Keep that opening video as owner until the user actually scrolls.
                // A text/still first card must leave playback idle — the next MP4 is not in view.
                nextId = openingPostVideoIdForColdStart(flatForRenderRef.current);
            }

            // Only fall back to partially-visible videos when NO card passed the 35%
            // viewport coverage test. If text-only / still posts already fill the screen,
            // leave nextId=null so the previous MP4 stops cleanly instead of leaking audio.
            if (!nextId && visiblePostIds.length === 0) {
                nextId = fallbackOnScreenVideoId(
                    flatForRenderRef.current,
                    lastPartialPostIdsRef.current,
                    lastPartialPostIdsRef.current[0] ?? null,
                    feedScrollGoingDownRef.current,
                );
            }

            if (nextId && !visiblePostIds.includes(String(nextId))) {
                const rows = flatForRenderRef.current;
                if (
                    shouldSilenceFeedVideoForViewport(
                        rows,
                        getFeedListPrefixLayout(
                            rows,
                            feedListCardWidthRef.current,
                            feedListPaddingTopRef.current + feedListHeaderHeightRef.current,
                        ),
                        String(nextId),
                        feedScrollYRef.current,
                        feedViewportHeightRef.current,
                    )
                ) {
                    nextId = null;
                }
            }

            if (!nextId) {
                const recovered = recoverFeedVideoLandingId(
                    flatForRenderRef.current,
                    visiblePostIds,
                    lastPartialPostIdsRef.current,
                    lastOnScreenPostIdsRef.current,
                    feedScrollGoingDownRef.current,
                );
                if (
                    recovered &&
                    (visiblePostIds.includes(String(recovered)) ||
                        !shouldSilenceFeedVideoForViewport(
                            flatForRenderRef.current,
                            getFeedListPrefixLayout(
                                flatForRenderRef.current,
                                feedListCardWidthRef.current,
                                feedListPaddingTopRef.current + feedListHeaderHeightRef.current,
                            ),
                            recovered,
                            feedScrollYRef.current,
                            feedViewportHeightRef.current,
                        ))
                ) {
                    nextId = recovered;
                }
            }
            lastViewableVideoPostIdRef.current = nextId;
            // If no video is viewable anymore, stop audio immediately even while coasting
            // past the last MP4 onto trailing text-only cards.
            if (!nextId && activeVideoPostIdRef.current) {
                setFeedAudioFocusPostId(null);
                scheduleActiveFeedVideoRef.current(null, true);
            }
            // Mid-fling: prefetch bytes and mute the outgoing card via audio focus, but
            // defer ExoPlayer init/release until scroll settle to avoid 2x codec churn per fling.
            if (
                feedScrollingRef.current &&
                nextId &&
                (feedScrollDragMovedRef.current || !feedFingerDownRef.current)
            ) {
                warmFeedLandingCandidate(String(nextId), false);
                if (String(nextId) !== String(activeVideoPostIdRef.current)) {
                    setFeedAudioFocusPostId(String(nextId));
                }
            }
            // Height stays settle-gated. Playback follows the landing clip so the
            // incoming MP4 is already running when the list stops.
            if (feedScrollingRef.current) return;
            if (nextId) queueMarkSeenRef.current(nextId);
            scheduleActiveFeedVideoRef.current(nextId);
        }
    ).current;

    const boostedPostViewability = useBoostedPostViewability();
    const onScreenViewabilityConfig = useRef({
        itemVisiblePercentThreshold: 1,
        minimumViewTime: 16,
    });
    const onScreenViewableItemsChanged = useRef(
        ({
            viewableItems,
        }: {
            viewableItems: Array<{ isViewable?: boolean; item?: FeedListRow }>;
        }) => {
            if (isScrollingToTopRef.current) return;
            const ids: string[] = [];
            for (const token of viewableItems) {
                if (!token.isViewable || !token.item || token.item.kind !== 'post') continue;
                ids.push(String(token.item.post.id));
            }
            if (
                ids.length === 0 &&
                flatForRenderRef.current.length > 0 &&
                lastOnScreenPostIdsRef.current.length > 0
            ) {
                return;
            }
            lastOnScreenPostIdsRef.current = ids;
            setOnScreenFeedPostIds(ids);
            // Hard stop if the active video card scrolled completely off-screen.
            // Keep lastViewableVideoPostId: the 35% callback may already have named
            // the incoming MP4, and wiping it here left settle with video=none.
            const activeId = activeVideoPostIdRef.current;
            if (activeId && !ids.includes(String(activeId))) {
                setFeedAudioFocusPostId(null);
                scheduleActiveFeedVideoRef.current(null, true);
                if (!feedScrollingRef.current && !feedFingerDownRef.current) {
                    const recovered = recoverFeedVideoLandingId(
                        flatForRenderRef.current,
                        lastVisiblePostIdsRef.current,
                        lastPartialPostIdsRef.current,
                        ids,
                        feedScrollGoingDownRef.current,
                    );
                    if (recovered) {
                        lastViewableVideoPostIdRef.current = recovered;
                        scheduleActiveFeedVideoRef.current(recovered, true);
                    }
                }
            }
        },
    ).current;
    const partialViewabilityConfig = useRef({
        itemVisiblePercentThreshold: 20,
        minimumViewTime: 16,
    });
    const onPartialViewableItemsChanged = useRef(
        ({
            viewableItems,
        }: {
            viewableItems: Array<{ isViewable?: boolean; item?: FeedListRow }>;
        }) => {
            if (isScrollingToTopRef.current) return;
            const ids: string[] = [];
            for (const token of viewableItems) {
                if (!token.isViewable || !token.item || token.item.kind !== 'post') continue;
                ids.push(String(token.item.post.id));
            }
            if (
                ids.length === 0 &&
                flatForRenderRef.current.length > 0 &&
                lastPartialPostIdsRef.current.length > 0
            ) {
                return;
            }
            lastPartialPostIdsRef.current = ids;
        },
    ).current;
    const viewabilityConfigCallbackPairs = useRef([
        {
            viewabilityConfig: viewabilityConfigRef.current,
            onViewableItemsChanged,
        },
        {
            viewabilityConfig: onScreenViewabilityConfig.current,
            onViewableItemsChanged: onScreenViewableItemsChanged,
        },
        {
            viewabilityConfig: partialViewabilityConfig.current,
            onViewableItemsChanged: onPartialViewableItemsChanged,
        },
        {
            viewabilityConfig: boostedPostViewability.viewabilityConfig.current,
            onViewableItemsChanged: boostedPostViewability.onViewableItemsChanged,
        },
    ]);

    useFocusEffect(
        useCallback(() => {
            let cancelled = false;
            // Scroll flags can stick true across navigations on some Android OEMs.
            feedScrollingRef.current = false;
            setFeedListIsScrolling(false);
            feedScrollRestingRef.current = false;
            feedScrollDragMovedRef.current = false;
            feedScrollDragOriginRef.current = feedScrollYRef.current;
            if (feedScrollIdleTimerRef.current) {
                clearTimeout(feedScrollIdleTimerRef.current);
                feedScrollIdleTimerRef.current = null;
            }
            clearFeedVideoSettleTimer();
            setFeedScrollBusy(false);
            suppressFeedViewabilityRef.current = false;
            // Feed is frontmost again: release any held (paused) viewer surface so the
            // restore below can resume playback on this card instead of leaving it paused.
            setHeldVideoPostId(null);

            const scenesReturn = peekScenesReturnHandoff();
            // Prefer the post Scenes just closed on — not sticky pre-Scenes autoplay.
            if (scenesReturn?.postId) {
                lastViewableVideoPostIdRef.current = scenesReturn.postId;
                activeVideoPostIdRef.current = null; // force re-notify below
            }

            const restoreId =
                pendingCreatedAutoplayIdRef.current ??
                scenesReturn?.postId ??
                lastViewableVideoPostIdRef.current ??
                getActiveFeedVideoPostId();
            const pinnedY = scenesReturnScrollYRef.current;
            scenesReturnScrollYRef.current = null;

            const rearmVisibleVideo = (postId: string | null) => {
                if (cancelled || feedAutoplayOverlayBlocks()) return;
                if (!postId || !feedAutoplayAllowedRef.current) return;
                lastViewableVideoPostIdRef.current = postId;
                // Same post id + paused={false} does not resume a natively frozen ExoPlayer
                // (tab freezeOnBlur). Drop then re-broadcast so FeedPostMedia remounts/plays.
                activeVideoPostIdRef.current = null;
                setActiveFeedVideoPostId(null);
                requestAnimationFrame(() => {
                    // Discover / Passport / AvatarCreator can cover Home before this RAF —
                    // never re-arm audio under a screen that already covered the feed.
                    if (cancelled || feedAutoplayOverlayBlocks() || !isFeedFocusedRef.current) return;
                    if (!feedAutoplayAllowedRef.current) return;
                    scheduleActiveFeedVideoRef.current(postId, true);
                    notifyActiveFeedVideoListeners();
                });
            };

            const finishRestore = () => {
                if (cancelled || feedAutoplayOverlayBlocks()) return;
                rearmVisibleVideo(restoreId);
                if (!restoreId) {
                    scheduleFirstFeedVideoSeedRef.current();
                }
                setTimeout(() => {
                    if (cancelled) return;
                    suppressFeedViewabilityRef.current = false;
                }, 160);
            };

            if (scenesReturn?.postId || pinnedY != null) {
                suppressFeedViewabilityRef.current = true;
                pinFeedScrollSoon(pinnedY ?? feedScrollYRef.current);
                requestAnimationFrame(() => {
                    if (cancelled) return;
                    pinFeedScrollSoon(pinnedY ?? feedScrollYRef.current);
                    finishRestore();
                });
            } else {
                // Resume autoplay immediately — do not wait for FlatList viewability
                // (that caused multi-second Scenes→feed MP4 lag).
                finishRestore();
            }
            return () => {
                cancelled = true;
                if (autoplayTimerRef.current) {
                    clearTimeout(autoplayTimerRef.current);
                    autoplayTimerRef.current = null;
                }
                clearFeedVideoSettleTimer();
                clearHomeTabSettleTimer();
                setFeedScrollBusy(false);
                // Pause decode while covered (Discover / Scenes / profile). Keep
                // lastViewable / scenes handoff so focus restore is instant.
                activeVideoPostIdRef.current = null;
                setActiveFeedVideoPostId(null);
                setFeedAudioFocusPostId(null);
                setFeedPreloadPostIds([]);
            };
        }, [pinFeedScrollSoon])
    );

    // Custom Gazetteer search must win over Following: otherwise the UI can show "Wembley Stadium"
    // while `currentFilter` stays `discover` if `showFollowingFeed` were ever still true.
    const currentFilter =
        customLocation != null && String(customLocation).trim() !== ''
            ? customFilterType === 'venue'
                ? `venue:${customLocation}`
                : customFilterType === 'landmark'
                    ? `landmark:${customLocation}`
                    : customLocation
            : showFollowingFeed
                ? 'discover'
                : active;

    const headerFeedScope = useMemo((): HeaderFeedScope => {
        if (showFollowingFeed || active === 'Following') return 'following';
        if (customLocation) return customFeedScope ?? 'national';
        const local = user?.local || 'Finglas';
        const regional = user?.regional || 'Dublin';
        const national = user?.national || 'Ireland';
        if (active === local) return 'local';
        if (active === regional) return 'regional';
        if (active === national) return 'national';
        return 'national';
    }, [
        active,
        customFeedScope,
        customLocation,
        showFollowingFeed,
        user?.local,
        user?.national,
        user?.regional,
    ]);

    const paidSurface = customLocation
        ? null
        : showFollowingFeed || active === 'Following'
            ? 'following'
            : 'location';
    const paidFeedType: 'local' | 'regional' | 'national' =
        headerFeedScope === 'local' || headerFeedScope === 'regional' || headerFeedScope === 'national'
            ? headerFeedScope
            : 'national';

    useEffect(() => {
        if (!user?.id || !paidSurface) {
            setPaidSlotPosts([]);
            return;
        }
        let cancelled = false;
        void fetchPaidDelivery(paidSurface, paidSurface === 'location' ? paidFeedType : undefined)
            .then((rows) => {
                if (!cancelled) {
                    setPaidSlotPosts(
                        paidSlotPostsFromDelivery(rows).map((post) => decorateForUser(userId, post)),
                    );
                }
            })
            .catch(() => {
                if (!cancelled) setPaidSlotPosts([]);
            });
        return () => {
            cancelled = true;
        };
    }, [user?.id, paidSurface, paidFeedType, refreshing]);

    const showLocalBusinessCards =
        headerFeedScope === 'local' || headerFeedScope === 'regional' || headerFeedScope === 'national';

    useEffect(() => {
        if (user?.accountType !== 'business' || !user.id) return;
        void updateAuthProfile({ account_type: 'business', is_business: true }).catch(() => undefined);
    }, [user?.id, user?.accountType]);

    useEffect(() => {
        if (!user?.id || !showLocalBusinessCards) {
            setPromotedLocalBusinesses([]);
            return;
        }
        let cancelled = false;
        void fetchPaidDelivery('business')
            .then((rows) => {
                if (!cancelled) {
                    setPromotedLocalBusinesses(
                        paidSlotPostsFromDelivery(rows).map((post) => decorateForUser(userId, post)),
                    );
                }
            })
            .catch(() => {
                if (!cancelled) setPromotedLocalBusinesses([]);
            });
        return () => {
            cancelled = true;
        };
    }, [user?.id, showLocalBusinessCards, refreshing]);

    const feedFetchFilter = useMemo(() => {
        if (customLocation != null && String(customLocation).trim() !== '') {
            return currentFilter;
        }
        if (showFollowingFeed) return 'discover';
        const tab = String(active || user?.national || 'Ireland').trim();
        return tab.toLowerCase() === 'following' ? 'discover' : tab;
    }, [active, customLocation, currentFilter, showFollowingFeed, user?.national]);

    useEffect(() => {
        feedFetchCtxRef.current = {
            filter: feedFetchFilter,
            viewerUserId: userId,
            viewerHandle: user?.handle,
            userLocal: user?.local || 'Finglas',
            userRegional: user?.regional || 'Dublin',
            userNational: user?.national || 'Ireland',
            parentFilter: customParentFilter,
        };
    }, [
        feedFetchFilter,
        userId,
        user?.handle,
        user?.local,
        user?.regional,
        user?.national,
        customParentFilter,
    ]);

    // Reset to the top when the feed scope changes (e.g. Following -> Ireland).
    //
    // Implementation note: scrollToOffset alone is NOT sufficient here. The reload is
    // async, so a filter change scrolls the OLD rows to 0 first, and a second pass keyed
    // to the new row count also loses the race — the rows are variable height, so they
    // keep re-measuring as images/video metadata arrive and VirtualizedList re-anchors
    // contentOffset. Observed on device: both passes ran (traced), no scroll-pin path
    // interfered, and the list still settled mid-feed.
    //
    // So the list is remounted per scope via `key={feedScopeListKey}` below. A remount
    // guarantees a clean list whose contentOffset starts at 0, with no race against row
    // measurement. The scroll state this discards is the previous scope's position, which
    // we want gone; within-feed position (Scenes return, rail collapse snapshot, video
    // autoplay handoff) is owned by its own refs and re-establishes itself on return.
    const feedScopeListKey = feedFetchFilter;

    // Keep the mirrored offset honest across the remount so any pin/return path that
    // reads it cannot re-apply the previous scope's position.
    const feedScopeResetSeenRef = useRef(false);
    useEffect(() => {
        if (!feedScopeResetSeenRef.current) {
            feedScopeResetSeenRef.current = true;
            return;
        }
        feedScrollYRef.current = 0;
        resetFeedListLayoutBookkeeping();
        feedScrollingRef.current = false;
        setFeedListIsScrolling(false);
        feedScrollRestingRef.current = false;
        if (feedScrollIdleTimerRef.current) {
            clearTimeout(feedScrollIdleTimerRef.current);
            feedScrollIdleTimerRef.current = null;
        }
        clearFeedVideoSettleTimer();
        clearHomeTabSettleTimer();
        setFeedScrollBusy(false);
    }, [feedFetchFilter]);

    React.useEffect(() => {
        if (!user) {
            setAds([]);
            return;
        }
        let cancelled = false;
        void (async () => {
            try {
                const userLocation = user.local || user.regional || user.national || '';
                const activeAds = await getActiveAds(userLocation, []);
                if (!cancelled) setAds(activeAds);
            } catch (err) {
                console.error('Error loading ads:', err);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [user, feedFetchFilter]);

    React.useEffect(() => {
        let cancelled = false;
        const laravelApiActive = isLaravelApiEnabled() && !!getAuthToken();
        if (!laravelApiActive || !user || customLocation) {
            setServerPlaceSuggestions(undefined);
            return () => {
                cancelled = true;
            };
        }
        const visitedFeeds = getVisitedFeedPlaces();
        const listedPlaces = Array.isArray(user.placesTraveled) ? user.placesTraveled : [];
        const placesForMatch = [...new Set([...visitedFeeds, ...listedPlaces].map((p) => String(p).trim()).filter(Boolean))];
        void fetchSuggestedPostsByPlaces({
            limit: 9,
            include_poster_regional: suggestedPlacesPrefs.includePosterLocale,
            // Visited newsfeed locations are the primary match signal for this strip.
            places_traveled: placesForMatch.length > 0 ? placesForMatch : undefined,
        })
            .then((res) => {
                if (cancelled) return;
                const rows = res.suggestions || [];
                const visitedNorm = new Set(
                    getVisitedFeedPlaces().map((place) => place.toLowerCase().replace(/\s+/g, ' ').trim()),
                );
                const mapped: PlaceMatchedPost[] = rows.map((row) => {
                    const matched = String(row.matched_place || '').trim();
                    const matchedNorm = matched.toLowerCase().replace(/\s+/g, ' ').trim();
                    const fromVisited =
                        matchedNorm &&
                        [...visitedNorm].some(
                            (sig) =>
                                sig === matchedNorm ||
                                (sig.length >= 3 && matchedNorm.includes(sig)) ||
                                (matchedNorm.length >= 3 && sig.includes(matchedNorm)),
                        );
                    return {
                        post: decorateForUser(userId, transformLaravelPost(row.post as Record<string, unknown>)),
                        matchedPlace: matched,
                        reason: fromVisited
                            ? 'feed_visited'
                            : row.reason === 'places_traveled'
                              ? 'places_traveled'
                              : 'home_area',
                    };
                });
                setServerPlaceSuggestions(mapped);
            })
            .catch(() => {
                if (!cancelled) setServerPlaceSuggestions(undefined);
            });
        return () => {
            cancelled = true;
        };
    }, [user, userId, customLocation, suggestedPlacesPrefs.includePosterLocale, placeFeedbackRevision]);

    const buildFeedFetchParams = React.useCallback((fetchCursor: string | number | null) => {
        const ctx = feedFetchCtxRef.current;
        return {
            filter: ctx.filter,
            cursor: fetchCursor,
            viewerUserId: ctx.viewerUserId,
            viewerHandle: ctx.viewerHandle,
            userLocal: ctx.userLocal,
            userRegional: ctx.userRegional,
            userNational: ctx.userNational,
            parentFilter: ctx.parentFilter,
            prefs: feedContentPrefsRef.current,
        };
    }, []);

    // Helper to update a post in pages. Stable identity so bookmark/like callbacks
    // (and renderItem) do not churn when only one post's engagement fields change.
    const updatePost = React.useCallback((postId: string, updater: (post: Post) => Post) => {
        setPages(prev => prev.map(page =>
            page.map(p => String(p.id) === String(postId) ? updater(p) : p)
        ));
    }, []);

    const recordFeedView = useCallback(
        (postId: string) => {
            const id = String(postId || '');
            if (!id || recordedFeedViewIdsRef.current.has(id)) return;
            recordedFeedViewIdsRef.current.add(id);
            void incrementViews(userId, id)
                .then((updated) => {
                    const nextViews = updated?.stats?.views;
                    if (typeof nextViews !== 'number') return;
                    updatePost(id, (p) => ({
                        ...p,
                        stats: { ...p.stats, views: nextViews },
                    }));
                })
                .catch(() => {
                    recordedFeedViewIdsRef.current.delete(id);
                });
        },
        [userId],
    );
    recordFeedViewRef.current = recordFeedView;

    const seenDwellTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
    const seenQueuedRef = useRef(new Set<string>());
    const seenMarkedRef = useRef(new Set<string>());
    const seenFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const queueMarkSeenRef = useRef<(postId: string) => void>(() => {});
    const syncSeenDwellRef = useRef<(visibleIds: string[]) => void>(() => {});

    queueMarkSeenRef.current = (postId: string) => {
        const id = String(postId || '');
        if (!id || seenMarkedRef.current.has(id) || seenQueuedRef.current.has(id)) return;
        const pending = seenDwellTimersRef.current.get(id);
        if (pending) {
            clearTimeout(pending);
            seenDwellTimersRef.current.delete(id);
        }
        seenQueuedRef.current.add(id);
        if (seenFlushTimerRef.current) return;
        seenFlushTimerRef.current = setTimeout(() => {
            seenFlushTimerRef.current = null;
            const ids = [...seenQueuedRef.current];
            seenQueuedRef.current.clear();
            if (!ids.length) return;
            ids.forEach((seenId) => seenMarkedRef.current.add(seenId));
            void markPostsSeen(ids).catch(() => {
                ids.forEach((seenId) => seenMarkedRef.current.delete(seenId));
            });
        }, 400);
    };

    syncSeenDwellRef.current = (visibleIds: string[]) => {
        const visible = new Set(visibleIds);
        for (const [id, timer] of seenDwellTimersRef.current) {
            if (visible.has(id)) continue;
            clearTimeout(timer);
            seenDwellTimersRef.current.delete(id);
        }
        for (const id of visible) {
            if (
                seenMarkedRef.current.has(id) ||
                seenQueuedRef.current.has(id) ||
                seenDwellTimersRef.current.has(id)
            ) {
                continue;
            }
            const timer = setTimeout(() => {
                seenDwellTimersRef.current.delete(id);
                queueMarkSeenRef.current(id);
            }, 1500);
            seenDwellTimersRef.current.set(id, timer);
        }
    };

    useEffect(() => {
        const timers = seenDwellTimersRef.current;
        return () => {
            for (const timer of timers.values()) clearTimeout(timer);
            timers.clear();
            if (seenFlushTimerRef.current) clearTimeout(seenFlushTimerRef.current);
        };
    }, []);

/** Follow is per-author — keep every visible post for that handle in sync. */
      const patchFollowForHandle = React.useCallback(
          (handle: string | undefined, isFollowing: boolean, extras?: Partial<Post>) => {
              const lower = String(handle || '')
                  .trim()
                  .toLowerCase();
              if (!lower) return;
              setPages((prev) =>
                  prev.map((page) =>
                      page.map((p) =>
                          String(p.userHandle || '')
                              .trim()
                              .toLowerCase() === lower
                              ? ({ ...p, ...extras, isFollowing } as Post)
                              : String(p.originalUserHandle || '')
                                      .trim()
                                      .toLowerCase() === lower
                                ? ({ ...p, ...extras, originalAuthorIsFollowing: isFollowing } as Post)
                                : p,
                      ),
                  ),
              );
          },
          [],
      );

      // Global follow-state bus: a follow/unfollow on View Profile (or anywhere else)
      // patches every visible post for that author so headers, quick menus and DM
      // gates stay in sync without a feed refetch.
      useEffect(() => {
          return onFollowStatusChanged((payload) => {
              patchFollowForHandle(payload.handle, payload.isFollowing === true, {
                  ...(payload.hasPendingRequest != null
                      ? { isFollowRequested: payload.hasPendingRequest }
                      : {}),
              } as Partial<Post>);
          });
      }, [patchFollowForHandle]);

    useEffect(() => {
        let cancelled = false;
        void loadFeedContentPrefsMobile(userId)
            .then((prefs) => {
                if (cancelled) return;
                feedContentPrefsRef.current = prefs;
                setPages((prev) => {
                    const next = prev
                        .map((page) =>
                            filterPostsByContentPrefs(page, prefs, {
                                isProtectedDevMockVideo: isDevMockFeedVideoPost,
                            }),
                        )
                        .filter((page) => page.length > 0);
                    // Avoid wiping a loaded feed if prefs were empty on first paint.
                    if (next.flat().length === 0 && prev.flat().length > 0) {
                        return prev;
                    }
                    return next;
                });
            })
            .catch(() => {
                feedContentPrefsRef.current = {
                    mutedHandles: new Set(),
                    blockedHandles: new Set(),
                    hiddenPostIds: new Set(),
                    notInterestedPostIds: new Set(),
                };
            });
        return () => {
            cancelled = true;
        };
    }, [userId]);

    const hideUserFromFeed = React.useCallback((handleToHide: string) => {
        const normalized = String(handleToHide || '').replace(/^@/, '').trim().toLowerCase();
        if (!normalized) return;
        feedContentPrefsRef.current.mutedHandles.add(normalized);
        void muteFeedAuthorMobile(userId, handleToHide);
        setPages((prev) =>
            prev
                .map((page) => page.filter((p) => String(p.userHandle || '').trim().toLowerCase() !== normalized))
                .filter((page) => page.length > 0)
        );
        const overlay = getFeedOverlaySnapshot();
        if (
            overlay.commentsPost &&
            String(overlay.commentsPost.userHandle || '').trim().toLowerCase() === normalized
        ) {
            closeFeedCommentsOverlay();
        }
        if (
            overlay.sharePost &&
            String(overlay.sharePost.userHandle || '').trim().toLowerCase() === normalized
        ) {
            closeFeedShareOverlay();
        }
        setOverflowPost((prev) =>
            prev && String(prev.userHandle || '').trim().toLowerCase() === normalized ? null : prev
        );
        setOverflowVisible(false);
    }, []);

    const removePostFromFeed = React.useCallback((postId: string) => {
        setPages((prev) =>
            prev.map((page) => page.filter((p) => p.id !== postId)).filter((page) => page.length > 0)
        );
        setOverflowVisible(false);
        setOverflowPost((prev) => (prev?.id === postId ? null : prev));
    }, []);

    const hidePostFromFeed = React.useCallback(
        (postId: string) => {
            feedContentPrefsRef.current.hiddenPostIds.add(postId);
            void hideFeedPostMobile(userId, postId);
            removePostFromFeed(postId);
        },
        [removePostFromFeed, userId]
    );

    const markPostNotInterested = React.useCallback(
        (postId: string) => {
            feedContentPrefsRef.current.notInterestedPostIds.add(postId);
            void markNotInterestedFeedPostMobile(userId, postId);
            removePostFromFeed(postId);
        },
        [removePostFromFeed, userId]
    );

    const applyPostEditToFeed = React.useCallback(
        (postId: string, fields: { text: string; location: string; venue: string; landmark: string }) => {
            const patch = (p: Post): Post => applyEditedPostFields(p, fields);
            updatePost(postId, patch);
            setEditPost((prev) => (prev?.id === postId ? patch(prev) : prev));
            setOverflowPost((prev) => (prev?.id === postId ? patch(prev) : prev));
        },
        []
    );

    const toggleCollectionsSaveForPost = React.useCallback(
        async (target: Post) => {
            const idKey = String(target.id);
            const prevSaved = savedByPostIdRef.current[idKey] ?? target.isBookmarked === true;
            const nextSaved = !prevSaved;
            // Optimistic flip: reflect the tap in the card icon immediately, before the
            // Laravel request round-trips. Rolled back below if the request fails.
            setSavedByPostId((prev) => {
                const next = { ...prev, [idKey]: nextSaved };
                savedByPostIdRef.current = next;
                return next;
            });
            updatePost(target.id, (p) => ({ ...p, isBookmarked: nextSaved }));
            try {
                if (nextSaved) {
                    await savePostToDefaultCollection(userId, target.id, target);
                } else {
                    await unsavePost(userId, target.id);
                }
            } catch (err) {
                console.error('Collections save toggle failed:', err);
                setSavedByPostId((prev) => {
                    const next = { ...prev, [idKey]: prevSaved };
                    savedByPostIdRef.current = next;
                    return next;
                });
                updatePost(target.id, (p) => ({ ...p, isBookmarked: prevSaved }));
            }
        },
        [userId, updatePost]
    );

    useEffect(() => {
        if (!overflowVisible || !overflowPost) return;
        let cancelled = false;
        (async () => {
            try {
                const cols = await getCollectionsForPost(userId, overflowPost.id);
                const n = await hasPostNotificationsPrefMobile(userId, overflowPost.id);
                if (!cancelled) {
                    setOverflowSaved(cols.length > 0);
                    setOverflowNotify(n);
                }
            } catch {
                if (!cancelled) {
                    setOverflowSaved(false);
                    setOverflowNotify(false);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [overflowVisible, overflowPost?.id, userId]);

    const openShareForPost = React.useCallback(async (p: Post) => {
        openFeedShareOverlay(p);
    }, []);

    const openCommentsForPost = React.useCallback(
        (post: Post, pauseFeedVideo = true) => {
            captureOverlayVideoResume(post);
            if (pauseFeedVideo) {
                activeVideoPostIdRef.current = null;
                setActiveFeedVideoPostId(null);
            }
            openFeedCommentsOverlay(post);
        },
        [captureOverlayVideoResume],
    );

    const handleShareToStoriesSuccess = React.useCallback(
        (postId: string) => {
            shareConfirmPostIdRef.current = null;
            updatePost(postId, (prev) => ({
                ...prev,
                stats: { ...prev.stats, shares: prev.stats.shares + 1 },
            }));
        },
        [updatePost],
    );

    const openShareToStoriesForPost = React.useCallback(
        (post: Post) => {
            pinFeedScrollSoon();
            shareConfirmPostIdRef.current = post.id;
            setShareToStoriesPost(post);
            // ShareToStoriesModal syncs this viewer's live shares itself (per userId).
        },
        [pinFeedScrollSoon],
    );

    const applyReclipToggle = React.useCallback(
        async (p: Post, nextActive: boolean) => {
            if (!user) return;
            const postId = String(p.id);
            const prevReclips = p.stats.reclips;
            const nextReclips = Math.max(0, prevReclips + (nextActive ? 1 : -1));

            const applyReclip = (base: Post, userReclipped: boolean, reclips: number, extra?: Partial<Post>) => {
                const next: Post = {
                    ...base,
                    ...extra,
                    userReclipped,
                    stats: {
                        ...base.stats,
                        ...(extra?.stats || {}),
                        reclips,
                    },
                };
                updatePost(postId, (prev) => ({
                    ...prev,
                    ...extra,
                    userReclipped,
                    stats: {
                        ...prev.stats,
                        ...(extra?.stats || {}),
                        reclips,
                    },
                }));
                upsertLocalPost(next);
                lastEngagementByIdRef.current.set(postId, {
                    stats: next.stats,
                    userLiked: next.userLiked,
                });
                setImageFullscreenPost((prev) =>
                    prev && String(prev.id) === postId ? { ...prev, ...next } : prev,
                );
                return next;
            };

            setReclipState(userId, p.id, nextActive);
            applyReclip(p, nextActive, nextReclips);
            try {
                if (nextActive) {
                    const result = await reclipPost(userId, p.id, user.handle);
                    if (result.originalPost) {
                        const settledReclips =
                            typeof result.originalPost.stats?.reclips === 'number'
                                ? result.originalPost.stats.reclips
                                : nextReclips;
                        applyReclip(p, true, settledReclips, {
                            ...result.originalPost,
                            stats: {
                                ...p.stats,
                                ...result.originalPost.stats,
                                reclips: settledReclips,
                            },
                        });
                    }
                } else {
                    const result = await unreclipPost(userId, p.id, user.handle);
                    const settledReclips =
                        typeof result.originalPost.stats?.reclips === 'number'
                            ? result.originalPost.stats.reclips
                            : nextReclips;
                    applyReclip(p, false, settledReclips, {
                        ...result.originalPost,
                        stats: {
                            ...p.stats,
                            ...result.originalPost.stats,
                            reclips: settledReclips,
                        },
                    });
                }
            } catch (err: any) {
                console.warn(nextActive ? 'Reclip failed:' : 'Unreclip failed:', err);
                setReclipState(userId, p.id, !nextActive);
                applyReclip(p, !nextActive, prevReclips);
                setFeedGazetteerAlert({
                    title: nextActive ? 'Could not reclip' : 'Could not undo reclip',
                    message: isAbortLikeError(err)
                        ? 'The reclip did not finish. Check your connection and try again.'
                        : err?.message || 'Please try again.',
                    icon: 'alert',
                });
            }
        },
        [user, userId, updatePost],
    );

    const tryReclipPost = React.useCallback(
        async (p: Post) => {
            const norm = (h?: string) => String(h || '').trim().toLowerCase();
            const sourceHandle = p.isReclipped && p.originalUserHandle ? p.originalUserHandle : p.userHandle;
            if (!user || norm(p.userHandle) === norm(user.handle) || norm(sourceHandle) === norm(user.handle)) {
                setFeedGazetteerAlert({
                    title: 'Cannot reclip',
                    message: 'You cannot reclip your own post',
                    icon: 'alert',
                });
                return;
            }
            if (!p.userReclipped) {
                pinFeedScrollSoon();
                setReclipConfirmPost(p);
                return;
            }
            await applyReclipToggle(p, false);
        },
        [user, applyReclipToggle, pinFeedScrollSoon],
    );

    useEffect(() => {
        if (user?.national) {
            const oldTabs = ['Finglas', 'Dublin', 'Ireland'];
            if (oldTabs.includes(active)) {
                setActive(user.national);
            }
        }
    }, [user?.national, user?.regional, user?.local]);

    /**
     * Last `resetHomeFeedAt` token this screen has already acted on.
     *
     * The reset token is normally cleared again below, but React Navigation can leave it on
     * the route when `setParams` is dispatched while this navigator is detached — which is
     * exactly what happens as the Home stack is rebuilt on the way back from Stories. A token
     * that survives then re-runs this effect on every remount (re-fetching and clearing the
     * feed repeatedly) *and* re-dispatches the unhandled `SET_PARAMS`, so consumption is
     * tracked separately from the navigator-facing clear.
     */
    const consumedResetHomeFeedTokenRef = React.useRef<number | string | null>(null);
    const consumedHomeRetapTokenRef = React.useRef<number | string | null>(null);
    const homeRetapPendingRefreshRef = React.useRef(false);

    /**
     * Complete programmatic Home-tab scroll-to-top: ensure offset is truly 0 (so the
     * `YOUR SHORTS` rail at the top is fully visible), clear scroll-busy state (Android
     * does not reliably emit `onMomentumScrollEnd` for programmatic scrolls), re-evaluate
     * the top video cleanly without tearing down mounted surfaces, and run the deferred
     * Home re-tap refresh if armed.
     */
    const finishHomeTabScrollToTop = useCallback(
        (opts?: { triggerRefresh?: boolean }) => {
            const hadResidualOffset = feedScrollYRef.current > 2;
            const shouldTriggerRefresh = Boolean(
                opts?.triggerRefresh || homeRetapPendingRefreshRef.current,
            );
            homeRetapPendingRefreshRef.current = false;
            clearHomeTabSettleTimer();
            if (hadResidualOffset) {
                scrollFeedToOffset('homeTabScrollToTopSnap', { offset: 0, animated: false });
            }
            feedFingerDownRef.current = false;
            feedScrollDragMovedRef.current = false;
            feedScrollYRef.current = 0;
            feedScrollDragOriginRef.current = 0;
            feedScrollRestOffsetRef.current = 0;
            feedScrollGoingDownRef.current = false;
            clearFeedVideoSettleTimer();
            setFeedScrollBusy(false);
            markFeedScrolling(false);
            const firstVideoPostId = openingPostVideoIdForColdStart(flatForRenderRef.current);
            if (
                firstVideoPostId &&
                isFeedFocusedRef.current &&
                feedAutoplayAllowedRef.current &&
                !feedAutoplayOverlayBlocks()
            ) {
                lastViewableVideoPostIdRef.current = firstVideoPostId;
                clearFeedVideoSettleTimer();
                rearmVisibleFeedVideoRef.current(firstVideoPostId);
            }
            if (shouldTriggerRefresh) {
                void refreshFeedRef.current({ source: 'home_retap', showSpinner: true });
            }
        },
        [clearHomeTabSettleTimer, feedAutoplayOverlayBlocks, scrollFeedToOffset],
    );

    /** Footer Home pill re-tap while already on the Newsfeed: scroll-to-top + deferred refresh. */
    useEffect(() => {
        const token = route?.params?.homeRetapAt;
        if (token == null) return;
        if (consumedHomeRetapTokenRef.current === token) return;
        consumedHomeRetapTokenRef.current = token;

        // Guard against rapid taps while an animated scroll-up or refresh is already active.
        if (inFlightRefreshRef.current || isScrollingToTopRef.current) {
            return;
        }
        const curY = feedScrollYRef.current;
        if (curY <= 2) {
            const firstVideoPostId = openingPostVideoIdForColdStart(flatForRenderRef.current);
            rearmVisibleFeedVideoRef.current(firstVideoPostId);
            void refreshFeedRef.current({ source: 'home_retap', showSpinner: true });
            return;
        }

        clearPinScrollTimers();
        clearFeedVideoSettleTimer();
        clearHomeTabSettleTimer();
        loadMoreScrollAnchorRef.current = null;
        feedFingerDownRef.current = false;
        feedScrollDragMovedRef.current = false;
        feedScrollDragOriginRef.current = 0;
        feedScrollGoingDownRef.current = false;

        // Mute audio while flying past intermediate cards, without releasing mounted surfaces.
        const firstVideoPostId = openingPostVideoIdForColdStart(flatForRenderRef.current);
        if (
            activeVideoPostIdRef.current &&
            String(activeVideoPostIdRef.current) !== String(firstVideoPostId ?? '')
        ) {
            setFeedAudioFocusPostId(null);
        }

        isScrollingToTopRef.current = true;
        homeRetapPendingRefreshRef.current = true;
        scrollFeedToOffset('homeTabScrollToTop', { offset: 0, animated: true });
        scrollTopFallbackTimerRef.current = setTimeout(() => {
            finishHomeTabScrollToTop({ triggerRefresh: true });
        }, SCROLL_TOP_FALLBACK_MS);
    }, [
        route?.params?.homeRetapAt,
        clearHomeTabSettleTimer,
        finishHomeTabScrollToTop,
        scrollFeedToOffset,
    ]);

    useEffect(() => {
        if (!isFeedFocused) return;
        const token = route?.params?.homeRetapAt;
        if (token == null) return;
        try {
            navigation?.setParams?.({ homeRetapAt: null });
        } catch {
            // ignore
        }
    }, [isFeedFocused, route?.params?.homeRetapAt, navigation]);

    /** Footer Home tab — same as web `goHomeFeed` / `resetFeed`. */
    useEffect(() => {
        const token = route?.params?.resetHomeFeedAt;
        if (token == null) return;
        if (consumedResetHomeFeedTokenRef.current === token) return;
        consumedResetHomeFeedTokenRef.current = token;
        const targetNational = user?.national || defaultNational;
        const alreadyOnHomeNational =
            !showFollowingFeed && !customLocation && active === targetNational;
        const hasLoadedPosts = pagesRef.current.some((page) => page.length > 0);
        const hasStoriesRailItems = stories24Items.some(
            (item) =>
                !isStories24AddYoursHandle(item.handle) &&
                Boolean(item.storyId || (item.storyIds && item.storyIds.length > 0)),
        );
        const missingStoriesRail =
            hasStoriesRailItems &&
            !flatForRenderRef.current.some((row) => row.kind === 'stories24');

        clearPinScrollTimers();
        clearFeedVideoSettleTimer();
        clearHomeTabSettleTimer();
        loadMoreScrollAnchorRef.current = null;

        if (alreadyOnHomeNational && hasLoadedPosts && !missingStoriesRail) {
            void clearPendingLocationFeed();
            const curY = feedScrollYRef.current;
            const firstVideoPostId = openingPostVideoIdForColdStart(flatForRenderRef.current);
            if (
                curY > 8 &&
                activeVideoPostIdRef.current &&
                String(activeVideoPostIdRef.current) !== String(firstVideoPostId ?? '')
            ) {
                setFeedAudioFocusPostId(null);
            }
            feedFingerDownRef.current = false;
            feedScrollDragMovedRef.current = false;
            feedScrollDragOriginRef.current = 0;
            feedScrollGoingDownRef.current = false;
            if (curY > 2) {
                isScrollingToTopRef.current = true;
                homeRetapPendingRefreshRef.current = true;
                scrollFeedToOffset('homeTabScrollToTop', { offset: 0, animated: true });
                scrollTopFallbackTimerRef.current = setTimeout(() => {
                    finishHomeTabScrollToTop({ triggerRefresh: true });
                }, SCROLL_TOP_FALLBACK_MS);
            } else {
                const firstVideoPostIdAtTop = openingPostVideoIdForColdStart(flatForRenderRef.current);
                rearmVisibleFeedVideoRef.current(firstVideoPostIdAtTop);
                finishHomeTabScrollToTop({ triggerRefresh: true });
            }
            return;
        }

        // Reset scroll & video state before reloading so `canShowStories24Rail` sees y=0
        // and the opening video seeds cleanly once page 1 lands.
        feedFingerDownRef.current = false;
        feedScrollDragMovedRef.current = false;
        feedScrollYRef.current = 0;
        feedScrollDragOriginRef.current = 0;
        feedScrollRestOffsetRef.current = 0;
        feedScrollGoingDownRef.current = false;
        feedScrollingRef.current = false;
        setFeedListIsScrolling(false);
        setFeedScrollBusy(false);
        if (feedScrollIdleTimerRef.current) {
            clearTimeout(feedScrollIdleTimerRef.current);
            feedScrollIdleTimerRef.current = null;
        }
        activeVideoPostIdRef.current = null;
        lastViewableVideoPostIdRef.current = null;
        setActiveFeedVideoPostId(null);
        setFeedAudioFocusPostId(null);
        scrollFeedToOffset('homeTabReset', { offset: 0, animated: false });

        void (async () => {
            await clearPendingLocationFeed();
            setShowFollowingFeed(false);
            setActive(targetNational);
            setCustomLocation(null);
            setCustomLocationLabel(null);
            setCustomLocationPlaceId(null);
            setCustomFilterType(null);
            setCustomFeedScope(null);
            setPages([]);
            setCursor(0);
            setEnd(false);
            setError(null);
            setReloadTick((t) => t + 1);
        })();
    }, [
        route?.params?.resetHomeFeedAt,
        user?.national,
        defaultNational,
        showFollowingFeed,
        customLocation,
        active,
        stories24Items,
        scrollFeedToOffset,
        finishHomeTabScrollToTop,
    ]);

    /**
     * Clear the reset/location params once this screen is focused again.
     *
     * `SET_PARAMS` only reaches a navigator while the route is attached to it. Dispatching
     * while the Home stack is detached (mid-return from Stories) produces React Navigation's
     * "was not handled by any navigator" warning, so the clear waits for focus — at which
     * point the navigator is guaranteed to be mounted and consuming params again. Deferring
     * is safe because the reset itself is idempotent and already handled above.
     */
    useEffect(() => {
        if (!isFeedFocused) return;
        const token = route?.params?.resetHomeFeedAt;
        if (token == null) return;
        try {
            navigation?.setParams?.({
                resetHomeFeedAt: null,
                location: undefined,
                locationLabel: undefined,
                locationScope: undefined,
                filterType: undefined,
                placeId: undefined,
            });
        } catch {
            // ignore
        }
    }, [isFeedFocused, route?.params?.resetHomeFeedAt, navigation]);

    useEffect(() => {
        const scope = route?.params?.nativeHomeScope;
        if (scope === 'following') {
            setShowFollowingFeed(true);
            setCustomLocation(null);
            setCustomLocationLabel(null);
            setCustomLocationPlaceId(null);
            setCustomFilterType(null);
            setCustomFeedScope(null);
            setActive('Following');
            setError(null);
            setPages([]);
            setCursor(0);
            setEnd(false);
            setReloadTick((t) => t + 1);
            try {
                navigation?.setParams?.({
                    nativeHomeScope: null,
                    location: null,
                    locationLabel: null,
                    locationScope: null,
                    filterType: null,
                    placeId: null,
                });
            } catch {
                // ignore
            }
            return;
        }
        if (scope !== 'local' && scope !== 'regional' && scope !== 'national') return;
        const tab =
            scope === 'local'
                ? (user?.local || 'Finglas')
                : scope === 'regional'
                    ? (user?.regional || 'Dublin')
                    : (user?.national || defaultNational);
        const name = tab.trim();
        if (!name) return;
        setShowFollowingFeed(false);
        setCustomLocation(null);
        setCustomLocationLabel(null);
        setCustomLocationPlaceId(null);
        setCustomFilterType(null);
        setCustomFeedScope(null);
        setActive(name);
        setError(null);
        setPages([]);
        setCursor(0);
        setEnd(false);
        setReloadTick((t) => t + 1);
        try {
            navigation?.setParams?.({
                nativeHomeScope: null,
                location: null,
                locationLabel: null,
                locationScope: null,
                filterType: null,
                placeId: null,
            });
        } catch {
            // ignore
        }
    }, [
        route?.params?.nativeHomeScope,
        user?.local,
        user?.regional,
        user?.national,
        defaultNational,
        navigation,
    ]);

    useEffect(() => {
        // A live Home-tab reset token must win; null/undefined means apply location.
        // A Discover home-scope pill uses the native tab, not a searched place.
        if (route?.params?.resetHomeFeedAt != null) return;
        const nativeHomeScope = route?.params?.nativeHomeScope;
        if (nativeHomeScope === 'local' || nativeHomeScope === 'regional' || nativeHomeScope === 'national' || nativeHomeScope === 'following') return;
        const requestedLocation = route?.params?.location;
        const requestedLabel = route?.params?.locationLabel;
        const requestedPlaceId = route?.params?.placeId;
        const requestedFilterType = route?.params?.filterType as 'location' | 'venue' | 'landmark' | undefined;
        const requestedParentFilter = route?.params?.parentFilter;
        const requestedScope = route?.params?.locationScope;
        const feedScope =
            requestedScope === 'local' || requestedScope === 'regional' || requestedScope === 'national'
                ? requestedScope
                : null;
        if (!requestedLocation || typeof requestedLocation !== 'string') return;
        // Discover / push may pass `landmark:Name` while filterType is also set —
        // keep customLocation bare so currentFilter does not become landmark:landmark:Name.
        let next = requestedLocation.trim();
        let inferredFilterType = requestedFilterType;
        const prefixed = next.match(/^(venue|landmark):(.*)$/i);
        if (prefixed) {
            inferredFilterType = prefixed[1].toLowerCase() as 'venue' | 'landmark';
            next = (prefixed[2] || '').trim();
        }
        if (!next) return;
        const labelRaw =
            typeof requestedLabel === 'string' && requestedLabel.trim()
                ? requestedLabel.trim()
                : feedHeaderLabelFromSuggestion({
                      name: next,
                      type:
                          inferredFilterType === 'venue'
                              ? 'venue'
                              : inferredFilterType === 'landmark'
                                ? 'landmark'
                                : 'location',
                  } as LocationSuggestion);
        const label = String(labelRaw || next).replace(/^(venue:|landmark:)/i, '').trim() || next;
        const placeId =
            typeof requestedPlaceId === 'string' && requestedPlaceId.trim()
                ? requestedPlaceId.trim()
                : null;
        const parentFilter =
            typeof requestedParentFilter === 'string' && requestedParentFilter.trim()
                ? requestedParentFilter.trim()
                : null;
        setShowFollowingFeed(false);
        setCustomFeedScope(feedScope);
        setCustomLocation(next);
        setCustomLocationLabel(label);
        setCustomLocationPlaceId(placeId);
        setCustomParentFilter(parentFilter);
        setCustomFilterType(
            inferredFilterType === 'venue'
                ? 'venue'
                : inferredFilterType === 'landmark'
                    ? 'landmark'
                    : 'location'
        );
        // Drop previous feed cards immediately so home posts never flash under a foreign place header.
        setPages([]);
        setCursor(0);
        setEnd(false);
        setReloadTick((t) => t + 1);
    }, [
        route?.params?.location,
        route?.params?.locationLabel,
        route?.params?.filterType,
        route?.params?.locationScope,
        route?.params?.placeId,
        route?.params?.resetHomeFeedAt,
        route?.params?.nativeHomeScope,
    ]);

    const pendingLivePostsRef = useRef<Post[]>([]);

    const flushLiveDrops = useCallback(() => {
        const incoming = pendingLivePostsRef.current;
        if (incoming.length === 0) {
            setLiveDropBadge(0);
            return;
        }
        pendingLivePostsRef.current = [];
        setLiveDropBadge(0);
        setPages((prev) => {
            const seen = new Set(prev.flat().map((p) => String(p.id)));
            const fresh = incoming.filter((p) => !seen.has(String(p.id)));
            if (fresh.length === 0) return prev;
            if (prev.length === 0) return [fresh];
            const [first, ...rest] = prev;
            return [[...fresh, ...first], ...rest];
        });
        scrollFeedToOffset('flushLiveDrops', { offset: 0, animated: true });
    }, [scrollFeedToOffset]);

    useEffect(() => {
        pendingLivePostsRef.current = [];
        setLiveDropBadge(0);
    }, [customLocation, customLocationPlaceId, active, showFollowingFeed]);

    useEffect(() => {
        if (!user?.handle || showFollowingFeed) return;
        const room = customLocationPlaceId
            ? { placeId: customLocationPlaceId }
            : { location: customLocation || active };
        if (!locationFeedRoomKey(room)) return;
        const socket = connectSocket(user.handle);
        joinLocationFeed(room);

        const onNewFeedPost = (data: any) => {
            const raw = data?.post;
            if (!raw || typeof raw !== 'object' || !raw.id) return;
            const post = decorateForUser(userId, raw);
            const feedTab = String(customLocation || active || '').trim();
            if (feedTab && feedTab.toLowerCase() !== 'discover') {
                const placeMatch =
                    customLocationPlaceId &&
                    String(post.placeId || '').trim() === String(customLocationPlaceId).trim();
                if (!placeMatch && !postMatchesLocationTab(post, feedTab)) return;
            }
            const alreadyVisible = pagesRef.current
                .flat()
                .some((p) => String(p.id) === String(post.id));
            if (alreadyVisible) return;
            if (pendingLivePostsRef.current.some((p) => String(p.id) === String(post.id))) return;
            if (feedScrollYRef.current < 80) {
                setPages((prev) => {
                    if (prev.flat().some((p) => String(p.id) === String(post.id))) return prev;
                    if (prev.length === 0) return [[post]];
                    const [first, ...rest] = prev;
                    return [[post, ...first], ...rest];
                });
                return;
            }
            pendingLivePostsRef.current = [post, ...pendingLivePostsRef.current];
            setLiveDropBadge(pendingLivePostsRef.current.length);
        };

        socket?.on('newFeedPost', onNewFeedPost);
        const busSub = DeviceEventEmitter.addListener('newFeedPost', onNewFeedPost);
        return () => {
            socket?.off('newFeedPost', onNewFeedPost);
            busSub.remove();
            leaveLocationFeed(room);
        };
    }, [
        user?.handle,
        userId,
        showFollowingFeed,
        customLocation,
        customLocationPlaceId,
        active,
    ]);

    useEffect(() => {
        pagesRef.current = pages;
        for (const p of pages.flat()) {
            lastEngagementByIdRef.current.set(String(p.id), {
                stats: p.stats,
                userLiked: p.userLiked,
            });
        }
    }, [pages]);

    // Live mode: strip cached Sarah/Bob seed posts once on mount, then refresh.
    useEffect(() => {
        if (isMockMode()) return;
        let cancelled = false;
        void (async () => {
            try {
                await clearLocalFeedPostsStorage();
            } catch {
                /* ignore */
            }
            if (!cancelled) setReloadTick((t) => t + 1);
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    // Update unread count function
    const updateUnreadCount = React.useCallback(async () => {
        if (!user?.handle) return;
        try {
            const count = await getUnreadTotal(user.handle);
            setUnreadCount(count);
            setHasInbox(count > 0);
        } catch (error) {
            console.error('Error fetching unread count:', error);
        }
    }, [user?.handle]);

    // Listen for unread messages count
    useEffect(() => {
        if (!user?.handle) return;

        // Initialize unread count
        updateUnreadCount();

        // Poll for updates every 10 seconds
        const interval = setInterval(updateUnreadCount, getInboxUnreadPollMs());

        return () => {
            clearInterval(interval);
        };
    }, [user?.handle, updateUnreadCount]);

    // Inbox badge only on focus — do not reset feed here (that raced loadMore and left an empty feed).
    useFocusEffect(
        React.useCallback(() => {
            updateUnreadCount();
        }, [updateUnreadCount])
    );

    const skipFeedFocusReloadRef = useRef(true);
    useFocusEffect(
        React.useCallback(() => {
            if (skipFeedFocusReloadRef.current) {
                skipFeedFocusReloadRef.current = false;
                return () => {
                    // Leaving Home (Boost / Search / Inbox): pause audio, keep TextureView.
                    setFeedAudioFocusPostId(null);
                    setFeedPreloadPostIds([]);
                };
            }
            // Never quiet-reload on focus. Boost/Search/Inbox returns used to replace
            // `pages`, jump scroll to the post above, and remount ExoPlayers into a
            // black/stuttering frame. Pull-to-refresh and forceRefreshAt still reload.
            skipNextFocusReloadRef.current = false;
            const y = feedScrollYRef.current;
            if (y > 40) {
                requestAnimationFrame(() => {
                    scrollFeedToOffset('focusRestore', { offset: y, animated: false });
                });
            }
            return () => {
                setFeedAudioFocusPostId(null);
                setFeedPreloadPostIds([]);
            };
        }, []),
    );

    const applyScenesPostUpdates = React.useCallback((updates: Post[]) => {
        if (!updates.length) return;
        // Prefer the pre-Scenes anchor: while Scenes is open Android can emit a bogus
        // contentOffset 0 under the modal and poison feedScrollYRef.
        const pinnedY = scenesReturnScrollYRef.current ?? feedScrollYRef.current;
        setPages((prev) =>
            prev.map((page) =>
                page.map((p) => {
                    const next = updates.find((u) => String(u.id) === String(p.id));
                    if (!next) return p;
                    return {
                        ...p,
                        ...next,
                        userLiked: next.userLiked === true,
                        stats: { ...p.stats, ...next.stats },
                    };
                }),
            ),
        );
        for (const next of updates) {
            upsertLocalPost(next);
            syncFullscreenPost(next);
        }
        // Keep the same viewport after post patches remount/remeasure rows.
        pinFeedScrollSoon(pinnedY);
    }, [pinFeedScrollSoon, syncFullscreenPost]);

    useEffect(() => subscribeScenesPostUpdates(applyScenesPostUpdates), [applyScenesPostUpdates]);

    useEffect(() => {
        if (!route?.params?.forceRefreshAt) return;
        setReloadTick((prev) => prev + 1);
    }, [route?.params?.forceRefreshAt]);

    useEffect(() => {
        return subscribePendingFeedUploads(() => {
            setPendingUploadTick((tick) => tick + 1);
        });
    }, []);

    useEffect(() => {
        let previousStatus: string | null = null;
        return subscribeUploadOverlay((state) => {
            const nextStatus = state?.status ?? null;
            const finishedOptimizing =
                previousStatus === 'uploading' && nextStatus !== 'uploading';
            previousStatus = nextStatus;
            if (!finishedOptimizing) return;
            // Header collapse is 280ms; seed after the list has the new viewport.
            scheduleFirstFeedVideoSeedRef.current();
            setTimeout(() => {
                seedFirstFeedVideoIfUnassignedRef.current();
            }, 320);
        });
    }, []);

    // Avoid leaking another account's just-created posts into this viewer's feed.
    useEffect(() => {
        recentCreatedPostsRef.current = [];
        pendingCreatedAutoplayIdRef.current = null;
    }, [userId]);

    const applyCompletedFeedPost = useCallback((tempId: string, createdPost: Post) => {
        const decorated = decorateForUser(userId, createdPost);
        if (decorated.status === 'scheduled') {
            setPendingUploadTick((tick) => tick + 1);
            return;
        }
        recentCreatedPostsRef.current = [
            decorated,
            ...recentCreatedPostsRef.current.filter((p) => String(p.id) !== String(decorated.id)),
        ].slice(0, 20);
        const feedTab = String(feedFetchCtxRef.current.filter || '').trim();
        // Never pin a new post onto a foreign location feed (Rome/Berlin ≠ Finglas).
        if (feedTab && feedTab.toLowerCase() !== 'discover' && !postMatchesLocationTab(decorated, feedTab)) {
            setPendingUploadTick((tick) => tick + 1);
            return;
        }
        setPages((prev) => {
            if (prev.length === 0) {
                return [[decorated]];
            }
            const [first, ...rest] = prev;
            const nextFirst = [
                decorated,
                ...first.filter(
                    (p) =>
                        String(p.id) !== String(tempId) &&
                        String(p.id) !== String(decorated.id),
                ),
            ];
            return [nextFirst, ...rest];
        });
        setPendingUploadTick((tick) => tick + 1);
        armCreatedFeedPostAutoplayRef.current(decorated);
    }, [userId]);
    applyCompletedFeedPostRef.current = applyCompletedFeedPost;

    useEffect(() => {
        const unsubscribe = subscribePendingFeedUploadComplete((tempId, createdPost) => {
            applyCompletedFeedPostRef.current(tempId, createdPost);
        });
        // navigation.reset after Share can remount Feed before the upload finishes.
        // If complete already fired, recover the post and arm autoplay from here.
        const missed = peekLastCompletedFeedPost();
        if (missed && Date.now() - missed.at < 120000) {
            applyCompletedFeedPostRef.current(missed.tempId, missed.post);
        }
        return unsubscribe;
    }, [userId, applyCompletedFeedPost]);

    const applyFeedPageResult = React.useCallback(
        (items: Post[], nextCursor: string | number | null) => {
            const feedTab = String(feedFetchCtxRef.current.filter || '').trim();
            const recent = recentCreatedPostsRef.current
                .map((p) => {
                    const live = getLocalPostById(p.id);
                    const merged = live
                        ? {
                              ...p,
                              ...live,
                              stats: { ...p.stats, ...live.stats },
                          }
                        : p;
                    return decorateForUser(userId, merged);
                })
                .filter((p) => {
                    if (!feedTab || feedTab.toLowerCase() === 'discover') return true;
                    return postMatchesLocationTab(p, feedTab);
                });
            recentCreatedPostsRef.current = recent;
            const recentIds = new Set(recent.map((p) => String(p.id)));
            const withoutDupes = items.filter((p) => !recentIds.has(String(p.id)));
            let merged = recent.length > 0 ? [...recent, ...withoutDupes] : items;
            // Keep counters already shown this session when Laravel still returns 0.
            // Home clears `pages` before refetch, so do not read pagesRef here.
            merged = merged.map((p) => {
                const prev = lastEngagementByIdRef.current.get(String(p.id));
                if (!prev) return p;
                return {
                    ...p,
                    userLiked: p.userLiked === true || prev.userLiked === true,
                    stats: mergeEngagementStats(p.stats, prev.stats),
                };
            });
            // Hard guard: never render a card on a place feed unless the post tag matches.
            if (isLocationScopedFeedTab(feedTab)) {
                const leaks = findLocationFeedLeaks(merged, feedTab);
                if (leaks.length > 0) {
                    console.warn(
                        `[location-guard] blocked ${leaks.length} post(s) from "${feedTab}":`,
                        leaks.slice(0, 8).join(', '),
                    );
                }
                merged = filterPostsForLocationFeed(merged, feedTab);
            }
            console.log('[FeedScreen] applyFeedPageResult', {
                feedTab,
                incoming: items.length,
                kept: merged.length,
                sample: merged.slice(0, 5).map((p) => p.userHandle),
            });
            const lastCompleted = peekLastCompletedFeedPost();
            if (lastCompleted && Date.now() - lastCompleted.at < 120000) {
                const decoratedLast = decorateForUser(userId, lastCompleted.post);
                const feedTabForLast = String(feedFetchCtxRef.current.filter || '').trim();
                const lastFitsTab =
                    !feedTabForLast ||
                    feedTabForLast.toLowerCase() === 'discover' ||
                    postMatchesLocationTab(decoratedLast, feedTabForLast);
                if (
                    lastFitsTab &&
                    decoratedLast.status !== 'scheduled' &&
                    !merged.some((p) => String(p.id) === String(decoratedLast.id))
                ) {
                    merged = [decoratedLast, ...merged];
                    recentCreatedPostsRef.current = [
                        decoratedLast,
                        ...recentCreatedPostsRef.current.filter(
                            (p) => String(p.id) !== String(decoratedLast.id),
                        ),
                    ].slice(0, 20);
                }
            }
            merged = unifyLoadedFeedFollow(merged, {
                followingFeed: feedTab.toLowerCase() === 'discover',
                viewerHandle: feedFetchCtxRef.current.viewerHandle,
                userId,
            });
            if (merged.length > 0) {
                setPages([merged]);
                setCursor(nextCursor);
                setEnd(nextCursor == null);
                const pendingCreatedId = pendingCreatedAutoplayIdRef.current;
                const pendingCreated = pendingCreatedId
                    ? merged.find((p) => String(p.id) === pendingCreatedId)
                    : undefined;
                const lastCompletedPost =
                    lastCompleted && Date.now() - lastCompleted.at < 120000
                        ? merged.find((p) => String(p.id) === String(lastCompleted.post.id))
                        : undefined;
                const armTarget = pendingCreated ?? lastCompletedPost;
                if (armTarget && postHasVideoMedia(armTarget)) {
                    armCreatedFeedPostAutoplayRef.current(armTarget);
                } else {
                    scheduleFirstFeedVideoSeedRef.current();
                    void import('../api/postsStorage.native')
                        .then((m) => m.peekPendingCreatedPostNative())
                        .then((stored) => {
                            if (!stored || !postHasVideoMedia(stored)) return;
                            const createdAt = postCreatedAtMs(stored);
                            if (!createdAt || Date.now() - createdAt > 120000) return;
                            const decoratedStored = decorateForUser(userId, stored);
                            const feedTabStored = String(feedFetchCtxRef.current.filter || '').trim();
                            if (
                                feedTabStored &&
                                feedTabStored.toLowerCase() !== 'discover' &&
                                !postMatchesLocationTab(decoratedStored, feedTabStored)
                            ) {
                                return;
                            }
                            setPages((prev) => {
                                const flatPrev = prev.flat();
                                if (flatPrev.some((p) => String(p.id) === String(decoratedStored.id))) {
                                    return prev;
                                }
                                return [[decoratedStored, ...flatPrev]];
                            });
                            armCreatedFeedPostAutoplayRef.current(decoratedStored);
                            return import('../api/postsStorage.native').then((m) =>
                                m.consumePendingCreatedPostNative(),
                            );
                        })
                        .catch(() => {});
                }
                scheduleFirstFeedVideoSeedRef.current();
            } else {
                setPages([]);
                setCursor(0);
                setEnd(true);
            }
        },
        [userId],
    );

    // A cancelled or failed reload must not throw away cards already on screen.
    // The text post is pinned in memory; the clip was loaded earlier and would vanish.
    const retainLoadedFeed = React.useCallback(() => {
        const feedTab = String(feedFetchCtxRef.current.filter || '').trim();
        const recent = recentCreatedPostsRef.current
            .map((p) => decorateForUser(userId, p))
            .filter((p) => {
                if (!feedTab || feedTab.toLowerCase() === 'discover') return true;
                return postMatchesLocationTab(p, feedTab);
            });
        const recentIds = new Set(recent.map((p) => String(p.id)));
        setPages((prev) => {
            const existing = prev.flat().filter((p) => !recentIds.has(String(p.id)));
            const merged = recent.length > 0 ? [...recent, ...existing] : existing;
            if (merged.length === 0) return prev;
            return [merged];
        });
        const pendingCreatedId = pendingCreatedAutoplayIdRef.current;
        const pendingCreated = pendingCreatedId
            ? recent.find((p) => String(p.id) === pendingCreatedId)
            : undefined;
        const lastCompleted = peekLastCompletedFeedPost();
        const lastCompletedPost =
            lastCompleted && Date.now() - lastCompleted.at < 120000
                ? recent.find((p) => String(p.id) === String(lastCompleted.post.id))
                : undefined;
        const armTarget = pendingCreated ?? lastCompletedPost;
        if (armTarget && postHasVideoMedia(armTarget)) {
            armCreatedFeedPostAutoplayRef.current(armTarget);
        }
    }, [userId]);

    const reloadFeedFromStart = React.useCallback(async (opts?: { quiet?: boolean }) => {
        const gen = ++feedLoadGenRef.current;
        // Pull-to-refresh / Home re-tap keeps existing cards and pagination state intact
        // until a confirmed response commits; cold loads reset bookkeeping and show skeleton.
        if (!opts?.quiet) {
            loadedCursorsRef.current = new Set();
            setEnd(false);
            resetFeedListLayoutBookkeeping();
            setInitialLoading(true);
        }
        setError(null);
        // Laravel feed returns SQLite immediately; keep headroom above client fetch (20s)
        // so place switches are not aborted while the request is still in flight.
        const timeoutMs = Platform.OS === 'web' ? 20000 : 25000;

        const makeLoadTimeout = () => {
            let loadTimeoutId: ReturnType<typeof setTimeout> | undefined;
            const promise = new Promise<never>((_, reject) => {
                loadTimeoutId = setTimeout(
                    () => reject(new Error('Feed load timed out')),
                    timeoutMs,
                );
            });
            return { promise, clear: () => loadTimeoutId && clearTimeout(loadTimeoutId) };
        };

        const runFetch = () => fetchInitialVisibleFeed(buildFeedFetchParams(0));
        const firstTimeout = makeLoadTimeout();
        try {
            const result = await Promise.race([runFetch(), firstTimeout.promise]);
            if (gen !== feedLoadGenRef.current) return;
            loadedCursorsRef.current = new Set();
            applyFeedPageResult(result.items, result.nextCursor);
        } catch (err) {
            if (gen !== feedLoadGenRef.current) return;
            const aborted = isAbortLikeError(err);
            if (aborted) {
                console.warn('Feed load cancelled:', err);
            } else {
                console.error('Error loading feed:', err);
            }
            const errMsg = err instanceof Error ? err.message : String(err ?? '');
            const looksLikeCorruptJson =
                err instanceof SyntaxError ||
                /JSON\s*Parse|Unexpected .* position|at position \d+/i.test(errMsg);

            // Only clear posts cache on corrupt JSON — never wipe collections on timeouts.
            if (looksLikeCorruptJson) {
                try {
                    const { clearCorruptPostsStorageNative } = await import('../api/postsStorage.native');
                    await clearCorruptPostsStorageNative();
                } catch {
                    /* ignore */
                }
                try {
                    if (typeof localStorage !== 'undefined') {
                        localStorage.removeItem('clips_app_posts');
                    }
                } catch {
                    /* ignore */
                }
            }

            if (isLaravelApiEnabled()) {
                // Soft-fail only: don't poison the whole session so login/upload keep working.
                console.warn('[FeedScreen] feed load failed (Laravel still enabled for auth/upload)');
            }

            const retryTimeout = makeLoadTimeout();
            try {
                const retryResult = await Promise.race([runFetch(), retryTimeout.promise]);
                if (gen !== feedLoadGenRef.current) return;
                loadedCursorsRef.current = new Set();
                applyFeedPageResult(retryResult.items, retryResult.nextCursor);
                return;
            } catch (retryErr) {
                if (isAbortLikeError(retryErr)) {
                    console.warn('Feed recover retry cancelled:', retryErr);
                } else {
                    console.error('Feed recover retry failed:', retryErr);
                }
            } finally {
                retryTimeout.clear();
            }

            if (gen !== feedLoadGenRef.current) return;
            // Leave the clip (and anything else already painted) in place, and keep
            // the post that just finished on top.
            retainLoadedFeed();
            if (aborted) return;

            const msg = err instanceof Error ? err.message : '';
            setError(
                msg.includes('timed out')
                    ? 'Feed load timed out — pull to refresh'
                    : describeFetchError(err),
            );
        } finally {
            firstTimeout.clear();
            if (gen === feedLoadGenRef.current) {
                setInitialLoading(false);
            }
        }
    }, [applyFeedPageResult, buildFeedFetchParams, retainLoadedFeed]);

    reloadFeedFromStartRef.current = reloadFeedFromStart;

    const loadedCursorsRef = useRef<Set<string>>(new Set());
    const loadedPostIdsRef = useRef<Set<string>>(new Set());
    const loadedDigestKeysRef = useRef<Set<string>>(new Set());
    const isCuratedFeedPost = (post: Post): boolean => {
        const handle = String(post.userHandle || '').trim().toLowerCase();
        return Boolean(post.isCurated || post.sourceType === 'rss' || handle === 'gazetteerdigest');
    };
    const digestDedupKeys = (post: Post): string[] => {
        if (!isCuratedFeedPost(post)) return [];
        const keys: string[] = [];
        const rawUrl = String(post.sourceUrl || '').trim().toLowerCase();
        if (rawUrl) {
            const cleanUrl = rawUrl.split('#')[0].split('?')[0].replace(/\/+$/, '');
            keys.push(`digest:url:${cleanUrl || rawUrl}`);
        }
        const rawText = String(post.caption || post.text || '').trim();
        const firstLine = (rawText.split(/\r?\n/)[0] || rawText)
            .trim()
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .slice(0, 140);
        if (firstLine) {
            keys.push(`digest:txt:${firstLine}`);
        }
        return keys;
    };

    const archivedIdsCacheRef = useRef<{ viewerUserId: string; ids: Set<string> } | null>(null);
    const getCachedArchivedIds = React.useCallback(async (viewerUserId: string): Promise<Set<string>> => {
        const key = String(viewerUserId ?? '');
        if (archivedIdsCacheRef.current && archivedIdsCacheRef.current.viewerUserId === key) {
            return archivedIdsCacheRef.current.ids;
        }
        const ids = await getArchivedFeedPostIdsMobile(key).catch(() => new Set<string>());
        archivedIdsCacheRef.current = { viewerUserId: key, ids };
        return ids;
    }, []);

    const loadMore = React.useCallback(async () => {
        if (loadingMoreRef.current || isScrollingToTopRef.current || inFlightRefreshRef.current) {
            return;
        }
        if (initialLoading || end || cursor === null) {
            return;
        }
        loadingMoreRef.current = true;
        const tLoadMore0 = performance.now();
        const rendersAtStart = feedScreenRenderCountRef.current;
        const gen = feedLoadGenRef.current;
        // Capture before the footer mounts. A later onScroll(0) must not replace this.
        if (!feedFingerDownRef.current && feedScrollYRef.current > 80) {
            loadMoreScrollAnchorRef.current = feedScrollYRef.current;
        }
        setLoadingMore(true);
        setError(null);
        try {
            const archivedIds = await getCachedArchivedIds(feedFetchCtxRef.current.viewerUserId);
            const feedTab = String(feedFetchCtxRef.current.filter || '').trim();
            let walkCursor: string | number | null = cursor;
            let appended: Post[] = [];
            for (let step = 0; step < 16; step += 1) {
                if (gen !== feedLoadGenRef.current) return;
                const cursorKey = String(walkCursor ?? '');
                if (!cursorKey || loadedCursorsRef.current.has(cursorKey)) {
                    setEnd(true);
                    return;
                }
                loadedCursorsRef.current.add(cursorKey);
                const page = await fetchVisibleFeedPage(buildFeedFetchParams(walkCursor), archivedIds);
                const located = isLocationScopedFeedTab(feedTab)
                    ? filterPostsForLocationFeed(page.items, feedTab)
                    : page.items;
                const batchSeenIds = new Set<string>();
                const batchSeenDigest = new Set<string>();
                const fresh = located.filter((p) => {
                    const id = String(p.id);
                    if (loadedPostIdsRef.current.has(id) || batchSeenIds.has(id)) return false;
                    const dKeys = digestDedupKeys(p);
                    if (
                        dKeys.some(
                            (k) => loadedDigestKeysRef.current.has(k) || batchSeenDigest.has(k),
                        )
                    ) {
                        return false;
                    }
                    batchSeenIds.add(id);
                    for (const k of dKeys) batchSeenDigest.add(k);
                    return true;
                });
                const nextCursorKey = page.nextCursor == null ? '' : String(page.nextCursor);
                const cursorWrapped =
                    nextCursorKey !== '' &&
                    (nextCursorKey === cursorKey || loadedCursorsRef.current.has(nextCursorKey));
                if (fresh.length > 0) {
                    appended = fresh;
                    walkCursor = cursorWrapped ? null : page.nextCursor;
                    break;
                }
                if (page.nextCursor == null || cursorWrapped) {
                    setEnd(true);
                    return;
                }
                walkCursor = page.nextCursor;
            }
            if (gen !== feedLoadGenRef.current) return;
            if (appended.length > 0) {
                const safeAppended = unifyLoadedFeedFollow(appended, {
                    followingFeed: feedTab.toLowerCase() === 'discover',
                    viewerHandle: feedFetchCtxRef.current.viewerHandle,
                    userId,
                });
                if (safeAppended.length === 0) {
                    setCursor(walkCursor);
                    setEnd(walkCursor == null);
                    return;
                }
                const tCommit = performance.now();
                const rendersBeforeCommit = feedScreenRenderCountRef.current;
                const batchCount = safeAppended.length;
                setPages((prev) => {
                    const existingIds = new Set<string>();
                    const existingDigest = new Set<string>();
                    for (const page of prev) {
                        for (const p of page) {
                            existingIds.add(String(p.id));
                            for (const k of digestDedupKeys(p)) existingDigest.add(k);
                        }
                    }
                    const deduped = safeAppended.filter((p) => {
                        const id = String(p.id);
                        if (existingIds.has(id)) return false;
                        const dKeys = digestDedupKeys(p);
                        if (dKeys.some((k) => existingDigest.has(k))) return false;
                        existingIds.add(id);
                        for (const k of dKeys) existingDigest.add(k);
                        return true;
                    });
                    return deduped.length > 0 ? [...prev, deduped] : prev;
                });
                setCursor(walkCursor);
                setEnd(walkCursor == null);
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        // Pagination appends rows without a scroll. If the previous
                        // owner was released during that handoff, re-arm the MP4
                        // that is still sitting in the viewport.
                        if (
                            !feedScrollingRef.current &&
                            !feedFingerDownRef.current &&
                            !activeVideoPostIdRef.current &&
                            feedAutoplayAllowedRef.current &&
                            !feedAutoplayOverlayBlocks()
                        ) {
                            const recovered = recoverFeedVideoLandingId(
                                flatForRenderRef.current,
                                lastVisiblePostIdsRef.current,
                                lastPartialPostIdsRef.current,
                                lastOnScreenPostIdsRef.current,
                                feedScrollGoingDownRef.current,
                            );
                            if (recovered) {
                                lastViewableVideoPostIdRef.current = recovered;
                                scheduleActiveFeedVideoRef.current(recovered, true);
                            }
                        }
                        const tPainted = performance.now();
                        const b = perfCommitBreakdownRef.current;
                        const rendersTotal = feedScreenRenderCountRef.current - rendersAtStart;
                        const rendersOnCommit = feedScreenRenderCountRef.current - rendersBeforeCommit;
                        console.log(
                            `[FEED_PERF:batch] items=${batchCount} rows=${b.rows} ` +
                            `fetchTotal=${(tCommit - tLoadMore0).toFixed(1)}ms ` +
                            `commitToPaint=${(tPainted - tCommit).toFixed(1)}ms ` +
                            `total=${(tPainted - tLoadMore0).toFixed(1)}ms ` +
                            `suggested=${b.suggestedMs.toFixed(1)}ms flatForRender=${b.flatForRenderMs.toFixed(1)}ms ` +
                            `layoutFx=${b.layoutEffectMs.toFixed(1)}ms renders=${rendersTotal}(commit:${rendersOnCommit})`,
                        );
                    });
                });
            } else {
                setEnd(true);
            }
        } catch (err) {
            if (gen !== feedLoadGenRef.current) return;
            if (isAbortLikeError(err)) {
                console.warn('Feed page load cancelled:', err);
            } else {
                console.error('Error loading feed:', err);
                setError('Failed to load feed');
            }
        } finally {
            loadingMoreRef.current = false;
            setLoadingMore(false);
            const anchoredAt = loadMoreScrollAnchorRef.current;
            setTimeout(() => {
                if (loadMoreScrollAnchorRef.current === anchoredAt) {
                    loadMoreScrollAnchorRef.current = null;
                }
            }, 450);
        }
    }, [buildFeedFetchParams, cursor, end, getCachedArchivedIds, initialLoading, userId]);

    // Mask the previous scope the instant the location/scope changes: clear the cards and
    // show the pulsing skeleton until the new page lands. The list is keyed by
    // `feedScopeListKey`, so this never leaves stale posts under the new location pill.
    const prevFeedScopeRef = useRef(feedFetchFilter);
    useEffect(() => {
        if (prevFeedScopeRef.current === feedFetchFilter) return;
        prevFeedScopeRef.current = feedFetchFilter;
        resetFeedListLayoutBookkeeping();
        loadedCursorsRef.current = new Set();
        lastViewableVideoPostIdRef.current = null;
        activeVideoPostIdRef.current = null;
        setActiveFeedVideoPostId(null);
        setFeedAudioFocusPostId(null);
        setPages([]);
        setCursor(0);
        setEnd(false);
        setError(null);
        setInitialLoading(true);
    }, [feedFetchFilter]);

    useEffect(() => {
        const t = setTimeout(() => {
            if (inFlightRefreshRef.current) return;
            void reloadFeedFromStartRef.current();
        }, 0);
        return () => clearTimeout(t);
    }, [reloadTick, feedFetchFilter, userId]);

    const feedPostCount = useMemo(() => pages.flat().length, [pages]);

    const retryFeedLoad = React.useCallback(() => {
        if (feedRetryBusyRef.current) return;
        feedRetryBusyRef.current = true;
        setError(null);
        setReloadTick((t) => t + 1);
        setTimeout(() => {
            feedRetryBusyRef.current = false;
        }, 800);
    }, []);

    const refreshFeed = React.useCallback(
        async ({
            source,
            showSpinner = true,
        }: {
            source: 'pull' | 'home_retap' | 'manual';
            showSpinner?: boolean;
        }) => {
            const now = Date.now();
            if (inFlightRefreshRef.current) {
                return;
            }
            if (source === 'home_retap' && isScrollingToTopRef.current) {
                return;
            }
            if (
                source === 'home_retap' &&
                now - lastRefreshAtRef.current < HOME_RETAP_COOLDOWN_MS
            ) {
                return;
            }
            inFlightRefreshRef.current = true;
            lastRefreshAtRef.current = now;
            beginCarouselVisit();
            setRefreshSource(source);
            if (showSpinner) {
                setRefreshing(true);
            }
            clearRefreshSafetyTimer();
            clearRefreshMinVisibleTimer();
            refreshSafetyTimerRef.current = setTimeout(() => {
                refreshSafetyTimerRef.current = null;
                clearRefreshMinVisibleTimer();
                inFlightRefreshRef.current = false;
                setRefreshing(false);
                setRefreshSource(null);
            }, REFRESH_SAFETY_TIMEOUT_MS);
            try {
                reloadStoriesRailRef.current();
                await reloadFeedFromStartRef.current({ quiet: true });
                if (source === 'home_retap' && feedScrollYRef.current <= 48) {
                    const firstVideoPostId = openingPostVideoIdForColdStart(flatForRenderRef.current);
                    rearmVisibleFeedVideoRef.current(firstVideoPostId);
                }
                if (showSpinner) {
                    const remaining = REFRESH_MIN_VISIBLE_MS - (Date.now() - now);
                    if (remaining > 0) {
                        await new Promise<void>((resolve) => {
                            refreshMinVisibleTimerRef.current = setTimeout(() => {
                                refreshMinVisibleTimerRef.current = null;
                                resolve();
                            }, remaining);
                        });
                    }
                }
            } catch (err) {
                console.error(`Feed refresh (${source}) failed:`, err);
            } finally {
                clearRefreshMinVisibleTimer();
                clearRefreshSafetyTimer();
                inFlightRefreshRef.current = false;
                lastRefreshAtRef.current = Date.now();
                setRefreshing(false);
                setRefreshSource(null);
            }
        },
        [clearRefreshMinVisibleTimer, clearRefreshSafetyTimer],
    );
    refreshFeedRef.current = refreshFeed;

    const handleTabChange = (tab: Tab) => {
        setError(null);
        if (tab === 'Following') {
            setShowFollowingFeed(true);
            setCustomLocation(null);
            setCustomLocationLabel(null);
            setCustomLocationPlaceId(null);
            setCustomFilterType(null);
            setCustomFeedScope(null);
            setActive('Following'); // Set active to Following so it's highlighted
        } else {
            setShowFollowingFeed(false);
            setCustomLocation(null);
            setCustomLocationLabel(null);
            setCustomLocationPlaceId(null);
            setCustomFilterType(null);
            setCustomFeedScope(null);
            setCustomParentFilter(null);
            setActive(tab);
        }
        try {
            navigation?.setParams?.({
                location: undefined,
                locationLabel: undefined,
                locationScope: undefined,
                filterType: undefined,
                placeId: undefined,
                parentFilter: undefined,
            });
        } catch {
            // ignore
        }
        setReloadTick((t) => t + 1);
    };

    const applyCustomLocationFeed = useCallback(
        (selection: PlaceFeedSelection, filterType: 'location' | 'venue' | 'landmark') => {
            const resolvedType =
                selection.filterType === 'venue' || selection.filterType === 'landmark'
                    ? selection.filterType
                    : filterType;
            void recordVisitedFeedPlaceNative(selection.filter, selection.label);
            setShowFollowingFeed(false);
            setCustomFeedScope(selection.scope);
            setCustomLocation(selection.filter);
            setCustomLocationLabel(selection.label);
            setCustomLocationPlaceId(selection.placeId?.trim() || null);
            setCustomFilterType(resolvedType);
            setCustomParentFilter(selection.parentFilter?.trim() || null);
            setError(null);
            setPages([]);
            setCursor(0);
            setEnd(false);
            setReloadTick((t) => t + 1);
            try {
                navigation?.setParams?.({
                    location: selection.filter,
                    locationLabel: selection.label,
                    locationScope: selection.scope,
                    filterType: resolvedType,
                    placeId: selection.placeId || undefined,
                    parentFilter: selection.parentFilter || undefined,
                });
            } catch {
                // ignore
            }
        },
        [navigation]
    );

    const handleHeaderLocationSearch = useCallback(
        (
            location: string,
            filterType: 'location' | 'venue' | 'landmark' = 'location',
            meta?: { label?: string; placeId?: string | null; scope?: string }
        ) => {
            const filter = location.trim();
            if (!filter) return;
            const label = (meta?.label ?? filter).trim() || filter;
            const scope =
                meta?.scope === 'local' || meta?.scope === 'regional' || meta?.scope === 'national'
                    ? meta.scope
                    : 'national';
            applyCustomLocationFeed(
                {
                    filter,
                    label,
                    fullName: filter,
                    scope,
                    placeId: meta?.placeId?.trim() || null,
                },
                filterType
            );
        },
        [applyCustomLocationFeed]
    );

    const handleHeaderPlacePick = useCallback(
        (suggestion: LocationSuggestion, filterType: 'location' | 'venue' | 'landmark') => {
            const typed: LocationSuggestion =
                filterType === 'venue' || filterType === 'landmark'
                    ? { ...suggestion, type: filterType }
                    : suggestion;
            if (filterType === 'location' && getPlaceFeedPickerOptions(typed)) {
                openFeedLocationPicker({ suggestion: typed, kind: filterType });
                return;
            }
            applyCustomLocationFeed(resolvePlaceFeedSelection(typed), filterType);
        },
        [applyCustomLocationFeed]
    );

    useFocusEffect(
        React.useCallback(() => {
            let cancelled = false;
            void (async () => {
                const pending = await readPendingLocationFeed();
                if (!pending || cancelled) return;
                await clearPendingLocationFeed();
                const scope: FeedScope =
                    pending.scope === 'local' || pending.scope === 'regional' || pending.scope === 'national'
                        ? pending.scope
                        : 'national';
                setShowFollowingFeed(false);
                setActive((prev) => (prev === 'Following' ? defaultNational : prev));
                applyCustomLocationFeed(
                    {
                        filter: pending.filter,
                        label: pending.label,
                        fullName: pending.filter,
                        scope,
                        placeId: pending.placeId ?? null,
                        filterType: pending.filterType,
                        parentFilter: pending.parentFilter ?? null,
                    },
                    pending.filterType
                );
            })();
            return () => {
                cancelled = true;
            };
        }, [applyCustomLocationFeed, defaultNational])
    );

    const clearCustomLocation = () => {
        void clearPendingLocationFeed();
        setShowFollowingFeed(false);
        setActive(user?.national || defaultNational);
        setCustomLocation(null);
        setCustomLocationLabel(null);
        setCustomLocationPlaceId(null);
        setCustomFilterType(null);
        setCustomParentFilter(null);
        setCustomFeedScope(null);
        setPages([]);
        setCursor(0);
        setEnd(false);
        setError(null);
        setReloadTick((t) => t + 1);
        try {
            navigation?.setParams?.({
                location: undefined,
                locationLabel: undefined,
                locationScope: undefined,
                filterType: undefined,
                placeId: undefined,
                parentFilter: undefined,
                resetHomeFeedAt: undefined,
            });
        } catch {
            // ignore
        }
    };

    // Uploading/failed placeholders live in UploadProgressToast only — not in the feed list.
    const pendingPosts = React.useMemo(() => [], [pendingUploadTick]);

    const flatPosts = React.useMemo(() => {
        const pendingIds = new Set(pendingPosts.map((p) => p.id));
        const seen = new Set<string>();
        const seenDigest = new Set<string>();
        const MIN_ORGANIC_GAP = 2;
        const spaced: Post[] = [];
        let totalOrganicSoFar = 0;
        let organicSinceCurated = 0;
        let lastWasCurated = false;

        // Space curated/digest posts strictly per page so appending page 2+ never
        // inserts a GazetteerDigest card into an earlier page above the viewport.
        for (const page of pages) {
            const pageOrganic: Post[] = [];
            const pageCurated: Post[] = [];
            for (const p of page) {
                if (pendingIds.has(p.id)) continue;
                const key = String(p.id);
                if (seen.has(key)) continue;
                const dKeys = digestDedupKeys(p);
                if (dKeys.some((k) => seenDigest.has(k))) continue;
                seen.add(key);
                for (const k of dKeys) seenDigest.add(k);
                if (isCuratedFeedPost(p)) {
                    pageCurated.push(p);
                } else {
                    pageOrganic.push(p);
                }
            }
            if (pageOrganic.length === 0) {
                if (totalOrganicSoFar === 0) {
                    const take = pageCurated.slice(0, 3);
                    for (const c of take) spaced.push(c);
                    if (take.length > 0) lastWasCurated = true;
                } else if (
                    !lastWasCurated &&
                    organicSinceCurated >= MIN_ORGANIC_GAP &&
                    pageCurated.length > 0
                ) {
                    spaced.push(pageCurated[0]);
                    organicSinceCurated = 0;
                    lastWasCurated = true;
                }
                continue;
            }
            let curatedIdx = 0;
            for (const post of pageOrganic) {
                spaced.push(post);
                totalOrganicSoFar += 1;
                organicSinceCurated += 1;
                lastWasCurated = false;
                if (organicSinceCurated >= MIN_ORGANIC_GAP && curatedIdx < pageCurated.length) {
                    spaced.push(pageCurated[curatedIdx]);
                    curatedIdx += 1;
                    organicSinceCurated = 0;
                    lastWasCurated = true;
                }
            }
        }
        loadedPostIdsRef.current = seen;
        loadedDigestKeysRef.current = seenDigest;
        return [...pendingPosts, ...spaced];
    }, [pages, pendingPosts]);

    const flatStream = React.useMemo((): FeedStreamRow[] => {
        // Organic posts already surfaced in the feed should not carry duplicate
        // Promoted banners when paidSurface owns paid-slot delivery.
        const organicPosts = paidSurface
            ? flatPosts.map((p) => (p.isBoosted ? { ...p, isBoosted: false } : p))
            : flatPosts;
        const feedItems: FeedStreamRow[] = [
            ...organicPosts.map((p) => ({ type: 'post' as const, item: p, createdAt: p.createdAt || 0 })),
            ...ads.map((a) => ({ type: 'ad' as const, item: a, createdAt: a.createdAt || 0 })),
        ];
        return feedItems;
    }, [flatPosts, ads, paidSurface]);

    const visiblePaidSlots = React.useMemo(
        () =>
            paidSlotPosts.filter((post) => {
                const handle = String(post.userHandle || '').replace(/^@/, '').trim().toLowerCase();
                return !handle || !hiddenBusinesses.has(handle);
            }),
        [paidSlotPosts, hiddenBusinesses],
    );

    const blendedStream = React.useMemo(
        () => (paidSurface ? blendPaidFeedRows(flatStream, visiblePaidSlots, paidSurface) : flatStream),
        [flatStream, visiblePaidSlots, paidSurface],
    );

    const visibleServerPlaceSuggestions = React.useMemo(
        () => serverPlaceSuggestions?.filter((row) => !isPlaceDisliked(row.matchedPlace)),
        [serverPlaceSuggestions, placeFeedbackRevision],
    );

    const previewSuggestedCards =
        !customLocation &&
        !showFollowingFeed &&
        String(active || '').trim().toLowerCase() === 'ireland';

    const feedScreenRenderCountRef = useRef(0);
    feedScreenRenderCountRef.current += 1;
    const perfCommitBreakdownRef = useRef({
        suggestedMs: 0,
        flatForRenderMs: 0,
        layoutEffectMs: 0,
        rows: 0,
    });

    const flatWithSuggested = React.useMemo(
        () => {
            const t0 = performance.now();
            const res = buildFlatWithSuggested({
                flat: blendedStream,
                user: user ?? null,
                userId,
                activeTab: String(active || user?.national || 'Ireland'),
                customLocation,
                suggestedCardsV2Enabled: true,
                previewSuggestedCards,
                suggestedPlacesPrefs,
                serverPlaceSuggestions: visibleServerPlaceSuggestions,
                businessStripEligible,
                businessLastShown,
                hiddenBusinesses,
                likedBusinesses,
                promotedLocalPosts: promotedLocalBusinesses,
                homeFeedScope: headerFeedScope === 'following' ? 'following' : headerFeedScope,
            });
            perfCommitBreakdownRef.current.suggestedMs = performance.now() - t0;
            return res;
        },
        [
            blendedStream,
            user,
            userId,
            active,
            customLocation,
            previewSuggestedCards,
            suggestedPlacesPrefs,
            visibleServerPlaceSuggestions,
            businessStripEligible,
            businessLastShown,
            hiddenBusinesses,
            likedBusinesses,
            promotedLocalBusinesses,
            headerFeedScope,
        ],
    );

    const flat = flatPosts;

    const showInterestsFeedCard = React.useMemo(() => {
        if (!user || interestsCardDismissed) return false;
        if ((user.interests?.length ?? 0) >= MAX_INTEREST_SELECTIONS) return false;
        if (onboardingDismissed === null || onboardingDismissed) return false;
        return true;
    }, [user, interestsCardDismissed, onboardingDismissed]);

    const saveInterests = React.useCallback(
        (next: string[]) => {
            if (!user) return;
            login({ ...user, interests: next });
            void updateAuthProfile({ interests: next }).catch(() => undefined);
            void AsyncStorage.removeItem(INTERESTS_ONBOARDING_DISMISSED_KEY);
        },
        [login, user],
    );

    const suggestedFollowerSuggestion = React.useMemo((): SuggestedFollowerSuggestion | null => {
        if (!user || customLocation || suggestedFollowerDismissed) return null;
        // Once page one has painted, flatForRender locks this slot so rescanning
        // 24/36/48+ posts on pagination append produces no visible change.
        if (feedPaintedPostRowsRef.current) {
            return feedShownSuggestedFollowerRef.current;
        }
        const posts = flatWithSuggested
            .filter((x): x is { type: 'post'; item: Post; createdAt: number } => x.type === 'post')
            .map((x) => x.item);
        return buildSuggestedFollowerFromPosts(posts, user, hiddenFollowerHandles);
    }, [flatWithSuggested, user, customLocation, suggestedFollowerDismissed, hiddenFollowerHandles]);

    const showSuggestedFollowerCard = Boolean(suggestedFollowerSuggestion);

    const showStories24Rail = React.useMemo(
        () =>
            stories24Items.some(
                (item) =>
                    !isStories24AddYoursHandle(item.handle) &&
                    Boolean(item.storyId || (item.storyIds && item.storyIds.length > 0)),
            ),
        [stories24Items],
    );

    React.useEffect(() => {
        const pending = pendingStories24CollapseRef.current;
        if (!pending) return;
        if (!showStories24Rail) {
            pendingStories24CollapseRef.current = null;
            return;
        }
        const handleKey = normalizeStories24Handle(pending.handle);
        const hasCard = stories24Items.some(
            (item) => normalizeStories24Handle(item.handle) === handleKey,
        );
        if (!hasCard) {
            pendingStories24CollapseRef.current = null;
            return;
        }
        pendingStories24CollapseRef.current = null;
        setStories24CollapsePayload((prev) =>
            prev && normalizeStories24Handle(prev.handle) === handleKey ? prev : pending,
        );
    }, [showStories24Rail, stories24Items]);

    const openStoryFromRail = React.useCallback(
        (item: Stories24RailItem, railHandles: string[]) => {
            if (isStories24AddYoursHandle(item.handle)) {
                return;
            }
            if (item.boostId) recordPaidReach(item.boostId);
            setStories24Items((prev) => {
                const ordered = orderStories24RailItems(
                    prev.map((row) =>
                        normalizeStories24Handle(row.handle) === normalizeStories24Handle(item.handle)
                            ? { ...row, hasViewed: true }
                            : row,
                    ),
                    user?.handle,
                );
                return item.sponsored ? placeSponsoredStory(ordered, item) : ordered;
            });
            void snapshotStories24FeedScroll(feedScrollYRef.current);
            void persistStories24RailOpenHandle(item.handle);
            navigation.navigate('Stories', buildStories24StoryNavParams(item, railHandles));
        },
        [navigation, user?.handle],
    );

    const openStories24FromHeader = React.useCallback(async (opts?: { skipRailReturn?: boolean }) => {
        const skipRailReturn = opts?.skipRailReturn === true;
        let items = orderStories24RailItems(stories24Items, user?.handle);
        let target = resolveStories24OpenTarget(items);

        if (!target && user?.id) {
            try {
                items = await buildStories24RailItems(user.id, user.handle, user.avatarUrl, railFilter);
                setStories24Items(items);
                target = resolveStories24OpenTarget(items);
            } catch (err) {
                console.warn('Stories24 header: failed to refresh rail items', err);
            }
        }

        void snapshotStories24FeedScroll(feedScrollYRef.current);

        if (!target) {
            navigation.navigate('Stories', {
                fromStories24Rail: true,
                forceRefreshAt: Date.now(),
                ...(skipRailReturn ? { skipStories24RailReturn: true } : {}),
            });
            return;
        }

        const ids =
            target.item.storyIds && target.item.storyIds.length > 0
                ? target.item.storyIds
                : target.item.storyId
                  ? [target.item.storyId]
                  : [];
        if (ids.length === 0) {
            markStoryAsViewedLocal('', target.item.handle);
        } else {
            ids.forEach((id) => markStoryAsViewedLocal(id, target.item.handle));
            if (user?.id) {
                ids.forEach((id) => {
                    void markStoryViewed(id, user.id, user.handle).catch(() => {});
                });
            }
        }

        setStories24Items((prev) =>
            orderStories24RailItems(
                prev.map((row) =>
                    normalizeStories24Handle(row.handle) ===
                    normalizeStories24Handle(target.item.handle)
                        ? { ...row, hasViewed: true }
                        : row,
                ),
                user?.handle,
            ),
        );
        void persistStories24RailOpenHandle(target.item.handle);
        navigation.navigate('Stories', {
            ...buildStories24StoryNavParams(target.item, target.railHandles),
            ...(skipRailReturn ? { skipStories24RailReturn: true } : {}),
        });
    }, [stories24Items, user?.id, user?.handle, navigation, railFilter]);

    const previewSuggestedPlaces = React.useMemo((): PlaceMatchedPost[] => {
        const posts = flatStream
            .filter((x): x is { type: 'post'; item: Post; createdAt: number } => x.type === 'post')
            .map((x) => x.item);
        if (!user || posts.length === 0) return [];
        const matched = findPlaceMatchedPosts(user, posts, {
            max: 3,
            excludeOwn: true,
            includePosterRegionalNational: suggestedPlacesPrefs.includePosterLocale,
        });
        if (matched.length > 0) {
            return matched.slice(0, 3);
        }
        // Fallback still one card per author with a single profile location line.
        const seenAuthors = new Set<string>();
        const fallback: PlaceMatchedPost[] = [];
        for (const post of posts) {
            if (fallback.length >= 3) break;
            if (post.isFollowing) continue;
            const authorKey = String(post.user_id || post.userId || post.userHandle || '')
                .trim()
                .toLowerCase();
            if (!authorKey || seenAuthors.has(authorKey)) continue;
            if (
                user.handle &&
                String(post.userHandle || '').replace(/^@/, '').trim().toLowerCase() ===
                    String(user.handle).replace(/^@/, '').trim().toLowerCase()
            ) {
                continue;
            }
            seenAuthors.add(authorKey);
            fallback.push({
                post,
                matchedPlace:
                    [post.userLocal, post.userRegional, post.userNational]
                        .map((part) => String(part || '').trim())
                        .filter(Boolean)
                        .join(', ') ||
                    post.venue ||
                    post.landmark ||
                    post.locationLabel ||
                    user.local ||
                    'Your area',
                reason: 'home_area' as const,
                confidence: 'medium' as const,
            });
        }
        return fallback;
    }, [flatStream, user, suggestedPlacesPrefs.includePosterLocale, placeFeedbackRevision]);

    const recentShortsLead = React.useMemo(() => {
        const viewerKey = normalizeStories24Handle(user?.handle || '');
        const orderedRail = orderStories24RailItems(stories24Items, user?.handle);
        return (
            orderedRail.find((row) => {
                if (!row.handle || isStories24AddYoursHandle(row.handle)) return false;
                if (viewerKey && normalizeStories24Handle(row.handle) === viewerKey) return false;
                return true;
            }) ?? null
        );
    }, [stories24Items, user?.handle]);

    const flatForRender = React.useMemo((): FeedListRow[] => {
        const t0 = performance.now();
        const out: FeedListRow[] = [];
        const seenPostIds = new Set<string>();
        let postCount = 0;
        let interestsInserted = false;
        let followerInserted = false;
        let shortsPromoInserted = false;
        const prevRows = feedListPrevRowsRef.current;
        const prevHadFollower = prevRows.some((row) => row.kind === 'suggested_follower');
        const prevHadPreviewPlaces = prevRows.some(
            (row) => row.kind === 'suggested_places' && row.bundleKey === 'preview-suggestions',
        );
        const prevHadInterests = prevRows.some((row) => row.kind === 'interests');
        const prevHadStories24 = prevRows.some((row) => row.kind === 'stories24');
        const prevHadStoriesPromo = prevRows.some((row) => row.kind === 'stories_promo');
        // Page two can unlock these cards after the reader is already on the shorts
        // promo at the end of page one. Inserting them then grows ~785px above the
        // viewport and Android restores the old offset, which reads as a jump back.
        const lockLateInserts = feedPaintedPostRowsRef.current;
        const followerSlotPassed = lockLateInserts || feedViewportPassedInsertAfterPost(3);
        const placesSlotPassed = lockLateInserts || feedViewportPassedInsertAfterPost(4);
        const shortsPromoSlotPassed =
            lockLateInserts || feedViewportPassedInsertAfterPost(VIEW_STORIES_FIRST_AFTER_POSTS);
        const followerSuggestion = suggestedFollowerDismissed
            ? null
            : followerSlotPassed
              ? prevHadFollower
                ? feedShownSuggestedFollowerRef.current ?? suggestedFollowerSuggestion
                : null
              : suggestedFollowerSuggestion;
        const previewPlaces = placesSlotPassed
            ? prevHadPreviewPlaces
                ? feedShownPreviewPlacesRef.current.length > 0
                    ? feedShownPreviewPlacesRef.current
                    : previewSuggestedPlaces
                : []
            : previewSuggestedPlaces;
        const showInterestsCard = placesSlotPassed
            ? prevHadInterests && showInterestsFeedCard
            : showInterestsFeedCard;
        // Rail is pinned to index 0 (above post #1). If the user already scrolled down
        // before the stories rail resolved, do not inject it above the viewport and shift content.
        const canShowStories24Rail =
            showStories24Rail && (prevHadStories24 || feedScrollYRef.current <= 8);
        if (canShowStories24Rail) {
            out.push({ kind: 'stories24', id: 'stories24-feed-rail' });
            out.push({ kind: 'stories24_divider', id: 'stories24-feed-divider' });
        }
        for (const item of flatWithSuggested) {
            if (item.type === 'post') {
                const postIdKey = String(item.item.id);
                if (seenPostIds.has(postIdKey)) continue;
                seenPostIds.add(postIdKey);
                out.push({ kind: 'post', post: item.item });
                postCount += 1;
                // Only render RECENT SHORTS when there are actual non-viewer shorts to show,
                // capped to once per feed and locked against late insertion above the viewport.
                if (
                    !shortsPromoInserted &&
                    recentShortsLead !== null &&
                    (prevHadStoriesPromo || !shortsPromoSlotPassed) &&
                    postCount === VIEW_STORIES_FIRST_AFTER_POSTS
                ) {
                    out.push({ kind: 'stories_promo', id: `view-stories-after-${postCount}` });
                    shortsPromoInserted = true;
                }
                if (!followerInserted && followerSuggestion && postCount === 3) {
                    const followerIsBusiness =
                        followerSuggestion.accountType === 'business' ||
                        followerSuggestion.representativePost.userAccountType === 'business';
                    const businessStripInFeed = flatWithSuggested.some((row) => row.type === 'local_business');
                    if (!(followerIsBusiness && businessStripInFeed)) {
                        out.push({ kind: 'suggested_follower', suggestion: followerSuggestion });
                        feedShownSuggestedFollowerRef.current = followerSuggestion;
                        followerInserted = true;
                    }
                }
                if (
                    previewSuggestedCards &&
                    !customLocation &&
                    previewPlaces.length > 0 &&
                    postCount === 4
                ) {
                    out.push({
                        kind: 'suggested_places',
                        bundleKey: 'preview-suggestions',
                        suggestions: previewPlaces,
                    });
                    feedShownPreviewPlacesRef.current = previewPlaces;
                }
                if (!interestsInserted && showInterestsCard && postCount === 4) {
                    out.push({ kind: 'interests', id: 'interests-onboarding-feed-card' });
                    feedShownInterestsCardRef.current = true;
                    interestsInserted = true;
                }
            } else if (item.type === 'ad') {
                out.push({ kind: 'ad', ad: item.item });
            } else if (item.type === 'local_business') {
                out.push({
                    kind: 'local_business',
                    posts: item.item.posts,
                    pinnedPaidPostId: item.item.pinnedPaidPostId,
                });
            } else if (item.type === 'suggested') {
                out.push({
                    kind: 'suggested_places',
                    bundleKey: suggestedPlacesBundleKey(item.item.suggestions),
                    suggestions: item.item.suggestions,
                });
            }
        }
        perfCommitBreakdownRef.current.flatForRenderMs = performance.now() - t0;
        perfCommitBreakdownRef.current.rows = out.length;
        return out;
    }, [
        flatWithSuggested,
        showInterestsFeedCard,
        showSuggestedFollowerCard,
        suggestedFollowerSuggestion,
        suggestedFollowerDismissed,
        showStories24Rail,
        recentShortsLead,
        previewSuggestedCards,
        customLocation,
        previewSuggestedPlaces,
    ]);

    /**
     * FlatList `extraData` — primitives only.
     *
     * Post identity and aspect boxes already travel through `data` (`flatForRender`)
     * and `FeedCard`'s memo (width/height/mediaItems). Encoding every row's dims here
     * rebuilt a giant string on each parent render and forced the list to treat
     * dimension noise as a full extraData change. Keep this to cheap flags that
     * are not in `data`: pending local uploads, pull-to-refresh, and focus.
     */
    const feedExtraData = `${pendingUploadTick}-${Number(refreshing)}-${Number(isFeedFocused)}-${storyViewedVersion}`;

    flatForRenderRef.current = flatForRender;

    useLayoutEffect(() => {
        const t0 = performance.now();
        const nextRows = flatForRender;
        if (FEED_PIN_DEBUG_LOGS && feedScrollYRef.current > 20) {
            const prevRows = feedListPrevRowsRef.current;
            if (prevRows.length > 0) {
                const prevKeys = prevRows.map(feedListRowKey);
                const nextKeys = nextRows.map(feedListRowKey);
                const firstDiff = prevKeys.findIndex((k, idx) => nextKeys[idx] !== k);
                if (firstDiff !== -1) {
                    console.log(
                        `[FEED_JUMP] rowsMutatedAbove idx=${firstDiff}/${prevKeys.length}->${nextKeys.length} prevKey=${prevKeys[firstDiff]} nextKey=${nextKeys[firstDiff] ?? 'none'} y=${Math.round(feedScrollYRef.current)}`,
                    );
                }
            }
        }
        feedListSeenKeysRef.current = new Set(nextRows.map((row) => feedListRowKey(row)));
        feedListPrevRowsRef.current = nextRows;
        if (nextRows.some((row) => row.kind === 'post')) {
            feedPaintedPostRowsRef.current = true;
        }
        perfCommitBreakdownRef.current.layoutEffectMs = performance.now() - t0;
    }, [flatForRender]);

    // Idle-only byte prefetch: keep exactly ONE upcoming video neighbor warming when the
    // settled owner changes (or the list data changes while idle). Uses store subscription
    // directly so video transitions never re-render FeedScreen mid-scroll.
    const publishIdlePreloadNeighbor = useCallback(
        (activeIdOverride?: string | null) => {
            if (!feedAutoplayAllowedRef.current) return;
            if (feedNativeVideoSuspended || feedAutoplayOverlayBlocks()) return;
            if (feedScrollingRef.current || feedListIsScrolling) return;
            const anchor =
                feedAudioFocusPostIdRef.current ??
                (activeIdOverride != null
                    ? String(activeIdOverride)
                    : activeVideoPostIdRef.current != null
                      ? String(activeVideoPostIdRef.current)
                      : null);
            if (!anchor) return;
            const next = nextPreloadNeighborIds(flatForRenderRef.current, anchor);
            setFeedPreloadPostIds(next);
            const warmId = next[0] ?? null;
            const neighborOnScreen = feedPostIdIsOnScreen(
                warmId,
                lastOnScreenPostIdsRef.current,
                lastPartialPostIdsRef.current,
            );
            setWarmFeedVideoPostId(
                Platform.OS === 'android' || neighborOnScreen ? null : warmId,
            );
        },
        [feedNativeVideoSuspended, feedAutoplayOverlayBlocks],
    );

    useEffect(() => {
        publishIdlePreloadNeighbor();
    }, [publishIdlePreloadNeighbor, flatForRender, feedAutoplayAllowed]);

    useEffect(
        () =>
            subscribeActiveFeedVideo((nextId) => {
                publishIdlePreloadNeighbor(nextId);
            }),
        [publishIdlePreloadNeighbor],
    );

    // Track live audio focus for settle-time preload anchors only. Do not publish
    // neighbors here — mid-fling focus changes every frame.
    useEffect(
        () =>
            subscribeFeedAudioFocusPostId((id) => {
                feedAudioFocusPostIdRef.current = id;
            }),
        [],
    );

    // Recover an empty/errored feed once the connection comes back. NetInfo stays
    // "connected" when only a local port-forward (adb reverse) drops, so we also retry
    // whenever the screen refocuses or the app returns to the foreground with no posts.
    // Guarded on an empty feed so we never clobber a populated one — resetting the feed
    // on focus previously raced loadMore and left the feed blank. We check the post rows
    // (not the rendered list) because chrome rows like the Stories rail are always present.
    const feedPostCountRef = React.useRef(0);
    feedPostCountRef.current = flatPosts.length;

    const prevOnlineRef = React.useRef(online);
    React.useEffect(() => {
        const reconnected = prevOnlineRef.current === false && online;
        prevOnlineRef.current = online;
        if (reconnected && feedPostCountRef.current === 0) {
            setReloadTick((t) => t + 1);
        }
    }, [online]);

    const feedFocusPrimedRef = React.useRef(false);
    useFocusEffect(
        React.useCallback(() => {
            if (!feedFocusPrimedRef.current) {
                // The mount fetch effect already loads the first page.
                feedFocusPrimedRef.current = true;
                return;
            }
            beginCarouselVisit();
            if (feedPostCountRef.current === 0) {
                setReloadTick((t) => t + 1);
            }
        }, []),
    );

    const feedAppStateRef = React.useRef(AppState.currentState);
    React.useEffect(() => {
        const sub = AppState.addEventListener('change', (next) => {
            const resumed = feedAppStateRef.current !== 'active' && next === 'active';
            if (feedAppStateRef.current === 'background' && next === 'active') {
                beginCarouselVisit();
            }
            feedAppStateRef.current = next;
            if (resumed && feedPostCountRef.current === 0) {
                setReloadTick((t) => t + 1);
            }
        });
        return () => sub.remove();
    }, []);

    // First-paint bootstrap only. Like/comment patch `pages` → new `flat` identity;
    // that must NEVER re-arm a player. After viewability has spoken, it owns autoplay.
    const feedHasPosts = flat.length > 0;
    React.useEffect(() => {
        if (feedHasPosts) return;
        feedViewabilitySeenRef.current = false;
        lastViewableVideoPostIdRef.current = null;
    }, [feedHasPosts]);

    // First page settle + Stories rail insert can change which row is the opening video.
    // Seed only while no player is assigned; viewability owns later scroll handoffs.
    React.useEffect(() => {
        if (!feedHasPosts) return;
        scheduleFirstFeedVideoSeedRef.current();
    }, [feedHasPosts, showStories24Rail, isFeedFocused]);

    // Warm the poster cache while a post is still several screens away. FeedPostMedia also
    // prefetches on cell mount, but that races the first paint: starting the prefetch when
    // the row ENTERS the render window is too late for a cold thumbnail. Kicking it off the
    // moment the feed data lands means by the time a card scrolls into view its poster is
    // already in memory, so the overlay paints instantly and the crossfade has no stall.
    const prefetchedPosterUrlsRef = useRef<Set<string>>(new Set());
    const prefetchedPostIdsRef = useRef<Set<string>>(new Set());
    React.useEffect(() => {
        let cancelled = false;
        const rowsSnapshot = flatForRender;
        const handle = InteractionManager.runAfterInteractions(() => {
            if (cancelled) return;
            const prefetchPosts: Post[] = [];
            for (const row of rowsSnapshot) {
                if (row.kind !== 'post') continue;
                prefetchPosts.push(row.post);
                const postId = String(row.post.id);
                if (prefetchedPostIdsRef.current.has(postId)) continue;
                prefetchedPostIdsRef.current.add(postId);
                const items = (row.post.mediaItems || []).filter(
                    (item) => item?.type === 'image' || item?.type === 'video',
                );
                if (items.length === 0) {
                    const poster = resolveFeedVideoPosterUri(undefined, row.post);
                    if (poster && /^https?:\/\//i.test(poster)) {
                        seedMeasuredMediaSizeFromPoster(postId, 0, poster);
                        if (!prefetchedPosterUrlsRef.current.has(poster)) {
                            prefetchedPosterUrlsRef.current.add(poster);
                            void Image.prefetch(poster).catch(() => {});
                        }
                    }
                    continue;
                }
                items.forEach((item, slideIndex) => {
                    const poster = resolveFeedVideoPosterUri(item, row.post);
                    if (!poster || !/^https?:\/\//i.test(poster)) return;
                    seedMeasuredMediaSizeFromPoster(postId, slideIndex, poster);
                    if (prefetchedPosterUrlsRef.current.has(poster)) return;
                    prefetchedPosterUrlsRef.current.add(poster);
                    void Image.prefetch(poster).catch(() => {});
                });
            }
            setFeedVideoPrefetchCatalog(prefetchPosts);
        });
        return () => {
            cancelled = true;
            handle.cancel();
        };
    }, [flatForRender]);
    const wasFeedFocusedRef = React.useRef(isFeedFocused);
    React.useEffect(() => {
        const gainedFocus = isFeedFocused && !wasFeedFocusedRef.current;
        const lostFocus = !isFeedFocused && wasFeedFocusedRef.current;
        wasFeedFocusedRef.current = isFeedFocused;
        // Belt-and-suspenders with useFocusEffect: Home stays mounted under Discover
        // (freezeOnBlur:false), so a missed blur cleanup would leave ExoPlayer audible.
        if (lostFocus) {
            activeVideoPostIdRef.current = null;
            setActiveFeedVideoPostId(null);
            setFeedAudioFocusPostId(null);
            setFeedPreloadPostIds([]);
        }
        if (!isFeedFocused || scenesViewerActive || Boolean(imageFullscreenPost) || getFeedOverlayBlocksPlayback()) {
            return;
        }
        if (!feedAutoplayAllowed || !feedHasPosts) return;
        const preferredCandidate =
            pendingCreatedAutoplayIdRef.current ??
            lastViewableVideoPostIdRef.current ??
            getActiveFeedVideoPostId();
        const preferredOnScreen =
            preferredCandidate != null &&
            feedPostIdIsOnScreen(
                String(preferredCandidate),
                lastOnScreenPostIdsRef.current,
                lastPartialPostIdsRef.current,
            );
        const preferred = preferredOnScreen || pendingCreatedAutoplayIdRef.current
            ? preferredCandidate
            : null;
        if (!preferred) {
            if (
                feedViewabilitySeenRef.current &&
                !feedScrollingRef.current &&
                !feedFingerDownRef.current
            ) {
                const recovered = recoverFeedVideoLandingId(
                    flatForRenderRef.current,
                    lastVisiblePostIdsRef.current,
                    lastPartialPostIdsRef.current,
                    lastOnScreenPostIdsRef.current,
                    feedScrollGoingDownRef.current,
                );
                if (recovered) {
                    lastViewableVideoPostIdRef.current = recovered;
                    scheduleActiveFeedVideoRef.current(recovered, true);
                    return;
                }
            }
            scheduleFirstFeedVideoSeedRef.current();
            return;
        }
        if (gainedFocus) {
            // Tab return (Boost → Home): keep the settled TextureView when possible and
            // only restore audio focus — tearing down/remounting caused black + stutter.
            const settled = getActiveFeedVideoPostId();
            const preferredId = String(preferred);
            if (settled && String(settled) === preferredId) {
                setFeedAudioFocusPostId(preferredId);
                notifyActiveFeedVideoListeners();
                return;
            }
            activeVideoPostIdRef.current = null;
            setActiveFeedVideoPostId(null);
            const t = setTimeout(() => {
                if (feedAutoplayOverlayBlocks()) return;
                if (!feedAutoplayAllowedRef.current) return;
                scheduleActiveFeedVideoRef.current(preferredId, true);
                notifyActiveFeedVideoListeners();
            }, 0);
            return () => clearTimeout(t);
        }
        if (activeVideoPostIdRef.current) return;
        // Once FlatList viewability has run, stay quiet — do not invent playback from data updates.
        if (feedViewabilitySeenRef.current) return;
        const t = setTimeout(() => {
            if (activeVideoPostIdRef.current) return;
            if (feedAutoplayOverlayBlocks()) return;
            if (!feedAutoplayAllowedRef.current) return;
            if (feedViewabilitySeenRef.current) return;
            scheduleActiveFeedVideoRef.current(String(preferred), true);
        }, 200);
        return () => clearTimeout(t);
    }, [
        isFeedFocused,
        scenesViewerActive,
        imageFullscreenPost,
        feedAutoplayAllowed,
        feedHasPosts,
    ]);

    React.useEffect(() => {
        const pendingY = pendingFeedScrollRestoreRef.current;
        if (pendingY == null || flatForRender.length === 0) return;
        if (stories24CollapsePayload) return;
        pendingFeedScrollRestoreRef.current = null;
        requestAnimationFrame(() => {
            scrollFeedToOffset('pendingFeedScrollRestore', { offset: pendingY, animated: false });
        });
    }, [flatForRender.length, stories24CollapsePayload, scrollFeedToOffset]);

    const scrollStories24RailIntoView = React.useCallback(async () => {
        setShortsRailOpen(true);
        await new Promise<void>((resolve) => {
            scrollFeedToOffset('scrollStories24RailIntoView', { offset: 0, animated: false });
            setTimeout(resolve, 80);
        });
    }, [scrollFeedToOffset]);

    const videoPostsForScenes = React.useMemo(() => flat.filter(postHasVideoMedia), [flat]);
    // id → position in videoPostsForScenes. Lets onOpenScenes patch the tapped post in a
    // single slice() instead of an O(n) .some()+.map() sweep on the tap frame.
    const videoPostIndexById = React.useMemo(() => {
        const index = new Map<string, number>();
        videoPostsForScenes.forEach((p, i) => index.set(String(p.id), i));
        return index;
    }, [videoPostsForScenes]);
    // Keep refs so renderItem stays referentially stable across pagination appends.
    const videoPostsForScenesRef = React.useRef(videoPostsForScenes);
    videoPostsForScenesRef.current = videoPostsForScenes;
    const videoPostIndexByIdRef = React.useRef(videoPostIndexById);
    videoPostIndexByIdRef.current = videoPostIndexById;

    const emptyFeedPlaceLabel = useMemo(() => {
        const custom = String(customLocationLabel || customLocation || '')
            .replace(/^(venue:|landmark:)/i, '')
            .trim();
        if (custom) return custom;
        const tab = String(active || '').trim();
        if (tab && tab.toLowerCase() !== 'following') return tab;
        return user?.local || user?.regional || 'your area';
    }, [active, customLocation, customLocationLabel, user?.local, user?.regional]);

    const isLocalFeed = useMemo(() => {
        if (showFollowingFeed || active === 'Following') return true;
        const bare = String(customLocation || active || '')
            .replace(/^(venue:|landmark:)/i, '')
            .trim()
            .toLowerCase();
        if (!bare || bare === 'discover' || bare === 'following') return true;
        const homes = [user?.local, user?.regional, user?.national]
            .map((place) => String(place || '').trim().toLowerCase())
            .filter(Boolean);
        if (homes.length === 0) return !customLocation;
        return homes.some((home) => bare === home);
    }, [
        active,
        customLocation,
        showFollowingFeed,
        user?.local,
        user?.regional,
        user?.national,
    ]);

    const shareEmptyFeed = useCallback(async () => {
        const apiOrigin = getApiBaseUrl().replace(/\/api\/?$/, '');
        const handle = String(user?.handle || '').replace(/^@/, '').trim();
        const inviteUrl = handle
            ? `${apiOrigin}/invite/${encodeURIComponent(handle)}`
            : apiOrigin;
        const message = `Join me on Gazetteer.\n\n${inviteUrl}`;
        try {
            await Share.share({
                message,
                url: inviteUrl,
                title: 'Share Gazetteer',
            });
        } catch {
            // Share sheet dismissed.
        }
    }, [user?.handle]);

    const emptyFeedAlertKey = useMemo(() => {
        if (!customLocation) return '';
        return String(currentFilter || customLocation).trim();
    }, [customLocation, currentFilter]);

    useEffect(() => {
        let cancelled = false;
        if (!emptyFeedAlertKey || isLocalFeed) {
            setLocationAlertOn(false);
            return;
        }
        void checkLocationAlert(emptyFeedAlertKey)
            .then((res) => {
                if (!cancelled) setLocationAlertOn(Boolean(res.subscribed));
            })
            .catch(() => {
                if (!cancelled) setLocationAlertOn(false);
            });
        return () => {
            cancelled = true;
        };
    }, [emptyFeedAlertKey, isLocalFeed]);

    const toggleEmptyFeedLocationAlert = useCallback(async () => {
        if (!emptyFeedAlertKey || locationAlertBusy) return;
        setLocationAlertBusy(true);
        const nextEnabled = !locationAlertOn;
        try {
            const res = await toggleLocationAlert({
                locationKey: emptyFeedAlertKey,
                locationLabel: emptyFeedPlaceLabel,
                city: customParentFilter,
                enabled: nextEnabled,
            });
            setLocationAlertOn(Boolean(res.subscribed));
            if (res.subscribed) {
                setFeedGazetteerAlert({
                    title: 'Notifications on',
                    message: 'Gazetteer will send you a notification when posts appear here.',
                    icon: 'success',
                });
            }
        } catch (err) {
            console.warn('location alert toggle failed', err);
            setFeedGazetteerAlert({
                title: 'Could not update alerts',
                message: 'Check your connection and try again.',
                icon: 'alert',
            });
        } finally {
            setLocationAlertBusy(false);
        }
    }, [
        customParentFilter,
        emptyFeedAlertKey,
        emptyFeedPlaceLabel,
        locationAlertBusy,
        locationAlertOn,
    ]);

    const renderEmptyFeedNotifyPill = () => (
        <TouchableOpacity
            activeOpacity={0.88}
            disabled={locationAlertBusy}
            onPress={() => {
                void toggleEmptyFeedLocationAlert();
            }}
            accessibilityRole="button"
            accessibilityLabel={
                locationAlertOn
                    ? 'Notifications on'
                    : 'Notify me when posts start to appear here'
            }
            style={styles.emptyNotifyBtnWrap}
        >
            {locationAlertOn ? (
                <View style={[styles.emptyFeedNotifyBtn, styles.emptyFeedNotifyBtnActive]}>
                    <Icon name="notifications" size={ox(16)} color="#FFFFFF" />
                    <Text style={styles.emptyFeedNotifyBtnTextActive}>Notifications on ✓</Text>
                </View>
            ) : (
                <LinearGradient
                    colors={[...FEED_EMPTY_NOTIFY_GRADIENT]}
                    start={{ x: 0, y: 0.5 }}
                    end={{ x: 1, y: 0.5 }}
                    style={styles.emptyFeedNotifyBtn}
                >
                    <Icon name="notifications-outline" size={ox(16)} color="#F8FAFC" />
                    <Text style={styles.emptyFeedNotifyBtnText}>
                        Notify me when posts start to appear here
                    </Text>
                </LinearGradient>
            )}
        </TouchableOpacity>
    );

    const scrollToFeedPost = React.useCallback(
        (postId: string) => {
            const idx = flatForRender.findIndex(
                (row) => row.kind === 'post' && String(row.post.id) === String(postId),
            );
            if (idx >= 0) {
                scrollFeedToIndex('scrollToFeedPost', { index: idx, animated: true, viewPosition: 0.5 });
            }
        },
        [flatForRender, scrollFeedToIndex],
    );

    const handleSuggestedCardFollow = React.useCallback(
        async (post: Post) => {
            if (!user) return;
            if (!(await shouldSendFollow(post.userHandle, user.handle, post.isFollowing === true, post.isFollowRequested === true))) return;
            try {
                const updated = await toggleFollowForPost(userId, post.id, post.userHandle, user.handle);
                const isFollowRequested = Boolean(
                    !updated.isFollowing &&
                        user.handle &&
                        isProfilePrivate(post.userHandle) &&
                        hasPendingFollowRequest(user.handle, post.userHandle),
                );
                patchFollowForHandle(post.userHandle, updated.isFollowing === true, {
                    isFollowRequested,
                } as Partial<Post>);
            } catch (err) {
                console.error('Follow from suggestion card failed:', err);
            }
        },
        [user, userId, patchFollowForHandle],
    );

    const syncFullscreenPost = React.useCallback((updated: Post) => {
        const updatedId = String(updated.id);
        setImageFullscreenPost((prev) =>
            prev && String(prev.id) === updatedId ? { ...prev, ...updated } : prev,
        );
        const overlay = getFeedOverlaySnapshot();
        if (overlay.commentsPost && String(overlay.commentsPost.id) === updatedId) {
            openFeedCommentsOverlay({ ...overlay.commentsPost, ...updated });
        }
        if (overlay.sharePost && String(overlay.sharePost.id) === updatedId) {
            openFeedShareOverlay({ ...overlay.sharePost, ...updated });
        }
    }, []);

    /** Write a like through the feed rows, the open modal, and the in-memory store. */
    const patchFeedPostLike = React.useCallback(
        (postId: string, userLiked: boolean, likes: number, source?: Post | null) => {
            const id = String(postId);
            const count = Math.max(0, likes);
            setPages((prev) =>
                prev.map((page) =>
                    page.map((p) =>
                        String(p.id) === id
                            ? {
                                  ...p,
                                  userLiked,
                                  stats: { ...p.stats, likes: count },
                              }
                            : p,
                    ),
                ),
            );
            recentCreatedPostsRef.current = recentCreatedPostsRef.current.map((p) =>
                String(p.id) === id
                    ? { ...p, userLiked, stats: { ...p.stats, likes: count } }
                    : p,
            );
            const base = source ?? getLocalPostById(id);
            if (base) {
                const settled = {
                    ...base,
                    userLiked,
                    stats: { ...base.stats, likes: count },
                };
                upsertLocalPost(settled);
                syncFullscreenPost(settled);
            } else {
                setImageFullscreenPost((prev) =>
                    prev && String(prev.id) === id
                        ? { ...prev, userLiked, stats: { ...prev.stats, likes: count } }
                        : prev,
                );
            }
        },
        [syncFullscreenPost],
    );

    /**
     * Host wiring for the fullscreen route. Built once per open and handed to the viewer
     * through the in-memory bridge; each handler reads `imageFullscreenPostRef` so it always
     * acts on the current post even though the closure was captured at open time.
     */
    const buildFullscreenHandlers = React.useCallback(
        (): ImageFullscreenHandlers => ({
            onClose: () => {
                imageFullscreenOpenRef.current = false;
                imageFullscreenOpenIdRef.current = null;
                const y = scenesReturnScrollYRef.current ?? feedScrollYRef.current;
                scenesReturnScrollYRef.current = null;
                setImageFullscreenPost(null);
                setImageFullscreenStartIndex(0);
                restoreFeedVideoAfterOverlay();
                pinFeedScrollSoon(y);
            },
            onLike: async () => {
                const p = imageFullscreenPostRef.current;
                if (!p) return;
                const postId = String(p.id);
                const prevLiked = p.userLiked === true;
                const prevLikes = p.stats?.likes ?? 0;
                const nextLiked = !prevLiked;
                const nextLikes = Math.max(0, prevLikes + (nextLiked ? 1 : -1));
                patchFeedPostLike(postId, nextLiked, nextLikes, p);
                try {
                    const updated = await toggleLike(userId, p.id, p);
                    const settledLiked = updated.userLiked ?? nextLiked;
                    const settledLikes = Math.max(
                        0,
                        typeof updated.stats?.likes === 'number' ? updated.stats.likes : nextLikes,
                    );
                    patchFeedPostLike(postId, settledLiked, settledLikes, updated);
                } catch {
                    patchFeedPostLike(postId, prevLiked, prevLikes, p);
                }
            },
            onComment: () => {
                const p = imageFullscreenPostRef.current;
                if (!p) return;
                openCommentsForPost(p, false);
            },
            onReclip: async () => {
                const p = imageFullscreenPostRef.current;
                if (!p) return;
                await tryReclipPost(p);
            },
            onShare: () => {
                const p = imageFullscreenPostRef.current;
                if (!p) return;
                void openShareForPost(p);
            },
            onFollow: async () => {
                const p = imageFullscreenPostRef.current;
                if (!p || !user?.handle || p.userHandle === user.handle) return;
                if (!(await shouldSendFollow(p.userHandle, user.handle, p.isFollowing === true, p.isFollowRequested === true))) return;
                const updated = await toggleFollowForPost(userId, p.id, p.userHandle, user.handle);
                const nextFollowing = updated.isFollowing === true;
                const isFollowRequested = Boolean(
                    !nextFollowing &&
                        user.handle &&
                        isProfilePrivate(p.userHandle) &&
                        hasPendingFollowRequest(user.handle, p.userHandle),
                );
                patchFollowForHandle(p.userHandle, nextFollowing, {
                    isFollowRequested,
                } as Partial<Post>);
                syncFullscreenPost({
                    ...p,
                    ...updated,
                    isFollowing: nextFollowing,
                    isFollowRequested,
                } as Post);
            },
            onVisitProfile: () => {
                const p = imageFullscreenPostRef.current;
                if (!p) return;
                const handle = p.userHandle;
                const sourcePostId = p.id;
                const isFollowing = p.isFollowing === true;
                navigation.goBack();
                navigation.navigate('ViewProfile', { handle, sourcePostId, isFollowing });
            },
            onMenu: () => {
                const p = imageFullscreenPostRef.current;
                if (!p) return;
                setOverflowPost(p);
                setOverflowVisible(true);
            },
        }),
        [
            captureOverlayVideoResume,
            navigation,
            openCommentsForPost,
            openShareForPost,
            patchFeedPostLike,
            patchFollowForHandle,
            pinFeedScrollSoon,
            restoreFeedVideoAfterOverlay,
            syncFullscreenPost,
            tryReclipPost,
            userId,
            user?.handle,
        ],
    );

    // Mirror live post mutations into the bridge so an open viewer re-renders (like/follow/reclip).
    React.useEffect(() => {
        if (imageFullscreenPost) {
            updateImageFullscreenPost(imageFullscreenPost);
        }
    }, [imageFullscreenPost]);

    // Memoize renderItem to prevent recreation on every render
    const renderItem = React.useCallback(
        ({ item, index }: { item: FeedListRow; index: number }) => {
            const prevKind = flatForRenderRef.current[index - 1]?.kind;
            const afterStoriesDivider = prevKind === 'stories24_divider';
            const wrapRow = (row: React.ReactElement, extraStyle?: object) => (
                <View
                    collapsable={false}
                    style={[
                        styles.feedListRow,
                        item.kind === 'stories24' ? styles.feedListRowStories : null,
                        item.kind === 'stories24_divider' ? styles.feedListRowStoriesDivider : null,
                        afterStoriesDivider ? styles.feedListRowAfterStories : null,
                        extraStyle,
                    ]}
                    onLayout={(e) => {
                        const h = Math.round(e.nativeEvent.layout.height);
                        if (FEED_PIN_DEBUG_LOGS) {
                            const label =
                                item.kind === 'post'
                                    ? String(item.post.id).slice(0, 8)
                                    : item.kind;
                            console.log(`[FEEDPIN] rowLayout i=${index} ${label} h=${h} y=${Math.round(feedScrollYRef.current)}`);
                        }
                        rememberFeedListRowHeight(item, index, h, afterStoriesDivider);
                    }}
                >
                    {row}
                </View>
            );
            if (item.kind === 'suggested_follower') {
                const sug = item.suggestion;
                return wrapRow(
                    <SuggestedFollowerFeedCard
                        suggestion={sug}
                        onFollow={async (post) => {
                            if (!user) return;
                            if (!(await shouldSendFollow(post.userHandle, user.handle, post.isFollowing === true, post.isFollowRequested === true))) return;
                            try {
                                const updated = await toggleFollowForPost(
                                    userId,
                                    post.id,
                                    post.userHandle,
                                    user?.handle,
                                );
                                const isFollowRequested = Boolean(
                                    !updated.isFollowing &&
                                        user?.handle &&
                                        isProfilePrivate(post.userHandle) &&
                                        hasPendingFollowRequest(user.handle, post.userHandle),
                                );
                                patchFollowForHandle(post.userHandle, updated.isFollowing === true, {
                                    isFollowRequested,
                                } as Partial<Post>);
                            } catch (err) {
                                console.error('Follow from suggested card failed:', err);
                            }
                        }}
                        onDismiss={() => {
                            void AsyncStorage.setItem(SUGGESTED_FOLLOWER_DISMISSED_KEY, '1');
                            setSuggestedFollowerDismissed(true);
                        }}
                        onNotInterested={() => {
                            const key = String(sug.userHandle || '').trim().toLowerCase();
                            setHiddenFollowerHandles((prev) => {
                                const next = new Set(prev);
                                next.add(key);
                                void AsyncStorage.setItem(
                                    SUGGESTED_FOLLOWER_HIDDEN_HANDLES_KEY,
                                    JSON.stringify([...next]),
                                );
                                return next;
                            });
                        }}
                        onOpenProfile={(handle) => navigation.navigate('ViewProfile', { handle })}
                    />,
                );
            }
            if (item.kind === 'stories_promo') {
                const viewerKey = normalizeStories24Handle(user?.handle || '');
                const orderedRail = orderStories24RailItems(stories24Items, user?.handle);
                const leadShort =
                    orderedRail.find((row) => {
                        if (!row.handle || isStories24AddYoursHandle(row.handle)) return false;
                        if (viewerKey && normalizeStories24Handle(row.handle) === viewerKey) return false;
                        return true;
                    }) ?? null;
                if (!leadShort) return null;
                const railHandles = orderedRail
                    .map((row) => row.handle)
                    .filter((handle) => !!handle && !isStories24AddYoursHandle(handle));
                return wrapRow(
                    <RecentShortsPromoCard
                        lead={leadShort}
                        onAddYours={() => setAddToStoryOpen(true)}
                        onViewShorts={() => {
                            if (leadShort) {
                                openStoryFromRail(leadShort, railHandles);
                                return;
                            }
                            void openStories24FromHeader({ skipRailReturn: true });
                        }}
                    />,
                );
            }
            if (item.kind === 'stories24') {
                return wrapRow(
                    <Stories24FeedRail
                        ref={stories24RailRef}
                        items={stories24Items}
                        loading={stories24Loading}
                        previewVideosPaused={false}
                        onOpenStory={openStoryFromRail}
                        onAddYours={() => setAddToStoryOpen(true)}
                        onFindPeople={() => navigation.navigate('Discover')}
                        onScrollCardIntoView={scrollStories24RailIntoView}
                        collapsePayload={stories24CollapsePayload}
                        onCollapseHandled={() => setStories24CollapsePayload(null)}
                    />,
                );
            }
            if (item.kind === 'stories24_divider') {
                return wrapRow(
                    <View
                        collapsable={false}
                        pointerEvents="none"
                        style={styles.storiesRailSeparator}
                    />,
                );
            }
            if (item.kind === 'interests') {
                return wrapRow(
                    <InterestsFeedCard
                        selected={interestsDraft}
                        saving={interestsSaving}
                        onToggle={(interest) => {
                            setInterestsDraft((prev) => {
                                const next = prev.includes(interest)
                                    ? prev.filter((i) => i !== interest)
                                    : prev.length < MAX_INTEREST_SELECTIONS
                                      ? [...prev, interest]
                                      : prev;
                                if (next.length === MAX_INTEREST_SELECTIONS) {
                                    saveInterests(next);
                                }
                                return next;
                            });
                        }}
                        onSave={() => {
                            if (!interestsDraft.length) return;
                            setInterestsSaving(true);
                            saveInterests(interestsDraft);
                            setInterestsSaving(false);
                        }}
                        onSkip={() => {
                            void AsyncStorage.setItem(INTERESTS_ONBOARDING_DISMISSED_KEY, '1');
                            setInterestsCardDismissed(true);
                        }}
                    />,
                );
            }
            if (item.kind === 'ad') {
                const ad = item.ad;
                return wrapRow(
                    <FeedAdCard
                        ad={ad}
                        onImpression={async () => {
                            try {
                                await trackAdImpression(ad.id, userId);
                            } catch (err) {
                                console.error('Error tracking ad impression:', err);
                            }
                        }}
                        onClick={async () => {
                            try {
                                await trackAdClick(ad.id, userId);
                            } catch (err) {
                                console.error('Error tracking ad click:', err);
                            }
                        }}
                    />,
                );
            }
            if (item.kind === 'local_business') {
                return wrapRow(
                    <LocalBusinessSuggestionCard
                        posts={item.posts}
                        userLocal={user?.local}
                        viewerRegional={user?.regional}
                        pinnedPaidPostId={item.pinnedPaidPostId}
                        viewerHandle={user?.handle ?? null}
                        onFollowPost={handleSuggestedCardFollow}
                        onHideBusiness={(key) => {
                            void hideBusinessSuggestion(key);
                            setHiddenBusinesses((prev) => new Set([...prev, key]));
                        }}
                        onUnhideBusiness={(key) => {
                            void unhideBusinessSuggestion(key);
                            setHiddenBusinesses((prev) => {
                                const next = new Set(prev);
                                next.delete(key);
                                return next;
                            });
                        }}
                        onLikeBusiness={(key) => {
                            void likeBusinessSuggestion(key);
                            setLikedBusinesses((prev) => new Set([...prev, key]));
                        }}
                        onOpenProfile={(handle) => navigation.navigate('ViewProfile', { handle })}
                        onScrollToPost={scrollToFeedPost}
                        onStripShown={() => {
                            if (!businessStripMarkedRef.current) {
                                businessStripMarkedRef.current = true;
                                void markBusinessStripInserted();
                            }
                            const pinnedId = item.pinnedPaidPostId;
                            if (!pinnedId || sponsoredBusinessMarkedRef.current === pinnedId) return;
                            sponsoredBusinessMarkedRef.current = pinnedId;
                            void markBusinessSuggestionShown(`${userId}:${pinnedId}`);
                        }}
                    />,
                );
            }
            if (item.kind === 'suggested_places') {
                return wrapRow(
                    <SuggestedPlacesFeedSection
                        bundleKey={item.bundleKey}
                        suggestions={item.suggestions}
                        viewerHandle={user?.handle ?? null}
                        includePosterLocale={suggestedPlacesPrefs.includePosterLocale}
                        onFollowPost={handleSuggestedCardFollow}
                        onOpenProfile={(handle) => navigation.navigate('ViewProfile', { handle })}
                        onScrollToPost={scrollToFeedPost}
                        onAdjust={() => navigation.navigate('ContentPreferences')}
                    />,
                );
            }
            if (item.kind !== 'post') {
                return null;
            }
            const post = item.post;
            const mergedPost: Post = {
                ...post,
                isBookmarked: savedByPostIdRef.current[post.id] ?? post.isBookmarked,
            };
            const isPendingUpload =
                mergedPost.clientUploadStatus === 'uploading' ||
                mergedPost.clientUploadStatus === 'failed';
            return wrapRow(
                <FeedCard
                    key={mergedPost.id}
                    post={mergedPost}
                    feedVideoMuted={feedVideoMuted}
                    suspendNativeVideo={
                        feedPlaybackCovered &&
                        !(
                            heldVideoPostId != null &&
                            String(mergedPost.id) === heldVideoPostId
                        )
                    }
                    holdNativeVideo={
                        feedPlaybackCovered &&
                        heldVideoPostId != null &&
                        String(mergedPost.id) === heldVideoPostId
                    }
                    onLike={async () => {
                        if (isPendingUpload) return;
                        const postId = String(mergedPost.id);
                        const prevLiked = mergedPost.userLiked === true;
                        const prevLikes = mergedPost.stats?.likes ?? 0;
                        // Freeze viewability scheduling while this like commits. The optimistic
                        // setPages swaps FlatList data identity and can re-fire
                        // onViewableItemsChanged while a just-mounted card is still settling in
                        // the render window; if that pass reads the card as momentarily
                        // non-viewable, the active id blips to null/neighbor → TextureView
                        // unmount/remount → clip restarts from 0 (nothing ≥0.05s to resume on
                        // first double-tap). Suppressing for one frame keeps the player in place.
                        suppressFeedViewabilityRef.current = true;
                        requestAnimationFrame(() => {
                            suppressFeedViewabilityRef.current = false;
                        });
                        // Optimistic like-only patch — avoid full post replace (layout churn).
                        setPages((prev) =>
                            prev.map((page) =>
                                page.map((p) =>
                                    String(p.id) === postId
                                        ? {
                                              ...p,
                                              userLiked: !prevLiked,
                                              stats: {
                                                  ...p.stats,
                                                  likes: Math.max(0, prevLikes + (prevLiked ? -1 : 1)),
                                              },
                                          }
                                        : p,
                                ),
                            ),
                        );
                        try {
                            const updated = await toggleLike(userId, mergedPost.id, mergedPost);
                            const nextLiked = updated.userLiked ?? !prevLiked;
                            const nextLikes = Math.max(
                                0,
                                typeof updated.stats?.likes === 'number'
                                    ? updated.stats.likes
                                    : prevLikes + (prevLiked ? -1 : 1),
                            );
                            setPages((prev) =>
                                prev.map((page) =>
                                    page.map((p) =>
                                        String(p.id) === postId
                                            ? {
                                                  ...p,
                                                  userLiked: nextLiked,
                                                  stats: {
                                                      ...p.stats,
                                                      likes: nextLikes,
                                                  },
                                              }
                                            : p,
                                    ),
                                ),
                            );
                            recentCreatedPostsRef.current = recentCreatedPostsRef.current.map((p) =>
                                String(p.id) === postId
                                    ? {
                                          ...p,
                                          userLiked: nextLiked,
                                          stats: { ...p.stats, likes: nextLikes },
                                      }
                                    : p,
                            );
                            const settledPost = {
                                ...mergedPost,
                                ...updated,
                                userLiked: nextLiked,
                                stats: { ...mergedPost.stats, ...updated.stats, likes: nextLikes },
                            };
                            syncFullscreenPost(settledPost);
                            // Keep the shared in-memory store fresh so PostDetail's
                            // getPostById resolves this like without a server round trip.
                            upsertLocalPost(settledPost);
                        } catch {
                            setPages((prev) =>
                                prev.map((page) =>
                                    page.map((p) =>
                                        String(p.id) === postId
                                            ? {
                                                  ...p,
                                                  userLiked: prevLiked,
                                                  stats: { ...p.stats, likes: prevLikes },
                                              }
                                            : p,
                                    ),
                                ),
                            );
                        }
                    }}
                    onLikePersisted={(likePostId, updated) => {
                        // Media-card double-taps toggle locally in FeedCard and only touch
                        // `pages` here, once the backend has answered — never on the tap frame.
                        const userLiked = updated.userLiked === true;
                        setPages((prev) =>
                            prev.map((page) =>
                                page.map((p) =>
                                    String(p.id) === likePostId
                                        ? {
                                              ...p,
                                              userLiked,
                                              stats: { ...p.stats, ...updated.stats },
                                          }
                                        : p,
                                ),
                            ),
                        );
                        recentCreatedPostsRef.current = recentCreatedPostsRef.current.map((p) =>
                            String(p.id) === likePostId
                                ? { ...p, userLiked, stats: { ...p.stats, ...updated.stats } }
                                : p,
                        );
                        const settledPost = {
                            ...mergedPost,
                            ...updated,
                            userLiked,
                            stats: { ...mergedPost.stats, ...updated.stats },
                        };
                        syncFullscreenPost(settledPost);
                        // Same as above: give PostDetail's getPostById a fresh local copy.
                        upsertLocalPost(settledPost);
                    }}
                    onLikeBurst={showFeedLikeBurst}
                    onFollow={async () => {
                        if (isPendingUpload || !user) return;
                        const { profileHandle: followHandle, authorFollowing, isReclip } = getReclipDisplay(mergedPost);
                        const alreadyRequested = isReclip
                            ? mergedPost.originalAuthorFollowRequested === true
                            : mergedPost.isFollowRequested === true;
                        if (!(await shouldSendFollow(followHandle, user.handle, authorFollowing === true, alreadyRequested))) return;
                        try {
                            const updated = await toggleFollowForPost(
                                userId,
                                mergedPost.id,
                                followHandle,
                                user.handle,
                            );
                            const isFollowRequested = Boolean(
                                !updated.isFollowing &&
                                    user.handle &&
                                    isProfilePrivate(followHandle) &&
                                    hasPendingFollowRequest(user.handle, followHandle),
                            );
                            patchFollowForHandle(followHandle, updated.isFollowing === true, {
                                isFollowRequested,
                            } as Partial<Post>);
                        } catch (err) {
                            console.error('Error toggling follow in FeedScreen:', err);
                            patchFollowForHandle(followHandle, authorFollowing);
                        }
                        if (showFollowingFeed || currentFilter.toLowerCase() === 'discover') {
                            setReloadTick((t) => t + 1);
                        }
                    }}
                    onView={async () => {
                        if (isPendingUpload) return;
                        recordFeedView(mergedPost.id);
                    }}
                    onComment={() => {
                        if (isPendingUpload) return;
                        openCommentsForPost(mergedPost);
                    }}
                    onShare={async () => {
                        if (isPendingUpload) return;
                        await openShareForPost(mergedPost);
                    }}
                    onReclip={async () => {
                        if (isPendingUpload) return;
                        await tryReclipPost(mergedPost);
                    }}
                    onBookmark={async () => {
                        if (isPendingUpload) return;
                        const saved = savedByPostIdRef.current[mergedPost.id] ?? mergedPost.isBookmarked === true;
                        if (saved) {
                            setRemoveSavedPost(mergedPost);
                            return;
                        }
                        setSaveModalPost(mergedPost);
                    }}
                    onOverflowPress={() => {
                        if (isPendingUpload) {
                            if (mergedPost.clientUploadStatus === 'failed') {
                                dismissPendingFeedUpload(mergedPost.id);
                            }
                            return;
                        }
                        setOverflowPost(mergedPost);
                        setOverflowVisible(true);
                    }}
                    onOpenImageFullscreen={(startIndex = 0, origin = null, engagement) => {
                        if (isPendingUpload) return;
                        // Stop any feed video audio before image fullscreen / like re-renders.
                        if (autoplayTimerRef.current) {
                            clearTimeout(autoplayTimerRef.current);
                            autoplayTimerRef.current = null;
                        }
                        const opened: Post = engagement
                            ? {
                                  ...mergedPost,
                                  userLiked: engagement.liked,
                                  stats: { ...mergedPost.stats, likes: engagement.count },
                              }
                            : mergedPost;
                        captureOverlayVideoResume(opened);
                        scenesReturnScrollYRef.current = feedScrollYRef.current;
                        skipNextFocusReloadRef.current = true;
                        imageFullscreenOpenRef.current = true;
                        imageFullscreenOpenIdRef.current = String(opened.id);
                        imageFullscreenPostRef.current = opened;
                        activeVideoPostIdRef.current = null;
                        setActiveFeedVideoPostId(null);
                        setFeedAudioFocusPostId(null);
                        setFeedPreloadPostIds([]);
                        // Hold this card's player only when it actually has video media (a
                        // mixed carousel can reach a video slide); image-only posts let every
                        // feed surface suspend as before.
                        setHeldVideoPostId(
                            postHasVideoMedia(opened) ? String(opened.id) : null,
                        );
                        setImageFullscreenStartIndex(startIndex);
                        // Seed the bridge with the lightweight card post on THIS frame so the
                        // tap feels instant, then push the native transparentModal route. The
                        // store merge + decorateForUser below is real synchronous JS; running
                        // it here blocked the open.
                        setImageFullscreenLaunch({
                            post: opened,
                            startIndex,
                            handlers: buildFullscreenHandlers(),
                        });
                        setImageFullscreenPost(opened);
                        navigation.navigate('ImageFullscreenModal', { postId: String(opened.id) });
                        // Defer the heavy decoration off the interaction/tap path. Guarded by
                        // the open-token so a viewer the user already closed (or reopened for a
                        // different post) is never clobbered by stale work.
                        InteractionManager.runAfterInteractions(() => {
                            if (!imageFullscreenOpenRef.current) return;
                            if (imageFullscreenOpenIdRef.current !== String(opened.id)) return;
                            // Card like wins over a stale store snapshot so the modal opens on
                            // the same heart and count the feed row is showing.
                            const live = getLocalPostById(opened.id);
                            const latest = live
                                ? {
                                      ...opened,
                                      ...live,
                                      stats: { ...opened.stats, ...live.stats, likes: opened.stats.likes },
                                      userLiked: opened.userLiked,
                                  }
                                : opened;
                            const snapshot = decorateForUser(userId, latest);
                            const aligned: Post = {
                                ...snapshot,
                                userLiked: opened.userLiked === true,
                                stats: { ...snapshot.stats, likes: opened.stats.likes },
                            };
                            setImageFullscreenLaunch({ post: aligned, startIndex });
                            setImageFullscreenPost(aligned);
                        });
                    }}
                    onOpenScenes={(engagement) => {
                        if (isPendingUpload) return;
                        const opened: Post = engagement
                            ? {
                                  ...mergedPost,
                                  userLiked: engagement.liked,
                                  stats: { ...mergedPost.stats, likes: engagement.count },
                              }
                            : mergedPost;
                        scenesReturnScrollYRef.current = feedScrollYRef.current;
                        skipNextFocusReloadRef.current = true;
                        // Mark Scenes active before navigate — Feed often stays "focused"
                        // under fullScreenModal and would otherwise re-arm ExoPlayer.
                        setScenesViewerActive(true);
                        setScenesViewerActiveState(true);
                        // Keep this card's ExoPlayer mounted (paused) under the Scenes route
                        // so returning resumes in place instead of re-allocating/restarting.
                        setHeldVideoPostId(String(opened.id));
                        activeVideoPostIdRef.current = null;
                        setActiveFeedVideoPostId(null);
                        setFeedAudioFocusPostId(null);
                        setFeedPreloadPostIds([]);
                        const handoff = peekFeedVideoHandoff(opened.id);
                        const scenesFeedLabel = showFollowingFeed
                            ? 'Following'
                            : String(active || user?.national || 'Ireland');
                        // NOTE: the `scenesPosts` rebuild must stay synchronous — the Scenes
                        // screen resolves its initial posts from this launch payload at mount
                        // (ScenesScreen.tsx:59-64), which runs after the current task, so
                        // deferring it would mount the viewer with an empty/incomplete list.
                        // Single slice() + index write instead of a full .some()+.map() sweep.
                        const currentVideoPosts = videoPostsForScenesRef.current;
                        const openedIndex = videoPostIndexByIdRef.current.get(String(opened.id));
                        const scenesPosts = (() => {
                            if (openedIndex == null) return [opened, ...currentVideoPosts];
                            const next = currentVideoPosts.slice();
                            const base = currentVideoPosts[openedIndex];
                            next[openedIndex] = {
                                ...base,
                                ...opened,
                                stats: { ...base.stats, ...opened.stats },
                            };
                            return next;
                        })();
                        // `upsertLocalPost` is an O(n) store scan and is not needed for the
                        // Scenes mount (the payload already carries `scenesPosts`), so run it
                        // after the navigation transition instead of blocking the open frame.
                        InteractionManager.runAfterInteractions(() => {
                            upsertLocalPost(opened);
                        });
                        setScenesLaunchPayload({
                            initialPostId: opened.id,
                            posts: scenesPosts,
                            initialVideoTime: handoff?.currentTime,
                            initialMuted: handoff?.muted ?? feedVideoMuted,
                            feedLabel: scenesFeedLabel,
                        });
                        navigation.navigate('Scenes', {
                            initialPostId: opened.id,
                            initialVideoTime: handoff?.currentTime,
                            initialMuted: handoff?.muted ?? feedVideoMuted,
                            feedLabel: scenesFeedLabel,
                        });
                    }}
                    onPostPress={() => {
                        if (isPendingUpload) {
                            if (mergedPost.clientUploadStatus === 'failed') {
                                dismissPendingFeedUpload(mergedPost.id);
                            }
                            return;
                        }
                        handlePostPress(mergedPost, () => {
                            navigation.navigate('PostDetail', { postId: mergedPost.id });
                        });
                    }}
onVisitProfile={() =>
                          navigation.navigate('ViewProfile', {
                              handle: mergedPost.userHandle,
                              sourcePostId: mergedPost.id,
                              isFollowing: mergedPost.isFollowing === true,
                          })
                      }
                      onVisitHandle={(handle) =>
                          navigation.navigate('ViewProfile', {
                              handle,
                              sourcePostId: mergedPost.id,
                              isFollowing: mergedPost.isFollowing === true,
                          })
                      }
                    onViewStories={() => {
                        markStoryAsViewedLocal('', mergedPost.userHandle);
                        if (mergedPost.originalUserHandle) {
                            markStoryAsViewedLocal('', mergedPost.originalUserHandle);
                        }
                        navigation.navigate('Stories', {
                            openUserHandle: mergedPost.userHandle,
                            targetHandle: mergedPost.userHandle,
                            soloMode: true,
                            forceRefreshAt: Date.now(),
                            skipStories24RailReturn: true,
                            fromStories24Rail: false,
                        });
                    }}
                    onBlockUser={async () => {
                        if (!user?.handle) return;
                        gazetteerAlert('Block user?', `Hide ${mergedPost.userHandle} from your feed?`, [
                            { text: 'Cancel', style: 'cancel' },
                            {
                                text: 'Block',
                                style: 'destructive',
                                onPress: async () => {
                                    await blockUser(user.handle, mergedPost.userHandle);
                                    await blockFeedAuthorMobile(userId, mergedPost.userHandle);
                                    feedContentPrefsRef.current.blockedHandles.add(
                                        String(mergedPost.userHandle || '').replace(/^@/, '').trim().toLowerCase(),
                                    );
                                    hideUserFromFeed(mergedPost.userHandle);
                                    gazetteerAlert(
                                        'Blocked',
                                        `${mergedPost.userHandle} was blocked and removed from your feed.`
                                    );
                                },
                            },
                        ]);
                    }}
                    onReportUser={async () => {
                        const { openReportPost } = await import('../utils/reportPostSession');
                        openReportPost({
                            postId: mergedPost.id,
                            authorHandle: mergedPost.userHandle,
                            onHide: () => hidePostFromFeed(mergedPost.id),
                            onMute: () => hideUserFromFeed(mergedPost.userHandle),
                            onBlock: async () => {
                                if (user?.handle) {
                                    await blockUser(user.handle, mergedPost.userHandle);
                                    await blockFeedAuthorMobile(userId, mergedPost.userHandle);
                                }
                                hideUserFromFeed(mergedPost.userHandle);
                            },
                        });
                    }}
                    onShareToStories={() => openShareToStoriesForPost(mergedPost)}
                    isCurrentUser={user?.handle === mergedPost.userHandle}
                    viewerHandle={user?.handle}
                    viewerUserId={userId}
                    onOpenDM={user?.handle ? openFeedDmThread : undefined}
                    onOpenLikesSheet={() => setLikesSheetPost(mergedPost)}
                    onOpenTaggedSheet={() => setTaggedSheetPost(mergedPost)}
                />,
            );
        },
        [
            userId,
            user,
            active,
            showFollowingFeed,
            currentFilter,
            navigation,
            handleShareToStoriesSuccess,
            openShareToStoriesForPost,
            updatePost,
            openShareForPost,
            tryReclipPost,
            toggleCollectionsSaveForPost,
            hideUserFromFeed,
            hidePostFromFeed,
            isFeedFocused,
            feedVideoMuted,
            scenesViewerActive,
            feedPlaybackCovered,
            feedNativeVideoSuspended,
            heldVideoPostId,
            pendingUploadTick,
            interestsDraft,
            interestsSaving,
            saveInterests,
            stories24Items,
            stories24Loading,
            openStoryFromRail,
            scrollStories24RailIntoView,
            stories24CollapsePayload,
            patchFollowForHandle,
            showFeedLikeBurst,
            syncFullscreenPost,
            captureOverlayVideoResume,
            openCommentsForPost,
        ]
    );

    // Any location-scoped feed (home local/regional/national, venue, landmark, city
    // search) — not Following. Scan runs on every feedFetchFilter change.
    const isLocationFeedScope = useMemo(() => {
        const f = String(feedFetchFilter || '')
            .trim()
            .toLowerCase();
        if (!f || f === 'discover' || f === 'following') return false;
        return true;
    }, [feedFetchFilter]);

    // Always let the radar finish a short run — fast place feeds used to flash and vanish.
    useEffect(() => {
        if (!isLocationFeedScope) {
            placeScanTokenRef.current += 1;
            setPlaceScanHold(false);
            return;
        }
        const token = ++placeScanTokenRef.current;
        setPlaceScanHold(true);
        const timer = setTimeout(() => {
            if (placeScanTokenRef.current === token) {
                setPlaceScanHold(false);
            }
        }, PLACE_SCAN_MIN_MS);
        return () => clearTimeout(timer);
    }, [isLocationFeedScope, feedFetchFilter]);

    // Hold until the min radar run finishes AND the first page has settled —
    // posts stay hidden for the whole run, then appear together when it ends.
    const showPlaceScanningLoader =
        isLocationFeedScope &&
        !error &&
        (placeScanHold || (initialLoading && feedPostCount === 0));
    const showFeedSkeleton =
        initialLoading && !error && feedPostCount === 0 && !showPlaceScanningLoader;
    // Keep the list empty while scanning so cards cannot paint under / before the radar.
    const placeScanListData = showPlaceScanningLoader ? [] : flatForRender || [];
    const placeScanLabel =
        customLocationLabel || customLocation || active || feedFetchFilter || 'this place';

    return (
        <View style={styles.container}>
            <FeedPageLayout
                online={online}
                error={error}
                backdrop={<FeedAmbientCanvas />}
                onRetry={() => {
                    setError(null);
                    void reloadFeedFromStartRef.current();
                }}
                header={
                    <PillTabs
                        active={showFollowingFeed && !customLocation ? 'Following' : active}
                        feedScope={customLocation ? null : headerFeedScope}
                        onChange={handleTabChange}
                        customLocation={customLocation}
                        customLocationLabel={customLocationLabel}
                        customLocationPlaceId={customLocationPlaceId}
                        customFilterType={customFilterType}
                        userLocal={defaultLocal}
                        userRegional={defaultRegional}
                        userNational={defaultNational}
                        hasNotifications={hasInbox || unreadCount > 0}
                        onOpenStories24={openStories24FromHeader}
                        onOpenPassport={() => navigation.navigate('Profile')}
                        onOpenDiscover={() => navigation.navigate('Discover')}
                        onSearchLocation={handleHeaderLocationSearch}
                        onHeaderPlacePick={handleHeaderPlacePick}
                        onClearCustom={clearCustomLocation}
                        refreshing={refreshing}
                    />
                }
            >
<View style={[styles.feedListShell, { paddingBottom: TAB_BAR_CLEARANCE + insets.bottom }]}>
              {liveDropBadge > 0 ? (
                <TouchableOpacity
                    style={styles.liveDropBadge}
                    onPress={flushLiveDrops}
                    activeOpacity={0.88}
                    accessibilityLabel={`${liveDropBadge} new drops`}
                >
                    <Icon name="arrow-up" size={14} color="#04110f" />
                    <Text style={styles.liveDropBadgeText}>
                        {liveDropBadge === 1 ? '1 new drop' : `${liveDropBadge} new drops`}
                    </Text>
                </TouchableOpacity>
              ) : null}
              <FlatList
                // Remount per feed scope so switching tabs always lands on post #1.
                key={feedScopeListKey}
                ref={flatListRef}
                ListHeaderComponent={
                    <View
                        onLayout={(e) => {
                            feedListHeaderHeightRef.current = Math.round(e.nativeEvent.layout.height);
                        }}
                    >
                        <UploadProgressToast />
                    </View>
                }
                style={styles.feedList}
                data={placeScanListData}
                renderItem={renderItem}
                keyExtractor={feedListRowKey}
                extraData={feedExtraData}
                viewabilityConfigCallbackPairs={viewabilityConfigCallbackPairs.current}
                // Fill the first viewport on cold start (2 left a blank strip under post #2).
                // 3 cards cover a 16:9 + peek of the next; 4:5 portrait already fills the screen.
                initialNumToRender={3}
                // Keep 11 viewports mounted so VirtualizedList does not thrash top spacers
                // on variable-height cards; single-player gating still ensures only 1 video
                // decoder mounts at a time.
                maxToRenderPerBatch={2}
                windowSize={7}
                updateCellsBatchingPeriod={32}
                // Android-only clipping freed off-screen cell memory while flinging, but with
                // content-driven heights clipped cells remount at the wrong height during a
                // video mount, and the offset snaps 3-4 posts.
                removeClippedSubviews={false}
                onTouchStart={() => {
                    // Finger-down is earlier than beginDrag. Pin restores must not
                    // scrollToOffset while a thumb is already on the list.
                    feedFingerDownRef.current = true;
                    clearPinScrollTimers();
                    clearFeedVideoSettleTimer();
                    clearHomeTabSettleTimer();
                }}
                onTouchEnd={() => {
                    if (!feedScrollDragMovedRef.current) {
                        feedFingerDownRef.current = false;
                    }
                }}
                onTouchCancel={() => {
                    if (!feedScrollDragMovedRef.current) {
                        feedFingerDownRef.current = false;
                    }
                }}
                onScrollBeginDrag={() => {
                    feedFingerDownRef.current = true;
                    feedScrollRestingRef.current = false;
                    clearPinScrollTimers();
                    clearHomeTabSettleTimer();
                    if (FEED_PIN_DEBUG_LOGS) {
                        console.log(`[FEEDPIN] beginDrag y=${Math.round(feedScrollYRef.current)}`);
                    }
                    // A finger on the list owns the offset. Drop the pagination anchor so
                    // we don't fight a real scroll while the next page is still loading.
                    loadMoreScrollAnchorRef.current = null;
                    // Raw touch-down: arm the displacement guard only. Nothing pauses here —
                    // the playing card keeps running while the list is dragged.
                    feedScrollDragOriginRef.current = feedScrollYRef.current;
                    feedScrollDragMovedRef.current = false;
                }}
                onMomentumScrollBegin={(e) => {
                    const y = e.nativeEvent.contentOffset.y;
                    feedScrollYRef.current = y;
                    // Momentum can begin from a settle / page-align even when the list never
                    // really moved (Android emits SCROLL_STATE_SETTLING after a near-stationary
                    // touch). Only treat it as a real scroll when the list travelled past the
                    // touch slop from the touch-down origin; a resting finger must not freeze
                    // the active-id (which would block the settle handoff).
                    if (
                        Math.abs(y - feedScrollDragOriginRef.current) <
                        FEED_SCROLL_TOUCH_SLOP
                    ) {
                        feedScrollDragMovedRef.current = false;
                        return;
                    }
                    feedScrollDragMovedRef.current = true;
                    markFeedScrolling();
                    // Coast warm: finger is already up; seed the landing candidate so
                    // its first MP4 range can fetch during momentum without churning ExoPlayer.
                    warmFeedLandingCandidate(lastViewableVideoPostIdRef.current, true);
                }}
                onMomentumScrollEnd={(e) => {
                    // Momentum has stopped — release the scroll freeze immediately rather
                    // than waiting out the trailing debounce. Re-baseline the drag origin
                    // and clear the moved flag so the next touch-down starts clean.
                    feedFingerDownRef.current = false;
                    const endY = e.nativeEvent.contentOffset.y;
                    if (FEED_PIN_DEBUG_LOGS) {
                        console.log(`[FEEDPIN] momentumEnd y=${Math.round(endY)}`);
                    }
                    const anchor = loadMoreScrollAnchorRef.current;
                    if (anchor != null && anchor > 120 && endY < 24) {
                        holdLoadMoreScrollAnchor();
                        feedScrollYRef.current = anchor;
                        feedScrollDragOriginRef.current = anchor;
                        feedScrollDragMovedRef.current = false;
                        markFeedScrolling(false);
                        return;
                    }
                    feedScrollYRef.current = endY;
                    feedScrollDragOriginRef.current = feedScrollYRef.current;
                    feedScrollDragMovedRef.current = false;
                    if (isScrollingToTopRef.current && endY <= 2) {
                        finishHomeTabScrollToTop();
                        return;
                    }
                    markFeedScrolling(false);
                }}
                onScrollEndDrag={(e) => {
                    feedFingerDownRef.current = false;
                    const y = e.nativeEvent.contentOffset.y;
                    if (FEED_PIN_DEBUG_LOGS) {
                        console.log(
                            `[FEEDPIN] endDrag y=${Math.round(y)} vy=${e.nativeEvent.velocity?.y ?? 'na'} moved=${feedScrollDragMovedRef.current ? 1 : 0}`,
                        );
                    }
                    const anchor = loadMoreScrollAnchorRef.current;
                    if (anchor != null && anchor > 120 && y < 24) {
                        holdLoadMoreScrollAnchor();
                        feedScrollYRef.current = anchor;
                        feedScrollDragOriginRef.current = anchor;
                        feedScrollDragMovedRef.current = false;
                        markFeedScrolling(false);
                        return;
                    }
                    feedScrollYRef.current = y;
                    // Force-clear the moved flag on every release. Keeping it sticky across
                    // gestures was bypassing the displacement guard and letting a resting
                    // finger look like a real scroll on the next touch.
                    const moved = feedScrollDragMovedRef.current;
                    feedScrollDragMovedRef.current = false;
                    feedScrollDragOriginRef.current = y;
                    if (!moved) {
                        // Finger lifted without displacing the list — no scroll ever happened,
                        // so stay silent instead of re-running release/autoplay.
                        return;
                    }
                    // Finger up: prefetch the landing clip immediately so rest-stop / coast
                    // can warm bytes before settle promotes ExoPlayer.
                    warmFeedLandingCandidate(lastViewableVideoPostIdRef.current, true);
                    // Gate on release velocity: if the finger lifted at rest (vy ~ 0),
                    // hand the active slot to the top-most visible card instantly. If it
                    // still had velocity, treat as a fling — keep the freeze so
                    // onMomentumScrollEnd lands the handoff when momentum actually stops
                    // (FEED_SCROLL_SETTLE_MS stays as fallback if momentum never starts).
                    const vy = e.nativeEvent.velocity?.y;
                    const isFlinging =
                        vy === undefined || Math.abs(vy) >= FEED_SCROLL_REST_VELOCITY;
                    markFeedScrolling(isFlinging);
                }}
                // Scroll performance. Every real offset change freezes the active-video
                // handoff (never pauses playback); armFeedScrollSettle / momentum-end
                // release it.
                onContentSizeChange={(_w, h) => {
                    const prevH = feedLastContentHeightRef.current;
                    feedLastContentHeightRef.current = h;
                    if (FEED_PIN_DEBUG_LOGS) {
                        if (prevH > 0 && Math.abs(h - prevH) > 120 && feedScrollYRef.current > 20) {
                            console.log(
                                `[FEED_JUMP] contentSize dh=${Math.round(h - prevH)} prevH=${Math.round(prevH)} nextH=${Math.round(h)} y=${Math.round(feedScrollYRef.current)} rows=${flatForRenderRef.current.length} finger=${feedFingerDownRef.current ? 1 : 0} scrolling=${feedScrollingRef.current ? 1 : 0}`,
                            );
                        }
                        console.log(
                            `[FEEDPIN] contentSize h=${Math.round(h)} y=${Math.round(feedScrollYRef.current)} rest=${feedScrollRestingRef.current ? 1 : 0} restY=${Math.round(feedScrollRestOffsetRef.current)}`,
                        );
                    }
                    const anchor = loadMoreScrollAnchorRef.current;
                    if (anchor != null && anchor > 120 && feedScrollYRef.current < 24) {
                        holdLoadMoreScrollAnchor();
                    }
                }}
                // iOS can keep the on-screen post stable when a page appends.
                // Android's implementation nudges the offset after size changes, which
                // reads as a jump back to the previous post. Pagination already pins
                // the Android offset if a footer clamp reports y=0.
                maintainVisibleContentPosition={
                    Platform.OS === 'ios' ? { minIndexForVisible: 1 } : undefined
                }
                onScroll={(e) => {
                    const y = e.nativeEvent.contentOffset.y;
                    const measuredViewportH = e.nativeEvent.layoutMeasurement?.height;
                    if (measuredViewportH && measuredViewportH > 0) {
                        feedViewportHeightRef.current = measuredViewportH;
                    }
                    const anchor = loadMoreScrollAnchorRef.current;
                    // Android clamps to 0 when the pagination footer mounts. Put the
                    // reader back and don't record that 0 as their real position.
                    if (anchor != null && anchor > 120 && y < 24) {
                        holdLoadMoreScrollAnchor();
                        return;
                    }
                    // Ignore offset noise while a full-screen overlay covers the list —
                    // Android often reports 0 under fullScreenModal and that used to
                    // wipe the restore anchor for Following MP4 return.
                    if (
                        scenesViewerActiveRef.current ||
                        imageFullscreenOpenRef.current
                    ) {
                        return;
                    }
                    // Do not force the rest offset back. After a fling, late row
                    // measurements above the viewport shift Android's native Y;
                    // restoring the old rest Y is what walked the feed onto the
                    // previous post. Layout deltas now compensate that growth.
                    if (FEED_PIN_DEBUG_LOGS) {
                        const prevY = feedScrollYRef.current;
                        const dy = y - prevY;
                        const noGesture = !feedFingerDownRef.current && !feedScrollingRef.current;
                        if (Math.abs(dy) > 400 && noGesture) {
                            console.log(
                                `[FEED_JUMP] offsetDelta dy=${Math.round(dy)} prev=${Math.round(prevY)} next=${Math.round(y)} finger=0 scrolling=0 contentH=${Math.round(feedLastContentHeightRef.current)}`,
                            );
                        } else if (Math.abs(dy) > 400) {
                            console.log(
                                `[FEED_JUMP] offsetDeltaGesture dy=${Math.round(dy)} prev=${Math.round(prevY)} next=${Math.round(y)} finger=${feedFingerDownRef.current ? 1 : 0} scrolling=${feedScrollingRef.current ? 1 : 0} contentH=${Math.round(feedLastContentHeightRef.current)}`,
                            );
                        }
                    }
                    if (
                        FEED_PIN_DEBUG_LOGS &&
                        (Math.abs(y - feedScrollYRef.current) > 40 ||
                            (feedScrollRestingRef.current &&
                                Math.abs(y - feedScrollRestOffsetRef.current) > 8))
                    ) {
                        console.log(
                            `[FEEDPIN] onScroll y=${Math.round(y)} prev=${Math.round(feedScrollYRef.current)} rest=${feedScrollRestingRef.current ? 1 : 0} restY=${Math.round(feedScrollRestOffsetRef.current)} finger=${feedFingerDownRef.current ? 1 : 0}`,
                        );
                    }
                    if (y > feedScrollYRef.current + 2) feedScrollGoingDownRef.current = true;
                    else if (y < feedScrollYRef.current - 2) feedScrollGoingDownRef.current = false;
                    feedScrollYRef.current = y;
                    if (isScrollingToTopRef.current) {
                        if (y <= 2) {
                            finishHomeTabScrollToTop();
                        }
                        return;
                    }
                    // After a rest release, the throttled trailing onScroll repeats the
                    // resting offset — ignore it so it cannot re-arm the debounce and
                    // delay playback.
                    if (
                        feedScrollRestingRef.current &&
                        Math.abs(y - feedScrollRestOffsetRef.current) < 1
                    ) {
                        return;
                    }
                    // Strict displacement guard (applies on every event, not just before the
                    // first move): the active-video handoff is frozen only once the list has
                    // actually travelled past the touch slop from the touch-down origin. A
                    // resting or pressing finger emits sub-slop offset churn that must never
                    // be treated as a scroll.
                    if (
                        Math.abs(y - feedScrollDragOriginRef.current) <
                        FEED_SCROLL_TOUCH_SLOP
                    ) {
                        return;
                    }
                    feedScrollDragMovedRef.current = true;
                    // Cut previous MP4 audio on the exact scroll frame a text-only / still
                    // post takes over the viewport center instead of waiting for momentum end.
                    const playingId = activeVideoPostIdRef.current;
                    if (playingId) {
                        const rows = flatForRenderRef.current;
                        if (
                            shouldSilenceFeedVideoForViewport(
                                rows,
                                getFeedListPrefixLayout(
                                    rows,
                                    feedListCardWidthRef.current,
                                    feedListPaddingTopRef.current + feedListHeaderHeightRef.current,
                                ),
                                playingId,
                                y,
                                feedViewportHeightRef.current,
                            )
                        ) {
                            lastViewableVideoPostIdRef.current = null;
                            activeVideoPostIdRef.current = null;
                            setActiveFeedVideoPostId(null);
                            setFeedAudioFocusPostId(null);
                        }
                    }
                    markFeedScrolling();
                }}
                scrollEventThrottle={16}
                decelerationRate="normal"
                refreshControl={
                    <RefreshControl
                        refreshing={false}
                        onRefresh={() => {
                            void refreshFeed({ source: 'pull', showSpinner: true });
                        }}
                        tintColor="transparent"
                        colors={['transparent']}
                        progressBackgroundColor="transparent"
                        progressViewOffset={Platform.OS === 'android' ? -200 : 0}
                    />
                }
                onEndReached={() => {
                    if (
                        loadingMoreRef.current ||
                        isScrollingToTopRef.current ||
                        inFlightRefreshRef.current
                    ) {
                        return;
                    }
                    if (!initialLoading && !end) {
                        loadMore();
                    }
                }}
                onScrollToIndexFailed={() => {
                    pinFeedScrollSoon();
                }}
                onEndReachedThreshold={1.8}
                ListFooterComponent={
                    <>
                        {/* Fixed height so the spinner doesn't change content size.
                            A 0→N footer while scrolling is what snaps Android back to y=0. */}
                        <View style={styles.loadingContainer}>
                            {loadingMore ? (
                                <FeedPagingPin />
                            ) : (
                                <View style={styles.loadingSpacer} />
                            )}
                        </View>
                        {!initialLoading && feedPostCount === 0 && (flatForRender || []).length > 0 ? (
                            <View style={styles.emptyContainer}>
                                {error ? (
                                    <>
                                        <Text style={styles.emptyFeedTitle}>Could not load feed</Text>
                                        <Text style={styles.emptyFeedSubtitle}>{error}</Text>
                                        <Text style={styles.emptyFeedSubtitle}>Pull down to refresh.</Text>
                                        <TouchableOpacity style={styles.emptyFeedSecondaryBtn} onPress={retryFeedLoad}>
                                            <Text style={styles.emptyFeedSecondaryBtnText}>Try again</Text>
                                        </TouchableOpacity>
                                    </>
                                ) : (showFollowingFeed || active === 'Following') &&
                                  !(customLocation && String(customLocation).trim()) ? (
                                    <View style={FEED_EMPTY_CARD}>
                                        <Text style={FEED_EMPTY_FOLLOWING_TITLE}>Your Following feed</Text>
                                        <Text style={FEED_EMPTY_FOLLOWING_SUBTITLE}>
                                            This feed shows posts from people you follow. You are not
                                            following anyone yet, so it is empty. Follow accounts and their
                                            posts will show up here.
                                        </Text>
                                    </View>
                                ) : (
                                    <View style={FEED_EMPTY_CARD}>
                                        <Text style={FEED_EMPTY_BADGE}>
                                            {isLocalFeed ? 'Your home feed' : 'This feed'}
                                        </Text>
                                        <Text style={FEED_EMPTY_TITLE}>
                                            {isLocalFeed
                                                ? `No posts in your ${emptyFeedPlaceLabel} feed yet`
                                                : `No posts in ${emptyFeedPlaceLabel} yet`}
                                        </Text>
                                        <Text style={FEED_EMPTY_SUBTITLE}>
                                            {isLocalFeed
                                                ? 'Pull down to refresh, or be the first to post here.'
                                                : 'Pull down to refresh, or share Gazetteer with friends.'}
                                        </Text>
                                        {isLocalFeed ? (
                                            <TouchableOpacity
                                                activeOpacity={0.85}
                                                onPress={() => navigation.navigate('InstantCreate')}
                                            >
                                                <LinearGradient
                                                    colors={[...FEED_EMPTY_CREATE_GRADIENT]}
                                                    start={{ x: 0, y: 0.5 }}
                                                    end={{ x: 1, y: 0.5 }}
                                                    style={FEED_EMPTY_GRADIENT_BTN}
                                                >
                                                    <Text style={FEED_EMPTY_GRADIENT_BTN_TEXT}>
                                                        Create a clip in this feed
                                                    </Text>
                                                </LinearGradient>
                                            </TouchableOpacity>
                                        ) : (
                                            <View style={styles.emptyCustomActions}>
                                                <TouchableOpacity
                                                    activeOpacity={0.85}
                                                    onPress={() => { void shareEmptyFeed(); }}
                                                    accessibilityLabel="Share Gazetteer"
                                                >
                                                    <LinearGradient
                                                        colors={[...FEED_EMPTY_CREATE_GRADIENT]}
                                                        start={{ x: 0, y: 0.5 }}
                                                        end={{ x: 1, y: 0.5 }}
                                                        style={FEED_EMPTY_GRADIENT_BTN}
                                                    >
                                                        <Text style={FEED_EMPTY_GRADIENT_BTN_TEXT}>
                                                            Share Gazetteer
                                                        </Text>
                                                    </LinearGradient>
                                                </TouchableOpacity>
                                                {renderEmptyFeedNotifyPill()}
                                            </View>
                                        )}
                                    </View>
                                )}
                            </View>
                        ) : null}
                    </>
                }
                ListEmptyComponent={
                    error && flatForRender.length === 0 ? (
                        <View style={styles.emptyContainer}>
                            <Text style={styles.emptyFeedTitle}>Could not load feed</Text>
                            <Text style={styles.emptyFeedSubtitle}>{error}</Text>
                            <TouchableOpacity style={styles.emptyFeedSecondaryBtn} onPress={retryFeedLoad}>
                                <Text style={styles.emptyFeedSecondaryBtnText}>Try again</Text>
                            </TouchableOpacity>
                        </View>
                    ) : showPlaceScanningLoader || showFeedSkeleton ? null : flatForRender.length === 0 && !end ? (
                        <FeedPostSkeleton count={3} />
                    ) : end && flatForRender.length === 0 ? (
                        <View style={styles.emptyContainer}>
                            {customLocation ? (
                                <View style={styles.emptyDefaultWrap}>
                                    <View style={FEED_EMPTY_CARD}>
                                        <Text style={FEED_EMPTY_BADGE}>
                                            {isLocalFeed ? 'Your home feed' : 'This feed'}
                                        </Text>
                                        <Text style={FEED_EMPTY_TITLE}>
                                            {isLocalFeed
                                                ? `No posts in your ${emptyFeedPlaceLabel} feed yet`
                                                : `No posts in ${emptyFeedPlaceLabel} yet`}
                                        </Text>
                                        <Text style={FEED_EMPTY_SUBTITLE}>
                                            {isLocalFeed
                                                ? 'Pull down to refresh, or be the first to post here.'
                                                : 'Pull down to refresh, or share Gazetteer with friends.'}
                                        </Text>
                                        {isLocalFeed ? (
                                            <TouchableOpacity
                                                activeOpacity={0.85}
                                                onPress={() => navigation.navigate('InstantCreate')}
                                            >
                                                <LinearGradient
                                                    colors={[...FEED_EMPTY_CREATE_GRADIENT]}
                                                    start={{ x: 0, y: 0.5 }}
                                                    end={{ x: 1, y: 0.5 }}
                                                    style={FEED_EMPTY_GRADIENT_BTN}
                                                >
                                                    <Text style={FEED_EMPTY_GRADIENT_BTN_TEXT}>
                                                        Create a clip in this feed
                                                    </Text>
                                                </LinearGradient>
                                            </TouchableOpacity>
                                        ) : (
                                            <View style={styles.emptyCustomActions}>
                                                <TouchableOpacity
                                                    activeOpacity={0.85}
                                                    onPress={() => { void shareEmptyFeed(); }}
                                                    accessibilityLabel="Share Gazetteer"
                                                >
                                                    <LinearGradient
                                                        colors={[...FEED_EMPTY_CREATE_GRADIENT]}
                                                        start={{ x: 0, y: 0.5 }}
                                                        end={{ x: 1, y: 0.5 }}
                                                        style={FEED_EMPTY_GRADIENT_BTN}
                                                    >
                                                        <Text style={FEED_EMPTY_GRADIENT_BTN_TEXT}>
                                                            Share Gazetteer
                                                        </Text>
                                                    </LinearGradient>
                                                </TouchableOpacity>
                                                {renderEmptyFeedNotifyPill()}
                                                <TouchableOpacity
                                                    style={styles.emptyFeedSecondaryBtn}
                                                    onPress={clearCustomLocation}
                                                >
                                                    <Text style={styles.emptyFeedSecondaryBtnText}>Back to your home feed</Text>
                                                </TouchableOpacity>
                                            </View>
                                        )}
                                    </View>
                                </View>
                            ) : (
                                <View style={styles.emptyDefaultWrap}>
                                    {showFollowingFeed || String(currentFilter).toLowerCase() === 'discover' ? (
                                        <View style={FEED_EMPTY_CARD}>
                                            <Text style={FEED_EMPTY_FOLLOWING_TITLE}>Your Following feed</Text>
                                            <Text style={FEED_EMPTY_FOLLOWING_SUBTITLE}>
                                                This feed shows posts from people you follow. You are not
                                                following anyone yet, so it is empty. Follow accounts and their
                                                posts will show up here.
                                            </Text>
                                        </View>
                                    ) : (
                                        <View style={FEED_EMPTY_CARD}>
                                            <Text style={FEED_EMPTY_BADGE}>Your home feed</Text>
                                            <Text style={FEED_EMPTY_TITLE}>
                                                {`No posts in your ${emptyFeedPlaceLabel} feed yet`}
                                            </Text>
                                            <Text style={FEED_EMPTY_SUBTITLE}>
                                                Pull down to refresh, or be the first to post here.
                                            </Text>
                                            <TouchableOpacity
                                                activeOpacity={0.85}
                                                onPress={() => navigation.navigate('InstantCreate')}
                                            >
                                                <LinearGradient
                                                    colors={[...FEED_EMPTY_CREATE_GRADIENT]}
                                                    start={{ x: 0, y: 0.5 }}
                                                    end={{ x: 1, y: 0.5 }}
                                                    style={FEED_EMPTY_GRADIENT_BTN}
                                                >
                                                    <Text style={FEED_EMPTY_GRADIENT_BTN_TEXT}>
                                                        Create a clip in this feed
                                                    </Text>
                                                </LinearGradient>
                                            </TouchableOpacity>
                                        </View>
                                    )}
                                </View>
                            )}
                        </View>
                    ) : null
                }
                showsVerticalScrollIndicator={false}
                contentContainerStyle={[
                    styles.feedListContent,
                    {
                        // Absolute glass header overlays the list — pad content so the
                        // first card starts fully below Stories / Ireland / Passport.
                        paddingTop: insets.top + FEED_PINNED_CHROME_CONTENT_HEIGHT,
                        paddingBottom: TAB_BAR_CLEARANCE + insets.bottom,
                    },
                ]}
            />
            {showFeedSkeleton ? (
                <View
                    pointerEvents="none"
                    style={[
                        styles.feedSkeletonOverlay,
                        {
                            paddingTop:
                                insets.top + FEED_PINNED_CHROME_CONTENT_HEIGHT,
                        },
                    ]}
                >
                    <FeedPostSkeleton count={3} />
                </View>
            ) : null}
            </View>
            </FeedPageLayout>

            <Modal
                visible={showPlaceScanningLoader}
                transparent
                animationType="fade"
                statusBarTranslucent
                onRequestClose={() => {}}
            >
                <View style={styles.feedPlaceScanModal} pointerEvents="none">
                    <FeedLocationScanningLoader placeLabel={placeScanLabel} />
                </View>
            </Modal>

            <AddToStorySheet
                visible={addToStoryOpen}
                onDismiss={() => setAddToStoryOpen(false)}
                navigation={navigation}
            />

            <FeedOverlayHost
                userHandle={user?.handle}
                updatePost={updatePost}
                pinFeedScrollSoon={pinFeedScrollSoon}
                restoreFeedVideoAfterOverlay={restoreFeedVideoAfterOverlay}
                applyCustomLocationFeed={applyCustomLocationFeed}
                onShareSuccess={handleShareToStoriesSuccess}
                feedScrollYRef={feedScrollYRef}
            />

            {likesSheetPost && likesSheetPost.stats.likes > 0 ? (
                <FeedLikesSheet
                    visible={true}
                    postId={String(likesSheetPost.id)}
                    userId={userId}
                    viewerHandle={user?.handle}
                    likeCount={likesSheetPost.stats.likes}
                    viewCount={likesSheetPost.stats.views}
                    onClose={() => setLikesSheetPost(null)}
                    onVisitProfile={(handle) =>
                        navigation.navigate('ViewProfile', { handle })
                    }
                />
            ) : null}

            {taggedSheetPost?.taggedUsers && taggedSheetPost.taggedUsers.length > 0 ? (
                <TaggedUsersBottomSheet
                    visible={true}
                    taggedUserHandles={taggedSheetPost.taggedUsers}
                    onClose={() => setTaggedSheetPost(null)}
                    onVisitProfile={(handle) =>
                        navigation.navigate('ViewProfile', { handle })
                    }
                />
            ) : null}

            <GazetteerAlertSheet
                visible={feedGazetteerAlert != null}
                title={feedGazetteerAlert?.title || ''}
                message={feedGazetteerAlert?.message}
                icon={feedGazetteerAlert?.icon || 'alert'}
                confirmButtonText="OK"
                onConfirm={() => setFeedGazetteerAlert(null)}
                onDismiss={() => setFeedGazetteerAlert(null)}
            />

            <ReclipConfirmSheet
                visible={reclipConfirmPost != null}
                onCancel={() => {
                    setReclipConfirmPost(null);
                    pinFeedScrollSoon();
                }}
                onConfirm={async () => {
                    const pending = reclipConfirmPost;
                    setReclipConfirmPost(null);
                    pinFeedScrollSoon();
                    if (pending) await applyReclipToggle(pending, true);
                }}
            />


            {overflowVisible && overflowPost ? (
            <PostOverflowMenuModal
                visible
                feedSheetHeader
                post={overflowPost}
                viewerUserId={userId}
                viewerHandle={user?.handle}
                isSaved={overflowSaved}
                hasNotifications={overflowNotify}
                onClose={() => {
                    setOverflowVisible(false);
                    setOverflowPost(null);
                }}
                onShare={async () => {
                    if (!overflowPost) return;
                    await openShareForPost(overflowPost);
                }}
                onOpenSave={() => {
                    if (!overflowPost) return;
                    setSaveModalPost(overflowPost);
                }}
                onSaveToggle={async () => {
                    if (!overflowPost) return;
                    await toggleCollectionsSaveForPost(overflowPost);
                    const cols = await getCollectionsForPost(userId, overflowPost.id);
                    setOverflowSaved(cols.length > 0);
                }}
                onCreateGroup={
                    overflowPost &&
                    user?.handle &&
                    overflowPost.userHandle.replace(/^@/, '').trim().toLowerCase() ===
                        user.handle.replace(/^@/, '').trim().toLowerCase()
                        ? () => setCreateGroupOpen(true)
                        : undefined
                }
                onInviteToGroup={
                    overflowPost &&
                    user?.handle &&
                    overflowPost.userHandle.replace(/^@/, '').trim().toLowerCase() !==
                        user.handle.replace(/^@/, '').trim().toLowerCase()
                        ? () => setInviteGroupHandle(overflowPost.userHandle)
                        : undefined
                }
                onShowQRCode={
                    overflowPost ? () => setQrPost(overflowPost) : undefined
                }
                onBoost={() => {
                    if (!overflowPost) return;
                    setBoostSheetPost(overflowPost);
                }}
                onArchive={async () => {
                    if (!overflowPost) return;
                    await markFeedPostArchivedMobile(userId, overflowPost.id);
                    if (archivedIdsCacheRef.current?.viewerUserId === String(userId ?? '')) {
                        archivedIdsCacheRef.current.ids.add(overflowPost.id);
                    }
                    removePostFromFeed(overflowPost.id);
                }}
                onToggleNotifications={async () => {
                    if (!overflowPost) return;
                    const next = !overflowNotify;
                    await setPostNotificationsPrefMobile(userId, overflowPost.id, next);
                    setOverflowNotify(next);
                }}
                onReclip={async () => {
                    if (!overflowPost) return;
                    await tryReclipPost(overflowPost);
                }}
                isFollowing={!!overflowPost?.isFollowing}
                onToggleFollow={async () => {
                    if (!overflowPost || !userId || !user) return;
                    const { profileHandle: followHandle, authorFollowing, isReclip } =
                        getReclipDisplay(overflowPost, user.handle);
                    const alreadyRequested = isReclip
                        ? overflowPost.originalAuthorFollowRequested === true
                        : overflowPost.isFollowRequested === true;
                    if (
                        !(await shouldSendFollow(
                            followHandle,
                            user.handle,
                            authorFollowing === true,
                            alreadyRequested,
                        ))
                    ) {
                        return;
                    }
                    try {
                        const updated = await toggleFollowForPost(
                            userId,
                            overflowPost.id,
                            followHandle,
                            user.handle,
                        );
                        const nextFollowing = updated?.isFollowing === true;
                        const isFollowRequested = Boolean(
                            !nextFollowing &&
                                user.handle &&
                                isProfilePrivate(followHandle) &&
                                hasPendingFollowRequest(user.handle, followHandle),
                        );
                        patchFollowForHandle(followHandle, nextFollowing, {
                            isFollowRequested,
                        } as Partial<Post>);
                        setOverflowPost((prev) =>
                            prev && prev.id === overflowPost.id
                                ? {
                                      ...prev,
                                      isFollowing: isReclip ? prev.isFollowing : nextFollowing,
                                      originalAuthorFollowing: isReclip
                                          ? nextFollowing
                                          : prev.originalAuthorFollowing,
                                      isFollowRequested: isReclip
                                          ? prev.isFollowRequested
                                          : isFollowRequested,
                                      originalAuthorFollowRequested: isReclip
                                          ? isFollowRequested
                                          : prev.originalAuthorFollowRequested,
                                  }
                                : prev,
                        );
                    } catch (err) {
                        console.error('Error toggling follow from PostOverflowMenuModal:', err);
                        patchFollowForHandle(followHandle, authorFollowing);
                    }
                    if (showFollowingFeed || currentFilter.toLowerCase() === 'discover') {
                        setReloadTick((t) => t + 1);
                    }
                }}
                onEdit={() => {
                    if (!overflowPost) return;
                    setEditPost(overflowPost);
                }}
                onUnfollow={async () => {
                    if (!overflowPost || !userId) return;
                    const updated = await toggleFollowForPost(
                        userId,
                        overflowPost.id,
                        overflowPost.userHandle,
                        user?.handle,
                    );
                    const nextFollowing = updated?.isFollowing === true;
                    patchFollowForHandle(overflowPost.userHandle, nextFollowing);
                }}
                onMute={async () => {
                    if (!overflowPost) return;
                    hideUserFromFeed(overflowPost.userHandle);
                    gazetteerAlert('Muted', `${overflowPost.userHandle} was muted and hidden from your feed.`);
                }}
                onHide={() => {
                    if (!overflowPost) return;
                    hidePostFromFeed(overflowPost.id);
                }}
                onNotInterested={() => {
                    if (!overflowPost) return;
                    markPostNotInterested(overflowPost.id);
                }}
                onDelete={async () => {
                    if (!overflowPost || !user?.handle) return;
                    setDeleteTarget({ id: overflowPost.id, handle: user.handle });
                }}
                onReport={async () => {
                    const post = overflowPost;
                    if (!post) return;
                    const { openReportPost } = await import('../utils/reportPostSession');
                    openReportPost({
                        postId: post.id,
                        authorHandle: post.userHandle,
                        onHide: () => hidePostFromFeed(post.id),
                        onMute: () => hideUserFromFeed(post.userHandle),
                        onBlock: async () => {
                            if (user?.handle) {
                                await blockUser(user.handle, post.userHandle);
                                await blockFeedAuthorMobile(userId, post.userHandle);
                            }
                            hideUserFromFeed(post.userHandle);
                        },
                    });
                }}
                onBlock={() =>
                    new Promise<void>((resolve) => {
                        if (!overflowPost || !user?.handle) {
                            resolve();
                            return;
                        }
                        const blockedHandle = overflowPost.userHandle;
                        gazetteerAlert('Block user?', `Hide ${blockedHandle} from your feed?`, [
                            { text: 'Cancel', style: 'cancel', onPress: () => resolve() },
                            {
                                text: 'Block',
                                style: 'destructive',
                                onPress: () => {
                                    void (async () => {
                                        await blockUser(user.handle, blockedHandle);
                                        await blockFeedAuthorMobile(userId, blockedHandle);
                                        hideUserFromFeed(blockedHandle);
                                        gazetteerAlert(
                                            'Blocked',
                                            `${blockedHandle} was blocked and removed from your feed.`
                                        );
                                        resolve();
                                    })();
                                },
                            },
                        ]);
                    })
                }
            />
            ) : null}

            <DeletePostConfirmSheet
                visible={deleteTarget != null}
                onDismiss={() => setDeleteTarget(null)}
                onConfirm={() => {
                    const target = deleteTarget;
                    setDeleteTarget(null);
                    if (!target) return;
                    void (async () => {
                        try {
                            await deletePost(userId, target.id, target.handle);
                            removePostFromFeed(target.id);
                        } catch (e) {
                            console.error('Delete post failed:', e);
                            setFeedGazetteerAlert({
                                title: 'Could not delete',
                                message: 'This post is still on your feed.',
                                icon: 'alert',
                            });
                        }
                    })();
                }}
            />

            {removeSavedPost ? (
                <GazetteerAlertSheet
                    visible
                    variant="card"
                    showIcon={false}
                    title="Remove from Saved and Collections?"
                    message="Removing this will also remove it from all collections."
                    confirmButtonText="Remove from saved"
                    cancelButtonText="Cancel"
                    showCancelButton
                    onConfirm={() => {
                        const target = removeSavedPost;
                        setRemoveSavedPost(null);
                        if (target) void toggleCollectionsSaveForPost(target);
                    }}
                    onDismiss={() => setRemoveSavedPost(null)}
                />
            ) : null}

            {saveModalPost ? (
                <SavePostModal
                    post={saveModalPost}
                    userId={userId}
                    visible={!!saveModalPost}
                    onClose={() => setSaveModalPost(null)}
                    onSaved={async (saved?: boolean) => {
                        const sp = saveModalPost;
                        if (!sp) return;
                        const v =
                            saved !== undefined
                                ? saved
                                : ((await getCollectionsForPost(userId, sp.id)).length > 0);
                        setSavedByPostId((prev) => ({ ...prev, [sp.id]: v }));
                        updatePost(sp.id, (p) => ({ ...p, isBookmarked: v }));
                    }}
                />
            ) : null}

            {qrPost ? (
                <QRCodeModal
                    post={qrPost}
                    visible={!!qrPost}
                    onClose={() => setQrPost(null)}
                />
            ) : null}

            {createGroupOpen ? (
                <CreateGroupModal
                    visible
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
            ) : null}

            {inviteGroupHandle ? (
                <PickGroupToInviteFeedUserModal
                    visible
                    inviteeHandle={inviteGroupHandle}
                    onClose={() => setInviteGroupHandle(null)}
                />
            ) : null}

            {editPost ? (
                <EditPostModal
                    post={editPost}
                    visible={!!editPost}
                    onClose={() => setEditPost(null)}
                    onSave={async (text, location, venue, landmark) => {
                        const target = editPost;
                        if (!target) return;
                        const fields = { text, location, venue, landmark };
                        try {
                            await apiUpdatePost(target.id, {
                                text,
                                location,
                                venue,
                                landmark,
                            });
                        } catch (err: unknown) {
                            const msg = err instanceof Error ? err.message : '';
                            const offline =
                                msg.includes('Failed to fetch') ||
                                msg.includes('Network') ||
                                msg === 'CONNECTION_REFUSED';
                            if (!offline) throw err;
                        }
                        applyPostEditToFeed(target.id, fields);
                    }}
                />
            ) : null}

            <BoostSelectionModal
                isOpen={boostSheetPost != null}
                post={boostSheetPost}
                selectedPost={boostSheetPost}
                onClose={() => setBoostSheetPost(null)}
                onSelect={(feedType, price, meta) => {
                    const postId = boostSheetPost?.id;
                    setBoostSheetPost(null);
                    navigation?.navigate('Payment', {
                        postId,
                        boostFeedType: feedType,
                        boostAmount: price,
                        boostMeta: meta,
                    });
                }}
            />

            {/* Feed-level share-to-stories. Per-card Modal mount/unmount jumps FlatList on Android. */}
            <ShareToStoriesModal
                visible={shareToStoriesPost != null}
                post={shareToStoriesPost}
                onClose={() => {
                    const y = feedScrollYRef.current;
                    shareConfirmPostIdRef.current = null;
                    setShareToStoriesPost(null);
                    pinFeedScrollSoon(y);
                }}
                onShareSuccess={handleShareToStoriesSuccess}
                onShow={() => pinFeedScrollSoon()}
                onDismiss={() => pinFeedScrollSoon()}
            />

            {/* Feed-level burst (not per-card). Pin scroll when it opens/closes — Android
                Modal visibility changes otherwise nudge FlatList content. */}
            <Modal
                visible={feedLikeBurst != null}
                transparent
                animationType="none"
                statusBarTranslucent
                hardwareAccelerated
                onRequestClose={() => setFeedLikeBurst(null)}
                onShow={() => {
                    const y = feedScrollYRef.current;
                    requestAnimationFrame(() => {
                        scrollFeedToOffset('likeBurstShow', { offset: y, animated: false });
                    });
                }}
                onDismiss={() => {
                    const y = feedScrollYRef.current;
                    requestAnimationFrame(() => {
                        scrollFeedToOffset('likeBurstDismiss', { offset: y, animated: false });
                    });
                }}
            >
                <View style={styles.mediaBurstPortal} pointerEvents="none">
                    {feedLikeBurst ? (
                        <FeedDoubleTapLikeBurst
                            key={feedLikeBurst.key}
                            x={feedLikeBurst.x}
                            y={feedLikeBurst.y}
                        />
                    ) : null}
                </View>
            </Modal>
        </View>
    );
};

const styles = StyleSheet.create({
    /** Short black feather so the name bar dissolves into the photo. */
    carouselResumeHold: {
        flex: 1,
        backgroundColor: '#000000',
    },
    postcardHeaderFade: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: 36,
        zIndex: 6,
        elevation: 6,
    },
    videoHeaderOverlay: {
        ...FEED_CARD_HEADER_OVERLAY,
        // Above the Android TextureView so the Instagram-style MP4 header stays visible.
        zIndex: 75,
        elevation: Platform.OS === 'android' ? 75 : 0,
    },
    /** Outside TextureView — sibling of FeedPostMedia so mute stays visible on Android. */
    feedMuteButton: {
        position: 'absolute',
        right: 12,
        bottom: 12,
        width: 26,
        height: 26,
        borderRadius: 13,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.55)',
        zIndex: 80,
        elevation: Platform.OS === 'android' ? 80 : 0,
    },
    promotedMetaRow: {
        paddingHorizontal: 12,
        paddingTop: 6,
        paddingBottom: 2,
        flexDirection: 'row',
        alignItems: 'center',
    },
    promotedMeta: {
        marginTop: 0,
    },
    promotedMetaAfterCaption: {
        marginTop: 6,
    },
    promotedCtaTextOnlyWrap: {
        paddingHorizontal: 12,
        paddingBottom: 10,
    },
    promotedCta: {
        marginTop: 10,
        height: 42,
        borderRadius: 8,
        paddingHorizontal: 12,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
        backgroundColor: '#FE2C55',
    },
    promotedCtaText: {
        color: '#FFFFFF',
        fontSize: 15,
        fontWeight: '700',
    },
    /** Action bar sits under media as a sibling — never absolute over the poster. */
    mediaEngagementBelow: {
        position: 'relative',
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 8,
        columnGap: 8,
        backgroundColor: 'transparent',
        minWidth: 0,
        zIndex: 0,
    },
    /** Text posts share the full-bleed media card shell. The canvas owns the color. */
    textOnlyFloatWrap: {
        marginHorizontal: 0,
        marginVertical: 0,
        backgroundColor: 'transparent',
        borderWidth: 0,
        borderRadius: 0,
        overflow: 'visible' as const,
    },
    textOnlyEngagementRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 12,
        paddingVertical: 8,
        backgroundColor: 'transparent',
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: '#1F2937',
        columnGap: 8,
    },
    mediaBurstPortal: {
        ...StyleSheet.absoluteFill,
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        overflow: 'visible',
    },
    container: {
        flex: 1,
        // Transparent so FeedAmbientCanvas (inside FeedPageLayout) can bleed under
        // the absolute tab bar — sceneContainerStyle is also transparent.
        backgroundColor: 'transparent',
    },
    fullscreenOverlayRoot: {
        flex: 1,
        justifyContent: 'flex-end',
    },
    fullscreenOverlayBackdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0,0,0,0.45)',
    },
    fullscreenCommentsSheet: {
        height: Math.round(Dimensions.get('window').height * 0.78),
        backgroundColor: 'transparent',
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
        overflow: 'hidden',
    },
    feedListShell: {
        flex: 1,
        // Transparent: the ambient canvas is mounted at FeedPageLayout root so it can paint
        // behind the pinned header as well as this scroll body. FeedPageLayout's own opaque
        // backdrop still owns the base colour if the canvas ever fails to mount.
        backgroundColor: 'transparent',
        position: 'relative',
        overflow: 'hidden',
    },
    liveDropBadge: {
        position: 'absolute',
        top: 10,
        alignSelf: 'center',
        zIndex: 20,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 999,
        backgroundColor: '#3D9B8F',
    },
    liveDropBadgeText: {
        color: '#04110f',
        fontSize: 13,
        fontWeight: '700',
    },
    feedSkeletonOverlay: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 2,
        backgroundColor: 'transparent',
    },
    feedPlaceScanModal: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(3, 7, 18, 0.9)',
    },

    feedList: {
        flex: 1,
        // Transparent so the root FeedAmbientCanvas (FeedPageLayout backdrop) shows
        // through the gaps between floating cards.
        backgroundColor: 'transparent',
        elevation: 0,
    },
    feedListRow: {
        position: 'relative',
        overflow: 'hidden',
        marginBottom: 8,
        backgroundColor: 'transparent',
    },
    /** Stories rail — keep wrap spacing tight; divider row owns the rule + gap. */
    feedListRowStories: {
        marginBottom: 0,
        paddingTop: 8,
        paddingBottom: 8,
    },
    feedListRowStoriesDivider: {
        marginBottom: 16,
        overflow: 'visible',
    },
    storiesRailSeparator: {
        alignSelf: 'stretch',
        height: 1,
        marginHorizontal: 16,
        // Stronger than raw #1E232A so the rule reads on ambient black.
        backgroundColor: 'rgba(255, 255, 255, 0.12)',
    },
    /** Extra air between Stories divider and the first feed card. */
    feedListRowAfterStories: {
        marginTop: 8,
    },
    feedListContent: {
        // Same reason as feedListRow: the content container covers the whole scroll area
        // and would otherwise bury the canvas behind an opaque page colour.
        backgroundColor: 'transparent',
        flexGrow: 1,
    },
    tabContainer: {
        backgroundColor: 'transparent',
    },
    feedHeaderNotifWrap: {
        alignItems: 'center',
    },
    /**
     * Discover glyph container. Deliberately translucent (not a solid fill) so the
     * header's ambient background gradient reads through, matching how the Passport
     * avatar on the right sits on its ring rather than on an opaque plate.
     */
    feedHeaderDiscoverGlyph: {
        width: FEED_HEADER_PASSPORT_AVATAR.width,
        height: FEED_HEADER_PASSPORT_AVATAR.width,
        borderRadius: FEED_HEADER_PASSPORT_AVATAR.borderRadius,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255, 255, 255, 0.05)',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.15)',
    },
    feedHeaderPassportAvatarImage: {
        width: '100%',
        height: '100%',
    },
    feedSwitchBadge: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: '100%',
        marginBottom: ox(6),
        zIndex: 50,
        alignItems: 'center',
    },
    feedSwitchPillWrap: {
        position: 'relative',
        alignSelf: 'center',
        maxWidth: '100%',
        zIndex: 50,
        overflow: 'visible',
    },
    feedSwitchPillRipple: {
        position: 'absolute',
        top: -3,
        left: -3,
        right: -3,
        bottom: -3,
        borderRadius: 12,
        backgroundColor: 'transparent',
        overflow: 'visible',
    },
    feedSwitchPillBorder: {
        position: 'relative',
        borderRadius: 10,
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.24)',
        backgroundColor: 'rgba(255, 255, 255, 0.03)',
        overflow: 'hidden',
        zIndex: 1,
    },
    feedSwitchStampTrack: {
        position: 'relative',
        alignItems: 'center',
        justifyContent: 'center',
        maxWidth: '100%',
    },
    feedSwitchStampTopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(4),
        maxWidth: '100%',
    },
    feedSwitchStampSubtext: {
        color: 'rgba(255, 255, 255, 0.58)',
        fontSize: 8.5,
        lineHeight: 11,
        letterSpacing: 0.4,
        marginTop: 2,
        fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
        fontVariant: ['tabular-nums'],
        textAlign: 'center',
        includeFontPadding: false,
    },
    feedSwitchStampDimmedTitle: {
        color: 'rgba(255, 255, 255, 0.28)',
    },
    feedSwitchStampDimmedSub: {
        color: 'rgba(255, 255, 255, 0.18)',
    },
    feedSwitchStampInkSub: {
        color: '#9A9A9A',
    },
    feedSwitchStampInkClip: {
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: 0,
        overflow: 'hidden',
    },
    feedSwitchStampInkInner: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    feedSwitchBadgeEdge: {
        borderRadius: ox(12),
        padding: 1.5,
    },
    feedSwitchBadgeInner: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(4),
        paddingHorizontal: ox(10),
        paddingVertical: ox(4),
        borderRadius: ox(10.5),
        backgroundColor: '#000000',
    },
    feedSwitchBadgeText: {
        color: '#FFFFFF',
        fontSize: ox(11),
        fontWeight: '700',
    },
    feedSwitchBadgeCaret: {
        width: 7,
        height: 7,
        marginTop: ox(-4),
        backgroundColor: '#000000',
        transform: [{ rotate: '45deg' }],
        borderRadius: ox(1),
        zIndex: 1,
        alignSelf: 'center',
    },
    feedSwitchSheetOverlay: {
        flex: 1,
        justifyContent: 'flex-end',
    },
    feedSwitchSheetBackdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0,0,0,0.72)',
    },
    feedSwitchSheet: {
        width: '100%',
        alignSelf: 'stretch',
        backgroundColor: '#000000',
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
        borderWidth: 0,
        maxHeight: '78%',
        overflow: 'hidden',
    },
    feedSwitchSheetContent: {
        position: 'relative',
        zIndex: 1,
        backgroundColor: 'transparent',
        paddingTop: 8,
        paddingHorizontal: 16,
    },
    feedSwitchSheetTop: {
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 28,
        marginBottom: 10,
    },
    feedSwitchSheetHandle: {
        alignSelf: 'center',
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255,255,255,0.28)',
    },
    feedSwitchSheetClose: {
        position: 'absolute',
        right: 0,
        top: 0,
        width: 32,
        height: 28,
        alignItems: 'center',
        justifyContent: 'center',
    },
    feedSwitchSheetTitle: {
        textAlign: 'center',
        color: '#FFFFFF',
        fontSize: ox(18),
        fontWeight: '700',
        paddingHorizontal: ox(8),
    },
    feedSwitchSheetSub: {
        textAlign: 'center',
        color: 'rgba(255,255,255,0.72)',
        fontSize: ox(14),
        lineHeight: ox(20),
        marginTop: ox(6),
        marginBottom: ox(14),
        paddingHorizontal: ox(8),
    },
    feedSwitchSearchWrap: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: ox(8),
        paddingHorizontal: 12,
        paddingVertical: 11,
        borderRadius: 12,
        backgroundColor: '#2C2C2E',
    },
    feedSwitchListIcon: { marginRight: ox(6) },
    feedSwitchSearchInput: {
        flex: 1,
        color: UCL_TEXT_PRIMARY,
        fontSize: ox(16),
        marginLeft: ox(6),
        paddingVertical: 0,
        borderWidth: 0,
    },
    feedSwitchSearchHint: {
        marginBottom: ox(10),
        color: '#8E8E93',
        fontSize: ox(12),
        textAlign: 'center',
    },
    feedSwitchMeta: {
        color: UCL_TEXT_PLACEHOLDER,
        fontSize: ox(13),
        paddingHorizontal: ox(14),
        paddingVertical: ox(10),
    },
    feedSwitchSuggestionText: {
        color: UCL_TEXT_PRIMARY,
        fontSize: ox(15),
        fontWeight: '600',
    },
    feedSwitchMenuText: {
        flex: 1,
        fontSize: ox(18),
        color: UCL_TEXT_PRIMARY,
        fontWeight: '600',
    },
    feedSwitchMenuTextActive: {
        color: '#FFFFFF',
        fontWeight: '700',
    },
    feedSwitchMenuTextMuted: {
        color: 'rgba(255,255,255,0.75)',
        fontWeight: '600',
    },
    feedSwitchMenuCheck: {
        width: ox(22),
        height: ox(22),
        alignItems: 'center',
        justifyContent: 'center',
    },
    feedSwitchSheetScroll: {
        maxHeight: 360,
    },
    feedSwitchSheetScrollContent: {
        paddingBottom: ox(10),
        paddingTop: ox(4),
    },
    feedSwitchSuggestionsWrap: {
        marginBottom: ox(8),
        borderRadius: 12,
        backgroundColor: '#2C2C2E',
        overflow: 'hidden',
    },
    feedSwitchMenuItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(16),
        paddingHorizontal: ox(8),
        paddingVertical: ox(12),
        minHeight: ox(52),
        borderRadius: 12,
        backgroundColor: 'transparent',
    },
    feedSwitchMenuItemActive: {
        backgroundColor: '#2C2C2E',
    },
    errorContainer: {
        padding: ox(16),
        backgroundColor: '#FEE2E2',
    },
    errorText: {
        color: '#DC2626',
        fontSize: ox(14),
    },
    loadingContainer: {
        height: ox(56),
        alignItems: 'center',
        justifyContent: 'center',
    },
    loadingSpacer: {
        height: ox(20),
    },
    emptyContainer: {
        padding: ox(24),
        alignItems: 'stretch',
    },
    emptyDefaultWrap: {
        alignItems: 'center',
        width: '100%',
    },
    emptyCustomActions: {
        width: '100%',
        alignItems: 'stretch',
        gap: ox(12),
    },
    emptyNotifyBtnWrap: {
        width: '100%',
    },
    emptyLoadingText: {
        marginTop: ox(12),
        color: '#9CA3AF',
        fontSize: ox(15),
        textAlign: 'center',
    },
    emptyFeedTitle: {
        fontSize: ox(20),
        fontWeight: '700',
        color: '#FFFFFF',
        textAlign: 'center',
        marginBottom: ox(8),
    },
    emptyFeedSubtitle: {
        fontSize: ox(14),
        lineHeight: ox(20),
        color: '#9CA3AF',
        textAlign: 'center',
        marginBottom: ox(16),
    },
    emptyFeedSecondaryBtn: {
        borderRadius: ox(999),
        paddingHorizontal: ox(20),
        paddingVertical: ox(12),
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.35)',
    },
    emptyFeedSecondaryBtnText: {
        color: '#D1D5DB',
        fontSize: ox(14),
        fontWeight: '600',
    },
    emptyFeedNotifyBtn: {
        width: '100%',
        borderRadius: ox(999),
        paddingHorizontal: ox(18),
        paddingVertical: ox(12),
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(8),
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(233, 213, 255, 0.45)',
        backgroundColor: 'rgba(139, 92, 246, 0.28)',
    },
    emptyFeedNotifyBtnActive: {
        backgroundColor: 'rgba(22, 163, 74, 0.92)',
        borderColor: 'rgba(187, 247, 208, 0.55)',
    },
    emptyFeedNotifyBtnText: {
        color: '#F8FAFC',
        fontSize: ox(13),
        fontWeight: '700',
        textAlign: 'center',
        flexShrink: 1,
    },
    emptyFeedNotifyBtnTextActive: {
        color: '#FFFFFF',
        fontSize: ox(14),
        fontWeight: '700',
        textAlign: 'center',
    },
    emptyFeedNotifyHint: {
        marginTop: ox(12),
        fontSize: ox(11),
        lineHeight: ox(16),
        color: '#6B7280',
        textAlign: 'center',
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'flex-end',
    },
    boostPromptCard: {
        margin: ox(24),
        borderRadius: ox(14),
        padding: ox(16),
        gap: ox(10),
        ...glassPanel,
    },
    boostPromptTitle: {
        color: '#FFFFFF',
        fontSize: ox(18),
        fontWeight: '800',
    },
    boostPromptText: {
        color: '#D1D5DB',
        fontSize: ox(13),
        lineHeight: ox(18),
    },
    boostPromptActions: {
        flexDirection: 'row',
        gap: ox(8),
        marginTop: ox(4),
    },
    boostPromptSecondaryBtn: {
        flex: 1,
        borderRadius: ox(10),
        paddingVertical: ox(10),
        alignItems: 'center',
        ...glassSurface,
    },
    boostPromptSecondaryText: {
        color: '#E5E7EB',
        fontSize: ox(13),
        fontWeight: '700',
    },
    boostPromptPrimaryBtn: {
        flex: 1,
        borderRadius: ox(10),
        backgroundColor: '#d91b5c',
        paddingVertical: ox(10),
        alignItems: 'center',
    },
    boostPromptPrimaryText: {
        color: '#FFFFFF',
        fontSize: ox(13),
        fontWeight: '800',
    },
});

export default FeedScreen;
