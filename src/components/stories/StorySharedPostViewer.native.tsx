import React, { useMemo, useState } from 'react';
import {
    View,
    Text,
    Image,
    TouchableOpacity,
    StyleSheet,
    ActivityIndicator,
    Platform,
    ScrollView,
    type ImageSourcePropType,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import Avatar from '../Avatar';
import StorySafeVideo from './StorySafeVideo.native';
import type { Post, Story } from '../../types';
import {
    getPostMediaUrl,
    getStoryVideoPosterFallback,
    getStoryVideoPosterSource,
    isStoryVideo,
    pickStoryPosterUri,
    postHasRealMedia,
    resolveStoryMediaUrl,
    storyVideoSource,
} from '../../utils/storyMediaNative';
import { getPostBodyText, isTextOnlyPost } from '../../utils/effectiveTextPostStyleNative';
import { isTextCardStyleId, TEXT_CARD_STYLES } from '../../utils/textCardStyles';
import { getAvatarForHandle } from '../../api/users';
import { ox } from '../../constants/nativeOpticalScale';

const SHARED_BACKDROP = ['#0f172a', '#111827', '#1f2937'];

function resolvePosterSource(
    mediaUrl?: string | null,
    post?: Post | null,
    story?: Story | null,
): ImageSourcePropType | undefined {
    const storyPosterUri = pickStoryPosterUri(story) || resolveStoryMediaUrl(story?.videoPosterUrl);
    return (
        getStoryVideoPosterSource(mediaUrl, post) ||
        (storyPosterUri ? { uri: storyPosterUri } : undefined) ||
        (() => {
            const uri = getStoryVideoPosterFallback(mediaUrl, post);
            return uri ? { uri } : undefined;
        })()
    );
}

function SharedBackdrop({
    isVideo,
    mediaUrl,
    posterSource,
}: {
    isVideo: boolean;
    mediaUrl: string;
    posterSource?: ImageSourcePropType;
}) {
    // Never mount a second ExoPlayer for backdrop — it fights the card player on Android.
    // pointerEvents none — TextureView would steal taps meant for the card / modal.
    if (isVideo && posterSource) {
        return (
            <View style={[StyleSheet.absoluteFill, styles.backdropMedia]} pointerEvents="none">
                <Image
                    source={posterSource}
                    style={StyleSheet.absoluteFill}
                    resizeMode="cover"
                    blurRadius={18}
                />
            </View>
        );
    }
    if (isVideo) {
        return <View style={[StyleSheet.absoluteFill, styles.backdropMedia]} pointerEvents="none" />;
    }
    return (
        <View style={[StyleSheet.absoluteFill, styles.backdropMedia]} pointerEvents="none">
            <Image
                source={{ uri: mediaUrl }}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
                blurRadius={12}
            />
        </View>
    );
}

function SharedCardMedia({
    isVideo,
    mediaUrl,
    posterSource,
    isMuted,
    paused,
}: {
    isVideo: boolean;
    mediaUrl: string;
    posterSource?: ImageSourcePropType;
    isMuted: boolean;
    paused: boolean;
}) {
    // Stable source identity so the embedded player doesn't reload/reset on the
    // frequent (progress-tick) re-renders of the story viewer.
    const videoSource = useMemo(() => storyVideoSource(mediaUrl), [mediaUrl]);

    if (isVideo) {
        if (videoSource) {
            return (
                <View style={styles.cardMediaFill} pointerEvents="none">
                    <StorySafeVideo
                        source={videoSource}
                        posterSource={posterSource}
                        style={StyleSheet.absoluteFill}
                        muted={isMuted}
                        paused={paused}
                    />
                </View>
            );
        }
        if (posterSource) {
            return (
                <View style={styles.cardMediaFill} pointerEvents="none">
                    <Image
                        source={posterSource}
                        style={StyleSheet.absoluteFill}
                        resizeMode="cover"
                    />
                </View>
            );
        }
    }
    return (
        <View style={styles.cardMediaFill} pointerEvents="none">
            <Image
                source={{ uri: mediaUrl }}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
            />
        </View>
    );
}

function SharedPostMediaCard({
    handle,
    avatarHandle,
    caption,
    imageText,
    isCarousel,
    isVideo,
    mediaUrl,
    posterSource,
    isMuted,
    paused,
    onPress,
}: {
    handle: string;
    avatarHandle: string;
    caption: string;
    imageText: string;
    isCarousel: boolean;
    isVideo: boolean;
    mediaUrl: string;
    posterSource?: ImageSourcePropType;
    isMuted: boolean;
    paused: boolean;
    onPress: () => void;
}) {
    const displayHandle = handle.replace(/^@/, '');

    return (
        <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.95}>
            <View style={styles.cardHeader}>
                <Avatar
                    src={getAvatarForHandle(avatarHandle)}
                    name={displayHandle.split('@')[0] || displayHandle}
                    size={ox(24)}
                />
                <Text style={styles.cardHeaderHandle} numberOfLines={1}>
                    {displayHandle}
                </Text>
            </View>

            <View style={styles.cardMediaWrap}>
                <SharedCardMedia
                    isVideo={isVideo}
                    mediaUrl={mediaUrl}
                    posterSource={posterSource}
                    isMuted={isMuted}
                    paused={paused}
                />
                {isCarousel ? (
                    <View style={styles.carouselBadge} pointerEvents="none">
                        <Icon name="copy-outline" size={ox(14)} color="#FFFFFF" />
                    </View>
                ) : null}
                {!!imageText ? (
                    <View style={styles.imageTextOverlay} pointerEvents="none">
                        <Text style={styles.imageText}>{imageText}</Text>
                    </View>
                ) : null}
            </View>

            {!!caption ? (
                <View style={styles.cardCaption}>
                    <Text style={styles.cardCaptionText} numberOfLines={2}>
                        <Text style={styles.cardCaptionHandle}>{displayHandle} </Text>
                        {caption}
                    </Text>
                </View>
            ) : null}
        </TouchableOpacity>
    );
}

type Props = {
    story: Story;
    originalPost: Post | null;
    sharedPostFetchFailed: boolean;
    isMuted: boolean;
    paused: boolean;
    onOpenModal: () => void;
    onOpenProfile: (handle: string) => void;
};

function InsetCardColumn({ children }: { children: React.ReactNode }) {
    return (
        <View
            pointerEvents="box-none"
            style={[styles.cardColumn, { paddingTop: 64, paddingBottom: 20 }]}
        >
            {children}
        </View>
    );
}

function firstFilledString(...vals: unknown[]): string {
    let best = '';
    for (const value of vals) {
        if (typeof value !== 'string') continue;
        const trimmed = value.trim();
        if (trimmed.length > best.length) best = trimmed;
    }
    return best;
}

function metaString(meta: Post['sourceMetadata'], key: string): string {
    const value = meta?.[key];
    return typeof value === 'string' ? value.trim() : '';
}

/** Body, headline, or digest copy for a newsfeed post shared into a story. */
function resolveSharedStoryText(post: Post, story: Story): string {
    const extra = post as Post & {
        content?: string;
        title?: string;
        headline?: string;
        digest?: string;
        body?: string;
    };
    return firstFilledString(
        getPostBodyText(post),
        extra.content,
        extra.body,
        extra.digest,
        extra.headline,
        extra.title,
        post.sourceTitle,
        post.bannerText,
        post.captionText,
        metaString(post.sourceMetadata, 'digest'),
        metaString(post.sourceMetadata, 'summary'),
        metaString(post.sourceMetadata, 'description'),
        metaString(post.sourceMetadata, 'content'),
        metaString(post.sourceMetadata, 'headline'),
        metaString(post.sourceMetadata, 'title'),
        story.text,
    );
}

function authorSubtitle(post: Post): string {
    const handle = (post.userHandle || '').replace(/^@/, '').trim().toLowerCase();
    const publisher = (post.sourcePublisher || '').trim();
    const place = [post.venue, post.locationLabel]
        .map((value) => (typeof value === 'string' ? value.trim() : ''))
        .find((value) => value.length > 0 && value.toLowerCase() !== 'unknown location');
    const source =
        publisher && publisher.toLowerCase() !== handle ? publisher : '';
    if (source && place) return `${source} · ${place}`;
    return source || place || '';
}

function resolveTemplateFill(post: Post, story: Story): { colors: string[]; textColor: string } {
    if (isTextCardStyleId(post.cardStyle)) {
        const spec = TEXT_CARD_STYLES[post.cardStyle];
        const colors = spec.colors.length >= 2 ? spec.colors : [spec.colors[0], spec.colors[0]];
        return { colors, textColor: spec.textColor };
    }
    const background = post.textStyle?.background || story.textStyle?.background || '';
    const hexes = background.match(/#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3}/g) || [];
    const textColor = post.textStyle?.color || story.textStyle?.color || '#F4F4F5';
    if (hexes.length >= 2) return { colors: hexes, textColor };
    if (hexes.length === 1) return { colors: [hexes[0], hexes[0]], textColor };
    return { colors: ['#1C1C24', '#14141A'], textColor };
}

function EditorialTextCard({
    text,
    authorHandle,
    authorAvatar,
    subtitle,
    colors,
    textColor,
    onPress,
    onAuthorPress,
}: {
    text: string;
    authorHandle: string;
    authorAvatar?: string;
    subtitle?: string;
    colors: string[];
    textColor: string;
    onPress: () => void;
    onAuthorPress: () => void;
}) {
    const displayHandle = authorHandle.replace(/^@/, '').trim();
    const [hostHeight, setHostHeight] = useState(0);
    const paragraphs = text
        .split(/\n\s*\n/)
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
    const blocks = paragraphs.length > 0 ? paragraphs : [text];
    // Pixel height. flex:1 inside this absolute story layer collapses to a thin strip on Android.
    const cardHeight = hostHeight > 120 ? hostHeight - 96 : 480;
    return (
        <View
            style={styles.editorialHost}
            pointerEvents="box-none"
            onLayout={(event) => {
                const next = event.nativeEvent.layout.height;
                if (next > 0 && Math.abs(next - hostHeight) > 1) setHostHeight(next);
            }}
        >
            <TouchableOpacity
                activeOpacity={0.96}
                onPress={onPress}
                style={[styles.editorialCard, { height: cardHeight }]}
            >
                <LinearGradient
                    colors={colors}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={StyleSheet.absoluteFill}
                    pointerEvents="none"
                />
                <View style={styles.editorialColumn} pointerEvents="box-none">
                {displayHandle ? (
                    <TouchableOpacity
                        style={styles.editorialHeader}
                        onPress={onAuthorPress}
                        activeOpacity={0.85}
                        hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                        accessibilityRole="button"
                        accessibilityLabel={`View ${displayHandle}`}
                    >
                        <Avatar
                            src={authorAvatar || getAvatarForHandle(authorHandle)}
                            name={displayHandle}
                            size={36}
                        />
                        <View style={styles.editorialHeaderText}>
                            <Text style={[styles.editorialAuthor, { color: textColor }]} numberOfLines={1}>
                                {displayHandle}
                            </Text>
                            {subtitle ? (
                                <Text style={[styles.editorialSub, { color: textColor }]} numberOfLines={1}>
                                    {subtitle}
                                </Text>
                            ) : null}
                        </View>
                    </TouchableOpacity>
                ) : null}
                <ScrollView
                    style={styles.editorialScroll}
                    contentContainerStyle={styles.editorialScrollContent}
                    showsVerticalScrollIndicator={false}
                    nestedScrollEnabled
                >
                    {blocks.map((paragraph, index) => (
                        <Text
                            key={`${index}-${paragraph.slice(0, 12)}`}
                            style={[
                                styles.editorialBody,
                                { color: textColor },
                                index < blocks.length - 1 ? styles.editorialParagraph : null,
                            ]}
                        >
                            {paragraph}
                        </Text>
                    ))}
                </ScrollView>
                </View>
            </TouchableOpacity>
        </View>
    );
}

export default function StorySharedPostViewer({
    story,
    originalPost,
    sharedPostFetchFailed,
    isMuted,
    paused,
    onOpenModal,
    onOpenProfile,
}: Props) {
    const fallbackUrl = resolveStoryMediaUrl(story.mediaUrl) || '';
    const storyPosterUri = pickStoryPosterUri(story) || resolveStoryMediaUrl(story.videoPosterUrl) || '';
    const post = originalPost;
    const mediaUrl = resolveStoryMediaUrl(getPostMediaUrl(post)) || fallbackUrl;
    const posterSource = resolvePosterSource(mediaUrl || story.mediaUrl, post, story);
    const hasRealMedia = post ? postHasRealMedia(post) : !!(fallbackUrl || storyPosterUri);
    const isVideo = isStoryVideo(story, post) || (!!fallbackUrl && /\.(mp4|webm|mov|m4v)/i.test(fallbackUrl));
    const caption = (
        post?.caption ||
        post?.text ||
        (post as { captionText?: string } | undefined)?.captionText ||
        story.text ||
        ''
    ).trim();
    const handle = post?.userHandle || story.sharedFromUser || '';

    if (story.sharedFromPost && !post && (fallbackUrl || storyPosterUri)) {
        const previewMediaUrl = fallbackUrl || storyPosterUri;
        const previewIsVideo = !!fallbackUrl && isVideo;
        return (
            <LinearGradient
                colors={SHARED_BACKDROP}
                style={StyleSheet.absoluteFill}
                pointerEvents="box-none"
            >
                <SharedBackdrop
                    isVideo={previewIsVideo}
                    mediaUrl={previewMediaUrl}
                    posterSource={posterSource}
                />
                <View style={styles.backdropDim} pointerEvents="none" />
                <InsetCardColumn>
                    <SharedPostMediaCard
                        handle={handle || story.sharedFromUser || 'post'}
                        avatarHandle={handle || story.sharedFromUser || ''}
                        caption={caption}
                        imageText=""
                        isCarousel={false}
                        isVideo={previewIsVideo}
                        mediaUrl={previewMediaUrl}
                        posterSource={posterSource}
                        isMuted={isMuted}
                        paused={paused}
                        onPress={onOpenModal}
                    />
                </InsetCardColumn>
            </LinearGradient>
        );
    }

    if (story.sharedFromPost && !post && !sharedPostFetchFailed) {
        return (
            <View style={[StyleSheet.absoluteFill, styles.loading]}>
                <ActivityIndicator size="large" color="#fff" />
            </View>
        );
    }

    if (!post) {
        return (
            <View style={[StyleSheet.absoluteFill, styles.loading]}>
                <Text style={styles.fallbackText}>Shared post</Text>
            </View>
        );
    }

    const readableText = resolveSharedStoryText(post, story);
    const showTextCard = Boolean(
        readableText && (isTextOnlyPost(post) || !hasRealMedia || !mediaUrl),
    );
    if (showTextCard) {
        const authorHandle = post.userHandle || story.sharedFromUser || '';
        const template = resolveTemplateFill(post, story);
        return (
            <EditorialTextCard
                text={readableText}
                authorHandle={authorHandle}
                authorAvatar={post.avatarUrl}
                subtitle={authorSubtitle(post)}
                colors={template.colors}
                textColor={template.textColor}
                onPress={onOpenModal}
                onAuthorPress={() => {
                    if (authorHandle) onOpenProfile(authorHandle);
                }}
            />
        );
    }

    if (hasRealMedia && mediaUrl) {
        const imageText = String(post.imageText || '').trim();
        const isCarousel = (post.mediaItems?.length || 0) > 1;
        return (
            <LinearGradient
                colors={SHARED_BACKDROP}
                style={StyleSheet.absoluteFill}
                pointerEvents="box-none"
            >
                <SharedBackdrop isVideo={isVideo} mediaUrl={mediaUrl} posterSource={posterSource} />
                <View style={styles.backdropDim} pointerEvents="none" />
                <InsetCardColumn>
                    <SharedPostMediaCard
                        handle={post.userHandle || handle}
                        avatarHandle={post.userHandle}
                        caption={caption}
                        imageText={imageText}
                        isCarousel={isCarousel}
                        isVideo={isVideo}
                        mediaUrl={mediaUrl}
                        posterSource={posterSource}
                        isMuted={isMuted}
                        paused={paused}
                        onPress={onOpenModal}
                    />
                </InsetCardColumn>
            </LinearGradient>
        );
    }

    return (
        <View style={[StyleSheet.absoluteFill, styles.loading]}>
            <Text style={styles.fallbackText}>Shared post</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    loading: {
        backgroundColor: '#000',
        alignItems: 'center',
        justifyContent: 'center',
    },
    fallbackText: { color: '#fff', fontSize: 14 },
    editorialHost: {
        ...StyleSheet.absoluteFillObject,
        justifyContent: 'center',
        paddingHorizontal: 20,
        paddingTop: 72,
        paddingBottom: 24,
    },
    editorialCard: {
        width: '100%',
        borderRadius: 18,
        overflow: 'hidden',
        backgroundColor: '#14141A',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.12)',
        padding: 20,
    },
    editorialColumn: {
        flex: 1,
        zIndex: 1,
    },
    editorialHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginBottom: 14,
        zIndex: 1,
    },
    editorialHeaderText: {
        flex: 1,
        minWidth: 0,
    },
    editorialAuthor: {
        fontSize: 15,
        fontWeight: '700',
    },
    editorialSub: {
        marginTop: 2,
        fontSize: 13,
        opacity: 0.72,
    },
    editorialScroll: {
        flex: 1,
        zIndex: 1,
    },
    editorialScrollContent: {
        flexGrow: 1,
        justifyContent: 'center',
        paddingBottom: 28,
    },
    editorialBody: {
        fontSize: 17,
        lineHeight: 23,
        fontWeight: '500',
    },
    editorialParagraph: {
        marginBottom: 12,
    },
    backdropMedia: { opacity: 0.58 },
    backdropDim: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0,0,0,0.35)',
    },
    cardColumn: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 28,
        paddingVertical: 20,
    },
    card: {
        width: '100%',
        maxWidth: 300,
        maxHeight: '100%',
        borderRadius: 12,
        overflow: 'hidden',
        backgroundColor: '#FFFFFF',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(0,0,0,0.08)',
        shadowColor: '#000',
        shadowOpacity: 0.35,
        shadowRadius: 18,
        shadowOffset: { width: 0, height: 10 },
        elevation: Platform.OS === 'android' ? 10 : 0,
    },
    cardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 8,
        backgroundColor: '#FFFFFF',
        gap: 8,
    },
    cardHeaderHandle: {
        flexShrink: 1,
        color: '#111827',
        fontSize: 13,
        fontWeight: '500',
    },
    cardMediaWrap: {
        width: '100%',
        aspectRatio: 4 / 5,
        maxHeight: ox(340),
        backgroundColor: '#111',
        overflow: 'hidden',
        position: 'relative',
    },
    cardMediaFill: {
        width: '100%',
        height: '100%',
    },
    carouselBadge: {
        position: 'absolute',
        top: 10,
        right: 10,
        width: 26,
        height: 26,
        borderRadius: 13,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0,0,0,0.45)',
    },
    imageTextOverlay: {
        position: 'absolute',
        left: 14,
        right: 14,
        bottom: 16,
        alignItems: 'center',
    },
    imageText: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '700',
        textAlign: 'center',
        lineHeight: 19,
        textShadowColor: 'rgba(0,0,0,0.85)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 5,
    },
    cardCaption: {
        backgroundColor: '#FFFFFF',
        paddingHorizontal: 12,
        paddingTop: 8,
        paddingBottom: 10,
    },
    cardCaptionText: {
        color: '#111827',
        fontSize: 12,
        lineHeight: 16,
    },
    cardCaptionHandle: { fontWeight: '700' },
    textSharedRoot: {
        flex: 1,
        width: '100%',
        alignItems: 'center',
        justifyContent: 'center',
    },
    textSharedVeil: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(6, 13, 22, 0.45)',
    },
    textSharedColumn: {
        width: '100%',
        maxWidth: ox(340),
        paddingHorizontal: ox(22),
        alignItems: 'center',
    },
    fittedHost: {
        ...StyleSheet.absoluteFillObject,
        justifyContent: 'center',
        paddingHorizontal: 16,
    },
    postLikeBlock: {
        width: '100%',
    },
    postLikeHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginBottom: 10,
        paddingHorizontal: 2,
    },
    postLikeHandle: {
        flex: 1,
        color: '#F8FAFC',
        fontSize: 15,
        fontWeight: '700',
    },
    postLikeCard: {
        width: '100%',
        borderRadius: 16,
        overflow: 'hidden',
    },
    postLikeBody: {
        paddingHorizontal: 16,
        paddingVertical: 18,
    },
    postLikeText: {
        fontSize: 17,
        lineHeight: 24,
        fontWeight: '400',
    },
    fittedCardBorder: {
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.18)',
    },
    cardStyleBody: {
        fontWeight: '700',
        textAlign: 'center',
    },
    sharedFromPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(6),
        marginBottom: ox(14),
        paddingHorizontal: ox(14),
        paddingVertical: ox(7),
        borderRadius: ox(999),
        borderWidth: 1,
        borderColor: 'rgba(159, 212, 203, 0.35)',
        backgroundColor: 'rgba(6, 13, 22, 0.72)',
    },
    sharedFromPillText: {
        color: 'rgba(255,255,255,0.92)',
        fontSize: ox(12),
    },
    sharedFromBold: { fontWeight: '700', color: '#9fd4cb' },
    textCard: {
        width: '100%',
        borderRadius: ox(20),
        overflow: 'hidden',
        backgroundColor: '#FFFFFF',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.55)',
        shadowColor: '#000',
        shadowOpacity: 0.45,
        shadowRadius: 24,
        shadowOffset: { width: 0, height: 12 },
        elevation: 12,
    },
    textCardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(12),
        paddingHorizontal: ox(16),
        paddingTop: ox(16),
        paddingBottom: ox(12),
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#E5E7EB',
        backgroundColor: '#FFFFFF',
    },
    textCardMeta: { flex: 1, minWidth: 0 },
    textCardHandleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(6),
    },
    textCardHandle: {
        flexShrink: 1,
        fontSize: ox(14),
        fontWeight: '700',
        color: '#111827',
    },
    textCardSubRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: ox(4),
        marginTop: ox(3),
    },
    textCardTime: { fontSize: ox(11), color: '#6B7280', flexShrink: 1 },
    textCardDot: { fontSize: ox(11), color: '#9CA3AF' },
    textCardBodyPad: {
        padding: ox(14),
        backgroundColor: '#FFFFFF',
    },
    textCardBody: {
        paddingVertical: ox(22),
        paddingHorizontal: ox(18),
        minHeight: ox(148),
        borderRadius: ox(14),
        justifyContent: 'center',
        overflow: 'hidden',
    },
    textCardAccent: {
        position: 'absolute',
        left: 0,
        top: ox(14),
        bottom: ox(14),
        width: 3,
        borderRadius: 2,
        backgroundColor: 'rgba(159, 212, 203, 0.85)',
    },
    textCardBodyText: {
        fontWeight: '600',
        textAlign: 'left',
        letterSpacing: -0.2,
    },
});
