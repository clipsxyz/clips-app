import React, { useEffect, useMemo, useRef, useState } from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import {
    ActivityIndicator,
    Dimensions,
    Image,
    Keyboard,
    KeyboardAvoidingView,
    Modal,
    Platform,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
    type ImageSourcePropType,
    type KeyboardEvent,
    type LayoutChangeEvent,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/Auth';
import {
    createStory,
    deleteStorySharedFromPost,
    fetchStoryGroupByHandle,
} from '../api/stories';
import { incrementShares } from '../api/posts';
import {
    buildSharePostToStoriesPayload,
    clipShareTextForStories,
    forgetPostSharedToStories,
    postIsLiveOnStories,
    rememberPostSharedToStories,
    STORY_SHARE_STILL_LIVE_MESSAGE,
    syncLiveSharedPostsForUser,
} from '../utils/sharePostToStories';
import { uploadFileFromUri } from '../utils/uploadFileNative';
import { emitStoriesRefresh } from '../utils/storiesRefreshNative';
import { showUploadOverlayNative } from '../utils/uploadOverlayNative';
import {
    getPostMediaUrl,
    getStoryVideoPosterSource,
    isVideoUrl,
    resolveStoryMediaUrl,
} from '../utils/storyMediaNative';
import { isTextOnlyPost, isVideoPost } from '../utils/effectiveTextPostStyleNative';
import {
    isVideoMediaUri,
    resolveCarouselItemStillUri,
    siblingJpegFromVideoUrl,
} from '../utils/postMedia';
import type { Post, StickerOverlay } from '../types';
import ShareTextStoryCapture, {
    type ShareTextStoryCaptureHandle,
} from './ShareTextStoryCapture.native';
import { isTextCardStyleId, TEXT_CARD_STYLES } from '../utils/textCardStyles';
import { gradientColorsFromCss } from '../utils/storyTextStyleNative';
import UserTaggingModalNative from './UserTaggingModal.native';
import StorySafeVideo from './stories/StorySafeVideo.native';
import { ox } from '../constants/nativeOpticalScale';

type Props = {
    visible: boolean;
    post: Post | null;
    onClose: () => void;
    onShareSuccess?: (postId: string) => void;
    /** Pin feed scroll — mounting/unmounting this Modal jumps FlatList on Android. */
    onShow?: () => void;
    onDismiss?: () => void;
};

function stillUri(raw?: string | null): string | undefined {
    const trimmed = String(raw || '').trim();
    if (!trimmed || isVideoMediaUri(trimmed) || isVideoUrl(trimmed)) return undefined;
    const uri = resolveStoryMediaUrl(trimmed) || trimmed;
    if (!uri || isVideoUrl(uri) || isVideoMediaUri(uri)) return undefined;
    return uri;
}

function sharePreviewSources(post: Post, mediaUrl?: string, posterUrl?: string): ImageSourcePropType[] {
    const sources: ImageSourcePropType[] = [];
    const seen = new Set<string>();
    const pushSource = (source?: ImageSourcePropType) => {
        if (!source) return;
        const key =
            typeof source === 'number'
                ? `n:${source}`
                : typeof source === 'object' && source && 'uri' in source
                  ? `u:${String(source.uri || '')}`
                  : '';
        if (!key || seen.has(key)) return;
        seen.add(key);
        sources.push(source);
    };
    const pushUri = (raw?: string | null) => {
        const uri = stillUri(raw);
        if (uri) pushSource({ uri });
    };

    const items = (post.mediaItems || []).filter(
        (item) => item?.type === 'image' || item?.type === 'video',
    );
    const firstItem = items[0] as
        | { posterUrl?: string; thumbnailUrl?: string; thumbnail_url?: string }
        | undefined;
    pushUri(firstItem?.posterUrl);
    pushUri(firstItem?.thumbnailUrl);
    pushUri(firstItem?.thumbnail_url);
    pushSource(getStoryVideoPosterSource(mediaUrl || post.mediaUrl, post));
    pushUri(posterUrl);
    pushUri(post.videoPosterUrl);
    pushUri(post.thumbnailUrl);
    pushUri(post.thumbnail_url);
    items.forEach((item, index) => {
        pushUri(resolveCarouselItemStillUri(item, post, index, items));
        if (item?.type === 'image') pushUri(item.url);
        pushUri((item as { posterUrl?: string } | undefined)?.posterUrl);
        pushUri(siblingJpegFromVideoUrl(item?.url));
    });
    pushUri(siblingJpegFromVideoUrl(mediaUrl));
    pushUri(siblingJpegFromVideoUrl(post.mediaUrl));
    if (!isVideoPost(post) && !isVideoUrl(mediaUrl) && !isVideoMediaUri(mediaUrl)) {
        pushUri(mediaUrl);
        pushUri(post.mediaUrl);
        pushUri(getPostMediaUrl(post));
    }
    return sources;
}

function makeTextSticker(id: string, text: string, y: number): StickerOverlay {
    return {
        id,
        stickerId: id,
        sticker: {
            id,
            name: 'Text',
            category: 'Text',
        },
        x: 50,
        y,
        scale: 1,
        rotation: 0,
        opacity: 1,
        textContent: text,
        textColor: '#FFFFFF',
        fontSize: 'medium',
    };
}

export default function ShareToStoriesModal({
    visible,
    post,
    onClose,
    onShareSuccess,
    onShow,
    onDismiss,
}: Props) {
    const { user } = useAuth();
    const insets = useSafeAreaInsets();
    const [isSharing, setIsSharing] = useState(false);
    const [isRemoving, setIsRemoving] = useState(false);
    const [alreadyLive, setAlreadyLive] = useState(false);
    const [caption, setCaption] = useState('');
    const [taggedUsers, setTaggedUsers] = useState<string[]>([]);
    const [activePanel, setActivePanel] = useState<'none' | 'tagging'>('none');
    const [isEditingCaption, setIsEditingCaption] = useState(false);
    const [previewIndex, setPreviewIndex] = useState(0);
    const [previewEpoch, setPreviewEpoch] = useState(0);
    const [tagAnchorY, setTagAnchorY] = useState(36);
    const [keyboardHeight, setKeyboardHeight] = useState(0);
    const [rootHeight, setRootHeight] = useState(Dimensions.get('window').height);
    const [stageBox, setStageBox] = useState({ width: 0, height: 0 });
    const restRootHeightRef = useRef(Dimensions.get('window').height);
    const textCaptureRef = useRef<ShareTextStoryCaptureHandle>(null);
    const captionInputRef = useRef<TextInput>(null);

    useEffect(() => {
        if (!visible) return;
        setCaption('');
        setTaggedUsers([]);
        setActivePanel('none');
        setIsEditingCaption(false);
        setPreviewIndex(0);
        setPreviewEpoch(0);
        setTagAnchorY(36);
        setKeyboardHeight(0);
        setStageBox({ width: 0, height: 0 });
        restRootHeightRef.current = Dimensions.get('window').height;
        captionInputRef.current?.blur();
        Keyboard.dismiss();
    }, [visible, post?.id]);

    useEffect(() => {
        if (!visible) return;
        const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
        const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
        const onShow = (event: KeyboardEvent) => {
            setKeyboardHeight(event.endCoordinates?.height ?? 0);
        };
        const onHide = () => {
            setKeyboardHeight(0);
            restRootHeightRef.current = Dimensions.get('window').height;
        };
        const showSub = Keyboard.addListener(showEvent, onShow);
        const hideSub = Keyboard.addListener(hideEvent, onHide);
        return () => {
            showSub.remove();
            hideSub.remove();
        };
    }, [visible]);

    // Re-sync from THIS viewer's Shorts only — never treat another account's share as ours.
    useEffect(() => {
        if (!visible || !post?.id || !user?.id) {
            setAlreadyLive(false);
            return;
        }
        const userId = String(user.id);
        const postId = String(post.id);
        let cancelled = false;
        setAlreadyLive(postIsLiveOnStories(userId, postId));
        void (async () => {
            try {
                const handle = String(user.handle || '').trim();
                if (handle) {
                    const group = await fetchStoryGroupByHandle(handle);
                    syncLiveSharedPostsForUser(userId, group?.stories || []);
                }
            } catch {
                // Keep whatever local lock we already had for this user.
            }
            if (!cancelled) {
                setAlreadyLive(postIsLiveOnStories(userId, postId));
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [visible, post?.id, user?.id, user?.handle]);

    const payload = useMemo(
        () => (post ? buildSharePostToStoriesPayload(post) : null),
        [post],
    );

    const previewSources = useMemo(() => {
        if (!post || !payload) return [] as ImageSourcePropType[];
        return sharePreviewSources(post, payload.mediaUrl, payload.videoPosterUrl);
    }, [payload, post]);

    const previewSource = previewSources[previewIndex];
    const previewVideoUri = useMemo(() => {
        if (!post || !payload) return '';
        const raw = String(payload.mediaUrl || getPostMediaUrl(post) || '').trim();
        if (!raw) return '';
        if (payload.mediaType !== 'video' && !isVideoPost(post) && !isVideoUrl(raw)) return '';
        return resolveStoryMediaUrl(raw) || raw;
    }, [payload, post]);

    const authorHandle = String(post?.userHandle || payload?.sharedFromUser || '')
        .replace(/^@/, '')
        .trim();

    const postcardLook = (targetPost: Post) => {
        if (isTextCardStyleId(targetPost.cardStyle)) {
            const spec = TEXT_CARD_STYLES[targetPost.cardStyle];
            return { colors: spec.colors, textColor: spec.textColor, bordered: spec.bordered };
        }
        return {
            colors: gradientColorsFromCss(targetPost.textStyle?.background),
            textColor: targetPost.textStyle?.color || '#FFFFFF',
        };
    };

    const resolveOverlayThumbUri = (
        targetPost: Post,
        payloadMediaUrl?: string,
        payloadMediaType?: 'image' | 'video',
        posterUrl?: string,
    ) => {
        if (posterUrl) return posterUrl;
        const firstImageItem = (targetPost.mediaItems || []).find((m) => m?.type === 'image' && m.url)?.url;
        if (payloadMediaType === 'video') {
            return targetPost.videoPosterUrl || firstImageItem;
        }
        if (payloadMediaUrl) return payloadMediaUrl;
        return firstImageItem || targetPost.videoPosterUrl;
    };

    /**
     * A story is persisted server-side, so media_url MUST be a URL Laravel can serve.
     * Locally-captured stills (file://) or content:// URIs would fail `nullable|url`
     * validation, 400 the request, and make the story silently fall back to the
     * in-memory mock — vanishing on the next refresh. Upload any local URI first.
     */
    const ensureRemoteUrl = async (
        uri: string | undefined,
        mimeType: 'image' | 'video',
    ): Promise<string | undefined> => {
        if (!uri) return uri;
        if (!/^(file|content|ph|blob|data):/i.test(uri)) return uri;
        const png = /\.png($|\?)/i.test(uri);
        const ext = mimeType === 'video' ? 'mp4' : png ? 'png' : 'jpg';
        const contentType = mimeType === 'video' ? 'video/mp4' : png ? 'image/png' : 'image/jpeg';
        const uploaded = await uploadFileFromUri(uri, contentType, `story-share-${Date.now()}.${ext}`);
        return uploaded.fileUrl || uploaded.url || undefined;
    };

    const handleShare = async () => {
        if (!user?.id || !post) {
            gazetteerAlert('Sign in required', 'Please sign in to share to Stories.');
            return;
        }

        if (postIsLiveOnStories(String(user.id), post.id)) {
            setAlreadyLive(true);
            return;
        }

        setIsSharing(true);
        onShareSuccess?.(post.id);

        let overlay:
            | ReturnType<typeof showUploadOverlayNative>
            | null = null;
        try {
            let nextPayload = buildSharePostToStoriesPayload(post);

            // Resolve mock slot paths to the same HTTPS clip the newsfeed plays —
            // never leave `/demo-videos/*` to be remapped to bundled BBB in Stories.
            if (nextPayload.mediaUrl && nextPayload.mediaType === 'video') {
                const { isMockDemoVideoPath, resolveMockFeedVideoUrl } = await import(
                    '../constants/mockFeedVideos'
                );
                if (isMockDemoVideoPath(nextPayload.mediaUrl)) {
                    nextPayload = {
                        ...nextPayload,
                        mediaUrl: resolveMockFeedVideoUrl(nextPayload.mediaUrl),
                    };
                }
            }

            if (nextPayload.isTextOnlyShare) {
                // Live text canvas in the viewer — do NOT attach a PNG bake as media_url.
                // PNG + caption double-drew the body (and some captures already ghosted).
                // Stories 24 rail falls back to textStyle.background colors without a still.
                nextPayload = {
                    ...nextPayload,
                    mediaUrl: undefined,
                    mediaType: undefined,
                    videoPosterUrl: undefined,
                    textStyle: post.textStyle || nextPayload.textStyle,
                };
            } else if (!nextPayload.mediaUrl) {
                const generated = await textCaptureRef.current?.capture(
                    nextPayload.shareText || '',
                    postcardLook(post),
                );
                if (!generated) {
                    gazetteerAlert(
                        'Stories',
                        'Could not prepare an image for this post. Please try again.',
                    );
                    return;
                }
                nextPayload = { ...nextPayload, mediaUrl: generated, mediaType: 'image' };
            }

            // Persisted stories must carry a remotely-servable URL (see ensureRemoteUrl).
            nextPayload = {
                ...nextPayload,
                mediaUrl: await ensureRemoteUrl(
                    nextPayload.mediaUrl,
                    nextPayload.mediaType === 'video' ? 'video' : 'image',
                ),
                videoPosterUrl: await ensureRemoteUrl(nextPayload.videoPosterUrl, 'image'),
            };

            const shareCaption = nextPayload.isTextOnlyShare ? '' : caption.trim();
            const stickers: StickerOverlay[] = [];
            if (shareCaption) {
                stickers.push(
                    makeTextSticker(
                        `share-caption-${Date.now()}`,
                        clipShareTextForStories(shareCaption, 120),
                        78,
                    ),
                );
            }
            const submittedText = shareCaption
                ? clipShareTextForStories(shareCaption, 120)
                : nextPayload.shareText;
            const handles = taggedUsers
                .map((handle) => handle.replace(/^@+/, '').trim())
                .filter(Boolean);
            const taggedUsersPositions = handles.map((handle, index) => ({
                handle,
                x: 50,
                y: Math.min(62, Math.max(28, tagAnchorY + index * 8)),
            }));

            overlay = showUploadOverlayNative({
                thumbUri: resolveOverlayThumbUri(
                    post,
                    nextPayload.mediaUrl,
                    nextPayload.mediaType,
                    nextPayload.videoPosterUrl,
                ),
                thumbType: nextPayload.mediaType === 'video' ? 'video' : 'image',
                initialMessage: 'Sharing to Shorts...',
                uploadingTitle: 'Preparing story...',
                successTitle: 'Shared to Shorts',
                errorTitle: 'Story share failed',
            });

            onClose();

            const created = await createStory(
                user.id,
                user.handle || '',
                nextPayload.mediaUrl,
                nextPayload.mediaType,
                submittedText,
                nextPayload.locationLabel,
                undefined,
                undefined,
                nextPayload.sharedFromPost,
                nextPayload.sharedFromUser,
                nextPayload.textStyle,
                stickers.length ? stickers : undefined,
                handles.length ? handles : undefined,
                taggedUsersPositions.length ? taggedUsersPositions : undefined,
                nextPayload.venue,
                nextPayload.videoPosterUrl,
            );

            try {
                await incrementShares(user.id, post.id);
            } catch {
                // UI already updated optimistically
            }

            rememberPostSharedToStories(String(user.id), post.id, created.expiresAt, created.id);
            setAlreadyLive(true);
            emitStoriesRefresh();
            overlay.success('The post is now live in Shorts.');
            gazetteerAlert('Shared to Shorts', 'The post is now live in Shorts.');
        } catch (e) {
            const message = e instanceof Error ? e.message : '';
            if (/already on your Stories/i.test(message)) {
                rememberPostSharedToStories(String(user.id), post.id);
                setAlreadyLive(true);
                if (overlay) overlay.dismiss();
                gazetteerAlert('Already on Shorts', STORY_SHARE_STILL_LIVE_MESSAGE);
                return;
            }
            console.error('Failed to share to stories:', e);
            if (overlay) {
                overlay.error('Failed to share to Shorts. Please try again.');
            }
            gazetteerAlert('Could not share', 'Failed to share to Shorts. Please try again.');
        } finally {
            setIsSharing(false);
        }
    };

    const handleRemoveFromShorts = async () => {
        if (!post?.id || isRemoving) return;
        setIsRemoving(true);
        try {
            await deleteStorySharedFromPost(post.id, user?.id ? String(user.id) : undefined);
            if (user?.id) forgetPostSharedToStories(String(user.id), post.id);
            setAlreadyLive(false);
            emitStoriesRefresh();
            gazetteerAlert('Removed', 'This card is no longer on your Shorts.');
            onClose();
        } catch (err) {
            gazetteerAlert(
                'Could not remove',
                err instanceof Error ? err.message : 'Failed to delete this Short.',
            );
        } finally {
            setIsRemoving(false);
        }
    };

    const textOnly = Boolean(post && isTextOnlyPost(post));
    const look = post ? postcardLook(post) : { colors: ['#0f172a', '#1d4ed8'], textColor: '#FFFFFF' };
    const bodyText = (payload?.shareText || '').trim();
    const previewColors =
        Array.isArray(look.colors) && look.colors.length >= 2
            ? look.colors
            : ['#0f172a', '#1d4ed8', '#8b5cf6'];
    const showTextCard = textOnly || (!previewSource && !previewVideoUri);
    const backdropUri =
        previewSource && typeof previewSource === 'object' && 'uri' in previewSource
            ? String(previewSource.uri || '')
            : '';

    const closeTagPeople = () => {
        captionInputRef.current?.blur();
        setIsEditingCaption(false);
        Keyboard.dismiss();
        setActivePanel('none');
        setPreviewEpoch((epoch) => epoch + 1);
    };

    const openTagPeople = () => {
        captionInputRef.current?.blur();
        setIsEditingCaption(false);
        Keyboard.dismiss();
        setActivePanel('tagging');
    };

    const onRootLayout = (event: LayoutChangeEvent) => {
        setRootHeight(event.nativeEvent.layout.height);
    };

    const taggingOpen = activePanel === 'tagging';
    const resizedByKeyboard = Math.max(0, restRootHeightRef.current - rootHeight);
    const androidKeyboardPad =
        Platform.OS === 'android' && !taggingOpen && isEditingCaption
            ? Math.max(0, keyboardHeight - resizedByKeyboard)
            : 0;
    const previewBox = useMemo(() => {
        const padX = ox(36) * 2;
        const padY = ox(8) * 2;
        const availW = Math.max(0, stageBox.width - padX);
        const availH = Math.max(0, stageBox.height - padY);
        if (availW <= 0 || availH <= 0) return { width: 0, height: 0 };
        const minH = Math.min(ox(188), availH);
        const maxW = Math.min(320, availW);
        let width = maxW;
        let height = width * (16 / 9);
        if (height > availH) {
            height = availH;
            width = height * (9 / 16);
        }
        height = Math.max(height, minH);
        if (height > availH) {
            height = availH;
            width = Math.min(availW, height * (9 / 16));
        }
        return { width, height };
    }, [stageBox.height, stageBox.width]);

    return (
        <View pointerEvents="box-none">
            <ShareTextStoryCapture ref={textCaptureRef} />
            <Modal
                visible={Boolean(visible && post)}
                transparent={false}
                animationType="fade"
                statusBarTranslucent
                hardwareAccelerated
                onRequestClose={() => {
                    if (activePanel === 'tagging') {
                        closeTagPeople();
                        return;
                    }
                    onClose();
                }}
                onShow={onShow}
                onDismiss={onDismiss}
            >
                <LinearGradient
                    colors={['#1a1208', '#0b0b10', '#07070c']}
                    start={{ x: 0.5, y: 0 }}
                    end={{ x: 0.5, y: 1 }}
                    style={styles.root}
                    onLayout={onRootLayout}
                >
                    <KeyboardAvoidingView
                        style={[styles.flex, taggingOpen ? styles.composerConcealed : null]}
                        behavior={Platform.OS === 'ios' && !taggingOpen ? 'padding' : undefined}
                        pointerEvents={taggingOpen ? 'none' : 'auto'}
                    >
                        <View
                            style={[
                                styles.topBar,
                                { paddingTop: Math.max(insets.top, ox(10)) },
                            ]}
                        >
                            <TouchableOpacity
                                style={styles.backBtn}
                                onPress={onClose}
                                disabled={isSharing || isRemoving}
                                accessibilityRole="button"
                                accessibilityLabel="Back"
                            >
                                <Icon name="arrow-back" size={ox(22)} color="#FFFFFF" />
                            </TouchableOpacity>
                            {!alreadyLive ? (
                                <View style={styles.toolRail}>
                                    <TouchableOpacity
                                        style={[
                                            styles.toolBtn,
                                            taggedUsers.length ? styles.toolBtnOn : null,
                                        ]}
                                        onPress={openTagPeople}
                                        accessibilityRole="button"
                                        accessibilityLabel="Tag people"
                                    >
                                        <Icon name="at" size={ox(20)} color="#FFFFFF" />
                                    </TouchableOpacity>
                                </View>
                            ) : (
                                <View style={styles.toolRailSpacer} />
                            )}
                        </View>

                        <View
                            style={styles.stage}
                            onLayout={(event) => {
                                const { width, height } = event.nativeEvent.layout;
                                setStageBox({ width, height });
                            }}
                        >
                            {backdropUri ? (
                                <Image
                                    source={{ uri: backdropUri }}
                                    style={styles.stageBackdrop}
                                    resizeMode="cover"
                                    blurRadius={22}
                                />
                            ) : previewSource && typeof previewSource === 'number' ? (
                                <Image
                                    source={previewSource}
                                    style={styles.stageBackdrop}
                                    resizeMode="cover"
                                    blurRadius={22}
                                />
                            ) : (
                                <LinearGradient
                                    colors={
                                        showTextCard
                                            ? previewColors
                                            : ['#2a2118', '#14141c', '#0b0b12']
                                    }
                                    start={{ x: 0.2, y: 0 }}
                                    end={{ x: 0.8, y: 1 }}
                                    style={styles.stageBackdrop}
                                />
                            )}
                            <LinearGradient
                                colors={['rgba(8,8,12,0.28)', 'rgba(8,8,12,0.55)', 'rgba(8,8,12,0.72)']}
                                style={styles.stageBackdrop}
                                pointerEvents="none"
                            />
                            <View
                                style={[
                                    styles.previewCard,
                                    previewBox.width > 0
                                        ? {
                                              width: previewBox.width,
                                              height: previewBox.height,
                                              minHeight: Math.min(ox(188), previewBox.height),
                                          }
                                        : { minHeight: ox(188) },
                                ]}
                            >
                                {showTextCard ? (
                                    <LinearGradient
                                        colors={previewColors}
                                        start={{ x: 0.1, y: 0 }}
                                        end={{ x: 0.9, y: 1 }}
                                        style={styles.previewTextCard}
                                    >
                                        <Text
                                            style={[styles.previewBody, { color: look.textColor || '#FFFFFF' }]}
                                            numberOfLines={8}
                                        >
                                            {bodyText || 'Shared from feed'}
                                        </Text>
                                    </LinearGradient>
                                ) : (
                                    <>
                                        {previewSource ? (
                                            <Image
                                                key={`still-${previewEpoch}-${previewIndex}`}
                                                source={previewSource}
                                                style={styles.previewMedia}
                                                resizeMode="cover"
                                                resizeMethod={Platform.OS === 'android' ? 'resize' : undefined}
                                                onError={() => setPreviewIndex((index) => index + 1)}
                                            />
                                        ) : null}
                                        {previewVideoUri && !previewSource ? (
                                            <StorySafeVideo
                                                key={`video-${previewEpoch}`}
                                                source={{ uri: previewVideoUri }}
                                                posterSource={previewSources[0]}
                                                style={styles.previewMedia}
                                                muted
                                                paused={taggingOpen}
                                                resizeMode="cover"
                                            />
                                        ) : null}
                                    </>
                                )}
                                {authorHandle ? (
                                    <View style={styles.authorChip} pointerEvents="none">
                                        <Text style={styles.authorChipText} numberOfLines={1}>
                                            {authorHandle}
                                        </Text>
                                    </View>
                                ) : null}
                                {taggedUsers.length ? (
                                    <View
                                        style={[styles.tagStack, { top: `${tagAnchorY}%` }]}
                                        pointerEvents="box-none"
                                    >
                                        {taggedUsers.map((handle) => (
                                            <View key={handle} style={styles.tagPill}>
                                                <TouchableOpacity
                                                    onLongPress={() =>
                                                        setTagAnchorY((prev) =>
                                                            prev >= 52 ? 32 : prev + 8,
                                                        )
                                                    }
                                                    activeOpacity={1}
                                                    accessibilityRole="text"
                                                    accessibilityLabel={`Tagged @${handle.replace(/^@/, '')}`}
                                                >
                                                    <Text style={styles.tagPillText} numberOfLines={1}>
                                                        @{handle.replace(/^@/, '')}
                                                    </Text>
                                                </TouchableOpacity>
                                                <TouchableOpacity
                                                    onPress={() =>
                                                        setTaggedUsers((prev) =>
                                                            prev.filter((item) => item !== handle),
                                                        )
                                                    }
                                                    hitSlop={8}
                                                    accessibilityRole="button"
                                                    accessibilityLabel={`Remove tag @${handle.replace(/^@/, '')}`}
                                                >
                                                    <Icon name="close" size={ox(12)} color="#FFFFFF" />
                                                </TouchableOpacity>
                                            </View>
                                        ))}
                                    </View>
                                ) : null}
                                {!textOnly && caption.trim() ? (
                                    <View style={styles.captionOnCard} pointerEvents="none">
                                        <Text style={styles.captionOnCardText} numberOfLines={2}>
                                            {caption.trim()}
                                        </Text>
                                    </View>
                                ) : null}
                            </View>
                        </View>

                        {alreadyLive ? (
                            <View
                                style={[
                                    styles.bottomBar,
                                    { paddingBottom: Math.max(insets.bottom, ox(12)) },
                                ]}
                            >
                                <Text style={styles.liveHint}>{STORY_SHARE_STILL_LIVE_MESSAGE}</Text>
                                <TouchableOpacity
                                    style={[styles.removeBtn, isRemoving && styles.shareBtnDisabled]}
                                    onPress={() => void handleRemoveFromShorts()}
                                    disabled={isRemoving}
                                >
                                    {isRemoving ? (
                                        <ActivityIndicator color="#FFFFFF" />
                                    ) : (
                                        <Text style={styles.removeText}>Remove from Shorts</Text>
                                    )}
                                </TouchableOpacity>
                            </View>
                        ) : taggingOpen ? null : (
                            <View
                                style={[
                                    styles.bottomBar,
                                    {
                                        paddingBottom:
                                            Math.max(insets.bottom, ox(12)) + androidKeyboardPad,
                                    },
                                ]}
                            >
                                {textOnly ? null : (
                                    <View style={styles.captionRow}>
                                        <TextInput
                                            ref={captionInputRef}
                                            value={caption}
                                            onChangeText={setCaption}
                                            placeholder="Add a caption..."
                                            placeholderTextColor="rgba(255,255,255,0.42)"
                                            style={styles.captionInput}
                                            maxLength={120}
                                            editable={!isSharing && activePanel === 'none'}
                                            returnKeyType="done"
                                            blurOnSubmit
                                            onFocus={() => {
                                                if (activePanel !== 'none') {
                                                    captionInputRef.current?.blur();
                                                    return;
                                                }
                                                setIsEditingCaption(true);
                                            }}
                                            onBlur={() => setIsEditingCaption(false)}
                                        />
                                        <Text style={styles.counterText}>{caption.length} / 120</Text>
                                    </View>
                                )}
                                <TouchableOpacity
                                    style={[styles.shareBtn, isSharing && styles.shareBtnDisabled]}
                                    onPress={() => void handleShare()}
                                    disabled={isSharing}
                                    accessibilityRole="button"
                                    accessibilityLabel="Share to Shorts"
                                >
                                    {isSharing ? (
                                        <ActivityIndicator color="#111111" />
                                    ) : (
                                        <>
                                            <Text style={styles.shareBtnText}>Share to Shorts</Text>
                                            <Icon name="chevron-forward" size={ox(18)} color="#111111" />
                                        </>
                                    )}
                                </TouchableOpacity>
                            </View>
                        )}
                    </KeyboardAvoidingView>
                </LinearGradient>

                {taggingOpen ? (
                    <View style={styles.tagOverlay} pointerEvents="box-none">
                        <UserTaggingModalNative
                            embedded
                            visible
                            onClose={closeTagPeople}
                            taggedUsers={taggedUsers}
                            onSelectUser={(handle) => {
                                const normalized = handle.replace(/^@+/, '').trim();
                                if (!normalized) return;
                                setTaggedUsers((prev) =>
                                    prev.includes(normalized) ? prev : [...prev, normalized],
                                );
                            }}
                        />
                    </View>
                ) : null}
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    root: { flex: 1 },
    composerConcealed: {
        opacity: 0,
    },
    tagOverlay: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 30,
        backgroundColor: '#07070c',
    },
    topBar: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        paddingHorizontal: ox(14),
        paddingBottom: ox(8),
        zIndex: 3,
    },
    backBtn: {
        width: ox(42),
        height: ox(42),
        borderRadius: ox(21),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.42)',
    },
    toolRail: {
        alignItems: 'center',
        gap: ox(10),
    },
    toolRailSpacer: {
        width: ox(42),
        height: ox(42),
    },
    toolBtn: {
        width: ox(42),
        height: ox(42),
        borderRadius: ox(21),
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(20,20,24,0.78)',
    },
    toolBtnOn: {
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.55)',
    },
    stage: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: ox(36),
        paddingVertical: ox(8),
        overflow: 'hidden',
    },
    stageBackdrop: {
        ...StyleSheet.absoluteFillObject,
    },
    previewCard: {
        width: '100%',
        maxWidth: 320,
        minHeight: ox(188),
        borderRadius: 16,
        overflow: 'hidden',
        backgroundColor: '#1a1a22',
        zIndex: 2,
    },
    previewMedia: {
        ...StyleSheet.absoluteFillObject,
        width: '100%',
        height: '100%',
    },
    previewTextCard: {
        ...StyleSheet.absoluteFillObject,
        width: '100%',
        height: '100%',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: ox(18),
    },
    previewBody: {
        fontSize: ox(20),
        fontWeight: '700',
        textAlign: 'center',
        lineHeight: ox(26),
    },
    authorChip: {
        position: 'absolute',
        top: ox(12),
        left: ox(12),
        maxWidth: '70%',
        paddingHorizontal: ox(8),
        paddingVertical: ox(4),
        borderRadius: ox(8),
        backgroundColor: 'rgba(0,0,0,0.38)',
    },
    authorChipText: {
        color: 'rgba(255,255,255,0.88)',
        fontSize: ox(12),
        fontWeight: '600',
    },
    tagStack: {
        position: 'absolute',
        left: ox(16),
        right: ox(16),
        alignItems: 'center',
        gap: ox(6),
        zIndex: 4,
        paddingTop: ox(8),
    },
    tagPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(6),
        paddingLeft: ox(12),
        paddingRight: ox(8),
        paddingVertical: ox(6),
        borderRadius: ox(999),
        backgroundColor: 'rgba(0,0,0,0.62)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.45)',
        maxWidth: '92%',
    },
    tagPillText: {
        color: '#FFFFFF',
        fontSize: ox(12),
        fontWeight: '700',
    },
    captionOnCard: {
        position: 'absolute',
        left: ox(12),
        right: ox(12),
        bottom: ox(14),
    },
    captionOnCardText: {
        color: '#FFFFFF',
        fontSize: ox(14),
        fontWeight: '600',
        textAlign: 'center',
        textShadowColor: 'rgba(0,0,0,0.7)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 5,
    },
    bottomBar: {
        paddingHorizontal: ox(16),
        paddingTop: ox(8),
        gap: ox(10),
    },
    captionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(8),
    },
    captionInput: {
        flex: 1,
        color: '#FFFFFF',
        fontSize: ox(16),
        paddingVertical: ox(8),
        paddingHorizontal: ox(4),
    },
    counterText: {
        color: 'rgba(255,255,255,0.55)',
        fontSize: ox(12),
        fontWeight: '600',
        fontVariant: ['tabular-nums'],
    },
    shareBtn: {
        minHeight: ox(48),
        borderRadius: ox(999),
        backgroundColor: '#FFFFFF',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: ox(4),
        paddingHorizontal: ox(18),
    },
    shareBtnDisabled: {
        opacity: 0.55,
    },
    shareBtnText: {
        color: '#111111',
        fontSize: ox(16),
        fontWeight: '700',
    },
    liveHint: {
        color: 'rgba(226,232,240,0.82)',
        fontSize: ox(13),
        lineHeight: ox(18),
        textAlign: 'center',
        marginBottom: ox(4),
    },
    removeBtn: {
        minHeight: ox(48),
        borderRadius: ox(999),
        backgroundColor: 'rgba(185,28,28,0.92)',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: 'rgba(252,165,165,0.45)',
    },
    removeText: {
        color: '#FFFFFF',
        fontWeight: '700',
        fontSize: ox(15),
    },
});
