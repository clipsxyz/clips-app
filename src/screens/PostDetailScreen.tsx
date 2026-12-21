import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import {
    View,
    Text,
    StyleSheet,
    Image,
    TouchableOpacity,
    ActivityIndicator,
    ScrollView,
    KeyboardAvoidingView,
    Platform,
    DeviceEventEmitter,
    useWindowDimensions,
} from 'react-native';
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
    setReclipState,
    upsertLocalPost,
} from '../api/posts';
import { blockUser } from '../api/messages';
import { getCollectionsForPost, getPostFromCollectionPreviews, savePostToDefaultCollection, unsavePost } from '../api/collections';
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
import FeedPostHeader from '../components/FeedPostHeader.native';
import FeedCaptionText from '../components/FeedCaptionText.native';
import FeedEngagementRow from '../components/FeedEngagementRow';
import FeedTextOnlyFeedLayout from '../components/FeedTextOnlyFeedLayout.native';
import {
    blockFeedAuthorMobile,
    hideFeedPostMobile,
    markNotInterestedFeedPostMobile,
    muteFeedAuthorMobile,
} from '../utils/feedContentPrefsMobile';
import type { Post } from '../types';
import { isTextOnlyPost, isVideoPost } from '../utils/effectiveTextPostStyleNative';
import { applyEditedPostFields, getPostDisplayCaption } from '../utils/feedPostMeta';
import { feedMediaHeight, RATIO_PORTRAIT_9_16 } from '../utils/mediaAspectRatio';
import FeedShareModal from '../components/FeedShareModal';
import {
    FEED_CARD_BG,
    FEED_CARD_HEADER_WRAP,
    FEED_CARD_RADIUS,
    FEED_CARD_SHELL_BORDER_COLOR,
    FEED_CARD_SHELL_BORDER_WIDTH,
    FEED_PAGE_BG,
} from '../components/FeedPageLayout.native';
import PostOverflowMenuModal from '../components/PostOverflowMenuModal';
import DeletePostConfirmSheet from '../components/DeletePostConfirmSheet.native';
import EditPostModal from '../components/EditPostModal.native';
import SavePostModal from '../components/SavePostModal.native';
import QRCodeModal from '../components/QRCodeModal.native';
import CreateGroupModal from '../components/CreateGroupModal.native';
import PickGroupToInviteFeedUserModal from '../components/PickGroupToInviteFeedUserModal.native';
import PostCommentsSheet from '../components/PostCommentsSheet';
import { updatePost as apiUpdatePost } from '../api/client';
import { toggleFollowForPost } from '../api/posts';
import { flushScenesPostUpdates, setScenesPostUpdate } from '../utils/scenesPostSyncNative';
import { ox } from '../constants/nativeOpticalScale';
import { setActiveFeedVideoPostId } from '../utils/feedActiveVideoNative';
import {
    getGlobalVideoMutedNative,
    setGlobalVideoMutedNative,
    subscribeGlobalVideoMuted,
} from '../utils/globalVideoMuteNative';

export default function PostDetailScreen({ route, navigation }: any) {
    const { postId, openComments, fromCollection, initialPost } = route.params || {};
    const isFocused = useIsFocused();
    const insets = useSafeAreaInsets();
    const { user } = useAuth();
    const userId = user?.id ?? 'anon';
    const { width: screenWidth, height: windowHeight } = useWindowDimensions();
    const bottomSafePad = Math.max(insets.bottom, ox(12));
    const hideSaveAction = Boolean(fromCollection);

    const [post, setPost] = useState<Post | null>(() =>
        initialPost && String(initialPost.id) === String(postId) ? (initialPost as Post) : null,
    );
    /** Latest post for the fullscreen route's handlers (they outlive a single render). */
    const postRef = useRef<Post | null>(null);
    postRef.current = post;
    const [loading, setLoading] = useState(
        () => !(initialPost && String(initialPost.id) === String(postId)),
    );
    const [mediaHeight, setMediaHeight] = useState(() =>
        Math.round(screenWidth / RATIO_PORTRAIT_9_16),
    );
    const [isMuted, setIsMuted] = useState(true);
    const [shareModalOpen, setShareModalOpen] = useState(false);
    const [composerFocusNonce, setComposerFocusNonce] = useState(0);
    const scrollRef = useRef<ScrollView>(null);
    const [overflowVisible, setOverflowVisible] = useState(false);
    const [boostSheetOpen, setBoostSheetOpen] = useState(false);
    const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
    const [editModalVisible, setEditModalVisible] = useState(false);
    const [saveModalVisible, setSaveModalVisible] = useState(false);
    const [qrVisible, setQrVisible] = useState(false);
    const [createGroupOpen, setCreateGroupOpen] = useState(false);
    const [inviteGroupOpen, setInviteGroupOpen] = useState(false);
    const [overflowSaved, setOverflowSaved] = useState(false);
    const [overflowNotify, setOverflowNotify] = useState(false);
    const [carouselIndex, setCarouselIndex] = useState(0);

    useEffect(() => {
        loadPost();
    }, [postId]);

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

    const focusCommentComposer = useCallback(() => {
        setComposerFocusNonce((nonce) => nonce + 1);
    }, []);

    const composerScrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const scrollComposerIntoView = useCallback(() => {
        if (composerScrollTimer.current) clearTimeout(composerScrollTimer.current);
        // One settle after the keyboard inset, so focus does not jump twice.
        composerScrollTimer.current = setTimeout(() => {
            composerScrollTimer.current = null;
            scrollRef.current?.scrollToEnd({ animated: true });
        }, Platform.OS === 'ios' ? 60 : 120);
    }, []);

    useEffect(() => {
        return () => {
            if (composerScrollTimer.current) clearTimeout(composerScrollTimer.current);
        };
    }, []);

    useEffect(() => {
        if (!openComments) return;
        setComposerFocusNonce(1);
    }, [openComments, postId]);

    useEffect(() => {
        setCarouselIndex(0);
    }, [postId]);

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
            setMediaHeight(Math.round(screenWidth / RATIO_PORTRAIT_9_16));
            return;
        }
        Image.getSize(
            mediaSizingUrl,
            (width, height) => {
                const next = feedMediaHeight(screenWidth, width, height, {
                    fullscreenPortrait: true,
                });
                setMediaHeight(next);
            },
            () => {
                setMediaHeight(Math.round(screenWidth / RATIO_PORTRAIT_9_16));
            }
        );
    }, [mediaSizingUrl, screenWidth, postId]);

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

            // Prefer the grid snapshot so MP4 URLs from the profile list are not lost.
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
                    const snapshot = initialPost && String(initialPost.id) === String(postId)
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

    const toggleCollectionsSave = async () => {
        if (!post || hideSaveAction) return;
        try {
            const cols = await getCollectionsForPost(userId, post.id);
            if (cols.length > 0) {
                await unsavePost(userId, post.id);
                setPost((p) => {
                    const next = p ? { ...p, isBookmarked: false } : null;
                    syncPostOut(next);
                    return next;
                });
                setOverflowSaved(false);
            } else {
                await savePostToDefaultCollection(userId, post.id, post);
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
    };

    const openShare = async () => {
        if (!post) return;
        setShareModalOpen(true);
    };

    const handleLike = async () => {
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
    };

    const tryReclip = async () => {
        const p = postRef.current;
        if (!p || !user?.handle) return;
        const norm = (h?: string) => String(h || '').trim().toLowerCase();
        if (norm(p.userHandle) === norm(user.handle)) {
            gazetteerAlert('Cannot reclip', 'You cannot reclip your own post.');
            return;
        }
        if (p.userReclipped) {
            gazetteerAlert('Already reclipped', 'You have already reclipped this post.');
            return;
        }
        const prevReclips = p.stats?.reclips ?? 0;
        const newReclips = prevReclips + 1;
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
                          reclips: newReclips,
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
    };

    const hideAndPopAfterArchiveOrDelete = () => {
        navigation.goBack();
    };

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
    const pageGutter = ox(16);
    const cardMediaWidth = fromCollection
        ? screenWidth - ox(48)
        : screenWidth - pageGutter * 2;
    const portraitFillHeight = feedMediaHeight(cardMediaWidth, post.width, post.height, {
        fullscreenPortrait: true,
    });
    const maxPortraitHeight = Math.round(cardMediaWidth / RATIO_PORTRAIT_9_16);
    const detailMediaHeight = textOnlyPost
        ? Math.min(cardMediaWidth * 0.55, windowHeight * 0.32)
        : Math.min(portraitFillHeight || mediaHeight, maxPortraitHeight);
    const isCurrentUser = Boolean(
        user?.handle &&
            String(user.handle).trim().toLowerCase() ===
                String(post.userHandle).trim().toLowerCase(),
    );
    const displayCaption = getPostDisplayCaption(post);
    const openProfile = () =>
        navigation.navigate('ViewProfile', { handle: post.userHandle });

    return (
        <GazetteerScreenShell
            ambient={false}
            ambientVariant="passport"
            contentStyle={styles.pageFill}
        >
            <KeyboardAvoidingView
                style={styles.keyboardWrap}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={styles.headerSide}>
                    <Icon name="arrow-back" size={ox(24)} color="#FFFFFF" />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Post</Text>
                <View style={styles.headerSide} />
            </View>

            <ScrollView
                ref={scrollRef}
                style={styles.page}
                contentContainerStyle={{
                    paddingTop: ox(12),
                    paddingBottom: bottomSafePad,
                }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
            >
                <View style={styles.card} collapsable={false}>
                    {textOnlyPost ? (
                        <FeedTextOnlyFeedLayout
                            post={post}
                            viewerHandle={user?.handle}
                            cardWidth={cardMediaWidth}
                            isCurrentUser={isCurrentUser}
                            onAvatarPress={openProfile}
                            onProfileMenuPress={openProfile}
                            onOverflowPress={() => setOverflowVisible(true)}
                            onDoubleLike={() => {
                                void handleLike();
                            }}
                        />
                    ) : (
                    <>
                    <View style={FEED_CARD_HEADER_WRAP}>
                        <FeedPostHeader
                            post={post}
                            viewerHandle={user?.handle}
                            isCurrentUser={isCurrentUser}
                            onAvatarPress={openProfile}
                            onProfileMenuPress={openProfile}
                            onOverflowPress={() => setOverflowVisible(true)}
                        />
                    </View>
                    {hasVisualMedia ? (
                        <View
                            style={[styles.mediaStage, { height: detailMediaHeight }]}
                            collapsable={false}
                            renderToHardwareTextureAndroid={false}
                        >
                            <FeedPostMedia
                                post={post}
                                carouselIndex={carouselIndex}
                                onCarouselIndexChange={setCarouselIndex}
                                width={cardMediaWidth}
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
                                    onShare={() => {
                                        void openShare();
                                    }}
                                />
                            ) : null}
                            {isVideoPost(post) ? (
                                <VideoMuteToggle
                                    muted={isMuted}
                                    onToggle={toggleVideoMute}
                                />
                            ) : null}
                        </View>
                    ) : null}
                    </>
                    )}

                    <View style={styles.metaBlock}>
                        {!textOnlyPost && displayCaption.length > 0 && hasVisualMedia ? (
                            <View style={styles.captionWrap}>
                                <FeedCaptionText caption={displayCaption} />
                            </View>
                        ) : null}

                        <View style={styles.engagementBar}>
                            <FeedEngagementRow
                                likes={post.stats?.likes ?? 0}
                                comments={post.stats?.comments ?? 0}
                                shares={post.stats?.shares ?? 0}
                                reclips={post.stats?.reclips ?? 0}
                                userLiked={post.userLiked}
                                userReclipped={post.userReclipped}
                                isSaved={post.isBookmarked}
                                onLike={() => {
                                    void handleLike();
                                }}
                                onComment={focusCommentComposer}
                                onReclip={() => {
                                    void tryReclip();
                                }}
                                onShare={() => {
                                    void openShare();
                                }}
                                onSave={
                                    hideSaveAction
                                        ? undefined
                                        : () => {
                                              void toggleCollectionsSave();
                                          }
                                }
                                showShareToStories={false}
                                showShare
                                showReclip
                                showSave={!hideSaveAction}
                                showSaveLabel={false}
                                distributed
                                tone="feed"
                            />
                        </View>

                        <View style={styles.statsContainer}>
                            <Text style={styles.statsText}>
                                {post?.stats?.views ?? post?.views_count ?? 0} views
                            </Text>
                            <Text style={styles.statsText}>
                                {post?.stats?.reclips ?? 0} reclips
                            </Text>
                        </View>
                    </View>
                </View>

                <View>
                    <PostCommentsSheet
                        postId={post.id}
                        post={post}
                        isOpen
                        variant="detailInline"
                        commentAuthorHandle={user?.handle ?? ''}
                        currentUserHandle={user?.handle}
                        focusComposerNonce={composerFocusNonce}
                        onComposerFocus={scrollComposerIntoView}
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
                        onClose={() => {}}
                    />
                </View>
            </ScrollView>
            </KeyboardAvoidingView>

            <FeedShareModal
                post={post}
                isOpen={shareModalOpen}
                onClose={() => setShareModalOpen(false)}
                onShareSuccess={(postId) => {
                    setPost((p) =>
                        p && String(p.id) === String(postId)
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
                    const updated = await toggleFollowForPost(userId, post.id, post.userHandle, user?.handle);
                    setPost((p) =>
                        p ? { ...p, isFollowing: updated?.isFollowing ?? !p.isFollowing } : null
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
                                            [{ text: 'OK', onPress: () => navigation.goBack() }]
                                        );
                                        resolve();
                                    })();
                                },
                            },
                        ]);
                    })
                }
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
                            p ? applyEditedPostFields(p, { text, location, venue, landmark }) : null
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
                    const postId = post?.id;
                    setBoostSheetOpen(false);
                    navigation.navigate('Payment', {
                        postId,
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
        backgroundColor: FEED_PAGE_BG,
    },
    centeredShell: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: FEED_PAGE_BG,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: ox(16),
        paddingVertical: ox(8),
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: 'rgba(255,255,255,0.12)',
        backgroundColor: FEED_PAGE_BG,
    },
    headerSide: {
        width: ox(44),
        height: ox(44),
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: {
        fontSize: ox(18),
        fontWeight: 'bold',
        color: '#FFFFFF',
    },
    page: {
        flex: 1,
        backgroundColor: FEED_PAGE_BG,
        paddingHorizontal: ox(16),
    },
    card: {
        backgroundColor: FEED_CARD_BG,
        borderRadius: FEED_CARD_RADIUS,
        borderWidth: FEED_CARD_SHELL_BORDER_WIDTH,
        borderColor: FEED_CARD_SHELL_BORDER_COLOR,
        overflow: 'hidden',
    },
    mediaStage: {
        width: '100%',
        backgroundColor: '#000000',
        overflow: 'hidden',
    },
    metaBlock: {
        flexGrow: 0,
        flexShrink: 0,
        backgroundColor: FEED_CARD_BG,
    },
    captionWrap: {
        paddingHorizontal: ox(12),
        paddingTop: ox(8),
        paddingBottom: ox(4),
    },
    engagementBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        width: '100%',
        paddingHorizontal: ox(12),
        paddingVertical: ox(8),
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: 'rgba(255,255,255,0.06)',
        minWidth: 0,
        backgroundColor: FEED_CARD_BG,
    },
    statsContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: ox(16),
        paddingBottom: ox(10),
        paddingTop: ox(2),
    },
    statsText: {
        fontSize: ox(13),
        color: '#94A3B8',
        fontWeight: '600',
    },
    keyboardWrap: {
        flex: 1,
    },
    errorText: {
        fontSize: ox(16),
        color: '#EF4444',
        textAlign: 'center',
        marginTop: ox(40),
    },
});
