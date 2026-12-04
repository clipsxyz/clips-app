import React, { useEffect, useRef, useState } from 'react';
import { gazetteerAlert } from '../utils/gazetteerAlertNative';
import {
    ActivityIndicator,
    Modal,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import { useAuth } from '../context/Auth';
import {
    createStory,
    deleteStorySharedFromPost,
    fetchStoryGroupByHandle,
} from '../api/stories';
import { incrementShares } from '../api/posts';
import {
    buildSharePostToStoriesPayload,
    forgetPostSharedToStories,
    postIsLiveOnStories,
    rememberPostSharedToStories,
    STORY_SHARE_STILL_LIVE_MESSAGE,
    syncLiveSharedPostsForUser,
} from '../utils/sharePostToStories';
import { uploadFileFromUri } from '../utils/uploadFileNative';
import { emitStoriesRefresh } from '../utils/storiesRefreshNative';
import { showUploadOverlayNative } from '../utils/uploadOverlayNative';
import type { Post } from '../types';
import ShareTextStoryCapture, {
    type ShareTextStoryCaptureHandle,
} from './ShareTextStoryCapture.native';
import { isTextCardStyleId, TEXT_CARD_STYLES } from '../utils/textCardStyles';
import { gradientColorsFromCss } from '../utils/storyTextStyleNative';
import PassportSheetCanvas from './PassportSheetCanvas.native';
import { UCL_CANVAS_NAVY, UCL_TEXT_PRIMARY } from '../theme/gazetteerAmbientNative';

type Props = {
    visible: boolean;
    post: Post | null;
    onClose: () => void;
    onShareSuccess?: (postId: string) => void;
    /** Pin feed scroll — mounting/unmounting this Modal jumps FlatList on Android. */
    onShow?: () => void;
    onDismiss?: () => void;
};

export default function ShareToStoriesModal({
    visible,
    post,
    onClose,
    onShareSuccess,
    onShow,
    onDismiss,
}: Props) {
    const { user } = useAuth();
    const [isSharing, setIsSharing] = useState(false);
    const [isRemoving, setIsRemoving] = useState(false);
    const [alreadyLive, setAlreadyLive] = useState(false);
    const textCaptureRef = useRef<ShareTextStoryCaptureHandle>(null);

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

    const resolveOverlayThumbUri = (targetPost: Post, payloadMediaUrl?: string, payloadMediaType?: 'image' | 'video', posterUrl?: string) => {
        if (posterUrl) return posterUrl;
        const firstImageItem = (targetPost.mediaItems || []).find((m) => m?.type === 'image' && m.url)?.url;
        if (payloadMediaType === 'video') {
            return targetPost.videoPosterUrl || firstImageItem;
        }
        if (payloadMediaUrl) return payloadMediaUrl;
        return firstImageItem || targetPost.videoPosterUrl;
    };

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
            let payload = buildSharePostToStoriesPayload(post);

            // Resolve mock slot paths to the same HTTPS clip the newsfeed plays —
            // never leave `/demo-videos/*` to be remapped to bundled BBB in Stories.
            if (payload.mediaUrl && payload.mediaType === 'video') {
                const { isMockDemoVideoPath, resolveMockFeedVideoUrl } = await import(
                    '../constants/mockFeedVideos'
                );
                if (isMockDemoVideoPath(payload.mediaUrl)) {
                    payload = {
                        ...payload,
                        mediaUrl: resolveMockFeedVideoUrl(payload.mediaUrl),
                    };
                }
            }

            if (payload.isTextOnlyShare) {
                const generated = await textCaptureRef.current?.capture(
                    payload.shareText || '',
                    postcardLook(post),
                );
                if (!generated) {
                    gazetteerAlert(
                        'Stories',
                        'Could not prepare an image for this post. Please try again.',
                    );
                    return;
                }
                // Persist the postcard as media_url (not only poster) so Stories
                // validation and the rail always have a real image for text cards.
                payload = {
                    ...payload,
                    mediaUrl: generated,
                    mediaType: 'image',
                    videoPosterUrl: generated,
                };
            } else if (!payload.mediaUrl) {
                const generated = await textCaptureRef.current?.capture(payload.shareText || '');
                if (!generated) {
                    gazetteerAlert(
                        'Stories',
                        'Could not prepare an image for this post. Please try again.',
                    );
                    return;
                }
                payload = { ...payload, mediaUrl: generated, mediaType: 'image' };
            }

            // Persisted stories must carry a remotely-servable URL (see ensureRemoteUrl).
            payload = {
                ...payload,
                mediaUrl: await ensureRemoteUrl(payload.mediaUrl, payload.mediaType === 'video' ? 'video' : 'image'),
                videoPosterUrl: await ensureRemoteUrl(payload.videoPosterUrl, 'image'),
            };

            overlay = showUploadOverlayNative({
                thumbUri: resolveOverlayThumbUri(post, payload.mediaUrl, payload.mediaType, payload.videoPosterUrl),
                thumbType: payload.mediaType === 'video' ? 'video' : 'image',
                initialMessage: 'Sharing to Shorts...',
                uploadingTitle: 'Preparing story...',
                successTitle: 'Shared to Shorts',
                errorTitle: 'Story share failed',
            });

            onClose();

            const created = await createStory(
                user.id,
                user.handle || '',
                payload.mediaUrl,
                payload.mediaType,
                payload.shareText,
                payload.locationLabel,
                undefined,
                undefined,
                payload.sharedFromPost,
                payload.sharedFromUser,
                payload.textStyle,
                undefined,
                undefined,
                undefined,
                payload.venue,
                payload.videoPosterUrl,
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

    return (
        <View pointerEvents="box-none">
            <ShareTextStoryCapture ref={textCaptureRef} />
        <Modal
            visible={Boolean(visible && post)}
            transparent
            animationType="fade"
            statusBarTranslucent
            hardwareAccelerated
            onRequestClose={onClose}
            onShow={onShow}
            onDismiss={onDismiss}
        >
            <TouchableOpacity style={styles.overlay} activeOpacity={1} onPress={onClose}>
                <TouchableOpacity activeOpacity={1} style={styles.cardOuter} onPress={() => {}}>
                    {/* Same spectrum as the Add Yours badge border. */}
                    <LinearGradient
                        colors={['#22C55E', '#FFD400', '#FF4D9A']}
                        start={{ x: 0, y: 0.5 }}
                        end={{ x: 1, y: 0.5 }}
                        style={styles.cardRing}
                    >
                        <View style={styles.card}>
                            <PassportSheetCanvas tone="ucl" contentStyle={styles.cardInner}>
                                <LinearGradient
                                    colors={['#22C55E', '#FFD400', '#FF4D9A']}
                                    start={{ x: 0, y: 0.5 }}
                                    end={{ x: 1, y: 0.5 }}
                                    style={styles.iconRing}
                                >
                                    <View style={styles.iconWrap}>
                                        {/* Match the newsfeed engagement-row share icon (sparkles). */}
                                        <Icon
                                            name={alreadyLive ? 'trash-outline' : 'sparkles-outline'}
                                            size={36}
                                            color="#FFFFFF"
                                        />
                                    </View>
                                </LinearGradient>
                                <Text style={styles.kicker}>Gazetteer says</Text>
                                <Text style={styles.title}>
                                    {alreadyLive
                                        ? 'This post is already on Shorts'
                                        : 'Share this post to Shorts'}
                                </Text>
                                {alreadyLive ? (
                                    <Text style={styles.liveHint}>{STORY_SHARE_STILL_LIVE_MESSAGE}</Text>
                                ) : null}
                                <View style={styles.actions}>
                                    <TouchableOpacity
                                        style={styles.cancelBtn}
                                        onPress={onClose}
                                        disabled={isSharing || isRemoving}
                                    >
                                        <Text style={styles.cancelText}>Cancel</Text>
                                    </TouchableOpacity>
                                    {alreadyLive ? (
                                        <TouchableOpacity
                                            style={[styles.removeBtn, isRemoving && styles.okBtnDisabled]}
                                            onPress={() => void handleRemoveFromShorts()}
                                            disabled={isRemoving}
                                        >
                                            {isRemoving ? (
                                                <ActivityIndicator color="#FFFFFF" />
                                            ) : (
                                                <Text style={styles.removeText}>Remove from Shorts</Text>
                                            )}
                                        </TouchableOpacity>
                                    ) : (
                                        <TouchableOpacity
                                            style={[styles.okBtn, isSharing && styles.okBtnDisabled]}
                                            onPress={() => void handleShare()}
                                            disabled={isSharing}
                                        >
                                            {isSharing ? (
                                                <ActivityIndicator color="#000000" />
                                            ) : (
                                                <Text style={styles.okText}>OK</Text>
                                            )}
                                        </TouchableOpacity>
                                    )}
                                </View>
                            </PassportSheetCanvas>
                        </View>
                    </LinearGradient>
                </TouchableOpacity>
            </TouchableOpacity>
        </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.7)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 16,
    },
    cardOuter: {
        width: '100%',
        maxWidth: 360,
    },
    cardRing: {
        borderRadius: 16,
        padding: 1.5,
    },
    card: {
        borderRadius: 14.5,
        backgroundColor: UCL_CANVAS_NAVY,
        overflow: 'hidden',
    },
    cardInner: {
        padding: 24,
    },
    iconRing: {
        alignSelf: 'center',
        width: 67,
        height: 67,
        borderRadius: 33.5,
        padding: 1.5,
        marginBottom: 20,
    },
    iconWrap: {
        flex: 1,
        borderRadius: 32,
        backgroundColor: 'rgba(0,0,0,0.85)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    kicker: {
        textAlign: 'center',
        color: UCL_TEXT_PRIMARY,
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 1.2,
        textTransform: 'uppercase',
        marginBottom: 8,
    },
    title: {
        textAlign: 'center',
        color: '#FFFFFF',
        fontSize: 18,
        fontWeight: '600',
        marginBottom: 16,
    },
    liveHint: {
        textAlign: 'center',
        color: 'rgba(226,232,240,0.78)',
        fontSize: 13,
        lineHeight: 18,
        marginBottom: 20,
    },
    actions: {
        flexDirection: 'row',
        gap: 12,
    },
    cancelBtn: {
        flex: 1,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.35)',
        paddingVertical: 12,
        alignItems: 'center',
    },
    cancelText: {
        color: '#FFFFFF',
        fontWeight: '600',
    },
    okBtn: {
        flex: 1,
        borderRadius: 12,
        backgroundColor: '#FFFFFF',
        paddingVertical: 12,
        alignItems: 'center',
    },
    removeBtn: {
        flex: 1,
        borderRadius: 12,
        backgroundColor: 'rgba(185,28,28,0.92)',
        paddingVertical: 12,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: 'rgba(252,165,165,0.45)',
    },
    removeText: {
        color: '#FFFFFF',
        fontWeight: '700',
        fontSize: 13,
        textAlign: 'center',
    },
    okBtnDisabled: {
        opacity: 0.5,
    },
    okText: {
        color: '#000000',
        fontWeight: '600',
    },
});
