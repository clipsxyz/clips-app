import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useIsFocused } from '@react-navigation/native';
import { useAuth } from '../context/Auth';
import { accountTypeShownForHandle } from '../utils/verifiedBadge';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import { isAbortLikeError } from '../utils/abortSafe';
import {
    View,
    Text,
    StyleSheet,
    Pressable,
    Image,
    Modal,
    Platform,
    BackHandler,
    useWindowDimensions,
    type GestureResponderEvent,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
    Easing,
    runOnJS,
    useAnimatedReaction,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import PromotedBadge from './PromotedBadge.native';
import LinearGradient from 'react-native-linear-gradient';
import { type OnProgressData, type VideoRef } from 'react-native-video';
import type { Post } from '../types';
import { postHasVideoMedia } from '../utils/postMedia';
import { getScenesMediaSlides } from '../utils/scenesMediaNative';
import { applyEditedPostFields, getPostDisplayCaption, getReclipDisplay } from '../utils/feedPostMeta';
import { resolveCommentComposerAccess } from '../utils/commentModeration';
import FeedPostNewsTicker from './FeedPostNewsTicker.native';
import { getAvatarForHandle, setAvatarForHandle } from '../api/users';
import Avatar from './Avatar.native';
import VerifiedBadge from './VerifiedBadge.native';
import FeedLikeThumbsIcon from './FeedLikeThumbsIcon.native';
import FeedRepeatIcon from './FeedRepeatIcon.native';
import SquircleActionItem, { formatRailCount } from './SquircleActionItem';
import FeedShareModal from './FeedShareModal';
import PostCommentsSheet from './PostCommentsSheet';
import PostOverflowMenuModal from './PostOverflowMenuModal';
import DeletePostConfirmSheet from './DeletePostConfirmSheet.native';
import ReclipConfirmSheet from './ReclipConfirmSheet.native';
import FeedDoubleTapLikeBurst, {
    FEED_LIKE_LOCATION_BURST_MS,
} from './FeedDoubleTapLikeBurst.native';
import SavePostModal from './SavePostModal.native';
import ScenesFooterBar from './ScenesFooterBar.native';
/** Match feed card double-tap window (FeedScreen uses 260ms). */
const SCENES_DOUBLE_TAP_MS = 260;
import QRCodeModal from './QRCodeModal.native';
import EditPostModal from './EditPostModal.native';
import CreateGroupModal from './CreateGroupModal.native';
import PickGroupToInviteFeedUserModal from './PickGroupToInviteFeedUserModal.native';
import ScenesMediaPlayer, { ScenesMediaProgressBar } from './ScenesMediaPlayer.native';
import { fitContainBox, intrinsicRatio } from '../utils/mediaAspectRatio';
import { getCollectionsForPost } from '../api/collections';
import { updatePost as apiUpdatePost } from '../api/client';
import { buildShareablePostUrl } from '../utils/shareUrls';
import {
    getGlobalVideoMutedNative,
    getGlobalVideoMutedNativeSync,
    setGlobalVideoMutedNative,
    subscribeGlobalVideoMuted,
} from '../utils/globalVideoMuteNative';
import { setActiveFeedVideoPostId } from '../utils/feedActiveVideoNative';
import { setScenesViewerActive } from '../utils/scenesViewerActiveNative';
import {
    toggleLike,
    toggleFollowForPost,
    reclipPost,
    unreclipPost,
    setReclipState,
    deletePost,
} from '../api/posts';
import { blockUser } from '../api/messages';
import {
    blockFeedAuthorMobile,
    hideFeedPostMobile,
    markNotInterestedFeedPostMobile,
    muteFeedAuthorMobile,
} from '../utils/feedContentPrefsMobile';
import {
    hasPostNotificationsPrefMobile,
    markFeedPostArchivedMobile,
    setPostNotificationsPrefMobile,
} from '../utils/feedEngagementPrefsMobile';
import { parseStoryMentionParts } from '../utils/storyMentionParts';
import {
    hasPendingFollowRequest,
    isProfilePrivate,
} from '../api/privacy';
import InboxStyleShortsRail from './InboxStyleShortsRail.native';
import ShortsRailCollapseChrome, {
    SHORTS_RAIL_SLOT_HEIGHT,
} from './ShortsRailCollapseChrome.native';
import AddToStorySheet from './AddToStorySheet.native';
import {
    buildStories24RailItems,
    buildStories24StoryNavParams,
    consumeStories24RailReturn,
    isStories24AddYoursHandle,
    normalizeStories24Handle,
    orderStories24RailItems,
    persistStories24RailOpenHandle,
    reviveStoryRingsForRailItems,
    takeStories24RailReturnSync,
    STORIES24_RAIL_RETURN_KEY,
    type Stories24RailItem,
} from '../utils/stories24Rail';
import { fetchPaidDelivery, placeSponsoredStory, recordPaidReach } from '../utils/paidFeedSlots';

/** Match web ScenesModal: post shrinks to the top 40%, comments fill the rest. */
const COMMENTS_MEDIA_MS = 640;
const COMMENTS_MEDIA_EASE = Easing.bezier(0.16, 1, 0.3, 1);
const COMMENTS_PREVIEW_RATIO = 0.35;
const COMMENTS_MEDIA_RADIUS = 20;
/** Extra below safe-area + rail slot used as slide-out distance. */
const SHORTS_RAIL_SHEET_SLIDE_EXTRA = SHORTS_RAIL_SLOT_HEIGHT + 32;

export type ScenesViewerProps = {
    posts: Post[];
    initialPostId: string;
    initialVideoTime?: number;
    initialMuted?: boolean;
    feedLabel?: string;
    viewerUserId: string;
    viewerHandle?: string;
    /** Auth profile photo — required for own posts (handle map often has no entry yet). */
    viewerAvatarUrl?: string;
    onClose: (savedTime?: number, postId?: string, mutedState?: boolean) => void;
    onVisitProfile: (handle: string) => void;
    onPostsChange?: (posts: Post[]) => void;
    navigation?: { navigate: (route: string, params?: object) => void };
    onBoost?: () => void;
};

export default function ScenesViewer({
    posts: postsProp,
    initialPostId,
    initialVideoTime,
    initialMuted,
    feedLabel: _feedLabel,
    viewerUserId,
    viewerHandle,
    viewerAvatarUrl,
    onClose,
    onVisitProfile,
    onPostsChange,
    navigation,
    onBoost,
}: ScenesViewerProps) {
    const { user } = useAuth();
    const insets = useSafeAreaInsets();
    const isViewerFocused = useIsFocused();
    // Reactive (not Dimensions.get) so the media viewport tracks rotation/resize.
    const { width: windowWidth, height: windowHeight } = useWindowDimensions();
    const mediaHeightSv = useSharedValue(windowHeight);
    /** 0 = fullscreen post, 1 = comments open (post pinned to the top 40%). */
    const commentsProgressSv = useSharedValue(0);
    const commentsPreviewSv = useSharedValue(Math.round(windowHeight * COMMENTS_PREVIEW_RATIO));
    /** Full viewer height captured while comments are closed, so the keyboard
     * resize does not recompute the split. */
    const stageHeightSv = useSharedValue(windowHeight);
    /** 0 = Shorts overlay sheet off-screen above; 1 = fully down. Media never resizes. */
    const shortsRailSheetSv = useSharedValue(0);
    const [shortsRailMounted, setShortsRailMounted] = useState(false);
    /** Fitted media height for the active slide, kept in a ref so effects declared
     * before the slide memo can restore to it (see the comments-close effect). */
    const activeFittedHeightRef = useRef(windowHeight);

    // Keep handle→avatar map warm so own + other chrome can resolve the photo.
    useEffect(() => {
        if (viewerHandle && viewerAvatarUrl) {
            setAvatarForHandle(viewerHandle, viewerAvatarUrl);
        }
    }, [viewerHandle, viewerAvatarUrl]);

    // Android Video surfaces ignore overflow clipping — drive the player height explicitly
    // so the MP4 actually becomes a Reels-style mini viewport above the sheet.
    const [mediaViewportHeight, setMediaViewportHeight] = useState(windowHeight);
    const [mediaCornerRadius, setMediaCornerRadius] = useState(0);
    const posts = useMemo(() => {
        const filtered = postsProp.filter(postHasVideoMedia);
        if (filtered.length > 0) return filtered;
        // Keep the tapped post playable even if filter missed (bad mediaType / URL).
        const initial = postsProp.find((p) => p.id === initialPostId);
        return initial ? [initial] : [];
    }, [initialPostId, postsProp]);

    const initialIndex = Math.max(0, posts.findIndex((p) => p.id === initialPostId));
    const [activeIndex, setActiveIndex] = useState(initialIndex);
    const [reclipConfirmOpen, setReclipConfirmOpen] = useState(false);
    const reducedMotion = useReducedMotion();
    const reclipRotate = useSharedValue(0);
    const [muted, setMuted] = useState(() => initialMuted ?? getGlobalVideoMutedNativeSync());
    const [paused, setPaused] = useState(false);
    const [progress, setProgress] = useState(0);
    const [commentsOpen, setCommentsOpen] = useState(false);
    /** Stays mounted through the close animation so the sheet can slide down. */
    const [commentsMounted, setCommentsMounted] = useState(false);
    /** Frozen when comments open so the keyboard cannot pull this hole up over the video. */
    const [commentsPreviewHeight, setCommentsPreviewHeight] = useState(() =>
        Math.max(1, Math.round(windowHeight * COMMENTS_PREVIEW_RATIO)),
    );
    const [sharePost, setSharePost] = useState<Post | null>(null);
    const [burstAt, setBurstAt] = useState<{ x: number; y: number } | null>(null);
    const [burstKey, setBurstKey] = useState(0);
    const burstClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [saveModalOpen, setSaveModalOpen] = useState(false);
    const [isSaved, setIsSaved] = useState(false);
    const [dismissPull, setDismissPull] = useState(0);
    const [mediaSlideProgress, setMediaSlideProgress] = useState(0);
    const [mediaSlideIndex, setMediaSlideIndex] = useState(0);
    const [overflowVisible, setOverflowVisible] = useState(false);
    const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
    const [overflowNotify, setOverflowNotify] = useState(false);
    const [hasPendingRequest, setHasPendingRequest] = useState(false);
    const [qrPost, setQrPost] = useState<Post | null>(null);
    const [editPost, setEditPost] = useState<Post | null>(null);
    const [createGroupOpen, setCreateGroupOpen] = useState(false);
    const [inviteGroupHandle, setInviteGroupHandle] = useState<string | null>(null);
    const [stories24Items, setStories24Items] = useState<Stories24RailItem[]>([]);
    const [shortsRailOpen, setShortsRailOpen] = useState(false);
    const [addToStoryOpen, setAddToStoryOpen] = useState(false);
    const sponsoredStoryHoldRef = useRef<Stories24RailItem | null>(null);
    const postsRef = useRef(posts);
    const activeIndexRef = useRef(activeIndex);
    activeIndexRef.current = activeIndex;
    postsRef.current = posts;
    const videoRef = useRef<VideoRef>(null);
    const currentTimeRef = useRef(0);
    const timesByPostId = useRef<Map<string, number>>(new Map());
    const didSeekInitialRef = useRef(false);
    const commentsOpenRef = useRef(false);
    commentsOpenRef.current = commentsMounted;
    const lastMediaTapRef = useRef(0);
    const singleMediaTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const activePost = posts[activeIndex];
    const caption = activePost ? getPostDisplayCaption(activePost) : '';

    const patchPost = useCallback(
        (postId: string, patch: Partial<Post> | ((p: Post) => Post)) => {
            const next = postsProp.map((p) => {
                if (String(p.id) !== String(postId)) return p;
                return typeof patch === 'function' ? patch(p) : { ...p, ...patch };
            });
            onPostsChange?.(next);
        },
        [onPostsChange, postsProp],
    );

    useEffect(() => {
        // Kill any feed ExoPlayer still under this fullScreenModal (focus blur is unreliable).
        setActiveFeedVideoPostId(null);
        setScenesViewerActive(true);
        return () => {
            setScenesViewerActive(false);
        };
    }, []);

    const reloadScenesShortsRail = useCallback(() => {
        if (!user?.id) {
            setStories24Items([]);
            return;
        }
        const requestUserId = user.id;
        void (async () => {
            const items = await buildStories24RailItems(
                requestUserId,
                user.handle,
                user.avatarUrl,
                'following',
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
                /* Organic rail still shows when delivery is unavailable. */
            }
            const next = sponsored ? placeSponsoredStory(items, sponsored) : items;
            reviveStoryRingsForRailItems(next);
            setStories24Items(next);
        })();
    }, [user?.id, user?.handle, user?.avatarUrl]);

    useEffect(() => {
        reloadScenesShortsRail();
    }, [reloadScenesShortsRail]);

    useEffect(() => {
        if (!isViewerFocused) return;
        const sync = takeStories24RailReturnSync();
        if (sync) {
            setShortsRailOpen(true);
            void AsyncStorage.removeItem(STORIES24_RAIL_RETURN_KEY).catch(() => {});
            return;
        }
        let active = true;
        void consumeStories24RailReturn().then((payload) => {
            if (!active || !payload) return;
            setShortsRailOpen(true);
        });
        return () => {
            active = false;
        };
    }, [isViewerFocused]);

    const shortsRailCount = useMemo(
        () =>
            stories24Items.filter(
                (item) => item.handle && !isStories24AddYoursHandle(item.handle),
            ).length,
        [stories24Items],
    );

    const openStoryFromScenesRail = useCallback(
        (item: Stories24RailItem, railHandles: string[]) => {
            if (isStories24AddYoursHandle(item.handle)) return;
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
            void persistStories24RailOpenHandle(item.handle);
            navigation?.navigate('Stories', buildStories24StoryNavParams(item, railHandles));
        },
        [navigation, user?.handle],
    );

    useEffect(() => {
        let mounted = true;
        void getGlobalVideoMutedNative().then((m) => {
            if (mounted) setMuted(m);
        });
        return subscribeGlobalVideoMuted((m) => {
            if (mounted) setMuted(m);
        });
    }, []);

    useEffect(() => {
        if (initialVideoTime != null && initialVideoTime > 0) {
            timesByPostId.current.set(initialPostId, initialVideoTime);
        }
    }, [initialPostId, initialVideoTime]);

    useEffect(() => {
        didSeekInitialRef.current = false;
        setProgress(0);
        setMediaSlideProgress(0);
        setMediaSlideIndex(0);
        setPaused(false);
        lastMediaTapRef.current = 0;
        if (singleMediaTapTimerRef.current) {
            clearTimeout(singleMediaTapTimerRef.current);
            singleMediaTapTimerRef.current = null;
        }
    }, [activePost?.id]);

    useEffect(() => {
        if (commentsOpen) return;
        stageHeightSv.value = windowHeight;
        commentsPreviewSv.value = Math.max(1, Math.round(windowHeight * COMMENTS_PREVIEW_RATIO));
    }, [commentsOpen, commentsPreviewSv, stageHeightSv, windowHeight]);

    useEffect(() => {
        if (commentsOpen) {
            // Keep the video where it opened. adjustResize shortens the window; the dock is pinned to that bottom.
            const preview = Math.max(1, Math.round(stageHeightSv.value * COMMENTS_PREVIEW_RATIO));
            commentsPreviewSv.value = preview;
            commentsProgressSv.value = withTiming(1, {
                duration: COMMENTS_MEDIA_MS,
                easing: COMMENTS_MEDIA_EASE,
            });
            mediaHeightSv.value = withTiming(preview, {
                duration: COMMENTS_MEDIA_MS,
                easing: COMMENTS_MEDIA_EASE,
            });
            return;
        }
        commentsProgressSv.value = withTiming(0, {
            duration: COMMENTS_MEDIA_MS,
            easing: COMMENTS_MEDIA_EASE,
        });
        // Restore to the ACTIVE slide's fitted height, not blindly to the full
        // window: a landscape post must not re-expand into a portrait viewport
        // when the comments sheet closes.
        mediaHeightSv.value = withTiming(activeFittedHeightRef.current, {
            duration: COMMENTS_MEDIA_MS,
            easing: COMMENTS_MEDIA_EASE,
        });
    }, [commentsOpen, commentsPreviewSv, commentsProgressSv, mediaHeightSv, stageHeightSv]);

    const applyMediaFrame = useCallback((h: number, r: number) => {
        const nextH = Math.max(1, Math.round(h));
        const nextR = Math.max(0, Math.round(r));
        setMediaViewportHeight((prev) => (prev === nextH ? prev : nextH));
        setMediaCornerRadius((prev) => (prev === nextR ? prev : nextR));
    }, []);

    useAnimatedReaction(
        () => ({
            h: Math.round(mediaHeightSv.value),
            r: Math.round(commentsProgressSv.value * COMMENTS_MEDIA_RADIUS),
        }),
        (next, prev) => {
            if (!prev || next.h !== prev.h || next.r !== prev.r) {
                runOnJS(applyMediaFrame)(next.h, next.r);
            }
        },
        [applyMediaFrame],
    );

    const mediaLayerAnimStyle = useAnimatedStyle(() => {
        const comments = commentsProgressSv.value;
        if (comments > 0.01) {
            const centeredTop = Math.max(0, (stageHeightSv.value - mediaHeightSv.value) / 2);
            return {
                height: mediaHeightSv.value,
                top: centeredTop * (1 - comments),
                borderRadius: comments * COMMENTS_MEDIA_RADIUS,
            };
        }
        const centeredTop = Math.max(0, (stageHeightSv.value - mediaHeightSv.value) / 2);
        return {
            height: mediaHeightSv.value,
            top: centeredTop,
            borderRadius: 0,
        };
    });

    const activeMediaSlides = useMemo(
        () => (activePost ? getScenesMediaSlides(activePost) : []),
        [activePost],
    );

    /**
     * Dynamic viewport adaptation: the media layer's height is the ACTIVE slide's
     * aspect-fitted height, recomputed whenever the user pages to a post (or slide)
     * with a different orientation. Portrait 9:16 gets a tall frame, landscape 16:9
     * a short widescreen frame, unknown dimensions keep the full window (the player
     * letterboxes internally with `contain` once `naturalSize` lands).
     */
    const activeSlideForFit =
        activeMediaSlides[mediaSlideIndex] ?? activeMediaSlides[0] ?? null;
    const activeFittedHeight = useMemo(() => {
        const w = activeSlideForFit?.width;
        const h = activeSlideForFit?.height;
        if (intrinsicRatio(w, h) == null) return windowHeight;
        return Math.max(1, Math.round(fitContainBox(windowWidth, windowHeight, w, h).height));
    }, [activeSlideForFit?.width, activeSlideForFit?.height, windowWidth, windowHeight]);
    activeFittedHeightRef.current = activeFittedHeight;

    useEffect(() => {
        if (commentsOpen) return;
        // Fullscreen media keeps its fitted height; Shorts opens as an overlay sheet.
        mediaHeightSv.value = withTiming(activeFittedHeight, {
            duration: 260,
            easing: COMMENTS_MEDIA_EASE,
        });
    }, [activeFittedHeight, commentsOpen, mediaHeightSv]);

    const mediaChromeAnimStyle = useAnimatedStyle(() => {
        const comments = commentsProgressSv.value;
        return {
            top: 0,
            paddingTop: insets.top,
            opacity: comments > 0.01 ? 1 - comments : 1,
        };
    });

    useEffect(() => {
        if (commentsMounted) {
            setShortsRailOpen(false);
        }
    }, [commentsMounted]);

    useEffect(() => {
        const shouldShow = shortsRailOpen && !commentsMounted;
        if (shouldShow) {
            setShortsRailMounted(true);
            shortsRailSheetSv.value = 0;
            shortsRailSheetSv.value = withTiming(1, {
                duration: 280,
                easing: COMMENTS_MEDIA_EASE,
            });
            return;
        }
        shortsRailSheetSv.value = withTiming(
            0,
            { duration: 220, easing: COMMENTS_MEDIA_EASE },
            (finished) => {
                if (finished) runOnJS(setShortsRailMounted)(false);
            },
        );
    }, [shortsRailOpen, commentsMounted, shortsRailSheetSv]);

    const shortsRailSheetStyle = useAnimatedStyle(() => {
        const t = shortsRailSheetSv.value;
        const slide = SHORTS_RAIL_SHEET_SLIDE_EXTRA + insets.top;
        return {
            transform: [{ translateY: (1 - t) * -slide }],
        };
    });

    useEffect(() => {
        if (!activePost?.id) {
            setIsSaved(false);
            return;
        }
        let cancelled = false;
        void getCollectionsForPost(viewerUserId, activePost.id).then((cols) => {
            if (!cancelled) setIsSaved(cols.length > 0);
        });
        return () => {
            cancelled = true;
        };
    }, [activePost?.id, viewerUserId]);

    useEffect(() => {
        const pendingHandle =
            activePost?.isReclipped && activePost.originalUserHandle
                ? activePost.originalUserHandle
                : activePost?.userHandle;
        if (!activePost?.id || !viewerHandle || !pendingHandle || viewerHandle === pendingHandle) {
            setHasPendingRequest(false);
            return;
        }
        setHasPendingRequest(
            isProfilePrivate(pendingHandle) &&
                hasPendingFollowRequest(viewerHandle, pendingHandle),
        );
    }, [activePost?.id, activePost?.userHandle, activePost?.originalUserHandle, activePost?.isReclipped, viewerHandle]);

    useEffect(() => {
        if (!overflowVisible || !activePost?.id) return;
        let cancelled = false;
        void hasPostNotificationsPrefMobile(viewerUserId, activePost.id).then((on) => {
            if (!cancelled) setOverflowNotify(on);
        });
        return () => {
            cancelled = true;
        };
    }, [activePost?.id, overflowVisible, viewerUserId]);

    const toggleMute = useCallback(() => {
        const next = !muted;
        setMuted(next);
        void setGlobalVideoMutedNative(next);
    }, [muted]);

    const handleBack = useCallback(() => {
        const post = posts[activeIndex];
        if (post) {
            onClose(currentTimeRef.current, post.id, muted);
        } else {
            onClose();
        }
    }, [activeIndex, muted, onClose, posts]);

    const goToPost = useCallback((nextIndex: number) => {
        if (nextIndex < 0 || nextIndex >= posts.length) return;
        setActiveIndex((prev) => {
            if (prev === nextIndex) return prev;
            const prevPost = postsRef.current[prev];
            if (prevPost) {
                timesByPostId.current.set(prevPost.id, currentTimeRef.current);
            }
            didSeekInitialRef.current = false;
            setProgress(0);
            setMediaSlideProgress(0);
            setMediaSlideIndex(0);
            setPaused(false);
            return nextIndex;
        });
    }, [posts.length]);

    const onVideoLoad = useCallback(() => {
        if (!activePost) return;

        if (didSeekInitialRef.current) return;
        const t =
            activeIndex === initialIndex
                ? (initialVideoTime ?? timesByPostId.current.get(activePost.id) ?? 0)
                : (timesByPostId.current.get(activePost.id) ?? 0);
        if (t > 0) {
            videoRef.current?.seek(t);
            currentTimeRef.current = t;
        }
        didSeekInitialRef.current = true;
    }, [activeIndex, activePost, initialIndex, initialVideoTime]);

    const onVideoProgress = useCallback((e: OnProgressData) => {
        currentTimeRef.current = e.currentTime;
        if (e.seekableDuration > 0) {
            const p = e.currentTime / e.seekableDuration;
            setProgress(p);
            setMediaSlideProgress(p);
        }
    }, []);

    const openComments = useCallback(() => {
        setShortsRailOpen(false);
        setCommentsPreviewHeight(
            Math.max(1, Math.round(stageHeightSv.value * COMMENTS_PREVIEW_RATIO)),
        );
        setCommentsMounted(true);
        setCommentsOpen(true);
    }, [stageHeightSv]);

    const closeComments = useCallback(() => {
        setCommentsOpen(false);
    }, []);

    useEffect(() => {
        if (commentsOpen || !commentsMounted) return undefined;
        const t = setTimeout(() => setCommentsMounted(false), COMMENTS_MEDIA_MS);
        return () => clearTimeout(t);
    }, [commentsMounted, commentsOpen]);

    useEffect(() => {
        if (!commentsMounted) return undefined;
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            if (commentsOpen) closeComments();
            return true;
        });
        return () => sub.remove();
    }, [closeComments, commentsMounted, commentsOpen]);

    const handleLike = useCallback(async () => {
        if (!activePost) return;
        const nextLiked = !activePost.userLiked;
        const nextLikes = Math.max(0, activePost.stats.likes + (nextLiked ? 1 : -1));
        patchPost(activePost.id, {
            userLiked: nextLiked,
            stats: { ...activePost.stats, likes: nextLikes },
        });
        try {
            const updated = await toggleLike(viewerUserId, activePost.id, activePost);
            // Merge only engagement fields — never replace the whole post (mock/demo
            // toggles can return a thin shape and drop mediaUrl → jumps to next Scene).
            patchPost(activePost.id, (p) => ({
                ...p,
                userLiked: updated.userLiked ?? nextLiked,
                stats: {
                    ...p.stats,
                    likes: Math.max(
                        0,
                        typeof updated.stats?.likes === 'number' ? updated.stats.likes : nextLikes,
                    ),
                },
            }));
        } catch {
            patchPost(activePost.id, {
                userLiked: activePost.userLiked,
                stats: activePost.stats,
            });
        }
    }, [activePost, patchPost, viewerUserId]);

    const handleFollow = useCallback(async () => {
        if (!activePost || !viewerHandle) return;
        try {
            const { profileHandle: followHandle } = getReclipDisplay(activePost, viewerHandle);
            const updated = await toggleFollowForPost(
                viewerUserId,
                activePost.id,
                followHandle,
                viewerHandle,
            );
            const nextFollowing = updated?.isFollowing === true;
            const handleLower = String(followHandle || '')
                .trim()
                .toLowerCase();
            // Author-level follow; merge flags only so video posts stay in the Scenes list.
            const next = postsProp.map((p) => {
                const sameAuthor =
                    String(p.userHandle || '').trim().toLowerCase() === handleLower;
                const sameOriginal =
                    String(p.originalUserHandle || '').trim().toLowerCase() === handleLower;
                if (!sameAuthor && !sameOriginal) return p;
                return {
                    ...p,
                    ...(sameAuthor ? { isFollowing: nextFollowing } : {}),
                    ...(sameOriginal ? { originalAuthorIsFollowing: nextFollowing } : {}),
                };
            });
            onPostsChange?.(next);
            setHasPendingRequest(
                !nextFollowing &&
                    isProfilePrivate(followHandle) &&
                    hasPendingFollowRequest(viewerHandle, followHandle),
            );
        } catch (err) {
            console.warn('Follow failed in Scenes:', err);
        }
    }, [activePost, onPostsChange, postsProp, viewerHandle, viewerUserId]);

    const handleReclip = useCallback(async () => {
        if (!activePost) return;
        if (!viewerHandle || !viewerUserId || viewerUserId === 'anon') {
            gazetteerAlert('Sign in required', 'Log in to reclip this post.');
            return;
        }
        const norm = (h?: string) => String(h || '').trim().toLowerCase();
        const sourceHandle =
            activePost.isReclipped && activePost.originalUserHandle
                ? activePost.originalUserHandle
                : activePost.userHandle;
        if (norm(activePost.userHandle) === norm(viewerHandle) || norm(sourceHandle) === norm(viewerHandle)) {
            gazetteerAlert('Cannot reclip', "You can't reclip your own post.");
            return;
        }
        if (!activePost.userReclipped) {
            setReclipConfirmOpen(true);
            return;
        }
        if (!reducedMotion) {
            reclipRotate.value = 0;
            reclipRotate.value = withTiming(-180, { duration: 420 }, (finished) => {
                if (finished) reclipRotate.value = 0;
            });
        } else {
            reclipRotate.value = 0;
        }
        const prevReclips = activePost.stats.reclips;
        const nextActive = false;
        const nextReclips = Math.max(0, prevReclips - 1);
        setReclipState(viewerUserId, activePost.id, nextActive);
        patchPost(activePost.id, {
            userReclipped: nextActive,
            stats: { ...activePost.stats, reclips: nextReclips },
        });
        try {
            const result = await unreclipPost(viewerUserId, activePost.id, viewerHandle);
            patchPost(activePost.id, {
                stats: {
                    ...activePost.stats,
                    reclips:
                        typeof result.originalPost.stats?.reclips === 'number'
                            ? result.originalPost.stats.reclips
                            : nextReclips,
                },
                userReclipped: false,
            });
        } catch (err) {
            console.warn('Unreclip failed in Scenes:', err);
            setReclipState(viewerUserId, activePost.id, true);
            reclipRotate.value = 0;
            patchPost(activePost.id, {
                userReclipped: true,
                stats: { ...activePost.stats, reclips: prevReclips },
            });
            const message = isAbortLikeError(err)
                ? 'The reclip did not finish. Check your connection and try again.'
                : err instanceof Error && err.message
                  ? err.message
                  : 'Could not undo reclip. Try again.';
            gazetteerAlert('Undo reclip failed', message);
        }
    }, [activePost, patchPost, reclipRotate, reducedMotion, viewerHandle, viewerUserId]);

    const confirmScenesReclip = useCallback(async () => {
        if (!activePost || !viewerHandle || !viewerUserId || viewerUserId === 'anon') return;
        setReclipConfirmOpen(false);
        reclipRotate.value = 0;
        const prevReclips = activePost.stats.reclips;
        const nextReclips = Math.max(0, prevReclips + 1);
        setReclipState(viewerUserId, activePost.id, true);
        patchPost(activePost.id, {
            userReclipped: true,
            stats: { ...activePost.stats, reclips: nextReclips },
        });
        try {
            const result = await reclipPost(viewerUserId, activePost.id, viewerHandle);
            if (result.originalPost && String(result.originalPost.id) === String(activePost.id)) {
                patchPost(activePost.id, {
                    ...result.originalPost,
                    userReclipped: true,
                });
            } else if (result.originalPost) {
                patchPost(activePost.id, {
                    stats: { ...activePost.stats, reclips: result.originalPost.stats.reclips },
                    userReclipped: true,
                });
            }
        } catch (err) {
            console.warn('Reclip failed in Scenes:', err);
            setReclipState(viewerUserId, activePost.id, false);
            reclipRotate.value = 0;
            patchPost(activePost.id, {
                userReclipped: false,
                stats: { ...activePost.stats, reclips: prevReclips },
            });
            const message = isAbortLikeError(err)
                ? 'The reclip did not finish. Check your connection and try again.'
                : err instanceof Error && err.message
                  ? err.message
                  : 'Could not reclip this post. Try again.';
            gazetteerAlert('Reclip failed', message);
        }
    }, [activePost, patchPost, reclipRotate, viewerHandle, viewerUserId]);

    const reclipSpinStyle = useAnimatedStyle(() => ({
        transform: [{ rotate: `${reclipRotate.value}deg` }],
    }));

    useEffect(() => {
        reclipRotate.value = 0;
    }, [activePost?.id, reclipRotate]);

    const isTextOnlyPost = useMemo(() => {
        if (!activePost) return false;
        return (
            !activePost.mediaUrl &&
            !(activePost.mediaItems && activePost.mediaItems.length > 0) &&
            Boolean(activePost.text?.trim())
        );
    }, [activePost]);

    const handleSingleTapPause = useCallback(() => {
        const slide = activeMediaSlides[mediaSlideIndex];
        if (slide?.type === 'video' || postHasVideoMedia(activePost)) {
            setPaused((p) => !p);
        }
    }, [activeMediaSlides, activePost, mediaSlideIndex]);

    const fireDoubleTapLikeAt = useCallback(
        (pageX: number, pageY: number) => {
            if (isTextOnlyPost) return;
            setBurstAt({ x: pageX, y: pageY });
            setBurstKey((k) => k + 1);
            // Play once: clear on a timer (feed parity) instead of an inline onDone
            // callback whose identity changes every render and restarts the animation.
            if (burstClearTimerRef.current) clearTimeout(burstClearTimerRef.current);
            burstClearTimerRef.current = setTimeout(() => {
                setBurstAt(null);
                burstClearTimerRef.current = null;
            }, FEED_LIKE_LOCATION_BURST_MS + 80);
            if (!activePost?.userLiked) {
                void handleLike();
            }
        },
        [activePost?.userLiked, handleLike, isTextOnlyPost],
    );

    const handleMediaPress = useCallback(
        (event?: GestureResponderEvent) => {
            if (isTextOnlyPost) return;

            const now = Date.now();
            if (now - lastMediaTapRef.current <= SCENES_DOUBLE_TAP_MS) {
                if (singleMediaTapTimerRef.current) {
                    clearTimeout(singleMediaTapTimerRef.current);
                    singleMediaTapTimerRef.current = null;
                }
                lastMediaTapRef.current = 0;
                const ne = event?.nativeEvent;
                const pageX = typeof ne?.pageX === 'number' ? ne.pageX : windowWidth / 2;
                const pageY = typeof ne?.pageY === 'number' ? ne.pageY : windowHeight / 2;
                fireDoubleTapLikeAt(pageX, pageY);
                return;
            }

            lastMediaTapRef.current = now;
            if (singleMediaTapTimerRef.current) {
                clearTimeout(singleMediaTapTimerRef.current);
            }
            singleMediaTapTimerRef.current = setTimeout(() => {
                handleSingleTapPause();
                singleMediaTapTimerRef.current = null;
            }, SCENES_DOUBLE_TAP_MS + 20);
        },
        [fireDoubleTapLikeAt, handleSingleTapPause, isTextOnlyPost, windowHeight, windowWidth],
    );

    useEffect(() => {
        return () => {
            if (singleMediaTapTimerRef.current) {
                clearTimeout(singleMediaTapTimerRef.current);
            }
            if (burstClearTimerRef.current) {
                clearTimeout(burstClearTimerRef.current);
            }
        };
    }, []);

    const onVerticalPanUpdate = useCallback(
        (translationY: number) => {
            if (commentsOpenRef.current) return;
            if (translationY > 0 && activeIndexRef.current === 0) {
                setDismissPull(Math.min(translationY, windowHeight * 0.45));
            }
        },
        [windowHeight],
    );

    const onVerticalPanEnd = useCallback(
        (translationY: number) => {
            setDismissPull(0);
            if (commentsOpenRef.current) return;
            const threshold = windowHeight * 0.12;
            const idx = activeIndexRef.current;

            if (postsRef.current.length > 1) {
                if (idx === 0 && translationY > threshold) {
                    handleBack();
                    return;
                }
                if (translationY < -threshold && idx < postsRef.current.length - 1) {
                    goToPost(idx + 1);
                } else if (translationY > threshold && idx > 0) {
                    goToPost(idx - 1);
                }
                return;
            }

            if (translationY > threshold) {
                handleBack();
            }
        },
        [goToPost, handleBack, windowHeight],
    );

    const mediaGestures = useMemo(
        () =>
            Gesture.Pan()
                .activeOffsetY([-12, 12])
                .failOffsetX([-24, 24])
                .onUpdate((e) => {
                    runOnJS(onVerticalPanUpdate)(e.translationY);
                })
                .onEnd((e) => {
                    runOnJS(onVerticalPanEnd)(e.translationY);
                }),
        [onVerticalPanEnd, onVerticalPanUpdate],
    );

    if (!posts.length || !activePost) {
        return (
            <View style={styles.root}>
                <Pressable
                    style={[styles.backBtn, { top: insets.top + 8 }]}
                    onPress={() => onClose(0, initialPostId, muted)}
                >
                    <Icon name="chevron-back" size={20} color="#FFFFFF" />
                </Pressable>
                <Text style={styles.emptyScenesText}>No playable video for this post.</Text>
            </View>
        );
    }

    const { isReclip, profileHandle, displayHandle, authorFollowing } = getReclipDisplay(activePost, viewerHandle);
    const reclipperLabel = String(activePost.userHandle || '').replace(/^@/, '').trim();
    const reclipperAvatar = activePost.avatarUrl;
    const isOwn =
        !!viewerHandle &&
        viewerHandle.replace(/^@/, '').trim().toLowerCase() ===
            activePost.userHandle.replace(/^@/, '').trim().toLowerCase();
    const commentAccess = resolveCommentComposerAccess(activePost, {
        id: viewerUserId,
        handle: viewerHandle,
    });
    const isOwnOriginal =
        !!viewerHandle &&
        !!activePost.originalUserHandle &&
        viewerHandle.replace(/^@/, '').trim().toLowerCase() ===
            activePost.originalUserHandle.replace(/^@/, '').trim().toLowerCase();
    const canReclip = Boolean(viewerHandle && !isOwn && !isOwnOriginal);
    const authorIsViewer =
        !!viewerHandle &&
        viewerHandle.replace(/^@/, '').trim().toLowerCase() ===
            profileHandle.replace(/^@/, '').trim().toLowerCase();
    const authorAvatarSrc = isReclip
        ? activePost.originalUserAvatarUrl || getAvatarForHandle(profileHandle)
        : isOwn
          ? viewerAvatarUrl || getAvatarForHandle(profileHandle) || getAvatarForHandle(viewerHandle)
          : getAvatarForHandle(profileHandle);
    const dismissOpacity = Math.max(0.55, 1 - dismissPull / (windowHeight * 0.45));
    const captionLong = caption.length > 50;

    const renderCaptionMentions = (text: string) => {
        const parts = parseStoryMentionParts(text);
        return parts.map((part, i) =>
            part.type === 'mention' ? (
                <Text
                    key={`m-${i}`}
                    style={styles.captionMention}
                    onPress={() => onVisitProfile(`@${part.value}`)}
                >
                    @{part.value}
                </Text>
            ) : (
                <Text key={`t-${i}`}>{part.value}</Text>
            ),
        );
    };

    const showSegmentedProgress =
        activeMediaSlides.length > 1 ||
        activeMediaSlides.some((s) => s.type === 'video' || s.type === 'text');

    return (
        <GestureHandlerRootView style={styles.root}>
            <View
                style={[
                    styles.rootInner,
                    {
                        transform: [{ translateY: dismissPull }],
                        opacity: dismissPull > 0 ? dismissOpacity : 1,
                    },
                ]}
            >
                    <Animated.View style={[styles.mediaLayer, mediaLayerAnimStyle]}>
                        <GestureDetector gesture={mediaGestures}>
                            <View
                                style={[
                                    styles.mediaGestureHost,
                                    mediaCornerRadius > 0
                                        ? { borderRadius: mediaCornerRadius, overflow: 'hidden' }
                                        : null,
                                ]}
                                collapsable={false}
                            >
                                <ScenesMediaPlayer
                                    key={activePost.id}
                                    post={activePost}
                                    isActive
                                    paused={paused || !isViewerFocused}
                                    muted={muted}
                                    volume={muted ? 0 : 1}
                                    width={windowWidth}
                                    height={mediaViewportHeight}
                                    cornerRadius={mediaCornerRadius}
                                    videoRef={videoRef}
                                    onVideoLoad={onVideoLoad}
                                    onVideoProgress={onVideoProgress}
                                    onSlideProgress={setMediaSlideProgress}
                                    onSlideIndexChange={setMediaSlideIndex}
                                    showPauseOverlay
                                    onMediaPress={commentsMounted ? undefined : handleMediaPress}
                                />
                            </View>
                        </GestureDetector>
                    </Animated.View>

            {!commentsMounted ? (
            <View style={styles.actionRail} pointerEvents="box-none">
                <SquircleActionItem
                    accessibilityLabel={
                        shortsRailCount > 0
                            ? `Open Shorts, ${shortsRailCount}`
                            : 'Open Shorts'
                    }
                    label={shortsRailCount > 0 ? formatRailCount(shortsRailCount) : 'Shorts'}
                    onPress={() => setShortsRailOpen((open) => !open)}
                >
                    <View style={styles.shortsRailGlyph} pointerEvents="none">
                        <View style={styles.shortsRailGlyphRing} />
                        <View style={styles.shortsRailGlyphCore} />
                    </View>
                </SquircleActionItem>
                <SquircleActionItem
                    highlight
                    accessibilityLabel={activePost.userLiked ? 'Unlike' : 'Like'}
                    label={formatRailCount(activePost.stats.likes)}
                    onPress={() => { void handleLike(); }}
                >
                    <FeedLikeThumbsIcon
                        size={21}
                        color={activePost.userLiked ? '#FF2D55' : '#0B0C0E'}
                        filled={activePost.userLiked}
                    />
                </SquircleActionItem>
                <SquircleActionItem
                    accessibilityLabel="Comments"
                    label={formatRailCount(activePost.stats.comments)}
                    onPress={openComments}
                >
                    <Icon name="chatbubble" size={21} color="#0B0C0E" />
                </SquircleActionItem>
                <SquircleActionItem
                    accessibilityLabel="Save to collection"
                    label={formatRailCount(isSaved ? 1 : 0)}
                    onPress={() => setSaveModalOpen(true)}
                >
                    <Icon name={isSaved ? 'bookmark' : 'bookmark-outline'} size={21} color="#0B0C0E" />
                </SquircleActionItem>
                <SquircleActionItem
                    accessibilityLabel="Share"
                    label="Share"
                    onPress={() => setSharePost(activePost)}
                >
                    <Icon name="paper-plane" size={21} color="#0B0C0E" />
                </SquircleActionItem>
                <SquircleActionItem
                    accessibilityLabel={activePost.userReclipped ? 'Undo reclip' : 'Reclip'}
                    label={formatRailCount(activePost.stats.reclips)}
                    reclipped={activePost.userReclipped === true}
                    disabled={!canReclip}
                    onPress={() => { void handleReclip(); }}
                >
                    <Animated.View style={reclipSpinStyle}>
                        <FeedRepeatIcon
                            size={21}
                            color="#0B0C0E"
                            strokeWidth={1.9}
                            checked={activePost.userReclipped === true}
                        />
                    </Animated.View>
                </SquircleActionItem>
            </View>
            ) : null}

            {!commentsMounted ? (
            <LinearGradient
                colors={['transparent', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.72)']}
                locations={[0, 0.4, 1]}
                style={[
                    styles.bottomChrome,
                    { paddingBottom: insets.bottom + 52 },
                ]}
                pointerEvents="box-none"
            >
                {isReclip && reclipperLabel ? (
                    <View style={styles.reclipCredit}>
                        {reclipperAvatar ? (
                            <Avatar
                                src={reclipperAvatar}
                                name={reclipperLabel || 'User'}
                                size={16}
                                hideBorder
                            />
                        ) : null}
                        <Icon name="repeat" size={12} color="rgba(255,255,255,0.92)" />
                        <Text style={styles.reclipCreditText} numberOfLines={1}>
                            {reclipperLabel} reclipped
                        </Text>
                    </View>
                ) : null}
                <View style={[styles.profileRow, showSegmentedProgress ? null : styles.profileRowSpaced]}>
                    <Pressable
                        style={styles.avatarBtn}
                        onPress={() => onVisitProfile(profileHandle)}
                    >
                        <Avatar
                            src={authorAvatarSrc}
                            name={displayHandle.split('@')[0]}
                            size={36}
                        />
                    </Pressable>
                    {!authorFollowing && !authorIsViewer && !hasPendingRequest ? (
                        <Pressable style={styles.followPlus} onPress={() => void handleFollow()}>
                            <Icon name="add" size={12} color="#FFFFFF" />
                        </Pressable>
                    ) : !authorFollowing && hasPendingRequest && !authorIsViewer ? (
                        <View style={styles.requestedPill}>
                            <Text style={styles.requestedPillText}>Requested</Text>
                        </View>
                    ) : authorFollowing && !authorIsViewer ? (
                        <Pressable
                            style={styles.followingPill}
                            onPress={() => void handleFollow()}
                        >
                            <Text style={styles.followingPillText}>Following</Text>
                        </Pressable>
                    ) : null}
                    <View style={styles.profileTextCol}>
                        <Pressable onPress={() => onVisitProfile(profileHandle)}>
                            <View style={styles.handleWithBadge}>
                                <Text style={styles.handleText} numberOfLines={1}>
                                    {displayHandle.replace(/^@/, '')}
                                </Text>
                                <VerifiedBadge
                                    accountType={accountTypeShownForHandle(
                                        activePost.userHandle,
                                        activePost.userAccountType,
                                        user,
                                    )}
                                    size={12}
                                />
                            </View>
                        </Pressable>
                        {activePost.locationLabel ? (
                            <View style={styles.locationRow}>
                                <Icon name="location-outline" size={11} color="rgba(255,255,255,0.75)" />
                                <Text style={styles.locationText} numberOfLines={1}>
                                    {activePost.locationLabel}
                                </Text>
                            </View>
                        ) : null}
                    </View>
                </View>
                {showSegmentedProgress ? (
                    <ScenesMediaProgressBar
                        slides={activeMediaSlides}
                        activeIndex={mediaSlideIndex}
                        videoProgress={mediaSlideProgress || progress}
                        style={styles.progressUnderAuthor}
                    />
                ) : null}
                {activePost.isBoosted ? (
                    <View style={styles.promotedRow}>
                        <PromotedBadge />
                    </View>
                ) : null}
                {caption ? (
                    <View style={styles.captionRow}>
                        <Text style={styles.caption} numberOfLines={2}>
                            {renderCaptionMentions(caption)}
                        </Text>
                        {captionLong ? (
                            <Pressable onPress={openComments} hitSlop={8}>
                                <Text style={styles.captionMore}>more</Text>
                            </Pressable>
                        ) : null}
                    </View>
                ) : null}
                <Pressable onPress={openComments} style={styles.commentsLink}>
                    <Text style={styles.commentsLinkText}>
                        {!commentAccess.canComment
                            ? commentAccess.message
                            : activePost.stats.comments > 0
                              ? `View all ${activePost.stats.comments} comments`
                              : 'Add a comment…'}
                    </Text>
                </Pressable>
            </LinearGradient>
            ) : null}

            {!commentsMounted ? (
                <ScenesFooterBar
                    bottomInset={insets.bottom}
                    onAddComment={openComments}
                    commentPrompt={commentAccess.canComment ? 'Add a comment…' : commentAccess.message}
                    onShare={() => setSharePost(activePost)}
                    onMore={() => setOverflowVisible(true)}
                />
            ) : null}

            <View style={styles.fxLayer} pointerEvents="none">
                {burstAt ? (
                    <FeedDoubleTapLikeBurst
                        key={burstKey}
                        x={burstAt.x}
                        y={burstAt.y}
                    />
                ) : null}
            </View>

            {shortsRailMounted ? (
                <Pressable
                    style={styles.shortsRailDismissScrim}
                    onPress={() => setShortsRailOpen(false)}
                    accessibilityLabel="Collapse Shorts"
                />
            ) : null}

            {/* Overlay Shorts sheet from the top — fullscreen media keeps its size. */}
            {shortsRailMounted ? (
                <Animated.View
                    style={[
                        styles.scenesShortsTopBand,
                        { paddingTop: insets.top + 8, backgroundColor: '#000000' },
                        shortsRailSheetStyle,
                    ]}
                    collapsable={false}
                    pointerEvents={shortsRailOpen ? 'auto' : 'none'}
                >
                    <ShortsRailCollapseChrome
                        open
                        shortsCount={shortsRailCount}
                        onToggle={() => setShortsRailOpen(false)}
                    >
                        {stories24Items.length > 0 ? (
                            <InboxStyleShortsRail
                                items={stories24Items}
                                viewerHandle={viewerHandle}
                                onOpenStory={openStoryFromScenesRail}
                                onAddYours={() => setAddToStoryOpen(true)}
                            />
                        ) : (
                            <View style={styles.shortsRailEmpty}>
                                <Text style={styles.shortsRailEmptyText}>No Shorts yet</Text>
                                <Pressable
                                    onPress={() => setAddToStoryOpen(true)}
                                    style={styles.shortsRailEmptyBtn}
                                >
                                    <Text style={styles.shortsRailEmptyBtnText}>Add yours</Text>
                                </Pressable>
                            </View>
                        )}
                    </ShortsRailCollapseChrome>
                </Animated.View>
            ) : null}

            {/* News ticker (same as feed cards) + back/mute below — under the Shorts overlay. */}
            <Animated.View
                style={[styles.scenesMediaChrome, mediaChromeAnimStyle]}
                pointerEvents="box-none"
                collapsable={false}
            >
                {!commentsMounted ? (
                    <View style={styles.scenesNewsTickerHost} pointerEvents="none">
                        <FeedPostNewsTicker
                            post={activePost}
                            carouselIndex={mediaSlideIndex}
                        />
                    </View>
                ) : null}

                <View style={styles.scenesHeaderRow} pointerEvents="box-none">
                    <Pressable style={styles.backBtnInHeader} onPress={handleBack}>
                        <View style={styles.chromeCircle}>
                            <Icon name="chevron-back" size={18} color="#FFFFFF" />
                        </View>
                    </Pressable>

                    <View style={styles.headerCenterSpacer} />

                    {!commentsMounted ? (
                        <Pressable style={styles.muteBtnInHeader} onPress={toggleMute}>
                            <View style={styles.chromeCircle}>
                                <Icon
                                    name={muted ? 'volume-mute' : 'volume-high'}
                                    size={16}
                                    color="#FFFFFF"
                                />
                            </View>
                        </Pressable>
                    ) : (
                        <View style={styles.headerSideSpacer} />
                    )}
                </View>
            </Animated.View>

            {commentsMounted ? (
                <Modal
                    visible
                    transparent
                    animationType="slide"
                    statusBarTranslucent
                    presentationStyle="overFullScreen"
                    hardwareAccelerated
                    onRequestClose={closeComments}
                >
                    <View style={styles.scenesCommentsRoot}>
                        <Pressable
                            style={{ height: commentsPreviewHeight }}
                            onPress={closeComments}
                            accessibilityLabel="Dismiss comments"
                        />
                        <View style={styles.scenesCommentsSheet}>
                            <PostCommentsSheet
                                variant="scenesEmbed"
                                postId={String(activePost.id)}
                                onCommentCountChange={(pid, count) => {
                                    patchPost(String(pid), (p) => ({
                                        ...p,
                                        comments_count: count,
                                        stats: { ...p.stats, comments: count },
                                    }));
                                }}
                                post={activePost}
                                isOpen={commentsMounted}
                                commentAuthorHandle={viewerHandle ?? ''}
                                currentUserHandle={viewerHandle}
                                onClose={closeComments}
                            />
                        </View>
                    </View>
                </Modal>
            ) : null}

            <PostOverflowMenuModal
                visible={overflowVisible}
                post={activePost}
                viewerUserId={viewerUserId}
                viewerHandle={viewerHandle}
                isSaved={isSaved}
                hasNotifications={overflowNotify}
                onClose={() => setOverflowVisible(false)}
                onShare={async () => {
                    setOverflowVisible(false);
                    setSharePost(activePost);
                }}
                onCopyLink={async () => {
                    const url = buildShareablePostUrl(activePost);
                    const Clipboard = (await import('@react-native-clipboard/clipboard')).default;
                    Clipboard.setString(url);
                    gazetteerAlert('Link copied', 'Post link copied to clipboard.');
                }}
                onCreateGroup={isOwn ? () => setCreateGroupOpen(true) : undefined}
                onInviteToGroup={!isOwn ? () => setInviteGroupHandle(activePost.userHandle) : undefined}
                onShowQRCode={() => setQrPost(activePost)}
                onEdit={isOwn ? () => setEditPost(activePost) : undefined}
                onArchive={async () => {
                    await markFeedPostArchivedMobile(viewerUserId, activePost.id);
                    const next = posts.filter((p) => p.id !== activePost.id);
                    onPostsChange?.(next);
                    if (next.length === 0) onClose();
                    setOverflowVisible(false);
                }}
                onToggleNotifications={async () => {
                    const next = !overflowNotify;
                    await setPostNotificationsPrefMobile(viewerUserId, activePost.id, next);
                    setOverflowNotify(next);
                }}
                onReclip={canReclip ? () => handleReclip() : undefined}
                onMute={async () => {
                    await muteFeedAuthorMobile(viewerUserId, activePost.userHandle);
                    const next = posts.filter((p) => p.userHandle !== activePost.userHandle);
                    onPostsChange?.(next);
                    if (next.length === 0) onClose();
                    gazetteerAlert('Muted', `${activePost.userHandle} was muted.`);
                    setOverflowVisible(false);
                }}
                onBlock={() =>
                    new Promise<void>((resolve) => {
                        if (!viewerHandle) {
                            resolve();
                            return;
                        }
                        gazetteerAlert('Block user?', `Hide ${activePost.userHandle} from your feed?`, [
                            { text: 'Cancel', style: 'cancel', onPress: () => resolve() },
                            {
                                text: 'Block',
                                style: 'destructive',
                                onPress: () => {
                                    void (async () => {
                                        await blockUser(viewerHandle, activePost.userHandle);
                                        await blockFeedAuthorMobile(viewerUserId, activePost.userHandle);
                                        const next = posts.filter(
                                            (p) => p.userHandle !== activePost.userHandle,
                                        );
                                        onPostsChange?.(next);
                                        if (next.length === 0) onClose();
                                        setOverflowVisible(false);
                                        resolve();
                                    })();
                                },
                            },
                        ]);
                    })
                }
                onDelete={
                    isOwn
                        ? async () => {
                              setDeleteTargetId(activePost.id);
                          }
                        : undefined
                }
                onOpenSave={() => {
                    setOverflowVisible(false);
                    setSaveModalOpen(true);
                }}
                onSaveToggle={async () => {
                    const cols = await getCollectionsForPost(viewerUserId, activePost.id);
                    setIsSaved(cols.length > 0);
                }}
                onBoost={() => {
                    setOverflowVisible(false);
                    onBoost?.();
                }}
                onUnfollow={async () => {
                    await handleFollow();
                }}
                isFollowing={authorFollowing}
                onHide={async () => {
                    await hideFeedPostMobile(viewerUserId, activePost.id);
                    const next = posts.filter((p) => p.id !== activePost.id);
                    onPostsChange?.(next);
                    if (next.length === 0) onClose();
                    else setActiveIndex((i) => Math.min(i, next.length - 1));
                    setOverflowVisible(false);
                }}
                onNotInterested={async () => {
                    await markNotInterestedFeedPostMobile(viewerUserId, activePost.id);
                    const next = posts.filter((p) => p.id !== activePost.id);
                    onPostsChange?.(next);
                    if (next.length === 0) onClose();
                    setOverflowVisible(false);
                }}
                onReport={async () => {
                    const reported = activePost;
                    const { openReportPost } = await import('../utils/reportPostSession');
                    openReportPost({
                        postId: reported.id,
                        authorHandle: reported.userHandle,
                        onHide: async () => {
                            await hideFeedPostMobile(viewerUserId, reported.id);
                            const next = posts.filter((p) => p.id !== reported.id);
                            onPostsChange?.(next);
                            if (next.length === 0) onClose();
                            else setActiveIndex((i) => Math.min(i, next.length - 1));
                        },
                        onMute: async () => {
                            await muteFeedAuthorMobile(viewerUserId, reported.userHandle);
                            const next = posts.filter((p) => p.userHandle !== reported.userHandle);
                            onPostsChange?.(next);
                            if (next.length === 0) onClose();
                        },
                        onBlock: async () => {
                            if (viewerHandle) {
                                await blockUser(viewerHandle, reported.userHandle);
                                await blockFeedAuthorMobile(viewerUserId, reported.userHandle);
                            }
                            const next = posts.filter((p) => p.userHandle !== reported.userHandle);
                            onPostsChange?.(next);
                            if (next.length === 0) onClose();
                        },
                    });
                }}
            />

            <ReclipConfirmSheet
                visible={reclipConfirmOpen}
                onCancel={() => setReclipConfirmOpen(false)}
                onConfirm={() => {
                    void confirmScenesReclip();
                }}
            />

            <DeletePostConfirmSheet
                visible={deleteTargetId != null}
                onDismiss={() => setDeleteTargetId(null)}
                onConfirm={() => {
                    const targetId = deleteTargetId;
                    setDeleteTargetId(null);
                    if (!targetId || !viewerHandle) return;
                    void (async () => {
                        try {
                            await deletePost(viewerUserId, targetId, viewerHandle);
                            const next = posts.filter((p) => p.id !== targetId);
                            onPostsChange?.(next);
                            if (next.length === 0) onClose();
                        } catch {
                            gazetteerAlert('Error', 'Could not delete this post.');
                        }
                    })();
                }}
            />

            <FeedShareModal
                post={sharePost}
                isOpen={sharePost != null}
                onClose={() => setSharePost(null)}
                onShareSuccess={(postId) => {
                    const next = posts.map((p) =>
                        String(p.id) === String(postId)
                            ? { ...p, stats: { ...p.stats, shares: (p.stats?.shares ?? 0) + 1 } }
                            : p,
                    );
                    onPostsChange?.(next);
                }}
            />

            <SavePostModal
                post={activePost}
                userId={viewerUserId}
                visible={saveModalOpen}
                onClose={() => setSaveModalOpen(false)}
                onSaved={() => {
                    setIsSaved(true);
                }}
            />

            {qrPost ? (
                <QRCodeModal post={qrPost} visible={!!qrPost} onClose={() => setQrPost(null)} />
            ) : null}

            {editPost ? (
                <EditPostModal
                    post={editPost}
                    visible={!!editPost}
                    onClose={() => setEditPost(null)}
                    onSave={async (text, location, venue, landmark) => {
                        await apiUpdatePost(editPost.id, { text, location, venue, landmark });
                        patchPost(editPost.id, (p) =>
                            applyEditedPostFields(p, { text, location, venue, landmark }),
                        );
                        setEditPost(null);
                    }}
                />
            ) : null}

            <CreateGroupModal
                visible={createGroupOpen}
                onClose={() => setCreateGroupOpen(false)}
                onCreated={(g) => {
                    setCreateGroupOpen(false);
                    navigation?.navigate('Messages', {
                        chatGroupId: g.id,
                        kind: 'group',
                        groupName: g.name,
                        communityCreated: true,
                        communityCreatedName: g.name,
                    });
                }}
            />

            <PickGroupToInviteFeedUserModal
                visible={!!inviteGroupHandle}
                inviteeHandle={inviteGroupHandle || ''}
                onClose={() => setInviteGroupHandle(null)}
            />

            <AddToStorySheet
                visible={addToStoryOpen}
                onDismiss={() => setAddToStoryOpen(false)}
                navigation={navigation}
            />

            </View>
        </GestureHandlerRootView>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: '#000' },
    rootInner: { flex: 1, backgroundColor: '#000' },
    mediaLayer: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        backgroundColor: '#000',
        overflow: 'hidden',
        zIndex: 10,
    },
    mediaGestureHost: {
        width: '100%',
        height: '100%',
        backgroundColor: '#000',
        overflow: 'hidden',
        position: 'relative',
    },
    scenesCommentsRoot: {
        flex: 1,
    },
    scenesCommentsSheet: {
        flex: 1,
        minHeight: 0,
        backgroundColor: 'transparent',
        borderTopLeftRadius: 18,
        borderTopRightRadius: 18,
        overflow: 'hidden',
    },
    fxLayer: {
        ...StyleSheet.absoluteFill,
        zIndex: 60,
        overflow: 'visible',
    },
    page: { width: '100%', backgroundColor: '#000' },
    fallback: { ...StyleSheet.absoluteFill, backgroundColor: '#111' },
    progressUnderAuthor: {
        marginTop: 8,
        marginBottom: 10,
        paddingHorizontal: 0,
    },
    footerIconBtn: {
        width: 48,
        height: 48,
        borderRadius: 14,
        backgroundColor: 'rgba(255,255,255,0.95)',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: 'rgba(0,0,0,0.1)',
        ...Platform.select({
            ios: {
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 10 },
                shadowOpacity: 0.28,
                shadowRadius: 12,
            },
            android: { elevation: 8 },
        }),
    },
    backBtn: {
        position: 'absolute',
        left: 10,
        zIndex: 25,
    },
    emptyScenesText: {
        marginTop: 120,
        textAlign: 'center',
        color: 'rgba(255,255,255,0.65)',
        fontSize: 14,
        paddingHorizontal: 24,
    },
    scenesShortsTopBand: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        // Above media chrome so the overlay sheet covers the Shorts pill.
        zIndex: 120,
        elevation: 120,
    },
    scenesMediaChrome: {
        position: 'absolute',
        left: 0,
        right: 0,
        zIndex: 100,
        elevation: 100,
    },
    scenesNewsTickerHost: {
        width: '100%',
        alignSelf: 'stretch',
    },
    scenesHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 10,
        paddingTop: 10,
        minHeight: 34,
    },
    backBtnInHeader: {
        width: 34,
        alignItems: 'flex-start',
        zIndex: 2,
    },
    muteBtnInHeader: {
        width: 34,
        alignItems: 'flex-end',
        zIndex: 2,
    },
    headerCenterSpacer: {
        flex: 1,
    },
    headerSideSpacer: {
        width: 34,
    },
    shortsRailGlyph: {
        width: 22,
        height: 22,
        alignItems: 'center',
        justifyContent: 'center',
    },
    shortsRailGlyphRing: {
        position: 'absolute',
        width: 20,
        height: 20,
        borderRadius: 10,
        borderWidth: 2,
        borderColor: '#0B0C0E',
    },
    shortsRailGlyphCore: {
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: '#0B0C0E',
    },
    shortsRailEmpty: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 18,
        gap: 8,
    },
    shortsRailEmptyText: {
        color: 'rgba(255,255,255,0.7)',
        fontSize: 13,
        fontWeight: '500',
    },
    shortsRailEmptyBtn: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 999,
        backgroundColor: 'rgba(255,255,255,0.14)',
    },
    shortsRailEmptyBtnText: {
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: '600',
    },
    shortsRailDismissScrim: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 90,
        elevation: 90,
        backgroundColor: 'transparent',
    },
    chromeCircle: {
        width: 34,
        height: 34,
        borderRadius: 17,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.38)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.22)',
    },
    actionRail: {
        position: 'absolute',
        right: 14,
        bottom: 105,
        zIndex: 28,
        alignItems: 'center',
        gap: 14,
        // Only the icon buttons capture taps — gaps stay swipeable for next post / slide.
        pointerEvents: 'box-none',
    },
    bottomChrome: {
        position: 'absolute',
        left: 0,
        right: 56,
        bottom: 0,
        zIndex: 15,
        paddingHorizontal: 14,
        paddingTop: 56,
        backgroundColor: 'transparent',
    },
    reclipCredit: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        marginBottom: 6,
    },
    reclipCreditAvatar: {
        width: 16,
        height: 16,
        borderRadius: 8,
        backgroundColor: '#374151',
    },
    reclipCreditText: {
        flexShrink: 1,
        color: 'rgba(255,255,255,0.92)',
        fontSize: 12,
        fontWeight: '600',
    },
    profileRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    profileRowSpaced: {
        marginBottom: 10,
    },
    avatarBtn: {
        borderRadius: 999,
        overflow: 'hidden',
    },
    followPlus: {
        marginLeft: -12,
        marginTop: 18,
        width: 18,
        height: 18,
        borderRadius: 9,
        backgroundColor: '#0095F6',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 2,
        borderWidth: 1.5,
        borderColor: '#000000',
    },
    followingPill: {
        marginLeft: 8,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 999,
        backgroundColor: 'rgba(255,255,255,0.14)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.28)',
    },
    followingPillText: {
        color: '#FFFFFF',
        fontSize: 11,
        fontWeight: '600',
    },
    requestedPill: {
        marginLeft: 8,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 999,
        backgroundColor: 'rgba(255,255,255,0.18)',
    },
    requestedPillText: {
        color: '#FFFFFF',
        fontSize: 11,
        fontWeight: '600',
    },
    promotedRow: {
        alignSelf: 'flex-start',
        marginBottom: 8,
    },
    captionRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'flex-end',
        marginBottom: 8,
        paddingRight: 4,
    },
    captionMention: {
        color: '#FFFFFF',
        fontWeight: '700',
    },
    captionMore: {
        color: 'rgba(255,255,255,0.55)',
        fontSize: 13,
        fontWeight: '500',
        marginLeft: 4,
    },
    profileTextCol: {
        flex: 1,
        marginLeft: 10,
        minWidth: 0,
    },
    handleText: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '700',
        letterSpacing: 0.1,
        textShadowColor: 'rgba(0,0,0,0.45)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 2,
        flexShrink: 1,
    },
    handleWithBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        minWidth: 0,
    },
    locationRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        marginTop: 3,
    },
    locationText: {
        color: 'rgba(255,255,255,0.72)',
        fontSize: 11,
        flexShrink: 1,
    },
    caption: {
        flex: 1,
        color: 'rgba(255,255,255,0.96)',
        fontSize: 13,
        lineHeight: 18,
        textShadowColor: 'rgba(0,0,0,0.4)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 2,
    },
    commentsLink: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 2,
    },
    commentsLinkText: {
        color: 'rgba(255,255,255,0.55)',
        fontSize: 12,
        fontWeight: '500',
    },
    footerRow: {
        position: 'absolute',
        left: 0,
        right: 72,
        bottom: 0,
        zIndex: 50,
        paddingHorizontal: 12,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    footerIconBtnDisabled: {
        opacity: 0.45,
    },
    addCommentPill: {
        flex: 1,
        minHeight: 44,
        borderRadius: 999,
        backgroundColor: 'rgba(255,255,255,0.95)',
        justifyContent: 'center',
        paddingHorizontal: 16,
        ...Platform.select({
            ios: {
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 10 },
                shadowOpacity: 0.28,
                shadowRadius: 12,
            },
            android: { elevation: 8 },
        }),
    },
    addCommentPillText: {
        color: '#111827',
        fontSize: 14,
        fontWeight: '500',
    },
    pauseOverlay: {
        ...StyleSheet.absoluteFill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.15)',
    },
    pauseBadge: {
        width: 56,
        height: 56,
        borderRadius: 28,
        backgroundColor: 'rgba(0,0,0,0.45)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.35)',
        alignItems: 'center',
        justifyContent: 'center',
    },
});
