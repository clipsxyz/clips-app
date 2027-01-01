import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import {
    View,
    Text,
    StyleSheet,
    Image,
    TouchableOpacity,
    Pressable,
    ActivityIndicator,
    ScrollView,
    Platform,
    DeviceEventEmitter,
    Animated,
    Easing,
    useWindowDimensions,
    type GestureResponderEvent,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import GazetteerScreenShell from '../components/GazetteerScreenShell.native';
import { useAuth } from '../context/Auth';
import {
    getPostById,
    toggleLike,
    incrementViews,
    deletePost,
    reclipPost,
    unreclipPost,
    setReclipState,
    upsertLocalPost,
    toggleFollowForPost,
} from '../api/posts';
import { getAvatarForHandle } from '../api/users';
import { blockUser } from '../api/messages';
import {
    getCollectionsForPost,
    getPostFromCollectionPreviews,
    savePostToDefaultCollection,
    unsavePost,
} from '../api/collections';
import {
    markFeedPostArchivedMobile,
    hasPostNotificationsPrefMobile,
    setPostNotificationsPrefMobile,
} from '../utils/feedEngagementPrefsMobile';
import { isLikelyImageUri } from '../utils/imageDimensions';
import FeedPostMedia from '../components/FeedPostMedia.native';
import BoostSelectionModal from '../components/BoostSelectionModal.native';
import VideoMuteToggle from '../components/VideoMuteToggle.native';
import FeedMediaCarouselThumbs from '../components/FeedMediaCarouselThumbs.native';
import StoryRingAvatar from '../components/StoryRingAvatar.native';
import VerifiedBadge from '../components/VerifiedBadge.native';
import TaggedAvatars from '../components/TaggedAvatars.native';
import FeedStickerOverlays from '../components/FeedStickerOverlays.native';
import FeedDoubleTapLikeBurst, {
    FEED_LIKE_LOCATION_BURST_MS,
} from '../components/FeedDoubleTapLikeBurst.native';
import FeedLearnMoreSticker from '../components/FeedLearnMoreSticker.native';
import InAppLinkBrowserSheet from '../components/InAppLinkBrowserSheet.native';
import FeedLikeThumbsIcon from '../components/FeedLikeThumbsIcon.native';
import FeedMessageSquareIcon from '../components/FeedMessageSquareIcon.native';
import FeedRepeatIcon from '../components/FeedRepeatIcon.native';
import ReclipConfirmSheet from '../components/ReclipConfirmSheet.native';
import FeedBookmarkIcon from '../components/FeedBookmarkIcon.native';
import FeedLiveShareIcon from '../components/FeedLiveShareIcon.native';
import {
    blockFeedAuthorMobile,
    hideFeedPostMobile,
    markNotInterestedFeedPostMobile,
    muteFeedAuthorMobile,
} from '../utils/feedContentPrefsMobile';
import type { Post } from '../types';
import {
    getPostBodyText,
    isTextOnlyPost,
    isVideoPost,
} from '../utils/effectiveTextPostStyleNative';
import {
    applyEditedPostFields,
    getPostDisplayCaption,
    getReclipDisplay,
    isCuratedPost,
} from '../utils/feedPostMeta';
import { isTextCardStyleId, TEXT_CARD_STYLES } from '../utils/textCardStyles';
import { FEED_TEXT_CARD_FONT_NATIVE, feedTextCardType } from '../utils/textCardFeedType';
import { extractFirstHttpUrl, normalizeHttpUrl } from '../utils/linkPreview';
import { isLikelyLightTextColor } from '../utils/feedTextBubble';
import {
    isEditorialLongCopy,
    splitEditorialTextCardCopy,
} from '../utils/editorialTextCard';
import { hasFinitePoint, safeLayoutNumber } from '../utils/safeLayoutNative';
import { resolveVerifiedAccountType } from '../utils/verifiedBadge';
import FeedShareModal from '../components/FeedShareModal';
import PostOverflowMenuModal from '../components/PostOverflowMenuModal';
import DeletePostConfirmSheet from '../components/DeletePostConfirmSheet.native';
import EditPostModal from '../components/EditPostModal.native';
import SavePostModal from '../components/SavePostModal.native';
import QRCodeModal from '../components/QRCodeModal.native';
import CreateGroupModal from '../components/CreateGroupModal.native';
import PickGroupToInviteFeedUserModal from '../components/PickGroupToInviteFeedUserModal.native';
import PostCommentsSheet from '../components/PostCommentsSheet';
import { updatePost as apiUpdatePost } from '../api/client';
import { flushScenesPostUpdates, setScenesPostUpdate } from '../utils/scenesPostSyncNative';
import { ox } from '../constants/nativeOpticalScale';
import { setActiveFeedVideoPostId } from '../utils/feedActiveVideoNative';
import {
    getGlobalVideoMutedNative,
    setGlobalVideoMutedNative,
    subscribeGlobalVideoMuted,
} from '../utils/globalVideoMuteNative';

const CANVAS_BG = '#000000';
const DOUBLE_TAP_MS = 300;
const ACTION_ICON_SIZE = ox(22);
/** Instagram-style single-post media cap: 4:5 portrait max, 16:9 landscape min. */
const MAX_PORTRAIT_HEIGHT_RATIO = 5 / 4;
const MIN_LANDSCAPE_HEIGHT_RATIO = 9 / 16;

function parseCreatedAtMs(value: number | string | null | undefined): number | null {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        return value < 1e12 ? value * 1000 : value;
    }
    if (typeof value === 'string' && value.trim()) {
        const asNum = Number(value);
        if (Number.isFinite(asNum) && asNum > 0) {
            return asNum < 1e12 ? asNum * 1000 : asNum;
        }
        const parsed = Date.parse(value);
        if (!Number.isNaN(parsed)) return parsed;
    }
    return null;
}

/** Short timestamp for the author subtext row, e.g. `2w`, `3d`, `5h`, `now`. */
function formatCompactAge(createdAt: number | string | null | undefined): string {
    const ts = parseCreatedAtMs(createdAt);
    if (ts == null) return '';
    const seconds = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (seconds < 60) return 'now';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d`;
    const weeks = Math.floor(days / 7);
    if (weeks < 5) return `${weeks}w`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months}mo`;
    return `${Math.max(1, Math.floor(days / 365))}y`;
}

/** Full muted timestamp below the action/meta block, e.g. `2 weeks ago`. */
function formatLongRelativeAge(createdAt: number | string | null | undefined): string {
    const ts = parseCreatedAtMs(createdAt);
    if (ts == null) return '';
    const seconds = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (seconds < 60) return 'Just now';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
    const weeks = Math.floor(days / 7);
    if (weeks < 5) return `${weeks} ${weeks === 1 ? 'week' : 'weeks'} ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months} ${months === 1 ? 'month' : 'months'} ago`;
    const years = Math.max(1, Math.floor(days / 365));
    return `${years} ${years === 1 ? 'year' : 'years'} ago`;
}

function cleanPlaceLabel(value?: string | null): string {
    const cleaned = String(value || '')
        .replace(/^(venue:|landmark:)/i, '')
        .trim();
    if (!cleaned || cleaned.toLowerCase() === 'unknown location' || cleaned.toLowerCase() === 'unknown') {
        return '';
    }
    return cleaned;
}

function buildAuthorSubtext(post: Post): string {
    const primaryLabel = cleanPlaceLabel(post.locationLabel).split(',')[0]?.trim() || '';
    const place =
        cleanPlaceLabel(post.locationLocal) ||
        primaryLabel ||
        cleanPlaceLabel(post.locationRegional) ||
        cleanPlaceLabel(post.userRegional) ||
        cleanPlaceLabel(post.userLocal);
    const age = formatCompactAge(post.createdAt);
    if (place && age) return `${place} · ${age}`;
    return place || age;
}

function clampSinglePostMediaHeight(
    width: number,
    naturalW?: number | null,
    naturalH?: number | null,
    maxViewportHeight?: number,
): number {
    const ratioCapHeight = Math.round(width * MAX_PORTRAIT_HEIGHT_RATIO);
    const maxAllowed =
        maxViewportHeight && maxViewportHeight > 0
            ? Math.min(ratioCapHeight, Math.max(Math.round(width * 0.75), Math.round(maxViewportHeight)))
            : ratioCapHeight;
    const minAllowed = Math.round(width * MIN_LANDSCAPE_HEIGHT_RATIO);

    if (
        typeof naturalW === 'number' &&
        typeof naturalH === 'number' &&
        Number.isFinite(naturalW) &&
        Number.isFinite(naturalH) &&
        naturalW > 0 &&
        naturalH > 0
    ) {
        const scaled = Math.round((width * naturalH) / naturalW);
        return Math.max(minAllowed, Math.min(maxAllowed, scaled));
    }

    return Math.min(width, maxAllowed);
}

function resolveDetailTextLinkUrl(post: Post): string | null {
    const fromFields =
        normalizeHttpUrl(post.linkUrl) ||
        normalizeHttpUrl(post.sourceUrl) ||
        normalizeHttpUrl(post.linkPreview?.url);
    if (fromFields) return fromFields;
    return normalizeHttpUrl(extractFirstHttpUrl(getPostBodyText(post)) || null);
}

const PostDetailTextBody = React.memo(function PostDetailTextBody({
    post,
    onDoubleLike,
}: {
    post: Post;
    onDoubleLike: () => void;
}) {
    const [tapPosition, setTapPosition] = useState<{ x: number; y: number } | null>(null);
    const [burstKey, setBurstKey] = useState(0);
    const [bodySize, setBodySize] = useState({ width: 0, height: 0 });
    const [browserOpen, setBrowserOpen] = useState(false);
    const lastTapRef = useRef(0);
    const clearBurstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        return () => {
            if (clearBurstTimerRef.current) clearTimeout(clearBurstTimerRef.current);
        };
    }, []);

    const text = getPostBodyText(post);
    const linkUrl = useMemo(() => resolveDetailTextLinkUrl(post), [post]);
    const curated = isCuratedPost(post);
    const copy = useMemo(
        () =>
            curated
                ? splitEditorialTextCardCopy(text, post.sourceTitle)
                : { headline: null, body: text },
        [curated, post.sourceTitle, text],
    );

    const handlePress = useCallback(
        (e: GestureResponderEvent) => {
            const now = Date.now();
            if (now - lastTapRef.current < DOUBLE_TAP_MS) {
                const { locationX, locationY } = e.nativeEvent;
                const x =
                    typeof locationX === 'number' && hasFinitePoint(locationX, locationY)
                        ? safeLayoutNumber(locationX)
                        : bodySize.width / 2;
                const y =
                    typeof locationY === 'number' && hasFinitePoint(locationX, locationY)
                        ? safeLayoutNumber(locationY)
                        : bodySize.height / 2;
                if (hasFinitePoint(x, y)) {
                    setTapPosition({ x, y });
                    setBurstKey((k) => k + 1);
                }
                onDoubleLike();
                if (clearBurstTimerRef.current) clearTimeout(clearBurstTimerRef.current);
                clearBurstTimerRef.current = setTimeout(() => {
                    setTapPosition(null);
                    clearBurstTimerRef.current = null;
                }, FEED_LIKE_LOCATION_BURST_MS + 80);
            }
            lastTapRef.current = now;
        },
        [bodySize.height, bodySize.width, onDoubleLike],
    );

    if (!text) return null;

    const card = isTextCardStyleId(post.cardStyle) ? TEXT_CARD_STYLES[post.cardStyle] : null;
    const textColor = card?.textColor || '#F1F5F9';
    const lightInk = isLikelyLightTextColor(textColor);
    const longCopy = isEditorialLongCopy(copy.body, copy.headline);
    const type = feedTextCardType(copy.headline ? `${copy.headline}\n${copy.body}` : copy.body);
    const fontSize = Math.min(type.fontSize, longCopy ? 17 : 22);
    const lineHeight = Math.round(fontSize * (longCopy ? 1.42 : 1.32));
    const accentColor = lightInk ? 'rgba(255,255,255,0.28)' : 'rgba(26,18,6,0.28)';
    const ruleColor = lightInk ? 'rgba(255,255,255,0.16)' : 'rgba(26,18,6,0.16)';
    const fontFamily = Platform.select(FEED_TEXT_CARD_FONT_NATIVE);

    const inner = (
        <View
            style={styles.textBodyInner}
            onLayout={(ev) => {
                const { width: w, height: h } = ev.nativeEvent.layout;
                if (w > 0 && h > 0) setBodySize({ width: w, height: h });
            }}
        >
            <View style={styles.textAccentWrap}>
                <View style={[styles.textAccentBar, { backgroundColor: accentColor }]} />
                <View style={styles.textCopyStack}>
                    {copy.headline ? (
                        <>
                            <Text style={[styles.textHeadline, { color: textColor, fontFamily }]}>
                                {copy.headline}
                            </Text>
                            <View style={[styles.textRule, { backgroundColor: ruleColor }]} />
                        </>
                    ) : null}
                    <Text
                        style={[
                            styles.textBodyCopy,
                            { color: textColor, fontSize, lineHeight, fontFamily },
                        ]}
                    >
                        {copy.body}
                    </Text>
                </View>
            </View>

            {linkUrl ? (
                <View style={styles.textLinkWrap}>
                    <FeedLearnMoreSticker
                        onPress={() => setBrowserOpen(true)}
                        align="start"
                        size="compact"
                    />
                </View>
            ) : null}

            {post.stickers && post.stickers.length > 0 && bodySize.width > 0 ? (
                <FeedStickerOverlays
                    stickers={post.stickers}
                    containerWidth={bodySize.width}
                    containerHeight={bodySize.height}
                />
            ) : null}

            {tapPosition ? (
                <FeedDoubleTapLikeBurst key={burstKey} x={tapPosition.x} y={tapPosition.y} />
            ) : null}
        </View>
    );

    return (
        <>
            <Pressable
                onPress={handlePress}
                accessibilityLabel="Double tap to like"
                style={styles.textBodyPressable}
            >
                {card && card.colors.length >= 2 ? (
                    <LinearGradient colors={card.colors} style={styles.textSurface}>
                        {inner}
                    </LinearGradient>
                ) : (
                    <View
                        style={[
                            styles.textSurface,
                            { backgroundColor: card?.colors[0] || '#0E1117' },
                        ]}
                    >
                        {inner}
                    </View>
                )}
            </Pressable>
            {post.taggedUsers && post.taggedUsers.length > 0 ? (
                <View style={styles.taggedWrap}>
                    <TaggedAvatars
                        taggedUserHandles={post.taggedUsers}
                        onShowTaggedUsers={() => {}}
                    />
                </View>
            ) : null}
            <InAppLinkBrowserSheet
                visible={browserOpen}
                url={linkUrl}
                onClose={() => setBrowserOpen(false)}
            />
        </>
    );
});

export default function PostDetailScreen({ route, navigation }: any) {
    const { postId, openComments, fromCollection, initialPost } = route.params || {};
    const isFocused = useIsFocused();
    const insets = useSafeAreaInsets();
    const { user } = useAuth();
    const userId = user?.id ?? 'anon';
    const { width: screenWidth, height: windowHeight } = useWindowDimensions();
    const bottomSafePad = Math.max(insets.bottom, ox(16));
    const hideSaveAction = Boolean(fromCollection);

    const [post, setPost] = useState<Post | null>(() =>
        initialPost && String(initialPost.id) === String(postId) ? (initialPost as Post) : null,
    );
    const postRef = useRef<Post | null>(null);
    postRef.current = post;
    const [loading, setLoading] = useState(
        () => !(initialPost && String(initialPost.id) === String(postId)),
    );
    const [measuredDims, setMeasuredDims] = useState<{ width: number; height: number } | null>(null);
    const [isMuted, setIsMuted] = useState(true);
    const [shareModalOpen, setShareModalOpen] = useState(false);
    const [commentsSheetOpen, setCommentsSheetOpen] = useState(Boolean(openComments));
    const [captionExpanded, setCaptionExpanded] = useState(false);
    const [overflowVisible, setOverflowVisible] = useState(false);
    const [boostSheetOpen, setBoostSheetOpen] = useState(false);
    const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
    const [reclipConfirmOpen, setReclipConfirmOpen] = useState(false);
    const reclipSpin = useRef(new Animated.Value(0)).current;
    const [editModalVisible, setEditModalVisible] = useState(false);
    const [saveModalVisible, setSaveModalVisible] = useState(false);
    const [qrVisible, setQrVisible] = useState(false);
    const [createGroupOpen, setCreateGroupOpen] = useState(false);
    const [inviteGroupOpen, setInviteGroupOpen] = useState(false);
    const [overflowSaved, setOverflowSaved] = useState(false);
    const [overflowNotify, setOverflowNotify] = useState(false);
    const [carouselIndex, setCarouselIndex] = useState(0);

    useEffect(() => {
        setCaptionExpanded(false);
        setCarouselIndex(0);
        setMeasuredDims(null);
        void loadPost();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [postId]);

    useEffect(() => {
        if (openComments) {
            setCommentsSheetOpen(true);
        }
    }, [openComments, postId]);

    useEffect(() => {
        let mounted = true;
        void getGlobalVideoMutedNative().then((muted) => {
            if (mounted) setIsMuted(muted);
        });
        const unsub = subscribeGlobalVideoMuted(setIsMuted);
        return () => {
            mounted = false;
            unsub();
        };
    }, []);

    const toggleVideoMute = useCallback(() => {
        const next = !isMuted;
        setIsMuted(next);
        void setGlobalVideoMutedNative(next);
    }, [isMuted]);

    useFocusEffect(
        useCallback(() => {
            const current = postRef.current;
            if (current && isVideoPost(current)) {
                setActiveFeedVideoPostId(String(current.id));
            }
            return () => {
                flushScenesPostUpdates();
                setActiveFeedVideoPostId(null);
            };
        }, []),
    );

    useEffect(() => {
        if (!isFocused) {
            setActiveFeedVideoPostId(null);
        }
    }, [isFocused]);

    useEffect(() => {
        return () => {
            setActiveFeedVideoPostId(null);
        };
    }, []);

    useEffect(() => {
        if (!isFocused || !post || !isVideoPost(post)) return;
        setActiveFeedVideoPostId(String(post.id));
    }, [isFocused, post]);

    const syncPostOut = useCallback((next: Post | null | undefined) => {
        if (next?.id) setScenesPostUpdate(next);
    }, []);

    const carouselThumbItems = useMemo(
        () =>
            (post?.mediaItems || []).filter(
                (item) => item?.type === 'image' || item?.type === 'video',
            ),
        [post?.mediaItems],
    );

    const mediaSizingUrl = useMemo(() => {
        if (!post || isTextOnlyPost(post)) return null;
        const first = carouselThumbItems[0];
        if (first?.type === 'video' && post.videoPosterUrl) return post.videoPosterUrl;
        if (first?.url) return first.url;
        if (isVideoPost(post) && post.videoPosterUrl) return post.videoPosterUrl;
        return post.mediaUrl || post.mediaItems?.[0]?.url || null;
    }, [post, carouselThumbItems]);

    useEffect(() => {
        if (!mediaSizingUrl || !isLikelyImageUri(mediaSizingUrl)) {
            setMeasuredDims(null);
            return;
        }
        let cancelled = false;
        Image.getSize(
            mediaSizingUrl,
            (width, height) => {
                if (!cancelled && width > 0 && height > 0) {
                    setMeasuredDims({ width, height });
                }
            },
            () => {
                if (!cancelled) setMeasuredDims(null);
            },
        );
        return () => {
            cancelled = true;
        };
    }, [mediaSizingUrl, postId]);

    useEffect(() => {
        if (!overflowVisible || !post) return;
        let cancelled = false;
        (async () => {
            try {
                const cols = await getCollectionsForPost(userId, post.id);
                const n = await hasPostNotificationsPrefMobile(userId, post.id);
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
    }, [overflowVisible, post?.id, userId]);

    useEffect(() => {
        const sub = DeviceEventEmitter.addListener(
            'boostActivated',
            (payload: { postId?: string; feedType?: 'local' | 'regional' | 'national' }) => {
                const boostedId = payload?.postId ? String(payload.postId) : '';
                if (!boostedId) return;
                setPost((prev) =>
                    prev && String(prev.id) === boostedId
                        ? {
                              ...prev,
                              isBoosted: true,
                              boostFeedType: payload.feedType ?? prev.boostFeedType ?? 'regional',
                          }
                        : prev,
                );
            },
        );
        return () => sub.remove();
    }, []);

    const loadPost = async () => {
        try {
            let loadedPost: Post | null = null;

            if (initialPost && String(initialPost.id) === String(postId)) {
                loadedPost = initialPost as Post;
            }
            if (!loadedPost) {
                loadedPost = await getPostById(postId, userId);
            }
            if (!loadedPost) {
                loadedPost = await getPostFromCollectionPreviews(postId, userId);
            }
            if (loadedPost) {
                upsertLocalPost(loadedPost);
                const fresh = await getPostById(postId, userId);
                if (fresh) {
                    const snapshot =
                        initialPost && String(initialPost.id) === String(postId)
                            ? (initialPost as Post)
                            : loadedPost;
                    loadedPost = {
                        ...fresh,
                        mediaUrl: fresh.mediaUrl || snapshot.mediaUrl,
                        mediaType: fresh.mediaType || snapshot.mediaType,
                        mediaItems:
                            fresh.mediaItems && fresh.mediaItems.length > 0
                                ? fresh.mediaItems
                                : snapshot.mediaItems,
                        finalVideoUrl: fresh.finalVideoUrl || snapshot.finalVideoUrl,
                        videoPosterUrl: fresh.videoPosterUrl || snapshot.videoPosterUrl,
                    };
                }
            }

            setPost(loadedPost);
            if (loadedPost) {
                syncPostOut(loadedPost);
                await incrementViews(userId, postId);
            }
        } catch (err) {
            console.error('Error loading post:', err);
        } finally {
            setLoading(false);
        }
    };

    const toggleCollectionsSave = useCallback(async () => {
        const current = postRef.current;
        if (!current || hideSaveAction) return;
        try {
            const cols = await getCollectionsForPost(userId, current.id);
            if (cols.length > 0) {
                await unsavePost(userId, current.id);
                setPost((p) => {
                    const next = p ? { ...p, isBookmarked: false } : null;
                    syncPostOut(next);
                    return next;
                });
                setOverflowSaved(false);
            } else {
                await savePostToDefaultCollection(userId, current.id, current);
                setPost((p) => {
                    const next = p ? { ...p, isBookmarked: true } : null;
                    syncPostOut(next);
                    return next;
                });
                setOverflowSaved(true);
            }
        } catch (err) {
            console.error('Save toggle failed:', err);
        }
    }, [hideSaveAction, syncPostOut, userId]);

    const openShare = useCallback(() => {
        if (!postRef.current) return;
        setShareModalOpen(true);
    }, []);

    const openCommentsSheet = useCallback(() => {
        setCommentsSheetOpen(true);
    }, []);

    const handleLike = useCallback(async () => {
        const p = postRef.current;
        if (!p) return;
        try {
            const updated = await toggleLike(userId, p.id, p);
            setPost(updated);
            upsertLocalPost(updated);
            syncPostOut(updated);
        } catch (err) {
            console.error('Error liking post:', err);
        }
    }, [syncPostOut, userId]);

    const tryReclip = useCallback(async () => {
        const p = postRef.current;
        if (!p || !user?.handle) return;
        const norm = (h?: string) => String(h || '').trim().toLowerCase();
        const sourceHandle = p.isReclipped && p.originalUserHandle ? p.originalUserHandle : p.userHandle;
        if (norm(p.userHandle) === norm(user.handle) || norm(sourceHandle) === norm(user.handle)) {
            gazetteerAlert('Cannot reclip', 'You cannot reclip your own post.');
            return;
        }
        if (!p.userReclipped) {
            setReclipConfirmOpen(true);
            return;
        }
        reclipSpin.setValue(0);
        Animated.timing(reclipSpin, {
            toValue: -1,
            duration: 420,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
        }).start();
        const prevReclips = p.stats?.reclips ?? 0;
        const nextReclips = Math.max(0, prevReclips - 1);
        setReclipState(userId, p.id, false);
        setPost((prev) => {
            const next = prev
                ? {
                      ...prev,
                      userReclipped: false,
                      stats: {
                          likes: prev.stats?.likes ?? 0,
                          views: prev.stats?.views ?? prev.views_count ?? 0,
                          comments: prev.stats?.comments ?? 0,
                          shares: prev.stats?.shares ?? 0,
                          reclips: nextReclips,
                      },
                  }
                : null;
            syncPostOut(next);
            return next;
        });
        try {
            const result = await unreclipPost(userId, p.id, user.handle);
            if (result.originalPost) {
                setPost(result.originalPost);
                upsertLocalPost(result.originalPost);
            }
        } catch (err: any) {
            console.warn('Unreclip failed:', err);
            setReclipState(userId, p.id, true);
            reclipSpin.setValue(0);
            setPost((prev) =>
                prev
                    ? {
                          ...prev,
                          userReclipped: true,
                          stats: {
                              likes: prev.stats?.likes ?? 0,
                              views: prev.stats?.views ?? prev.views_count ?? 0,
                              comments: prev.stats?.comments ?? 0,
                              shares: prev.stats?.shares ?? 0,
                              reclips: prevReclips,
                          },
                      }
                    : null,
            );
            gazetteerAlert('Could not undo reclip', err?.message || 'Please try again.');
        }
    }, [reclipSpin, syncPostOut, user?.handle, userId]);

    const confirmPostDetailReclip = useCallback(async () => {
        const p = postRef.current;
        if (!p || !user?.handle) return;
        setReclipConfirmOpen(false);
        reclipSpin.setValue(0);
        const prevReclips = p.stats?.reclips ?? 0;
        const nextReclips = prevReclips + 1;
        setReclipState(userId, p.id, true);
        setPost((prev) => {
            const next = prev
                ? {
                      ...prev,
                      userReclipped: true,
                      stats: {
                          likes: prev.stats?.likes ?? 0,
                          views: prev.stats?.views ?? prev.views_count ?? 0,
                          comments: prev.stats?.comments ?? 0,
                          shares: prev.stats?.shares ?? 0,
                          reclips: nextReclips,
                      },
                  }
                : null;
            syncPostOut(next);
            return next;
        });
        try {
            const result = await reclipPost(userId, p.id, user.handle);
            if (result.originalPost) {
                setPost(result.originalPost);
                upsertLocalPost(result.originalPost);
            }
        } catch (err: any) {
            console.warn('Reclip failed:', err);
            setReclipState(userId, p.id, false);
            reclipSpin.setValue(0);
            setPost((prev) =>
                prev
                    ? {
                          ...prev,
                          userReclipped: false,
                          stats: {
                              likes: prev.stats?.likes ?? 0,
                              views: prev.stats?.views ?? prev.views_count ?? 0,
                              comments: prev.stats?.comments ?? 0,
                              shares: prev.stats?.shares ?? 0,
                              reclips: prevReclips,
                          },
                      }
                    : null,
            );
            gazetteerAlert('Could not reclip', err?.message || 'Please try again.');
        }
    }, [reclipSpin, syncPostOut, user?.handle, userId]);

    useEffect(() => {
        reclipSpin.setValue(0);
    }, [post?.id, reclipSpin]);

    const hideAndPopAfterArchiveOrDelete = useCallback(() => {
        navigation.goBack();
    }, [navigation]);

    if (loading) {
        return (
            <GazetteerScreenShell
                ambient={false}
                ambientVariant="passport"
                contentStyle={styles.centeredShell}
            >
                <ActivityIndicator size="large" color="#f472b6" />
            </GazetteerScreenShell>
        );
    }

    if (!post) {
        return (
            <GazetteerScreenShell
                ambient={false}
                ambientVariant="passport"
                contentStyle={styles.centeredShell}
            >
                <Text style={styles.errorText}>Post not found</Text>
            </GazetteerScreenShell>
        );
    }

    const textOnlyPost = isTextOnlyPost(post);
    const hasVisualMedia = Boolean(
        post.mediaUrl || (post.mediaItems && post.mediaItems.length > 0),
    );
    const mediaWidth = screenWidth;
    // Reserve space for header (~52) + author row (~56) + action row (~48) + meta (~72)
    // so media stays crisp (1:1 or 4:5 max) and the action bar stays above the fold.
    const availableMediaViewport = windowHeight - insets.top - bottomSafePad - ox(228);
    const detailMediaHeight = clampSinglePostMediaHeight(
        mediaWidth,
        post.width ?? measuredDims?.width,
        post.height ?? measuredDims?.height,
        availableMediaViewport,
    );

    const { isReclip, displayHandle, profileHandle, reclipperHandle } = getReclipDisplay(
        post,
        user?.handle,
    );
    const safeHandle = String(displayHandle || post.userHandle || 'User').trim() || 'User';
    const safeProfileHandle =
        String(profileHandle || post.userHandle || safeHandle).trim() || safeHandle;
    const isCurrentUser = Boolean(
        user?.handle &&
            String(user.handle).trim().toLowerCase() === safeProfileHandle.toLowerCase(),
    );
    const avatarSrc = isReclip
        ? post.originalUserAvatarUrl || getAvatarForHandle(safeProfileHandle)
        : isCurrentUser
          ? user?.avatarUrl || post.avatarUrl || getAvatarForHandle(safeProfileHandle)
          : post.avatarUrl || getAvatarForHandle(safeProfileHandle);
    const verifiedAccountType = resolveVerifiedAccountType(
        isCurrentUser ? user?.accountType : post.userAccountType,
    );
    const authorSubtext = buildAuthorSubtext(post);
    const displayCaption = getPostDisplayCaption(post);
    const captionNeedsToggle = displayCaption.length > 100 || displayCaption.includes('\n');
    const likesCount = post.stats?.likes ?? 0;
    const commentsCount = post.stats?.comments ?? post.comments_count ?? 0;
    const reclipsCount = post.stats?.reclips ?? 0;
    const sharesCount = post.stats?.shares ?? 0;
    const viewsCount = post.stats?.views ?? post.views_count ?? 0;
    const showStatsLine = viewsCount > 0 || reclipsCount > 0;
    const longAgeLabel = formatLongRelativeAge(post.createdAt);
    const viewerId = user?.id != null ? String(user.id) : undefined;
    const openProfile = () =>
        navigation.navigate('ViewProfile', { handle: safeProfileHandle });

    return (
        <GazetteerScreenShell
            ambient={false}
            ambientVariant="passport"
            contentStyle={styles.pageFill}
        >
            {/* 1. Compact left-aligned top navigation header */}
            <View style={styles.header}>
                <TouchableOpacity
                    onPress={() => navigation.goBack()}
                    style={styles.backBtn}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    accessibilityRole="button"
                    accessibilityLabel="Go back"
                >
                    <Icon name="arrow-back" size={ox(24)} color="#FFFFFF" />
                </TouchableOpacity>
                <Text style={styles.headerTitle} numberOfLines={1}>
                    Post
                </Text>
            </View>

            <ScrollView
                style={styles.page}
                contentContainerStyle={{ paddingBottom: bottomSafePad }}
                showsVerticalScrollIndicator={false}
            >
                {/* 2. Flat, full-width author header row */}
                <View style={styles.authorRow}>
                    <View style={styles.authorLeft}>
                        <StoryRingAvatar
                            handle={safeProfileHandle}
                            src={avatarSrc}
                            name={safeHandle.replace(/^@/, '').split('@')[0] || 'User'}
                            size={35}
                            viewerId={viewerId}
                            onPress={openProfile}
                        />
                        <TouchableOpacity
                            onPress={openProfile}
                            activeOpacity={0.8}
                            style={styles.authorTextBlock}
                        >
                            {isReclip && reclipperHandle ? (
                                <Text style={styles.reclipEyebrow} numberOfLines={1}>
                                    {`${String(reclipperHandle).replace(/^@/, '')} reclipped`}
                                </Text>
                            ) : null}
                            <View style={styles.authorNameLine}>
                                <Text style={styles.authorHandle} numberOfLines={1}>
                                    {safeHandle}
                                </Text>
                                <VerifiedBadge accountType={verifiedAccountType} size={14} />
                            </View>
                            {authorSubtext ? (
                                <Text style={styles.authorSubtext} numberOfLines={1}>
                                    {authorSubtext}
                                </Text>
                            ) : null}
                        </TouchableOpacity>
                    </View>

                    <TouchableOpacity
                        onPress={() => setOverflowVisible(true)}
                        style={styles.menuBtn}
                        activeOpacity={0.75}
                        hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
                        accessibilityRole="button"
                        accessibilityLabel="Post options"
                    >
                        <Icon name="flash" size={11} color="#FFFFFF" />
                        <Text style={styles.menuBtnText}>Menu</Text>
                    </TouchableOpacity>
                </View>

                {/* 3. Main post body (frameless, full-width, above the fold) */}
                {textOnlyPost ? (
                    <PostDetailTextBody
                        post={post}
                        onDoubleLike={() => {
                            void handleLike();
                        }}
                    />
                ) : hasVisualMedia ? (
                    <View
                        style={[styles.mediaStage, { width: mediaWidth, height: detailMediaHeight }]}
                        collapsable={false}
                        renderToHardwareTextureAndroid={false}
                    >
                        <FeedPostMedia
                            post={post}
                            carouselIndex={carouselIndex}
                            onCarouselIndexChange={setCarouselIndex}
                            width={mediaWidth}
                            height={detailMediaHeight}
                            mode="detail"
                            isActive={isFocused}
                            immediateVideoSurface
                            muted={isMuted || !isFocused}
                        />
                        {carouselThumbItems.length > 1 ? (
                            <FeedMediaCarouselThumbs
                                items={carouselThumbItems}
                                post={post}
                                activeIndex={carouselIndex}
                                onSelect={setCarouselIndex}
                                onShare={openShare}
                            />
                        ) : null}
                        {isVideoPost(post) ? (
                            <VideoMuteToggle muted={isMuted} onToggle={toggleVideoMute} />
                        ) : null}
                    </View>
                ) : null}

                {/* 4. Compact action row (outline icons + inline counts left, bookmark pinned right) */}
                <View style={styles.actionRow}>
                    <View style={styles.actionGroupLeft}>
                        <TouchableOpacity
                            onPress={() => {
                                void handleLike();
                            }}
                            style={styles.actionBtn}
                            activeOpacity={0.7}
                            hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                            accessibilityRole="button"
                            accessibilityLabel={`Like, ${likesCount}`}
                        >
                            <FeedLikeThumbsIcon
                                size={ACTION_ICON_SIZE}
                                filled={Boolean(post.userLiked)}
                                color="#FFFFFF"
                                strokeWidth={1.9}
                            />
                            <Text style={styles.actionCount}>{likesCount}</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            onPress={openCommentsSheet}
                            style={styles.actionBtn}
                            activeOpacity={0.7}
                            hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                            accessibilityRole="button"
                            accessibilityLabel={`Comments, ${commentsCount}`}
                        >
                            <FeedMessageSquareIcon
                                size={ACTION_ICON_SIZE}
                                color="#FFFFFF"
                                strokeWidth={1.9}
                            />
                            <Text style={styles.actionCount}>{commentsCount}</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            disabled={
                                isCurrentUser ||
                                Boolean(
                                    user?.handle &&
                                        String(user.handle).trim().toLowerCase() ===
                                            String(post.userHandle || '')
                                                .trim()
                                                .toLowerCase(),
                                ) ||
                                Boolean(
                                    post.isReclipped &&
                                        post.originalUserHandle &&
                                        user?.handle &&
                                        String(user.handle).trim().toLowerCase() ===
                                            String(post.originalUserHandle).trim().toLowerCase(),
                                )
                            }
                            onPress={() => {
                                void tryReclip();
                            }}
                            style={[
                                styles.actionBtn,
                                (isCurrentUser ||
                                    Boolean(
                                        post.isReclipped &&
                                            post.originalUserHandle &&
                                            user?.handle &&
                                            String(user.handle).trim().toLowerCase() ===
                                                String(post.originalUserHandle).trim().toLowerCase(),
                                    )) &&
                                    styles.actionBtnMuted,
                            ]}
                            activeOpacity={0.7}
                            hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                            accessibilityRole="button"
                            accessibilityLabel={
                                post.userReclipped ? `Undo reclip, ${reclipsCount}` : `Reclip, ${reclipsCount}`
                            }
                        >
                            <Animated.View
                                style={{
                                    transform: [
                                        {
                                            rotate: reclipSpin.interpolate({
                                                inputRange: [-1, 0, 1],
                                                outputRange: ['-180deg', '0deg', '180deg'],
                                            }),
                                        },
                                    ],
                                }}
                            >
                                <FeedRepeatIcon
                                    size={ACTION_ICON_SIZE}
                                    color="#FFFFFF"
                                    strokeWidth={1.9}
                                    checked={post.userReclipped === true}
                                />
                            </Animated.View>
                            <Text style={styles.actionCount}>{reclipsCount}</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            onPress={openShare}
                            style={styles.actionBtn}
                            activeOpacity={0.7}
                            hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                            accessibilityRole="button"
                            accessibilityLabel={`Share, ${sharesCount}`}
                        >
                            <FeedLiveShareIcon size={ACTION_ICON_SIZE} color="#FFFFFF" />
                            <Text style={styles.actionCount}>{sharesCount}</Text>
                        </TouchableOpacity>
                    </View>

                    {!hideSaveAction ? (
                        <TouchableOpacity
                            onPress={() => {
                                void toggleCollectionsSave();
                            }}
                            style={styles.saveBtn}
                            activeOpacity={0.7}
                            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                            accessibilityRole="button"
                            accessibilityLabel={post.isBookmarked ? 'Saved' : 'Save post'}
                            accessibilityState={{ selected: Boolean(post.isBookmarked) }}
                        >
                            <FeedBookmarkIcon
                                size={ACTION_ICON_SIZE}
                                color="#FFFFFF"
                                filled={Boolean(post.isBookmarked)}
                                strokeWidth={1.9}
                            />
                        </TouchableOpacity>
                    ) : null}
                </View>

                {/* Understated meta, caption, comments trigger, and timestamp */}
                <View style={styles.metaSection}>
                    {showStatsLine ? (
                        <Text style={styles.viewsLine}>
                            {`${viewsCount} ${viewsCount === 1 ? 'view' : 'views'} · ${reclipsCount} ${reclipsCount === 1 ? 'reclip' : 'reclips'}`}
                        </Text>
                    ) : null}

                    {!textOnlyPost && displayCaption.length > 0 ? (
                        <View style={styles.captionBlock}>
                            <Text
                                style={styles.captionText}
                                numberOfLines={captionExpanded ? undefined : 2}
                            >
                                <Text style={styles.captionHandle} onPress={openProfile}>
                                    {`${safeHandle} `}
                                </Text>
                                {displayCaption}
                            </Text>
                            {captionNeedsToggle ? (
                                <TouchableOpacity
                                    onPress={() => setCaptionExpanded((v) => !v)}
                                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                                >
                                    <Text style={styles.captionMore}>
                                        {captionExpanded ? 'less' : '... more'}
                                    </Text>
                                </TouchableOpacity>
                            ) : null}
                        </View>
                    ) : null}

                    {commentsCount > 0 ? (
                        <TouchableOpacity
                            onPress={openCommentsSheet}
                            activeOpacity={0.7}
                            hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                        >
                            <Text style={styles.viewCommentsLink}>
                                {commentsCount === 1
                                    ? 'View 1 comment'
                                    : `View all ${commentsCount} comments`}
                            </Text>
                        </TouchableOpacity>
                    ) : null}

                    {longAgeLabel ? <Text style={styles.timestampText}>{longAgeLabel}</Text> : null}
                </View>
            </ScrollView>

            {/* 5. Existing Gazetteer comments experience inside a bottom sheet modal */}
            <PostCommentsSheet
                postId={post.id}
                post={post}
                isOpen={commentsSheetOpen}
                variant="modal"
                commentAuthorHandle={user?.handle ?? ''}
                currentUserHandle={user?.handle}
                onCommentCountChange={(_pid, count) => {
                    setPost((p) => {
                        if (!p) return p;
                        const next = {
                            ...p,
                            comments_count: count,
                            stats: { ...p.stats, comments: count },
                        };
                        syncPostOut(next);
                        return next;
                    });
                }}
                onClose={() => setCommentsSheetOpen(false)}
            />

            <FeedShareModal
                post={post}
                isOpen={shareModalOpen}
                onClose={() => setShareModalOpen(false)}
                onShareSuccess={(sharedPostId) => {
                    setPost((p) =>
                        p && String(p.id) === String(sharedPostId)
                            ? { ...p, stats: { ...p.stats, shares: p.stats.shares + 1 } }
                            : p,
                    );
                }}
            />

            <PostOverflowMenuModal
                visible={overflowVisible}
                post={post}
                viewerUserId={userId}
                viewerHandle={user?.handle}
                isSaved={overflowSaved || hideSaveAction}
                hasNotifications={overflowNotify}
                onClose={() => setOverflowVisible(false)}
                onShare={openShare}
                onOpenSave={hideSaveAction ? undefined : () => setSaveModalVisible(true)}
                onSaveToggle={
                    hideSaveAction
                        ? undefined
                        : async () => {
                              await toggleCollectionsSave();
                              const cols = await getCollectionsForPost(userId, post.id);
                              setOverflowSaved(cols.length > 0);
                          }
                }
                onCreateGroup={() => setCreateGroupOpen(true)}
                onInviteToGroup={() => setInviteGroupOpen(true)}
                onShowQRCode={() => setQrVisible(true)}
                onBoost={() => {
                    setOverflowVisible(false);
                    setBoostSheetOpen(true);
                }}
                onArchive={async () => {
                    await markFeedPostArchivedMobile(userId, post.id);
                    hideAndPopAfterArchiveOrDelete();
                }}
                onToggleNotifications={async () => {
                    const next = !overflowNotify;
                    await setPostNotificationsPrefMobile(userId, post.id, next);
                    setOverflowNotify(next);
                }}
                onReclip={tryReclip}
                isFollowing={!!post.isFollowing}
                onEdit={() => {
                    setOverflowVisible(false);
                    setEditModalVisible(true);
                }}
                onUnfollow={async () => {
                    const updated = await toggleFollowForPost(
                        userId,
                        post.id,
                        post.userHandle,
                        user?.handle,
                    );
                    setPost((p) =>
                        p ? { ...p, isFollowing: updated?.isFollowing ?? !p.isFollowing } : null,
                    );
                }}
                onMute={async () => {
                    await muteFeedAuthorMobile(userId, post.userHandle);
                    gazetteerAlert('Muted', `${post.userHandle} was muted.`);
                    navigation.goBack();
                }}
                onHide={async () => {
                    await hideFeedPostMobile(userId, post.id);
                    navigation.goBack();
                }}
                onNotInterested={async () => {
                    await markNotInterestedFeedPostMobile(userId, post.id);
                    navigation.goBack();
                }}
                onDelete={async () => {
                    if (!user?.handle) return;
                    setDeleteConfirmOpen(true);
                }}
                onReport={async () => {
                    if (!post) return;
                    const reported = post;
                    const { openReportPost } = await import('../utils/reportPostSession');
                    openReportPost({
                        postId: reported.id,
                        authorHandle: reported.userHandle,
                        onHide: async () => {
                            await hideFeedPostMobile(userId, reported.id);
                            navigation.goBack();
                        },
                        onMute: async () => {
                            await muteFeedAuthorMobile(userId, reported.userHandle);
                            navigation.goBack();
                        },
                        onBlock: async () => {
                            if (user?.handle) {
                                await blockUser(user.handle, reported.userHandle);
                                await blockFeedAuthorMobile(userId, reported.userHandle);
                            }
                            navigation.goBack();
                        },
                    });
                }}
                onBlock={() =>
                    new Promise<void>((resolve) => {
                        if (!user?.handle) {
                            resolve();
                            return;
                        }
                        gazetteerAlert('Block user?', `Hide ${post.userHandle} from your feed?`, [
                            { text: 'Cancel', style: 'cancel', onPress: () => resolve() },
                            {
                                text: 'Block',
                                style: 'destructive',
                                onPress: () => {
                                    void (async () => {
                                        await blockUser(user.handle, post.userHandle);
                                        gazetteerAlert(
                                            'Blocked',
                                            `${post.userHandle} was blocked.`,
                                            [{ text: 'OK', onPress: () => navigation.goBack() }],
                                        );
                                        resolve();
                                    })();
                                },
                            },
                        ]);
                    })
                }
            />

            <ReclipConfirmSheet
                visible={reclipConfirmOpen}
                onCancel={() => setReclipConfirmOpen(false)}
                onConfirm={() => {
                    void confirmPostDetailReclip();
                }}
            />

            <DeletePostConfirmSheet
                visible={deleteConfirmOpen}
                onDismiss={() => setDeleteConfirmOpen(false)}
                onConfirm={() => {
                    setDeleteConfirmOpen(false);
                    if (!user?.handle || !post) return;
                    void (async () => {
                        try {
                            await deletePost(userId, post.id, user.handle);
                            hideAndPopAfterArchiveOrDelete();
                        } catch (e) {
                            console.error('Delete post failed:', e);
                            gazetteerAlert('Error', 'Could not delete this post.');
                        }
                    })();
                }}
            />

            {post && saveModalVisible ? (
                <SavePostModal
                    post={post}
                    userId={userId}
                    visible={saveModalVisible}
                    onClose={() => setSaveModalVisible(false)}
                    onSaved={async () => {
                        const cols = await getCollectionsForPost(userId, post.id);
                        setOverflowSaved(cols.length > 0);
                        setPost((p) => (p ? { ...p, isBookmarked: cols.length > 0 } : null));
                    }}
                />
            ) : null}

            {post && qrVisible ? (
                <QRCodeModal post={post} visible={qrVisible} onClose={() => setQrVisible(false)} />
            ) : null}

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

            <PickGroupToInviteFeedUserModal
                visible={inviteGroupOpen}
                inviteeHandle={post?.userHandle || ''}
                onClose={() => setInviteGroupOpen(false)}
            />

            {post && editModalVisible ? (
                <EditPostModal
                    post={post}
                    visible={editModalVisible}
                    onClose={() => setEditModalVisible(false)}
                    onSave={async (text, location, venue, landmark) => {
                        try {
                            await apiUpdatePost(post.id, {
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
                        setPost((p) =>
                            p ? applyEditedPostFields(p, { text, location, venue, landmark }) : null,
                        );
                    }}
                />
            ) : null}

            <BoostSelectionModal
                isOpen={boostSheetOpen && post != null}
                post={post}
                selectedPost={post}
                onClose={() => setBoostSheetOpen(false)}
                onSelect={(feedType, price, meta) => {
                    const boostedPostId = post?.id;
                    setBoostSheetOpen(false);
                    navigation.navigate('Payment', {
                        postId: boostedPostId,
                        boostFeedType: feedType,
                        boostAmount: price,
                        boostMeta: meta,
                    });
                }}
            />
        </GazetteerScreenShell>
    );
}

const styles = StyleSheet.create({
    pageFill: {
        flex: 1,
        backgroundColor: CANVAS_BG,
    },
    centeredShell: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: CANVAS_BG,
    },
    header: {
        height: ox(52),
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(16),
        paddingHorizontal: ox(12),
        backgroundColor: CANVAS_BG,
    },
    backBtn: {
        width: ox(36),
        height: ox(36),
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: {
        fontSize: ox(19),
        fontWeight: '700',
        color: '#FFFFFF',
        letterSpacing: 0.1,
    },
    page: {
        flex: 1,
        backgroundColor: CANVAS_BG,
    },
    authorRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: ox(12),
        paddingVertical: ox(10),
        backgroundColor: CANVAS_BG,
    },
    authorLeft: {
        flex: 1,
        minWidth: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(10),
        marginRight: ox(10),
    },
    authorTextBlock: {
        flex: 1,
        minWidth: 0,
        justifyContent: 'center',
    },
    reclipEyebrow: {
        fontSize: ox(11),
        color: 'rgba(255,255,255,0.52)',
        marginBottom: 1,
    },
    authorNameLine: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(5),
    },
    authorHandle: {
        flexShrink: 1,
        fontSize: ox(14),
        fontWeight: '700',
        color: '#FFFFFF',
        includeFontPadding: false,
    },
    authorSubtext: {
        marginTop: 2,
        fontSize: ox(12),
        color: 'rgba(255,255,255,0.6)',
        includeFontPadding: false,
    },
    menuBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(4),
        paddingHorizontal: ox(10),
        paddingVertical: ox(6),
        borderRadius: 999,
        backgroundColor: 'rgba(255,255,255,0.08)',
    },
    menuBtnText: {
        fontSize: ox(12),
        fontWeight: '600',
        color: '#FFFFFF',
        includeFontPadding: false,
    },
    mediaStage: {
        backgroundColor: CANVAS_BG,
        overflow: 'hidden',
    },
    textBodyPressable: {
        width: '100%',
    },
    textSurface: {
        width: '100%',
        paddingHorizontal: ox(16),
        paddingVertical: ox(20),
        overflow: 'hidden',
    },
    textBodyInner: {
        position: 'relative',
        width: '100%',
    },
    textAccentWrap: {
        flexDirection: 'row',
        alignItems: 'stretch',
        gap: ox(12),
    },
    textAccentBar: {
        width: 3,
        borderRadius: 2,
    },
    textCopyStack: {
        flex: 1,
        minWidth: 0,
    },
    textHeadline: {
        fontSize: ox(18),
        lineHeight: ox(24),
        fontWeight: '700',
        marginBottom: ox(8),
    },
    textRule: {
        height: StyleSheet.hairlineWidth,
        width: '100%',
        marginBottom: ox(10),
    },
    textBodyCopy: {
        fontWeight: '500',
    },
    textLinkWrap: {
        marginTop: ox(14),
        alignItems: 'flex-start',
    },
    taggedWrap: {
        paddingHorizontal: ox(12),
        paddingTop: ox(8),
        alignItems: 'flex-start',
    },
    actionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: ox(12),
        paddingVertical: ox(10),
        backgroundColor: CANVAS_BG,
    },
    actionGroupLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(18),
    },
    actionBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(5),
        minHeight: ox(32),
    },
    actionBtnMuted: {
        opacity: 0.4,
    },
    actionCount: {
        fontSize: ox(13.5),
        fontWeight: '600',
        color: '#FFFFFF',
        fontVariant: ['tabular-nums'],
        includeFontPadding: false,
    },
    saveBtn: {
        minHeight: ox(32),
        minWidth: ox(32),
        alignItems: 'flex-end',
        justifyContent: 'center',
    },
    metaSection: {
        paddingHorizontal: ox(12),
        paddingBottom: ox(12),
        gap: ox(5),
    },
    viewsLine: {
        fontSize: ox(12.5),
        fontWeight: '500',
        color: 'rgba(255,255,255,0.62)',
    },
    captionBlock: {
        marginTop: ox(1),
    },
    captionHandle: {
        fontWeight: '700',
        color: '#FFFFFF',
    },
    captionText: {
        fontSize: ox(14),
        lineHeight: ox(20),
        color: '#F3F4F6',
    },
    captionMore: {
        marginTop: ox(2),
        fontSize: ox(13),
        fontWeight: '500',
        color: 'rgba(255,255,255,0.55)',
    },
    viewCommentsLink: {
        marginTop: ox(2),
        fontSize: ox(13.5),
        color: 'rgba(255,255,255,0.58)',
    },
    timestampText: {
        marginTop: ox(2),
        fontSize: ox(11.5),
        color: 'rgba(255,255,255,0.45)',
    },
    errorText: {
        fontSize: ox(16),
        color: '#EF4444',
        textAlign: 'center',
        marginTop: ox(40),
    },
});
