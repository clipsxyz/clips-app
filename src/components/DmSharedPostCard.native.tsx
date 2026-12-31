import React, { useEffect, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet, StatusBar } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Video from 'react-native-video';
import CachedImage from './CachedImage.native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { androidListSafeVideoProps } from '../utils/androidSafeVideoNative';
import { withFeedVideoCache } from '../utils/feedVideoSourceNative';
import type { Post } from '../types';
import { getPostById, loadSharedPost } from '../api/posts';
import { rewriteMediaUrlForClient } from '../api/apiBaseUrl';
import { ox } from '../constants/nativeOpticalScale';
import {
    DM_EMBED_CARD_GRADIENT,
    DM_EMBED_CARD_GRADIENT_END,
    DM_EMBED_CARD_GRADIENT_START,
} from '../constants/dmImessageTheme.native';
import { isVideoMediaUri, siblingJpegFromVideoUrl } from '../utils/postMedia';
import { loadDmVideoPoster, peekDmVideoPoster } from '../utils/dmVideoPosterNative';
import {
    hasDmSceneThumbLoaded,
    markDmSceneThumbLoaded,
    peekDmSceneThumb,
    prefetchDmSceneThumb,
    rememberDmSceneThumb,
} from '../utils/dmSceneThumbNative';
import { useDmTapSuppressed } from './DmMessagePressable.native';

/** Compact Scene preview: ~60% of a typical phone bubble column, short horizontal row. */
const SCENE_CARD_WIDTH = ox(228);
const SCENE_THUMB_WIDTH = ox(68);
const SCENE_THUMB_HEIGHT = ox(86);
const SCENE_CARD_RADIUS = ox(14);
const SCENE_THUMB_RADIUS = ox(10);

const resolvedPostByKey = new Map<string, Post>();

function shareCacheKey(postId?: string, token?: string): string {
    if (token) return `token:${token}`;
    if (postId) return `post:${postId}`;
    return '';
}

function rememberResolvedPost(post: Post, token?: string): void {
    if (post.id) resolvedPostByKey.set(`post:${post.id}`, post);
    if (token) resolvedPostByKey.set(`token:${token}`, post);
}

function peekResolvedPost(postId?: string, token?: string): Post | null {
    if (token && resolvedPostByKey.has(`token:${token}`)) {
        return resolvedPostByKey.get(`token:${token}`) || null;
    }
    if (postId && resolvedPostByKey.has(`post:${postId}`)) {
        return resolvedPostByKey.get(`post:${postId}`) || null;
    }
    return null;
}

function resolveDisplayMedia(post: Post | null | undefined): {
    url: string;
    posterUrl: string;
    isVideo: boolean;
} {
    if (!post) return { url: '', posterUrl: '', isVideo: false };
    const first = post.mediaItems?.[0];
    const firstAny = first as
        | {
              media_url?: string;
              posterUrl?: string;
              poster_url?: string;
              thumbnailUrl?: string;
              thumbnail_url?: string;
          }
        | undefined;
    const firstUrl = first?.url ?? firstAny?.media_url;
    const rawUrl = (post.mediaUrl?.trim() || (typeof firstUrl === 'string' ? firstUrl.trim() : '') || '').trim();
    const url = rewriteMediaUrlForClient(rawUrl) || rawUrl;
    const isVideo = post.mediaType === 'video' || first?.type === 'video' || isVideoMediaUri(url);
    const posterCandidates = [
        post.videoPosterUrl,
        post.thumbnailUrl,
        firstAny?.posterUrl,
        firstAny?.poster_url,
        firstAny?.thumbnailUrl,
        firstAny?.thumbnail_url,
        siblingJpegFromVideoUrl(url),
    ];
    const posterUrl =
        posterCandidates
            .map((candidate) => (typeof candidate === 'string' ? rewriteMediaUrlForClient(candidate) || candidate.trim() : ''))
            .find(
                (candidate) =>
                    candidate.length > 0 &&
                    !isVideoMediaUri(candidate) &&
                    !/^data:video\//i.test(candidate),
            ) || '';
    return { url, posterUrl, isVideo };
}

function sceneCaption(post: Post | null): string {
    const text = String(post?.text || post?.caption || '').trim();
    if (text && !/^https?:\/\/\S+$/i.test(text)) return text;
    const location = String(post?.locationLabel || '').trim();
    if (location) return location;
    return 'Shared Scene';
}

function CompactSceneEmbed({
    post,
    shareKey,
    loading,
    onTap,
}: {
    post: Post | null;
    shareKey: string;
    loading?: boolean;
    onTap?: () => void;
}) {
    const suppressTap = useDmTapSuppressed();
    const media = resolveDisplayMedia(post);
    const cachedThumb = peekDmSceneThumb(shareKey) || (post?.id ? peekDmSceneThumb(`post:${post.id}`) : '');
    const initialStill = media.isVideo
        ? cachedThumb || media.posterUrl || peekDmVideoPoster(media.url) || ''
        : cachedThumb || media.posterUrl || media.url;
    const [still, setStill] = useState(initialStill);
    const [imageReady, setImageReady] = useState(() => hasDmSceneThumbLoaded(initialStill));

    useEffect(() => {
        const nextStill = media.isVideo
            ? media.posterUrl || peekDmVideoPoster(media.url) || peekDmSceneThumb(shareKey) || ''
            : media.posterUrl || media.url;
        if (nextStill) {
            const canonical = rememberDmSceneThumb(shareKey || (post?.id ? `post:${post.id}` : nextStill), nextStill);
            if (post?.id) rememberDmSceneThumb(`post:${post.id}`, canonical);
            setStill(canonical);
            setImageReady(hasDmSceneThumbLoaded(canonical));
            prefetchDmSceneThumb(canonical);
            return;
        }
        if (!media.isVideo || !media.url) {
            setStill('');
            return;
        }
        let cancelled = false;
        void loadDmVideoPoster(media.url).then((poster) => {
            if (cancelled || !poster) return;
            const canonical = rememberDmSceneThumb(shareKey || media.url, poster);
            setStill(canonical);
            setImageReady(hasDmSceneThumbLoaded(canonical));
            prefetchDmSceneThumb(canonical);
        });
        return () => {
            cancelled = true;
        };
    }, [media.isVideo, media.posterUrl, media.url, post?.id, shareKey]);

    const title = sceneCaption(post);
    const location = String(post?.locationLabel || '').trim();
    const showPlaceholder = !still || !imageReady;

    const card = (
        <LinearGradient
            colors={[...DM_EMBED_CARD_GRADIENT]}
            start={DM_EMBED_CARD_GRADIENT_START}
            end={DM_EMBED_CARD_GRADIENT_END}
            style={styles.card}
        >
            <View style={styles.thumb}>
                {showPlaceholder ? <View style={styles.thumbPlaceholder} /> : null}
                {still ? (
                    <CachedImage
                        source={{ uri: still }}
                        style={styles.thumbImage}
                        resizeMode="cover"
                        onLoad={() => {
                            markDmSceneThumbLoaded(still);
                            setImageReady(true);
                        }}
                    />
                ) : null}
                {media.isVideo ? (
                    <View style={styles.thumbPlay} pointerEvents="none">
                        <Icon name="play" size={ox(12)} color="#FFFFFF" />
                    </View>
                ) : !post && loading ? (
                    <View style={styles.thumbPlay} pointerEvents="none">
                        <Icon name="images-outline" size={ox(14)} color="rgba(255,255,255,0.7)" />
                    </View>
                ) : null}
            </View>
            <View style={styles.meta}>
                <View style={styles.scenesPill}>
                    <Icon name="images-outline" size={ox(11)} color="#E9D5FF" />
                    <Text style={styles.scenesPillText}>Scenes</Text>
                </View>
                <Text style={styles.title} numberOfLines={1}>
                    {post ? title : loading ? 'Loading Scene…' : 'Shared Scene'}
                </Text>
                {location && location !== title ? (
                    <View style={styles.locationRow}>
                        <Icon name="location-outline" size={ox(11)} color="#C4B5FD" />
                        <Text style={styles.location} numberOfLines={1}>
                            {location}
                        </Text>
                    </View>
                ) : null}
            </View>
        </LinearGradient>
    );

    if (!onTap) return card;

    return (
        <TouchableOpacity
            activeOpacity={0.9}
            onPress={() => {
                if (suppressTap?.current) return;
                onTap();
            }}
            style={styles.tapWrap}
        >
            {card}
        </TouchableOpacity>
    );
}

type SharedPostCardProps = {
    post: Post;
    onTap?: (post: Post) => void;
};

/** Compact Scene embed for the native DM thread. Poster only; tap opens Scenes. */
export function DmSharedPostCard({ post, onTap }: SharedPostCardProps) {
    rememberResolvedPost(post);
    const shareKey = shareCacheKey(post.id);
    return (
        <CompactSceneEmbed
            post={post}
            shareKey={shareKey}
            onTap={onTap ? () => onTap(post) : undefined}
        />
    );
}

type PreviewProps = {
    postId?: string;
    token?: string;
    userId?: string;
    onTap: () => void;
    /** When false, hold the compact tile and skip the post fetch until this row hydrates. */
    enabled?: boolean;
};

/** Compact loading/preview Scene card while the shared post resolves. */
export function DmSharedPostPreviewCard({ postId, token, userId, onTap, enabled = true }: PreviewProps) {
    const cacheKey = shareCacheKey(postId, token);
    const [previewPost, setPreviewPost] = useState<Post | null>(() => peekResolvedPost(postId, token));

    useEffect(() => {
        const cached = peekResolvedPost(postId, token);
        if (cached) {
            setPreviewPost(cached);
            return undefined;
        }
        if (!enabled) return undefined;
        let cancelled = false;
        const resolve = token
            ? loadSharedPost({ token })
            : postId
              ? getPostById(postId, userId)
              : Promise.resolve(null);
        resolve
            .then((post) => {
                if (!cancelled && post) {
                    rememberResolvedPost(post, token);
                    setPreviewPost(post);
                }
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [enabled, postId, token, userId]);

    return (
        <CompactSceneEmbed
            post={previewPost}
            shareKey={cacheKey || shareCacheKey(previewPost?.id)}
            loading={!previewPost}
            onTap={onTap}
        />
    );
}

type CompactMediaProps = {
    uri: string;
    isVideo?: boolean;
    caption?: string;
    hydrate?: boolean;
    variant?: 'default' | 'threads';
};

/** Compact raw photo/video tile matching the Scene embed frame (or Threads monochrome card). */
export function DmCompactMediaCard({
    uri,
    isVideo = false,
    caption,
    hydrate = true,
    variant = 'default',
}: CompactMediaProps) {
    const suppressTap = useDmTapSuppressed();
    const insets = useSafeAreaInsets();
    const mediaUri = rewriteMediaUrlForClient(uri) || uri;
    const siblingPoster = isVideo ? siblingJpegFromVideoUrl(mediaUri) || '' : '';
    const initialStill = isVideo
        ? peekDmVideoPoster(mediaUri) || siblingPoster || ''
        : mediaUri;
    const [still, setStill] = useState(initialStill);
    const [imageReady, setImageReady] = useState(() => hasDmSceneThumbLoaded(initialStill));
    const [viewerOpen, setViewerOpen] = useState(false);

    const applyStill = (uri: string) => {
        const next = String(uri || '').trim();
        if (!next) return;
        setStill(next);
        setImageReady(hasDmSceneThumbLoaded(next));
        prefetchDmSceneThumb(next);
    };

    useEffect(() => {
        if (!hydrate) return undefined;
        if (!isVideo) {
            applyStill(mediaUri);
            return undefined;
        }
        const extracted = peekDmVideoPoster(mediaUri) || '';
        if (extracted) {
            applyStill(extracted);
            return undefined;
        }
        if (siblingPoster) applyStill(siblingPoster);
        let cancelled = false;
        void loadDmVideoPoster(mediaUri).then((poster) => {
            if (cancelled || !poster) return;
            applyStill(poster);
        });
        return () => {
            cancelled = true;
        };
        // applyStill is stable enough for this uri.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hydrate, isVideo, mediaUri, siblingPoster]);

    const title = (caption || '').trim() || (isVideo ? 'Video' : 'Photo');
    const showPlaceholder = !still || !imageReady;
    const fsTop = Math.max(insets.top, ox(24)) + ox(12);
    const isThreadsVariant = variant === 'threads';

    return (
        <>
            <TouchableOpacity
                activeOpacity={0.9}
                onPress={() => {
                    if (suppressTap?.current) return;
                    setViewerOpen(true);
                }}
                style={isThreadsVariant ? styles.threadsTapWrap : styles.tapWrap}
            >
                {isThreadsVariant ? (
                    <View style={styles.threadsMediaCard}>
                        {still && hydrate ? (
                            <CachedImage
                                source={{ uri: still }}
                                style={StyleSheet.absoluteFill}
                                resizeMode="cover"
                                onLoad={() => {
                                    markDmSceneThumbLoaded(still);
                                    setImageReady(true);
                                }}
                                onError={() => {
                                    setImageReady(false);
                                    if (!isVideo) return;
                                    void loadDmVideoPoster(mediaUri).then((poster) => {
                                        if (poster) applyStill(poster);
                                    });
                                }}
                            />
                        ) : null}
                        {showPlaceholder ? (
                            <View style={styles.threadsMediaPlaceholder} pointerEvents="none">
                                <Icon
                                    name={isVideo ? 'videocam-outline' : 'image-outline'}
                                    size={22}
                                    color="rgba(255, 255, 255, 0.42)"
                                />
                                <Text style={styles.threadsMediaPlaceholderText}>
                                    {isVideo ? 'Video' : 'Photo'}
                                </Text>
                            </View>
                        ) : null}
                        {isVideo && imageReady ? (
                            <View style={styles.threadsPlayBadge} pointerEvents="none">
                                <Icon name="play" size={16} color="#FFFFFF" />
                            </View>
                        ) : null}
                    </View>
                ) : (
                    <LinearGradient
                        colors={[...DM_EMBED_CARD_GRADIENT]}
                        start={DM_EMBED_CARD_GRADIENT_START}
                        end={DM_EMBED_CARD_GRADIENT_END}
                        style={styles.card}
                    >
                        <View style={styles.thumb}>
                            {showPlaceholder ? <View style={styles.thumbPlaceholder} /> : null}
                            {still && hydrate ? (
                                <CachedImage
                                    source={{ uri: still }}
                                    style={styles.thumbImage}
                                    resizeMode="cover"
                                    onLoad={() => {
                                        markDmSceneThumbLoaded(still);
                                        setImageReady(true);
                                    }}
                                    onError={() => {
                                        setImageReady(false);
                                        if (!isVideo) return;
                                        void loadDmVideoPoster(mediaUri).then((poster) => {
                                            if (poster) applyStill(poster);
                                        });
                                    }}
                                />
                            ) : null}
                            {isVideo ? (
                                <View style={styles.thumbPlay} pointerEvents="none">
                                    <Icon name="play" size={ox(12)} color="#FFFFFF" />
                                </View>
                            ) : null}
                        </View>
                        <View style={styles.meta}>
                            <View style={styles.scenesPill}>
                                <Icon
                                    name={isVideo ? 'videocam-outline' : 'image-outline'}
                                    size={ox(11)}
                                    color="#E9D5FF"
                                />
                                <Text style={styles.scenesPillText}>{isVideo ? 'Video' : 'Photo'}</Text>
                            </View>
                            <Text style={styles.title} numberOfLines={1}>
                                {title}
                            </Text>
                        </View>
                    </LinearGradient>
                )}
            </TouchableOpacity>
            <Modal
                visible={viewerOpen}
                animationType="fade"
                statusBarTranslucent
                onRequestClose={() => setViewerOpen(false)}
            >
                <View style={styles.viewerRoot}>
                    <StatusBar barStyle="light-content" backgroundColor="#000000" />
                    {isVideo ? (
                        <Video
                            source={withFeedVideoCache({ uri: mediaUri })}
                            style={styles.viewerMedia}
                            paused={!viewerOpen}
                            muted={false}
                            repeat
                            resizeMode="contain"
                            controls={false}
                            playInBackground={false}
                            playWhenInactive={false}
                            {...androidListSafeVideoProps()}
                        />
                    ) : (
                        <CachedImage
                            source={{ uri: mediaUri }}
                            style={styles.viewerMedia}
                            resizeMode="contain"
                        />
                    )}
                    <TouchableOpacity
                        style={[styles.viewerClose, { top: fsTop }]}
                        onPress={() => setViewerOpen(false)}
                        hitSlop={12}
                        accessibilityLabel="Close media"
                    >
                        <Icon name="close" size={ox(24)} color="#FFFFFF" />
                    </TouchableOpacity>
                </View>
            </Modal>
        </>
    );
}

const styles = StyleSheet.create({
    tapWrap: {
        width: SCENE_CARD_WIDTH,
        maxWidth: '100%',
    },
    threadsTapWrap: {
        width: 236,
        maxWidth: '100%',
    },
    threadsMediaCard: {
        width: 236,
        maxWidth: '100%',
        height: 176,
        borderRadius: 16,
        overflow: 'hidden',
        backgroundColor: '#1A1A1C',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.08)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    threadsMediaPlaceholder: {
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        backgroundColor: '#1A1A1C',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
    },
    threadsMediaPlaceholderText: {
        color: 'rgba(255, 255, 255, 0.48)',
        fontSize: 13,
        fontWeight: '500',
    },
    threadsPlayBadge: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: 'rgba(0, 0, 0, 0.58)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    card: {
        width: SCENE_CARD_WIDTH,
        maxWidth: '100%',
        minHeight: SCENE_THUMB_HEIGHT + ox(16),
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(10),
        padding: ox(8),
        borderRadius: SCENE_CARD_RADIUS,
        overflow: 'hidden',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255, 255, 255, 0.08)',
    },
    thumb: {
        width: SCENE_THUMB_WIDTH,
        height: SCENE_THUMB_HEIGHT,
        borderRadius: SCENE_THUMB_RADIUS,
        overflow: 'hidden',
        backgroundColor: 'rgba(139, 92, 246, 0.22)',
    },
    thumbPlaceholder: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(139, 92, 246, 0.28)',
    },
    thumbImage: {
        width: SCENE_THUMB_WIDTH,
        height: SCENE_THUMB_HEIGHT,
    },
    thumbPlay: {
        position: 'absolute',
        right: ox(5),
        bottom: ox(5),
        width: ox(18),
        height: ox(18),
        borderRadius: ox(9),
        backgroundColor: 'rgba(0,0,0,0.55)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    meta: {
        flex: 1,
        minWidth: 0,
        justifyContent: 'center',
        gap: ox(4),
    },
    scenesPill: {
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(4),
        paddingHorizontal: ox(7),
        paddingVertical: ox(3),
        borderRadius: ox(999),
        backgroundColor: 'rgba(255, 255, 255, 0.14)',
    },
    scenesPillText: {
        color: '#F5F3FF',
        fontSize: ox(10),
        fontWeight: '700',
        letterSpacing: 0.2,
    },
    title: {
        color: '#F8FAFC',
        fontSize: ox(13),
        fontWeight: '600',
        lineHeight: ox(17),
    },
    locationRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(3),
    },
    location: {
        flex: 1,
        color: '#C4B5FD',
        fontSize: ox(11),
    },
    viewerRoot: {
        flex: 1,
        backgroundColor: '#000000',
        alignItems: 'center',
        justifyContent: 'center',
    },
    viewerMedia: {
        width: '100%',
        height: '100%',
    },
    viewerClose: {
        position: 'absolute',
        right: ox(16),
        width: ox(36),
        height: ox(36),
        borderRadius: ox(18),
        backgroundColor: 'rgba(0,0,0,0.55)',
        alignItems: 'center',
        justifyContent: 'center',
    },
});
