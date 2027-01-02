import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';

function storyHandlesMatch(a?: string | null, b?: string | null): boolean {
    const left = String(a || '').replace(/^@/, '').trim().toLowerCase();
    const right = String(b || '').replace(/^@/, '').trim().toLowerCase();
    return left.length > 0 && left === right;
}
import {
    View,
    Text,
    StyleSheet,
    Image,
    TouchableOpacity,
    Dimensions,
    ActivityIndicator,
    Modal,
    Pressable,
} from 'react-native';
import Animated, {
    Easing,
    cancelAnimation,
    interpolate,
    runOnJS,
    useAnimatedReaction,
    useAnimatedStyle,
    useSharedValue,
    withSpring,
    withTiming,
} from 'react-native-reanimated';
import Icon from 'react-native-vector-icons/Ionicons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import LinearGradient from 'react-native-linear-gradient';
import GazetteerScreenShell from '../components/GazetteerScreenShell.native';
import StoriesPopIcon from '../components/StoriesPopIcon.native';
import StoryViewerMedia from '../components/stories/StoryViewerMedia.native';
import { profileShareHandleFromText } from '../utils/profileShareStory';
import { isPastedLinkStory } from '../utils/storyPastedLink';
import StorySharedPostViewer from '../components/stories/StorySharedPostViewer.native';
import { openPlaceSheet, placeTargetFromLabel } from '../utils/placeSheetSessionNative';
import StoryProfileCard from '../components/stories/StoryProfileCard.native';
import GazetteerMenuSheet from '../components/GazetteerMenuSheet.native';
import StoryDeliveryFx, {
    type StoryDeliveryFxState,
} from '../components/stories/StoryDeliveryFx.native';
import StorySwipeLayer from '../components/stories/StorySwipeLayer.native';
import StoryShareSheet from '../components/stories/StoryShareSheet.native';
import StoryInsightsSheet from '../components/stories/StoryInsightsSheet.native';
import StoryBottomBar from '../components/stories/StoryBottomBar.native';
import StoryViewerHeader from '../components/stories/StoryViewerHeader.native';
import StoryCaptionCard, {
    resolveStoryCaptionKicker,
    storyCaptionFooterHandle,
} from '../components/stories/StoryCaptionCard.native';
import { storyCaptionLookFromOverlay } from '../utils/storyCaptionStyleNative';
import { firstUnviewedStoryIndex } from '../utils/storyViewerNav';
import {
    gazetteerHeader,
    UCL_TEXT_ACTIVE,
    UEFA_PASSPORT_GRADIENT,
    UEFA_PASSPORT_GRADIENT_LOCATIONS,
} from '../theme/gazetteerAmbientNative';
import InAppLinkBrowserSheet from '../components/InAppLinkBrowserSheet.native';
import { useAuth } from '../context/Auth';
import { 
    clearActiveStoryProbes,
    deleteStory,
    fetchFollowedUsersStoryGroups,
    fetchStoryGroupByHandle,
    fetchUserStories, 
    markStoryAsViewedLocal,
    markStoryViewed, 
    incrementStoryViews,
    addStoryReaction,
    addStoryReply,
} from '../api/stories';
import {
    forgetPostSharedToStories,
} from '../utils/sharePostToStories';
import { emitStoriesRefresh } from '../utils/storiesRefreshNative';
import GazetteerAlertSheet from '../components/GazetteerAlertSheet.native';
import ReclipConfirmSheet from '../components/ReclipConfirmSheet.native';
import {
    STORIES24_LOADING_HOLD_MS,
    STORIES24_SPLASH_EXIT_MS,
    FOLLOWED_SHORTS_EMPTY_TITLE,
    FOLLOWED_SHORTS_EMPTY_BODY,
    FOLLOWED_SHORTS_EMPTY_CTA,
    clearStories24RailOpenHandle,
    normalizeStories24Handle,
    readStories24RailOpenHandle,
} from '../utils/stories24Rail';
import {
    pickStoryMediaUri,
    pickStoryPosterUri,
    storyHasRenderableMedia,
} from '../utils/storyMediaNative';
import { isGazetteerWorldGroup, withGazetteerWorldGroup } from '../utils/gazetteerWorldStories';
import {
    deliverStoryReactionToInbox,
    deliverStoryReplyToInbox,
} from '../utils/sendStoryInteractionToInbox';
import {
    getStoryOverlayText,
    shouldShowSharedStoryCredit,
    storyPostedAgo,
} from '../utils/storyViewerMeta';
import { getTextStoryStyle, storyPrefersTextCanvas } from '../utils/storyTextStyleNative';
import {
    getGlobalVideoMutedNative,
    setGlobalVideoMutedNative,
    subscribeGlobalVideoMuted,
} from '../utils/globalVideoMuteNative';
import { getFollowedUsers, getPostById, getState, getFollowState, setFollowState, getAccountTypeForHandle, toggleLike, reclipPost, unreclipPost, setReclipState } from '../api/posts';
import { getAvatarForHandle } from '../api/users';
import { followOrRequest } from '../utils/followOrRequest';
import { emitFollowStatusChanged, useFollowState } from '../hooks/useFollowState';
import { hasPendingFollowRequest } from '../api/privacy';
import { getCollectionsForPost } from '../api/collections';
import { blockUser } from '../api/messages';
import {
    blockFeedAuthorMobile,
    muteFeedAuthorMobile,
} from '../utils/feedContentPrefsMobile';
import { getStableUserId } from '../utils/userId';
import type { Post, Story, StoryGroup } from '../types';
import Avatar from '../components/Avatar';
import ImageFullscreenModal from '../components/ImageFullscreenModal.native';
import PostCommentsSheet from '../components/PostCommentsSheet';
import FeedShareModal from '../components/FeedShareModal';
import SavePostModal from '../components/SavePostModal.native';
import { postHasVideoMedia } from '../utils/postMedia';
import { setScenesLaunchPayload } from '../utils/scenesLaunchNative';
import { collectFeedImageUrls } from '../utils/feedImageFullscreen';
import { isTextOnlyPost } from '../utils/effectiveTextPostStyleNative';
import { ox } from '../constants/nativeOpticalScale';

const { width, height } = Dimensions.get('window');

function StoriesOpeningCover({ children }: { children: React.ReactNode }) {
    return (
        <View style={styles.openingRoot}>
            <LinearGradient
                colors={[...UEFA_PASSPORT_GRADIENT]}
                locations={[...UEFA_PASSPORT_GRADIENT_LOCATIONS]}
                start={{ x: 0.5, y: 0 }}
                end={{ x: 0.5, y: 1 }}
                style={StyleSheet.absoluteFill}
            />
            <SafeAreaView style={styles.loadingShell} edges={['top']}>
                {children}
            </SafeAreaView>
        </View>
    );
}
const STORY_DURATION = 15000; // 15 seconds
const STORY_SAFE_ZONE_TOP = 18;
const STORY_SAFE_ZONE_BOTTOM = 82;
/** Clean fade-out for MP4 close — no half-slide that looks like a stuck nudge. */
const STORY_DISMISS_MS = 280;
const STORY_DISMISS_EASE = Easing.out(Easing.cubic);

function storyTagPins(story: {
    taggedUsers?: string[];
    taggedUsersPositions?: Array<{ handle: string; x: number; y: number }>;
}): Array<{ handle: string; x: number; y: number }> {
    const positions = Array.isArray(story.taggedUsersPositions) ? story.taggedUsersPositions : [];
    const placed = positions
        .map((pin) => ({
            handle: String(pin?.handle || '').replace(/^@/, '').trim(),
            x: Number(pin?.x),
            y: Number(pin?.y),
        }))
        .filter((pin) => pin.handle)
        .map((pin) => ({
            handle: pin.handle,
            x: Number.isFinite(pin.x) ? pin.x : 50,
            y: Number.isFinite(pin.y) ? pin.y : 50,
        }));
    if (placed.length > 0) return placed;
    const handles = Array.isArray(story.taggedUsers) ? story.taggedUsers : [];
    return handles
        .map((handle, index) => ({
            handle: String(handle || '').replace(/^@/, '').trim(),
            x: 50,
            y: Math.min(82, 62 + index * 8),
        }))
        .filter((pin) => pin.handle);
}

/** True when the Short should use the live text canvas (not image + caption overlay). */
function isTextOnlyStorySlide(story?: Story | null): boolean {
    return storyPrefersTextCanvas(story ?? undefined);
}

/** Still frame shown while a Short glides in. A second video player blanks Android.
 *  Keep this lightweight — full StoryViewerMedia mounts here used to stay opaque under
 *  parent opacity:0 on Android and covered the idle current slide in solid black. */
function ShortGlideFace({ story }: { story?: Story }) {
    if (!story) {
        return <View style={styles.cubeAdjacentFace} pointerEvents="none" />;
    }
    if (isTextOnlyStorySlide(story)) {
        // Gradient only — never paint a second copy of the body text during glide
        // (that was the text-only overlap). The live Short swaps in on threshold.
        const { gradientColors } = getTextStoryStyle(story);
        const colors =
            gradientColors.length >= 2
                ? gradientColors
                : [gradientColors[0] || '#111111', gradientColors[0] || '#111111'];
        const base = colors[0] || '#111111';
        return (
            <View
                style={[styles.cubeAdjacentFace, { backgroundColor: base }]}
                pointerEvents="none"
            >
                <LinearGradient
                    colors={colors}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.cubeMediaFill}
                />
            </View>
        );
    }
    const uri =
        pickStoryPosterUri(story) ||
        story.videoPosterUrl ||
        (story.mediaType === 'image' ? story.mediaUrl : undefined) ||
        pickStoryMediaUri(story);
    return (
        <View style={styles.cubeAdjacentFace} pointerEvents="none">
            {uri ? (
                <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
            ) : (
                <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }]} />
            )}
        </View>
    );
}

export default function StoriesScreen({ route, navigation }: any) {
    const {
        openUserHandle,
        openStoryId: openStoryIdParam,
        storyId,
        fromStories24Rail,
        railHandles: railHandlesParam,
        forceRefreshAt,
        targetHandle,
        soloMode,
        sponsored: sponsoredParam,
        boostId: boostIdParam,
    } = route.params || {};
    const openStoryId = openStoryIdParam || storyId;
    const openedAsPromoted =
        sponsoredParam === true || Number(boostIdParam) > 0;
    const railHandles = Array.isArray(railHandlesParam) ? railHandlesParam : [];
    const railHandlesKey = railHandles.join('|');
    const insets = useSafeAreaInsets();
    const normalizedOpenUserHandle = React.useMemo(() => {
        if (!openUserHandle || typeof openUserHandle !== 'string') return '';
        try {
            return decodeURIComponent(openUserHandle);
        } catch {
            return openUserHandle;
        }
    }, [openUserHandle]);
    /**
     * Solo mode: only play this author's playlist, then close straight back.
     * Requested by the feed "View stories" action (`soloMode` / `targetHandle`).
     * Never treat a Shorts-rail open as solo — stale merged route params used to
     * keep `soloMode`/`targetHandle` and bounce straight back to the feed.
     */
    const soloModeRequested =
        fromStories24Rail !== true &&
        (soloMode === true ||
            (typeof targetHandle === 'string' && targetHandle.trim().length > 0));
    const soloHandleKey = String(targetHandle || normalizedOpenUserHandle || '')
        .replace(/^@/, '')
        .trim()
        .toLowerCase();
    const { user } = useAuth();
    const [storyGroups, setStoryGroups] = useState<StoryGroup[]>([]);
    const [currentGroupIndex, setCurrentGroupIndex] = useState(0);
    const [currentStoryIndex, setCurrentStoryIndex] = useState(0);
    const [loading, setLoading] = useState(true);
    const [viewingStories, setViewingStories] = useState(false);
    const [stories24OpenFromFeedRail, setStories24OpenFromFeedRail] = useState(fromStories24Rail === true);
    const [stories24HoldMinReady, setStories24HoldMinReady] = useState(false);
    const [stories24SplashExiting, setStories24SplashExiting] = useState(false);
    const [stories24SplashDone, setStories24SplashDone] = useState(false);
    /** True once a solo request has been resolved (played or fallen through) so the overlay can't hang. */
    const [soloResolved, setSoloResolved] = useState(false);
    const loadGenRef = useRef(0);
    const requestedHandleKey = soloHandleKey || normalizedOpenUserHandle.replace(/^@/, '').trim().toLowerCase();
    const openSessionKey = `${requestedHandleKey}|${String(forceRefreshAt || 0)}`;
    const [activeSessionKey, setActiveSessionKey] = useState('');
    const waitingForFreshViewer =
        !!requestedHandleKey &&
        !soloResolved &&
        (activeSessionKey !== openSessionKey ||
            loading ||
            (soloModeRequested && !viewingStories));
    const [progress, setProgress] = useState(0);
    const [paused, setPaused] = useState(false);
    const [isMuted, setIsMuted] = useState(true);
    const [showInlineReplyComposer, setShowInlineReplyComposer] = useState(false);
    const [isSendingReply, setIsSendingReply] = useState(false);
    const [showStoryShareModal, setShowStoryShareModal] = useState(false);
    const [storyLinkBrowserUrl, setStoryLinkBrowserUrl] = useState<string | null>(null);
    const [showInsightsSheet, setShowInsightsSheet] = useState(false);
    const [insightsStoryId, setInsightsStoryId] = useState<string | null>(null);
    const [deleteConfirmStoryId, setDeleteConfirmStoryId] = useState<string | null>(null);
    const [deletingStory, setDeletingStory] = useState(false);
    const [replyText, setReplyText] = useState('');
    const [insightsAvatarMap, setInsightsAvatarMap] = useState<Record<string, string | undefined>>({});
    const [isHoldingToPause, setIsHoldingToPause] = useState(false);
    const [originalPost, setOriginalPost] = useState<Post | null>(null);
    const [sharedPostFetchFailed, setSharedPostFetchFailed] = useState(false);
    const sharedPostCacheRef = useRef<Map<string, Post>>(new Map());
    const prefetchedPosterUrisRef = useRef<Set<string>>(new Set());
    const [showStoryProfileCard, setShowStoryProfileCard] = useState(false);
    const [isFollowingStoryUser, setIsFollowingStoryUser] = useState(false);
    const [storyFollowRequested, setStoryFollowRequested] = useState(false);
    const [isFollowLoading, setIsFollowLoading] = useState(false);
    const [showSharedPostModal, setShowSharedPostModal] = useState(false);
    /** Tear down story ExoPlayer before Scenes mounts the same URL (avoids lagged audio). */
    const [suspendStoryMedia, setSuspendStoryMedia] = useState(false);
    /** Text-only @tag pop-out — hide edge next/prev taps so the second pill stays tappable. */
    const [textTagTooltipOpen, setTextTagTooltipOpen] = useState(false);
    const [imageFullscreenPost, setImageFullscreenPost] = useState<Post | null>(null);
    const [reclipConfirmPost, setReclipConfirmPost] = useState<Post | null>(null);
    const [fullscreenCommentsPost, setFullscreenCommentsPost] = useState<Post | null>(null);
    const [fullscreenSharePost, setFullscreenSharePost] = useState<Post | null>(null);
    const [fullscreenSavePost, setFullscreenSavePost] = useState<Post | null>(null);
    const [fullscreenPostSaved, setFullscreenPostSaved] = useState(false);
    const [deliveryFx, setDeliveryFx] = useState<StoryDeliveryFxState | null>(null);
    const [localReactionByStoryId, setLocalReactionByStoryId] = useState<Record<string, string>>({});
    const avatarRef = useRef<View>(null);
    const lastLikeTapAtRef = useRef(0);
    const lastMuteToggleAtRef = useRef(0);
    const openedFullPostRef = useRef(false);
    const fullscreenHoldRef = useRef<Post | null>(null);
    const deliveryFxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const deliveryFxFlyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const showInlineReplyComposerRef = useRef(false);
    const isSendingReplyRef = useRef(false);
    const pausedRef = useRef(false);
    /** Story was already paused before opening the in-app link browser (do not auto-resume). */
    const storyLinkPauseLatchRef = useRef(false);
    const dismissingRef = useRef(false);
    const dismissProgress = useSharedValue(0);
    const screenHSv = useSharedValue(Dimensions.get('window').height);
    /** Finger-follow cube between users (Instagram-style). */
    const cubeX = useSharedValue(0);
    /** Hold the glide offset until the destination Short has committed, so the one you left cannot snap back. */
    const glideResetRef = useRef(false);
    /** Only mount adjacent Short faces while the finger is gliding — opacity:0 overlays
     *  with LinearGradient stay painted on Android and black out the idle current slide. */
    const [shortGlideSide, setShortGlideSide] = useState<'none' | 'next' | 'prev'>('none');
    useLayoutEffect(() => {
        // Always snap the current face to rest when the active Short changes.
        glideResetRef.current = false;
        cubeX.value = 0;
        setShortGlideSide('none');
    }, [currentStoryIndex, currentGroupIndex, cubeX]);
    const userSkippingRef = useRef(false);

    const dismissShellStyle = useAnimatedStyle(() => {
        const p = dismissProgress.value;
        return {
            flex: 1,
            opacity: interpolate(p, [0, 1], [1, 0]),
        };
    });
    const dismissBackdropStyle = useAnimatedStyle(() => ({
        opacity: interpolate(dismissProgress.value, [0, 1], [1, 0]),
    }));
    /** Current face. Same-user Shorts slide flat with the finger; another person still cubes. */
    const sameUserNext = currentStoryIndex < (storyGroups[currentGroupIndex]?.stories.length || 0) - 1;
    const sameUserPrev = currentStoryIndex > 0;
    useAnimatedReaction(
        () => {
            const x = cubeX.value;
            if (x < -2 && sameUserNext) return 1;
            if (x > 2 && sameUserPrev) return -1;
            return 0;
        },
        (side, prev) => {
            if (side === prev) return;
            runOnJS(setShortGlideSide)(side === 1 ? 'next' : side === -1 ? 'prev' : 'none');
        },
        [sameUserNext, sameUserPrev],
    );
    const cubeCurrentStyle = useAnimatedStyle(() => {
        const x = cubeX.value;
        const slidingShort = (x < 0 && sameUserNext) || (x > 0 && sameUserPrev);
        // Same-user Shorts: flat finger-follow only (explicitly reset rotateY / backfaceVisibility
        // so Android Reanimated clears any prior 3D cube matrix).
        if (slidingShort) {
            return {
                flex: 1,
                alignSelf: 'stretch' as const,
                width: '100%' as const,
                height: '100%' as const,
                overflow: 'hidden' as const,
                backfaceVisibility: 'visible' as const,
                transform: [{ translateX: x }, { rotateY: '0deg' }],
            };
        }
        // Idle: explicit identity transform & visibility so Android clears stale 3D rotation.
        if (Math.abs(x) < 0.5) {
            return {
                flex: 1,
                alignSelf: 'stretch' as const,
                width: '100%' as const,
                height: '100%' as const,
                overflow: 'hidden' as const,
                backfaceVisibility: 'visible' as const,
                transform: [{ translateX: 0 }, { rotateY: '0deg' }],
            };
        }
        // Cross-user cube only (swiping toward another person).
        const p = x / Math.max(1, width);
        return {
            flex: 1,
            alignSelf: 'stretch' as const,
            width: '100%' as const,
            height: '100%' as const,
            overflow: 'hidden' as const,
            backfaceVisibility: 'hidden' as const,
            transform: [
                { perspective: width * 2.4 },
                { translateX: x * 0.5 },
                { rotateY: `${-p * 90}deg` },
                { translateX: -x * 0.15 },
            ],
        };
    });
    const nextShortSlideStyle = useAnimatedStyle(() => ({
        ...StyleSheet.absoluteFillObject,
        overflow: 'hidden' as const,
        transform: [{ translateX: width + cubeX.value }],
    }));
    const prevShortSlideStyle = useAnimatedStyle(() => ({
        ...StyleSheet.absoluteFillObject,
        overflow: 'hidden' as const,
        transform: [{ translateX: -width + cubeX.value }],
    }));
    /** Next user face (enters from the right on swipe-left). */
    const cubeNextStyle = useAnimatedStyle(() => {
        const p = cubeX.value / Math.max(1, width);
        return {
            ...StyleSheet.absoluteFill,
            opacity: !sameUserNext && cubeX.value < 0 ? Math.min(1, Math.abs(p) * 1.4) : 0,
            backfaceVisibility: 'hidden' as const,
            transform: [
                { perspective: width * 2.4 },
                { translateX: width + cubeX.value * 0.5 },
                { rotateY: `${90 + p * 90}deg` },
                { translateX: cubeX.value * 0.15 },
            ],
        };
    });
    /** Previous user face (enters from the left on swipe-right). */
    const cubePrevStyle = useAnimatedStyle(() => {
        const p = cubeX.value / Math.max(1, width);
        return {
            ...StyleSheet.absoluteFill,
            opacity: !sameUserPrev && cubeX.value > 0 ? Math.min(1, Math.abs(p) * 1.4) : 0,
            backfaceVisibility: 'hidden' as const,
            transform: [
                { perspective: width * 2.4 },
                { translateX: -width + cubeX.value * 0.5 },
                { rotateY: `${-90 + p * 90}deg` },
                { translateX: cubeX.value * 0.15 },
            ],
        };
    });
    const progressRef = useRef(0);
    /** Set while a hold-to-pause is active so the release doesn't also count as a tap. */
    const holdActiveRef = useRef(false);
    /** After a horizontal swipe, ignore the finger-up as an edge tap. */
    const swipeSuppressUntilRef = useRef(0);
    const holdClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const timerRef = useRef<NodeJS.Timeout | null>(null);
    const currentStoryIndexRef = useRef(0);
    const currentGroupIndexRef = useRef(0);
    const storyGroupsRef = useRef(storyGroups);
    currentStoryIndexRef.current = currentStoryIndex;
    currentGroupIndexRef.current = currentGroupIndex;
    storyGroupsRef.current = storyGroups;
    const formatRelativeTime = (timestamp?: number) => {
        if (!timestamp || Number.isNaN(timestamp)) return 'just now';
        const diffMs = Date.now() - timestamp;
        const diffMin = Math.max(1, Math.floor(diffMs / 60000));
        if (diffMin < 60) return `${diffMin}m ago`;
        const diffHr = Math.floor(diffMin / 60);
        if (diffHr < 24) return `${diffHr}h ago`;
        const diffDay = Math.floor(diffHr / 24);
        return `${diffDay}d ago`;
    };

    useEffect(() => {
        const currentGroup = storyGroups[currentGroupIndex];
        const currentStory = currentGroup?.stories[currentStoryIndex];
        if (!currentStory) return;

        const handles = new Set<string>();
        (currentStory.viewerHandles || []).forEach((h) => {
            if (h) handles.add(h);
        });
        (currentStory.replies || []).forEach((r) => {
            if (r?.userHandle) handles.add(r.userHandle);
        });

        if (handles.size === 0) return;
        const updates: Record<string, string | undefined> = {};
        handles.forEach((handle) => {
            updates[handle] = getAvatarForHandle(handle);
        });
        setInsightsAvatarMap((prev) => ({ ...prev, ...updates }));
    }, [storyGroups, currentGroupIndex, currentStoryIndex]);

    useEffect(() => {
        let mounted = true;
        void getGlobalVideoMutedNative().then((muted) => {
            if (mounted) setIsMuted(muted);
        });
        return subscribeGlobalVideoMuted((muted) => setIsMuted(muted));
    }, []);

    const currentGroup = storyGroups[currentGroupIndex];
    const currentStory = currentGroup?.stories[currentStoryIndex];
    const isViewingOwnStory = Boolean(
        user?.id &&
            currentGroup &&
            (String(currentGroup.userId || currentStory?.userId || '') === String(user.id) ||
                storyHandlesMatch(currentGroup.userHandle, user.handle)),
    );
    const payloadFollowing =
        !isViewingOwnStory &&
        (currentGroup?.isFollowing === true ||
            currentGroup?.stories?.some((story) => story.isFollowing === true) === true);
    const localFollows = user?.id ? getState(user.id).follows || {} : {};
    const localFollowing = getFollowState(localFollows, currentGroup?.userHandle);
    const pendingFollowRequest = Boolean(
        !isViewingOwnStory &&
            user?.handle &&
            currentGroup?.userHandle &&
            !localFollowing &&
            hasPendingFollowRequest(user.handle, currentGroup.userHandle),
    );
    const liveFollow = useFollowState({
        userId: currentGroup?.userId,
        handle: currentGroup?.userHandle,
        isFollowing: isViewingOwnStory ? false : payloadFollowing || localFollowing,
        hasPendingRequest: pendingFollowRequest,
    });

    const activeOriginalPost =
        currentStory?.sharedFromPost
            ? originalPost && originalPost.id === currentStory.sharedFromPost
                ? originalPost
                : sharedPostCacheRef.current.get(currentStory.sharedFromPost) ?? null
            : null;

    useEffect(() => {
        const sharedPostId = currentStory?.sharedFromPost;
        if (!viewingStories || !sharedPostId || !user?.id) {
            setOriginalPost(null);
            setSharedPostFetchFailed(false);
            return;
        }
        const cached = sharedPostCacheRef.current.get(sharedPostId) ?? null;
        if (cached) {
            setOriginalPost(cached);
        }
        setSharedPostFetchFailed(false);
        let cancelled = false;
        const timeoutId = cached
            ? null
            : setTimeout(() => {
                  if (!cancelled) {
                      setOriginalPost(null);
                      setSharedPostFetchFailed(true);
                  }
              }, 8000);
        void getPostById(sharedPostId, user.id)
            .then((post) => {
                if (cancelled) return;
                if (timeoutId) clearTimeout(timeoutId);
                if (post) {
                    const cache = sharedPostCacheRef.current;
                    if (cache.size >= 50 && !cache.has(sharedPostId)) {
                        const oldestKey = cache.keys().next().value;
                        if (oldestKey) cache.delete(oldestKey);
                    }
                    cache.set(sharedPostId, post);
                    setOriginalPost(post);
                } else if (!cached) {
                    setOriginalPost(null);
                    setSharedPostFetchFailed(true);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    if (timeoutId) clearTimeout(timeoutId);
                    if (!cached) {
                        setOriginalPost(null);
                        setSharedPostFetchFailed(true);
                    }
                }
            });
        return () => {
            cancelled = true;
            if (timeoutId) clearTimeout(timeoutId);
        };
    }, [viewingStories, currentStory?.sharedFromPost, currentStory?.id, user?.id]);

    useEffect(() => {
        if (!viewingStories) return;
        const stories = storyGroups[currentGroupIndex]?.stories;
        if (!stories || stories.length <= 1) return;
        const adjacent = [stories[currentStoryIndex - 1], stories[currentStoryIndex + 1]];
        for (const s of adjacent) {
            if (!s || isTextOnlyStorySlide(s)) continue;
            const uri =
                pickStoryPosterUri(s) ||
                s.videoPosterUrl ||
                (s.mediaType === 'image' ? s.mediaUrl : undefined);
            if (!uri || !/^https?:\/\//i.test(uri)) continue;
            if (prefetchedPosterUrisRef.current.has(uri)) continue;
            prefetchedPosterUrisRef.current.add(uri);
            Image.prefetch(uri).catch(() => {
                prefetchedPosterUrisRef.current.delete(uri);
            });
        }
    }, [viewingStories, storyGroups, currentGroupIndex, currentStoryIndex]);

    useEffect(() => {
        if (!viewingStories || !currentGroup?.userHandle || !user?.id || isViewingOwnStory) {
            setIsFollowingStoryUser(false);
            setStoryFollowRequested(false);
            return;
        }
        if (payloadFollowing && !localFollowing) {
            setFollowState(user.id, currentGroup.userHandle, true);
        }
        setIsFollowingStoryUser(liveFollow.isFollowing);
        setStoryFollowRequested(liveFollow.hasPendingRequest);
    }, [
        viewingStories,
        currentGroup?.userHandle,
        user?.id,
        isViewingOwnStory,
        localFollowing,
        payloadFollowing,
        liveFollow.isFollowing,
        liveFollow.hasPendingRequest,
    ]);

    useEffect(() => {
        pausedRef.current = paused;
    }, [paused]);

    const storyPauseLocked = Boolean(
        showInsightsSheet ||
            showStoryShareModal ||
            showSharedPostModal ||
            imageFullscreenPost ||
            fullscreenCommentsPost ||
            fullscreenSharePost ||
            fullscreenSavePost ||
            showStoryProfileCard ||
            deliveryFx ||
            showInlineReplyComposer ||
            isSendingReply ||
            isHoldingToPause ||
            // Delete confirm / in-flight delete — must unlock after so remaining Shorts resume.
            deleteConfirmStoryId != null ||
            deletingStory,
    );

    useEffect(() => {
        if (!viewingStories) return;
        setPaused(storyPauseLocked);
    }, [viewingStories, storyPauseLocked]);

    useEffect(() => {
        showInlineReplyComposerRef.current = showInlineReplyComposer;
    }, [showInlineReplyComposer]);

    useEffect(() => {
        isSendingReplyRef.current = isSendingReply;
    }, [isSendingReply]);

    const clearDeliveryFx = useCallback(() => {
        if (deliveryFxTimerRef.current) {
            clearTimeout(deliveryFxTimerRef.current);
            deliveryFxTimerRef.current = null;
        }
        if (deliveryFxFlyTimerRef.current) {
            clearTimeout(deliveryFxFlyTimerRef.current);
            deliveryFxFlyTimerRef.current = null;
        }
        setDeliveryFx(null);
    }, []);

    const handleDeliveryFxComplete = useCallback(() => {
        clearDeliveryFx();
    }, [clearDeliveryFx]);

    useEffect(() => {
        return () => {
            if (deliveryFxTimerRef.current) clearTimeout(deliveryFxTimerRef.current);
            if (deliveryFxFlyTimerRef.current) clearTimeout(deliveryFxFlyTimerRef.current);
        };
    }, []);

    useEffect(() => {
        let cancelled = false;
        if (soloModeRequested) {
            // Feed "View stories" opens a plain push — never the rail-return flow.
            setStories24OpenFromFeedRail(false);
            return;
        }
        if (fromStories24Rail === true) {
            setStories24OpenFromFeedRail(true);
            return;
        }
        if (!normalizedOpenUserHandle) {
            setStories24OpenFromFeedRail(false);
            return;
        }
        void readStories24RailOpenHandle().then((stored) => {
            if (cancelled) return;
            const match =
                !!stored &&
                stored.trim().toLowerCase() === normalizedOpenUserHandle.trim().toLowerCase();
            setStories24OpenFromFeedRail(match);
        });
        return () => {
            cancelled = true;
        };
    }, [forceRefreshAt, fromStories24Rail, normalizedOpenUserHandle, soloModeRequested]);

    useEffect(() => {
        if (!stories24OpenFromFeedRail || !normalizedOpenUserHandle) {
            setStories24HoldMinReady(false);
            setStories24SplashExiting(false);
            setStories24SplashDone(false);
            return;
        }
        setStories24HoldMinReady(false);
        setStories24SplashExiting(false);
        setStories24SplashDone(false);
        const t = setTimeout(() => setStories24HoldMinReady(true), STORIES24_LOADING_HOLD_MS);
        return () => clearTimeout(t);
    }, [forceRefreshAt, stories24OpenFromFeedRail, normalizedOpenUserHandle]);

    const stories24ContentReady = !loading && viewingStories;
    // Wait for the vibe hold + content, then play-to-pop out.
    const stories24SplashCanExit =
        stories24OpenFromFeedRail &&
        !!normalizedOpenUserHandle &&
        stories24ContentReady &&
        stories24HoldMinReady;

    useEffect(() => {
        // Do not depend on stories24SplashExiting — flipping it true used to re-run
        // this effect, clear the dismiss timeout, and leave the splash stuck forever.
        if (!stories24SplashCanExit || stories24SplashDone) return;
        setStories24SplashExiting(true);
        const t = setTimeout(() => {
            setStories24SplashDone(true);
            setStories24SplashExiting(false);
        }, STORIES24_SPLASH_EXIT_MS);
        return () => clearTimeout(t);
    }, [stories24SplashCanExit, stories24SplashDone]);

    const showStories24HoldScreen =
        stories24OpenFromFeedRail &&
        !!normalizedOpenUserHandle &&
        !stories24SplashDone;

    useEffect(() => {
        setLoading(true);
        setViewingStories(false);
        setStoryGroups([]);
        setCurrentGroupIndex(0);
        setCurrentStoryIndex(0);
        setOriginalPost(null);
        setSoloResolved(false);
        setProgress(0);
        progressRef.current = 0;
        if (requestedHandleKey) clearActiveStoryProbes();
        void loadStories();
        // loadStories reads the latest handle / rail / session from this render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.id, normalizedOpenUserHandle, railHandlesKey, forceRefreshAt, soloHandleKey, openSessionKey]);

    useEffect(() => {
        if (loading || viewingStories) return;
        if (soloModeRequested) {
            // Solo "View stories" must resolve to exactly the tapped author. If that
            // author has no playable stories (expired/removed) or the load failed, stop
            // waiting instead of stranding the user on the "Opening story…" overlay, and
            // never fall back to someone else's / the world group.
            const soloTarget = storyGroups.find(
                (g) =>
                    (g.userHandle || '').replace(/^@/, '').trim().toLowerCase() === soloHandleKey,
            );
            if (soloTarget && soloTarget.stories && soloTarget.stories.length > 0) {
                void startViewingStories(soloTarget, openStoryId);
            } else if (user?.id) {
                setSoloResolved(true);
                // Give a beat so a transient empty load can settle; avoid an instant pop
                // that feels like the Shorts viewer "snapped" shut.
                setTimeout(() => {
                    if (dismissingRef.current) return;
                    finalizeCloseNavigation();
                }, 350);
            }
            return;
        }
        if (normalizedOpenUserHandle && storyGroups.length > 0) {
            const lookup = normalizedOpenUserHandle.replace(/^@/, '').trim().toLowerCase();
            const targetGroup = storyGroups.find(
                (g) => (g.userHandle || '').replace(/^@/, '').trim().toLowerCase() === lookup,
            );
            if (targetGroup && targetGroup.stories && targetGroup.stories.length > 0) {
                void startViewingStories(targetGroup, openStoryId);
                return;
            }
            // Rail open: missing/expired author — play the next followed handle instead of
            // bouncing home or falling into Gazetteer@world highlights.
            if (stories24OpenFromFeedRail) {
                const nextPlayable = storyGroups.find(
                    (g) =>
                        !isGazetteerWorldGroup(g) &&
                        (g.userHandle || '').replace(/^@/, '').trim().toLowerCase() !== lookup &&
                        (g.stories || []).some(storyHasRenderableMedia),
                );
                if (nextPlayable) {
                    void startViewingStories(nextPlayable);
                }
            }
        }
        // finalizeCloseNavigation is declared below; it's a stable useCallback.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        normalizedOpenUserHandle,
        openStoryId,
        storyGroups,
        soloModeRequested,
        soloHandleKey,
        loading,
        viewingStories,
        stories24OpenFromFeedRail,
        user?.id,
    ]);

    const loadStories = async () => {
        const gen = ++loadGenRef.current;
        if (!user?.id) {
            if (gen === loadGenRef.current) {
                setActiveSessionKey(openSessionKey);
                setLoading(false);
            }
            return;
        }
        setLoading(true);
        try {
            const requestedHandles = Array.from(
                new Set(
                    [...railHandles, ...(normalizedOpenUserHandle ? [normalizedOpenUserHandle] : [])]
                        .map((h) => (h || '').trim())
                        .filter(Boolean),
                ),
            );

            const followedUserHandles = await getFollowedUsers(user.id);

            const [mainGroups, requestedGroupsResults] = await Promise.all([
                fetchFollowedUsersStoryGroups(user.id, followedUserHandles),
                requestedHandles.length > 0
                    ? Promise.all(requestedHandles.map((handle) => fetchStoryGroupByHandle(handle)))
                    : Promise.resolve([] as (StoryGroup | null)[]),
            ]);

            let groups = mainGroups;
            for (const storyGroup of requestedGroupsResults) {
                if (!storyGroup) continue;
                const existingGroupIndex = groups.findIndex((g) => g.userHandle === storyGroup.userHandle);
                if (existingGroupIndex === -1) {
                    groups.push(storyGroup);
                } else {
                    groups[existingGroupIndex] = storyGroup;
                }
            }

            if (requestedHandles.length > 0) {
                const orderMap = new Map<string, number>(
                    requestedHandles.map((h, idx) => [h.toLowerCase(), idx]),
                );
                groups = [...groups].sort((a, b) => {
                    const aRank = orderMap.get((a.userHandle || '').toLowerCase());
                    const bRank = orderMap.get((b.userHandle || '').toLowerCase());
                    if (aRank === undefined && bRank === undefined) return 0;
                    if (aRank === undefined) return 1;
                    if (bRank === undefined) return -1;
                    return aRank - bRank;
                });
            }

            // Match web StoriesPage: mock handles (e.g. Ava@galway) resolve via getAvatarForHandle
            const groupsWithAvatars = await Promise.all(
                groups.map(async (group) => {
                    if (group.userId === user.id && user.avatarUrl) {
                        return { ...group, avatarUrl: user.avatarUrl };
                    }
                    let avatarUrl = group.avatarUrl || getAvatarForHandle(group.userHandle);
                    if (!avatarUrl) {
                        try {
                            const { fetchUserProfile } = await import('../api/client');
                            const profile = await fetchUserProfile(group.userHandle, user.id);
                            if (profile && (profile.avatar_url || profile.avatarUrl)) {
                                avatarUrl = profile.avatar_url || profile.avatarUrl;
                            }
                        } catch {
                            /* keep undefined — Avatar shows initials */
                        }
                    }
                    return { ...group, avatarUrl };
                }),
            );

            // Solo mode (feed "View stories"): keep ONLY the tapped author's playlist
            // so finishing it can't roll into other people's / the world group.
            if (gen !== loadGenRef.current) return;

            if (soloModeRequested && soloHandleKey) {
                const soloGroups = groupsWithAvatars.filter(
                    (group) =>
                        (group.userHandle || '').replace(/^@/, '').trim().toLowerCase() ===
                        soloHandleKey,
                );
                if (soloGroups.length > 0) {
                    setStoryGroups(soloGroups);
                    setActiveSessionKey(openSessionKey);
                    return;
                }
            }

            setStoryGroups(withGazetteerWorldGroup(groupsWithAvatars));
            setActiveSessionKey(openSessionKey);
        } catch (error) {
            console.error('Error loading stories:', error);
        } finally {
            if (gen === loadGenRef.current) setLoading(false);
        }
    };

    const startViewingStories = async (group: StoryGroup, preferredStoryId?: string) => {
        if (!group || !user?.id || !group.stories || group.stories.length === 0) return;
        const authorHandle = group.userHandle;
        const ids = (group.stories || []).map((s) => s.id).filter(Boolean);
        if (ids.length === 0) {
            markStoryAsViewedLocal('', authorHandle);
        } else {
            ids.forEach((id) => markStoryAsViewedLocal(id, authorHandle));
        }

        if (isGazetteerWorldGroup(group)) {
            const groupIndex = storyGroups.findIndex((g) => isGazetteerWorldGroup(g));
            if (groupIndex === -1) return;
            const initialStoryIndex = preferredStoryId
                ? Math.max(0, (group.stories || []).findIndex((s) => s.id === preferredStoryId))
                : 0;
            setCurrentGroupIndex(groupIndex);
            setCurrentStoryIndex(initialStoryIndex);
            setViewingStories(true);
            setProgress(0);
            setPaused(false);
            progressRef.current = 0;
            startProgress();
            return;
        }

        const followedUserHandles = await getFollowedUsers(user.id);
        const fetchedStories = await fetchUserStories(
            user.id,
            group.userId,
            followedUserHandles || [],
            group.userHandle,
        );
        // Prefer the handle-scoped playlist when it has real media. `/stories/paged` can
        // return the same ids with empty/unusable URIs (device file:// posters, missing
        // media_url), which previously replaced a playable group with a black viewer.
        const fetchedRenderable = (fetchedStories || []).filter(storyHasRenderableMedia);
        const groupRenderable = (group.stories || []).filter(storyHasRenderableMedia);
        const stories =
            fetchedRenderable.length > 0
                ? fetchedStories
                : groupRenderable.length > 0
                  ? group.stories
                  : fetchedStories && fetchedStories.length > 0
                    ? fetchedStories
                    : group.stories || [];
        if (!stories || stories.length === 0) return;

        const handleKey = (group.userHandle || '').replace(/^@/, '').trim().toLowerCase();
        let groupIndex = storyGroups.findIndex((g) => g.userId && g.userId === group.userId);
        if (groupIndex === -1 && handleKey) {
            groupIndex = storyGroups.findIndex(
                (g) => (g.userHandle || '').replace(/^@/, '').trim().toLowerCase() === handleKey,
            );
        }
        if (groupIndex === -1) return;

        setStoryGroups(prev => {
            const updated = [...prev];
            updated[groupIndex] = { ...group, stories, avatarUrl: group.avatarUrl };
            return updated;
        });

        const initialStoryIndex = preferredStoryId
            ? Math.max(0, stories.findIndex((s) => s.id === preferredStoryId))
            : 0;
        setCurrentGroupIndex(groupIndex);
        setCurrentStoryIndex(initialStoryIndex);
        setViewingStories(true);
        setProgress(0);
        setPaused(false);
        progressRef.current = 0;
        startProgress();
    };

    const startProgress = () => {
        if (timerRef.current) {
            clearInterval(timerRef.current);
        }

        timerRef.current = setInterval(() => {
            if (pausedRef.current) return;

            progressRef.current += 50;
            const newProgress = Math.min((progressRef.current / STORY_DURATION) * 100, 100);
            setProgress(newProgress);

            if (newProgress >= 100) {
                nextStory();
            }
        }, 50);
    };

    const nextStory = () => {
        if (timerRef.current) {
            clearInterval(timerRef.current);
        }

        const groups = storyGroupsRef.current;
        const groupIndex = currentGroupIndexRef.current;
        const storyIndex = currentStoryIndexRef.current;
        const currentGroup = groups[groupIndex];
        if (!currentGroup) return;

        if (storyIndex < currentGroup.stories.length - 1) {
            const nextIndex = storyIndex + 1;
            currentStoryIndexRef.current = nextIndex;
            setCurrentStoryIndex(nextIndex);
            setProgress(0);
            progressRef.current = 0;
            startProgress();
        } else if (groupIndex < groups.length - 1) {
            const nextGroup = groupIndex + 1;
            currentGroupIndexRef.current = nextGroup;
            currentStoryIndexRef.current = 0;
            setCurrentGroupIndex(nextGroup);
            setCurrentStoryIndex(0);
            setProgress(0);
            progressRef.current = 0;
            startProgress();
        } else {
            closeStories();
        }
    };

    const confirmDeleteCurrentStory = useCallback(async () => {
        const storyId = deleteConfirmStoryId;
        if (!storyId || deletingStory) return;
        setDeletingStory(true);
        try {
            const result = await deleteStory(storyId);
            if (result.sharedFromPostId && user?.id) {
                forgetPostSharedToStories(String(user.id), result.sharedFromPostId);
            }
            const groups = storyGroupsRef.current;
            const groupIndex = currentGroupIndexRef.current;
            const storyIndex = currentStoryIndexRef.current;
            const group = groups[groupIndex];
            const remaining = (group?.stories || []).filter((s) => s.id !== storyId);
            if (!group || remaining.length === 0) {
                const nextGroups = groups.filter((_, idx) => idx !== groupIndex);
                setStoryGroups(nextGroups);
                storyGroupsRef.current = nextGroups;
                setDeleteConfirmStoryId(null);
                setShowInsightsSheet(false);
                emitStoriesRefresh();
                if (nextGroups.length === 0) {
                    closeStories();
                } else {
                    const nextGroupIdx = Math.min(groupIndex, nextGroups.length - 1);
                    currentGroupIndexRef.current = nextGroupIdx;
                    currentStoryIndexRef.current = 0;
                    setCurrentGroupIndex(nextGroupIdx);
                    setCurrentStoryIndex(0);
                    setProgress(0);
                    progressRef.current = 0;
                    // Resume before startProgress — delete UI had forced pause.
                    setPaused(false);
                    startProgress();
                }
                return;
            }
            const nextGroups = groups.map((g, idx) =>
                idx === groupIndex ? { ...g, stories: remaining } : g,
            );
            setStoryGroups(nextGroups);
            storyGroupsRef.current = nextGroups;
            const nextStoryIdx = Math.min(storyIndex, remaining.length - 1);
            currentStoryIndexRef.current = nextStoryIdx;
            setCurrentStoryIndex(nextStoryIdx);
            setProgress(0);
            progressRef.current = 0;
            setDeleteConfirmStoryId(null);
            setShowInsightsSheet(false);
            emitStoriesRefresh();
            // Opening delete set paused=true; without this, remaining Shorts stay frozen
            // until the viewer is closed and reopened.
            setPaused(false);
            startProgress();
        } catch (err) {
            gazetteerAlert(
                'Could not delete',
                err instanceof Error ? err.message : 'Failed to remove this Short.',
            );
            setPaused(false);
        } finally {
            setDeletingStory(false);
        }
    }, [deleteConfirmStoryId, deletingStory, user?.id]);

    /** After reporting a Short: drop just that item and keep watching. */
    const hideReportedStoryLocally = useCallback((storyId: string) => {
        const groups = storyGroupsRef.current;
        const groupIndex = currentGroupIndexRef.current;
        const storyIndex = currentStoryIndexRef.current;
        const group = groups[groupIndex];
        const remaining = (group?.stories || []).filter((s) => s.id !== storyId);
        if (!group || remaining.length === 0) {
            const nextGroups = groups.filter((_, idx) => idx !== groupIndex);
            setStoryGroups(nextGroups);
            storyGroupsRef.current = nextGroups;
            emitStoriesRefresh();
            if (nextGroups.length === 0) {
                closeStories();
                return;
            }
            const nextGroupIdx = Math.min(groupIndex, nextGroups.length - 1);
            currentGroupIndexRef.current = nextGroupIdx;
            currentStoryIndexRef.current = 0;
            setCurrentGroupIndex(nextGroupIdx);
            setCurrentStoryIndex(0);
            setProgress(0);
            progressRef.current = 0;
            setPaused(false);
            startProgress();
            return;
        }
        const nextGroups = groups.map((g, idx) =>
            idx === groupIndex ? { ...g, stories: remaining } : g,
        );
        setStoryGroups(nextGroups);
        storyGroupsRef.current = nextGroups;
        const nextStoryIdx = Math.min(storyIndex, remaining.length - 1);
        currentStoryIndexRef.current = nextStoryIdx;
        setCurrentStoryIndex(nextStoryIdx);
        setProgress(0);
        progressRef.current = 0;
        emitStoriesRefresh();
        setPaused(false);
        startProgress();
    }, []);

    /** Mute / block: leave that author's Shorts for this session. */
    const hideReportedAuthorLocally = useCallback((handle: string) => {
        const key = normalizeStories24Handle(handle);
        if (!key) return;
        const groups = storyGroupsRef.current;
        const groupIndex = currentGroupIndexRef.current;
        const nextGroups = groups.filter(
            (g) => normalizeStories24Handle(g.userHandle) !== key,
        );
        setStoryGroups(nextGroups);
        storyGroupsRef.current = nextGroups;
        emitStoriesRefresh();
        if (nextGroups.length === 0) {
            closeStories();
            return;
        }
        const nextGroupIdx = Math.min(groupIndex, nextGroups.length - 1);
        currentGroupIndexRef.current = nextGroupIdx;
        currentStoryIndexRef.current = 0;
        setCurrentGroupIndex(nextGroupIdx);
        setCurrentStoryIndex(0);
        setProgress(0);
        progressRef.current = 0;
        startProgress();
    }, []);

    const openReportCurrentShort = useCallback(() => {
        const story = currentStory;
        const authorHandle = currentGroup?.userHandle;
        if (!story?.id || !authorHandle || isViewingOwnStory) return;
        setPaused(true);
        void import('../utils/reportPostSession').then(({ openReportStory }) => {
            const viewerUserId = getStableUserId(user);
            openReportStory({
                postId: story.id,
                authorHandle,
                onHide: () => {
                    hideReportedStoryLocally(story.id);
                },
                onMute: () => {
                    if (viewerUserId && viewerUserId !== 'anon') {
                        void muteFeedAuthorMobile(viewerUserId, authorHandle);
                    }
                    hideReportedAuthorLocally(authorHandle);
                },
                onBlock: async () => {
                    if (user?.handle) {
                        await blockUser(user.handle, authorHandle);
                    }
                    if (viewerUserId && viewerUserId !== 'anon') {
                        await blockFeedAuthorMobile(viewerUserId, authorHandle);
                    }
                    hideReportedAuthorLocally(authorHandle);
                },
                onDismiss: () => {
                    setPaused(false);
                },
            });
        });
    }, [
        currentStory,
        currentGroup?.userHandle,
        isViewingOwnStory,
        user,
        hideReportedStoryLocally,
        hideReportedAuthorLocally,
    ]);

    const previousStory = () => {
        if (timerRef.current) {
            clearInterval(timerRef.current);
        }

        const groups = storyGroupsRef.current;
        const groupIndex = currentGroupIndexRef.current;
        const storyIndex = currentStoryIndexRef.current;

        if (storyIndex > 0) {
            const prevIndex = storyIndex - 1;
            currentStoryIndexRef.current = prevIndex;
            setCurrentStoryIndex(prevIndex);
            setProgress(0);
            progressRef.current = 0;
            startProgress();
        } else if (groupIndex > 0) {
            const prevGroupIndex = groupIndex - 1;
            const prevGroup = groups[prevGroupIndex];
            const prevIndex = prevGroup?.stories.length - 1 || 0;
            currentGroupIndexRef.current = prevGroupIndex;
            currentStoryIndexRef.current = prevIndex;
            setCurrentGroupIndex(prevGroupIndex);
            setCurrentStoryIndex(prevIndex);
            setProgress(0);
            progressRef.current = 0;
            startProgress();
        }
    };

    /** Jump straight to another author's playlist (horizontal swipe). */
    const commitUserSkip = useCallback((direction: 'next' | 'prev') => {
        const groups = storyGroupsRef.current;
        const groupIndex = currentGroupIndexRef.current;
        if (direction === 'next') {
            if (groupIndex >= groups.length - 1) return;
            const nextGroupIndex = groupIndex + 1;
            const nextGroup = groups[nextGroupIndex];
            const nextIndex = firstUnviewedStoryIndex(nextGroup?.stories);
            currentGroupIndexRef.current = nextGroupIndex;
            currentStoryIndexRef.current = nextIndex;
            setCurrentGroupIndex(nextGroupIndex);
            setCurrentStoryIndex(nextIndex);
        } else {
            if (groupIndex <= 0) return;
            const prevGroupIndex = groupIndex - 1;
            const prevGroup = groups[prevGroupIndex];
            const prevIndex = firstUnviewedStoryIndex(prevGroup?.stories);
            currentGroupIndexRef.current = prevGroupIndex;
            currentStoryIndexRef.current = prevIndex;
            setCurrentGroupIndex(prevGroupIndex);
            setCurrentStoryIndex(prevIndex);
        }
        setProgress(0);
        progressRef.current = 0;
    }, []);

    const skipToAdjacentUser = useCallback(
        (direction: 'next' | 'prev') => {
            if (userSkippingRef.current || dismissingRef.current) return;
            const groups = storyGroupsRef.current;
            const groupIndex = currentGroupIndexRef.current;
            if (direction === 'next' && groupIndex >= groups.length - 1) {
                const storyIndex = currentStoryIndexRef.current;
                const group = groups[groupIndex];
                if (group && storyIndex < group.stories.length - 1) {
                    cubeX.value = 0;
                    const nextIndex = storyIndex + 1;
                    currentStoryIndexRef.current = nextIndex;
                    setCurrentStoryIndex(nextIndex);
                    setProgress(0);
                    progressRef.current = 0;
                    startProgress();
                    return;
                }
                cubeX.value = 0;
                closeStories();
                return;
            }
            if (direction === 'prev' && groupIndex <= 0) {
                cubeX.value = withSpring(0, { damping: 28, stiffness: 280 });
                return;
            }

            userSkippingRef.current = true;
            swipeSuppressUntilRef.current = Date.now() + 420;
            if (timerRef.current) {
                clearInterval(timerRef.current);
                timerRef.current = null;
            }
            commitUserSkip(direction);
            // Face already rotated off-screen — snap the new user in at rest.
            cubeX.value = 0;
            userSkippingRef.current = false;
            startProgress();
        },
        [commitUserSkip, cubeX],
    );

    const suppressEdgeTapFromSwipe = useCallback(() => {
        swipeSuppressUntilRef.current = Date.now() + 420;
    }, []);

    const finalizeCloseNavigation = useCallback(() => {
        setViewingStories(false);
        setProgress(0);
        setPaused(false);
        progressRef.current = 0;
        dismissingRef.current = false;
        dismissProgress.value = 0;
        navigation.goBack();
    }, [dismissProgress, navigation]);

    const closeStories = () => {
        if (dismissingRef.current) return;
        if (timerRef.current) {
            clearInterval(timerRef.current);
        }

        // Solo playlist: closed on X or after the author's last story — go straight
        // back to the calling feed, never the global "Clips 24" list / rail return.
        if (soloModeRequested) {
            finalizeCloseNavigation();
            return;
        }

        // Stories 24 closes with the same native pop as a passport post.
        // Don't kill the animation or shrink back onto the feed rail.
        if (stories24OpenFromFeedRail) {
            void clearStories24RailOpenHandle();
            finalizeCloseNavigation();
            return;
        }

        finalizeCloseNavigation();
    };

    const openStoryLink = useCallback((rawUrl?: string) => {
        const raw = String(rawUrl || '').trim();
        if (!raw) return;
        const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
        storyLinkPauseLatchRef.current = pausedRef.current;
        setPaused(true);
        setStoryLinkBrowserUrl(url);
    }, []);

    const closeStoryLinkBrowser = useCallback(() => {
        setStoryLinkBrowserUrl(null);
        if (
            !showInlineReplyComposerRef.current &&
            !isSendingReplyRef.current &&
            !storyLinkPauseLatchRef.current
        ) {
            setPaused(false);
        }
    }, []);

    const pauseForHold = () => {
        // A long hold also swallows the finger-up so it doesn't advance the story.
        if (holdClearTimerRef.current) {
            clearTimeout(holdClearTimerRef.current);
            holdClearTimerRef.current = null;
        }
        holdActiveRef.current = true;
        setIsHoldingToPause(true);
    };

    const releaseHold = () => {
        setIsHoldingToPause(false);
        if (holdClearTimerRef.current) clearTimeout(holdClearTimerRef.current);
        // Keep the tap guard for a beat after release so the finger-up that ends the
        // hold is ignored, then allow normal taps again.
        holdClearTimerRef.current = setTimeout(() => {
            holdClearTimerRef.current = null;
            holdActiveRef.current = false;
        }, 320);
    };

    const handleTapPrevious = () => {
        if (holdActiveRef.current) return;
        if (Date.now() < swipeSuppressUntilRef.current) return;
        if (userSkippingRef.current) return;
        previousStory();
    };

    const handleTapNext = () => {
        if (holdActiveRef.current) return;
        if (Date.now() < swipeSuppressUntilRef.current) return;
        if (userSkippingRef.current) return;
        nextStory();
    };

    const toggleGlobalMute = useCallback(() => {
        const now = Date.now();
        if (now - lastLikeTapAtRef.current < 420) return;
        if (now - lastMuteToggleAtRef.current < 260) return;
        lastMuteToggleAtRef.current = now;
        const next = !isMuted;
        setIsMuted(next);
        void setGlobalVideoMutedNative(next);
    }, [isMuted]);

    const handleStoryFollowQuickToggle = async () => {
        if (!currentGroup?.userHandle || !user?.id || !user?.handle || isFollowLoading || isViewingOwnStory) return;
        const handle = currentGroup.userHandle;
        const wasFollowing = liveFollow.isFollowing;
        const wasRequested = liveFollow.hasPendingRequest;
        const nextFollowing = wasFollowing ? false : wasRequested ? false : true;
        setIsFollowLoading(true);
        setIsFollowingStoryUser(nextFollowing);
        setStoryFollowRequested(false);
        setFollowState(String(user.id), handle, nextFollowing);
        emitFollowStatusChanged({
            userId: currentGroup.userId,
            handle,
            isFollowing: nextFollowing,
            hasPendingRequest: false,
        });
        try {
            const result = await followOrRequest({
                userId: String(user.id),
                targetHandle: handle,
                targetUserId: currentGroup.userId,
                viewerHandle: user.handle,
                nextFollowing,
            });
            setIsFollowingStoryUser(result.following);
            setStoryFollowRequested(result.requested);
            if (result.requested && !wasRequested) {
                gazetteerAlert(
                    'Follow Request Sent',
                    `Your follow request was sent to ${handle}. You'll be notified when they respond.`,
                );
            }
        } catch {
            setFollowState(String(user.id), handle, wasFollowing);
            setIsFollowingStoryUser(wasFollowing);
            setStoryFollowRequested(wasRequested);
            emitFollowStatusChanged({
                userId: currentGroup.userId,
                handle,
                isFollowing: wasFollowing,
                hasPendingRequest: wasRequested,
            });
        } finally {
            setIsFollowLoading(false);
        }
    };

    const closeSharedPostModal = () => {
        setShowSharedPostModal(false);
        if (!showInlineReplyComposer) setPaused(false);
    };

    const openFullPostFromStory = () => {
        if (!originalPost) return;
        setShowSharedPostModal(false);
        setPaused(true);

        // Scenes is video-only — still images + text use the fullscreen overlay (wired actions).
        if (postHasVideoMedia(originalPost)) {
            openedFullPostRef.current = true;
            // Unmount story TextureView first so Scenes doesn't fight the same audio session.
            setSuspendStoryMedia(true);
            const post = originalPost;
                    requestAnimationFrame(() => {
                        setTimeout(() => {
                            setScenesLaunchPayload({
                                initialPostId: post.id,
                                posts: [post],
                                feedLabel: 'Stories',
                                initialMuted: isMuted,
                            });
                            navigation.navigate('Scenes', {
                                initialPostId: post.id,
                                feedLabel: 'Stories',
                                initialMuted: isMuted,
                            });
                        }, 40);
                    });
            return;
        }

        if (
            collectFeedImageUrls(originalPost).length > 0 ||
            isTextOnlyPost(originalPost) ||
            Boolean((originalPost.text || originalPost.caption || '').trim())
        ) {
            setImageFullscreenPost(originalPost);
            return;
        }

        openedFullPostRef.current = true;
        navigation.navigate('PostDetail', { postId: originalPost.id });
    };

    const syncFullscreenPost = useCallback((updated: Post) => {
        setImageFullscreenPost((prev) => (prev?.id === updated.id ? updated : prev));
        setOriginalPost((prev) => (prev?.id === updated.id ? updated : prev));
        setFullscreenCommentsPost((prev) => (prev?.id === updated.id ? updated : prev));
        if (fullscreenHoldRef.current?.id === updated.id) {
            fullscreenHoldRef.current = updated;
        }
    }, []);

    /** RN Modal cannot host another Modal/BottomSheet — park fullscreen first. */
    const dismissFullscreenForOverlay = useCallback(() => {
        setImageFullscreenPost((prev) => {
            if (prev) fullscreenHoldRef.current = prev;
            return null;
        });
    }, []);

    const restoreFullscreenFromHold = useCallback(() => {
        const held = fullscreenHoldRef.current;
        fullscreenHoldRef.current = null;
        if (held) setImageFullscreenPost(held);
    }, []);

    const handleFullscreenLike = async () => {
        if (!imageFullscreenPost || !user?.id) return;
        try {
            const updated = await toggleLike(user.id, imageFullscreenPost.id, imageFullscreenPost);
            syncFullscreenPost(updated);
        } catch (error) {
            console.error('Fullscreen like failed:', error);
            gazetteerAlert('Could not like', 'Please try again.');
        }
    };

    const handleFullscreenComment = () => {
        if (!imageFullscreenPost) return;
        const post = imageFullscreenPost;
        dismissFullscreenForOverlay();
        // Let the fullscreen Modal unmount before presenting the sheet.
        setTimeout(() => setFullscreenCommentsPost(post), 40);
    };

    const applyFullscreenReclip = async (previousPost: Post, nextActive: boolean) => {
        if (!user?.id || !user?.handle) return;
        const prevReclips = previousPost.stats?.reclips ?? 0;
        const nextReclips = Math.max(0, prevReclips + (nextActive ? 1 : -1));
        setReclipState(user.id, previousPost.id, nextActive);
        syncFullscreenPost({
            ...previousPost,
            userReclipped: nextActive,
            stats: {
                ...previousPost.stats,
                reclips: nextReclips,
            },
        });
        try {
            if (nextActive) {
                const result = await reclipPost(user.id, previousPost.id, user.handle);
                if (result?.originalPost && String(result.originalPost.id) === String(previousPost.id)) {
                    syncFullscreenPost({ ...result.originalPost, userReclipped: true });
                } else if (result?.originalPost) {
                    syncFullscreenPost({
                        ...previousPost,
                        userReclipped: true,
                        stats: {
                            ...previousPost.stats,
                            reclips: result.originalPost.stats.reclips,
                        },
                    });
                }
            } else {
                const result = await unreclipPost(user.id, previousPost.id, user.handle);
                syncFullscreenPost({
                    ...previousPost,
                    ...result.originalPost,
                    userReclipped: false,
                    stats: {
                        ...previousPost.stats,
                        ...result.originalPost.stats,
                        reclips:
                            typeof result.originalPost.stats?.reclips === 'number'
                                ? result.originalPost.stats.reclips
                                : nextReclips,
                    },
                });
            }
        } catch (error) {
            console.error('Fullscreen reclip failed:', error);
            setReclipState(user.id, previousPost.id, !nextActive);
            syncFullscreenPost(previousPost);
            gazetteerAlert(nextActive ? 'Could not repost' : 'Could not undo repost', 'Please try again.');
        }
    };

    const handleFullscreenReclip = async () => {
        if (!imageFullscreenPost || !user?.id || !user?.handle) return;
        const norm = (h?: string) => String(h || '').trim().toLowerCase();
        const sourceHandle =
            imageFullscreenPost.isReclipped && imageFullscreenPost.originalUserHandle
                ? imageFullscreenPost.originalUserHandle
                : imageFullscreenPost.userHandle;
        if (norm(imageFullscreenPost.userHandle) === norm(user.handle) || norm(sourceHandle) === norm(user.handle)) {
            gazetteerAlert('Cannot reclip', 'You can’t reclip your own post.');
            return;
        }
        if (!imageFullscreenPost.userReclipped) {
            setReclipConfirmPost(imageFullscreenPost);
            return;
        }
        await applyFullscreenReclip(imageFullscreenPost, false);
    };

    const handleFullscreenShare = () => {
        if (!imageFullscreenPost) return;
        const post = imageFullscreenPost;
        dismissFullscreenForOverlay();
        setTimeout(() => setFullscreenSharePost(post), 40);
    };

    const handleFullscreenSave = () => {
        if (!imageFullscreenPost) return;
        const post = imageFullscreenPost;
        dismissFullscreenForOverlay();
        setTimeout(() => setFullscreenSavePost(post), 40);
    };

    useEffect(() => {
        if (!imageFullscreenPost?.id || !user?.id) {
            setFullscreenPostSaved(false);
            return;
        }
        let cancelled = false;
        void getCollectionsForPost(user.id, imageFullscreenPost.id)
            .then((cols) => {
                if (!cancelled) setFullscreenPostSaved(cols.length > 0);
            })
            .catch(() => {
                if (!cancelled) setFullscreenPostSaved(false);
            });
        return () => {
            cancelled = true;
        };
    }, [imageFullscreenPost?.id, user?.id]);

    useFocusEffect(
        useCallback(() => {
            if (!openedFullPostRef.current) return;
            openedFullPostRef.current = false;
            setSuspendStoryMedia(false);
            if (!showInlineReplyComposerRef.current) setPaused(false);
        }, []),
    );

    const startDeliveryFx = useCallback((
        kind: 'message' | 'like' | 'react',
        toHandle: string,
        emoji?: string,
    ) => {
        if (deliveryFxTimerRef.current) clearTimeout(deliveryFxTimerRef.current);
        if (deliveryFxFlyTimerRef.current) clearTimeout(deliveryFxFlyTimerRef.current);

        const startX = width / 2;
        const startY = height - 112;
        let targetX = 40;
        let targetY = 42;

        const beginFx = () => {
            setDeliveryFx({
                kind,
                toHandle,
                startX,
                startY,
                targetX,
                targetY,
                phase: 'start',
                emoji,
            });
            deliveryFxFlyTimerRef.current = setTimeout(() => {
                setDeliveryFx((prev) => (prev ? { ...prev, phase: 'fly' } : null));
            }, 14);
            deliveryFxTimerRef.current = setTimeout(() => {
                clearDeliveryFx();
            }, 4300);
        };

        // Always start FX + resume timer immediately (measureInWindow can hang on Android).
        beginFx();

        const node = avatarRef.current;
        if (node && typeof node.measureInWindow === 'function') {
            node.measureInWindow((x, y, w, h) => {
                if (w <= 0 || h <= 0) return;
                const measuredX = x + w / 2;
                const measuredY = y + h / 2;
                setDeliveryFx((prev) =>
                    prev ? { ...prev, targetX: measuredX, targetY: measuredY } : null,
                );
            });
        }
    }, [clearDeliveryFx]);

    const handleReaction = async (emoji: string) => {
        if (!currentStory || !user?.id || !user?.handle) return;
        const toHandle = currentGroup?.userHandle;
        // Optimistic UI — mock store may miss API-loaded stories; still show selection.
        setLocalReactionByStoryId((prev) => ({ ...prev, [currentStory.id]: emoji }));
        try {
            await addStoryReaction(currentStory.id, user.id, user.handle, emoji);
            if (
                toHandle &&
                toHandle.trim().toLowerCase() !== user.handle.trim().toLowerCase()
            ) {
                try {
                    await deliverStoryReactionToInbox({
                        fromHandle: user.handle,
                        toHandle,
                        story: currentStory,
                        originalPost,
                        emoji,
                    });
                } catch (inboxError) {
                    console.warn('Story reaction inbox delivery failed:', inboxError);
                }
            }
        } catch (error) {
            console.error('Error adding reaction:', error);
            setLocalReactionByStoryId((prev) => {
                const next = { ...prev };
                delete next[currentStory.id];
                return next;
            });
        }
    };

    const triggerLikeAction = () => {
        const now = Date.now();
        if (now - lastLikeTapAtRef.current < 260) return;
        lastLikeTapAtRef.current = now;
        if (currentGroup?.userHandle) {
            startDeliveryFx('like', currentGroup.userHandle);
        }
        void handleReaction('❤️');
    };

    const triggerQuickReact = (emoji: string) => {
        const now = Date.now();
        if (now - lastLikeTapAtRef.current < 260) return;
        lastLikeTapAtRef.current = now;
        if (currentGroup?.userHandle) {
            startDeliveryFx('react', currentGroup.userHandle, emoji);
        }
        void handleReaction(emoji);
    };

    const handleReply = async () => {
        const currentGroup = storyGroups[currentGroupIndex];
        const currentStory = currentGroup?.stories[currentStoryIndex];
        if (!currentStory || !user?.id || !user?.handle || !replyText.trim() || isSendingReply) return;

        const toHandle = currentGroup?.userHandle;
        const normalizedReply = replyText.trim();
        const isSelfStory =
            !!toHandle &&
            !!user.handle &&
            toHandle.trim().toLowerCase() === user.handle.trim().toLowerCase();

        try {
            setIsSendingReply(true);
            await addStoryReply(currentStory.id, user.id, user.handle, normalizedReply);

            if (toHandle && !isSelfStory) {
                try {
                    await deliverStoryReplyToInbox({
                        fromHandle: user.handle,
                        toHandle,
                        story: currentStory,
                        originalPost,
                        replyText: normalizedReply,
                    });
                } catch (inboxError) {
                    console.warn('Story reply inbox delivery failed:', inboxError);
                    gazetteerAlert(
                        'Reply saved',
                        'Your reply was sent, but it may not show in Messages yet.',
                    );
                }
                startDeliveryFx('message', toHandle);
            } else if (isSelfStory) {
                gazetteerAlert(
                    'Your story',
                    'That reply stays on your story insights. Messages in Inbox are for when other people reply or react to your story.',
                );
            } else if (toHandle) {
                startDeliveryFx('message', toHandle);
            }

            setStoryGroups((prev) =>
                prev.map((group, groupIdx) => {
                    if (groupIdx !== currentGroupIndex) return group;
                    return {
                        ...group,
                        stories: group.stories.map((story, storyIdx) => {
                            if (storyIdx !== currentStoryIndex) return story;
                            return {
                                ...story,
                                replies: [
                                    ...(story.replies || []),
                                    {
                                        id: `reply-${Date.now()}`,
                                        userId: user.id,
                                        userHandle: user.handle,
                                        text: normalizedReply,
                                        createdAt: Date.now(),
                                    },
                                ],
                            };
                        }),
                    };
                }),
            );
            setReplyText('');
            setShowInlineReplyComposer(false);
        } catch (error) {
            console.error('Error adding reply:', error);
            gazetteerAlert('Could not send reply', 'Please try again in a moment.');
        } finally {
            setIsSendingReply(false);
        }
    };

    useEffect(() => {
        const fromRoute = String(normalizedOpenUserHandle || targetHandle || '').trim();
        if (fromRoute) markStoryAsViewedLocal('', fromRoute);
    }, [normalizedOpenUserHandle, targetHandle]);

    const viewingAuthorHandle = storyGroups[currentGroupIndex]?.userHandle
        || storyGroups[currentGroupIndex]?.stories?.[currentStoryIndex]?.userHandle;
    const viewingStoryId = storyGroups[currentGroupIndex]?.stories?.[currentStoryIndex]?.id;
    useEffect(() => {
        if (!viewingAuthorHandle) return;
        markStoryAsViewedLocal(viewingStoryId || '', viewingAuthorHandle);
        if (!viewingStoryId || !user?.id) return;
        markStoryViewed(viewingStoryId, user.id, user.handle, viewingAuthorHandle).catch(console.error);
        incrementStoryViews(viewingStoryId).catch(console.error);
    }, [viewingAuthorHandle, viewingStoryId, user?.id, user?.handle]);

    useEffect(() => {
        const effectivelyPaused = paused || isHoldingToPause;
        if (viewingStories && !effectivelyPaused) {
            startProgress();
        } else if (effectivelyPaused && timerRef.current) {
            clearInterval(timerRef.current);
        }

        return () => {
            if (timerRef.current) {
                clearInterval(timerRef.current);
            }
        };
    }, [viewingStories, paused, isHoldingToPause, currentGroupIndex, currentStoryIndex]);

    if (showStories24HoldScreen || waitingForFreshViewer) {
        const fromProfile =
            (Boolean(normalizedOpenUserHandle) || soloModeRequested) && !stories24OpenFromFeedRail;
        return (
            <StoriesOpeningCover>
                {showStories24HoldScreen ? (
                    <>
                        <StoriesPopIcon size={ox(80)} exiting={stories24SplashExiting} />
                        <Text style={styles.storiesOpeningText}>Opening Shorts…</Text>
                        <Text style={styles.stories24HoldSubtext}>Shorts</Text>
                    </>
                ) : fromProfile ? (
                    <>
                        <StoriesPopIcon size={ox(72)} />
                        <Text style={styles.storiesOpeningText}>Opening Short…</Text>
                    </>
                ) : (
                    <ActivityIndicator size="large" color="#FFFFFF" />
                )}
            </StoriesOpeningCover>
        );
    }

    const currentStoryText = getStoryOverlayText(currentStory);
    const pastedLinkStory = isPastedLinkStory(currentStory);
    const storyPostedLabel = storyPostedAgo(currentStory?.createdAt);
    const sharedCredit = shouldShowSharedStoryCredit(
        currentStory,
        originalPost,
        currentGroup?.userHandle,
    );
    // Captions on media stories only — text-only body is rendered by StoryViewerMedia /
    // StorySharedPostViewer (a second overlay was duplicating shared feed statements).
    const profileShareHandle = currentStory?.mediaType === 'video'
        ? null
        : profileShareHandleFromText(currentStoryText);
    const textOnlyCurrentSlide = isTextOnlyStorySlide(currentStory);
    // Pasted-link + text-only Shorts: keep a wide center band tappable (link card /
    // @tag pills). Full 35% edge zones were stealing the second tag and advancing.
    const storyEdgeTapWidth =
        pastedLinkStory || textOnlyCurrentSlide ? width * 0.12 : width * 0.35;
    // Caption card is for media Shorts only — never on text-canvas Shorts
    // (PNG export + caption was stacking two copies of the same body).
    // Never caption over a text-card Short — PNG bake + caption is the overlap bug.
    const hasCaptionSticker = (currentStory?.stickers || []).some((overlay) => {
        if (overlay?.linkUrl) return false;
        if (overlay?.sticker?.category === 'Location') return false;
        return String(overlay?.textContent || '').trim().length > 0;
    });
    const showMediaTextOverlay =
        !!currentStoryText &&
        !hasCaptionSticker &&
        !profileShareHandle &&
        !currentStory?.sharedFromPost &&
        !textOnlyCurrentSlide &&
        !storyPrefersTextCanvas(currentStory) &&
        Boolean(pickStoryMediaUri(currentStory) || pickStoryPosterUri(currentStory)) &&
        !(currentStory?.mediaUrl || '').startsWith('data:image') &&
        !(currentStory?.textStyle?.background || (currentStory as { text_style?: { background?: string } })?.text_style?.background);
    const heartReaction =
        (currentStory && localReactionByStoryId[currentStory.id]) || currentStory?.userReaction;
    const hasHeartReaction = heartReaction === '❤️' || heartReaction === '♥️' || heartReaction === '❤';

    if (!viewingStories) {
        const viewerKey = normalizeStories24Handle(user?.handle || '');
        const followedActiveGroups = storyGroups.filter((group) => {
            if (isGazetteerWorldGroup(group)) return false;
            if (!(group.stories || []).some(storyHasRenderableMedia)) return false;
            const handleKey = normalizeStories24Handle(group.userHandle);
            if (viewerKey && handleKey === viewerKey) return false;
            return true;
        });
        // View Shorts with nobody followed posting → empty state (not Gazetteer@world grid).
        const showFollowedShortsEmpty =
            stories24OpenFromFeedRail &&
            !loading &&
            !normalizedOpenUserHandle &&
            followedActiveGroups.length === 0;

        if (showFollowedShortsEmpty) {
            return (
                <View style={styles.followedEmptyRoot} accessibilityRole="summary">
                    <LinearGradient
                        colors={['#000000', '#23104F']}
                        start={{ x: 0.5, y: 0 }}
                        end={{ x: 0.5, y: 1 }}
                        style={StyleSheet.absoluteFill}
                    />
                    <SafeAreaView style={styles.followedEmptySafe} edges={['top', 'bottom']}>
                        <TouchableOpacity
                            onPress={finalizeCloseNavigation}
                            style={styles.followedEmptyBack}
                            accessibilityRole="button"
                            accessibilityLabel="Close"
                        >
                            <Icon name="close" size={ox(22)} color="rgba(255,255,255,0.7)" />
                        </TouchableOpacity>
                        <View style={styles.followedEmptyBody}>
                            <Text style={styles.followedEmptyTitle}>{FOLLOWED_SHORTS_EMPTY_TITLE}</Text>
                            <Text style={styles.followedEmptyCopy}>{FOLLOWED_SHORTS_EMPTY_BODY}</Text>
                            <TouchableOpacity
                                onPress={finalizeCloseNavigation}
                                activeOpacity={0.88}
                                style={styles.followedEmptyCta}
                                accessibilityRole="button"
                                accessibilityLabel={FOLLOWED_SHORTS_EMPTY_CTA}
                            >
                                <Text style={styles.followedEmptyCtaText}>{FOLLOWED_SHORTS_EMPTY_CTA}</Text>
                            </TouchableOpacity>
                        </View>
                    </SafeAreaView>
                </View>
            );
        }

        // Story list view
        return (
            <GazetteerScreenShell>
                <View style={styles.header}>
                    <TouchableOpacity onPress={() => navigation.goBack()}>
                        <Icon name="arrow-back" size={ox(24)} color="#FFFFFF" />
                    </TouchableOpacity>
                    <Text style={styles.headerTitle}>Clips 24</Text>
                    <View style={{ width: ox(24) }} />
                </View>

                <View style={styles.storyList}>
                    {storyGroups.map((group) => (
                        <TouchableOpacity
                            key={group.userId}
                            onPress={() => startViewingStories(group)}
                            style={styles.storyItem}
                        >
                            <Avatar
                                src={group.avatarUrl}
                                name={group.userHandle.split('@')[0]}
                                size="xl"
                                hasStory={true}
                            />
                            <Text style={styles.storyUserName}>{group.userHandle}</Text>
                        </TouchableOpacity>
                    ))}
                </View>
            </GazetteerScreenShell>
        );
    }

    // Matte dark card. Story media and the message row sit inside it; outside stays black.
    const storyCardInsetX = 18;
    const storyCardRadius = 28;
    const storyCardTop = insets.top + 14;
    const storyCardBottom = Math.max(insets.bottom, 0) + 78;
    const storyCardInnerHeight = Math.max(1, height - storyCardTop - storyCardBottom);
    const storyCardInnerWidth = Math.max(1, width - storyCardInsetX * 2);
    const storyTagMinTop = 78;
    // Text-only: paint the frame/stage with the theme base so a short media layer
    // can never flash the default black strip under the gradient.
    const textOnlyFrameColor =
        textOnlyCurrentSlide && currentStory
            ? getTextStoryStyle(currentStory).gradientColors[0] || '#111111'
            : '#000000';
    return (
        <View style={styles.storyViewerRoot}>
            <Animated.View
                pointerEvents="none"
                style={[styles.storyDismissBackdrop, dismissBackdropStyle]}
            />
            <Animated.View style={[styles.storyViewer, dismissShellStyle]}>
            {/* One clipped frame. The story, header, and pills live inside it.
                The screen around this frame stays black. */}
            <View
                pointerEvents="box-none"
                style={[
                    styles.storyFrame,
                    {
                        top: storyCardTop,
                        bottom: storyCardBottom,
                        left: storyCardInsetX,
                        right: storyCardInsetX,
                        borderRadius: storyCardRadius,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: 'rgba(255,255,255,0.14)',
                        backgroundColor: textOnlyFrameColor,
                    },
                ]}
            >
            <View
                style={[
                    styles.progressContainer,
                    {
                        top: 12,
                        left: 16,
                        right: 16,
                        paddingTop: 0,
                        paddingHorizontal: 0,
                    },
                ]}
                pointerEvents="none"
                accessibilityRole="progressbar"
                accessibilityLabel={`Short ${currentStoryIndex + 1} of ${currentGroup?.stories.length || 0}`}
            >
                {currentGroup?.stories.map((story, index) => (
                    <View key={story.id || index} style={styles.progressBarContainer}>
                        <View
                            style={[
                                styles.progressBar,
                                {
                                    width: `${
                                        index < currentStoryIndex
                                            ? 100
                                            : index === currentStoryIndex
                                              ? progress
                                              : 0
                                    }%`,
                                },
                            ]}
                        />
                    </View>
                ))}
            </View>

            {/* Story content — tap left/right steps Shorts; swipe cubes to the next user */}
            {currentStory && currentGroup && (
                <>
                    <StorySwipeLayer
                        enabled={!showInlineReplyComposer && !deliveryFx && !showStoryProfileCard}
                        style={styles.mediaLayer}
                        cubeX={cubeX}
                        screenWidth={width}
                        canSwipeNext={currentGroupIndex < storyGroups.length - 1}
                        canSwipePrev={currentGroupIndex > 0}
                        canAdvanceStory={currentStoryIndex < currentGroup.stories.length - 1}
                        canRetreatStory={currentStoryIndex > 0}
                        instantShortTransition={
                            textOnlyCurrentSlide ||
                            isTextOnlyStorySlide(currentGroup.stories[currentStoryIndex + 1]) ||
                            isTextOnlyStorySlide(currentGroup.stories[currentStoryIndex - 1])
                        }
                        onSwipeLeft={() => skipToAdjacentUser('next')}
                        onSwipeRight={() => skipToAdjacentUser('prev')}
                        onAdvanceStory={() => {
                            cubeX.value = 0;
                            setShortGlideSide('none');
                            glideResetRef.current = false;
                            nextStory();
                        }}
                        onRetreatStory={() => {
                            cubeX.value = 0;
                            setShortGlideSide('none');
                            glideResetRef.current = false;
                            previousStory();
                        }}
                        onSwipeClaimed={suppressEdgeTapFromSwipe}
                    >
                        <View
                            style={[
                                styles.cubeStage,
                                textOnlyCurrentSlide ? { backgroundColor: textOnlyFrameColor } : null,
                            ]}
                        >
                            {storyGroups[currentGroupIndex + 1] ? (
                                <Animated.View style={cubeNextStyle} pointerEvents="none">
                                    <View style={styles.cubeAdjacentFace}>
                                        <Avatar
                                            src={storyGroups[currentGroupIndex + 1].avatarUrl}
                                            name={(storyGroups[currentGroupIndex + 1].userHandle || '').split('@')[0]}
                                            size="xl"
                                            hasStory
                                        />
                                        <Text style={styles.cubeAdjacentHandle}>
                                            {storyGroups[currentGroupIndex + 1].userHandle}
                                        </Text>
                                    </View>
                                </Animated.View>
                            ) : null}
                            {storyGroups[currentGroupIndex - 1] ? (
                                <Animated.View style={cubePrevStyle} pointerEvents="none">
                                    <View style={styles.cubeAdjacentFace}>
                                        <Avatar
                                            src={storyGroups[currentGroupIndex - 1].avatarUrl}
                                            name={(storyGroups[currentGroupIndex - 1].userHandle || '').split('@')[0]}
                                            size="xl"
                                            hasStory
                                        />
                                        <Text style={styles.cubeAdjacentHandle}>
                                            {storyGroups[currentGroupIndex - 1].userHandle}
                                        </Text>
                                    </View>
                                </Animated.View>
                            ) : null}
                            <Animated.View key={currentStory.id} style={cubeCurrentStyle}>
                                <View
                                    collapsable={false}
                                    pointerEvents={
                                        currentStory.sharedFromPost ||
                                        !!profileShareHandle ||
                                        pastedLinkStory ||
                                        textOnlyCurrentSlide
                                            ? 'box-none'
                                            : 'none'
                                    }
                                    style={
                                        textOnlyCurrentSlide
                                            ? styles.cubeMediaFill
                                            : StyleSheet.absoluteFill
                                    }
                                >
                                    {currentStory.sharedFromPost ? (
                                        suspendStoryMedia ? (
                                            <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }]} />
                                        ) : (
                                        <StorySharedPostViewer
                                            story={currentStory}
                                            originalPost={activeOriginalPost}
                                            sharedPostFetchFailed={sharedPostFetchFailed}
                                            isMuted={isMuted}
                                            paused={paused || isHoldingToPause || !!deliveryFx}
                                            onOpenModal={() => {
                                                setPaused(true);
                                                setShowSharedPostModal(true);
                                            }}
                                            onOpenProfile={(handle) => {
                                                closeStories();
                                                setTimeout(() => {
                                                    navigation.navigate('ViewProfile', { handle });
                                                }, 100);
                                            }}
                                        />
                                        )
                                    ) : suspendStoryMedia ? (
                                        <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }]} />
                                    ) : (
                                        <StoryViewerMedia
                                            key={`media-${currentStory.id}`}
                                            story={currentStory}
                                            isMuted={isMuted}
                                            paused={paused || isHoldingToPause || !!deliveryFx}
                                            authorAvatar={currentGroup.avatarUrl}
                                            authorName={currentGroup.userHandle}
                                            onOpenLink={openStoryLink}
                                            onTagTooltipOpenChange={setTextTagTooltipOpen}
                                            onViewProfile={(handle) => {
                                                closeStories();
                                                setTimeout(() => {
                                                    navigation.navigate('ViewProfile', { handle });
                                                }, 100);
                                            }}
                                        />
                                    )}
                                </View>
                            </Animated.View>
                            {/* Mount adjacent faces only while gliding. Idle opacity:0 LinearGradients
                                stay painted on Android and black out / overlap text-only Shorts. */}
                            {shortGlideSide === 'next' ? (
                                <Animated.View style={nextShortSlideStyle} pointerEvents="none">
                                    <ShortGlideFace
                                        story={currentGroup.stories[currentStoryIndex + 1]}
                                    />
                                </Animated.View>
                            ) : null}
                            {shortGlideSide === 'prev' ? (
                                <Animated.View style={prevShortSlideStyle} pointerEvents="none">
                                    <ShortGlideFace
                                        story={currentGroup.stories[currentStoryIndex - 1]}
                                    />
                                </Animated.View>
                            ) : null}
                        </View>
                        {/* Hide edge taps while a text-only tag pop-out is open, and keep
                            them narrow on text Shorts so @pills in the center stay hittable. */}
                        {!textTagTooltipOpen ? (
                            <>
                                <Pressable
                                    style={[
                                        styles.tapZoneLeft,
                                        { top: 64, bottom: 24, width: storyEdgeTapWidth },
                                    ]}
                                    onPress={handleTapPrevious}
                                    onLongPress={pauseForHold}
                                    onPressOut={releaseHold}
                                    delayLongPress={220}
                                    accessibilityRole="button"
                                    accessibilityLabel="Previous Short"
                                />
                                <Pressable
                                    style={[
                                        styles.tapZoneRight,
                                        { top: 64, bottom: 24, width: storyEdgeTapWidth },
                                    ]}
                                    onPress={handleTapNext}
                                    onLongPress={pauseForHold}
                                    onPressOut={releaseHold}
                                    delayLongPress={220}
                                    accessibilityRole="button"
                                    accessibilityLabel="Next Short"
                                />
                            </>
                        ) : null}
                    </StorySwipeLayer>

                    <View
                        style={[styles.headerFadeWrap, isHoldingToPause && styles.headerFadeHidden]}
                        pointerEvents={isHoldingToPause ? 'none' : 'box-none'}
                    >
                    <StoryViewerHeader
                        avatarRef={avatarRef}
                        avatarUrl={currentGroup.avatarUrl}
                        userHandle={currentGroup.userHandle}
                        postedAgo={storyPostedLabel}
                        contentTop={18}
                        accountType={
                            user?.handle === currentGroup.userHandle
                                ? user?.accountType
                                : getAccountTypeForHandle(currentGroup.userHandle)
                        }
                        showFollowBadge={
                            !!currentGroup.userHandle &&
                            !isViewingOwnStory &&
                            !isFollowingStoryUser &&
                            !storyFollowRequested
                        }
                        followLoading={isFollowLoading}
                        showPromoted={
                            openedAsPromoted &&
                            storyHandlesMatch(currentGroup.userHandle, normalizedOpenUserHandle)
                        }
                        showVideoMute={true}
                        isMuted={isMuted}
                        onAvatarPress={() => {
                            setShowStoryProfileCard((v) => !v);
                            setPaused(true);
                        }}
                        onFollowPress={() => void handleStoryFollowQuickToggle()}
                        onToggleMute={toggleGlobalMute}
                        onClose={closeStories}
                        onDelete={
                            isViewingOwnStory && currentStory?.id
                                ? () => {
                                      setPaused(true);
                                      setDeleteConfirmStoryId(currentStory.id);
                                  }
                                : undefined
                        }
                        onReport={undefined}
                    />
                    </View>
                    {showStoryProfileCard ? (
                        <View style={styles.profileCardHost} pointerEvents="box-none">
                            <StoryProfileCard
                                isFollowing={isFollowingStoryUser}
                                isRequested={storyFollowRequested}
                                followLoading={isFollowLoading}
                                isOwnStory={isViewingOwnStory}
                                onViewProfile={() => {
                                    setShowStoryProfileCard(false);
                                    closeStories();
                                    setTimeout(() => {
                                        navigation.navigate('ViewProfile', {
                                            handle: currentGroup.userHandle,
                                        });
                                    }, 100);
                                }}
                                onToggleFollow={() => void handleStoryFollowQuickToggle()}
                                onClose={() => {
                                    setShowStoryProfileCard(false);
                                    if (!showInlineReplyComposer && !isSendingReply) setPaused(false);
                                }}
                            />
                        </View>
                    ) : null}

                    {/* Keep captions inside media slides only — never over text-only canvases
                        (those already paint body + location/@tags inside StoryViewerMedia). */}
                    {/* Never stack a caption card on text-only canvases — StoryViewerMedia
                        already paints the body (a second layer was the overlapping text). */}
                    {showMediaTextOverlay && !textOnlyCurrentSlide ? (
                        <View style={styles.mediaTextCard} pointerEvents="none">
                            <StoryCaptionCard
                                key={currentStory.id}
                                storyId={currentStory.id}
                                text={currentStoryText}
                                kicker={resolveStoryCaptionKicker({
                                    location: currentStory.location,
                                    venue: currentStory.venue,
                                    locationSticker: (currentStory.stickers || [])
                                        .filter((item) => item?.sticker?.category === 'Location')
                                        .map((item) =>
                                            String(item.textContent || item.sticker?.name || '').trim(),
                                        )
                                        .find(Boolean),
                                })}
                                footer={storyCaptionFooterHandle(currentGroup.userHandle)}
                            />
                        </View>
                    ) : null}

                    {sharedCredit.show && currentStoryText ? (
                        <View style={styles.sharedCredit}>
                            <Avatar
                                src={getAvatarForHandle(currentStory.sharedFromUser || '')}
                                name={sharedCredit.authorDisplay}
                                size="sm"
                            />
                            <Text style={styles.sharedCreditText}>
                                Shared from{' '}
                                <Text style={styles.sharedCreditBold}>{sharedCredit.authorDisplay}</Text>
                            </Text>
                        </View>
                    ) : null}

                    {(() => {
                        // Text-only canvases already paint the body + location/@tags.
                        // Extra stickers (share captions, links) still need to render —
                        // skipping the whole layer left only the location pill on the post.
                        const canvasBody = (
                            currentStory?.sharedFromPost
                                ? String(originalPost?.text || originalPost?.caption || '').trim()
                                : getStoryOverlayText(currentStory)
                        ).toLowerCase();
                        const seenLocations = new Set<string>();
                        const stickerNodes = Array.isArray(currentStory.stickers)
                            ? currentStory.stickers.map((overlay) => {
                            if (overlay?.linkUrl) {
                                const label = (overlay.linkName || overlay.textContent || 'Shop now').trim();
                                const labelColor = '#111111';
                                return (
                                    <TouchableOpacity
                                        key={`${currentStory.id}-link-${overlay.id}`}
                                        activeOpacity={0.9}
                                        onPress={() => openStoryLink(overlay.linkUrl)}
                                        style={[
                                            styles.storyLinkSticker,
                                            {
                                                left: `${overlay.x}%`,
                                                top: `${overlay.y}%`,
                                                transform: [
                                                    { translateX: '-50%' },
                                                    { translateY: '-50%' },
                                                    { scale: overlay.scale || 1 },
                                                    { rotate: `${overlay.rotation || 0}deg` },
                                                ],
                                                opacity: overlay.opacity ?? 1,
                                            },
                                        ]}
                                    >
                                        <View style={styles.storyLinkIconTile}>
                                        <Icon name="link" size={ox(15)} color="#111111" />
                                        </View>
                                        <Text numberOfLines={1} style={[styles.storyLinkLabel, { color: labelColor }]}>
                                            {label}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            }

                            const caption = String(overlay?.textContent || '').trim();
                            if (!caption) return null;
                            const isLocation = overlay.sticker?.category === 'Location';
                            if (isLocation) {
                                // Text canvases already show the place under the body.
                                if (textOnlyCurrentSlide) return null;
                                const key = caption.toLowerCase();
                                if (seenLocations.has(key)) return null;
                                seenLocations.add(key);
                                return (
                                    <Pressable
                                        key={`${currentStory.id}-loc-${overlay.id}`}
                                        onPress={() => {
                                            const target = placeTargetFromLabel(caption);
                                            if (target) openPlaceSheet(target);
                                        }}
                                        style={[
                                            styles.storyTextSticker,
                                            {
                                                left: `${overlay.x ?? 50}%`,
                                                top: `${overlay.y ?? 42}%`,
                                                opacity: overlay.opacity ?? 1,
                                                transform: [
                                                    { translateX: '-50%' },
                                                    { translateY: '-50%' },
                                                    { scale: overlay.scale || 1 },
                                                    { rotate: `${overlay.rotation || 0}deg` },
                                                ],
                                            },
                                        ]}
                                    >
                                        <View style={styles.storyLocationPill}>
                                            <Icon name="location-sharp" size={ox(14)} color="#FFFFFF" />
                                            <Text numberOfLines={1} style={styles.storyLocationText}>
                                                {caption}
                                            </Text>
                                        </View>
                                    </Pressable>
                                );
                            }
                            // Media Shorts store the caption on story.text AND as a sticker.
                            // Skip only when that body is already painted on a text/share canvas.
                            if (
                                canvasBody &&
                                caption.toLowerCase() === canvasBody &&
                                (textOnlyCurrentSlide || Boolean(currentStory?.sharedFromPost))
                            ) {
                                return null;
                            }
                            return (
                                <View
                                    key={`${currentStory.id}-txt-${overlay.id}`}
                                    pointerEvents="none"
                                    style={[
                                        styles.storyTextSticker,
                                        {
                                            left: `${overlay.x ?? 50}%`,
                                            top: `${overlay.y ?? 50}%`,
                                            opacity: overlay.opacity ?? 1,
                                            transform: [
                                                { translateX: '-50%' },
                                                { translateY: '-50%' },
                                                { scale: overlay.scale || 1 },
                                                { rotate: `${overlay.rotation || 0}deg` },
                                            ],
                                        },
                                    ]}
                                >
                                    <StoryCaptionCard
                                        key={currentStory.id}
                                        storyId={currentStory.id}
                                        text={caption}
                                        look={storyCaptionLookFromOverlay(overlay)}
                                        kicker={resolveStoryCaptionKicker({
                                            captionKicker: overlay.captionKicker,
                                            location: currentStory.location,
                                            venue: currentStory.venue,
                                            locationSticker: (currentStory.stickers || [])
                                                .filter((item) => item?.sticker?.category === 'Location')
                                                .map((item) =>
                                                    String(item.textContent || item.sticker?.name || '').trim(),
                                                )
                                                .find(Boolean),
                                            category: overlay.sticker?.category,
                                        })}
                                        footer={storyCaptionFooterHandle(currentGroup.userHandle)}
                                    />
                                </View>
                            );
                        })
                            : [];
                        const locationLabel = String(currentStory.location || '').trim();
                        const hasLocationSticker = (currentStory.stickers || []).some((overlay) => {
                            if (overlay?.sticker?.category !== 'Location') return false;
                            return String(overlay.textContent || overlay.sticker?.name || '').trim().length > 0;
                        });
                        const locationFallback =
                            !textOnlyCurrentSlide && locationLabel && !hasLocationSticker ? (
                                <Pressable
                                    key={`${currentStory.id}-loc-fallback`}
                                    onPress={() => {
                                        const target = placeTargetFromLabel(locationLabel);
                                        if (target) openPlaceSheet(target);
                                    }}
                                    style={[
                                        styles.storyTextSticker,
                                        {
                                            left: '50%',
                                            top: '50%',
                                            transform: [{ translateX: '-50%' }, { translateY: '-50%' }],
                                        },
                                    ]}
                                >
                                    <View style={styles.storyLocationPill}>
                                        <Icon name="location-sharp" size={ox(14)} color="#FFFFFF" />
                                        <Text numberOfLines={1} style={styles.storyLocationText}>
                                            {locationLabel}
                                        </Text>
                                    </View>
                                </Pressable>
                            ) : null;
                        return (
                            <>
                                {stickerNodes}
                                {locationFallback}
                            </>
                        );
                    })()}

                    {/* Text-only Shorts render @tags under the body in StoryViewerMedia —
                        absolute center pins would sit on top of the post text / detach on swipe. */}
                    {profileShareHandle || (textOnlyCurrentSlide && !currentStory?.sharedFromPost) ? null : (
                        <View
                            pointerEvents="box-none"
                            style={[
                                styles.storyTagLayer,
                                currentStory?.sharedFromPost
                                    ? styles.storyTagLayerShared
                                    : null,
                            ]}
                        >
                            {storyTagPins(currentStory).map((pin) => {
                                const halfWidthPct = Math.min(36, 12 + pin.handle.length * 1.15);
                                const halfWidthPx = (halfWidthPct / 100) * storyCardInnerWidth;
                                const safeLeft = Math.min(
                                    storyCardInnerWidth - halfWidthPx,
                                    Math.max(halfWidthPx, (pin.x / 100) * storyCardInnerWidth),
                                );
                                const rawTop = (Math.min(78, Math.max(0, pin.y)) / 100) * storyCardInnerHeight;
                                const tagTop = Math.max(
                                    currentStory?.sharedFromPost ? 92 : storyTagMinTop,
                                    Math.min(storyCardInnerHeight - 44, rawTop),
                                );
                                return (
                                    <TouchableOpacity
                                        key={`tag-${pin.handle}`}
                                        activeOpacity={0.85}
                                        onPress={() => {
                                            closeStories();
                                            setTimeout(() => {
                                                navigation.navigate('ViewProfile', {
                                                    handle: pin.handle,
                                                });
                                            }, 100);
                                        }}
                                        style={[
                                            styles.storyTagPill,
                                            {
                                                left: safeLeft,
                                                top: tagTop,
                                            },
                                        ]}
                                        accessibilityRole="button"
                                        accessibilityLabel={`View @${pin.handle}`}
                                    >
                                        <Text style={styles.storyTagPillText} numberOfLines={1}>
                                            @{pin.handle}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                    )}

                    {deliveryFx ? (
                        <StoryDeliveryFx fx={deliveryFx} onComplete={handleDeliveryFxComplete} />
                    ) : null}
                </>
            )}
            </View>
            {currentStory && currentGroup ? (
                <StoryBottomBar
                    hidden={isHoldingToPause}
                    dockBottom={Math.max(insets.bottom, 8)}
                    ownerMode={isViewingOwnStory}
                    ownerSummary={`${currentStory.views ?? 0} views • Tap for insights`}
                    onOpenInsights={() => {
                        const id = currentStory.id;
                        if (!id) return;
                        setInsightsStoryId(id);
                        setShowInsightsSheet(true);
                        setPaused(true);
                    }}
                    showReplyComposer={showInlineReplyComposer && !isViewingOwnStory}
                    replyText={replyText}
                    replyPlaceholder="Message..."
                    isSending={isSendingReply}
                    hasReaction={hasHeartReaction}
                    activeQuickEmoji={
                        heartReaction === '😍' || heartReaction === '😂' ? heartReaction : null
                    }
                    onReplyTextChange={setReplyText}
                    onOpenReply={() => {
                        if (isViewingOwnStory) return;
                        setShowInlineReplyComposer(true);
                        setPaused(true);
                    }}
                    onCancelReply={() => {
                        setShowInlineReplyComposer(false);
                        setReplyText('');
                        setPaused(false);
                    }}
                    onSendReply={() => void handleReply()}
                    onLike={triggerLikeAction}
                    onShare={() => setShowStoryShareModal(true)}
                    onQuickReact={triggerQuickReact}
                />
            ) : null}

            <InAppLinkBrowserSheet
                visible={storyLinkBrowserUrl != null}
                url={storyLinkBrowserUrl}
                onClose={closeStoryLinkBrowser}
            />

            <GazetteerMenuSheet
                visible={showSharedPostModal}
                title="View original post"
                subtitle={
                    originalPost
                        ? `This story was shared from a post by ${originalPost.userHandle}`
                        : sharedPostFetchFailed
                          ? 'Couldn’t load the original post.'
                          : 'Loading post…'
                }
                cancelLabel="Cancel"
                onDismiss={closeSharedPostModal}
                options={
                    originalPost
                        ? [
                              {
                                  label: 'View full post',
                                  onPress: openFullPostFromStory,
                              },
                              {
                                  label: 'View profile',
                                  onPress: () => {
                                      const handle = originalPost.userHandle;
                                      closeStories();
                                      setTimeout(() => {
                                          navigation.navigate('ViewProfile', { handle });
                                      }, 100);
                                  },
                              },
                          ]
                        : []
                }
            />

            <ImageFullscreenModal
                post={imageFullscreenPost}
                visible={Boolean(imageFullscreenPost)}
                onClose={() => {
                    fullscreenHoldRef.current = null;
                    setImageFullscreenPost(null);
                    if (
                        !showInlineReplyComposer &&
                        !fullscreenCommentsPost &&
                        !fullscreenSharePost &&
                        !fullscreenSavePost
                    ) {
                        setPaused(false);
                    }
                }}
                onLike={() => void handleFullscreenLike()}
                onComment={handleFullscreenComment}
                onReclip={() => void handleFullscreenReclip()}
                onShare={handleFullscreenShare}
                onSave={handleFullscreenSave}
                isSaved={fullscreenPostSaved}
            />

            <PostCommentsSheet
                postId={fullscreenCommentsPost?.id ?? ''}
                post={fullscreenCommentsPost}
                isOpen={fullscreenCommentsPost !== null}
                commentAuthorHandle={user?.handle || ''}
                currentUserHandle={user?.handle}
                onCommentCountChange={(pid, count) => {
                    const apply = (prev: Post | null) =>
                        prev && String(prev.id) === String(pid)
                            ? { ...prev, comments_count: count, stats: { ...prev.stats, comments: count } }
                            : prev;
                    setFullscreenCommentsPost(apply);
                    setImageFullscreenPost(apply);
                    setOriginalPost(apply);
                    const held = fullscreenHoldRef.current;
                    if (held && String(held.id) === String(pid)) {
                        fullscreenHoldRef.current = {
                            ...held,
                            comments_count: count,
                            stats: { ...held.stats, comments: count },
                        };
                    }
                }}
                onClose={() => {
                    setFullscreenCommentsPost(null);
                    restoreFullscreenFromHold();
                }}
            />

            <FeedShareModal
                post={fullscreenSharePost}
                isOpen={fullscreenSharePost !== null}
                onClose={() => {
                    setFullscreenSharePost(null);
                    restoreFullscreenFromHold();
                }}
            />

            {fullscreenSavePost && user?.id ? (
                <SavePostModal
                    post={fullscreenSavePost}
                    userId={user.id}
                    visible={fullscreenSavePost !== null}
                    onClose={() => {
                        setFullscreenSavePost(null);
                        restoreFullscreenFromHold();
                    }}
                    onSaved={async () => {
                        if (!user?.id || !fullscreenSavePost) return;
                        try {
                            const cols = await getCollectionsForPost(user.id, fullscreenSavePost.id);
                            setFullscreenPostSaved(cols.length > 0);
                        } catch {
                            setFullscreenPostSaved(true);
                        }
                    }}
                />
            ) : null}

            {currentStory && currentGroup ? (
                <StoryShareSheet
                    visible={showStoryShareModal}
                    onClose={() => setShowStoryShareModal(false)}
                    userHandle={currentGroup.userHandle}
                    storyId={currentStory.id}
                />
            ) : null}

            {isViewingOwnStory && currentStory && user?.id && user?.handle ? (
                <StoryInsightsSheet
                    visible={showInsightsSheet && Boolean(insightsStoryId || currentStory.id)}
                    onClose={() => {
                        setShowInsightsSheet(false);
                        setInsightsStoryId(null);
                        if (!showInlineReplyComposer) setPaused(false);
                    }}
                    storyId={insightsStoryId || currentStory.id}
                    story={
                        (insightsStoryId
                            ? currentGroup?.stories.find((s) => s.id === insightsStoryId)
                            : null) || currentStory
                    }
                    currentUserId={user.id}
                    currentUserHandle={user.handle}
                    avatarMap={insightsAvatarMap}
                    navigation={navigation}
                    onBeforeNavigate={closeStories}
                    onDelete={() => {
                        const id = insightsStoryId || currentStory.id;
                        if (!id) return;
                        setShowInsightsSheet(false);
                        setDeleteConfirmStoryId(id);
                    }}
                />
            ) : null}

            <ReclipConfirmSheet
                visible={reclipConfirmPost != null}
                onCancel={() => setReclipConfirmPost(null)}
                onConfirm={async () => {
                    const pending = reclipConfirmPost;
                    setReclipConfirmPost(null);
                    if (pending) await applyFullscreenReclip(pending, true);
                }}
            />

            <GazetteerAlertSheet
                visible={deleteConfirmStoryId != null}
                title="Delete from Shorts?"
                message="This removes the Short from Stories 24. Your original newsfeed post stays up."
                icon="alert"
                showCancelButton
                confirmDestructive
                confirmButtonText={deletingStory ? 'Deleting…' : 'Delete'}
                cancelButtonText="Cancel"
                variant="card"
                onConfirm={() => {
                    if (deletingStory) return;
                    void confirmDeleteCurrentStory();
                }}
                onDismiss={() => {
                    if (deletingStory) return;
                    setDeleteConfirmStoryId(null);
                    if (!showInlineReplyComposer) setPaused(false);
                }}
            />
        </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    openingRoot: {
        flex: 1,
        backgroundColor: '#000000',
    },
    followedEmptyRoot: {
        flex: 1,
        backgroundColor: '#000000',
    },
    followedEmptySafe: {
        flex: 1,
    },
    followedEmptyBack: {
        alignSelf: 'flex-end',
        marginTop: ox(8),
        marginRight: ox(16),
        padding: ox(8),
    },
    followedEmptyBody: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: ox(28),
    },
    followedEmptyTitle: {
        color: '#FFFFFF',
        fontSize: ox(22),
        fontWeight: '700',
        textAlign: 'center',
        marginBottom: ox(10),
    },
    followedEmptyCopy: {
        color: 'rgba(255,255,255,0.62)',
        fontSize: ox(15),
        fontWeight: '400',
        lineHeight: ox(22),
        textAlign: 'center',
        marginBottom: ox(28),
        maxWidth: 320,
    },
    followedEmptyCta: {
        minHeight: ox(46),
        paddingHorizontal: ox(28),
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
    },
    followedEmptyCtaText: {
        color: '#111111',
        fontSize: ox(15),
        fontWeight: '700',
    },
    loadingShell: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        gap: ox(16),
    },
    storiesOpeningText: {
        marginTop: ox(8),
        fontSize: ox(14),
        fontWeight: '600',
        color: 'rgba(255,255,255,0.7)',
    },
    stories24HoldSubtext: {
        marginTop: ox(4),
        fontSize: ox(11),
        color: 'rgba(255,255,255,0.35)',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: ox(16),
        ...gazetteerHeader,
    },
    headerTitle: {
        fontSize: ox(20),
        fontWeight: 'bold',
        color: '#FFFFFF',
    },
    storyList: {
        flex: 1,
        padding: ox(16),
    },
    storyItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(12),
        marginBottom: ox(16),
    },
    storyUserName: {
        fontSize: ox(16),
        color: '#FFFFFF',
        fontWeight: '500',
    },
    storyViewerRoot: {
        flex: 1,
        backgroundColor: '#000000',
    },
    storyDismissBackdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: '#000000',
    },
    storyViewer: {
        flex: 1,
        backgroundColor: '#000000',
    },
    storyFrame: {
        position: 'absolute',
        overflow: 'hidden',
        backgroundColor: '#000000',
    },
    mediaLayer: {
        ...StyleSheet.absoluteFill,
        width: '100%',
        height: '100%',
    },
    storyCard: {
        left: 0,
        right: 0,
        borderRadius: 22,
        overflow: 'hidden',
    },
    cubeStage: {
        flex: 1,
        alignSelf: 'stretch',
        width: '100%',
        height: '100%',
        backgroundColor: '#000000',
        overflow: 'hidden',
    },
    /** Text-only media host: flex-fill the cube face (absoluteFill alone can
     *  collapse to content height on Android and leave a black bottom strip). */
    cubeMediaFill: {
        flex: 1,
        alignSelf: 'stretch',
        width: '100%',
        height: '100%',
        minHeight: '100%',
    },
    cubeAdjacentFace: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: '#000000',
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 28,
    },
    cubeAdjacentHandle: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '600',
    },
    profileCardHost: {
        position: 'absolute',
        top: 72,
        left: 16,
        zIndex: 140,
        elevation: 140,
    },
    progressContainer: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 135,
        elevation: 135,
        flexDirection: 'row',
        paddingHorizontal: 12,
        gap: 3,
    },
    headerFadeWrap: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 130,
        elevation: 130,
    },
    headerFadeHidden: {
        opacity: 0,
    },
    progressBarContainer: {
        flex: 1,
        height: 2,
        backgroundColor: 'rgba(255, 255, 255, 0.28)',
        borderRadius: 999,
        overflow: 'hidden',
    },
    progressBar: {
        height: '100%',
        backgroundColor: '#FFFFFF',
        borderRadius: 999,
    },
    storyImage: {
        width: width,
        height: height,
        position: 'absolute',
    },
    storyHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: ox(16),
        paddingTop: ox(40),
    },
    storyHeaderLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(12),
    },
    storyHeaderName: {
        fontSize: ox(16),
        fontWeight: '600',
        color: '#FFFFFF',
    },
    storyHeaderTime: {
        fontSize: ox(14),
        color: '#D1D5DB',
    },
    audienceBadge: {
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.35)',
        backgroundColor: 'rgba(0, 0, 0, 0.45)',
        borderRadius: ox(999),
        paddingHorizontal: ox(6),
        paddingVertical: ox(2),
    },
    audienceBadgeText: {
        fontSize: ox(10),
        fontWeight: '700',
        color: '#FFFFFF',
    },
    storyTextOverlay: {
        position: 'absolute',
        bottom: 100,
        left: 16,
        right: 16,
    },
    storyText: {
        fontSize: ox(18),
        lineHeight: ox(24),
        color: '#FFFFFF',
        fontWeight: '600',
        flexShrink: 1,
        flexWrap: 'wrap',
        width: '100%',
        maxWidth: '100%',
        alignSelf: 'stretch',
        textShadowColor: 'rgba(0, 0, 0, 0.75)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 3,
    },
    mediaTextCard: {
        position: 'absolute',
        left: 16,
        right: 16,
        bottom: 128,
        zIndex: 55,
        maxWidth: 400,
        alignSelf: 'center',
        alignItems: 'center',
    },
    sharedCredit: {
        position: 'absolute',
        bottom: 126,
        alignSelf: 'center',
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
        borderRadius: ox(999),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.25)',
        backgroundColor: 'rgba(0,0,0,0.6)',
        paddingHorizontal: ox(12),
        paddingVertical: ox(6),
        zIndex: 75,
    },
    sharedCreditText: { color: 'rgba(255,255,255,0.9)', fontSize: ox(12) },
    sharedCreditBold: { fontWeight: '700', color: '#fff' },
    storyTextCredit: {
        fontSize: ox(12),
        color: 'rgba(255,255,255,0.9)',
        fontWeight: '700',
        textShadowColor: 'rgba(0, 0, 0, 0.65)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 2,
    },
    sharedAuthorInline: {
        position: 'absolute',
        left: 16,
        right: 16,
        bottom: 128,
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        gap: ox(8),
        zIndex: 24,
    },
    sharedAuthorAvatar: {
        width: ox(20),
        height: ox(20),
        borderRadius: ox(10),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.35)',
    },
    storyActions: {
        position: 'absolute',
        bottom: 40,
        left: 16,
        right: 16,
        flexDirection: 'row',
        justifyContent: 'center',
        gap: ox(32),
        zIndex: 10,
    },
    storyActionsHidden: {
        opacity: 0.25,
    },
    inlineReplyComposer: {
        position: 'absolute',
        left: 12,
        right: 12,
        bottom: 104,
        zIndex: 16,
        borderRadius: ox(14),
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.2)',
        backgroundColor: 'rgba(3, 7, 18, 0.92)',
        padding: ox(8),
    },
    inlineReplyInput: {
        flex: 1,
        backgroundColor: 'rgba(31,41,55,0.95)',
        borderRadius: ox(999),
        paddingHorizontal: ox(12),
        paddingVertical: ox(8),
        color: '#FFFFFF',
        fontSize: ox(14),
        minHeight: ox(36),
    },
    inlineReplyActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
    },
    quickReactionButton: {
        width: ox(34),
        height: ox(34),
        borderRadius: ox(17),
        backgroundColor: 'rgba(31,41,55,0.95)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    quickReactionText: {
        fontSize: ox(14),
    },
    inlineReplyCancelButton: {
        paddingHorizontal: ox(10),
        paddingVertical: ox(7),
        borderRadius: ox(999),
        backgroundColor: '#374151',
        alignItems: 'center',
    },
    inlineReplyCancelText: {
        color: '#FFFFFF',
        fontSize: ox(12),
        fontWeight: '600',
    },
    inlineReplySendButton: {
        paddingHorizontal: ox(12),
        paddingVertical: ox(7),
        borderRadius: ox(999),
        backgroundColor: '#3B82F6',
        alignItems: 'center',
    },
    actionButton: {
        width: ox(48),
        height: ox(48),
        borderRadius: ox(24),
        backgroundColor: 'rgba(0, 0, 0, 0.3)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    tapZoneLeft: {
        position: 'absolute',
        left: 0,
        width: width * 0.35,
        zIndex: 40,
        elevation: 40,
    },
    tapZoneRight: {
        position: 'absolute',
        right: 0,
        width: width * 0.35,
        zIndex: 40,
        elevation: 40,
    },
    storyTagLayer: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 32,
        paddingTop: ox(18),
    },
    storyTagLayerShared: {
        top: ox(72),
        bottom: ox(28),
        left: ox(28),
        right: ox(28),
        paddingTop: ox(16),
        overflow: 'visible',
    },
    storyTagPill: {
        position: 'absolute',
        zIndex: 32,
        transform: [{ translateX: '-50%' }],
        paddingHorizontal: ox(12),
        paddingVertical: ox(6),
        borderRadius: ox(999),
        backgroundColor: 'rgba(255,255,255,0.22)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.4)',
        maxWidth: '70%',
    },
    storyTagPillText: {
        color: '#FFFFFF',
        fontSize: ox(14),
        fontWeight: '700',
        textShadowColor: 'rgba(0,0,0,0.55)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 2,
    },
    storyTextSticker: {
        position: 'absolute',
        zIndex: 30,
        elevation: 30,
        maxWidth: '86%',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'visible',
    },
    storyLocationPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(6),
        maxWidth: '100%',
        paddingHorizontal: ox(12),
        paddingVertical: ox(7),
        borderRadius: ox(8),
        backgroundColor: 'rgba(0,0,0,0.58)',
    },
    storyLocationText: {
        flexShrink: 1,
        color: '#FFFFFF',
        fontSize: ox(14),
        fontWeight: '600',
    },
    storyLinkSticker: {
        position: 'absolute',
        maxWidth: 220,
        borderRadius: ox(10),
        backgroundColor: '#FFFFFF',
        paddingHorizontal: ox(12),
        paddingVertical: ox(8),
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(6),
        shadowColor: '#000',
        shadowOpacity: 0.22,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
        elevation: 5,
        zIndex: 25,
    },
    storyLinkIconTile: {
        width: ox(18),
        height: ox(18),
        alignItems: 'center',
        justifyContent: 'center',
    },
    storyLinkLabel: {
        flexShrink: 1,
        fontSize: ox(14),
        lineHeight: ox(18),
        fontWeight: '600',
        color: '#111111',
    },
    replyModal: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'flex-end',
    },
    replyModalContent: {
        backgroundColor: '#030712',
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        padding: ox(20),
        paddingBottom: ox(40),
    },
    replyModalTitle: {
        fontSize: ox(18),
        fontWeight: 'bold',
        color: '#FFFFFF',
        marginBottom: ox(16),
    },
    replyInput: {
        backgroundColor: '#1F2937',
        borderRadius: ox(12),
        padding: ox(16),
        color: '#FFFFFF',
        fontSize: ox(16),
        minHeight: ox(100),
        textAlignVertical: 'top',
        marginBottom: ox(16),
    },
    replyModalActions: {
        flexDirection: 'row',
        gap: ox(12),
    },
    replyCancelButton: {
        flex: 1,
        padding: ox(12),
        borderRadius: ox(8),
        backgroundColor: '#1F2937',
        alignItems: 'center',
    },
    replyCancelText: {
        color: '#FFFFFF',
        fontSize: ox(16),
        fontWeight: '600',
    },
    replySendButton: {
        flex: 1,
        padding: ox(12),
        borderRadius: ox(8),
        backgroundColor: '#3B82F6',
        alignItems: 'center',
    },
    replySendButtonDisabled: {
        opacity: 0.6,
    },
    replySendText: {
        color: '#FFFFFF',
        fontSize: ox(16),
        fontWeight: '600',
    },
    sheetActionButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(10),
        borderRadius: ox(12),
        borderWidth: 1,
        borderColor: '#374151',
        backgroundColor: '#111827',
        paddingHorizontal: ox(12),
        paddingVertical: ox(12),
        marginBottom: ox(10),
    },
    sheetActionPrimary: {
        backgroundColor: '#3B82F6',
        borderColor: '#3B82F6',
    },
    sheetActionText: {
        color: '#FFFFFF',
        fontSize: ox(14),
        fontWeight: '600',
    },
    sheetActionSecondary: {
        backgroundColor: '#1f2937',
        marginBottom: 0,
    },
    sheetActionTextSecondary: {
        color: '#e5e7eb',
        fontSize: ox(14),
        fontWeight: '600',
    },
    sharedModalSub: {
        color: '#9CA3AF',
        fontSize: ox(14),
        lineHeight: ox(20),
        marginBottom: ox(16),
    },
    sharedModalSubStrong: {
        color: '#F3F4F6',
        fontWeight: '600',
    },
    sharedPostBackdrop: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.8)',
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: ox(20),
    },
    sharedPostCard: {
        width: '100%',
        maxWidth: ox(400),
        borderRadius: ox(16),
        backgroundColor: '#111827',
        borderWidth: 1,
        borderColor: '#1F2937',
        padding: ox(20),
    },
    sharedPostCardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: ox(12),
    },
    sharedPostCardTitle: {
        flex: 1,
        fontSize: ox(18),
        fontWeight: '700',
        color: '#FFFFFF',
        paddingRight: ox(8),
    },
    sharedPostCloseBtn: {
        width: ox(36),
        height: ox(36),
        borderRadius: ox(18),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(255,255,255,0.06)',
    },
    sharedPostLoadingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(10),
        marginBottom: ox(16),
    },
    sheetActionDisabled: {
        opacity: 0.45,
    },
    insightsTabRow: {
        flexDirection: 'row',
        gap: ox(10),
        marginBottom: ox(12),
    },
    insightsTabBtn: {
        flex: 1,
        borderRadius: ox(999),
        borderWidth: 1,
        borderColor: '#374151',
        backgroundColor: '#111827',
        paddingVertical: ox(8),
        alignItems: 'center',
    },
    insightsTabBtnActive: {
        borderColor: '#F8D26A',
        backgroundColor: '#3F2B07',
    },
    insightsTabBtnText: {
        color: '#D1D5DB',
        fontSize: ox(12),
        fontWeight: '700',
    },
    insightsTabBtnTextActive: {
        color: '#F8D26A',
    },
    insightsScroll: {
        maxHeight: 280,
        marginBottom: ox(14),
    },
    insightsScrollContent: {
        gap: ox(8),
    },
    insightRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderRadius: ox(10),
        borderWidth: 1,
        borderColor: '#374151',
        backgroundColor: '#111827',
        paddingHorizontal: ox(12),
        paddingVertical: ox(10),
    },
    insightRowInner: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    insightTextWrap: {
        marginLeft: 10,
        flex: 1,
    },
    insightPrimary: {
        color: '#FFFFFF',
        fontSize: ox(14),
        fontWeight: '700',
    },
    insightSecondary: {
        color: '#9CA3AF',
        fontSize: ox(12),
        marginTop: ox(4),
    },
    insightTertiary: {
        color: '#6B7280',
        fontSize: ox(11),
        marginTop: ox(4),
    },
    emptyInsightsText: {
        color: '#9CA3AF',
        fontSize: ox(13),
        textAlign: 'center',
        paddingVertical: ox(20),
    },
});









