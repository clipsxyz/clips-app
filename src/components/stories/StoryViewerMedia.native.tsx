import React, { useEffect, useState } from 'react';
import {
    View,
    Text,
    Image,
    StyleSheet,
    ActivityIndicator,
    TouchableOpacity,
    Pressable,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import type { Story } from '../../types';
import {
    getStoryTextContent,
    getTextStoryStyle,
    storyPrefersTextCanvas,
    storyTextStyleOf,
} from '../../utils/storyTextStyleNative';
import {
    getStoryVideoPosterFallback,
    getStoryVideoPosterSource,
    isStoryVideo,
    pickStoryMediaUri,
    pickStoryPosterUri,
    resolveStoryMediaUrl,
    storyVideoSource,
} from '../../utils/storyMediaNative';
import StorySafeVideo from './StorySafeVideo.native';
import StoryLinkCard from './StoryLinkCard.native';
import StoryProfileShareCard from './StoryProfileShareCard.native';
import StoryTaggedUserPill from './StoryTaggedUserPill.native';
import { profileShareHandleFromText } from '../../utils/profileShareStory';
import { useLinkPreview } from '../../hooks/useLinkPreview';
import {
    captionWithoutLinkUrl,
    fallbackLinkPreview,
    isRichLinkPreview,
} from '../../utils/linkPreview';
import { storyLinkBrandForUrl } from '../../utils/storyLinkBrand';
import { isPastedLinkStory, storyPastedLinkUrl } from '../../utils/storyPastedLink';
import { openPlaceSheet, placeTargetFromLabel } from '../../utils/placeSheetSessionNative';

type Props = {
    story: Story;
    isMuted: boolean;
    paused: boolean;
    authorAvatar?: string;
    authorName?: string;
    onViewProfile?: (handle: string) => void;
    /** Opens a pasted-link Short through the host confirm sheet. */
    onOpenLink?: (url: string) => void;
    /** Lets the host shrink/disable edge tap zones while a tag pop-out is open. */
    onTagTooltipOpenChange?: (open: boolean) => void;
};

/** Regular (non–shared-post) story media: video, image, or text-only template. */
export default function StoryViewerMedia({
    story,
    isMuted,
    paused,
    authorAvatar,
    authorName,
    onViewProfile,
    onOpenLink,
    onTagTooltipOpenChange,
}: Props) {
    const text = getStoryTextContent(story);
    const linkUrl = storyPastedLinkUrl(story);
    const realMediaUri = pickStoryMediaUri(story);
    const realPosterUri = pickStoryPosterUri(story);
    const mediaUri = realMediaUri || story.mediaUrl;
    const [videoFailed, setVideoFailed] = useState(false);
    /** Instagram-style “View profile” pop-out for a text-only @tag pill. */
    const [tagTooltipHandle, setTagTooltipHandle] = useState<string | null>(null);

    useEffect(() => {
        setVideoFailed(false);
        setTagTooltipHandle(null);
    }, [story.id, mediaUri]);

    useEffect(() => {
        onTagTooltipOpenChange?.(Boolean(tagTooltipHandle));
        return () => onTagTooltipOpenChange?.(false);
    }, [tagTooltipHandle, onTagTooltipOpenChange]);

    // Link Shorts before media: a share-page URL must not paint as a broken Image.
    if (isPastedLinkStory(story) && linkUrl) {
        return (
            <StoryLinkStory
                url={linkUrl}
                caption={captionWithoutLinkUrl(text, linkUrl)}
                story={story}
                authorAvatar={authorAvatar}
                authorName={authorName || story.userHandle}
                onOpenLink={onOpenLink}
            />
        );
    }

    const isVideo = isStoryVideo(story);
    const hasRealVisualMedia = Boolean(realMediaUri || realPosterUri);
    const textStyle = storyTextStyleOf(story);
    // Live text canvas FIRST — never Image+caption for text-card Shorts (PNG bakes
    // already contain the body; a second layer is the overlapping-text bug).
    const useTextCanvas =
        Boolean(text) &&
        !isVideo &&
        (storyPrefersTextCanvas(story) || Boolean(textStyle?.background));

    if (useTextCanvas) {
        const { gradientColors, color, fontSize } = getTextStoryStyle(story);
        const taggedHandles = (story.taggedUsers || [])
            .map((h) => String(h || '').replace(/^@+/, '').trim())
            .filter(Boolean);
        const placeLabel =
            [story.venue, story.location].map((s) => String(s || '').trim()).find(Boolean) || null;
        const canvasColors =
            gradientColors.length >= 2
                ? gradientColors
                : [gradientColors[0] || '#111111', gradientColors[0] || '#111111'];
        const baseColor = canvasColors[0] || '#111111';
        const paragraphs = text
            .split(/\n\s*\n/)
            .map((part) => part.trim())
            .filter(Boolean);
        const blocks = paragraphs.length > 0 ? paragraphs : [text];
        const lineHeight = Math.round(fontSize * 1.4);
        return (
            <View
                key={story.id}
                style={[styles.textOnlyRoot, { backgroundColor: baseColor }]}
                collapsable={false}
            >
                {/* Absolute fill behind — must stay under the flex text layer (Android
                    was painting LinearGradient over absolute-positioned Text). */}
                <LinearGradient
                    colors={canvasColors}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    pointerEvents="none"
                    style={styles.textOnlyFill}
                />
                <View style={styles.textOnlyWrap} pointerEvents="box-none">
                    <View style={styles.textOnlyBodyStack}>
                        {blocks.map((para, index) => (
                            <Text
                                key={`body-${story.id}-${index}`}
                                style={[
                                    styles.textOnlyBody,
                                    {
                                        color,
                                        fontSize,
                                        lineHeight,
                                        marginTop: index === 0 ? 0 : Math.round(fontSize * 0.75),
                                    },
                                ]}
                            >
                                {para}
                            </Text>
                        ))}
                    </View>
                    {placeLabel || taggedHandles.length > 0 ? (
                        <View style={styles.textOnlyMetaRow} pointerEvents="box-none">
                            {placeLabel ? (
                                <Pressable
                                    style={styles.textOnlyMetaPill}
                                    onPress={() => {
                                        const target = placeTargetFromLabel(placeLabel, {
                                            subtitle: placeLabel,
                                        });
                                        if (target) openPlaceSheet(target);
                                    }}
                                >
                                    <Icon name="location-sharp" size={13} color="#FFFFFF" />
                                    <Text style={styles.textOnlyMetaPillText} numberOfLines={1}>
                                        {placeLabel}
                                    </Text>
                                </Pressable>
                            ) : null}
                            {taggedHandles.map((handle) => (
                                <StoryTaggedUserPill
                                    key={`tag-${story.id}-${handle}`}
                                    handle={handle}
                                    open={tagTooltipHandle === handle}
                                    elevated={tagTooltipHandle === handle}
                                    onToggle={() =>
                                        setTagTooltipHandle((prev) =>
                                            prev === handle ? null : handle,
                                        )
                                    }
                                    onViewProfile={() => {
                                        setTagTooltipHandle(null);
                                        onViewProfile?.(handle);
                                    }}
                                />
                            ))}
                        </View>
                    ) : null}
                </View>
                {tagTooltipHandle ? (
                    <Pressable
                        style={styles.tagTooltipDismiss}
                        onPress={() => setTagTooltipHandle(null)}
                        accessibilityRole="button"
                        accessibilityLabel="Dismiss profile tip"
                    />
                ) : null}
            </View>
        );
    }

    const videoSource = storyVideoSource(mediaUri);
    const stillUri = realPosterUri || resolveStoryMediaUrl(story.videoPosterUrl);
    const posterSource =
        (stillUri ? { uri: stillUri } : undefined) ||
        (hasRealVisualMedia ? getStoryVideoPosterSource(mediaUri) : undefined);
    const posterUri =
        stillUri || (hasRealVisualMedia ? getStoryVideoPosterFallback(mediaUri) : undefined);
    const imageUri =
        stillUri ||
        (!isVideo ? resolveStoryMediaUrl(mediaUri) : undefined) ||
        posterUri;
    const hasMedia = !!videoSource || !!posterSource || !!imageUri;

    if (hasMedia && isVideo && videoSource && !videoFailed) {
        return (
            <StorySafeVideo
                source={videoSource}
                posterSource={posterSource || (posterUri ? { uri: posterUri } : undefined)}
                style={StyleSheet.absoluteFill}
                repeat
                muted={isMuted}
                paused={paused}
                onError={() => setVideoFailed(true)}
            />
        );
    }

    const profileShareHandle = isVideo ? null : profileShareHandleFromText(text);
    if (profileShareHandle) {
        return (
            <StoryProfileShareCard
                handle={profileShareHandle}
                avatarUrl={story.mediaUrl}
                sharerName={story.userHandle || authorName}
                onViewProfile={onViewProfile}
            />
        );
    }

    if (hasMedia && (posterSource || imageUri || !isVideo)) {
        const imageSource = posterSource || (imageUri ? { uri: imageUri } : null);
        if (!imageSource) {
            return (
                <View style={[StyleSheet.absoluteFill, styles.empty]}>
                    <ActivityIndicator color="#fff" />
                </View>
            );
        }
        return (
            <Image
                source={imageSource}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
            />
        );
    }

    return (
        <View style={[StyleSheet.absoluteFill, styles.empty]}>
            <ActivityIndicator color="#fff" />
        </View>
    );
}

function StoryLinkStory({
    url,
    caption,
    story,
    authorAvatar,
    authorName,
    onOpenLink,
}: {
    url: string;
    caption: string;
    story: Story;
    authorAvatar?: string;
    authorName?: string;
    onOpenLink?: (url: string) => void;
}) {
    const stored = story.linkPreview;
    // Refetch when create only left a sparse Instagram/TikTok chip (no thumb).
    const storedIsRich = Boolean(stored && isRichLinkPreview(stored));
    const { preview: fetched, loading } = useLinkPreview(url, {
        debounceMs: 0,
        enabled: !storedIsRich,
    });
    const preview =
        (storedIsRich ? stored : null) ||
        fetched ||
        stored ||
        (!loading ? fallbackLinkPreview(url) : null);
    const { color, fontSize } = getTextStoryStyle(story);
    const canvas = storyLinkBrandForUrl(url).canvas;

    return (
        <LinearGradient
            colors={[...canvas]}
            start={{ x: 0.15, y: 0 }}
            end={{ x: 0.85, y: 1 }}
            style={StyleSheet.absoluteFill}
            pointerEvents="box-none"
        >
            <View style={styles.linkWrap} pointerEvents="box-none">
                {caption ? (
                    <Text style={[styles.linkCaption, { color, fontSize }]} numberOfLines={3}>
                        {caption}
                    </Text>
                ) : null}
                {preview ? (
                    <StoryLinkCard
                        preview={preview}
                        brandUrl={url}
                        authorAvatar={authorAvatar}
                        authorName={authorName}
                        onOpenLink={onOpenLink}
                    />
                ) : (
                    <StoryLinkCardSkeleton url={url} />
                )}
            </View>
        </LinearGradient>
    );
}

/** Dark shimmer while an older link Short has no stored preview yet. */
function StoryLinkCardSkeleton({ url }: { url: string }) {
    const brand = storyLinkBrandForUrl(url);
    return (
        <View style={[styles.skeletonCard, { borderColor: brand.accent }]} accessibilityLabel="Loading link preview">
            <View style={styles.skeletonThumb} />
            <View style={styles.skeletonLineWide} />
            <View style={styles.skeletonLineNarrow} />
            <View style={styles.skeletonCta}>
                <Text style={styles.skeletonCtaText}>{brand.cta}</Text>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    empty: {
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#000',
    },
    textOnlyRoot: {
        ...StyleSheet.absoluteFillObject,
        flex: 1,
        alignSelf: 'stretch',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        backgroundColor: '#111111',
    },
    textOnlyFill: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 0,
        elevation: 0,
    },
    // Flex layer (not absolute) so body paints above the gradient on Android.
    textOnlyWrap: {
        flex: 1,
        width: '100%',
        height: '100%',
        zIndex: 1,
        elevation: 1,
        alignItems: 'center',
        justifyContent: 'center',
        // Clear absolute StoryViewerHeader (progress + avatar row) and bottom edge.
        paddingTop: 84,
        paddingBottom: 32,
        paddingHorizontal: 28,
    },
    textOnlyBodyStack: {
        width: '100%',
        maxWidth: '100%',
        alignItems: 'center',
        justifyContent: 'center',
    },
    textOnlyBody: {
        fontWeight: '700',
        textAlign: 'center',
        width: '100%',
        maxWidth: '100%',
        // Android: avoid double-strike / ghost glyphs from font padding.
        includeFontPadding: false,
    },
    textOnlyMetaRow: {
        marginTop: 16,
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        alignItems: 'center',
        alignContent: 'center',
        gap: 8,
        width: '100%',
        maxWidth: '100%',
        paddingHorizontal: 4,
        // Above body text inside the canvas; StoriesScreen still must shrink edge
        // tap zones so these pills aren't covered by next/prev hit targets.
        zIndex: 50,
        elevation: 50,
    },
    textOnlyMetaPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        maxWidth: '100%',
        flexShrink: 1,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 999,
        backgroundColor: 'rgba(255,255,255,0.22)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255,255,255,0.4)',
    },
    textOnlyMetaPillText: {
        color: '#FFFFFF',
        fontSize: 14,
        fontWeight: '700',
        flexShrink: 1,
    },
    /** Sits under the open tag pop-out so outside taps dismiss without eating swipe. */
    tagTooltipDismiss: {
        ...StyleSheet.absoluteFillObject,
        zIndex: 20,
        elevation: 20,
    },
    linkWrap: {
        flex: 1,
        justifyContent: 'center',
        paddingHorizontal: 28,
    },
    linkCaption: {
        marginBottom: 16,
        fontWeight: '700',
        textAlign: 'center',
    },
    skeletonCard: {
        width: '100%',
        borderRadius: 22,
        overflow: 'hidden',
        borderWidth: 1,
        backgroundColor: '#111827',
        alignItems: 'center',
        paddingBottom: 18,
    },
    skeletonThumb: {
        width: '100%',
        height: 200,
        backgroundColor: '#1F2937',
        marginBottom: 16,
    },
    skeletonLineWide: {
        width: '72%',
        height: 14,
        borderRadius: 7,
        backgroundColor: '#374151',
        marginBottom: 10,
    },
    skeletonLineNarrow: {
        width: '48%',
        height: 12,
        borderRadius: 6,
        backgroundColor: '#2A3441',
        marginBottom: 16,
    },
    skeletonCta: {
        marginTop: 4,
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
        paddingHorizontal: 14,
        paddingVertical: 8,
    },
    skeletonCtaText: {
        color: '#111827',
        fontSize: 14,
        fontWeight: '700',
    },
});
